import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  ADAPTERS,
  SUPPORTED_KINDS,
  resolveAdapterKind,
  buildSpawnSpec,
  formatPromptInput
} from '../server/cli-adapter.mjs';

const root = path.resolve(import.meta.dirname, '..');

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

test('CLI adapters cover claude/codex/opencode/gemini with safe argv and verification labels', () => {
  assert.deepEqual([...SUPPORTED_KINDS].sort(), ['claude', 'codex', 'gemini', 'opencode']);
  for (const kind of SUPPORTED_KINDS) {
    assert.match(ADAPTERS[kind].verified, /^(verified against CLI --help|unverified)/);
    assert.ok(ADAPTERS[kind].cliId.endsWith('-cli'));
  }
  assert.equal(resolveAdapterKind('claude-cli'), 'claude');
  assert.equal(resolveAdapterKind('codex-cli'), 'codex');
  assert.equal(resolveAdapterKind('opencode-cli'), 'opencode');
  assert.equal(resolveAdapterKind('gemini-cli'), 'gemini');
  assert.equal(resolveAdapterKind('agy'), null);
  assert.equal(resolveAdapterKind('dsh'), null);

  const claude = buildSpawnSpec('claude-cli', { binPath: '/bin/claude' });
  assert.equal(claude.bin, '/bin/claude');
  assert.ok(claude.args.includes('--print'));
  assert.ok(claude.args.includes('--input-format=stream-json'));
  assert.ok(claude.args.includes('--output-format=stream-json'));
  assert.ok(claude.args.includes('--verbose'));
  assert.equal(claude.longLived, true);
  assert.equal(claude.protocol, 'claude-stream-json');

  const codex = buildSpawnSpec('codex-cli', { binPath: '/bin/codex', prompt: 'hi' });
  assert.deepEqual(codex.args.slice(0, 2), ['exec', '--json']);
  assert.equal(codex.longLived, false);

  const opencode = buildSpawnSpec('opencode-cli', { binPath: '/bin/opencode', prompt: 'hi' });
  assert.deepEqual(opencode.args.slice(0, 4), ['run', '--format', 'json', 'hi']);

  const gemini = buildSpawnSpec('gemini-cli', { binPath: '/bin/gemini', prompt: 'hi' });
  assert.deepEqual(gemini.args, ['-p', 'hi']);
  assert.equal(ADAPTERS.gemini.verified, 'unverified');

  // Model ids remain single safe argv entries and injection is rejected.
  assert.throws(() => buildSpawnSpec('codex-cli', { binPath: '/bin/codex', model: 'x;rm -rf /', prompt: 'hi' }));
  const promptLine = formatPromptInput('claude-cli', { id: 'r1', prompt: 'hello' });
  assert.equal(promptLine.type, 'user');
  assert.equal(promptLine.session_id, 'r1');
});

test('web app wires cli-bridge.js, native events, and safe harness fallback', () => {
  const html = read('web/index.html');
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)].map((m) => m[1]);
  assert.ok(scripts.includes('./cli-bridge.js'), 'index.html must load ./cli-bridge.js');
  assert.ok(scripts.indexOf('./cli-bridge.js') < scripts.indexOf('./app.js'), 'cli-bridge.js loads before app.js');

  const sw = read('web/sw.js');
  assert.match(sw, /const ASSETS = \[[\s\S]*?'\.\/cli-bridge\.js'[\s\S]*?\];/);

  const terminal = read('web/terminal.js');
  assert.match(terminal, /event === 'cli-line' \|\| event === 'cli-exit'/);
  assert.match(terminal, /CustomEvent\('ql:cli-event'/);

  const providers = read('web/providers.js');
  assert.match(providers, /runHarnessWithFallback/);
  assert.match(providers, /window\.QLHarnesses\.runPrompt/);
  assert.match(providers, /PDLCliBridge/);
  assert.match(providers, /confirmation cancelled/i);

  const client = read('web/cli-bridge.js');
  for (const method of ['linuxDiscoverCli', 'linuxConfirmAndStartCli', 'linuxSendCliLine', 'linuxStopCli']) {
    assert.ok(client.includes(method), `web/cli-bridge.js calls ${method}`);
  }
  assert.equal((client.match(/'claude-cli'|'codex-cli'|'opencode-cli'|'gemini-cli'/g) || []).length >= 4, true);
});

test('Android MainActivity NativeBridge delegates CLI methods to CliBridge.java, which runs in PRoot', () => {
  const activity = read('android/app/src/main/java/com/pocketdevlab/app/MainActivity.java');
  for (const method of ['linuxDiscoverCli', 'linuxConfirmAndStartCli', 'linuxSendCliLine', 'linuxStopCli']) {
    assert.match(
      activity,
      new RegExp(`@JavascriptInterface\\s+public\\s+(?:String|boolean|void)\\s+${method}\\s*\\(`),
      `NativeBridge must expose ${method}`
    );
  }
  assert.match(activity, /new CliBridge\(this, linuxManager,/);
  assert.match(activity, /import com\.pocketdevlab\.app\.linux\.CliBridge;/);

  const bridge = read('android/app/src/main/java/com/pocketdevlab/app/linux/CliBridge.java');
  assert.match(bridge, /class CliBridge/);
  assert.match(bridge, /prootPrefix/);
  assert.match(bridge, /--input-format=stream-json/);
  assert.match(bridge, /--output-format=stream-json/);
  assert.match(bridge, /AlertDialog\.Builder\(activity\)/);
  assert.match(bridge, /Binary path: /);
  assert.match(bridge, /Version: /);
  assert.match(bridge, /\\"type\\":\\"shutdown\\"/);
  assert.match(bridge, /sink\.emit\("cli-line"/);
  assert.match(bridge, /sink\.emit\("cli-exit"/);
  // Real PRoot/Android runtime execution of CliBridge is unverified; CI only
  // compiles the Java sources and runs these static wiring checks.
});
