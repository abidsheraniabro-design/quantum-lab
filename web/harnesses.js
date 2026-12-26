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
      authHint: 'Open-source coding CLI inside your on-device Ubuntu environment.'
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
    const signedIn = !!env?.[meta.authFlag] || isHarnessConfigured(meta.id);
    if (!installed) return 'not-installed';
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
    return HARNESS_META.map((h) => ({
      id: h.id,
      name: h.name,
      state: harnessState(h, env),
      label: HARNESS_STATE_LABEL[harnessState(h, env)] || harnessState(h, env)
    }));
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
    window.PDLShell?.openSheet(`${meta.name} · Browser Sign-In`, `
      <p class="lede">${esc(meta.authHint)}</p>
      <div class="linux-progress" id="qlAuthProgWrap">
        <div class="linux-bar"><span id="qlAuthProgBar" style="width:15%"></span></div>
        <p id="qlAuthStatus">Preparing ${esc(meta.name)}…</p>
      </div>
      <div id="qlAuthBrowserBox" hidden style="margin-top:10px"></div>
      ${meta.codeLogin ? `
      <details id="qlAuthCodeBox" style="margin-top:10px">
        <summary style="cursor:pointer;font-size:12.5px;color:var(--muted)">Use a code instead (fallback)</summary>
        <div class="field" style="margin-top:8px">
          <label for="qlAuthCodeInput">Paste authorization code or full callback URL</label>
          <input id="qlAuthCodeInput" placeholder="Paste code or callback URL" autocomplete="off" autocapitalize="off" spellcheck="false" />
        </div>
        <div class="btn-row" style="margin-top:8px">
          <button type="button" class="btn primary sm" id="qlAuthCodeBtn">Submit code</button>
          <button type="button" class="btn ghost sm" id="qlAuthCodePasteBtn">Paste</button>
        </div>
        <p class="fine" id="qlAuthCodeHint" style="margin-top:6px">Only needed if browser callback cannot complete automatically.</p>
      </details>` : ''}
      <pre id="qlAuthLog" class="term-out" style="min-height:110px;max-height:200px;margin-top:10px"></pre>
      <div class="btn-row" style="margin-top:10px">
        <button type="button" class="btn ghost" id="qlAuthCancelBtn">Cancel</button>
        ${meta.id === 'gemini-cli' ? '<button type="button" class="btn ghost" id="qlAuthAiStudioBtn">Quick AI Studio Key</button>' : ''}
      </div>
      ${gmail.connected ? `<p class="fine">Detected device Gmail: <strong>${esc(gmail.email)}</strong></p>` : ''}
    `);

    const logEl = $('#qlAuthLog');
    const statusEl = $('#qlAuthStatus');
    const barEl = $('#qlAuthProgBar');
    const browserBox = $('#qlAuthBrowserBox');
    const codeHintEl = $('#qlAuthCodeHint');
    let openedUrl = '';
    let copiedCode = '';
    let sawAuthPrompt = false;
    let codeSubmitted = false;

    const appendLog = (txt) => {
      if (!logEl) return;
      logEl.textContent += stripAnsi(txt);
      logEl.scrollTop = logEl.scrollHeight;
    };

    const setStatus = (msg, pct) => {
      if (statusEl && msg) statusEl.textContent = msg;
      if (barEl && typeof pct === 'number') barEl.style.width = `${Math.max(0, Math.min(100, Math.round(pct)))}%`;
    };

    let finished = false;
    let pollTimer = null;
    const stopPoll = () => { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } };
    const isAuthedNow = () => {
      try {
        const env = getEnvStatus();
        return !!env?.[meta.authFlag];
      } catch { return false; }
    };
    const startAuthPoll = () => {
      if (pollTimer || finished) return;
      pollTimer = setInterval(() => {
        if (finished) { stopPoll(); return; }
        if (isAuthedNow()) {
          finished = true;
          stopPoll();
          try { runtime.activeAuthStream?.cancel?.(); } catch { /* ignore */ }
          markReady();
        }
      }, 1500);
    };

    const handleChunk = (rawChunk) => {
      appendLog(rawChunk);
      const clean = stripAnsi(rawChunk);
      const prog = parseProgressChunk(clean);
      if (prog && prog.pct != null && !openedUrl && !sawAuthPrompt) {
        const parts = [`Downloading… ${Math.round(prog.pct)}%`];
        if (prog.received && prog.total && prog.total !== '0') parts.push(`${prog.received}/${prog.total}`);
        if (prog.speed && prog.speed !== '0') parts.push(`${prog.speed}/s`);
        if (prog.eta && prog.eta !== '--:--:--') parts.push(`ETA ${prog.eta}`);
        setStatus(parts.join(' · '), 40 + (prog.pct * 0.25));
      }
      if (/authorization code|callback url|paste the code|sign in/i.test(clean)) {
        sawAuthPrompt = true;
        if (codeHintEl) codeHintEl.textContent = 'Waiting for code — paste the authorization code or full callback URL, then press Submit.';
      }
      const code = extractDeviceCode(rawChunk);
      if (code && code !== copiedCode) {
        copiedCode = code;
        copyText(code);
        toast(`Code ${code} copied! Paste it in the browser`);
      }
      const url = extractUrl(rawChunk);
      const lower = clean.toLowerCase();
      const asksPaste = /paste (the )?(authorization )?code|paste the code|callback url/.test(lower);
      const redirectUri = (() => {
        try { return new URL(url || '').searchParams.get('redirect_uri') || ''; } catch { return ''; }
      })();
      const isLocalCallback = /^(https?:\/\/)?(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\//i.test(redirectUri);
      const isRemoteCallback = !!redirectUri && !isLocalCallback;
      const pasteMode = asksPaste || isRemoteCallback;
      if (pasteMode) {
        // Show paste input immediately (do not hide behind toggle)
        const codeBox = $('#qlAuthCodeBox');
        if (codeBox) { codeBox.hidden = false; codeBox.open = true; }
        if (codeHintEl) codeHintEl.textContent = 'Paste the authorization code from Chrome, then press Submit.';
      }
      if (url && url !== openedUrl) {
        openedUrl = url;
        sawAuthPrompt = true;
        if (browserBox) {
          browserBox.hidden = false;
          browserBox.innerHTML = `
            <div class="sheet-note" style="margin-top:0">
              ${copiedCode ? `One-time code copied: <strong>${esc(copiedCode)}</strong><br/>` : ''}
              ${pasteMode ? 'Open this URL in Chrome, complete sign-in, then paste the authorization code below.' : 'Opening Chrome for sign-in. Complete sign-in there and return to Quantum Lab.'}
            </div>
            <div style="margin-top:8px;padding:8px;border:1px solid var(--line,#333);border-radius:8px;word-break:break-all;font-size:12px;user-select:text;-webkit-user-select:text">${esc(url)}</div>
            <div class="btn-row" style="margin-top:8px">
              <button type="button" class="btn primary" id="qlReopenAuthUrl">Open Browser Login</button>
              <button type="button" class="btn ghost" id="qlCopyAuthUrl">Copy URL</button>
            </div>`;
          $('#qlReopenAuthUrl')?.addEventListener('click', () => openExternalUrl(openedUrl));
          $('#qlCopyAuthUrl')?.addEventListener('click', () => { copyText(openedUrl); toast('Sign-in URL copied'); });
        }
        if (pasteMode) {
          setStatus('Paste the authorization code from Chrome.', 75);
        } else {
          setStatus('Waiting for you to finish sign-in in Chrome. Return to Quantum Lab when done.', 75);
        }
        openExternalUrl(url);
        startAuthPoll();
      } else if (url && browserBox && !$('#qlCopyAuthUrl')) {
        // URL already seen but UI might need refresh
      }
      if (sawAuthPrompt && !openedUrl) {
        setStatus(pasteMode ? 'Paste the authorization code from Chrome.' : 'Waiting for sign-in to complete in browser…', 70);
        startAuthPoll();
      }
    };

    $('#qlAuthAiStudioBtn')?.addEventListener('click', () => {
      runtime.activeAuthStream?.cancel?.();
      window.PDLGmail?.openAiStudioForKey?.();
    });

    $('#qlAuthCancelBtn')?.addEventListener('click', () => {
      finished = true;
      stopPoll();
      runtime.activeAuthStream?.cancel?.();
      window.PDLShell?.closeSheet?.();
    });

    const markReady = () => {
      if (finished) { stopPoll(); }
      finished = true;
      stopPoll();
      window.PDLProviders.saveConfig(meta.id, { connected: true, lastTestedAt: Date.now(), lastError: '' });
      const st = window.PDLProviders.getProviderState(meta.id);
      if (st?.models?.[0]?.id) {
        window.PDLProviders.saveChatModel(meta.id, st.models[0].id);
      }
      if (barEl) barEl.style.width = '100%';
      if (statusEl) statusEl.textContent = `${meta.name} authenticated and Ready!`;
      toast(`${meta.name} is Ready!`);
      window.dispatchEvent(new CustomEvent('pdl:refresh-ai'));
      window.dispatchEvent(new CustomEvent('pdl:refresh-profile'));
      setTimeout(() => {
        if (typeof opts?.onReady === 'function') {
          opts.onReady(meta.id);
        } else if ($('#qlAuthStatus')) {
          openHarnessesSheet();
        }
      }, 800);
    };

    const runAuthStream = async (argv, { env = {}, timeoutMs = 600000, stdinText = null, keepStdinOpen = false } = {}) => {
      const stream = streamArgv(argv, { onChunk: handleChunk, timeoutMs, env, stdinText, keepStdinOpen });
      runtime.activeAuthStream = stream;
      try {
        return await stream;
      } finally {
        if (runtime.activeAuthStream === stream) runtime.activeAuthStream = null;
      }
    };

    $('#qlAuthCodePasteBtn')?.addEventListener('click', async () => {
      try {
        const t = await navigator.clipboard?.readText?.();
        if (t && $('#qlAuthCodeInput')) $('#qlAuthCodeInput').value = t.trim();
      } catch {
        toast('Clipboard read not available — paste manually');
      }
    });

    $('#qlAuthCodeBtn')?.addEventListener('click', async () => {
      const code = String($('#qlAuthCodeInput')?.value || '').trim();
      if (!code) { toast('Paste the code or callback URL first'); return; }
      const active = runtime.activeAuthStream;
      if (active && typeof active.writeStdin === 'function' && !active._pdlDone) {
        // Interactive: write code to the running CLI stdin.
        codeSubmitted = true;
        setStatus('Verifying code…', 85);
        try {
          await active.writeStdin(`${code}\n`);
          // Some CLIs need EOF after code; close stdin after a short beat is risky,
          // but we keep it open unless the process exits. Try closeStdin as a nudge.
          try { active.closeStdin?.(); } catch { /* ignore */ }
        } catch (err) {
          appendLog(`\nError sending code: ${err?.message || err}\n`);
          setStatus('Could not send code to the running sign-in process.', 75);
        }
        return;
      }
      // Fallback: restart login with code on stdin.
      runtime.activeAuthStream?.cancel?.();
      runtime.activeAuthId = meta.id;
      setStatus('Verifying code…', 85);
      try {
        const bin = assertSafeArg(meta.bin, 'binary', { rejectPercent: true, rejectQuotes: true, maxLength: 1024 });
        const res = await runAuthStream([bin, 'login'], { stdinText: `${code}\n`, timeoutMs: 600000 });
        if (res.code === 0) markReady();
        else setStatus(`Code login exited with ${res.code}. Check the log above.`, 70);
      } catch (err) {
        setStatus(err?.message || 'Code login failed', 70);
        appendLog(`\nError: ${err?.message || err}\n`);
      } finally {
        if (runtime.activeAuthId === meta.id) runtime.activeAuthId = '';
      }
    });

    (async () => {
      runtime.activeAuthId = meta.id;
      try {
        await ensureUbuntuReady((msg, pct) => {
          if (statusEl) statusEl.textContent = msg;
          if (barEl && typeof pct === 'number') barEl.style.width = `${Math.max(10, Math.round(pct * 0.4))}%`;
        });

        if (statusEl) statusEl.textContent = `Checking / installing ${meta.name} CLI…`;
        if (barEl) barEl.style.width = '45%';

        const bin = assertSafeArg(meta.bin, 'binary', { rejectPercent: true, rejectQuotes: true, maxLength: 1024 });
        const runFirstSuccess = async (steps) => {
          let last = null;
          for (const step of steps) {
            last = await runAuthStream(step.argv, step);
            if (last.code === 0) return last;
          }
          return last;
        };

        let installed = false;
        try {
          installed = (await runArgvChecked([bin, '--version'], { timeoutMs: 20000 })).code === 0;
        } catch { installed = false; }
        if (!installed) {
          if (meta.installUrl) {
            const scriptPath = '/root/.ql-cli-install.sh';
            setStatus(`Downloading ${meta.name} installer…`, 45);
            const dl = await runAuthStream(['curl', '-fL#', '-o', scriptPath, meta.installUrl]);
            if (dl.code !== 0) throw new Error(`${meta.name} installer download failed (exit ${dl.code}).`);
            setStatus(`Installing ${meta.name}…`, 55);
            const run = await runAuthStream(['bash', scriptPath]);
            if (run.code !== 0) throw new Error(`${meta.name} installation failed (exit ${run.code}).`);
          } else if (meta.pkg) {
            const pkg = assertSafeArg(meta.pkg, 'package', { rejectPercent: true, rejectQuotes: true, maxLength: 1024 });
            const prep = await runAuthStream(['mkdir', '-p', '/root/.npm-global', '/root/.config', '/root/.gemini', '/root/.codex', '/root/.claude']);
            if (prep.code !== 0) throw new Error(`Could not prepare workspace folders (exit ${prep.code})`);
            const npmCfg = await runAuthStream(['npm', 'config', 'set', 'prefix', '/root/.npm-global']);
            if (npmCfg.code !== 0) throw new Error(`Could not configure npm prefix (exit ${npmCfg.code})`);
            const installRes = await runAuthStream(['npm', 'install', '-g', pkg]);
            if (installRes.code !== 0) throw new Error(`${meta.name} installation failed (exit ${installRes.code}).`);
          }
        }

        let result;
        startAuthPoll();
        if (meta.id === 'gemini-cli') {
          const mk = await runAuthStream(['mkdir', '-p', '/root/.gemini'], { timeoutMs: 60000 });
          if (mk.code !== 0) throw new Error(`Could not prepare Gemini settings directory (exit ${mk.code})`);
          const settingsScript = 'require("fs").mkdirSync("/root/.gemini",{recursive:true});require("fs").writeFileSync("/root/.gemini/settings.json",JSON.stringify({security:{auth:{selectedType:"oauth-personal"}}}));';
          const writeRes = await runAuthStream(['node', '-e', settingsScript], { timeoutMs: 60000 });
          if (writeRes.code !== 0) throw new Error('Could not write Gemini CLI settings');
          result = await runAuthStream([bin, '-p', 'Reply with OK only.'], { env: { NO_BROWSER: 'true' }, keepStdinOpen: true });
        } else if (meta.id === 'codex-cli') {
          // Prefer localhost-callback browser flow (auto-completes when browser returns).
          // Fallback: device-auth (user enters code on web page) then headless.
          result = await runFirstSuccess([
            { argv: [bin, 'login'], keepStdinOpen: true },
            { argv: [bin, 'login', '--device-auth'], keepStdinOpen: true }
          ]);
        } else if (meta.id === 'claude-cli') {
          result = await runFirstSuccess([
            { argv: [bin, 'setup-token'], env: { BROWSER: 'echo', NO_BROWSER: 'true' }, keepStdinOpen: true },
            { argv: [bin, 'login'], env: { BROWSER: 'echo' }, keepStdinOpen: true }
          ]);
        } else if (meta.id === 'agy-cli') {
          result = await runAuthStream([bin, 'login'], { keepStdinOpen: true });
        } else {
          result = await runAuthStream([bin, '--version']);
        }

        const env = getEnvStatus();
        const readyNow = !!env[meta.authFlag] || result.code === 0;
        if (readyNow) {
          markReady();
        } else if (codeSubmitted) {
          setStatus(`Sign-in exited with code ${result.code} after code submission. Check log above.`, 70);
        } else if (sawAuthPrompt && meta.codeLogin) {
          setStatus('Browser sign-in needs a code. Paste the authorization code/callback URL above, then press Submit.', 70);
          appendLog('\n[Quantum Lab] CLI exited before code was received. Paste the code above and press Submit to retry with the code.\n');
        } else {
          setStatus(`Exited with code ${result.code}. Check log above.`, 70);
        }
      } catch (err) {
        runtime.activeAuthStream = null;
        if (statusEl) statusEl.textContent = err?.message || 'Sign-in failed';
        appendLog(`\nError: ${err?.message || err}\n`);
      } finally {
        if (runtime.activeAuthId === meta.id) runtime.activeAuthId = '';
      }
    })();
  }

  async function signOutHarness(harnessId, { reopen = true } = {}) {
    const meta = HARNESS_META.find((h) => h.id === harnessId);
    if (!meta) return;
    const nat = native();
    if (nat && getEnvStatus().linuxInstalled) {
      let rmPaths = [];
      if (harnessId === 'gemini-cli') rmPaths = ['/root/.gemini/oauth_creds.json', '/root/.gemini/google_accounts.json'];
      if (harnessId === 'codex-cli') rmPaths = ['/root/.codex/auth.json'];
      if (harnessId === 'claude-cli') rmPaths = ['/root/.claude/.credentials.json', '/root/.claude.json'];
      if (harnessId === 'agy-cli') rmPaths = ['/root/.antigravity/oauth_creds.json', '/root/.antigravity/auth.json', '/root/.config/agy/auth.json', '/root/.agy/auth.json'];
      if (rmPaths.length) {
        try { await runArgvChecked(['rm', '-f', ...rmPaths], { timeoutMs: 30000 }); } catch { /* ignore */ }
      }
    }
    window.PDLProviders.saveConfig(harnessId, { connected: false, lastError: '' });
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
    const ok = !!env[meta.authFlag];
    window.PDLProviders.saveConfig(providerId, {
      connected: ok,
      lastTestedAt: Date.now(),
      lastError: ok ? '' : 'Sign in required'
    });
    return ok ? { ok: true, latency: 10, sample: 'CLI authenticated' } : { ok: false, error: 'Sign in required via browser' };
  }

  async function runPrompt({ providerId, model, messages, system = '', onDelta = null, signal = null, effort = 'default', reasoning = 'auto', thinking = true }) {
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

    let argv;
    if (providerId === 'gemini-cli') {
      argv = ['gemini'];
      if (modelArg) argv.push('-m', modelArg);
      argv.push('-p', promptArg);
    } else if (providerId === 'codex-cli') {
      argv = ['codex', 'exec', promptArg];
    } else if (providerId === 'claude-cli') {
      argv = ['claude', '-p', promptArg];
      if (modelArg) argv.push('--model', modelArg);
    } else {
      argv = ['opencode', 'run', promptArg];
    }

    let accumulated = '';
    const stream = streamArgv(argv, {
      timeoutMs: 180000,
      allowNewlines: true,
      onChunk: (chunk) => {
        const clean = stripAnsi(chunk);
        accumulated += clean;
        if (onDelta && clean) onDelta(clean, {});
      }
    });

    if (signal) {
      const onAbort = () => stream.cancel();
      if (signal.aborted) { stream.cancel(); }
      else signal.addEventListener('abort', onAbort, { once: true });
    }

    const res = await stream;
    if (signal?.aborted) {
      const err = new Error('Generation stopped');
      err.name = 'AbortError';
      throw err;
    }
    const finalText = (accumulated || res.output || '').trim();
    if (isRawSpawnError(finalText)) {
      throw setupRequiredError(meta, 'CLI_NOT_INSTALLED');
    }
    if (res.code !== 0 && !finalText) {
      throw new Error(`${meta.name} exited with code ${res.code}. Try signing in again.`);
    }
    return { text: finalText, reasoning: '', providerId, model: model || 'default' };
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
      <p class="lede">Installing/updating ${esc(meta.name)} CLI inside PRoot.</p>
      <div class="kv"><span>Current version</span><span id="qlUpdVerBefore">Checking…</span></div>
      <div class="kv"><span>Latest/installed</span><span id="qlUpdVerAfter">—</span></div>
      <div class="linux-progress" style="margin-top:10px"><div class="linux-bar"><span id="qlUpdBar" style="width:8%"></span></div><p id="qlUpdStatus">Starting…</p></div>
      <p class="set-hint" id="qlUpdMeta">Size/remaining will appear when download starts.</p>
      <pre id="qlUpdLog" class="term-out" style="min-height:110px;max-height:220px;margin-top:10px"></pre>
      <div class="btn-row" style="margin-top:10px"><button type="button" class="btn ghost" id="qlUpdCancel">Cancel</button></div>
    `);
    const logEl = $('#qlUpdLog'); const statusEl = $('#qlUpdStatus'); const barEl = $('#qlUpdBar');
    const metaEl = $('#qlUpdMeta'); const verBeforeEl = $('#qlUpdVerBefore'); const verAfterEl = $('#qlUpdVerAfter');
    const append = (t) => { if (!logEl) return; logEl.textContent += stripAnsi(t); logEl.scrollTop = logEl.scrollHeight; };
    const set = (m,p) => { if (statusEl) statusEl.textContent = m; if (barEl && typeof p==='number') barEl.style.width = Math.max(0,Math.min(100,p))+'%'; };
    const setMeta = (m) => { if (metaEl) metaEl.textContent = m; };
    let stream = null;
    $('#qlUpdCancel')?.addEventListener('click', () => { try { stream?.cancel?.(); } catch {} window.PDLShell?.closeSheet?.(); });
    try {
      const beforeVer = await getCliVersion(meta);
      if (verBeforeEl) verBeforeEl.textContent = beforeVer ? `v${beforeVer}` : 'Not installed';
      await ensureUbuntuReady((m,p)=>set(m,Math.round((p||0)*0.2)));
      const run = (argv, opts={}) => {
        stream = streamArgv(argv, {
          onChunk: (c) => {
            append(c);
            const pr = parseProgressChunk(c);
            if (pr?.pct != null) {
              const parts = [`Downloading… ${Math.round(pr.pct)}%`];
              if (pr.received) parts.push(`${pr.received}${pr.total ? ` / ${pr.total}` : ''}`);
              if (pr.speed) parts.push(`${pr.speed}/s`);
              if (pr.eta && pr.eta !== '--:--:--') parts.push(`ETA ${pr.eta}`);
              set(parts.join(' · '), 20 + (pr.pct * 0.5));
              const metaParts = [];
              if (pr.received) metaParts.push(`Downloaded: ${pr.received}${pr.total ? ` of ${pr.total}` : ''}`);
              if (pr.total && pr.received) metaParts.push(`Total: ${pr.total}`);
              if (pr.speed) metaParts.push(`Speed: ${pr.speed}/s`);
              if (pr.eta && pr.eta !== '--:--:--') metaParts.push(`Remaining/ETA: ${pr.eta}`);
              if (metaParts.length) setMeta(metaParts.join(' · '));
            }
          },
          timeoutMs: 600000,
          ...opts
        });
        return stream;
      };
      if (meta.installUrl) {
        const scriptPath = '/root/.ql-cli-install.sh';
        set(`Downloading ${meta.name} installer…`, 25);
        let res = await run(['curl','-fL#','-o',scriptPath, meta.installUrl]);
        if (res.code !== 0) throw new Error(`Download failed (exit ${res.code})`);
        set(`Installing ${meta.name}…`, 75);
        res = await run(['bash', scriptPath]);
        if (res.code !== 0) throw new Error(`Install failed (exit ${res.code})`);
      } else if (meta.pkg) {
        const pkg = assertSafeArg(meta.pkg, 'package', { rejectPercent: true, rejectQuotes: true, maxLength: 1024 });
        set(`Installing ${meta.name} (npm)…`, 30);
        setMeta(meta.pkg ? `Package: ${meta.pkg}` : 'Preparing…');
        await run(['mkdir','-p','/root/.npm-global','/root/.config']).catch(()=>({}));
        await run(['npm','config','set','prefix','/root/.npm-global']).catch(()=>({}));
        const res = await run(['npm','install','-g', pkg]);
        if (res.code !== 0) throw new Error(`npm install failed (exit ${res.code})`);
      } else {
        throw new Error('No install source configured for this CLI.');
      }
      const afterVer = await getCliVersion(meta);
      if (verAfterEl) verAfterEl.textContent = afterVer ? `v${afterVer}` : 'Installed';
      set(`${meta.name} ${beforeVer && afterVer && beforeVer !== afterVer ? `updated (${beforeVer} → ${afterVer})` : (afterVer ? `ready (v${afterVer})` : 'installed/updated')}.`, 100);
      setMeta(afterVer ? `Version: v${afterVer}${beforeVer && beforeVer !== afterVer ? ` (was v${beforeVer})` : ''}` : 'Installed');
      toast(`${meta.name} ${afterVer ? `v${afterVer}` : ''} ready`.trim());
      openHarnessesSheet();
    } catch (err) {
      append(`\nError: ${err?.message || err}\n`);
      set(err?.message || 'Update failed', 0);
      setMeta('Install failed. Check log above.');
    }
  }

  async function uninstallHarnessCli(harnessId) {
    const meta = HARNESS_META.find((h) => h.id === harnessId);
    if (!meta) return;
    const nat = native();
    if (!nat) { toast('Uninstall is available in the Android APK.'); return; }
    const ok = window.confirm(`Uninstall ${meta.name} CLI from PRoot? Auth/chats are not deleted automatically.`);
    if (!ok) return;
    try {
      if (meta.pkg) {
        const pkg = assertSafeArg(meta.pkg, 'package', { rejectPercent: true, rejectQuotes: true, maxLength: 1024 });
        await runArgvChecked(['npm','uninstall','-g',pkg], { timeoutMs: 300000 });
      } else if (meta.id === 'agy-cli') {
        await runArgvChecked(['rm','-f','/root/.local/bin/agy','/usr/local/bin/agy','/root/.npm-global/bin/agy'], { timeoutMs: 30000 });
      }
      window.PDLProviders.saveConfig(meta.id, { connected: false, lastError: '' });
      toast(`${meta.name} CLI removed`);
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
      const subEmail = (h.id === 'gemini-cli' || h.id === 'codex-cli') && gmail.connected && isReady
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
              ? `<button type="button" class="harness-btn danger" data-harness-signout="${esc(h.id)}">Sign out</button>`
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
