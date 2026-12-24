import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');

function loadUpdater(fetchMock, options = {}) {
  const listeners = new Map();
  const timers = options.timers || { setTimeout, clearTimeout };
  const context = { console, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout };
  if (fetchMock) context.fetch = fetchMock;
  context.window = context;
  context.window.addEventListener = (type, fn) => {
    if (type === 'ql:updater-event') listeners.set(type, fn);
  };
  vm.createContext(context);
  const code = fs.readFileSync(path.join(root, 'web/updater.js'), 'utf8');
  vm.runInContext(code, context, { filename: 'updater.js' });
  return { updater: context.PDLUpdater, listeners, window: context };
}

function text(relative) {
  return fs.readFileSync(path.join(root, relative), 'utf8');
}

test('SHA256SUMS.txt parsing and checksum verification', () => {
  const updater = loadUpdater().updater;
  const goodHash = 'a'.repeat(64);
  const otherHash = 'b'.repeat(64);
  const sums = updater.parseSha256Sums(
    `${goodHash}  quantum-lab-release.apk\n${otherHash} *dist/quantum-lab-debug.apk\n`
  );
  assert.equal(sums.get('quantum-lab-release.apk'), goodHash);
  assert.equal(sums.get('quantum-lab-debug.apk'), otherHash);

  assert.equal(updater.verifyChecksum(goodHash, goodHash.toUpperCase()).ok, true);
  assert.equal(updater.verifyChecksum(goodHash, otherHash).ok, false);
  assert.equal(updater.verifyChecksum('', goodHash).ok, false);
});

test('signing certificate comparison detects same-key vs key mismatch', () => {
  const updater = loadUpdater().updater;
  const certA = '109bba41d52e05decd46177eb5818b4a6f0c5674b9819ec92502dc74fbb7831e';
  const certB = 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff';

  assert.equal(updater.verifySigningCerts([certA], [certA.toUpperCase()]).ok, true);
  const mismatch = updater.verifySigningCerts([certA], [certB]);
  assert.equal(mismatch.ok, false);
  assert.match(mismatch.reason, /different certificate/i);
  assert.match(mismatch.reason, /uninstall required because signing key differs/);
  assert.equal(updater.verifySigningCerts([], [certA]).ok, false);
});

test('release picker prefers highest semver tag and extracts APK + SHA256SUMS.txt', () => {
  const updater = loadUpdater().updater;
  const picked = updater.pickLatestRelease([
    {
      tag_name: 'apk-latest',
      html_url: 'https://github.com/abidsheraniabro-design/quantum-lab/releases/tag/apk-latest',
      assets: [{ name: 'quantum-lab-release.apk', browser_download_url: 'https://example.com/latest.apk', size: 100 }]
    },
    {
      tag_name: 'v1.6.0',
      html_url: 'https://github.com/abidsheraniabro-design/quantum-lab/releases/tag/v1.6.0',
      assets: [
        { name: 'quantum-lab-release.apk', browser_download_url: 'https://example.com/1.6.0.apk', size: 200 },
        { name: 'SHA256SUMS.txt', browser_download_url: 'https://example.com/SHA256SUMS.txt', size: 90 }
      ]
    }
  ], '1.5.0');

  assert.equal(picked.version, '1.6.0');
  assert.equal(picked.hasUpdate, true);
  assert.equal(picked.apkUrl, 'https://example.com/1.6.0.apk');
  assert.equal(picked.sha256SumsUrl, 'https://example.com/SHA256SUMS.txt');
});

test('pickLatestRelease considers apk-latest with version in name when semver tag is older', () => {
  const updater = loadUpdater().updater;
  // apk-latest v1.5.6 APK but tag is "apk-latest", name has version
  // semver v1.5.4 is the only semver release
  const picked = updater.pickLatestRelease([
    {
      tag_name: 'apk-latest',
      name: 'Quantum Lab v1.5.6 — latest APK',
      html_url: 'https://github.com/abidsheraniabro-design/quantum-lab/releases/tag/apk-latest',
      assets: [{ name: 'quantum-lab-release.apk', browser_download_url: 'https://example.com/latest.apk', size: 100 }]
    },
    {
      tag_name: 'v1.5.4',
      html_url: 'https://github.com/abidsheraniabro-design/quantum-lab/releases/tag/v1.5.4',
      assets: [
        { name: 'quantum-lab-release.apk', browser_download_url: 'https://example.com/1.5.4.apk', size: 200 },
        { name: 'SHA256SUMS.txt', browser_download_url: 'https://example.com/SHA256SUMS.txt', size: 90 }
      ]
    }
  ], '1.5.4');

  assert.equal(picked.version, '1.5.6');
  assert.equal(picked.hasUpdate, true);
  assert.equal(picked.apkUrl, 'https://example.com/latest.apk');
});

