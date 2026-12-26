import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function text(relative) {
  return readFileSync(join(root, relative), 'utf8');
}

test('settings hub is wired into the shell', () => {
  const html = text('web/index.html');
  assert.match(html, /src="\.\/settings\.js"/);
  assert.match(html, /id="themeBtn" aria-label="Open settings"/);
  assert.match(html, /data-action="settings"/);
  assert.match(html, /data-drawer-nav="settings"/);
  assert.match(html, /Settings &amp; Preferences/);

  const settings = text('web/settings.js');
  assert.match(settings, /window\.PDLSettings = \{/);
  assert.match(settings, /function open\(sectionId = 'main'\)/);
  assert.match(settings, /function gateCommand/);
  assert.match(settings, /function expandSlash/);
  assert.match(settings, /function contextPrompt/);
});

test('all AntiGem-style sections are registered', () => {
  const settings = text('web/settings.js');
  const ids = [
    'themes', 'appearance', 'servers', 'proxy', 'mcp', 'github', 'adb', 'android-automation',
    'agents', 'antigravity', 'agy-cli', 'claude', 'claude-page', 'opencode', 'opencode-page',
    'plugins', 'slash', 'skills', 'terminal', 'commands', 'diagnostics',
    'backups', 'data-protection', 'jarvis', 'termux', 'termux-api', 'x11', 'rea',
    'android-dev', 'changelog', 'about'
  ];
  for (const id of ids) {
    assert.match(settings, new RegExp(`id: '${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'`), `section ${id} is registered`);
  }
  const palettes = settings.match(/palette\('[^']+', '(?:light|dark)'/g) || [];
  assert.equal(palettes.length, 25, '25 built-in palettes');
});

test('preferences are real and persisted locally', () => {
  const settings = text('web/settings.js');
  assert.match(settings, /const PREFS_KEY = 'pdl\.prefs\.v1'/);
  assert.match(settings, /localStorage\.setItem\(PREFS_KEY/);
  assert.match(settings, /chatScale/);
  assert.match(settings, /slashCommands/);
  assert.match(settings, /mcpServers/);
  assert.match(settings, /permissions: \{/);
  assert.match(settings, /jarvis: \{/);
});

test('chat and terminal consume the preferences', () => {
  const chat = text('web/chat.js');
  assert.match(chat, /PDLSettings\?\.expandSlash/);
  assert.match(chat, /PDLSettings\?\.contextPrompt/);
  assert.match(chat, /PDLSettings\?\.gateCommand/);
  assert.match(chat, /pdl:assistant-complete/);

  const terminal = text('web/terminal.js');
  assert.match(terminal, /applyDisplayPrefs/);
  assert.match(terminal, /saveBackend/);
  assert.match(terminal, /terminalTheme/);

  const agents = text('web/agents.js');
  assert.match(agents, /PDLSettings\?\.prefs\?\.\(\)\.agents/);
});

test('native Android settings actions are safely bridged', () => {
  const settings = text('web/settings.js');
  assert.match(settings, /openNativeSettings\('accessibility'\)/);
  assert.match(settings, /openNativeSettings\('wireless'\)/);
  const activity = text('android/app/src/main/java/com/pocketdevlab/app/MainActivity.java');
  assert.match(activity, /openSystemSettings\(String page\)/);
  assert.match(activity, /ACTION_ACCESSIBILITY_SETTINGS/);
  assert.match(activity, /ACTION_APPLICATION_DEVELOPMENT_SETTINGS/);
  assert.match(activity, /ACTION_WIRELESS_SETTINGS/);
});

test('Android development toolchain and APK install flow are wired', () => {
  const settings = text('web/settings.js');
  for (const tool of ['Java (JDK 17)', 'Kotlin', 'Gradle', 'Android SDK', 'Flutter SDK', 'React Native', 'C / C++', 'Python', 'HTML / CSS / JavaScript']) {
    assert.match(settings, new RegExp(tool.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  assert.match(settings, /installApkBytes/);
  assert.match(settings, /data-set-action="choose-apk"/);
  const vault = text('web/vault.js');
  assert.match(vault, /function installApkBytes/);
  const activity = text('android/app/src/main/java/com/pocketdevlab/app/MainActivity.java');
  assert.match(activity, /public boolean installApk\(/);
  assert.match(activity, /FileProvider\.getUriForFile/);
});

test('chat has Antigem-style top bar, agent chips, control pills and composer controls', () => {
  const html = text('web/index.html');
  assert.match(html, /id="aiUsagePill"/);
  assert.match(html, /id="aiPlanBtn"/);
  assert.match(html, /id="aiAllowAllBtn"/);
  assert.match(html, /id="aiEffortBtn"/);
  assert.match(html, /id="aiThinkingBtn"/);
  assert.match(html, /id="aiNewChat"/);
  assert.match(html, /id="aiTopProject"/);
  assert.match(html, /id="aiTopStatusDot"/);
  assert.match(html, /id="aiTopStatusText"/);
  for (const chip of ['antigravity', 'claude', 'opencode', 'codex', 'deepseek']) {
    assert.match(html, new RegExp(`data-agent-chip="${chip}"`));
  }
  assert.match(html, /id="aiAttachBtn"/);
  assert.match(html, /id="aiAttachInput"/);
  assert.match(html, /id="aiAttachPreview"/);
  assert.match(html, /id="aiComposerModel"/);
  assert.match(html, /id="aiMicBtn"/);
  const chat = text('web/chat.js');
  assert.match(chat, /contextUsage/);
  assert.match(chat, /openReasoningPicker/);
  assert.match(chat, /openPromptPicker/);
  assert.match(chat, /openEffortPicker/);
  assert.match(chat, /Plan mode is enabled/);
  assert.match(chat, /Do not reveal hidden chain-of-thought/);
  assert.match(chat, /allowAll/);
  assert.match(chat, /thinking/);
  assert.match(chat, /effort/);
});

test('Google login uses the supported Gemini CLI browser flow', () => {
  const chat = text('web/chat.js');
  assert.match(chat, /data-connect-harness/);
  assert.match(chat, /signInHarness\(providerId\)/);
  const gmail = text('web/gmail.js');
  assert.match(gmail, /connectGeminiWithGoogle/);
  assert.match(gmail, /official Gemini CLI/);
  const harness = text('web/harnesses.js');
  assert.match(harness, /oauth-personal/);
  assert.match(harness, /credentials will be cached locally|authenticated and Ready/);
});

test('updates notify old installed versions', () => {
  const app = text('web/app.js');
  assert.match(app, /const APP_VERSION = '1\.8\.0'/);
  assert.match(app, /localStorage\.getItem\(APP_VERSION_KEY\)/);
  assert.match(app, /notifyAppUpdate/);
  assert.match(app, /serviceWorker\.register\('\.\/sw\.js'\)\.then\(watchServiceWorker\)/);
  const sw = text('web/sw.js');
  assert.match(sw, /ql-shell-v1\.8\.0/);
  const activity = text('android/app/src/main/java/com/pocketdevlab/app/MainActivity.java');
  assert.match(activity, /public boolean notifyAppUpdate\(/);
  assert.match(activity, /NotificationChannel/);
});

test('service worker and version stay in sync', () => {
  const sw = text('web/sw.js');
  assert.match(sw, /ql-shell-v1\.8\.0/);
  assert.match(sw, /\.\/settings\.js/);

  const pkg = JSON.parse(text('package.json'));
  assert.equal(pkg.version, '1.8.0');
  const gradle = text('android/app/build.gradle');
  assert.match(gradle, /versionName '1\.8\.0'/);
  assert.match(pkg.scripts.test, /settings\.test\.mjs/);
});

test('per-agent settings rows render all 5 circular SVG icons', () => {
  const settings = text('web/settings.js');
  assert.match(settings, /function agentRowIcon/);
  assert.match(settings, /QLAgentIcons\?\.resolveId/);
  for (const id of ['antigravity', 'claude', 'opencode', 'codex', 'deepseek']) {
    assert.match(settings, new RegExp(`id: '${id}'`), `settings registers ${id} row`);
  }
});
