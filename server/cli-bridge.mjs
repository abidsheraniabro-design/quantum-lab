/*
 * Quantum Lab — long-lived CLI bridge.
 *
 * Process model
 * -------------
 * One persistent child process per CLI id, spawned with shell:false and stdio
 * pipes. A request is written as one JSON object per line on stdin and every
 * response/event is one JSON object per line on stdout:
 *
 *   parent -> child
 *     { "type": "prompt", "id": "<req-id>", "prompt": "...", "model": "", "cwd": "" }
 *     { "type": "tool.decision", "id": "<req-id>", "callId": "...", "approved": true }
 *     { "type": "cancel", "id": "<req-id>" }
 *     { "type": "shutdown" }
 *
 *     (Claude stream-json mode uses the native Claude user message shape:
 *      { "type": "user", "session_id": "<req-id>", "message": { "role": "user", "content": "..." } })
 *
 *   child -> parent (strict bridge schema)
 *     { "id": "<req-id>", "event": "message.delta", "delta": "...", "reasoning": false }
 *     { "id": "<req-id>", "event": "tool.call", "callId": "...", "tool": "...", "args": {}, "requiresApproval": true }
 *     { "id": "<req-id>", "event": "tool.result", "callId": "...", "ok": true, "output": "..." }
 *     { "id": "<req-id>", "event": "done", "text": "...", "usage": {} }
 *     { "id": "<req-id>", "event": "error", "message": "...", "code": "..." }
 *
 * Claude Code also emits its native stream-json events; server/cli-adapter.mjs
 * normalizes those into the same schema. Malformed output lines are surfaced to
 * the active request as an error event (code MALFORMED_LINE) without killing
 * the bridge. Timeouts use AbortController semantics and reject with an
 * AbortError (code TIMEOUT). Clean shutdown writes a shutdown line, closes
 * stdin, and falls back to SIGTERM/SIGKILL if the child does not exit.
 *
 * Long-lived support by adapter (see server/cli-adapter.mjs):
 *   claude   — persistent claude-stream-json process (flags verified --help)
 *   codex    — per-prompt `codex exec --json` (no verified long-lived stdio JSON mode)
 *   opencode — per-prompt `opencode run --format json` (server/ACP modes not wired here)
 *   gemini   — per-prompt `gemini -p` (unverified; binary unavailable here)
 *
 * The `direct-adapter` mode (used by tests and compatible future adapters)
 * exercises the persistent line-delimited protocol for every CLI kind.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

import {
  assertSafeCliArg,
  assertSafeModelId,
  buildSafeEnv,
  spawnNoShell,
  execFileNoShell
} from './cli-exec.mjs';
import {
  getAdapter,
  resolveAdapterKind,
  buildSpawnSpec,
  formatPromptInput,
  normalizeCliLine,
  extractCliJsonDelta
} from './cli-adapter.mjs';

// Re-exported so tests and embedders can normalize Claude stream-json lines
// through the bridge module as well.
export { normalizeCliLine };

export const CLI_PROTOCOL_SCHEMA = Object.freeze({
  framing: 'newline-delimited JSON on stdin/stdout',
  requests: {
    prompt: '{ type: "prompt", id, prompt, model?, cwd? }',
    toolDecision: '{ type: "tool.decision", id, callId, approved }',
    cancel: '{ type: "cancel", id }',
    shutdown: '{ type: "shutdown" }'
  },
  events: {
    delta: '{ id, event: "message.delta", delta, reasoning? }',
    toolCall: '{ id, event: "tool.call", callId, tool, args, requiresApproval }',
    toolResult: '{ id, event: "tool.result", callId, ok, output }',
    done: '{ id, event: "done", text, usage? }',
    error: '{ id, event: "error", message, code? }'
  }
});

function makeError(message, code, extra = {}) {
  const err = new Error(message);
  if (code) err.code = code;
  Object.assign(err, extra);
  return err;
}

function abortError(message, code) {
  const err = makeError(message, code);
  err.name = 'AbortError';
  return err;
}

function nextId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function safeCallback(fn, ...args) {
  if (typeof fn !== 'function') return;
  try {
    fn(...args);
  } catch {
    /* observer callbacks must never break framing */
  }
}

