import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');

function loadBrowserAgent(records) {
  const context = {
    console,
    URL,
    Event: class Event { constructor(t) { this.type = t; } },
    setTimeout,
    clearTimeout
  };
  context.window = context;
  if (records) {
    context.PDLVault = { logAudit: (event, detail) => records.push({ event, detail }) };
  }
  vm.createContext(context);
  const code = fs.readFileSync(path.join(root, 'web/browser-agent.js'), 'utf8');
  vm.runInContext(code, context, { filename: 'browser-agent.js' });
  return context.PDLBrowserAgent;
}

function createFakePageDriver() {
  const history = [];
  let idx = -1;
  const dom = {
    inputVal: '',
    statusText: 'Idle',
    delayedShown: false
  };
  return {
    dom,
    async navigate(url) {
      history.splice(idx + 1);
      history.push(url);
      idx = history.length - 1;
      if (url.includes('page2')) dom.statusText = 'Page 2 Loaded';
      else dom.statusText = 'Home Page';
    },
    async type(selector, text) {
      if (selector !== '#nameInput') throw new Error('Unknown input');
      dom.inputVal = text;
      return { ok: true };
    },
    async click(selector) {
      if (selector === '#submitBtn') {
        dom.statusText = `Hello ${dom.inputVal}`;
        setTimeout(() => { dom.delayedShown = true; }, 40);
        return { ok: true };
      }
      throw new Error('Unknown button');
    },
    async readText(selector) {
      if (selector === '#status') return { ok: true, text: dom.statusText };
      return { ok: true, text: `${dom.statusText} (${dom.inputVal})` };
    },
    async waitFor(selector, timeoutMs, isStopped) {
      const end = Date.now() + timeoutMs;
      while (!isStopped() && Date.now() < end) {
        if (selector === '#doneBanner' && dom.delayedShown) return { ok: true };
        await new Promise((r) => setTimeout(r, 15));
      }
      throw new Error(isStopped() ? 'Browser control stopped by user' : 'Timed out');
    },
    async screenshot() {
      return { ok: true, mimeType: 'image/png', base64: 'ZmFrZQ==', width: 320, height: 480 };
    },
    async back() {
      if (idx <= 0) throw new Error('No back history');
      idx -= 1;
      dom.statusText = history[idx].includes('page2') ? 'Page 2 Loaded' : 'Home Page';
      return { ok: true, url: history[idx] };
    },
    async close() {}
  };
}


test('executeTool audits session start, navigate, click, and success details', async () => {
  const records = [];
  const agent = loadBrowserAgent(records);
  const driver = createFakePageDriver();
  agent.configureTestHooks({ driver, approvalProvider: async () => true });

  const navRes = await agent.executeTool('navigate', { url: 'https://app.example.com/home' }, { allowAll: true });
  assert.equal(navRes.ok, true);
  assert.equal(navRes.url, 'https://app.example.com/home');

  const clickRes = await agent.executeTool('click', { selector: '#submitBtn' }, { allowAll: true });
  assert.equal(clickRes.ok, true);

  const sessionActive = records.find((r) => r.event === 'browser.session' && r.detail.status === 'active');
  assert.ok(sessionActive, 'session start should be audited');
  const navAudit = records.find((r) => r.event === 'browser.navigate');
  assert.ok(navAudit, 'navigate should be audited');
  assert.equal(navAudit.detail.status, 'done');
  assert.equal(navAudit.detail.tool, 'navigate');
  assert.equal(navAudit.detail.url, 'https://app.example.com/home');
  const clickAudit = records.find((r) => r.event === 'browser.click');
  assert.ok(clickAudit, 'click should be audited');
  assert.equal(clickAudit.detail.status, 'done');
  assert.equal(clickAudit.detail.selector, '#submitBtn');

  // stop() should audit the session stop.
  await agent.stop();
  const sessionStopped = records.find((r) => r.event === 'browser.session' && r.detail.status === 'stopped');
  assert.ok(sessionStopped, 'session stop should be audited');
});

test('executeTool audits blocked URL scheme', async () => {
  const records = [];
  const agent = loadBrowserAgent(records);
  agent.configureTestHooks({ driver: createFakePageDriver(), approvalProvider: async () => true });
  const res = await agent.executeTool('navigate', { url: 'javascript:alert(1)' }, { allowAll: true });
  assert.equal(res.ok, false);
  assert.match(res.error, /Blocked URL scheme/);
  const navAudit = records.find((r) => r.event === 'browser.navigate');
  assert.ok(navAudit);
  assert.equal(navAudit.detail.status, 'blocked');
  assert.match(String(navAudit.detail.error), /Blocked URL scheme/);
});

test('executeTool audits unknown tool and invalid args as blocked', async () => {
  const records = [];
  const agent = loadBrowserAgent(records);
  agent.configureTestHooks({ driver: createFakePageDriver(), approvalProvider: async () => true });

  const unknownRes = await agent.executeTool('bogus', {});
  assert.equal(unknownRes.ok, false);
  assert.match(unknownRes.error, /Unknown browser tool/);
  const unknownAudit = records.find((r) => r.event === 'browser.bogus');
  assert.ok(unknownAudit);
  assert.equal(unknownAudit.detail.status, 'blocked');

  const badArgsRes = await agent.executeTool('click', {});
  assert.equal(badArgsRes.ok, false);
  assert.match(badArgsRes.error, /selector/);
  const clickAudit = records.find((r) => r.event === 'browser.click');
  assert.ok(clickAudit);
  assert.equal(clickAudit.detail.status, 'blocked');
});

test('executeTool audits user-denied navigation without a prompt-free "user rejected" framing', async () => {
  const records = [];
  const agent = loadBrowserAgent(records);
  agent.configureTestHooks({
    driver: createFakePageDriver(),
    approvalProvider: async (req) => req.kind === 'navigate' ? false : true
  });
  const res = await agent.executeTool('navigate', { url: 'https://app.example.com/home' });
  assert.equal(res.ok, false);
  assert.equal(res.error, 'denied by user');
  const navAudit = records.find((r) => r.event === 'browser.navigate');
  assert.ok(navAudit);
  assert.equal(navAudit.detail.status, 'denied');
  // No UI was consulted for the denial; no "user rejected" wording.
  assert.ok(!JSON.stringify(navAudit.detail).includes('user rejected'));
});

test('executeTool with no tool name is audited as an error', async () => {
  const records = [];
  const agent = loadBrowserAgent(records);
  const res = await agent.executeTool('', {});
  assert.equal(res.ok, false);
  assert.equal(res.error, 'Tool name is required');
  const toolAudit = records.find((r) => r.event === 'browser.tool');
  assert.ok(toolAudit);
  assert.equal(toolAudit.detail.status, 'error');
});
