/* Quantum Lab — Settings & Preferences (AntiGem-style, 30+ sections) */
(() => {
  'use strict';

  const APP_VERSION = '1.8.2';
  const PREFS_KEY = 'pdl.prefs.v1';
  const NET_LOG_LIMIT = 200;

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (value = '') => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = (id, cls = '') => `<svg class="ico ${cls}"><use href="#i-${id}"/></svg>`;
  const clone = (value) => JSON.parse(JSON.stringify(value));

  /* ---------------- preferences ---------------- */

  const DEFAULTS = {
    version: 1,
    theme: { mode: 'dark', palette: 'quantum', lightPalette: 'porcelain', darkPalette: 'quantum' },
    appearance: {
      chatScale: 1,
      wrapCode: true,
      reduceMotion: false,
      compactChat: false,
      showTopIcons: true
    },
    servers: { mode: 'local' },
    terminal: {
      fontSize: 12.5,
      cursor: 'bar',
      blink: true,
      scrollback: 4000,
      palette: 'quantum'
    },
    permissions: {
      preset: 'smart',
      policy: 'balanced',
      autoRun: true,
      reviewEdits: true,
      sandbox: false,
      externalFiles: 'ask',
      approvalScope: 'once',
      allowAll: false,
      rules: []
    },
    links: { openMode: 'external' },
    agents: {
      enabled: { architect: true, developer: true, debugger: true, tester: true },
      globalContext: '',
      vibrate: true
    },
    jarvis: {
      enabled: false,
      agent: 'chat',
      userName: '',
      persona: '',
      wakePhrase: 'Hey Jarvis',
      continuous: false,
      autoSend: true,
      sendPhrase: 'send it',
      cancelPhrase: 'never mind',
      speechEngine: 'browser',
      voice: true,
      rate: 1,
      pitch: 1,
      quiet: false,
      announceTasks: true,
      approvals: false,
      keepAwake: true,
      orb: 'aurora',
      screenContext: false,
      memory: true
    },
    slashCommands: [],
    mcpServers: [],
    diagnostics: { hud: false, netInspector: true },
    androidDev: { installed: {}, sdkChannel: 'stable' },
    claudeMemory: '',
    projectOverrides: {}
  };

  function merge(base, patch) {
    if (Array.isArray(base) || Array.isArray(patch)) return patch === undefined ? clone(base) : clone(patch);
    if (base && typeof base === 'object' && patch && typeof patch === 'object') {
      const out = {};
      Object.keys(base).forEach((key) => { out[key] = clone(base[key]); });
      Object.keys(patch).forEach((key) => {
        out[key] = key in base ? merge(base[key], patch[key]) : clone(patch[key]);
      });
      return out;
    }
    return patch === undefined ? base : patch;
  }

  const PERMISSION_PRESETS = ['smart', 'always_ask', 'auto_safe', 'plan_only'];
  const PERMISSION_PRESET_LABELS = {
    smart: 'Smart safety',
    always_ask: 'Ask always',
    auto_safe: 'Auto safe',
    plan_only: 'Plan only'
  };
  const LEGACY_POLICY_TO_PRESET = {
    balanced: 'smart',
    ask: 'always_ask',
    turbo: 'auto_safe',
    standard: 'auto_safe',
    custom: 'smart'
  };
  const PRESET_TO_POLICY = {
    smart: 'balanced',
    always_ask: 'ask',
    auto_safe: 'turbo',
    plan_only: 'ask'
  };

  function normalizePermissionPreset(value) {
    const raw = String(value || '').trim();
    if (PERMISSION_PRESETS.includes(raw)) return raw;
    return LEGACY_POLICY_TO_PRESET[raw] || 'smart';
  }

  function permissionPresetToPolicy(preset) {
    return PRESET_TO_POLICY[normalizePermissionPreset(preset)] || 'balanced';
  }

  function normalizePermissions(perms) {
    const p = perms && typeof perms === 'object' ? { ...perms } : {};
    const preset = normalizePermissionPreset(p.preset || p.policy);
    p.preset = preset;
    p.policy = permissionPresetToPolicy(preset);
    if (typeof p.allowAll !== 'boolean') p.allowAll = preset === 'auto_safe';
    if (!Array.isArray(p.rules)) p.rules = [];
    return p;
  }

  function readChatPrefs() {
    try {
      const raw = JSON.parse(localStorage.getItem('pdl.chat.prefs.v1') || 'null');
      return raw && typeof raw === 'object' ? raw : null;
    } catch { return null; }
  }

  function writeChatAllowAll(allowAll) {
    try {
      const current = readChatPrefs() || {};
      if (current.allowAll === !!allowAll) return false;
      current.allowAll = !!allowAll;
      localStorage.setItem('pdl.chat.prefs.v1', JSON.stringify(current));
      return true;
    } catch { return false; }
  }

  function syncPermissionPresetFromChatPrefs(options = {}) {
    const chat = readChatPrefs();
    if (!chat || typeof chat.allowAll !== 'boolean') return false;
    const current = normalizePermissionPreset(prefs?.permissions?.preset || prefs?.permissions?.policy);
    let next = current;
    if (chat.allowAll === true) next = 'auto_safe';
    else if (chat.allowAll === false && current === 'auto_safe') next = 'smart';
    if (next === current) return false;
    prefs.permissions = normalizePermissions({ ...(prefs.permissions || {}), preset: next, allowAll: chat.allowAll });
    if (options.persist) {
      try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
    }
    if (options.dispatch) {
      try { window.dispatchEvent(new CustomEvent('pdl:prefs-change', { detail: { prefs } })); } catch { /* ignore */ }
    }
    return true;
  }

  function loadPrefs() {
    let stored = null;
    try { stored = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null'); } catch { /* ignore */ }
    const prefs = merge(DEFAULTS, stored && typeof stored === 'object' ? stored : {});
    if (!stored) {
      try { prefs.theme.mode = window.PDLVault?.getTheme?.() === 'light' ? 'light' : 'dark'; } catch { /* ignore */ }
    }
    prefs.permissions = normalizePermissions(prefs.permissions);
    if (!prefs.links || typeof prefs.links !== 'object') prefs.links = { openMode: 'external' };
    if (!['external','inapp'].includes(prefs.links.openMode)) prefs.links.openMode = 'external';
    if (!Array.isArray(prefs.slashCommands)) prefs.slashCommands = [];
    if (!Array.isArray(prefs.mcpServers)) prefs.mcpServers = [];
    return prefs;
  }

  let prefs = loadPrefs();
  // Sync global "Allow all" chat pref into permission preset on startup.
  try {
    const chat = readChatPrefs();
    if (chat && chat.allowAll === true) prefs.permissions = normalizePermissions({ ...(prefs.permissions || {}), preset: 'auto_safe', allowAll: true });
    else if (chat && chat.allowAll === false && normalizePermissionPreset(prefs.permissions?.preset) === 'auto_safe') prefs.permissions = normalizePermissions({ ...(prefs.permissions || {}), preset: 'smart', allowAll: false });
  } catch { /* ignore */ }

  function effectiveMode() {
    const mode = prefs.theme.mode;
    if (mode === 'auto') return systemLight() ? 'light' : 'dark';
    return mode === 'light' ? 'light' : 'dark';
  }

  function activePaletteId() {
    const mode = effectiveMode();
    const id = mode === 'light' ? prefs.theme.lightPalette : prefs.theme.darkPalette;
    return PALETTE_MAP[id] ? id : (mode === 'light' ? 'porcelain' : 'quantum');
  }

  function persist() {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent('pdl:prefs-change', { detail: { prefs } }));
  }

  function setPath(path, value) {
    const parts = String(path).split('.');
    let node = prefs;
    for (let i = 0; i < parts.length - 1; i += 1) {
      if (!node[parts[i]] || typeof node[parts[i]] !== 'object') node[parts[i]] = {};
      node = node[parts[i]];
    }
    node[parts[parts.length - 1]] = value;
    applyPrefs();
    persist();
    return value;
  }

  function patchPrefs(patch) {
    prefs = merge(prefs, patch);
    applyPrefs();
    persist();
  }

  /* ---------------- palettes (25 built-in, AntiGem-style) ---------------- */

  function rgba(hex, alpha) {
    const raw = String(hex).replace('#', '');
    const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
    const n = parseInt(full, 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }

  function palette(id, mode, name, bg, bg2, surface2, text, muted, accent) {
    return {
      id, mode, name,
      vars: {
        '--bg': bg,
        '--bg-2': bg2,
        '--surface': mode === 'light' ? 'rgba(255, 255, 255, 0.92)' : 'rgba(20, 26, 36, 0.86)',
        '--surface-2': surface2,
        '--line': mode === 'light' ? 'rgba(15, 23, 42, 0.09)' : 'rgba(255, 255, 255, 0.08)',
        '--line-strong': mode === 'light' ? 'rgba(15, 23, 42, 0.16)' : 'rgba(255, 255, 255, 0.14)',
        '--text': text,
        '--muted': muted,
        '--accent': accent,
        '--accent-soft': rgba(accent, 0.14)
      }
    };
  }

  const PALETTES = [
    palette('quantum', 'dark', 'Quantum', '#070b10', '#0a1018', '#121b26', '#e8eef6', '#8d9bad', '#3ddc97'),
    palette('porcelain', 'light', 'Porcelain', '#f6f1e7', '#ffffff', '#ece5d8', '#1c1917', '#6b6259', '#b45309'),
    palette('lavender', 'light', 'Lavender', '#f4f0fb', '#ffffff', '#e9e2f7', '#231b33', '#645a78', '#7c3aed'),
    palette('sky', 'light', 'Sky', '#eef7ff', '#ffffff', '#ddecfa', '#0c2438', '#4d667a', '#0284c7'),
    palette('sakura', 'light', 'Sakura', '#fff1f5', '#ffffff', '#fbe1ea', '#3a1424', '#7d5564', '#db2777'),
    palette('mint', 'light', 'Mint', '#effaf4', '#ffffff', '#dcf3e6', '#0d2a1d', '#4f6f60', '#059669'),
    palette('linen', 'light', 'Linen', '#f7f5f0', '#ffffff', '#ece9e1', '#1f1d19', '#6b675f', '#a16207'),
    palette('paper', 'light', 'Paper', '#f4ecd8', '#fffaf0', '#e8ddc3', '#2a2115', '#6f6250', '#92400e'),
    palette('solarized-light', 'light', 'Solarized Light', '#fdf6e3', '#fffbf0', '#eee8d5', '#073642', '#657b83', '#268bd2'),
    palette('obsidian', 'dark', 'Obsidian', '#050507', '#0a0a10', '#14141c', '#eceeff', '#8b8da6', '#8b95ff'),
    palette('graphite', 'dark', 'Graphite', '#121212', '#191919', '#242424', '#f2f0ec', '#a3a09a', '#f5b55b'),
    palette('midnight', 'dark', 'Midnight', '#000000', '#06080c', '#11161d', '#f1f5f9', '#7d8a99', '#22d3ee'),
    palette('high-contrast', 'dark', 'High Contrast', '#000000', '#000000', '#1a1a1a', '#ffffff', '#d4d4d4', '#ffd400'),
    palette('amber-night', 'dark', 'Amber Night', '#0d0b07', '#14100a', '#211a11', '#f5edde', '#a89a82', '#ffb347'),
    palette('mocha', 'dark', 'Mocha', '#1b1418', '#221a1f', '#2e232a', '#f4e8ee', '#a8929d', '#f0a6ca'),
    palette('neon-city', 'dark', 'Neon City', '#080b1a', '#0d1226', '#161c38', '#eef1ff', '#8b93b8', '#a855f7'),
    palette('aurora', 'dark', 'Aurora', '#061014', '#0a171c', '#12252c', '#e6f6f4', '#87a5a3', '#2dd4bf'),
    palette('nord', 'dark', 'Nord', '#2e3440', '#353c4a', '#3f4859', '#eceff4', '#aeb8c8', '#88c0d0'),
    palette('dracula', 'dark', 'Dracula', '#282a36', '#303342', '#3a3d4f', '#f8f8f2', '#a8a8b8', '#ff79c6'),
    palette('velvet', 'dark', 'Velvet', '#241321', '#2d1929', '#3a2034', '#fbeaf5', '#b394a7', '#e879f9'),
    palette('deep-ocean', 'dark', 'Deep Ocean', '#071527', '#0a1c33', '#102844', '#e8f3ff', '#87a3bf', '#38bdf8'),
    palette('ember', 'dark', 'Ember', '#1a0f0b', '#22150f', '#2f1e15', '#f8ece5', '#b39b8e', '#fb923c'),
    palette('forest', 'dark', 'Forest', '#07130d', '#0a1a12', '#10251a', '#e9f6ee', '#8aa898', '#4ade80'),
    palette('sunset', 'dark', 'Sunset', '#1a0e16', '#22131d', '#301b28', '#f9ecf2', '#b394a3', '#fb7185'),
    palette('solarized-dark', 'dark', 'Solarized Dark', '#002b36', '#00323f', '#0a3d4a', '#eee8d5', '#93a1a1', '#b58900')
  ];
  const PALETTE_MAP = Object.fromEntries(PALETTES.map((p) => [p.id, p]));
  const PALETTE_VARS = ['--bg', '--bg-2', '--surface', '--surface-2', '--line', '--line-strong', '--text', '--muted', '--accent', '--accent-soft'];

  // Per-mode palette memory; also migrates older saves that only stored one palette id.
  (function normalizeThemePrefs() {
    const theme = prefs.theme;
    const light = PALETTE_MAP[theme.lightPalette];
    const dark = PALETTE_MAP[theme.darkPalette];
    if (!light || light.mode !== 'light') theme.lightPalette = 'porcelain';
    if (!dark || dark.mode !== 'dark') theme.darkPalette = 'quantum';
    const saved = PALETTE_MAP[theme.palette];
    if (saved) {
      if (saved.mode === 'light') theme.lightPalette = saved.id;
      else theme.darkPalette = saved.id;
    }
  })();

  function paletteName(id) {
    return (PALETTE_MAP[id] || PALETTE_MAP.quantum).name;
  }

  /* ---------------- apply prefs ---------------- */

  const systemLight = () => {
    try { return window.matchMedia('(prefers-color-scheme: light)').matches; } catch { return false; }
  };

  function applyPrefs() {
    const root = document.documentElement;
    const mode = prefs.theme.mode;
    const effective = mode === 'auto' ? (systemLight() ? 'light' : 'dark') : mode;
    try { window.PDLVault?.setTheme?.(effective); } catch { /* ignore */ }
    root.classList.toggle('theme-light', effective === 'light');

    PALETTE_VARS.forEach((name) => root.style.removeProperty(name));
    const paletteId = activePaletteId();
    prefs.theme.palette = paletteId;
    const pal = PALETTE_MAP[paletteId] || PALETTE_MAP.quantum;
    if (pal.id !== 'quantum') {
      Object.entries(pal.vars).forEach(([name, value]) => root.style.setProperty(name, value));
      root.style.colorScheme = effective === 'light' ? 'light' : 'dark';
    } else {
      root.style.removeProperty('color-scheme');
    }
    root.dataset.palette = pal.id;
    root.dataset.themeMode = mode;

    const scale = Math.min(1.6, Math.max(0.75, Number(prefs.appearance.chatScale) || 1));
    root.style.setProperty('--chat-scale', String(scale));
    root.classList.toggle('set-wrap-code', !!prefs.appearance.wrapCode);
    root.classList.toggle('set-reduce-motion', !!prefs.appearance.reduceMotion);
    root.classList.toggle('set-compact-chat', !!prefs.appearance.compactChat);
    root.classList.toggle('set-hide-top-icons', prefs.appearance.showTopIcons === false);

    try { window.PDLTerminal?.applyDisplayPrefs?.(prefs.terminal); } catch { /* ignore */ }
    try { window.PDLAgents && (window.PDLAgents.runtime.autoApply = !prefs.permissions.reviewEdits); } catch { /* ignore */ }

    applyJarvis();
    applyHud();
  }

  /* ---------------- palette rendering helpers ---------------- */

  function swatch(p) {
    const v = p.vars;
    return `<span class="palette-swatch" style="background:${v['--bg']};border-color:${v['--line-strong']}">
      <span style="background:${v['--accent']}"></span>
      <span style="background:${v['--text']}"></span>
      <span style="background:${v['--muted']}"></span>
    </span>`;
  }

  /* ---------------- generic UI builders ---------------- */

  function badge(text, tone = '') {
    return `<span class="set-badge ${tone}">${esc(text)}</span>`;
  }

  function toggleRow(title, sub, path, checked, { disabled = false, badgeText = '' } = {}) {
    return `<label class="settings-row${disabled ? ' is-disabled' : ''}">
      <span class="settings-row-main"><strong>${esc(title)}</strong>${sub ? `<small>${esc(sub)}</small>` : ''}</span>
      ${badgeText ? badge(badgeText) : ''}
      <span class="switch"><input type="checkbox" data-pref="${esc(path)}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''} /><span class="switch-knob"></span></span>
    </label>`;
  }

  function agentRowIcon(id, status = '') {
    const resolved = window.QLAgentIcons?.resolveId?.(id);
    if (!resolved) return '';
    return window.QLAgentIcons.circleHtml(resolved, { size: 'sm', status, showDot: !!status });
  }

  function agentSectionStatus(sectionId) {
    const resolved = window.QLAgentIcons?.resolveId?.(sectionId);
    if (!resolved) return '';
    const map = { antigravity: 'agy-cli', claude: 'claude-cli', opencode: 'opencode-cli', codex: 'codex-cli', deepseek: 'deepseek' };
    const pid = map[resolved];
    try {
      const states = window.QLHarnesses?.getHarnessStates?.() || [];
      const h = states.find((item) => item.id === pid);
      if (h) return h.state === 'ready' ? 'ready' : h.state === 'signed-out' ? 'auth' : 'missing';
    } catch { /* ignore */ }
    const ps = providerStatus(pid);
    return ps.connected ? 'ready' : 'auth';
  }

  function navRow(section) {
    const value = typeof section.badge === 'function' ? section.badge() : (section.badge || '');
    const agentCircle = agentRowIcon(section.id, agentSectionStatus(section.id));
    return `<button type="button" class="settings-row" data-set-section="${esc(section.id)}">
      <span class="set-ico${agentCircle ? ' set-ico-agent' : ''}">${agentCircle || icon(section.icon)}</span>
      <span class="settings-row-main"><strong>${esc(section.title)}</strong><small>${esc(section.subtitle)}</small></span>
      ${value ? badge(value) : ''}
      ${icon('chevron', 'set-chev')}
    </button>`;
  }

  function field(label, inner, hint = '') {
    return `<div class="set-field"><label>${esc(label)}</label>${inner}${hint ? `<p class="set-hint">${esc(hint)}</p>` : ''}</div>`;
  }

  function textInput(path, value, placeholder = '', type = 'text') {
    return `<input type="${esc(type)}" data-pref="${esc(path)}" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off" spellcheck="false" />`;
  }

  function card(title, body, sub = '', extra = '') {
    return `<section class="set-card">
      <div class="set-card-head"><div><h2>${esc(title)}</h2>${sub ? `<p>${esc(sub)}</p>` : ''}</div>${extra}</div>
      <div class="set-card-body">${body}</div>
    </section>`;
  }

  function note(text) {
    return `<p class="set-note">${text}</p>`;
  }

  function kv(label, value) {
    return `<div class="kv"><span>${esc(label)}</span><span>${esc(value)}</span></div>`;
  }

  function unavailable(title, sub, what, action = '') {
    if (action) return `<button type="button" class="settings-row settings-action-row" data-set-action="${esc(action)}">
      <span class="settings-row-main"><strong>${esc(title)}</strong><small>${esc(sub)}</small></span>
      ${badge(what || 'Open', 'warn')}
    </button>`;
    return `<div class="settings-row is-disabled">
      <span class="settings-row-main"><strong>${esc(title)}</strong><small>${esc(sub)}</small></span>
      ${badge(what || 'Not in this build', 'warn')}
    </div>`;
  }

  function providerStatus(providerId) {
    try {
      const st = window.PDLProviders.getProviderState(providerId);
      if (!st) return { connected: false, label: 'unknown', model: '' };
      return { connected: !!st.connected, label: st.connected ? 'connected' : 'not connected', model: st.customModel || st.models?.[0]?.id || '' };
    } catch { return { connected: false, label: 'unknown', model: '' }; }
  }

  function providerAction(providerId) {
    return `<button type="button" class="btn ghost sm" data-set-provider="${esc(providerId)}">Configure</button>`;
  }

  function openUrl(url) {
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function download(filename, mime, data) {
    const blob = new Blob([data], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
    const mb = bytes / (1024 * 1024);
    if (mb < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    if (mb < 1024) return `${mb.toFixed(1)} MB`;
    return `${(mb / 1024).toFixed(2)} GB`;
  }

  /* ---------------- sections ---------------- */

  function sectionThemes() {
    const mode = prefs.theme.mode;
    const active = activePaletteId();
    const grouped = PALETTES.reduce((acc, p) => { (acc[p.mode] = acc[p.mode] || []).push(p); return acc; }, {});
    return `
      <p class="set-lede">Light and dark mode, plus the full 25-palette gallery. Palettes change the app background, surfaces and accent colour.</p>
      <div class="set-seg" id="themeModeSeg">
        ${['auto', 'light', 'dark'].map((m) => `<button type="button" data-theme-mode="${m}" class="${mode === m ? 'is-active' : ''}">${m === 'auto' ? 'Auto (System)' : m[0].toUpperCase() + m.slice(1)}</button>`).join('')}
      </div>
      ${note('Auto follows your Android system-wide light/dark setting. Your light and dark palettes are remembered separately.')}
      ${['dark', 'light'].map((kind) => `
        <h3 class="set-h">${kind === 'dark' ? 'Dark themes' : 'Light themes'} <span>${grouped[kind].length}</span></h3>
        <div class="palette-grid">
          ${grouped[kind].map((p) => `<button type="button" class="palette-card ${active === p.id ? 'is-active' : ''}" data-palette="${p.id}">
            ${swatch(p)}
            <span class="palette-name">${esc(p.name)}</span>
            ${active === p.id ? icon('check', 'palette-check') : ''}
          </button>`).join('')}
        </div>`).join('')}
      ${note('Quantum is the default palette. Every palette is local and works offline.')}
    `;
  }

  function sectionAppearance() {
    const p = prefs.appearance;
    const pct = Math.round(p.chatScale * 100);
    return `
      <p class="set-lede">Scales messages, markdown and code blocks together, so long answers stay readable.</p>
      ${card('Chat text scaling', `
        <div class="set-range-head"><span>Size</span><strong id="scalePct">${pct}%</strong></div>
        <input type="range" id="scaleRange" min="75" max="160" step="5" value="${pct}" data-pref-live="chatScale" />
        <div class="set-chips" id="scalePresets">
          ${[['Small', 85], ['Normal', 100], ['Medium', 115], ['Large', 130], ['Huge', 150]].map(([label, v]) => `<button type="button" class="set-chip ${pct === v ? 'is-active' : ''}" data-scale="${v}">${label}</button>`).join('')}
          <button type="button" class="set-chip" data-scale="100">Reset 1.0×</button>
        </div>
        <div class="set-preview" aria-hidden="true">
          <span class="set-preview-author">Quantum AI</span>
          <div class="set-preview-bubble" id="scalePreview" style="font-size:calc(13px * ${p.chatScale})">
            <p><b>Build faster.</b> This preview scales with your setting.</p>
            <pre><code>npm run build</code></pre>
          </div>
        </div>
      `)}
      ${card('Chat layout', `
        ${toggleRow('Wrap long code lines', 'Keep code blocks inside the bubble instead of horizontal scrolling', 'appearance.wrapCode', p.wrapCode)}
        ${toggleRow('Compact chat', 'Tighter bubbles and spacing for more messages per screen', 'appearance.compactChat', p.compactChat)}
        ${toggleRow('Reduce motion', 'Disable slide/fade animations across the app', 'appearance.reduceMotion', p.reduceMotion)}
        ${toggleRow('Top-bar icon shortcuts', 'Show new-chat, settings and refresh icons in the header', 'appearance.showTopIcons', p.showTopIcons !== false)}
      `)}
      ${card('App switcher & chats', `
        ${unavailable('Group chats by workspace', 'Group the drawer chat list under project folders', 'Not in this build')}
        ${unavailable('Floating app switcher', 'Vertical or horizontal floating quick-switch pill', 'Not in this build')}
        ${unavailable('Separate terminal app icon', 'A dedicated AntiTerm/Termux-style launcher icon', 'Requires second APK activity')}
      `, 'These AntiGem options need launcher-level Android surfaces that this single-activity build does not expose.')}
      ${note('Text scaling is applied immediately and saved on this device.')}
    `;
  }

  function sectionServers() {
    const mode = prefs.servers.mode;
    const cfg = (() => { try { return window.PDLTerminal?.state?.() || {}; } catch { return {}; } })();
    return `
      <p class="set-lede">Configure where commands run. Quantum Lab ships a bundled Ubuntu runtime; the optional WebSocket bridge adds host-side tools to the web build.</p>
      ${card('Where the server runs', `
        <div class="set-seg" id="serverModeSeg">
          <button type="button" data-server-mode="local" class="${mode === 'local' ? 'is-active' : ''}">This phone</button>
          <button type="button" data-server-mode="server" class="${mode === 'server' ? 'is-active' : ''}">WebSocket server</button>
        </div>
        <p class="set-hint">${mode === 'local' ? 'The bundled PRoot Ubuntu runtime runs bash, Python 3, Node and apt without root.' : 'Commands are sent to your own terminal-server.mjs over a token-authenticated WebSocket.'}</p>
      `)}
      ${card('Terminal bridge (this phone)', `
        <p>Start the embedded terminal WebSocket server inside PRoot. The APK bundles <code>terminal-server.mjs</code>, copies it to <code>/root/.quantum-lab/terminal-server.mjs</code>, and auto-starts it when <b>This phone</b> is selected.</p>
        <div class="set-actions" id="termBridgeActions">
          ${mode === 'local'
            ? `<button type="button" class="btn ghost sm" data-set-action="term-bridge-start">Start terminal bridge</button>
               <button type="button" class="btn ghost sm" data-set-action="term-bridge-stop" hidden>Stop terminal bridge</button>`
            : ''}
          <span id="termBridgeStatus" class="muted">${mode === 'local' ? termBridgeStatusLabel() : '—'}</span>
        </div>
        <p class="muted" id="termBridgeHint">${esc(termBridgeHintText())}</p>
      `)}
      ${card('IDE Bridge address', `
        ${field('WebSocket URL', `<input id="setBackendUrl" placeholder="wss://your-server.example.com/term" value="${esc(cfg.url || '')}" autocomplete="off" spellcheck="false" />`)}
        ${field('Access token', `<input id="setBackendToken" type="password" placeholder="PDL_TERM_TOKEN value — stored in the encrypted vault" autocomplete="off" spellcheck="false" />`, 'Only the URL is stored in plain prefs; the token goes to the encrypted vault.')}
        <div class="set-actions">
          <button type="button" class="btn ghost sm" data-set-action="generate-token">Generate token</button>
          <button type="button" class="btn ghost sm" data-set-action="test-backend">Test connection</button>
          <button type="button" class="btn primary sm" data-set-action="save-backend">Save &amp; connect</button>
        </div>
        <p class="set-hint" id="backendProbe">Run <code>PDL_TERM_TOKEN="your-secret" node server/terminal-server.mjs</code> on a desktop or server.</p>
      `)}
      ${card('SSH access', `
        ${field('SSH host', '<input value="" placeholder="Not available" disabled />')}
        ${field('Port / User / Password', '<input value="" placeholder="Requires Termux sshd" disabled />')}
        ${unavailable('Test SSH connection', 'Native SSH is not bundled in this APK', 'Unavailable')}
      `, 'AntiGem uses a Termux sshd. Quantum Lab deliberately has no Termux or root dependency, so SSH runs through the WebSocket backend instead.')}
      ${card('Security token', `
        ${kv('Vault backend', String(window.PDLVault?.vaultBackendLabel?.() || 'WebCrypto'))}
        ${kv('Terminal state', String(cfg.status || 'local'))}
        ${note('Never share the terminal token: anyone who has it can run allowlisted commands on the backend.')}
      `)}
    `;
  }

  function sectionProxy() {
    const st = (() => { try { return window.PDLProxy?.getState?.() || {}; } catch { return {}; } })();
    const running = !!st.running;
    const starting = !!st.starting;
    const port = Number(st.port) || 8787;
    const token = String(st.token || '');
    const error = String(st.error || '');
    return `
      <p class="set-lede">Run the local OpenAI-compatible proxy (server/proxy.mjs) on 127.0.0.1 with the bundled Ubuntu/PRoot Node runtime. Every request must send the vault token.</p>
      ${card('Local proxy status', `
        <div class="kv"><span>Status</span><span id="proxyStatusText">${starting ? 'Starting…' : running ? 'Running' : 'Stopped'}</span></div>
        <div class="kv"><span>Port</span><span id="proxyEndpointText">127.0.0.1:${esc(port)}</span></div>
        <p class="set-hint" id="proxyEndpointHint">POST http://127.0.0.1:${esc(port)}/v1/chat/completions · Authorization: Bearer &lt;token&gt;</p>
        ${field('Proxy port', `<input id="proxyPortInput" type="number" min="1024" max="65535" value="${esc(port)}" autocomplete="off" />`, 'Loopback only. Default 8787')}
        <div class="set-field">
          <label>Bearer token (encrypted vault)</label>
          <code id="proxyTokenText" style="display:block;word-break:break-all;font-family:var(--mono);font-size:10.5px;line-height:1.5">${esc(token || 'Generating…')}</code>
        </div>
        <p class="set-hint" id="proxyErrorText">${esc(error)}</p>
        <div class="set-actions">
          <button type="button" class="btn primary sm" data-set-action="proxy-start" ${running || starting ? 'disabled' : ''}>Start proxy</button>
          <button type="button" class="btn ghost sm" data-set-action="proxy-stop" ${running ? '' : 'disabled'}>Stop proxy</button>
          <button type="button" class="btn ghost sm" data-set-action="proxy-copy-token">Copy token</button>
          <button type="button" class="btn ghost sm" data-set-action="proxy-regenerate-token" ${running ? 'disabled' : ''}>Rotate token</button>
          <button type="button" class="btn ghost sm" data-set-action="proxy-save-port">Save port</button>
        </div>
      `)}
      ${card('Approval & security', `
        ${note('Starting prompts for native approval. The server binds 127.0.0.1 only, compares Bearer tokens in constant time (missing/wrong token → 401) and rate-limits requests (30 per 60s per token by default).')}
        <p class="set-hint">A random 64-character hex token is generated into PDLVault under <code>proxy.token</code> on first start. Starting requires the bundled Ubuntu runtime to be installed.</p>
      `)}
    `;
  }

  function syncProxyUi() {
    const status = $('#proxyStatusText');
    if (!status) return;
    const st = (() => { try { return window.PDLProxy?.getState?.() || {}; } catch { return {}; } })();
    const port = Number(st.port) || 8787;
    status.textContent = st.starting ? 'Starting…' : st.running ? 'Running' : 'Stopped';
    const ep = $('#proxyEndpointText');
    if (ep) ep.textContent = `127.0.0.1:${port}`;
    const hint = $('#proxyEndpointHint');
    if (hint) hint.textContent = `POST http://127.0.0.1:${port}/v1/chat/completions · Authorization: Bearer <token>`;
    const token = $('#proxyTokenText');
    if (token) token.textContent = st.token || 'Generating…';
    const err = $('#proxyErrorText');
    if (err) err.textContent = st.error || '';
    const input = $('#proxyPortInput');
    if (input && document.activeElement !== input) input.value = String(port);
    const start = $('[data-set-action="proxy-start"]');
    if (start) start.disabled = !!st.running || !!st.starting;
    const stop = $('[data-set-action="proxy-stop"]');
    if (stop) stop.disabled = !st.running;
    const rotate = $('[data-set-action="proxy-regenerate-token"]');
    if (rotate) rotate.disabled = !!st.running;
  }

  const termBridge = {
    starting: false,
    running: false,
    port: 8787,
    host: '127.0.0.1',
    lastError: '',
    autoAttempted: false,
    token: ''
  };

  function parseBridgeJson(raw) {
    if (raw && typeof raw === 'object') return raw;
    try { return JSON.parse(String(raw || '{}')); } catch { return null; }
  }

  function termBridgeSetupMessage(value) {
    const raw = String(value || '').trim();
    if (!raw) return 'Terminal bridge could not start.';
    if (/Install the Ubuntu runtime first/i.test(raw)) return 'Install the Ubuntu runtime first (Linux → Install Linux), then start the terminal bridge.';
    if (/terminal-server\.mjs|Failed to copy/i.test(raw)) return 'The bundled terminal-server.mjs asset could not be copied from the APK. Reinstall or rebuild the app.';
    if (/Linux manager not initialized/i.test(raw)) return 'Native Linux is not ready yet. Reopen the app and retry.';
    if (/Native bridge not available|not a function/i.test(raw)) return 'The terminal bridge is only available in the Android APK with the bundled Ubuntu runtime.';
    return raw;
  }

  function termBridgeStatusLabel() {
    if (termBridge.starting) return 'Starting…';
    if (termBridge.running) return 'Running';
    if (termBridge.lastError) return 'Unavailable';
    return window.PDLNative && typeof window.PDLNative.terminalBridgeStart === 'function' ? 'Stopped' : 'APK only';
  }

  function termBridgeHintText() {
    if (termBridge.lastError) {
      return `Bridge error: ${termBridge.lastError} • Bundled server: /root/.quantum-lab/terminal-server.mjs`;
    }
    return `Token from vault • Port ${termBridge.port} • Bundled server: /root/.quantum-lab/terminal-server.mjs • ws://127.0.0.1:${termBridge.port}/term`;
  }

  function syncTermBridgeUi() {
    const statusEl = $('#termBridgeStatus');
    if (statusEl) statusEl.textContent = prefs.servers.mode === 'local' ? termBridgeStatusLabel() : '—';
    const hint = $('#termBridgeHint');
    if (hint) hint.textContent = termBridgeHintText();
    const startBtn = $('[data-set-action="term-bridge-start"]');
    const stopBtn = $('[data-set-action="term-bridge-stop"]');
    if (startBtn) startBtn.hidden = termBridge.starting || termBridge.running;
    if (stopBtn) stopBtn.hidden = !termBridge.running;
  }

  function applyTermBridgePayload(raw) {
    const data = parseBridgeJson(raw);
    if (!data) return null;
    termBridge.running = !!data.running;
    if (Number(data.port) >= 1024 && Number(data.port) <= 65535) termBridge.port = Number(data.port);
    if (data.host) termBridge.host = String(data.host);
    if (data.error) termBridge.lastError = termBridgeSetupMessage(data.error);
    else if (termBridge.running) termBridge.lastError = '';
    termBridge.starting = false;
    syncTermBridgeUi();
    try {
      window.dispatchEvent(new CustomEvent('pdl:terminal-bridge-status', {
        detail: { running: termBridge.running, port: termBridge.port, host: termBridge.host, error: termBridge.lastError }
      }));
    } catch { /* ignore */ }
    return { ok: data.ok !== false, running: termBridge.running, port: termBridge.port, host: termBridge.host, error: termBridge.lastError };
  }

  async function refreshTermBridgeStatus() {
    const native = window.PDLNative;
    if (!native || typeof native.terminalBridgeStatus !== 'function') return null;
    try {
      const data = parseBridgeJson(await native.terminalBridgeStatus());
      if (!data) return null;
      termBridge.running = !!data.running;
      if (Number(data.port) >= 1024 && Number(data.port) <= 65535) termBridge.port = Number(data.port);
      if (data.host) termBridge.host = String(data.host);
      if (data.error && !termBridge.running) termBridge.lastError = termBridgeSetupMessage(data.error);
      else if (termBridge.running) termBridge.lastError = '';
      syncTermBridgeUi();
      return data;
    } catch (err) {
      termBridge.lastError = termBridgeSetupMessage(err?.message || String(err));
      syncTermBridgeUi();
      return null;
    }
  }

  async function startTermBridge({ auto = false } = {}) {
    if (termBridge.running) return { ok: true, running: true, port: termBridge.port, host: termBridge.host };
    if (termBridge.starting) return { ok: false, pending: true, error: 'Terminal bridge is already starting' };
    const native = window.PDLNative;
    if (!native || typeof native.terminalBridgeStart !== 'function') {
      const error = termBridgeSetupMessage('Native bridge not available');
      termBridge.lastError = error;
      syncTermBridgeUi();
      if (!auto) notify(error);
      return { ok: false, error, running: false };
    }
    termBridge.starting = true;
    termBridge.lastError = '';
    syncTermBridgeUi();
    try {
      let token = '';
      try { token = String(await window.PDLVault?.getSecret?.('term-bridge-token') || ''); } catch { /* ignore */ }
      if (!token) {
        token = cryptoRandomToken();
        try { await window.PDLVault?.saveSecret?.('term-bridge-token', token); } catch { /* ignore */ }
      }
      termBridge.token = token;
      const result = await native.terminalBridgeStart(token, String(termBridge.port), '');
      const data = parseBridgeJson(result);
      if (!data) throw new Error('Native terminal bridge returned an empty response');
      if (data.ok === false || (data.running === false && data.error)) {
        throw new Error(data.error || 'Terminal bridge did not start');
      }
      termBridge.starting = false;
      termBridge.running = data.running !== false;
      if (Number(data.port) >= 1024 && Number(data.port) <= 65535) termBridge.port = Number(data.port);
      if (data.host) termBridge.host = String(data.host);
      if (!termBridge.running) throw new Error(data.error || 'Terminal bridge did not start');
      termBridge.lastError = '';
      const urlInput = $('#setBackendUrl');
      if (urlInput) urlInput.value = `ws://127.0.0.1:${termBridge.port}/term`;
      const tokenInput = $('#setBackendToken');
      if (tokenInput && !tokenInput.value) tokenInput.value = token;
      syncTermBridgeUi();
      try {
        window.dispatchEvent(new CustomEvent('pdl:terminal-bridge-status', {
          detail: { running: true, port: termBridge.port, host: termBridge.host, error: '' }
        }));
      } catch { /* ignore */ }
      if (!auto) notify('Terminal bridge started');
      return { ok: true, running: true, port: termBridge.port, host: termBridge.host };
    } catch (err) {
      const msg = termBridgeSetupMessage(err?.message || String(err));
      termBridge.starting = false;
      termBridge.running = false;
      termBridge.lastError = msg;
      syncTermBridgeUi();
      if (!auto) notify(msg);
      return { ok: false, error: msg, running: false };
    }
  }

  async function stopTermBridge() {
    const native = window.PDLNative;
    if (!native || typeof native.terminalBridgeStop !== 'function') {
      const error = termBridgeSetupMessage('Native bridge not available');
      notify(error);
      return { ok: false, error };
    }
    try {
      const data = parseBridgeJson(await native.terminalBridgeStop());
      if (!data || data.ok === false) throw new Error(data?.error || 'Terminal bridge did not stop');
      termBridge.running = false;
      termBridge.starting = false;
      termBridge.lastError = '';
      if (Number(data.port) >= 1024 && Number(data.port) <= 65535) termBridge.port = Number(data.port);
      syncTermBridgeUi();
      try {
        window.dispatchEvent(new CustomEvent('pdl:terminal-bridge-status', {
          detail: { running: false, port: termBridge.port, host: termBridge.host, error: '' }
        }));
      } catch { /* ignore */ }
      notify('Terminal bridge stopped');
      return { ok: true, running: false };
    } catch (err) {
      const msg = termBridgeSetupMessage(err?.message || String(err));
      termBridge.lastError = msg;
      syncTermBridgeUi();
      notify(msg);
      return { ok: false, error: msg };
    }
  }

  let termBridgeAutoPromise = null;
  async function ensureTermBridgeAutoStart({ force = false } = {}) {
    if (prefs.servers.mode !== 'local') {
      termBridge.autoAttempted = false;
      return null;
    }
    const native = window.PDLNative;
    if (!native || typeof native.terminalBridgeStart !== 'function') return null;
    if (termBridge.running || termBridge.starting) return { ok: true, running: true };
    if (force) termBridge.autoAttempted = false;
    if (termBridge.autoAttempted) return null;
    if (termBridgeAutoPromise) return termBridgeAutoPromise;
    termBridge.autoAttempted = true;
    termBridgeAutoPromise = (async () => {
      const status = await refreshTermBridgeStatus();
      if (status && status.running) return { ok: true, running: true };
      return await startTermBridge({ auto: true });
    })();
    try { return await termBridgeAutoPromise; }
    finally { termBridgeAutoPromise = null; }
  }

  function cryptoRandomToken() {
    const buf = new Uint8Array(16);
    crypto.getRandomValues(buf);
    return Array.from(buf).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  function sectionMcp() {
    const servers = prefs.mcpServers || [];
    return `
      <p class="set-lede">Model Context Protocol servers expose extra tools to agents. Entries are saved locally; HTTP servers can be probed from this device.</p>
      ${card('Presets', `
        <div class="set-chips">
          <button type="button" class="set-chip" data-mcp-preset="browser">Browser Automation</button>
          <button type="button" class="set-chip" data-mcp-preset="terminal">Terminal Tools</button>
          <button type="button" class="set-chip" data-mcp-preset="android">Android Bridge</button>
          <button type="button" class="set-chip" data-mcp-preset="cascade">Cascade Catalog</button>
        </div>
        <p class="set-hint">Presets add a template entry below. They do not fake a connection: a server only becomes healthy when its endpoint responds.</p>
      `)}
      ${card(`Saved servers ${servers.length ? `(${servers.length})` : ''}`, servers.length ? servers.map((s) => `
        <div class="set-list-item">
          <span class="settings-row-main"><strong>${esc(s.name)}</strong><small>${esc(s.transport)} · ${esc(s.url || 'no endpoint')}</small></span>
          <div class="set-item-actions">
            <button type="button" class="btn ghost sm" data-mcp-test="${esc(s.id)}">Test</button>
            <button type="button" class="btn ghost sm danger" data-mcp-remove="${esc(s.id)}">Remove</button>
          </div>
        </div>
        <p class="set-hint" id="mcpProbe-${esc(s.id)}"></p>`).join('') : '<p class="set-hint">No MCP servers configured yet.</p>')}
      ${card('Add custom server', `
        <div class="set-grid-2">
          ${field('Name', '<input id="mcpName" placeholder="My tools" autocomplete="off" />')}
          ${field('Transport', '<select id="mcpTransport"><option value="http">HTTP / SSE</option><option value="ws">WebSocket</option><option value="stdio">stdio (server host)</option></select>')}
        </div>
        ${field('Endpoint URL', '<input id="mcpUrl" placeholder="https://example.com/mcp" autocomplete="off" spellcheck="false" />')}
        <button type="button" class="btn primary sm" data-set-action="add-mcp">Add server</button>
      `)}
      ${note('Full MCP tool discovery requires a host-side bridge and is not enabled in this static build. Configured URLs are still probed for reachability.')}
    `;
  }

  function sectionSlash() {
    const custom = prefs.slashCommands || [];
    return `
      <p class="set-lede">Your own / commands and the prompt they expand to. Type the trigger in AI Chat and it is replaced before sending.</p>
      ${card('Built-in commands', `
        ${kv('/run <command>', 'Execute a shell command in the on-device Ubuntu terminal')}
        ${kv('/new', 'Start a fresh chat from the drawer')}
        ${kv('/clear', 'Clear the shared project thread')}
      `)}
      ${card(`Custom shortcuts ${custom.length ? `(${custom.length})` : ''}`, custom.length ? custom.map((c) => `
        <div class="set-list-item">
          <span class="settings-row-main"><strong>${esc(c.trigger)}</strong><small>${esc(c.expansion.length > 110 ? c.expansion.slice(0, 110) + '…' : c.expansion)}</small></span>
          <button type="button" class="btn ghost sm danger" data-slash-remove="${esc(c.id)}">Delete</button>
        </div>`).join('') : '<p class="set-hint">No custom commands yet.</p>'
      )}
      ${card('Add slash command', `
        <div class="set-grid-2">
          ${field('Trigger', '<input id="slashTrigger" placeholder="/audit" autocomplete="off" />')}
          ${field('Expands to', '<textarea id="slashExpansion" rows="4" placeholder="Review this project for security issues and list fixes."></textarea>')}
        </div>
        <button type="button" class="btn primary sm" data-set-action="add-slash">Save command</button>
      `)}
      ${note('Custom commands are stored locally. Built-ins are handled by the chat engine.')}
    `;
  }

  function sectionPlugins() {
    let installed = [];
    let all = [];
    try {
      all = window.PDLMarketplace?.getAllPlugins?.() || [];
      const st = window.PDLMarketplace?.loadState?.() || {};
      installed = all.filter((p) => st.plugins?.[p.id]?.installed);
    } catch { /* ignore */ }
    return `
      <p class="set-lede">Install and manage local plugins. Plugins run real project transforms and never leave the device.</p>
      ${card(`Installed ${installed.length ? `(${installed.length})` : ''}`, installed.length ? installed.map((p) => {
        const st = window.PDLMarketplace?.loadState?.() || {};
        const enabled = !!st.plugins?.[p.id]?.enabled;
        return `<div class="set-list-item">
          <span class="settings-row-main"><strong>${esc(p.name)} <span class="set-mini">v${esc(p.version || '1.0.0')}</span></strong><small>${esc(p.description || p.author || '')}</small></span>
          <span class="switch"><input type="checkbox" data-plugin-toggle="${esc(p.id)}" ${enabled ? 'checked' : ''} /><span class="switch-knob"></span></span>
        </div>`;
      }).join('') : '<p class="set-hint">No plugins installed yet.</p>')}
      ${card('Marketplace', `
        <p class="set-hint">Browse the full catalog, install plugins and AI skills, and publish your own.</p>
        <button type="button" class="btn primary sm" data-set-action="open-marketplace">Open Marketplace</button>
      `)}
      ${note('AntiGem plugin ZIP import is not enabled here; this build uses the curated local marketplace instead.')}
    `;
  }

  function sectionSkills() {
    let all = [];
    let installed = [];
    try {
      all = window.PDLMarketplace?.getAllSkills?.() || [];
      const st = window.PDLMarketplace?.loadState?.() || {};
      installed = all.filter((s) => st.skills?.[s.id]?.installed);
    } catch { /* ignore */ }
    return `
      <p class="set-lede">Agent capabilities available to the Architect, Developer, Debugger and Tester.</p>
      ${card(`Installed skills (${installed.length})`, installed.length ? installed.map((s) => `
        <div class="set-list-item">
          <span class="settings-row-main"><strong>/${esc(s.id.replace(/^skill-/, ''))} <span class="set-mini">${esc(s.name || '')}</span></strong><small>${esc((s.prompt || s.description || '').slice(0, 130))}${(s.prompt || '').length > 130 ? '…' : ''}</small></span>
        </div>`).join('') : '<p class="set-hint">No skills installed yet.</p>'
      )}
      ${card('Discover more', `
        <p class="set-hint">The marketplace includes frontend, security, testing and documentation skills.</p>
        <button type="button" class="btn primary sm" data-set-action="open-marketplace-skills">Browse skills</button>
      `)}
      ${note('Skills are injected into the matching agent prompt when installed.')}
    `;
  }

  function sectionTerminal() {
    const t = prefs.terminal;
    const st = (() => { try { return window.PDLTerminal?.state?.() || {}; } catch { return {}; } })();
    const linux = st.linux || {};
    return `
      <p class="set-lede">Terminal styling, buffer size and the bundled Ubuntu runtime. SSH mode is replaced by the WebSocket backend.</p>
      ${card('Embedded Linux rootfs', `
        <div class="set-status-line">
          <span class="status ${linux.running ? 'ok' : linux.installed ? '' : 'busy'}"><span class="dot"></span><span>${linux.running ? 'running' : linux.installed ? 'installed' : 'not installed'}</span></span>
          <span class="set-hint">${linux.installed ? 'Ubuntu 24.04 userland is ready on this device.' : 'A real Ubuntu 24.04 userland is bundled in the APK (>30 MB).'}</span>
        </div>
        <div class="set-actions">
          <button type="button" class="btn ghost sm" data-set-action="refresh-linux">Refresh</button>
          <button type="button" class="btn primary sm" data-set-action="install-linux">Install / repair</button>
          <button type="button" class="btn ghost sm" data-set-action="start-linux">Start</button>
          <button type="button" class="btn ghost sm" data-set-action="stop-linux">Stop</button>
        </div>
        <p class="set-hint" id="linuxProbe">${linux.available ? 'Native bridge available.' : 'Install the Android APK to use the bundled runtime; the web build uses the local project shell.'}</p>
      `)}
      ${card('Terminal customization', `
        <div class="set-range-head"><span>Font size</span><strong id="termFontPct">${esc(String(t.fontSize))} px</strong></div>
        <input type="range" min="9" max="20" step="0.5" value="${Number(t.fontSize)}" id="termFontRange" />
        <div class="set-grid-2">
          ${field('Cursor style', `<select data-pref="terminal.cursor"><option value="bar" ${t.cursor === 'bar' ? 'selected' : ''}>Bar</option><option value="block" ${t.cursor === 'block' ? 'selected' : ''}>Block</option><option value="underline" ${t.cursor === 'underline' ? 'selected' : ''}>Underline</option></select>`)}
          ${field('Buffer size', `<select data-pref="terminal.scrollback"><option value="1000" ${Number(t.scrollback) === 1000 ? 'selected' : ''}>1,000 lines</option><option value="4000" ${Number(t.scrollback) === 4000 ? 'selected' : ''}>4,000 lines</option><option value="10000" ${Number(t.scrollback) === 10000 ? 'selected' : ''}>10,000 lines</option></select>`)}
        </div>
        <div class="set-grid-2">
          ${field('Palette', `<select data-pref="terminal.palette"><option value="quantum" ${t.palette === 'quantum' ? 'selected' : ''}>Quantum</option><option value="amber" ${t.palette === 'amber' ? 'selected' : ''}>Amber</option><option value="mono" ${t.palette === 'mono' ? 'selected' : ''}>Monochrome</option></select>`)}
          ${field('Cursor blink', `<span class="switch switch-inline"><input type="checkbox" data-pref="terminal.blink" ${t.blink ? 'checked' : ''} /><span class="switch-knob"></span></span>`)}
        </div>
      `)}
      ${card('SSH mode', `
        ${unavailable('Use Terminal via SSH', 'Route sessions to a Termux sshd', 'Unavailable')}
        ${unavailable('Test SSH connection', 'No native SSH stack in this APK', 'Unavailable')}
      `, 'Use Servers & Connectivity → WebSocket server instead. It is token-authenticated and needs no Termux.')}
      ${note('Changes apply to the live xterm instance immediately.')}
    `;
  }

  function sectionBackups() {
    let projects = [];
    try { projects = window.PDLVault?.loadProjects?.() || []; } catch { /* ignore */ }
    return `
      <p class="set-lede">Export a portable snapshot of settings, projects and chats, or download a single project as ZIP.</p>
      ${card('Backup chats & settings', `
        <p class="set-hint">Includes preferences, provider routing, projects metadata, chat sessions and marketplace state. API keys and terminal tokens are excluded.</p>
        <button type="button" class="btn primary sm" data-set-action="export-backup">Download backup JSON</button>
      `)}
      ${card('Restore', `
        <p class="set-hint">Import a Quantum Lab backup JSON. Current local settings are replaced after confirmation.</p>
        <input type="file" id="backupFile" accept="application/json,.json" hidden />
        <button type="button" class="btn ghost sm" data-set-action="import-backup">Choose backup file</button>
      `)}
      ${card('Project ZIP', `
        ${field('Project', `<select id="backupProject">${projects.length ? projects.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('') : '<option value="">No projects</option>'}</select>`)}
        <button type="button" class="btn ghost sm" data-set-action="export-project">Download project ZIP</button>
      `)}
      ${note('Secrets stay in the encrypted vault and are never written into a backup file.')}
    `;
  }

  function sectionOpencodeConfig() {
    return `
      <p class="set-lede">Import or export the project-root opencode.json, which defines the provider chain, model ids and base URLs.</p>
      ${card('opencode.json', `
        <p class="set-hint">Import reads ./opencode.json via fetch. Export downloads the file as a blob.</p>
        <div class="set-actions">
          <button type="button" class="btn ghost sm" data-set-action="import-opencode-config">Import ./opencode.json</button>
          <button type="button" class="btn ghost sm" data-set-action="export-opencode-config">Export opencode.json</button>
        </div>
      `)}
      ${note('The config file lives at the project root: ./opencode.json')}
    `;
  }

  function sectionDataProtection() {
    return `
      <p class="set-lede">Protect local Linux data, projects and chats from accidental wipe, and reclaim space safely.</p>
      ${card('Space Manager', `
        <div class="kv"><span>Local storage used</span><span id="dpUsage">measuring…</span></div>
        <div class="kv"><span>Quota</span><span id="dpQuota">measuring…</span></div>
        <div class="set-meter"><span id="dpMeter"></span></div>
        <p class="set-hint">Temporary caches, service-worker shells and session data are safe to clear. Projects, chats and keys are untouched.</p>
        <button type="button" class="btn ghost sm" data-set-action="clear-cache">Clear temporary cache</button>
      `)}
      ${card('Uninstall protection', `
        ${unavailable('Activate uninstall protection', 'Android Device Administrator shield for sideloaded APKs', 'Requires device admin')}
        ${unavailable('Open system device-admin list', 'Opens Android system settings', 'Open settings', 'open-device-admin-settings')}
      `, 'AntiGem registers a Device Admin receiver. This build targets sideload-only Android 10+ and does not request admin rights.')}
      ${card('App Info clear-data shield', `
        ${unavailable('Replace Clear Data with Space Manager', 'Intercept Android App Info → Clear Data', 'Requires native activity')}
      `, 'Android does not let a normal app intercept its own Clear Data action without a privileged companion.')}
      ${card('Danger zone', `
        <p class="set-hint">Factory reset permanently removes projects, file history, chats, keys, settings and offline caches. Type the phrase to confirm.</p>
        <input id="resetPhrase" placeholder="iknowwhatiamdoing" autocomplete="off" spellcheck="false" />
        <button type="button" class="btn ghost sm danger" id="resetBtn" disabled data-set-action="factory-reset">Delete everything</button>
      `)}
    `;
  }

  const POLICY_LABELS = { balanced: 'Smart safety', ask: 'Ask first', standard: 'Full machine', turbo: 'Auto-run', custom: 'Custom' };

  function sectionCommands() {
    const p = normalizePermissions(prefs.permissions || {});
    prefs.permissions = p;
    const rules = p.rules || [];
    const preset = getPermissionPreset();
    return `
      <p class="set-lede">Auto-run policy, sandbox mode and tool approvals. Rules are enforced when the AI offers a runnable command.</p>
      ${card('Permission presets', `
        <div class="set-chips">
          ${PERMISSION_PRESETS.map((id) => `<button type="button" class="set-chip ${preset === id ? 'is-active' : ''}" data-perm-preset="${id}" title="${esc(PERMISSION_PRESET_LABELS[id])}">${esc(PERMISSION_PRESET_LABELS[id])}</button>`).join('')}
        </div>
        <p class="set-hint">${preset === 'auto_safe' ? 'Auto safe runs safe commands without prompts (dangerous commands are still blocked).' : preset === 'always_ask' ? 'Ask always confirms every command before it runs.' : preset === 'plan_only' ? 'Plan only blocks command execution and file mutations; reads can still be reviewed.' : 'Smart safety runs explicit safe commands and blocks denied commands.'}</p>
      `)}
      ${card('Security presets', `
        <div class="set-chips">
          ${[['balanced', 'Default', 'Terminal asks on risky commands'], ['ask', 'Ask first', 'Confirm every command'], ['standard', 'Full machine', 'Direct commands, full file access'], ['turbo', 'Turbo', 'Full auto-run'], ['custom', 'Custom', 'Granular controls']].map(([id, name, sub]) => `<button type="button" class="set-chip ${p.policy === id ? 'is-active' : ''}" data-policy="${id}" title="${esc(sub)}">${esc(name)}</button>`).join('')}
        </div>
        <p class="set-hint">Legacy compatibility presets. Selecting one maps to a permission preset.</p>
      `)}
      ${card('Enforcement', `
        ${toggleRow('Auto-run accepted commands', 'Skip the confirmation prompt when a Run button is tapped', 'permissions.autoRun', p.autoRun)}
        ${toggleRow('Review file edits', 'AI file proposals wait for your approval before writing', 'permissions.reviewEdits', p.reviewEdits)}
        ${toggleRow('Terminal sandbox isolation', 'Run commands without host network access (PRoot does not provide a true sandbox)', 'permissions.sandbox', p.sandbox)}
        ${field('Files outside workspace', `<select data-pref="permissions.externalFiles"><option value="ask" ${p.externalFiles === 'ask' ? 'selected' : ''}>Ask</option><option value="allow" ${p.externalFiles === 'allow' ? 'selected' : ''}>Allow</option><option value="deny" ${p.externalFiles === 'deny' ? 'selected' : ''}>Deny</option></select>`)}
        ${field('Default approval scope', `<select data-pref="permissions.approvalScope"><option value="once" ${p.approvalScope === 'once' ? 'selected' : ''}>Run once</option><option value="chat" ${p.approvalScope === 'chat' ? 'selected' : ''}>This chat</option><option value="workspace" ${p.approvalScope === 'workspace' ? 'selected' : ''}>Workspace</option></select>`)}
      `)}
      ${card(`Permission rules (${rules.length})`, rules.length ? rules.map((r) => `
        <div class="set-list-item">
          <span class="settings-row-main"><strong>${esc(r.decision.toUpperCase())} · ${esc(r.type)}</strong><small><code>${esc(r.pattern)}</code></small></span>
          <button type="button" class="btn ghost sm danger" data-rule-remove="${esc(r.id)}">Delete</button>
        </div>`).join('') : '<p class="set-hint">No explicit rules. Presets still apply.</p>'
      )}
      ${card('Add rule', `
        <div class="set-grid-2">
          ${field('Operation', `<select id="ruleType"><option value="command">Command</option><option value="mcp">MCP tool</option><option value="read_file">Read file</option><option value="write_file">Write file</option></select>`)}
          ${field('Decision', `<select id="ruleDecision"><option value="allow">Allow</option><option value="deny">Deny</option><option value="ask">Ask</option></select>`)}
        </div>
        ${field('Target pattern', '<input id="rulePattern" placeholder="npm* or *" autocomplete="off" spellcheck="false" />')}
        <div class="set-chips">${['*', 'npm*', 'git*', 'python3*', 'curl*'].map((t) => `<button type="button" class="set-chip" data-rule-template="${esc(t)}">${esc(t)}</button>`).join('')}</div>
        <button type="button" class="btn primary sm" data-set-action="add-rule">Save rule</button>
      `)}
      ${note('Deny rules win. Ask rules force a confirmation even in turbo mode.')}
    `;
  }

  function sectionDiagnostics() {
    return `
      <p class="set-lede">Live app metrics, network calls and an optional floating HUD.</p>
      ${card('Floating diagnostics HUD', `
        ${toggleRow('Show floating HUD', 'On-screen pill with FPS, online state and request count', 'diagnostics.hud', prefs.diagnostics.hud)}
        <p class="set-hint">Tap the pill to open this page. The HUD is draggable-free and sits above the tab bar.</p>
      `)}
      ${card('Network Inspector', `
        <div class="set-status-line"><span id="netCount" class="set-badge">0 calls</span><button type="button" class="btn ghost sm" data-set-action="clear-net">Clear logs</button></div>
        <div class="set-chips" id="netFilters">
          <button type="button" class="set-chip is-active" data-net-filter="all">All</button>
          <button type="button" class="set-chip" data-net-filter="errors">Errors</button>
          <button type="button" class="set-chip" data-net-filter="ai">AI APIs</button>
        </div>
        <div class="set-netlog" id="netLog"></div>
      `)}
      ${card('Runtime', `
        <div class="kv"><span>Connection</span><span id="diagOnline">${navigator.onLine ? 'online' : 'offline'}</span></div>
        <div class="kv"><span>Service worker</span><span>${'serviceWorker' in navigator ? (navigator.serviceWorker.controller ? 'active' : 'registered') : 'not supported'}</span></div>
        <div class="kv"><span>Agent engines</span><span>${Object.values(prefs.agents.enabled).filter(Boolean).length} / 4 enabled</span></div>
        <div class="kv"><span>Provider usage</span><span>${(() => { try { return `${window.PDLProviders.getUsage().requests || 0} requests`; } catch { return 'unknown'; } })()}</span></div>
        <div class="kv"><span>JS heap</span><span>${(() => { try { return performance.memory ? formatBytes(performance.memory.usedJSHeapSize) : 'not exposed'; } catch { return 'not exposed'; } })()}</span></div>
      `)}
      ${note('Network entries are held in memory only and capped at 200. Nothing is uploaded.')}
    `;
  }

  function sectionAgents() {
    let routing = {};
    try { routing = window.PDLProviders?.loadAgentRouting?.() || {}; } catch { /* ignore */ }
    const agents = (() => { try { return window.PDLAgents?.AGENTS || []; } catch { return []; } })();
    const enabled = prefs.agents.enabled;
    return `
      <p class="set-lede">Choose which agent engines join a turn and what every chat is told about this app.</p>
      ${card('Agent engines', agents.map((a) => {
        const assign = routing[a.id] || {};
        const ps = providerStatus(assign.provider);
        return toggleRow(a.name, `${ps.connected ? 'ready' : 'needs a key'} · ${ps.model || assign.model || 'no model'}`, `agents.enabled.${a.id}`, enabled[a.id] !== false, { badgeText: a.short || a.id });
      }).join('') || '<p class="set-hint">Agent roster not available.</p>')}
      ${card('Global context', `
        ${field('Instructions for every chat', `<textarea data-pref="agents.globalContext" rows="5" placeholder="e.g. Prefer TypeScript, keep answers short, target Android 10+.">${esc(prefs.agents.globalContext)}</textarea>`)}
        ${toggleRow('Vibrate when a chat finishes', 'One light buzz when generation stops', 'agents.vibrate', prefs.agents.vibrate)}
      `)}
      ${card('Routing', `
        ${agents.map((a) => `<div class="set-list-item"><span class="settings-row-main"><strong>${esc(a.name)}</strong><small>${esc((routing[a.id]?.provider || 'unassigned') + ' · ' + (routing[a.id]?.model || ''))}</small></span><button type="button" class="btn ghost sm" data-set-action="open-agent-team">Open team</button></div>`).join('') || '<p class="set-hint">No agents.</p>'}
      `)}
      ${note('Disabled agents are skipped for All agents and Autonomous turns; explicit @tags still route.')}
    `;
  }

  function sectionAgentClis() {
    const rows = (() => { try { return window.QLHarnesses?.getHarnessStates?.() || []; } catch { return []; } })();
    const label = { 'not-installed': 'Not installed', installing: 'Installing…', 'signed-out': 'Signed out', ready: 'Ready' };
    const statusClass = (state) => state === 'ready' ? 'ok' : state === 'installing' ? 'busy' : 'bad';
    return `
      <p class="set-lede">Install and sign in to coding CLIs inside the on-device Ubuntu environment. The app runs the official installer and browser login for you.</p>
      ${card('Agent CLIs', (rows.map((r) => {
        const dotStatus = r.state === 'ready' ? 'ready' : r.state === 'signed-out' ? 'auth' : 'missing';
        const av = agentRowIcon(r.id, dotStatus);
        return `
        <div class="set-list-item">
          ${av ? `<span class="set-agent-av">${av}</span>` : ''}
          <span class="settings-row-main">
            <strong>${esc(r.name)}</strong>
            <small><span class="status ${statusClass(r.state)}"><span class="dot"></span><span>${esc(label[r.state] || r.state)}</span></span></small>
          </span>
          <button type="button" class="btn ghost sm" data-set-action="open-harnesses">${r.state === 'ready' ? 'Manage' : 'Set up'}</button>
        </div>`;
      }).join('') || '<p class="set-hint">Open AI Logins &amp; Browser Auth to set up CLIs.</p>') + `<div class="set-actions" style="margin-top:10px"><button type="button" class="btn primary sm" data-set-action="open-accounts">Open Accounts sheet</button></div>`)}
      ${note('Install runs the official package or installer inside PRoot; Sign in opens the CLI browser login and flips the state to Ready automatically. Raw spawn errors are never shown.')}
    `;
  }

  function sectionMemory() {
    const mem = window.PDLMemory;
    const entries = mem?.list?.() || [];
    const auto = mem?.isAutoCapture?.() ?? true;
    const globalCount = entries.filter((e) => (e.scope || 'global') === 'global').length;
    const projectCount = entries.filter((e) => e.scope === 'project').length;
    const projectName = (id) => {
      try { return (window.PDLVault?.loadProjects?.() || []).find((p) => p.id === id)?.name || id; } catch { return id; }
    };
    return `
      <p class="set-lede">The AI carries these memories into every chat and agent run, so old chats stay useful. Global memories apply everywhere; project memories apply only in that project.</p>
      ${card('Add a memory', `
        <div class="field"><label for="memAddInput">Remember this</label><input id="memAddInput" placeholder="e.g. My app id is com.abid.notes and releases use the pinned signing key" autocomplete="off" /></div>
        <div class="field"><label for="memScopeSelect">Scope</label>
          <select id="memScopeSelect">
            <option value="global" selected>Global (all projects)</option>
            <option value="project">Current project</option>
          </select>
        </div>
        <button type="button" class="btn primary sm" data-set-action="memory-add">Save memory</button>
        <p class="set-hint">Tip: in chat, the “Remember” button saves to the current project (or global if no project is open).</p>
      `)}
      ${card('Capture', `
        <div class="set-list-item">
          <span class="settings-row-main"><strong>Auto-capture chat summaries</strong><small>After each reply, save a short summary of the turn (project-scoped when a project is open)</small></span>
          <button type="button" class="btn ghost sm" data-set-action="memory-toggle">${auto ? 'Turn off' : 'Turn on'}</button>
        </div>
        <div class="set-list-item">
          <span class="settings-row-main"><strong>Saved memories</strong><small>${entries.length} total · ${globalCount} global · ${projectCount} project</small></span>
          <span style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
            <button type="button" class="btn ghost sm" data-set-action="memory-clear-global">Clear global</button>
            <button type="button" class="btn ghost sm" data-set-action="memory-clear">Clear all</button>
          </span>
        </div>
      `)}
      ${card('Remembered', entries.length ? entries.slice().reverse().map((e) => {
        const scopeLabel = e.scope === 'project' ? `project · ${projectName(e.projectId)}` : 'global';
        const pinLabel = e.pinned ? 'Unpin' : 'Pin';
        return `
        <div class="set-list-item">
          <span class="settings-row-main">
            <strong>${esc(e.text.slice(0, 140))}${e.pinned ? ' <span style="opacity:.7">(pinned)</span>' : ''}</strong>
            <small>${esc(scopeLabel)} · ${esc(e.source || 'manual')} · ${new Date(e.at).toLocaleString()}</small>
          </span>
          <span style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
            <button type="button" class="btn ghost sm" data-set-action="memory-pin" data-memory-id="${esc(e.id)}" data-memory-pinned="${e.pinned ? '1' : '0'}">${pinLabel}</button>
            <button type="button" class="btn ghost sm" data-set-action="memory-delete" data-memory-id="${esc(e.id)}">Delete</button>
          </span>
        </div>`;
      }).join('') : '<p class="set-hint">Nothing saved yet. Memories can also be saved from any AI reply with the Remember button.</p>')}
    `;
  }

  function sectionModelAccounts() {
    const providers = window.PDLProviders?.PROVIDERS || [];
    const chatModel = window.PDLProviders?.getChatModel?.() || null;
    const rows = providers.map((p) => {
      const st = window.PDLProviders?.getProviderState?.(p.id);
      const connected = !!st?.connected;
      const enabled = window.PDLProviders?.isEnabled?.(p.id) !== false;
      const model = chatModel && chatModel.providerId === p.id ? chatModel.model : '';
      const av = agentRowIcon(p.id, connected ? 'ready' : 'auth');
      return `
        <div class="set-list-item">
          ${av ? `<span class="set-agent-av">${av}</span>` : ''}
          <span class="settings-row-main">
            <strong>${esc(p.name)}</strong>
            <small>${connected ? 'Signed in' : 'Signed out'} · ${enabled ? 'On' : 'Off'}${model ? ` · ${esc(model)}` : ''}</small>
          </span>
          <span style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
            <button type="button" class="btn ghost sm" data-set-action="provider-toggle" data-provider="${esc(p.id)}">${enabled ? 'Turn off' : 'Turn on'}</button>
            ${connected
              ? `<button type="button" class="btn ghost sm" data-set-action="provider-signout" data-provider="${esc(p.id)}">Log out</button>
                 <button type="button" class="btn ghost sm" data-set-action="provider-switch" data-provider="${esc(p.id)}">Switch account</button>`
              : `<button type="button" class="btn primary sm" data-set-action="provider-signin" data-provider="${esc(p.id)}">Sign in</button>`}
          </span>
        </div>`;
    }).join('');
    return `
      <p class="set-lede">Turn each ready-to-use model on or off, log in or out, or switch accounts.</p>
      ${card('Models & accounts', (rows || '<p class="set-hint">No providers available.</p>') + `<div class="set-actions" style="margin-top:10px"><button type="button" class="btn primary sm" data-set-action="open-accounts">Open Unified Accounts</button></div>`)}
      ${note('Turned-off providers stay configured but are skipped when picking a chat target. Logging out removes the saved API key from this device.')}
    `;
  }

  function engineSection({ title, lede, providerId, cliProviderId, harness = false, memory = false }) {
    const ps = providerStatus(providerId);
    const cli = cliProviderId ? providerStatus(cliProviderId) : null;
    return `
      <p class="set-lede">${esc(lede)}</p>
      ${card('Account & models', `
        <div class="set-status-line">
          <span class="status ${ps.connected ? 'ok' : 'busy'}"><span class="dot"></span><span>${esc(ps.label)}</span></span>
          <span class="set-hint">${esc(ps.model || 'no model selected')}</span>
        </div>
        <div class="set-actions">
          <button type="button" class="btn primary sm" data-set-provider="${esc(providerId)}">Configure ${esc(title)}</button>
          ${harness ? '<button type="button" class="btn ghost sm" data-set-action="open-harnesses">Browser sign-in</button>' : ''}
        </div>
      `)}
      ${(() => {
        const cliLabel = /\bcli\b/i.test(String(title)) ? String(title) : `${title} CLI`;
        const harnessId = cliProviderId || (harness ? providerId : '');
        const env = (() => { try { return window.PDLHarnesses?.getEnvStatus?.() || {}; } catch { return {}; } })();
        const states = (() => { try { return window.PDLHarnesses?.getHarnessStates?.() || []; } catch { return []; } })();
        const hs = states.find((x) => x && x.id === harnessId) || null;
        const installed = !!(hs?.installed || (harnessId === 'agy-cli' && env.agyCli) || (harnessId === 'gemini-cli' && env.geminiCli) || (harnessId === 'claude-cli' && env.claudeCli) || (harnessId === 'codex-cli' && env.codexCli) || (harnessId === 'opencode-cli' && env.opencodeCli));
        const ready = !!(hs?.ready || (harnessId === 'agy-cli' && env.agyAuthed) || (harnessId === 'gemini-cli' && env.geminiAuthed) || (harnessId === 'claude-cli' && env.claudeAuthed) || (harnessId === 'codex-cli' && env.codexAuthed));
        const version = hs?.version || '';
        const binary = hs?.path || (installed ? 'detected in PRoot' : 'Not installed');
        const status = ready ? 'Ready' : (installed ? 'Installed' : 'Not installed');
        return card('CLI', `
        ${kv('CLI binary', binary)}
        ${kv('Version', version || (installed ? 'detected' : '—'))}
        ${kv('Status', status)}
        ${kv('Execution', 'BYOK HTTP API' + (cli ? ` · CLI route ${cli.connected ? 'connected' : 'not connected'}` : ''))}
        ${installed
          ? `<div class="set-actions"><button type="button" class="btn primary sm" data-set-action="open-harnesses">Manage ${esc(cliLabel)}</button></div>`
          : unavailable(`Install ${esc(cliLabel)}`, 'Installs on demand inside PRoot Ubuntu (no bundled binaries).', 'Not installed')}
      `, 'CLIs run inside the on-device Ubuntu/PRoot environment when installed. Nothing is bundled in the APK.');
      })()}
      ${memory ? card('Memory', `
        ${field('Instructions (CLAUDE.md style)', `<textarea data-pref="claudeMemory" rows="5" placeholder="Project conventions, commands and preferences the assistant should remember.">${esc(prefs.claudeMemory)}</textarea>`)}
        <p class="set-hint">Included in the system prompt for every chat.</p>
      `) : ''}
      ${card('Permissions', `
        <p class="set-hint">Approval policy is shared across all engines.</p>
        <button type="button" class="btn ghost sm" data-set-section="commands">Open Commands & Permissions</button>
      `)}
    `;
  }

  function sectionJarvis() {
    const j = prefs.jarvis;
    const SR = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
    const TTS = 'speechSynthesis' in window;
    return `
      <p class="set-lede">Hands-free voice control of Quantum Lab. Tap the orb to talk; the transcript goes to AI Chat.</p>
      ${card('Master switch', `
        ${toggleRow('Enable Jarvis', 'Show the floating voice orb on every screen', 'jarvis.enabled', j.enabled)}
        <div class="set-status-line">
          <span class="status ${SR ? 'ok' : 'bad'}"><span class="dot"></span><span>${SR ? 'speech recognition ready' : 'speech recognition unavailable'}</span></span>
          <span class="set-hint">${TTS ? 'voice output ready' : 'voice output unavailable'}</span>
        </div>
      `)}
      ${card('Agent & personality', `
        ${field('Route commands to', `<select data-pref="jarvis.agent"><option value="chat" ${j.agent === 'chat' ? 'selected' : ''}>AI Chat</option><option value="agents" ${j.agent === 'agents' ? 'selected' : ''}>Agent team</option></select>`)}
        <div class="set-grid-2">
          ${field('Your name', textInput('jarvis.userName', j.userName, 'e.g. Abid'))}
          ${field('Wake phrase', textInput('jarvis.wakePhrase', j.wakePhrase, 'Hey Jarvis'))}
        </div>
        ${field('Persona instructions', `<textarea data-pref="jarvis.persona" rows="4" placeholder="Speak like a concise engineering copilot.">${esc(j.persona)}</textarea>`)}
      `)}
      ${card('Listening & sending', `
        ${toggleRow('Auto-send after speech', 'Send the transcript as soon as you stop talking', 'jarvis.autoSend', j.autoSend)}
        ${toggleRow('Continuous listening', 'Restart the microphone after each answer (battery heavy)', 'jarvis.continuous', j.continuous)}
        <div class="set-grid-2">
          ${field('Send phrase', textInput('jarvis.sendPhrase', j.sendPhrase, 'send it'))}
          ${field('Cancel phrase', textInput('jarvis.cancelPhrase', j.cancelPhrase, 'never mind'))}
        </div>
        <button type="button" class="btn primary sm" data-set-action="jarvis-listen">${icon('play')} Start listening</button>
      `)}
      ${card('Voice output', `
        ${toggleRow('Speak replies', 'Read assistant answers with on-device text-to-speech', 'jarvis.voice', j.voice)}
        ${toggleRow('Quiet mode', 'Silence voice output but keep listening', 'jarvis.quiet', j.quiet)}
        <div class="set-grid-2">
          ${field('Speech rate', `<input type="range" min="0.6" max="1.6" step="0.05" value="${Number(j.rate)}" data-pref="jarvis.rate" data-kind="number" />`)}
          ${field('Pitch', `<input type="range" min="0.6" max="1.6" step="0.05" value="${Number(j.pitch)}" data-pref="jarvis.pitch" data-kind="number" />`)}
        </div>
        <button type="button" class="btn ghost sm" data-set-action="jarvis-test">Test voice</button>
      `)}
      ${card('Tasks, approvals & screen', `
        ${toggleRow('Announce task completion', 'Speak a short notice when an answer finishes', 'jarvis.announceTasks', j.announceTasks)}
        ${toggleRow('Voice approvals', 'Accept spoken yes/no for command approvals', 'jarvis.approvals', j.approvals)}
        ${toggleRow('Keep screen on while listening', 'Request a screen wake lock during voice sessions', 'jarvis.keepAwake', j.keepAwake)}
        ${field('Orb style', `<select data-pref="jarvis.orb"><option value="aurora" ${j.orb === 'aurora' ? 'selected' : ''}>Aurora</option><option value="pulse" ${j.orb === 'pulse' ? 'selected' : ''}>Pulse</option><option value="mono" ${j.orb === 'mono' ? 'selected' : ''}>Mono</option></select>`)}
      `)}
      ${card('Jarvis chat', `
        ${toggleRow('Conversation memory', 'Keep the current chat session between voice commands', 'jarvis.memory', j.memory)}
        ${toggleRow('Screen context', 'Mention the active view in the prompt', 'jarvis.screenContext', j.screenContext)}
      `)}
      ${note(SR ? 'Uses the Web Speech API of your browser/WebView. Audio is processed by the platform speech service.' : 'Speech recognition needs Chrome or a WebView with the Web Speech API. Voice output still works where speechSynthesis exists.')}
    `;
  }

  function sectionRuntime(kind) {
    const st = (() => { try { return window.PDLTerminal?.state?.() || {}; } catch { return {}; } })();
    const linux = st.linux || {};
    const map = {
      termux: {
        title: 'Termux Support',
        lede: 'AntiGem builds on Termux. Quantum Lab bundles its own Ubuntu 24.04 runtime and needs no Termux app, root or `pkg` bootstrap.',
        body: `${card('Bundled runtime', `
          <div class="kv"><span>Ubuntu 24.04</span><span>${linux.installed ? 'installed' : 'in APK'}</span></div>
          <div class="kv"><span>Running</span><span>${linux.running ? 'yes' : 'no'}</span></div>
          <div class="set-actions">
            <button type="button" class="btn ghost sm" data-set-action="open-terminal">Open terminal</button>
            <button type="button" class="btn primary sm" data-set-action="install-linux">Install / repair</button>
          </div>
        `)}${card('Termux:API', unavailable('termux-api bridge', 'Battery, camera, SMS and sensor commands', 'Not bundled'))}`
      },
      'termux-api': {
        title: 'Termux:API',
        lede: 'Termux:API exposes Android sensors and hardware to shell scripts. This build has no Termux companion app.',
        body: `${card('Status', `
          ${kv('termux-api package', 'not installed')}
          ${kv('Companion app', 'not installed')}
          ${unavailable('Install termux-api', 'Needs a Termux package manager and companion app', 'Unavailable')}
        `)}${note('Clipboard, share-sheet and file export are handled by the Quantum Lab UI instead.')}`
      },
      x11: {
        title: 'X11 Desktop',
        lede: 'Run graphical Linux desktop apps with Termux:X11. This APK bundles a headless PRoot userland, not an X server.',
        body: `${card('Desktop environment', `
          ${unavailable('Install Termux:X11', 'Requires a companion X server APK', 'Unavailable')}
          ${unavailable('Install XFCE / LXQt', 'No X server in the bundled runtime', 'Unavailable')}
        `)}${card('Alternative', `
          <p class="set-hint">Use the terminal for CLI tools, or open project previews in Preview Studio.</p>
          <button type="button" class="btn ghost sm" data-set-action="open-terminal">Open terminal</button>
        `)}`
      },
      rea: {
        title: 'REA · Reverse Engineering',
        lede: 'REA is an MCP server for APK, Flutter, React Native and native code analysis, installed inside a proot-distro container.',
        body: `${card('Status', `
          ${kv('Container', 'not installed')}
          ${kv('REA tools', 'not installed')}
        `)}${card('Manual setup', `
          <p class="set-hint">The terminal ships apt and Python. You can install analysis tools yourself; nothing is downloaded automatically.</p>
          <button type="button" class="btn ghost sm" data-set-action="open-terminal">Open terminal</button>
        `)}`
      },
      'android-dev': {
        title: 'Android Development',
        lede: 'Install the Android toolchain inside the bundled Ubuntu container, then build and install APKs on this phone.',
        body: renderAndroidDevelopment()
      }
    };
    const info = map[kind] || map.termux;
    return `<p class="set-lede">${esc(info.lede)}</p>${info.body}`;
  }

  const ANDROID_DEV_TOOLS = [
    { id: 'java', title: 'Java (JDK 17)', size: '≈300 MB', detail: 'OpenJDK 17 — required for Java/Android/Gradle builds', command: 'apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y openjdk-17-jdk', versionCmd: 'java -version 2>&1 | head -n 1' },
    { id: 'kotlin', title: 'Kotlin', size: '≈80 MB', detail: 'Kotlin compiler (kotlinc) for Kotlin apps', command: 'apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y kotlin', versionCmd: 'kotlinc -version 2>&1 | tail -n 1' },
    { id: 'gradle', title: 'Gradle', size: '≈120 MB', detail: 'Gradle build tool for Java/Kotlin/Android projects', command: 'apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y gradle', versionCmd: 'gradle --version 2>/dev/null | grep Gradle | head -n 1' },
    { id: 'build-essentials', title: 'Build essentials (Git/zip/curl)', size: '≈50 MB', detail: 'git, unzip, zip, curl, wget for project/build workflows', command: 'apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y git unzip zip curl wget', versionCmd: 'git --version 2>&1 | head -n 1' },
    { id: 'sdk', title: 'Android SDK', size: '≈2–4 GB', detail: 'Command-line tools, platform-tools, Android 35 and build-tools', command: 'set -e; apt-get update; DEBIAN_FRONTEND=noninteractive apt-get install -y unzip wget; mkdir -p /opt/android-sdk/cmdline-tools; cd /tmp; wget --progress=dot:giga https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip -O android-tools.zip; rm -rf /opt/android-sdk/cmdline-tools/latest /tmp/cmdline-tools; unzip -q android-tools.zip -d /tmp/cmdline-tools; mv /tmp/cmdline-tools/cmdline-tools /opt/android-sdk/cmdline-tools/latest; yes | /opt/android-sdk/cmdline-tools/latest/bin/sdkmanager --sdk_root=/opt/android-sdk --licenses >/dev/null 2>&1 || true; /opt/android-sdk/cmdline-tools/latest/bin/sdkmanager --sdk_root=/opt/android-sdk "platform-tools" "platforms;android-35" "build-tools;35.0.0"; printf "export ANDROID_HOME=/opt/android-sdk\\nexport PATH=\\$PATH:\\$ANDROID_HOME/platform-tools:\\$ANDROID_HOME/cmdline-tools/latest/bin\\n" > /etc/profile.d/android-sdk.sh', versionCmd: 'test -d /opt/android-sdk && echo Android SDK installed || echo not installed' },
    { id: 'flutter', title: 'Flutter SDK', size: '≈1.5 GB', detail: 'Flutter stable SDK for Flutter apps (Android)', command: 'set -e; apt-get update; DEBIAN_FRONTEND=noninteractive apt-get install -y git curl unzip xz-utils zip libglu1-mesa; if [ -d /opt/flutter/.git ]; then cd /opt/flutter && git pull --ff-only; else rm -rf /opt/flutter && git clone --depth 1 -b stable https://github.com/flutter/flutter.git /opt/flutter; fi; export PATH="$PATH:/opt/flutter/bin"; flutter --version || true; printf "export PATH=\\\\$PATH:/opt/flutter/bin\\\\n" > /etc/profile.d/flutter.sh', versionCmd: '(/opt/flutter/bin/flutter --version 2>/dev/null | head -n 1) || echo not installed' },
    { id: 'react-native', title: 'React Native', size: '≈700 MB', detail: 'Node, npm and React Native CLI helpers', command: 'set -e; apt-get update; DEBIAN_FRONTEND=noninteractive apt-get install -y nodejs npm; npm install -g react-native-cli', versionCmd: 'react-native --version 2>&1 | head -n 1' },
    { id: 'cpp', title: 'C / C++', size: '≈350 MB', detail: 'GCC, G++, CMake, Ninja and Make', command: 'apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y build-essential cmake ninja-build', versionCmd: 'g++ --version 2>&1 | head -n 1' },
    { id: 'python', title: 'Python', size: '≈180 MB', detail: 'Python 3, pip, venv and native build headers', command: 'apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y python3 python3-pip python3-venv python3-dev', versionCmd: 'python3 --version 2>&1 | head -n 1' },
    { id: 'web', title: 'HTML / CSS / JavaScript', size: '≈120 MB', detail: 'Node.js, npm and a local static web toolchain', command: 'apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y nodejs npm', versionCmd: 'node --version 2>&1 | head -n 1' }
  ];

  function renderAndroidDevelopment() {
    const installed = prefs.androidDev?.installed || {};
    const rows = ANDROID_DEV_TOOLS.map((tool) => {
      const ready = installed[tool.id] === true;
      return `<div class="set-list-item">
        <span class="settings-row-main"><strong>${esc(tool.title)} ${badge(tool.size)}</strong><small>${esc(tool.detail)}</small></span>
        <button type="button" class="btn ${ready ? 'ghost' : 'primary'} sm" data-set-action="install-dev-tool" data-dev-tool="${esc(tool.id)}">${ready ? 'Reinstall' : 'Install'}</button>
      </div>`;
    }).join('');
    return `${card('Build Android apps on this phone', `
      <div class="set-status-line"><span class="status ok"><span class="dot"></span><span>Ubuntu tool container</span></span><span class="set-hint">Tools install only when you choose them.</span></div>
      <p class="set-hint">Kotlin/Java, Android SDK, Flutter, React Native, C/C++, Python and HTML/CSS/JavaScript are supported through the real terminal. Storage estimates are approximate and packages may vary by CPU/architecture.</p>
      <button type="button" class="btn ghost sm" data-set-action="open-terminal">Open terminal</button>
    `)}${card('Install tools', rows)}${card('Build & install', `
      <p class="set-hint">APK Builder generates a real Gradle project and can build through GitHub Actions. After downloading an APK, select it below to open Android’s installer on the phone.</p>
      <div class="set-actions"><button type="button" class="btn primary sm" data-set-action="open-apk-studio">Open APK Builder</button><button type="button" class="btn ghost sm" data-set-action="choose-apk">Install APK</button></div>
      <input type="file" id="installApkFile" accept=".apk,application/vnd.android.package-archive" hidden />
      <p class="set-hint" id="devToolProbe">APK installation requires the Android APK build and the “install unknown apps” permission for Quantum Lab.</p>
    `)}${note('Install size is not the APK size: the Android SDK and Flutter are large developer toolchains. Keep several GB free before installing them.')}`;
  }

  function sectionGitHub() {
    let user = null;
    try { user = window.PDLGitHub?.getCachedUser?.(); } catch { /* ignore */ }
    return `
      <p class="set-lede">Sign in with a personal access token, clone repositories and push with the Git Data API.</p>
      ${card('Account', `
        <div class="set-status-line">
          <span class="status ${user ? 'ok' : 'busy'}"><span class="dot"></span><span>${user ? `@${esc(user.login)}` : 'not signed in'}</span></span>
          <span class="set-hint">${user ? 'token stored in the encrypted vault' : 'a fine-grained token with repo scope works'}</span>
        </div>
        <button type="button" class="btn primary sm" data-set-action="open-github">Open GitHub studio</button>
      `)}
      ${card('Repositories', `
        <p class="set-hint">Search, clone and open repositories from the studio. Clone URLs and browser links are generated from real API responses.</p>
        ${unavailable('Install gh CLI', 'GitHub CLI inside the phone runtime', 'Not bundled')}
      `)}
      ${note('The GitHub token never leaves the encrypted on-device vault.')}
    `;
  }

  function sectionAdb() {
    return `
      <p class="set-lede">Connect the terminal's adb to this phone over Android 11+ Wireless debugging.</p>
      ${card('Status', `
        ${kv('adb binary', 'not installed')}
        ${kv('Wireless debugging', 'not connected')}
        ${unavailable('Open Developer options', 'Enable USB or wireless debugging on Android', 'Open settings', 'open-developer-settings')}
        ${unavailable('Install android-tools', 'Needs a package manager and host adb', 'Unavailable')}
        ${unavailable('Open Wireless debugging settings', 'Use Android Developer Options to pair this phone', 'Open settings', 'open-wireless-settings')}
      `)}
      ${note('AntiGem bundles android-tools in its Linux image. Quantum Lab is sideload-only with targetSdk 28 and does not include adb.')}
    `;
  }

  function sectionAndroidAutomation() {
    return `
      <p class="set-lede">Let AI agents see and control this phone through an accessibility service.</p>
      ${card('Status', `
        ${kv('Accessibility service', 'not registered')}
        ${kv('Screenshots', 'unavailable')}
        ${unavailable('Open Accessibility settings', 'Enable an accessibility service for Android automation', 'Open settings', 'open-accessibility-settings')}
      `)}
      ${note('This app does not request accessibility or screen-capture permissions. Agent tools are limited to the project files, terminal, and explicitly approved browser sessions you open.')}
    `;
  }

  function sectionChangelog() {
    const entries = [
      ['1.8.2', 'FIX', 'Real CLI install/update, browser sign-in & live CLI chat progress', 'CLI Install/Update now really installs or upgrades inside PRoot, auto-upgrades Node.js to v22.24.0 for modern npm CLIs, and verifies every binary with --version before showing success. Browser/Gmail OAuth flows (Gemini, Codex device auth, Claude, Antigravity) keep stdin open for pasted codes and only mark Ready after token validation; OpenCode needs no login and runs the free deepseek-v4.1-flash-free model. CLI chat now streams live reasoning and tool steps (Tool: name, args/output summaries, session/model stage) in the working strip and process timeline. Removed the CLI API-key prompt.'],
      ['1.8.1', 'FIX', 'Universal transparent app icon (pyramid only)', 'All launcher, adaptive foreground, PWA/favicon and source icon PNGs regenerated from the glass pyramid on a fully transparent background with clean alpha edges. Removed magenta/black/white backdrops and in-app dark logo boxes; pyramid front kept; adaptive background stays transparent.'],
      ['1.8.0', 'NEW', 'Media Studio: image & video generation + 20 providers', 'New Media Studio for real image generation (Pollinations free keyless, Gemini image models, Pollinations Flux key) and video generation (Veo 3.1 Fast / Seedance / Wan via Pollinations key, Veo via Gemini key) with preview, download and recent history. Provider catalog expanded to 20 providers (adds OmniRoute local router and Pollinations AI) alongside 5 CLI harnesses.'],
      ['1.7.7', 'NEW', 'Process Expo & transparent icon', 'Live collapsible process timeline shows waiting/thinking/writing/tool steps with elapsed time (no more blank waits). App icon background made transparent (pyramid kept).'],
      ['1.7.7', 'NEW', 'Chat polish, model picker, system_info, dev templates & controls', 'Smarter chat auto-scroll, follow-up suggestions, edit/copy actions, process-expo tool steps. Model picker search + recent. New system_info agent tool. Separate Java/Kotlin/Gradle/Android SDK/Flutter install buttons with size/remaining info. Permissions Center + Tools Manager. Kotlin/Java/Flutter/HTML/Python project templates. Android launcher icon transparent fix.'],
      ['1.7.6', 'NEW', 'Process Expo & transparent icon', 'Live collapsible process timeline in assistant messages with elapsed time. Web/PWA icon pink background removed (transparent).'],
      ['1.7.5', 'NEW', 'Memory scope, update UX, agent power-ups & local automations', 'Global + per-project persistent memory (scoped, pinned, auto-capture) injected into prompts with Settings management. Real update-available UX (version compare, status/changelog, boot check toast). New agent tools: git (safe shell-gated), web_fetch (read-only http(s), private-URL blocked), plan_todo (local per-project plan). Local automations/reminders scheduler (runs while app is open).'],
      ['1.7.4', 'NEW', 'Live thinking, browser action audit & safer CLI permission gate', 'Live streaming thinking/reasoning with elapsed/char counter and multi-segment collapsible blocks; browser tool actions audited; Allow all no longer auto-denies safe CLI tool requests (dangerous commands still blocked).'],
      ['1.7.3', 'FIX', 'Real CLI status, sign-in paste detection & on-demand update/uninstall', 'Real installed/ready CLI state, auto-detected paste mode for remote-callback OAuth URLs, and on-demand CLI update/uninstall in PRoot (no APK-bundled binaries).'],
      ['1.7.2', 'NEW', 'Browser-first CLI Google sign-in', 'Sign-in opens OAuth URL in browser and auto-polls auth state; agy/codex prefer localhost callback flows, claude uses remote callback with paste fallback.'],
      ['1.7.1', 'FIX', 'Codex exec fix & harness sign-in improvements', 'Codex exec passes prompt as positional arg with --skip-git-repo-check/-C workspace; browser sign-in code paste flow and CLI download progress improved.'],
      ['1.7.0', 'NEW', 'Provider tool loop: project file/shell tools', 'Project-confined file/shell agent tools (list/read/write/edit/delete/mkdir/shell_exec/install_package) wired into provider tool loop with permission presets and dangerous-command/path-confinement safety gates.'],
      ['1.6.3', 'IMPROVED', 'Clean AntiGem-style Chat UI, agent icons & mobile dock fixes', 'Added 5 circular agent SVG icons (Antigravity, Claude, OpenCode, Codex, DeepSeek) with synced status dots across chat, drawer filters, Accounts sheet and settings; streamlined the chat top bar, empty state and composer; moved the Accounts trigger to the bottom of the Sessions drawer; and hid the bottom dock and terminal toolbar while the mobile keyboard is open.'],
      ['1.6.2', 'NEW', 'Unified Accounts sheet & dock avatars', 'Added the AntiGem-style Accounts bottom sheet showing real per-CLI status, discovered CLI versions, optional real account/plan details, Sign in / Sign out / Settings actions, and stacked circular account avatars in the bottom dock and header.'],
      ['1.6.1', 'NEW', 'Context Memory, usage bar & working strip', 'Added collapsible Context Memory summary cards, automatic older-turn compression near context limits, per-message token/usage bars, and live working status strip with Stop control.'],
      ['1.5.7', 'FIX', 'Auto-switch to a working model', 'When a saved model id is retired (for example an old OpenRouter free slug), provider tests and chat requests now fetch the live model list, retry with a working chat model automatically, and save it for future messages. Errors about auth, quota or rate limits are never auto-switched.'],
      ['1.5.7', 'NEW', 'Memory, model accounts & Leader mode', 'Persistent memory is injected into every chat and agent run (auto-captured summaries plus manual Remember and a Settings memory manager). Providers get On/Off, Log out and Switch account controls. A new Team Leader (Turbo) agent mode plans the request, divides tasks between the specialists and posts a final summary.'],
      ['1.5.6', 'NEW', 'Browser tools in AI chat & agents', 'Provider tool calling wires navigate, screenshot, click, type, readText, waitFor, back and close into chat and the four-agent team with session/per-URL approval gates, dangerous-scheme blocking, a 6-round tool loop, provider-shaped screenshot payloads, and visible tool/approval status.'],
      ['1.5.6', 'FIX', 'Updated Gemini model IDs', 'Replaced deprecated Gemini 2.x model IDs with current stable Gemini 3.x models: gemini-3.5-flash-lite, gemini-3.6-flash, gemini-3.8-flash and gemini-3.1-flash-lite. Updated provider catalogs, routing defaults, opencode.json and tests.'],
      ['1.5.5', 'NEW', 'Mobile optimization, local proxy & failover', 'Android foreground service with PARTIAL_WAKE_LOCK during long CLI/Gradle runs, CliBridge session wake-lock wiring, agent-working notifications from web/agents.js via window.PDNative.notifyAgentWorking, and visualViewport-driven terminal reflow. Local OpenAI-compatible loopback proxy wired into Settings with vault token, native approval, running banner and stop button. Provider failover tests fixed and included in npm test; opencode.json import/export available in Settings.'],
      ['1.5.4', 'NEW', 'In-app APK self-update', 'Updater state machine wired to the app shell, Settings, and native AppUpdater bridge with SHA-256 checksum + signing-certificate verification, PackageInstaller in-place install (Android 10+), FileProvider fallback (pre-Android 10), and actionable key-mismatch guidance.'],
      ['1.5.3', 'NEW', 'Persistent CLI bridge', 'Long-lived stdio CLI bridge with line-delimited JSON, Claude stream-json adapter, native first-use approval, PRoot CliBridge wiring, and safe harness fallback.'],
      ['1.5.2', 'NEW', 'Agent-driven browser control', 'Browser agent is wired into the app shell, service worker, and Android WebView bridge with native approval dialogs, blocked dangerous URL schemes, and a visible Stop banner.'],
      ['1.5.1', 'SECURITY', 'Shell injection fix in CLI harnesses', 'CLI harnesses now run via explicit argv arrays with shell:false (no shell-string interpolation of prompts or user text).'],
      ['1.4.1', 'IMPROVED', 'Update notifications', 'Old installed versions are notified after Quantum Lab updates; Android also shows a local system notification.'],
      ['1.4.0', 'NEW', 'Settings & Preferences', 'AntiGem-style settings hub with themes, appearance scaling, terminal, backups, permissions, diagnostics, Jarvis voice controls, runtime and about pages.'],
      ['1.3.2', 'IMPROVED', 'Quantum Lab rename', 'Repository, PWA, APK pipeline and all live URLs renamed to quantum-lab.'],
      ['1.3.0', 'NEW', 'Glass pyramid icon', 'New adaptive launcher icon and matching PWA icons at 192/512/maskable.'],
      ['1.2.0', 'NEW', 'AI logins & dev environment', 'AntiGem-style browser OAuth harnesses, complete environment installer and GitHub repo hub.'],
      ['1.1.0', 'NEW', 'Bundled Ubuntu runtime', 'PRoot Ubuntu 24.04 with bash, Python 3, Node 18, npm and apt — no root, no Termux.'],
      ['1.0.0', 'NEW', 'First release', 'Offline-first AI chat, projects, editor, terminal, GitHub, APK builder and PWA shell.']
    ];
    return `
      <p class="set-lede">Every Quantum Lab version and what changed.</p>
      <div class="set-timeline">
        ${entries.map(([v, tag, title, body]) => `<div class="set-timeline-item">
          <div class="set-timeline-dot"></div>
          <div class="set-timeline-card">
            <div class="set-timeline-head"><strong>v${esc(v)}</strong><span class="set-tag ${tag.toLowerCase()}">${esc(tag)}</span></div>
            <h3>${esc(title)}</h3><p>${esc(body)}</p>
          </div>
        </div>`).join('')}
      </div>
    `;
  }

  function sectionAutomations() {
    const items = window.PDLAutomation?.list?.() || [];
    const rows = items.map((it) => {
      const when = it.schedule.kind === 'interval'
        ? `Every ${it.schedule.everyMinutes} min${it.nextRunAt ? ` · next ${window.PDLAutomation.formatWhen(it.nextRunAt)}` : ''}`
        : `${it.schedule.at ? window.PDLAutomation.formatWhen(it.schedule.at) : 'No time'}${it.nextRunAt ? '' : (it.lastRunAt ? ' · done' : '')}`;
      return `
        <div class="set-list-item">
          <span class="settings-row-main">
            <strong>${esc(it.title)}</strong>
            <small>${esc(it.type === 'chat_prompt' ? 'Prompt' : 'Reminder')} · ${esc(when)} · ${it.enabled ? 'On' : 'Off'}${it.lastRunAt ? ` · last ${esc(window.PDLAutomation.formatWhen(it.lastRunAt))}` : ''}</small>
            ${it.text ? `<small style="opacity:.8">${esc(it.text.slice(0, 120))}</small>` : ''}
          </span>
          <span style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
            <button type="button" class="btn ghost sm" data-set-action="automation-toggle" data-automation-id="${esc(it.id)}" data-automation-enabled="${it.enabled ? '1' : '0'}">${it.enabled ? 'Turn off' : 'Turn on'}</button>
            <button type="button" class="btn ghost sm" data-set-action="automation-run" data-automation-id="${esc(it.id)}">Run now</button>
            <button type="button" class="btn ghost sm" data-set-action="automation-delete" data-automation-id="${esc(it.id)}">Delete</button>
          </span>
        </div>`;
    }).join('');

    return `
      <p class="set-lede">Local reminders and saved prompts. They run while Quantum Lab is open (no server, no paid background service). When due, you’ll get an in-app toast/notification.</p>
      ${card('Add automation', `
        <div class="field"><label for="autoTitle">Title</label><input id="autoTitle" placeholder="e.g. Check build" /></div>
        <div class="field"><label for="autoType">Type</label>
          <select id="autoType">
            <option value="reminder" selected>Reminder</option>
            <option value="chat_prompt">Saved prompt (remind me)</option>
          </select>
        </div>
        <div class="field"><label for="autoText">Message / prompt</label><textarea id="autoText" rows="3" placeholder="What should I be reminded about?"></textarea></div>
        <div class="field"><label for="autoKind">Schedule</label>
          <select id="autoKind">
            <option value="once" selected>Once</option>
            <option value="interval">Every N minutes</option>
          </select>
        </div>
        <div class="field"><label for="autoAt">When (for Once)</label><input id="autoAt" type="datetime-local" /></div>
        <div class="field"><label for="autoEvery">Every minutes (for interval)</label><input id="autoEvery" type="number" min="1" value="60" /></div>
        <button type="button" class="btn primary sm" data-set-action="automation-add">Save automation</button>
      `)}
      ${card('Scheduled', rows || '<p class="set-hint">No automations yet.</p>')}
      ${note('Background execution is limited on Android WebView. Reminders trigger reliably while the app is open; after reopening the app, due reminders trigger on the next check.')}
    `;
  }

  async function refreshPermissionsCenter() {
    const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    try {
      if (navigator.permissions?.query) {
        try { const r = await navigator.permissions.query({ name: 'microphone' }); setText('permMicState', `Status: ${r.state}`); } catch { setText('permMicState', 'Status: unavailable'); }
        try { const r = await navigator.permissions.query({ name: 'camera' }); setText('permCamState', `Status: ${r.state}`); } catch { setText('permCamState', 'Status: unavailable'); }
      } else {
        setText('permMicState', 'Status: unknown (tap Request)');
        setText('permCamState', 'Status: unknown (tap Request)');
      }
    } catch {}
    try { setText('permNotifState', `Status: ${typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'}`); } catch {}
  }

  async function checkPermissionState(name) {
    try {
      if (!navigator.permissions?.query) return 'unknown';
      const r = await navigator.permissions.query({ name });
      return r?.state || 'unknown';
    } catch { return 'unknown'; }
  }

  function sectionToolsManager() {
    return `
      <p class="set-lede">See what tools are installed, their versions, and test them. Install/update uses the on-device Ubuntu/PRoot runtime.</p>
      ${card('System tools', `
        <div class="set-actions" style="margin-bottom:10px">
          <button type="button" class="btn primary sm" data-set-action="tools-refresh">Refresh versions</button>
          <button type="button" class="btn ghost sm" data-set-action="open-harnesses">Open CLI installs</button>
          <button type="button" class="btn ghost sm" data-set-action="open-terminal">Open terminal</button>
        </div>
        <div id="toolsManagerList">
          <div class="set-list-item"><span class="settings-row-main"><strong>node</strong><small id="tool-ver-node">Not checked</small></span></div>
          <div class="set-list-item"><span class="settings-row-main"><strong>npm</strong><small id="tool-ver-npm">Not checked</small></span></div>
          <div class="set-list-item"><span class="settings-row-main"><strong>python3</strong><small id="tool-ver-python3">Not checked</small></span></div>
          <div class="set-list-item"><span class="settings-row-main"><strong>git</strong><small id="tool-ver-git">Not checked</small></span></div>
          <div class="set-list-item"><span class="settings-row-main"><strong>gh</strong><small id="tool-ver-gh">Not checked</small></span></div>
          <div class="set-list-item"><span class="settings-row-main"><strong>curl</strong><small id="tool-ver-curl">Not checked</small></span></div>
        </div>
      `)}
      ${card('AI CLIs', `
        <p class="set-hint">Version/status for agent CLIs. Use Install/Update/Test in Agent CLIs.</p>
        <div id="toolsManagerClis">
          <div class="set-list-item"><span class="settings-row-main"><strong>gemini</strong><small id="tool-ver-gemini">Not checked</small></span></div>
          <div class="set-list-item"><span class="settings-row-main"><strong>codex</strong><small id="tool-ver-codex">Not checked</small></span></div>
          <div class="set-list-item"><span class="settings-row-main"><strong>claude</strong><small id="tool-ver-claude">Not checked</small></span></div>
          <div class="set-list-item"><span class="settings-row-main"><strong>opencode</strong><small id="tool-ver-opencode">Not checked</small></span></div>
          <div class="set-list-item"><span class="settings-row-main"><strong>agy</strong><small id="tool-ver-agy">Not checked</small></span></div>
        </div>
        <div class="set-actions" style="margin-top:10px">
          <button type="button" class="btn ghost sm" data-set-action="open-harnesses">Install / Update / Sign in</button>
        </div>
      `)}
      ${note('Version checks run inside the native Linux runtime. If a tool is missing, install it from Terminal or Agent CLIs.')}
    `;
  }

  function sectionPermissionsCenter() {
    const notif = (typeof Notification !== 'undefined') ? Notification.permission : 'unsupported';
    return `
      <p class="set-lede">Check and grant permissions used by Quantum Lab (mic, camera, notifications, files). On Android, some permissions also depend on system app settings.</p>
      ${card('Permissions', `
        <div class="set-list-item">
          <span class="settings-row-main"><strong>Microphone (voice input)</strong><small id="permMicState">Status: checking…</small></span>
          <button type="button" class="btn ghost sm" data-set-action="perm-mic">Request</button>
        </div>
        <div class="set-list-item">
          <span class="settings-row-main"><strong>Camera</strong><small id="permCamState">Status: checking…</small></span>
          <button type="button" class="btn ghost sm" data-set-action="perm-camera">Request</button>
        </div>
        <div class="set-list-item">
          <span class="settings-row-main"><strong>Notifications / reminders</strong><small id="permNotifState">Status: ${esc(notif)}</small></span>
          <button type="button" class="btn ghost sm" data-set-action="perm-notif">Request</button>
        </div>
        <div class="set-list-item">
          <span class="settings-row-main"><strong>Files / gallery (attach)</strong><small>Available via file picker when you attach files/images.</small></span>
          <button type="button" class="btn ghost sm" data-set-action="perm-files">Open picker</button>
        </div>
      `)}
      ${card('Browser / links', `
        <div class="field"><label for="linkOpenMode">Open links</label>
          <select id="linkOpenMode" data-pref="links.openMode">
            <option value="external" ${prefs.links?.openMode !== 'inapp' ? 'selected' : ''}>External browser (Chrome/default)</option>
            <option value="inapp" ${prefs.links?.openMode === 'inapp' ? 'selected' : ''}>In-app/browser tab</option>
          </select>
        </div>
        <p class="set-hint">Used for release links and sign-in links where supported.</p>
      `)}
      ${card('Android app settings', `
        <div class="set-actions">
          <button type="button" class="btn ghost sm" data-set-action="open-app-settings">Open app settings</button>
          <button type="button" class="btn ghost sm" data-set-action="open-notification-settings">Open notification settings</button>
        </div>
        <p class="set-hint">If a permission was denied, allow it from Android app settings.</p>
      `)}
      ${note('WebView permission support depends on Android version and the app shell. Quantum Lab requests permissions only when you use the related feature.')}
    `;
  }

  function sectionAbout() {
    const native = (() => { try { return window.PDLVault?.isNative?.() || false; } catch { return false; } })();
    return `
      <p class="set-lede">App version, package details and updates.</p>
      ${card('Quantum Lab', `
        <div class="set-about-hero">
          <img src="./icons/icon-192.png" alt="" />
          <div><h2>Quantum Lab</h2><p>v${esc(APP_VERSION)} · local-first AI development environment</p></div>
        </div>
        ${kv('Build', IS_SHELL ? 'Android APK shell' : 'PWA / web')}
        ${kv('Package', 'com.pocketdevlab.app')}
        ${kv('Target SDK', '28 (sideload-only, Android 10+)')}
        ${kv('Runtime', native ? 'native bridge active' : 'browser')}
      `)}
      ${card('Updates', `
        <div class="kv"><span>Current version</span><span id="updateCurrentVer">v${esc(APP_VERSION)}</span></div>
        <div class="kv"><span>Latest version</span><span id="updateLatestVer">Not checked yet</span></div>
        <div class="kv"><span>Status</span><span id="updateStatusBadge"><span class="status unknown"><span class="dot"></span><span>Not checked</span></span></span></div>
        <div class="set-actions" style="margin-top:10px">
          <button type="button" class="btn primary sm" id="updaterCheckBtn" data-set-action="check-updates">Check for updates</button>
          <button type="button" class="btn primary sm" id="updaterInstallBtn" data-set-action="updater-install" hidden>Download &amp; install</button>
          <button type="button" class="btn primary sm" id="updaterInstallNowBtn" data-set-action="updater-install-now" hidden>Install now</button>
          <button type="button" class="btn ghost sm" id="updaterPermissionBtn" data-set-action="updater-permission" hidden>Allow installs</button>
          <button type="button" class="btn ghost sm" id="updaterRestartBtn" data-set-action="updater-restart" hidden>Restart</button>
          <button type="button" class="btn ghost sm" id="updaterReleaseBtn" data-set-action="updater-open-release" hidden>Open release page</button>
        </div>
        <p class="set-hint" id="updateProbe">Checks GitHub releases for a newer signed APK. In-app install verifies SHA-256 and the signing certificate before updating in place.</p>
        <details class="set-details" id="updateChangelogWrap" hidden style="margin-top:10px">
          <summary>What's new in latest release</summary>
          <pre class="set-pre" id="updateChangelog" style="white-space:pre-wrap;margin-top:8px"></pre>
        </details>
      `)}
      ${card('System information', `
        ${kv('Architecture', navigator.userAgent.includes('arm64') || navigator.userAgent.includes('aarch64') ? 'arm64' : navigator.platform || 'web')}
        ${kv('Platform', navigator.platform || 'unknown')}
        ${kv('Online', navigator.onLine ? 'yes' : 'no')}
        ${kv('Storage backend', String(window.PDLVault?.vaultBackendLabel?.() || 'WebCrypto'))}
      `)}
      ${card('Links', `
        <div class="set-actions">
          <button type="button" class="btn ghost sm" data-set-action="open-repo">Source &amp; roadmap</button>
          <button type="button" class="btn ghost sm" data-set-action="open-apk">Download APK</button>
        </div>
        <p class="set-hint">Repository: abidsheraniabro-design/quantum-lab</p>
      `)}
      ${note('Quantum Lab is free and open source. AI providers are bring-your-own-key with free tiers.')}
    `;
  }

  const IS_SHELL = /QuantumLab\//.test(navigator.userAgent);

  const SECTIONS = [
    { id: 'themes', title: 'Themes', subtitle: 'Light and dark mode, and the theme gallery', icon: 'settings', group: 'Experience', render: sectionThemes, badge: () => `${prefs.theme.mode} · ${paletteName(activePaletteId())}` },
    { id: 'appearance', title: 'Appearance', subtitle: 'Chat text size, layout and motion', icon: 'layers', group: 'Experience', render: sectionAppearance, badge: () => `${Math.round(prefs.appearance.chatScale * 100)}%` },

    { id: 'servers', title: 'Servers & Connectivity', subtitle: 'Bundled runtime and WebSocket bridge', icon: 'cloud', group: 'Connectivity', render: sectionServers, badge: () => prefs.servers.mode === 'server' ? 'WebSocket' : 'This phone' },
    { id: 'proxy', title: 'Local Proxy', subtitle: 'OpenAI-compatible loopback proxy and token', icon: 'cloud', group: 'Connectivity', render: sectionProxy, badge: () => { try { return window.PDLProxy?.getState?.().running ? 'Running' : 'Stopped'; } catch { return 'Stopped'; } } },
    { id: 'mcp', title: 'MCP Servers', subtitle: 'Model Context Protocol tools & integrations', icon: 'database', group: 'Connectivity', render: sectionMcp, badge: () => `${prefs.mcpServers.length} servers` },
    { id: 'github', title: 'GitHub', subtitle: 'Sign in, repositories and git credentials', icon: 'github', group: 'Connectivity', render: sectionGitHub, badge: () => { try { return window.PDLGitHub?.getCachedUser?.()?.login || 'Signed out'; } catch { return 'Signed out'; } } },
    { id: 'adb', title: 'ADB Connect', subtitle: 'Wireless debugging over adb', icon: 'terminal', group: 'Connectivity', render: sectionAdb, badge: () => 'Unavailable' },
    { id: 'android-automation', title: 'Android Automation', subtitle: 'Accessibility control for agents', icon: 'tools', group: 'Connectivity', render: sectionAndroidAutomation, badge: () => 'Unavailable' },

    { id: 'agents', title: 'Agents', subtitle: 'Run one agent engine or several', icon: 'agents', group: 'Agents & models', render: sectionAgents, badge: () => `${Object.values(prefs.agents.enabled).filter(Boolean).length}/4` },
    { id: 'agent-clis', title: 'Agent CLIs', subtitle: 'Install, sign in and check coding CLIs', icon: 'terminal', group: 'Agents & models', render: sectionAgentClis, badge: () => 'In-app setup' },
    { id: 'memory', title: 'Memory', subtitle: 'What the AI remembers from old chats', icon: 'database', group: 'Agents & models', render: sectionMemory, badge: () => `${window.PDLMemory?.list?.().length || 0} saved` },
    { id: 'model-accounts', title: 'Models & Accounts', subtitle: 'On/off, login, logout and account switch', icon: 'key', group: 'Agents & models', render: sectionModelAccounts, badge: () => 'Accounts' },
    { id: 'antigravity', title: 'Antigravity', subtitle: 'CLI, MCP, skills and permissions', icon: 'rocket', group: 'Agents & models', render: () => engineSection({ title: 'Antigravity', lede: 'Google DeepMind agent backend. Quantum Lab exposes the Antigravity provider route and real API calls.', providerId: 'antigravity', cliProviderId: 'gemini-cli', harness: true }), badge: () => providerStatus('antigravity').connected ? 'Connected' : 'Not connected' },
    { id: 'agy-cli', title: 'Antigravity CLI', subtitle: 'agy version and install', icon: 'code', group: 'Agents & models', render: () => engineSection({ title: 'Antigravity CLI', lede: 'Run the agy CLI inside the on-device Ubuntu/PRoot environment. Install on demand (not bundled in APK).', providerId: 'agy-cli', cliProviderId: 'agy-cli', harness: true }), badge: () => { try { const st = window.PDLHarnesses?.getHarnessStates?.()?.find(x=>x.id==='agy-cli'); return st?.ready ? 'Ready' : (st?.installed ? 'Installed' : 'Not installed'); } catch { return 'Not installed'; } } },
    { id: 'claude', title: 'Claude Code', subtitle: 'Account, models, permissions & memory', icon: 'key', group: 'Agents & models', render: () => engineSection({ title: 'Claude Code', lede: 'Configure the Anthropic-compatible Claude route. The provider sheet stores your own key in the vault.', providerId: 'claude-cli', harness: true, memory: true }), badge: () => providerStatus('claude-cli').connected ? 'Connected' : 'Not connected' },
    { id: 'claude-page', title: 'Claude · Permissions', subtitle: 'Rules, plugins and stored instructions', icon: 'shield', group: 'Agents & models', render: () => engineSection({ title: 'Claude Code', lede: 'Permission rules and memory shared by the Claude route.', providerId: 'claude-cli', harness: false, memory: true }), badge: () => 'Shared policy' },
    { id: 'opencode', title: 'OpenCode', subtitle: 'Server, providers and approvals', icon: 'terminal', group: 'Agents & models', render: () => engineSection({ title: 'OpenCode', lede: 'OpenCode provider and OpenAI-compatible endpoints, including local Ollama/LM Studio.', providerId: 'opencode', cliProviderId: 'opencode-cli', harness: true }), badge: () => providerStatus('opencode').connected ? 'Connected' : 'Not connected' },
    { id: 'opencode-page', title: 'OpenCode · Endpoints', subtitle: 'Custom OpenAI-compatible APIs', icon: 'globe', group: 'Agents & models', render: () => engineSection({ title: 'OpenCode', lede: 'Add any OpenAI- or Anthropic-compatible endpoint as a custom provider.', providerId: 'custom-openai', harness: false }), badge: () => providerStatus('custom-openai').connected ? 'Connected' : 'Not connected' },
    { id: 'codex', title: 'Codex', subtitle: 'OpenAI Codex CLI & browser OAuth', icon: 'code', group: 'Agents & models', render: () => engineSection({ title: 'Codex', lede: 'Configure the OpenAI Codex CLI route inside the on-device Ubuntu environment.', providerId: 'codex-cli', harness: true }), badge: () => providerStatus('codex-cli').connected ? 'Connected' : 'Not connected' },
    { id: 'deepseek', title: 'DeepSeek', subtitle: 'API key, models & reasoning', icon: 'cloud', group: 'Agents & models', render: () => engineSection({ title: 'DeepSeek', lede: 'Configure the DeepSeek API provider route and model.', providerId: 'deepseek', harness: false }), badge: () => providerStatus('deepseek').connected ? 'Connected' : 'Not connected' },

    { id: 'plugins', title: 'Custom Plugins', subtitle: 'Install and manage plugins and skills', icon: 'layers', group: 'Tools & runtime', render: sectionPlugins, badge: () => { try { const st = window.PDLMarketplace.loadState(); return `${Object.values(st.plugins || {}).filter((p) => p.installed).length} installed`; } catch { return '0 installed'; } } },
    { id: 'slash', title: 'Slash Commands', subtitle: 'Your own / commands and what they expand to', icon: 'code', group: 'Tools & runtime', render: sectionSlash, badge: () => `${prefs.slashCommands.length} custom` },
    { id: 'skills', title: 'Skills & Plugins', subtitle: 'Agent capabilities and extensions', icon: 'flask', group: 'Tools & runtime', render: sectionSkills, badge: () => { try { const st = window.PDLMarketplace.loadState(); return `${Object.values(st.skills || {}).filter((s) => s.installed).length} skills`; } catch { return '0 skills'; } } },
    { id: 'terminal', title: 'Terminal & Shell', subtitle: 'Rootfs, styling and buffer size', icon: 'terminal', group: 'Tools & runtime', render: sectionTerminal, badge: () => { try { return window.PDLTerminal?.state?.()?.linux?.running ? 'Linux running' : 'Local'; } catch { return 'Local'; } } },
    { id: 'commands', title: 'Commands & Permissions', subtitle: 'Auto-run policy, sandbox and approvals', icon: 'shield', group: 'Tools & runtime', render: sectionCommands, badge: () => PERMISSION_PRESET_LABELS[getPermissionPreset()] || POLICY_LABELS[prefs.permissions.policy] || 'Custom' },
    { id: 'permissions-center', title: 'Permissions Center', subtitle: 'Mic, camera, notifications and link settings', icon: 'shield', group: 'Tools & runtime', render: sectionPermissionsCenter, badge: () => (typeof Notification !== 'undefined' && Notification.permission === 'granted') ? 'Ready' : 'Check' },
    { id: 'tools-manager', title: 'Tools Manager', subtitle: 'Installed tools, versions, install & test', icon: 'terminal', group: 'Tools & runtime', render: sectionToolsManager, badge: () => 'Check' },
    { id: 'diagnostics', title: 'Diagnostics & Performance', subtitle: 'Network inspector, metrics and HUD', icon: 'bug', group: 'Tools & runtime', render: sectionDiagnostics, badge: () => prefs.diagnostics.hud ? 'HUD on' : 'Inspector' },

    { id: 'backups', title: 'Backups & Restore', subtitle: 'Settings, projects, chats and ZIPs', icon: 'download', group: 'Data & privacy', render: sectionBackups, badge: () => 'Local' },
    { id: 'data-protection', title: 'Data Loss Protection', subtitle: 'Space manager and factory reset', icon: 'database', group: 'Data & privacy', render: sectionDataProtection, badge: () => 'Safe reset' },
    { id: 'opencode-config', title: 'opencode.json', subtitle: 'Import/Export the project provider config', icon: 'terminal', group: 'Data & privacy', render: sectionOpencodeConfig, badge: () => './opencode.json' },

    { id: 'automations', title: 'Automations & Reminders', subtitle: 'Local scheduled reminders and saved prompts', icon: 'clock', group: 'Assistant', render: sectionAutomations, badge: () => { try { const n = (window.PDLAutomation?.list?.() || []).filter(x=>x.enabled).length; return n ? `${n} active` : 'Off'; } catch { return 'Off'; } } },
    { id: 'jarvis', title: 'Jarvis', subtitle: 'Hands-free voice control of the app', icon: 'play', group: 'Assistant', render: sectionJarvis, badge: () => prefs.jarvis.enabled ? 'On' : 'Off' },

    { id: 'termux', title: 'Termux Support', subtitle: 'Termux:API and the X11 desktop', icon: 'terminal', group: 'Linux runtime', render: () => sectionRuntime('termux'), badge: () => 'Bundled Ubuntu' },
    { id: 'termux-api', title: 'Termux:API', subtitle: 'How termux-api commands are handled', icon: 'tools', group: 'Linux runtime', render: () => sectionRuntime('termux-api'), badge: () => 'Unavailable' },
    { id: 'x11', title: 'X11 Desktop', subtitle: 'Graphical Linux apps with Termux:X11', icon: 'globe', group: 'Linux runtime', render: () => sectionRuntime('x11'), badge: () => 'Unavailable' },
    { id: 'rea', title: 'REA · Reverse Engineering', subtitle: 'Analyze APKs, Flutter and native code', icon: 'bug', group: 'Linux runtime', render: () => sectionRuntime('rea'), badge: () => 'Not installed' },
    { id: 'android-dev', title: 'Android Development', subtitle: 'Build Kotlin, Flutter and React Native', icon: 'cube', group: 'Linux runtime', render: () => sectionRuntime('android-dev'), badge: () => 'Use CI' },

    { id: 'changelog', title: "What's New", subtitle: 'Every version and what changed', icon: 'clock', group: 'System', render: sectionChangelog, badge: () => `v${APP_VERSION}` },
    { id: 'about', title: 'About & Info', subtitle: 'Version, package details and updates', icon: 'user', group: 'System', render: sectionAbout, badge: () => {
      try {
        const st = window.PDLUpdater?.machine?.state?.();
        if (st?.status === 'available') return `Update v${st.latestVersion || ''}`;
        if (st?.status === 'installed') return 'Restart';
      } catch {}
      return `v${APP_VERSION}`;
    } }
  ];
  const SECTION_MAP = Object.fromEntries(SECTIONS.map((s) => [s.id, s]));
  const GROUPS = [
    ['Experience', ['themes', 'appearance']],
    ['Connectivity', ['servers', 'proxy', 'mcp', 'github', 'adb', 'android-automation']],
    ['Agents & models', ['agents', 'agent-clis', 'memory', 'model-accounts', 'antigravity', 'agy-cli', 'claude', 'claude-page', 'opencode', 'opencode-page', 'codex', 'deepseek']],
    ['Tools & runtime', ['plugins', 'slash', 'skills', 'terminal', 'commands', 'diagnostics']],
    ['Data & privacy', ['backups', 'data-protection', 'opencode-config']],
    ['Assistant', ['automations', 'jarvis']],
    ['Linux runtime', ['termux', 'termux-api', 'x11', 'rea', 'android-dev']],
    ['System', ['changelog', 'about']]
  ];

  /* ---------------- overlay shell ---------------- */

  const ui = { current: 'main', stack: [], netFilter: 'all' };

  function overlay() { return document.getElementById('settingsWrap'); }

  function ensureOverlay() {
    let wrap = overlay();
    if (wrap) return wrap;
    wrap = document.createElement('div');
    wrap.id = 'settingsWrap';
    wrap.className = 'settings-wrap';
    wrap.hidden = true;
    wrap.innerHTML = `
      <header class="settings-topbar">
        <button type="button" class="icon-btn" id="settingsBackBtn" aria-label="Back">${icon('chevron')}</button>
        <div class="settings-titles"><h1 id="settingsTitle">Settings</h1><p id="settingsSubtitle">Configure your Quantum Lab experience</p></div>
        <button type="button" class="icon-btn" id="settingsCloseBtn" aria-label="Close settings">${icon('x')}</button>
      </header>
      <div class="settings-scroll"><div class="settings-body" id="settingsBody"></div></div>
    `;
    document.body.appendChild(wrap);
    $('#settingsCloseBtn', wrap)?.addEventListener('click', close);
    $('#settingsBackBtn', wrap)?.addEventListener('click', back);
    wrap.addEventListener('click', onOverlayClick);
    return wrap;
  }

  function open(sectionId = 'main') {
    syncPermissionPresetFromChatPrefs({ persist: true, dispatch: false });
    const wrap = ensureOverlay();
    ui.stack = sectionId === 'main' ? [] : ['main'];
    ui.current = SECTION_MAP[sectionId] ? sectionId : 'main';
    wrap.hidden = false;
    document.body.style.overflow = 'hidden';
    render(ui.current);
    applyPrefs();
  }

  function close() {
    const wrap = overlay();
    if (!wrap || wrap.hidden) return;
    wrap.hidden = true;
    document.body.style.overflow = '';
    ui.current = 'main';
    ui.stack = [];
  }

  function go(sectionId) {
    if (!SECTION_MAP[sectionId]) return;
    if (ui.current !== 'main') ui.stack.push(ui.current);
    else ui.stack = ['main'];
    ui.current = sectionId;
    render(sectionId);
  }

  function back() {
    if (!ui.stack.length) { render('main'); return; }
    const prev = ui.stack.pop();
    ui.current = prev || 'main';
    render(ui.current);
  }

  function isOpen() {
    const wrap = overlay();
    return !!(wrap && !wrap.hidden);
  }

  function render(id) {
    const wrap = ensureOverlay();
    const body = $('#settingsBody', wrap);
    const section = SECTION_MAP[id];
    $('#settingsTitle', wrap).textContent = section ? section.title : 'Settings';
    $('#settingsSubtitle', wrap).textContent = section ? section.subtitle : 'Configure your Quantum Lab experience';
    const backBtn = $('#settingsBackBtn', wrap);
    if (backBtn) backBtn.hidden = !section;
    if (!section) {
      body.innerHTML = renderMain();
      bindGeneric(body);
      $('.settings-scroll', wrap).scrollTop = 0;
      return;
    }
    body.innerHTML = `<div class="settings-page">${section.render()}</div>`;
    bindGeneric(body);
    mountSection(id, body);
    if (id === 'permissions-center') refreshPermissionsCenter();
    if (id === 'tools-manager') { try { document.querySelector('[data-set-action="tools-refresh"]')?.click(); } catch {} }
    $('.settings-scroll', wrap).scrollTop = 0;
  }

  function renderMain() {
    const groups = GROUPS.map(([label, ids]) => {
      const rows = ids.map((id) => SECTION_MAP[id]).filter(Boolean).map(navRow).join('');
      return `<section class="settings-group"><h2 class="settings-group-label">${esc(label)}</h2><div class="settings-list">${rows}</div></section>`;
    }).join('');
    return `
      <div class="settings-hero">
        <img src="./icons/icon-192.png" alt="" />
        <div>
          <h2>Settings &amp; Preferences</h2>
          <p>AntiGem-style controls for Quantum Lab · v${APP_VERSION}</p>
          <span class="settings-hero-badge">${SECTIONS.length} sections</span>
        </div>
      </div>
      ${groups}
      <p class="set-note center">Settings are stored locally on this device. Nothing is uploaded.</p>
    `;
  }

  /* ---------------- generic binding ---------------- */

  function bindGeneric(root) {
    root.querySelectorAll('[data-pref]').forEach((el) => {
      const path = el.dataset.pref;
      const kind = el.dataset.kind || (el.type === 'checkbox' ? 'bool' : 'string');
      const eventName = el.type === 'range' ? 'input' : 'change';
      const handler = () => {
        let value = el.type === 'checkbox' ? el.checked : el.value;
        if (kind === 'number') value = Number(value);
        setPath(path, value);
      };
      el.addEventListener(eventName, handler);
    });
    root.querySelector('#installApkFile')?.addEventListener('change', (event) => {
      installSelectedApk(event.target.files?.[0]);
    });
  }

  function onOverlayClick(event) {
    const target = event.target.closest('[data-set-section]');
    if (target) { go(target.dataset.setSection); return; }
    const action = event.target.closest('[data-set-action]');
    if (action) { runAction(action.dataset.setAction, action); return; }
    const provider = event.target.closest('[data-set-provider]');
    if (provider) {
      window.PDLStudios?.openProviderSheet?.(provider.dataset.setProvider);
      return;
    }
  }

  /* ---------------- actions ---------------- */

  async function runAction(action, source = null) {
    switch (action) {
      case 'save-backend': await saveBackend(); break;
      case 'test-backend': await testBackend(); break;
      case 'generate-token': generateToken(); break;
      case 'install-linux': linuxAction('install'); break;
      case 'proxy-start': await proxyAction('start'); break;
      case 'proxy-stop': await proxyAction('stop'); break;
      case 'proxy-copy-token': await proxyAction('copy'); break;
      case 'proxy-regenerate-token': await proxyAction('rotate'); break;
      case 'proxy-save-port': await proxyAction('port'); break;
      case 'start-linux': linuxAction('start'); break;
      case 'stop-linux': linuxAction('stop'); break;
      case 'refresh-linux': linuxAction('refresh'); break;
      case 'open-terminal': close(); window.dispatchEvent(new CustomEvent('pdl:navigate', { detail: { view: 'terminal' } })); break;
      case 'open-agent-team': close(); window.dispatchEvent(new CustomEvent('pdl:navigate', { detail: { view: 'ai' } })); break;
      case 'open-marketplace': window.PDLStudios?.openMarketplaceStudio?.('plugins'); break;
      case 'open-marketplace-skills': window.PDLStudios?.openMarketplaceStudio?.('skills'); break;
      case 'open-github': window.PDLStudios?.openGitHubStudio?.(); break;
      case 'open-harnesses': window.QLHarnesses?.openHarnessesSheet?.(); break;
      case 'open-accounts': window.QLAccounts?.open?.(); break;
      case 'memory-add': {
        const input = $('#memAddInput');
        const text = String(input?.value || '').trim();
        if (!text) { notify('Type something to remember first'); break; }
        const scopeSel = String(document.getElementById('memScopeSelect')?.value || 'global');
        const projectId = window.PDLChat?.projectId?.() || window.PDLVault?.loadSettings?.()?.lastProject || '';
        if (scopeSel === 'project' && !projectId) { notify('No project is open. Switch to Global or open a project first.'); break; }
        window.PDLMemory?.addEntry?.(text, { scope: scopeSel, projectId });
        if (input) input.value = '';
        notify(scopeSel === 'project' ? 'Project memory saved' : 'Memory saved');
        render('memory');
        break;
      }
      case 'memory-toggle': window.PDLMemory?.setAutoCapture?.(!window.PDLMemory?.isAutoCapture?.()); render('memory'); break;
      case 'memory-pin': {
        const id = source?.dataset?.memoryId;
        const pinned = source?.dataset?.memoryPinned === '1';
        window.PDLMemory?.pinEntry?.(id, !pinned);
        render('memory');
        break;
      }
      case 'memory-delete': window.PDLMemory?.removeEntry?.(source?.dataset?.memoryId); render('memory'); break;
      case 'memory-clear-global': window.PDLMemory?.clear?.({ scope: 'global' }); render('memory'); break;
      case 'memory-clear': window.PDLMemory?.clear?.(); render('memory'); break;
      case 'provider-toggle': window.PDLProviders?.setEnabled?.(source?.dataset?.provider, !window.PDLProviders?.isEnabled?.(source?.dataset?.provider)); render('model-accounts'); break;
      case 'provider-signout': await window.PDLProviders?.signOutProvider?.(source?.dataset?.provider); notify('Signed out'); render('model-accounts'); break;
      case 'provider-signin': window.PDLStudios?.openProviderSheet?.(source?.dataset?.provider); break;
      case 'provider-switch': await window.PDLProviders?.signOutProvider?.(source?.dataset?.provider); window.PDLStudios?.openProviderSheet?.(source?.dataset?.provider); notify('Sign in with the other account'); break;
      case 'open-apk-studio': close(); window.PDLStudios?.openApkStudio?.(); break;
      case 'install-dev-tool': await installDevTool(source?.dataset?.devTool); break;
      case 'choose-apk': $('#installApkFile')?.click(); break;
      case 'add-mcp': addMcp(); break;
      case 'add-slash': addSlash(); break;
      case 'add-rule': addRule(); break;
      case 'export-backup': exportBackup(); break;
      case 'import-backup': $('#backupFile')?.click(); break;
      case 'export-project': exportProject(); break;
      case 'import-opencode-config': await importOpencodeConfig(); break;
      case 'export-opencode-config': await exportOpencodeConfig(); break;
      case 'clear-cache': clearCache(); break;
      case 'factory-reset': factoryReset(); break;
      case 'jarvis-listen': startListening(); break;
      case 'jarvis-test': testVoice(); break;
      case 'automation-add': {
        const title = String(document.getElementById('autoTitle')?.value || '').trim() || 'Reminder';
        const type = String(document.getElementById('autoType')?.value || 'reminder');
        const text = String(document.getElementById('autoText')?.value || '').trim();
        const kind = String(document.getElementById('autoKind')?.value || 'once');
        const at = String(document.getElementById('autoAt')?.value || '');
        const everyMinutes = Math.max(1, Number(document.getElementById('autoEvery')?.value || 60));
        if (kind === 'once' && !at) { notify('Pick a date/time for a one-time reminder'); break; }
        const schedule = kind === 'interval' ? { kind, everyMinutes } : { kind, at: new Date(at).toISOString() };
        const item = { title, type, text, schedule, enabled: true, createdAt: Date.now() };
        item.nextRunAt = window.PDLAutomation?.computeNextRun?.(item, Date.now()) || null;
        window.PDLAutomation?.upsert?.(item);
        notify('Automation saved');
        render('automations');
        break;
      }
      case 'automation-toggle': {
        const id = source?.dataset?.automationId;
        const enabled = source?.dataset?.automationEnabled === '1';
        window.PDLAutomation?.setEnabled?.(id, !enabled);
        render('automations');
        break;
      }
      case 'automation-delete':
        window.PDLAutomation?.remove?.(source?.dataset?.automationId);
        render('automations');
        break;
      case 'automation-run': {
        const id = source?.dataset?.automationId;
        const item = (window.PDLAutomation?.list?.() || []).find((x) => x.id === id);
        if (!item) break;
        window.PDLAutomation?.markRan?.(id, Date.now());
        try { window.dispatchEvent(new CustomEvent('pdl:toast', { detail: { message: `Automation: ${item.title}${item.text ? ' — ' + item.text.slice(0, 120) : ''}` } })); } catch {}
        notify('Automation ran');
        render('automations');
        break;
      }
      case 'perm-mic': {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          stream.getTracks().forEach((t) => t.stop());
          const el = document.getElementById('permMicState'); if (el) el.textContent = 'Status: granted';
          notify('Microphone permission granted');
        } catch (e) {
          const el = document.getElementById('permMicState'); if (el) el.textContent = `Status: denied/unavailable (${e?.name || 'error'})`;
          notify('Microphone permission denied or unavailable');
        }
        break;
      }
      case 'perm-camera': {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ video: true });
          stream.getTracks().forEach((t) => t.stop());
          const el = document.getElementById('permCamState'); if (el) el.textContent = 'Status: granted';
          notify('Camera permission granted');
        } catch (e) {
          const el = document.getElementById('permCamState'); if (el) el.textContent = `Status: denied/unavailable (${e?.name || 'error'})`;
          notify('Camera permission denied or unavailable');
        }
        break;
      }
      case 'perm-notif': {
        try {
          if (typeof Notification === 'undefined') { notify('Notifications not supported here'); break; }
          const res = await Notification.requestPermission();
          const el = document.getElementById('permNotifState'); if (el) el.textContent = `Status: ${res}`;
          notify(`Notification permission: ${res}`);
        } catch (e) { notify('Notification permission request failed'); }
        break;
      }
      case 'perm-files': {
        document.getElementById('aiAttachInput')?.click();
        notify('Use the file picker to grant/select files');
        break;
      }
      case 'tools-refresh': {
        const set = (id, v) => { const el=document.getElementById(id); if(el) el.textContent=v; };
        try {
          const st = window.PDLHarnesses?.getHarnessStates?.() || [];
          const by = (id) => st.find((x)=>x.id===id) || null;
          const map = [['gemini-cli','tool-ver-gemini','gemini'],['codex-cli','tool-ver-codex','codex'],['claude-cli','tool-ver-claude','claude'],['opencode-cli','tool-ver-opencode','opencode'],['agy-cli','tool-ver-agy','agy']];
          for (const [id, el, name] of map) {
            const s0 = by(id);
            set(el, s0 ? `${s0.ready ? 'Ready' : (s0.installed ? 'Installed' : 'Not installed')}${s0.version ? ' · v'+s0.version : ''}` : 'Unknown');
          }
          set('tool-ver-node', window.PDLTerminal?.state?.()?.linux?.running ? 'Linux running (check in terminal)' : 'Open terminal to check');
          set('tool-ver-npm', 'Open terminal to check');
          set('tool-ver-python3', 'Open terminal to check');
          set('tool-ver-git', 'Open terminal to check');
          set('tool-ver-gh', 'Open terminal to check');
          set('tool-ver-curl', 'Open terminal to check');
          notify('Tool status refreshed');
        } catch (e) { notify('Could not refresh tool status'); }
        break;
      }
      case 'open-app-settings': openNativeSettings('app'); break;
      case 'open-notification-settings': openNativeSettings('notification'); break;
      case 'check-updates': checkUpdates(); break;
      case 'updater-install': window.PDLUpdater?.startInstall?.(); break;
      case 'updater-install-now': window.PDLUpdater?.verifyAndInstall?.(); break;
      case 'updater-permission': window.PDLUpdater?.openUnknownSourcesSettings?.(); break;
      case 'updater-restart': window.PDLUpdater?.relaunchApp?.(); break;
      case 'updater-open-release': openUrl(window.PDLUpdater?.machine?.state?.().releasePageUrl || window.PDLUpdater?.FALLBACK_RELEASE_URL || 'https://github.com/abidsheraniabro-design/quantum-lab/releases/tag/apk-latest'); break;
      case 'open-repo': openUrl('https://github.com/abidsheraniabro-design/quantum-lab'); break;
      case 'open-apk': openUrl('https://github.com/abidsheraniabro-design/quantum-lab/releases/download/apk-latest/quantum-lab-release.apk'); break;
      case 'open-accessibility-settings': openNativeSettings('accessibility'); break;
      case 'open-developer-settings': openNativeSettings('developer'); break;
      case 'open-device-admin-settings': openNativeSettings('device-admin'); break;
      case 'open-wireless-settings': openNativeSettings('wireless'); break;
      case 'clear-net': netLog.length = 0; renderNetlog(); break;
      default: break;
    }
  }

  async function proxyAction(kind) {
    const proxy = window.PDLProxy;
    if (!proxy) { notify('Local proxy is unavailable in this build'); return; }
    try {
      if (kind === 'start') { await proxy.start(); notify('Local proxy started'); }
      else if (kind === 'stop') { await proxy.stop(); notify('Local proxy stopped'); }
      else if (kind === 'copy') { await proxy.copyToken(); notify('Proxy token copied'); }
      else if (kind === 'rotate') { await proxy.regenerateToken(); notify('Proxy token rotated'); }
      else if (kind === 'port') {
        const port = proxy.setPort($('#proxyPortInput')?.value);
        notify(`Proxy port set to ${port}`);
      }
    } catch (err) {
      notify(err?.message || 'Proxy action failed');
    }
    syncProxyUi();
  }

  async function installDevTool(toolId) {
    const tool = ANDROID_DEV_TOOLS.find((item) => item.id === toolId);
    const probe = $('#devToolProbe');
    if (!tool) return;
    if (!window.PDLTerminal?.runCommand) { notify('Open the Android APK to install local tools.'); return; }

    // Show progress sheet
    window.PDLShell?.openSheet?.(`${tool.title} · Install`, `
      <p class="lede">Installing ${esc(tool.title)} inside Ubuntu/PRoot.</p>
      <div class="kv"><span>Estimated size</span><span>${esc(tool.size || 'Unknown')}</span></div>
      <div class="kv"><span>Download / remaining</span><span id="devInstallRemaining">Calculating…</span></div>
      <div class="kv"><span>Status</span><span id="devInstallStatus">Starting…</span></div>
      <div class="linux-progress" style="margin-top:10px"><div class="linux-bar"><span id="devInstallBar" style="width:8%"></span></div><p id="devInstallPct">Preparing…</p></div>
      <pre id="devInstallLog" class="term-out" style="min-height:110px;max-height:220px;margin-top:10px"></pre>
      <div class="btn-row" style="margin-top:10px"><button type="button" class="btn ghost" id="devInstallClose">Close</button><button type="button" class="btn ghost" id="devInstallOpenTerm">Open terminal</button></div>
    `);
    const logEl = document.getElementById('devInstallLog');
    const statusEl = document.getElementById('devInstallStatus');
    const remEl = document.getElementById('devInstallRemaining');
    const pctEl = document.getElementById('devInstallPct');
    const barEl = document.getElementById('devInstallBar');
    const append = (t) => { if (!logEl) return; logEl.textContent += String(t||''); logEl.scrollTop = logEl.scrollHeight; };
    const setStatus = (t) => { if (statusEl) statusEl.textContent = t; if (pctEl) pctEl.textContent = t; };
    const setBar = (p) => { if (barEl && typeof p==='number') barEl.style.width = Math.max(0,Math.min(100,p)) + '%'; };
    document.getElementById('devInstallClose')?.addEventListener('click', () => window.PDLShell?.closeSheet?.());
    document.getElementById('devInstallOpenTerm')?.addEventListener('click', () => { window.PDLShell?.closeSheet?.(); window.PDLTerminal?.openSheet?.(); });

    if (probe) probe.textContent = `Installing ${tool.title}… keep Quantum Lab open.`;
    try {
      // Dry-run size estimate for apt-based installs
      if (/apt-get\s+install/.test(tool.command)) {
        setStatus('Calculating download size…'); setBar(10);
        try {
          const pkgMatch = tool.command.match(/apt-get\s+install\s+-y\s+(.+)$/);
          const pkgs = pkgMatch ? pkgMatch[1].trim() : '';
          if (pkgs) {
            const dry = await window.PDLTerminal.runCommand(`apt-get update >/dev/null 2>&1; apt-get -s install -y ${pkgs} 2>/dev/null | grep -E "Need to get|After this operation" | tail -n 5`, { echo: false });
            const out = String(dry?.output || dry?.stdout || dry?.text || '').trim();
            if (out) {
              append(out + '\n');
              const need = out.match(/Need to get\s+([0-9.,]+\s*[kMG]B)/i);
              const after = out.match(/After this operation,\s+([0-9.,]+\s*[kMG]B)\s+of additional disk space/i);
              const parts = [];
              if (need) parts.push(`Download: ${need[1]}`);
              if (after) parts.push(`Disk needed: ${after[1]}`);
              if (remEl) remEl.textContent = parts.join(' · ') || out;
            } else {
              if (remEl) remEl.textContent = `Estimated ${tool.size || 'unknown'} (exact size unavailable)`;
            }
          }
        } catch { if (remEl) remEl.textContent = `Estimated ${tool.size || 'unknown'}`; }
      } else {
        if (remEl) remEl.textContent = `Estimated ${tool.size || 'unknown'} (depends on network/components)`;
      }

      setStatus(`Installing ${tool.title}…`); setBar(35);
      append(`\n$ install ${tool.title}\n`);
      const result = await window.PDLTerminal.runCommand(tool.command, { echo: true });
      append('\n' + String(result?.output || result?.stdout || ''));
      if (result?.code !== 0) throw new Error(`Installer exited with code ${result.code}`);
      prefs.androidDev = prefs.androidDev || { installed: {}, sdkChannel: 'stable' };
      prefs.androidDev.installed = { ...(prefs.androidDev.installed || {}), [tool.id]: true };
      persist();
      setStatus(`${tool.title} installed.`); setBar(100);
      if (remEl && remEl.textContent === 'Calculating…') remEl.textContent = `Done (estimated ${tool.size || 'n/a'})`;
      if (probe) probe.textContent = `${tool.title} installed successfully.`;
      notify(`${tool.title} installed`);
      render('android-dev');
    } catch (error) {
      setStatus(`Failed: ${error?.message || 'install error'}`);
      setBar(0);
      append(`\nError: ${error?.message || error}\n`);
      if (probe) probe.textContent = `Could not install ${tool.title}: ${error?.message || 'terminal error'}`;
      notify(error?.message || `Could not install ${tool.title}`);
    }
  }

  async function installSelectedApk(file) {
    if (!file) return;
    const probe = $('#devToolProbe');
    if (!/\.apk$/i.test(file.name)) { if (probe) probe.textContent = 'Choose an .apk file.'; return; }
    if (file.size > 120 * 1024 * 1024) { if (probe) probe.textContent = 'APK is larger than the 120 MB safety limit.'; return; }
    if (probe) probe.textContent = `Preparing ${file.name}…`;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const ok = await window.PDLVault?.installApkBytes?.(file.name, bytes);
      if (!ok) throw new Error('APK installation is available in the Android APK only.');
      if (probe) probe.textContent = 'Android installer opened.';
    } catch (error) {
      if (probe) probe.textContent = error?.message || 'Could not open Android installer.';
      notify(error?.message || 'Could not install APK');
    }
  }

  function openNativeSettings(kind) {
    try {
      if (window.PDLNative?.openSystemSettings?.(kind)) return;
    } catch { /* fall through to the explanatory message */ }
    notify('This Android system setting is available in the installed APK only.');
  }

  /* ---------------- backend ---------------- */

  async function saveBackend() {
    const url = ($('#setBackendUrl')?.value || '').trim();
    const token = ($('#setBackendToken')?.value || '').trim();
    if (!url) { notify('Enter a WebSocket URL first'); return; }
    if (!/^wss?:\/\//i.test(url)) { notify('URL must start with ws:// or wss://'); return; }
    try {
      await window.PDLTerminal?.saveBackend?.(url, token);
      setPath('servers.mode', 'server');
      notify(token ? 'Backend saved and connecting' : 'Backend saved');
    } catch (err) {
      notify(err?.message || 'Could not save backend');
    }
  }

  async function testBackend() {
    const url = ($('#setBackendUrl')?.value || '').trim();
    const token = ($('#setBackendToken')?.value || '').trim();
    const out = $('#backendProbe');
    if (!url || !/^wss?:\/\//i.test(url)) { if (out) out.textContent = 'Enter a ws:// or wss:// URL first.'; return; }
    if (out) out.textContent = 'Connecting…';
    let socket;
    try {
      const started = performance.now();
      const result = await new Promise((resolve, reject) => {
        socket = new WebSocket(url);
        const timer = setTimeout(() => { try { socket.close(); } catch { /* ignore */ } reject(new Error('Timed out after 7s')); }, 7000);
        socket.onopen = () => {
          try { socket.send(JSON.stringify({ type: 'auth', token })); } catch { /* ignore */ }
        };
        socket.onmessage = (event) => {
          let msg = null;
          try { msg = JSON.parse(event.data); } catch { /* ignore */ }
          if (!msg) return;
          if (msg.type === 'auth' || msg.type === 'pong') {
            clearTimeout(timer);
            resolve({ ms: performance.now() - started });
            try { socket.close(); } catch { /* ignore */ }
          } else if (msg.type === 'error') {
            clearTimeout(timer);
            reject(new Error(msg.message || 'Server rejected the connection'));
            try { socket.close(); } catch { /* ignore */ }
          }
        };
        socket.onerror = () => { clearTimeout(timer); reject(new Error('Connection failed')); };
      });
      if (out) out.textContent = `✓ Connected in ${Math.round(result.ms)} ms`;
    } catch (err) {
      if (out) out.textContent = `✗ ${err.message || 'Connection failed'}`;
    }
  }

  function generateToken() {
    const chars = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    try {
      const bytes = new Uint8Array(18);
      crypto.getRandomValues(bytes);
      bytes.forEach((b) => { out += chars[b % chars.length]; });
    } catch {
      for (let i = 0; i < 18; i += 1) out += chars[Math.floor(Math.random() * chars.length)];
    }
    const input = $('#setBackendToken');
    if (input) { input.value = out; input.focus(); }
  }

  function linuxAction(kind) {
    const probe = $('#linuxProbe');
    try {
      if (kind === 'install') { window.PDLTerminal?.installLinux?.(); if (probe) probe.textContent = 'Install / repair started. Watch the completion toast.'; }
      else if (kind === 'start') { window.PDLTerminal?.startLinux?.(); if (probe) probe.textContent = 'Starting the Ubuntu runtime…'; }
      else if (kind === 'stop') { window.PDLTerminal?.stopLinux?.(); if (probe) probe.textContent = 'Stopping the runtime…'; }
      else { window.PDLTerminal?.linuxStatus?.(); if (probe) probe.textContent = 'Status refreshed.'; }
    } catch (err) { if (probe) probe.textContent = err?.message || 'Runtime action failed'; }
  }

  /* ---------------- mcp / slash / rules ---------------- */

  function uid(prefix) { return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; }

  const MCP_PRESETS = {
    browser: { name: 'Browser Automation', transport: 'http', url: '' },
    terminal: { name: 'Terminal Tools', transport: 'http', url: '' },
    android: { name: 'Android Bridge', transport: 'http', url: '' },
    cascade: { name: 'Cascade Catalog', transport: 'http', url: '' }
  };

  function addMcp() {
    const name = ($('#mcpName')?.value || '').trim();
    const transport = $('#mcpTransport')?.value || 'http';
    const url = ($('#mcpUrl')?.value || '').trim();
    if (!name) { notify('Name the MCP server first'); return; }
    prefs.mcpServers.push({ id: uid('mcp'), name, transport, url, createdAt: Date.now() });
    persist();
    render('mcp');
    notify('MCP server saved');
  }

  function addSlash() {
    let trigger = ($('#slashTrigger')?.value || '').trim();
    const expansion = ($('#slashExpansion')?.value || '').trim();
    if (!trigger || !expansion) { notify('Enter a trigger and expansion'); return; }
    if (!trigger.startsWith('/')) trigger = '/' + trigger;
    if (prefs.slashCommands.some((c) => c.trigger === trigger)) { notify('That trigger already exists'); return; }
    prefs.slashCommands.push({ id: uid('slash'), trigger, expansion, createdAt: Date.now() });
    persist();
    render('slash');
    notify(`${trigger} saved`);
  }

  function addRule() {
    const type = $('#ruleType')?.value || 'command';
    const decision = $('#ruleDecision')?.value || 'ask';
    const pattern = ($('#rulePattern')?.value || '').trim() || '*';
    prefs.permissions.rules.push({ id: uid('rule'), type, decision, pattern });
    persist();
    render('commands');
    notify('Permission rule saved');
  }

  function matchesPattern(pattern, value) {
    const pat = String(pattern || '*').trim();
    const v = String(value || '');
    if (!pat || pat === '*') return true;
    if (pat.endsWith('*')) return v.startsWith(pat.slice(0, -1));
    return v === pat || v.startsWith(`${pat} `);
  }

  async function confirmCommand(command) {
    if (!window.PDLShell?.confirmSheet) return true;
    return new Promise((resolve) => {
      window.PDLShell.confirmSheet({
        title: 'Run this command?',
        message: command,
        confirmLabel: 'Run anyway'
      }, () => resolve(true));
      const wrap = document.getElementById('sheetWrap');
      const observer = new MutationObserver(() => {
        if (wrap && wrap.hidden) { observer.disconnect(); resolve(false); }
      });
      if (wrap) observer.observe(wrap, { attributes: true, attributeFilter: ['hidden'] });
    });
  }

  function isDangerousCommand(command) {
    const raw = String(command || '').trim();
    if (!raw) return false;
    const flat = raw.replace(/\s+/g, ' ').toLowerCase();
    // Dangerous URL schemes are never auto-approved.
    if (/(^|[\s;|&])(?:file:\/\/[^\s]*|javascript:|vbscript:|data:text\/html)/i.test(flat)) return true;
    // Fork bombs and raw block-device writes.
    if (/:\s*\(\s*\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/.test(flat)) return true;
    if (/\b(?:dd|shred|wipefs|mkfs(?:\.[a-z0-9]+)?)\b/.test(flat)) {
      if (/\bof=\/dev\//.test(flat) || /\/dev\/(?:sd|mmcblk|block|nvme)/.test(flat) || /^mkfs|\bmkfs/.test(flat)) return true;
    }
    if (/\b(?:fdisk|parted)\b[^|;&]*\/dev\/(?:sd|mmcblk|block|nvme)/.test(flat)) return true;
    if (/(?:^|[\s;|&])>\s*\/dev\/(?:sd|mmcblk|block|nvme)/.test(flat)) return true;
    // System power / process-wide destruction.
    if (/^(?:sudo\s+)?(?:shutdown|reboot|poweroff|halt)\b/.test(flat)) return true;
    if (/^(?:sudo\s+)?kill\s+(?:-9\s+)?-1\b/.test(flat)) return true;
    // Remote or encoded payload piped straight into a shell.
    if (/\b(?:curl|wget)\b[^|;&]*\|\s*(?:sudo\s+)?(?:ba|z|k|da)?sh\b/.test(flat)) return true;
    if (/\bbase64\b[^|;&]*-d[^|;&]*\|\s*(?:ba|z|k|da)?sh\b/.test(flat)) return true;
    // Recursive destructive rm against system roots.
    const tokens = flat.split(' ').filter(Boolean);
    let rmIndex = tokens.findIndex((t) => t === 'rm' || /\/rm$/.test(t));
    if (rmIndex === -1 && (tokens[0] === 'sudo' || tokens[0] === 'env') && tokens[1] === 'rm') rmIndex = 1;
    if (rmIndex !== -1) {
      const rest = tokens.slice(rmIndex + 1);
      const recursive = rest.some((t) => /^-[^-]*r/i.test(t) || t === '--recursive');
      const force = rest.some((t) => /^-[^-]*f/i.test(t) || t === '--force');
      const targets = rest.filter((t) => !t.startsWith('-'));
      const dangerousTarget = (t) => {
        const clean = t.replace(/^['"]|['"]$/g, '').replace(/\/+$/, '') || '/';
        return clean === '/' || clean === '/*' || clean === '~' || clean === '~/*'
          || clean === '$home' || clean === '${home}' || clean === '..' && false
          || clean === '/root' || clean === '/root/*' || clean === '/etc' || clean === '/etc/*'
          || clean === '/usr' || clean === '/usr/*' || clean === '/bin' || clean === '/bin/*'
          || clean === '/lib' || clean === '/lib/*' || clean === '/boot' || clean === '/boot/*'
          || clean === '/dev' || clean === '/dev/*' || clean === '/var' || clean === '/var/*'
          || clean === '/system' || clean === '/data' || clean === '/sdcard';
      };
      if (rest.includes('--no-preserve-root')) return true;
      if ((recursive || force) && targets.some(dangerousTarget)) return true;
      if (recursive && force && targets.length === 0) return true;
    }
    if (/\bchmod\s+(?:-[a-z]*r[a-z]*\s+)?(?:0?777|a\+rwx)\s+\/(?:\s|$)/.test(flat)) return true;
    if (/\bchown\s+(?:-[a-z]*r[a-z]*\s+)?\S+\s+\/(?:\s|$)/.test(flat)) return true;
    return false;
  }

  async function gateCommand(command, options = {}) {
    const cmd = String(command || '').trim();
    if (!cmd) return false;
    if (isDangerousCommand(cmd)) {
      notify('Blocked dangerous command');
      return false;
    }
    const denied = commandRuleMatch(cmd, 'deny');
    if (denied) { notify(`Blocked by permission rule: ${denied.pattern}`); return false; }

    const preset = normalizePermissionPreset(options?.preset || prefs?.permissions?.preset || prefs?.permissions?.policy);
    if (preset === 'plan_only') {
      notify('Blocked by Plan only preset');
      return false;
    }

    const allowed = commandRuleMatch(cmd, 'allow');
    if (allowed) return true;
    const askRule = commandRuleMatch(cmd, 'ask');

    const hasAllowAll = Object.prototype.hasOwnProperty.call(options || {}, 'allowAll');
    const allowAll = hasAllowAll ? options.allowAll === true : (prefs?.permissions?.allowAll === true || preset === 'auto_safe');

    // Explicit chat-level Allow all switch: ON auto-runs safe commands (dangerous
    // commands and deny rules were already rejected above); OFF always asks.
    if (hasAllowAll) {
      if (askRule) return await confirmCommand(cmd);
      if (allowAll) return true;
      return await confirmCommand(cmd);
    }

    if (preset === 'auto_safe' || allowAll) return true;
    if (preset === 'always_ask' || askRule) return await confirmCommand(cmd);

    // smart (legacy balanced/custom/standard) preserves legacy autoRun behavior.
    const p = prefs.permissions || {};
    if (p.autoRun) return true;
    return await confirmCommand(cmd);
  }

  function commandRuleMatch(command, decision) {
    const cmd = String(command || '').trim();
    if (!cmd) return null;
    const name = cmd.split(/\s+/)[0].replace(/^.*\//, '');
    const rules = Array.isArray(prefs.permissions?.rules) ? prefs.permissions.rules : [];
    return rules.find((r) => r && r.decision === decision && r.type === 'command' && (matchesPattern(r.pattern, cmd) || matchesPattern(r.pattern, name))) || null;
  }

  function isDeniedCommand(command) {
    const cmd = String(command || '').trim();
    if (!cmd) return false;
    if (isDangerousCommand(cmd)) return true;
    return !!commandRuleMatch(cmd, 'deny');
  }

  function getPermissionPreset() {
    const chat = readChatPrefs();
    const current = normalizePermissionPreset(prefs?.permissions?.preset || prefs?.permissions?.policy);
    if (chat && chat.allowAll === true) return 'auto_safe';
    if (chat && chat.allowAll === false && current === 'auto_safe') return 'smart';
    return current;
  }

  function setPermissionPreset(preset, options = {}) {
    const next = normalizePermissionPreset(preset);
    prefs.permissions = normalizePermissions({ ...(prefs.permissions || {}), preset: next, allowAll: next === 'auto_safe' });
    applyPrefs();
    if (options.syncChat !== false) writeChatAllowAll(next === 'auto_safe');
    if (options.persist !== false) persist();
    if (options.dispatch === true) {
      try { window.dispatchEvent(new CustomEvent('pdl:prefs-change', { detail: { prefs } })); } catch { /* ignore */ }
    }
    return next;
  }

  function canExecute(command) {
    const cmd = String(command || '').trim();
    if (!cmd) return false;
    return !isDeniedCommand(cmd);
  }

  /* ---------------- backups ---------------- */

  function exportBackup() {
    let sessions = [];
    try { sessions = JSON.parse(localStorage.getItem('pdl.chat.sessions.v1') || '[]'); } catch { /* ignore */ }
    const data = {
      app: 'quantum-lab',
      version: APP_VERSION,
      exportedAt: new Date().toISOString(),
      prefs,
      settings: (() => { try { return window.PDLVault.loadSettings(); } catch { return {}; } })(),
      projects: (() => { try { return window.PDLVault.loadProjects(); } catch { return []; } })(),
      providerConfig: (() => { try { return JSON.parse(localStorage.getItem('pdl.providers.config.v1') || '{}'); } catch { return {}; } })(),
      chatPrefs: (() => { try { return JSON.parse(localStorage.getItem('pdl.chat.prefs.v1') || '{}'); } catch { return {}; } })(),
      sessions,
      marketplace: (() => { try { return JSON.parse(localStorage.getItem('pdl.marketplace.v1') || '{}'); } catch { return {}; } })()
    };
    download(`quantum-lab-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json', JSON.stringify(data, null, 2));
    notify('Backup downloaded (secrets excluded)');
  }

  function importBackup(file) {
    const reader = new FileReader();
    reader.onload = () => {
      let data;
      try { data = JSON.parse(String(reader.result)); } catch { notify('That file is not valid JSON'); return; }
      if (!data || data.app !== 'quantum-lab') { notify('Not a Quantum Lab backup'); return; }
      window.PDLShell?.confirmSheet?.({
        title: 'Restore this backup?',
        message: 'Your current preferences, projects list, chat sessions and marketplace state will be replaced. API keys and terminal tokens are not part of the backup.',
        confirmLabel: 'Restore'
      }, () => {
        const set = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ } };
        if (data.prefs) set('pdl.prefs.v1', data.prefs);
        if (data.settings) set('pdl.settings.v1', data.settings);
        if (Array.isArray(data.projects)) set('pdl.projects.v1', data.projects);
        if (data.providerConfig) set('pdl.providers.config.v1', data.providerConfig);
        if (data.chatPrefs) set('pdl.chat.prefs.v1', data.chatPrefs);
        if (Array.isArray(data.sessions)) set('pdl.chat.sessions.v1', data.sessions);
        if (data.marketplace) set('pdl.marketplace.v1', data.marketplace);
        notify('Backup restored — reloading');
        setTimeout(() => location.reload(), 900);
      });
    };
    reader.readAsText(file);
  }

  async function exportProject() {
    const id = $('#backupProject')?.value;
    if (!id) { notify('Create a project first'); return; }
    try {
      const project = (window.PDLVault.loadProjects() || []).find((p) => p.id === id);
      await window.PDLVault.exportProjectZip(id, project?.name || 'project');
      notify('Project ZIP downloaded');
    } catch (err) { notify(err?.message || 'ZIP export failed'); }
  }

  /* ---------------- opencode.json import / export ---------------- */

  const OPENCODE_CONFIG_PATH = './opencode.json';

  function defaultOpencodeConfig() {
    return {
      providerChain: ['gemini', 'deepseek', 'claude-cli'],
      models: { gemini: 'gemini-3.6-flash', deepseek: 'deepseek-chat', 'claude-cli': 'sonnet' },
      baseUrls: {
        gemini: 'https://generativelanguage.googleapis.com/v1beta',
        deepseek: 'https://api.deepseek.com',
        'claude-cli': 'local://ubuntu-proot/claude'
      }
    };
  }

  async function fetchOpencodeConfig() {
    const res = await fetch(OPENCODE_CONFIG_PATH);
    if (!res.ok) throw new Error(`Could not load ${OPENCODE_CONFIG_PATH} (HTTP ${res.status})`);
    return res.json();
  }

  function applyOpencodeConfig(data) {
    if (!data || !Array.isArray(data.providerChain)) throw new Error('opencode.json must include a providerChain array');
    for (const id of data.providerChain) {
      if (data.models && data.models[id]) window.PDLProviders?.saveConfig?.(id, { customModel: data.models[id] });
      if (data.baseUrls && data.baseUrls[id]) window.PDLProviders?.saveConfig?.(id, { baseUrl: data.baseUrls[id] });
    }
    // The provider chain also drives the failover order.
    const routing = window.PDLProviders?.loadAgentRouting?.() || {};
    routing.fallbackOrder = data.providerChain;
    if (window.PDLProviders?.saveAgentRouting) window.PDLProviders.saveAgentRouting(routing);
    notify('opencode.json imported');
  }

  async function importOpencodeConfig() {
    try {
      const data = await fetchOpencodeConfig();
      applyOpencodeConfig(data);
    } catch (err) { notify(err?.message || 'Import failed'); }
  }

  async function exportOpencodeConfig() {
    let text = null;
    try {
      const res = await fetch(OPENCODE_CONFIG_PATH);
      if (res.ok) text = await res.text();
    } catch { /* ignore */ }
    if (!text) text = JSON.stringify(defaultOpencodeConfig(), null, 2);
    // Blob download: the browser creates an object URL from a Blob.
    download('opencode.json', 'application/json', text);
    notify('opencode.json exported');
  }

  /* ---------------- data protection ---------------- */

  async function clearCache() {
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      }
      sessionStorage.clear();
      notify('Temporary cache cleared');
      updateStorageMeter();
    } catch { notify('Could not clear cache'); }
  }

  async function updateStorageMeter() {
    try {
      const { usage = 0, quota = 0 } = await navigator.storage.estimate();
      const u = $('#dpUsage'); const q = $('#dpQuota'); const m = $('#dpMeter');
      if (u) u.textContent = formatBytes(usage);
      if (q) q.textContent = quota ? formatBytes(quota) : 'unavailable';
      if (m) m.style.width = `${quota ? Math.min(100, (usage / quota) * 100) : 0}%`;
    } catch {
      const u = $('#dpUsage'); if (u) u.textContent = 'unavailable';
    }
  }

  async function factoryReset() {
    if (($('#resetPhrase')?.value || '').trim() !== 'iknowwhatiamdoing') { notify('Type the phrase exactly'); return; }
    try {
      await window.PDLVault.clearSecrets();
      window.PDLVault.clearAuditLog();
      localStorage.clear();
      sessionStorage.clear();
      indexedDB.deleteDatabase('pdl-fs-v1');
      indexedDB.deleteDatabase('pdl-history-v1');
      indexedDB.deleteDatabase('pdl-vault-v1');
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      }
      notify('Factory reset complete');
      setTimeout(() => location.reload(), 800);
    } catch (err) { notify(err?.message || 'Reset failed'); }
  }

  /* ---------------- diagnostics ---------------- */

  const netLog = [];
  let fetchPatched = false;

  function patchFetch() {
    if (fetchPatched || typeof window.fetch !== 'function') return;
    fetchPatched = true;
    const original = window.fetch.bind(window);
    window.fetch = async (input, init = {}) => {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      const method = String(init.method || (input && input.method) || 'GET').toUpperCase();
      const started = performance.now();
      try {
        const res = await original(input, init);
        recordNet({ url, method, status: res.status, ok: res.ok, ms: performance.now() - started });
        return res;
      } catch (err) {
        recordNet({ url, method, status: 0, ok: false, ms: performance.now() - started, error: err?.message || 'network error' });
        throw err;
      }
    };
  }

  function recordNet(entry) {
    if (!prefs.diagnostics.netInspector) return;
    netLog.unshift({ ...entry, at: Date.now() });
    if (netLog.length > NET_LOG_LIMIT) netLog.length = NET_LOG_LIMIT;
    if (ui.current === 'diagnostics' && isOpen()) renderNetlog();
  }

  function netFiltered() {
    if (ui.netFilter === 'errors') return netLog.filter((e) => !e.ok || (e.status && e.status >= 400));
    if (ui.netFilter === 'ai') return netLog.filter((e) => /generativelanguage|openrouter|groq|api\.openai|anthropic|ollama|deepseek|huggingface/i.test(e.url));
    return netLog;
  }

  function renderNetlog() {
    const host = $('#netLog');
    if (!host) return;
    const rows = netFiltered().slice(0, 50);
    host.innerHTML = rows.length ? rows.map((e) => `<div class="set-netrow ${e.ok ? '' : 'is-error'}">
      <span class="set-netmethod">${esc(e.method)}</span>
      <span class="set-neturl" title="${esc(e.url)}">${esc(e.url.replace(/^https?:\/\//, '').slice(0, 64))}</span>
      <span class="set-netstatus">${e.status || 'ERR'}</span>
      <span class="set-nettime">${Math.round(e.ms)}ms</span>
    </div>`).join('') : '<p class="set-hint">No network calls captured yet.</p>';
    const count = $('#netCount');
    if (count) count.textContent = `${netLog.length} call${netLog.length === 1 ? '' : 's'}`;
  }

  let hudEl = null;
  let hudRaf = null;
  let hudFrames = 0;
  let hudLast = 0;
  let hudFps = 0;

  function applyHud() {
    const should = !!prefs.diagnostics.hud;
    if (should && !hudEl) {
      hudEl = document.createElement('button');
      hudEl.type = 'button';
      hudEl.className = 'ql-hud';
      hudEl.id = 'qlHud';
      hudEl.innerHTML = '<span class="ql-hud-dot"></span><span id="qlHudText">online</span>';
      hudEl.addEventListener('click', () => open('diagnostics'));
      document.body.appendChild(hudEl);
      hudFrames = 0;
      hudLast = performance.now();
      const tick = (now) => {
        if (!hudEl) return;
        hudFrames += 1;
        if (now - hudLast >= 1000) {
          hudFps = Math.round((hudFrames * 1000) / (now - hudLast));
          hudFrames = 0;
          hudLast = now;
          const text = $('#qlHudText');
          if (text) text.textContent = `${navigator.onLine ? 'online' : 'offline'} · ${hudFps}fps · ${netLog.length} req`;
        }
        hudRaf = requestAnimationFrame(tick);
      };
      hudRaf = requestAnimationFrame(tick);
      const text = $('#qlHudText');
      if (text) text.textContent = `${navigator.onLine ? 'online' : 'offline'} · 0 req`;
    } else if (!should && hudEl) {
      if (hudRaf) cancelAnimationFrame(hudRaf);
      hudRaf = null;
      hudEl.remove();
      hudEl = null;
    }
  }

  let updaterUnsub = null;

  function syncUpdaterUi(state) {
    const probe = $('#updateProbe');
    const s = state || window.PDLUpdater?.machine?.state?.();
    if (!s) return;
    const show = (id, cond) => { const node = $(id); if (node) node.hidden = !cond; };
    const hasPendingVerified = s.pendingVerifiedApk === true || s.status === 'ready_to_install' || s.status === 'installing';
    show('#updaterInstallBtn', s.status === 'available');
    show('#updaterInstallNowBtn', hasPendingVerified && s.status !== 'installed' && s.status !== 'key_mismatch');
    show('#updaterPermissionBtn', s.status === 'needs_permission');
    show('#updaterRestartBtn', s.status === 'installed');
    show('#updaterReleaseBtn', ['available', 'ready_to_install', 'needs_permission', 'key_mismatch', 'browser_fallback', 'error', 'up_to_date'].includes(s.status) && !!(s.releasePageUrl || s.releaseInfo));

    const currentEl = $('#updateCurrentVer');
    if (currentEl) currentEl.textContent = `v${s.currentVersion || APP_VERSION}`;
    const latestEl = $('#updateLatestVer');
    if (latestEl) latestEl.textContent = s.latestVersion ? `v${s.latestVersion}` : 'Not checked yet';

    const badgeEl = $('#updateStatusBadge');
    if (badgeEl) {
      const map = {
        idle: ['unknown', 'Not checked'],
        checking: ['warn', 'Checking…'],
        up_to_date: ['ok', 'Up to date'],
        available: ['warn', `Update available (v${s.latestVersion || '?'})`],
        needs_permission: ['warn', 'Permission needed'],
        downloading: ['warn', `Downloading ${Math.max(0, Math.min(100, Number(s.percent) || 0))}%`],
        verifying: ['warn', 'Verifying…'],
        ready_to_install: ['warn', 'Ready to install'],
        installing: ['warn', 'Installing…'],
        installed: ['ok', 'Installed — restart'],
        key_mismatch: ['bad', 'Signing key mismatch'],
        browser_fallback: ['warn', 'Manual install needed'],
        error: ['bad', 'Check failed']
      };
      const [cls, label] = map[s.status] || ['unknown', s.status || 'Unknown'];
      badgeEl.innerHTML = `<span class="status ${cls}"><span class="dot"></span><span>${esc(label)}</span></span>`;
    }

    const checkBtn = $('#updaterCheckBtn');
    if (checkBtn) {
      checkBtn.disabled = s.status === 'checking' || s.status === 'downloading' || s.status === 'verifying';
      checkBtn.textContent = s.status === 'checking' ? 'Checking…' : 'Check for updates';
    }

    if (probe) {
      const percent = s.status === 'downloading' || s.status === 'verifying' || s.status === 'installing'
        ? ` (${Math.max(0, Math.min(100, Number(s.percent) || 0))}%)`
        : '';
      probe.textContent = `${s.message || `Current version v${APP_VERSION}.`}${percent}`;
    }

    const wrap = $('#updateChangelogWrap');
    const bodyEl = $('#updateChangelog');
    const body = String(s.releaseInfo?.body || '').trim();
    if (wrap) wrap.hidden = !body;
    if (bodyEl) bodyEl.textContent = body;
  }

  async function checkUpdates() {
    const probe = $('#updateProbe');
    if (probe) probe.textContent = 'Checking GitHub releases…';
    if (window.PDLUpdater?.checkForUpdates) {
      const state = await window.PDLUpdater.checkForUpdates(APP_VERSION);
      syncUpdaterUi(state);
    } else {
      if (probe) probe.textContent = 'Updater is not available in this environment.';
    }
  }

  /* ---------------- jarvis ---------------- */

  let jarvisRec = null;
  let jarvisOrb = null;
  let wakeLock = null;
  let listening = false;

  function speechRecognition() {
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function applyJarvis() {
    const on = !!prefs.jarvis.enabled;
    if (on && !jarvisOrb) {
      jarvisOrb = document.createElement('button');
      jarvisOrb.type = 'button';
      jarvisOrb.id = 'jarvisOrb';
      jarvisOrb.className = `jarvis-orb orb-${prefs.jarvis.orb || 'aurora'}`;
      jarvisOrb.innerHTML = `<svg class="ico"><use href="#i-mic"/></svg>`;
      jarvisOrb.title = 'Jarvis — tap to talk';
      jarvisOrb.addEventListener('click', startListening);
      document.body.appendChild(jarvisOrb);
    } else if (!on && jarvisOrb) {
      jarvisOrb.remove();
      jarvisOrb = null;
      stopListening();
    }
    if (jarvisOrb) jarvisOrb.className = `jarvis-orb orb-${prefs.jarvis.orb || 'aurora'}${listening ? ' is-listening' : ''}`;
  }

  async function acquireWakeLock() {
    if (!prefs.jarvis.keepAwake || wakeLock) return;
    try {
      if (navigator.wakeLock?.request) wakeLock = await navigator.wakeLock.request('screen');
    } catch { /* ignore */ }
  }

  function releaseWakeLock() {
    try { wakeLock?.release?.(); } catch { /* ignore */ }
    wakeLock = null;
  }

  function startListening() {
    const SR = speechRecognition();
    if (!SR) { notify('Speech recognition is not available in this browser'); return; }
    if (listening) { stopListening(); return; }
    try {
      jarvisRec = new SR();
      jarvisRec.lang = navigator.language || 'en-US';
      jarvisRec.interimResults = false;
      jarvisRec.maxAlternatives = 1;
      jarvisRec.continuous = false;
      jarvisRec.onstart = () => {
        listening = true;
        jarvisOrb?.classList.add('is-listening');
        notify('Jarvis listening…');
        acquireWakeLock();
      };
      jarvisRec.onerror = (event) => {
        notify(`Jarvis: ${event.error || 'microphone error'}`);
        stopListening();
      };
      jarvisRec.onend = () => {
        listening = false;
        jarvisOrb?.classList.remove('is-listening');
        releaseWakeLock();
        if (prefs.jarvis.continuous && prefs.jarvis.enabled) setTimeout(() => startListening(), 700);
      };
      jarvisRec.onresult = (event) => {
        let transcript = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) transcript += event.results[i][0].transcript;
        handleVoice(transcript.trim());
      };
      jarvisRec.start();
    } catch (err) {
      notify(err?.message || 'Could not start the microphone');
    }
  }

  function stopListening() {
    try { jarvisRec?.stop?.(); } catch { /* ignore */ }
    jarvisRec = null;
    listening = false;
    jarvisOrb?.classList.remove('is-listening');
    releaseWakeLock();
  }

  function handleVoice(raw) {
    if (!raw) return;
    let text = raw;
    const cancel = (prefs.jarvis.cancelPhrase || '').trim().toLowerCase();
    if (cancel && text.toLowerCase().includes(cancel)) { notify('Jarvis cancelled'); return; }
    const wake = (prefs.jarvis.wakePhrase || '').trim();
    if (wake && text.toLowerCase().startsWith(wake.toLowerCase())) text = text.slice(wake.length).trim();
    const send = (prefs.jarvis.sendPhrase || '').trim().toLowerCase();
    if (send && text.toLowerCase().endsWith(send)) text = text.slice(0, -send.length).trim();
    if (!text) return;
    if (prefs.jarvis.screenContext) {
      const view = document.querySelector('.view.is-active')?.dataset?.view || 'ai';
      text = `${text} (current screen: ${view})`;
    }
    window.dispatchEvent(new CustomEvent('pdl:navigate', { detail: { view: 'ai' } }));
    try { window.PDLChat?.showTab?.('chat'); } catch { /* ignore */ }
    const input = $('#aiChatInput');
    if (input) { input.value = text; input.focus(); }
    if (prefs.jarvis.autoSend) {
      try { window.PDLChat?.send?.(text); } catch { /* ignore */ }
    } else {
      notify('Transcript placed in the chat box');
    }
  }

  function testVoice() {
    if (!('speechSynthesis' in window)) { notify('Voice output is not available'); return; }
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(prefs.jarvis.userName ? `Ready, ${prefs.jarvis.userName}.` : 'Quantum Lab voice output is ready.');
      u.rate = Number(prefs.jarvis.rate) || 1;
      u.pitch = Number(prefs.jarvis.pitch) || 1;
      speechSynthesis.speak(u);
    } catch { notify('Voice output failed'); }
  }

  function speak(text) {
    if (!prefs.jarvis.enabled || !prefs.jarvis.voice || prefs.jarvis.quiet) return;
    if (!('speechSynthesis' in window)) return;
    const clean = String(text || '')
      .replace(/```[\s\S]*?```/g, ' code block ')
      .replace(/[#*_>`~\[\]()]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 520);
    if (!clean) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(clean);
      u.rate = Number(prefs.jarvis.rate) || 1;
      u.pitch = Number(prefs.jarvis.pitch) || 1;
      speechSynthesis.speak(u);
    } catch { /* ignore */ }
  }

  /* ---------------- section mounts ---------------- */

  function mountSection(id, body) {
    if (id === 'themes') {
      $$('[data-theme-mode]', body).forEach((btn) => btn.addEventListener('click', () => {
        setPath('theme.mode', btn.dataset.themeMode);
        render('themes');
      }));
      $$('[data-palette]', body).forEach((btn) => btn.addEventListener('click', () => {
        const p = PALETTE_MAP[btn.dataset.palette];
        if (!p) return;
        const patch = { theme: { palette: p.id, mode: p.mode } };
        if (p.mode === 'light') patch.theme.lightPalette = p.id;
        else patch.theme.darkPalette = p.id;
        patchPrefs(patch);
        render('themes');
        notify(`${p.name} theme applied`);
      }));
    }

    if (id === 'appearance') {
      const range = $('#scaleRange', body);
      const pct = $('#scalePct', body);
      const preview = $('#scalePreview', body);
      range?.addEventListener('input', () => {
        const v = Number(range.value);
        if (pct) pct.textContent = `${v}%`;
        setPath('appearance.chatScale', v / 100);
        if (preview) preview.style.fontSize = `calc(13px * ${v / 100})`;
        $$('#scalePresets .set-chip', body).forEach((chip) => chip.classList.toggle('is-active', Number(chip.dataset.scale) === v));
      });
      $$('[data-scale]', body).forEach((chip) => chip.addEventListener('click', () => {
        const v = Number(chip.dataset.scale);
        setPath('appearance.chatScale', v / 100);
        render('appearance');
      }));
    }

    if (id === 'servers') {
      syncTermBridgeUi();
      refreshTermBridgeStatus().then(() => syncTermBridgeUi()).catch(() => {});
      $$('[data-server-mode]', body).forEach((btn) => btn.addEventListener('click', () => {
        setPath('servers.mode', btn.dataset.serverMode);
        if (btn.dataset.serverMode === 'local') ensureTermBridgeAutoStart({ force: true }).catch(() => {});
        else termBridge.autoAttempted = false;
        render('servers');
      }));
    }

    if (id === 'proxy') {
      syncProxyUi();
      const ensuring = window.PDLProxy?.ensureToken?.();
      if (ensuring && typeof ensuring.then === 'function') {
        ensuring.then(() => syncProxyUi()).catch(() => syncProxyUi());
      }
    }

    if (id === 'term-bridge-start') {
      startTermBridge();
    }

    if (id === 'term-bridge-stop') {
      stopTermBridge();
    }

    if (id === 'mcp') {
      $$('[data-mcp-preset]', body).forEach((btn) => btn.addEventListener('click', () => {
        const preset = MCP_PRESETS[btn.dataset.mcpPreset];
        if (!preset) return;
        prefs.mcpServers.push({ id: uid('mcp'), name: preset.name, transport: preset.transport, url: preset.url, createdAt: Date.now() });
        persist();
        render('mcp');
        notify('Template added — enter its endpoint URL');
      }));
      $$('[data-mcp-remove]', body).forEach((btn) => btn.addEventListener('click', () => {
        prefs.mcpServers = prefs.mcpServers.filter((s) => s.id !== btn.dataset.mcpRemove);
        persist();
        render('mcp');
      }));
      $$('[data-mcp-test]', body).forEach((btn) => btn.addEventListener('click', async () => {
        const server = prefs.mcpServers.find((s) => s.id === btn.dataset.mcpTest);
        const out = $(`#mcpProbe-${btn.dataset.mcpTest}`);
        if (!server || !server.url) { if (out) out.textContent = 'Add an endpoint URL first.'; return; }
        if (out) out.textContent = 'Probing…';
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 5000);
          const started = performance.now();
          const res = await fetch(server.url, { method: 'GET', signal: ctrl.signal });
          clearTimeout(timer);
          if (out) out.textContent = `Endpoint responded ${res.status} in ${Math.round(performance.now() - started)} ms.`;
        } catch (err) {
          if (out) out.textContent = `Probe failed: ${err?.message || 'unreachable'} (CORS may block browsers).`;
        }
      }));
    }

    if (id === 'plugins') {
      $$('[data-plugin-toggle]', body).forEach((el) => el.addEventListener('change', () => {
        try { window.PDLMarketplace.togglePlugin(el.dataset.pluginToggle, el.checked); notify(el.checked ? 'Plugin enabled' : 'Plugin disabled'); } catch { /* ignore */ }
      }));
    }

    if (id === 'slash') {
      $$('[data-slash-remove]', body).forEach((btn) => btn.addEventListener('click', () => {
        prefs.slashCommands = prefs.slashCommands.filter((c) => c.id !== btn.dataset.slashRemove);
        persist();
        render('slash');
      }));
    }

    if (id === 'terminal') {
      const range = $('#termFontRange', body);
      const label = $('#termFontPct', body);
      range?.addEventListener('input', () => {
        const v = Number(range.value);
        if (label) label.textContent = `${v} px`;
        setPath('terminal.fontSize', v);
      });
    }

    if (id === 'commands') {
      $$('[data-perm-preset]', body).forEach((btn) => btn.addEventListener('click', () => {
        setPermissionPreset(btn.dataset.permPreset);
        render('commands');
      }));
      $$('[data-policy]', body).forEach((btn) => btn.addEventListener('click', () => {
        const policy = btn.dataset.policy;
        const preset = normalizePermissionPreset(policy);
        const patch = { permissions: { ...normalizePermissions({ ...(prefs.permissions || {}), preset, policy: permissionPresetToPolicy(preset) }) } };
        if (policy === 'turbo') { patch.permissions.autoRun = true; patch.permissions.reviewEdits = false; patch.permissions.allowAll = true; patch.permissions.preset = 'auto_safe'; patch.permissions.policy = 'turbo'; }
        if (policy === 'balanced' || policy === 'standard') { patch.permissions.autoRun = true; patch.permissions.reviewEdits = true; patch.permissions.allowAll = false; patch.permissions.preset = 'smart'; patch.permissions.policy = policy; }
        if (policy === 'ask') { patch.permissions.autoRun = false; patch.permissions.reviewEdits = true; patch.permissions.allowAll = false; patch.permissions.preset = 'always_ask'; patch.permissions.policy = 'ask'; }
        if (policy === 'custom') { patch.permissions.autoRun = !!prefs.permissions?.autoRun; patch.permissions.reviewEdits = prefs.permissions?.reviewEdits !== false; patch.permissions.allowAll = false; patch.permissions.preset = 'smart'; patch.permissions.policy = 'balanced'; }
        patchPrefs(patch);
        writeChatAllowAll(!!patch.permissions.allowAll);
        render('commands');
      }));
      $$('[data-rule-template]', body).forEach((chip) => chip.addEventListener('click', () => {
        const input = $('#rulePattern', body);
        if (input) input.value = chip.dataset.ruleTemplate;
      }));
      $$('[data-rule-remove]', body).forEach((btn) => btn.addEventListener('click', () => {
        prefs.permissions.rules = prefs.permissions.rules.filter((r) => r.id !== btn.dataset.ruleRemove);
        persist();
        render('commands');
      }));
    }

    if (id === 'backups') {
      $('#backupFile', body)?.addEventListener('change', (event) => {
        const file = event.target.files?.[0];
        if (file) importBackup(file);
      });
    }

    if (id === 'data-protection') {
      updateStorageMeter();
      const input = $('#resetPhrase', body);
      const btn = $('#resetBtn', body);
      input?.addEventListener('input', () => { if (btn) btn.disabled = input.value.trim() !== 'iknowwhatiamdoing'; });
    }

    if (id === 'diagnostics') {
      renderNetlog();
      $$('[data-net-filter]', body).forEach((chip) => chip.addEventListener('click', () => {
        ui.netFilter = chip.dataset.netFilter;
        $$('[data-net-filter]', body).forEach((c) => c.classList.toggle('is-active', c === chip));
        renderNetlog();
      }));
      window.addEventListener('pdl:net-log', renderNetlog, { once: true });
    }

    if (id === 'jarvis') {
      const listenBtn = body.querySelector('[data-set-action="jarvis-listen"]');
      if (listenBtn) listenBtn.textContent = listening ? 'Stop listening' : 'Start listening';
    }

    if (id === 'about') {
      window.PDLUpdater?.resetStaleState?.();
      if (window.PDLUpdater?.subscribe && !updaterUnsub) {
        updaterUnsub = window.PDLUpdater.subscribe(syncUpdaterUi);
      }
      syncUpdaterUi(window.PDLUpdater?.machine?.state?.());
    }
  }

  /* ---------------- helper exports ---------------- */

  function expandSlash(text) {
    let value = String(text || '');
    if (!value.trim().startsWith('/')) return value;
    const first = value.trim().split(/\s+/)[0];
    const rest = value.trim().slice(first.length).trim();
    const cmd = (prefs.slashCommands || []).find((c) => c.trigger === first);
    if (!cmd) return value;
    return `${cmd.expansion}${rest ? `\n\n${rest}` : ''}`;
  }

  function contextPrompt() {
    const parts = [];
    const global = String(prefs.agents.globalContext || '').trim();
    if (global) parts.push(`User's global instructions:\n${global}`);
    const memory = String(prefs.claudeMemory || '').trim();
    if (memory) parts.push(`Stored project memory:\n${memory}`);
    const persona = String(prefs.jarvis.persona || '').trim();
    const userName = String(prefs.jarvis.userName || '').trim();
    if (persona || userName) parts.push(`Voice assistant persona${userName ? ` for ${userName}` : ''}:\n${persona || 'Be concise and helpful.'}`);
    return parts.join('\n\n');
  }

  function el(id) { return document.getElementById(id); }

  function notify(message) {
    if (window.PDLNotify) window.PDLNotify(message);
    else if (isOpen()) {
      const node = document.createElement('div');
      node.className = 'settings-inline-toast';
      node.textContent = message;
      overlay()?.appendChild(node);
      setTimeout(() => node.remove(), 2200);
    }
  }

  /* ---------------- boot ---------------- */

  // Network logging must start before other modules make calls.
  patchFetch();
  applyPrefs();

  try {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => { if (prefs.theme.mode === 'auto') applyPrefs(); };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
  } catch { /* ignore */ }

  window.addEventListener('storage', (event) => {
    if (!event || event.key !== 'pdl.chat.prefs.v1') return;
    const changed = syncPermissionPresetFromChatPrefs({ persist: true, dispatch: false });
    if (changed && isOpen() && ui.current === 'commands') render('commands');
  });
  window.addEventListener('focus', () => {
    const changed = syncPermissionPresetFromChatPrefs({ persist: true, dispatch: false });
    if (changed && isOpen() && ui.current === 'commands') render('commands');
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    const changed = syncPermissionPresetFromChatPrefs({ persist: true, dispatch: false });
    if (changed && isOpen() && ui.current === 'commands') render('commands');
  });

  window.addEventListener('pdl:proxy-status', () => syncProxyUi());

  window.addEventListener('pdl:assistant-complete', (event) => {
    const text = event.detail?.text || '';
    if (prefs.agents.vibrate && navigator.vibrate) { try { navigator.vibrate(35); } catch { /* ignore */ } }
    if (prefs.jarvis.enabled && prefs.jarvis.voice) speak(text);
  });

  window.addEventListener('online', () => { const elx = $('#qlHudText'); if (elx) elx.textContent = 'online'; });
  window.addEventListener('offline', () => { const elx = $('#qlHudText'); if (elx) elx.textContent = 'offline'; });

  window.addEventListener('ql:terminal-bridge-event', (event) => {
    if (event.detail?.event && event.detail.event !== 'terminal-bridge-status') return;
    applyTermBridgePayload(event.detail?.payload || {});
  });
  window.addEventListener('pdl:prefs-change', () => {
    if (prefs.servers.mode === 'local' && !termBridge.autoAttempted) ensureTermBridgeAutoStart().catch(() => {});
    syncTermBridgeUi();
  });

  window.PDLSettings = {
    version: APP_VERSION,
    prefs: () => clone(prefs),
    save: patchPrefs,
    set: setPath,
    open,
    close,
    isOpen,
    apply: applyPrefs,
    sections: () => SECTIONS.map((s) => ({ id: s.id, title: s.title, group: s.group })),
    expandSlash,
    contextPrompt,
    gateCommand,
    canExecute,
    isDangerousCommand,
    isDeniedCommand,
    getPermissionPreset,
    setPermissionPreset,
    normalizePermissionPreset,
    permissionPresetLabels: () => ({ ...PERMISSION_PRESET_LABELS }),
    notify,
    startTermBridge,
    stopTermBridge,
    refreshTermBridgeStatus,
    ensureTermBridgeAutoStart,
    terminalBridgeState: () => ({ ...termBridge }),
    getNetworkLog: () => clone(netLog),
    clicks: { updateStorageMeter }
  };

  // Auto-start the bundled terminal bridge whenever "This phone" is the
  // selected server mode (independent of any /workspace/server path).
  try { ensureTermBridgeAutoStart().catch(() => {}); } catch { /* ignore */ }
})();
