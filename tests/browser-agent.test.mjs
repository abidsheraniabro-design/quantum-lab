import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');

function loadBrowserAgent() {
  const context = {
    console,
    URL,
    Event: class Event { constructor(t) { this.type = t; } },
    setTimeout,
    clearTimeout
  };
  context.window = context;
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

test('BrowserAgent blocks file:// and javascript: schemes unless explicitly approved', () => {
  const agent = loadBrowserAgent();
  assert.throws(() => agent.validateBrowserUrl('file:///etc/passwd'), /Blocked URL scheme: file:/);
  assert.throws(() => agent.validateBrowserUrl('javascript:alert(1)'), /Blocked URL scheme: javascript:/);
  assert.throws(() => agent.validateBrowserUrl('data:text/html,<h1>x</h1>'), /Blocked URL scheme: data:/);
  assert.equal(
    agent.validateBrowserUrl('file:///etc/passwd', { allowDangerousScheme: true }).dangerous,
    true
  );
  assert.equal(agent.validateBrowserUrl('https://example.com').url, 'https://example.com/');
});

test('BrowserAgent requires session and per-URL approval, reflects DOM changes, and supports Stop', async () => {
  const agent = loadBrowserAgent();
  const driver = createFakePageDriver();
  const seenApprovals = [];

  agent.configureTestHooks({
    driver,
    approvalProvider: async (req) => {
      seenApprovals.push(req);
      if (req.url === 'https://blocked.example.com/') return false;
      return true;
    }
  });

  // Session approval
  await agent.startSession({ agentName: 'Tester', reason: 'Verify form flow' });
  assert.equal(seenApprovals[0].kind, 'session');

  // Blocked scheme rejected even inside active session
  await assert.rejects(() => agent.navigate('javascript:alert(1)'), /Blocked URL scheme/);
  await assert.rejects(() => agent.navigate('file:///data/local/tmp'), /Blocked URL scheme/);

  // Per-URL denial works
  await assert.rejects(() => agent.navigate('https://blocked.example.com/'), /cancelled/);

  // Navigate, type, click, waitFor, readText, screenshot, back
  await agent.navigate('https://app.example.com/home');
  assert.equal(seenApprovals.some((a) => a.kind === 'navigate' && a.url === 'https://app.example.com/home'), true);
  await agent.type('#nameInput', 'Quantum');
  await agent.click('#submitBtn');
  await agent.waitFor('#doneBanner', { timeoutMs: 1000 });
  const textRes = await agent.readText('#status');
  assert.equal(textRes.text, 'Hello Quantum');

  const shot = await agent.screenshot();
  assert.equal(shot.ok, true);
  assert.equal(shot.mimeType, 'image/png');

  await agent.navigate('https://app.example.com/page2');
  assert.equal((await agent.readText('#status')).text, 'Page 2 Loaded');
  await agent.back();
  assert.equal((await agent.readText('#status')).text, 'Home Page');

  // Stop immediately halts session
  await agent.stop();
  assert.equal(agent.state().active, false);
  await assert.rejects(() => agent.readText('#status'), /stopped by user/i);
});

test('BrowserAgent wiring: index.html loads it, sw.js caches it, and NativeBridge delegates to BrowserController', () => {
  // Lightweight jsdom-like parse of the app shell: collect script tags in document order.
  const html = fs.readFileSync(path.join(root, 'web/index.html'), 'utf8');
  const scripts = [];
  const scriptRe = /<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi;
  let match;
  while ((match = scriptRe.exec(html))) scripts.push(match[1]);
  assert.ok(scripts.includes('./browser-agent.js'), 'index.html must load ./browser-agent.js');
  assert.ok(
    scripts.indexOf('./browser-agent.js') < scripts.indexOf('./app.js'),
    'browser-agent.js must load before app.js'
  );

  const sw = fs.readFileSync(path.join(root, 'web/sw.js'), 'utf8');
  const assets = sw.match(/const ASSETS = \[([\s\S]*?)\];/);
  assert.ok(assets, 'sw.js must define ASSETS');
  assert.match(assets[1], /'\.\/browser-agent\.js'/, 'sw.js must cache ./browser-agent.js');

  const activity = fs.readFileSync(
    path.join(root, 'android/app/src/main/java/com/pocketdevlab/app/MainActivity.java'),
    'utf8'
  );
  assert.match(
    activity,
    /@JavascriptInterface\s+public String browserAgentCommand\s*\(\s*String actionJson\s*\)/,
    'NativeBridge must expose browserAgentCommand'
  );
  const methodStart = activity.indexOf('public String browserAgentCommand(');
  const methodBody = activity.slice(methodStart, activity.indexOf('@JavascriptInterface', methodStart));
  assert.match(methodBody, /BrowserController/, 'browserAgentCommand must use BrowserController');
  assert.match(methodBody, /executeCommand\(actionJson\)/, 'browserAgentCommand must forward to executeCommand');
  assert.match(activity, /new BrowserController\(this\)/, 'BrowserController must be created with the Activity context');

  const controller = fs.readFileSync(
    path.join(root, 'android/app/src/main/java/com/pocketdevlab/app/BrowserController.java'),
    'utf8'
  );
  assert.match(controller, /String executeCommand\(String actionJson\)/);
  assert.match(controller, /Blocked URL scheme:/, 'BrowserController must block dangerous schemes');
  assert.match(controller, /loadUrl\("about:blank"\)/, 'Stop must clear the controlled WebView');
  assert.match(controller, /AlertDialog\.Builder\(activity\)/, 'approval gates must use native Android dialogs');

  // Runtime verification on a real Android WebView (actual dialogs, loadUrl, Stop UI)
  // is documented as unverified in RELEASE_NOTES.md; this test is a static wiring check.
});
