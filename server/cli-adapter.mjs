/*
 * Quantum Lab — CLI protocol adapter definitions (no process spawning).
 *
 * This module is a pure adapter/registry layer used by server/cli-bridge.mjs:
 *   - maps Quantum Lab CLI ids (claude-cli, codex-cli, opencode-cli, gemini-cli)
 *     to supported CLI kinds;
 *   - builds safe argv arrays / stdin payloads for each CLI;
 *   - normalizes Claude Code stream-json lines and generic CLI JSON lines into
 *     the strict bridge event schema:
 *       { id, event: "message.delta", delta, reasoning? }
 *       { id, event: "tool.call", callId, tool, args, requiresApproval }
 *       { id, event: "tool.result", callId, ok, output }
 *       { id, event: "done", text, usage? }
 *       { id, event: "error", message, code? }
 *
 * Process spawning belongs exclusively to server/cli-bridge.mjs.
 *
 * CLI flag verification status (checked with CLI --help in this environment):
 *   claude   : verified against CLI --help (Claude Code 2.1.329)
 *              --print --input-format=stream-json --output-format=stream-json
 *              --verbose are all documented. Multi-turn process lifetime is
 *              not runtime-verified here.
 *   codex    : verified against CLI --help (codex-cli 0.170.0)
 *              `codex exec --json`, `-m/--model`, `--skip-git-repo-check`,
 *              and `-C <DIR>` are documented. Prompt is passed as a positional
 *              arg and stdin is closed by the bridge (prevents "Reading
 *              additional input from stdin" stall). `codex --help` lists
 *              experimental app-server/exec-server commands, but no documented
 *              stdio JSON bridge is implemented here; codex exec is per-prompt
 *              only.
 *   opencode : verified against CLI --help (opencode 2.5.1)
 *              `opencode run --format json` and `-m/--model` are documented.
 *              Server/standalone/ACP modes exist, but no stdio JSON bridge is
 *              implemented here; run mode is per-prompt only.
 *   gemini   : unverified (gemini binary is not available in this environment).
 *              Uses the assumed per-prompt `gemini [-m model] -p <prompt>`
 *              invocation; no server mode is verified.
 *
 * agy and dsh are intentionally not wrapped.
 */

import { assertSafeModelId } from './cli-exec.mjs';

const ADAPTER_DEFINITIONS = {
  claude: {
    kind: 'claude',
    cliId: 'claude-cli',
    name: 'Claude Code',
    bin: 'claude',
    pkg: '@anthropic-ai/claude-code',
    transport: 'stream-json',
    longLived: true,
    protocol: 'claude-stream-json',
    verified: 'verified against CLI --help',
    verifiedVersion: 'Claude Code 2.1.329',
    flags: ['--print', '--input-format=stream-json', '--output-format=stream-json', '--verbose'],
    authFiles: ['.claude/.credentials.json', '.claude.json'],
    notes: 'Flags verified against claude --help. Long-lived multi-turn process lifetime is runtime-unverified.'
  },
  codex: {
    kind: 'codex',
    cliId: 'codex-cli',
    name: 'Codex',
    bin: 'codex',
    pkg: '@openai/codex',
    transport: 'per-prompt',
    longLived: false,
    protocol: 'codex-json',
    verified: 'verified against CLI --help',
    verifiedVersion: 'codex-cli 0.170.0',
    flags: ['exec', '--json', '--skip-git-repo-check', '-C', '<cwd>', '-m', '<model>', '<prompt>'],
    authFiles: ['.codex/auth.json'],
    notes: 'codex exec --json verified per-prompt. --skip-git-repo-check and -C <DIR> verified (codex exec --help). Prompt passed as positional arg; stdin is piped and closed by bridge to avoid "Reading additional input from stdin" stall. No long-lived stdio JSON bridge verified; per-prompt only.'
  },
  opencode: {
    kind: 'opencode',
    cliId: 'opencode-cli',
    name: 'OpenCode',
    bin: 'opencode',
    pkg: 'opencode-ai',
    transport: 'per-prompt',
    longLived: false,
    protocol: 'opencode-json',
    verified: 'verified against CLI --help',
    verifiedVersion: 'opencode 2.5.1',
    flags: ['run', '--format', 'json', '-m', '<model>', '<prompt>'],
    authFiles: ['.local/share/opencode/auth.json', '.config/opencode/auth.json'],
    notes: 'opencode run --format json verified per-prompt. opencode has --standalone/--server and ACP server modes, but no stdio JSON bridge is implemented/verified here; per-prompt is the only supported option.'
  },
  gemini: {
    kind: 'gemini',
    cliId: 'gemini-cli',
    name: 'Gemini CLI',
    bin: 'gemini',
    pkg: '@google/gemini-cli',
    transport: 'per-prompt',
    longLived: false,
    protocol: 'gemini-text',
    verified: 'unverified',
    verifiedVersion: '',
    flags: ['-m', '<model>', '-p', '<prompt>'],
    authFiles: ['.gemini/oauth_creds.json'],
    notes: 'gemini binary is not installed in this environment; per-prompt -p invocation is assumed, no server mode verified.'
  }
};

