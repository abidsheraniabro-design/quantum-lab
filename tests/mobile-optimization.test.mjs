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

test('version strings are 1.5.5', () => {
  const pkg = JSON.parse(text('package.json'));
  assert.equal(pkg.version, '1.5.5');
  includes(text('android/app/build.gradle'), "versionName '1.5.5'");
  includes(text('web/app.js'), "const APP_VERSION = '1.5.5'");
  includes(text('web/settings.js'), "const APP_VERSION = '1.5.5'");
  includes(text('web/sw.js'), "const CACHE = 'ql-shell-v1.5.5'");
  includes(text('web/index.html'), 'v1.5.5');
  includes(pkg.scripts.test, 'mobile-optimization.test.mjs');
});
