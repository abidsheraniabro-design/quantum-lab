/* Quantum Lab — In-App APK Self-Update State Machine & Verifier */
(() => {
  'use strict';

  const REPO = 'abidsheraniabro-design/quantum-lab';
  const RELEASES_API = `https://api.github.com/repos/${REPO}/releases?per_page=10`;
  const FALLBACK_RELEASE_URL = `https://github.com/${REPO}/releases/tag/apk-latest`;
  const KEY_MISMATCH_MESSAGE = 'Signing key mismatch: the downloaded APK is signed with a different certificate than the installed app. '
    + 'Android cannot update it in place, so uninstall required because signing key differs. '
    + 'Back up or export your data first, then uninstall Quantum Lab and install the new APK from the release page.';

  // Import the shared DownloadTracker
  let downloadTracker = null;

  function setDownloadTracker(tracker) {
    downloadTracker = tracker;
  }

  function formatBytes(bytes) {
    if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return 'unknown';
    if (bytes <= 0) return '0 B';
    const mb = bytes / (1024 * 1024);
    if (mb < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    if (mb < 1024) return `${mb.toFixed(1)} MB`;
    return `${(mb / 1024).toFixed(2)} GB`;
  }

  function formatSpeed(bytesPerSecond) {
    if (bytesPerSecond <= 0) return '0 B/s';
    const mb = bytesPerSecond / (1024 * 1024);
    if (mb >= 1) return `${mb.toFixed(2)} MB/s`;
    const kb = bytesPerSecond / 1024;
    return `${kb.toFixed(1)} KB/s`;
  }

  function formatETA(seconds) {
    if (seconds <= 0) return 'almost done';
    if (seconds < 60) return `${seconds}s remaining`;
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}min remaining`;
  }

  function parseSemver(raw) {
    const clean = String(raw || '').trim().replace(/^v/i, '');
    const match = clean.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/);
    if (!match) return null;
    return {
      raw: clean,
      major: Number(match[1]),
      minor: Number(match[2]),
      patch: Number(match[3]),
      pre: match[4] || ''
    };
  }

  function extractSemver(raw) {
    // Find a semver anywhere in a string (e.g. release name "Quantum Lab v1.5.6 — latest APK")
    const text = String(raw || '');
    const matches = text.match(/(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/g);
    if (!matches) return null;
    // Prefer the first match; fall back to last if first is not semver-looking
    for (const m of matches) {
      const parsed = parseSemver(m);
      if (parsed) return parsed;
    }
    return parseSemver(matches[0] || '') || null;
  }

  // Expose for tests / debugging
  function extractSemverExposed(raw) {
    const extracted = extractSemver(raw);
    return extracted ? extracted.raw : null;
  }

  function compareSemver(a, b) {
    const pa = parseSemver(a);
    const pb = parseSemver(b);
    if (!pa && !pb) return 0;
    if (!pa) return -1;
    if (!pb) return 1;
    if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
    if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
    if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
    if (!pa.pre && pb.pre) return 1;
    if (pa.pre && !pb.pre) return -1;
    return pa.pre.localeCompare(pb.pre);
  }

  function parseSha256Sums(text) {
    const map = new Map();
    for (const line of String(text || '').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const m = trimmed.match(/^([0-9a-fA-F]{64})\s+\*?(.+)$/);
      if (!m) continue;
      const hex = m[1].toLowerCase();
      const filePath = m[2].trim();
      const base = filePath.split('/').pop();
      map.set(filePath, hex);
      if (base) map.set(base, hex);
    }
    return map;
  }

  function verifyChecksum(expectedHex, actualHex) {
    const exp = String(expectedHex || '').trim().toLowerCase();
    const act = String(actualHex || '').trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(exp)) return { ok: false, reason: 'Invalid or missing expected SHA-256 checksum' };
    if (!/^[0-9a-f]{64}$/.test(act)) return { ok: false, reason: 'Invalid actual SHA-256 checksum' };
    if (exp !== act) return { ok: false, reason: 'SHA-256 checksum mismatch' };
    return { ok: true, reason: '' };
  }

  function verifySigningCerts(installedCerts, downloadedCerts) {
    const inst = Array.isArray(installedCerts) ? installedCerts.map((c) => String(c || '').toLowerCase()).filter(Boolean) : [];
    const dl = Array.isArray(downloadedCerts) ? downloadedCerts.map((c) => String(c || '').toLowerCase()).filter(Boolean) : [];
    if (!inst.length || !dl.length) {
      return { ok: false, reason: 'Missing APK signing certificate digest. Uninstall required because signing key could not be verified; install manually from the release page.' };
    }
    const matched = inst.some((c) => dl.includes(c));
    if (!matched) {
      return { ok: false, reason: KEY_MISMATCH_MESSAGE };
    }
    return { ok: true, reason: '' };
  }

  function selectReleaseAssets(releaseJson) {
    const assets = Array.isArray(releaseJson?.assets) ? releaseJson.assets : [];
    const apk = assets.find((a) => /release\.apk$/i.test(a.name))
      || assets.find((a) => /\.apk$/i.test(a.name))
      || null;
    const sums = assets.find((a) => /^SHA256SUMS(\.txt)?$/i.test(a.name)) || null;
    const body = String(releaseJson?.body || '').trim();
    return {
      tag: String(releaseJson?.tag_name || ''),
      name: String(releaseJson?.name || releaseJson?.tag_name || ''),
      version: parseSemver(releaseJson?.tag_name)?.raw || String(releaseJson?.tag_name || '').replace(/^v/i, ''),
      releasePageUrl: String(releaseJson?.html_url || FALLBACK_RELEASE_URL),
      apkName: apk?.name || 'quantum-lab-release.apk',
      apkUrl: apk?.browser_download_url || '',
      apkSize: Number(apk?.size || 0),
      sha256SumsUrl: sums?.browser_download_url || '',
      publishedAt: String(releaseJson?.published_at || releaseJson?.created_at || ''),
      body: body.slice(0, 4000)
    };
  }

  function pickLatestRelease(releases, currentVersion) {
    // Include all releases (including drafts) because apk-latest might be a draft
    const allReleases = Array.isArray(releases) ? releases : releases.slice();
    // Filter out drafts except for apk-latest (which we want to consider)
    const filteredReleases = allReleases.filter((r) => {
      if (r.tag_name === 'apk-latest') return true; // always include apk-latest
      return !r.draft; // exclude other drafts
    });

    const allReleasesWithParsed = filteredReleases
      .map((r) => ({
        release: r,
        // Prefer a semver tag; otherwise extract a version from the release name (handles "apk-latest" with version in name)
        parsed: parseSemver(r.tag_name) || extractSemver(r.tag_name) || extractSemver(r.name)
      }))
      .filter((x) => x.parsed)
      .sort((a, b) => compareSemver(b.parsed.raw, a.parsed.raw));

    if (!allReleasesWithParsed.length) return null;

    const top = allReleasesWithParsed[0].release;
    const latestVersion = allReleasesWithParsed[0].parsed.raw;
    const info = {
      ...selectReleaseAssets(top),
      version: latestVersion
    };

    return {
      ...info,
      version: latestVersion,
      hasUpdate: compareSemver(latestVersion, currentVersion) > 0
    };
  }

  function createUpdateStateMachine(initialVersion = '1.7.4') {
    const state = {
      // idle | checking | up_to_date | available | needs_permission | downloading | verifying |
      // ready_to_install | installing | installed | key_mismatch | browser_fallback | error
      status: 'idle',
      currentVersion: initialVersion,
      latestVersion: '',
      message: '',
      percent: 0,
      releaseInfo: null,
      releasePageUrl: FALLBACK_RELEASE_URL,
      nativeCapability: null,
      pendingVerifiedApk: false,
      downloadJobActive: false,
      awaitingUser: false
    };
    const listeners = new Set();

    const notify = () => {
      const snap = { ...state };
      listeners.forEach((fn) => { try { fn(snap); } catch { /* ignore */ } });
    };

    const transition = (status, patch = {}) => {
      state.status = status;
      Object.assign(state, patch);
      notify();
      return { ...state };
    };

    return {
      state: () => ({ ...state }),
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      transition,
      reset() {
        return transition('idle', { message: '', percent: 0 });
      }
    };
  }

  const machine = createUpdateStateMachine(window.PDLSettings?.version || '1.7.4');

  function lastReleasePageUrl() {
    return machine.state().releasePageUrl || FALLBACK_RELEASE_URL;
  }

  function readNativeCapability(currentVersion) {
    const native = window.PDLNative;
    if (!native || typeof native.updaterCheck !== 'function') return null;
    try {
      const raw = native.updaterCheck(String(currentVersion || ''));
      if (!raw) return null;
      return typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
      return null;
    }
  }

  const INSTALL_CALLBACK_TIMEOUT_MS = 20000;
  let installCallbackTimeout = null;
  let progressListener = null;

  function clearInstallCallbackTimeout() {
    if (installCallbackTimeout !== null) {
      clearTimeout(installCallbackTimeout);
      installCallbackTimeout = null;
    }
  }

  function cleanupProgressListener() {
    if (progressListener) {
      window.removeEventListener('ql:download-progress', progressListener);
      progressListener = null;
    }
  }

  function resetStaleDownloadJob() {
    cleanupProgressListener();
    if (downloadTracker && typeof downloadTracker.reset === 'function') {
      try { downloadTracker.reset(); } catch { /* ignore */ }
    }
  }

  function armInstallCallbackTimeout(releasePageUrl) {
    clearInstallCallbackTimeout();
    installCallbackTimeout = setTimeout(() => {
      installCallbackTimeout = null;
      const st = machine.state();
      if (st.status !== 'installing') return;
      machine.transition('error', {
        message: 'No Android install dialog appeared within 20 seconds. Tap Install now to retry, or open the release page.',
        percent: 0,
        releasePageUrl: releasePageUrl || st.releasePageUrl || FALLBACK_RELEASE_URL,
        pendingVerifiedApk: st.pendingVerifiedApk,
        downloadJobActive: false,
        awaitingUser: false
      });
    }, INSTALL_CALLBACK_TIMEOUT_MS);
  }

  function resetStaleState() {
    const st = machine.state();
    if (st.status === 'downloading' || st.status === 'verifying' || st.status === 'installing') return;
    clearInstallCallbackTimeout();
    resetStaleDownloadJob();
    if (st.downloadJobActive || st.awaitingUser) {
      machine.transition(st.status, { downloadJobActive: false, awaitingUser: false });
    }
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('ql:updater-event', (event) => {
      const d = event.detail || {};
      const nextStatus = d.state || 'error';
      const prev = machine.state();
      const releasePageUrl = d.releasePageUrl || prev.releasePageUrl || FALLBACK_RELEASE_URL;
      let pendingVerifiedApk;
      if (typeof d.pendingVerified === 'boolean') pendingVerifiedApk = d.pendingVerified;
      else if (nextStatus === 'ready_to_install' || nextStatus === 'installing') pendingVerifiedApk = true;
      else if (nextStatus === 'installed' || nextStatus === 'key_mismatch') pendingVerifiedApk = false;
      else pendingVerifiedApk = !!prev.pendingVerifiedApk;

      machine.transition(nextStatus, {
        message: d.message || '',
        percent: Number(d.percent) || 0,
        releasePageUrl,
        installedCert: d.installedCert || prev.installedCert || '',
        downloadedCert: d.downloadedCert || prev.downloadedCert || '',
        pendingVerifiedApk,
        downloadJobActive: nextStatus === 'downloading' || nextStatus === 'verifying',
        awaitingUser: d.awaitingUser === true
      });

      if (nextStatus === 'ready_to_install') {
        clearInstallCallbackTimeout();
        resetStaleDownloadJob();
      } else if (nextStatus === 'downloading' || nextStatus === 'verifying') {
        clearInstallCallbackTimeout();
      } else if (nextStatus === 'installing') {
        if (d.awaitingUser === true) clearInstallCallbackTimeout();
        else armInstallCallbackTimeout(releasePageUrl);
      } else if (nextStatus === 'installed' || nextStatus === 'key_mismatch' || nextStatus === 'error') {
        clearInstallCallbackTimeout();
        resetStaleDownloadJob();
      }

      if (nextStatus === 'ready_to_install') {
        const native = window.PDLNative;
        if (native && typeof native.updaterVerifyAndInstall === 'function') {
          try {
            const started = native.updaterVerifyAndInstall(releasePageUrl);
            if (started === false) {
              machine.transition('error', {
                message: 'Verified update could not be installed. Please retry from the Updates panel.',
                releasePageUrl,
                pendingVerifiedApk: true,
                downloadJobActive: false
              });
            }
          } catch (err) {
            machine.transition('error', {
              message: `Install handoff failed: ${err?.message || 'unknown error'}`,
              releasePageUrl,
              pendingVerifiedApk: true,
              downloadJobActive: false
            });
          }
        } else {
          machine.transition('error', {
            message: 'Native installer bridge is unavailable. Open the release page to install manually.',
            releasePageUrl,
            pendingVerifiedApk: false,
            downloadJobActive: false
          });
        }
      }
    });
  }

  async function checkForUpdates(currentVersion = machine.state().currentVersion) {
    machine.transition('checking', { currentVersion, message: 'Checking GitHub releases…', percent: 0 });
    const capability = readNativeCapability(currentVersion);
    try {
      const res = await fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' } });
      if (!res.ok) throw new Error(`GitHub returned HTTP ${res.status}`);
      const releases = await res.json();
      const info = pickLatestRelease(releases, currentVersion);
      if (!info) {
        return machine.transition('up_to_date', {
          latestVersion: currentVersion,
          nativeCapability: capability,
          message: `You are on v${currentVersion}. No releases published yet.`
        });
      }
      // Always set latestVersion to the chosen highest version so UI always shows "Latest version: X"
      // If latestVersion > currentVersion => update available
      // If latestVersion == currentVersion => up_to_date
      // If latestVersion < currentVersion => installed newer than latest (shouldn't happen with correct sort, but handle gracefully)
      const latestVersion = info.version;
      const hasUpdate = compareSemver(latestVersion, currentVersion) > 0;

      return machine.transition(info.hasUpdate ? 'available' : 'up_to_date', {
        latestVersion,
        releaseInfo: info,
        releasePageUrl: info.releasePageUrl,
        nativeCapability: capability,
        message: info.hasUpdate
          ? `Update available: v${info.version} (current v${currentVersion}).`
          : (compareSemver(latestVersion, currentVersion) < 0
             ? `Installed version (v${currentVersion}) is newer than the latest published release (v${info.version}).`
             : `You are up to date (v${currentVersion}).`)
      });
    } catch (err) {
      return machine.transition('error', {
        latestVersion: currentVersion,
        nativeCapability: capability,
        message: `Update check failed: ${err?.message || 'offline'}`
      });
    }
  }

  function startInstall() {
    const st = machine.state();
    const info = st.releaseInfo;
    if (!info || !info.apkUrl) {
      machine.transition('error', { message: 'No APK download URL found in release.' });
      return false;
    }
    const releasePageUrl = info.releasePageUrl || lastReleasePageUrl();
    if (!info.sha256SumsUrl) {
      machine.transition('error', {
        message: 'Release is missing SHA256SUMS.txt; open the release page to verify and install manually.',
        releasePageUrl
      });
      return false;
    }
    const native = window.PDLNative;
    if (!native
        || typeof native.updaterDownload !== 'function'
        || typeof native.updaterVerifyAndInstall !== 'function') {
      machine.transition('browser_fallback', {
        message: 'In-app APK self-update runs inside the Android APK. Open the release page to download the APK and install it manually.',
        releasePageUrl
      });
      return false;
    }

    // --- Size check before download (best-effort, non-blocking) ---
    if (downloadTracker && info.apkUrl) {
      downloadTracker.checkSize(info.apkUrl).catch(() => {});
    }

    // --- Proceed with native download ---
    const capability = readNativeCapability(st.currentVersion) || st.nativeCapability || {};
    if (capability.canRequestPackageInstalls === false) {
      machine.transition('needs_permission', {
        nativeCapability: capability,
        message: 'Enable "Install unknown apps" for Quantum Lab so it can install the verified update.',
        releasePageUrl
      });
      return false;
    }

    clearInstallCallbackTimeout();
    resetStaleDownloadJob();
    if (downloadTracker && typeof downloadTracker.startDownload === 'function') {
      downloadTracker.startDownload();
    }
    machine.transition('downloading', {
      nativeCapability: capability,
      message: 'Starting verified download…',
      percent: downloadTracker && downloadTracker.totalBytes ? 5 : 2,
      releasePageUrl,
      pendingVerifiedApk: false,
      downloadJobActive: true,
      awaitingUser: false
    });

    let started = false;
    try {
      started = native.updaterDownload(
        info.apkUrl,
        info.sha256SumsUrl,
        info.apkName,
        releasePageUrl
      );
    } catch (err) {
      machine.transition('error', {
        message: `Download failed to start: ${err?.message || 'unknown error'}`,
        releasePageUrl
      });
      return false;
    }
    if (started === false) {
      machine.transition('error', {
        message: 'The Android updater did not start the download. Please retry.',
        releasePageUrl
      });
      return false;
    }

    // --- Emit progress events during download ---
    // The native bridge will emit ql:download-progress events
    // that the WebView (app.js) listens to and updates the UI.
    // For now, we'll also listen for the existing ql:updater-event
    // percent updates and map them to the DownloadTracker.
    if (downloadTracker) {
      cleanupProgressListener();
      progressListener = (event) => {
        const d = event.detail || {};
        const percent = Number(d.percent) || 0;
        const st = machine.state();
        if (st.status !== 'downloading' && st.status !== 'verifying') return;
        const received = downloadTracker.receivedBytes || 0;
        const total = downloadTracker.totalBytes;
        const speed = d.speed != null ? d.speed : null;
        if (total !== null) {
          downloadTracker.updateProgress(received || total * percent / 100);
        } else if (speed !== null) {
          downloadTracker.smoothedSpeed = speed;
        }
        machine.transition('downloading', {
          message: d.message || 'Downloading…',
          percent,
          releasePageUrl,
          downloadJobActive: true
        });
      };
      window.addEventListener('ql:download-progress', progressListener);
    }

    return true;
  }

  function verifyAndInstall() {
    const st = machine.state();
    const releasePageUrl = st.releasePageUrl || lastReleasePageUrl();
    const native = window.PDLNative;
    if (!native || typeof native.updaterVerifyAndInstall !== 'function') {
      machine.transition('browser_fallback', {
        message: 'In-app APK self-update runs inside the Android APK. Open the release page to install manually.',
        releasePageUrl,
        pendingVerifiedApk: st.pendingVerifiedApk,
        downloadJobActive: false
      });
      return false;
    }
    const canRetry = st.pendingVerifiedApk || st.status === 'ready_to_install' || st.status === 'installing';
    if (!canRetry) {
      machine.transition('error', {
        message: 'No verified update is ready. Check for updates and download again.',
        releasePageUrl,
        pendingVerifiedApk: false,
        downloadJobActive: false
      });
      return false;
    }
    try {
      const started = native.updaterVerifyAndInstall(releasePageUrl);
      if (started === false) {
        machine.transition('error', {
          message: 'Verified update could not be installed. Please retry from the Updates panel.',
          releasePageUrl,
          pendingVerifiedApk: !!st.pendingVerifiedApk,
          downloadJobActive: false
        });
        return false;
      }
      resetStaleDownloadJob();
      machine.transition('installing', {
        message: 'Starting Android package installer…',
        percent: Math.max(98, Number(st.percent) || 0),
        releasePageUrl,
        pendingVerifiedApk: true,
        downloadJobActive: false
      });
      armInstallCallbackTimeout(releasePageUrl);
      return true;
    } catch (err) {
      machine.transition('error', {
        message: `Install failed to start: ${err?.message || 'unknown error'}`,
        releasePageUrl,
        pendingVerifiedApk: !!st.pendingVerifiedApk,
        downloadJobActive: false
      });
      return false;
    }
  }

  function openUnknownSourcesSettings() {
    return Boolean(window.PDLNative?.updaterOpenUnknownSourcesSettings?.());
  }

  function relaunchApp() {
    window.PDLNative?.updaterRelaunchApp?.();
  }

  window.PDLUpdater = {
    REPO,
    FALLBACK_RELEASE_URL,
    KEY_MISMATCH_MESSAGE,
    parseSemver,
    extractSemver: extractSemverExposed,
    compareSemver,
    parseSha256Sums,
    verifyChecksum,
    verifySigningCerts,
    selectReleaseAssets,
    pickLatestRelease,
    createUpdateStateMachine,
    machine,
    setDownloadTracker,
    subscribe(fn) { return machine.subscribe(fn); },
    checkForUpdates,
    startInstall,
    verifyAndInstall,
    resetStaleState,
    INSTALL_CALLBACK_TIMEOUT_MS,
    openUnknownSourcesSettings,
    relaunchApp
  };
})();
