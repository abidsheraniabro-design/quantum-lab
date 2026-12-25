import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function makeElement(id = '') {
  const listeners = new Map();
  const el = {
    id,
    hidden: false,
    innerHTML: '',
    textContent: '',
    onclick: null,
    dataset: {},
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    closest: () => null,
    _listeners: listeners
  };
  return el;
}

function bootAccounts({
  env = { available: true, linuxInstalled: true },
  providerStates = {},
  discovered = {},
  discoverImpl = null,
  gmail = { connected: false },
  activeAuthId = '',
  hasNative = true
} = {}) {
  const elements = new Map([
    ['sheetWrap', makeElement('sheetWrap')],
    ['sheetTitle', makeElement('sheetTitle')],
    ['sheetBody', makeElement('sheetBody')],
    ['drawerAccountAvatars', makeElement('drawerAccountAvatars')],
    ['drawerAccountsSub', makeElement('drawerAccountsSub')],
    ['profileAccountAvatars', makeElement('profileAccountAvatars')]
  ]);
  elements.get('sheetWrap').hidden = true;

  const docListeners = new Map();
  const winListeners = new Map();
  const calls = {
    signInHarness: [],
    signOutHarness: [],
    signOutProvider: [],
    openProviderSheet: [],
    openSettings: [],
    discover: [],
    notifications: []
  };

  const document = {
    querySelector: (sel) => (sel && sel.startsWith('#') ? elements.get(sel.slice(1)) || null : null),
    addEventListener: (type, fn) => {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    }
  };

  const context = {
    console,
    setTimeout,
    clearTimeout,
    Promise,
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    document,
    addEventListener: (type, fn) => {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatchEvent: (event) => {
      for (const fn of winListeners.get(event.type) || []) fn(event);
      return true;
    },
    PDLShell: {
      openSheet: (title, html) => {
        elements.get('sheetWrap').hidden = false;
        elements.get('sheetTitle').textContent = title;
        elements.get('sheetBody').innerHTML = html;
      },
      closeSheet: () => {
        elements.get('sheetWrap').hidden = true;
      }
    },
    PDLNative: hasNative ? { linuxDiscoverCli: () => '{}' } : null,
    PDLNotify: (msg) => { calls.notifications.push(msg); },
    PDLGmail: { getAccount: () => gmail },
    PDLProviders: {
      getProviderState: (id) => providerStates[id] || { id, connected: false },
      saveConfig: (id, patch) => {
        providerStates[id] = { ...(providerStates[id] || { id }), ...patch };
      },
      signOutProvider: async (id) => {
        calls.signOutProvider.push(id);
        providerStates[id] = { ...(providerStates[id] || { id }), connected: false };
      }
    },
    PDLStudios: {
      openProviderSheet: (id) => { calls.openProviderSheet.push(id); }
    },
    PDLSettings: {
      open: (section) => { calls.openSettings.push(section); }
    },
    PDLCliBridge: {
      getCachedDiscovery: (id) => discovered[id] || null,
      discover: async (id) => {
        calls.discover.push(id);
        if (discoverImpl) {
          const info = await discoverImpl(id);
          if (info) discovered[id] = info;
          return info;
        }
        return discovered[id] || null;
      }
    },
    QLHarnesses: {
      getEnvStatus: () => env,
      getActiveAuthId: () => activeAuthId,
      signInHarness: async (id, opts) => { calls.signInHarness.push({ id, opts }); },
      signOutHarness: async (id, opts) => {
        calls.signOutHarness.push({ id, opts });
        if (id === 'claude-cli') env.claudeAuthed = false;
        if (id === 'agy-cli') env.agyAuthed = false;
        if (id === 'codex-cli') env.codexAuthed = false;
        if (id === 'opencode-cli') env.opencodeCli = false;
        providerStates[id] = { ...(providerStates[id] || { id }), connected: false };
      }
    }
  };
  context.window = context;

  vm.createContext(context);
  vm.runInContext(read('web/agent-icons.js'), context, { filename: 'web/agent-icons.js' });
  vm.runInContext(read('web/accounts.js'), context, { filename: 'web/accounts.js' });
  return { context, accounts: context.QLAccounts, elements, calls, env, providerStates, discovered, docListeners };
}

test('accounts sheet renders ready, auth_required, not_installed, version chips and omits fake quota', () => {
  const ui = bootAccounts({
    env: {
      available: true,
      linuxInstalled: true,
      agyCli: true,
      agyAuthed: true,
      claudeCli: true,
      claudeAuthed: false,
      opencodeCli: false,
      codexCli: true,
      codexAuthed: true,
      cliAccounts: {
        'agy-cli': {
          email: 'very.long.developer.account.name+testing@example-enterprise-domain.com',
          quota: 'Antigravity Starter Quota'
        },
        'codex-cli': {
          email: 'codex-user@example.com'
        }
      }
    },
    discovered: {
      'agy-cli': { version: '1.5.28', path: '/root/.local/bin/agy' },
      'claude-cli': { version: '2.1.329 (Claude Code)', path: '/root/.npm-global/bin/claude' },
      'codex-cli': { version: 'codex-cli 0.170.0', path: '/root/.npm-global/bin/codex' }
    },
    providerStates: {
      'agy-cli': { id: 'agy-cli', connected: true },
      'claude-cli': { id: 'claude-cli', connected: false },
      'opencode-cli': { id: 'opencode-cli', connected: false },
      'codex-cli': { id: 'codex-cli', connected: true },
      deepseek: { id: 'deepseek', connected: false }
    }
  });

  const snap = ui.accounts.getAccountsSnapshot();
  assert.deepEqual(JSON.parse(JSON.stringify(snap.map((a) => [a.id, a.status]))), [
    ['agy-cli', 'ready'],
    ['claude-cli', 'auth_required'],
    ['opencode-cli', 'not_installed'],
    ['codex-cli', 'ready'],
    ['deepseek', 'auth_required']
  ]);

  assert.equal(snap[0].cliVersion, '1.5.28');
  assert.equal(snap[1].cliVersion, '2.1.329');
  assert.equal(snap[2].cliVersion, '');
  assert.equal(snap[3].cliVersion, '0.170.0');
  assert.equal(snap[4].cliVersion, '');

  const html = ui.accounts.renderSheetHtml(snap);
  // Real quota shown only for agy-cli where provided; never fabricated for others.
  assert.match(html, /Antigravity Starter Quota/);
  assert.doesNotMatch(html, /Pro \/ Max \/ API|Free \/ Plus|Open source/);

  // Real CLI version chips rendered, DeepSeek stays honest as API provider.
  assert.match(html, /CLI 1\.5\.28/);
  assert.match(html, /CLI 2\.1\.329/);
  assert.match(html, /CLI 0\.170\.0/);
  assert.match(html, /API provider · BYOK/);

  // Status labels & actions per state.
  assert.match(html, /data-account-card="agy-cli" data-account-status="ready"/);
  assert.match(html, /data-account-card="claude-cli" data-account-status="auth_required"/);
  assert.match(html, /data-account-card="opencode-cli" data-account-status="not_installed"/);
  assert.match(html, /data-account-signout="agy-cli"/);
  assert.match(html, /data-account-signin="claude-cli"/);
  assert.match(html, /data-account-signin="opencode-cli"[^>]*>Install &amp; Sign in/);
  assert.match(html, /data-account-signin="deepseek"/);

  // Switch button omitted when multi-account switching is not implemented.
  assert.doesNotMatch(html, /data-account-switch=/);

  // Long email placed in single-line ellipsis class.
  assert.match(html, /class="acct-email" title="very\.long\.developer\.account\.name\+testing@example-enterprise-domain\.com"/);
});

test('Switch button appears only when multi-account switching is available', () => {
  const ui = bootAccounts({
    env: { available: true, linuxInstalled: true, claudeCli: true, claudeAuthed: true },
    providerStates: {
      'claude-cli': {
        id: 'claude-cli',
        connected: true,
        accounts: [{ email: 'a@example.com' }, { email: 'b@example.com' }]
      }
    }
  });
  const html = ui.accounts.renderSheetHtml();
  assert.match(html, /data-account-switch="claude-cli"/);
});

test('Sign in, Sign out, and Settings actions call real handlers and refresh state', async () => {
  const ui = bootAccounts({
    env: {
      available: true,
      linuxInstalled: true,
      agyCli: true,
      agyAuthed: true,
      claudeCli: true,
      claudeAuthed: false
    },
    providerStates: {
      'agy-cli': { id: 'agy-cli', connected: true },
      'claude-cli': { id: 'claude-cli', connected: false },
      deepseek: { id: 'deepseek', connected: true }
    }
  });

  ui.accounts.open();
  assert.equal(ui.elements.get('sheetWrap').hidden, false);
  assert.equal(ui.elements.get('sheetTitle').textContent, 'Accounts');

  // Sign in for CLI delegates to QLHarnesses.signInHarness
  await ui.accounts.signIn('claude-cli');
  assert.equal(ui.calls.signInHarness.length, 1);
  assert.equal(ui.calls.signInHarness[0].id, 'claude-cli');

  // Sign out for CLI calls QLHarnesses.signOutHarness({ reopen: false }) and re-renders sheet
  await ui.accounts.signOut('agy-cli');
  assert.deepEqual(JSON.parse(JSON.stringify(ui.calls.signOutHarness)), [{ id: 'agy-cli', opts: { reopen: false } }]);
  assert.match(ui.elements.get('sheetBody').innerHTML, /data-account-card="agy-cli" data-account-status="auth_required"/);

  // Sign out for DeepSeek calls PDLProviders.signOutProvider and updates sheet
  await ui.accounts.signOut('deepseek');
  assert.deepEqual(ui.calls.signOutProvider, ['deepseek']);
  assert.match(ui.elements.get('sheetBody').innerHTML, /data-account-card="deepseek" data-account-status="auth_required"/);

  // Settings routes CLIs to their per-agent settings section and DeepSeek to provider sheet
  ui.accounts.openSettings('claude-cli');
  ui.accounts.openSettings('agy-cli');
  ui.accounts.openSettings('deepseek');
  assert.deepEqual(ui.calls.openSettings, ['claude', 'agy-cli']);
  assert.deepEqual(ui.calls.openProviderSheet, ['deepseek']);
});

test('opening sheet triggers non-blocking discovery refresh and handles unavailable/failing CLIs gracefully', async () => {
  let resolveDiscover;
  const discoverGate = new Promise((resolve) => { resolveDiscover = resolve; });
  const ui = bootAccounts({
    env: { available: true, linuxInstalled: true, opencodeCli: true, claudeCli: false },
    discoverImpl: async (id) => {
      if (id === 'opencode-cli') {
        await discoverGate;
        return { id, version: 'v2.6.7', path: '/root/.opencode/bin/opencode' };
      }
      throw new Error("/usr/bin/env: 'claude': No such file or directory");
    }
  });

  // open() returns immediately without blocking on async discovery.
  ui.accounts.open();
  assert.equal(ui.elements.get('sheetTitle').textContent, 'Accounts');
  assert.doesNotMatch(ui.elements.get('sheetBody').innerHTML, /CLI v2\.6\.7/);

  resolveDiscover();
  await ui.accounts.refreshDiscovery({ onlyIfOpen: true });
  assert.match(ui.elements.get('sheetBody').innerHTML, /CLI v2\.6\.7/);
  assert.doesNotMatch(ui.elements.get('sheetBody').innerHTML, /ENOENT|\/usr\/bin\/env/);

  // Also safe when native bridge is unavailable.
  const noNative = bootAccounts({ hasNative: false, env: { available: false, linuxInstalled: false } });
  noNative.accounts.open();
  await noNative.accounts.refreshDiscovery({ force: true, onlyIfOpen: true });
  assert.equal(noNative.elements.get('sheetTitle').textContent, 'Accounts');
});

test('5 agent SVG icons render in accounts sheet & drawer-bottom trigger opens sheet (no bottom-dock accounts)', () => {
  const html = read('web/index.html');
  const tabbar = html.slice(html.indexOf('<nav class="tabbar"'), html.indexOf('</nav>', html.indexOf('<nav class="tabbar"')));
  assert.doesNotMatch(tabbar, /dockAccountsBtn|dockAccountAvatars|data-open-accounts/);
  assert.match(html, /id="topAccountsBtn"[^>]*data-open-accounts/);
  assert.match(html, /id="profileAccountAvatars"/);
  assert.match(html, /id="drawerAccountsBtn"[^>]*data-open-accounts/);
  assert.match(html, /id="drawerAccountAvatars"/);
  assert.match(html, /src="\.\/agent-icons\.js"/);
  assert.match(html, /src="\.\/accounts\.js"/);

  const sw = read('web/sw.js');
  assert.match(sw, /\.\/agent-icons\.js/);
  assert.match(sw, /\.\/accounts\.js/);

  const css = read('web/styles.css');
  const emailRule = css.slice(css.indexOf('.acct-email {'), css.indexOf('.acct-avatar-wrap {'));
  assert.match(emailRule, /white-space:\s*nowrap;/);
  assert.match(emailRule, /overflow:\s*hidden;/);
  assert.match(emailRule, /text-overflow:\s*ellipsis;/);
  const idTextRule = css.slice(css.indexOf('.acct-id-text {'), css.indexOf('.acct-id-text strong'));
  assert.match(idTextRule, /min-width:\s*0;/);

  const settings = read('web/settings.js');
  assert.match(settings, /case 'open-accounts'/);
  assert.match(settings, /data-set-action="open-accounts"/);

  const cliBridgeJava = read('android/app/src/main/java/com/pocketdevlab/app/linux/CliBridge.java');
  assert.match(cliBridgeJava, /bins\.put\("agy-cli",\s*"agy"\)/);

  const linuxManagerJava = read('android/app/src/main/java/com/pocketdevlab/app/linux/LinuxManager.java');
  assert.match(linuxManagerJava, /json\.put\("cliAccounts",\s*collectCliAccounts\(rootfs\)\)/);

  const ui = bootAccounts({
    env: { available: true, linuxInstalled: true, agyCli: true, agyAuthed: true },
    providerStates: {
      'agy-cli': { id: 'agy-cli', connected: true },
      deepseek: { id: 'deepseek', connected: true }
    }
  });
  const sheetHtml = ui.accounts.renderSheetHtml();
  for (const canonical of ['antigravity', 'claude', 'opencode', 'codex', 'deepseek']) {
    assert.match(sheetHtml, new RegExp(`data-agent-svg="${canonical}"`), `accounts sheet renders ${canonical} icon`);
  }
  ui.accounts.renderDockAvatars();
  const drawerHtml = ui.elements.get('drawerAccountAvatars').innerHTML;
  for (const canonical of ['antigravity', 'claude', 'opencode', 'codex', 'deepseek']) {
    assert.match(drawerHtml, new RegExp(`data-agent-svg="${canonical}"`), `drawer bottom avatars render ${canonical} icon`);
  }
  assert.equal(ui.elements.get('drawerAccountsSub').textContent, '2 of 5 ready');

  // Clicking the drawer-bottom trigger opens the Accounts Sheet.
  const clickHandlers = ui.docListeners.get('click') || [];
  assert.ok(clickHandlers.length >= 1);
  clickHandlers[0]({ target: { closest: (sel) => (sel === '[data-open-accounts]' ? { id: 'drawerAccountsBtn' } : null) } });
  assert.equal(ui.elements.get('sheetWrap').hidden, false);
  assert.equal(ui.elements.get('sheetTitle').textContent, 'Accounts');
});
