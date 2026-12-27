import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function bootHarnesses({ env = {}, chunks = [], code = 0, stdinText = '' } = {}) {
  const calls = [];
  const state = { env: { available: true, linuxInstalled: true, ...env }, cancelled: false };
  const context = {
    console, JSON, Promise, Date, Math, Object, Array, String, Number, Boolean, RegExp, Map, Set, Error, TypeError,
    URL, encodeURIComponent, decodeURIComponent,
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    navigator: {}
  };
  context.window = context;
  context.addEventListener = () => {};
  context.dispatchEvent = () => true;
  context.CustomEvent = class CustomEvent { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } };
  context.document = {
    hidden: false,
    visibilityState: 'visible',
    addEventListener: () => {},
    querySelector: () => null,
    querySelectorAll: () => []
  };
  context.PDLNotify = () => {};
  context.PDLShell = { openSheet: () => {}, closeSheet: () => {} };
  context.PDLNative = {
    isNativeShell: () => true,
    linuxEnvStatus: () => JSON.stringify(state.env)
  };
  context.PDLTerminal = {
    runNativeStreamArgv: (argv, opts) => {
      calls.push({ argv, opts });
      const promise = Promise.resolve().then(async () => {
        if (opts.stdinText) stdinText = String(opts.stdinText);
        for (const item of chunks) {
          if (typeof item === 'function') await item(opts);
          else if (opts.onChunk) opts.onChunk(item);
        }
        return { code, output: '' };
      });
      promise.cancel = () => { state.cancelled = true; };
      promise.writeStdin = async () => true;
      promise.closeStdin = () => {};
      return promise;
    },
    runArgvChecked: async () => ({ code: 0, output: '1.2.3\n' })
  };
  vm.createContext(context);
  vm.runInContext(read('web/harnesses.js'), context, { filename: 'web/harnesses.js' });
  return { h: context.QLHarnesses, calls, state, getStdin: () => stdinText };
}

const READY_ENV = {
  geminiCli: true, geminiAuthed: true,
  codexCli: true, codexAuthed: true,
  claudeCli: true, claudeAuthed: true,
  agyCli: true, agyAuthed: true,
  opencodeCli: true
};

test('Gemini runPrompt streams NDJSON text, session and tool progress, and omits -m for unsupported default IDs', async () => {
  const chunks = [
    '{"type":"init","timestamp":"t","session_id":"sess-12345678","model":"gemini-3.8-flash"}\n',
    '{"type":"message","role":"user","content":"hi"}\n',
    '{"type":"message","role":"assistant","content":"Hello ","delta":true}\n',
    '{"type":"tool_use","tool_name":"read_file","tool_id":"tool-1","parameters":{"file_path":"/workspace/a.js"}}\n',
    '{"type":"tool_result","tool_id":"tool-1","status":"success","output":"const a = 1;"}\n',
    '{"type":"message","role":"assistant","content":"world","delta":true}\n',
    '{"type":"result","status":"success","stats":{}}\n'
  ];
  const { h, calls } = bootHarnesses({ env: READY_ENV, chunks });
  const deltas = [];
  const progress = [];
  const res = await h.runPrompt({
    providerId: 'gemini-cli',
    model: 'gemini-3.8-flash',
    messages: [{ role: 'user', content: 'hi' }],
    onDelta: (piece, meta) => deltas.push({ piece, meta: meta || {} }),
    onProgress: (evt) => progress.push(evt)
  });
  assert.equal(res.text, 'Hello world');
  assert.equal(res.model, 'gemini-3.8-flash');
  assert.deepEqual(deltas.filter((d) => !d.meta.reasoning).map((d) => d.piece), ['Hello ', 'world']);
  const argv = calls[0].argv;
  assert.equal(argv[0], 'gemini');
  assert.ok(argv.includes('--output-format'));
  assert.ok(argv.includes('stream-json'));
  assert.ok(argv.includes('-y'));
  assert.ok(argv.includes('--skip-trust'));
  assert.ok(!argv.includes('-m'), 'unsupported default catalog ID must not be passed with -m');
  assert.ok(progress.some((p) => p.type === 'session' && /gemini-3\.8-flash/.test(p.detail || '')));
  assert.ok(progress.some((p) => p.type === 'tool' && p.id === 'tool-1' && p.name === 'read_file' && p.status === 'running' && /a\.js/.test(p.detail || '')));
  assert.ok(progress.some((p) => p.type === 'tool' && p.id === 'tool-1' && p.status === 'done' && /const a = 1/.test(p.detail || '')));
  assert.ok(progress.some((p) => p.type === 'session' && p.status === 'done'));

  // Supported catalog model is forwarded with -m.
  const second = bootHarnesses({ env: READY_ENV, chunks: ['{"type":"message","role":"assistant","text":"ok","content":"ok","delta":true}\n', '{"type":"result","status":"success"}\n'] });
  await second.h.runPrompt({ providerId: 'gemini-cli', model: 'gemini-3.1-flash-lite', messages: [{ role: 'user', content: 'hi' }] });
  const gArgv = second.calls[0].argv;
  assert.equal(gArgv[gArgv.indexOf('-m') + 1], 'gemini-3.1-flash-lite');
});

