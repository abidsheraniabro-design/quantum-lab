/* Quantum Lab — Main Application Shell */
(() => {
  'use strict';

  const REPO = 'abidsheraniabro-design/quantum-lab';
  const REPO_URL = `https://github.com/${REPO}`;
  const RUN_CACHE_KEY = 'pdl.build.run.v1';
  const APP_VERSION = '1.8.0';
  const APP_VERSION_KEY = 'ql.app.version';
  const IS_SHELL = /QuantumLab\//.test(navigator.userAgent);

  const TOOLS = [
    { id: 'apk', name: 'APK Builder', sub: 'Real Gradle APK/AAB via GitHub Actions', icon: 'cube', phase: 'live' },
    { id: 'preview', name: 'Preview Studio', sub: 'Sandboxed phone/tablet/desktop + console', icon: 'globe', phase: 'live' },
    { id: 'media', name: 'Media Studio', sub: 'Image & video generation (free + BYOK)', icon: 'image', phase: 'live' },
    { id: 'terminal', name: 'Terminal', sub: 'xterm.js · project shell + real WebSocket runner', icon: 'terminal', phase: 'live' },
    { id: 'api', name: 'API Studio', sub: 'REST client, headers, JSON & history', icon: 'cloud', phase: 'live' },
    { id: 'doctor', name: 'Project Doctor', sub: 'Static + AI bug, secret & asset scan', icon: 'shield', phase: 'live' },
    { id: 'database', name: 'Database Studio', sub: 'In-browser SQL engine + Supabase REST', icon: 'database', phase: 'live' },
    { id: 'git', name: 'GitHub Client', sub: 'Clone, branch, diff, push, pull & PRs', icon: 'branch', phase: 'live' },
    { id: 'deploy', name: 'Website Deploy', sub: 'GitHub Pages, Netlify & Vercel deploy', icon: 'rocket', phase: 'live' },
    { id: 'plugins', name: 'Marketplace', sub: 'Plugins, connectors, AI skills & publish', icon: 'layers', phase: 'live' }
  ];

  const TYPE_CODE = {
    web: 'WEB', website: 'SITE', android: 'APK', pwa: 'PWA', api: 'API',
    python: 'PY', game: 'GME', automation: 'AUT', ai: 'AI', database: 'SQL', fullstack: 'APP', other: 'PRJ'
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const icon = (id, cls = '') => `<svg class="ico ${cls}"><use href="#i-${id}"/></svg>`;
  const esc = (value = '') => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const state = {
    view: 'ai',
    mode: 'all',
    filter: '',
    aiProjectId: null,
    installPrompt: null,
    run: null,
    runState: 'loading',
    runCount: null
  };

  // Universal DownloadTracker shared across all download paths
  let downloadTracker = null;

  let projects = window.PDLVault.loadProjects();

  /* ---------------- toast / sheet ---------------- */

  let toastTimer = null;
  function toast(message) {
    const node = $('#toast');
    if (!node) return;
    node.textContent = message;
    node.hidden = false;
    requestAnimationFrame(() => node.classList.add('show'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      node.classList.remove('show');
      setTimeout(() => { node.hidden = true; }, 220);
    }, 2600);
  }
  window.PDLNotify = toast;

  function notifyAppUpdate() {
    let previous = '';
    try { previous = localStorage.getItem(APP_VERSION_KEY) || ''; } catch { /* private mode */ }
    try { localStorage.setItem(APP_VERSION_KEY, APP_VERSION); } catch { /* private mode */ }
    if (!previous || previous === APP_VERSION) return;
    const message = `Quantum Lab updated to v${APP_VERSION}`;
    toast(`${message} · reload complete`);
    try { window.PDLNative?.notifyAppUpdate?.(APP_VERSION, message); } catch { /* browser/PWA */ }
  }

  function watchServiceWorker(registration) {
    const announce = () => {
      if (navigator.serviceWorker.controller) toast('A new Quantum Lab update is ready. Reload the app to use it.');
    };
    if (registration.waiting) announce();
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed') announce();
      });
    });
    registration.update().catch(() => {});
  }

  function openSheet(title, html) {
    $('#sheetTitle').textContent = title;
    $('#sheetBody').innerHTML = html;
    const wrap = $('#sheetWrap');
    wrap.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeSheet() {
    const wrap = $('#sheetWrap');
    if (!wrap || wrap.hidden) return;
    wrap.hidden = true;
    $('#sheetBody').innerHTML = '';
    document.body.style.overflow = '';
  }

  function confirmSheet({ title, message, confirmLabel = 'Confirm', danger = false }, onConfirm) {
    openSheet(title, `
      <p class="lede">${esc(message)}</p>
      <div class="btn-row">
        <button class="btn ghost" data-close-sheet>Cancel</button>
        <button class="btn ${danger ? 'ghost' : 'primary'}" id="confirmBtn" ${danger ? 'style="color:#ff9b9b;border-color:rgba(255,115,115,.3)"' : ''}>${esc(confirmLabel)}</button>
      </div>
    `);
    $('#confirmBtn').addEventListener('click', () => {
      closeSheet();
      onConfirm();
    });
  }

  /* ---------------- Download Progress Sheet ---------------- */

  async function showDownloadProgressSheet() {
    openSheet('Download Quantum Lab', `
      <p class="lede" id="downloadSize">Checking size…</p>
      <div class="progress-container" style="margin: 12px 0;">
        <div class="progress-bar" id="progressBar" style="width:0%"></div>
      </div>
      <div class="progress-detail" id="progressDetail">Size: calculating…</div>
      <div class="progress-speed" id="progressSpeed">—</div>
      <div class="progress-eta" id="progressETA">—</div>
      <button class="btn ghost" data-close-sheet>Cancel</button>
    `);

    const sizeEl = $('#downloadSize');
    const progressBar = $('#progressBar'); // unused but kept for potential future use
    const progressDetail = $('#progressDetail');
    const progressSpeed = $('#progressSpeed');
    const progressETA = $('#progressETA');
    const cancelBtn = $('[data-close-sheet]');

    if (!downloadTracker) {
      if (sizeEl) sizeEl.textContent = 'Download tracker not available';
      return;
    }

    if (typeof downloadTracker.reset === 'function') downloadTracker.reset();

    // For the APK self-update, check the latest release's APK URL via HEAD
    // We'll fetch the releases API first to get the APK download URL,
    // then check its Content-Length.
    const REPO = 'abidsheraniabro-design/quantum-lab';
    const RELEASES_API = `https://api.github.com/repos/${REPO}/releases?per_page=10`;

    try {
      const res = await fetch(RELEASES_API, {
        headers: { Accept: 'application/vnd.github+json' }
      });
      if (!res.ok) throw new Error(`GitHub API ${res.status}`);
      const releases = await res.json();
      // Pick the latest release (already done by updater.pickLatestRelease logic)
      const topRelease = releases[0];
      if (!topRelease) throw new Error('No releases found');

      const apkUrl = topRelease.assets.find((a) => /release\.apk$/i.test(a.name))?.browser_download_url;
      if (apkUrl) {
        // Check size via HEAD on the APK download URL
        await downloadTracker.checkSize(apkUrl);
        // After checkSize, update UI
        const st = downloadTracker.state;
        if (st === 'ready') {
          if (sizeEl) sizeEl.textContent = downloadTracker.totalBytes
            ? `Download size: ${formatBytes(downloadTracker.totalBytes)}`
            : 'Size: unknown';
          if (progressDetail) progressDetail.textContent = downloadTracker.totalBytes
            ? `Download size: ${formatBytes(downloadTracker.totalBytes)}`
            : 'Size: calculating…';
          if (progressBar) progressBar.style.width = '0%';
          if (progressSpeed) progressSpeed.textContent = '—';
          if (progressETA) progressETA.textContent = '—';
        }
      } else {
        if (sizeEl) sizeEl.textContent = 'No APK found in latest release';
      }
    } catch (err) {
      if (sizeEl) sizeEl.textContent = `Size check failed: ${err?.message || 'unknown'}`;
      if (progressDetail) progressDetail.textContent = `Size check failed`;
    }

    // Cancel button
    if (cancelBtn) {
      cancelBtn.addEventListener('click', () => {
        downloadTracker.cancel();
        closeSheet();
      });
    }
  }

  window.PDLShell = { openSheet, closeSheet, confirmSheet };

  /* ---------------- navigation ---------------- */

  function setView(name, { scroll = true } = {}) {
    if (!['home', 'projects', 'ai', 'tools', 'terminal', 'profile'].includes(name)) name = 'home';
    state.view = name;
    $$('.view').forEach((view) => view.classList.toggle('is-active', view.dataset.view === name));
    $$('.tab').forEach((tab) => tab.classList.toggle('is-active', tab.dataset.nav === name));
    if (scroll) {
      const main = $('#main');
      if (main) {
        if (typeof main.scrollTo === 'function') main.scrollTo({ top: 0, behavior: 'smooth' });
        else main.scrollTop = 0;
      }
    }
    if (location.hash !== `#${name}`) {
      try { history.replaceState(null, '', `#${name}`); } catch { /* ignore */ }
    }
    if (name === 'ai') renderAiLab();
    if (name === 'terminal') window.PDLTerminal?.open();
    if (name === 'profile') renderProfile();
    const refBtn = $('#refreshBtn');
    if (refBtn) refBtn.hidden = (name !== 'home');
    window.PDLChat?.syncChatModeClass?.();
  }

  /* ---------------- build status ---------------- */

  function timeAgo(iso) {
    if (!iso) return 'just now';
    const diff = Date.now() - new Date(iso).getTime();
    if (diff < 45000) return 'just now';
    const mins = Math.round(diff / 60000);
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.round(hours / 24)}d ago`;
  }

  function renderBuild() {
    const status = $('#pipelineStatus');
    const meta = $('#pipelineMeta');
    const runLink = $('#pipelineRunLink');
    const statBuilds = $('#statBuilds');
    if (!status || !meta) return;

    status.className = 'status';
    let label = 'checking';
    const run = state.run;

    if (state.runState === 'loading') {
      label = 'checking';
    } else if (state.runState === 'none') {
      label = 'ready';
      status.classList.add('ok');
      meta.innerHTML = 'No builds yet. Push to <strong>main</strong> or open Actions and run the APK workflow.';
    } else if (state.runState === 'error') {
      label = 'offline';
      meta.textContent = 'GitHub API unreachable right now. Open Actions to check the pipeline directly.';
    } else if (run) {
      const inProgress = run.status === 'in_progress' || run.status === 'queued' || run.status === 'waiting';
      if (inProgress) {
        label = run.status === 'queued' ? 'queued' : 'building';
        status.classList.add('busy');
      } else if (run.conclusion === 'success') {
        label = 'passing';
        status.classList.add('ok');
      } else if (run.conclusion === 'failure' || run.conclusion === 'timed_out') {
        label = 'failed';
        status.classList.add('bad');
      } else {
        label = run.conclusion || 'idle';
      }
      const detail = inProgress
        ? `Build #${run.run_number} is ${label} on ${run.head_branch || 'main'}…`
        : `Build #${run.run_number} ${label} · ${timeAgo(run.updated_at)}`;
      meta.innerHTML = `${esc(detail)}<br>Workflow: ${esc(run.name || 'Android APK')}`;
      if (run.html_url && runLink) runLink.href = run.html_url;
    }

    status.innerHTML = `<span class="dot"></span><span>${escapeBadge(label)}</span>`;
    if (statBuilds) statBuilds.textContent = state.runCount == null ? '—' : String(state.runCount);
  }

  function escapeBadge(s) {
    return esc(s);
  }

  async function fetchBuild(force = false) {
    if (!force) {
      const cached = sessionStorage.getItem(RUN_CACHE_KEY);
      if (cached) {
        try {
          const parsed = JSON.parse(cached);
          if (parsed && Date.now() - parsed.at < 45000) {
            state.run = parsed.run;
            state.runCount = parsed.count;
            state.runState = parsed.run ? 'ok' : 'none';
            renderBuild();
            return;
          }
        } catch { /* ignore */ }
      }
    }
    state.runState = 'loading';
    renderBuild();
    notifyAppUpdate();
    try {
      const res = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/android.yml/runs?per_page=1`, {
        headers: { Accept: 'application/vnd.github+json' }
      });
      if (res.status === 404) {
        state.run = null; state.runCount = 0; state.runState = 'none';
      } else if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      } else {
        const data = await res.json();
        state.run = (data.workflow_runs && data.workflow_runs[0]) || null;
        state.runCount = typeof data.total_count === 'number' ? data.total_count : null;
        state.runState = state.run ? 'ok' : 'none';
      }
      try {
        sessionStorage.setItem(RUN_CACHE_KEY, JSON.stringify({ at: Date.now(), run: state.run, count: state.runCount }));
      } catch { /* ignore */ }
    } catch {
      state.runState = 'error';
    }
    renderBuild();
  }

  /* ---------------- projects ---------------- */

  function projectRow(project) {
    const code = TYPE_CODE[project.type] || 'PRJ';
    const ghTag = project.github ? ` · ${project.github.owner}/${project.github.repo}` : '';
    return `
      <button class="project" data-project="${esc(project.id)}">
        <span class="project-icon">${code}</span>
        <span class="project-main">
          <span class="project-name">${esc(project.name)}</span>
          <span class="project-meta">${escapeBadge(project.type)}${esc(ghTag)} · ${timeAgo(project.updatedAt)}</span>
        </span>
        ${icon('chevron', 'project-chev')}
      </button>`;
  }

  function emptyState({ iconId = 'folder', title, body, action = null, actionLabel = '' }) {
    return `
      <div class="empty">
        <div class="empty-icon">${icon(iconId)}</div>
        <h3>${esc(title)}</h3>
        <p>${esc(body)}</p>
        ${action ? `<button class="btn primary sm" data-action="${esc(action)}">${icon('plus')} ${esc(actionLabel)}</button>` : ''}
      </div>`;
  }

  function renderProjects() {
    projects = window.PDLVault.loadProjects();
    const recent = [...projects].sort((a, b) => b.updatedAt - a.updatedAt);
    const recentList = $('#recentList');
    if (recentList) {
      recentList.innerHTML = recent.length
        ? recent.slice(0, 3).map(projectRow).join('')
        : emptyState({
            title: 'No projects yet',
            body: 'Create a project from a template, AI prompt, ZIP, or GitHub repo.',
            action: 'new-project',
            actionLabel: 'New project'
          });
    }

    const filtered = recent.filter((p) => p.name.toLowerCase().includes(state.filter.toLowerCase()));
    const projList = $('#projectList');
    if (projList) {
      projList.innerHTML = filtered.length
        ? filtered.map(projectRow).join('')
        : emptyState({
            title: state.filter ? 'Nothing matches' : 'Start your first project',
            body: state.filter ? 'Try a different name.' : 'Projects store files in IndexedDB and sync to GitHub.',
            action: state.filter ? null : 'new-project',
            actionLabel: 'New project'
          });
    }

    const statProj = $('#statProjects');
    if (statProj) statProj.textContent = String(projects.length);

    if (!state.aiProjectId || !projects.some((p) => p.id === state.aiProjectId)) {
      const last = window.PDLVault.loadSettings().lastProject;
      state.aiProjectId = (last && projects.some((p) => p.id === last)) ? last : (projects[0]?.id || null);
    }
  }

  /* ---------------- tools ---------------- */

  function renderTools() {
    $('#toolGrid').innerHTML = TOOLS.map((tool) => `
      <button class="tool ready" data-tool="${tool.id}">
        <span class="tool-phase">${esc(tool.phase)}</span>
        <span class="tool-icon">${icon(tool.icon)}</span>
        <span class="tool-name">${esc(tool.name)}</span>
        <span class="tool-sub">${esc(tool.sub)}</span>
      </button>`).join('');
  }

  /* ---------------- AI Lab ---------------- */

  async function renderAiLab() {
    const sel = $('#aiProjectSelect');
    if (sel) {
      if (!projects.length) {
        sel.innerHTML = '<option value="">No projects — create one first</option>';
      } else {
        sel.innerHTML = projects.map((p) => `<option value="${esc(p.id)}" ${p.id === state.aiProjectId ? 'selected' : ''}>${esc(p.name)} (${esc(p.type)})</option>`).join('');
      }
    }

    const connected = await window.PDLProviders.getConnectedProviders();
    const badge = $('#aiConnBadge');
    if (badge) badge.textContent = `${connected.length} connected`;
    const statProv = $('#statProviders');
    if (statProv) statProv.textContent = String(connected.length);

    const routing = window.PDLProviders.loadAgentRouting();
    const statuses = window.PDLAgents.runtime.agentStatuses;

    $('#agentList').innerHTML = window.PDLAgents.AGENTS.map((agent) => {
      const assign = routing[agent.id] || {};
      const pState = window.PDLProviders.getProviderState(assign.provider);
      const isThinking = statuses[agent.id] === 'thinking';
      const isReady = pState && pState.connected;
      const dotClass = isThinking ? 'thinking' : isReady ? 'ready' : 'setup';
      return `
        <button class="agent" data-agent="${agent.id}">
          <span class="agent-top">
            <span class="agent-icon">${icon(agent.icon)}</span>
            <span class="agent-dot ${dotClass}"></span>
          </span>
          <span class="agent-name">${esc(agent.name)}</span>
          <span class="agent-model">${esc(pState ? pState.name : assign.provider)} · ${esc(assign.model || '')}</span>
          <span class="agent-role">${esc(isThinking ? 'Working on project…' : agent.role)}</span>
        </button>`;
    }).join('');

    const autoBar = $('#autoBar');
    if (autoBar) autoBar.hidden = state.mode !== 'autonomous';
    const autoChk = $('#aiAutoApplyToggle');
    if (autoChk) autoChk.checked = !!window.PDLAgents.runtime.autoApply;

    await renderChatThread();
    window.PDLChat?.render();
  }

  async function renderChatThread() {
    const log = $('#chatLog');
    if (!log) return;
    const pid = state.aiProjectId;
    if (!pid) {
      log.innerHTML = `
        <div class="msg system">
          <span class="msg-author">System</span>
          <p>Create or select a project so the four AI agents share its files, diffs, and history.</p>
        </div>`;
      return;
    }

    const thread = window.PDLAgents.loadThread(pid);
    if (!thread.length) {
      log.innerHTML = `
        <div class="msg system">
          <span class="msg-author">Shared Project Memory</span>
          <p>All four agents (Architect, Developer, Debugger, Tester) can read this project's files. Connect at least one free or BYOK provider in Profile, then send a prompt.</p>
        </div>`;
      return;
    }

    const files = await window.PDLVault.listProjectFiles(pid);
    const byPath = new Map(files.filter((f) => !f.isDir).map((f) => [f.path, f]));

    log.innerHTML = thread.map((m) => {
      if (m.role === 'user') {
        return `<div class="msg user"><span class="msg-author">You</span><div>${esc(m.text)}</div></div>`;
      }
      const cleanBody = esc(m.text.replace(/```file:[^\n`]+\n[\s\S]*?```/g, '').trim());
      const proposalsHtml = (m.proposals || []).map((prop) => {
        const cur = byPath.get(prop.path);
        const before = cur && cur.encoding === 'utf8' ? cur.content : '';
        const statusLabel = prop.status === 'applied' ? 'APPLIED' : prop.status === 'rejected' ? 'REJECTED' : (cur ? 'MODIFIED' : 'NEW FILE');
        return `
          <div class="diff-card">
            <div class="diff-head">
              <span>${esc(prop.path)}</span>
              <span>${statusLabel}</span>
            </div>
            ${window.PDLVault.renderDiffHtml(before, prop.content, { maxLines: 70 })}
            ${prop.status === 'pending' ? `
              <div class="btn-row" style="padding:8px">
                <button class="btn primary sm" data-prop-apply="${esc(m.id)}::${esc(prop.id)}">Approve &amp; Apply</button>
                <button class="btn ghost sm" data-prop-reject="${esc(m.id)}::${esc(prop.id)}">Reject</button>
              </div>` : ''}
          </div>`;
      }).join('');

      const toolsHtml = (m.toolEvents || []).map((ev) => `
        <div class="ai-tool" data-tool-status="${esc(ev.status || 'done')}">
          <div class="ai-tool-head">
            <span class="ai-tool-name">${esc(ev.name || 'tool')}</span>
            <span class="ai-tool-status">${esc(ev.error || (ev.approval ? `${ev.status || ''} · ${ev.approval}` : (ev.status || 'done')))}</span>
          </div>
          ${ev.resultSummary ? `<div class="ai-tool-result">${esc(String(ev.resultSummary).slice(0, 200))}</div>` : ''}
        </div>`).join('');
      const toolsHtmlWrapped = toolsHtml ? `<div class="ai-tools">${toolsHtml}</div>` : '';

      return `
        <div class="msg agent">
          <span class="msg-author">${esc(m.author)} · ${esc(m.provider || '')}/${esc(m.model || '')}</span>
          ${toolsHtmlWrapped}
          ${cleanBody ? `<div style="white-space:pre-wrap">${cleanBody}</div>` : ''}
          ${proposalsHtml}
        </div>`;
    }).join('');
    log.scrollTop = log.scrollHeight;
  }

  function openAgentAssignSheet(agentId) {
    const agent = window.PDLAgents.AGENTS.find((a) => a.id === agentId);
    if (!agent) return;
    const routing = window.PDLProviders.loadAgentRouting();
    const cur = routing[agentId] || { provider: 'gemini', model: 'gemini-3.6-flash' };

    const provOpts = window.PDLProviders.PROVIDERS.map((p) => {
      const st = window.PDLProviders.getProviderState(p.id);
      return `<option value="${esc(p.id)}" ${p.id === cur.provider ? 'selected' : ''}>${esc(p.name)} (${st.connected ? 'connected' : p.tierLabel})</option>`;
    }).join('');

    openSheet(agent.name, `
      <p class="lede">${esc(agent.role)}.</p>
      <div class="field"><label for="agProv">Assigned Provider</label><select id="agProv">${provOpts}</select></div>
      <div class="field"><label for="agModel">Model ID</label><input id="agModel" value="${esc(cur.model)}" /></div>
      <div class="btn-row">
        <button class="btn ghost" id="agCfgProv">Configure Provider Key</button>
        <button class="btn primary" id="agSave">Save Routing</button>
      </div>
    `);

    $('#agProv').addEventListener('change', () => {
      const p = window.PDLProviders.getProviderState($('#agProv').value);
      if (p) $('#agModel').value = p.customModel || p.models[0]?.id || '';
    });
    $('#agCfgProv').addEventListener('click', () => {
      const pid = $('#agProv').value;
      closeSheet();
      window.PDLStudios.openProviderSheet(pid);
    });
    $('#agSave').addEventListener('click', () => {
      routing[agentId] = { provider: $('#agProv').value, model: $('#agModel').value.trim() };
      window.PDLProviders.saveAgentRouting(routing);
      closeSheet();
      renderAiLab();
      toast(`${agent.short} routing updated`);
    });
  }

  /* ---------------- Profile ---------------- */

  async function renderProfile() {
    const connected = await window.PDLProviders.getConnectedProviders();
    const countBadge = $('#providerCountBadge');
    if (countBadge) countBadge.textContent = `${connected.length} connected`;
    const statProv = $('#statProviders');
    if (statProv) statProv.textContent = String(connected.length);

    $('#providerRows').innerHTML = window.PDLProviders.PROVIDERS.map((p) => {
      const st = window.PDLProviders.getProviderState(p.id);
      const pillClass = st.connected ? 'free' : p.tier === 'paid' ? 'paid' : 'free';
      const pillText = st.connected ? 'connected' : p.tierLabel;
      return `
        <button class="row" data-provider="${esc(p.id)}">
          <span class="row-icon">${icon('key')}</span>
          <span class="row-text">
            <strong>${esc(p.name)}</strong>
            <small>${esc(st.customModel || p.models[0]?.id || '')} · ${esc(p.tierLabel)}</small>
          </span>
          <span class="provider-status ${pillClass}">${esc(pillText)}</span>
        </button>`;
    }).join('');

    const ghUser = window.PDLGitHub.getCachedUser();
    const gmail = window.PDLGmail?.getAccount?.() || { connected: false };
    const ghLine = $('#githubLine');
    const gmailTitle = $('#gmailTitle');
    const gmailLine = $('#gmailLine');
    const pName = $('#profileName');
    const pSub = $('#profileSub');
    const pAv = $('#profileAvatar');
    if (gmailTitle) gmailTitle.textContent = gmail.connected ? (gmail.name || 'Gmail Connected') : 'Gmail Account';
    if (gmailLine) gmailLine.textContent = gmail.connected ? `${gmail.email} · tap to manage` : 'Not connected · 1-tap connect';

    if (ghUser) {
      if (ghLine) ghLine.textContent = `Connected as @${ghUser.login}`;
      if (pName) pName.textContent = ghUser.name || ghUser.login;
      if (pSub) pSub.textContent = `@${ghUser.login}${gmail.connected ? ` · ${gmail.email}` : ' · GitHub synced'}`;
      if (pAv) pAv.textContent = (ghUser.login || 'GH').slice(0, 2).toUpperCase();
    } else if (gmail.connected) {
      if (ghLine) ghLine.textContent = 'Not connected · tap to sign in with token';
      if (pName) pName.textContent = gmail.name || 'Google User';
      if (pSub) pSub.textContent = `${gmail.email} · Gmail connected`;
      if (pAv) pAv.textContent = (gmail.name || gmail.email || 'QL').slice(0, 2).toUpperCase();
    } else {
      if (ghLine) ghLine.textContent = 'Not connected · tap to sign in with token';
      if (pName) pName.textContent = 'Local developer';
      if (pSub) pSub.textContent = 'Offline vault · connect Gmail or GitHub';
      if (pAv) pAv.textContent = 'QL';
    }

    const vLabel = $('#vaultLabel');
    if (vLabel) vLabel.textContent = window.PDLVault.vaultBackendLabel();

    const themeLine = $('#themeLine');
    if (themeLine) {
      const p = window.PDLSettings?.prefs?.();
      const mode = p?.theme?.mode || (window.PDLVault.getTheme() === 'light' ? 'light' : 'dark');
      const palette = p?.theme?.palette ? p.theme.palette.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'Quantum';
      themeLine.textContent = `${mode[0].toUpperCase() + mode.slice(1)} · ${palette} · all settings`;
    }
  }

  /* ---------------- storage / install / clear ---------------- */

  function openStorageSheet() {
    openSheet('Device Storage', `
      <p class="lede">Projects, file history, and encrypted secrets live locally on this device.</p>
      <div class="kv"><span>Projects</span><span>${projects.length}</span></div>
      <div class="kv"><span>Vault Backend</span><span>${esc(window.PDLVault.vaultBackendLabel())}</span></div>
      <div class="kv"><span>Local data</span><span id="sheetStorage">measuring…</span></div>
      <div class="kv"><span>Quota</span><span id="sheetQuota">measuring…</span></div>
    `);
    navigator.storage?.estimate?.().then(({ usage = 0, quota = 0 }) => {
      if ($('#sheetStorage')) $('#sheetStorage').textContent = formatBytes(usage);
      if ($('#sheetQuota')) $('#sheetQuota').textContent = quota ? formatBytes(quota) : 'unavailable';
    }).catch(() => {});
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
    const mb = bytes / (1024 * 1024);
    if (mb < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    if (mb < 1024) return `${mb.toFixed(1)} MB`;
    return `${(mb / 1024).toFixed(2)} GB`;
  }

  async function updateStorageLine() {
    try {
      const { usage = 0, quota = 0 } = await navigator.storage.estimate();
      const pct = quota ? Math.min(100, (usage / quota) * 100) : 0;
      $('#storageLine').textContent = `${formatBytes(usage)} used${quota ? ` of ${formatBytes(quota)}` : ''} · ${pct.toFixed(1)}%`;
    } catch {
      $('#storageLine').textContent = 'unavailable on this device';
    }
  }

  function updateInstallLine() {
    const line = $('#installLine');
    if (!line) return;
    const standalone = IS_SHELL || window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    if (standalone) line.textContent = 'Installed as Android app';
    else if (state.installPrompt) line.textContent = 'Add Quantum Lab to home screen';
    else line.textContent = 'Open in Chrome/Edge or download the APK';
  }

  function openLastWorkspace() {
    const last = window.PDLVault.loadSettings().lastProject;
    if (last && projects.some((p) => p.id === last)) {
      window.PDLWorkspace?.open(last);
      return;
    }
    if (projects[0]) {
      window.PDLWorkspace?.open(projects[0].id);
      return;
    }
    toast('Create a project first');
  }

  async function clearLocalData() {
    await window.PDLVault.clearSecrets();
    window.PDLVault.clearAuditLog();
    try { localStorage.clear(); sessionStorage.clear(); } catch { /* ignore */ }
    try { indexedDB.deleteDatabase('pdl-fs-v1'); } catch { /* ignore */ }
    try { indexedDB.deleteDatabase('pdl-history-v1'); } catch { /* ignore */ }
    try { indexedDB.deleteDatabase('pdl-vault-v1'); } catch { /* ignore */ }
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch { /* ignore */ }
    toast('All local data & vault cleared');
    setTimeout(() => location.reload(), 650);
  }

  /* ---------------- actions & events ---------------- */

  function handleAction(action) {
    switch (action) {
      case 'new-project': window.PDLStudios.openProjectWizard(); break;
      case 'build-apk': window.PDLStudios.openApkStudio(state.aiProjectId); break;
      case 'preview': openLastWorkspace(); break;
      case 'harnesses': window.QLHarnesses?.openHarnessesSheet?.(); break;
      case 'gmail-connect': window.PDLGmail?.openSheet?.(); break;
      case 'github-studio': window.PDLStudios.openGitHubStudio(state.aiProjectId); break;
      case 'security': window.PDLStudios.openSecurityAuditSheet(); break;
      case 'plans': window.PDLStudios.openPlansSheet(); break;
      case 'storage': openStorageSheet(); break;
      case 'settings': window.PDLSettings?.open?.(); break;
      case 'toggle-theme': {
        const next = window.PDLVault.getTheme() === 'light' ? 'dark' : 'light';
        window.PDLVault.setTheme(next);
        renderProfile();
        toast(`Switched to ${next} theme`);
        break;
      }
      case 'repo': {
        const a = document.createElement('a');
        a.href = REPO_URL; a.target = '_blank'; a.rel = 'noopener';
        document.body.appendChild(a); a.click(); a.remove();
        break;
      }
      case 'install':
        // Show download progress sheet for APK self-update / CLI installer
        showDownloadProgressSheet();
        break;
      case 'clear':
        confirmSheet({
          title: 'Clear all local data?',
          message: 'All projects, file history, encrypted API keys, and settings on this device will be permanently erased.',
          confirmLabel: 'Clear everything',
          danger: true
        }, clearLocalData);
        break;
      default: break;
    }
  }

  document.addEventListener('click', async (event) => {
    const close = event.target.closest('[data-close-sheet]');
    if (close) { closeSheet(); return; }

    const nav = event.target.closest('[data-nav]');
    if (nav) { setView(nav.dataset.nav); return; }

    const action = event.target.closest('[data-action]');
    if (action) { handleAction(action.dataset.action); return; }

    const project = event.target.closest('[data-project]');
    if (project) { window.PDLWorkspace?.open(project.dataset.project); return; }

    const tool = event.target.closest('[data-tool]');
    if (tool) {
      const id = tool.dataset.tool;
      if (id === 'apk') window.PDLStudios.openApkStudio(state.aiProjectId);
      else if (id === 'preview') openLastWorkspace();
      else if (id === 'media') window.PDLStudios.openMediaStudio();
      else if (id === 'terminal') setView('terminal');
      else if (id === 'api') window.PDLStudios.openApiStudio();
      else if (id === 'doctor') window.PDLStudios.openDoctorStudio(state.aiProjectId);
      else if (id === 'database') window.PDLStudios.openDatabaseStudio();
      else if (id === 'git') window.PDLStudios.openGitHubStudio(state.aiProjectId);
      else if (id === 'deploy') window.PDLStudios.openDeployStudio(state.aiProjectId);
      else if (id === 'plugins') window.PDLStudios.openMarketplaceStudio('plugins');
      return;
    }

    const agent = event.target.closest('[data-agent]');
    if (agent) { openAgentAssignSheet(agent.dataset.agent); return; }

    const provider = event.target.closest('[data-provider]');
    if (provider) { window.PDLStudios.openProviderSheet(provider.dataset.provider); return; }

    const tagBtn = event.target.closest('[data-tag]');
    if (tagBtn) {
      const inp = $('#chatInput');
      if (inp) { inp.value = tagBtn.dataset.tag + inp.value; inp.focus(); }
      return;
    }

    const applyBtn = event.target.closest('[data-prop-apply]');
    if (applyBtn) {
      const [msgId, propId] = applyBtn.dataset.propApply.split('::');
      await window.PDLAgents.applyProposal(state.aiProjectId, msgId, propId);
      toast('Changes applied to project');
      renderChatThread();
      return;
    }

    const rejBtn = event.target.closest('[data-prop-reject]');
    if (rejBtn) {
      const [msgId, propId] = rejBtn.dataset.propReject.split('::');
      window.PDLAgents.rejectProposal(state.aiProjectId, msgId, propId);
      renderChatThread();
    }
  });

  $('#themeBtn')?.addEventListener('click', () => window.PDLSettings?.open?.());

  $('#refreshBtn')?.addEventListener('click', async () => {
    const btn = $('#refreshBtn');
    btn.classList.add('spin');
    await fetchBuild(true);
    setTimeout(() => btn.classList.remove('spin'), 700);
    toast(state.runState === 'error' ? 'GitHub unreachable right now' : 'Build status refreshed');
  });

  $('#modeChips')?.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-mode]');
    if (!chip) return;
    state.mode = chip.dataset.mode;
    window.PDLVault.saveSettings({ mode: state.mode });
    $$('#modeChips .chip').forEach((c) => c.classList.toggle('is-active', c === chip));
    renderAiLab();
  });

  $('#aiProjectSelect')?.addEventListener('change', (e) => {
    state.aiProjectId = e.target.value || null;
    window.PDLVault.saveSettings({ lastProject: state.aiProjectId });
    window.PDLChat?.setProject(state.aiProjectId);
    renderChatThread();
  });

  $('#aiAutoApplyToggle')?.addEventListener('change', (e) => {
    window.PDLAgents.runtime.autoApply = !!e.target.checked;
  });

  $('#aiClearChatBtn')?.addEventListener('click', () => {
    if (!state.aiProjectId) return;
    window.PDLAgents.clearThread(state.aiProjectId);
    renderChatThread();
    toast('Conversation cleared');
  });

  async function sendChatMessage() {
    const inp = $('#chatInput');
    const btn = $('#chatSend');
    const text = inp.value.trim();
    if (!text) return;
    if (!state.aiProjectId) { toast('Create a project first'); return; }
    inp.value = '';
    btn.disabled = true;
    try {
      await window.PDLAgents.runTurn({ projectId: state.aiProjectId, mode: state.mode, userText: text });
    } catch (err) {
      toast(err.message || 'Agent call failed');
    } finally {
      btn.disabled = false;
      renderAiLab();
    }
  }

  $('#chatSend')?.addEventListener('click', sendChatMessage);
  $('#chatInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); sendChatMessage(); }
  });

  $('#projectSearch')?.addEventListener('input', (event) => {
    state.filter = event.target.value.trim();
    renderProjects();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const sheet = $('#sheetWrap');
    if (sheet && !sheet.hidden) { closeSheet(); return; }
    window.PDLSettings?.close?.();
  });

  window.addEventListener('hashchange', () => {
    setView(location.hash.replace('#', ''), { scroll: false });
  });

  window.addEventListener('pdl:refresh-projects', renderProjects);
  window.addEventListener('pdl:refresh-ai', () => {
    renderAiLab();
    window.PDLTerminal?.setProject(state.aiProjectId);
  });
  window.addEventListener('pdl:refresh-profile', renderProfile);
  window.addEventListener('pdl:navigate', (e) => {
    if (e.detail?.projectId) state.aiProjectId = e.detail.projectId;
    if (e.detail?.view) setView(e.detail.view);
  });
  window.addEventListener('pdl:open-tool', (e) => {
    const pid = e.detail?.projectId || state.aiProjectId;
    if (e.detail?.tool === 'doctor') window.PDLStudios.openDoctorStudio(pid);
    else if (e.detail?.tool === 'terminal') setView('terminal');
  });

  window.PDLAgents.onUpdate(() => {
    if (state.view === 'ai') renderAiLab();
  });

  // Listen for download progress events from the updater / native bridge
  window.addEventListener('ql:download-progress', (event) => {
    const d = event.detail || {};
    const tracker = window.__downloadTrackerInstance;
    if (!tracker) return;

    const percent = Number(d.percent) || 0;
    const received = d.received != null ? d.received : null;
    const total = d.total != null ? d.total : tracker.totalBytes;
    const speed = d.speed != null ? d.speed : null;
    const eta = d.eta != null ? d.eta : null;

    // Update the DownloadTracker state
    if (total !== null && received !== null) {
      tracker.updateProgress(received);
    } else if (total === null && speed !== null) {
      // Indeterminate: just update speed and elapsed
      tracker.smoothedSpeed = speed;
    }

    // Update machine state percent (for updater UI)
    const st = tracker.state;
    if (st === 'downloading') {
      // Find the updater machine and update its percent
      // This is a best-effort update; the machine state is managed separately
      try {
        const updaterPercent = Number(d.percent) || 0;
        // No direct way to update the machine from here without a ref
      } catch { /* ignore */ }
    }

    // Update the download progress sheet UI if visible
    const sizeEl = $('#downloadSize');
    const progressDetail = $('#progressDetail');
    const progressBar = $('#progressBar');
    const progressSpeed = $('#progressSpeed');
    const progressETA = $('#progressETA');

    if (percent >= 0 && percent <= 100 && progressDetail) {
      if (tracker.totalBytes !== null) {
        const pct = Math.min(100, (received / tracker.totalBytes) * 100 || 0);
        progressDetail.textContent = `${formatBytes(received)} of ${formatBytes(tracker.totalBytes)} (${pct.toFixed(1)}%)`;
      } else {
        progressDetail.textContent = `${formatBytes(received)} downloaded (size unknown)`;
      }
    }

    if (progressBar) {
      const pct = total !== null ? Math.min(100, (received / total) * 100 || 0) : null;
      progressBar.style.width = (pct || 0) + '%';
    }

    if (progressSpeed) {
      progressSpeed.textContent = speed !== null ? `${formatSpeed(speed) || '—'}` : '—';
    }

    if (progressETA && eta !== null) {
      progressETA.textContent = formatETA(eta);
    }
  });

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    state.installPrompt = event;
    updateInstallLine();
  });

  window.addEventListener('appinstalled', () => {
    state.installPrompt = null;
    updateInstallLine();
    toast('Installed');
  });

  /* ---------------- visual viewport / keyboard inset ---------------- */

  let keyboardInset = -1;
  let baselineHeight = 0;
  let lastViewportHeight = 0;
  let lastViewportWidth = 0;
  let inputFocused = false;
  let keyboardDismissed = false;
  let blurTimer = 0;
  let viewportRaf = 0;

  function isKeyboardInput(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.readOnly || el.disabled) return false;
    const tag = String(el.tagName || '').toUpperCase();
    if (tag === 'TEXTAREA') return true;
    if (tag === 'INPUT') {
      const type = String(el.type || 'text').toLowerCase();
      return !['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'].includes(type);
    }
    return !!el.isContentEditable;
  }

  function applyViewportInset() {
    viewportRaf = 0;
    const vv = window.visualViewport;
    let inset = 0;
    if (vv && typeof vv.height === 'number' && typeof window.innerHeight === 'number' && (!vv.scale || Math.abs(vv.scale - 1) < 0.01)) {
      const occlusion = window.innerHeight - (vv.height + (vv.offsetTop || 0));
      if (occlusion > 1) inset = Math.round(occlusion);
    }
    const width = typeof window.innerWidth === 'number' ? window.innerWidth : 0;
    const currentHeight = Math.round(
      (vv && typeof vv.height === 'number' ? vv.height : 0) || (typeof window.innerHeight === 'number' ? window.innerHeight : 0)
    );
    if (lastViewportWidth && Math.abs(width - lastViewportWidth) > 40) {
      baselineHeight = currentHeight;
      keyboardDismissed = false;
    }
    lastViewportWidth = width;
    if (currentHeight > baselineHeight && !inputFocused) {
      baselineHeight = currentHeight;
    } else if (!baselineHeight && currentHeight > 0) {
      baselineHeight = currentHeight;
    }
    if (lastViewportHeight > 0 && currentHeight - lastViewportHeight > 100) {
      keyboardDismissed = true;
    }
    lastViewportHeight = currentHeight;

    const shrink = baselineHeight > 0 && currentHeight > 0 ? Math.max(0, baselineHeight - currentHeight) : 0;
    const keyboardOpen = inset > 0 || shrink > 110 || (inputFocused && !keyboardDismissed);

    if (inset !== keyboardInset) {
      keyboardInset = inset;
      document.documentElement.style.setProperty('--keyboard-inset', `${inset}px`);
    }
    document.body.classList.toggle('keyboard-open', inset > 0);
    if (keyboardOpen) {
      document.body.classList.add('keyboard-open');
    }
    window.PDLChat?.anchorViewport?.();
  }

  function syncViewportInset() {
    if (viewportRaf) return;
    if (typeof requestAnimationFrame === 'function') {
      let ran = false;
      viewportRaf = requestAnimationFrame(() => {
        ran = true;
        applyViewportInset();
      });
      if (ran) viewportRaf = 0;
    } else {
      applyViewportInset();
    }
  }

  function installViewportInsetSync() {
    applyViewportInset();
    window.addEventListener('resize', syncViewportInset, { passive: true });
    window.addEventListener('orientationchange', () => setTimeout(syncViewportInset, 220));
    if (window.visualViewport && typeof window.visualViewport.addEventListener === 'function') {
      window.visualViewport.addEventListener('resize', syncViewportInset, { passive: true });
      window.visualViewport.addEventListener('scroll', syncViewportInset, { passive: true });
    }
    document.addEventListener('focusin', (event) => {
      if (!isKeyboardInput(event.target)) return;
      clearTimeout(blurTimer);
      inputFocused = true;
      keyboardDismissed = false;
      applyViewportInset();
    });
    document.addEventListener('pointerdown', (event) => {
      if (isKeyboardInput(event.target)) {
        keyboardDismissed = false;
      }
    }, { passive: true });
    document.addEventListener('focusout', () => {
      clearTimeout(blurTimer);
      blurTimer = setTimeout(() => {
        inputFocused = isKeyboardInput(document.activeElement);
        if (!inputFocused) keyboardDismissed = false;
        applyViewportInset();
      }, 90);
    });
  }

  window.PDLShell.syncViewportInset = applyViewportInset;

  function boot() {
    const settings = window.PDLVault.loadSettings();
    state.mode = settings.mode || 'all';
    $$('#modeChips .chip').forEach((chip) => chip.classList.toggle('is-active', chip.dataset.mode === state.mode));

    renderProjects();
    renderTools();
    window.PDLChat?.mount();
    window.PDLTerminal?.mount();
    window.QLAccounts?.mount?.();
    renderAiLab();
    renderProfile();
    updateInstallLine();
    updateStorageLine();
    renderBuild();

    const initial = location.hash.replace('#', '') || 'ai';
    setView(initial, { scroll: false });
    installViewportInsetSync();

    // Initialize shared DownloadTracker
    downloadTracker = new DownloadTracker({
      onProgress: (progress) => {
        // UI updates handled per-download-path; tracker just emits events
        // Could be wired to a shared progress panel
      },
      onStateChange: (state, patch) => {
        // State change logging
        // console.log(`DownloadTracker state: ${state}`, patch);
      },
      onError: (err) => {
        toast(`Download error: ${err?.message || 'unknown'}`);
      }
    });
    window.__downloadTrackerInstance = downloadTracker;
    window.PDLUpdater?.setDownloadTracker?.(downloadTracker);
    window.PDLUpdater?.resetStaleState?.();
    // Silent update check (once on boot) so Settings/About can show "Update available".
    if (navigator.onLine && window.PDLUpdater?.checkForUpdates) {
      setTimeout(async () => {
        try {
          const st = await window.PDLUpdater.checkForUpdates(APP_VERSION);
          if (st?.status === 'available' && st?.latestVersion) {
            toast(`Update available: v${st.latestVersion} (current v${APP_VERSION}). Open Settings → About to install.`);
          }
        } catch {}
      }, 2500);
    }
    fetchBuild();
    window.PDLGmail?.maybeAutoConnectOnBoot?.();
    window.PDLAutomation?.start?.();
    window.addEventListener('pdl:toast', (e) => { const msg = e?.detail?.message; if (msg) toast(String(msg)); });

    if (!IS_SHELL && 'serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('./sw.js').then(watchServiceWorker).catch(() => {});
    }
  }

  boot();
})();
