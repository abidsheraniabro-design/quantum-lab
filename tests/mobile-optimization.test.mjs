import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function text(relative) {
  return readFileSync(join(root, relative), 'utf8');
}

function includes(haystack, needle, message) {
  assert.ok(haystack.includes(needle), message || `expected source to include: ${needle}`);
}

test('MobileOptimizationService starts a foreground service with a notification and a PARTIAL_WAKE_LOCK', () => {
  const service = text('android/app/src/main/java/com/pocketdevlab/app/MobileOptimizationService.java');
  includes(service, 'class MobileOptimizationService extends Service', 'service class declaration');
  includes(service, 'startForeground(', 'service must call startForeground');
  includes(service, 'PowerManager.PARTIAL_WAKE_LOCK', 'PARTIAL_WAKE_LOCK required');
  includes(service, 'WAKELOCK_TIMEOUT_MS', 'wake lock timeout constant required');
  includes(service, 'wakeLock.acquire(WAKELOCK_TIMEOUT_MS);', 'wake lock must be acquired with timeout');
  includes(service, 'if (wakeLock.isHeld()) wakeLock.release();', 'wake lock must be released only when held');
  includes(service, 'public static synchronized void startWork(String reason)', 'static startWork API');
  includes(service, 'public static synchronized void stopWork()', 'static stopWork API');
  includes(service, 'STOP_FOREGROUND_REMOVE', 'must remove the foreground notification on stop');
  includes(service, 'onDestroy()', 'wake lock release hook');
});

test('AndroidManifest declares FOREGROUND_SERVICE, WAKE_LOCK, and the service', () => {
  const manifest = text('android/app/src/main/AndroidManifest.xml');
  includes(manifest, 'android.permission.FOREGROUND_SERVICE');
  includes(manifest, 'android.permission.WAKE_LOCK');
  includes(manifest, 'android:name=".MobileOptimizationService"');
});

test('LinuxManager starts the service for streaming commands and stops it when they finish', () => {
  const lm = text('android/app/src/main/java/com/pocketdevlab/app/linux/LinuxManager.java');
  includes(lm, 'import com.pocketdevlab.app.MobileOptimizationService;');
  includes(lm, 'MobileOptimizationService.startWork("runStreamCommand:"');
  includes(lm, 'MobileOptimizationService.startWork("runStreamArgv:"');
  includes(lm, 'MobileOptimizationService.stopWork();');
  includes(lm, 'MobileOptimizationService.init(this.context);');
  const startIdx = lm.indexOf('MobileOptimizationService.startWork("runStreamCommand:"');
  assert.ok(startIdx > -1, 'runStreamCommand must call MobileOptimizationService.startWork');
  const execIdx = lm.indexOf('commands.execute(() -> {', startIdx);
  assert.ok(execIdx > startIdx, 'the service must start before the streaming command executes');
  const stopIdx = lm.indexOf('MobileOptimizationService.stopWork();', startIdx);
  assert.ok(stopIdx > -1, 'the service must be stopped in a finally block');
  const finallyIdx = lm.indexOf('} finally {', startIdx);
  assert.ok(finallyIdx > -1 && finallyIdx < stopIdx, 'stopWork must run in the command finally block');
});

test('MainActivity NativeBridge exposes mobileOptimization and notifyAgentWorking', () => {
  const activity = text('android/app/src/main/java/com/pocketdevlab/app/MainActivity.java');
  includes(activity, 'public void mobileOptimizationStart(String reason)');
  includes(activity, 'public void mobileOptimizationStop()');
  includes(activity, 'public void notifyAgentWorking(boolean working)');
  includes(activity, 'MobileOptimizationService.startWork(reason)');
  includes(activity, 'MobileOptimizationService.stopWork()');
  includes(activity, 'manager.cancel(AGENT_WORKING_NOTIFICATION_ID)');
  includes(activity, 'setSmallIcon(android.R.drawable.ic_dialog_info)');
});

test('web/agents.js notifies the Android side when agents are busy or non-idle', () => {
  const agents = text('web/agents.js');
  includes(agents, 'function agentIsWorking()');
  includes(agents, 'if (runtime.busy) return true;');
  includes(agents, "statuses[id] !== 'idle'");
  includes(agents, 'native.notifyAgentWorking(agentIsWorking());');
  includes(agents, 'window.PDNative');
  includes(agents, 'native.notifyAgentWorking(agentIsWorking());');
});