test('Gemini auth error result throws CLI_NOT_SIGNED_IN instead of returning fake text', async () => {
  const chunks = [
    '{"type":"result","status":"error","error":{"type":"auth","message":"Authentication failed"}}\n'
  ];
  const { h } = bootHarnesses({ env: READY_ENV, chunks, code: 0 });
  await assert.rejects(
    h.runPrompt({ providerId: 'gemini-cli', model: 'gemini-3.8-flash', messages: [{ role: 'user', content: 'hi' }] }),
    (err) => err.code === 'CLI_NOT_SIGNED_IN' && err.setupRequired === true
  );
});

test('Claude runPrompt reconciles partial stream events without duplicates and maps tools/results', async () => {
  const chunks = [
    '{"type":"system","subtype":"init","model":"claude-sonnet-4","session_id":"csess-9876"}\n',
    '{"type":"stream_event","event":{"type":"message_start","message":{"id":"msg_1","model":"claude-sonnet-4"}}}\n',
    '{"type":"stream_event","event":{"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}}\n',
    '{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"plan "}}}\n',
    '{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"steps"}}}\n',
    '{"type":"stream_event","event":{"type":"content_block_stop","index":0}}\n',
    '{"type":"stream_event","event":{"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}}\n',
    '{"type":"stream_event","event":{"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Hello "}}}\n',
    '{"type":"stream_event","event":{"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"world"}}}\n',
    '{"type":"stream_event","event":{"type":"content_block_stop","index":1}}\n',
    '{"type":"stream_event","event":{"type":"content_block_start","index":2,"content_block":{"type":"tool_use","id":"toolu_1","name":"Bash","input":{}}}}\n',
    '{"type":"stream_event","event":{"type":"content_block_delta","index":2,"delta":{"type":"input_json_delta","partial_json":"{\\"command\\":\\"ls\\"}"}}}\n',
    '{"type":"stream_event","event":{"type":"content_block_stop","index":2}}\n',
    '{"type":"assistant","message":{"id":"msg_1","model":"claude-sonnet-4","content":[{"type":"thinking","thinking":"plan steps"},{"type":"text","text":"Hello world"},{"type":"tool_use","id":"toolu_1","name":"Bash","input":{"command":"ls"}}]}}\n',
    '{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"toolu_1","content":"a.js\\nb.js","is_error":false}]}}\n',
    '{"type":"result","subtype":"success","is_error":false,"result":"Hello world"}\n'
  ];
  const { h, calls } = bootHarnesses({ env: READY_ENV, chunks });
  const deltas = [];
  const progress = [];
  const res = await h.runPrompt({
    providerId: 'claude-cli',
    model: 'sonnet',
    messages: [{ role: 'user', content: 'hi' }],
    onDelta: (piece, meta) => deltas.push({ piece, meta: meta || {} }),
    onProgress: (evt) => progress.push(evt)
  });
  assert.equal(res.text, 'Hello world');
  assert.equal(res.reasoning, 'plan steps');
  const text = deltas.filter((d) => !d.meta.reasoning).map((d) => d.piece).join('');
  assert.equal(text, 'Hello world');
  const reasoning = deltas.filter((d) => d.meta.reasoning).map((d) => d.piece).join('');
  assert.equal(reasoning, 'plan steps');
  const argv = calls[0].argv;
  assert.equal(argv[0], 'claude');
  assert.ok(argv.includes('--output-format') && argv.includes('stream-json'));
  assert.ok(argv.includes('--include-partial-messages'));
  assert.ok(argv.includes('--verbose'));
  assert.equal(argv[argv.indexOf('--model') + 1], 'sonnet');
  assert.ok(progress.some((p) => p.type === 'tool' && p.id === 'toolu_1' && p.name === 'Bash' && p.status === 'running' && /ls/.test(p.detail || '')));
  assert.ok(progress.some((p) => p.type === 'tool' && p.id === 'toolu_1' && p.status === 'done' && /a\.js/.test(p.detail || '')));

  const auth = bootHarnesses({
    env: READY_ENV,
    chunks: ['{"type":"result","subtype":"error","is_error":true,"result":"Not logged in · Please run /login"}\n'],
    code: 0
  });
  await assert.rejects(
    auth.h.runPrompt({ providerId: 'claude-cli', model: 'sonnet', messages: [{ role: 'user', content: 'hi' }] }),
    (err) => err.code === 'CLI_NOT_SIGNED_IN' && err.setupRequired === true
  );
});

