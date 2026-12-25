import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CliBridge, normalizeCliLine, detectSignedIn, resolveAuthPaths } from '../server/cli-bridge.mjs';
import { getAdapter } from '../server/cli-adapter.mjs';

function makeFakeCliScript(dir, name, body) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, `#!${process.execPath}\n${body}`, { mode: 0o755 });
  return file;
}

test('CliBridge discovery requires confirmation before first use and strips secrets from child env', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-bridge-disc-'));
  const fakeCli = makeFakeCliScript(tmpDir, 'fake-cli.mjs', `
    import readline from 'node:readline';
    if (process.argv.includes('--version')) {
      console.log('fake-cli 9.9.9');
      process.exit(0);
    }
    const rl = readline.createInterface({ input: process.stdin });
    rl.on('line', (line) => {
      const msg = JSON.parse(line);
      if (msg.type === 'prompt') {
        const leaked = Boolean(process.env.OPENAI_API_KEY || process.env.PDL_TERM_TOKEN);
        process.stdout.write(JSON.stringify({ id: msg.id, event: 'done', text: 'leaked=' + leaked + ' pid=' + process.pid }) + '\\n');
      } else if (msg.type === 'shutdown') {
        process.exit(0);
      }
    });
  `);

  process.env.OPENAI_API_KEY = 'sk-test-secret-should-not-leak';
  process.env.PDL_TERM_TOKEN = 'term-secret-should-not-leak';

  const bridge = new CliBridge({ workspaceRoot: tmpDir });
  try {
    const info = await bridge.discover('claude-cli', { overridePath: fakeCli });
    assert.equal(info.path, fs.realpathSync(fakeCli));
    assert.equal(info.version, 'fake-cli 9.9.9');

    await assert.rejects(
      () => bridge.sendPrompt({ cliId: 'claude-cli', prompt: 'hi', modeOverride: 'direct-adapter' }),
      (err) => err.code === 'CONFIRMATION_REQUIRED'
    );

    bridge.confirmBinary('claude-cli', info.path, info.version);
    const r1 = await bridge.sendPrompt({ cliId: 'claude-cli', prompt: 'first', modeOverride: 'direct-adapter' });
    const r2 = await bridge.sendPrompt({ cliId: 'claude-cli', prompt: 'second', modeOverride: 'direct-adapter' });
    assert.match(r1.text, /^leaked=false pid=(\d+)$/);
    assert.equal(r1.text, r2.text, 'reuses single long-lived process across requests');
  } finally {
    await bridge.shutdown();
    delete process.env.OPENAI_API_KEY;
    delete process.env.PDL_TERM_TOKEN;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('CliBridge handles streaming deltas, tool approval gate, malformed lines, timeout, crash, and shutdown', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-bridge-full-'));
  const fakeCli = makeFakeCliScript(tmpDir, 'fake-agent.mjs', `
    import readline from 'node:readline';
    if (process.argv.includes('--version')) { console.log('1.0.0'); process.exit(0); }
    const rl = readline.createInterface({ input: process.stdin });
    const pending = new Map();
    rl.on('line', (line) => {
      const msg = JSON.parse(line);
      if (msg.type === 'tool.decision') {
        const entry = pending.get(msg.callId);
        if (entry) {
          pending.delete(msg.callId);
          process.stdout.write(JSON.stringify({ id: msg.id, event: 'tool.result', callId: msg.callId, ok: msg.approved, output: msg.approved ? 'applied' : 'denied' }) + '\\n');
          process.stdout.write(JSON.stringify({ id: msg.id, event: 'done', text: msg.approved ? 'approved-done' : 'denied-done' }) + '\\n');
        }
        return;
      }
      if (msg.type === 'cancel') return;
      if (msg.type === 'shutdown') process.exit(0);
      if (msg.type !== 'prompt') return;

      if (msg.prompt === 'roundtrip') {
        process.stdout.write(JSON.stringify({ id: msg.id, event: 'message.delta', delta: 'Hello ' }) + '\\n');
        process.stdout.write(JSON.stringify({ id: msg.id, event: 'message.delta', delta: 'World' }) + '\\n');
        process.stdout.write(JSON.stringify({ id: msg.id, event: 'done', text: 'Hello World' }) + '\\n');
      } else if (msg.prompt === 'needs-approval') {
        const callId = 'call_1';
        pending.set(callId, msg.id);
        process.stdout.write(JSON.stringify({ id: msg.id, event: 'tool.call', callId, tool: 'write_file', args: { path: 'a.txt' } }) + '\\n');
      } else if (msg.prompt === 'malformed') {
        process.stdout.write('{not valid json\\n');
        process.stdout.write(JSON.stringify({ id: msg.id, event: 'done', text: 'recovered' }) + '\\n');
      } else if (msg.prompt === 'hang') {
        // never responds -> timeout test
      } else if (msg.prompt === 'crash') {
        process.stderr.write('fatal boom\\n');
        process.exit(42);
      }
    });
  `);

  const bridge = new CliBridge({ workspaceRoot: tmpDir });
  try {
    const info = await bridge.discover('codex-cli', { overridePath: fakeCli });
    bridge.confirmBinary('codex-cli', info.path, info.version);

    // 1. Round-trip with streaming deltas
    const deltas = [];
    const rt = await bridge.sendPrompt({
      cliId: 'codex-cli',
      prompt: 'roundtrip',
      modeOverride: 'direct-adapter',
      onEvent: (ev) => { if (ev.event === 'message.delta') deltas.push(ev.delta); }
    });
    assert.deepEqual(deltas, ['Hello ', 'World']);
    assert.equal(rt.text, 'Hello World');

    // 2. Approval gate (approved and denied)
    const approvedRes = await bridge.sendPrompt({
      cliId: 'codex-cli',
      prompt: 'needs-approval',
      modeOverride: 'direct-adapter',
      onApproval: async (ev) => ev.tool === 'write_file'
    });
    assert.equal(approvedRes.text, 'approved-done');

    const deniedRes = await bridge.sendPrompt({
      cliId: 'codex-cli',
      prompt: 'needs-approval',
      modeOverride: 'direct-adapter',
      onApproval: async () => false
    });
    assert.equal(deniedRes.text, 'denied-done');

    // 3. Malformed line triggers error event but does not crash bridge
    const events = [];
    const malRes = await bridge.sendPrompt({
      cliId: 'codex-cli',
      prompt: 'malformed',
      modeOverride: 'direct-adapter',
      onEvent: (ev) => events.push(ev)
    });
    assert.ok(events.some((e) => e.event === 'error' && e.code === 'MALFORMED_LINE'));
    assert.equal(malRes.text, 'recovered');

    // 4. Timeout via AbortController
    await assert.rejects(
      () => bridge.sendPrompt({
        cliId: 'codex-cli',
        prompt: 'hang',
        modeOverride: 'direct-adapter',
        timeoutMs: 150
      }),
      (err) => err.name === 'AbortError' && err.code === 'TIMEOUT'
    );

    // 5. Unexpected crash rejects active request and cleans up session
    await assert.rejects(
      () => bridge.sendPrompt({
        cliId: 'codex-cli',
        prompt: 'crash',
        modeOverride: 'direct-adapter'
      }),
      (err) => err.code === 'PROCESS_CRASH' && err.message.includes('fatal boom')
    );
    assert.equal(bridge.sessions.has('codex-cli'), false);

    // 6. Respawns cleanly after crash and shuts down cleanly
    const afterCrash = await bridge.sendPrompt({
      cliId: 'codex-cli',
      prompt: 'roundtrip',
      modeOverride: 'direct-adapter'
    });
    assert.equal(afterCrash.text, 'Hello World');
    await bridge.shutdown();
    assert.equal(bridge.sessions.size, 0);
  } finally {
    await bridge.shutdown();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('normalizeCliLine maps Claude stream-json events into strict bridge schema', () => {
  const d = normalizeCliLine({
    type: 'stream_event',
    event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'abc' } }
  }, 'r1');
  assert.deepEqual(d, [{ id: 'r1', event: 'message.delta', delta: 'abc', reasoning: false }]);

  const tool = normalizeCliLine({
    type: 'assistant',
    message: { content: [{ type: 'tool_use', id: 'tu_1', name: 'Bash', input: { command: 'ls' } }] }
  }, 'r1');
  assert.equal(tool[0].event, 'tool.call');
  assert.equal(tool[0].requiresApproval, true);

  const done = normalizeCliLine({ type: 'result', result: 'ok', is_error: false }, 'r1');
  assert.equal(done[0].event, 'done');
  assert.equal(done[0].text, 'ok');
});

test('CliBridge.state reports installed/signedIn without throwing for a missing CLI', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-bridge-state-'));
  const fakeCli = makeFakeCliScript(tmpDir, 'fake-cli.mjs', `
    if (process.argv.includes('--version')) { console.log('fake-cli 9.9.9'); process.exit(0); }
    process.exit(0);
  `);
  const home = path.join(tmpDir, 'home');
  fs.mkdirSync(path.join(home, '.codex'), { recursive: true });
  const bridge = new CliBridge({ workspaceRoot: tmpDir, home });
  try {
    // Missing CLI: state object, never a thrown BINARY_NOT_FOUND.
    const missing = await bridge.state('claude-cli', { overridePath: path.join(tmpDir, 'does-not-exist') });
    assert.deepEqual(missing, {
      cliId: 'claude-cli',
      id: 'claude-cli',
      name: 'Claude Code',
      installed: false,
      signedIn: false,
      version: '',
      path: ''
    });

    // Installed but signed out (no auth file yet).
    const installed = await bridge.state('codex-cli', { overridePath: fakeCli });
    assert.equal(installed.installed, true);
    assert.equal(installed.version, 'fake-cli 9.9.9');
    assert.equal(installed.path, fs.realpathSync(fakeCli));
    assert.equal(installed.signedIn, false);

    // Auth file appears -> signedIn flips to true.
    fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{"token":"t"}');
    const signedIn = await bridge.state('codex-cli', { overridePath: fakeCli });
    assert.equal(signedIn.installed, true);
    assert.equal(signedIn.signedIn, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('detectSignedIn checks adapter auth files relative to HOME', () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-auth-home-'));
  try {
    const adapter = getAdapter('claude-cli');
    assert.deepEqual(resolveAuthPaths(adapter, tmpHome), [
      path.join(tmpHome, '.claude/.credentials.json'),
      path.join(tmpHome, '.claude.json')
    ]);
    assert.equal(detectSignedIn(adapter, tmpHome), false);
    fs.mkdirSync(path.join(tmpHome, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(tmpHome, '.claude/.credentials.json'), '{}');
    assert.equal(detectSignedIn(adapter, tmpHome), true);
    // No HOME -> cannot detect, never throws.
    assert.equal(detectSignedIn(adapter, ''), false);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('codex per-prompt spawn passes prompt as arg, closes stdin, sets cwd and --skip-git-repo-check', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ql-codex-spawn-'));
  const report = path.join(tmpDir, 'report.json');
  const fakeCodex = makeFakeCliScript(tmpDir, 'fake-codex.mjs', `
    import fs from 'node:fs';
    if (process.argv.includes('--version')) { console.log('codex 0.0.0-fake'); process.exit(0); }
    const args = process.argv.slice(2);
    const reportPath = ${JSON.stringify(report)};
    let stdinClosed = false;
    let stdinData = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => { stdinData += c; });
    process.stdin.on('end', () => {
      stdinClosed = true;
      fs.writeFileSync(reportPath, JSON.stringify({ args, cwd: process.cwd(), stdinClosed, stdinData }));
      process.stdout.write(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'ok' } }) + '\\n');
      process.exit(0);
    });
    setTimeout(() => {
      if (!stdinClosed) {
        try { fs.writeFileSync(reportPath, JSON.stringify({ args, cwd: process.cwd(), stdinClosed: false, stdinData })); } catch {}
        console.error('stdin was not closed');
        process.exit(2);
      }
    }, 800);
  `);

  const bridge = new CliBridge({ workspaceRoot: tmpDir });
  try {
    const info = await bridge.discover('codex-cli', { overridePath: fakeCodex });
    bridge.confirmBinary('codex-cli', info.path, info.version);
    const res = await bridge.sendPrompt({
      cliId: 'codex-cli',
      prompt: 'hello world',
      model: 'gpt-5',
      timeoutMs: 5000
    });
    assert.equal(res.text, 'ok');
    const payload = JSON.parse(fs.readFileSync(report, 'utf8'));
    assert.equal(payload.stdinClosed, true, 'stdin must be closed so codex does not wait for additional input');
    assert.equal(payload.cwd, fs.realpathSync(tmpDir));
    assert.deepEqual(payload.args, [
      'exec', '--json', '--skip-git-repo-check',
      '-C', fs.realpathSync(tmpDir),
      '-m', 'gpt-5',
      'hello world'
    ]);
    assert.equal(payload.stdinData, '');
  } finally {
    await bridge.shutdown();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('buildSpawnSpec codex uses arg prompt, skip-git-repo-check, and -C cwd', async () => {
  const { buildSpawnSpec } = await import('../server/cli-adapter.mjs');
  const spec = buildSpawnSpec('codex-cli', {
    binPath: '/usr/bin/codex',
    model: 'gpt-5',
    prompt: 'line1\nline2',
    cwd: '/workspace/project'
  });
  assert.equal(spec.bin, '/usr/bin/codex');
  assert.equal(spec.stdinText, null);
  assert.equal(spec.longLived, false);
  assert.deepEqual(spec.args, [
    'exec', '--json', '--skip-git-repo-check',
    '-C', '/workspace/project',
    '-m', 'gpt-5',
    'line1\nline2'
  ]);
});
