import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createProxyServer } from '../server/proxy.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function text(relative) {
  return readFileSync(join(root, relative), 'utf8');
}

function includes(haystack, needle, message) {
  assert.ok(haystack.includes(needle), message || `expected source to include: ${needle}`);
}

function makeElement() {
  return {
    hidden: false,
    disabled: false,
    textContent: '',
    listeners: {},
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    click() { for (const fn of this.listeners.click || []) fn(); }
  };
}

function loadProxyController(overrides = {}) {
  const storage = new Map();
  const secrets = new Map();
  const calls = [];
  const elements = {
    proxyBanner: makeElement(),
    proxyBannerPort: makeElement(),
    proxyBannerStop: makeElement()
  };
  elements.proxyBanner.hidden = true;
  const listeners = new Map();
  const native = {
    proxyStatus: () => JSON.stringify({ ok: true, running: false, host: '127.0.0.1', port: 8787 }),
    proxyStart: (token, port, baseUrl) => {
      calls.push({ op: 'start', token, port, baseUrl });
      return JSON.stringify({ ok: true, running: true, host: '127.0.0.1', port });
    },
    proxyStop: () => {
      calls.push({ op: 'stop' });
      return JSON.stringify({ ok: true, running: false, host: '127.0.0.1', port: 8787 });
    },
    copyToClipboard: (value) => { calls.push({ op: 'copy', value }); return true; },
    ...overrides.native
  };
  const sandbox = {
    console,
    crypto: { getRandomValues: (arr) => crypto.webcrypto.getRandomValues(arr) },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v))
    },
    cryptoEvents: [],
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    document: {
      readyState: 'complete',
      getElementById: (id) => elements[id] || null,
      addEventListener() {}
    },
    navigator: { clipboard: { writeText: async (v) => { calls.push({ op: 'clipboard', value: v }); } } },
    PDLVault: {
      getSecret: async (k) => (secrets.has(k) ? secrets.get(k) : ''),
      saveSecret: async (k, v) => { secrets.set(k, String(v)); return true; }
    },
    PDLNative: native,
    PDLNotify() {}
  };
  sandbox.window = sandbox;
  sandbox.window.addEventListener = (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, []);
    listeners.get(type).push(fn);
  };
  sandbox.window.dispatchEvent = (event) => {
    for (const fn of listeners.get(event.type) || []) fn(event);
    return true;
  };
  vm.createContext(sandbox);
  vm.runInContext(text('web/proxy.js'), sandbox, { filename: 'web/proxy.js' });
  return { sandbox, proxy: sandbox.PDLProxy, secrets, calls, elements };
}

test('proxy UI is wired into index.html, service worker, Settings and Android bridge', () => {
  const html = text('web/index.html');
  includes(html, 'id="proxyBanner"', 'running banner present');
  includes(html, 'id="proxyBannerPort"', 'banner shows loopback endpoint');
  includes(html, 'id="proxyBannerStop"', 'banner has stop button');
  includes(html, 'src="./proxy.js"', 'proxy controller script loaded');
  includes(text('web/sw.js'), "'./proxy.js'", 'proxy.js cached by service worker');

  const settings = text('web/settings.js');
  includes(settings, "id: 'proxy'", 'proxy section registered');
  includes(settings, 'function sectionProxy()', 'proxy section renderer');
  includes(settings, 'Local proxy status', 'status shown in settings');
  includes(settings, 'id="proxyPortInput"', 'port editable in settings');
  includes(settings, 'id="proxyTokenText"', 'token shown in settings');
  includes(settings, 'data-set-action="proxy-copy-token"', 'copy token action');
  includes(settings, 'data-set-action="proxy-start"', 'start action');
  includes(settings, 'data-set-action="proxy-stop"', 'stop action');
  includes(settings, 'await proxy.start()', 'start action calls PDLProxy.start');
  includes(settings, 'await proxy.stop()', 'stop action calls PDLProxy.stop');
  includes(settings, 'syncProxyUi()', 'settings syncs with proxy status events');

  const activity = text('android/app/src/main/java/com/pocketdevlab/app/MainActivity.java');
  includes(activity, 'private boolean requestProxyApproval(int port, String token)', 'native approval helper');
  includes(activity, 'new AlertDialog.Builder(MainActivity.this)', 'approval uses a native dialog');
  includes(activity, '.setTitle("Start local proxy?")', 'approval dialog title');
  includes(activity, 'if (!requestProxyApproval(port, token))', 'approval is checked before start');
  includes(activity, 'public String proxyStart(String token, int port, String baseUrl)', 'proxyStart bridge');
  includes(activity, 'public String proxyStop()', 'proxyStop bridge');
  includes(activity, 'public String proxyStatus()', 'proxyStatus bridge');
  includes(activity, "ql:proxy-event", 'proxy status events pushed to web UI');
  const proxyStartIdx = activity.indexOf('public String proxyStart(');
  const startCallIdx = activity.indexOf('linuxManager.startLocalProxy(token, port, baseUrl)', proxyStartIdx);
  const approvalIdx = activity.indexOf('requestProxyApproval(port, token)', proxyStartIdx);
  assert.ok(approvalIdx > proxyStartIdx && startCallIdx > approvalIdx, 'approval must happen before starting the proxy');

  const manager = text('android/app/src/main/java/com/pocketdevlab/app/linux/LinuxManager.java');
  includes(manager, 'public synchronized String startLocalProxy(String token, int port, String baseUrl)', 'native startLocalProxy');
  includes(manager, 'public synchronized String stopLocalProxy()', 'native stopLocalProxy');
  includes(manager, 'public synchronized String localProxyStatus()', 'native status');
  includes(manager, 'readAsset("server/proxy.mjs")', 'proxy server bundled as asset');
  includes(manager, 'PROXY_TOKEN=" + token', 'token passed via env, not argv');
  includes(manager, 'PROXY_PORT=" + port', 'port passed via env');
  includes(manager, 'PROXY_BASE_URL=" + base', 'base URL passed via env');
  includes(manager, 'sink.emit("proxy-status", payload)', 'native status updates emitted');

  const gradle = text('android/app/build.gradle');
  includes(gradle, 'syncProxyAsset', 'gradle copies server/proxy.mjs into assets');
  includes(gradle, "file('../server/proxy.mjs')", 'proxy asset source path');
});

