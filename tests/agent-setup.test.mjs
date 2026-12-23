import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');

function text(relative) {
  return fs.readFileSync(path.join(root, relative), 'utf8');
}

function loadHarnesses() {
  const context = { console, setTimeout, clearTimeout };
  context.window = context;
  context.addEventListener = () => {};
  context.dispatchEvent = () => {};
  context.document = { addEventListener: () => {}, hidden: false };
  vm.createContext(context);
  vm.runInContext(text('web/harnesses.js'), context, { filename: 'harnesses.js' });
  return context.QLHarnesses;
}

function loadCliBridge() {
  const context = { console, setTimeout, clearTimeout };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(text('web/cli-bridge.js'), context, { filename: 'cli-bridge.js' });
  return context.PDLCliBridge;
}

test('harness state machine: Not installed / Signed out / Ready', () => {
  const h = loadHarnesses();
  const meta = { id: 'claude-cli', envFlag: 'claudeCli', authFlag: 'claudeAuthed' };

  assert.equal(h.harnessState(meta, {}), 'not-installed');
  assert.equal(h.harnessState(meta, { claudeCli: true }), 'signed-out');
  assert.equal(h.harnessState(meta, { claudeCli: true, claudeAuthed: true }), 'ready');
  assert.equal(h.HARNESS_STATE_LABEL['not-installed'], 'Not installed');
  assert.equal(h.HARNESS_STATE_LABEL['signed-out'], 'Signed out');
  assert.equal(h.HARNESS_STATE_LABEL.ready, 'Ready');

  // Antigravity is listed alongside the other CLIs.
  const agy = h.HARNESS_META.find((m) => m.id === 'agy-cli');
  assert.ok(agy, 'agy-cli must be in HARNESS_META');
  assert.equal(agy.installUrl, 'https://antigravity.google/cli/install.sh');
  assert.equal(agy.codeLogin, true);
  assert.ok(h.getHarnessStates().some((r) => r.id === 'agy-cli'));
});

test('cli-bridge client never surfaces raw /usr/bin/env spawn errors', () => {
  const bridge = loadCliBridge();
  const raw = "/usr/bin/env: 'claude': No such file or directory";
  const friendly = bridge.sanitizeCliError(raw);
  assert.ok(!/usr\/bin\/env/.test(friendly), friendly);
  assert.match(friendly, /not installed/i);
  assert.match(friendly, /AI Logins/i);

  // Unrelated errors pass through untouched.
  assert.equal(bridge.sanitizeCliError('Network timeout'), 'Network timeout');
  assert.equal(typeof bridge.getState, 'function');
});

test('setup flows are wired into harnesses, settings, chat, providers and Java env status', () => {
  const harnesses = text('web/harnesses.js');
  assert.match(harnesses, /installUrl: 'https:\/\/antigravity\.google\/cli\/install\.sh'/);
  assert.match(harnesses, /id: 'agy-cli'/);
  assert.match(harnesses, /\[bin, 'login'\]/);
  assert.match(harnesses, /qlAuthCodeBtn/);
  assert.match(harnesses, /qlAuthCodeInput/);
  assert.match(harnesses, /function setupRequiredError/);
  assert.match(harnesses, /CLI_NOT_INSTALLED/);
  assert.match(harnesses, /getHarnessStates/);
  assert.match(harnesses, /runtime\.activeAuthId = meta\.id/);
  assert.match(harnesses, /meta\.installUrl/);
  assert.match(harnesses, /curl', '-fsSL', '-o', scriptPath, meta\.installUrl/);
  assert.match(harnesses, /isRawSpawnError/);

  const settings = text('web/settings.js');
  assert.match(settings, /function sectionAgentClis\(\)/);
  assert.match(settings, /id: 'agent-clis', title: 'Agent CLIs'/);
  assert.match(settings, /QLHarnesses\?\.getHarnessStates/);
  assert.match(settings, /Not installed/);

  const chat = text('web/chat.js');
  assert.match(chat, /data-setup-cli=/);
  assert.match(chat, /error\?\.setupRequired/);
  assert.match(chat, /sanitizeCliError/);

  const client = text('web/cli-bridge.js');
  assert.match(client, /function friendlySetupError/);
  assert.match(client, /setupRequired = true/);
  assert.match(client, /code = 'CLI_NOT_INSTALLED'/);
  assert.match(client, /async function getState/);

  const providers = text('web/providers.js');
  assert.match(providers, /isConfigured: \(providerId\) => !!loadConfigs\(\)\[providerId\]\?\.connected/);
  assert.match(providers, /CLI_NOT_INSTALLED/);
  assert.match(providers, /setupRequired/);

  const linux = text('android/app/src/main/java/com/pocketdevlab/app/linux/LinuxManager.java');
  assert.match(linux, /json\.put\("agyCli"/);
});