test('Codex runPrompt streams JSONL items/tools and sends prompt over stdin', async () => {
  const chunks = [
    '{"type":"thread.started","thread_id":"thread-1234"}\n',
    '{"type":"turn.started"}\n',
    '{"type":"item.started","item":{"id":"cmd_1","type":"command_execution","command":"ls"}}\n',
    '{"type":"item.completed","item":{"id":"cmd_1","type":"command_execution","command":"ls","exit_code":0,"aggregated_output":"a.js"}}\n',
    '{"type":"item.completed","item":{"id":"r_1","type":"reasoning","text":"checking files"}}\n',
    '{"type":"item.completed","item":{"id":"m_1","type":"agent_message","text":"Done."}}\n',
    '{"type":"turn.completed"}\n'
  ];
  const { h, calls, getStdin } = bootHarnesses({ env: READY_ENV, chunks });
  const deltas = [];
  const progress = [];
  const res = await h.runPrompt({
    providerId: 'codex-cli',
    model: 'gpt-5-codex',
    messages: [{ role: 'user', content: 'list files' }],
    onDelta: (piece, meta) => deltas.push({ piece, meta: meta || {} }),
    onProgress: (evt) => progress.push(evt)
  });
  assert.equal(res.text, 'Done.');
  assert.equal(res.reasoning, 'checking files');
  assert.deepEqual(Array.from(calls[0].argv.slice(0, 5)), ['codex', 'exec', '--json', '--skip-git-repo-check', '--dangerously-bypass-approvals-and-sandbox']);
  assert.ok(calls[0].argv.includes('-'));
  assert.equal(calls[0].argv[calls[0].argv.indexOf('-m') + 1], 'gpt-5-codex');
  assert.match(getStdin(), /list files/);
  assert.ok(deltas.some((d) => d.meta.reasoning && d.piece === 'checking files'));
  assert.ok(deltas.some((d) => !d.meta.reasoning && d.piece === 'Done.'));
  assert.ok(progress.some((p) => p.type === 'tool' && p.name === 'command' && p.status === 'done' && /a\.js/.test(p.detail || '')));

  const auth = bootHarnesses({
    env: READY_ENV,
    chunks: ['Error: Not logged in. Run `codex login` or set CODEX_API_KEY.\n'],
    code: 1
  });
  await assert.rejects(
    auth.h.runPrompt({ providerId: 'codex-cli', model: 'gpt-5-codex', messages: [{ role: 'user', content: 'hi' }] }),
    (err) => err.code === 'CLI_NOT_SIGNED_IN' && err.setupRequired === true
  );
});