export const ADAPTERS = Object.freeze(ADAPTER_DEFINITIONS);
export const SUPPORTED_KINDS = Object.freeze(Object.keys(ADAPTER_DEFINITIONS));

const CLI_ID_TO_KIND = Object.freeze({
  'claude-cli': 'claude',
  claude: 'claude',
  'codex-cli': 'codex',
  codex: 'codex',
  'opencode-cli': 'opencode',
  opencode: 'opencode',
  'gemini-cli': 'gemini',
  gemini: 'gemini'
});

export function resolveAdapterKind(cliId) {
  return CLI_ID_TO_KIND[String(cliId || '')] || null;
}

export function getAdapter(cliId) {
  const kind = resolveAdapterKind(cliId);
  if (!kind) throw new Error(`Unsupported CLI adapter: ${cliId}`);
  return ADAPTER_DEFINITIONS[kind];
}

export function listAdapters() {
  return SUPPORTED_KINDS.map((kind) => ({ ...ADAPTER_DEFINITIONS[kind] }));
}

export function assertSafePromptText(promptText) {
  const text = String(promptText ?? '');
  if (text.includes('\0')) throw new Error('prompt contains a NUL byte');
  if (text.length > 512 * 1024) throw new Error('prompt exceeds maximum length');
  return text;
}

function sanitizeCwd(cwd) {
  if (cwd == null || cwd === '') return '';
  const value = String(cwd);
  if (value.includes('\0') || value.includes('\n') || value.includes('\r')) {
    throw new Error('cwd contains control characters');
  }
  if (value.length > 4096) throw new Error('cwd is too long');
  return value;
}

/**
 * Builds a safe spawn specification for a real CLI invocation.
 * The returned args array is always passed to spawn with shell:false.
 */
export function buildSpawnSpec(cliId, { binPath, model = '', prompt = '', cwd = '' } = {}) {
  const adapter = getAdapter(cliId);
  if (!binPath || typeof binPath !== 'string') throw new Error('binPath is required');
  const safeModel = assertSafeModelId(model);
  const promptText = assertSafePromptText(prompt);

  if (adapter.kind === 'claude') {
    const args = ['--print', '--input-format=stream-json', '--output-format=stream-json', '--verbose'];
    if (safeModel) args.push('--model', safeModel);
    return {
      bin: binPath,
      args,
      stdinText: null,
      longLived: true,
      protocol: 'claude-stream-json',
      allowNewlinesInArgs: false
    };
  }

  if (adapter.kind === 'codex') {
    const args = ['exec', '--json', '--skip-git-repo-check'];
    const safeCwd = sanitizeCwd(cwd);
    if (safeCwd) args.push('-C', safeCwd);
    if (safeModel) args.push('-m', safeModel);
    // Pass prompt as positional arg (codex exec --help: "Initial instructions for the agent.
    // If not provided as an argument (or if `-` is used), instructions are read from stdin").
    // stdin is still piped by the bridge and must be closed after spawn so codex does not wait
    // for "additional input from stdin" before starting the turn.
    args.push(promptText);
    return {
      bin: binPath,
      args,
      stdinText: null,
      longLived: false,
      protocol: 'codex-json',
      allowNewlinesInArgs: true
    };
  }

  if (adapter.kind === 'opencode') {
    const args = ['run', '--format', 'json'];
    if (safeModel) args.push('-m', safeModel);
    args.push(promptText);
    return {
      bin: binPath,
      args,
      stdinText: null,
      longLived: false,
      protocol: 'opencode-json',
      allowNewlinesInArgs: true
    };
  }

  // gemini — assumed per-prompt invocation
  const args = [];
  if (safeModel) args.push('-m', safeModel);
  args.push('-p', promptText);
  return {
    bin: binPath,
    args,
    stdinText: null,
    longLived: false,
    protocol: 'gemini-text',
    allowNewlinesInArgs: true
  };
}

/**
 * Formats a prompt line for a long-lived stream-json CLI (currently Claude).
 */
