/* Quantum Lab — AntiGem-style Browser Auth Harnesses, Dev Environment & GitHub Hub */
(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = (v = '') => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const HARNESS_META = [
    {
      id: 'gemini-cli',
      name: 'Gemini',
      badge: 'Gmail',
      plan: 'Free plan',
      pkg: '@google/gemini-cli',
      bin: 'gemini',
      envFlag: 'geminiCli',
      authFlag: 'geminiAuthed',
      fallbackProvider: 'gemini',
      accent: 'blue',
      pasteMode: true,
      authHint: 'Authenticates with your Google / Gmail account in the browser (no manual API key).'
    },
    {
      id: 'codex-cli',
      name: 'Codex',
      badge: 'CLI · OpenAI',
      plan: 'Free / Plus',
      pkg: '@openai/codex',
      bin: 'codex',
      envFlag: 'codexCli',
      authFlag: 'codexAuthed',
      fallbackProvider: null,
      accent: 'violet',
      codeLogin: true,
      deviceLogin: true,
      authHint: 'Authenticates with OpenAI / ChatGPT in the browser via device OAuth.'
    },
    {
      id: 'claude-cli',
      name: 'Claude Code',
      badge: 'CLI · Anthropic',
      plan: 'Pro / Max / API',
      pkg: '@anthropic-ai/claude-code',
      bin: 'claude',
      envFlag: 'claudeCli',
      authFlag: 'claudeAuthed',
      fallbackProvider: null,
      accent: 'amber',
      codeLogin: true,
      pasteMode: true,
      authHint: 'Authenticates with Anthropic Claude in the browser.'
    },
    {
      id: 'opencode-cli',
      name: 'OpenCode',
      badge: 'CLI · Agentic',
      plan: 'Open source',
      pkg: 'opencode-ai',
      bin: 'opencode',
      envFlag: 'opencodeCli',
      authFlag: 'opencodeCli',
      fallbackProvider: 'opencode',
      accent: 'green',
      noAuth: true,
      authHint: 'Open-source coding CLI inside your on-device Ubuntu environment. Uses a free model — no key or login required.'
    },
    {
      id: 'agy-cli',
      name: 'Antigravity',
      badge: 'CLI · Google',
      plan: 'Google account',
      pkg: '',
      bin: 'agy',
      envFlag: 'agyCli',
      authFlag: 'agyAuthed',
      fallbackProvider: null,
      accent: 'blue',
      installUrl: 'https://antigravity.google/cli/install.sh',
      codeLogin: true,
      pasteMode: true,
      authHint: 'Signs in with your Google account. The official installer runs inside the on-device Ubuntu environment.'
    }
  ];

  const runtime = {
    awaitingGitHubTokenUntil: 0,
    activeAuthStream: null,
    activeAuthId: '',
    activeEnvInstall: false,
    lastLog: ''
  };

  const ANY_CONTROL_RE = /[\x00-\x1f\x7f]/;
  const CONTROL_CHARS_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;
  const WIN_ENV_RE = /%[A-Za-z_][A-Za-z0-9_]*%/;
  const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

  function assertSafeArg(
    value,
    label = 'argument',
    { allowNewlines = false, rejectPercent = false, rejectQuotes = false, maxLength = 65536 } = {}
  ) {
    if (typeof value !== 'string') throw new TypeError(`${label} must be a string`);
    if (value.includes('\0')) throw new Error(`${label} contains a NUL byte`);
    const re = allowNewlines ? CONTROL_CHARS_RE : ANY_CONTROL_RE;
    if (re.test(value)) throw new Error(`${label} contains disallowed control characters`);
    if (value.length > maxLength) throw new Error(`${label} exceeds maximum length (${maxLength})`);
    if (rejectPercent && (value.includes('%') || WIN_ENV_RE.test(value))) {
      throw new Error(`${label} contains disallowed Windows % expansion syntax`);
    }
    if (rejectQuotes && /["'`]/.test(value)) throw new Error(`${label} contains disallowed embedded quotes`);
    return value;
  }

  function assertSafeModelId(model) {
    if (model == null || model === '') return '';
    const clean = assertSafeArg(String(model), 'model', {
      rejectPercent: true,
      rejectQuotes: true,
      maxLength: 200
    }).trim();
    if (!clean) return '';
    if (/[;&|`$<>\\]/.test(clean) || /\s/.test(clean)) {
      throw new Error('model contains disallowed characters');
    }
    return clean;
  }

  function assertSafeEnv(env) {
    const clean = {};
    for (const [key, value] of Object.entries(env || {})) {
      if (!ENV_KEY_RE.test(key)) throw new Error(`Invalid environment key: ${key}`);
      if (/^(PATH|HOME|LD_PRELOAD|LD_LIBRARY_PATH|PROOT_.*)$/.test(key)) {
        throw new Error(`Environment key not allowed: ${key}`);
      }
      const val = String(value);
      assertSafeArg(val, `env ${key}`, { rejectPercent: true, rejectQuotes: true, maxLength: 1024 });
      clean[key] = val;
    }
    return clean;
  }

  function validateArgv(argv, opts = {}) {
    if (!Array.isArray(argv) || !argv.length) throw new Error('argv must be a non-empty array');
    return argv.map((arg, i) => assertSafeArg(String(arg), `argv[${i}]`, { maxLength: 512 * 1024, ...opts }));
  }

  function streamArgv(argv, { onChunk = null, timeoutMs = 600000, env = {}, allowNewlines = false, stdinText = null, keepStdinOpen = false } = {}) {
    const safeArgv = validateArgv(argv, { allowNewlines });
    const safeEnv = assertSafeEnv(env);
    const runner = window.PDLTerminal?.runNativeStreamArgv;
    if (typeof runner !== 'function') throw new Error('Native argv streaming runner is only available in the Android APK');
    return runner.call(window.PDLTerminal, safeArgv, {
      onChunk,
      timeoutMs,
      env: safeEnv,
      allowNewlines,
      stdinText,
      keepStdinOpen
    });
  }

  function runArgvChecked(argv, { timeoutMs = 150000, env = {}, allowNewlines = false, stdinText = null } = {}) {
    const safeArgv = validateArgv(argv, { allowNewlines });
    const safeEnv = assertSafeEnv(env);
    const runner = window.PDLTerminal?.runArgvChecked;
    if (typeof runner !== 'function') throw new Error('Native argv runner is only available in the Android APK');
    return runner.call(window.PDLTerminal, safeArgv, {
      timeoutMs,
      env: safeEnv,
      allowNewlines,
      stdinText
    });
  }

  function native() {
    return window.PDLNative && typeof window.PDLNative.isNativeShell === 'function' && window.PDLNative.isNativeShell()
      ? window.PDLNative : null;
  }

  function toast(msg) {
    if (window.PDLNotify) window.PDLNotify(msg);
  }

  function openExternalUrl(url) {
    if (!url) return;
    const nat = native();
    if (nat && typeof nat.openBrowserUrl === 'function') {
      nat.openBrowserUrl(url);
      return;
    }
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function copyText(text) {
    if (!text) return;
    const nat = native();
    if (nat && typeof nat.copyToClipboard === 'function') {
      nat.copyToClipboard(text);
    } else if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
  }

  function getEnvStatus() {
    const nat = native();
    if (!nat || typeof nat.linuxEnvStatus !== 'function') {
      return { available: false, linuxInstalled: false };
    }
    try {
      const parsed = JSON.parse(nat.linuxEnvStatus() || '{}');
      syncProviderConnectionFlags(parsed);
      return parsed;
    } catch {
      return { available: false, linuxInstalled: false };
    }
  }

  function syncProviderConnectionFlags(env) {
    if (!window.PDLProviders || !env || !env.linuxInstalled) return;
    const map = {
      'gemini-cli': !!env.geminiAuthed,
      'codex-cli': !!env.codexAuthed,
      'claude-cli': !!env.claudeAuthed,
      'opencode-cli': !!env.opencodeCli,
      'agy-cli': !!env.agyAuthed
    };
    let changed = false;
    for (const [id, ready] of Object.entries(map)) {
      const st = window.PDLProviders.getProviderState(id);
      if (st && st.connected !== ready) {
        window.PDLProviders.saveConfig(id, { connected: ready, lastTestedAt: Date.now(), lastError: '' });
        changed = true;
        if (ready && !window.PDLProviders.getChatModel()) {
          window.PDLProviders.saveChatModel(id, st.models?.[0]?.id || '');
        }
      }
    }
    if (changed) {
      window.dispatchEvent(new CustomEvent('pdl:refresh-ai'));
      window.dispatchEvent(new CustomEvent('pdl:refresh-profile'));
    }
  }

  function stripAnsi(text) {
    return String(text || '').replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');
  }

  function extractUrl(text) {
    const clean = stripAnsi(text);
    const match = clean.match(/https:\/\/[^\s"'<>)\]]+/i);
    return match ? match[0].replace(/[.,;:]+$/, '') : '';
  }

  function extractDeviceCode(text) {
    const clean = stripAnsi(text);
    const ghMatch = clean.match(/\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/);
    if (ghMatch) return ghMatch[1];
    const codexMatch = clean.match(/\b([A-Z0-9]{4,5}-[A-Z0-9]{4,5})\b/);
    return codexMatch ? codexMatch[1] : '';
  }

  function parseProgressChunk(text) {
    const clean = stripAnsi(String(text || '')).replace(/\r/g, '\n');
    // curl default meter: "  5  100M    5 5120k    0     0  1024k      0  0:01:40  0:00:05  0:01:35 1024k"
    const curl = clean.match(/\n?\s*(\d{1,3})\s+(\S+)\s+(\d{1,3})\s+(\S+)\s+\d{1,3}\s+\S+\s+(\S+)\s+\S+\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)/);
    if (curl) {
      const pct = Number(curl[1]);
      return {
        pct: Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : null,
        total: curl[2],
        received: curl[4],
        speed: curl[5],
        eta: curl[8] || ''
      };
    }
    // generic percent
    const m = clean.match(/(?:^|\s)(\d{1,3}(?:\.\d+)?)%/);
    if (m) {
      const pct = Number(m[1]);
      if (Number.isFinite(pct) && pct >= 0 && pct <= 100) return { pct, total: '', received: '', speed: '', eta: '' };
    }
    return null;
  }

  // Per-CLI setup state shown in Settings and the AI Logins sheet:
  // not-installed | installing | signed-out | ready
  const HARNESS_STATE_LABEL = {
    'not-installed': 'Not installed',
    installing: 'Installing…',
    'signed-out': 'Signed out',
    ready: 'Ready'
  };

  function harnessState(meta, env) {
    if (runtime.activeAuthId === meta.id) return 'installing';
    const installed = !!env?.[meta.envFlag];
    if (!installed) return 'not-installed';
    // Authoritative native checks only: a stale localStorage connected flag or a
    // successful install alone must never show a CLI as signed in.
    const signedIn = meta.noAuth ? true : !!env?.[meta.authFlag];
    return signedIn ? 'ready' : 'signed-out';
  }

  function isHarnessConfigured(harnessId) {
    try {
      return !!window.PDLProviders?.isConfigured?.(harnessId);
    } catch {
      return false;
    }
  }

  function getHarnessStates() {
    const env = getEnvStatus();
    return HARNESS_META.map((h) => {
      const state = harnessState(h, env);
      const installed = !!env[h.envFlag];
      return {
        id: h.id,
        name: h.name,
        state,
        label: HARNESS_STATE_LABEL[state] || state,
        installed,
        ready: state === 'ready',
        version: env[h.envFlag + 'Version'] || env[h.id + 'Version'] || ''
      };
    });
  }

  // Never show raw spawn errors such as
  // "/usr/bin/env: 'claude': No such file or directory" to the user.
  function isRawSpawnError(text) {
    return /\/usr\/bin\/env|No such file or directory|ENOENT/i.test(String(text || ''));
  }

  function setupRequiredError(meta, code = 'CLI_NOT_INSTALLED') {
    const err = new Error(`${meta.name} is not set up. Install and sign in from AI Logins & Browser Auth.`);
    err.code = code;
    err.setupRequired = true;
    err.cliId = meta.id;
    err.cliName = meta.name;
    return err;
  }

  async function ensureUbuntuReady(onStatus) {
    const nat = native();
    if (!nat) throw new Error('Complete Ubuntu environment is only available in the Android APK.');
    let env = getEnvStatus();
    if (env.linuxInstalled) return env;

    onStatus?.('Installing Ubuntu 24.04 runtime (one-time setup)…');
    await new Promise((resolve, reject) => {
      const onEvt = (e) => {
        const { event, payload } = e.detail || {};
        if (event === 'install-progress') {
          onStatus?.(`${payload?.message || 'Extracting Ubuntu…'} (${payload?.percent || 0}%)`, payload?.percent || 0);
        } else if (event === 'install-done') {
          window.removeEventListener('ql:linux-event', onEvt);
          resolve();
        } else if (event === 'install-error') {
          window.removeEventListener('ql:linux-event', onEvt);
          reject(new Error(payload?.message || 'Ubuntu installation failed'));
        }
      };
      window.addEventListener('ql:linux-event', onEvt);
      if (!window.PDLTerminal?.installLinux?.()) {
        window.removeEventListener('ql:linux-event', onEvt);
        reject(new Error('Could not start Ubuntu installation'));
      }
    });
    return getEnvStatus();
  }

  const NODE_MODERN_VERSION = '22.24.0';
  const NODE_MODERN_DIR = '/opt/node22';
  const NPM_GLOBAL_DIR = '/root/.npm-global';
  const OPENCODE_FREE_MODEL = 'opencode/deepseek-v4.1-flash-free';

  function parseNodeMajor(text) {
    const m = String(text || '').match(/v?(\d+)\.(\d+)\.(\d+)/);
    return m ? Number(m[1]) : 0;
  }

  function firstVersionLine(text) {
    const line = stripAnsi(String(text || '')).split(/\r?\n/).map((x) => x.trim()).find(Boolean) || '';
    if (!line || /command not found|no such file|not found|^error[:\s]/i.test(line)) return '';
    return line.slice(0, 120);
  }

  function authRequiredError(meta, detail = '') {
    const extra = detail ? ` (${clipDetail(detail, 110)})` : '';
    const err = new Error(`${meta.name} is not signed in${extra}. Sign in again from AI Logins & Browser Auth.`);
    err.code = 'CLI_NOT_SIGNED_IN';
    err.setupRequired = true;
    err.cliId = meta.id;
    err.cliName = meta.name;
    return err;
  }

  function isAuthErrorText(text) {
    return /not logged in|not signed in|please run \/login|authentication failed|authentication required|manual authorization|login required|no_credential|authentication_failed|unauthorized|invalid api key|api key.*required|run ['"`]?codex login|run ['"`]?agy login|oauth.*(failed|error|expired)|not authenticated|auth.*(failed|required)/i
      .test(String(text || ''));
  }

  function clipDetail(value, max = 90) {
    const clean = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    if (!clean) return '';
    return clean.length > max ? `${clean.slice(0, Math.max(0, max - 1))}…` : clean;
  }

  function summarizeArgs(value) {
    if (value == null) return '';
    if (typeof value === 'string') return clipDetail(value, 110);
    if (Array.isArray(value)) return clipDetail(value.map((v) => summarizeArgs(v)).filter(Boolean).join(' '), 110);
    if (typeof value === 'object') {
      const keys = ['CommandLine', 'AbsolutePath', 'FilePath', 'Command', 'Path', 'Query', 'Prompt', 'command', 'cmd', 'file_path', 'filePath', 'path', 'pattern', 'query', 'url', 'description', 'prompt', 'text', 'title'];
      for (const key of keys) {
        if (typeof value[key] === 'string' && value[key].trim()) return clipDetail(value[key], 110);
      }
      try { return clipDetail(JSON.stringify(value), 110); } catch { return ''; }
    }
    return clipDetail(value, 110);
  }

  function summarizeToolOutput(value) {
    if (value == null) return '';
    if (typeof value === 'string') return clipDetail(value, 110);
    if (typeof value === 'object') {
      for (const key of ['output', 'error', 'message', 'text', 'result']) {
        if (typeof value[key] === 'string' && value[key].trim()) return clipDetail(value[key], 110);
      }
      try { return clipDetail(JSON.stringify(value), 110); } catch { return ''; }
    }
    return clipDetail(value, 110);
  }

  function normalizeAuthCode(raw) {
    const value = String(raw == null ? '' : raw).trim();
    if (!value) return '';
    if (!/^https?:\/\//i.test(value)) return value.replace(/\s+/g, '');
    try {
      const parsed = new URL(value);
      const code = parsed.searchParams.get('code');
      const state = parsed.searchParams.get('state');
      if (code) {
        if (state && /claude/i.test(value)) return `${code}#${state}`;
        return code;
      }
    } catch { /* fall through */ }
    return value;
  }

  async function readCliVersion(meta) {
    if (!meta || !meta.bin) return '';
    try {
      const bin = assertSafeArg(meta.bin, 'binary', { rejectPercent: true, rejectQuotes: true, maxLength: 1024 });
      const res = await runArgvChecked([bin, '--version'], { timeoutMs: 20000 });
      if (!res || res.code !== 0) return '';
      return firstVersionLine(res.output);
    } catch {
      return '';
    }
  }

  async function ensureModernNode({ onLog = null, onStatus = null, onProgress = null } = {}) {
    const log = (t) => { if (t) onLog?.(stripAnsi(String(t))); };
    const status = (msg, pct) => {
      onStatus?.(msg, pct);
      if (typeof pct === 'number') onProgress?.(pct);
    };

    let current = '';
    try {
      const res = await runArgvChecked(['node', '--version'], { timeoutMs: 15000 });
      if (res.code === 0) current = firstVersionLine(res.output);
    } catch { /* missing node */ }
    if (parseNodeMajor(current) >= 20) return current;

    const run = (argv, { timeoutMs = 600000, progress = false } = {}) => streamArgv(argv, {
      timeoutMs,
      onChunk: (chunk) => {
        log(chunk);
        if (!progress) return;
        const pr = parseProgressChunk(chunk);
        if (pr?.pct == null) return;
        const parts = [`Downloading Node.js v${NODE_MODERN_VERSION}… ${Math.round(pr.pct)}%`];
        if (pr.received && pr.total && pr.total !== '0') parts.push(`${pr.received}/${pr.total}`);
        if (pr.speed && pr.speed !== '0') parts.push(`${pr.speed}/s`);
        if (pr.eta && pr.eta !== '--:--:--') parts.push(`ETA ${pr.eta}`);
        status(parts.join(' · '), 30 + pr.pct * 0.25);
      }
    });

    status(`Upgrading Node.js (${current || 'not found'}) to v${NODE_MODERN_VERSION}…`, 30);
    log(`\n[Quantum Lab] Upgrading bundled Node.js ${current || ''} → v${NODE_MODERN_VERSION} for modern AI CLIs…\n`);

    // Reuse an already extracted copy if present.
    try {
      const opt = await runArgvChecked([`${NODE_MODERN_DIR}/bin/node`, '--version'], { timeoutMs: 10000 });
      if (opt.code === 0 && parseNodeMajor(opt.output) >= 20) {
        for (const name of ['node', 'npm', 'npx', 'corepack']) {
          const link = await runArgvChecked(['ln', '-sf', `${NODE_MODERN_DIR}/bin/${name}`, `/root/.local/bin/${name}`], { timeoutMs: 15000 });
          if (link.code !== 0) throw new Error(`Could not link ${name}`);
        }
        const verify = await runArgvChecked(['node', '--version'], { timeoutMs: 15000 });
        const ver = verify.code === 0 ? firstVersionLine(verify.output) : '';
        if (parseNodeMajor(ver) >= 20) {
          status(`Node ${ver} ready`, 55);
          return ver;
        }
      }
    } catch { /* extract below */ }

    let machine = 'arm64';
    try {
      const u = await runArgvChecked(['uname', '-m'], { timeoutMs: 10000 });
      const raw = String(u.output || '').trim().toLowerCase();
      machine = /x86_64|amd64/.test(raw) ? 'x64' : (/aarch64|arm64/.test(raw) ? 'arm64' : 'arm64');
    } catch { /* default arm64 */ }

    const dirName = `node-v${NODE_MODERN_VERSION}-linux-${machine}`;
    const url = `https://nodejs.org/dist/v${NODE_MODERN_VERSION}/${dirName}.tar.gz`;
    const tarPath = `/root/.ql-node-${NODE_MODERN_VERSION}.tar.gz`;

    let res = await run(['mkdir', '-p', '/opt', '/root/.local/bin']);
    if (res.code !== 0) throw new Error(`Could not prepare /opt for Node.js (exit ${res.code})`);
    status(`Downloading Node.js v${NODE_MODERN_VERSION} (${machine})…`, 30);
    res = await run(['curl', '-fL#', '-o', tarPath, url], { timeoutMs: 300000, progress: true });
    if (res.code !== 0) throw new Error(`Node.js download failed (exit ${res.code}). Check your connection.`);
    status('Extracting Node.js…', 62);
    res = await run(['rm', '-rf', NODE_MODERN_DIR]);
    if (res.code !== 0) throw new Error(`Could not reset ${NODE_MODERN_DIR} (exit ${res.code})`);
    res = await run(['mkdir', '-p', NODE_MODERN_DIR]);
    if (res.code !== 0) throw new Error(`Could not create ${NODE_MODERN_DIR} (exit ${res.code})`);
    res = await run(['tar', '-xzf', tarPath, '--strip-components=1', '-C', NODE_MODERN_DIR], { timeoutMs: 240000 });
    if (res.code !== 0) throw new Error(`Node.js extraction failed (exit ${res.code})`);
    for (const name of ['node', 'npm', 'npx', 'corepack']) {
      res = await run(['ln', '-sf', `${NODE_MODERN_DIR}/bin/${name}`, `/root/.local/bin/${name}`]);
      if (res.code !== 0) throw new Error(`Could not link ${name} into /root/.local/bin (exit ${res.code})`);
    }
    let ver = '';
    try {
      const after = await runArgvChecked(['node', '--version'], { timeoutMs: 15000 });
      if (after.code === 0) ver = firstVersionLine(after.output);
    } catch { /* ignore */ }
    if (parseNodeMajor(ver) < 20) {
      throw new Error(`Node.js upgrade did not take effect (got ${ver || 'no version'}).`);
    }
    status(`Node ${ver} ready`, 62);
    return ver;
  }

  async function installHarnessCore(meta, { update = false, onLog = null, onStatus = null, onProgress = null, registerStream = null } = {}) {
    if (!meta) throw new Error('Unknown CLI harness');
    const log = (t) => { if (t) onLog?.(stripAnsi(String(t))); };
    const status = (msg, pct) => {
      if (msg) onStatus?.(msg, pct);
      if (typeof pct === 'number') onProgress?.(pct);
    };
    const start = (argv, { env = {}, timeoutMs = 600000, progress = false } = {}) => {
      const stream = streamArgv(argv, {
        timeoutMs,
        env,
        onChunk: (chunk) => {
          log(chunk);
          if (!progress) return;
          const pr = parseProgressChunk(chunk);
          if (pr?.pct == null) return;
          const parts = [`Downloading ${meta.name}… ${Math.round(pr.pct)}%`];
          if (pr.received && pr.total && pr.total !== '0') parts.push(`${pr.received}/${pr.total}`);
          if (pr.speed && pr.speed !== '0') parts.push(`${pr.speed}/s`);
          if (pr.eta && pr.eta !== '--:--:--') parts.push(`ETA ${pr.eta}`);
          status(parts.join(' · '), 25 + pr.pct * 0.35);
        }
      });
      registerStream?.(stream);
      return stream;
    };

    const before = update ? await getCliVersion(meta) : '';
    status(`Preparing ${meta.name} CLI…`, 8);

    if (meta.pkg) {
      const nodeVer = await ensureModernNode({ onLog: log, onStatus: status, onProgress });
      log(`\n[Quantum Lab] Node.js ${nodeVer} ready for npm install.\n`);
      status(`Preparing npm workspace for ${meta.name}…`, 58);
      let res = await start(['mkdir', '-p', NPM_GLOBAL_DIR, '/root/.config', '/root/.gemini', '/root/.codex', '/root/.claude', '/root/.local/bin']);
      if (res.code !== 0) throw new Error(`Could not create CLI workspace folders (exit ${res.code})`);
      res = await start(['npm', 'config', 'set', 'prefix', NPM_GLOBAL_DIR]);
      if (res.code !== 0) throw new Error(`Could not configure npm prefix (exit ${res.code})`);
      const pkg = assertSafeArg(meta.pkg, 'package', { rejectPercent: true, rejectQuotes: true, maxLength: 1024 });
      status(`Installing ${meta.name} CLI (${meta.pkg}@latest)…`, 65);
      log(`\n[Quantum Lab] Running npm install -g ${pkg}@latest\n`);
      res = await start(['npm', 'install', '-g', `${pkg}@latest`], { timeoutMs: 900000, progress: true });
      if (res.code !== 0) throw new Error(`${meta.name} installation failed (npm exit ${res.code}). See log above.`);
    } else if (meta.installUrl) {
      status(`Downloading ${meta.name} installer…`, 20);
      await start(['mkdir', '-p', '/root/.local/bin']).catch(() => ({ code: 1 }));
      // The official installer skips work when the binary already exists; remove it first so Update really updates.
      await start(['rm', '-f', '/root/.local/bin/agy', '/usr/local/bin/agy', '/root/.npm-global/bin/agy']).catch(() => ({ code: 1 }));
      let hasCurl = false;
      try { hasCurl = (await runArgvChecked(['curl', '--version'], { timeoutMs: 10000 })).code === 0; } catch { hasCurl = false; }
      if (!hasCurl) {
        const aptEnv = { DEBIAN_FRONTEND: 'noninteractive' };
        status(`Installing curl for ${meta.name} installer…`, 55);
        let aptRes = await start(['apt-get', 'update', '-qq'], { env: aptEnv, timeoutMs: 300000 });
        if (aptRes.code !== 0) throw new Error(`Could not refresh apt package lists to install curl (exit ${aptRes.code}).`);
        aptRes = await start(['apt-get', 'install', '-y', '-qq', 'curl', 'ca-certificates'], { env: aptEnv, timeoutMs: 600000 });
        if (aptRes.code !== 0) throw new Error(`Could not install curl for the ${meta.name} installer (exit ${aptRes.code}).`);
      }
      const scriptPath = '/root/.ql-cli-install.sh';
      let res = await start(['curl', '-fL#', '-o', scriptPath, meta.installUrl], { timeoutMs: 180000, progress: true });
      if (res.code !== 0) throw new Error(`${meta.name} installer download failed (exit ${res.code}).`);
      status(`Installing ${meta.name}…`, 65);
      res = await start(['bash', scriptPath], { timeoutMs: 900000 });
      if (res.code !== 0) throw new Error(`${meta.name} installation failed (exit ${res.code}). See log above.`);
    } else {
      throw new Error(`No install source is configured for ${meta.name}.`);
    }

    status(`Verifying ${meta.name} CLI…`, 92);
    let version = await readCliVersion(meta);
    if (!version && meta.id === 'agy-cli') {
      for (const candidate of ['/root/.local/bin/agy', '/usr/local/bin/agy', '/root/.npm-global/bin/agy']) {
        try {
          const res = await runArgvChecked([candidate, '--version'], { timeoutMs: 20000 });
          if (res.code === 0) { version = firstVersionLine(res.output); if (version) break; }
        } catch { /* try next */ }
      }
    }
    if (!version) {
      throw new Error(`${meta.name} install finished but "${meta.bin} --version" did not respond. The CLI is not ready.`);
    }
    status(`${meta.name} ${version} verified`, 100);
    log(`\n[Quantum Lab] Verified ${meta.name} CLI: ${version}\n`);
    return { ok: true, version, before, updated: !!before && before !== version };
  }

  function authCommandSpecs(meta) {
    const bin = assertSafeArg(meta.bin, 'binary', { rejectPercent: true, rejectQuotes: true, maxLength: 1024 });
    if (meta.id === 'gemini-cli') {
      // Gemini CLI OAuth needs a real interactive TTY; `script` provides one inside PRoot.
      return [{ argv: ['script', '-qec', 'NO_BROWSER=true gemini', '/dev/null'], env: { NO_BROWSER: 'true' } }];
    }
    if (meta.id === 'codex-cli') {
      // Device-auth is the reliable headless/PRoot browser flow; plain login is only a fallback.
      return [
        { argv: [bin, 'login', '--device-auth'], env: {} },
        { argv: [bin, 'login'], env: {} }
      ];
    }
    if (meta.id === 'claude-cli') {
      return [{ argv: [bin, 'auth', 'login'], env: { BROWSER: 'echo', NO_BROWSER: 'true' } }];
    }
    if (meta.id === 'agy-cli') {
      return [{ argv: [bin, 'login', '--no-browser'], env: { NO_BROWSER: 'true' } }];
    }
    return [{ argv: [bin, 'login'], env: {} }];
  }

  async function writeGeminiOAuthSettings({ onLog = null } = {}) {
    const settingsScript = 'const fs=require("fs");fs.mkdirSync("/root/.gemini",{recursive:true});const p="/root/.gemini/settings.json";let s={};try{s=JSON.parse(fs.readFileSync(p,"utf8"))||{}}catch{};s.security=s.security||{};s.security.auth=Object.assign({},s.security.auth||{},{selectedType:"oauth-personal"});fs.writeFileSync(p,JSON.stringify(s,null,2));';
    const res = await runArgvChecked(['node', '-e', settingsScript], { timeoutMs: 60000 });
    if (res.code !== 0) throw new Error('Could not write Gemini CLI OAuth settings.');
    onLog?.('Configured Gemini CLI for Google OAuth (oauth-personal).\n');
  }

  function authRemovalPaths(harnessId) {
    if (harnessId === 'gemini-cli') return ['/root/.gemini/oauth_creds.json', '/root/.gemini/google_accounts.json'];
    if (harnessId === 'codex-cli') return ['/root/.codex/auth.json'];
    if (harnessId === 'claude-cli') return ['/root/.claude/.credentials.json', '/root/.claude.json'];
    if (harnessId === 'agy-cli') return [
      '/root/.gemini/antigravity-cli/antigravity-oauth-token',
      '/root/.antigravity/oauth_creds.json',
      '/root/.antigravity/auth.json',
      '/root/.config/agy/auth.json',
      '/root/.agy/auth.json'
    ];
    if (harnessId === 'opencode-cli') return ['/root/.local/share/opencode/auth.json'];
    return [];
  }

  async function installCompleteEnvironment({ onLog, onProgress } = {}) {
    if (runtime.activeEnvInstall) return;
    runtime.activeEnvInstall = true;
    try {
      await ensureUbuntuReady((msg, pct) => {
        onLog?.(msg + '\n');
        if (typeof pct === 'number') onProgress?.(Math.min(75, Math.round(pct * 0.75)));
      });
      onLog?.('Configuring Git, GitHub CLI (gh), and npm workspace…\n');
      onProgress?.(82);
      const aptEnv = { DEBIAN_FRONTEND: 'noninteractive' };
      const streamLog = (argv, opts = {}) => streamArgv(argv, {
        timeoutMs: 600000,
        onChunk: (chunk) => onLog?.(stripAnsi(chunk)),
        ...opts
      });
      let res = await streamLog(['mkdir', '-p', '/root/.npm-global', '/root/.config', '/root/.gemini', '/root/.codex', '/root/.claude']);
      if (res.code !== 0) throw new Error(`Could not create workspace folders (exit ${res.code})`);
      res = await streamLog(['npm', 'config', 'set', 'prefix', '/root/.npm-global']);
      if (res.code !== 0) throw new Error(`Could not configure npm prefix (exit ${res.code})`);

      let hasGit = false;
      let hasGh = false;
      try { hasGit = (await runArgvChecked(['git', '--version'], { timeoutMs: 15000 })).code === 0; } catch { hasGit = false; }
      try { hasGh = (await runArgvChecked(['gh', '--version'], { timeoutMs: 15000 })).code === 0; } catch { hasGh = false; }
      if (!hasGit || !hasGh) {
        await streamLog(['apt-get', 'update', '-qq'], { env: aptEnv });
        await streamLog(['apt-get', 'install', '-y', '-qq', 'git', 'gh', 'curl', 'ca-certificates'], { env: aptEnv });
      }

      try {
        onLog?.('Upgrading Node.js to v' + NODE_MODERN_VERSION + ' for modern AI CLIs…\n');
        const nodeVer = await ensureModernNode({
          onLog,
          onStatus: (msg) => onLog?.(msg + '\n'),
          onProgress: (pct) => onProgress?.(Math.max(55, Math.min(95, Math.round(pct))))
        });
        onLog?.(`Node.js ${nodeVer} ready\n`);
      } catch (nodeErr) {
        onLog?.(`Node.js upgrade warning: ${nodeErr?.message || nodeErr}\n`);
      }

      const versionCmds = [['git', '--version'], ['gh', '--version'], ['node', '--version'], ['python3', '--version']];
      for (const cmd of versionCmds) {
        try {
          const out = await runArgvChecked(cmd, { timeoutMs: 30000 });
          if (out.output) onLog?.(stripAnsi(out.output).trim() + '\n');
          res = out;
        } catch (err) {
          if (cmd[0] === 'gh') onLog?.('gh optional\n');
          else throw err;
        }
      }
      onProgress?.(100);
      const env = getEnvStatus();
      window.dispatchEvent(new CustomEvent('pdl:refresh-ai'));
      window.dispatchEvent(new CustomEvent('pdl:refresh-profile'));
      toast('Complete dev environment ready!');
      return { ok: res.code === 0, env };
    } finally {
      runtime.activeEnvInstall = false;
    }
  }

  async function signInHarness(harnessId, opts = {}) {
    const meta = HARNESS_META.find((h) => h.id === harnessId);
    if (!meta) return;

    const nat = native();
    if (!nat) {
      if (harnessId === 'gemini-cli') {
        toast('Official Google browser sign-in is available in the Android APK. The web build uses the API-key fallback.');
      } else {
        window.PDLStudios?.openProviderSheet?.(meta.fallbackProvider || 'openrouter');
      }
      return;
    }

    openAuthRunSheet(meta, opts);
  }

  function openAuthRunSheet(meta, opts = {}) {
    const gmail = window.PDLGmail?.getAccount?.() || { connected: false };
    const supportsPaste = !!(meta.codeLogin || meta.pasteMode);
    window.PDLShell?.openSheet(`${meta.name} · ${meta.noAuth ? 'Install & Setup' : 'Browser Sign-In'}`, `
      <p class="lede">${esc(meta.authHint)}</p>
      <div class="linux-progress" id="qlAuthProgWrap">
        <div class="linux-bar"><span id="qlAuthProgBar" style="width:15%"></span></div>
        <p id="qlAuthStatus">Preparing ${esc(meta.name)}…</p>
      </div>
      <div id="qlAuthBrowserBox" hidden style="margin-top:10px"></div>
      ${supportsPaste ? `
      <details id="qlAuthCodeBox" style="margin-top:10px"${meta.pasteMode ? ' open' : ''}>
        <summary style="cursor:pointer;font-size:12.5px;color:var(--muted)">Use a code instead (fallback)</summary>
        <div class="field" style="margin-top:8px">
          <label for="qlAuthCodeInput">Paste authorization code or full callback URL</label>
          <input id="qlAuthCodeInput" placeholder="Paste code or callback URL" autocomplete="off" autocapitalize="off" spellcheck="false" />
        </div>
        <div class="btn-row" style="margin-top:8px">
          <button type="button" class="btn primary sm" id="qlAuthCodeBtn">Submit code</button>
          <button type="button" class="btn ghost sm" id="qlAuthCodePasteBtn">Paste</button>
        </div>
        <p class="fine" id="qlAuthCodeHint" style="margin-top:6px">Only needed if the browser callback cannot complete automatically.</p>
      </details>` : ''}
      <pre id="qlAuthLog" class="term-out" style="min-height:110px;max-height:200px;margin-top:10px"></pre>
      <div class="btn-row" style="margin-top:10px">
        <button type="button" class="btn ghost" id="qlAuthCancelBtn">Cancel</button>
      </div>
      ${gmail.connected ? `<p class="fine">Detected device Gmail: <strong>${esc(gmail.email)}</strong></p>` : ''}
    `);

    const logEl = $('#qlAuthLog');
    const statusEl = $('#qlAuthStatus');
    const barEl = $('#qlAuthProgBar');
    const browserBox = $('#qlAuthBrowserBox');
    const codeHintEl = $('#qlAuthCodeHint');
    const codeBox = $('#qlAuthCodeBox');

    let openedUrl = '';
    let copiedCode = '';
    let lastBoxPaste = false;
    let sawAuthPrompt = false;
    let codeSubmitted = false;
    let pendingCode = '';
    let finished = false;
    let phase = 'setup'; // setup (install/upgrade) vs auth (parse login URL/code)
    let pollTimer = null;
    let pollBusy = false;
    let authLoopRunning = false;

    const appendLog = (txt) => {
      if (!logEl) return;
      logEl.textContent += stripAnsi(txt);
      logEl.scrollTop = logEl.scrollHeight;
    };

    const setStatus = (msg, pct) => {
      if (statusEl && msg) statusEl.textContent = msg;
      if (barEl && typeof pct === 'number') barEl.style.width = `${Math.max(0, Math.min(100, Math.round(pct)))}%`;
    };

    const stopPoll = () => { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } };

    const refreshEnv = () => {
      try { return getEnvStatus() || {}; } catch { return {}; }
    };

    const isAuthedNow = () => {
      const env = refreshEnv();
      if (!env[meta.envFlag]) return false;
      return meta.noAuth ? true : !!env[meta.authFlag];
    };

    const startAuthPoll = () => {
      if (pollTimer || finished) return;
      pollTimer = setInterval(async () => {
        if (finished) { stopPoll(); return; }
        if (pollBusy) return;
        pollBusy = true;
        try {
          if (!isAuthedNow()) return;
          stopPoll();
          try { runtime.activeAuthStream?.cancel?.(); } catch { /* ignore */ }
          await markReady();
        } finally {
          pollBusy = false;
        }
      }, 1500);
    };

    const markReady = async () => {
      if (finished) return false;
      let env = refreshEnv();
      let installed = !!env[meta.envFlag];
      if (!installed) {
        const ver = await readCliVersion(meta);
        installed = !!ver;
        if (installed) env = refreshEnv();
      }
      const authed = meta.noAuth ? installed : (installed && !!env[meta.authFlag]);
      if (!installed || !authed) {
        setStatus(meta.noAuth
          ? `Waiting for ${meta.name} CLI install to be detected…`
          : `Waiting for ${meta.name} sign-in confirmation…`, 80);
        if (phase === 'auth' || meta.noAuth) startAuthPoll();
        return false;
      }
      finished = true;
      stopPoll();
      let model = meta.id === 'opencode-cli' ? OPENCODE_FREE_MODEL : '';
      try {
        const st = window.PDLProviders?.getProviderState?.(meta.id);
        const models = Array.isArray(st?.models) ? st.models : [];
        if (!model) model = (models.find((m) => m && m.free) || models[0] || {}).id || '';
      } catch { /* ignore */ }
      if (!model) model = 'default';
      try {
        window.PDLProviders?.saveConfig?.(meta.id, { connected: true, lastTestedAt: Date.now(), lastError: '' });
        window.PDLProviders?.saveChatModel?.(meta.id, model);
      } catch { /* ignore */ }
      if (barEl) barEl.style.width = '100%';
      if (statusEl) {
        statusEl.textContent = meta.noAuth
          ? `${meta.name} CLI ready — no login needed!`
          : `${meta.name} authenticated and Ready!`;
      }
      toast(`${meta.name} is Ready!`);
      window.dispatchEvent(new CustomEvent('pdl:refresh-ai'));
      window.dispatchEvent(new CustomEvent('pdl:refresh-profile'));
      setTimeout(() => {
        if (typeof opts?.onReady === 'function') opts.onReady(meta.id);
        else if ($('#qlAuthStatus')) openHarnessesSheet();
      }, 800);
      return true;
    };

    // Install/upgrade output must never be mistaken for a login URL or code.
    const handleInstallChunk = (rawChunk) => {
      appendLog(rawChunk);
      const clean = stripAnsi(rawChunk);
      const prog = parseProgressChunk(clean);
      if (prog && prog.pct != null) {
        const parts = [`Downloading… ${Math.round(prog.pct)}%`];
        if (prog.received && prog.total && prog.total !== '0') parts.push(`${prog.received}/${prog.total}`);
        if (prog.speed && prog.speed !== '0') parts.push(`${prog.speed}/s`);
        if (prog.eta && prog.eta !== '--:--:--') parts.push(`ETA ${prog.eta}`);
        setStatus(parts.join(' · '), 12 + prog.pct * 0.36);
      }
    };

    const showCodeBox = (hint) => {
      if (!codeBox) return;
      codeBox.hidden = false;
      codeBox.open = true;
      if (codeHintEl && hint) codeHintEl.textContent = hint;
    };

    const renderBrowserBox = (url, expectsPaste) => {
      if (!browserBox) return;
      lastBoxPaste = !!expectsPaste;
      const codeLine = copiedCode ? `One-time code copied: <strong>${esc(copiedCode)}</strong><br/>` : '';
      const note = meta.deviceLogin
        ? `${codeLine}Open this URL in Chrome, enter the one-time code if asked, then approve the device. This page updates automatically.`
        : expectsPaste
          ? `${codeLine}Open this URL in Chrome, complete sign-in, then paste the authorization code or full callback URL below.`
          : `${codeLine}Opening Chrome for sign-in. Complete sign-in there and return to Quantum Lab.`;
      browserBox.hidden = false;
      browserBox.innerHTML = `
        <div class="sheet-note" style="margin-top:0">
          ${note}
        </div>
        <div style="margin-top:8px;padding:8px;border:1px solid var(--line,#333);border-radius:8px;word-break:break-all;font-size:12px;user-select:text;-webkit-user-select:text">${esc(url)}</div>
        <div class="btn-row" style="margin-top:8px">
          <button type="button" class="btn primary" id="qlReopenAuthUrl">Open Browser Login</button>
          <button type="button" class="btn ghost" id="qlCopyAuthUrl">Copy URL</button>
        </div>`;
      $('#qlReopenAuthUrl')?.addEventListener('click', () => openExternalUrl(openedUrl));
      $('#qlCopyAuthUrl')?.addEventListener('click', () => { copyText(openedUrl); toast('Sign-in URL copied'); });
    };

    const handleAuthChunk = (rawChunk) => {
      appendLog(rawChunk);
      const clean = stripAnsi(rawChunk);
      const lower = clean.toLowerCase();
      const asksPaste = /paste (the )?(authorization )?code|paste the code|paste code here|authorization code.*(callback|url)|paste the authorization code|callback url.*paste/.test(lower);
      const expectsPaste = !!(meta.pasteMode || asksPaste);

      const code = extractDeviceCode(rawChunk);
      if (meta.deviceLogin && code && code !== copiedCode && /code|device|enter|browser/i.test(lower)) {
        copiedCode = code;
        copyText(code);
        toast(`Code ${code} copied! Paste it in the browser`);
        if (openedUrl) renderBrowserBox(openedUrl, expectsPaste);
      }

      const url = extractUrl(rawChunk);
      if (url && url !== openedUrl) {
        openedUrl = url;
        sawAuthPrompt = true;
        renderBrowserBox(url, expectsPaste);
        if (expectsPaste) {
          showCodeBox('Paste the authorization code from Chrome, then press Submit.');
          setStatus('Paste the authorization code from Chrome.', 75);
        } else if (meta.deviceLogin) {
          setStatus(copiedCode ? `Code ${copiedCode} copied — waiting for approval in Chrome…` : 'Waiting for approval in Chrome…', 75);
        } else {
          setStatus('Waiting for you to finish sign-in in Chrome. Return to Quantum Lab when done.', 75);
        }
        openExternalUrl(url);
        startAuthPoll();
        return;
      }

      if (asksPaste || (meta.pasteMode && /authorization|oauth|sign in|callback/i.test(lower))) {
        sawAuthPrompt = true;
        showCodeBox('Waiting for code — paste the authorization code or full callback URL, then press Submit.');
        if (!openedUrl) {
          setStatus('Paste the authorization code from Chrome.', 72);
          startAuthPoll();
        }
      }
    };

    const runAuthStream = async (argv, { env = {}, timeoutMs = 600000, stdinText = null, keepStdinOpen = false } = {}) => {
      // Keep stdin open for auth so pasted codes can be written without restarting the CLI.
      const stream = streamArgv(argv, {
        onChunk: phase === 'auth' ? handleAuthChunk : handleInstallChunk,
        timeoutMs,
        env,
        stdinText,
        keepStdinOpen
      });
      runtime.activeAuthStream = stream;
      if (pendingCode && typeof stream.writeStdin === 'function') {
        const code = pendingCode;
        pendingCode = '';
        codeSubmitted = true;
        setStatus('Submitting authorization code…', 85);
        try {
          const sent = await stream.writeStdin(`${code}\n`);
          if (sent === false) throw new Error('CLI process is no longer accepting input');
        } catch (err) {
          pendingCode = code;
          appendLog(`\nError sending code: ${err?.message || err}\n`);
        }
      }
      try {
        return await stream;
      } finally {
        if (runtime.activeAuthStream === stream) runtime.activeAuthStream = null;
      }
    };

    const runAuthAttempts = async () => {
      if (authLoopRunning || finished) return;
      authLoopRunning = true;
      const specs = authCommandSpecs(meta);
      let lastRes = null;
      try {
        for (const spec of specs) {
          if (finished) break;
          const envNow = refreshEnv();
          if (envNow[meta.envFlag] && envNow[meta.authFlag]) { await markReady(); break; }
          openedUrl = '';
          sawAuthPrompt = false;
          setStatus(meta.pasteMode ? 'Starting browser sign-in page…' : 'Waiting for browser sign-in…', 55);
          appendLog(`\n[Quantum Lab] Starting ${meta.name} sign-in…\n`);
          const res = await runAuthStream(spec.argv, {
            env: spec.env || {},
            timeoutMs: 600000,
            keepStdinOpen: true
          });
          lastRes = res;
          if (finished) break;
          const envAfter = refreshEnv();
          if (envAfter[meta.envFlag] && envAfter[meta.authFlag]) {
            await markReady();
            break;
          }
          // Non-zero exit, or exit 0 without a verified token: try next documented flow.
          if (res && res.code === 0) appendLog('\n[Quantum Lab] CLI exited, checking saved account…\n');
        }
        if (finished) return;
        const envFinal = refreshEnv();
        if (envFinal[meta.envFlag] && envFinal[meta.authFlag]) {
          await markReady();
          return;
        }
        if (sawAuthPrompt && meta.codeLogin) {
          setStatus('Browser sign-in needs a code. Paste the authorization code/callback URL above, then press Submit.', 70);
          appendLog('\n[Quantum Lab] Sign-in was not verified yet. Paste the code above and press Submit, or finish in Chrome.\n');
          startAuthPoll();
        } else if (lastRes) {
          setStatus(`Sign-in did not complete (exit ${lastRes.code}). See log above.`, 70);
        } else {
          setStatus('Sign-in did not complete. See log above.', 70);
        }
      } catch (err) {
        if (!finished) {
          setStatus(err?.message || 'Sign-in failed', 70);
          appendLog(`\nError: ${err?.message || err}\n`);
        }
      } finally {
        authLoopRunning = false;
      }
    };

    const submitCode = async (raw) => {
      const code = normalizeAuthCode(raw);
      if (!code) { toast('Paste the code or callback URL first'); return; }
      codeSubmitted = true;
      const active = runtime.activeAuthStream;
      if (active && typeof active.writeStdin === 'function') {
        setStatus('Submitting authorization code…', 85);
        try {
          const sent = await active.writeStdin(`${code}\n`);
          if (sent === false) throw new Error('CLI process is no longer accepting input');
          if (codeHintEl) codeHintEl.textContent = 'Code sent — waiting for CLI verification…';
        } catch (err) {
          pendingCode = code;
          appendLog(`\nError sending code: ${err?.message || err}\n`);
          setStatus('Could not send code to the running sign-in process. Press Submit again if it is still open.', 75);
        }
        return;
      }
      pendingCode = code;
      if (phase === 'auth' && !finished) {
        if (!authLoopRunning) {
          runAuthAttempts().catch((err) => {
            setStatus(err?.message || 'Sign-in failed', 70);
            appendLog(`\nError: ${err?.message || err}\n`);
          });
        }
      }
    };

    $('#qlAuthCancelBtn')?.addEventListener('click', () => {
      finished = true;
      stopPoll();
      try { runtime.activeAuthStream?.cancel?.(); } catch { /* ignore */ }
      window.PDLShell?.closeSheet?.();
    });

    $('#qlAuthCodePasteBtn')?.addEventListener('click', async () => {
      try {
        const t = await navigator.clipboard?.readText?.();
        if (t && $('#qlAuthCodeInput')) $('#qlAuthCodeInput').value = t.trim();
      } catch {
        toast('Clipboard read not available — paste manually');
      }
    });

    $('#qlAuthCodeBtn')?.addEventListener('click', async () => {
      const input = $('#qlAuthCodeInput');
      const raw = String(input?.value || '').trim();
      if (!raw) { toast('Paste the code or callback URL first'); return; }
      await submitCode(raw);
    });

    (async () => {
      runtime.activeAuthId = meta.id;
      try {
        await ensureUbuntuReady((msg, pct) => {
          if (statusEl) statusEl.textContent = msg;
          if (barEl && typeof pct === 'number') barEl.style.width = `${Math.max(10, Math.round(pct * 0.4))}%`;
        });

        if (meta.pkg) {
          try {
            await ensureModernNode({
              onLog: appendLog,
              onStatus: (msg, pct) => {
                if (!statusEl) return;
                statusEl.textContent = msg || statusEl.textContent;
                if (barEl && typeof pct === 'number') barEl.style.width = `${Math.max(10, Math.min(50, Math.round(pct)))}%`;
              }
            });
          } catch (nodeErr) {
            appendLog(`\n[Quantum Lab] Node.js upgrade warning: ${nodeErr?.message || nodeErr}\n`);
          }
        }

        let ver = await readCliVersion(meta);
        if (ver) {
          appendLog(`\n[Quantum Lab] ${meta.name} CLI detected: ${ver}\n`);
          setStatus(`${meta.name} CLI ${ver} found`, 45);
        } else {
          setStatus(`Installing ${meta.name} CLI (one-time)…`, 30);
          const installRes = await installHarnessCore(meta, {
            update: false,
            onLog: appendLog,
            onStatus: (msg, pct) => {
              if (statusEl && msg) statusEl.textContent = msg;
              if (barEl && typeof pct === 'number') barEl.style.width = `${Math.max(12, Math.min(52, 12 + Math.round(pct * 0.4)))}%`;
            },
            onProgress: (pct) => {
              if (barEl) barEl.style.width = `${Math.max(12, Math.min(52, 12 + Math.round(pct * 0.4)))}%`;
            },
            registerStream: (stream) => { runtime.activeAuthStream = stream; }
          });
          ver = installRes?.version || await readCliVersion(meta);
          if (!ver) throw new Error(`${meta.name} installation finished but version verification failed.`);
          appendLog(`\n[Quantum Lab] Verified ${meta.name} CLI: ${ver}\n`);
          setStatus(`${meta.name} CLI ${ver} installed`, 52);
        }

        if (meta.pkg) {
          try {
            await ensureModernNode({
              onLog: appendLog,
              onStatus: (msg, pct) => {
                if (!statusEl) return;
                if (msg && /node/i.test(msg)) statusEl.textContent = msg;
                if (barEl && typeof pct === 'number') barEl.style.width = `${Math.max(45, Math.min(54, Math.round(pct)))}%`;
              }
            });
          } catch (nodeErr) {
            appendLog(`\n[Quantum Lab] Node.js upgrade warning: ${nodeErr?.message || nodeErr}\n`);
          }
        }

        if (meta.id === 'gemini-cli') {
          try { await writeGeminiOAuthSettings({ onLog: appendLog }); }
          catch (settingsErr) { appendLog(`\n[Quantum Lab] Gemini settings warning: ${settingsErr?.message || settingsErr}\n`); }
        }

        if (meta.noAuth) {
          setStatus(`${meta.name} CLI ready — no login needed.`, 90);
          const ok = await markReady();
          if (!ok) setStatus(`Waiting for ${meta.name} CLI to be detected…`, 80);
          return;
        }

        phase = 'auth';
        if (barEl) barEl.style.width = '55%';
        await runAuthAttempts();
      } catch (err) {
        runtime.activeAuthStream = null;
        if (statusEl) statusEl.textContent = err?.message || 'Sign-in setup failed';
        appendLog(`\nError: ${err?.message || err}\n`);
      } finally {
        if (runtime.activeAuthId === meta.id) runtime.activeAuthId = '';
      }
    })();
  }

  async function signOutHarness(harnessId, { reopen = true } = {}) {
    const meta = HARNESS_META.find((h) => h.id === harnessId);
    if (!meta) return;
    if (meta.noAuth) {
      toast(`${meta.name} needs no sign-in — use Uninstall to remove it.`);
      return;
    }
    const nat = native();
    if (nat) {
      const env = getEnvStatus();
      const rmPaths = authRemovalPaths(harnessId);
      if (env.linuxInstalled && rmPaths.length) {
        try {
          const res = await runArgvChecked(['rm', '-f', ...rmPaths], { timeoutMs: 30000 });
          if (res.code !== 0) toast(`Could not remove all saved credentials (exit ${res.code})`);
        } catch (err) {
          toast(err?.message || 'Could not remove saved credentials');
        }
      }
    }
    try { runtime.activeAuthStream?.cancel?.(); } catch { /* ignore */ }
    getEnvStatus();
    window.PDLProviders?.saveConfig?.(harnessId, { connected: false, lastError: '' });
    window.dispatchEvent(new CustomEvent('pdl:refresh-ai'));
    window.dispatchEvent(new CustomEvent('pdl:refresh-profile'));
    toast(`${meta.name} signed out`);
    if (reopen) openHarnessesSheet();
  }

  async function startGitHubBrowserAuth() {
    const nat = native();
    const env = getEnvStatus();
    if (nat && env.linuxInstalled) {
      window.PDLShell?.openSheet('GitHub Browser Sign-In', `
        <p class="lede">Sign in with GitHub in your browser — no manual Personal Access Token copy-pasting needed.</p>
        <div class="linux-progress">
          <div class="linux-bar"><span id="qlGhBar" style="width:20%"></span></div>
          <p id="qlGhStatus">Starting GitHub CLI browser login…</p>
        </div>
        <div id="qlGhBrowserBox" hidden style="margin-top:10px"></div>
        <pre id="qlGhLog" class="term-out" style="min-height:95px;max-height:170px;margin-top:10px"></pre>
        <div class="btn-row" style="margin-top:10px">
          <button type="button" class="btn ghost" id="qlGhCancel">Cancel</button>
          <button type="button" class="btn ghost" id="qlGhTokenPage">Quick PAT in Browser</button>
        </div>
      `);
      let opened = '';
      let code = '';
      const ghChunk = (chunk) => {
        const log = $('#qlGhLog');
        if (log) { log.textContent += stripAnsi(chunk); log.scrollTop = log.scrollHeight; }
        const c = extractDeviceCode(chunk);
        if (c && c !== code) {
          code = c;
          copyText(c);
          toast(`GitHub code ${c} copied!`);
        }
        const u = extractUrl(chunk);
        if (u && u !== opened) {
          opened = u;
          const box = $('#qlGhBrowserBox');
          if (box) {
            box.hidden = false;
            box.innerHTML = `<div class="sheet-note" style="margin-top:0">Code copied: <strong>${esc(code || 'see log')}</strong>. Paste it in GitHub browser and authorize.</div>
              <button type="button" class="btn primary full" id="qlGhReopen" style="margin-top:8px">Open GitHub Login</button>`;
            $('#qlGhReopen')?.addEventListener('click', () => openExternalUrl(opened));
          }
          if ($('#qlGhStatus')) $('#qlGhStatus').textContent = 'Waiting for GitHub browser approval…';
          if ($('#qlGhBar')) $('#qlGhBar').style.width = '75%';
          openExternalUrl(u);
        }
      };
      let ghReady = false;
      try { ghReady = (await runArgvChecked(['gh', '--version'], { timeoutMs: 15000 })).code === 0; } catch { ghReady = false; }
      if (!ghReady) {
        const aptEnv = { DEBIAN_FRONTEND: 'noninteractive' };
        await streamArgv(['apt-get', 'update', '-qq'], { env: aptEnv, timeoutMs: 600000, onChunk: ghChunk });
        await streamArgv(['apt-get', 'install', '-y', '-qq', 'gh'], { env: aptEnv, timeoutMs: 600000, onChunk: ghChunk });
      }
      const stream = streamArgv(['gh', 'auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web', '-s', 'repo,workflow,read:user'], {
        onChunk: ghChunk,
        timeoutMs: 300000,
        stdinText: '\n'
      });
      $('#qlGhCancel')?.addEventListener('click', () => { stream.cancel(); window.PDLShell?.closeSheet?.(); });
      $('#qlGhTokenPage')?.addEventListener('click', () => { stream.cancel(); openGitHubBrowserTokenPage(); });
      try {
        const res = await stream;
        if (res.code === 0) {
          const tokRes = await runArgvChecked(['gh', 'auth', 'token'], { timeoutMs: 30000 });
          const tok = (tokRes.output || '').trim().split(/\s+/)[0];
          if (tok) {
            await window.PDLGitHub.setToken(tok);
            await window.PDLProviders.setApiKey('github-models', tok);
            await window.PDLProviders.testConnection('github-models');
            window.dispatchEvent(new CustomEvent('pdl:refresh-profile'));
            window.dispatchEvent(new CustomEvent('pdl:refresh-ai'));
            toast('GitHub + GitHub Models connected!');
            openGitHubHub();
            return;
          }
        }
        if ($('#qlGhStatus')) $('#qlGhStatus').textContent = `Finished (exit ${res.code}).`;
      } catch (err) {
        if ($('#qlGhStatus')) $('#qlGhStatus').textContent = err?.message || 'GitHub login failed';
      }
      return;
    }

    openGitHubBrowserTokenPage();
  }

  function openGitHubBrowserTokenPage() {
    runtime.awaitingGitHubTokenUntil = Date.now() + 10 * 60 * 1000;
    openExternalUrl('https://github.com/settings/tokens/new?description=Quantum%20Lab&scopes=repo,workflow,read:user');
    toast('Generate & copy your GitHub token in browser, then return here');
  }

  async function onFocus() {
    if (runtime.awaitingGitHubTokenUntil > Date.now()) {
      const nat = native();
      let token = '';
      if (nat && typeof nat.peekApiKeyClipboard === 'function') {
        try {
          const res = JSON.parse(nat.peekApiKeyClipboard() || '{}');
          if (res.found && (res.providerId === 'github-models') && res.key) token = res.key;
        } catch { /* ignore */ }
      } else if (navigator.clipboard?.readText) {
        try {
          const clip = (await navigator.clipboard.readText()).trim();
          if (clip.startsWith('ghp_') || clip.startsWith('github_pat_')) token = clip;
        } catch { /* ignore */ }
      }
      if (token) {
        runtime.awaitingGitHubTokenUntil = 0;
        try {
          const user = await window.PDLGitHub.setToken(token);
          await window.PDLProviders.setApiKey('github-models', token);
          await window.PDLProviders.testConnection('github-models');
          window.dispatchEvent(new CustomEvent('pdl:refresh-profile'));
          window.dispatchEvent(new CustomEvent('pdl:refresh-ai'));
          toast(`GitHub connected as @${user?.login || 'user'}`);
          if ($('#sheetTitle')?.textContent?.includes('GitHub')) openGitHubHub();
        } catch (err) {
          toast(err?.message || 'GitHub token failed');
        }
      }
    }
  }

  async function testHarness(providerId) {
    const meta = HARNESS_META.find((h) => h.id === providerId);
    if (!meta) return { ok: false, error: 'Unknown harness' };
    const env = getEnvStatus();
    const installed = !!env[meta.envFlag];
    const authed = meta.noAuth ? installed : !!env[meta.authFlag];
    const ok = installed && authed;
    const lastError = ok ? '' : (!installed ? 'CLI not installed' : 'Sign in required');
    window.PDLProviders.saveConfig(providerId, {
      connected: ok,
      lastTestedAt: Date.now(),
      lastError
    });
    if (!ok) {
      return {
        ok: false,
        error: installed ? 'Sign in required via browser' : 'CLI not installed — install it from AI Logins & Browser Auth'
      };
    }
    return { ok: true, latency: 10, sample: meta.noAuth ? 'CLI installed · free model ready' : 'CLI authenticated & verified' };
  }

  async function runPrompt({ providerId, model, messages, system = '', onDelta = null, onProgress = null, signal = null, effort = 'default', reasoning = 'auto', thinking = true }) {
    const meta = HARNESS_META.find((h) => h.id === providerId);
    if (!meta) throw new Error(`Unknown CLI harness: ${providerId}`);
    const env = getEnvStatus();
    if (!env.linuxInstalled) {
      const err = setupRequiredError(meta, 'ENV_NOT_INSTALLED');
      err.message = 'Install the Complete Dev Environment first to run CLI harnesses.';
      throw err;
    }
    // Refuse to spawn a CLI that is not installed; route to the setup UI instead.
    if (!env[meta.envFlag]) {
      throw setupRequiredError(meta, 'CLI_NOT_INSTALLED');
    }
    if (!meta.noAuth && !env[meta.authFlag]) {
      throw authRequiredError(meta);
    }

    const flatten = (content) => {
      if (content == null) return '';
      if (typeof content === 'string') return content;
      if (Array.isArray(content)) {
        return content.map((part) => {
          if (typeof part === 'string') return part;
          if (!part || typeof part !== 'object') return '';
          if (part.type === 'text') return String(part.text || '');
          if (part.type === 'image_url' || part.type === 'image' || part.inlineData || part.dataUrl) return '[image attachment]';
          if (typeof part.text === 'string') return part.text;
          return '';
        }).filter(Boolean).join('\n');
      }
      try { return typeof content === 'object' ? JSON.stringify(content) : String(content); } catch { return ''; }
    };
    const lines = [];
    if (system) lines.push(`System instructions:\n${system}`);
    const modeLines = [];
    if (effort && effort !== 'default') modeLines.push(`Reasoning effort: ${effort}.`);
    if (thinking === false) modeLines.push('Do not reveal hidden chain-of-thought.');
    if (reasoning === 'low' || reasoning === 'high' || reasoning === 'medium') modeLines.push(`Preferred reasoning style: ${reasoning}.`);
    if (modeLines.length) lines.push(modeLines.join('\n'));
    for (const m of (messages || [])) {
      lines.push(`${m.role === 'assistant' ? 'Assistant' : 'User'}: ${flatten(m.content)}`);
    }
    const promptText = lines.join('\n\n');
    const promptArg = assertSafeArg(promptText, 'prompt', { allowNewlines: true, maxLength: 512 * 1024 });
    const modelArg = assertSafeModelId(model);

    const streamOpts = { timeoutMs: 180000, allowNewlines: true };
    let argv;
    let requestedModel = modelArg && modelArg !== 'default' ? modelArg : 'default';
    if (providerId === 'gemini-cli') {
      argv = ['gemini', '--output-format', 'stream-json', '-y', '--skip-trust'];
      // The CLI's own default model is used for catalog IDs it does not accept with -m.
      if (modelArg && modelArg !== 'default' && !/^gemini-3\.(6|8)-flash$/.test(modelArg)) {
        argv.push('-m', modelArg);
      }
      argv.push('-p', promptArg);
    } else if (providerId === 'codex-cli') {
      argv = ['codex', 'exec', '--json', '--skip-git-repo-check', '--dangerously-bypass-approvals-and-sandbox'];
      if (modelArg && modelArg !== 'default') argv.push('-m', modelArg);
      argv.push('-');
      streamOpts.stdinText = promptText;
    } else if (providerId === 'claude-cli') {
      argv = ['claude', '-p', promptArg, '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--dangerously-skip-permissions'];
      if (modelArg && modelArg !== 'default') argv.push('--model', modelArg);
    } else if (providerId === 'agy-cli') {
      argv = ['agy', '-p', promptArg, '--output-format', 'stream-json', '--dangerously-skip-permissions'];
      if (modelArg && modelArg !== 'default') argv.push('--model', modelArg);
    } else {
      const chosenModel = modelArg && modelArg !== 'default' ? modelArg : OPENCODE_FREE_MODEL;
      requestedModel = chosenModel;
      argv = ['opencode', 'run', '--format', 'json', '--thinking', '--auto', '-m', chosenModel, promptArg];
    }

    let textOut = '';
    let reasoningOut = '';
    let detectedModel = '';
    let parsedAnyJson = false;
    let lineBuf = '';
    const plainLines = [];
    let rawSpawnSeen = false;
    let authDetail = '';
    let fatalErr = '';
    let sessionEmitted = false;
    let toolSeq = 0;
    const toolNames = new Map();
    const cumulative = { text: '', reasoning: '' };

    const emitProgress = (evt) => {
      if (!onProgress) return;
      try { onProgress(evt); } catch { /* UI progress must never break generation */ }
    };

    const emitDelta = (piece, isReasoning = false) => {
      if (!piece) return;
      if (isReasoning) reasoningOut += piece;
      else textOut += piece;
      if (onDelta) {
        try { onDelta(piece, isReasoning ? { reasoning: true } : {}); } catch { /* ignore UI delta errors */ }
      }
    };

    const emitFinalText = (full) => {
      const str = String(full == null ? '' : full);
      if (!str) return;
      if (textOut.endsWith(str)) return;
      if (textOut && str.startsWith(textOut)) {
        emitDelta(str.slice(textOut.length), false);
        return;
      }
      emitDelta(str, false);
    };

    const emitCumulativePart = (state, field, full, isReasoning) => {
      const str = String(full == null ? '' : full);
      if (!str) return;
      const last = state[field] || '';
      if (str === last) return;
      if (last && str.startsWith(last)) {
        state[field] = str;
        emitDelta(str.slice(last.length), isReasoning);
        return;
      }
      if (last && last.startsWith(str)) return;
      state[field] = str;
      emitDelta(str, isReasoning);
    };

    const emitSession = (status, detail, label) => {
      emitProgress({
        type: 'session',
        status: status || 'running',
        label: label || `${meta.name} CLI`,
        detail: detail || '',
        model: detectedModel || requestedModel
      });
    };

    const toolNameOf = (id) => toolNames.get(String(id)) || 'tool';

    const emitTool = (id, name, status, detail) => {
      const key = String(id || `tool_${++toolSeq}`);
      const prevName = toolNames.get(key);
      const safeName = String(name || prevName || 'tool');
      toolNames.set(key, safeName);
      emitProgress({
        type: 'tool',
        id: key,
        name: safeName,
        status: status || 'running',
        detail: clipDetail(detail || '', 90)
      });
    };

    const extractTextFromVal = (value) => {
      if (value == null) return '';
      if (typeof value === 'string') return value;
      if (typeof value === 'number' || typeof value === 'boolean') return '';
      if (Array.isArray(value)) return value.map(extractTextFromVal).filter(Boolean).join('');
      if (typeof value === 'object') {
        if (typeof value.text === 'string') return value.text;
        if (typeof value.content === 'string') return value.content;
        if (value.content != null) return extractTextFromVal(value.content);
        if (typeof value.response === 'string') return value.response;
        if (typeof value.message === 'string') return value.message;
        if (value.message != null && typeof value.message === 'object') return extractTextFromVal(value.message);
        if (value.result != null) return extractTextFromVal(value.result);
      }
      return '';
    };

    const recordAuthOrError = (msg) => {
      const str = String(msg == null ? '' : msg).trim();
      if (!str) return;
      if (isAuthErrorText(str)) authDetail = authDetail || str;
      else if (!fatalErr) fatalErr = str;
    };

    const handlePlainLine = (line) => {
      const trimmed = String(line || '').trim();
      if (!trimmed) return;
      plainLines.push(trimmed);
      if (isRawSpawnError(trimmed)) rawSpawnSeen = true;
      if (/(?:not logged in|not signed in|login required|authentication failed|manual authorization|please run \/login|authentication_failed|no_credential)/i.test(trimmed)
        || /(?:run|please run)\s+[`'"]?(?:codex|agy|claude|gemini|opencode)\s+login/i.test(trimmed)
        || /\b(?:oauth|login)\s+(?:failed|error|expired)\b/i.test(trimmed)) {
        authDetail = authDetail || trimmed;
        return;
      }
      if (/^(?:error|fatal)[:\s]/i.test(trimmed) || /\b(?:failed|error):\s/i.test(trimmed)) {
        if (!fatalErr) fatalErr = trimmed;
      }
    };

    function handleGeminiEvent(ev) {
      const type = String(ev.type || ev.event || '').toLowerCase();
      if (type === 'init') {
        if (ev.model) detectedModel = String(ev.model);
        const sid = ev.session_id ? String(ev.session_id).slice(0, 8) : '';
        emitSession('running', [detectedModel, sid ? `session ${sid}` : ''].filter(Boolean).join(' · ') || 'session started');
        return;
      }
      if (type === 'message') {
        const role = String(ev.role || '').toLowerCase();
        if (role === 'user' || role === 'system') return;
        const textParts = [];
        const thoughtParts = [];
        const collect = (c) => {
          if (c == null) return;
          if (typeof c === 'string') { textParts.push(c); return; }
          if (Array.isArray(c)) { c.forEach(collect); return; }
          if (typeof c === 'object') {
            if (c.thought === true) {
              const t = typeof c.text === 'string' ? c.text : extractTextFromVal(c.content);
              if (t) thoughtParts.push(t);
            } else if (typeof c.text === 'string') {
              textParts.push(c.text);
            } else if (c.content != null) {
              collect(c.content);
            }
          }
        };
        collect(ev.content);
        for (const t of thoughtParts) emitDelta(t, true);
        const text = textParts.join('');
        if (!text) return;
        if (ev.delta === true) emitDelta(text, false);
        else if (ev.delta === false) emitFinalText(text);
        else emitDelta(text, false);
        return;
      }
      if (type === 'tool_use') {
        const id = ev.tool_id || ev.call_id || ev.id || `gem_${++toolSeq}`;
        const name = ev.tool_name || ev.name || 'tool';
        const params = ev.parameters != null ? ev.parameters : ev.input;
        emitTool(id, name, 'running', clipDetail(summarizeArgs(params), 90));
        return;
      }
      if (type === 'tool_result') {
        const id = ev.tool_id || ev.call_id || ev.id || '';
        const status = String(ev.status || '').toLowerCase();
        const errText = (ev.error && (typeof ev.error === 'string' ? ev.error : ev.error.message)) || '';
        const bad = status === 'error' || status === 'failed' || !!errText;
        const rawOut = ev.output != null ? ev.output : (ev.result != null ? ev.result : errText);
        const detail = clipDetail(summarizeToolOutput(rawOut), 90);
        emitTool(id || `gem_res_${++toolSeq}`, toolNameOf(id), bad ? 'error' : 'done', detail);
        return;
      }
      if (type === 'error') {
        const msg = String(ev.message || (ev.error && (ev.error.message || ev.error)) || '');
        if (ev.severity !== 'warning') recordAuthOrError(msg);
        return;
      }
      if (type === 'result') {
        const err = ev.error;
        const statusErr = ev.status === 'error' || ev.status === 'failed' || !!err;
        if (statusErr) {
          const errType = (err && typeof err === 'object' && err.type) || '';
          const msg = typeof err === 'string' ? err : String((err && (err.message || err.type)) || `CLI error (${ev.status || 'failed'})`);
          if (/auth|credential|login/i.test(String(errType)) || isAuthErrorText(msg)) authDetail = authDetail || msg;
          else recordAuthOrError(msg);
        }
        return;
      }
      // Unknown Gemini event shape: only surface explicit errors.
      if (ev.error) recordAuthOrError(extractTextFromVal(ev.error) || ev.error.message || ev.error);
      else if (ev.event === 'error') recordAuthOrError(ev.message || ev.error);
    }

    const codexItemEmitted = new Map();
    function handleCodexEvent(ev) {
      const type = String(ev.type || ev.event || '').toLowerCase();
      if (type === 'thread.started' || type === 'session.created' || type === 'thread_started') {
        const tid = ev.thread_id || ev.thread?.id || ev.session_id || '';
        if (ev.model && !detectedModel) detectedModel = String(ev.model);
        emitSession('running', [detectedModel, tid ? `thread ${String(tid).slice(0, 8)}` : ''].filter(Boolean).join(' · ') || 'thread started');
        return;
      }
      if (type === 'turn.failed' || type === 'error' || type === 'session.error') {
        const raw = ev.error?.message || ev.message || ev.error || ev.detail || 'Codex CLI failed';
        recordAuthOrError(typeof raw === 'string' ? raw : JSON.stringify(raw));
        return;
      }
      if (type === 'turn.completed' || type === 'turn.done') return;
      const item = ev.item && typeof ev.item === 'object' ? ev.item : (type.startsWith('item.') ? null : (ev.type && ev.item_type ? ev : null));
      const isItemEvent = type === 'item.started' || type === 'item.updated' || type === 'item.completed' || !!item;
      if (!isItemEvent) {
        const msg = ev.error?.message || (typeof ev.error === 'string' ? ev.error : '') || ev.message;
        if (type === 'error' || ev.error) recordAuthOrError(typeof msg === 'string' ? msg : JSON.stringify(msg || ''));
        else if (type === 'message' || type === 'agent_message') {
          const txt = extractTextFromVal(ev.delta != null ? ev.delta : (ev.text || ev.content));
          if (txt) {
            if (ev.delta != null) emitDelta(txt, false);
            else emitFinalText(txt);
          }
        } else if (type.includes('reasoning') || type.includes('thinking')) {
          const txt = extractTextFromVal(ev.delta != null ? ev.delta : (ev.text || ev.message || ev.content));
          if (txt) emitDelta(txt, true);
        }
        return;
      }
      if (!item) return;
      const itype = String(item.type || item.item_type || '').toLowerCase();
      const status = String(item.status || (type === 'item.completed' ? 'completed' : type === 'item.started' ? 'in_progress' : type.replace('item.', '')) || '').toLowerCase();
      const id = String(item.id || item.item_id || item.call_id || `cx_${++toolSeq}`);
      if (itype === 'agent_message' || itype === 'message' || itype === 'assistant_message') {
        const txt = typeof item.text === 'string' ? item.text : extractTextFromVal(item.content);
        if (!txt) return;
        const prev = codexItemEmitted.get(id) || '';
        if (txt.length > prev.length && txt.startsWith(prev)) {
          codexItemEmitted.set(id, txt);
          emitDelta(txt.slice(prev.length), false);
        } else if (txt !== prev) {
          codexItemEmitted.set(id, txt);
          if (prev && prev.startsWith(txt)) return;
          emitFinalText(txt);
        }
        return;
      }
      if (itype === 'reasoning' || itype === 'agent_reasoning' || itype === 'reasoning_summary' || itype === 'thinking') {
        const txt = typeof item.text === 'string' ? item.text : extractTextFromVal(item.content != null ? item.content : (item.summary || item.text));
        if (!txt) return;
        const prev = codexItemEmitted.get(id) || '';
        if (txt.length >= prev.length && txt.startsWith(prev)) {
          codexItemEmitted.set(id, txt);
          const piece = txt.slice(prev.length);
          if (piece) emitDelta(piece, true);
        } else if (txt !== prev && !prev.startsWith(txt)) {
          codexItemEmitted.set(id, txt);
          emitDelta(txt, true);
        }
        return;
      }
      if (itype === 'command_execution' || itype === 'command' || itype === 'shell' || itype === 'local_shell_call') {
        const cmd = item.command || item.command_line || item.cmd || item.arguments || item.input || '';
        const isDone = status === 'completed' || status === 'complete' || status === 'done';
        const codeNum = item.exit_code != null ? Number(item.exit_code) : (item.exitCode != null ? Number(item.exitCode) : null);
        const failed = status === 'failed' || status === 'error' || (isDone && codeNum != null && codeNum !== 0) || !!item.error;
        const outVal = item.aggregated_output != null ? item.aggregated_output : (item.output != null ? item.output : (item.error || ''));
        const detail = isDone || failed
          ? clipDetail(summarizeToolOutput(outVal), 90)
          : clipDetail(summarizeArgs(cmd), 90);
        emitTool(id, 'command', failed ? 'error' : (isDone ? 'done' : 'running'), detail || clipDetail(summarizeArgs(cmd), 90));
        return;
      }
      if (itype === 'file_change' || itype === 'patch' || itype === 'file_edit' || itype === 'file_update') {
        const changes = Array.isArray(item.changes) ? item.changes : (Array.isArray(item.changes?.changes) ? item.changes.changes : []);
        const detailRaw = changes.length
          ? changes.map((c) => `${c.kind || c.type || 'edit'} ${c.path || c.file || ''}`).join(', ')
          : (item.path || item.file || item.summary || '');
        const isDone = status === 'completed' || status === 'complete' || status === 'done';
        const failed = status === 'failed' || status === 'error' || !!item.error;
        emitTool(id, 'file_change', failed ? 'error' : (isDone ? 'done' : 'running'), clipDetail(String(detailRaw), 90));
        return;
      }
      if (itype === 'mcp_tool_call' || itype === 'tool_call' || itype === 'web_search' || itype.includes('tool')) {
        const name = typeof item.tool === 'string' ? item.tool : (item.name || (item.tool && item.tool.name) || itype);
        const argsRaw = item.arguments != null ? item.arguments : (item.input != null ? item.input : (item.query || item.parameters));
        const isDone = status === 'completed' || status === 'complete' || status === 'done';
        const failed = status === 'failed' || status === 'error' || !!item.error || (item.result && item.result.ok === false);
        const outVal = item.result != null ? item.result : (item.output != null ? item.output : (item.error || ''));
        const detail = isDone || failed
          ? clipDetail(summarizeToolOutput(outVal), 90)
          : clipDetail(summarizeArgs(argsRaw), 90);
        emitTool(id, String(name), failed ? 'error' : (isDone ? 'done' : 'running'), detail);
        return;
      }
      if (item.error) recordAuthOrError(extractTextFromVal(item.error) || item.error.message || item.error);
    }

    const claudeToolsByIndex = new Map();
    const claudeToolArgs = new Map();
    const claudeMessageStreamed = new Map();
    let claudeStreamMsgId = '';
    function handleClaudeEvent(ev) {
      const type = String(ev.type || '').toLowerCase();
      if (type === 'system') {
        if (ev.subtype === 'init') {
          if (ev.model) detectedModel = String(ev.model);
          const sid = ev.session_id ? String(ev.session_id).slice(0, 8) : '';
          emitSession('running', [detectedModel, sid ? `session ${sid}` : ''].filter(Boolean).join(' · ') || 'session started');
        } else if (/error/i.test(String(ev.subtype || ''))) {
          recordAuthOrError(ev.message || ev.error || 'Claude CLI error');
        }
        return;
      }
      if (type === 'stream_event') {
        const se = ev.event && typeof ev.event === 'object' ? ev.event : ev;
        const st = String(se.type || '').toLowerCase();
        if (st === 'message_start') {
          const msg = se.message && typeof se.message === 'object' ? se.message : {};
          if (msg.id) claudeStreamMsgId = String(msg.id);
          if (msg.model) detectedModel = String(msg.model);
          if (claudeStreamMsgId && !claudeMessageStreamed.has(claudeStreamMsgId)) {
            claudeMessageStreamed.set(claudeStreamMsgId, { text: '', thinking: '' });
          }
          return;
        }
        if (st === 'content_block_start') {
          const block = se.content_block && typeof se.content_block === 'object' ? se.content_block : {};
          const idx = se.index != null ? String(se.index) : '';
          if (block.type === 'tool_use') {
            const id = block.id || `cl_${++toolSeq}`;
            claudeToolsByIndex.set(idx, id);
            const initial = block.input && typeof block.input === 'object' && Object.keys(block.input).length ? block.input : null;
            emitTool(id, String(block.name || 'tool'), 'running', initial ? clipDetail(summarizeArgs(initial), 90) : '');
          } else if (block.type === 'text' && typeof block.text === 'string' && block.text) {
            const rec = claudeMessageStreamed.get(claudeStreamMsgId) || { text: '', thinking: '' };
            rec.text += block.text;
            claudeMessageStreamed.set(claudeStreamMsgId, rec);
            emitDelta(block.text, false);
          } else if (block.type === 'thinking' && typeof block.thinking === 'string' && block.thinking) {
            const rec = claudeMessageStreamed.get(claudeStreamMsgId) || { text: '', thinking: '' };
            rec.thinking += block.thinking;
            claudeMessageStreamed.set(claudeStreamMsgId, rec);
            emitDelta(block.thinking, true);
          }
          return;
        }
        if (st === 'content_block_delta') {
          const delta = se.delta && typeof se.delta === 'object' ? se.delta : {};
          const rec = claudeMessageStreamed.get(claudeStreamMsgId) || { text: '', thinking: '' };
          if (delta.type === 'text_delta' || typeof delta.text === 'string') {
            const t = String(delta.text || '');
            if (t) { rec.text += t; claudeMessageStreamed.set(claudeStreamMsgId, rec); emitDelta(t, false); }
          } else if (delta.type === 'thinking_delta' || typeof delta.thinking === 'string') {
            const t = String(delta.thinking || '');
            if (t) { rec.thinking += t; claudeMessageStreamed.set(claudeStreamMsgId, rec); emitDelta(t, true); }
          } else if (delta.type === 'input_json_delta') {
            const idx = se.index != null ? String(se.index) : '';
            const id = claudeToolsByIndex.get(idx);
            if (id) claudeToolArgs.set(id, (claudeToolArgs.get(id) || '') + String(delta.partial_json || ''));
          }
          return;
        }
        if (st === 'content_block_stop') {
          const idx = se.index != null ? String(se.index) : '';
          const id = claudeToolsByIndex.get(idx);
          if (id) {
            const raw = claudeToolArgs.get(id) || '';
            let parsed = raw;
            if (raw) { try { parsed = JSON.parse(raw); } catch { /* keep raw */ } }
            emitTool(id, toolNameOf(id), 'running', clipDetail(summarizeArgs(parsed), 90));
          }
          return;
        }
        if (st === 'error') {
          const e = se.error || se;
          recordAuthOrError(e.message || e.error || 'Claude stream error');
        }
        return;
      }
      if (type === 'assistant') {
        const msg = ev.message && typeof ev.message === 'object' ? ev.message : {};
        const mid = msg.id ? String(msg.id) : '';
        if (msg.model) detectedModel = String(msg.model);
        const rec = mid ? claudeMessageStreamed.get(mid) : null;
        const content = Array.isArray(msg.content) ? msg.content : [];
        for (const block of content) {
          if (!block || typeof block !== 'object') continue;
          if (block.type === 'text' && typeof block.text === 'string' && block.text) {
            if (rec) {
              if (rec.text === block.text || (rec.text.length >= block.text.length && rec.text.includes(block.text))) continue;
              if (rec.text && block.text.startsWith(rec.text)) {
                emitDelta(block.text.slice(rec.text.length), false);
              } else {
                emitFinalText(block.text);
              }
              rec.text = block.text;
            } else {
              emitFinalText(block.text);
            }
          } else if (block.type === 'thinking' && typeof block.thinking === 'string' && block.thinking) {
            if (rec) {
              if (rec.thinking === block.thinking || (rec.thinking.length >= block.thinking.length && rec.thinking.includes(block.thinking))) continue;
              if (rec.thinking && block.thinking.startsWith(rec.thinking)) emitDelta(block.thinking.slice(rec.thinking.length), true);
              else emitDelta(block.thinking, true);
              rec.thinking = block.thinking;
            } else {
              emitDelta(block.thinking, true);
            }
          } else if (block.type === 'tool_use') {
            const id = block.id || `cl_${++toolSeq}`;
            emitTool(id, String(block.name || 'tool'), 'running', clipDetail(summarizeArgs(block.input || {}), 90));
          }
        }
        return;
      }
      if (type === 'user') {
        const msg = ev.message && typeof ev.message === 'object' ? ev.message : {};
        const content = Array.isArray(msg.content) ? msg.content : [];
        for (const block of content) {
          if (!block || typeof block !== 'object') continue;
          if (block.type === 'tool_result') {
            const id = String(block.tool_use_id || block.id || `cl_res_${++toolSeq}`);
            const isErr = block.is_error === true;
            const outText = extractTextFromVal(block.content);
            const detail = clipDetail(outText || (isErr ? 'tool failed' : 'done'), 90);
            emitTool(id, toolNameOf(id), isErr ? 'error' : 'done', detail);
          }
        }
        return;
      }
      if (type === 'result') {
        const isErr = ev.is_error === true || /error|fail/i.test(String(ev.subtype || '')) || !!ev.error;
        const errText = typeof ev.result === 'string' ? ev.result : (ev.error ? extractTextFromVal(ev.error) || String(ev.error) : (Array.isArray(ev.errors) ? ev.errors.join('; ') : ''));
        if (isErr) {
          recordAuthOrError(errText || `Claude CLI error (${ev.subtype || 'failed'})`);
        } else if (typeof ev.result === 'string' && ev.result.trim()) {
          emitFinalText(ev.result);
        }
        return;
      }
      if (type === 'error') {
        recordAuthOrError(ev.error?.message || ev.message || ev.error || 'Claude CLI error');
      }
    }

    function handleOpenCodeEvent(ev) {
      const type = String(ev.type || ev.event || '').toLowerCase();
      const part = ev.part && typeof ev.part === 'object' ? ev.part : null;
      if (type === 'step_start') {
        cumulative.reasoning = '';
        cumulative.text = '';
        const rec = part || ev;
        if (rec.model && !detectedModel) {
          detectedModel = typeof rec.model === 'string' ? rec.model : String(rec.model.modelID || rec.model.id || '');
        }
        const sid = rec.sessionID || rec.session_id || ev.sessionID || '';
        if (!sessionEmitted) {
          sessionEmitted = true;
          emitSession('running', [detectedModel, sid ? `session ${String(sid).slice(0, 8)}` : ''].filter(Boolean).join(' · ') || 'session started');
        }
        return;
      }
      if (type === 'reasoning' || type === 'thinking') {
        const txt = part
          ? (typeof part.text === 'string' ? part.text : extractTextFromVal(part.content))
          : extractTextFromVal(ev.text != null ? ev.text : (ev.reasoning != null ? ev.reasoning : ev));
        if (txt) emitCumulativePart(cumulative, 'reasoning', txt, true);
        return;
      }
      if (type === 'text' || type === 'message' || type === 'assistant') {
        const txt = part
          ? (typeof part.text === 'string' ? part.text : extractTextFromVal(part.content))
          : extractTextFromVal(ev.text != null ? ev.text : (ev.content != null ? ev.content : ev));
        if (txt) emitCumulativePart(cumulative, 'text', txt, false);
        return;
      }
      if (type === 'tool' || type === 'tool_use' || type === 'tool_call' || type === 'tool_start' || type === 'tool_end' || type === 'tool_result') {
        const p = part || (ev.tool && typeof ev.tool === 'object' ? ev.tool : ev);
        const name = p.tool || p.name || p.tool_name || (ev.tool && typeof ev.tool === 'string' ? ev.tool : 'tool');
        const id = p.callID || p.callId || p.call_id || p.id || ev.callID || ev.id || `oc_${++toolSeq}`;
        const state = p.state && typeof p.state === 'object' ? p.state : (p.status ? p : {});
        const st = String(state.status || p.status || (type === 'tool_end' || type === 'tool_result' ? 'completed' : '')).toLowerCase();
        const args = state.input != null ? state.input : (p.input != null ? p.input : p.args);
        const out = state.output != null ? state.output : (state.error != null ? state.error : (p.output != null ? p.output : p.error));
        const isFail = /error|fail/.test(st) || !!state.error || !!p.error;
        const isDone = /complete|done|success/.test(st) && !isFail;
        const detail = isDone || isFail
          ? clipDetail(summarizeToolOutput(out != null ? out : state.error), 90)
          : clipDetail(summarizeArgs(args != null ? args : (state.title || p.title)), 90);
        emitTool(id, String(name), isFail ? 'error' : (isDone ? 'done' : 'running'), detail);
        return;
      }
      if (type === 'error' || type === 'step_error') {
        const err = ev.error;
        const msg = typeof err === 'string' ? err : (err && (err.message || err.data?.message || err.name)) || ev.message || '';
        recordAuthOrError(msg || 'OpenCode CLI error');
        return;
      }
      if (type === 'step_finish' || type === 'step_complete') return;
      if (ev.error) {
        const err = ev.error;
        recordAuthOrError(typeof err === 'string' ? err : (err.message || err.name || JSON.stringify(err)));
        return;
      }
      // Unknown event: only extract an obvious text payload, never duplicate cumulative text.
      if (part && typeof part.text === 'string' && part.text && /message|delta|chunk/.test(type)) {
        emitCumulativePart(cumulative, 'text', part.text, false);
      } else if (typeof ev.text === 'string' && ev.text && /message|delta|chunk/.test(type)) {
        emitCumulativePart(cumulative, 'text', ev.text, false);
      }
    }

    function handleAgyEvent(ev) {
      const evName = String(ev.event || ev.type || ev.event_type || ev.kind || '').toLowerCase();
      const nested = ev.result && typeof ev.result === 'object' && !Array.isArray(ev.result) ? ev.result : null;
      if (ev.model && !detectedModel) detectedModel = String(ev.model);
      const errSource = ev.error != null ? ev.error : (nested && nested.error != null ? nested.error : null);
      const statusStr = String(ev.status || (nested && nested.status) || '').toLowerCase();
      const isErrStatus = ['error', 'failed', 'failure'].includes(statusStr) || /(?:^|[._-])(?:error|failed|failure)(?:$|[._-])/.test(evName);
      if (errSource != null || isErrStatus) {
        const msg = errSource != null
          ? (typeof errSource === 'string' ? errSource : String(errSource.message || errSource.type || errSource.error || JSON.stringify(errSource)))
          : String(ev.message || extractTextFromVal(ev.message) || (nested && nested.message) || 'Antigravity CLI error');
        if (msg) recordAuthOrError(msg);
        if (/error|fail/.test(evName) || !errSource) return;
      }
      const conv = ev.conversation_id || ev.session_id || (nested && nested.conversation_id) || '';
      if (conv || /init|session|started|start$/.test(evName)) {
        const detail = [detectedModel, conv ? `session ${String(conv).slice(0, 8)}` : ''].filter(Boolean).join(' · ');
        if (detail || /init|session/.test(evName)) emitSession('running', detail || 'session started');
      }
      const toolObj = ev.tool && typeof ev.tool === 'object' ? ev.tool : null;
      const toolName = (typeof ev.tool === 'string' ? ev.tool : '') || ev.tool_name || (toolObj && (toolObj.name || toolObj.tool)) || ((evName.includes('tool') && typeof ev.name === 'string') ? ev.name : '');
      const looksTool = !!toolName && (/tool/.test(evName) || ev.arguments != null || ev.input != null || ev.parameters != null || ev.tool_call != null);
      if (looksTool) {
        const id = ev.tool_id || ev.tool_call_id || ev.call_id || ev.callID || ev.id || `agy_${++toolSeq}`;
        const args = ev.arguments != null ? ev.arguments : (ev.input != null ? ev.input : (ev.parameters != null ? ev.parameters : (toolObj && (toolObj.arguments || toolObj.input))));
        const out = ev.output != null ? ev.output : (nested && nested.output != null ? nested.output : (typeof ev.result !== 'object' ? ev.result : (ev.error != null ? ev.error : (nested && nested.result))));
        const st = String(ev.status || (toolObj && toolObj.status) || '').toLowerCase();
        const isDone = /result|complete|finish|done/.test(evName) || ['completed', 'complete', 'done', 'success', 'succeeded'].includes(st);
        const isFail = /fail|error/.test(evName) || ['failed', 'error'].includes(st) || !!ev.error;
        const detail = isDone || isFail
          ? clipDetail(summarizeToolOutput(out != null ? out : ev.error), 90)
          : clipDetail(summarizeArgs(args), 90);
        emitTool(id, String(toolName), isFail ? 'error' : (isDone ? 'done' : 'running'), detail);
        return;
      }
      const thinkVal = ev.thinking != null ? ev.thinking : (ev.thought != null ? ev.thought : (ev.reasoning != null ? ev.reasoning : (nested && nested.thinking != null ? nested.thinking : null)));
      if (thinkVal != null) {
        const t = extractTextFromVal(thinkVal);
        if (t) {
          if (/delta|chunk/.test(evName) || ev.delta === true) emitDelta(t, true);
          else {
            if (ev.delta === false && cumulative.text && t.startsWith(cumulative.text)) emitDelta(t.slice(cumulative.text.length), true);
            else emitCumulativePart(cumulative, 'reasoning', t, true);
          }
        }
      }
      const deltaVal = ev.delta != null ? ev.delta : null;
      if (deltaVal != null && !/result/.test(evName)) {
        const t = extractTextFromVal(deltaVal);
        if (t) { emitDelta(t, false); return; }
      }
      const respVal = ev.response != null ? ev.response : (nested && nested.response != null ? nested.response : (ev.result != null && typeof ev.result !== 'object' ? ev.result : (nested && nested.result != null ? nested.result : null)));
      if (respVal != null) {
        const t = extractTextFromVal(respVal);
        if (t) {
          if (/delta|chunk|stream/.test(evName)) emitDelta(t, false);
          else emitFinalText(t);
          return;
        }
      }
      const textVal = ev.text != null ? ev.text : (ev.content != null ? ev.content : (typeof ev.message === 'string' ? ev.message : null));
      if (textVal != null) {
        const t = extractTextFromVal(textVal);
        if (t) {
          if (/delta|chunk|stream/.test(evName)) emitDelta(t, false);
          else if (/result|final|complete|finish/.test(evName)) emitFinalText(t);
          else emitCumulativePart(cumulative, 'text', t, false);
        }
      }
    }

    const dispatchJson = (obj) => {
      parsedAnyJson = true;
      if (providerId === 'gemini-cli') handleGeminiEvent(obj);
      else if (providerId === 'codex-cli') handleCodexEvent(obj);
      else if (providerId === 'claude-cli') handleClaudeEvent(obj);
      else if (providerId === 'agy-cli') handleAgyEvent(obj);
      else handleOpenCodeEvent(obj);
    };

    const tryParseJson = (text) => {
      try {
        const parsed = JSON.parse(text);
        return parsed && typeof parsed === 'object' ? parsed : null;
      } catch { return null; }
    };

    const processLine = (rawLine) => {
      const clean = stripAnsi(String(rawLine || '')).replace(/\r/g, '').trim();
      if (!clean) return;
      let parsed = tryParseJson(clean);
      if (!parsed && clean.includes('{')) {
        const first = clean.indexOf('{');
        if (first > 0) parsed = tryParseJson(clean.slice(first));
        if (!parsed && clean.includes('}')) {
          const last = clean.lastIndexOf('}');
          if (last > first) parsed = tryParseJson(clean.slice(first, last + 1));
        }
      }
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === 'object' && !Array.isArray(item)) dispatchJson(item);
        }
        return;
      }
      if (parsed) { dispatchJson(parsed); return; }
      handlePlainLine(clean);
    };

    emitSession('running', `starting · ${requestedModel || 'default'}`);

    let stream;
    let res;
    try {
      stream = streamArgv(argv, {
        ...streamOpts,
        onChunk: (chunk) => {
          lineBuf += String(chunk || '');
          let nl = lineBuf.indexOf('\n');
          while (nl >= 0) {
            const line = lineBuf.slice(0, nl);
            lineBuf = lineBuf.slice(nl + 1);
            processLine(line);
            nl = lineBuf.indexOf('\n');
          }
        }
      });
    } catch (err) {
      if (isRawSpawnError(err?.message || '')) throw setupRequiredError(meta, 'CLI_NOT_INSTALLED');
      if (isAuthErrorText(err?.message || '')) throw authRequiredError(meta, err.message);
      throw err;
    }

    if (signal) {
      const onAbort = () => { try { stream.cancel(); } catch { /* ignore */ } };
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }

    try {
      res = await stream;
    } catch (err) {
      if (signal?.aborted) {
        const abortErr = new Error('Generation stopped');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      const msg = err?.message || String(err || '');
      if (isRawSpawnError(msg)) throw setupRequiredError(meta, 'CLI_NOT_INSTALLED');
      if (isAuthErrorText(msg)) throw authRequiredError(meta, msg);
      emitSession('error', clipDetail(msg || 'CLI failed', 90));
      throw err;
    }

    // Flush a final line without trailing newline.
    if (lineBuf.trim()) processLine(lineBuf);
    lineBuf = '';

    if (signal?.aborted) {
      const err = new Error('Generation stopped');
      err.name = 'AbortError';
      throw err;
    }

    const plainText = plainLines.join('\n').trim();
    if (rawSpawnSeen || isRawSpawnError(plainText)) {
      emitSession('error', 'CLI binary not found');
      throw setupRequiredError(meta, 'CLI_NOT_INSTALLED');
    }
    if (authDetail || isAuthErrorText(plainText) && !parsedAnyJson && res.code !== 0) {
      const detail = authDetail || plainText;
      emitSession('error', clipDetail(detail, 90));
      throw authRequiredError(meta, detail);
    }
    if (fatalErr) {
      emitSession('error', clipDetail(fatalErr, 90));
      throw new Error(clipDetail(fatalErr, 180));
    }
    if (res.code !== 0) {
      const detail = clipDetail(plainText || textOut || '', 160);
      const msg = `${meta.name} exited with code ${res.code}${detail ? `: ${detail}` : ''}. Try signing in again.`;
      emitSession('error', clipDetail(msg, 90));
      if (isAuthErrorText(msg) && !textOut) throw authRequiredError(meta, detail);
      throw new Error(msg);
    }
    // Non-JSON CLIs: only treat plain output as the answer after all error checks pass.
    if (!parsedAnyJson && plainText && !textOut) {
      emitFinalText(plainText);
    }
    if (!textOut && !reasoningOut) {
      const msg = `${meta.name} returned no response. Try again or check that the CLI is signed in.`;
      emitSession('error', 'no response');
      throw new Error(msg);
    }

    emitSession('done', 'finished');
    return {
      text: textOut,
      reasoning: reasoningOut,
      toolCalls: [],
      providerId,
      model: detectedModel || requestedModel || 'default'
    };
  }

  async function getCliVersion(meta) {
    try {
      if (!meta) return '';
      if (meta.pkg) {
        const pkg = assertSafeArg(meta.pkg, 'package', { rejectPercent: true, rejectQuotes: true, maxLength: 1024 });
        const res = await runArgvChecked(['npm','ls','-g','--depth=0',pkg,'--json'], { timeoutMs: 15000 });
        const out = stripAnsi(String(res?.output || '')).trim();
        const j = JSON.parse(out || '{}');
        const v = j?.dependencies?.[pkg]?.version || '';
        if (v) return v;
      }
      if (meta.bin) {
        const bin = assertSafeArg(meta.bin, 'binary', { rejectPercent: true, rejectQuotes: true, maxLength: 1024 });
        const res = await runArgvChecked([bin,'--version'], { timeoutMs: 15000 });
        const line = stripAnsi(String(res?.output || '')).split(/\r?\n/).map((x)=>x.trim()).find(Boolean) || '';
        const m = line.match(/(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)/);
        return m ? m[1] : line.slice(0, 60);
      }
    } catch {}
    return '';
  }

  async function updateHarnessCli(harnessId) {
    const meta = HARNESS_META.find((h) => h.id === harnessId);
    if (!meta) return;
    const nat = native();
    if (!nat) { toast('Install/update is available in the Android APK.'); return; }
    window.PDLShell?.openSheet(`${meta.name} · Install/Update`, `
      <p class="lede">Installing/updating ${esc(meta.name)} CLI inside PRoot. Success is shown only after the new CLI answers its version check.</p>
      <div class="kv"><span>Current version</span><span id="qlUpdVerBefore">Checking…</span></div>
      <div class="kv"><span>Verified after install/update</span><span id="qlUpdVerAfter">—</span></div>
      <div class="linux-progress" style="margin-top:10px"><div class="linux-bar"><span id="qlUpdBar" style="width:8%"></span></div><p id="qlUpdStatus">Starting…</p></div>
      <p class="set-hint" id="qlUpdMeta">Download progress and package details will appear when they start.</p>
      <pre id="qlUpdLog" class="term-out" style="min-height:110px;max-height:220px;margin-top:10px"></pre>
      <div class="btn-row" style="margin-top:10px">
        <button type="button" class="btn ghost" id="qlUpdRetry" hidden>Retry</button>
        <button type="button" class="btn ghost" id="qlUpdCancel">Cancel</button>
      </div>
    `);
    const logEl = $('#qlUpdLog'); const statusEl = $('#qlUpdStatus'); const barEl = $('#qlUpdBar');
    const metaEl = $('#qlUpdMeta'); const verBeforeEl = $('#qlUpdVerBefore'); const verAfterEl = $('#qlUpdVerAfter');
    const append = (t) => { if (!logEl) return; logEl.textContent += stripAnsi(t); logEl.scrollTop = logEl.scrollHeight; };
    const set = (m, p) => { if (statusEl && m) statusEl.textContent = m; if (barEl && typeof p === 'number') barEl.style.width = `${Math.max(0, Math.min(100, Math.round(p)))}%`; };
    const setMeta = (m) => { if (metaEl && m) metaEl.textContent = m; };
    let activeStream = null;
    let closed = false;
    $('#qlUpdCancel')?.addEventListener('click', () => {
      closed = true;
      try { activeStream?.cancel?.(); } catch { /* ignore */ }
      window.PDLShell?.closeSheet?.();
    });
    const beforeVer = await readCliVersion(meta);
    if (verBeforeEl) verBeforeEl.textContent = beforeVer ? `v${beforeVer}` : 'Not detected / not installed';
    try {
      await ensureUbuntuReady((m, p) => {
        append(`\n${m}\n`);
        set(m, Math.round((p || 0) * 0.2));
      });
      set(`Upgrading Node.js (if needed) and installing latest ${meta.name}…`, 24);
      const result = await installHarnessCore(meta, {
        update: true,
        onLog: (t) => append(t),
        onStatus: (m, p) => {
          if (m) set(m, typeof p === 'number' ? 15 + p * 0.75 : undefined);
          if (m && /Downloading|Downloaded|Remaining|ETA|Package/i.test(m)) setMeta(m);
        },
        onProgress: (p) => {
          if (barEl && typeof p === 'number') barEl.style.width = `${Math.max(8, Math.min(98, Math.round(15 + p * 0.75)))}%`;
        },
        registerStream: (s) => { activeStream = s; }
      });
      if (closed) return;
      const afterVer = result?.version || await readCliVersion(meta);
      if (!afterVer) throw new Error(`${meta.name} install/update could not be verified with --version.`);
      if (verAfterEl) verAfterEl.textContent = `v${afterVer}`;
      const changed = !!beforeVer && beforeVer !== afterVer;
      const summary = changed
        ? `${meta.name} updated: ${beforeVer} → ${afterVer}`
        : (beforeVer ? `${meta.name} is on the latest verified build (${afterVer})` : `${meta.name} installed (${afterVer})`);
      set(summary, 100);
      setMeta(`Verified ${meta.name} CLI ${afterVer}${changed ? ` (was ${beforeVer})` : ''}`);
      window.PDLProviders?.saveConfig(meta.id, { lastError: '' });
      getEnvStatus();
      window.dispatchEvent(new CustomEvent('pdl:refresh-ai'));
      window.dispatchEvent(new CustomEvent('pdl:refresh-profile'));
      toast(`${meta.name} CLI ${afterVer} verified`);
      setTimeout(() => {
        if (!closed && $('#qlUpdStatus')) openHarnessesSheet();
      }, 900);
    } catch (err) {
      if (closed) return;
      append(`\nError: ${err?.message || err}\n`);
      set(`Install/update failed: ${err?.message || err}`, 0);
      setMeta('Failed — CLI update was NOT verified. Check log above.');
      if (verAfterEl) verAfterEl.textContent = 'Not verified';
      window.PDLProviders?.saveConfig(meta.id, { lastError: err?.message || 'CLI install/update failed' });
      toast(`${meta.name} update failed`);
      const retry = $('#qlUpdRetry');
      if (retry) {
        retry.hidden = false;
        retry.addEventListener('click', () => { openHarnessesSheet(); updateHarnessCli(meta.id); }, { once: true });
      }
    }
  }

  async function uninstallHarnessCli(harnessId) {
    const meta = HARNESS_META.find((h) => h.id === harnessId);
    if (!meta) return;
    const nat = native();
    if (!nat) { toast('Uninstall is available in the Android APK.'); return; }
    const ok = window.confirm(`Uninstall ${meta.name} CLI and remove its saved sign-in from PRoot? Local chat history stays.`);
    if (!ok) return;
    try {
      const env = getEnvStatus();
      if (env.linuxInstalled) {
        if (meta.pkg) {
          const pkg = assertSafeArg(meta.pkg, 'package', { rejectPercent: true, rejectQuotes: true, maxLength: 1024 });
          const res = await runArgvChecked(['npm', 'uninstall', '-g', pkg], { timeoutMs: 300000 });
          if (res.code !== 0) throw new Error(`npm uninstall failed (exit ${res.code}).`);
        }
        if (meta.id === 'agy-cli') {
          const res = await runArgvChecked(['rm', '-f', '/root/.local/bin/agy', '/usr/local/bin/agy', '/root/.npm-global/bin/agy'], { timeoutMs: 30000 });
          if (res.code !== 0) throw new Error(`Removing agy failed (exit ${res.code}).`);
        }
        const stillThere = await readCliVersion(meta);
        if (stillThere) throw new Error(`${meta.name} CLI still responds after uninstall (${stillThere}).`);
        const rmPaths = authRemovalPaths(meta.id);
        if (rmPaths.length) {
          const rmRes = await runArgvChecked(['rm', '-f', ...rmPaths], { timeoutMs: 30000 });
          if (rmRes.code !== 0) throw new Error(`Removing saved sign-in failed (exit ${rmRes.code}).`);
        }
      }
      try { runtime.activeAuthStream?.cancel?.(); } catch { /* ignore */ }
      window.PDLProviders?.saveConfig(meta.id, { connected: false, lastError: '', lastTestedAt: Date.now() });
      getEnvStatus();
      window.PDLProviders?.saveConfig(meta.id, { connected: false, lastError: '' });
      window.dispatchEvent(new CustomEvent('pdl:refresh-ai'));
      window.dispatchEvent(new CustomEvent('pdl:refresh-profile'));
      toast(`${meta.name} CLI uninstalled`);
      openHarnessesSheet();
    } catch (err) {
      toast(err?.message || 'Uninstall failed');
    }
  }

  function openHarnessesSheet() {
    const env = getEnvStatus();
    const gmail = window.PDLGmail?.getAccount?.() || { connected: false };
    const ghUser = window.PDLGitHub?.getCachedUser?.();
    const deepseekReady = !!window.PDLProviders?.getProviderState?.('deepseek')?.connected;
    const openrouterReady = !!window.PDLProviders?.getProviderState?.('openrouter')?.connected;

    const cardsHtml = HARNESS_META.map((h) => {
      const st = harnessState(h, env);
      const isReady = st === 'ready';
      const cliInstalled = !!env[h.envFlag];
      const subEmail = h.id === 'gemini-cli' && gmail.connected && isReady
        ? `<p class="harness-email">${esc(gmail.email)}</p>` : '';
      return `
        <div class="harness-card${isReady ? ' is-ready' : ''}">
          <div class="harness-top">
            <div class="harness-id">
              <span class="harness-avatar ${esc(h.accent)}">${esc(h.name.slice(0, 1))}</span>
              <div>
                <strong>${esc(h.name)}</strong>
                ${subEmail}
              </div>
            </div>
            <span class="harness-pill ${isReady ? 'ready' : st === 'installing' ? 'busy' : 'req'}">
              <span class="dot"></span>${esc(HARNESS_STATE_LABEL[st] || st)}
            </span>
          </div>
          <div class="harness-badges">
            ${isReady ? `<span class="harness-tag">${esc(h.plan)}</span>` : ''}
            <span class="harness-tag">${cliInstalled ? `${esc(h.badge)} · Installed` : esc(h.badge)}</span>
          </div>
          <div class="harness-badges" style="margin-top:4px">
            ${cliInstalled ? `<span class="harness-tag">v${esc(env[h.envFlag + 'Version'] || env[h.id + 'Version'] || 'installed')}</span>` : ''}
          </div>
          <div class="harness-actions">
            ${isReady
              ? (h.noAuth ? '' : `<button type="button" class="harness-btn danger" data-harness-signout="${esc(h.id)}">Sign out</button>`)
              : `<button type="button" class="harness-btn primary" data-harness-signin="${esc(h.id)}">${cliInstalled ? 'Sign in' : 'Install'}</button>`}
            ${cliInstalled ? `<button type="button" class="harness-btn ghost" data-harness-update="${esc(h.id)}">Update</button>` : ''}
            ${cliInstalled ? `<button type="button" class="harness-btn ghost" data-harness-uninstall="${esc(h.id)}">Uninstall</button>` : ''}
            <button type="button" class="harness-btn ghost" data-harness-settings="${esc(h.id)}">Settings</button>
          </div>
        </div>`;
    }).join('');

    const apiReady = deepseekReady || openrouterReady;
    const ghReady = !!ghUser;

    window.PDLShell?.openSheet('AI Logins & Environment', `
      <div class="harness-env-box">
        <div class="harness-env-head">
          <div>
            <strong>Complete Dev Environment</strong>
            <small>${env.linuxInstalled ? 'Ubuntu 24.04 · Git · Node · Python · PRoot' : 'Install Ubuntu + Git + gh + Node + Python in 1 tap'}</small>
          </div>
          <span class="harness-pill ${env.linuxInstalled ? 'ready' : 'req'}">
            <span class="dot"></span>${env.linuxInstalled ? 'Ready' : 'Not installed'}
          </span>
        </div>
        <div class="linux-progress" id="qlEnvProgWrap" hidden style="margin-top:8px">
          <div class="linux-bar"><span id="qlEnvProgBar" style="width:0%"></span></div>
          <p id="qlEnvProgTxt">Installing environment…</p>
        </div>
        <div class="btn-row" style="margin-top:10px">
          <button type="button" class="btn ${env.linuxInstalled ? 'ghost' : 'primary'} sm" id="qlInstallEnvBtn">
            ${env.linuxInstalled ? 'Update Git / gh / Tools' : 'Install Complete Environment'}
          </button>
          <button type="button" class="btn ghost sm" id="qlOpenGhHubBtn">GitHub &amp; Repos</button>
        </div>
      </div>

      <div class="harness-list">
        ${cardsHtml}

        <div class="harness-card${ghReady ? ' is-ready' : ''}">
          <div class="harness-top">
            <div class="harness-id">
              <span class="harness-avatar green">G</span>
              <div>
                <strong>GitHub Account &amp; CLI</strong>
                ${ghReady ? `<p class="harness-email">@${esc(ghUser.login)}</p>` : ''}
              </div>
            </div>
            <span class="harness-pill ${ghReady ? 'ready' : 'req'}">
              <span class="dot"></span>${ghReady ? 'Ready' : 'Sign in required'}
            </span>
          </div>
          <div class="harness-badges">
            <span class="harness-tag">Repos · New · Edit · Push</span>
            ${env.gh ? '<span class="harness-tag">gh CLI installed</span>' : ''}
          </div>
          <div class="harness-actions">
            ${ghReady
              ? '<button type="button" class="harness-btn danger" id="qlGhOutBtn">Sign out</button>'
              : '<button type="button" class="harness-btn primary" id="qlGhInBtn">Sign in (Browser)</button>'}
            <button type="button" class="harness-btn ghost" id="qlGhSettingsBtn">Settings</button>
          </div>
        </div>

        <div class="harness-card${apiReady ? ' is-ready' : ''}">
          <div class="harness-top">
            <div class="harness-id">
              <span class="harness-avatar blue">D</span>
              <div><strong>DeepSeek / OpenRouter</strong></div>
            </div>
            <span class="harness-pill ${apiReady ? 'ready' : 'req'}">
              <span class="dot"></span>${apiReady ? 'Ready' : 'Setup'}
            </span>
          </div>
          <div class="harness-badges">
            <span class="harness-tag">Free &amp; BYOK API routes</span>
          </div>
          <div class="harness-actions">
            <button type="button" class="harness-btn ghost" id="qlDeepSeekBtn">Settings</button>
          </div>
        </div>
      </div>
    `);

    const body = $('#sheetBody');
    if (!body) return;
    body.onclick = async (e) => {
      const inBtn = e.target.closest('[data-harness-signin]');
      if (inBtn) { signInHarness(inBtn.dataset.harnessSignin); return; }

      const outBtn = e.target.closest('[data-harness-signout]');
      if (outBtn) { signOutHarness(outBtn.dataset.harnessSignout); return; }

      const updBtn = e.target.closest('[data-harness-update]');
      if (updBtn) { updateHarnessCli(updBtn.dataset.harnessUpdate); return; }

      const unBtn = e.target.closest('[data-harness-uninstall]');
      if (unBtn) { uninstallHarnessCli(unBtn.dataset.harnessUninstall); return; }

      const setBtn = e.target.closest('[data-harness-settings]');
      if (setBtn) {
        const id = setBtn.dataset.harnessSettings;
        const meta = HARNESS_META.find((h) => h.id === id);
        if (meta?.fallbackProvider) {
          window.PDLStudios?.openProviderSheet?.(meta.fallbackProvider);
        } else {
          window.PDLStudios?.openProviderSheet?.(id);
        }
        return;
      }

      if (e.target.closest('#qlInstallEnvBtn')) {
        const wrap = $('#qlEnvProgWrap');
        const bar = $('#qlEnvProgBar');
        const txt = $('#qlEnvProgTxt');
        const btn = $('#qlInstallEnvBtn');
        if (wrap) wrap.hidden = false;
        if (btn) btn.disabled = true;
        try {
          await installCompleteEnvironment({
            onLog: (line) => { if (txt && line.trim()) txt.textContent = line.trim().slice(0, 80); },
            onProgress: (pct) => { if (bar) bar.style.width = `${pct}%`; }
          });
          openHarnessesSheet();
        } catch (err) {
          toast(err?.message || 'Environment install failed');
          if (btn) btn.disabled = false;
        }
        return;
      }

      if (e.target.closest('#qlOpenGhHubBtn')) { openGitHubHub(); return; }
      if (e.target.closest('#qlGhInBtn')) { startGitHubBrowserAuth(); return; }
      if (e.target.closest('#qlGhOutBtn')) {
        await window.PDLGitHub.disconnect();
        window.dispatchEvent(new CustomEvent('pdl:refresh-profile'));
        openHarnessesSheet();
        return;
      }
      if (e.target.closest('#qlGhSettingsBtn')) { window.PDLStudios?.openGitHubStudio?.(); return; }
      if (e.target.closest('#qlDeepSeekBtn')) { window.PDLStudios?.openProviderSheet?.('openrouter'); }
    };
  }

  async function openGitHubHub() {
    const env = getEnvStatus();
    const ghUser = window.PDLGitHub?.getCachedUser?.();
    const projects = window.PDLVault?.loadProjects?.() || [];

    window.PDLShell?.openSheet('GitHub Repos & Dev Environment', `
      <div class="harness-env-box">
        <div class="harness-env-head">
          <div>
            <strong>${ghUser ? `@${esc(ghUser.login)}` : 'GitHub Account'}</strong>
            <small>${ghUser ? 'Connected · Create, clone, edit & push any repo' : 'Sign in via browser to create, edit & push repos'}</small>
          </div>
          ${ghUser
            ? '<button type="button" class="harness-btn ghost" id="qlHubStudioBtn">Sync / Diff</button>'
            : '<button type="button" class="harness-btn primary" id="qlHubSignInBtn">Sign in (Browser)</button>'}
        </div>
        <div class="btn-row" style="margin-top:8px">
          <button type="button" class="btn ${env.linuxInstalled ? 'ghost' : 'primary'} sm" id="qlHubEnvBtn">
            ${env.linuxInstalled ? 'Dev Environment Ready (Ubuntu + git + gh)' : 'Install Complete Environment'}
          </button>
        </div>
      </div>

      <div class="studio-tabs" id="qlGhHubTabs" style="margin-top:12px">
        <button class="studio-tab is-active" data-ghhub="new">New Repo</button>
        <button class="studio-tab" data-ghhub="repos">My Repos &amp; Clone</button>
        <button class="studio-tab" data-ghhub="local">Open Local (${projects.length})</button>
      </div>
      <div id="qlGhHubBody"></div>
    `);

    const renderNewRepo = () => {
      const box = $('#qlGhHubBody');
      if (!box) return;
      box.innerHTML = `
        <form id="qlNewRepoForm">
          <div class="field">
            <label for="qlRepoName">New Repository Name</label>
            <input id="qlRepoName" placeholder="my-quantum-app" required autocomplete="off" />
          </div>
          <div class="field">
            <label for="qlRepoDesc">Description (optional)</label>
            <input id="qlRepoDesc" placeholder="Built with Quantum Lab" autocomplete="off" />
          </div>
          <div class="field">
            <label style="display:flex;align-items:center;gap:8px;text-transform:none;font-size:12.5px">
              <input type="checkbox" id="qlRepoPrivate" style="width:16px;height:16px" /> Private repository
            </label>
          </div>
          <button type="submit" class="btn primary full" id="qlCreateRepoBtn">Create Repo &amp; Open Editor</button>
        </form>`;
      $('#qlNewRepoForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = $('#qlRepoName').value.trim();
        if (!name) return;
        const btn = $('#qlCreateRepoBtn');
        btn.disabled = true;
        btn.textContent = 'Creating…';
        try {
          const created = await window.PDLGitHub.createRepo({
            name,
            description: $('#qlRepoDesc').value.trim(),
            isPrivate: !!$('#qlRepoPrivate').checked,
            autoInit: true
          });
          const project = await window.PDLGitHub.cloneRepoIntoProject(
            created.owner.login,
            created.name,
            created.default_branch || 'main',
            { projectName: created.name }
          );
          window.PDLVault.saveSettings({ lastProject: project.id });
          window.dispatchEvent(new CustomEvent('pdl:refresh-projects'));
          window.PDLShell?.closeSheet?.();
          toast(`Created & opened ${created.full_name}`);
          setTimeout(() => window.PDLWorkspace?.open(project.id), 150);
        } catch (err) {
          toast(err?.message || 'Failed to create repo (connect GitHub first)');
          btn.disabled = false;
          btn.textContent = 'Create Repo & Open Editor';
        }
      });
    };

    const renderReposList = async () => {
      const box = $('#qlGhHubBody');
      if (!box) return;
      box.innerHTML = `
        <div class="search-wrap"><input id="qlHubSearch" placeholder="Search GitHub repos…" /></div>
        <button type="button" class="btn ghost sm full" id="qlHubSearchBtn" style="margin-bottom:10px">Search Public GitHub</button>
        <div id="qlHubRepoList" class="stack"><p class="muted">Loading repositories…</p></div>`;
      const paint = (repos) => {
        const listEl = $('#qlHubRepoList');
        if (!listEl) return;
        listEl.innerHTML = repos.slice(0, 25).map((r) => `
          <div class="card small" style="display:flex;align-items:center;justify-content:space-between;gap:10px">
            <div style="min-width:0">
              <strong>${esc(r.full_name)}</strong>
              <p class="fine" style="margin-top:2px">${r.private ? 'private' : 'public'} · ${esc(r.default_branch || 'main')}</p>
            </div>
            <button type="button" class="btn primary sm" data-hub-clone="${esc(r.full_name)}" data-hub-branch="${esc(r.default_branch || 'main')}">Edit</button>
          </div>`).join('') || '<p class="muted">No repositories found.</p>';
      };
      $('#qlHubSearchBtn')?.addEventListener('click', async () => {
        const q = $('#qlHubSearch')?.value?.trim();
        if (!q) return;
        try {
          const res = await window.PDLGitHub.searchRepos(q);
          paint(res.items || []);
        } catch (err) { toast(err?.message || 'Search failed'); }
      });
      box.onclick = async (e) => {
        const cl = e.target.closest('[data-hub-clone]');
        if (!cl) return;
        cl.disabled = true;
        cl.textContent = '…';
        const [owner, repo] = cl.dataset.hubClone.split('/');
        try {
          const prj = await window.PDLGitHub.cloneRepoIntoProject(owner, repo, cl.dataset.hubBranch);
          window.PDLShell?.closeSheet?.();
          toast(`Cloned ${cl.dataset.hubClone}`);
          setTimeout(() => window.PDLWorkspace?.open(prj.id), 150);
        } catch (err) {
          toast(err?.message || 'Clone failed');
          cl.disabled = false;
          cl.textContent = 'Edit';
        }
      };
      try {
        const token = await window.PDLGitHub.getToken();
        if (token) paint(await window.PDLGitHub.listRepos());
        else if ($('#qlHubRepoList')) $('#qlHubRepoList').innerHTML = '<p class="muted">Sign in with GitHub above to browse your repos, or search public repos.</p>';
      } catch (err) {
        if ($('#qlHubRepoList')) $('#qlHubRepoList').innerHTML = `<p class="muted">${esc(err.message)}</p>`;
      }
    };

    const renderLocal = () => {
      const box = $('#qlGhHubBody');
      if (!box) return;
      const list = window.PDLVault?.loadProjects?.() || [];
      box.innerHTML = list.length ? `<div class="stack">${list.map((p) => `
        <button type="button" class="project" data-hub-open="${esc(p.id)}">
          <span class="project-icon">${esc((p.type || 'PRJ').slice(0, 3).toUpperCase())}</span>
          <span class="project-main">
            <span class="project-name">${esc(p.name)}</span>
            <span class="project-meta">${p.github ? `${esc(p.github.owner)}/${esc(p.github.repo)}` : 'local workspace'}</span>
          </span>
          <svg class="ico project-chev"><use href="#i-chevron"/></svg>
        </button>`).join('')}</div>` : '<p class="muted">No local projects yet.</p>';
      box.onclick = (e) => {
        const open = e.target.closest('[data-hub-open]');
        if (!open) return;
        window.PDLShell?.closeSheet?.();
        window.PDLWorkspace?.open(open.dataset.hubOpen);
      };
    };

    renderNewRepo();
    $('#qlHubSignInBtn')?.addEventListener('click', startGitHubBrowserAuth);
    $('#qlHubStudioBtn')?.addEventListener('click', () => window.PDLStudios?.openGitHubStudio?.());
    $('#qlHubEnvBtn')?.addEventListener('click', openHarnessesSheet);
    $('#qlGhHubTabs')?.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-ghhub]');
      if (!tab) return;
      document.querySelectorAll('#qlGhHubTabs .studio-tab').forEach((t) => t.classList.toggle('is-active', t === tab));
      const mode = tab.dataset.ghhub;
      if (mode === 'new') renderNewRepo();
      else if (mode === 'repos') renderReposList();
      else renderLocal();
    });
  }

  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') onFocus();
  });

  // Sync harness status shortly after boot so Ready badges & models stay accurate
  setTimeout(() => { try { getEnvStatus(); } catch { /* ignore */ } }, 400);

  window.QLHarnesses = {
    HARNESS_META,
    getEnvStatus,
    getHarnessStates,
    harnessState,
    HARNESS_STATE_LABEL,
    getActiveAuthId: () => runtime.activeAuthId,
    installCompleteEnvironment,
    signInHarness,
    signOutHarness,
    startGitHubBrowserAuth,
    openHarnessesSheet,
    openGitHubHub,
    testHarness,
    runPrompt,
    onFocus
  };
})();
