import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, existsSync, openSync, readSync, closeSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assets = join(root, 'android/app/src/main/assets/linux');

function read(relative) {
  return readFileSync(join(root, relative));
}

function text(relative) {
  return readFileSync(join(root, relative), 'utf8');
}

function assertAarch64Elf(relative) {
  const file = join(assets, relative);
  assert.ok(existsSync(file), `${relative} exists`);
  const data = readFileSync(file);
  assert.deepEqual([...data.subarray(0, 4)], [0x7f, 0x45, 0x4c, 0x46], `${relative} is an ELF`);
  assert.equal(data[4], 2, `${relative} is 64-bit`);
  assert.equal(data[5], 1, `${relative} is little-endian`);
  assert.equal(data.readUInt16LE(18), 183, `${relative} targets AArch64`);
}

test('bundled Linux assets are present and executable-ready', () => {
  assertAarch64Elf('bin/proot');
  assertAarch64Elf('bin/pdlpty');
  assertAarch64Elf('libexec/proot/loader');
  assertAarch64Elf('lib/libtalloc.so.2');
  assertAarch64Elf('lib/libandroid-shmem.so');

  const bootstrap = join(assets, 'bootstrap.tar.xz');
  assert.ok(existsSync(bootstrap), 'bootstrap.tar.xz exists');
  assert.ok(statSync(bootstrap).size > 40 * 1024 * 1024, 'bootstrap is a real userland');
  const fd = openSync(bootstrap, 'r');
  const magic = Buffer.alloc(6);
  try {
    readSync(fd, magic, 0, 6, 0);
  } finally {
    closeSync(fd);
  }
  assert.deepEqual([...magic], [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00], 'bootstrap is XZ');
});

test('Android build keeps the runtime usable', () => {
  const gradle = text('android/app/build.gradle');
  assert.match(gradle, /targetSdk 28/);
  assert.match(gradle, /noCompress \+= \['xz', 'so', 'bin'\]/);
  assert.match(gradle, /org\.tukaani:xz:1\.9/);
  assert.match(gradle, /versionName '1\.6\.3'/);

  const manifest = text('android/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /android\.permission\.INTERNET/);
  assert.doesNotMatch(manifest, /com\.termux/);
});

test('the WebView bridge exposes the real Linux terminal', () => {
  const terminal = text('web/terminal.js');
  for (const method of ['linuxStatus', 'linuxInstall', 'linuxStart', 'linuxWrite', 'linuxResize', 'linuxStop', 'linuxRunCommand']) {
    assert.ok(terminal.includes(method), `terminal.js uses ${method}`);
  }
  assert.match(terminal, /window\.PDLLinux = \{ onEvent: onNativeEvent \}/);
  assert.match(terminal, /runCommand/);

  const html = text('web/index.html');
  assert.match(html, /id="termLinuxBtn"/);
  assert.match(html, /Ubuntu 24\.04/);

  const activity = text('android/app/src/main/java/com/pocketdevlab/app/MainActivity.java');
  for (const method of ['linuxStart', 'linuxWrite', 'linuxRunCommand']) {
    assert.ok(activity.includes(method), `MainActivity bridges ${method}`);
  }
});

test('AI replies can execute commands through the terminal', () => {
  const ui = text('web/chat-ui.js');
  assert.match(ui, /data-run-code/);
  assert.match(ui, /runnable/);

  const chat = text('web/chat.js');
  assert.match(chat, /data-run-code/);
  assert.match(chat, /runChatCommand/);
  assert.match(chat, /\/run/);
  assert.match(chat, /fenced ```run block/);
});

test('third-party runtime licensing is documented', () => {
  const notices = text('THIRD_PARTY_NOTICES.md');
  for (const name of ['Ubuntu Base', 'PRoot', 'Node.js', 'libandroid-shmem', 'talloc']) {
    assert.ok(notices.includes(name), `notices mention ${name}`);
  }
});

test('Quantum Lab branding, chat-first drawer shell, and 1-tap Gmail bridge are wired', () => {
  const stringsXml = text('android/app/src/main/res/values/strings.xml');
  assert.match(stringsXml, /Quantum Lab/);

  const manifest = JSON.parse(text('web/manifest.webmanifest'));
  assert.equal(manifest.name, 'Quantum Lab');
  assert.equal(manifest.short_name, 'Quantum Lab');

  const html = text('web/index.html');
  assert.match(html, /<title>Quantum Lab<\/title>/);
  assert.match(html, /class="view is-active" id="view-ai"/);
  assert.match(html, /id="menuDrawerBtn"/);
  assert.match(html, /id="chatDrawerWrap"/);
  assert.match(html, /id="drawerChatList"/);
  assert.match(html, /id="drawerNewChatBtn"/);
  assert.match(html, /id="aiComposerDock"/);
  assert.match(html, /src="\.\/gmail\.js"/);

  const activity = text('android/app/src/main/java/com/pocketdevlab/app/MainActivity.java');
  for (const symbol of ['connectGmailAccount', 'getGmailAccount', 'disconnectGmailAccount', 'peekApiKeyClipboard', 'newChooseAccountIntent', 'linuxRunStreamCommand', 'linuxEnvStatus', 'openBrowserUrl']) {
    assert.ok(activity.includes(symbol), `MainActivity includes ${symbol}`);
  }

  assert.match(html, /src="\.\/harnesses\.js"/);
  const providersJs = text('web/providers.js');
  for (const id of ['gemini-cli', 'codex-cli', 'claude-cli', 'opencode-cli']) {
    assert.ok(providersJs.includes(`id: '${id}'`), `providers.js includes harness ${id}`);
  }
});