test('pickLatestRelease prefers newer semver over apk-latest', () => {
  const updater = loadUpdater().updater;
  const picked = updater.pickLatestRelease([
    {
      tag_name: 'apk-latest',
      name: 'Quantum Lab v1.5.6 — latest APK',
      html_url: 'https://github.com/abidsheraniabro-design/quantum-lab/releases/tag/apk-latest',
      assets: [{ name: 'quantum-lab-release.apk', browser_download_url: 'https://example.com/latest.apk', size: 100 }]
    },
    {
      tag_name: 'v1.5.8',
      html_url: 'https://github.com/abidsheraniabro-design/quantum-lab/releases/tag/v1.5.8',
      assets: [
        { name: 'quantum-lab-release.apk', browser_download_url: 'https://example.com/1.5.8.apk', size: 200 },
        { name: 'SHA256SUMS.txt', browser_download_url: 'https://example.com/SHA256SUMS.txt', size: 90 }
      ]
    }
  ], '1.5.6');

  assert.equal(picked.version, '1.5.8');
  assert.equal(picked.hasUpdate, true);
  assert.equal(picked.apkUrl, 'https://example.com/1.5.8.apk');
});

test('pickLatestRelease returns up_to_date with latestVersion equal to current when versions match', () => {
  const updater = loadUpdater().updater;
  const picked = updater.pickLatestRelease([
    {
      tag_name: 'apk-latest',
      name: 'Quantum Lab v1.5.6 — latest APK',
      html_url: 'https://github.com/abidsheraniabro-design/quantum-lab/releases/tag/apk-latest',
      assets: [{ name: 'quantum-lab-release.apk', browser_download_url: 'https://example.com/latest.apk', size: 100 }]
    }
  ], '1.5.6');

  assert.equal(picked.version, '1.5.6');
  assert.equal(picked.hasUpdate, false);
});

test('checkForUpdates sets latestVersion even when up_to_date and reports newer installed', async () => {
  const fetchMock = async () => ({
    ok: true,
    json: async () => [
      {
        tag_name: 'apk-latest',
        name: 'Quantum Lab v1.5.6 — latest APK',
        html_url: 'https://github.com/abidsheraniabro-design/quantum-lab/releases/tag/apk-latest',
        assets: [{ name: 'quantum-lab-release.apk', browser_download_url: 'https://example.com/latest.apk', size: 100 }]
      },
      {
        tag_name: 'v1.5.4',
        html_url: 'https://github.com/abidsheraniabro-design/quantum-lab/releases/tag/v1.5.4',
        assets: [{ name: 'quantum-lab-release.apk', browser_download_url: 'https://example.com/1.5.4.apk', size: 200 }]
      }
    ]
  });
  const { updater } = loadUpdater(fetchMock);

  try {
    const state = await updater.checkForUpdates('1.5.4');
    assert.equal(state.status, 'available');
    assert.equal(state.latestVersion, '1.5.6');
    assert.equal(state.releaseInfo.version, '1.5.6');

    const upToDate = await updater.checkForUpdates('1.5.6');
    assert.equal(upToDate.status, 'up_to_date');
    assert.equal(upToDate.latestVersion, '1.5.6');

    // Older latest published (no apk-latest)
    const fetchMock2 = async () => ({
      ok: true,
      json: async () => [{
        tag_name: 'v1.5.0',
        html_url: 'https://github.com/abidsheraniabro-design/quantum-lab/releases/tag/v1.5.0',
        assets: [{ name: 'quantum-lab-release.apk', browser_download_url: 'https://example.com/1.5.0.apk', size: 200 }]
      }]
    });
    const { updater: updater2 } = loadUpdater(fetchMock2);
    const older = await updater2.checkForUpdates('1.5.4');
    assert.equal(older.status, 'up_to_date');
    assert.equal(older.latestVersion, '1.5.0');

    // Same version with apk-latest only
    const fetchMock3 = async () => ({
      ok: true,
      json: async () => [{
        tag_name: 'apk-latest',
        name: 'Quantum Lab v1.5.6 — latest APK',
        html_url: 'https://github.com/abidsheraniabro-design/quantum-lab/releases/tag/apk-latest',
        assets: [{ name: 'quantum-lab-release.apk', browser_download_url: 'https://example.com/latest.apk', size: 100 }]
      }]
    });
    const { updater: updater3 } = loadUpdater(fetchMock3);
    const same = await updater3.checkForUpdates('1.5.6');
    assert.equal(same.status, 'up_to_date');
    assert.equal(same.latestVersion, '1.5.6');
  } finally {
    // noop: keep for symmetry
  }
});