test('agents.js pushes busy and idle states to PDNative.notifyAgentWorking', () => {
  const calls = [];
  const storage = new Map();
  const sandbox = {
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k)
    },
    PDNative: { notifyAgentWorking: (working) => calls.push(working) }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(text('web/agents.js'), sandbox, { filename: 'web/agents.js' });

  const runtime = sandbox.PDLAgents.runtime;
  runtime.busy = true;
  sandbox.PDLAgents.saveTasks('p1', []);
  assert.equal(calls.at(-1), true, 'busy runtime must notify true');

  runtime.busy = false;
  runtime.agentStatuses.developer = 'thinking';
  sandbox.PDLAgents.saveTasks('p1', []);
  assert.equal(calls.at(-1), true, 'non-idle agent status must notify true');

  runtime.agentStatuses.developer = 'idle';
  sandbox.PDLAgents.saveTasks('p1', []);
  assert.equal(calls.at(-1), false, 'idle runtime must notify false');
});

test('web/terminal.js refits on visualViewport resize (mobile keyboard)', () => {
  const terminal = text('web/terminal.js');
  includes(terminal, 'const onVisualViewportResize = () => fitNow();');
  includes(terminal, "window.visualViewport.addEventListener('resize', onVisualViewportResize)");
  includes(terminal, "window.addEventListener('resize', () => fitNow())");
});

test('version strings are 1.8.2', () => {
  const pkg = JSON.parse(text('package.json'));
  assert.equal(pkg.version, '1.8.2');
  includes(text('android/app/build.gradle'), "versionName '1.8.2'");
  includes(text('web/app.js'), "const APP_VERSION = '1.8.2'");
  includes(text('web/settings.js'), "const APP_VERSION = '1.8.2'");
  includes(text('web/sw.js'), "const CACHE = 'ql-shell-v1.8.2'");
  includes(text('web/index.html'), 'v1.8.2');
  includes(pkg.scripts.test, 'mobile-optimization.test.mjs');
});

