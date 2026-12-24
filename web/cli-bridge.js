/* Quantum Lab — AntiGem-style CLI Bridge Client (Android Native + WebSocket) */
(() => {
  'use strict';

  const CLI_META = {
    'claude-cli': { id: 'claude-cli', bin: 'claude', mode: 'claude-stream-json', name: 'Claude Code' },
    'codex-cli': { id: 'codex-cli', bin: 'codex', mode: 'adapter', name: 'Codex' },
    'opencode-cli': { id: 'opencode-cli', bin: 'opencode', mode: 'adapter', name: 'OpenCode' },
    'gemini-cli': { id: 'gemini-cli', bin: 'gemini', mode: 'adapter', name: 'Gemini CLI' },
    'agy-cli': { id: 'agy-cli', bin: 'agy', mode: 'adapter', name: 'Antigravity' }
  };

  const READ_ONLY_TOOLS = new Set([
    'read', 'read_file', 'view_file', 'list_dir', 'glob', 'grep', 'search', 'ls', 'cat', 'find'
  ]);

  const runtime = {
    discovered: new Map(), // cliId -> { id, path, version, transport }
    pendingWs: new Map(), // reqId -> { resolve, reject, onEvent, timer }
    activeNativeReq: new Map(), // cliId -> { reqId, text, resolve, reject, onEvent, timer }
    listenersBound: false
  };

  function hasNativeBridge() {
    return !!(window.PDLNative && typeof window.PDLNative.linuxDiscoverCli === 'function');
  }

  function hasWsBridge() {
    try {
      return !!window.PDLTerminal?.state?.().connected;
    } catch {
      return false;
    }
  }

  function getSettings() {
    const all = window.PDLVault?.loadSettings?.() || {};
    const cb = all.cliBridge && typeof all.cliBridge === 'object' ? all.cliBridge : {};
    return {
      enabled: cb.enabled !== false,
      paths: cb.paths && typeof cb.paths === 'object' ? cb.paths : {},
      confirmed: cb.confirmed && typeof cb.confirmed === 'object' ? cb.confirmed : {}
    };
  }

  function saveSettings(patch) {
    const cur = getSettings();
    const next = {
      enabled: patch.enabled !== undefined ? !!patch.enabled : cur.enabled,
      paths: { ...cur.paths, ...(patch.paths || {}) },
      confirmed: { ...cur.confirmed, ...(patch.confirmed || {}) }
    };
    window.PDLVault?.saveSettings?.({ cliBridge: next });
    return next;
  }

  function getOverridePath(cliId) {
    return String(getSettings().paths[cliId] || '').trim();
  }

  // Raw spawn errors like "/usr/bin/env: 'claude': No such file or directory"
  // must never reach the user. Route them to the install/sign-in UI instead.
  function isMissingCliError(err) {
    const code = String(err?.code || '');
    const msg = String(err?.message || '');
    return code === 'BINARY_NOT_FOUND'
      || code === 'CLI_NOT_INSTALLED'
      || /ENOENT|No such file or directory|was not found on PATH|not found/i.test(msg);
  }

  function friendlySetupError(cliId, err) {
    if (!isMissingCliError(err)) return err;
    const def = CLI_META[cliId] || { name: cliId };
    const friendly = new Error(`${def.name} is not installed. Tap "Set up ${def.name}" to install and sign in.`);
    friendly.code = 'CLI_NOT_INSTALLED';
    friendly.setupRequired = true;
    friendly.cliId = cliId;
    friendly.cliName = def.name;
    return friendly;
  }

  function sanitizeCliError(text) {
    const raw = String(text || '');
    if (!/\/usr\/bin\/env|ENOENT|No such file or directory/.test(raw)) return raw;
    const cli = (Object.values(CLI_META).find((m) => raw.includes(`'${m.bin}'`) || raw.includes(`"${m.bin}"`)) || {}).name || 'The coding CLI';
    return `${cli} is not installed. Open AI Logins & Browser Auth to install and sign in.`;
  }

  function setOverridePath(cliId, binPath) {
    const clean = String(binPath || '').trim();
    if (/[\x00-\x1f\x7f"']/.test(clean)) {
      throw new Error('Binary path contains disallowed characters');
    }
    saveSettings({ paths: { [cliId]: clean }, confirmed: { [cliId]: null } });
  }

  function isBridgeEnabled() {
    return getSettings().enabled;
  }

  function isAvailable() {
    return isBridgeEnabled() && (hasNativeBridge() || hasWsBridge());
  }

  function getActiveMode(cliId) {
    if (!isBridgeEnabled()) return 'harness-fallback';
    if (hasWsBridge()) return 'cli-bridge';
    if (hasNativeBridge() && CLI_META[cliId]?.mode === 'claude-stream-json') return 'cli-bridge';
    return 'harness-fallback';
  }

  function canUse(cliId) {
    if (!isBridgeEnabled() || !CLI_META[cliId]) return false;
    if (hasWsBridge()) return true;
    return hasNativeBridge() && CLI_META[cliId].mode === 'claude-stream-json';
  }

  function isConfirmedLocal(cliId, info) {
    const rec = getSettings().confirmed[cliId];
    return !!(rec && info && rec.path === info.path && rec.version === info.version);
  }

  function confirmBinaryPrompt(info) {
    if (isConfirmedLocal(info.id, info)) return Promise.resolve(true);
    if (!window.PDLShell?.confirmSheet) return Promise.resolve(false);
    return new Promise((resolve) => {
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        resolve(val);
      };
      window.PDLShell.confirmSheet({
        title: `Allow ${info.name || info.id} CLI?`,
        message: `Quantum Lab discovered this binary:\n\nPath: ${info.path}\nVersion: ${info.version}\n\nConfirm first use to enable the persistent CLI bridge.`,
        confirmLabel: 'Confirm & Use'
      }, () => {
        saveSettings({ confirmed: { [info.id]: { path: info.path, version: info.version, at: Date.now() } } });
        done(true);
      });
      const wrap = document.getElementById('sheetWrap');
      if (wrap) {
        const obs = new MutationObserver(() => {
          if (wrap.hidden) { obs.disconnect(); done(false); }
        });
        obs.observe(wrap, { attributes: true, attributeFilter: ['hidden'] });
      }
    });
  }

  function approveToolPrompt(ev) {
    const toolName = String(ev.tool || 'tool');
    if (READ_ONLY_TOOLS.has(toolName.toLowerCase()) && ev.requiresApproval === false) {
      return Promise.resolve(true);
    }
    if (!window.PDLShell?.confirmSheet) return Promise.resolve(false);
    return new Promise((resolve) => {
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        resolve(val);
      };
      window.PDLShell.confirmSheet({
        title: `Approve CLI tool: ${toolName}?`,
        message: `The CLI requested a mutating tool call:\n\nTool: ${toolName}\nArgs: ${JSON.stringify(ev.args || {}).slice(0, 400)}`,
        confirmLabel: 'Allow once'
      }, () => done(true));
      const wrap = document.getElementById('sheetWrap');
      if (wrap) {
        const obs = new MutationObserver(() => {
          if (wrap.hidden) { obs.disconnect(); done(false); }
        });
        obs.observe(wrap, { attributes: true, attributeFilter: ['hidden'] });
      }
    });
  }

  function bindEventListeners() {
    if (runtime.listenersBound) return;
    runtime.listenersBound = true;

    window.addEventListener('ql:ws-cli-message', (event) => {
      const msg = event.detail || {};
      const entry = runtime.pendingWs.get(msg.id);
      if (!entry) return;

      if (msg.type === 'cli.discovered') {
        clearTimeout(entry.timer);
        runtime.pendingWs.delete(msg.id);
        entry.resolve(msg.info);
      } else if (msg.type === 'cli.confirmed' || msg.type === 'cli.stopped' || msg.type === 'cli.tool_ack') {
        clearTimeout(entry.timer);
        runtime.pendingWs.delete(msg.id);
        entry.resolve(msg);
      } else if (msg.type === 'cli.event') {
        const ev = msg.event || {};
        if (ev.event === 'tool.call' && ev.requiresApproval) {
          approveToolPrompt(ev).then((approved) => {
            try {
              window.PDLTerminal.sendWsPayload({
                type: 'cli.approve_tool',
                id: 'ack_' + Date.now().toString(36),
                cliId: entry.cliId,
                reqId: ev.id,
                callId: ev.callId,
                approved
              });
            } catch { /* ignore */ }
          });
        }
        try { entry.onEvent?.(ev); } catch { /* ignore */ }
      } else if (msg.type === 'cli.done') {
        clearTimeout(entry.timer);
        runtime.pendingWs.delete(msg.id);
        entry.resolve(msg.result || { text: '' });
      } else if (msg.type === 'cli.error') {
        clearTimeout(entry.timer);
        runtime.pendingWs.delete(msg.id);
        const err = new Error(msg.message || 'CLI error');
        if (msg.code) err.code = msg.code;
        entry.reject(err);
      }
    });

    window.addEventListener('ql:cli-event', (event) => {
      const { event: kind, payload } = event.detail || {};
      if (!payload) return;
      const req = runtime.activeNativeReq.get(payload.cliId);
      if (!req) return;

      if (kind === 'cli-exit') {
        clearTimeout(req.timer);
        runtime.activeNativeReq.delete(payload.cliId);
        req.reject(new Error(`CLI process exited unexpectedly (code ${payload.code})`));
        return;
      }
      if (kind === 'cli-line') {
        let parsed = null;
        try {
          parsed = JSON.parse(String(payload.line || ''));
        } catch {
          req.onEvent?.({ id: req.reqId, event: 'error', message: 'Malformed JSON line from CLI', code: 'MALFORMED_LINE' });
          return;
        }
        handleNativeJsonLine(payload.cliId, req, parsed);
      }
    });
  }

  function handleNativeJsonLine(cliId, req, parsed) {
    if (!parsed || typeof parsed !== 'object') return;
    if (parsed.event === 'message.delta') {
      const d = String(parsed.delta || '');
      req.text += d;
      req.onEvent?.({ id: req.reqId, event: 'message.delta', delta: d, reasoning: !!parsed.reasoning });
      return;
    }
    if (parsed.event === 'tool.call') {
      const ev = {
        id: req.reqId,
        event: 'tool.call',
        callId: String(parsed.callId || ''),
        tool: String(parsed.tool || ''),
        args: parsed.args || {},
        requiresApproval: parsed.requiresApproval !== false
      };
      req.onEvent?.(ev);
      if (ev.requiresApproval) {
        approveToolPrompt(ev).then((approved) => {
          window.PDLNative.linuxSendCliLine(cliId, req.reqId, JSON.stringify({
            type: 'tool.decision',
            id: req.reqId,
            callId: ev.callId,
            approved
          }));
        });
      }
      return;
    }
    if (parsed.event === 'done') {
      clearTimeout(req.timer);
      runtime.activeNativeReq.delete(cliId);
      req.resolve({ text: parsed.text || req.text, usage: parsed.usage || {} });
      return;
    }
    if (parsed.event === 'error') {
      clearTimeout(req.timer);
      runtime.activeNativeReq.delete(cliId);
      req.reject(new Error(parsed.message || 'CLI error'));
      return;
    }

    // Claude stream-json format
    if (parsed.type === 'stream_event' && parsed.event?.delta?.text) {
      const d = String(parsed.event.delta.text);
      req.text += d;
      req.onEvent?.({ id: req.reqId, event: 'message.delta', delta: d });
    } else if (parsed.type === 'assistant' && Array.isArray(parsed.message?.content)) {
      for (const part of parsed.message.content) {
        if (part?.type === 'text' && part.text) {
          req.text += part.text;
          req.onEvent?.({ id: req.reqId, event: 'message.delta', delta: part.text });
        }
      }
    } else if (parsed.type === 'result') {
      clearTimeout(req.timer);
      runtime.activeNativeReq.delete(cliId);
      if (parsed.is_error) req.reject(new Error(parsed.result || 'Claude CLI error'));
      else req.resolve({ text: parsed.result || req.text, usage: parsed.usage || {} });
    }
  }

  function wsRequest(payload, { timeoutMs = 15000, onEvent = null } = {}) {
    bindEventListeners();
    const id = payload.id || `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        runtime.pendingWs.delete(id);
        reject(new Error(`CLI bridge request timed out (${timeoutMs}ms)`));
      }, timeoutMs);
      runtime.pendingWs.set(id, { resolve, reject, onEvent, timer, cliId: payload.cliId });
      try {
        window.PDLTerminal.sendWsPayload({ ...payload, id });
      } catch (err) {
        clearTimeout(timer);
        runtime.pendingWs.delete(id);
        reject(err);
      }
    });
  }

  async function discover(cliId) {
    const def = CLI_META[cliId];
    if (!def) throw new Error(`Unknown CLI: ${cliId}`);
    const overridePath = getOverridePath(cliId);

    if (hasNativeBridge()) {
      const raw = window.PDLNative.linuxDiscoverCli(cliId, def.bin, overridePath);
      const parsed = JSON.parse(raw || '{}');
      if (!parsed.ok) throw friendlySetupError(cliId, new Error(parsed.error || `${def.name} not found`));
      const info = { ...parsed, name: def.name, transport: 'native-proot' };
      runtime.discovered.set(cliId, info);
      return info;
    }

    if (hasWsBridge()) {
      try {
        const info = await wsRequest({ type: 'cli.discover', cliId, overridePath }, { timeoutMs: 10000 });
        const enriched = { ...info, name: def.name, transport: 'websocket' };
        runtime.discovered.set(cliId, enriched);
        return enriched;
      } catch (err) {
        throw friendlySetupError(cliId, err);
      }
    }

    throw new Error('No CLI bridge transport available (requires Android APK or connected WebSocket server).');
  }

  // Per-CLI setup state for settings/chat UI (never throws for a missing CLI).
  async function getState(cliId) {
    const def = CLI_META[cliId];
    if (!def) throw new Error(`Unknown CLI: ${cliId}`);
    let connected = false;
    try {
      connected = !!window.PDLProviders?.getProviderState?.(cliId)?.connected;
    } catch { /* ignore */ }
    const base = {
      cliId,
      id: cliId,
      name: def.name,
      installed: false,
      signedIn: connected,
      version: '',
      path: '',
      state: 'not-installed'
    };
    const cached = runtime.discovered.get(cliId);
    if (cached) {
      return { ...base, installed: true, version: cached.version || '', path: cached.path || '', state: connected ? 'ready' : 'signed-out' };
    }
    try {
      const info = await discover(cliId);
      return { ...base, installed: true, version: info.version || '', path: info.path || '', state: connected ? 'ready' : 'signed-out' };
    } catch (err) {
      if (err?.setupRequired) return base;
      throw err;
    }
  }

  async function sendPrompt({ cliId, prompt, model = '', onDelta = null, onToolCall = null, signal = null, timeoutMs = 180000 }) {
    bindEventListeners();
    const def = CLI_META[cliId];
    if (!def) throw new Error(`Unknown CLI: ${cliId}`);

    let info = runtime.discovered.get(cliId);
    if (!info) {
      info = await discover(cliId);
    }

    const confirmed = await confirmBinaryPrompt(info);
    if (!confirmed) {
      throw new Error(`${def.name} binary confirmation cancelled by user`);
    }

    const controller = new AbortController();
    if (signal) {
      if (signal.aborted) {
        const err = new Error('Generation stopped');
        err.name = 'AbortError';
        throw err;
      }
      signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
    }

    if (hasWsBridge() && !hasNativeBridge()) {
      await wsRequest({ type: 'cli.confirm', cliId, path: info.path, version: info.version });
      const reqId = `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      controller.signal.addEventListener('abort', () => {
        try { window.PDLTerminal.sendWsPayload({ type: 'cli.cancel', id: 'can_' + reqId, reqId }); } catch { /* ignore */ }
      }, { once: true });
      const res = await wsRequest({
        type: 'cli.prompt',
        id: reqId,
        cliId,
        prompt,
        model,
        binPath: info.path,
        timeoutMs
      }, {
        timeoutMs: timeoutMs + 2000,
        onEvent: (ev) => {
          if (ev.event === 'message.delta' && ev.delta && onDelta) onDelta(ev.delta, { reasoning: !!ev.reasoning });
          if (ev.event === 'tool.call' && onToolCall) onToolCall(ev);
        }
      });
      return { text: res.text || '', reasoning: '', providerId: cliId, model: model || 'default', mode: 'cli-bridge' };
    }

    if (hasNativeBridge()) {
      // On Android, claude-stream-json runs natively as a persistent stdio process;
      // turn-based CLIs use native argv fallback unless a persistent stream-json adapter is running.
      if (def.mode !== 'claude-stream-json') {
        throw new Error('USE_ARGV_FALLBACK');
      }
      const startRes = JSON.parse(window.PDLNative.linuxConfirmAndStartCli(cliId, info.path, info.version, def.mode) || '{}');
      if (!startRes.ok) throw new Error(startRes.error || 'Could not start CLI bridge');

      const reqId = `nreq_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          runtime.activeNativeReq.delete(cliId);
          window.PDLNative.linuxStopCli(cliId);
          const err = new Error('CLI request timed out');
          err.name = 'AbortError';
          reject(err);
        }, timeoutMs);

        controller.signal.addEventListener('abort', () => {
          clearTimeout(timer);
          runtime.activeNativeReq.delete(cliId);
          window.PDLNative.linuxStopCli(cliId);
          const err = new Error('Generation stopped');
          err.name = 'AbortError';
          reject(err);
        }, { once: true });

        runtime.activeNativeReq.set(cliId, {
          reqId,
          text: '',
          timer,
          resolve: (r) => resolve({ text: r.text || '', reasoning: '', providerId: cliId, model: model || 'default', mode: 'cli-bridge' }),
          reject,
          onEvent: (ev) => {
            if (ev.event === 'message.delta' && ev.delta && onDelta) onDelta(ev.delta, { reasoning: !!ev.reasoning });
            if (ev.event === 'tool.call' && onToolCall) onToolCall(ev);
          }
        });

        const sent = window.PDLNative.linuxSendCliLine(cliId, reqId, JSON.stringify({
          type: 'user',
          session_id: reqId,
          message: { role: 'user', content: String(prompt || '') }
        }));
        if (!sent) {
          clearTimeout(timer);
          runtime.activeNativeReq.delete(cliId);
          reject(new Error('Failed to write prompt to CLI stdin'));
        }
      });
    }

    throw new Error('CLI bridge transport unavailable');
  }

  async function stopSession(cliId) {
    if (hasNativeBridge()) {
      window.PDLNative.linuxStopCli(cliId);
    }
    if (hasWsBridge()) {
      await wsRequest({ type: 'cli.stop', cliId }).catch(() => {});
    }
  }

  window.PDLCliBridge = {
    CLI_META,
    isAvailable,
    canUse,
    isBridgeEnabled,
    getActiveMode,
    getSettings,
    saveSettings,
    getOverridePath,
    setOverridePath,
    discover,
    getState,
    sanitizeCliError,
    sendPrompt,
    stopSession,
    getCachedDiscovery: (cliId) => runtime.discovered.get(cliId) || null
  };
})();
