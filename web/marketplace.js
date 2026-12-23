/* Quantum Lab — Plugins, Connectors, AI Skills & Tools Marketplace */
(() => {
  'use strict';

  const STATE_KEY = 'pdl.marketplace.v1';

  const CATALOG = {
    plugins: [
      {
        id: 'code-formatter',
        name: 'Code Formatter Pro',
        version: '1.2.0',
        author: 'Quantum Lab Core',
        tier: 'free',
        permissions: ['read-files', 'write-files'],
        description: 'Pretty-prints JSON, strips trailing whitespace, and normalizes line endings across project files.',
        run: async (projectId) => {
          const files = await window.PDLVault.listProjectFiles(projectId);
          let changed = 0;
          for (const f of files) {
            if (f.isDir || f.encoding !== 'utf8') continue;
            let next = f.content;
            if (f.path.endsWith('.json') || f.path.endsWith('.webmanifest')) {
              try { next = JSON.stringify(JSON.parse(f.content), null, 2) + '\n'; } catch { /* skip invalid */ }
            } else {
              next = f.content.replace(/\r\n/g, '\n').split('\n').map((l) => l.replace(/[ \t]+$/, '')).join('\n');
            }
            if (next !== f.content) {
              await window.PDLVault.writeProjectFile(projectId, f.path, next, { source: 'plugin:formatter' });
              changed += 1;
            }
          }
          window.dispatchEvent(new CustomEvent('pdl:workspace-reload', { detail: { projectId } }));
          return `Formatted ${changed} file(s).`;
        }
      },
      {
        id: 'pwa-scaffold',
        name: 'PWA Offline Pack',
        version: '1.0.0',
        author: 'Quantum Lab Core',
        tier: 'free',
        permissions: ['read-files', 'write-files'],
        description: 'Adds manifest.webmanifest and offline Service Worker (sw.js) to make any web project installable.',
        run: async (projectId) => {
          await window.PDLVault.writeProjectFile(projectId, 'manifest.webmanifest', JSON.stringify({
            name: 'Pocket App',
            short_name: 'PocketApp',
            start_url: './',
            display: 'standalone',
            background_color: '#070b10',
            theme_color: '#3ddc97'
          }, null, 2), { source: 'plugin:pwa' });
          await window.PDLVault.writeProjectFile(projectId, 'sw.js',
            `const CACHE = 'app-v1';\nself.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './index.html']))));\nself.addEventListener('fetch', (e) => e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request))));\n`,
            { source: 'plugin:pwa' }
          );
          window.dispatchEvent(new CustomEvent('pdl:workspace-reload', { detail: { projectId } }));
          return 'Added manifest.webmanifest and sw.js.';
        }
      },
      {
        id: 'ui-kit',
        name: 'Mobile UI Components',
        version: '1.1.0',
        author: 'Quantum Lab Core',
        tier: 'free',
        permissions: ['write-files'],
        description: 'Generates responsive mobile-first cards, buttons, badges, and dark/light tokens in ui-kit.css.',
        run: async (projectId) => {
          const css = `:root{--ui-bg:#070b10;--ui-surface:#111924;--ui-text:#e8eef6;--ui-accent:#3ddc97;--ui-radius:14px}\n.ui-card{background:var(--ui-surface);border:1px solid rgba(255,255,255,.08);border-radius:var(--ui-radius);padding:16px;color:var(--ui-text)}\n.ui-btn{display:inline-flex;align-items:center;justify-content:center;padding:10px 16px;border-radius:10px;background:var(--ui-accent);color:#04140d;font-weight:700;border:0;cursor:pointer}\n.ui-badge{display:inline-block;padding:3px 9px;border-radius:99px;font-size:11px;background:rgba(61,220,151,.14);color:var(--ui-accent)}\n`;
          await window.PDLVault.writeProjectFile(projectId, 'ui-kit.css', css, { source: 'plugin:ui-kit' });
          window.dispatchEvent(new CustomEvent('pdl:workspace-reload', { detail: { projectId } }));
          return 'Generated ui-kit.css.';
        }
      },
      {
        id: 'mock-data',
        name: 'Mock Data Generator',
        version: '1.0.0',
        author: 'Quantum Lab Core',
        tier: 'free',
        permissions: ['write-files'],
        description: 'Writes realistic sample users/products JSON seed data into data/mock.json for testing APIs and UIs.',
        run: async (projectId) => {
          const sample = {
            generatedAt: new Date().toISOString(),
            users: [
              { id: 1, name: 'Amina Khan', role: 'architect', active: true },
              { id: 2, name: 'Bilal Ahmed', role: 'developer', active: true },
              { id: 3, name: 'Sara Ali', role: 'reviewer', active: false }
            ],
            items: [
              { id: 'itm_1', title: 'Offline Sync Engine', status: 'shipped', price: 0 },
              { id: 'itm_2', title: 'APK Pipeline', status: 'active', price: 0 }
            ]
          };
          await window.PDLVault.writeProjectFile(projectId, 'data/mock.json', JSON.stringify(sample, null, 2), { source: 'plugin:mock-data' });
          window.dispatchEvent(new CustomEvent('pdl:workspace-reload', { detail: { projectId } }));
          return 'Created data/mock.json.';
        }
      },
      {
        id: 'svg-optimizer',
        name: 'SVG Asset Optimizer',
        version: '1.0.0',
        author: 'Quantum Lab Core',
        tier: 'free',
        permissions: ['read-files', 'write-files'],
        description: 'Strips comments and extra whitespace from .svg files in your active project.',
        run: async (projectId) => {
          const files = await window.PDLVault.listProjectFiles(projectId);
          let count = 0;
          for (const f of files) {
            if (!f.path.endsWith('.svg') || f.encoding !== 'utf8') continue;
            const min = f.content.replace(/<!--[\s\S]*?-->/g, '').replace(/\s{2,}/g, ' ').replace(/>\s+</g, '><').trim();
            if (min !== f.content) {
              await window.PDLVault.writeProjectFile(projectId, f.path, min, { source: 'plugin:svg-opt' });
              count += 1;
            }
          }
          window.dispatchEvent(new CustomEvent('pdl:workspace-reload', { detail: { projectId } }));
          return `Optimized ${count} SVG file(s).`;
        }
      }
    ],

    connectors: [
      { id: 'github', name: 'GitHub', tier: 'free', secretKey: 'github.oauth_token', urlKey: null, sub: 'Repos, PRs, Actions, Pages & APK builds', placeholder: 'ghp_… or github_pat_…' },
      { id: 'netlify', name: 'Netlify', tier: 'free', secretKey: 'connector.netlify.token', urlKey: null, sub: 'Static site deploys via File Digest API', placeholder: 'Netlify Personal Access Token' },
      { id: 'vercel', name: 'Vercel', tier: 'free', secretKey: 'connector.vercel.token', urlKey: null, sub: 'Frontend & static deployments', placeholder: 'Vercel Access Token' },
      { id: 'cloudflare', name: 'Cloudflare Pages', tier: 'free', secretKey: 'connector.cloudflare.token', urlKey: 'connector.cloudflare.account', sub: 'Cloudflare API token + Account ID', placeholder: 'Cloudflare API Token', urlPlaceholder: 'Account ID' },
      { id: 'supabase', name: 'Supabase', tier: 'free', secretKey: 'connector.supabase.key', urlKey: 'connector.supabase.url', sub: 'PostgREST database & auth endpoint', placeholder: 'Supabase anon/service key', urlPlaceholder: 'https://xyz.supabase.co' },
      { id: 'firebase', name: 'Firebase', tier: 'free', secretKey: 'connector.firebase.key', urlKey: 'connector.firebase.url', sub: 'Realtime DB / Firestore REST endpoint', placeholder: 'Database secret / API key', urlPlaceholder: 'https://your-app.firebaseio.com' },
      { id: 'gitlab', name: 'GitLab', tier: 'free', secretKey: 'connector.gitlab.token', urlKey: 'connector.gitlab.url', sub: 'GitLab REST API & repositories', placeholder: 'glpat-…', urlPlaceholder: 'https://gitlab.com' },
      { id: 'bitbucket', name: 'Bitbucket', tier: 'free', secretKey: 'connector.bitbucket.token', urlKey: null, sub: 'Bitbucket repository access token', placeholder: 'Repository/Workspace token' }
    ],

    skills: [
      { id: 'skill-frontend', name: 'Frontend Craft', agents: ['architect', 'developer'], tier: 'free', prompt: 'Skill [Frontend]: Prefer semantic HTML, accessible ARIA attributes, responsive mobile-first CSS, and zero external CDN dependencies when offline.' },
      { id: 'skill-backend', name: 'Backend & APIs', agents: ['architect', 'developer'], tier: 'free', prompt: 'Skill [Backend]: Design clean RESTful endpoints, strict input validation, proper HTTP status codes, and parameterized DB queries.' },
      { id: 'skill-android', name: 'Android & Kotlin', agents: ['architect', 'developer', 'debugger'], tier: 'free', prompt: 'Skill [Android]: Follow Android API 24-34 best practices, minimal permissions, no cleartext HTTP, proper lifecycle cleanup, and clean Gradle configs.' },
      { id: 'skill-security', name: 'Security Auditor', agents: ['debugger', 'tester'], tier: 'free', prompt: 'Skill [Security]: Aggressively check for XSS, injection, hardcoded secrets, open redirects, insecure WebView settings, and missing CSP/sandboxing.' },
      { id: 'skill-db', name: 'Database Architect', agents: ['architect', 'developer'], tier: 'free', prompt: 'Skill [Database]: Normalize schemas cleanly, define primary/foreign keys and indexes, and avoid N+1 query patterns.' },
      { id: 'skill-testing', name: 'QA & Unit Testing', agents: ['tester'], tier: 'free', prompt: 'Skill [Testing]: Write deterministic unit & edge-case tests in tests/*.test.js using test(name, fn) and assert(cond, msg).' },
      { id: 'skill-uiux', name: 'Mobile UI/UX Design', agents: ['architect', 'developer'], tier: 'free', prompt: 'Skill [UI/UX]: Ensure touch targets >= 42px, high contrast, safe-area insets, concise copy, and clean mobile layouts.' },
      { id: 'skill-docs', name: 'Documentation Writer', agents: ['tester', 'architect'], tier: 'free', prompt: 'Skill [Docs]: Keep README.md accurate with setup, architecture, real limits, and usage examples.' }
    ]
  };

  function loadState() {
    try {
      const s = JSON.parse(localStorage.getItem(STATE_KEY) || 'null');
      if (s && typeof s === 'object') return s;
    } catch { /* ignore */ }
    const def = {
      plugins: { 'code-formatter': { installed: true, enabled: true, permissions: { 'read-files': true, 'write-files': true } } },
      skills: { 'skill-frontend': { installed: true, enabled: true }, 'skill-security': { installed: true, enabled: true } },
      customPlugins: [],
      customSkills: []
    };
    saveState(def);
    return def;
  }

  function saveState(st) {
    try { localStorage.setItem(STATE_KEY, JSON.stringify(st)); } catch { /* ignore */ }
  }

  function getAllPlugins() {
    const st = loadState();
    return [...CATALOG.plugins, ...(st.customPlugins || [])];
  }

  function getAllSkills() {
    const st = loadState();
    return [...CATALOG.skills, ...(st.customSkills || [])];
  }

  function installPlugin(id) {
    const st = loadState();
    const meta = getAllPlugins().find((p) => p.id === id);
    if (!meta) return;
    const perms = {};
    (meta.permissions || []).forEach((p) => { perms[p] = true; });
    st.plugins[id] = { installed: true, enabled: true, permissions: perms, version: meta.version };
    saveState(st);
    window.PDLVault.logAudit('marketplace.plugin_install', { id });
  }

  function togglePlugin(id, enabled) {
    const st = loadState();
    if (!st.plugins[id]) return;
    st.plugins[id].enabled = !!enabled;
    saveState(st);
  }

  function uninstallPlugin(id) {
    const st = loadState();
    delete st.plugins[id];
    saveState(st);
  }

  function setPluginPermission(id, perm, allowed) {
    const st = loadState();
    if (!st.plugins[id]) return;
    st.plugins[id].permissions = st.plugins[id].permissions || {};
    st.plugins[id].permissions[perm] = !!allowed;
    saveState(st);
  }

  async function runPlugin(id, projectId) {
    const st = loadState();
    const entry = st.plugins[id];
    if (!entry || !entry.installed || !entry.enabled) throw new Error('Plugin is not installed or is disabled.');
    const meta = getAllPlugins().find((p) => p.id === id);
    if (!meta) throw new Error('Plugin not found.');
    if ((meta.permissions || []).includes('write-files') && !entry.permissions?.['write-files']) {
      throw new Error('Plugin does not have write-files permission.');
    }
    if (typeof meta.run === 'function') {
      return meta.run(projectId);
    }
    if (meta.templatePath && meta.templateContent) {
      await window.PDLVault.writeProjectFile(projectId, meta.templatePath, meta.templateContent, { source: `plugin:${id}` });
      window.dispatchEvent(new CustomEvent('pdl:workspace-reload', { detail: { projectId } }));
      return `Created ${meta.templatePath}`;
    }
    return 'Plugin executed.';
  }

  function installSkill(id) {
    const st = loadState();
    st.skills[id] = { installed: true, enabled: true };
    saveState(st);
  }

  function toggleSkill(id, enabled) {
    const st = loadState();
    if (!st.skills[id]) return;
    st.skills[id].enabled = !!enabled;
    saveState(st);
  }

  function uninstallSkill(id) {
    const st = loadState();
    delete st.skills[id];
    saveState(st);
  }

  function getAgentSkillsPrompt(agentId) {
    const st = loadState();
    const active = getAllSkills().filter((sk) => {
      const rec = st.skills[sk.id];
      return rec && rec.installed && rec.enabled && (!sk.agents || sk.agents.includes(agentId));
    });
    return active.map((s) => s.prompt).join('\n');
  }

  function publishCustomExtension({ kind, name, description, promptOrCode, targetPath = 'plugin-output.txt' }) {
    const st = loadState();
    const id = 'custom-' + Date.now().toString(36);
    if (kind === 'skill') {
      st.customSkills = st.customSkills || [];
      st.customSkills.push({
        id,
        name,
        agents: ['architect', 'developer', 'debugger', 'tester'],
        tier: 'free',
        prompt: promptOrCode
      });
      st.skills[id] = { installed: true, enabled: true };
    } else {
      st.customPlugins = st.customPlugins || [];
      st.customPlugins.push({
        id,
        name,
        version: '1.0.0',
        author: 'You (Local)',
        tier: 'free',
        permissions: ['write-files'],
        description,
        templatePath: targetPath,
        templateContent: promptOrCode
      });
      st.plugins[id] = { installed: true, enabled: true, permissions: { 'write-files': true }, version: '1.0.0' };
    }
    saveState(st);
    return id;
  }

  window.PDLMarketplace = {
    CATALOG,
    loadState,
    getAllPlugins,
    getAllSkills,
    installPlugin,
    togglePlugin,
    uninstallPlugin,
    setPluginPermission,
    runPlugin,
    installSkill,
    toggleSkill,
    uninstallSkill,
    getAgentSkillsPrompt,
    publishCustomExtension
  };
})();
