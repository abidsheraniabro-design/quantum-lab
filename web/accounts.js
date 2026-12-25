/* Quantum Lab — Unified Accounts Bottom Sheet & Dock Avatar Stack */
(() => {
  'use strict';

  const AGENTS = [
    {
      id: 'agy-cli',
      name: 'Antigravity',
      short: 'A',
      accent: 'blue',
      isCli: true,
      envFlag: 'agyCli',
      authFlag: 'agyAuthed',
      settingsSection: 'agy-cli'
    },
    {
      id: 'claude-cli',
      name: 'Claude Code',
      short: 'C',
      accent: 'amber',
      isCli: true,
      envFlag: 'claudeCli',
      authFlag: 'claudeAuthed',
      settingsSection: 'claude'
    },
    {
      id: 'opencode-cli',
      name: 'OpenCode',
      short: 'O',
      accent: 'green',
      isCli: true,
      envFlag: 'opencodeCli',
      authFlag: 'opencodeCli',
      settingsSection: 'opencode'
    },
    {
      id: 'codex-cli',
      name: 'Codex',
      short: 'X',
      accent: 'violet',
      isCli: true,
      envFlag: 'codexCli',
      authFlag: 'codexAuthed',
      settingsSection: 'agent-clis'
    },
    {
      id: 'deepseek',
      name: 'DeepSeek',
      short: 'D',
      accent: 'blue',
      isCli: false,
      settingsSection: 'model-accounts',
      providerId: 'deepseek'
    }
  ];

  const STATUS_LABELS = {
    ready: 'Ready',
    auth_required: 'Sign in required',
    not_installed: 'Not installed',
    busy: 'Signing in…'
  };

  const runtime = {
    busyIds: new Set(),
    refreshing: false,
    refreshPromise: null
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = (v = '') => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function cleanText(value) {
    const str = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    if (!str || /^(null|undefined|unknown)$/i.test(str)) return '';
    return str;
  }

  function formatCliVersion(raw) {
    const clean = cleanText(raw);
    if (!clean || /^(not installed|unavailable|error|none|n\/a)$/i.test(clean)) return '';
    const line = clean.split(/\r?\n/)[0].trim();
    const semver = line.match(/(v?\d+\.\d+(?:\.\d+)*(?:[-+][A-Za-z0-9._]+)?)/);
    if (semver) return semver[1];
    return line.length > 24 ? `${line.slice(0, 23)}…` : line;
  }

  function safeEnvStatus() {
    try {
      return window.QLHarnesses?.getEnvStatus?.() || {};
    } catch {
      return {};
    }
  }

  function safeProviderState(id) {
    try {
      return window.PDLProviders?.getProviderState?.(id) || null;
    } catch {
      return null;
    }
  }

  function safeCachedDiscovery(id) {
    try {
      return window.PDLCliBridge?.getCachedDiscovery?.(id) || null;
    } catch {
      return null;
    }
  }

  function safeGmailAccount() {
    try {
      return window.PDLGmail?.getAccount?.() || { connected: false };
    } catch {
      return { connected: false };
    }
  }

  function safeActiveAuthId() {
    try {
      return window.QLHarnesses?.getActiveAuthId?.() || '';
    } catch {
      return '';
    }
  }

  function hasDiscoveryTransport() {
    try {
      const hasNative = !!(window.PDLNative && typeof window.PDLNative.linuxDiscoverCli === 'function');
      const hasWs = !!window.PDLTerminal?.state?.().connected;
      return hasNative || hasWs;
    } catch {
      return false;
    }
  }

  function resolveAgentAccount(def, overrides = {}) {
    const env = overrides.env || safeEnvStatus();
    const providerState = overrides.providerState !== undefined
      ? overrides.providerState
      : safeProviderState(def.id);
    const discovery = overrides.discovery !== undefined
      ? overrides.discovery
      : (def.isCli ? safeCachedDiscovery(def.id) : null);
    const gmail = overrides.gmail !== undefined ? overrides.gmail : safeGmailAccount();
    const activeAuthId = overrides.activeAuthId !== undefined
      ? overrides.activeAuthId
      : safeActiveAuthId();
    const cliMeta = env?.cliAccounts?.[def.id] || env?.accounts?.[def.id] || null;
    const isBusy = runtime.busyIds.has(def.id) || (!!activeAuthId && activeAuthId === def.id);

    let installed = true;
    let authed = !!providerState?.connected;
    if (def.isCli) {
      installed = !!(env?.[def.envFlag] || discovery?.path);
      authed = !!(env?.[def.authFlag] || providerState?.connected);
    }

    let status = 'not_installed';
    if (isBusy) status = 'busy';
    else if (def.isCli && !installed) status = 'not_installed';
    else if (authed) status = 'ready';
    else status = 'auth_required';

    const statusLabel = status === 'busy' && !def.isCli
      ? 'Connecting…'
      : (STATUS_LABELS[status] || status);

    const cliVersion = def.isCli
      ? formatCliVersion(discovery?.version || env?.cliVersions?.[def.id] || '')
      : '';

    let identity = cleanText(
      cliMeta?.email
      || cliMeta?.account
      || providerState?.accountEmail
      || providerState?.email
      || providerState?.account
      || ''
    );
    if (!identity && (def.id === 'agy-cli' || def.id === 'codex-cli') && status === 'ready' && gmail?.connected && gmail?.email) {
      identity = cleanText(gmail.email);
    }

    const plan = cleanText(
      cliMeta?.quota
      || cliMeta?.plan
      || providerState?.quota
      || providerState?.plan
      || ''
    );

    const accounts = Array.isArray(providerState?.accounts) ? providerState.accounts : [];
    const canSwitch = Boolean(providerState?.canSwitch === true || accounts.length > 1);

    return {
      ...def,
      status,
      statusLabel,
      installed,
      authed,
      cliVersion,
      identity,
      plan,
      canSwitch
    };
  }

  function getAccountsSnapshot(overrides = {}) {
    const env = overrides.env || safeEnvStatus();
    const gmail = overrides.gmail !== undefined ? overrides.gmail : safeGmailAccount();
    const activeAuthId = overrides.activeAuthId !== undefined
      ? overrides.activeAuthId
      : safeActiveAuthId();
    return AGENTS.map((def) => resolveAgentAccount(def, {
      env,
      gmail,
      activeAuthId,
      ...(overrides.byId?.[def.id] || {})
    }));
  }

  function renderCardHtml(acct) {
    const chips = [];
    if (acct.plan) {
      chips.push(`<span class="acct-chip acct-chip-plan">${esc(acct.plan)}</span>`);
    }
    if (acct.cliVersion) {
      chips.push(`<span class="acct-chip acct-chip-ver">CLI ${esc(acct.cliVersion)}</span>`);
    } else if (!acct.isCli) {
      chips.push('<span class="acct-chip acct-chip-api">API provider · BYOK</span>');
    }

    let actionsHtml = '';
    if (acct.status === 'busy') {
      actionsHtml = `
        <button type="button" class="acct-btn ghost" disabled>Working…</button>
        <button type="button" class="acct-btn ghost" data-account-settings="${esc(acct.id)}">Settings</button>`;
    } else if (acct.status === 'ready') {
      actionsHtml = `
        <button type="button" class="acct-btn danger" data-account-signout="${esc(acct.id)}">Sign out</button>
        <button type="button" class="acct-btn ghost" data-account-settings="${esc(acct.id)}">Settings</button>
        ${acct.canSwitch ? `<button type="button" class="acct-btn ghost" data-account-switch="${esc(acct.id)}">Switch</button>` : ''}`;
    } else {
      const signInLabel = acct.status === 'not_installed' ? 'Install &amp; Sign in' : 'Sign in';
      actionsHtml = `
        <button type="button" class="acct-btn primary" data-account-signin="${esc(acct.id)}">${signInLabel}</button>
        <button type="button" class="acct-btn ghost" data-account-settings="${esc(acct.id)}">Settings</button>`;
    }

    const pillDot = acct.status === 'busy'
      ? '<span class="acct-spinner" aria-hidden="true"></span>'
      : '<span class="dot" aria-hidden="true"></span>';

    const iconCircle = window.QLAgentIcons?.circleHtml?.(acct.id, { size: 'md', showDot: false });
    const avatarHtml = iconCircle
      ? `<span class="acct-avatar acct-avatar-svg ${esc(acct.accent)}">${iconCircle}</span>`
      : `<span class="acct-avatar ${esc(acct.accent)}">${esc(acct.short)}</span>`;

    return `
      <div class="acct-card is-${esc(acct.status)}" data-account-card="${esc(acct.id)}" data-account-status="${esc(acct.status)}">
        <div class="acct-top">
          <div class="acct-id">
            <span class="acct-avatar-wrap">
              ${avatarHtml}
              <span class="acct-avatar-dot is-${esc(acct.status)}" aria-hidden="true"></span>
            </span>
            <div class="acct-id-text">
              <strong>${esc(acct.name)}</strong>
              ${acct.identity ? `<p class="acct-email" title="${esc(acct.identity)}">${esc(acct.identity)}</p>` : ''}
            </div>
          </div>
          <span class="acct-pill is-${esc(acct.status)}">${pillDot}<span>${esc(acct.statusLabel)}</span></span>
        </div>
        ${chips.length ? `<div class="acct-chips">${chips.join('')}</div>` : ''}
        <div class="acct-actions">${actionsHtml}</div>
      </div>`;
  }

  function renderSheetHtml(accounts = getAccountsSnapshot()) {
    const readyCount = accounts.filter((a) => a.status === 'ready').length;
    return `
      <div class="acct-head-bar">
        <span class="acct-summary">${readyCount} of ${accounts.length} ready</span>
        <button type="button" class="acct-refresh-btn" data-accounts-refresh>${runtime.refreshing ? 'Refreshing…' : 'Refresh'}</button>
      </div>
      <div class="acct-list" id="qlAccountsList">
        ${accounts.map(renderCardHtml).join('')}
      </div>
    `;
  }

  function isSheetOpen() {
    const wrap = $('#sheetWrap');
    const title = $('#sheetTitle');
    return !!(wrap && !wrap.hidden && title && title.textContent === 'Accounts');
  }

  function updateOpenSheet() {
    if (!isSheetOpen()) return;
    const body = $('#sheetBody');
    if (!body) return;
    body.innerHTML = renderSheetHtml();
    bindSheetEvents(body);
  }

  function renderDockAvatars(accounts = getAccountsSnapshot()) {
    const html = accounts.map((a) => {
      const svg = window.QLAgentIcons?.svg?.(a.id);
      const canonical = window.QLAgentIcons?.resolveId?.(a.id) || a.id;
      const bgClass = svg ? `ql-bg-${esc(canonical)}` : esc(a.accent);
      return `
      <span class="acct-mini-av ${bgClass} is-${esc(a.status)}" data-agent-icon="${esc(canonical)}" title="${esc(a.name)}: ${esc(a.statusLabel)}">
        ${svg || `<span>${esc(a.short)}</span>`}
        <span class="acct-mini-dot is-${esc(a.status)}"></span>
      </span>`;
    }).join('');
    const targets = [$('#drawerAccountAvatars'), $('#profileAccountAvatars')].filter(Boolean);
    targets.forEach((el) => { el.innerHTML = html; });
    const drawerSub = $('#drawerAccountsSub');
    if (drawerSub) {
      const readyCount = accounts.filter((a) => a.status === 'ready').length;
      drawerSub.textContent = `${readyCount} of ${accounts.length} ready`;
    }
  }

  async function refreshDiscovery({ force = false, onlyIfOpen = false } = {}) {
    if (runtime.refreshPromise) return runtime.refreshPromise;
    runtime.refreshing = true;
    if (!onlyIfOpen || isSheetOpen()) updateOpenSheet();

    const task = (async () => {
      try {
        const env = safeEnvStatus();
        const canDiscover = typeof window.PDLCliBridge?.discover === 'function' && hasDiscoveryTransport();
        if (canDiscover) {
          const targets = AGENTS.filter((def) => def.isCli && (force || env?.[def.envFlag] || env?.linuxInstalled));
          await Promise.all(targets.map(async (def) => {
            try {
              await window.PDLCliBridge.discover(def.id);
            } catch {
              /* missing CLI or unavailable transport must never throw or surface raw ENOENT */
            }
          }));
        }
        safeEnvStatus();
      } finally {
        runtime.refreshing = false;
        runtime.refreshPromise = null;
        renderDockAvatars();
        if (!onlyIfOpen || isSheetOpen()) updateOpenSheet();
      }
    })();

    runtime.refreshPromise = task;
    return task;
  }

  async function signIn(agentId) {
    const def = AGENTS.find((a) => a.id === agentId);
    if (!def) return;
    if (!def.isCli) {
      window.PDLShell?.closeSheet?.();
      if (window.PDLStudios?.openProviderSheet) {
        window.PDLStudios.openProviderSheet(def.providerId || def.id);
      } else {
        window.PDLSettings?.open?.(def.settingsSection);
      }
      return;
    }

    runtime.busyIds.add(def.id);
    updateOpenSheet();
    renderDockAvatars();
    try {
      if (window.QLHarnesses?.signInHarness) {
        await window.QLHarnesses.signInHarness(def.id, {
          onReady: () => {
            runtime.busyIds.delete(def.id);
            open();
          }
        });
      } else if (window.QLHarnesses?.openHarnessesSheet) {
        window.QLHarnesses.openHarnessesSheet();
      } else {
        window.PDLStudios?.openProviderSheet?.(def.id);
      }
    } finally {
      runtime.busyIds.delete(def.id);
      renderDockAvatars();
    }
  }

  async function signOut(agentId) {
    const def = AGENTS.find((a) => a.id === agentId);
    if (!def) return;
    runtime.busyIds.add(def.id);
    updateOpenSheet();
    renderDockAvatars();
    try {
      if (def.isCli) {
        if (window.QLHarnesses?.signOutHarness) {
          await window.QLHarnesses.signOutHarness(def.id, { reopen: false });
        } else {
          window.PDLProviders?.saveConfig?.(def.id, { connected: false, lastError: '' });
        }
      } else {
        await window.PDLProviders?.signOutProvider?.(def.providerId || def.id);
        window.dispatchEvent(new CustomEvent('pdl:refresh-ai'));
        window.dispatchEvent(new CustomEvent('pdl:refresh-profile'));
        window.PDLNotify?.(`${def.name} signed out`);
      }
    } finally {
      runtime.busyIds.delete(def.id);
      renderDockAvatars();
      if (isSheetOpen()) updateOpenSheet();
    }
  }

  function openSettings(agentId) {
    const def = AGENTS.find((a) => a.id === agentId);
    if (!def) return;
    window.PDLShell?.closeSheet?.();
    if (!def.isCli) {
      if (window.PDLStudios?.openProviderSheet) {
        window.PDLStudios.openProviderSheet(def.providerId || def.id);
      } else {
        window.PDLSettings?.open?.(def.settingsSection);
      }
      return;
    }
    if (window.PDLSettings?.open) {
      window.PDLSettings.open(def.settingsSection);
    } else if (window.QLHarnesses?.openHarnessesSheet) {
      window.QLHarnesses.openHarnessesSheet();
    }
  }

  function bindSheetEvents(body) {
    if (!body) return;
    body.onclick = async (event) => {
      const signInBtn = event.target.closest('[data-account-signin]');
      if (signInBtn) {
        await signIn(signInBtn.dataset.accountSignin);
        return;
      }
      const signOutBtn = event.target.closest('[data-account-signout]');
      if (signOutBtn) {
        await signOut(signOutBtn.dataset.accountSignout);
        return;
      }
      const settingsBtn = event.target.closest('[data-account-settings]');
      if (settingsBtn) {
        openSettings(settingsBtn.dataset.accountSettings);
        return;
      }
      const switchBtn = event.target.closest('[data-account-switch]');
      if (switchBtn) {
        await signIn(switchBtn.dataset.accountSwitch);
        return;
      }
      if (event.target.closest('[data-accounts-refresh]')) {
        await refreshDiscovery({ force: true, onlyIfOpen: true });
      }
    };
  }

  function open() {
    if (!window.PDLShell?.openSheet) return null;
    try { window.PDLChat?.closeDrawer?.(); } catch { /* ignore */ }
    window.PDLShell.openSheet('Accounts', renderSheetHtml());
    const body = $('#sheetBody');
    bindSheetEvents(body);
    renderDockAvatars();
    refreshDiscovery({ onlyIfOpen: true }).catch(() => {});
    return true;
  }

  function mount() {
    renderDockAvatars();
  }

  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-open-accounts]');
    if (trigger) open();
  });

  ['pdl:refresh-ai', 'pdl:refresh-profile', 'ql:gmail-changed', 'ql:linux-event'].forEach((evt) => {
    window.addEventListener(evt, () => {
      renderDockAvatars();
      if (isSheetOpen()) updateOpenSheet();
    });
  });

  window.QLAccounts = {
    AGENTS,
    STATUS_LABELS,
    formatCliVersion,
    resolveAgentAccount,
    getAccountsSnapshot,
    renderCardHtml,
    renderSheetHtml,
    renderDockAvatars,
    refreshDiscovery,
    signIn,
    signOut,
    openSettings,
    open,
    mount
  };
})();
