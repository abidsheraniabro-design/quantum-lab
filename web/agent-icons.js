/* Quantum Lab — Original circular SVG icons for the 5 AI agents/models */
(() => {
  'use strict';

  const AGENTS = [
    { id: 'antigravity', name: 'Antigravity', providerId: 'agy-cli', accent: 'blue' },
    { id: 'claude', name: 'Claude', providerId: 'claude-cli', accent: 'amber' },
    { id: 'opencode', name: 'OpenCode', providerId: 'opencode-cli', accent: 'green' },
    { id: 'codex', name: 'Codex', providerId: 'codex-cli', accent: 'violet' },
    { id: 'deepseek', name: 'DeepSeek', providerId: 'deepseek', accent: 'blue' }
  ];

  const ALIASES = {
    antigravity: 'antigravity',
    'agy-cli': 'antigravity',
    'gemini-cli': 'antigravity',
    gemini: 'antigravity',
    claude: 'claude',
    'claude-cli': 'claude',
    'claude-page': 'claude',
    opencode: 'opencode',
    'opencode-cli': 'opencode',
    'opencode-page': 'opencode',
    codex: 'codex',
    'codex-cli': 'codex',
    deepseek: 'deepseek'
  };

  function resolveId(rawId) {
    const key = String(rawId || '').trim().toLowerCase();
    return ALIASES[key] || '';
  }

  function svg(rawId) {
    const id = resolveId(rawId) || 'antigravity';
    switch (id) {
      case 'antigravity':
        // Clean geometric rainbow A glyph
        return `<svg class="ql-agent-svg" data-agent-svg="antigravity" viewBox="0 0 32 32" aria-hidden="true" fill="none">
          <path d="M16 5.5L8.2 25.5" stroke="#38bdf8" stroke-width="3.2" stroke-linecap="round"/>
          <path d="M16 5.5L23.8 25.5" stroke="#34d399" stroke-width="3.2" stroke-linecap="round"/>
          <path d="M11.1 19.2H20.9" stroke="#f59e0b" stroke-width="2.9" stroke-linecap="round"/>
          <circle cx="16" cy="5.8" r="2" fill="#ec4899"/>
        </svg>`;
      case 'claude':
        // Clean orange starburst glyph
        return `<svg class="ql-agent-svg" data-agent-svg="claude" viewBox="0 0 32 32" aria-hidden="true" fill="none">
          <g stroke="#ea580c" stroke-width="2.5" stroke-linecap="round">
            <path d="M16 5.5V12.2M16 19.8V26.5M5.5 16H12.2M19.8 16H26.5"/>
            <path d="M8.6 8.6L13.3 13.3M18.7 18.7L23.4 23.4M23.4 8.6L18.7 13.3M13.3 18.7L8.6 23.4"/>
          </g>
          <circle cx="16" cy="16" r="2.7" fill="#f97316"/>
        </svg>`;
      case 'opencode':
        // Clean black square glyph
        return `<svg class="ql-agent-svg" data-agent-svg="opencode" viewBox="0 0 32 32" aria-hidden="true" fill="none">
          <rect x="6.5" y="6.5" width="19" height="19" rx="4.5" fill="#111827" stroke="#334155" stroke-width="1.4"/>
          <rect x="11.5" y="11.5" width="9" height="9" rx="1.6" fill="none" stroke="#f8fafc" stroke-width="2.1"/>
        </svg>`;
      case 'codex':
        // Clean purple cloud/code glyph
        return `<svg class="ql-agent-svg" data-agent-svg="codex" viewBox="0 0 32 32" aria-hidden="true" fill="none">
          <path d="M9.6 22.5H22.2a4.3 4.3 0 0 0 .8-8.5 6.2 6.2 0 0 0-12.1-1.3A4.8 4.8 0 0 0 9.6 22.5Z" fill="#7c3aed" stroke="#6d28d9" stroke-width="1.4" stroke-linejoin="round"/>
          <path d="M13.2 15.2L10.8 17.3L13.2 19.4M18.8 15.2L21.2 17.3L18.8 19.4M16.7 14.6L15.3 20" stroke="#f5f3ff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>`;
      case 'deepseek':
        // Clean blue whale glyph
        return `<svg class="ql-agent-svg" data-agent-svg="deepseek" viewBox="0 0 32 32" aria-hidden="true" fill="none">
          <path d="M7.5 18.2c0-4.4 3.6-7.6 8.3-7.6 4.4 0 7.7 2.8 8.3 6.8.9-.2 2.2-.9 2.9-2.2.2 1.8-.3 3.4-1.5 4.4.8.7 1.3 1.7 1.1 2.7-1.5-.3-2.6-.9-3.4-1.6-1.5 1.8-4 2.8-7.2 2.8-5.1 0-8.5-2.1-8.5-5.3Z" fill="#2563eb"/>
          <path d="M11 20.6c2.5.9 6.2.8 9.1-.7" stroke="#93c5fd" stroke-width="1.5" stroke-linecap="round"/>
          <circle cx="12.5" cy="15.8" r="1.25" fill="#eff6ff"/>
        </svg>`;
      default:
        return '';
    }
  }

  function normalizeDotStatus(status) {
    if (status === 'ready') return 'ready';
    if (status === 'auth' || status === 'auth_required') return 'auth';
    if (status === 'busy') return 'busy';
    if (status === 'missing' || status === 'not_installed') return 'missing';
    return '';
  }

  function circleHtml(rawId, { size = 'lg', status = '', active = false, showDot = false, dotClass = '' } = {}) {
    const id = resolveId(rawId);
    if (!id) return '';
    const dotState = normalizeDotStatus(status);
    const dot = showDot
      ? `<span class="${dotClass || 'agent-status-dot'}"${dotState ? ` data-status="${dotState}"` : ''} aria-hidden="true"></span>`
      : '';
    return `<span class="ql-agent-circle ql-size-${size} ql-bg-${id}${active ? ' is-active' : ''}" data-agent-icon="${id}">${svg(id)}${dot}</span>`;
  }

  window.QLAgentIcons = {
    AGENTS,
    resolveId,
    svg,
    circleHtml
  };
})();
