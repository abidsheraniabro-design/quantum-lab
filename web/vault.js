/* Quantum Lab — Encrypted Vault, History, Diff & Audit Log */
(() => {
  'use strict';

  const VAULT_DB = 'pdl-vault-v1';
  const FS_DB = 'pdl-fs-v1';
  const HISTORY_DB = 'pdl-history-v1';
  const AUDIT_KEY = 'pdl.audit.v1';
  const THEME_KEY = 'pdl.theme.v1';
  const PROJECTS_KEY = 'pdl.projects.v1';
  const SETTINGS_KEY = 'pdl.settings.v1';

  const native = () => window.PDLNative && typeof window.PDLNative.isNativeShell === 'function' && window.PDLNative.isNativeShell();

  /* ---------------- WebCrypto fallback vault (PWA) ---------------- */

  let vaultDbPromise = null;
  function openVaultDb() {
    if (!vaultDbPromise) {
      vaultDbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(VAULT_DB, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('keys')) db.createObjectStore('keys', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('secrets')) db.createObjectStore('secrets', { keyPath: 'name' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return vaultDbPromise;
  }

  function idbReq(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function getWebCryptoKey() {
    if (!crypto || !crypto.subtle) return null;
    const db = await openVaultDb();
    const tx = db.transaction('keys', 'readonly');
    const existing = await idbReq(tx.objectStore('keys').get('master'));
    if (existing && existing.key) return existing.key;

    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const wtx = db.transaction('keys', 'readwrite');
    await idbReq(wtx.objectStore('keys').put({ id: 'master', key }));
    return key;
  }

  async function webEncrypt(plaintext) {
    const key = await getWebCryptoKey();
    if (!key) throw new Error('WebCrypto unavailable');
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(plaintext);
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
    return { iv: Array.from(iv), data: Array.from(new Uint8Array(cipher)) };
  }

  async function webDecrypt(record) {
    const key = await getWebCryptoKey();
    if (!key) throw new Error('WebCrypto unavailable');
    const iv = new Uint8Array(record.iv);
    const data = new Uint8Array(record.data);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
    return new TextDecoder().decode(plain);
  }

  /* ---------------- Secret Vault API ---------------- */

  async function saveSecret(name, value) {
    if (!name) return false;
    const clean = String(value || '').trim();
    if (native()) {
      const ok = window.PDLNative.saveSecret(name, clean);
      logAudit(clean ? 'secret.save' : 'secret.delete', { key: name, backend: 'AndroidKeyStore' });
      return ok;
    }
    const db = await openVaultDb();
    if (!clean) {
      const tx = db.transaction('secrets', 'readwrite');
      await idbReq(tx.objectStore('secrets').delete(name));
      logAudit('secret.delete', { key: name, backend: 'WebCrypto' });
      return true;
    }
    const payload = await webEncrypt(clean);
    const tx = db.transaction('secrets', 'readwrite');
    await idbReq(tx.objectStore('secrets').put({ name, payload, updatedAt: Date.now() }));
    logAudit('secret.save', { key: name, backend: 'WebCrypto' });
    return true;
  }

  async function getSecret(name) {
    if (!name) return '';
    if (native()) {
      return window.PDLNative.getSecret(name) || '';
    }
    try {
      const db = await openVaultDb();
      const tx = db.transaction('secrets', 'readonly');
      const rec = await idbReq(tx.objectStore('secrets').get(name));
      if (!rec || !rec.payload) return '';
      return await webDecrypt(rec.payload);
    } catch {
      return '';
    }
  }

  async function hasSecret(name) {
    if (!name) return false;
    if (native()) return !!window.PDLNative.hasSecret(name);
    try {
      const db = await openVaultDb();
      const tx = db.transaction('secrets', 'readonly');
      const rec = await idbReq(tx.objectStore('secrets').get(name));
      return !!(rec && rec.payload);
    } catch {
      return false;
    }
  }

  async function deleteSecret(name) {
    return saveSecret(name, '');
  }

  async function listSecretKeys() {
    if (native()) {
      try { return JSON.parse(window.PDLNative.listSecretKeys() || '[]'); } catch { return []; }
    }
    try {
      const db = await openVaultDb();
      const tx = db.transaction('secrets', 'readonly');
      const all = await idbReq(tx.objectStore('secrets').getAllKeys());
      return Array.isArray(all) ? all : [];
    } catch {
      return [];
    }
  }

  async function clearSecrets() {
    if (native()) {
      window.PDLNative.clearVault();
    } else {
      try {
        const db = await openVaultDb();
        const tx = db.transaction('secrets', 'readwrite');
        await idbReq(tx.objectStore('secrets').clear());
      } catch { /* ignore */ }
    }
    logAudit('secret.clear_all', {});
  }

  function vaultBackendLabel() {
    if (native()) {
      try {
        const info = JSON.parse(window.PDLNative.getPlatformInfo() || '{}');
        return info.keystore || 'AndroidKeyStore-AES256-GCM';
      } catch {
        return 'AndroidKeyStore-AES256-GCM';
      }
    }
    return crypto && crypto.subtle ? 'WebCrypto AES-GCM (IndexedDB)' : 'Unavailable';
  }

  /* ---------------- Secret Redaction ---------------- */

  const SECRET_PATTERNS = [
    /\bsk-[A-Za-z0-9_-]{16,}\b/g,
    /\bsk-or-v1-[A-Za-z0-9]{16,}\b/g,
    /\bAIza[0-9A-Za-z_-]{20,}\b/g,
    /\bghp_[A-Za-z0-9]{20,}\b/g,
    /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
    /\bhf_[A-Za-z0-9]{20,}\b/g,
    /\bAKIA[0-9A-Z]{16}\b/g,
    /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g
  ];

  function redactSecrets(text) {
    let out = String(text || '');
    for (const re of SECRET_PATTERNS) {
      out = out.replace(re, '[REDACTED_SECRET]');
    }
    return out;
  }

  function detectSecrets(text) {
    const hits = [];
    const lines = String(text || '').split('\n');
    lines.forEach((line, idx) => {
      for (const re of SECRET_PATTERNS) {
        re.lastIndex = 0;
        if (re.test(line)) {
          hits.push({ line: idx + 1, sample: line.trim().slice(0, 60) });
        }
      }
    });
    return hits;
  }

  /* ---------------- Audit Log ---------------- */

  function getAuditLog() {
    try {
      const list = JSON.parse(localStorage.getItem(AUDIT_KEY) || '[]');
      return Array.isArray(list) ? list : [];
    } catch { return []; }
  }

  function logAudit(event, detail = {}) {
    try {
      const list = getAuditLog();
      list.unshift({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), at: Date.now(), event, detail });
      if (list.length > 200) list.length = 200;
      localStorage.setItem(AUDIT_KEY, JSON.stringify(list));
    } catch { /* ignore */ }
  }

  function clearAuditLog() {
    try { localStorage.removeItem(AUDIT_KEY); } catch { /* ignore */ }
  }

  /* ---------------- Theme ---------------- */

  function getTheme() {
    try { return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'; } catch { return 'dark'; }
  }

  function setTheme(theme) {
    const next = theme === 'light' ? 'light' : 'dark';
    try { localStorage.setItem(THEME_KEY, next); } catch { /* ignore */ }
    document.documentElement.classList.toggle('theme-light', next === 'light');
    if (native() && typeof window.PDLNative.setSystemTheme === 'function') {
      try { window.PDLNative.setSystemTheme(next === 'dark'); } catch { /* ignore */ }
    }
    window.dispatchEvent(new CustomEvent('pdl:theme-change', { detail: { theme: next } }));
    return next;
  }

  /* ---------------- Project Files & History ---------------- */

  let fsDbPromise = null;
  function openFsDb() {
    if (!fsDbPromise) {
      fsDbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(FS_DB, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('files')) {
            const store = db.createObjectStore('files', { keyPath: 'id' });
            store.createIndex('projectId', 'projectId', { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return fsDbPromise;
  }

  let histDbPromise = null;
  function openHistoryDb() {
    if (!histDbPromise) {
      histDbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(HISTORY_DB, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('snapshots')) {
            const store = db.createObjectStore('snapshots', { keyPath: 'id' });
            store.createIndex('fileKey', 'fileKey', { unique: false });
            store.createIndex('projectId', 'projectId', { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return histDbPromise;
  }

  function validateProjectPath(path) {
    const raw = String(path == null ? '' : path);
    if (!raw.trim()) throw new Error('Invalid path: path is required');
    if (/[\x00-\x1f\x7f]/.test(raw)) throw new Error('Invalid path: control characters are not allowed');
    if (raw.includes('\\')) throw new Error('Invalid path: backslashes are not allowed');
    if (/^[A-Za-z]:[\\/]/.test(raw) || /^[A-Za-z]:$/.test(raw)) throw new Error('Invalid path: drive paths are not allowed');
    if (raw.startsWith('//')) throw new Error('Invalid path: UNC paths are not allowed');
    if (raw.startsWith('/') || raw === '~' || raw.startsWith('~/')) throw new Error('Invalid path: absolute paths are not allowed');

    const normalized = raw.replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/\/+/g, '/').replace(/\/$/, '');
    if (!normalized || normalized === '.') throw new Error('Invalid path: path is required');
    const parts = normalized.split('/');
    if (parts.some((part) => !part || part === '.' || part === '..')) {
      throw new Error('Invalid path: parent traversal is not allowed');
    }
    return normalized;
  }

  async function listProjectFiles(projectId) {
    const db = await openFsDb();
    const tx = db.transaction('files', 'readonly');
    const files = await idbReq(tx.objectStore('files').index('projectId').getAll(projectId));
    return (files || []).sort((a, b) => a.path.localeCompare(b.path));
  }

  async function writeProjectFile(projectId, path, content, { encoding = 'utf8', isDir = false, source = 'user' } = {}) {
    const clean = validateProjectPath(path);
    const db = await openFsDb();
    const id = `${projectId}::${clean}`;

    // Save history snapshot if overwriting existing utf8 text file
    const rtx = db.transaction('files', 'readonly');
    const existing = await idbReq(rtx.objectStore('files').get(id));
    if (existing && !existing.isDir && existing.encoding === 'utf8' && existing.content !== content) {
      await recordFileHistory(projectId, clean, existing.content, source);
    }

    const record = {
      id,
      projectId,
      path: clean,
      content: content == null ? '' : content,
      encoding,
      isDir: !!isDir,
      updatedAt: Date.now()
    };
    const wtx = db.transaction('files', 'readwrite');
    await idbReq(wtx.objectStore('files').put(record));

    logAudit('file.write', {
      projectId: String(projectId || ''),
      path: clean,
      isDir: !!isDir,
      encoding,
      source: String(source || 'user'),
      bytes: typeof record.content === 'string' ? record.content.length : 0
    });

    // Update project updatedAt
    try {
      const list = JSON.parse(localStorage.getItem(PROJECTS_KEY) || '[]');
      const p = list.find((item) => item.id === projectId);
      if (p) {
        p.updatedAt = Date.now();
        localStorage.setItem(PROJECTS_KEY, JSON.stringify(list));
      }
    } catch { /* ignore */ }
    return record;
  }

  async function deleteProjectFile(projectId, path) {
    const clean = validateProjectPath(path);
    const db = await openFsDb();
    const id = `${projectId}::${clean}`;
    const tx = db.transaction('files', 'readwrite');
    await idbReq(tx.objectStore('files').delete(id));
    logAudit('file.delete', { projectId: String(projectId || ''), path: clean });
  }

  async function recordFileHistory(projectId, path, content, source = 'edit') {
    try {
      const db = await openHistoryDb();
      const fileKey = `${projectId}::${path}`;
      const rtx = db.transaction('snapshots', 'readonly');
      const existing = await idbReq(rtx.objectStore('snapshots').index('fileKey').getAll(fileKey));
      const sorted = (existing || []).sort((a, b) => b.at - a.at);
      if (sorted[0] && sorted[0].content === content) return;
      const wtx = db.transaction('snapshots', 'readwrite');
      const store = wtx.objectStore('snapshots');
      await idbReq(store.put({
        id: `${fileKey}::${Date.now()}::${Math.random().toString(36).slice(2, 6)}`,
        fileKey,
        projectId,
        path,
        content,
        source,
        at: Date.now()
      }));
      // Keep max 20 snapshots per file
      if (sorted.length >= 20) {
        for (const old of sorted.slice(19)) {
          await idbReq(store.delete(old.id));
        }
      }
    } catch { /* ignore */ }
  }

  async function listFileHistory(projectId, path) {
    try {
      const db = await openHistoryDb();
      const tx = db.transaction('snapshots', 'readonly');
      const list = await idbReq(tx.objectStore('snapshots').index('fileKey').getAll(`${projectId}::${path}`));
      return (list || []).sort((a, b) => b.at - a.at);
    } catch {
      return [];
    }
  }

  /* ---------------- Diff & Export ---------------- */

  function computeLineDiff(beforeText, afterText) {
    const a = String(beforeText || '').split('\n');
    const b = String(afterText || '').split('\n');
    const m = a.length;
    const n = b.length;

    // Fallback for huge files to avoid O(m*n) memory spike
    if (m * n > 250000) {
      const ops = [];
      const max = Math.max(m, n);
      for (let i = 0; i < max; i += 1) {
        if (i < m && i < n && a[i] === b[i]) ops.push({ type: 'eq', line: a[i], aLine: i + 1, bLine: i + 1 });
        else {
          if (i < m) ops.push({ type: 'del', line: a[i], aLine: i + 1 });
          if (i < n) ops.push({ type: 'add', line: b[i], bLine: i + 1 });
        }
      }
      return ops;
    }

    const dp = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
    for (let i = m - 1; i >= 0; i -= 1) {
      for (let j = n - 1; j >= 0; j -= 1) {
        dp[i][j] = a[i] === b[j] ? 1 + dp[i + 1][j + 1] : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    const ops = [];
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (a[i] === b[j]) {
        ops.push({ type: 'eq', line: a[i], aLine: i + 1, bLine: j + 1 });
        i += 1; j += 1;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        ops.push({ type: 'del', line: a[i], aLine: i + 1 });
        i += 1;
      } else {
        ops.push({ type: 'add', line: b[j], bLine: j + 1 });
        j += 1;
      }
    }
    while (i < m) { ops.push({ type: 'del', line: a[i], aLine: i + 1 }); i += 1; }
    while (j < n) { ops.push({ type: 'add', line: b[j], bLine: j + 1 }); j += 1; }
    return ops;
  }

  function renderDiffHtml(beforeText, afterText, { maxLines = 180 } = {}) {
    const ops = computeLineDiff(beforeText, afterText);
    const changed = new Set();
    ops.forEach((op, idx) => {
      if (op.type !== 'eq') {
        for (let k = Math.max(0, idx - 2); k <= Math.min(ops.length - 1, idx + 2); k += 1) {
          changed.add(k);
        }
      }
    });
    if (!changed.size) return '<div class="diff-empty">No line changes</div>';

    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const rows = [];
    let skipped = false;
    let count = 0;
    for (let idx = 0; idx < ops.length; idx += 1) {
      if (!changed.has(idx)) {
        if (!skipped) { rows.push('<div class="diff-hunk">···</div>'); skipped = true; }
        continue;
      }
      skipped = false;
      const op = ops[idx];
      const prefix = op.type === 'add' ? '+' : op.type === 'del' ? '-' : ' ';
      rows.push(`<div class="diff-line diff-${op.type}"><span class="diff-sig">${prefix}</span><code>${esc(op.line)}</code></div>`);
      count += 1;
      if (count >= maxLines) {
        rows.push(`<div class="diff-hunk">… truncated (${ops.length - idx} more lines)</div>`);
        break;
      }
    }
    return `<div class="diff-box">${rows.join('')}</div>`;
  }

  function base64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  }

  function bytesToBase64(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function downloadBytes(filename, mimeType, bytes) {
    if (native() && typeof window.PDLNative.exportFile === 'function') {
      return window.PDLNative.exportFile(filename, mimeType, bytesToBase64(bytes));
    }
    const blob = new Blob([bytes], { type: mimeType || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return true;
  }

  function installApkBytes(filename, bytes) {
    if (native() && typeof window.PDLNative.installApk === 'function') {
      return window.PDLNative.installApk(filename || 'app.apk', bytesToBase64(bytes));
    }
    return false;
  }

  async function exportProjectZip(projectId, projectName = 'project') {
    if (!window.PDL_EDITOR || !window.PDL_EDITOR.fflate) {
      throw new Error('ZIP library not loaded');
    }
    const files = await listProjectFiles(projectId);
    const map = {};
    for (const f of files) {
      if (f.isDir) continue;
      map[f.path] = f.encoding === 'base64'
        ? base64ToBytes(f.content || '')
        : window.PDL_EDITOR.fflate.strToU8(f.content || '');
    }
    const zipped = window.PDL_EDITOR.fflate.zipSync(map, { level: 6 });
    const slug = String(projectName || 'project').toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-|-$/g, '') || 'project';
    downloadBytes(`${slug}.zip`, 'application/zip', zipped);
    logAudit('project.export_zip', { projectId, files: Object.keys(map).length });
    return zipped.length;
  }

  async function httpFetch(url, { method = 'GET', headers = {}, body = undefined } = {}) {
    try {
      const res = await fetch(url, { method, headers, body });
      const text = await res.text();
      return { ok: res.ok, status: res.status, body: text };
    } catch (err) {
      if (native() && typeof window.PDLNative.nativeHttp === 'function') {
        const raw = window.PDLNative.nativeHttp(url, method, JSON.stringify(headers || {}), body || '');
        return JSON.parse(raw);
      }
      throw err;
    }
  }

  function loadProjects() {
    try {
      const list = JSON.parse(localStorage.getItem(PROJECTS_KEY) || '[]');
      return Array.isArray(list) ? list : [];
    } catch { return []; }
  }

  function saveProjects(list) {
    try { localStorage.setItem(PROJECTS_KEY, JSON.stringify(list)); } catch { /* ignore */ }
  }

  function loadSettings() {
    try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'); } catch { return {}; }
  }

  function saveSettings(patch) {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...loadSettings(), ...patch })); } catch { /* ignore */ }
  }

  // Apply saved theme immediately
  setTheme(getTheme());

  window.PDLVault = {
    isNative: native,
    vaultBackendLabel,
    saveSecret,
    getSecret,
    hasSecret,
    deleteSecret,
    listSecretKeys,
    clearSecrets,
    redactSecrets,
    detectSecrets,
    getAuditLog,
    logAudit,
    clearAuditLog,
    getTheme,
    setTheme,
    listProjectFiles,
    writeProjectFile,
    deleteProjectFile,
    recordFileHistory,
    listFileHistory,
    computeLineDiff,
    renderDiffHtml,
    base64ToBytes,
    bytesToBase64,
    downloadBytes,
    installApkBytes,
    exportProjectZip,
    httpFetch,
    loadProjects,
    saveProjects,
    loadSettings,
    saveSettings
  };
})();