test('OpenCode runPrompt uses the verified free model with no login and parses reasoning/text/tool events', async () => {
  const chunks = [
    '{"type":"step_start","part":{"sessionID":"ses_abc123","model":"opencode/deepseek-v4.1-flash-free"}}\n',
    '{"type":"reasoning","part":{"text":"considering the task"}}\n',
    '{"type":"text","part":{"text":"Final "}}\n',
    '{"type":"text","part":{"text":"answer"}}\n',
    '{"type":"tool_use","part":{"tool":"bash","callID":"call_1","state":{"status":"running","input":{"command":"pwd"}}}}\n',
    '{"type":"tool_use","part":{"tool":"bash","callID":"call_1","state":{"status":"completed","input":{"command":"pwd"},"output":"/root"}}}\n',
    '{"type":"step_finish","part":{}}\n'
  ];
  const { h, calls } = bootHarnesses({ env: READY_ENV, chunks });
  const deltas = [];
  const progress = [];
  const res = await h.runPrompt({
    providerId: 'opencode-cli',
    model: 'default',
    messages: [{ role: 'user', content: 'hi' }],
    onDelta: (piece, meta) => deltas.push({ piece, meta: meta || {} }),
    onProgress: (evt) => progress.push(evt)
  });
  assert.equal(res.text, 'Final answer');
  assert.equal(res.reasoning, 'considering the task');
  assert.equal(res.model, 'opencode/deepseek-v4.1-flash-free');
  assert.deepEqual(Array.from(calls[0].argv.slice(0, 8)), ['opencode', 'run', '--format', 'json', '--thinking', '--auto', '-m', 'opencode/deepseek-v4.1-flash-free']);
  assert.ok(progress.some((p) => p.type === 'tool' && p.id === 'call_1' && p.name === 'bash' && p.status === 'running' && /pwd/.test(p.detail || '')));
  assert.ok(progress.some((p) => p.type === 'tool' && p.id === 'call_1' && p.status === 'done' && /\/root/.test(p.detail || '')));
});

test('Agy runPrompt defensively parses result/tool stream JSON and plain fallback answers', async () => {
  const chunks = [
    '{"event":"init","conversation_id":"conv-abcdef12","model":"gemini-3.8-flash"}\n',
    '{"event":"tool_call","id":"agy-t1","tool_name":"run_command","arguments":{"command":"echo hi"}}\n',
    '{"event":"tool_result","id":"agy-t1","tool_name":"run_command","status":"completed","output":"hi"}\n',
    '{"event":"result","result":{"status":"success","conversation_id":"conv-abcdef12","response":"Agy answer"}}\n'
  ];
  const { h, calls } = bootHarnesses({ env: READY_ENV, chunks });
  const deltas = [];
  const progress = [];
  const res = await h.runPrompt({
    providerId: 'agy-cli',
    model: 'default',
    messages: [{ role: 'user', content: 'hi' }],
    onDelta: (piece, meta) => deltas.push({ piece, meta: meta || {} }),
    onProgress: (evt) => progress.push(evt)
  });
  assert.equal(res.text, 'Agy answer');
  assert.deepEqual(deltas.filter((d) => !d.meta.reasoning).map((d) => d.piece), ['Agy answer']);
  const argv = calls[0].argv;
  assert.equal(argv[0], 'agy');
  assert.ok(argv.includes('--output-format') && argv.includes('stream-json'));
  assert.ok(argv.includes('--dangerously-skip-permissions'));
  assert.ok(!argv.includes('--model'));
  assert.ok(progress.some((p) => p.type === 'tool' && p.id === 'agy-t1' && p.status === 'done' && /hi/.test(p.detail || '')));

  const plain = bootHarnesses({ env: READY_ENV, chunks: ['Plain answer from CLI\n'], code: 0 });
  const plainDeltas = [];
  const plainRes = await plain.h.runPrompt({
    providerId: 'agy-cli',
    model: 'default',
    messages: [{ role: 'user', content: 'hi' }],
    onDelta: (piece) => plainDeltas.push(piece)
  });
  assert.equal(plainRes.text, 'Plain answer from CLI');
  assert.deepEqual(plainDeltas, ['Plain answer from CLI']);
});