test('update state machine transitions cleanly across check, install, and key_mismatch', () => {
  const updater = loadUpdater().updater;
  const sm = updater.createUpdateStateMachine('1.5.0');
  const seen = [];
  sm.subscribe((s) => seen.push(s.status));

  sm.transition('checking');
  sm.transition('available', { latestVersion: '1.6.0' });
  sm.transition('downloading', { percent: 45 });
  sm.transition('verifying', { percent: 95 });
  sm.transition('key_mismatch', { message: 'Different key' });

  assert.deepEqual(seen, ['checking', 'available', 'downloading', 'verifying', 'key_mismatch']);
  assert.equal(sm.state().status, 'key_mismatch');
  sm.reset();
  assert.equal(sm.state().status, 'idle');
});

test('browser fallback path when the native updater bridge is unavailable', () => {
  const { updater } = loadUpdater();
  updater.machine.transition('available', {
    releaseInfo: {
      apkUrl: 'https://example.com/latest.apk',
      sha256SumsUrl: 'https://example.com/SHA256SUMS.txt',
      apkName: 'quantum-lab-release.apk',
      releasePageUrl: 'https://github.com/abidsheraniabro-design/quantum-lab/releases/tag/v1.6.0'
    }
  });
  const started = updater.startInstall();
  assert.equal(started, false);
  const state = updater.machine.state();
  assert.equal(state.status, 'browser_fallback');
  assert.match(state.message, /Open the release page/);
  assert.ok(state.releasePageUrl.includes('/releases/tag/'));
});

test('key mismatch state carries the actionable uninstall guidance', () => {
  const { updater } = loadUpdater();
  const certA = '109bba41d52e05decd46177eb5818b4a6f0c5674b9819ec92502dc74fbb7831e';
  const certB = 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff';
  const mismatch = updater.verifySigningCerts([certA], [certB]);
  updater.machine.transition('key_mismatch', { message: mismatch.reason });
  const state = updater.machine.state();
  assert.match(state.message, /uninstall required because signing key differs/);
});

test('native flow downloads, verifies, then hands off to the in-place installer', () => {
  const { updater, listeners, window } = loadUpdater();
  const calls = { download: [], verify: [] };
  window.PDLNative = {
    updaterCheck: (version) => JSON.stringify({ canRequestPackageInstalls: true, versionName: '1.5.6' }),
    updaterDownload: (...args) => { calls.download.push(args); return true; },
    updaterVerifyAndInstall: (releasePageUrl) => { calls.verify.push(releasePageUrl); return true; }
  };
  const releaseInfo = {
    apkUrl: 'https://example.com/latest.apk',
    sha256SumsUrl: 'https://example.com/SHA256SUMS.txt',
    apkName: 'quantum-lab-release.apk',
    releasePageUrl: 'https://github.com/abidsheraniabro-design/quantum-lab/releases/tag/v1.6.0'
  };
  updater.machine.transition('available', { releaseInfo, latestVersion: '1.6.0' });
  assert.equal(updater.startInstall(), true);
  assert.equal(updater.machine.state().status, 'downloading');
  assert.equal(calls.download.length, 1);
  assert.equal(calls.download[0][0], releaseInfo.apkUrl);
  assert.equal(calls.download[0][1], releaseInfo.sha256SumsUrl);
  assert.equal(calls.download[0][2], releaseInfo.apkName);

  const listener = listeners.get('ql:updater-event');
  assert.ok(listener, 'ql:updater-event listener registered');
  listener({ detail: { state: 'ready_to_install', message: 'Ready', percent: 96, releasePageUrl: releaseInfo.releasePageUrl } });
  const stateReady = updater.machine.state();
  assert.equal(stateReady.status, 'ready_to_install');
  assert.equal(stateReady.message, 'Ready');
  assert.equal(calls.verify.length, 1);
  assert.equal(calls.verify[0], releaseInfo.releasePageUrl);
});