test('proxy controller generates a vault token and starts/stops from the UI with banner updates', async () => {
  const { proxy, secrets, calls, elements } = loadProxyController();
  const token = await proxy.ensureToken();
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.equal(secrets.get('proxy.token'), token);
  assert.equal(proxy.getState().token, token);

  const started = await proxy.start();
  assert.equal(started.running, true);
  assert.equal(started.port, 8787);
  const startCall = calls.find((c) => c.op === 'start');
  assert.ok(startCall, 'bridge proxyStart called');
  assert.equal(startCall.token, token);
  assert.equal(startCall.port, 8787);
  assert.equal(startCall.baseUrl, 'http://127.0.0.1:8080/v1');
  assert.equal(elements.proxyBanner.hidden, false, 'running banner visible');
  assert.equal(elements.proxyBannerPort.textContent, '127.0.0.1:8787');

  elements.proxyBannerStop.click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(calls.some((c) => c.op === 'stop'), 'banner stop button calls bridge proxyStop');
  assert.equal(proxy.getState().running, false);
  assert.equal(elements.proxyBanner.hidden, true, 'banner hidden after stop');

  proxy.setPort(9090);
  assert.equal(proxy.getState().port, 9090);
  await proxy.copyToken();
  assert.ok(calls.some((c) => c.op === 'copy' && c.value === token), 'token copied from UI');
});

test('proxy controller surfaces native approval cancellation without marking running', async () => {
  const { proxy } = loadProxyController({
    native: {
      proxyStart: () => JSON.stringify({ ok: false, code: 'APPROVAL_CANCELLED', error: 'Proxy start cancelled' })
    }
  });
  await assert.rejects(() => proxy.start(), /Proxy start cancelled/);
  assert.equal(proxy.getState().running, false);
  assert.match(proxy.getState().error, /cancelled/i);
});

test('proxy server rejects missing and bad tokens with 401 while accepting the vault token', async () => {
  const token = crypto.randomBytes(32).toString('hex');
  const proxy = createProxyServer({ port: 0, token, baseUrl: null });
  await new Promise((resolve) => proxy.listening ? resolve() : proxy.once('listening', resolve));
  const port = proxy.address().port;
  try {
    const post = (auth) => fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${auth}` } : {}) },
      body: JSON.stringify({ model: 'm', messages: [{ role: 'user', content: 'hi' }] })
    });
    assert.equal((await post('bad-token')).status, 401, 'bad token rejected');
    assert.equal((await post('')).status, 401, 'missing token rejected');
    assert.equal((await post(token)).status, 200, 'vault token accepted');
  } finally {
    proxy.close();
  }
});
