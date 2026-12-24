/* Quantum Lab — Universal Download Progress Tracker
 * Shared module for all download paths: CLI installers, APK self-update,
 * npm/apt installs, asset downloads, PRoot binary downloads, etc.
 * 
 * State machine: idle -> checking_size -> ready(sizeKnown) ->
 *   downloading(bytes,total,speed,eta,percent) -> completed | error | cancelled
 *
 * Usage:
 *   const tracker = new DownloadTracker({ onProgress, onStateChange });
 *   tracker.checkSize(url);               // HEAD request, sets size
 *   tracker.startDownload(url);           // starts download, emits progress
 *   tracker.cancel();                     // aborts, cleans partial files
 */

'use strict';

const KB = 1024;
const MB = KB * 1024;
const GB = MB * 1024;

// --- Formatters ---

/**
 * Format bytes into human readable string (KB/MB/GB).
 * @param {number} bytes - byte count (can be fractional/unknown)
 * @returns {string}
 */
function formatBytes(bytes) {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return 'unknown';
  if (bytes <= 0) return '0 B';
  const mb = bytes / MB;
  if (mb < 1) {
    const kb = bytes / KB;
    return kb < 10 ? `${bytes} B` : `${kb.toFixed(1)} KB`;
  }
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(bytes / GB).toFixed(2)} GB`;
}

/**
 * Format speed into human readable string (MB/s or KB/s).
 * @param {number} bytesPerSecond
 * @returns {string}
 */
function formatSpeed(bytesPerSecond) {
  if (bytesPerSecond <= 0) return '0 B/s';
  const mb = bytesPerSecond / MB;
  if (mb >= 1) return `${mb.toFixed(2)} MB/s`;
  const kb = bytesPerSecond / KB;
  return `${kb.toFixed(1)} KB/s`;
}

/**
 * Format ETA in seconds to human readable string (minutes/seconds).
 * @param {number} seconds - remaining seconds (non-negative)
 * @returns {string}
 */
function formatETA(seconds) {
  if (seconds <= 0) return 'almost done';
  if (seconds < 60) return `${seconds}s remaining`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}min remaining`;
}

// --- DownloadTracker class ---

/**
 * Universal download progress tracker.
 * Emits progress events via callback that the UI subscribes to.
 */
class DownloadTracker {
  /**
   * @param {object} options
   *   onProgress: (progress) => void   - called with {percent, received, total, speed, eta, bytes}
   *   onStateChange: (state, patch) => void - called when state machine transitions
   *   onError: (error) => void - called on error/cancel
   */
  constructor(options = {}) {
    this.onProgress = options.onProgress || (() => {});
    this.onStateChange = options.onStateChange || (() => {});
    this.onError = options.onError || (() => {});

    // State machine
    this.state = 'idle'; // idle | checking_size | ready | downloading | completed | error | cancelled

    // Download data
    this.downloadId = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2);
    this.totalBytes = null;     // set after size check, may remain null if unknown
    this.receivedBytes = 0;
    this.startTime = 0;
    this.lastSampleTime = 0;
    this.lastSampleBytes = 0;