test('app, PWA and source icons are transparent RGBA with no background layers', () => {
  const files = [
    'android/app/src/main/res/mipmap-mdpi/ic_launcher.png',
    'android/app/src/main/res/mipmap-hdpi/ic_launcher.png',
    'android/app/src/main/res/mipmap-xhdpi/ic_launcher.png',
    'android/app/src/main/res/mipmap-xxhdpi/ic_launcher.png',
    'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png',
    'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_round.png',
    'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png',
    'web/icons/icon-192.png',
    'web/icons/icon-512.png',
    'web/icons/icon-maskable-512.png',
    'assets/quantum-lab-glass-pyramid.png',
    'assets/quantum-lab-glass-pyramid-512.png',
    'assets/quantum-lab-glass-icon.png',
    'assets/quantum-lab-icon.png'
  ];
  for (const file of files) {
    const buf = readFileSync(join(root, file));
    assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${file} is a PNG`);
    assert.equal(buf[25], 6, `${file} must be RGBA (transparent-capable)`);
  }
  const svg = text('assets/quantum-lab-glass-pyramid.svg');
  assert.ok(!svg.includes('<rect width="1024" height="1024" fill="url(#bgMagenta)"/>'), 'icon SVG has no background rect');
  const css = text('web/styles.css');
  const brand = css.slice(css.indexOf('.brand-mark {'), css.indexOf('.brand-sub'));
  assert.ok(brand.includes('background: transparent'), 'brand mark container is transparent');
  const empty = css.slice(css.indexOf('.ql-empty-icon {'), css.indexOf('.ai-quick-setup'));
  assert.ok(empty.includes('background: transparent'), 'empty-state icon container is transparent');
});

test('MobileOptimizationService stopWork uses startService (never startForegroundService) for ACTION_STOP on Android O+', () => {
  const service = text('android/app/src/main/java/com/pocketdevlab/app/MobileOptimizationService.java');
  includes(service, 'ACTION_STOP', 'stop action constant');
  includes(service, 'app.startService(intent);', 'stop must use startService');
  const stopStart = service.indexOf('private static void dispatchStopIntent');
  const stopMethod = service.slice(stopStart, service.indexOf('@Override', stopStart));
  assert.ok(stopMethod.length > 0, 'dispatchStopIntent must exist');
  assert.ok(!stopMethod.includes('startForegroundService'), 'stop must not call startForegroundService');
  const startMethod = service.indexOf('private static void dispatchStartIntent');
  assert.ok(service.indexOf('app.startForegroundService(intent)', startMethod) > startMethod);
  const stopBranch = service.slice(service.indexOf('ACTION_STOP.equals(intent.getAction())'));
  const branch = stopBranch.slice(0, stopBranch.indexOf('return START_NOT_STICKY;'));
  assert.ok(!branch.includes('startForeground('), 'stop branch must not rely on startForeground before stopSelf');
  assert.ok(branch.includes('stopForeground(STOP_FOREGROUND_REMOVE)'), 'stop branch cleans up foreground notification');
  assert.ok(branch.includes('stopSelf()'), 'stop branch stops the service');
});

test('MainActivity guards NotificationChannel creation with Android O check', () => {
  const activity = text('android/app/src/main/java/com/pocketdevlab/app/MainActivity.java');
  const idx = activity.indexOf('public void notifyAgentWorking(boolean working)');
  assert.ok(idx > -1, 'notifyAgentWorking exists');
  const method = activity.slice(idx);
  const workingBranch = method.slice(method.indexOf('if (working)'));
  const channelCall = workingBranch.indexOf('new NotificationChannel(');
  assert.ok(channelCall > -1, 'channel is created when working');
  const before = workingBranch.slice(0, channelCall);
  assert.match(before, /if \(Build\.VERSION\.SDK_INT >= Build\.VERSION_CODES\.O\)\s*\{\s*NotificationChannel channel =\s*$/, 'channel creation must be inside Android O guard');
  assert.ok(!before.includes('if (working) {') || before.lastIndexOf('Build.VERSION.SDK_INT >= Build.VERSION_CODES.O') > before.lastIndexOf('if (working) {'), 'O guard must follow if (working)');
});

test('CliBridge starts MobileOptimizationService with long-lived session and stops it when the last session ends', () => {
  const bridge = text('android/app/src/main/java/com/pocketdevlab/app/linux/CliBridge.java');
  includes(bridge, 'import com.pocketdevlab.app.MobileOptimizationService;');
  includes(bridge, 'MobileOptimizationService.startWork("cli-bridge:" + cliId, appContext);');
  includes(bridge, 'MobileOptimizationService.stopWork();');
  includes(bridge, 'private void refreshMobileOptimization()');
  const startIdx = bridge.indexOf('private Session startSession(');
  const spawnIdx = bridge.indexOf('Process process = builder.start();', startIdx);
  const serviceIdx = bridge.indexOf('MobileOptimizationService.startWork("cli-bridge:" + cliId, appContext);', startIdx);
  assert.ok(spawnIdx > startIdx && serviceIdx > spawnIdx, 'wake service starts when the persistent child spawns');
  const stopIdx = bridge.indexOf('public void stopCli(String cliId)');
  const stopBody = bridge.slice(stopIdx, bridge.indexOf('public void shutdown()', stopIdx));
  assert.ok(stopBody.indexOf('session.stop(true)') > -1, 'stopCli stops child');
  assert.ok(stopBody.indexOf('refreshMobileOptimization()') > stopBody.indexOf('session.stop(true)'), 'stopCli refreshes service after stopping child');
  const refreshBody = bridge.slice(bridge.indexOf('private void refreshMobileOptimization()'));
  const refresh = refreshBody.slice(0, refreshBody.indexOf('private void validateCliId'));
  assert.ok(refresh.indexOf('MobileOptimizationService.startWork') > -1, 'refresh starts service while any session alive');
  assert.ok(refresh.indexOf('MobileOptimizationService.stopWork') > refresh.indexOf('MobileOptimizationService.startWork'), 'refresh stops service when no session alive');
  const readBody = bridge.slice(bridge.indexOf('private void readLoop('), bridge.indexOf('private void drainErr('));
  assert.ok(readBody.indexOf('sessions.remove(session.cliId)') > -1 && readBody.indexOf('refreshMobileOptimization()') > readBody.indexOf('sessions.remove(session.cliId)'), 'exited child clears wake service when last session exits');
});

test('shell pins topbar and tabbar with only main scrolling', () => {
  const css = text('web/styles.css');
  const html = text('web/index.html');
  const app = text('web/app.js');

  assert.match(css, /html,\s*body\s*\{[^}]*height:\s*100dvh;[^}]*overflow:\s*hidden;/s, 'root html/body must be viewport height and non-scrolling');
  assert.match(css, /body\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;[^}]*height:\s*100dvh;[^}]*overflow:\s*hidden;/s, 'body must be a non-scrolling flex column');
  assert.match(css, /\.app\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;[^}]*height:\s*100dvh;[^}]*overflow:\s*hidden;/s, '.app must be a fixed-height flex shell');
  assert.match(css, /\.topbar\s*\{[^}]*position:\s*sticky;\s*top:\s*0;[^}]*flex-shrink:\s*0;/s, 'topbar must stay pinned and non-shrinking');
  assert.match(css, /main\s*\{[^}]*flex:\s*1 1 auto;[^}]*min-height:\s*0;[^}]*overflow-y:\s*auto;/s, 'main must be the only scroll container');
  assert.match(css, /\.tabbar\s*\{[^}]*position:\s*relative;[^}]*flex-shrink:\s*0;[^}]*min-height:\s*var\(--tabbar-h\);[^}]*height:\s*calc\(var\(--tabbar-h\)/s, 'tabbar must stay in flow with stable height');
  assert.ok(!css.includes('body.is-chat-mode .tabbar { display: none; }'), 'AI chat must not hide/unmount the tabbar');
  assert.ok(html.includes('<div class="app">') && html.includes('<nav class="tabbar"'), 'tabbar must remain mounted in the shell');
  assert.ok(html.indexOf('<nav class="tabbar"') > html.indexOf('</main>'), 'tabbar must stay outside the main scroll area');

  const composerBlock = css.slice(css.indexOf('.ai-composer-dock {'), css.indexOf('.ai-composer-dock .ai-composer {'));
  assert.ok(composerBlock.includes('position: relative;'), 'chat composer dock must be in-flow, not fixed');
  assert.ok(!/position:\s*fixed/.test(composerBlock), 'chat composer dock must not be fixed');
  assert.match(css, /\.ai-chat-scroll\s*\{[^}]*flex:\s*1 1 auto;[^}]*min-height:\s*0;[^}]*overflow-y:\s*auto;/s, 'chat thread must be the scrolling region');
  assert.match(css, /\.term-top\s*\{[^}]*flex:\s*none;[^}]*min-height:\s*44px;/s, 'terminal toolbar must have stable height');
  assert.match(css, /\.term-chips\s*\{[^}]*flex:\s*none;[^}]*min-height:\s*42px;/s, 'terminal/team chips row must have stable height');

  assert.ok(app.includes('const main = $(\'#main\');'), 'capture main content selector');
  assert.ok(app.includes('main.scrollTo({ top: 0, behavior: \'smooth\' })'), 'tab changes reset main scroll, not window');
  assert.ok(!app.includes('window.scrollTo('), 'shell must not scroll the window');
});

test('keyboard inset keeps shell fixed and anchors AI chat without double resize', () => {
  const app = text('web/app.js');
  const chat = text('web/chat.js');
  const css = text('web/styles.css');

  includes(app, 'const occlusion = window.innerHeight - (vv.height + (vv.offsetTop || 0));');
  includes(app, "document.documentElement.style.setProperty('--keyboard-inset', `${inset}px`);");
  includes(app, "document.body.classList.toggle('keyboard-open', inset > 0);");
  includes(app, 'window.PDLChat?.anchorViewport?.();');
  includes(app, 'window.visualViewport.addEventListener(\'resize\', syncViewportInset');
  includes(app, 'installViewportInsetSync();');

  includes(chat, 'function anchorViewport()');
  includes(chat, 'if (!isChatPaneVisible() || !runtime.chatPinnedBottom) return;');
  includes(chat, 'runtime.chatPinnedBottom = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 80;');
  includes(chat, 'anchorViewport,');

  assert.match(css, /--keyboard-inset:\s*0px;/, 'keyboard inset variable must default to zero');
  assert.match(css, /\.tabbar\s*\{[^}]*transform:\s*translateY\(calc\(-1 \* var\(--keyboard-inset, 0px\)\)\);/s, 'tabbar must lift above the keyboard via transform');
  assert.match(css, /main\s*\{[^}]*padding:\s*4px var\(--shell-pad-x\) var\(--keyboard-inset, 0px\);/s, 'main padding must reserve keyboard space without resizing shell');
});

test('keyboard-open hides bottom dock and terminal toolbar on focus/visualViewport shrink and restores on blur', async () => {
  const css = text('web/styles.css');
  assert.match(css, /body\.keyboard-open \.tabbar\s*\{[^}]*transform:\s*translateY\(100%\);[^}]*visibility:\s*hidden;/s);
  assert.match(css, /body\.keyboard-open \.term-chips[^{]*\{[^}]*display:\s*none;/s);

  const appCode = text('web/app.js');
  includes(appCode, "document.addEventListener('focusin'");
  includes(appCode, "document.addEventListener('focusout'");

  const bodyClasses = new Set();
  const docListeners = new Map();
  const vvListeners = new Map();
  const styleProps = new Map();
  const makeStub = () => ({
    hidden: false,
    textContent: '',
    innerHTML: '',
    value: '',
    checked: false,
    dataset: {},
    style: {},
    classList: { toggle: () => {}, add: () => {}, remove: () => {}, contains: () => false },
    addEventListener: () => {},
    querySelector: () => null,
    querySelectorAll: () => []
  });
  const vv = {
    height: 800,
    offsetTop: 0,
    scale: 1,
    addEventListener: (type, fn) => {
      if (!vvListeners.has(type)) vvListeners.set(type, []);
      vvListeners.get(type).push(fn);
    }
  };
  const chatInput = { nodeType: 1, tagName: 'TEXTAREA', id: 'aiChatInput', readOnly: false, disabled: false };
  const doc = {
    activeElement: null,
    documentElement: { style: { setProperty: (k, v) => styleProps.set(k, v) } },
    body: {
      style: {},
      classList: {
        toggle: (name, force) => {
          const on = force === undefined ? !bodyClasses.has(name) : !!force;
          if (on) bodyClasses.add(name); else bodyClasses.delete(name);
          return on;
        },
        add: (name) => bodyClasses.add(name),
        remove: (name) => bodyClasses.delete(name),
        contains: (name) => bodyClasses.has(name)
      }
    },
    querySelector: (sel) => (sel === '#aiChatInput' ? chatInput : makeStub()),
    querySelectorAll: () => [],
    addEventListener: (type, fn) => {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    }
  };
  const ctx = {
    console,
    Date,
    Math,
    JSON,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (fn) => { fn(); return 1; },
    navigator: { userAgent: 'QuantumLab/1.8.2' },
    location: { hash: '#ai', protocol: 'https:' },
    history: { replaceState: () => {} },
    localStorage: { getItem: () => null, setItem: () => {}, clear: () => {} },
    sessionStorage: { getItem: () => null, setItem: () => {}, clear: () => {} },
    matchMedia: () => ({ matches: false }),
    fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }),
    innerHeight: 800,
    innerWidth: 390,
    visualViewport: vv,
    document: doc,
    addEventListener: () => {},
    dispatchEvent: () => {},
    PDLVault: {
      loadProjects: () => [],
      loadSettings: () => ({}),
      saveSettings: () => {},
      getTheme: () => 'dark',
      vaultBackendLabel: () => 'WebCrypto'
    },
    PDLProviders: {
      PROVIDERS: [],
      getConnectedProviders: async () => [],
      loadAgentRouting: () => ({}),
      getProviderState: () => null
    },
    PDLAgents: {
      AGENTS: [],
      runtime: { agentStatuses: {}, autoApply: false },
      onUpdate: () => {},
      loadThread: () => []
    },
    PDLGitHub: { getCachedUser: () => null },
    PDLStudios: {},
    DownloadTracker: class DownloadTracker {}
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(appCode, ctx, { filename: 'web/app.js' });

  assert.equal(bodyClasses.has('keyboard-open'), false);

  // Focusing chat input hides dock even when Android adjustResize keeps vv.height === innerHeight.
  doc.activeElement = chatInput;
  for (const fn of docListeners.get('focusin') || []) fn({ target: chatInput });
  assert.equal(bodyClasses.has('keyboard-open'), true);

  // Blurring restores dock after focusout debounce.
  doc.activeElement = doc.body;
  for (const fn of docListeners.get('focusout') || []) fn({ target: chatInput });
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(bodyClasses.has('keyboard-open'), false);

  // visualViewport shrink (keyboard occlusion) hides dock, restoring height restores dock.
  vv.height = 460;
  for (const fn of vvListeners.get('resize') || []) fn();
  assert.equal(bodyClasses.has('keyboard-open'), true);
  assert.equal(styleProps.get('--keyboard-inset'), '340px');
  vv.height = 800;
  for (const fn of vvListeners.get('resize') || []) fn();
  assert.equal(bodyClasses.has('keyboard-open'), false);
});
