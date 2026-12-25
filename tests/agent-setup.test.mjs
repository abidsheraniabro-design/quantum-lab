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

function loadAgents() {
  const store = new Map();
  const context = {
    console,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k)
    }
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(text('web/agents.js'), context, { filename: 'agents.js' });
  return context.PDLAgents;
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

test('agents leader mode parses a JSON plan and exposes Leader (Turbo)', () => {
  const agents = loadAgents();
  assert.ok(agents.MODES.some((m) => m.id === 'leader' && /leader/i.test(m.label)));

  const plan = agents.parseLeaderPlan('```json\n{"summary":"ship it","tasks":{"architect":"design","developer":"code","tester":"test"}}\n```');
  assert.equal(plan.summary, 'ship it');
  assert.equal(plan.tasks.architect, 'design');
  assert.equal(plan.tasks.developer, 'code');
  assert.equal(plan.tasks.debugger, undefined);

  assert.equal(JSON.stringify(agents.parseLeaderPlan('not json at all')), JSON.stringify({ tasks: {}, summary: '' }));
  assert.equal(Object.keys(agents.parseLeaderPlan('{"tasks":{"hacker":"x"}}').tasks).length, 0);
});

test('memory, model account options and leader mode are wired into the app', () => {
  const html = text('web/index.html');
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)].map((m) => m[1]);
  assert.ok(scripts.includes('./memory.js'), 'index.html must load memory.js');
  assert.ok(scripts.indexOf('./memory.js') < scripts.indexOf('./settings.js'), 'memory.js loads before settings.js');
  assert.match(text('web/sw.js'), /\.\/memory\.js/);

  const chat = text('web/chat.js');
  assert.match(chat, /PDLMemory\?\.buildContext/);
  assert.match(chat, /captureChatTurn/);
  assert.match(chat, /data-remember-msg/);
  assert.match(chat, /data-prov-toggle/);
  assert.match(chat, /data-prov-signout/);
  assert.match(chat, /data-prov-switch/);

  const settings = text('web/settings.js');
  assert.match(settings, /function sectionMemory\(\)/);
  assert.match(settings, /id: 'memory'/);
  assert.match(settings, /function sectionModelAccounts\(\)/);
  assert.match(settings, /id: 'model-accounts'/);
  assert.match(settings, /case 'memory-add'/);
  assert.match(settings, /case 'provider-switch'/);

  const providers = text('web/providers.js');
  assert.match(providers, /function isEnabled\(providerId\)/);
  assert.match(providers, /function setEnabled\(providerId, enabled\)/);
  assert.match(providers, /async function signOutProvider\(providerId\)/);
  assert.match(providers, /isEnabled\(saved\.providerId\)/);

  const agents = text('web/agents.js');
  assert.match(agents, /id: 'leader', label: 'Leader \(Turbo\)'/);
  assert.match(agents, /function parseLeaderPlan/);
  assert.match(agents, /Team Leader assigned you/);
  assert.match(agents, /leaderSummary/);
  assert.match(agents, /PDLMemory\?\.buildContext/);

  const studios = text('web/ui-studios.js');
  assert.match(studios, /async function tryAutoModel/);
  assert.match(studios, /rankWorkingModels/);
  assert.match(studios, /auto-switched/);
});

test('CLI install/sign-in setup flows stay wired', () => {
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
  assert.match(harnesses, /curl', '-fL#', '-o', scriptPath, meta\.installUrl/);
  assert.match(harnesses, /keepStdinOpen: true/);
  assert.match(harnesses, /writeStdin/);
  assert.match(harnesses, /Paste authorization code or full callback URL/);
  assert.match(harnesses, /isRawSpawnError/);

  const settings2 = text('web/settings.js');
  assert.match(settings2, /function sectionAgentClis\(\)/);
  assert.match(settings2, /id: 'agent-clis', title: 'Agent CLIs'/);
  assert.match(settings2, /QLHarnesses\?\.getHarnessStates/);
  assert.match(settings2, /Not installed/);

  const chat2 = text('web/chat.js');
  assert.match(chat2, /data-setup-cli=/);
  assert.match(chat2, /error\?\.setupRequired/);
  assert.match(chat2, /sanitizeCliError/);

  const client = text('web/cli-bridge.js');
  assert.match(client, /function friendlySetupError/);
  assert.match(client, /setupRequired = true/);
  assert.match(client, /code = 'CLI_NOT_INSTALLED'/);
  assert.match(client, /async function getState/);

  const providers2 = text('web/providers.js');
  assert.match(providers2, /isConfigured: \(providerId\) => !!loadConfigs\(\)\[providerId\]\?\.connected/);
  assert.match(providers2, /CLI_NOT_INSTALLED/);
  assert.match(providers2, /setupRequired/);

  const linux = text('android/app/src/main/java/com/pocketdevlab/app/linux/LinuxManager.java');
  assert.match(linux, /json\.put\("agyCli"/);
});
