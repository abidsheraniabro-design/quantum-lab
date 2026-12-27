/* Quantum Lab — xterm.js terminal + WebSocket execution backend */
(function () {
  'use strict';

  const CONFIG_KEY = 'pdl.term.config.v1';
  const HISTORY_KEY = 'pdl.term.history.v1';
  const TOKEN_SECRET = 'pdl.terminal.token';
  const MAX_HISTORY = 120;

  const runtime = {
    ready: false,
    started: false,
    term: null,
    fit: null,
    ws: null,
    status: 'local',
    config: { url: '', token: '' },
    tokenReady: false,
    projectId: null,
    localCwd: '/',
    remoteCwd: '.',
    line: '',
    history: [],
    historyIndex: 0,
    running: false,
    pendingId: null,
    queue: null,
    manualClose: false,
    connectTimer: null,
    lastChar: '\n',
    resizeObserver: null,
    native: {
      available: false,
      installed: false,
      installing: false,
      running: false,
      starting: false,
      stopping: false,
      percent: 0,
      message: '',
      status: null,
      syncTimer: null,
      pendingCommands: new Map(),
      lastCols: 0,
      lastRows: 0,
      decoder: null,
      encoder: null,
      commandChain: null
    }
  };

  const LOCAL_META = new Set(['help', 'clear', 'cls', 'backend', 'connect', 'disconnect', 'reconnect', 'history', 'projects', 'use', 'pwd', 'ls', 'dir', 'cd', 'cat', 'type', 'grep', 'touch', 'mkdir', 'rm', 'echo', 'linux', 'ubuntu', 'install-linux', 'linux-install']);
  const DOCTOR_COMMANDS = new Set(['git', 'gh', 'node', 'eval', 'test', 'doctor', 'export', 'tree']);
  const INTERACTIVE_COMMANDS = new Set(['nano', 'vi', 'vim', 'nvim', 'less', 'more', 'top', 'htop', 'ssh', 'tmux', 'screen', 'python', 'python3', 'node', 'bash', 'sh', 'zsh']);

  function $(selector) { return document.querySelector(selector); }
  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const value = JSON.parse(raw);
      return value == null ? fallback : value;
    } catch { return fallback; }
  }

  function saveHistory() {
    runtime.history = runtime.history.slice(-MAX_HISTORY);
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(runtime.history)); } catch { /* ignore */ }
  }

  function loadConfig() {
    const cfg = readJson(CONFIG_KEY, null);
    runtime.config = {
      url: cfg && typeof cfg.url === 'string' ? cfg.url : '',
      token: ''
    };
    runtime.history = readJson(HISTORY_KEY, []);
    if (!Array.isArray(runtime.history)) runtime.history = [];

    const legacyToken = cfg && typeof cfg.token === 'string' ? cfg.token : '';
    const hydrate = async () => {
      try {
        if (legacyToken) {
          // One-time migration: move old plaintext tokens into the encrypted vault.
          await window.PDLVault.saveSecret(TOKEN_SECRET, legacyToken);
          runtime.config.token = legacyToken;
          saveConfig();
        } else {
          runtime.config.token = await window.PDLVault.getSecret(TOKEN_SECRET);
        }
      } catch { runtime.config.token = legacyToken || ''; }
      runtime.tokenReady = true;
      if (runtime.started && runtime.status === 'local' && runtime.config.url && runtime.config.token) {
        connect({ silent: true });
      }
    };
    if (window.PDLVault) hydrate();
    else runtime.tokenReady = true;
  }

  function saveConfig() {
    // Only the URL is persisted here; the token lives in the encrypted vault.
    try { localStorage.setItem(CONFIG_KEY, JSON.stringify({ url: runtime.config.url })); } catch { /* ignore */ }
  }

  /* ---------------------- bundled Linux (PRoot) ------------------------ */

  function nativeClient() {
    return window.PDLNative && typeof window.PDLNative.linuxStatus === 'function'
      ? window.PDLNative : null;
  }

  function refreshNativeStatus() {
    const client = nativeClient();
    if (!client) {
      runtime.native.available = false;
      updateLinuxButton();
      return runtime.native;
    }
    const pendingInstall = runtime.native.installing;
    try {
      const status = JSON.parse(client.linuxStatus() || '{}');
      runtime.native.status = status;
      runtime.native.available = !!status.available;
      runtime.native.installed = !!status.installed;
      // The bridge may not have observed the install request yet; keep the
      // local pending flag until install-done/install-error clears it.
      runtime.native.installing = !!status.installing || pendingInstall;
      if (!runtime.native.starting && !runtime.native.stopping) {
        runtime.native.running = !!status.running;
      }
    } catch (error) {
      runtime.native.available = false;
      runtime.native.status = null;
    }
    updateLinuxButton();
    return runtime.native;
  }

  function updateLinuxButton() {
    const btn = $('#termLinuxBtn');
    if (!btn) return;
    if (!nativeClient()) { btn.hidden = true; return; }
    btn.hidden = false;
    const n = runtime.native;
    if (n.installing) {
      btn.textContent = `Linux ${n.percent || 0}%`;
      btn.classList.add('is-on');
      btn.title = n.message || 'Installing Ubuntu 24.04…';
      return;
    }
    if (n.starting) {
      btn.textContent = 'Linux …';
      btn.classList.add('is-on');
      btn.title = 'Starting the Ubuntu shell';
      return;
    }
    if (runtime.status === 'linux' || n.running) {
      btn.textContent = 'Linux · on';
      btn.classList.add('is-on');
      btn.title = 'Ubuntu 24.04 is running — tap to manage';
      return;
    }
    btn.classList.remove('is-on');
    btn.textContent = n.installed ? 'Linux' : 'Install Linux';
    btn.title = n.installed ? 'Start the bundled Ubuntu terminal' : 'Install the bundled Ubuntu runtime';
  }

  function bytesToBase64(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function base64ToBytes(value) {
    const binary = atob(String(value || ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function base64ToText(value) {
    try {
      return new TextDecoder('utf-8').decode(base64ToBytes(value));
    } catch {
      return '';
    }
  }

  function writeNativeData(base64) {
    const n = runtime.native;
    if (!n.decoder) n.decoder = new TextDecoder('utf-8');
    const text = n.decoder.decode(base64ToBytes(base64), { stream: true });
    if (text) write(text);
  }

  async function syncNativeWorkspace({ quiet = false } = {}) {
    const client = nativeClient();
    if (!client || !runtime.native.installed) return null;
    const active = project();
    const files = await projectFiles();
    try {
      client.linuxSetProject(active ? active.id : '');
      const raw = client.linuxSyncWorkspace(active ? active.id : '', JSON.stringify(files || []));
      const result = JSON.parse(raw || '{}');
      if (!quiet) {
        if (result.ok) printLine(`Synced ${result.files || 0} project file(s) to /workspace`, dim(''));
        else printLine('Workspace sync failed: ' + (result.error || 'unknown error'), red());
      }
      return result;
    } catch (error) {
      if (!quiet) printLine('Workspace sync failed: ' + (error.message || String(error)), red());
      return null;
    }
  }

  function scheduleNativeSync() {
    if (!runtime.native.installed || !runtime.native.running) return;
    clearTimeout(runtime.native.syncTimer);
    runtime.native.syncTimer = setTimeout(() => {
      syncNativeWorkspace({ quiet: true }).catch(() => {});
    }, 500);
  }

  function project() {
    const projects = window.PDLVault ? window.PDLVault.loadProjects() : [];
    if (runtime.projectId) {
      const found = projects.find((p) => p.id === runtime.projectId);
      if (found) return found;
    }
    return projects[0] || null;
  }

  function projectFiles() {
    const active = project();
    if (!active) return Promise.resolve([]);
    return window.PDLVault.listProjectFiles(active.id).catch(() => []);
  }

  /* ------------------------------ writing ------------------------------ */

  function write(data) {
    if (!runtime.term || data == null || data === '') return;
    const text = String(data);
    runtime.lastChar = text[text.length - 1];
    runtime.term.write(text);
  }

  function newlineIfNeeded() {
    if (runtime.lastChar !== '\n' && runtime.lastChar !== '\r') write('\r\n');
  }

  function paint(code, text) {
    const open = `\x1b[38;5;${code}m`;
    return text == null || text === '' ? open : `${open}${text}\x1b[0m`;
  }
  function dim(text) { return paint(245, text); }
  function green(text) { return paint(114, text); }
  function blue(text) { return paint(111, text); }
  function red(text) { return paint(203, text); }
  function yellow(text) { return paint(221, text); }

  function printLine(text, color) {
    newlineIfNeeded();
    write((color || '') + text + '\x1b[0m\r\n');
  }

  function promptLabel() {
    if (runtime.status === 'connected') {
      return `${green('remote')}:${blue(runtime.remoteCwd || '.')}$ `;
    }
    const active = project();
    const name = active ? active.name.replace(/\s+/g, '-').toLowerCase() : 'no-project';
    return `${green('pdl')}:${blue(name + ':' + runtime.localCwd)}$ `;
  }

  function prompt() {
    write('\r\n' + promptLabel());
    runtime.lastChar = ' ';
  }

  function banner() {
    write(
      `${green('Quantum Lab')} ${dim('Terminal · xterm.js')}\r\n` +
      `${dim('Local project shell works offline. Type "linux" to run real Ubuntu 24.04 (bash, apt, python3, node, npm) on this device.')}\r\n` +
      `${dim('Type "help" for commands, "backend" to connect an optional WebSocket server.')}\r\n`
    );
    runtime.lastChar = '\n';
  }

  /* ------------------------------ status ------------------------------- */

  const STATUS_LABEL = {
    local: 'Local project shell',
    linux: 'Ubuntu 24.04 · PRoot',
    connecting: 'Connecting…',
    connected: 'Backend connected',
    error: 'Backend unreachable'
  };

  function setStatus(status, detail) {
    runtime.status = status;
    const dot = $('#termDot');
    const label = $('#termStatus');
    if (dot) {
      dot.className = 'term-dot ' + status;
      dot.title = detail || STATUS_LABEL[status] || status;
    }
    if (label) {
      const host = runtime.config.url ? runtime.config.url.replace(/^wss?:\/\//, '').split('/')[0] : '';
      label.textContent = detail || `${STATUS_LABEL[status] || status}${status === 'connected' && host ? ' · ' + host : ''}`;
    }
    const connectBtn = $('#termBackendBtn');
    if (connectBtn) {
      connectBtn.textContent = status === 'connected' ? 'Backend · on' : 'Backend';
      connectBtn.classList.toggle('is-on', status === 'connected');
    }
    updateLinuxButton();
  }

  /* --------------------------- websocket layer -------------------------- */

  function connect({ silent = false } = {}) {
    const url = runtime.config.url.trim();
    const token = runtime.config.token.trim();
    if (!url || !token) {
      if (!silent) openBackendSheet();
      return;
    }
    if (!/^wss?:\/\//i.test(url)) {
      printLine('Backend URL must start with ws:// or wss://', red());
      return;
    }
    if (location.protocol === 'https:' && url.startsWith('ws://') && !/^ws:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/i.test(url)) {
      printLine('This page is HTTPS, so browsers block insecure ws:// backends. Use wss:// or a 127.0.0.1 tunnel.', red());
      return;
    }

    disconnect({ quiet: true });
    stopNative({ quiet: true });
    runtime.manualClose = false;
    setStatus('connecting');

    let socket;
    try {
      socket = new WebSocket(url);
    } catch (error) {
      setStatus('error');
      printLine(`Could not open WebSocket: ${error.message}`, red());
      return;
    }
    runtime.ws = socket;

    runtime.connectTimer = setTimeout(() => {
      if (runtime.ws === socket && runtime.status === 'connecting') {
        try { socket.close(); } catch { /* ignore */ }
        setStatus('error');
        printLine('Connection timed out. Is the backend running and reachable?', red());
        promptIfIdle();
      }
    }, 10000);

    socket.addEventListener('open', () => {
      clearTimeout(runtime.connectTimer);
      try { socket.send(JSON.stringify({ type: 'auth', token })); } catch { /* ignore */ }
    });

    socket.addEventListener('message', (event) => {
      let message;
      try { message = JSON.parse(String(event.data)); } catch { return; }
      handleMessage(message);
    });

    socket.addEventListener('close', () => {
      clearTimeout(runtime.connectTimer);
      const wasConnected = runtime.status === 'connected';
      runtime.ws = null;
      runtime.running = false;
      runtime.pendingId = null;
      if (runtime.manualClose) {
        setStatus('local');
        return;
      }
      if (runtime.status !== 'error') setStatus('local');
      if (wasConnected) {
        printLine('Backend disconnected. Local project shell is active again.', yellow());
        promptIfIdle();
      }
    });

    socket.addEventListener('error', () => {
      if (runtime.status === 'connecting') {
        setStatus('error');
        newlineIfNeeded();
        write(red('Could not reach ' + url) + '\r\n');
        write(dim('Check the URL, the token, and that the server is running. Tap "Backend" for setup.') + '\r\n');
        promptIfIdle();
      }
    });
  }

  function disconnect({ quiet = false } = {}) {
    runtime.manualClose = true;
    clearTimeout(runtime.connectTimer);
    if (runtime.ws) {
      try { runtime.ws.close(); } catch { /* ignore */ }
      runtime.ws = null;
    }
    runtime.running = false;
    runtime.pendingId = null;
    setStatus('local');
    if (!quiet) printLine('Backend disconnected.', yellow());
  }

  function sendRun(line) {
    const socket = runtime.ws;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      printLine('Backend is not connected. Run "connect", or use local commands.', red());
      prompt();
      return;
    }
    const id = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    runtime.pendingId = id;
    runtime.running = true;
    try {
      socket.send(JSON.stringify({ type: 'run', id, command: line }));
    } catch (error) {
      runtime.running = false;
      printLine('Send failed: ' + error.message, red());
      prompt();
    }
  }

  function handleMessage(message) {
    if (message.type === 'ready') {
      clearTimeout(runtime.connectTimer);
      runtime.remoteCwd = message.cwd || '.';
      setStatus('connected');
      printLine(`Connected. Workspace: ${runtime.remoteCwd}`, green());
      const total = (message.commands || []).length;
      write(dim(`Allowed: git, npm, node, python3, ls, cat… (${total} commands)`) + dim(' · Type "help" for the local cheat-sheet.') + '\r\n');
      if (runtime.queue) {
        const line = runtime.queue;
        runtime.queue = null;
        sendRun(line);
      } else {
        promptIfIdle();
      }
      return;
    }
    if (message.type === 'chunk') {
      if (runtime.pendingId && message.id && message.id !== runtime.pendingId) return;
      write(message.data || '');
      return;
    }
    if (message.type === 'exit') {
      if (runtime.pendingId && message.id && message.id !== runtime.pendingId) return;
      if (message.cwd) runtime.remoteCwd = message.cwd;
      runtime.running = false;
      runtime.pendingId = null;
      if (message.code) printLine(`[exit ${message.code}]`, yellow());
      prompt();
      return;
    }
    if (message.type === 'error') {
      if (message.id && runtime.pendingId && message.id !== runtime.pendingId) return;
      if (!message.id && !runtime.pendingId) {
        setStatus('error');
        printLine(message.message || 'Backend error.', red());
        if (!runtime.running) promptIfIdle();
        return;
      }
      runtime.running = false;
      runtime.pendingId = null;
      printLine(message.message || 'Backend error.', red());
      prompt();
      return;
    }
  }

  function promptIfIdle() {
    if (!runtime.running) prompt();
  }

  /* --------------------- native Ubuntu terminal ------------------------ */

  function waitForNative(timeout = 25000) {
    return new Promise((resolve, reject) => {
      const deadline = Date.now() + timeout;
      const tick = () => {
        if (runtime.native.running) { resolve(); return; }
        if (!runtime.native.starting && !runtime.native.installing) {
          reject(new Error('The Ubuntu session did not start'));
          return;
        }
        if (Date.now() > deadline) {
          reject(new Error('Timed out while starting Ubuntu'));
          return;
        }
        setTimeout(tick, 120);
      };
      tick();
    });
  }

  async function startNative() {
    const client = nativeClient();
    if (!client) {
      printLine('The native Linux runtime is only available in the Android APK.', yellow());
      return;
    }
    refreshNativeStatus();
    if (runtime.native.starting) {
      printLine('Ubuntu is already starting…', dim(''));
      return;
    }
    if (runtime.native.installing) {
      printLine('Ubuntu is still installing. Wait for it to finish.', yellow());
      openLinuxSheet();
      return;
    }
    if (runtime.native.running && runtime.status === 'linux') {
      runtime.term?.focus();
      fitNow();
      return;
    }
    if (!runtime.native.installed) {
      printLine('Ubuntu is not installed yet. The APK bundles it locally — no download needed.', yellow());
      openLinuxSheet();
      return;
    }

    disconnect({ quiet: true });
    runtime.native.starting = true;
    runtime.native.stopping = false;
    updateLinuxButton();
    setStatus('connecting', 'Starting Ubuntu 24.04…');
    newlineIfNeeded();
    write(dim('Starting Ubuntu 24.04 under PRoot…') + '\r\n');

    try {
      await syncNativeWorkspace({ quiet: true });
      const cols = Math.max(20, Math.min(400, runtime.term ? runtime.term.cols : 80));
      const rows = Math.max(6, Math.min(200, runtime.term ? runtime.term.rows : 24));
      runtime.native.lastCols = cols;
      runtime.native.lastRows = rows;
      client.linuxStart(cols, rows);
    } catch (error) {
      runtime.native.starting = false;
      setStatus('local');
      printLine('Could not start Ubuntu: ' + (error.message || String(error)), red());
      prompt();
    }
  }

  function stopNative({ quiet = false } = {}) {
    const client = nativeClient();
    if (!client) return;
    const n = runtime.native;
    if (!n.running && !n.starting) {
      if (runtime.status === 'linux') setStatus('local');
      return;
    }
    n.stopping = true;
    n.starting = false;
    n.running = false;
    try { client.linuxStop(); } catch { /* ignore */ }
    if (!quiet) printLine('Closing the Ubuntu session…', yellow());
    setStatus('local');
    updateLinuxButton();
  }

  function printNativeStatus() {
    if (!nativeClient()) {
      printLine('Native Linux is only available in the Android APK.', yellow());
      return;
    }
    const n = refreshNativeStatus();
    const st = n.status || {};
    printLine('Bundled Linux runtime', green());
    printLine('  Runtime      ' + dim('Ubuntu 24.04 LTS · arm64 · PRoot'));
    printLine('  Installed    ' + (n.installed ? green('yes') : yellow('no')));
    printLine('  Running      ' + (n.running ? green('yes') : dim('no')));
    printLine('  Architecture ' + dim(String(st.arch || 'unknown')));
    if (n.installed) printLine('  Disk usage   ' + dim(compact(Number(st.size) || 0)));
    if (n.installing) printLine('  Progress     ' + yellow(`${n.percent || 0}% ${n.message || ''}`));
    printLine('  Start        ' + dim('linux'), '');
    printLine('  Manage       ' + dim('install-linux'), '');
  }

  function paintLinuxProgress() {
    const n = runtime.native;
    const bar = $('#linuxProgressBar');
    const text = $('#linuxProgressText');
    if (bar) bar.style.width = `${n.percent || 0}%`;
    if (text) text.textContent = n.message || 'Extracting Ubuntu…';
    const label = $('#termStatus');
    if (label && !n.running && runtime.status !== 'connected' && n.installing) {
      label.textContent = `Installing Linux · ${n.percent || 0}%`;
    }
  }

  function openLinuxSheet() {
    if (!nativeClient()) {
      printLine('Native Linux is only available in the Android APK.', yellow());
      return;
    }
    if (!window.PDLShell?.openSheet) return;
    const n = refreshNativeStatus();
    const st = n.status || {};
    const arch = String(st.arch || '');
    const supported = !arch || /arm64|aarch64/i.test(arch);
    const installedSize = compact(Number(st.size) || 0);
    let body = '<p class="lede">A real Ubuntu 24.04 arm64 userland runs inside this app with PRoot — no root, no Termux, no remote server.</p>';

    if (!supported) {
      body += `<div class="linux-warn">This device reports <code>${esc(arch)}</code>. The bundled Ubuntu runtime is built for arm64 devices only.</div>`;
    } else if (n.installing) {
      body += `
        <div class="linux-progress">
          <div class="linux-bar"><span id="linuxProgressBar" style="width:${n.percent || 0}%"></span></div>
          <p id="linuxProgressText">${esc(n.message || 'Extracting Ubuntu 24.04…')}</p>
        </div>
        <p class="fine">Keep the app open while the userland is extracted. This happens once.</p>`;
    } else if (n.installed) {
      body += `
        <div class="linux-facts">
          <div><span>Runtime</span><b>Ubuntu 24.04 LTS · arm64</b></div>
          <div><span>Shell</span><b>bash · real PTY</b></div>
          <div><span>Tools</span><b>python3 · node 18 · npm · apt</b></div>
          <div><span>Disk</span><b>${installedSize} installed</b></div>
          <div><span>Workspace</span><b>/workspace</b></div>
        </div>
        <div class="btn-row">
          <button class="btn primary" id="linuxStartBtn" type="button">${n.running ? 'Focus Ubuntu terminal' : 'Open Ubuntu terminal'}</button>
          <button class="btn ghost" id="linuxStopBtn" type="button"${n.running ? '' : ' disabled'}>Stop</button>
        </div>
        <div class="btn-row">
          <button class="btn ghost" id="linuxSyncBtn" type="button">Sync project files</button>
          <button class="btn ghost danger" id="linuxReinstallBtn" type="button">Reinstall</button>
        </div>
        <p class="fine">Project files are copied one-way into <code>/workspace</code> so bash, Python and npm can build them. Reinstalling erases packages you added with apt.</p>`;
    } else {
      body += `
        <div class="linux-facts">
          <div><span>Bundled</span><b>Ubuntu 24.04 LTS · arm64</b></div>
          <div><span>Includes</span><b>bash · python3 · node 18 · npm · apt</b></div>
          <div><span>Installed size</span><b>≈ 300 MB (one-time extraction)</b></div>
          <div><span>Download</span><b>none — it ships inside the APK</b></div>
        </div>
        <button class="btn primary full" id="linuxInstallBtn" type="button"${supported ? '' : ' disabled'}>Install Linux runtime</button>
        <p class="fine">Extraction uses app-private storage and takes a few minutes. Root and Termux are not required.</p>`;
    }

    window.PDLShell.openSheet('Linux runtime', body);

    $('#linuxInstallBtn')?.addEventListener('click', () => {
      runtime.native.installing = true;
      runtime.native.percent = 0;
      runtime.native.message = 'Preparing the Linux runtime…';
      updateLinuxButton();
      openLinuxSheet();
      try { window.PDLNative.linuxInstall('i' + Date.now().toString(36)); }
      catch (error) {
        runtime.native.installing = false;
        updateLinuxButton();
        printLine('Install could not start: ' + (error.message || String(error)), red());
      }
    });
    $('#linuxStartBtn')?.addEventListener('click', () => {
      window.PDLShell.closeSheet();
      startNative().catch((error) => printLine(error.message || String(error), red()));
    });
    $('#linuxStopBtn')?.addEventListener('click', () => {
      window.PDLShell.closeSheet();
      stopNative();
    });
    $('#linuxSyncBtn')?.addEventListener('click', async () => {
      const res = await syncNativeWorkspace();
      if (res?.ok) window.PDLShell.closeSheet();
    });
    $('#linuxReinstallBtn')?.addEventListener('click', (event) => {
      const btn = event.currentTarget;
      if (btn.dataset.confirm !== '1') {
        btn.dataset.confirm = '1';
        btn.textContent = 'Tap again to erase';
        setTimeout(() => {
          if (btn.isConnected) { btn.dataset.confirm = ''; btn.textContent = 'Reinstall'; }
        }, 4000);
        return;
      }
      runtime.native.installing = true;
      runtime.native.percent = 0;
      runtime.native.message = 'Erasing the previous runtime…';
      updateLinuxButton();
      openLinuxSheet();
      try { window.PDLNative.linuxReset('r' + Date.now().toString(36)); }
      catch (error) {
        runtime.native.installing = false;
        updateLinuxButton();
        printLine('Reinstall could not start: ' + (error.message || String(error)), red());
      }
    });
  }

  function runNativeStreamCommand(command, { onChunk = null, timeoutMs = 600000 } = {}) {
    let reqId = '';
    const promise = new Promise((resolve, reject) => {
      const client = nativeClient();
      if (!client || typeof client.linuxRunStreamCommand !== 'function') {
        reject(new Error('Native streaming runner is only available in the Android APK'));
        return;
      }
      refreshNativeStatus();
      if (!runtime.native.installed) {
        reject(new Error('Install the Linux runtime first'));
        return;
      }
      reqId = 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const timer = setTimeout(() => {
        runtime.native.pendingCommands.delete(reqId);
        try { client.linuxCancelCommand?.(reqId); } catch { /* ignore */ }
        reject(new Error('Command timed out'));
      }, timeoutMs);
      runtime.native.pendingCommands.set(reqId, { resolve, reject, timer, onChunk });
      try {
        client.linuxRunStreamCommand(String(command || ''), reqId);
      } catch (error) {
        clearTimeout(timer);
        runtime.native.pendingCommands.delete(reqId);
        reject(error);
      }
    });
    promise.requestId = reqId;
    promise.cancel = () => {
      if (!reqId) return;
      try { nativeClient()?.linuxCancelCommand?.(reqId); } catch { /* ignore */ }
    };
    return promise;
  }

  function installLinuxRuntime() {
    const client = nativeClient();
    if (!client) return false;
    runtime.native.installing = true;
    runtime.native.percent = 0;
    runtime.native.message = 'Preparing the Linux runtime…';
    updateLinuxButton();
    try {
      client.linuxInstall('i' + Date.now().toString(36));
      return true;
    } catch (error) {
      runtime.native.installing = false;
      updateLinuxButton();
      return false;
    }
  }

  function assertSafeArgv(argv, { allowNewlines = false } = {}) {
    if (!Array.isArray(argv) || !argv.length) throw new Error('argv must be a non-empty array');
    const controlRe = allowNewlines ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/ : /[\x00-\x1f\x7f]/;
    return argv.map((arg, i) => {
      if (typeof arg !== 'string') throw new TypeError(`argv[${i}] must be a string`);
      if (arg.includes('\0')) throw new Error(`argv[${i}] contains a NUL byte`);
      if (controlRe.test(arg)) throw new Error(`argv[${i}] contains disallowed control characters`);
      return arg;
    });
  }

  function assertSafeEnv(env) {
    const clean = {};
    for (const [key, value] of Object.entries(env || {})) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) throw new Error(`Invalid environment key: ${key}`);
      if (/^(PATH|HOME|LD_PRELOAD|LD_LIBRARY_PATH|PROOT_.*)$/.test(key)) {
        throw new Error(`Environment key not allowed: ${key}`);
      }
      const val = String(value);
      if (val.includes('\0') || /[\x00-\x1f\x7f]/.test(val)) {
        throw new Error(`Environment value for ${key} contains control characters`);
      }
      clean[key] = val;
    }
    return clean;
  }

  function runNativeStreamArgv(argv, { onChunk = null, timeoutMs = 600000, env = {}, allowNewlines = false, stdinText = null, keepStdinOpen = false } = {}) {
    let cleanArgs;
    let cleanEnv;
    try {
      cleanArgs = assertSafeArgv(argv, { allowNewlines });
      cleanEnv = assertSafeEnv(env);
    } catch (error) {
      return Promise.reject(error);
    }
    let reqId = '';
    const promise = new Promise((resolve, reject) => {
      const client = nativeClient();
      if (!client || typeof client.linuxRunStreamArgv !== 'function') {
        reject(new Error('Native argv streaming runner is only available in the Android APK'));
        return;
      }
      refreshNativeStatus();
      if (!runtime.native.installed) {
        reject(new Error('Install the Linux runtime first'));
        return;
      }
      reqId = 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const timer = setTimeout(() => {
        runtime.native.pendingCommands.delete(reqId);
        try { client.linuxCancelCommand?.(reqId); } catch { /* ignore */ }
        reject(new Error('Command timed out'));
      }, timeoutMs);
      runtime.native.pendingCommands.set(reqId, { resolve, reject, timer, onChunk });
      try {
        client.linuxRunStreamArgv(
          cleanArgs[0],
          JSON.stringify(cleanArgs.slice(1)),
          JSON.stringify(cleanEnv),
          keepStdinOpen ? null : (stdinText == null ? '' : String(stdinText)),
          reqId
        );
      } catch (error) {
        clearTimeout(timer);
        runtime.native.pendingCommands.delete(reqId);
        reject(error);
      }
    });
    promise.requestId = reqId;
    promise.cancel = () => {
      if (!reqId) return;
      try { nativeClient()?.linuxCancelCommand?.(reqId); } catch { /* ignore */ }
    };
    promise.writeStdin = (text) => {
      if (!reqId) return Promise.reject(new Error('No active request'));
      const client = nativeClient();
      if (!client || typeof client.linuxRunStreamWrite !== 'function') {
        return Promise.reject(new Error('Interactive stdin is not available in this APK build'));
      }
      try {
        return Promise.resolve(client.linuxRunStreamWrite(reqId, String(text ?? '')));
      } catch (e) {
        return Promise.reject(e);
      }
    };
    promise.closeStdin = () => {
      if (!reqId) return;
      try { nativeClient()?.linuxRunStreamCloseStdin?.(reqId); } catch { /* ignore */ }
    };
    return promise;
  }

  function runArgvChecked(argv, { timeoutMs = 150000, env = {}, allowNewlines = false, stdinText = null } = {}) {
    let cleanArgs;
    let cleanEnv;
    try {
      cleanArgs = assertSafeArgv(argv, { allowNewlines });
      cleanEnv = assertSafeEnv(env);
    } catch (error) {
      return Promise.reject(error);
    }
    return new Promise((resolve, reject) => {
      const client = nativeClient();
      if (!client || typeof client.linuxRunArgvCommand !== 'function') {
        reject(new Error('Native argv runner is only available in the Android APK'));
        return;
      }
      refreshNativeStatus();
      if (!runtime.native.installed) {
        reject(new Error('Install the Linux runtime first'));
        return;
      }
      const id = 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const timer = setTimeout(() => {
        runtime.native.pendingCommands.delete(id);
        reject(new Error('Command timed out'));
      }, timeoutMs);
      runtime.native.pendingCommands.set(id, { resolve, reject, timer });
      try {
        client.linuxRunArgvCommand(
          cleanArgs[0],
          JSON.stringify(cleanArgs.slice(1)),
          JSON.stringify(cleanEnv),
          stdinText == null ? '' : String(stdinText),
          id
        );
      } catch (error) {
        clearTimeout(timer);
        runtime.native.pendingCommands.delete(id);
        reject(error);
      }
    });
  }

  function runNativeCommand(command) {
    return new Promise((resolve, reject) => {
      const client = nativeClient();
      if (!client) { reject(new Error('Native Linux is only available in the Android APK')); return; }
      refreshNativeStatus();
      if (!runtime.native.installed) { reject(new Error('Install the Linux runtime in the Terminal tab first')); return; }
      const id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const timer = setTimeout(() => {
        runtime.native.pendingCommands.delete(id);
        reject(new Error('Command timed out after 150 seconds'));
      }, 150000);
      runtime.native.pendingCommands.set(id, { resolve, reject, timer });
      try {
        client.linuxRunCommand(String(command || ''), id);
      } catch (error) {
        clearTimeout(timer);
        runtime.native.pendingCommands.delete(id);
        reject(error);
      }
    });
  }

  function runCommand(command, options) {
    const previous = runtime.native.commandChain || Promise.resolve();
    const task = previous.catch(() => {}).then(() => runCommandNow(command, options));
    runtime.native.commandChain = task.catch(() => {});
    return task;
  }

  async function runCommandNow(command, { echo = true } = {}) {
    if (!nativeClient()) throw new Error('Native Linux is only available in the Android APK');
    refreshNativeStatus();
    if (!runtime.native.installed) {
      openLinuxSheet();
      throw new Error('Install the Linux runtime from the Terminal tab, then run the command again');
    }
    try { nativeClient().linuxSetProject(project() ? project().id : ''); } catch { /* ignore */ }
    if (!runtime.native.running) {
      startNative();
      await waitForNative();
    }
    if (echo) {
      newlineIfNeeded();
      write(green('linux$ ') + String(command) + '\r\n');
    }
    const result = await runNativeCommand(command);
    if (result.output) {
      newlineIfNeeded();
      write(result.output.replace(/\r?\n/g, '\r\n'));
      if (!/\r?\n$/.test(result.output)) write('\r\n');
    }
    if (result.truncated) printLine('[output truncated at 1 MB]', yellow());
    if (result.code !== 0) printLine(`[exit ${result.code}]`, yellow());
    return result;
  }

  async function handleLinuxCommand(rest) {
    const sub = String(rest || '').trim().toLowerCase();
    if (sub === 'stop' || sub === 'exit' || sub === 'close') { stopNative(); return; }
    if (sub === 'status') { printNativeStatus(); return; }
    if (sub === 'install' || sub === 'setup' || sub === 'reinstall') { openLinuxSheet(); return; }
    if (sub === 'sync') {
      if (!runtime.native.installed) { printLine('Install the Linux runtime first.', yellow()); return; }
      await syncNativeWorkspace();
      return;
    }
    await startNative();
  }

  function onNativeEvent(event, rawPayload) {
    let payload = {};
    try { payload = JSON.parse(rawPayload || '{}'); } catch { /* ignore */ }
    const n = runtime.native;

    if (event === 'terminal-bridge-status') {
      // Expose the native bridge state to the Settings UI and diagnostics.
      window.dispatchEvent(new CustomEvent('ql:terminal-bridge-event', { detail: { event, payload } }));
      return;
    }
    if (event === 'install-progress') {
      n.installing = true;
      n.percent = Math.max(0, Math.min(100, Number(payload.percent) || 0));
      n.message = String(payload.message || 'Extracting Ubuntu…');
      updateLinuxButton();
      paintLinuxProgress();
      window.dispatchEvent(new CustomEvent('ql:linux-event', { detail: { event, payload } }));
      return;
    }
    if (event === 'install-done') {
      n.installing = false;
      n.percent = 100;
      refreshNativeStatus();
      updateLinuxButton();
      if ($('#sheetTitle')?.textContent === 'Linux runtime') window.PDLShell?.closeSheet?.();
      printLine('Ubuntu 24.04 is installed. Starting the shell…', green());
      startNative().catch((error) => printLine(error.message || String(error), red()));
      window.dispatchEvent(new CustomEvent('ql:linux-event', { detail: { event, payload } }));
      return;
    }
    if (event === 'install-error') {
      n.installing = false;
      updateLinuxButton();
      const message = payload.message || 'Linux installation failed';
      printLine(message, red());
      if ($('#linuxProgressBar')) openLinuxSheet();
      window.dispatchEvent(new CustomEvent('ql:linux-event', { detail: { event, payload } }));
      return;
    }
    if (event === 'term-start') {
      n.starting = false;
      n.stopping = false;
      n.running = true;
      n.installed = true;
      n.decoder = new TextDecoder('utf-8');
      n.encoder = new TextEncoder();
      setStatus('linux');
      updateLinuxButton();
      fitNow();
      runtime.term?.focus();
      return;
    }
    if (event === 'term-data') {
      if (payload.b64) writeNativeData(payload.b64);
      return;
    }
    if (event === 'term-exit') {
      const wasStopping = n.stopping;
      n.starting = false;
      n.stopping = false;
      n.running = false;
      if (n.decoder) { try { n.decoder.decode(); } catch { /* ignore */ } }
      n.decoder = null;
      n.encoder = null;
      setStatus('local');
      updateLinuxButton();
      newlineIfNeeded();
      if (!wasStopping) {
        const code = payload.code;
        printLine(code == null || code === 0
          ? 'Ubuntu session ended.'
          : `Ubuntu session ended (exit ${code}).`, code == null || code === 0 ? dim('') : yellow(''));
      }
      prompt();
      return;
    }
    if (event === 'term-error') {
      n.starting = false;
      n.running = false;
      setStatus('local');
      updateLinuxButton();
      printLine(payload.message || 'The Ubuntu session failed to start.', red());
      prompt();
      return;
    }
    if (event === 'cli-line' || event === 'cli-exit') {
      window.dispatchEvent(new CustomEvent('ql:cli-event', { detail: { event, payload } }));
      return;
    }
    if (event === 'cmd-chunk') {
      const pending = n.pendingCommands.get(payload.id);
      if (pending && typeof pending.onChunk === 'function') {
        try { pending.onChunk(String(payload.text || '')); } catch { /* ignore */ }
      }
      return;
    }
    if (event === 'cmd-done') {
      const pending = n.pendingCommands.get(payload.id);
      if (!pending) return;
      clearTimeout(pending.timer);
      n.pendingCommands.delete(payload.id);
      if (payload.error) {
        pending.reject(new Error(payload.error));
        return;
      }
      pending.resolve({
        code: Number(payload.code),
        output: base64ToText(payload.b64 || ''),
        truncated: !!payload.truncated,
        ms: Number(payload.ms) || 0
      });
    }
  }

  window.PDLLinux = { onEvent: onNativeEvent };

  /* --------------------------- local shell ----------------------------- */

  function compact(value) {
    if (value < 1024) return value + 'B';
    if (value < 1024 * 1024) return (value / 1024).toFixed(1) + 'K';
    return (value / 1024 / 1024).toFixed(1) + 'M';
  }

  function splitLocal(line) {
    const out = [];
    let current = '';
    let quote = null;
    let escaped = false;
    for (const ch of line) {
      if (escaped) { current += ch; escaped = false; continue; }
      if (ch === '\\' && quote !== '\'') { escaped = true; continue; }
      if (quote) {
        if (ch === quote) quote = null;
        else current += ch;
        continue;
      }
      if (ch === '"' || ch === '\'') { quote = ch; continue; }
      if (ch === ' ' || ch === '\t') {
        if (current) { out.push(current); current = ''; }
        continue;
      }
      current += ch;
    }
    if (current) out.push(current);
    return out;
  }

  function normalizePath(base, target) {
    const raw = String(target == null ? '' : target).replace(/\\/g, '/');
    const start = raw.startsWith('/') ? [] : String(base || '/').split('/').filter(Boolean);
    for (const segment of raw.split('/')) {
      if (!segment || segment === '.') continue;
      if (segment === '..') start.pop();
      else start.push(segment);
    }
    return '/' + start.join('/');
  }

  function helpText() {
    printLine('Local project shell', green());
    const rows = [
      ['ls [path]', 'list project files'],
      ['cd <path>', 'change the virtual project directory'],
      ['cat <path>', 'print a project file'],
      ['grep <text>', 'search every text file'],
      ['touch <path>', 'create an empty file'],
      ['mkdir <path>', 'create a folder entry'],
      ['rm <path>', 'delete a project file'],
      ['echo <text>', 'print text'],
      ['projects / use <n>', 'list or switch projects'],
      ['git status', 'real local changes vs the GitHub baseline'],
      ['node <file.js>', 'run JS in the isolated sandbox'],
      ['test / doctor', 'run the test suite or static scan'],
      ['linux', 'start real Ubuntu 24.04 bash (PRoot)'],
      ['linux status / stop', 'inspect or close the Ubuntu session'],
      ['install-linux', 'install the bundled Ubuntu runtime'],
      ['clear', 'clear the screen'],
      ['backend', 'configure the WebSocket server'],
      ['connect / disconnect', 'manage the backend connection']
    ];
    for (const [cmd, desc] of rows) printLine('  ' + cmd.padEnd(22) + dim(desc));
    printLine('With Ubuntu installed, other commands run non-interactively in /workspace: npm install, python3 app.py, apt update…', dim(''));
    printLine('Backend-only: git clone/commit/push with host tools, npx, pip, java, gradle…', dim(''));
    printLine('This phone bridge: bundled terminal-server.mjs at /root/.quantum-lab/terminal-server.mjs auto-starts when servers.mode is local. External backend: run backend to connect.', yellow());
  }

  async function runLocal(line, parts) {
    const cmd = (parts[0] || '').toLowerCase();
    const args = parts.slice(1);
    const active = project();

    if (cmd === 'help') { helpText(); return; }
    if (cmd === 'history') {
      runtime.history.slice(-30).forEach((item, index) => printLine(String(index + 1).padStart(3) + '  ' + item));
      return;
    }
    if (cmd === 'projects') {
      const projects = window.PDLVault.loadProjects();
      if (!projects.length) { printLine('No projects yet. Create one in the Projects tab.', yellow()); return; }
      projects.forEach((item, index) => printLine(`${item.id === (active && active.id) ? '*' : ' '} ${index + 1}. ${item.name}  ${dim(item.id)}`));
      printLine('Switch with: use <number|name>', dim(''));
      return;
    }
    if (cmd === 'use') {
      const query = args.join(' ').trim();
      if (!query) { printLine('Usage: use <number|name|id>', red()); return; }
      const projects = window.PDLVault.loadProjects();
      const index = Number(query);
      const found = Number.isInteger(index) && index >= 1 && index <= projects.length
        ? projects[index - 1]
        : projects.find((p) => p.id === query || p.name.toLowerCase() === query.toLowerCase());
      if (!found) { printLine('Project not found: ' + query, red()); return; }
      runtime.projectId = found.id;
      runtime.localCwd = '/';
      printLine(`Switched to ${found.name}`, green());
      return;
    }

    if (!active) {
      printLine('No project selected. Create one in the Projects tab, then run "projects".', yellow());
      return;
    }

    if (DOCTOR_COMMANDS.has(cmd)) {
      if (!window.PDLDoctor?.execCommand) { printLine('Local command engine unavailable.', red()); return; }
      const rows = await window.PDLDoctor.execCommand(active.id, line);
      const colors = { error: red(), warn: yellow(), info: green(), muted: dim() };
      for (const row of rows || []) {
        const text = typeof row === 'string' ? row : row.text;
        printLine(text, colors[row.level] || '');
      }
      return;
    }

    if (!LOCAL_META.has(cmd)) {
      if (nativeClient() && runtime.native.installed) {
        if (INTERACTIVE_COMMANDS.has(cmd) && parts.length === 1) {
          printLine(`"${cmd}" needs the interactive Ubuntu shell. Type "linux" first, then run it there.`, yellow());
          return;
        }
        try {
          await runCommand(trimmed, { echo: false });
        } catch (error) {
          printLine(error && error.message ? error.message : String(error), red());
        }
        return;
      }
      printLine(`"${cmd}" needs the execution backend (real git/npm/python).`, yellow());
      printLine('Install the bundled Ubuntu runtime with "linux", or tap "Backend" to connect a server.', dim(''));
      if (runtime.config.url) {
        runtime.queue = line;
        connect({ silent: true });
      }
      return;
    }

    const files = await projectFiles();
    const byPath = new Map(files.filter((f) => !f.isDir).map((f) => [f.path, f]));

    if (cmd === 'pwd') { printLine('/workspace/' + active.name.replace(/\s+/g, '-').toLowerCase() + runtime.localCwd); return; }

    if (cmd === 'ls' || cmd === 'dir') {
      const target = normalizePath(runtime.localCwd, args[0] || '.');
      const prefix = target === '/' ? '' : target.slice(1) + '/';
      const entries = new Map();
      for (const file of files) {
        if (!file.path.startsWith(prefix)) continue;
        const rest = file.path.slice(prefix.length);
        if (!rest) continue;
        const slash = rest.indexOf('/');
        if (slash >= 0) entries.set(rest.slice(0, slash) + '/', 'dir');
        else if (file.isDir) entries.set(rest + '/', 'dir');
        else entries.set(rest, `${compact((file.content || '').length)}${file.encoding === 'base64' ? ' bin' : ''}`);
      }
      if (!entries.size) { printLine('(empty)', dim('')); return; }
      for (const [name, meta] of [...entries.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
        if (meta === 'dir') printLine(blue(name));
        else printLine(name + '  ' + dim(meta));
      }
      return;
    }

    if (cmd === 'cd') {
      const target = normalizePath(runtime.localCwd, args[0] || '/');
      if (target === '/') { runtime.localCwd = '/'; printLine('/', dim('')); return; }
      const prefix = target.slice(1) + '/';
      const exists = files.some((f) => (f.isDir && f.path === target.slice(1)) || f.path.startsWith(prefix));
      if (!exists) { printLine('No such directory: ' + target, red()); return; }
      runtime.localCwd = target;
      printLine(target, dim(''));
      return;
    }

    if (cmd === 'cat' || cmd === 'type') {
      if (!args[0]) { printLine('Usage: cat <path>', red()); return; }
      const target = normalizePath(runtime.localCwd, args[0]).slice(1);
      const file = byPath.get(target);
      if (!file) { printLine('No such file: ' + target, red()); return; }
      if (file.encoding === 'base64') { printLine(`[binary file: ${file.path}]`, yellow()); return; }
      newlineIfNeeded();
      write((file.content || '').replace(/\r?\n/g, '\r\n'));
      if (!/\r?\n$/.test(file.content || '')) write('\r\n');
      return;
    }

    if (cmd === 'grep') {
      const query = args.join(' ').trim();
      if (!query) { printLine('Usage: grep <text>', red()); return; }
      let hits = 0;
      for (const file of byPath.values()) {
        if (file.encoding !== 'utf8') continue;
        (file.content || '').split('\n').forEach((ln, index) => {
          if (ln.toLowerCase().includes(query.toLowerCase())) {
            hits += 1;
            if (hits <= 100) printLine(`${file.path}:${index + 1}: ${ln.trim()}`);
          }
        });
      }
      if (!hits) printLine('No matches.', dim(''));
      else if (hits > 100) printLine(`… ${hits - 100} more matches`, dim(''));
      return;
    }

    if (cmd === 'touch') {
      if (!args[0]) { printLine('Usage: touch <path>', red()); return; }
      const target = normalizePath(runtime.localCwd, args[0]).slice(1);
      await window.PDLVault.writeProjectFile(active.id, target, '', { source: 'terminal' });
      window.dispatchEvent(new CustomEvent('pdl:workspace-reload', { detail: { projectId: active.id } }));
      printLine('Created ' + target, green());
      return;
    }

    if (cmd === 'mkdir') {
      if (!args[0]) { printLine('Usage: mkdir <path>', red()); return; }
      const target = normalizePath(runtime.localCwd, args[0]).slice(1);
      await window.PDLVault.writeProjectFile(active.id, target, '', { isDir: true, source: 'terminal' });
      window.dispatchEvent(new CustomEvent('pdl:workspace-reload', { detail: { projectId: active.id } }));
      printLine('Created folder ' + target, green());
      return;
    }

    if (cmd === 'rm') {
      const recursive = args.includes('-r') || args.includes('-rf');
      const targetArg = args.find((a) => !a.startsWith('-'));
      if (!targetArg) { printLine('Usage: rm <path>  (rm -r <folder>)', red()); return; }
      const target = normalizePath(runtime.localCwd, targetArg).slice(1);
      const exact = files.find((f) => f.path === target);
      const children = files.filter((f) => f.path.startsWith(target + '/'));
      if (!exact && !children.length) { printLine('No such file: ' + target, red()); return; }
      if ((exact?.isDir || children.length) && !recursive) {
        printLine(target + ' is a directory. Use: rm -r ' + target, yellow());
        return;
      }
      for (const file of [exact, ...children].filter(Boolean)) {
        await window.PDLVault.deleteProjectFile(active.id, file.path);
      }
      window.dispatchEvent(new CustomEvent('pdl:workspace-reload', { detail: { projectId: active.id } }));
      printLine('Removed ' + target, green());
      return;
    }

    if (cmd === 'echo') { printLine(args.join(' ')); return; }
  }

  /* ------------------------------ command ------------------------------ */

  async function execute(rawLine, { echo = false } = {}) {
    const line = String(rawLine == null ? '' : rawLine).replace(/[\r\n]+$/, '');
    if (!line.trim()) { prompt(); return; }
    if (runtime.running) {
      printLine('A command is already running. Wait for it or press Ctrl+C.', yellow());
      return;
    }
    if (echo) {
      newlineIfNeeded();
      write(line + '\r\n');
      runtime.lastChar = '\n';
    }
    runtime.line = '';

    const trimmed = line.trim();
    const cmd = trimmed.split(/\s+/)[0].toLowerCase();
    const rest = trimmed.slice(cmd.length).trim();

    runtime.history.push(trimmed);
    runtime.historyIndex = runtime.history.length;
    saveHistory();

    if (cmd === 'clear' || cmd === 'cls') {
      runtime.term.clear();
      runtime.term.write('\x1b[2J\x1b[H');
      runtime.lastChar = '\n';
      prompt();
      return;
    }
    if (cmd === 'backend') { openBackendSheet(); return; }
    if (cmd === 'linux' || cmd === 'ubuntu') { await handleLinuxCommand(rest); return; }
    if (cmd === 'install-linux' || cmd === 'linux-install') { openLinuxSheet(); return; }
    if (cmd === 'connect') { connect(); return; }
    if (cmd === 'disconnect') { disconnect(); prompt(); return; }
    if (cmd === 'reconnect') { connect(); return; }

    // A connected backend runs everything except the meta commands above.
    if (runtime.status === 'connected' && runtime.ws && runtime.ws.readyState === WebSocket.OPEN) {
      sendRun(trimmed);
      return;
    }

    const parts = splitLocal(trimmed);
    try {
      await runLocal(trimmed, parts);
    } catch (error) {
      printLine(error && error.message ? error.message : String(error), red());
    }
    // runLocal may have queued this line for a backend that is still connecting.
    if (runtime.queue && runtime.status !== 'connected') return;
    if (runtime.native.starting || runtime.status === 'linux') return;
    prompt();
  }

  function runShellLine() {
    if (runtime.running) {
      printLine('A command is already running. Press Ctrl+C to cancel.', yellow());
      return;
    }
    const line = runtime.line;
    runtime.line = '';
    write('\r\n');
    execute(line).catch((error) => {
      printLine(error && error.message ? error.message : String(error), red());
      prompt();
    });
  }

  /* ----------------------------- line input ---------------------------- */

  function handleData(data) {
    if (!runtime.term) return;
    if (runtime.status === 'linux') {
      const client = nativeClient();
      if (client && runtime.native.running) {
        if (!runtime.native.encoder) runtime.native.encoder = new TextEncoder();
        try { client.linuxWrite(bytesToBase64(runtime.native.encoder.encode(data))); }
        catch { /* session is closing */ }
      }
      return;
    }
    if (runtime.native.starting) return;
    if (runtime.running) {
      if (data === '\x03') {
        write('^C\r\n');
        const id = runtime.pendingId;
        runtime.running = false;
        runtime.pendingId = null;
        if (runtime.ws && runtime.ws.readyState === WebSocket.OPEN) {
          try { runtime.ws.send(JSON.stringify({ type: 'cancel', id })); } catch { /* ignore */ }
        }
        prompt();
      }
      return;
    }

    let i = 0;
    while (i < data.length) {
      const ch = data[i];

      if (ch === '\x1b') {
        const seq = data.slice(i, i + 3);
        if (seq === '\x1b[A') {
          if (runtime.history.length) {
            runtime.historyIndex = Math.max(0, Math.min(runtime.historyIndex, runtime.history.length) - 1);
            replaceLine(runtime.history[runtime.historyIndex] || '');
          }
          i += 3;
          continue;
        }
        if (seq === '\x1b[B') {
          runtime.historyIndex = Math.min(runtime.history.length, runtime.historyIndex + 1);
          replaceLine(runtime.history[runtime.historyIndex] || '');
          i += 3;
          continue;
        }
        if (seq === '\x1b[C' || seq === '\x1b[D') { i += 3; continue; }
        i += 1;
        continue;
      }

      if (ch === '\r' || ch === '\n') {
        if (ch === '\n' && data[i - 1] === '\r') { i += 1; continue; }
        runShellLine();
        i += 1;
        continue;
      }
      if (ch === '\x7f' || ch === '\b') {
        if (runtime.line.length) {
          runtime.line = runtime.line.slice(0, -1);
          write('\b \b');
        }
        i += 1;
        continue;
      }
      if (ch === '\x03') {
        write('^C\r\n');
        runtime.line = '';
        prompt();
        i += 1;
        continue;
      }
      if (ch === '\x0c') {
        runtime.term.clear();
        runtime.term.write('\x1b[2J\x1b[H');
        runtime.lastChar = '\n';
        prompt();
        i += 1;
        continue;
      }
      if (ch === '\t') {
        const match = ['help', 'clear', 'ls', 'cd', 'cat', 'grep', 'pwd', 'git status', 'node', 'test', 'doctor', 'backend', 'connect', 'disconnect', 'projects', 'use']
          .find((candidate) => candidate.startsWith(runtime.line));
        if (match && match !== runtime.line) replaceLine(match);
        i += 1;
        continue;
      }
      const code = ch.charCodeAt(0);
      if (code < 32) { i += 1; continue; }
      runtime.line += ch;
      write(ch);
      i += 1;
    }
  }

  function replaceLine(next) {
    let backspaces = '';
    for (let i = 0; i < runtime.line.length; i += 1) backspaces += '\b \b';
    write(backspaces + next);
    runtime.line = next;
  }

  /* ------------------------------- sheets ------------------------------ */

  function openBackendSheet() {
    if (!window.PDLShell?.openSheet) return;
    const cfg = runtime.config;
    window.PDLShell.openSheet('Terminal backend', `
      <p class="lede">The local project shell runs offline, and the Android APK can run real <b>git, npm and python</b> on-device through the bundled Ubuntu runtime. With <b>This phone</b> selected, the APK copies the bundled <code>terminal-server.mjs</code> to <code>/root/.quantum-lab/terminal-server.mjs</code> and auto-starts the bridge (see Settings → Servers). The optional external WebSocket backend adds host-side tools on the web build (GitHub Pages is static, so it cannot execute processes by itself).</p>
      <div class="field">
        <label for="termUrl">WebSocket URL</label>
        <input id="termUrl" placeholder="wss://your-server.example.com/term" value="${esc(cfg.url)}" autocomplete="off" spellcheck="false" />
      </div>
      <div class="field">
        <label for="termToken">Access token</label>
        <input id="termToken" type="password" placeholder="${cfg.token ? 'Saved in the encrypted vault — leave blank to keep' : 'PDL_TERM_TOKEN value'}" autocomplete="off" spellcheck="false" />
      </div>
      <div class="btn-row">
        <button class="btn primary" id="termConnectBtn" type="button">Save &amp; connect</button>
        <button class="btn ghost" id="termDisconnectBtn" type="button">Disconnect</button>
      </div>
      <div class="term-setup">
        <div class="term-setup-head"><span>Run the server (external host)</span><button type="button" class="md-copy" data-copy-setup>Copy</button></div>
        <pre><code>PDL_TERM_TOKEN="your-secret" node server/terminal-server.mjs</code></pre>
        <p class="fine">On this phone the bundled server is <code>/root/.quantum-lab/terminal-server.mjs</code> and starts automatically for <b>This phone</b>.</p>
        <p class="fine">Bundled bridge runs at <code>ws://127.0.0.1:8787/term</code> with the vault token when <b>This phone</b> is selected. For an external server, run <code>node server/terminal-server.mjs</code> yourself and enter its <code>ws://</code> (desktop) or <code>wss://</code> host (Android). Android blocks plain <code>ws://</code> except on loopback, so use TLS for a remote backend.</p>
      </div>
      <p class="fine">Commands run inside the server's workspace with an allowlist, timeout and output cap. Keep the token private — anyone with it can run those commands.</p>
    `);

    $('#termConnectBtn')?.addEventListener('click', async () => {
      runtime.config.url = ($('#termUrl')?.value || '').trim();
      const typed = ($('#termToken')?.value || '').trim();
      if (typed) {
        runtime.config.token = typed;
        try { await window.PDLVault.saveSecret(TOKEN_SECRET, typed); }
        catch { printLine('Token kept for this session only; the encrypted vault rejected it.', yellow()); }
      }
      if (!runtime.config.url) {
        printLine('Enter the WebSocket URL (for example ws://127.0.0.1:7681/term).', red());
        return;
      }
      if (!runtime.config.token) {
        printLine('Enter the PDL_TERM_TOKEN value to connect.', red());
        return;
      }
      saveConfig();
      window.PDLShell.closeSheet();
      printLine('Connecting to ' + runtime.config.url + ' …', dim(''));
      connect();
    });
    $('#termDisconnectBtn')?.addEventListener('click', () => {
      window.PDLShell.closeSheet();
      disconnect();
      prompt();
    });
    $('#sheetBody [data-copy-setup]')?.addEventListener('click', async (event) => {
      const btn = event.currentTarget;
      try {
        await navigator.clipboard.writeText('PDL_TERM_TOKEN="your-secret" node server/terminal-server.mjs  # external host; APK bundled copy lives at /root/.quantum-lab/terminal-server.mjs');
        btn.textContent = 'Copied';
        setTimeout(() => { btn.textContent = 'Copy'; }, 1400);
      } catch { btn.textContent = 'Copy failed'; }
    });
  }

  /* -------------------------------- mount ------------------------------ */

  function displayPrefs() {
    try { return window.PDLSettings?.prefs?.().terminal || {}; } catch { return {}; }
  }

  function terminalTheme(name) {
    if (name === 'amber') {
      return {
        background: '#120c04', foreground: '#f4e3c3', cursor: '#ffb347', cursorAccent: '#120c04',
        selectionBackground: 'rgba(255, 179, 71, 0.28)', black: '#1a1006', red: '#ff8a65',
        green: '#ffd479', yellow: '#ffe0a3', blue: '#c9a26b', magenta: '#e6b980',
        cyan: '#ffcf8a', white: '#f4e3c3', brightBlack: '#6b5738', brightRed: '#ffab91',
        brightGreen: '#ffe4a3', brightYellow: '#fff0cc', brightBlue: '#d9b98a',
        brightMagenta: '#f0cfa8', brightCyan: '#ffdca8', brightWhite: '#fff8ec'
      };
    }
    if (name === 'mono') {
      return {
        background: '#08090b', foreground: '#e6e6e6', cursor: '#ffffff', cursorAccent: '#08090b',
        selectionBackground: 'rgba(255, 255, 255, 0.22)', black: '#1a1a1a', red: '#d4d4d4',
        green: '#e6e6e6', yellow: '#f0f0f0', blue: '#c8c8c8', magenta: '#dcdcdc',
        cyan: '#ededed', white: '#f7f7f7', brightBlack: '#6b6b6b', brightRed: '#efefef',
        brightGreen: '#f7f7f7', brightYellow: '#fafafa', brightBlue: '#e3e3e3',
        brightMagenta: '#f0f0f0', brightCyan: '#fbfbfb', brightWhite: '#ffffff'
      };
    }
    return {
      background: '#070b10',
      foreground: '#d8e0ea',
      cursor: '#3ddc97',
      cursorAccent: '#070b10',
      selectionBackground: 'rgba(61, 220, 151, 0.32)',
      black: '#0b1119',
      red: '#ff7b7b',
      green: '#3ddc97',
      yellow: '#ffd479',
      blue: '#7fb2ff',
      magenta: '#c792ea',
      cyan: '#67e8f9',
      white: '#d8e0ea',
      brightBlack: '#5b6777',
      brightRed: '#ff9b9b',
      brightGreen: '#7fe8bd',
      brightYellow: '#ffe4a3',
      brightBlue: '#a5c8ff',
      brightMagenta: '#e0b0ff',
      brightCyan: '#a5f3fc',
      brightWhite: '#f4f8fc'
    };
  }

  function applyDisplayPrefs(next) {
    const prefs = next || displayPrefs();
    const term = runtime.term;
    if (!term) return;
    try {
      if (Number(prefs.fontSize) > 0) term.options.fontSize = Number(prefs.fontSize);
      if (prefs.cursor) term.options.cursorStyle = prefs.cursor;
      term.options.cursorBlink = prefs.blink !== false;
      if (Number(prefs.scrollback) > 0) term.options.scrollback = Number(prefs.scrollback);
      term.options.theme = terminalTheme(prefs.palette);
      setTimeout(() => { try { fitNow(); } catch { /* ignore */ } }, 40);
    } catch { /* ignore */ }
  }

  async function saveBackend(url, token) {
    runtime.config.url = String(url || '').trim();
    const typed = String(token || '').trim();
    if (typed) {
      runtime.config.token = typed;
      try { await window.PDLVault.saveSecret(TOKEN_SECRET, typed); } catch { /* session only */ }
    }
    saveConfig();
    if (runtime.started && runtime.config.url && runtime.config.token) connect();
    return getConfig();
  }

  function getConfig() {
    return { url: runtime.config.url, token: runtime.config.token };
  }

  function initTerminal() {
    if (runtime.term) return true;
    const host = $('#xtermHost');
    const api = window.PDLXterm;
    if (!host || !api || typeof api.Terminal !== 'function') {
      if (host) {
        host.innerHTML = '<div class="term-fallback">xterm.js failed to load. Check your connection and reload.</div>';
      }
      return false;
    }

    const saved = displayPrefs();
    const term = new api.Terminal({
      convertEol: true,
      cursorBlink: saved.blink !== false,
      cursorStyle: saved.cursor || 'bar',
      fontFamily: 'ui-monospace, "SFMono-Regular", "JetBrains Mono", Menlo, Consolas, monospace',
      fontSize: Number(saved.fontSize) || 12.5,
      lineHeight: 1.28,
      letterSpacing: 0.1,
      scrollback: Number(saved.scrollback) || 4000,
      allowProposedApi: true,
      theme: terminalTheme(saved.palette)
    });

    const fit = new api.FitAddon();
    term.loadAddon(fit);
    term.open(host);
    try {
      const input = term.textarea;
      if (input) {
        input.setAttribute('autocapitalize', 'off');
        input.setAttribute('autocorrect', 'off');
        input.setAttribute('autocomplete', 'off');
        input.setAttribute('spellcheck', 'false');
        input.setAttribute('enterkeyhint', 'send');
      }
    } catch { /* ignore */ }
    term.onData(handleData);
    host.addEventListener('pointerdown', () => { try { term.focus(); } catch { /* ignore */ } });

    runtime.term = term;
    runtime.fit = fit;

    try {
      runtime.resizeObserver = new ResizeObserver(() => { fitNow(); });
      runtime.resizeObserver.observe(host);
    } catch { /* older browsers */ }

    return true;
  }

  function fitNow() {
    if (!runtime.fit || !runtime.term) return;
    if (!$('#view-terminal')?.classList.contains('is-active')) return;
    try { runtime.fit.fit(); } catch { /* not visible yet */ }
    const client = nativeClient();
    if (client && runtime.status === 'linux' && runtime.native.running) {
      const cols = runtime.term.cols;
      const rows = runtime.term.rows;
      if (cols !== runtime.native.lastCols || rows !== runtime.native.lastRows) {
        runtime.native.lastCols = cols;
        runtime.native.lastRows = rows;
        try { client.linuxResize(cols, rows); } catch { /* session is closing */ }
      }
    }
  }

  function start() {
    if (runtime.started) { fitNow(); runtime.term?.focus(); return; }
    if (!initTerminal()) return;
    runtime.started = true;
    fitNow();
    banner();
    const active = project();
    if (active) runtime.projectId = active.id;
    const n = refreshNativeStatus();
    if (n.running) {
      setStatus('linux');
      write(dim('Reattached to the running Ubuntu session.') + '\r\n');
      return;
    }
    if (n.installed && !n.running) {
      write(dim('Ubuntu 24.04 is installed. Tap "Linux" or type "linux" for a real shell.') + '\r\n');
    }
    if (runtime.config.url && runtime.tokenReady && runtime.config.token) {
      write(dim('Connecting to ' + runtime.config.url + ' …') + '\r\n');
      connect({ silent: true });
    } else {
      prompt();
    }
  }

  function open() {
    if (!runtime.ready) mount();
    start();
    setTimeout(fitNow, 60);
  }

  function mount() {
    if (runtime.ready) return;
    runtime.ready = true;
    loadConfig();
    setStatus('local');

    $('#termBackendBtn')?.addEventListener('click', () => openBackendSheet());
    $('#termLinuxBtn')?.addEventListener('click', () => openLinuxSheet());
    $('#termClearBtn')?.addEventListener('click', () => {
      if (!runtime.term) return;
      runtime.term.clear();
      runtime.term.write('\x1b[2J\x1b[H');
      runtime.lastChar = '\n';
      if (runtime.status === 'linux') return;
      prompt();
    });
    $('#termChips')?.addEventListener('click', (event) => {
      const chip = event.target.closest('[data-term-cmd]');
      if (!chip) return;
      if (runtime.status === 'linux') {
        const client = nativeClient();
        if (client && runtime.native.running) {
          if (!runtime.native.encoder) runtime.native.encoder = new TextEncoder();
          try { client.linuxWrite(bytesToBase64(runtime.native.encoder.encode(chip.dataset.termCmd + '\r'))); }
          catch { /* session is closing */ }
        }
        return;
      }
      if (runtime.running) { printLine('A command is already running.', yellow()); return; }
      printLine(chip.dataset.termCmd, dim(''));
      execute(chip.dataset.termCmd).catch((error) => {
        printLine(error.message || String(error), red());
        prompt();
      });
    });
    window.addEventListener('resize', () => fitNow());
    window.addEventListener('orientationchange', () => setTimeout(fitNow, 220));
    const onVisualViewportResize = () => fitNow();
    if (window.visualViewport && typeof window.visualViewport.addEventListener === 'function') {
      // The mobile keyboard resizes the visual viewport; refit the terminal.
      window.visualViewport.addEventListener('resize', onVisualViewportResize);
    }
    window.addEventListener('pdl:workspace-reload', scheduleNativeSync);
    refreshNativeStatus();
  }

  function getBufferText() {
    if (!runtime.term) return '';
    const buffer = runtime.term.buffer.active;
    const lines = [];
    for (let i = 0; i < buffer.length; i += 1) {
      const line = buffer.getLine(i);
      lines.push(line ? line.translateToString(true) : '');
    }
    return lines.join('\n');
  }

  window.PDLTerminal = {
    mount,
    open,
    connect,
    disconnect,
    execute: (line) => execute(line, { echo: true }),
    getBufferText,
    openBackendSheet,
    openLinuxSheet,
    startLinux: startNative,
    stopLinux: stopNative,
    installLinux: installLinuxRuntime,
    runNativeCommand,
    runNativeStreamCommand,
    runNativeStreamArgv,
    runArgvChecked,
    runCommand,
    syncWorkspace: syncNativeWorkspace,
    linuxStatus: refreshNativeStatus,
    getConfig,
    saveBackend,
    applyDisplayPrefs,
    setProject(projectId) {
      const next = projectId || null;
      if (runtime.native.running && next !== runtime.projectId) stopNative({ quiet: true });
      runtime.projectId = next;
      runtime.localCwd = '/';
      try { nativeClient()?.linuxSetProject(next || ''); } catch { /* ignore */ }
    },
    state() {
      return {
        status: runtime.status,
        connected: !!(runtime.ws && runtime.ws.readyState === WebSocket.OPEN),
        cwd: runtime.status === 'connected' ? runtime.remoteCwd : runtime.localCwd,
        running: runtime.running,
        projectId: project() ? project().id : null,
        url: runtime.config.url,
        linux: {
          available: runtime.native.available,
          installed: runtime.native.installed,
          installing: runtime.native.installing,
          running: runtime.native.running
        }
      };
    }
  };
})();