test('runPrompt refuses unsigned-out or missing CLIs before spawning', async () => {
  const missing = bootHarnesses({ env: { geminiCli: false, geminiAuthed: false } });
  await assert.rejects(
    missing.h.runPrompt({ providerId: 'gemini-cli', model: 'default', messages: [] }),
    (err) => err.code === 'CLI_NOT_INSTALLED' && err.setupRequired === true
  );
  assert.equal(missing.calls.length, 0);

  const out = bootHarnesses({ env: { ...READY_ENV, claudeAuthed: false } });
  await assert.rejects(
    out.h.runPrompt({ providerId: 'claude-cli', model: 'default', messages: [] }),
    (err) => err.code === 'CLI_NOT_SIGNED_IN' && err.setupRequired === true
  );
  assert.equal(out.calls.length, 0);

  const spawnErr = bootHarnesses({ env: READY_ENV, chunks: [], code: 1 });
  spawnErr.h.runPrompt = spawnErr.h.runPrompt.bind(null);
  const bad = bootHarnesses({ env: READY_ENV, chunks: ["/usr/bin/env: 'gemini': No such file or directory\n"], code: 127 });
  await assert.rejects(
    bad.h.runPrompt({ providerId: 'gemini-cli', model: 'default', messages: [] }),
    (err) => err.code === 'CLI_NOT_INSTALLED' && err.setupRequired === true
  );
});

test('providers streamComplete streams live harness deltas/progress, skips bridge when progress requested, and never fakes success', async () => {
  const store = new Map();
  const context = {
    console, TextEncoder, TextDecoder, JSON, Promise, Date, Math, Object, Array, String, Number, Boolean, RegExp, Map, Set, Error, TypeError,
    performance,
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    fetch: async () => { throw new Error('no fetch'); }
  };
  context.window = context;
  context.PDLVault = { redactSecrets: (s) => s, httpFetch: async () => { throw new Error('no fetch'); }, getSecret: async () => '', hasSecret: async () => false, logAudit: () => {} };
  vm.createContext(context);
  vm.runInContext(read('web/providers.js'), context, { filename: 'web/providers.js' });
  const PDL = context.PDLProviders;
  PDL.saveConfig('claude-cli', { connected: true });

  let bridgeCalled = false;
  context.PDLCliBridge = {
    canUse: () => true,
    sendPrompt: async ({ onDelta }) => {
      bridgeCalled = true;
      onDelta?.('from bridge', {});
      return { text: 'from bridge', toolCalls: [], providerId: 'claude-cli', model: 'sonnet' };
    }
  };
  let runArgs = null;
  context.QLHarnesses = {
    runPrompt: async (args) => {
      runArgs = args;
      args.onProgress?.({ type: 'session', status: 'running', detail: 'starting · sonnet' });
      args.onDelta?.('live ', {});
      args.onProgress?.({ type: 'tool', id: 't1', name: 'Bash', status: 'running', detail: 'ls' });
      args.onDelta?.('answer', {});
      args.onProgress?.({ type: 'tool', id: 't1', name: 'Bash', status: 'done', detail: 'a.js' });
      return { text: 'live answer', reasoning: '', toolCalls: [], providerId: 'claude-cli', model: 'sonnet' };
    }
  };
  const deltas = [];
  const progress = [];
  const res = await PDL.streamComplete({
    providerId: 'claude-cli',
    model: 'sonnet',
    messages: [{ role: 'user', content: 'hi' }],
    onDelta: (d, m) => deltas.push(d),
    onProgress: (e) => progress.push(e),
    skipFallback: true
  });
  assert.equal(bridgeCalled, false, 'native bridge is skipped when progress streaming is requested');
  assert.ok(runArgs && typeof runArgs.onProgress === 'function');
  assert.equal(res.text, 'live answer');
  assert.deepEqual(deltas, ['live ', 'answer']);
  assert.ok(progress.some((p) => p.type === 'tool' && p.id === 't1' && p.status === 'done'));

  // A provider dying after live deltas cannot be silently swapped: partial output stays and error surfaces.
  context.QLHarnesses.runPrompt = async (args) => {
    args.onProgress?.({ type: 'session', status: 'running', detail: 'starting' });
    args.onDelta?.('partial', {});
    throw new Error('cli crashed mid-stream');
  };
  const partialDeltas = [];
  await assert.rejects(
    PDL.streamComplete({
      providerId: 'claude-cli',
      model: 'sonnet',
      messages: [{ role: 'user', content: 'hi' }],
      onDelta: (d) => partialDeltas.push(d),
      onProgress: () => {},
      skipFallback: true
    }),
    /cli crashed mid-stream/
  );
  assert.deepEqual(partialDeltas, ['partial']);

  // Without onProgress, the bridge path remains available.
  context.QLHarnesses.runPrompt = async () => { throw new Error('harness should not run when bridge is usable without progress'); };
  const bridgeDeltas = [];
  const bridgeRes = await PDL.streamComplete({
    providerId: 'claude-cli',
    model: 'sonnet',
    messages: [{ role: 'user', content: 'hi' }],
    onDelta: (d) => bridgeDeltas.push(d),
    skipFallback: true
  });
  assert.equal(bridgeCalled, true);
  assert.equal(bridgeRes.text, 'from bridge');
  assert.deepEqual(bridgeDeltas, ['from bridge']);
});

