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
  includes(service, 'wakeLock.acquire();', 'wake lock must be acquired');
  includes(service, 'wakeLock.release();', 'wake lock must be released');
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

test('version strings are 1.5.6', () => {
  const pkg = JSON.parse(text('package.json'));
  assert.equal(pkg.version, '1.5.6');
  includes(text('android/app/build.gradle'), "versionName '1.5.6'");
  includes(text('web/app.js'), "const APP_VERSION = '1.5.6'");
  includes(text('web/settings.js'), "const APP_VERSION = '1.5.6'");
  includes(text('web/sw.js'), "const CACHE = 'ql-shell-v1.5.6'");
  includes(text('web/index.html'), 'v1.5.6');
  includes(pkg.scripts.test, 'mobile-optimization.test.mjs');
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