    // ETA smoothing
    this.smoothedSpeed = 0;       // rolling average (bytes/s)
    this.speedWindow = [];        // last few samples (last 3-5s)
    this.speedWindowSize = 5;     // number of samples to keep
    this._sizeAbort = null;       // active HEAD size-check request
  }

  /** Query total size via HEAD request before download */
  async checkSize(url) {
    if (this._sizeAbort) {
      try { this._sizeAbort.abort(); } catch { /* ignore */ }
      this._sizeAbort = null;
    }
    const abort = new AbortController();
    this._sizeAbort = abort;
    this.setState('checking_size');
    const timeoutId = setTimeout(() => abort.abort(), 15000);
    try {
      const res = await fetch(url, { method: 'HEAD', signal: abort.signal });
      if (this._sizeAbort !== abort || abort.signal.aborted) return;
      clearTimeout(timeoutId);

      if (!res.ok) {
        this.totalBytes = null;
        this.setState('ready');
        this.onProgress({ percent: null, received: 0, total: null, speed: 0, eta: null, bytes: null });
        return;
      }

      const cl = res.headers.get('Content-Length') || res.headers.get('content-length');
      const cr = res.headers.get('Content-Range');

      if (cr) {
        // Content-Range gives total: e.g. "bytes 0-/12345"
        const m = cr.match(/bytes\s+\d+\-(\d+)\/\s*(\d+)/i);
        if (m && m[2]) {
          this.totalBytes = parseInt(m[2], 10);
        } else {
          this.totalBytes = null;
        }
      } else if (cl !== null && cl !== undefined && cl !== '') {
        this.totalBytes = parseInt(cl, 10);
      } else {
        this.totalBytes = null;
      }

      this.setState('ready');
      this.onProgress({ percent: this.totalBytes ? 0 : null, received: 0, total: this.totalBytes, speed: 0, eta: null, bytes: null });
    } catch (err) {
      if (this._sizeAbort !== abort || abort.signal.aborted) return;
      // Network error or HEAD not supported
      this.totalBytes = null;
      this.setState('ready');
      this.onProgress({ percent: null, received: 0, total: null, speed: 0, eta: null, bytes: null });
    } finally {
      clearTimeout(timeoutId);
      if (this._sizeAbort === abort) this._sizeAbort = null;
    }
  }

  /** Start downloading. Caller streams data and calls updateProgress() periodically. */
  startDownload() {
    this.receivedBytes = 0;
    this.startTime = Date.now();
    this.lastSampleTime = this.startTime;
    this.lastSampleBytes = 0;
    this.smoothedSpeed = 0;
    this.speedWindow = [];

    if (this.totalBytes !== null && this.totalBytes > 0) {
      this.setState('downloading');
    } else {
      this.setState('downloading'); // indeterminate - total unknown
    }
  }

  /** Call with each chunk received. Update progress and ETA. */
  updateProgress(receivedBytes) {
    this.receivedBytes = receivedBytes;
    const now = Date.now();
    const elapsed = Math.max(now - this.startTime, 1); // avoid div-by-zero

    // --- Speed: rolling window or cumulative ---
    // Add this sample to the window
    const sampleSpeed = (receivedBytes - this.lastSampleBytes) / Math.max(now - this.lastSampleTime, 1); // bytes/s
    this.speedWindow.push(sampleSpeed);
    // Keep only recent samples (roughly last 3-5 seconds worth)
    // We cap by count; each sample represents ~250ms interval naturally if caller updates at that rate
    if (this.speedWindow.length > this.speedWindowSize) {
      this.speedWindow.shift();
    }
    // Smoothed speed: average of window (cumulative bytes/elapsed is also fine)
    const cumulativeSpeed = receivedBytes / elapsed;
    this.smoothedSpeed = this.speedWindow.length > 0
      ? this.speedWindow.reduce((a, b) => a + b, 0) / this.speedWindow.length
      : cumulativeSpeed;

    // --- ETA ---
    let eta = null;
    if (this.totalBytes !== null && this.totalBytes > 0 && this.smoothedSpeed > 0) {
      const remaining = this.totalBytes - receivedBytes;
      if (remaining > 0) {
        eta = remaining / this.smoothedSpeed;
      }
    }

    // --- Percent ---
    const percent = this.totalBytes !== null && this.totalBytes > 0
      ? Math.min(100, (receivedBytes / this.totalBytes) * 100)
      : null;

    // --- Notify UI ---
    this.onProgress({
      percent,
      received: receivedBytes,
      total: this.totalBytes,
      speed: this.smoothedSpeed,
      eta,
      bytes: formatBytes(receivedBytes),
      totalBytes: formatBytes(this.totalBytes),
    });

    // --- State transition to completed ---
    if (this.totalBytes !== null && receivedBytes >= this.totalBytes) {
      this.setState('completed');
    }
  }

  /** Update the last sample timestamps for the next chunk. */
  recordSample() {
    const now = Date.now();
    // We record sample after updateProgress; caller should call this before next chunk
    // Actually, updateProgress computes speed from lastSampleBytes/Time, so caller needs to track.
    // This method is here for API completeness; the typical pattern is:
    //   tracker.updateProgress(receivedBytes);
    // and the caller manages when it's called.
  }

  /** Abort any in-flight HEAD request and clear stale progress state. */
  reset() {
    if (this._sizeAbort) {
      try { this._sizeAbort.abort(); } catch { /* ignore */ }
      this._sizeAbort = null;
    }
    this.state = 'idle';
    this.totalBytes = null;
    this.receivedBytes = 0;
    this.startTime = 0;
    this.lastSampleTime = 0;
    this.lastSampleBytes = 0;
    this.smoothedSpeed = 0;
    this.speedWindow = [];
    this.onProgress({ percent: null, received: 0, total: null, speed: 0, eta: null, bytes: null });
    this.onStateChange('idle', {});
  }

  /** Cancel the download, clean partial files, error out. */
  cancel() {
    if (this._sizeAbort) {
      try { this._sizeAbort.abort(); } catch { /* ignore */ }
      this._sizeAbort = null;
    }
    this.state = 'cancelled';
    this.totalBytes = null;
    this.receivedBytes = 0;
    this.onProgress({ percent: 0, received: 0, total: null, speed: 0, eta: null, bytes: null });
    this.onStateChange('cancelled', {});
    this.onError(new Error('Download cancelled by user'));
  }

  /** Transition the state machine and notify listeners. */
  setState(newState, patch = {}) {
    const oldState = this.state;
    this.state = newState;
    this.onStateChange(newState, { oldState, ...patch });
  }
}

// Classic-script globals (loaded via <script src="./download-tracker.js">)
if (typeof window !== 'undefined') {
  window.DownloadTracker = DownloadTracker;
  window.PDLDownloadTracker = { DownloadTracker, formatBytes, formatSpeed, formatETA };
}