test('static wiring: auth log separation, verified updates/uninstall, Java token checks, refresh and chat progress', () => {
  const harnesses = read('web/harnesses.js');
  assert.doesNotMatch(harnesses, /qlAuthAiStudioBtn|Quick AI Studio Key/);
  assert.match(harnesses, /phase === 'auth' \? handleAuthChunk : handleInstallChunk/);
  const installHandler = harnesses.slice(
    harnesses.indexOf('const handleInstallChunk'),
    harnesses.indexOf('const showCodeBox')
  );
  assert.ok(installHandler.length > 40);
  assert.doesNotMatch(installHandler, /extractUrl|extractDeviceCode|openExternalUrl/);
  assert.match(harnesses, /async function updateHarnessCli[\s\S]*?installHarnessCore\(meta, \{[\s\S]*?update: true/);
  assert.match(harnesses, /afterVer = result\?\.version \|\| await readCliVersion\(meta\)/);
  assert.match(harnesses, /CLI still responds after uninstall/);
  assert.match(harnesses, /const markReady = async \(\) => \{[\s\S]*?const authed = meta\.noAuth \? installed : \(installed && !!env\[meta\.authFlag\]\)/);
  assert.match(harnesses, /saveChatModel\?\.\(meta\.id, model\)/);
  assert.match(harnesses, /const OPENCODE_FREE_MODEL = 'opencode\/deepseek-v4\.1-flash-free'/);
  assert.match(harnesses, /writeStdin\(`\$\{code\}\\n`\)/);
  assert.doesNotMatch(harnesses, /closeStdin\?\.\(\)/);

  const providers = read('web/providers.js');
  assert.match(providers, /id: 'opencode\/deepseek-v4\.1-flash-free'/);
  assert.match(providers, /const canUseBridge = !onProgress &&/);
  assert.match(providers, /err\.pdlPartialLive = liveEmitted/);

  const chat = read('web/chat.js');
  assert.match(chat, /const handleCliProgress = \(evt\) =>/);
  assert.match(chat, /onProgress: handleCliProgress/);
  assert.match(chat, /label: `Tool: \$\{name\}`/);
  assert.match(chat, /markProcessRunning\(assistant, 'cli_session'/);

  const terminal = read('web/terminal.js');
  assert.ok((terminal.match(/refreshNativeStatus\(\);/g) || []).length >= 8);
  const streamFn = terminal.slice(terminal.indexOf('function runNativeStreamArgv'), terminal.indexOf('function runArgvChecked'));
  const checkedFn = terminal.slice(terminal.indexOf('function runArgvChecked'), terminal.indexOf('function runNativeCommand'));
  assert.match(streamFn, /refreshNativeStatus\(\);\s*if \(!runtime\.native\.installed\)/);
  assert.match(checkedFn, /refreshNativeStatus\(\);\s*if \(!runtime\.native\.installed\)/);

  const java = read('android/app/src/main/java/com/pocketdevlab/app/linux/LinuxManager.java');
  assert.match(java, /json\.put\("geminiAuthed", hasGeminiAuth\(rootfs\)\)/);
  assert.match(java, /json\.put\("codexAuthed", hasCodexAuth\(rootfs\)\)/);
  assert.match(java, /json\.put\("claudeAuthed", hasClaudeAuth\(rootfs\)\)/);
  assert.match(java, /json\.put\("agyAuthed", hasAgyAuth\(rootfs\)\)/);
  assert.match(java, /root\/\.gemini\/antigravity-cli\/antigravity-oauth-token/);
  assert.match(java, /hasAnyJsonToken\(creds, "access_token", "refresh_token"\)/);
  assert.match(java, /claudeAiOauth/);
  assert.match(java, /isUsableToken/);
  assert.match(java, /json\.put\("node", hasAnyFile\(rootfs, "root\/\.local\/bin\/node"/);
});
