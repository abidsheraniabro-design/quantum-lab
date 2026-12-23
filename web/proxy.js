/* Quantum Lab — Local OpenAI-compatible proxy controller (server/proxy.mjs) */
(() => {
  'use strict';

  const TOKEN_SECRET = 'proxy.token';
  const PORT_KEY = 'pdl.proxy.port.v1';
  const DEFAULT_PORT = 8787;
  const DEFAULT_BASE_URL = 'http://127.0.0.1:8080/v1';
  const TOKEN_RE = /^[0-9a-f]{64}$/;

  function readPort() {
    try {
      const stored = Number(localStorage.getItem(PORT_KEY));
      if (Number.isInteger(stored) && stored >= 1024 && stored <= 65535) return stored;
    } catch { /* ignore */ }
    return DEFAULT_PORT;
  }

  const state = {
    running: false,
    starting: false,
    port: readPort(),
    token: '',
    baseUrl: DEFAULT_BASE_URL,
    error: '',
    lastCheckedAt: 0,
    listenersBound: false
  };

  function generateToken() {
    if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
      throw new Error('Secure random generator unavailable');
    }
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  function parseJson(raw) {
    if (raw && typeof raw === 'object') return raw;
    try { return JSON.parse(String(raw || '{}')); } catch { return {}; }
  }

  function getState() {
    return {
      running: state.running,
      starting: state.starting,
      port: state.port,
      token: state.token,
      baseUrl: state.baseUrl,
      error: state.error,
      lastCheckedAt: state.lastCheckedAt,
      nativeAvailable: !!(window.PDLNative && typeof window.PDLNative.proxyStart === 'function')
    };
  }

  function emit() {
    syncBanner();
    try {
      window.dispatchEvent(new CustomEvent('pdl:proxy-status', { detail: getState() }));
    } catch { /* ignore */ }
  }

  function syncBanner() {
    if (typeof document === 'undefined') return;
    const banner = document.getElementById('proxyBanner');
    if (!banner) return;
    banner.hidden = !state.running;
    const portEl = document.getElementById('proxyBannerPort');
    if (portEl) portEl.textContent = `127.0.0.1:${state.port}`;
    const stopBtn = document.getElementById('proxyBannerStop');
    if (stopBtn) stopBtn.disabled = !!state.starting;
  }

  let tokenPromise = null;

  async function loadOrCreateToken() {
    if (TOKEN_RE.test(state.token)) return state.token;
    let token = '';
    try {
      token = String(await window.PDLVault?.getSecret?.(TOKEN_SECRET) || '').trim();
    } catch { token = ''; }
    if (!TOKEN_RE.test(token)) {
      token = generateToken();
      const saved = await window.PDLVault?.saveSecret?.(TOKEN_SECRET, token);
      if (!saved) throw new Error('Could not store proxy token in the vault');
    }
    state.token = token;
    return token;
  }

  function ensureToken() {
    if (TOKEN_RE.test(state.token)) return Promise.resolve(state.token);
    if (!tokenPromise) {
      tokenPromise = loadOrCreateToken().finally(() => { tokenPromise = null; });
    }
    return tokenPromise;
  }

  async function regenerateToken() {
    if (state.running) throw new Error('Stop the proxy before rotating its token');
    const token = generateToken();
    const saved = await window.PDLVault?.saveSecret?.(TOKEN_SECRET, token);
    if (!saved) throw new Error('Could not store proxy token in the vault');
    state.token = token;
    state.error = '';
    emit();
    return token;
  }

  function setPort(value) {
    const port = Number(value);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) {
      throw new Error('Port must be between 1024 and 65535');
    }
    state.port = port;
    try { localStorage.setItem(PORT_KEY, String(port)); } catch { /* ignore */ }
    emit();
    return port;
  }

  async function start({ port, baseUrl } = {}) {
    if (state.running) return getState();
    if (state.starting) return getState();
    state.starting = true;
    state.error = '';
    emit();
    try {
      const token = await ensureToken();
      if (port !== undefined) setPort(port);
      if (baseUrl) state.baseUrl = String(baseUrl).trim() || DEFAULT_BASE_URL;
      if (!window.PDLNative || typeof window.PDLNative.proxyStart !== 'function') {
        throw new Error('Start the local proxy in the Android app (bundled Ubuntu/PRoot Node).');
      }
      const result = parseJson(window.PDLNative.proxyStart(token, state.port, state.baseUrl));
      if (!result.ok) throw new Error(result.error || 'Proxy start was cancelled');
      state.running = result.running !== false;
      state.port = Number(result.port) || state.port;
      state.error = result.error ? String(result.error) : '';
      return getState();
    } catch (err) {
      state.running = false;
      state.error = err?.message || String(err);
      throw err;
    } finally {
      state.starting = false;
      emit();
    }
  }

  async function stop() {
    try {
      if (window.PDLNative && typeof window.PDLNative.proxyStop === 'function') {
        const result = parseJson(window.PDLNative.proxyStop());
        if (result.ok === false) throw new Error(result.error || 'Could not stop proxy');
      }
    } catch (err) {
      state.error = err?.message || String(err);
      emit();
      throw err;
    }
    state.running = false;
    state.error = '';
    emit();
    return getState();
  }

  async function refresh() {
    if (!window.PDLNative || typeof window.PDLNative.proxyStatus !== 'function') {
      return getState();
    }
    try {
      const result = parseJson(window.PDLNative.proxyStatus());
      state.running = !!result.running;
      state.port = Number(result.port) || state.port;
      state.error = result.running ? '' : String(result.error || '');
    } catch (err) {
      state.error = err?.message || String(err);
    }
    state.lastCheckedAt = Date.now();
    emit();
    return getState();
  }

  async function copyToken() {
    const token = state.token || await ensureToken();
    try {
      if (window.PDLNative && typeof window.PDLNative.copyToClipboard === 'function') {
        if (window.PDLNative.copyToClipboard(token)) return token;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(token);
        return token;
      }
    } catch { /* fall through to error */ }
    throw new Error('Clipboard is unavailable');
  }

  function maskToken(token = state.token) {
    if (!token) return '';
    return token.length > 10 ? `${token.slice(0, 4)}…${token.slice(-4)}` : '••••';
  }

  function bindUi() {
    if (state.listenersBound) return;
    state.listenersBound = true;
    if (typeof document !== 'undefined') {
      const stopBtn = document.getElementById('proxyBannerStop');
      if (stopBtn) {
        stopBtn.addEventListener('click', () => {
          stop().then(() => {
            try { window.PDLNotify?.('Local proxy stopped'); } catch { /* ignore */ }
          }).catch((err) => {
            try { window.PDLNotify?.(err?.message || 'Could not stop proxy'); } catch { /* ignore */ }
          });
        });
      }
    }
    window.addEventListener('ql:proxy-event', (event) => {
      const detail = event?.detail || {};
      if (detail.event !== 'proxy-status') return;
      const payload = detail.payload || {};
      state.running = !!payload.running;
      state.port = Number(payload.port) || state.port;
      state.error = payload.running ? '' : String(payload.error || '');
      state.lastCheckedAt = Date.now();
      emit();
    });
    syncBanner();
    refresh().catch(() => {});
    ensureToken().then(emit).catch(() => {});
  }

  window.PDLProxy = {
    DEFAULT_PORT,
    DEFAULT_BASE_URL,
    TOKEN_SECRET,
    generateToken,
    ensureToken,
    regenerateToken,
    start,
    stop,
    refresh,
    status: refresh,
    setPort,
    copyToken,
    maskToken,
    getState,
    init: bindUi
  };

  if (typeof window !== 'undefined') {
    if (typeof document !== 'undefined') {
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindUi);
      else bindUi();
    } else {
      bindUi();
    }
  }
})();
