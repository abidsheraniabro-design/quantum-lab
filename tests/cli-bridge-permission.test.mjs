import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');
const text = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

function loadCliBridge({ allowAll = false, dangerous = null, policy = null } = {}) {
  const notices = [];
  const context = {
    console,
    setTimeout,
    clearTimeout,
    JSON,
    Promise,
  };
  context.window = context;
  context.document = {
    getElementById: () => null,
  };
  // Allow-all source (chat toggle)
  context.PDLChat = {
    getPrefs: () => ({ allowAll: !!allowAll }),
  };
  // Settings/policy source
  context.PDLSettings = {
    getPermissionPolicy: () => policy || { preset: allowAll ? 'auto_safe' : 'smart', allowAll: !!allowAll },
    isDangerousCommand: typeof dangerous === 'function' ? dangerous : (cmd) => /\brm\s+-rf\s+\/(\s|$)/.test(String(cmd || '')),
    notify: (msg) => notices.push(String(msg)),
  };
  // Confirm sheet must NOT be called for allow-all safe/blocked auto-decisions.
  context.PDLShell = {
    confirmSheet: () => { throw new Error('confirmSheet must not be called'); },
  };
  context.__notices = notices;
  vm.createContext(context);
  vm.runInContext(text('web/cli-bridge.js'), context, { filename: 'cli-bridge.js' });
  return { api: context.PDLCliBridge, context, notices };
}

test('Allow all ON: safe WebFetch is auto-accepted (no prompt)', async () => {
  const { api, notices } = loadCliBridge({ allowAll: true });
  const ev = { tool: 'webfetch', args: { url: 'https://example.com' }, requiresApproval: true };
  const decision = api.__test.decideToolApproval(ev);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(decision)), { approved: true, reason: '', auto: true, dangerous: false });
  const res = await api.__test.approveToolPrompt(ev);
  assert.equal(res.approved, true);
  assert.equal(res.reason, '');
  assert.deepEqual(notices, []);
});

test('Allow all ON: workspace file write is auto-accepted (no prompt)', async () => {
  const { api, notices } = loadCliBridge({ allowAll: true });
  const ev = { tool: 'write_file', args: { path: 'notes/todo.txt', content: 'hi' }, requiresApproval: true };
  const decision = api.__test.decideToolApproval(ev);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(decision)), { approved: true, reason: '', auto: true, dangerous: false });
  const res = await api.__test.approveToolPrompt(ev);
  assert.equal(res.approved, true);
  assert.equal(res.reason, '');
  assert.deepEqual(notices, []);
});

test('Allow all ON: rm -rf / is auto-denied as dangerous (no prompt, no user-rejected)', async () => {
  const { api, notices } = loadCliBridge({ allowAll: true });
  const ev = { tool: 'bash', args: { command: 'rm -rf /' }, requiresApproval: true };
  const decision = api.__test.decideToolApproval(ev);
  assert.equal(decision.approved, false);
  assert.equal(decision.auto, true);
  assert.equal(decision.dangerous, true);
  assert.match(decision.reason, /Blocked: dangerous command/);
  const res = await api.__test.approveToolPrompt(ev);
  assert.equal(res.approved, false);
  assert.match(res.reason, /Blocked: dangerous command/);
  // User was never asked; our own clear message was shown.
  assert.ok(notices.some((m) => /Blocked: dangerous command/.test(m)));
  assert.ok(notices.every((m) => !/user rejected/i.test(m)));
});

test('Allow all ON: external_directory /* is auto-denied (no prompt, no user-rejected)', async () => {
  const { api, notices } = loadCliBridge({ allowAll: true });
  const ev = { tool: 'external_directory', args: { path: '/*' }, requiresApproval: true };
  const decision = api.__test.decideToolApproval(ev);
  assert.equal(decision.approved, false);
  assert.equal(decision.auto, true);
  assert.equal(decision.dangerous, true);
  assert.match(decision.reason, /Blocked:/);
  const res = await api.__test.approveToolPrompt(ev);
  assert.equal(res.approved, false);
  assert.match(res.reason, /Blocked:/);
  assert.ok(notices.some((m) => /Blocked:/.test(m)));
  assert.ok(notices.every((m) => !/user rejected/i.test(m)));
});

test('Allow all OFF: safe mutating tool requires prompt (no auto-approve)', async () => {
  let prompted = 0;
  const { api, context } = loadCliBridge({ allowAll: false });
  // replace confirmSheet to simulate user allowing
  context.PDLShell.confirmSheet = (_opts, onConfirm) => { prompted++; onConfirm(); };
  const ev = { tool: 'write_file', args: { path: 'notes/todo.txt', content: 'hi' }, requiresApproval: true };
  const decision = api.__test.decideToolApproval(ev);
  assert.equal(decision.approved, null); // needs prompt
  const res = await api.__test.approveToolPrompt(ev);
  assert.equal(res.approved, true);
  assert.equal(prompted, 1);
});

test('Allow all OFF: dangerous command is denied without prompting', async () => {
  const { api, notices } = loadCliBridge({ allowAll: false });
  const ev = { tool: 'bash', args: { command: 'rm -rf /' }, requiresApproval: true };
  const res = await api.__test.approveToolPrompt(ev);
  assert.equal(res.approved, false);
  assert.match(res.reason, /Blocked: dangerous command/);
  assert.ok(notices.some((m) => /Blocked: dangerous command/.test(m)));
});