test('static updater wiring: index.html, service worker, MainActivity, AppUpdater, manifest, CI', () => {
  const html = text('web/index.html');
  assert.match(html, /<script src="\.\/updater\.js"><\/script>/);
  const sw = text('web/sw.js');
  assert.match(sw, /const CACHE = 'ql-shell-v1\.6\.2'/);
  assert.match(sw, /\.\/updater\.js/);
  const activity = text('android/app/src/main/java/com/pocketdevlab/app/MainActivity.java');
  for (const method of ['updaterCheck', 'updaterDownload', 'updaterVerifyAndInstall']) {
    assert.match(activity, new RegExp(`@JavascriptInterface[\\s\\S]*?public .* ${method}\\(`));
  }
  assert.match(activity, /public String updaterCheck\(String currentVersion\)[\s\S]*?ensureAppUpdater\(\)\.checkJson\(currentVersion\);/);
  assert.match(activity, /public boolean updaterDownload\([\s\S]*?ensureAppUpdater\(\)\.download\(/);
  assert.match(activity, /public boolean updaterVerifyAndInstall\(String releasePageUrl\)[\s\S]*?ensureAppUpdater\(\)\.verifyAndInstall\(releasePageUrl\)/);
  const appUpdater = text('android/app/src/main/java/com/pocketdevlab/app/AppUpdater.java');
  assert.match(appUpdater, /PackageInstaller\.SessionParams/);
  assert.match(appUpdater, /MODE_FULL_INSTALL/);
  assert.match(appUpdater, /usesFileProviderFallback\(\)/);
  assert.match(appUpdater, /FileProvider\.getUriForFile/);
  assert.match(appUpdater, /uninstall required because signing key differs/);
  assert.match(appUpdater, /boolean download\(/);
  assert.match(appUpdater, /boolean verifyAndInstall\(/);
  const manifest = text('android/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /android\.permission\.REQUEST_INSTALL_PACKAGES/);
  const workflow = text('.github/workflows/android.yml');
  assert.match(workflow, /109bba41d52e05decd46177eb5818b4a6f0c5674b9819ec92502dc74fbb7831e/);
  assert.match(workflow, /sha256sum \*\.apk > SHA256SUMS\.txt/);
  const settings = text('web/settings.js');
  assert.match(settings, /id="updaterInstallBtn"/);
  assert.match(settings, /id="updaterInstallNowBtn"/);
  assert.match(settings, /data-set-action="updater-install-now"/);
  assert.match(settings, /case 'updater-install-now': window\.PDLUpdater\?\.verifyAndInstall\?\.\(\); break;/);
  assert.match(settings, /data-set-action="updater-permission"/);
});

function createFakeTimers() {
  const scheduled = new Map();
  let nextId = 1;
  return {
    setTimeout(fn, delay) {
      const id = nextId++;
      scheduled.set(id, { fn, delay });
      return id;
    },
    clearTimeout(id) { scheduled.delete(id); },
    pending() { return [...scheduled.values()]; },
    runNext() {
      const first = scheduled.entries().next().value;
      if (!first) return null;
      const [id, timer] = first;
      scheduled.delete(id);
      timer.fn();
      return timer.delay;
    }
  };
}

test('Android 13+ install receiver is exported and launches STATUS_PENDING_USER_ACTION on UI thread', () => {
  const appUpdater = text('android/app/src/main/java/com/pocketdevlab/app/AppUpdater.java');
  assert.match(appUpdater, /Context\.RECEIVER_EXPORTED/);
  assert.doesNotMatch(appUpdater, /Context\.RECEIVER_NOT_EXPORTED/);
  assert.match(appUpdater, /Build\.VERSION\.SDK_INT >= 33[\s\S]{0,600}Context\.RECEIVER_EXPORTED/);
  assert.match(appUpdater, /PackageInstaller\.STATUS_PENDING_USER_ACTION/);
  assert.match(appUpdater, /Intent\.EXTRA_INTENT, Intent\.class/);
  assert.match(appUpdater, /FLAG_ACTIVITY_NEW_TASK/);
  assert.match(appUpdater, /activity\.runOnUiThread\(\(\) -> \{/);
  assert.match(appUpdater, /Log\.i\(TAG, "PackageInstaller callback status=" \+ status \+ " message=" \+ message\)/);
  assert.match(appUpdater, /STATUS_PENDING_USER_ACTION without EXTRA_INTENT/);
  assert.match(appUpdater, /Android did not provide the install confirmation dialog/);
  assert.match(appUpdater, /INSTALL_CALLBACK_TIMEOUT_MS = 20_000L/);
  assert.match(appUpdater, /No Android install dialog appeared within 20 seconds/);
});

test('PackageInstaller write stream is closed before session.commit (no "Files still open")', () => {
  const appUpdater = text('android/app/src/main/java/com/pocketdevlab/app/AppUpdater.java');
  assert.match(appUpdater, /session\.fsync\(out\);\s*}\s*Intent callbackIntent[\s\S]*?session\.commit\(pi\.getIntentSender\(\)\)/);
  assert.match(appUpdater, /session\.abandon\(\)/);
  assert.match(appUpdater, /payload\.put\("pendingVerified", hasPendingVerifiedApk\(\)\)/);
});

test('ready_to_install resets stale download-job state and pending APK enables manual install', () => {
  const { updater, listeners, window } = loadUpdater();
  const verifyCalls = [];
  window.PDLNative = {
    updaterCheck: () => JSON.stringify({ canRequestPackageInstalls: true }),
    updaterDownload: () => true,
    updaterVerifyAndInstall: (url) => { verifyCalls.push(url); return true; }
  };
  let resets = 0;
  const tracker = {
    totalBytes: 999,
    receivedBytes: 500,
    reset() { resets += 1; this.totalBytes = null; this.receivedBytes = 0; }
  };
  updater.setDownloadTracker(tracker);
  updater.machine.transition('downloading', { downloadJobActive: true, percent: 42 });
  const listener = listeners.get('ql:updater-event');
  listener({ detail: {
    state: 'ready_to_install',
    message: 'Verified',
    percent: 96,
    pendingVerified: true,
    releasePageUrl: 'https://github.com/abidsheraniabro-design/quantum-lab/releases/tag/v1.6.0'
  } });
  const state = updater.machine.state();
  assert.equal(resets, 1);
  assert.equal(state.downloadJobActive, false);
  assert.equal(state.pendingVerifiedApk, true);
  assert.equal(state.status, 'ready_to_install');
  assert.equal(verifyCalls.length, 1, 'auto handoff still calls native verifyAndInstall');
});

test('install callback timeout surfaces error + release page fallback and manual Install now retries', () => {
  const timers = createFakeTimers();
  const { updater, listeners, window } = loadUpdater(undefined, { timers });
  const verifyCalls = [];
  window.PDLNative = {
    updaterCheck: () => JSON.stringify({ canRequestPackageInstalls: true }),
    updaterDownload: () => true,
    updaterVerifyAndInstall: (url) => { verifyCalls.push(url); return true; }
  };
  const releasePageUrl = 'https://github.com/abidsheraniabro-design/quantum-lab/releases/tag/v1.6.0';
  const listener = listeners.get('ql:updater-event');
  listener({ detail: { state: 'ready_to_install', message: 'Ready', percent: 96, pendingVerified: true, releasePageUrl } });
  assert.equal(verifyCalls.length, 1);
  listener({ detail: { state: 'installing', message: 'Starting package installer…', percent: 98, pendingVerified: true, releasePageUrl } });
  assert.equal(timers.pending().length, 1);
  assert.equal(timers.pending()[0].delay, 20000);
  timers.runNext();
  const timedOut = updater.machine.state();
  assert.equal(timedOut.status, 'error');
  assert.match(timedOut.message, /within 20 seconds/);
  assert.match(timedOut.message, /Open release page|open the release page/);
  assert.equal(timedOut.releasePageUrl, releasePageUrl);
  assert.equal(timedOut.pendingVerifiedApk, true);

  const retried = updater.verifyAndInstall();
  assert.equal(retried, true);
  assert.equal(verifyCalls.length, 2);
  assert.equal(updater.machine.state().status, 'installing');
  assert.equal(timers.pending().length, 1);

  listener({ detail: { state: 'installing', message: 'Android install dialog opened.', percent: 99, awaitingUser: true, pendingVerified: true, releasePageUrl } });
  assert.equal(timers.pending().length, 0, 'user-action dialog cancels callback timeout');
});

test('DownloadTracker.reset aborts an in-flight HEAD check and clears stale flags', async () => {
  const code = text('web/download-tracker.js');
  let aborted = false;
  const context = {
    console,
    setTimeout,
    clearTimeout,
    crypto: { randomUUID: () => 'test-id' },
    AbortController,
    fetch: (url, options) => new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => {
        aborted = true;
        reject(new Error('aborted'));
      });
    })
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(code, context, { filename: 'download-tracker.js' });
  const tracker = new context.PDLDownloadTracker.DownloadTracker({});
  tracker.totalBytes = 999;
  tracker.receivedBytes = 123;
  const pending = tracker.checkSize('https://example.com/quantum-lab-release.apk');
  assert.equal(tracker.state, 'checking_size');
  tracker.reset();
  await pending;
  assert.equal(aborted, true);
  assert.equal(tracker.state, 'idle');
  assert.equal(tracker.totalBytes, null);
  assert.equal(tracker.receivedBytes, 0);
});