function canonicalPathIfExists(binPath) {
  const resolved = path.resolve(binPath);
  try {
    return fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
}

function findExecutable(bin, searchPath, workspaceRoot) {
  const candidates = [];
  if (bin.includes('/') || bin.includes(path.sep)) {
    candidates.push(path.resolve(workspaceRoot, bin));
  } else {
    for (const dir of String(searchPath || '').split(path.delimiter)) {
      if (dir) candidates.push(path.join(dir, bin));
    }
    candidates.push(path.join(workspaceRoot, bin));
  }
  for (const candidate of candidates) {
    try {
      const stat = fs.statSync(candidate);
      if (!stat.isFile()) continue;
      fs.accessSync(candidate, fs.constants.X_OK);
      return fs.realpathSync(candidate);
    } catch {
      /* keep searching */
    }
  }
  return null;
}

/**
 * Absolute candidate auth-file paths for an adapter (e.g. ~/.codex/auth.json).
 * Used by CliBridge.state() to report signed-in status without spawning.
 */
export function resolveAuthPaths(adapter, home = process.env.HOME || '') {
  const base = String(home || '').trim();
  if (!base) return [];
  return (adapter?.authFiles || []).map((rel) => path.join(base, rel));
}

/**
 * True when at least one of the adapter's auth files exists on disk.
 */
export function detectSignedIn(adapter, home = process.env.HOME || '') {
  return resolveAuthPaths(adapter, home).some((file) => {
    try {
      return fs.statSync(file).isFile();
    } catch {
      return false;
    }
  });
}

export class CliBridge {
  constructor({ workspaceRoot = process.cwd(), env = {}, discoveryTimeoutMs = 15000, logger = null, home = process.env.HOME || '' } = {}) {
    this.workspaceRoot = path.resolve(workspaceRoot);
    this.extraEnv = env || {};
    this.discoveryTimeoutMs = discoveryTimeoutMs;
    this.logger = logger;
    this.home = home;
    /** @type {Map<string, object>} */
    this.sessions = new Map();
    /** @type {Map<string, { path: string, version: string }>} */
    this.confirmed = new Map();
    /** @type {Map<string, object>} */
    this.discoveries = new Map();
    /** @type {Set<import('node:child_process').ChildProcess>} */
    this.transientChildren = new Set();
    this.shuttingDown = false;
  }

  childEnv() {
    // buildSafeEnv strips API keys, GitHub tokens, and terminal tokens so a
    // CLI cannot read Quantum Lab / host secrets it was not explicitly given.
    return buildSafeEnv(this.extraEnv);
  }

  async discover(cliId, { overridePath = '', timeoutMs = this.discoveryTimeoutMs } = {}) {
    const adapter = getAdapter(cliId);
    let resolved;

    const override = String(overridePath || '').trim();
    if (override) {
      assertSafeCliArg(override, {
        label: 'binary path',
        allowNewlines: false,
        rejectPercent: false,
        rejectQuotes: true,
        maxLength: 1024
      });
      const candidate = path.resolve(this.workspaceRoot, override);
      let stat;
      try {
        stat = fs.statSync(candidate);
      } catch {
        throw makeError(`CLI binary not found at ${override}`, 'BINARY_NOT_FOUND');
      }
      if (!stat.isFile()) throw makeError(`CLI binary is not a file: ${override}`, 'BINARY_NOT_FOUND');
      try {
        fs.accessSync(candidate, fs.constants.X_OK);
      } catch {
        throw makeError(`CLI binary is not executable: ${override}`, 'BINARY_NOT_EXECUTABLE');
      }
      resolved = fs.realpathSync(candidate);
    } else {
      resolved = findExecutable(adapter.bin, process.env.PATH || '', this.workspaceRoot);
      if (!resolved) {
        throw makeError(`${adapter.name} CLI (${adapter.bin}) was not found on PATH`, 'BINARY_NOT_FOUND');
      }
    }

    let version = '';
    try {
      const { stdout } = await execFileNoShell(resolved, ['--version'], {
        timeoutMs,
        cwd: this.workspaceRoot,
        env: this.childEnv(),
        maxBuffer: 256 * 1024
      });
      version = String(stdout || '').trim().split(/\r?\n/)[0].trim().slice(0, 200);
    } catch (err) {
      throw makeError(
        `Could not read ${adapter.name} version: ${err?.message || err}`,
        'DISCOVERY_FAILED'
      );
    }
    if (!version) version = 'unknown';

    const info = {
      ok: true,
      id: cliId,
      cliId,
      kind: adapter.kind,
      name: adapter.name,
      path: resolved,
      version,
      transport: adapter.transport,
      protocol: adapter.protocol,
      longLived: adapter.longLived,
      verified: adapter.verified
    };
    this.discoveries.set(cliId, info);
    return info;
  }

  /**
   * Non-throwing per-CLI setup state for the install/sign-in UI:
   * { cliId, name, installed, signedIn, version, path }.
   * Never spawns the CLI prompt process; only --version discovery.
   */
  async state(cliId, { overridePath = '', timeoutMs = this.discoveryTimeoutMs } = {}) {
    const adapter = getAdapter(cliId);
    const result = {
      cliId,
      id: cliId,
      name: adapter.name,
      installed: false,
      signedIn: false,
      version: '',
      path: ''
    };
    try {
      const info = await this.discover(cliId, { overridePath, timeoutMs });
      result.installed = true;
      result.version = info.version || '';
      result.path = info.path || '';
    } catch {
      return result;
    }
    result.signedIn = detectSignedIn(adapter, this.home);
    return result;
  }

  confirmBinary(cliId, binPath, version) {
    getAdapter(cliId);
    assertSafeCliArg(String(binPath || ''), {
      label: 'binary path',
      allowNewlines: false,
      rejectQuotes: true,
      maxLength: 1024
    });
    const canonical = canonicalPathIfExists(String(binPath));
    const cleanVersion = String(version || '').trim().slice(0, 200);
    if (!canonical || !cleanVersion) {
      throw makeError('Binary path and version are required for confirmation', 'INVALID_CONFIRMATION');
    }
    this.confirmed.set(cliId, { path: canonical, version: cleanVersion });
    return true;
  }

  isConfirmed(cliId, info) {
    const rec = this.confirmed.get(cliId);
    if (!rec || !info) return false;
    const candidate = canonicalPathIfExists(info.path);
    return rec.path === candidate && rec.version === String(info.version || '').trim();
  }

  ensureConfirmed(cliId, info) {
    if (!this.isConfirmed(cliId, info)) {
      throw makeError(
        `First-use confirmation required for ${cliId} (${info?.path || 'unknown binary'})`,
        'CONFIRMATION_REQUIRED'
      );
    }
  }

  /**
   * Sends one prompt over a persistent process (or a per-prompt adapter
   * child when the real CLI has no verified long-lived stdio mode).
   */
  async sendPrompt({
    cliId,
    prompt,
    model = '',
    cwd = '',
    timeoutMs = 180000,
    signal = null,
    onEvent = null,
    onApproval = null,
    modeOverride = ''
  }) {
    if (this.shuttingDown) {
      throw makeError('CLI bridge is shutting down', 'BRIDGE_SHUTDOWN');
    }
    const adapter = getAdapter(cliId);
    const promptText = String(prompt ?? '');
    if (promptText.includes('\0')) throw new Error('prompt contains a NUL byte');
    if (promptText.length > 512 * 1024) throw new Error('prompt exceeds maximum length');
    const safeModel = assertSafeModelId(model);

    let info = this.discoveries.get(cliId);
    if (!info) info = await this.discover(cliId);
    this.ensureConfirmed(cliId, info);

    const directAdapter = modeOverride === 'direct-adapter';
    if (directAdapter) {
      return this.sendPersistent({
        cliId,
        info,
        adapter,
        mode: 'direct-adapter',
        prompt: promptText,
        model: safeModel,
        timeoutMs,
        signal,
        onEvent,
        onApproval
      });
    }

    if (adapter.protocol === 'claude-stream-json') {
      return this.sendPersistent({
        cliId,
        info,
        adapter,
        mode: 'claude-stream-json',
        prompt: promptText,
        model: safeModel,
        timeoutMs,
        signal,
        onEvent,
        onApproval
      });
    }

    return this.sendPerPrompt({
      cliId,
      info,
      adapter,
      prompt: promptText,
      model: safeModel,
      cwd: cwd || this.workspaceRoot,
      timeoutMs,
      signal,
      onEvent
    });
  }

  ensurePersistentSession(cliId, info, adapter, mode, model) {
    const existing = this.sessions.get(cliId);
    if (existing && existing.child && existing.child.exitCode === null && !existing.child.killed && !existing.stopping) {
      return existing;
    }
    if (existing) this.sessions.delete(cliId);

    let args = [];
    if (mode === 'claude-stream-json') {
      const spec = buildSpawnSpec(cliId, { binPath: info.path, model, prompt: '' });
      args = spec.args;
    }

    const child = spawnNoShell(info.path, args, {
      cwd: this.workspaceRoot,
      env: this.childEnv(),
      stdio: ['pipe', 'pipe', 'pipe']
    });

    const session = {
      cliId,
      kind: adapter.kind,
      info,
      mode,
      model,
      child,
      stopping: false,
      active: new Map(),
      stderr: '',
      stdoutBuffer: '',
      closed: null
    };
    session.closed = new Promise((resolve) => {
      let settled = false;
      const done = (code, sig) => {
        if (settled) return;
        settled = true;
        resolve({ code, signal: sig });
      };
      child.once('close', done);
      child.once('error', () => done(-1, null));
    });

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      session.stdoutBuffer += chunk;
      let idx;
      while ((idx = session.stdoutBuffer.indexOf('\n')) !== -1) {
        const line = session.stdoutBuffer.slice(0, idx).replace(/\r$/, '');
        session.stdoutBuffer = session.stdoutBuffer.slice(idx + 1);
        if (line.trim()) this.handleStdoutLine(session, line);
      }
    });

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      session.stderr = (session.stderr + chunk).slice(-8192);
    });

    child.on('error', (err) => {
      const detail = err?.message || String(err);
      session.stderr = (session.stderr + `\nspawn error: ${detail}`).slice(-8192);
      this.failSession(session, 'PROCESS_CRASH', `CLI process failed to start: ${detail}`);
    });

    child.on('close', (code, sig) => {
      if (!session.stopping) {
        const tail = session.stderr.trim();
        const detail = tail ? `: ${tail}` : '';
        this.failSession(
          session,
          'PROCESS_CRASH',
          `CLI process exited unexpectedly (code ${code}${sig ? `, signal ${sig}` : ''})${detail}`,
          code
        );
      }
    });

    this.sessions.set(cliId, session);
    return session;
  }

  failSession(session, code, message, exitCode = null) {
    if (this.sessions.get(session.cliId) === session) {
      this.sessions.delete(session.cliId);
    }
    if (session.stopping) return;
    for (const req of [...session.active.values()]) {
      this.rejectRequest(session, req, makeError(message, code, { exitCode }));
    }
  }

  sendPersistent({
    cliId,
    info,
    adapter,
    mode,
    prompt,
    model,
    timeoutMs,
    signal,
    onEvent,
    onApproval
  }) {
    const session = this.ensurePersistentSession(cliId, info, adapter, mode, model);
    const reqId = nextId('req');
    const payload = mode === 'claude-stream-json'
      ? formatPromptInput(cliId, { id: reqId, prompt, model })
      : {
          type: 'prompt',
          id: reqId,
          prompt,
          model: model || '',
          cwd: this.workspaceRoot
        };

    return new Promise((resolve, reject) => {
      const req = {
        reqId,
        resolve,
        reject,
        onEvent,
        onApproval,
        accumulated: '',
        timer: null,
        abortListener: null,
        settled: false
      };

      const cleanup = () => {
        if (req.timer) clearTimeout(req.timer);
        req.timer = null;
        if (signal && req.abortListener) {
          signal.removeEventListener('abort', req.abortListener);
          req.abortListener = null;
        }
        if (session.active.get(reqId) === req) session.active.delete(reqId);
      };
      req.cleanup = cleanup;

      req.resolveRequest = (value) => {
        if (req.settled) return;
        req.settled = true;
        cleanup();
        resolve(value);
      };
      req.rejectRequest = (err) => {
        if (req.settled) return;
        req.settled = true;
        cleanup();
        reject(err);
      };

      if (signal) {
        if (signal.aborted) {
          reject(abortError('Generation stopped', 'ABORTED'));
          return;
        }
        req.abortListener = () => {
          this.writeLine(session, { type: 'cancel', id: reqId });
          req.rejectRequest(abortError('Generation stopped', 'ABORTED'));
        };
        signal.addEventListener('abort', req.abortListener, { once: true });
      }

      req.timer = setTimeout(() => {
        this.writeLine(session, { type: 'cancel', id: reqId });
        req.rejectRequest(abortError(`CLI request timed out after ${timeoutMs}ms`, 'TIMEOUT'));
      }, Math.max(1, Number(timeoutMs) || 180000));

      session.active.set(reqId, req);
      if (!this.writeLine(session, payload)) {
        req.rejectRequest(makeError('Failed to write prompt to CLI stdin', 'PROCESS_CRASH'));
      }
    });
  }

  writeLine(session, obj) {
    const child = session?.child;
    if (!child || !child.stdin || child.stdin.destroyed || child.stdin.writableEnded) return false;
    try {
      child.stdin.write(`${JSON.stringify(obj)}\n`);
      return true;
    } catch {
      return false;
    }
  }

  handleStdoutLine(session, line) {
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch {
      for (const req of session.active.values()) {
        safeCallback(req.onEvent, {
          id: req.reqId,
          event: 'error',
          message: 'Malformed JSON line from CLI',
          code: 'MALFORMED_LINE'
        });
      }
      return;
    }
    if (!parsed || typeof parsed !== 'object') {
      for (const req of session.active.values()) {
        safeCallback(req.onEvent, {
          id: req.reqId,
          event: 'error',
          message: 'CLI emitted a non-object JSON line',
          code: 'MALFORMED_LINE'
        });
      }
      return;
    }

    const requestedId = String(parsed.id || parsed.session_id || '');
    let req = requestedId ? session.active.get(requestedId) : null;
    if (!req && session.active.size === 1) {
      req = session.active.values().next().value;
    }
    if (!req) return;

    const events = normalizeCliLine(parsed, req.reqId);
    for (const event of events) this.handleEvent(session, req, event);
  }

  handleEvent(session, req, event) {
    if (!event || typeof event !== 'object' || req.settled) return;
    if (!event.id) event.id = req.reqId;

    if (event.event === 'message.delta') {
      const delta = String(event.delta ?? '');
      req.accumulated += delta;
      safeCallback(req.onEvent, { ...event, id: req.reqId });
      return;
    }

    if (event.event === 'tool.call') {
      const toolEvent = {
        ...event,
        id: req.reqId,
        requiresApproval: event.requiresApproval !== false
      };
      safeCallback(req.onEvent, toolEvent);
      if (toolEvent.requiresApproval) {
        Promise.resolve()
          .then(() => (typeof req.onApproval === 'function' ? req.onApproval(toolEvent) : false))
          .catch(() => false)
          .then((approved) => {
            if (session.active.get(req.reqId) !== req) return;
            this.writeLine(session, {
              type: 'tool.decision',
              id: req.reqId,
              callId: String(toolEvent.callId || ''),
              approved: !!approved
            });
          });
      }
      return;
    }

    if (event.event === 'tool.result') {
      safeCallback(req.onEvent, { ...event, id: req.reqId });
      return;
    }

    if (event.event === 'done') {
      const text = typeof event.text === 'string' && event.text.length ? event.text : req.accumulated;
      req.resolveRequest({
        id: req.reqId,
        text,
        usage: event.usage && typeof event.usage === 'object' ? event.usage : {}
      });
      return;
    }

    if (event.event === 'error') {
      if (event.code === 'MALFORMED_LINE') {
        safeCallback(req.onEvent, { ...event, id: req.reqId });
        return;
      }
      req.rejectRequest(makeError(String(event.message || 'CLI error'), event.code || 'CLI_ERROR'));
    }
  }

  rejectRequest(session, req, err) {
    if (!req || req.settled) return;
    req.rejectRequest(err);
  }

  sendPerPrompt({ cliId, info, adapter, prompt, model, cwd, timeoutMs, signal, onEvent }) {
    let spec;
    try {
      spec = buildSpawnSpec(cliId, { binPath: info.path, model, prompt, cwd: cwd || this.workspaceRoot });
    } catch (err) {
      return Promise.reject(err);
    }

    const child = spawnNoShell(spec.bin, spec.args, {
      cwd: cwd || this.workspaceRoot,
      env: this.childEnv(),
      stdio: ['pipe', 'pipe', 'pipe']
    });
    this.transientChildren.add(child);

    return new Promise((resolve, reject) => {
      let stdout = '';
      let stderr = '';
      let accumulated = '';
      let settled = false;
      let lineBuffer = '';
      const reqId = nextId('req');
      let timer = null;
      let abortListener = null;

      const cleanup = () => {
        if (timer) clearTimeout(timer);
        timer = null;
        if (signal && abortListener) signal.removeEventListener('abort', abortListener);
        abortListener = null;
        this.transientChildren.delete(child);
      };
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        cleanup();
        fn(value);
      };
      const killChild = () => {
        try { child.kill('SIGTERM'); } catch { /* ignore */ }
      };

      const handleLine = (line) => {
        if (!line.trim()) return;
        const clean = line.replace(/\r$/, '');
        let obj = null;
        try { obj = JSON.parse(clean); } catch { /* text protocol */ }
        if (obj && typeof obj === 'object') {
          const events = normalizeCliLine(obj, reqId);
          for (const ev of events) {
            if (ev.event === 'message.delta') {
              accumulated += String(ev.delta || '');
              safeCallback(onEvent, { ...ev, id: reqId });
            } else if (ev.event === 'tool.call') {
              safeCallback(onEvent, { ...ev, id: reqId, requiresApproval: ev.requiresApproval !== false });
            } else if (ev.event === 'error') {
              safeCallback(onEvent, { ...ev, id: reqId });
            }
          }
          if (obj.type !== 'stream_event' && obj.type !== 'assistant' && obj.type !== 'result') {
            const delta = extractCliJsonDelta(cliId, obj);
            if (delta) {
              accumulated += delta;
              safeCallback(onEvent, { id: reqId, event: 'message.delta', delta, reasoning: false });
            }
          }
        } else {
          const delta = clean;
          if (delta) {
            accumulated += delta;
            safeCallback(onEvent, { id: reqId, event: 'message.delta', delta, reasoning: false });
          }
        }
      };

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        stdout += chunk;
        lineBuffer += chunk;
        let idx;
        while ((idx = lineBuffer.indexOf('\n')) !== -1) {
          handleLine(lineBuffer.slice(0, idx));
          lineBuffer = lineBuffer.slice(idx + 1);
        }
      });
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk) => {
        stderr = (stderr + chunk).slice(-8192);
      });
      child.on('error', (err) => {
        finish(reject, makeError(`CLI process failed to start: ${err?.message || err}`, 'PROCESS_CRASH'));
      });
      child.on('close', (code, sig) => {
        if (lineBuffer.trim()) handleLine(lineBuffer);
        if (code !== 0) {
          const tail = stderr.trim();
          finish(
            reject,
            makeError(
              `CLI process exited unexpectedly (code ${code}${sig ? `, signal ${sig}` : ''})${tail ? `: ${tail}` : ''}`,
              'PROCESS_CRASH',
              { exitCode: code }
            )
          );
          return;
        }
        const text = accumulated.trim() || stdout.trim();
        finish(resolve, { id: reqId, text, usage: {} });
      });

      if (spec.stdinText != null) {
        try {
          child.stdin.write(spec.stdinText);
        } catch { /* handled by close */ }
      }
      try { child.stdin.end(); } catch { /* ignore */ }

      if (signal) {
        if (signal.aborted) {
          killChild();
          finish(reject, abortError('Generation stopped', 'ABORTED'));
          return;
        }
        abortListener = () => {
          killChild();
          finish(reject, abortError('Generation stopped', 'ABORTED'));
        };
        signal.addEventListener('abort', abortListener, { once: true });
      }
      timer = setTimeout(() => {
        killChild();
        finish(reject, abortError(`CLI request timed out after ${timeoutMs}ms`, 'TIMEOUT'));
      }, Math.max(1, Number(timeoutMs) || 180000));
    });
  }

  async stopSession(session, { graceful = true } = {}) {
    if (!session) return;
    session.stopping = true;
    if (this.sessions.get(session.cliId) === session) this.sessions.delete(session.cliId);
    for (const req of [...session.active.values()]) {
      this.rejectRequest(session, req, abortError('CLI session stopped', 'STOPPED'));
    }
    const child = session.child;
    if (!child) return;

    if (graceful && child.stdin && !child.stdin.destroyed && !child.stdin.writableEnded) {
      try {
        child.stdin.write(`${JSON.stringify({ type: 'shutdown' })}\n`);
      } catch { /* ignore */ }
    }
    try { child.stdin?.end(); } catch { /* ignore */ }

    const waitClosed = (ms) => Promise.race([
      session.closed,
      new Promise((resolve) => setTimeout(() => resolve(null), ms))
    ]);
    let closed = await waitClosed(600);
    if (!closed) {
      try { child.kill('SIGTERM'); } catch { /* ignore */ }
      closed = await waitClosed(600);
    }
    if (!closed) {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      await waitClosed(300);
    }
  }

  async stopCli(cliId) {
    const session = this.sessions.get(cliId);
    if (!session) return false;
    await this.stopSession(session);
    return true;
  }

  async shutdown() {
    this.shuttingDown = true;
    const sessions = [...this.sessions.values()];
    for (const child of [...this.transientChildren]) {
      try { child.kill('SIGTERM'); } catch { /* ignore */ }
    }
    this.transientChildren.clear();
    await Promise.allSettled(sessions.map((session) => this.stopSession(session)));
    this.sessions.clear();
  }
}

export const SUPPORTED_CLI_IDS = Object.freeze([
  'claude-cli',
  'codex-cli',
  'opencode-cli',
  'gemini-cli'
]);

export function adapterInfo(cliId) {
  const kind = resolveAdapterKind(cliId);
  if (!kind) return null;
  return { ...getAdapter(cliId) };
}

export default CliBridge;