export function formatPromptInput(cliId, { id, prompt, model = '' }) {
  const adapter = getAdapter(cliId);
  const text = assertSafePromptText(prompt);
  if (adapter.protocol === 'claude-stream-json') {
    return {
      type: 'user',
      session_id: String(id || ''),
      message: { role: 'user', content: text }
    };
  }
  return {
    type: 'prompt',
    id: String(id || ''),
    prompt: text,
    model: assertSafeModelId(model),
    cwd: ''
  };
}

/**
 * Normalizes a line from Claude's stream-json output (or passes through the
 * strict bridge event schema) into zero or more bridge events.
 */
export function normalizeCliLine(obj, reqId = '') {
  if (!obj || typeof obj !== 'object') return [];
  const id = String(reqId || obj.id || '');

  // Already strict bridge protocol (used by adapter-protocol children).
  if (typeof obj.event === 'string') {
    return [obj.id ? obj : { ...obj, id }];
  }

  const out = [];

  if (obj.type === 'stream_event') {
    const ev = obj.event || {};
    if (ev.type === 'content_block_delta') {
      const delta = ev.delta || {};
      if (delta.type === 'text_delta' && typeof delta.text === 'string') {
        out.push({ id, event: 'message.delta', delta: delta.text, reasoning: false });
      } else if (delta.type === 'thinking_delta' && typeof delta.thinking === 'string') {
        out.push({ id, event: 'message.delta', delta: delta.thinking, reasoning: true });
      }
    } else if (ev.type === 'content_block_start' && ev.content_block?.type === 'tool_use') {
      const block = ev.content_block;
      out.push({
        id,
        event: 'tool.call',
        callId: String(block.id || ''),
        tool: String(block.name || ''),
        args: block.input && typeof block.input === 'object' ? block.input : {},
        requiresApproval: true
      });
    }
    return out;
  }

  if (obj.type === 'assistant' && Array.isArray(obj.message?.content)) {
    for (const part of obj.message.content) {
      if (!part || typeof part !== 'object') continue;
      if (part.type === 'text' && typeof part.text === 'string') {
        out.push({ id, event: 'message.delta', delta: part.text, reasoning: false });
      } else if (part.type === 'thinking' && typeof part.thinking === 'string') {
        out.push({ id, event: 'message.delta', delta: part.thinking, reasoning: true });
      } else if (part.type === 'tool_use') {
        out.push({
          id,
          event: 'tool.call',
          callId: String(part.id || ''),
          tool: String(part.name || ''),
          args: part.input && typeof part.input === 'object' ? part.input : {},
          requiresApproval: true
        });
      }
    }
    return out;
  }

  if (obj.type === 'user' && Array.isArray(obj.message?.content)) {
    for (const part of obj.message.content) {
      if (part?.type === 'tool_result') {
        out.push({
          id,
          event: 'tool.result',
          callId: String(part.tool_use_id || ''),
          ok: part.is_error !== true,
          output: typeof part.content === 'string' ? part.content : JSON.stringify(part.content ?? '')
        });
      }
    }
    return out;
  }

  if (obj.type === 'result') {
    if (obj.is_error) {
      out.push({ id, event: 'error', message: String(obj.result || 'Claude CLI error') });
    } else {
      out.push({
        id,
        event: 'done',
        text: String(obj.result ?? ''),
        usage: obj.usage && typeof obj.usage === 'object' ? obj.usage : {}
      });
    }
    return out;
  }

  if (typeof obj.delta === 'string' && obj.delta) {
    out.push({ id, event: 'message.delta', delta: obj.delta, reasoning: !!obj.reasoning });
  } else if (typeof obj.text === 'string' && obj.text) {
    out.push({ id, event: 'message.delta', delta: obj.text, reasoning: false });
  }
  return out;
}

/**
 * Extracts text deltas from one-shot CLI JSON output (codex/opencode/gemini).
 */
export function extractCliJsonDelta(cliId, obj) {
  if (!obj || typeof obj !== 'object') return '';
  const kind = resolveAdapterKind(cliId);
  if (kind === 'codex') {
    if (obj.type === 'item.completed' && obj.item?.type === 'agent_message') return String(obj.item.text || '');
    if (obj.type === 'message.delta' || obj.type === 'response.output_text.delta') return String(obj.delta || '');
    if (typeof obj.delta === 'string') return obj.delta;
    return '';
  }
  if (kind === 'opencode') {
    if (obj.type === 'text' && typeof obj.part?.text === 'string') return obj.part.text;
    if (typeof obj.delta === 'string') return obj.delta;
    if (typeof obj.content === 'string') return obj.content;
    return '';
  }
  if (typeof obj.delta === 'string') return obj.delta;
  if (typeof obj.text === 'string') return obj.text;
  if (typeof obj.response === 'string') return obj.response;
  return '';
}
