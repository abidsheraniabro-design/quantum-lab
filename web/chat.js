/* Quantum Lab — Antigem-style AI chat: streaming, sessions, markdown, model picker, drawer */
(() => {
  'use strict';

  const SESSIONS_KEY = 'pdl.chat.sessions.v1';
  const ACTIVE_KEY = 'pdl.chat.active.v1';
  const PREFS_KEY = 'pdl.chat.prefs.v1';
  const MAX_SESSIONS = 60;
  const MAX_MESSAGES = 200;
  const MAX_CONTEXT_CHARS = 9000;
  const CONTEXT_COMPRESS_PERCENT = 85;
  const KEEP_RECENT_RAW_MESSAGES = 6;
  const CONTEXT_SUMMARY_MAX_CHARS = 4000;
  const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
  const MAX_TEXT_BYTES = 200 * 1024;
  const TEXT_FILE_RE = /\.(txt|md|markdown|json|jsonc|js|mjs|cjs|ts|tsx|jsx|py|html|htm|css|scss|csv|yml|yaml|xml|sh|bash|zsh|java|kt|kts|gradle|sql|toml|ini|cfg|conf|log|env|gitignore|dockerfile)$/i;

  const AGENT_CHIPS = [
    { id: 'antigravity', providerId: 'agy-cli', name: 'Antigravity', harness: true, cliEnv: 'agyCli', authEnv: 'agyAuthed' },
    { id: 'claude', providerId: 'claude-cli', name: 'Claude', harness: true, cliEnv: 'claudeCli', authEnv: 'claudeAuthed' },
    { id: 'opencode', providerId: 'opencode-cli', name: 'OpenCode', harness: true, cliEnv: 'opencodeCli', authEnv: 'opencodeCli' },
    { id: 'codex', providerId: 'codex-cli', name: 'Codex', harness: true, cliEnv: 'codexCli', authEnv: 'codexAuthed' },
    { id: 'deepseek', providerId: 'deepseek', name: 'DeepSeek', harness: false }
  ];
  const EFFORT_LEVELS = ['default', 'low', 'medium', 'high'];

  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = (value = '') => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function uid(prefix) {
    return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  }

  const runtime = {
    mounted: false,
    busy: false,
    abort: null,
    projectId: null,
    sessions: [],
    activeId: null,
    prefs: { useContext: true, plan: false, reasoning: 'auto', auto: true, allowAll: false, effort: 'default', thinking: true, keepThinkingExpanded: false },
    attachments: [],
    speech: null,
    renderTimer: null,
    workingTimer: null,
    workingStartedAt: 0,
    memoryCardSig: '',
    chatPinnedBottom: true,
    drawerAgentFilter: 'all'
  };

  /* ---------------- persistence ---------------- */

  function readJson(key, fallback) {
    try {
      const raw = JSON.parse(localStorage.getItem(key) || 'null');
      return raw == null ? fallback : raw;
    } catch { return fallback; }
  }

  function loadSessions() {
    const list = readJson(SESSIONS_KEY, []);
    return Array.isArray(list) ? list.filter((s) => s && typeof s.id === 'string') : [];
  }

  function saveSessions() {
    // Trim in place so live references (used while streaming) stay valid.
    if (runtime.sessions.length > MAX_SESSIONS) {
      runtime.sessions.splice(MAX_SESSIONS, runtime.sessions.length - MAX_SESSIONS);
    }
    for (const session of runtime.sessions) {
      if (!Array.isArray(session.messages)) session.messages = [];
      if (session.messages.length > MAX_MESSAGES) {
        const overflow = session.messages.length - MAX_MESSAGES;
        session.messages.splice(0, overflow);
        if (session.contextMemory && Number(session.contextMemory.compressedCount) > 0) {
          session.contextMemory.compressedCount = Math.max(0, Number(session.contextMemory.compressedCount) - overflow);
        }
      }
    }
    try { localStorage.setItem(SESSIONS_KEY, JSON.stringify(runtime.sessions)); } catch { /* storage full */ }
  }

  function loadPrefs() {
    const prefs = readJson(PREFS_KEY, null);
    return {
      useContext: true,
      plan: false,
      reasoning: 'auto',
      auto: true,
      allowAll: false,
      effort: 'default',
      thinking: true,
      keepThinkingExpanded: false,
      ...(prefs && typeof prefs === 'object' ? prefs : {})
    };
  }

  function savePrefs() {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(runtime.prefs)); } catch { /* ignore */ }
  }

  function active() {
    return runtime.sessions.find((s) => s.id === runtime.activeId) || null;
  }

  function setActive(id) {
    runtime.activeId = id;
    try { localStorage.setItem(ACTIVE_KEY, id); } catch { /* ignore */ }
  }

  function newSession(quiet = false) {
    if (runtime.busy) stop();
    const session = {
      id: uid('chat'),
      title: 'New chat',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: []
    };
    runtime.sessions.unshift(session);
    setActive(session.id);
    runtime.attachments = [];
    saveSessions();
    render();
    if (!quiet) {
      const input = $('#aiChatInput');
      if (input) { input.value = ''; autoGrow(input); input.focus(); }
    }
    return session;
  }

  function deleteSession(id) {
    const index = runtime.sessions.findIndex((s) => s.id === id);
    if (index < 0) return;
    runtime.sessions.splice(index, 1);
    if (runtime.activeId === id) {
      const next = runtime.sessions[0];
      if (next) setActive(next.id);
      else newSession(true);
    }
    saveSessions();
    render();
  }

  function touch(session) {
    session.updatedAt = Date.now();
  }

  function autoTitle(session, text) {
    if (!session || session.title !== 'New chat') return;
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    session.title = clean.length > 46 ? `${clean.slice(0, 45)}…` : clean;
  }

  function currentSession() {
    let session = active();
    if (!session) {
      const existing = runtime.sessions[0];
      if (existing) { setActive(existing.id); session = existing; }
      else session = newSession(true);
    }
    return session;
  }

  function timeLabel(ts) {
    if (!ts) return '';
    try {
      return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch { return ''; }
  }

  function relTime(ts) {
    if (!ts) return 'just now';
    const diff = Date.now() - ts;
    if (diff < 60000) return 'just now';
    const mins = Math.round(diff / 60000);
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.round(hours / 24);
    return `${days}d ago`;
  }

  /* ---------------- markdown ---------------- */

  function md(text) {
    if (window.PDLChatUI && typeof window.PDLChatUI.renderMarkdown === 'function') {
      try { return window.PDLChatUI.renderMarkdown(text); } catch { /* fall through */ }
    }
    return `<p class="md-p">${esc(text)}</p>`;
  }

  function escapeText(value) {
    return esc(value).replace(/\n/g, '<br />');
  }

  /* ---------------- project context ---------------- */

  function projectName() {
    if (!runtime.projectId) return '';
    const project = window.PDLVault.loadProjects().find((p) => p.id === runtime.projectId);
    return project ? project.name : '';
  }

  async function buildProjectContext() {
    if (!runtime.prefs.useContext || !runtime.projectId) return '';
    let files = [];
    try { files = await window.PDLVault.listProjectFiles(runtime.projectId); } catch { return ''; }
    const nonDir = files.filter((f) => f && !f.isDir);
    if (!nonDir.length) return '';
    const project = window.PDLVault.loadProjects().find((p) => p.id === runtime.projectId);

    const priority = (path) => {
      if (/^(package\.json|index\.html|README\.md)$/i.test(path)) return 0;
      if (/^(src\/|app\.|main\.|lib\/)/i.test(path)) return 1;
      return 2;
    };
    const ordered = [...nonDir].sort((a, b) => priority(a.path) - priority(b.path));

    let budget = MAX_CONTEXT_CHARS;
    const parts = [];
    for (const file of ordered) {
      if (budget <= 0) break;
      if (file.encoding !== 'utf8') continue;
      const body = String(file.content || '').slice(0, Math.min(3000, budget));
      parts.push(`### ${file.path}\n\`\`\`\n${window.PDLVault.redactSecrets(body)}\n\`\`\``);
      budget -= body.length;
    }
    if (!parts.length) return '';

    return [
      `The user is working on project "${project ? project.name : runtime.projectId}"${project ? ` (${project.type})` : ''}.`,
      `Files in project (${nonDir.length}):`,
      nonDir.map((f) => `- ${f.path}`).join('\n'),
      'Selected file contents:',
      parts.join('\n\n')
    ].join('\n\n');
  }

  /* ---------------- model helpers ---------------- */

  async function currentTarget() {
    try {
      return await window.PDLProviders.resolveChatTarget();
    } catch { return null; }
  }

  function providerLabel(providerId) {
    const meta = window.PDLProviders.getProviderMeta(providerId);
    return meta ? meta.name : providerId;
  }

  function providerSupportsVision(providerId) {
    try {
      const meta = window.PDLProviders?.getProviderMeta?.(providerId);
      return Array.isArray(meta?.capabilities) && meta.capabilities.includes('vision');
    } catch { return false; }
  }

  function agentChipStatus(def) {
    let env = {};
    try { env = window.QLHarnesses?.getEnvStatus?.() || {}; } catch { env = {}; }
    let state = null;
    try { state = window.PDLProviders?.getProviderState?.(def.providerId) || null; } catch { state = null; }
    if (def.harness) {
      const hasEnv = env && (typeof env[def.authEnv] === 'boolean' || typeof env[def.cliEnv] === 'boolean');
      if (env[def.authEnv] === true) return 'ready';
      if (env[def.cliEnv] === true) return 'auth';
      if (state && state.connected) return 'ready';
      if (hasEnv) return 'missing';
      if (state) return 'auth';
      return 'missing';
    }
    if (!state) {
      try {
        const meta = window.PDLProviders?.getProviderMeta?.(def.providerId);
        return meta ? 'auth' : 'missing';
      } catch { return 'missing'; }
    }
    if (state.connected) return 'ready';
    return 'auth';
  }

  function updateAgentChips(activeProviderId = '') {
    const chips = document.querySelectorAll ? document.querySelectorAll('[data-agent-chip]') : [];
    Array.from(chips || []).forEach((chip) => {
      const def = AGENT_CHIPS.find((item) => item.id === chip.dataset.agentChip);
      if (!def) return;
      const status = agentChipStatus(def);
      chip.dataset.status = status;
      const active = !!activeProviderId && activeProviderId === def.providerId;
      chip.classList.toggle('is-active', active);
      chip.setAttribute('aria-selected', String(active));
      chip.title = `${def.name} · ${status === 'ready' ? 'Ready' : status === 'auth' ? 'Sign-in required' : 'Not installed'}`;
      if (window.QLAgentIcons && typeof chip.querySelector === 'function') {
        const hasName = chip.querySelector('.agent-chip-name');
        const circle = chip.querySelector('.ql-agent-circle');
        if (!hasName || !circle) {
          chip.innerHTML = `${window.QLAgentIcons.circleHtml(def.id, { size: 'lg', status, active, showDot: true })}<span class="agent-chip-name">${esc(def.name)}</span>`;
        } else {
          circle.classList?.toggle('is-active', active);
          const dot = circle.querySelector('.agent-status-dot');
          if (dot && dot.dataset) dot.dataset.status = status;
        }
      }
    });
  }

  function composerPlaceholder(target) {
    if (runtime.busy) return 'Generating… tap stop to interrupt';
    const model = target?.model ? String(target.model).trim() : '';
    if (model) return `Reply to ${model}...`;
    if (target?.providerId) return `Reply to ${providerLabel(target.providerId)}...`;
    return 'Message Quantum AI…';
  }

  function updateTopStatus(target, connectedCount) {
    const dot = $('#aiTopStatusDot');
    const text = $('#aiTopStatusText');
    if (dot) {
      dot.classList.remove('ok', 'warn', 'busy');
      dot.classList.add(target ? 'ok' : 'warn');
    }
    if (text) {
      text.textContent = target
        ? `Ready · ${providerLabel(target.providerId)}`
        : connectedCount > 0 ? 'Choose model' : 'Setup needed';
    }
  }

  async function updateModelPill() {
    const pill = $('#aiModelPill');
    const target = await currentTarget();
    const connected = (await window.PDLProviders.getConnectedProviders?.().catch(() => [])) || [];
    if (pill) {
      if (target) {
        pill.classList.remove('needs-setup');
        pill.innerHTML = `<span class="dot ok"></span><span class="model-pill-text">${esc(providerLabel(target.providerId))} · ${esc(target.model)}</span><svg class="ico"><use href="#i-chevron"/></svg>`;
      } else {
        pill.classList.toggle('needs-setup', connected.length === 0);
        pill.innerHTML = `<span class="dot warn"></span><span class="model-pill-text">${connected.length ? 'Choose model' : 'Connect a provider'}</span><svg class="ico"><use href="#i-chevron"/></svg>`;
      }
    }
    const composerModel = $('#aiComposerModel');
    if (composerModel) {
      composerModel.classList?.toggle('is-ready', !!target);
      composerModel.classList?.toggle('needs-setup', !target);
      const dot = composerModel.querySelector('.dot');
      if (dot) {
        dot.classList.toggle('ok', !!target);
        dot.classList.toggle('warn', !target);
      }
    }
    const composerModelText = $('#aiComposerModelText');
    if (composerModelText) {
      composerModelText.textContent = target ? (target.model || providerLabel(target.providerId)) : 'Choose model';
    }
    const input = $('#aiChatInput');
    if (input) {
      input.placeholder = composerPlaceholder(target);
    }
    updateTopStatus(target, connected.length);
    updateAgentChips(target?.providerId || '');
    const usage = window.PDLProviders.getUsage?.() || {};
    const usagePill = $('#aiUsagePill');
    if (usagePill) {
      const tokens = (usage.promptTokens || 0) + (usage.completionTokens || 0);
      const context = contextUsage(target);
      usagePill.textContent = `${context.percent}% · ${formatTokens(context.tokens)}`;
      usagePill.title = `Estimated current-chat context usage: ${context.percent}% (${formatTokens(context.tokens)} / ${formatTokens(context.limit)} tokens) · ${usage.requests || 0} requests · ${formatTokens(tokens)} total provider tokens`;
    }
    const badge = $('#aiConnBadge');
    if (badge) badge.textContent = `${connected.length} connected`;
  }

  function formatTokens(value) {
    const n = Number(value) || 0;
    if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
    if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
    return String(n);
  }

  function contextLimit(target) {
    try {
      const provider = window.PDLProviders.getProviderMeta(target?.providerId);
      const model = (provider?.models || []).find((item) => item.id === target?.model);
      const raw = String(model?.ctx || '32k').toLowerCase();
      const value = Number.parseFloat(raw) || 32;
      return Math.max(1000, Math.round(value * (raw.includes('m') ? 1000000 : 1000)));
    } catch { return 32000; }
  }

  function contextUsage(target, session = active()) {
    const messages = Array.isArray(session?.messages) ? session.messages : [];
    const mem = session?.contextMemory;
    const compressedCount = mem?.summary
      ? Math.max(0, Math.min(Number(mem.compressedCount) || 0, messages.length))
      : 0;
    const recent = compressedCount > 0 ? messages.slice(compressedCount) : messages;
    const text = [
      mem?.summary ? String(mem.summary) : '',
      recent.map((message) => message.text || message.reasoning || '').join('\n')
    ].filter(Boolean).join('\n');
    const tokens = Math.max(0, Math.ceil(text.length / 4));
    const limit = contextLimit(target);
    return {
      tokens,
      limit,
      percent: Math.min(100, Math.round((tokens / limit) * 100)),
      compressed: compressedCount > 0
    };
  }

  function formatDuration(ms) {
    const total = Math.max(0, Math.round(Number(ms) || 0));
    if (total < 1000) return `${total}ms`;
    const seconds = Math.floor(total / 1000);
    if (seconds < 60) return `${seconds}s`;
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}m ${secs}s`;
  }

  function usageNumber(value) {
    if (value === undefined || value === null || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  function firstUsageNumber(values) {
    for (const value of values) {
      const n = usageNumber(value);
      if (n != null) return n;
    }
    return null;
  }

  function normalizeUsage(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const input = firstUsageNumber([
      raw.prompt_tokens,
      raw.input_tokens,
      raw.promptTokenCount,
      raw.prompt_eval_count,
      raw.inputTokens
    ]);
    const output = firstUsageNumber([
      raw.completion_tokens,
      raw.output_tokens,
      raw.candidatesTokenCount,
      raw.eval_count,
      raw.outputTokens
    ]);
    if (input == null && output == null) return null;
    return { input, output };
  }

  function accumulateUsage(current, next) {
    if (!next) return current || null;
    const out = {
      input: current && current.input != null ? current.input : null,
      output: current && current.output != null ? current.output : null
    };
    if (next.input != null) out.input = (out.input == null ? 0 : out.input) + next.input;
    if (next.output != null) out.output = (out.output == null ? 0 : out.output) + next.output;
    return out;
  }

  function compactSummaryText(value, max = 240) {
    const clean = String(value || '').replace(/\s+/g, ' ').trim();
    if (!clean) return '';
    return clean.length > max ? `${clean.slice(0, Math.max(0, max - 1))}…` : clean;
  }

  function summarizeOldMessages(messages, previousSummary = '') {
    const lines = [];
    if (previousSummary) lines.push(String(previousSummary).trim());
    for (const message of messages || []) {
      if (!message) continue;
      const atts = Array.isArray(message.attachments) && message.attachments.length
        ? ` [attachments: ${message.attachments.map((att) => att?.name || att?.kind || 'file').join(', ')}]`
        : '';
      if (message.role === 'user') {
        const text = compactSummaryText(message.text, 260);
        if (text || atts) lines.push(`User: ${text}${atts}`);
      } else if (message.role === 'assistant' && message.kind !== 'terminal') {
        const text = compactSummaryText(message.text, 320);
        if (text) lines.push(`Assistant: ${text}`);
      }
    }
    let summary = lines.filter(Boolean).join('\n');
    if (!summary) return '';
    if (summary.length > CONTEXT_SUMMARY_MAX_CHARS) {
      summary = `…${summary.slice(summary.length - (CONTEXT_SUMMARY_MAX_CHARS - 1))}`;
    }
    return summary;
  }

  function maybeCompressContext(session, target) {
    if (!session || !Array.isArray(session.messages)) return null;
    const usageBefore = contextUsage(target, session);
    if (usageBefore.percent < CONTEXT_COMPRESS_PERCENT) return null;
    const messages = session.messages;
    const cutoff = Math.max(0, messages.length - KEEP_RECENT_RAW_MESSAGES);
    const prev = session.contextMemory || null;
    const prevCount = prev?.summary
      ? Math.max(0, Math.min(Number(prev.compressedCount) || 0, messages.length))
      : 0;
    if (cutoff <= prevCount) return null;
    const older = messages.slice(prevCount, cutoff);
    if (!older.length) return null;
    const summary = summarizeOldMessages(older, prev?.summary || '');
    if (!summary) return null;
    const previousSummary = prev?.summary || '';
    if (previousSummary && summary === previousSummary) return null;
    session.contextMemory = {
      summary,
      compressedCount: cutoff,
      summarizedCount: cutoff,
      createdAt: prev?.createdAt || Date.now(),
      updatedAt: Date.now()
    };
    saveSessions();
    return session.contextMemory;
  }

  function contextMemoryBlock(session) {
    const memory = session?.contextMemory;
    if (!memory || !memory.summary) return '';
    return [
      'Context Memory (Active Summary): older conversation turns were compressed locally to save context.',
      'The original messages are still stored on-device; the raw old turns are omitted from this request.',
      'Use this summary as accurate context for the earlier conversation and do not invent details beyond it.',
      memory.summary
    ].join('\n');
  }

  function usageBarHtml(message, session) {
    if (!message || message.role !== 'assistant' || message.kind === 'terminal') return '';
    const parts = [];
    const usage = message.usage;
    if (usage && usage.input != null) {
      parts.push(`<span class="ai-usage-part ai-usage-in" title="Input tokens reported by provider">↓ ${esc(formatTokens(usage.input))}</span>`);
    }
    if (usage && usage.output != null) {
      parts.push(`<span class="ai-usage-part ai-usage-out" title="Output tokens reported by provider">↑ ${esc(formatTokens(usage.output))}</span>`);
    }
    const ctx = message.contextUsage || (message.provider || message.model
      ? contextUsage({ providerId: message.provider, model: message.model }, session)
      : null);
    if (ctx) {
      parts.push(`<span class="ai-usage-part ai-usage-ctx" title="Estimated context usage: ${ctx.tokens} / ${ctx.limit} tokens">▤ ${esc(formatTokens(ctx.tokens))}/${esc(formatTokens(ctx.limit))} (${ctx.percent}%)</span>`);
    }
    if (message.streaming) {
      const elapsed = Math.max(0, Date.now() - (message.startedAt || Date.now()));
      parts.push(`<span class="ai-usage-part ai-usage-time" data-usage-time="${esc(message.id || '')}" title="Generation time">◷ ${esc(formatDuration(elapsed))}</span>`);
    } else if (message.durationMs != null) {
      parts.push(`<span class="ai-usage-part ai-usage-time" data-usage-time="${esc(message.id || '')}" title="Generation time">◷ ${esc(formatDuration(message.durationMs))}</span>`);
    }
    const modelText = String(message.model || '').trim();
    if (modelText) {
      parts.push(`<span class="ai-usage-part ai-usage-model" title="${esc(modelText)}">${esc(modelText)}</span>`);
    }
    if (!parts.length) return '';
    return `<div class="ai-usage-bar" data-usage-mid="${esc(message.id || '')}">${parts.join('<span class="ai-usage-sep">·</span>')}</div>`;
  }

  function activeAssistant(session = active()) {
    const messages = Array.isArray(session?.messages) ? session.messages : [];
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i]?.role === 'assistant' && messages[i]?.streaming) return messages[i];
    }
    return null;
  }

  function clipAction(value, max = 72) {
    const clean = String(value || '').replace(/\s+/g, ' ').trim();
    if (!clean) return '';
    return clean.length > max ? `${clean.slice(0, Math.max(0, max - 1))}…` : clean;
  }

  function lastActionPreview(assistant) {
    const events = Array.isArray(assistant?.toolEvents) ? assistant.toolEvents : [];
    const last = events[events.length - 1];
    const lastStatus = last?.status || 'pending';
    const procSteps = Array.isArray(assistant?.processSteps) ? assistant.processSteps : [];
    const cliToolRunning = [...procSteps].reverse().find((st) => st && st.status === 'running' && /^cli_tool_/.test(st.key || ''));
    if (cliToolRunning) {
      const detail = clipAction(cliToolRunning.detail || '', 50);
      return `${cliToolRunning.label || 'CLI tool'}${detail ? `: ${detail}` : ''}`;
    }
    const toolRunning = !!last && ['pending', 'requesting', 'running'].includes(lastStatus);
    if (toolRunning) {
      const name = String(last.name || 'tool');
      const detail = last.command || last.args?.url || last.args?.selector || last.args?.text || '';
      const brief = clipAction(detail || name, 72);
      if (lastStatus === 'pending' || lastStatus === 'requesting') {
        return last.approval === 'requesting' || lastStatus === 'requesting'
          ? `Awaiting approval: ${clipAction(name, 50)}`
          : `Queued: ${brief}`;
      }
      return `${last.command ? 'Running' : `Tool ${name}`}: ${brief}`;
    }
    // No tool currently running: prefer latest thinking line when available.
    const segs = Array.isArray(assistant?.reasoningSegments) ? assistant.reasoningSegments : [];
    const openSeg = [...segs].reverse().find((s) => s && s.open && s.text);
    const segForPreview = openSeg || [...segs].reverse().find((s) => s && s.text);
    const reasoningText = segForPreview?.text || assistant?.reasoning || '';
    if (reasoningText && !assistant?.text) {
      const lines = String(reasoningText).split('\n').filter((line) => line.trim());
      return `Thinking: ${clipAction(lines[lines.length - 1] || '', 72)}`;
    }
    if (reasoningText && segs.some((s) => s && s.open)) {
      const lines = String(reasoningText).split('\n').filter((line) => line.trim());
      return `Thinking: ${clipAction(lines[lines.length - 1] || '', 72)}`;
    }
    if (last) {
      const name = String(last.name || 'tool');
      const detail = last.command || last.args?.url || last.args?.selector || last.args?.text || '';
      const brief = clipAction(detail || name, 72);
      if (lastStatus === 'error') return `${last.command ? 'Ran' : `Tool ${name}`}: ${brief} · failed`;
      if (lastStatus === 'denied') return `Denied: ${clipAction(name, 50)}`;
      if (lastStatus === 'stopped') return `Stopped: ${clipAction(name, 50)}`;
      return `${last.command ? 'Ran' : `Tool ${name}`}: ${brief}`;
    }
    if (assistant?.text) return 'Writing response…';
    const cliStage = [...procSteps].reverse().find((st) => st && st.status === 'running' && /^cli_/.test(st.key || ''));
    if (cliStage) {
      const detail = clipAction(cliStage.detail || '', 50);
      return `${cliStage.label || 'CLI'}${detail ? `: ${detail}` : ''}`;
    }
    const cliToolDone = [...procSteps].reverse().find((st) => st && /^cli_tool_/.test(st.key || ''));
    if (cliToolDone) {
      const detail = clipAction(cliToolDone.detail || '', 50);
      return `${cliToolDone.label || 'CLI tool'}${detail ? `: ${detail}` : ''}`;
    }
    return 'Waiting for model…';
  }

  function processNow() { return Date.now(); }

  function ensureProcess(assistant) {
    if (!assistant) return null;
    if (!Array.isArray(assistant.processSteps)) assistant.processSteps = [];
    return assistant.processSteps;
  }

  function upsertProcessStep(assistant, key, patch = {}) {
    const steps = ensureProcess(assistant);
    if (!steps) return null;
    let step = steps.find((s) => s && s.key === key);
    if (!step) {
      step = { key, label: patch.label || key, status: 'pending', at: processNow(), startedAt: null, endedAt: null, detail: '' };
      steps.push(step);
    }
    Object.assign(step, patch);
    if (step.status === 'running' && !step.startedAt) step.startedAt = processNow();
    if ((step.status === 'done' || step.status === 'error') && !step.endedAt) step.endedAt = processNow();
    return step;
  }

  function markProcessDone(assistant, key, patch = {}) {
    return upsertProcessStep(assistant, key, { ...patch, status: 'done' });
  }

  function markProcessRunning(assistant, key, patch = {}) {
    return upsertProcessStep(assistant, key, { ...patch, status: 'running' });
  }

  function markProcessError(assistant, key, patch = {}) {
    return upsertProcessStep(assistant, key, { ...patch, status: 'error' });
  }

  function processStepDuration(step) {
    if (!step) return 0;
    const start = step.startedAt || step.at || 0;
    const end = step.endedAt || (step.status === 'running' ? processNow() : 0);
    return start && end ? Math.max(0, end - start) : 0;
  }

  function processSignal(message) {
    const steps = Array.isArray(message?.processSteps) ? message.processSteps : [];
    return steps.map((st) => `${st.key}:${st.status}:${st.label || ''}:${st.detail || ''}`).join('|');
  }

  function processHtml(message) {
    const steps = Array.isArray(message?.processSteps) ? message.processSteps : [];
    if (!steps.length) return '';
    const busy = !!message.streaming;
    const open = busy ? message.processCollapsed !== true : message.processOpen === true;
    const total = (() => {
      const start = steps[0]?.at || message?.startedAt || 0;
      const end = message?.durationMs ? (start + message.durationMs) : (busy ? processNow() : (steps[steps.length - 1]?.endedAt || start));
      return start ? Math.max(0, end - start) : 0;
    })();
    const icon = (status) => status === 'done' ? '✓' : status === 'running' ? '●' : status === 'error' ? '✕' : '○';
    const rows = steps.map((step) => {
      const ms = processStepDuration(step);
      const showMs = ms || step.status === 'running';
      const msText = showMs ? ` <span class="ai-proc-ms">${esc(formatDuration(ms))}</span>` : '';
      const detail = step.detail ? ` <span class="ai-proc-detail">${esc(step.detail)}</span>` : '';
      return `<div class="ai-proc-step is-${esc(step.status || 'pending')}" data-process-step="${esc(step.key)}"><span class="ai-proc-icon">${icon(step.status)}</span><span class="ai-proc-label">${esc(step.label || step.key)}</span>${detail}${msText}</div>`;
    }).join('');
    const lastRunning = [...steps].reverse().find((s) => s.status === 'running');
    const summary = busy
      ? `Process · ${esc(lastRunning?.label || 'Working…')} · ${esc(formatDuration(total || (processNow() - (message?.startedAt || processNow()))))}`
      : `Process · ${steps.some((s)=>s.status==='error') ? 'finished with issues' : 'done'} · ${esc(formatDuration(total || 0))}`;
    return `<details class="ai-process" data-process data-proc-sig="${esc(processSignal(message))}"${open ? ' open' : ''}>
      <summary><span class="ai-process-dot ${busy ? 'is-live' : ''}"></span><span class="ai-process-summary">${summary}</span><span class="ai-process-caret">▸</span></summary>
      <div class="ai-process-body">${rows}</div>
    </details>`;
  }

  function workingState() {
    const session = active();
    const assistant = activeAssistant(session);
    const events = Array.isArray(assistant?.toolEvents) ? assistant.toolEvents : [];
    const steps = Array.isArray(assistant?.processSteps) ? assistant.processSteps : [];
    const cliSteps = steps.filter((st) => st && /^cli_/.test(st.key || ''));
    const running = events.filter((ev) => ['running', 'pending', 'requesting'].includes(ev?.status || 'pending')).length
      + cliSteps.filter((st) => st.status === 'running' && /^cli_tool_/.test(st.key || '')).length;
    const cliTools = cliSteps.filter((st) => /^cli_tool_/.test(st.key || '')).length;
    const startedAt = runtime.workingStartedAt || assistant?.startedAt || 0;
    return {
      busy: !!runtime.busy,
      elapsedMs: runtime.busy ? Math.max(0, Date.now() - startedAt) : 0,
      toolCalls: events.length + cliTools,
      thoughts: Number(assistant?.thoughts) || 0,
      running,
      lastAction: runtime.busy ? lastActionPreview(assistant) : '',
      assistantId: assistant?.id || '',
      streaming: !!assistant?.streaming
    };
  }

  function workingStripHtml() {
    const state = workingState();
    if (!state.busy) return '';
    return `
      <div class="ai-working-line" role="status">
        <span class="ai-working-dot" aria-hidden="true">●</span>
        <span class="ai-working-label">Working ${esc(formatDuration(state.elapsedMs))}</span>
        <span class="ai-working-sep">·</span>
        <span class="ai-working-count" data-working-tools>${state.toolCalls} tool calls</span>
        <span class="ai-working-sep">·</span>
        <span class="ai-working-count" data-working-thoughts>${state.thoughts} thoughts</span>
        <span class="ai-working-sep">·</span>
        <span class="ai-working-count" data-working-running>${state.running} running</span>
      </div>
      <div class="ai-working-action">${esc(state.lastAction)}</div>
      ${state.streaming ? '<div class="ai-tinkering"><span class="ai-typing" aria-hidden="true"><i></i><i></i><i></i></span> <span>Tinkering…</span></div>' : ''}
    `;
  }

  function renderContextMemoryCard(session = active()) {
    const box = $('#aiContextMemoryCard');
    if (!box) return;
    const mem = session?.contextMemory;
    if (!mem || !mem.summary) {
      box.hidden = true;
      box.innerHTML = '';
      runtime.memoryCardSig = '';
      return;
    }
    const expanded = !!session.contextMemoryExpanded;
    const sig = `${session.id || ''}|${mem.updatedAt || 0}|${mem.compressedCount || 0}|${String(mem.summary).length}|${expanded ? '1' : '0'}`;
    box.hidden = false;
    if (runtime.memoryCardSig === sig && box.innerHTML) return;
    runtime.memoryCardSig = sig;
    box.innerHTML = `
      <details class="ai-context-memory" data-context-memory${expanded ? ' open' : ''}>
        <summary class="ai-cm-head">
          <span class="ai-cm-title">Context Memory</span>
          <span class="ai-cm-badge">Active Summary</span>
          <span class="ai-cm-sub">Older turns compressed · Tap to view</span>
        </summary>
        <div class="ai-cm-body">
          <div class="ai-cm-meta">${Number(mem.compressedCount) || 0} older messages summarized · originals kept on-device</div>
          <pre class="ai-cm-summary-text">${esc(mem.summary)}</pre>
        </div>
      </details>`;
  }

  function tickLiveProcess() {
    const session = active();
    const assistant = activeAssistant(session);
    if (!assistant || !assistant.streaming) return;
    const steps = Array.isArray(assistant.processSteps) ? assistant.processSteps : [];
    if (!steps.length) return;
    const total = Math.max(0, Date.now() - (assistant.startedAt || Date.now()));
    const lastRunning = [...steps].reverse().find((s) => s.status === 'running');
    const summary = `Process · ${lastRunning?.label || 'Working…'} · ${formatDuration(total)}`;
    const el = document.querySelector?.(`[data-mid="${assistant.id}"] [data-process] .ai-process-summary`);
    if (el) el.textContent = summary;
    // update running step durations
    steps.forEach((step) => {
      if (!step || step.status !== 'running') return;
      const ms = processStepDuration(step);
      const msEl = document.querySelector?.(`[data-mid="${assistant.id}"] [data-process-step="${step.key}"] .ai-proc-ms`);
      if (msEl) msEl.textContent = formatDuration(ms);
    });
  }

  function tickLiveReasoningLabels() {
    const session = active();
    const assistant = activeAssistant(session);
    if (!assistant || !assistant.streaming || runtime.prefs.thinking === false) return;
    const segs = Array.isArray(assistant.reasoningSegments) ? assistant.reasoningSegments : [];
    segs.forEach((seg, idx) => {
      if (!seg || !seg.open) return;
      const label = document.querySelector?.(`[data-mid="${assistant.id}"] .ai-reason.ai-think[data-reason-seg="${idx}"] .ai-think-label`);
      if (label) label.textContent = reasoningSummaryText(seg, { live: true });
    });
  }

  function renderWorkingStrip() {
    const strip = $('#aiWorkingStrip');
    if (!strip) return;
    if (!runtime.busy) {
      strip.hidden = true;
      strip.innerHTML = '';
      return;
    }
    strip.hidden = false;
    strip.innerHTML = workingStripHtml();
    const session = active();
    const assistant = activeAssistant(session);
    if (assistant?.streaming) {
      try {
        const timeEl = document.querySelector?.(`.ai-usage-bar[data-usage-mid="${assistant.id}"] .ai-usage-time`);
        if (timeEl) timeEl.textContent = `◷ ${formatDuration(Date.now() - (assistant.startedAt || Date.now()))}`;
      } catch { /* ignore */ }
      try { tickLiveReasoningLabels(); } catch { /* ignore */ }
      try { tickLiveProcess(); } catch { /* ignore */ }
    }
  }

  function renderThreadFooter() {
    const session = active();
    renderContextMemoryCard(session);
    renderWorkingStrip();
  }

  function startWorkingTimer(assistant) {
    stopWorkingTimer();
    runtime.workingStartedAt = assistant?.startedAt || Date.now();
    if (typeof setInterval === 'function') {
      runtime.workingTimer = setInterval(() => {
        if (!runtime.busy) { stopWorkingTimer(); return; }
        renderWorkingStrip();
      }, 500);
      if (runtime.workingTimer && typeof runtime.workingTimer.unref === 'function') runtime.workingTimer.unref();
    }
    renderWorkingStrip();
  }

  function stopWorkingTimer() {
    if (runtime.workingTimer && typeof clearInterval === 'function') {
      try { clearInterval(runtime.workingTimer); } catch { /* ignore */ }
    }
    runtime.workingTimer = null;
    runtime.workingStartedAt = 0;
  }

  function renderAssistantControls() {
    const plan = $('#aiPlanBtn');
    if (plan) {
      const isPlan = !!runtime.prefs.plan;
      plan.classList.toggle('is-plan', isPlan);
      plan.classList.toggle('is-active', !isPlan);
      plan.setAttribute('aria-pressed', String(isPlan));
      plan.textContent = isPlan ? 'Plan' : 'Build';
      plan.title = isPlan ? 'Plan mode — tap to switch to Build mode' : 'Build mode — tap to switch to Plan mode';
    }
    const allow = $('#aiAllowAllBtn');
    if (allow) {
      const on = !!runtime.prefs.allowAll;
      allow.classList.toggle('is-warning', on);
      allow.dataset.tone = on ? 'warning' : '';
      allow.setAttribute('aria-pressed', String(on));
      allow.textContent = on ? '⚠ Allow all' : 'Allow all';
      allow.title = on
        ? 'Allow all is ON: safe actions run without approval dialogs. Dangerous commands and blocked URL schemes are still refused.'
        : 'Allow all is OFF: approval dialogs are shown for risky actions';
    }
    const effortBtn = $('#aiEffortBtn');
    if (effortBtn) {
      const effort = EFFORT_LEVELS.includes(runtime.prefs.effort) ? runtime.prefs.effort : 'default';
      const label = effort === 'default' ? 'Default' : effort.charAt(0).toUpperCase() + effort.slice(1);
      effortBtn.textContent = `Effort · ${label}`;
      effortBtn.classList.toggle('is-active', effort !== 'default');
      effortBtn.setAttribute('aria-pressed', String(effort !== 'default'));
      effortBtn.dataset.effort = effort;
      effortBtn.title = `Reasoning effort: ${label}`;
    }
    const thinkBtn = $('#aiThinkingBtn');
    if (thinkBtn) {
      const on = runtime.prefs.thinking !== false;
      thinkBtn.classList.toggle('is-active', on);
      thinkBtn.setAttribute('aria-pressed', String(on));
      thinkBtn.textContent = on ? '✧ Thinking' : '✧ Thinking off';
      thinkBtn.title = on ? 'Thinking blocks are captured and shown' : 'Thinking blocks are hidden and not captured';
    }
  }

  function renderAttachPreview() {
    const preview = $('#aiAttachPreview');
    if (!preview) return;
    const atts = Array.isArray(runtime.attachments) ? runtime.attachments : [];
    preview.hidden = atts.length === 0;
    if (!atts.length) { preview.innerHTML = ''; return; }
    preview.innerHTML = atts.map((att) => {
      const icon = att.kind === 'image'
        ? `<img src="${esc(att.dataUrl)}" alt="${esc(att.name)}" />`
        : `<span class="ai-attach-file-ico">${esc(String(att.name.split('.').pop() || 'file').slice(0, 4).toUpperCase())}</span>`;
      return `<span class="ai-attach-chip" data-attach-id="${esc(att.id)}">${icon}<span class="ai-attach-chip-name">${esc(att.name)}</span><button type="button" class="ai-attach-remove" data-remove-attach="${esc(att.id)}" aria-label="Remove attachment">✕</button></span>`;
    }).join('');
  }

  function readFileDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read file'));
      reader.readAsDataURL(file);
    });
  }

  function readFileText(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read file'));
      reader.readAsText(file);
    });
  }

  async function addAttachmentFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    if (typeof FileReader === 'undefined') { toast('File attachments are not supported in this browser.'); return; }
    for (const file of files) {
      const name = String(file?.name || 'file');
      const type = String(file?.type || '');
      try {
        if (/^image\//i.test(type)) {
          if (Number(file.size) > MAX_IMAGE_BYTES) { toast(`${name} is too large (images max 6 MB).`); continue; }
          const dataUrl = await readFileDataUrl(file);
          runtime.attachments.push({ id: uid('att'), kind: 'image', name, mime: type || 'image/png', dataUrl, size: Number(file.size) || 0 });
        } else if (/^text\//i.test(type) || /^application\/(json|xml|javascript|x-yaml)/i.test(type) || TEXT_FILE_RE.test(name)) {
          if (Number(file.size) > MAX_TEXT_BYTES) { toast(`${name} is too large (text files max 200 KB).`); continue; }
          const text = await readFileText(file);
          runtime.attachments.push({ id: uid('att'), kind: 'file', name, mime: type || 'text/plain', text: text.slice(0, MAX_TEXT_BYTES), size: Number(file.size) || 0 });
        } else {
          toast(`Unsupported file type: ${name}`);
        }
      } catch (error) {
        toast(error?.message || `Could not read ${name}`);
      }
    }
    renderAttachPreview();
    const images = runtime.attachments.filter((a) => a.kind === 'image').length;
    if (images) {
      const target = await currentTarget();
      if (target && !providerSupportsVision(target.providerId)) {
        toast(`${providerLabel(target.providerId)} does not support vision — images will be omitted when sent.`);
      }
    }
  }

  function getSpeechRecognition() {
    if (typeof window === 'undefined') return null;
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function updateMicUi(listening) {
    const btn = $('#aiMicBtn');
    if (!btn) return;
    btn.classList.toggle('is-listening', !!listening);
    btn.setAttribute('aria-pressed', String(!!listening));
    btn.title = listening ? 'Listening… tap to stop' : 'Voice to text';
  }

  function stopVoiceInput() {
    if (runtime.speech) {
      try { runtime.speech.stop(); } catch { /* ignore */ }
      runtime.speech = null;
    }
    updateMicUi(false);
  }

  function toggleVoiceInput() {
    const Ctor = getSpeechRecognition();
    if (!Ctor) {
      toast('Voice input is not supported in this browser. Type your message instead.');
      return;
    }
    if (runtime.speech) { stopVoiceInput(); return; }
    try {
      const rec = new Ctor();
      rec.lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US';
      rec.interimResults = true;
      rec.continuous = false;
      const input = $('#aiChatInput');
      const base = input ? String(input.value || '') : '';
      rec.onresult = (event) => {
        let transcript = '';
        const results = event?.results || [];
        for (let i = event?.resultIndex || 0; i < results.length; i += 1) {
          transcript += results[i]?.[0]?.transcript || '';
        }
        const field = $('#aiChatInput');
        if (field) {
          field.value = `${base}${base && !/\s$/.test(base) ? ' ' : ''}${transcript}`;
          autoGrow(field);
        }
      };
      rec.onerror = (event) => {
        const code = event?.error || '';
        if (code === 'not-allowed' || code === 'service-not-allowed') toast('Microphone permission is required for voice input.');
        else if (code && code !== 'aborted' && code !== 'no-speech') toast(`Voice input error: ${code}`);
        stopVoiceInput();
      };
      rec.onend = () => {
        runtime.speech = null;
        updateMicUi(false);
      };
      runtime.speech = rec;
      rec.start();
      updateMicUi(true);
    } catch (error) {
      runtime.speech = null;
      updateMicUi(false);
      toast('Voice input could not start.');
    }
  }

  /* ---------------- rendering ---------------- */

  function render() {
    if (!runtime.mounted) return;
    renderThread();
    renderComposer();
    renderAttachPreview();
    renderAssistantControls();
    updateModelPill();
    renderContextChip();
    renderQuickSetup();
    renderDrawer();
    syncChatModeClass();
  }

  function isChatPaneVisible() {
    const aiView = $('#view-ai');
    const chatPane = $('#aiPaneChat');
    return !!(aiView && aiView.classList.contains('is-active') && chatPane && !chatPane.hidden);
  }

  function syncChatModeClass() {
    document.body.classList.toggle('is-chat-mode', isChatPaneVisible());
  }

  async function renderQuickSetup() {
    const box = $('#aiQuickSetup');
    if (!box) return;
    box.hidden = true;
    box.innerHTML = '';
  }

  function followUpSuggestionsHtml(messages = []) {
    if (runtime.busy) return '';
    const last = [...messages].reverse().find((m) => m && m.role === 'assistant' && !m.streaming);
    if (!last) return '';
    const text = String(last.text || '');
    const hasCode = /```/.test(text);
    const hasError = /\b(error|failed|exception|traceback)\b/i.test(text) || !!last.error;
    const suggestions = [];
    if (hasError) suggestions.push(['Fix this error', 'Fix the error above and show the exact steps/commands.']);
    if (hasCode) suggestions.push(['Explain code', 'Explain the code you just gave.']);
    if (hasCode) suggestions.push(['Improve code', 'Improve this code and make it cleaner/safer.']);
    suggestions.push(['Continue', 'Continue.']);
    suggestions.push(['Make a plan', 'Make a short step-by-step plan for this.']);
    suggestions.push(['Summarize', 'Summarize the answer in short points.']);
    const uniq = [];
    const seen = new Set();
    for (const [label, prompt] of suggestions) {
      if (seen.has(label)) continue; seen.add(label); uniq.push([label,prompt]);
      if (uniq.length >= 4) break;
    }
    return `<div class="ai-followups">${uniq.map(([label,prompt]) => `<button type="button" class="ai-suggestion" data-ai-suggest="${esc(prompt)}">${esc(label)}</button>`).join('')}</div>`;
  }

  function renderThread() {
    const log = $('#aiChatLog');
    if (!log) return;
    const session = currentSession();
    const scroll = $('#aiChatScroll');
    const nearBottom = !scroll || (scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 140);
    const messages = session.messages || [];

    const empty = $('#aiEmpty');
    if (empty) empty.hidden = messages.length > 0;

    if (!messages.length) {
      log.innerHTML = '';
      renderThreadFooter();
      if (scroll) scroll.scrollTop = 0;
      return;
    }

    let lastAssistantIndex = -1;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'assistant') { lastAssistantIndex = i; break; }
    }

    log.innerHTML = messages.map((message, index) => message.role === 'user'
      ? userMessageHtml(message)
      : assistantMessageHtml(message, index === lastAssistantIndex, session)
    ).join('') + followUpSuggestionsHtml(messages);
    renderThreadFooter();

    if (scroll && (nearBottom || runtime.busy)) {
      scroll.scrollTop = scroll.scrollHeight;
      runtime.chatPinnedBottom = true;
    }
  }

  function userAttachmentsHtml(attachments) {
    if (!Array.isArray(attachments) || !attachments.length) return '';
    const items = attachments.map((att) => att.kind === 'image'
      ? `<span class="ai-user-att" title="${esc(att.name)}"><img src="${esc(att.dataUrl)}" alt="${esc(att.name)}" /></span>`
      : `<span class="ai-user-att" title="${esc(att.name)}"><span>${esc(att.name)}</span></span>`).join('');
    return `<div class="ai-user-attachments">${items}</div>`;
  }

  function userMessageHtml(message) {
    return `
      <div class="ai-msg user" data-mid="${esc(message.id)}">
        <div class="ai-bubble user-bubble">${escapeText(message.text)}${userAttachmentsHtml(message.attachments)}</div>
        <div class="ai-msg-foot user-foot">
          <span class="ai-meta">${esc(timeLabel(message.at))}</span>
          <span class="ai-actions">
            <button type="button" class="ai-mini" data-edit-msg="${esc(message.id)}">Edit</button>
            <button type="button" class="ai-mini" data-copy-msg="${esc(message.id)}">Copy</button>
          </span>
        </div>
      </div>`;
  }

  function summarizeToolResult(result) {
    if (!result || typeof result !== 'object') return String(result == null ? '' : result).slice(0, 240);
    if (result.type === 'image' && result.base64) {
      return `image ${result.mimeType || 'image/*'}${result.width && result.height ? ` (${result.width}×${result.height})` : ''}`;
    }
    if (result.imageUnavailable) return String(result.text || 'Image unavailable').slice(0, 240);
    if (result.error) return `error: ${String(result.error).slice(0, 220)}`;
    if (typeof result.text === 'string') return result.text.slice(0, 240);
    if (typeof result.url === 'string') return result.url.slice(0, 240);
    try { return JSON.stringify(result).slice(0, 240); } catch { return 'result'; }
  }

  function toolStatusIcon(status) {
    if (status === 'running' || status === 'pending' || status === 'requesting') {
      return '<span class="ai-tool-ico"><span class="ai-tool-spinner" aria-hidden="true"></span></span>';
    }
    if (status === 'done') return '<span class="ai-tool-ico"><span class="ai-tool-check" aria-hidden="true">✓</span></span>';
    if (status === 'error' || status === 'denied' || status === 'blocked' || status === 'stopped') {
      return '<span class="ai-tool-ico"><span class="ai-tool-fail" aria-hidden="true">✕</span></span>';
    }
    return '<span class="ai-tool-ico"><span class="ai-tool-wait" aria-hidden="true">•</span></span>';
  }

  function toolEventsHtml(events) {
    if (!Array.isArray(events) || !events.length) return '';
    const rows = events.map((ev) => {
      const status = ev.status || 'pending';
      const running = status === 'running' || status === 'pending' || status === 'requesting';
      const isRun = !!ev.command || ev.name === 'run';
      const approval = ev.approval === 'requesting'
        ? 'awaiting approval'
        : ev.approval === 'denied'
          ? 'denied by user'
          : ev.approval === 'blocked'
            ? 'blocked'
            : ev.approval === 'approved'
              ? 'approved'
              : '';
      let label = isRun ? (running ? 'Running command' : status === 'done' ? 'Command finished' : 'Command failed') : String(ev.name || 'tool');
      if (!isRun && running) label = `Running ${label}…`;
      if (ev.error && status === 'error') label = isRun ? `Command failed${ev.exitCode != null ? ` · exit ${ev.exitCode}` : ''}` : `${ev.name || 'tool'} failed`;
      if (status === 'denied') label = `${ev.name || 'tool'} denied`;
      if (status === 'stopped') label = `${ev.name || 'tool'} stopped`;
      const briefParts = [];
      if (running && approval === 'awaiting approval') briefParts.push('awaiting approval');
      if (!running && ev.command) briefParts.push(String(ev.command));
      else if (!running && ev.error) briefParts.push(String(ev.error));
      else if (!running && ev.resultSummary) briefParts.push(String(ev.resultSummary));
      else if (!running && ev.args && typeof ev.args.url === 'string') briefParts.push(ev.args.url);
      else if (!running && approval) briefParts.push(approval);
      const brief = briefParts.join(' · ').replace(/\s+/g, ' ').slice(0, 120);
      const args = (() => { try { return JSON.stringify(ev.args || {}); } catch { return '{}'; } })();
      const body = [];
      if (ev.command) {
        body.push(`<div><span class="ai-tool-k">Command</span><pre class="ai-tool-command">${esc(ev.command)}</pre></div>`);
      }
      if (ev.name && ev.name !== 'run') {
        body.push(`<div><span class="ai-tool-k">Arguments</span><pre class="ai-tool-args">${esc(args.slice(0, 1200))}</pre></div>`);
      }
      if (ev.output != null && ev.output !== '') {
        body.push(`<div><span class="ai-tool-k">Output</span><pre class="ai-tool-output">${esc(String(ev.output).slice(0, 6000))}</pre></div>`);
      } else if (ev.resultSummary) {
        body.push(`<div><span class="ai-tool-k">Result</span><pre class="ai-tool-output">${esc(String(ev.resultSummary).slice(0, 1200))}</pre></div>`);
      }
      if (ev.liveOutput) {
        body.push(`<div><span class="ai-tool-k">Live output</span><pre class="ai-tool-live">${esc(String(ev.liveOutput).slice(0, 1200))}</pre></div>`);
      }
      if (ev.error) {
        body.push(`<div><span class="ai-tool-k">Error</span><pre class="ai-tool-error">${esc(String(ev.error).slice(0, 1200))}</pre></div>`);
      }
      if (ev.truncated) body.push('<div class="muted">Output truncated at 1 MB</div>');
      if (!body.length) body.push('<div class="muted">No details</div>');
      return `
        <details class="ai-tool-card" data-tool-id="${esc(ev.id || '')}" data-tool-status="${esc(status)}"${ev.expanded ? ' open' : ''}>
          <summary class="ai-tool-summary">
            ${toolStatusIcon(status)}
            <span class="ai-tool-label">${esc(label)}</span>
            <span class="ai-tool-brief">${esc(brief)}</span>
            <svg class="ico ai-tool-chev"><use href="#i-chevron"/></svg>
          </summary>
          <div class="ai-tool-body">${body.join('')}</div>
        </details>`;
    }).join('');
    return `<div class="ai-tools" aria-label="Tool activity">${rows}</div>`;
  }

  const REASONING_MAX_CHARS = 16000;
  const REASONING_PREVIEW_CHARS = 80;

  function reasoningSegments(message) {
    if (!message) return [];
    if (Array.isArray(message.reasoningSegments) && message.reasoningSegments.length) return message.reasoningSegments;
    // Backward compat: old messages only have `reasoning` string.
    if (message.reasoning) {
      message.reasoningSegments = [{
        text: String(message.reasoning),
        startedAt: message.at || Date.now(),
        endedAt: message.at || Date.now(),
        durationMs: 0,
        collapsed: true,
        userToggled: false
      }];
      return message.reasoningSegments;
    }
    return [];
  }

  function openReasoningSegment(message) {
    if (!message) return null;
    if (!Array.isArray(message.reasoningSegments)) message.reasoningSegments = [];
    const segs = message.reasoningSegments;
    const last = segs[segs.length - 1];
    if (last && last.open) return last;
    const seg = { text: '', startedAt: Date.now(), endedAt: 0, durationMs: 0, collapsed: false, userToggled: false, open: true, id: `rs_${Date.now().toString(36)}_${segs.length}` };
    segs.push(seg);
    return seg;
  }

  function closeReasoningSegment(message, { forceCollapse = true } = {}) {
    if (!message || !Array.isArray(message.reasoningSegments)) return;
    const last = message.reasoningSegments[message.reasoningSegments.length - 1];
    if (!last || !last.open) return;
    last.open = false;
    last.endedAt = Date.now();
    last.durationMs = Math.max(0, (last.endedAt - (last.startedAt || last.endedAt)));
    if (forceCollapse && !last.userToggled && runtime.prefs.keepThinkingExpanded !== true) {
      last.collapsed = true;
    }
  }

  function appendReasoningDelta(message, piece) {
    if (!message || !piece) return;
    const seg = openReasoningSegment(message);
    seg.text += piece;
    if (seg.text.length > REASONING_MAX_CHARS) {
      const cut = seg.text.length - REASONING_MAX_CHARS;
      seg.text = '…(earlier thinking truncated)\n' + seg.text.slice(-REASONING_MAX_CHARS);
      seg.truncated = true;
      void cut;
    }
    // Keep legacy concatenated field for working strip / compat.
    message.reasoning = (message.reasoning || '') + piece;
    if (message.reasoning.length > REASONING_MAX_CHARS * 2) {
      message.reasoning = message.reasoning.slice(-REASONING_MAX_CHARS * 2);
    }
  }

  function finalizeReasoningSegments(message) {
    closeReasoningSegment(message, { forceCollapse: true });
  }

  function reasoningElapsedLabel(seg, now = Date.now()) {
    const ms = seg.open ? Math.max(0, now - (seg.startedAt || now)) : Math.max(0, Number(seg.durationMs) || 0);
    if (ms < 1000) return `${Math.max(0, Math.round(ms / 100)) / 10}s`;
    return `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)}s`;
  }

  function reasoningSummaryText(seg, { live = false } = {}) {
    const chars = (seg.text || '').length;
    const elapsed = reasoningElapsedLabel(seg);
    if (live) return `Thinking… · ${elapsed} · ${chars.toLocaleString()} chars`;
    const dur = Math.max(1, Math.round((Number(seg.durationMs) || 0) / 1000));
    return `Thought for ${dur}s · ${chars.toLocaleString()} chars · tap to view`;
  }

  function reasoningPreview(seg) {
    const raw = String(seg.text || '').replace(/\s+/g, ' ').trim();
    if (!raw) return 'Thinking process';
    return raw.slice(0, REASONING_PREVIEW_CHARS) + (raw.length > REASONING_PREVIEW_CHARS ? '…' : '');
  }

  function reasoningHtml(message) {
    if (runtime.prefs.thinking === false) return '';
    if (!message) return '';
    const segs = reasoningSegments(message);
    if (!segs.length) return '';
    return segs.map((seg, idx) => {
      const live = !!(message.streaming && seg.open);
      const collapsed = live ? false : (seg.collapsed !== false);
      const summary = live ? reasoningSummaryText(seg, { live: true }) : reasoningSummaryText(seg, { live: false });
      const preview = !live && collapsed ? ` <span class="ai-think-preview">${esc(reasoningPreview(seg))}</span>` : '';
      return `<details class="ai-reason ai-think${live ? ' is-live' : ''}" data-reason-seg="${idx}"${collapsed && !live ? '' : ' open'}>
        <summary><span class="ai-think-glyph">✧</span> <span class="ai-think-label">${esc(summary)}</span>${preview}</summary>
        <div class="ai-think-body"><pre>${esc(seg.text || '')}</pre></div>
      </details>`;
    }).join('');
  }

  function assistantMessageHtml(message, isLast, session = active()) {
    const hasText = !!message.text;
    const body = hasText
      ? md(message.text)
      : message.streaming && message.kind !== 'terminal'
        ? typingHtml()
        : '';
    const reasoning = reasoningHtml(message);
    const tools = toolEventsHtml(message.toolEvents);
    const error = message.error
      ? `<div class="ai-error">${esc(String(message.error).slice(0, 700))}${message.setupCli
          ? `<button type="button" class="btn primary sm" data-setup-cli="${esc(message.setupCli)}" style="margin-top:8px">Set up ${esc(message.setupName || 'CLI')}</button>`
          : ''}</div>`
      : '';
    const stopped = message.stopped ? '<span class="ai-stopped">stopped</span>' : '';
    const modelName = message.provider ? `${providerLabel(message.provider)} · ${message.model || ''}` : '';
    const switchedNote = message.modelSwitchedFrom
      ? `<span class="harness-tag" style="margin-left:6px" title="Was ${esc(message.modelSwitchedFrom)}">auto-switched</span>`
      : '';

    return `
      <div class="ai-msg assistant" data-mid="${esc(message.id)}"${message.streaming ? ' data-streaming="1"' : ''}>
        <div class="ai-msg-head">
          <span class="ai-avatar">AI</span>
          <span class="ai-model">${esc(modelName)}${switchedNote}</span>
        </div>
        ${processHtml(message)}
        ${tools}
        ${reasoning}
        <div class="ai-bubble md" data-bubble>${body}${error}</div>
        ${usageBarHtml(message, session)}
        <div class="ai-msg-foot">
          <span class="ai-meta">${esc(timeLabel(message.at))}${stopped ? ' · stopped' : ''}</span>
          <span class="ai-actions">
            ${hasText ? `<button type="button" class="ai-mini" data-copy-msg="${esc(message.id)}">Copy</button>` : ''}
            ${hasText ? `<button type="button" class="ai-mini" data-remember-msg="${esc(message.id)}">Remember</button>` : ''}
            ${isLast && !runtime.busy && !message.streaming && message.kind !== 'terminal' ? `<button type="button" class="ai-mini" data-regen="${esc(message.id)}">Regenerate</button>` : ''}
          </span>
        </div>
      </div>`;
  }

  function typingHtml() {
    return '<span class="ai-typing" aria-label="Assistant is typing"><i></i><i></i><i></i></span>';
  }

  function renderComposer() {
    const btn = $('#aiChatSend');
    const input = $('#aiChatInput');
    if (btn) {
      btn.dataset.mode = runtime.busy ? 'stop' : 'send';
      btn.setAttribute('aria-label', runtime.busy ? 'Stop generating' : 'Send message');
      btn.innerHTML = `<svg class="ico"><use href="#i-${runtime.busy ? 'stop' : 'arrow-up'}"/></svg>`;
    }
    if (input) {
      let saved = null;
      try { saved = window.PDLProviders?.getChatModel?.() || null; } catch { saved = null; }
      input.placeholder = composerPlaceholder(saved);
    }
    const titleEl = $('#topbarChatTitle');
    if (titleEl) {
      const session = active();
      const raw = session?.title ? String(session.title).trim() : '';
      titleEl.textContent = (!raw || raw.toLowerCase() === 'new chat') ? 'New Chat' : raw;
    }
    $('#aiChatWrap')?.classList.toggle('is-busy', runtime.busy);
  }

  function renderContextChip() {
    const name = projectName();
    const topLabel = $('#aiTopProjectLabel');
    if (topLabel) topLabel.textContent = name || 'projects';
    const chip = $('#aiCtxBtn');
    if (!chip) return;
    const on = runtime.prefs.useContext && !!runtime.projectId;
    chip.classList.toggle('is-active', on);
    chip.title = on ? `Project context attached: ${name}` : 'Attach project files as context';
    const label = $('#aiCtxLabel');
    if (label) label.textContent = name || 'No project';
    chip.classList.toggle('needs-setup', !runtime.projectId);
  }

  function schedulePaint() {
    if (runtime.renderTimer) return;
    runtime.renderTimer = setTimeout(() => {
      runtime.renderTimer = null;
      paintStreaming();
    }, 50);
  }

  function paintStreaming() {
    const session = active();
    if (!session) return;
    const message = session.messages[session.messages.length - 1];
    if (!message || message.role !== 'assistant' || !message.streaming) {
      renderThread();
      return;
    }
    const node = document.querySelector(`[data-mid="${message.id}"]`);
    const bubble = node?.querySelector('[data-bubble]');
    if (!node || !bubble) { renderThread(); return; }
    bubble.innerHTML = (message.text ? md(message.text) : (message.kind === 'terminal' ? '' : typingHtml()));

    // Reasoning segments (multiple, live)
    if (runtime.prefs.thinking !== false) {
      const segs = reasoningSegments(message);
      // Remove old single-block nodes that don't match segment model if needed
      const existing = Array.from(node.querySelectorAll('.ai-reason.ai-think[data-reason-seg]'));
      // Rebuild if count mismatches (simple/robust)
      if (existing.length !== segs.length) {
        node.querySelectorAll('.ai-reason.ai-think').forEach((el) => el.remove());
        const html = reasoningHtml(message);
        if (html) bubble.insertAdjacentHTML('beforebegin', html);
      } else {
        segs.forEach((seg, idx) => {
          const el = node.querySelector(`.ai-reason.ai-think[data-reason-seg="${idx}"]`);
          if (!el) return;
          const live = !!(message.streaming && seg.open);
          el.classList.toggle('is-live', live);
          if (live) {
            el.open = true;
          } else {
            // respect user toggle; auto-collapsed segments stay collapsed
            if (!seg.userToggled) el.open = !seg.collapsed;
          }
          const label = el.querySelector('.ai-think-label');
          const summary = live ? reasoningSummaryText(seg, { live: true }) : reasoningSummaryText(seg, { live: false });
          if (label) label.textContent = summary;
          const preview = el.querySelector('.ai-think-preview');
          if (!live && (seg.collapsed !== false) && !seg.userToggled) {
            const ptxt = reasoningPreview(seg);
            if (preview) preview.textContent = ptxt;
            else {
              const s = el.querySelector('summary');
              if (s) {
                const span = document.createElement('span');
                span.className = 'ai-think-preview';
                span.textContent = ptxt;
                s.appendChild(span);
              }
            }
          } else if (preview) {
            preview.remove();
          }
          const pre = el.querySelector('pre');
          if (pre) {
            const next = seg.text || '';
            if (pre.textContent !== next) pre.textContent = next;
          }
          if (live) {
            const body = el.querySelector('.ai-think-body');
            if (body) {
              const nearBottom = (body.scrollHeight - body.scrollTop - body.clientHeight) < 40;
              if (nearBottom || !body.dataset.userScrolled) body.scrollTop = body.scrollHeight;
            }
          }
        });
      }
      // After rebuild, apply live scroll for any open live segment
      node.querySelectorAll('.ai-reason.ai-think.is-live .ai-think-body').forEach((body) => {
        const nearBottom = (body.scrollHeight - body.scrollTop - body.clientHeight) < 40;
        if (nearBottom || !body.dataset.userScrolled) body.scrollTop = body.scrollHeight;
      });
    } else {
      node.querySelectorAll('.ai-reason.ai-think').forEach((el) => el.remove());
    }

    // Live process steps (CLI tools, session stages) refresh in place while streaming.
    try {
      const oldProc = node.querySelector('.ai-process');
      if (oldProc && Array.isArray(message.processSteps) && message.processSteps.length) {
        const sig = processSignal(message);
        if (oldProc.getAttribute('data-proc-sig') !== sig) {
          const wrap = document.createElement('div');
          wrap.innerHTML = processHtml(message);
          const fresh = wrap.querySelector('.ai-process');
          if (fresh) {
            fresh.open = oldProc.open || (message.streaming && message.processCollapsed !== true);
            oldProc.replaceWith(fresh);
          }
        }
      }
    } catch { /* process refresh must never break streaming */ }

    renderThreadFooter();
    const scroll = $('#aiChatScroll');
    if (scroll) {
      const nearBottom = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 140;
      if (nearBottom) {
        scroll.scrollTop = scroll.scrollHeight;
        runtime.chatPinnedBottom = true;
      }
    }
  }

  function scrollToBottom(force = false) {
    const scroll = $('#aiChatScroll');
    if (!scroll) return;
    if (!force && !runtime.chatPinnedBottom) return;
    scroll.scrollTop = scroll.scrollHeight;
    runtime.chatPinnedBottom = true;
  }

  function anchorViewport() {
    if (!isChatPaneVisible() || !runtime.chatPinnedBottom) return;
    const scroll = $('#aiChatScroll');
    if (scroll) scroll.scrollTop = scroll.scrollHeight;
  }

  function autoGrow(input) {
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = `${Math.min(140, Math.max(38, input.scrollHeight))}px`;
  }

  /* ---------------- sending / streaming ---------------- */

  function contentForMessage(message, vision = false) {
    const atts = Array.isArray(message?.attachments) ? message.attachments : [];
    if (!atts.length) return String(message?.text || '');
    const parts = [];
    if (message.text) parts.push({ type: 'text', text: String(message.text) });
    for (const att of atts) {
      if (!att) continue;
      if (att.kind === 'image') {
        if (vision && att.dataUrl) parts.push({ type: 'image_url', image_url: { url: att.dataUrl } });
        else parts.push({ type: 'text', text: `[Image attachment "${att.name || 'image'}" omitted: the active model does not support vision.]` });
      } else if (att.kind === 'file') {
        parts.push({ type: 'text', text: `Attached file: ${att.name || 'file'}\n\n${String(att.text || '').slice(0, MAX_TEXT_BYTES)}` });
      }
    }
    if (!parts.length) return String(message?.text || '');
    return parts;
  }

  function mergeHistoryContent(prevContent, nextContent) {
    const toParts = (content) => (Array.isArray(content)
      ? content
      : [{ type: 'text', text: String(content == null ? '' : content) }]);
    if (typeof prevContent === 'string' && typeof nextContent === 'string') return `${prevContent}\n\n${nextContent}`;
    return [...toParts(prevContent), { type: 'text', text: '\n\n' }, ...toParts(nextContent)];
  }

  async function buildHistory(session, { vision = false } = {}) {
    const all = Array.isArray(session?.messages) ? session.messages : [];
    const mem = session?.contextMemory;
    const skip = mem?.summary
      ? Math.max(0, Math.min(Number(mem.compressedCount) || 0, all.length))
      : 0;
    const usable = all.slice(skip).filter((m) => (m.role === 'user' || m.role === 'assistant')
      && (m.text || (Array.isArray(m.attachments) && m.attachments.length)));
    const windowed = usable.slice(-20);
    const merged = [];
    for (const message of windowed) {
      const role = message.role;
      const content = role === 'user' ? contentForMessage(message, vision) : String(message.text || '');
      const prev = merged[merged.length - 1];
      if (prev && prev.role === role) prev.content = mergeHistoryContent(prev.content, content);
      else merged.push({ role, content });
    }
    return merged;
  }

  function browserToolsAvailable() {
    return typeof window !== 'undefined' && window.PDLBrowserAgent && typeof window.PDLBrowserAgent.toolDefinitions === 'function';
  }

  function agentToolsAvailable() {
    return typeof window !== 'undefined' && window.PDLAgentTools && typeof window.PDLAgentTools.toolDefinitions === 'function' && typeof window.PDLAgentTools.executeTool === 'function';
  }

  function availableToolDefinitions() {
    const defs = [];
    if (agentToolsAvailable()) {
      try { defs.push(...window.PDLAgentTools.toolDefinitions()); } catch { /* ignore */ }
    }
    if (browserToolsAvailable()) {
      try { defs.push(...window.PDLBrowserAgent.toolDefinitions()); } catch { /* ignore */ }
    }
    return defs;
  }

  function isAgentToolName(name) {
    if (!agentToolsAvailable()) return false;
    try {
      return window.PDLAgentTools.toolDefinitions().some((tool) => tool && tool.name === name);
    } catch { return false; }
  }

  function systemPrompt(contextBlock, compressedContext = '') {
    const modeInstructions = [];
    if (runtime.prefs.plan) modeInstructions.push('Plan mode is enabled: begin with a short, actionable numbered plan, then provide the answer or implementation.');
    if (runtime.prefs.reasoning === 'low') modeInstructions.push('Use concise reasoning and focus on the answer. Do not reveal hidden chain-of-thought.');
    if (runtime.prefs.reasoning === 'medium') modeInstructions.push('Use balanced reasoning, state key assumptions and trade-offs, but do not reveal hidden chain-of-thought.');
    if (runtime.prefs.reasoning === 'high') modeInstructions.push('Think carefully through edge cases and verify your approach; show only a concise rationale, not hidden chain-of-thought.');
    if (runtime.prefs.auto !== false) modeInstructions.push('Auto mode: choose the response depth and structure that best fits the request.');
    let toolNote = 'Browser tools are not available in this build. Never claim you opened a website or performed any action unless the user context explicitly shows it.';
    const notes = [];
    if (agentToolsAvailable()) {
      const names = window.PDLAgentTools.toolDefinitions().map((tool) => tool.name).join(', ');
      notes.push(`You have project agent tools available: ${names}. Use them when helpful. File paths are confined to the project workspace. Shell/git commands go through permission and dangerous-command gates (dangerous commands always refused). web_fetch is read-only for http(s) URLs. plan_todo stores a local project task plan (use it to break work into steps and track progress). system_info gives safe local app/runtime/tool/provider status (no secrets). If a needed tool is missing, explain how to install it (or use shell_exec/install_package when appropriate) and then test it. Respect permission/approval results: if a tool result says denied/blocked/error, report it honestly and do not pretend the action happened.`);
    }
    if (browserToolsAvailable()) {
      const names = window.PDLBrowserAgent.toolDefinitions().map((tool) => tool.name).join(', ');
      notes.push(`You have browser tools available: ${names}. Use them only when the user asks you to inspect or interact with a website. Starting a browser session and every navigation require explicit user approval; if a tool result says "denied by user" or returns an error, report that honestly and do not pretend the action happened.`);
    }
    if (notes.length) toolNote = notes.join(' ');
    return [
      'You are Quantum AI, the assistant inside Quantum Lab — a free, offline-first Android development environment.',
      'Answer in GitHub-flavored Markdown. Use fenced code blocks with language tags. Be direct, correct, and useful.',
      'When sharing runnable files, use fenced blocks tagged like ```file:relative/path.ext so the app can propose changes.',
      'When a shell command should be executed on the device (for example npm install, npm run build, python3 app.py or apt install), put that command alone in a fenced ```run block. The app shows a Run button that executes it in the on-device Ubuntu terminal.',
      toolNote,
      'Never claim you ran code, changed a file, opened a website, clicked, typed, or took a screenshot unless the tool result or user context explicitly shows it.',
      ...modeInstructions,
      compressedContext || '',
      window.PDLSettings?.contextPrompt?.() || '',
      window.PDLMemory?.buildContext?.({ projectId: runtime.projectId || '' }) || '',
      contextBlock ? `\nProject context follows.\n\n${contextBlock}` : ''
    ].filter(Boolean).join('\n\n');
  }

  async function runChatCommand(command) {
    const line = String(command || '').trim();
    if (!line) return { ok: false, error: 'Usage: /run <command>' };
    if (runtime.busy) return { ok: false, error: 'Still generating. Stop the current response first.' };
    if (!window.PDLTerminal?.runCommand) {
      toast('Native Linux is unavailable');
      return { ok: false, error: 'Native Linux is unavailable' };
    }
    const allowed = await window.PDLSettings?.gateCommand?.(line, { allowAll: !!runtime.prefs.allowAll });
    if (allowed === false) {
      toast('Command blocked by your permission policy');
      return { ok: false, error: 'Command blocked by your permission policy' };
    }
    const session = currentSession();
    session.messages.push({ id: uid('m'), role: 'user', text: 'Run in Ubuntu: `' + line + '`', at: Date.now() });
    autoTitle(session, line);
    touch(session);
    saveSessions();
    render();
    scrollToBottom();

    const assistant = {
      id: uid('m'),
      role: 'assistant',
      text: '',
      at: Date.now(),
      provider: '',
      model: '',
      kind: 'terminal',
      streaming: true,
      toolEvents: [{
        id: uid('tool'),
        name: 'run',
        command: line,
        args: {},
        status: 'running',
        approval: 'approved',
        round: 0,
        expanded: false
      }]
    };
    session.messages.push(assistant);
    render();
    scrollToBottom();

    const ev = assistant.toolEvents[0];
    window.dispatchEvent(new CustomEvent('pdl:navigate', { detail: { view: 'terminal' } }));
    try { window.PDLTerminal?.open(); } catch { /* ignore */ }
    try {
      const result = await window.PDLTerminal.runCommand(line, { echo: true });
      ev.status = result?.code === 0 ? 'done' : 'error';
      ev.exitCode = Number(result?.code) || 0;
      ev.output = String(result?.output == null ? '' : result.output) || '(no output)';
      ev.resultSummary = summarizeToolResult(ev.output);
      if (result?.truncated) ev.truncated = true;
      if (result?.ms) ev.ms = result.ms;
      if (ev.status === 'error') ev.error = `Exit code ${ev.exitCode}`;
    } catch (error) {
      ev.status = 'error';
      ev.error = error && error.message ? error.message : String(error);
      assistant.error = ev.error;
    }
    assistant.streaming = false;
    touch(session);
    saveSessions();
    render();
    scrollToBottom();
    return { ok: !assistant.error, error: assistant.error };
  }

  async function send(rawText) {
    const expanded = window.PDLSettings?.expandSlash?.(rawText);
    const text = String(expanded || '').trim();
    if (!text) return { ok: false, error: 'Type a message first.' };
    if (/^\/run\s+/i.test(text)) {
      return runChatCommand(text.replace(/^\/run\s+/i, ''));
    }
    return generate(text, { appendUser: true });
  }

  const MAX_TOOL_ROUNDS = 6;

  async function generate(text, { appendUser = true } = {}) {
    if (runtime.busy) return { ok: false, error: 'Still generating. Stop the current response first.' };
    runtime.busy = true;
    runtime.chatPinnedBottom = true;
    renderComposer();

    let target = null;
    try { target = await window.PDLProviders.resolveChatTarget(); } catch { target = null; }
    if (!target) {
      runtime.busy = false;
      renderComposer();
      const error = 'No AI provider connected yet. Tap the model pill and connect a free provider (Gemini, Groq, OpenRouter, GitHub Models, Ollama…) with your own key.';
      toast(error);
      openModelPicker();
      return { ok: false, error };
    }

    const session = currentSession();
    if (target?.providerId) {
      session.providerId = target.providerId;
      const agentId = window.QLAgentIcons?.resolveId?.(target.providerId);
      if (agentId) session.agentId = agentId;
    }
    const vision = providerSupportsVision(target.providerId);
    if (appendUser) {
      const attachments = Array.isArray(runtime.attachments) ? runtime.attachments.slice() : [];
      runtime.attachments = [];
      renderAttachPreview();
      const imageCount = attachments.filter((a) => a.kind === 'image').length;
      if (imageCount && !vision) {
        toast(`${providerLabel(target.providerId)} does not support vision — attached images will be omitted.`);
      }
      const userMessage = { id: uid('m'), role: 'user', text, at: Date.now() };
      if (attachments.length) userMessage.attachments = attachments;
      session.messages.push(userMessage);
      autoTitle(session, text);
      touch(session);
      saveSessions();
      maybeCompressContext(session, target);
      render();
      scrollToBottom();
    } else {
      maybeCompressContext(session, target);
    }

    const assistant = {
      id: uid('m'),
      role: 'assistant',
      text: '',
      reasoning: '',
      provider: target.providerId,
      model: target.model,
      createdAt: Date.now(),
      at: Date.now(),
      startedAt: Date.now(),
      durationMs: null,
      usage: null,
      thoughts: 0,
      contextUsage: null,
      streaming: true,
      toolEvents: []
    };
    session.messages.push(assistant);
    upsertProcessStep(assistant, 'prepare', { label: 'Preparing context', status: 'running', detail: target.model || target.providerId || '' });
    saveSessions();
    render();
    scrollToBottom();

    runtime.busy = true;
    runtime.abort = new AbortController();
    renderComposer();
    startWorkingTimer(assistant);

    const cliToolKeys = new Map();
    let cliToolSeq = 0;
    const handleCliProgress = (evt) => {
      if (!evt || typeof evt !== 'object') return;
      if (evt.type === 'session') {
        const label = evt.label || `${providerLabel(target.providerId)} CLI`;
        const detail = clipAction(String(evt.detail || evt.model || ''), 72);
        const patch = { label, detail };
        if (evt.status === 'error') markProcessError(assistant, 'cli_session', patch);
        else if (evt.status === 'done') markProcessDone(assistant, 'cli_session', patch);
        else markProcessRunning(assistant, 'cli_session', patch);
        schedulePaint();
        return;
      }
      if (evt.type === 'tool') {
        const rawId = String(evt.id || `tool_${++cliToolSeq}`);
        let key = cliToolKeys.get(rawId);
        if (!key) {
          cliToolSeq += 1;
          key = `cli_tool_${cliToolSeq}`;
          cliToolKeys.set(rawId, key);
        }
        const name = String(evt.name || 'tool');
        const patch = { label: `Tool: ${name}`, detail: clipAction(String(evt.detail || ''), 72) };
        if (evt.status === 'error') markProcessError(assistant, key, patch);
        else if (evt.status === 'done') markProcessDone(assistant, key, patch);
        else markProcessRunning(assistant, key, patch);
        schedulePaint();
      }
    };

    let contextBlock = '';
    try { contextBlock = await buildProjectContext(); } catch { contextBlock = ''; }
    if (runtime.abort.signal.aborted) {
      finishStream(session, assistant, { stopped: true });
      return { ok: false, error: 'Stopped.' };
    }

    const history = await buildHistory(session, { vision });
    const loopMessages = history.map((m) => ({ role: m.role, content: m.content }));
    const tools = availableToolDefinitions();
    const thinkingEnabled = runtime.prefs.thinking !== false;
    const compressedContext = contextMemoryBlock(session);
    let limitReached = false;
    markProcessDone(assistant, 'prepare', { detail: [runtime.projectId ? 'project context' : null, window.PDLMemory?.list?.()?.length ? 'memory' : null].filter(Boolean).join(' · ') || 'ready' });
    upsertProcessStep(assistant, 'connect', { label: 'Waiting for first token', status: 'running', detail: `${providerLabel(target.providerId)} · ${target.model || ''}` });

    try {
      for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
        if (runtime.abort.signal.aborted) {
          finishStream(session, assistant, { stopped: true });
          return { ok: false, error: 'Stopped.' };
        }

        const textBeforeRound = assistant.text;
        let roundDelta = false;
        let separatorAdded = false;
        let roundThoughtStarted = false;
        const result = await window.PDLProviders.streamComplete({
          providerId: target.providerId,
          model: target.model,
          system: systemPrompt(contextBlock, compressedContext),
          messages: loopMessages,
          maxTokens: 4096,
          temperature: 0.45,
          tools,
          effort: runtime.prefs.effort || 'default',
          reasoning: runtime.prefs.reasoning || 'auto',
          thinking: thinkingEnabled,
          signal: runtime.abort.signal,
          onProgress: handleCliProgress,
          onDelta: (piece, meta = {}) => {
            if (!piece) return;
            // Process expo: first incoming delta means connection is alive.
            const procConnect = (assistant.processSteps || []).find((s) => s.key === 'connect');
            if (procConnect && procConnect.status === 'running') {
              markProcessDone(assistant, 'connect', { detail: `${providerLabel(target.providerId)} · ${target.model || ''}` });
            }
            if (meta.reasoning) {
              if (thinkingEnabled) {
                const hadOpen = !!(assistant.reasoningSegments && assistant.reasoningSegments.length && assistant.reasoningSegments[assistant.reasoningSegments.length - 1].open);
                if (!hadOpen) {
                  roundThoughtStarted = true;
                  assistant.thoughts = (Number(assistant.thoughts) || 0) + 1;
                }
                markProcessRunning(assistant, 'thinking', { label: 'Thinking', detail: 'live reasoning' });
                appendReasoningDelta(assistant, piece);
              }
            } else {
              // Answer/text delta: close any open thinking segment (auto-collapse).
              if (thinkingEnabled) closeReasoningSegment(assistant, { forceCollapse: true });
              const thinkStep = (assistant.processSteps || []).find((st) => st.key === 'thinking' && st.status === 'running');
              if (thinkStep) markProcessDone(assistant, 'thinking', { detail: `${assistant.thoughts || 1} thought${(assistant.thoughts || 1) === 1 ? '' : 's'}` });
              markProcessRunning(assistant, 'writing', { label: 'Writing response' });
              if (!roundDelta && textBeforeRound) {
                assistant.text += '\n\n';
                separatorAdded = true;
              }
              roundDelta = true;
              assistant.text += piece;
            }
            schedulePaint();
          }
        });

        if (result) {
          const roundUsage = normalizeUsage(result.usage);
          if (roundUsage) assistant.usage = accumulateUsage(assistant.usage, roundUsage);
          if (result.reasoning && thinkingEnabled && !assistant.reasoning) {
            // Non-streamed reasoning (full result only): store as a single segment.
            appendReasoningDelta(assistant, result.reasoning);
            closeReasoningSegment(assistant, { forceCollapse: true });
            if (!assistant.thoughts) assistant.thoughts = 1;
          }
          if (result.fallbackFrom) assistant.fallbackFrom = result.fallbackFrom;
          if (result.modelSwitchedFrom) {
            assistant.modelSwitchedFrom = result.modelSwitchedFrom;
            if (result.model) assistant.model = result.model;
          }
          if (result.text && assistant.text === textBeforeRound) {
            // Text arrived only in final result (no deltas) — close any open reasoning first.
            if (thinkingEnabled) closeReasoningSegment(assistant, { forceCollapse: true });
            if (assistant.text) assistant.text += '\n\n';
            assistant.text += result.text;
            schedulePaint();
          }
        }
        void separatorAdded;

        const calls = Array.isArray(result?.toolCalls) ? result.toolCalls : [];
        // End of this round's reasoning (tool boundary or final answer).
        if (thinkingEnabled) closeReasoningSegment(assistant, { forceCollapse: true });
        if (!calls.length) break;

        loopMessages.push({
          role: 'assistant',
          content: result?.text || '',
          toolCalls: calls
        });

        const events = calls.map((tc, index) => {
          const ev = {
            id: tc.id || `call_${round}_${index}`,
            name: tc.name || '',
            args: tc.args || {},
            status: 'pending',
            approval: 'pending',
            round
          };
          assistant.toolEvents.push(ev);
          return ev;
        });
        renderThread();
        saveSessions();
        scrollToBottom();

        for (let i = 0; i < calls.length; i += 1) {
          const tc = calls[i];
          const ev = events[i];
          if (runtime.abort.signal.aborted) {
            ev.status = 'stopped';
            ev.approval = 'stopped';
            ev.error = 'stopped';
            renderThread();
            finishStream(session, assistant, { stopped: true });
            return { ok: false, error: 'Stopped.' };
          }

          ev.status = 'running';
          ev.approval = 'requesting';
          renderThread();
          scrollToBottom();

          let toolResult;
          const toolName = String(tc?.name || '');
          const toolStepKey = `tool_${ev.id}`;
          const toolDetail = tc.args?.command || tc.args?.url || tc.args?.path || tc.args?.action || tc.args?.package || tc.args?.text || '';
          upsertProcessStep(assistant, toolStepKey, { label: `Tool: ${toolName}`, status: 'running', detail: clipAction(toolDetail, 60) });
          schedulePaint();
          const useAgentTool = isAgentToolName(toolName);
          const useBrowserTool = !useAgentTool && browserToolsAvailable();
          if (useAgentTool) {
            try {
              toolResult = await window.PDLAgentTools.executeTool(toolName, tc.args || {}, {
                providerId: target.providerId,
                agentName: 'Quantum AI',
                allowAll: !!runtime.prefs.allowAll,
                preset: window.PDLSettings?.getPermissionPreset?.(),
                projectId: runtime.projectId || window.PDLVault?.loadSettings?.()?.lastProject || '',
                signal: runtime.abort?.signal || null
              });
            } catch (error) {
              toolResult = { ok: false, error: error?.message || String(error) };
            }
          } else if (useBrowserTool) {
            try {
              toolResult = await window.PDLBrowserAgent.executeTool(toolName, tc.args || {}, {
                providerId: target.providerId,
                agentName: 'Quantum AI',
                allowAll: !!runtime.prefs.allowAll
              });
            } catch (error) {
              toolResult = { ok: false, error: error?.message || String(error) };
            }
          } else {
            toolResult = { ok: false, error: `Tool unavailable: ${toolName || 'unknown'}` };
          }

          if (runtime.abort.signal.aborted) {
            ev.status = 'stopped';
            ev.approval = 'stopped';
            ev.error = 'stopped';
            ev.resultSummary = 'stopped';
          } else if (toolResult && toolResult.error === 'denied by user') {
            ev.status = 'denied';
            ev.approval = 'denied';
            ev.error = 'denied by user';
            ev.resultSummary = 'denied by user';
          } else if (toolResult && toolResult.ok === false) {
            const msg = toolResult.error || 'tool failed';
            ev.status = 'error';
            ev.approval = /blocked/i.test(msg) ? 'blocked' : 'approved';
            ev.error = msg;
            ev.resultSummary = summarizeToolResult(toolResult);
          } else {
            ev.status = 'done';
            ev.approval = 'approved';
            ev.resultSummary = summarizeToolResult(toolResult);
          }

          {
            const tStepKey = `tool_${ev.id}`;
            if (ev.status === 'done') markProcessDone(assistant, tStepKey, { detail: clipAction(ev.resultSummary || 'done', 60) });
            else if (ev.status === 'denied') markProcessError(assistant, tStepKey, { label: `Tool: ${toolName} (denied)`, detail: 'denied by user' });
            else if (ev.status === 'stopped') markProcessError(assistant, tStepKey, { label: `Tool: ${toolName} (stopped)`, detail: 'stopped' });
            else markProcessError(assistant, tStepKey, { label: `Tool: ${toolName} (failed)`, detail: clipAction(ev.error || 'failed', 60) });
            schedulePaint();
          }

          loopMessages.push({
            role: 'tool',
            toolCallId: tc.id || ev.id,
            name: tc.name,
            result: toolResult
          });
          renderThread();
          saveSessions();
          scrollToBottom();

          if (runtime.abort.signal.aborted) {
            finishStream(session, assistant, { stopped: true });
            return { ok: false, error: 'Stopped.' };
          }
        }

        if (round === MAX_TOOL_ROUNDS - 1) {
          limitReached = true;
          break;
        }
      }

      if (!assistant.text && !assistant.reasoning) {
        assistant.error = limitReached
          ? `Reached the ${MAX_TOOL_ROUNDS}-round browser tool limit before a final answer.`
          : 'The provider returned an empty response. Try another free model.';
      }
      finishStream(session, assistant, {});
      return { ok: !assistant.error, text: assistant.text, error: assistant.error };
    } catch (error) {
      if (error && error.name === 'AbortError') {
        finishStream(session, assistant, { stopped: true });
        return { ok: false, error: 'Stopped.' };
      }
      const raw = error?.message || 'Request failed. Check the key, model, and network.';
      assistant.error = window.PDLCliBridge?.sanitizeCliError?.(raw) || raw;
      if (error?.setupRequired) {
        assistant.setupCli = error.cliId || '';
        assistant.setupName = error.cliName || 'CLI';
      }
      finishStream(session, assistant, {});
      return { ok: false, error: assistant.error };
    }
  }

  function finishStream(session, assistant, { stopped = false } = {}) {
    if (runtime.renderTimer) {
      clearTimeout(runtime.renderTimer);
      runtime.renderTimer = null;
    }
    stopWorkingTimer();
    // Close any open thinking segment and auto-collapse (unless user toggled).
    try { finalizeReasoningSegments(assistant); } catch { /* ignore */ }
    const endedAtNow = Date.now();
    if (assistant.durationMs == null) {
      assistant.durationMs = Math.max(0, endedAtNow - (assistant.startedAt || endedAtNow));
    }
    try {
      const steps = Array.isArray(assistant.processSteps) ? assistant.processSteps : [];
      for (const st of steps) {
        if (st && st.status === 'running') {
          if (st.key === 'writing' && assistant.text) markProcessDone(assistant, 'writing', { detail: 'response ready' });
          else if (st.key === 'thinking') markProcessDone(assistant, 'thinking', { detail: `${assistant.thoughts || 0} thought${(assistant.thoughts || 0) === 1 ? '' : 's'}` });
          else if (st.key === 'connect') markProcessDone(assistant, 'connect', { detail: assistant.text || assistant.reasoning ? 'connected' : 'no response' });
          else if (stopped) markProcessError(assistant, st.key, { detail: 'stopped' });
          else markProcessDone(assistant, st.key);
        }
      }
      if (assistant.error && !stopped) upsertProcessStep(assistant, 'done', { label: 'Error', status: 'error', detail: String(assistant.error).slice(0, 60) });
      else if (stopped) upsertProcessStep(assistant, 'done', { label: 'Stopped', status: 'error', detail: formatDuration(assistant.durationMs || 0) });
      else upsertProcessStep(assistant, 'done', { label: 'Done', status: 'done', detail: formatDuration(assistant.durationMs || 0) });
    } catch { /* ignore */ }
    assistant.streaming = false;
    assistant.stopped = !!stopped;
    assistant.at = Date.now();
    if (assistant.provider || assistant.model) {
      assistant.contextUsage = contextUsage({ providerId: assistant.provider, model: assistant.model }, session);
    }
    if (stopped && !assistant.text && !assistant.reasoning) {
      assistant.error = 'Generation stopped before any text arrived.';
    }
    if (!assistant.error && !stopped && assistant.text) {
      const lastUser = [...session.messages].reverse().find((m) => m.role === 'user');
      window.PDLMemory?.captureChatTurn?.(lastUser?.text || '', assistant.text, { projectId: runtime.projectId || '' });
    }
    touch(session);
    runtime.busy = false;
    runtime.abort = null;
    saveSessions();
    render();
    scrollToBottom();
    window.dispatchEvent(new CustomEvent('pdl:assistant-complete', { detail: { text: assistant.text, error: assistant.error || '' } }));
    window.dispatchEvent(new CustomEvent('pdl:refresh-ai'));
  }

  function stop() {
    if (runtime.abort) {
      try { runtime.abort.abort(); } catch { /* ignore */ }
    }
    try {
      if (window.PDLBrowserAgent && typeof window.PDLBrowserAgent.state === 'function' && window.PDLBrowserAgent.state().active) {
        window.PDLBrowserAgent.stop();
      }
    } catch { /* ignore */ }
  }

  async function regenerate(messageId) {
    if (runtime.busy) return;
    const session = active();
    if (!session) return;
    const messages = session.messages;
    const index = messages.findIndex((m) => m.id === messageId && m.role === 'assistant');
    if (index < 0) return;
    let user = null;
    for (let i = index - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'user') { user = messages[i]; break; }
    }
    if (!user) return;
    if (session.contextMemory && index < (Number(session.contextMemory.compressedCount) || 0)) {
      delete session.contextMemory;
      delete session.contextMemoryExpanded;
    }
    messages.splice(index);
    saveSessions();
    render();
    await generate(user.text, { appendUser: false });
  }

  /* ---------------- sheets ---------------- */

  function toast(message) {
    if (window.PDLNotify) window.PDLNotify(message);
  }

  function openSheet(title, html) {
    if (window.PDLShell?.openSheet) window.PDLShell.openSheet(title, html);
  }

  function closeSheet() {
    if (window.PDLShell?.closeSheet) window.PDLShell.closeSheet();
  }

  async function selectAgentChip(chipId) {
    const def = AGENT_CHIPS.find((item) => item.id === chipId);
    if (!def) return;
    const status = agentChipStatus(def);
    if (status !== 'ready') {
      if (def.harness) {
        if (window.QLHarnesses?.signInHarness) window.QLHarnesses.signInHarness(def.providerId);
        else window.QLHarnesses?.openHarnessesSheet?.();
      } else if (window.PDLStudios?.openProviderSheet) {
        window.PDLStudios.openProviderSheet(def.providerId);
      } else {
        openModelPicker();
      }
      return;
    }
    let state = null;
    try { state = window.PDLProviders?.getProviderState?.(def.providerId) || null; } catch { state = null; }
    let meta = null;
    try { meta = window.PDLProviders?.getProviderMeta?.(def.providerId) || null; } catch { meta = null; }
    const saved = window.PDLProviders?.getChatModel?.() || null;
    const same = saved && saved.providerId === def.providerId;
    const model = (same && saved.model)
      || state?.customModel
      || state?.models?.[0]?.id
      || meta?.models?.[0]?.id
      || 'default';
    try { window.PDLProviders?.saveChatModel?.(def.providerId, model); } catch { /* ignore */ }
    const session = active();
    if (session) {
      session.agentId = def.id;
      session.providerId = def.providerId;
      saveSessions();
    }
    const input = $('#aiChatInput');
    if (input && !runtime.busy) input.placeholder = `Reply to ${model}...`;
    const composerModelText = $('#aiComposerModelText');
    if (composerModelText) composerModelText.textContent = model;
    toast(`${def.name} · ${model}`);
    render();
  }

  async function openModelPicker() {
    const connected = await window.PDLProviders.getConnectedProviders();
    const saved = window.PDLProviders.getChatModel();
    const connectedIds = new Set(connected.map((p) => p.id));

    const connectedHtml = connected.length ? connected.map((provider) => {
      const models = [...(provider.models || [])];
      if (provider.customModel && !models.some((m) => m.id === provider.customModel)) {
        models.unshift({ id: provider.customModel, label: provider.customModel, ctx: 'custom', free: true });
      }
      const activeModel = saved && saved.providerId === provider.id ? saved.model : null;
      return `
        <div class="picker-group">
          <div class="picker-prov">
            <span class="picker-dot ok"></span>
            <strong>${esc(provider.name)}</strong>
            <span class="picker-tier">${esc(provider.tierLabel)}</span>
            <span style="margin-left:auto;display:flex;gap:4px">
              <button type="button" class="ai-mini" data-prov-toggle="${esc(provider.id)}">${window.PDLProviders.isEnabled?.(provider.id) !== false ? 'On' : 'Off'}</button>
              <button type="button" class="ai-mini" data-prov-signout="${esc(provider.id)}">Log out</button>
              <button type="button" class="ai-mini" data-prov-switch="${esc(provider.id)}">Switch</button>
            </span>
          </div>
          <div class="picker-models">
            ${models.map((model) => `
              <button type="button" class="picker-model${activeModel === model.id ? ' is-active' : ''}" data-pick-model="${esc(provider.id)}::${esc(encodeURIComponent(model.id))}">
                <span>${esc(model.label)}</span>
                <small>${esc(model.ctx)} · ${model.free ? 'free' : 'paid'}</small>
              </button>`).join('')}
          </div>
        </div>`;
    }).join('') : '<p class="fine">No provider connected yet. Pick one below — each link opens the free key page.</p>';

    const freeProviders = window.PDLProviders.PROVIDERS.filter((p) => !connectedIds.has(p.id) && p.tier !== 'paid');
    const paidProviders = window.PDLProviders.PROVIDERS.filter((p) => !connectedIds.has(p.id) && p.tier === 'paid');

    const providerRow = (provider) => `<button type="button" class="picker-connect" ${provider.isHarness ? `data-connect-harness="${esc(provider.id)}"` : `data-connect="${esc(provider.id)}"`}>
        <span class="picker-connect-main">
          <strong>${esc(provider.name)}</strong>
          <small>${provider.isHarness ? 'Sign in in the browser — no API key' : esc(provider.pricing)}</small>
        </span>
        <span class="picker-tier">${provider.isHarness ? 'Sign in' : esc(provider.tierLabel)}</span>
      </button>`;

    let recent = [];
    try { recent = JSON.parse(localStorage.getItem('ql.chat.recentModels.v1') || '[]'); if (!Array.isArray(recent)) recent = []; } catch { recent = []; }
    const recentHtml = recent.slice(0,5).map((r) => {
      const pid = String(r.providerId || ''); const mid = String(r.model || ''); if (!pid || !mid) return '';
      return `<button type="button" class="picker-model${saved && saved.providerId===pid && saved.model===mid ? ' is-active' : ''}" data-pick-model="${esc(pid)}::${esc(encodeURIComponent(mid))}">
        <span>${esc(mid)}</span><small>${esc(pid)} · recent</small>
      </button>`;
    }).filter(Boolean).join('');

    openSheet('Choose model', `
      <p class="lede">Sign in via browser or connect a free API key. Everything stays encrypted on-device.</p>
      <input id="modelPickerSearch" type="text" placeholder="Search models/providers..." style="width:100%;margin:8px 0 10px;padding:10px 12px;border-radius:10px;border:1px solid var(--line,#333);background:var(--bg2,#111);color:inherit" />
      <button type="button" class="btn primary full" data-open-harnesses style="margin-bottom:12px">AI Logins &amp; Browser Auth (Gmail, Codex, Claude)</button>
      ${recentHtml ? `<div class="picker-section">Recent</div><div class="picker-models" id="modelPickerRecent">${recentHtml}</div>` : ''}
      <div class="picker-section">Connected providers</div>
      <div id="modelPickerConnected">${connectedHtml}</div>
      <div class="picker-section">Free providers to connect</div>
      <div id="modelPickerFree">${freeProviders.map(providerRow).join('')}</div>
      ${paidProviders.length ? `
        <div class="picker-section">Paid (optional)</div>
        <div id="modelPickerPaid">${paidProviders.map(providerRow).join('')}</div>` : ''}
      <button type="button" class="btn ghost full" data-open-providers>Manage all providers &amp; keys</button>
    `);

    const body = $('#sheetBody');
    if (!body) return;
    const search = body.querySelector('#modelPickerSearch');
    if (search) {
      search.addEventListener('input', () => {
        const q = String(search.value || '').trim().toLowerCase();
        body.querySelectorAll('.picker-model, .picker-connect, .picker-group').forEach((el) => {
          const txt = String(el.textContent || '').toLowerCase();
          el.style.display = !q || txt.includes(q) ? '' : 'none';
        });
      });
    }
    body.onclick = async (event) => {
      if (event.target.closest('[data-open-harnesses]')) {
        window.QLHarnesses?.openHarnessesSheet?.();
        return;
      }
      const provToggle = event.target.closest('[data-prov-toggle]');
      if (provToggle) {
        const id = provToggle.dataset.provToggle;
        window.PDLProviders.setEnabled(id, window.PDLProviders.isEnabled(id) === false);
        openModelPicker();
        return;
      }
      const provOut = event.target.closest('[data-prov-signout]');
      if (provOut) {
        await window.PDLProviders.signOutProvider(provOut.dataset.provSignout);
        toast('Signed out');
        openModelPicker();
        return;
      }
      const provSwitch = event.target.closest('[data-prov-switch]');
      if (provSwitch) {
        await window.PDLProviders.signOutProvider(provSwitch.dataset.provSwitch);
        closeSheet();
        window.PDLStudios.openProviderSheet(provSwitch.dataset.provSwitch);
        toast('Sign in with the other account');
        return;
      }
      const pick = event.target.closest('[data-pick-model]');
      if (pick) {
        const [providerId, encodedModel] = pick.dataset.pickModel.split('::');
        const model = decodeURIComponent(encodedModel || '');
        window.PDLProviders.saveChatModel(providerId, model);
        try {
          const key = 'ql.chat.recentModels.v1';
          let rec = JSON.parse(localStorage.getItem(key) || '[]');
          if (!Array.isArray(rec)) rec = [];
          rec = [{ providerId, model, at: Date.now() }, ...rec.filter((r) => !(r && r.providerId === providerId && r.model === model))].slice(0, 8);
          localStorage.setItem(key, JSON.stringify(rec));
        } catch {}
        closeSheet();
        toast(`${providerLabel(providerId)} · ${model}`);
        render();
        return;
      }
      const connect = event.target.closest('[data-connect]');
      if (connect) {
        const providerId = connect.dataset.connect;
        closeSheet();
        window.PDLStudios.openProviderSheet(providerId);
        return;
      }
      const harness = event.target.closest('[data-connect-harness]');
      if (harness) {
        const providerId = harness.dataset.connectHarness;
        closeSheet();
        if (window.QLHarnesses?.signInHarness) window.QLHarnesses.signInHarness(providerId);
        else toast('Browser sign-in is available in the Android APK.');
        return;
      }
      if (event.target.closest('[data-open-providers]')) {
        closeSheet();
        window.dispatchEvent(new CustomEvent('pdl:navigate', { detail: { view: 'profile' } }));
      }
    };
  }

  function cycleEffort() {
    const current = EFFORT_LEVELS.includes(runtime.prefs.effort) ? runtime.prefs.effort : 'default';
    runtime.prefs.effort = EFFORT_LEVELS[(EFFORT_LEVELS.indexOf(current) + 1) % EFFORT_LEVELS.length];
    savePrefs();
    renderAssistantControls();
    toast(`Effort: ${runtime.prefs.effort}`);
  }

  function openEffortPicker() {
    const options = [
      ['default', 'Default', 'Provider default'],
      ['low', 'Low', 'Fast, concise reasoning'],
      ['medium', 'Medium', 'Balanced reasoning budget'],
      ['high', 'High', 'Deeper reasoning for hard tasks']
    ];
    const current = EFFORT_LEVELS.includes(runtime.prefs.effort) ? runtime.prefs.effort : 'default';
    openSheet('Reasoning effort', `
      <p class="lede">Effort is passed to providers that support reasoning budgets (for example OpenAI-compatible reasoning_effort or Gemini thinking budget).</p>
      <div class="picker-models">
        ${options.map(([id, label, sub]) => `<button type="button" class="picker-model${current === id ? ' is-active' : ''}" data-effort-level="${id}"><span>${label}</span><small>${sub}</small></button>`).join('')}
      </div>
    `);
    const body = $('#sheetBody');
    if (!body) { cycleEffort(); return; }
    body.onclick = (event) => {
      const button = event.target.closest('[data-effort-level]');
      if (!button) return;
      runtime.prefs.effort = EFFORT_LEVELS.includes(button.dataset.effortLevel) ? button.dataset.effortLevel : 'default';
      savePrefs();
      closeSheet();
      renderAssistantControls();
    };
  }

  function openReasoningPicker() {
    openSheet('Reasoning level', `
      <p class="lede">Choose how much planning guidance Quantum AI should use. This does not expose private chain-of-thought.</p>
      <div class="picker-models">
        ${['auto', 'low', 'medium', 'high'].map((level) => `<button type="button" class="picker-model${runtime.prefs.reasoning === level ? ' is-active' : ''}" data-reasoning-level="${level}"><span>${level[0].toUpperCase() + level.slice(1)}</span><small>${level === 'auto' ? 'adaptive' : level === 'low' ? 'concise' : level === 'medium' ? 'balanced' : 'edge cases'}</small></button>`).join('')}
      </div>
    `);
    const body = $('#sheetBody');
    if (!body) return;
    const search = body.querySelector('#modelPickerSearch');
    if (search) {
      search.addEventListener('input', () => {
        const q = String(search.value || '').trim().toLowerCase();
        body.querySelectorAll('.picker-model, .picker-connect, .picker-group').forEach((el) => {
          const txt = String(el.textContent || '').toLowerCase();
          el.style.display = !q || txt.includes(q) ? '' : 'none';
        });
      });
    }
    body.onclick = (event) => {
      const button = event.target.closest('[data-reasoning-level]');
      if (!button) return;
      runtime.prefs.reasoning = button.dataset.reasoningLevel;
      savePrefs();
      closeSheet();
      renderAssistantControls();
    };
  }

  function openPromptPicker() {
    const prompts = [
      ['Plan a feature', 'Create a short implementation plan, list files to change, then wait for my approval.'],
      ['Review security', 'Review this project for security issues, explain severity, and propose safe fixes.'],
      ['Debug an error', 'Analyze this error step by step, identify the likely root cause, and give a minimal fix.'],
      ['Write tests', 'Write focused tests for the current project, including edge cases and the command to run them.'],
      ['Explain simply', 'Explain this clearly for a beginner, using a small example and no unnecessary jargon.'],
      ['Optimize code', 'Review this code for performance and maintainability, then suggest measurable improvements.']
    ];
    openSheet('Prompt shortcuts', `
      <p class="lede">Insert a reusable prompt into the composer. You can edit it before sending.</p>
      <div class="picker-models">${prompts.map(([title, prompt]) => `<button type="button" class="picker-model" data-quick-prompt="${esc(encodeURIComponent(prompt))}"><span>${esc(title)}</span><small>insert</small></button>`).join('')}</div>
    `);
    const body = $('#sheetBody');
    if (!body) return;
    const search = body.querySelector('#modelPickerSearch');
    if (search) {
      search.addEventListener('input', () => {
        const q = String(search.value || '').trim().toLowerCase();
        body.querySelectorAll('.picker-model, .picker-connect, .picker-group').forEach((el) => {
          const txt = String(el.textContent || '').toLowerCase();
          el.style.display = !q || txt.includes(q) ? '' : 'none';
        });
      });
    }
    body.onclick = (event) => {
      const button = event.target.closest('[data-quick-prompt]');
      if (!button) return;
      const input = $('#aiChatInput');
      if (input) {
        input.value = decodeURIComponent(button.dataset.quickPrompt || '');
        autoGrow(input);
        input.focus();
      }
      closeSheet();
    };
  }

  function openRenameSheet(session) {
    openSheet('Rename chat', `
      <div class="field">
        <label for="sessionName">Chat name</label>
        <input id="sessionName" maxlength="80" value="${esc(session.title || 'New chat')}" autocomplete="off" />
      </div>
      <div class="btn-row">
        <button type="button" class="btn ghost" data-close-sheet>Cancel</button>
        <button type="button" class="btn primary" id="sessionSave">Save</button>
      </div>
    `);
    const input = $('#sessionName');
    if (input) { input.focus(); input.select(); }
    $('#sessionSave')?.addEventListener('click', () => {
      const name = ($('#sessionName')?.value || '').trim();
      if (name) session.title = name.slice(0, 80);
      saveSessions();
      closeSheet();
      render();
      toast('Chat renamed');
    });
  }

  function openSessions() {
    const rows = runtime.sessions.map((session) => `
      <div class="session-row${session.id === runtime.activeId ? ' is-active' : ''}" data-session="${esc(session.id)}">
        <button type="button" class="session-open" data-open-session="${esc(session.id)}">
          <strong>${esc(session.title || 'New chat')}</strong>
          <small>${relTime(session.updatedAt)} · ${(session.messages || []).length} messages</small>
        </button>
        <span class="session-actions">
          <button type="button" class="icon-btn sm" title="Rename" data-rename-session="${esc(session.id)}"><svg class="ico"><use href="#i-edit"/></svg></button>
          <button type="button" class="icon-btn sm" title="Delete" data-delete-session="${esc(session.id)}"><svg class="ico"><use href="#i-trash"/></svg></button>
        </span>
      </div>`).join('');

    openSheet('Chats', `
      <button type="button" class="btn primary full" data-new-chat>Start a new chat</button>
      <div class="session-list">${rows || '<p class="fine">No chats yet.</p>'}</div>
      <button type="button" class="btn ghost full" data-clear-sessions>Delete all chats</button>
    `);

    const body = $('#sheetBody');
    if (!body) return;
    const search = body.querySelector('#modelPickerSearch');
    if (search) {
      search.addEventListener('input', () => {
        const q = String(search.value || '').trim().toLowerCase();
        body.querySelectorAll('.picker-model, .picker-connect, .picker-group').forEach((el) => {
          const txt = String(el.textContent || '').toLowerCase();
          el.style.display = !q || txt.includes(q) ? '' : 'none';
        });
      });
    }
    body.onclick = (event) => {
      const open = event.target.closest('[data-open-session]');
      if (open) {
        setActive(open.dataset.openSession);
        closeSheet();
        render();
        const input = $('#aiChatInput');
        if (input) input.focus();
        return;
      }
      const rename = event.target.closest('[data-rename-session]');
      if (rename) {
        const session = runtime.sessions.find((s) => s.id === rename.dataset.renameSession);
        if (!session) return;
        openRenameSheet(session);
        return;
      }
      const del = event.target.closest('[data-delete-session]');
      if (del) {
        const id = del.dataset.deleteSession;
        const session = runtime.sessions.find((s) => s.id === id);
        window.PDLShell?.confirmSheet({
          title: 'Delete chat?',
          message: `“${session?.title || 'New chat'}” will be removed from this device.`,
          confirmLabel: 'Delete',
          danger: true
        }, () => {
          deleteSession(id);
          toast('Chat deleted');
        });
        return;
      }
      if (event.target.closest('[data-new-chat]')) {
        closeSheet();
        newSession();
        return;
      }
      if (event.target.closest('[data-clear-sessions]')) {
        window.PDLShell?.confirmSheet({
          title: 'Delete all chats?',
          message: 'Every stored conversation on this device will be removed.',
          confirmLabel: 'Delete all',
          danger: true
        }, () => {
          runtime.sessions = [];
          runtime.activeId = null;
          newSession(true);
          closeSheet();
          toast('All chats deleted');
        });
      }
    };
  }

  function sessionMatchesFilter(session, filterId) {
    if (!filterId || filterId === 'all') return true;
    const def = AGENT_CHIPS.find((item) => item.id === filterId);
    if (!def) return true;
    if (session.agentId === filterId || session.providerId === def.providerId) return true;
    const messages = Array.isArray(session.messages) ? session.messages : [];
    return messages.some((m) => {
      if (!m || !m.provider) return false;
      if (m.provider === def.providerId) return true;
      return window.QLAgentIcons?.resolveId?.(m.provider) === filterId;
    });
  }

  function renderDrawer() {
    const filterWrap = $('#drawerAgentFilter');
    if (filterWrap) {
      const current = runtime.drawerAgentFilter || 'all';
      const tabs = [
        `<button type="button" class="drawer-filter-tab${current === 'all' ? ' is-active' : ''}" data-drawer-filter="all" role="tab" aria-selected="${current === 'all'}">All</button>`,
        ...AGENT_CHIPS.map((def) => {
          const status = agentChipStatus(def);
          const selected = current === def.id;
          const iconHtml = window.QLAgentIcons?.circleHtml?.(def.id, { size: 'xs', status, active: selected, showDot: true })
            || `<span class="drawer-filter-fallback">${esc(def.name.slice(0, 1))}</span>`;
          return `<button type="button" class="drawer-filter-tab is-icon${selected ? ' is-active' : ''}" data-drawer-filter="${esc(def.id)}" data-status="${esc(status)}" role="tab" aria-selected="${selected}" title="${esc(def.name)}">${iconHtml}</button>`;
        })
      ];
      filterWrap.innerHTML = tabs.join('');
    }

    const list = $('#drawerChatList');
    if (list) {
      const filterId = runtime.drawerAgentFilter || 'all';
      const filtered = runtime.sessions.filter((session) => sessionMatchesFilter(session, filterId));
      if (!filtered.length) {
        const def = AGENT_CHIPS.find((item) => item.id === filterId);
        list.innerHTML = `<div class="drawer-empty">${def ? `No ${esc(def.name)} chats yet.` : 'No past chats yet.'}</div>`;
      } else {
        list.innerHTML = filtered.map((session) => `
          <div class="session-row${session.id === runtime.activeId ? ' is-active' : ''}" data-session="${esc(session.id)}">
            <button type="button" class="session-open" data-open-session="${esc(session.id)}">
              <strong>${esc(session.title || 'New chat')}</strong>
              <small>${relTime(session.updatedAt)} · ${(session.messages || []).length} msgs</small>
            </button>
            <span class="session-actions">
              <button type="button" class="icon-btn sm" title="Rename" data-rename-session="${esc(session.id)}"><svg class="ico"><use href="#i-edit"/></svg></button>
              <button type="button" class="icon-btn sm" title="Delete" data-delete-session="${esc(session.id)}"><svg class="ico"><use href="#i-trash"/></svg></button>
            </span>
          </div>`).join('');
      }
    }

    try { window.QLAccounts?.renderDockAvatars?.(); } catch { /* ignore */ }

    const gmail = window.PDLGmail?.getAccount?.() || { connected: false };
    const gmailBtn = $('#drawerGmailBtn');
    const gmailTitle = $('#drawerGmailTitle');
    const gmailSub = $('#drawerGmailSub');
    if (gmailBtn) gmailBtn.classList.toggle('is-connected', !!gmail.connected);
    if (gmailTitle) gmailTitle.textContent = gmail.connected ? (gmail.name || gmail.email) : 'Connect Gmail';
    if (gmailSub) gmailSub.textContent = gmail.connected ? gmail.email : '1-tap Google account sync';

    const activeView = document.querySelector('.view.is-active')?.dataset?.view || 'ai';
    const isAgents = activeView === 'ai' && !$('#aiPaneAgents')?.hidden;
    document.querySelectorAll('[data-drawer-nav]').forEach((btn) => {
      const target = btn.dataset.drawerNav;
      const on = (target === 'agents' && isAgents) || (target === 'ai' && activeView === 'ai' && !isAgents) || (target !== 'ai' && target !== 'agents' && activeView === target);
      btn.classList.toggle('is-active', on);
    });
  }

  function openDrawer() {
    renderDrawer();
    const wrap = $('#chatDrawerWrap');
    if (!wrap) return;
    wrap.hidden = false;
  }

  function closeDrawer() {
    const wrap = $('#chatDrawerWrap');
    if (!wrap || wrap.hidden) return;
    wrap.hidden = true;
  }

  async function openProjectPicker() {
    const projects = window.PDLVault.loadProjects();
    const rows = projects.map((project) => `
      <button type="button" class="picker-connect${project.id === runtime.projectId ? ' is-active' : ''}" data-attach-project="${esc(project.id)}">
        <span class="picker-connect-main">
          <strong>${esc(project.name)}</strong>
          <small>${esc(project.type)} · ${project.files || 'files'} ${typeof project.files === 'number' ? 'files' : ''}</small>
        </span>
        ${project.id === runtime.projectId ? '<span class="picker-tier">attached</span>' : ''}
      </button>`).join('');

    openSheet('Project context', `
      <p class="lede">Attach a project so the assistant can read its files while you chat. Context is trimmed to ~9k characters per message.</p>
      <button type="button" class="picker-connect${!runtime.projectId ? ' is-active' : ''}" data-attach-project="">
        <span class="picker-connect-main"><strong>No project</strong><small>Chat without file context</small></span>
        ${!runtime.projectId ? '<span class="picker-tier">attached</span>' : ''}
      </button>
      ${rows || '<p class="fine">No projects yet — create one from the Projects tab.</p>'}
    `);

    const body = $('#sheetBody');
    if (!body) return;
    const search = body.querySelector('#modelPickerSearch');
    if (search) {
      search.addEventListener('input', () => {
        const q = String(search.value || '').trim().toLowerCase();
        body.querySelectorAll('.picker-model, .picker-connect, .picker-group').forEach((el) => {
          const txt = String(el.textContent || '').toLowerCase();
          el.style.display = !q || txt.includes(q) ? '' : 'none';
        });
      });
    }
    body.onclick = (event) => {
      const attach = event.target.closest('[data-attach-project]');
      if (!attach) return;
      const id = attach.dataset.attachProject || null;
      runtime.projectId = id;
      runtime.prefs.useContext = true;
      savePrefs();
      if (id) window.PDLVault.saveSettings({ lastProject: id });
      closeSheet();
      render();
      toast(id ? `Context attached: ${projectName()}` : 'Project context off');
    };
  }

  /* ---------------- events ---------------- */

  function handleInputKey(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  }

  function submit() {
    const input = $('#aiChatInput');
    if (!input) return;
    if (runtime.busy) { stop(); return; }
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    autoGrow(input);
    send(text);
  }

  function fillSuggestion(text) {
    const input = $('#aiChatInput');
    if (!input) return;
    input.value = text;
    autoGrow(input);
    input.focus();
  }

  function mount() {
    if (runtime.mounted) return;
    runtime.mounted = true;
    runtime.prefs = { ...loadPrefs() };
    if (typeof runtime.prefs.useContext !== 'boolean') runtime.prefs.useContext = true;
    if (typeof runtime.prefs.plan !== 'boolean') runtime.prefs.plan = false;
    if (typeof runtime.prefs.auto !== 'boolean') runtime.prefs.auto = true;
    if (typeof runtime.prefs.allowAll !== 'boolean') runtime.prefs.allowAll = false;
    if (typeof runtime.prefs.thinking !== 'boolean') runtime.prefs.thinking = true;
    if (!EFFORT_LEVELS.includes(runtime.prefs.effort)) runtime.prefs.effort = 'default';
    if (!['auto', 'low', 'medium', 'high'].includes(runtime.prefs.reasoning)) runtime.prefs.reasoning = 'auto';
    runtime.attachments = [];
    runtime.speech = null;
    runtime.sessions = loadSessions();
    runtime.activeId = localStorage.getItem(ACTIVE_KEY) || null;
    if (!runtime.sessions.length) {
      newSession(true);
    } else if (!runtime.sessions.some((s) => s.id === runtime.activeId)) {
      setActive(runtime.sessions[0].id);
    }

    const lastProject = window.PDLVault.loadSettings().lastProject;
    if (lastProject) runtime.projectId = lastProject;

    window.PDLChatUI?.initCopy?.(document);

    const handleSuggest = (e) => {
      const btn = e.target.closest('[data-ai-suggest]');
      if (!btn) return false;
      const text = String(btn.dataset.aiSuggest || '');
      const input = $('#aiChatInput');
      if (!input) return true;
      input.value = text;
      autoGrow(input);
      input.focus();
      if (!text.trimEnd().endsWith(':')) submit();
      return true;
    };
    document.getElementById('aiSuggestions')?.addEventListener('click', handleSuggest);

    $('#aiChatSend')?.addEventListener('click', submit);
    $('#aiChatInput')?.addEventListener('keydown', handleInputKey);
    $('#aiChatInput')?.addEventListener('input', (event) => autoGrow(event.target));
    $('#aiChatScroll')?.addEventListener('scroll', () => {
      const scroll = $('#aiChatScroll');
      if (!scroll) return;
      const nearBottom = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 120;
      runtime.chatPinnedBottom = nearBottom;
    }, { passive: true });
    $('#aiModelPill')?.addEventListener('click', openModelPicker);
    $('#aiComposerModel')?.addEventListener('click', openModelPicker);
    $('#aiPlanBtn')?.addEventListener('click', () => {
      runtime.prefs.plan = !runtime.prefs.plan;
      savePrefs();
      renderAssistantControls();
    });
    $('#aiAllowAllBtn')?.addEventListener('click', () => {
      runtime.prefs.allowAll = !runtime.prefs.allowAll;
      savePrefs();
      renderAssistantControls();
      toast(runtime.prefs.allowAll
        ? 'Allow all ON — safe actions run without dialogs. Dangerous actions stay blocked.'
        : 'Allow all OFF — approvals required for risky actions.');
    });
    $('#aiEffortBtn')?.addEventListener('click', openEffortPicker);
    $('#aiThinkingBtn')?.addEventListener('click', () => {
      runtime.prefs.thinking = runtime.prefs.thinking === false;
      savePrefs();
      renderAssistantControls();
      renderThread();
    });
    $('#aiAttachBtn')?.addEventListener('click', () => { $('#aiAttachInput')?.click(); });
    $('#aiAttachInput')?.addEventListener('change', async (event) => {
      const input = event.target;
      await addAttachmentFiles(input?.files || []);
      try { if (input) input.value = ''; } catch { /* ignore */ }
    });
    $('#aiAttachPreview')?.addEventListener('click', (event) => {
      const remove = event.target.closest('[data-remove-attach]');
      if (!remove) return;
      runtime.attachments = runtime.attachments.filter((att) => att.id !== remove.dataset.removeAttach);
      renderAttachPreview();
    });
    $('#aiMicBtn')?.addEventListener('click', toggleVoiceInput);
    $('#aiTopProject')?.addEventListener('click', openProjectPicker);
    document.querySelectorAll?.('[data-agent-chip]').forEach((chip) => {
      chip.addEventListener('click', () => { selectAgentChip(chip.dataset.agentChip); });
    });
    $('#aiReasonBtn')?.addEventListener('click', openReasoningPicker);
    $('#aiAutoBtn')?.addEventListener('click', () => {
      runtime.prefs.auto = runtime.prefs.auto === false;
      savePrefs();
      renderAssistantControls();
    });
    $('#aiPromptsBtn')?.addEventListener('click', openPromptPicker);
    $('#aiUsagePill')?.addEventListener('click', () => {
      const usage = window.PDLProviders.getUsage();
      const byProvider = Object.entries(usage.byProvider || {}).map(([id, info]) => `${providerLabel(id)}: ${info.requests} req / ${formatTokens(info.tokens)} tok`).join('\n');
      openSheet('Usage', `
        <div class="kv"><span>Requests</span><span>${usage.requests || 0}</span></div>
        <div class="kv"><span>Prompt tokens</span><span>${formatTokens(usage.promptTokens)}</span></div>
        <div class="kv"><span>Completion tokens</span><span>${formatTokens(usage.completionTokens)}</span></div>
        ${byProvider ? `<p class="fine" style="white-space:pre-wrap">${esc(byProvider)}</p>` : '<p class="fine">No calls recorded yet.</p>'}
        <p class="fine">Counts come from provider responses. Local storage only — nothing is uploaded.</p>
      `);
    });
    $('#aiCtxBtn')?.addEventListener('click', openProjectPicker);
    $('#aiSessionsBtn')?.addEventListener('click', openSessions);
    $('#aiNewChat')?.addEventListener('click', () => {
      showTab('chat');
      newSession();
    });
    $('#topNewChatBtn')?.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('pdl:navigate', { detail: { view: 'ai' } }));
      showTab('chat');
      newSession();
    });
    $('#menuDrawerBtn')?.addEventListener('click', openDrawer);
    $('#drawerNewChatBtn')?.addEventListener('click', () => {
      closeDrawer();
      window.dispatchEvent(new CustomEvent('pdl:navigate', { detail: { view: 'ai' } }));
      showTab('chat');
      newSession();
    });
    $('#drawerClearChatsBtn')?.addEventListener('click', () => {
      window.PDLShell?.confirmSheet({
        title: 'Delete all chats?',
        message: 'Every stored conversation on this device will be removed.',
        confirmLabel: 'Delete all',
        danger: true
      }, () => {
        runtime.sessions = [];
        runtime.activeId = null;
        newSession(true);
        toast('All chats deleted');
      });
    });
    $('#drawerGmailBtn')?.addEventListener('click', () => {
      closeDrawer();
      const acc = window.PDLGmail?.getAccount?.();
      if (acc && acc.connected) window.PDLGmail.openSheet();
      else window.PDLGmail?.connect?.();
    });
    $('#chatDrawerWrap')?.addEventListener('click', (event) => {
      if (event.target.closest('[data-close-drawer]')) { closeDrawer(); return; }
      const filterTab = event.target.closest('[data-drawer-filter]');
      if (filterTab) {
        runtime.drawerAgentFilter = filterTab.dataset.drawerFilter || 'all';
        renderDrawer();
        return;
      }
      const navItem = event.target.closest('[data-drawer-nav]');
      if (navItem) {
        const dest = navItem.dataset.drawerNav;
        closeDrawer();
        if (dest === 'harnesses') {
          window.QLHarnesses?.openHarnessesSheet?.();
        } else if (dest === 'github-hub') {
          window.QLHarnesses?.openGitHubHub?.();
        } else if (dest === 'agents') {
          window.dispatchEvent(new CustomEvent('pdl:navigate', { detail: { view: 'ai' } }));
          showTab('agents');
        } else if (dest === 'settings') {
          window.PDLSettings?.open?.();
        } else if (dest === 'ai') {
          window.dispatchEvent(new CustomEvent('pdl:navigate', { detail: { view: 'ai' } }));
          showTab('chat');
        } else {
          window.dispatchEvent(new CustomEvent('pdl:navigate', { detail: { view: dest } }));
        }
        return;
      }
      const open = event.target.closest('[data-open-session]');
      if (open) {
        setActive(open.dataset.openSession);
        closeDrawer();
        window.dispatchEvent(new CustomEvent('pdl:navigate', { detail: { view: 'ai' } }));
        showTab('chat');
        render();
        $('#aiChatInput')?.focus();
        return;
      }
      const rename = event.target.closest('[data-rename-session]');
      if (rename) {
        const session = runtime.sessions.find((s) => s.id === rename.dataset.renameSession);
        if (session) openRenameSheet(session);
        return;
      }
      const del = event.target.closest('[data-delete-session]');
      if (del) {
        const id = del.dataset.deleteSession;
        const session = runtime.sessions.find((s) => s.id === id);
        window.PDLShell?.confirmSheet({
          title: 'Delete chat?',
          message: `“${session?.title || 'New chat'}” will be removed from this device.`,
          confirmLabel: 'Delete',
          danger: true
        }, () => {
          deleteSession(id);
          toast('Chat deleted');
        });
      }
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeDrawer();
    });

    $('#aiChatLog')?.addEventListener('click', async (event) => {
      const suggest = event.target.closest('[data-ai-suggest]');
      if (suggest) {
        const text = String(suggest.dataset.aiSuggest || '');
        const input = $('#aiChatInput');
        if (input) { input.value = text; autoGrow(input); input.focus(); if (!text.trimEnd().endsWith(':')) submit(); }
        return;
      }
      const copy = event.target.closest('[data-copy-msg]');
      if (copy) {
        const session = active();
        const message = session?.messages.find((m) => m.id === copy.dataset.copyMsg);
        if (!message) return;
        const ok = await window.PDLChatUI?.copyText?.(message.text);
        toast(ok ? 'Copied' : 'Copy failed');
        return;
      }
      const edit = event.target.closest('[data-edit-msg]');
      if (edit) {
        if (runtime.busy) { toast('Stop the current response first'); return; }
        const session = active();
        const idx = session?.messages.findIndex((m) => m.id === edit.dataset.editMsg && m.role === 'user') ?? -1;
        if (idx < 0) return;
        const msg = session.messages[idx];
        const input = $('#aiChatInput');
        if (input) { input.value = msg.text || ''; autoGrow(input); input.focus(); }
        // Remove this user message and the next assistant response (if any) so user can resend cleanly.
        const next = session.messages[idx + 1];
        const removeCount = (next && next.role === 'assistant') ? 2 : 1;
        session.messages.splice(idx, removeCount);
        touch(session);
        saveSessions();
        render();
        return;
      }
      const regen = event.target.closest('[data-regen]');
      if (regen) { regenerate(regen.dataset.regen); return; }
      const remember = event.target.closest('[data-remember-msg]');
      if (remember) {
        const session = active();
        const message = session?.messages.find((m) => m.id === remember.dataset.rememberMsg);
        if (!message?.text) return;
        const scope = runtime.projectId ? 'project' : 'global';
        window.PDLMemory?.addEntry?.(message.text, { source: 'chat', scope, projectId: runtime.projectId || '' });
        toast(scope === 'project' ? 'Saved to project memory' : 'Saved to memory');
        return;
      }
      const setup = event.target.closest('[data-setup-cli]');
      if (setup) {
        const cliId = setup.dataset.setupCli;
        if (window.QLHarnesses?.signInHarness) window.QLHarnesses.signInHarness(cliId);
        else window.QLHarnesses?.openHarnessesSheet?.();
        return;
      }
      const run = event.target.closest('[data-run-code]');
      if (run) {
        const block = run.closest('.md-code');
        const code = block?.querySelector('pre code')?.textContent || '';
        if (!code.trim()) return;
        if (!window.PDLTerminal?.runCommand) { toast('Native Linux is unavailable'); return; }
        const allowed = await window.PDLSettings?.gateCommand?.(code.trim(), { allowAll: !!runtime.prefs.allowAll });
        if (allowed === false) { toast('Command blocked by your permission policy'); return; }
        const original = run.textContent;
        run.disabled = true;
        run.textContent = 'Running…';
        const msgNode = run.closest('.ai-msg');
        const msgId = msgNode?.dataset.mid || '';
        const session = active();
        const owner = session?.messages.find((m) => m.id === msgId);
        const card = {
          id: uid('tool'),
          name: 'run',
          command: code.trim(),
          args: {},
          status: 'running',
          approval: 'approved',
          round: 0,
          expanded: false
        };
        if (owner) {
          if (!Array.isArray(owner.toolEvents)) owner.toolEvents = [];
          owner.toolEvents.push(card);
          saveSessions();
          renderThread();
          scrollToBottom();
        }
        window.dispatchEvent(new CustomEvent('pdl:navigate', { detail: { view: 'terminal' } }));
        try { window.PDLTerminal.open(); } catch { /* ignore */ }
        try {
          const result = await window.PDLTerminal.runCommand(code.trim(), { echo: true });
          card.status = result?.code === 0 ? 'done' : 'error';
          card.exitCode = Number(result?.code) || 0;
          card.output = String(result?.output == null ? '' : result.output) || '(no output)';
          card.resultSummary = summarizeToolResult(card.output);
          if (result?.truncated) card.truncated = true;
          if (result?.ms) card.ms = result.ms;
          if (card.status === 'error') card.error = `Exit code ${card.exitCode}`;
          run.textContent = result.code === 0 ? 'Ran ✓' : `Exit ${result.code}`;
          toast(result.code === 0 ? 'Command finished' : `Command exited with code ${result.code}`);
        } catch (error) {
          card.status = 'error';
          card.error = error && error.message ? error.message : String(error);
          run.textContent = 'Run failed';
          toast(error && error.message ? error.message : 'Run failed');
        }
        if (owner) {
          saveSessions();
          renderThread();
          scrollToBottom();
        }
        run.disabled = false;
        setTimeout(() => { if (run.isConnected) run.textContent = original; }, 3200);
      }
    });

    document.addEventListener('click', (event) => {
      const suggestion = event.target.closest('[data-suggest]');
      if (suggestion && suggestion.closest('#aiPaneChat')) fillSuggestion(suggestion.dataset.suggest);
    });

    document.querySelectorAll('[data-ai-tab]').forEach((tab) => {
      tab.addEventListener('click', () => showTab(tab.dataset.aiTab));
    });

    $('#aiThreadFooter')?.addEventListener('toggle', (event) => {
      const details = event.target;
      if (!details || !details.classList || !details.classList.contains('ai-context-memory')) return;
      const session = active();
      if (!session) return;
      session.contextMemoryExpanded = !!details.open;
      saveSessions();
      renderContextMemoryCard(session);
    }, true);

    $('#aiChatLog')?.addEventListener('toggle', (event) => {
      const card = event.target;
      if (!card || !card.classList || !card.classList.contains('ai-tool-card')) {
        const proc = event.target;
        if (proc && proc.classList && proc.classList.contains('ai-process')) {
          const msgId = proc.closest?.('.ai-msg')?.dataset?.mid || '';
          const session = active();
          const msg = session?.messages?.find?.((m) => m.id === msgId);
          if (msg) {
            if (msg.streaming) msg.processCollapsed = !proc.open;
            else msg.processOpen = !!proc.open;
            saveSessions();
          }
        }
        return;
      }
      const evId = card.dataset?.toolId || '';
      const msgId = card.closest?.('.ai-msg')?.dataset?.mid || '';
      if (!evId || !msgId) return;
      const session = active();
      const msg = session?.messages.find((m) => m.id === msgId);
      const tool = msg?.toolEvents?.find((item) => item.id === evId);
      if (!tool) return;
      tool.expanded = !!card.open;
      saveSessions();
    }, true);

    $('#aiChatScroll')?.addEventListener('scroll', (event) => {
      const scroll = event.currentTarget;
      runtime.chatPinnedBottom = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 80;
    }, { passive: true });

    // Thinking segment UX: remember manual toggles and user scroll inside thinking box.
    $('#aiChatThread')?.addEventListener('toggle', (event) => {
      const details = event.target?.closest?.('.ai-reason.ai-think[data-reason-seg]');
      if (!details) return;
      const msgNode = details.closest('[data-mid]');
      const session = active();
      if (!msgNode || !session) return;
      const message = session.messages.find((m) => m.id === msgNode.dataset.mid);
      if (!message) return;
      const idx = Number(details.dataset.reasonSeg);
      const seg = Array.isArray(message.reasoningSegments) ? message.reasoningSegments[idx] : null;
      if (!seg) return;
      seg.userToggled = true;
      seg.collapsed = !details.open;
      saveSessions();
    }, true);

    $('#aiChatThread')?.addEventListener('scroll', (event) => {
      const body = event.target?.closest?.('.ai-think-body');
      if (!body) return;
      const nearBottom = (body.scrollHeight - body.scrollTop - body.clientHeight) < 40;
      if (nearBottom) delete body.dataset.userScrolled;
      else body.dataset.userScrolled = '1';
    }, true);

    window.addEventListener('pdl:refresh-ai', () => {
      if (runtime.mounted) render();
    });

    window.addEventListener('pdl:browser-stop', () => {
      if (runtime.busy && runtime.abort) {
        try { runtime.abort.abort(); } catch { /* ignore */ }
      }
    });

    render();
  }

  function showTab(name) {
    const chatPane = $('#aiPaneChat');
    const agentsPane = $('#aiPaneAgents');
    if (!chatPane || !agentsPane) return;
    const isChat = name !== 'agents';
    chatPane.hidden = !isChat;
    agentsPane.hidden = isChat;
    document.querySelectorAll('[data-ai-tab]').forEach((tab) => {
      tab.classList.toggle('is-active', (tab.dataset.aiTab === 'agents') === !isChat);
    });
    syncChatModeClass();
    renderDrawer();
    if (isChat) render();
    else window.dispatchEvent(new CustomEvent('pdl:refresh-ai'));
  }

  function setProject(projectId) {
    runtime.projectId = projectId || null;
    renderContextChip();
  }

  window.PDLChat = {
    mount,
    render,
    showTab,
    openDrawer,
    closeDrawer,
    syncChatModeClass,
    anchorViewport,
    newChat: () => newSession(),
    setProject,
    projectId: () => runtime.projectId,
    send,
    stop,
    sessions: () => runtime.sessions.slice(),
    usage: () => window.PDLProviders.getUsage(),
    contextUsage: (target = null, session = null) => contextUsage(target || {}, session || active()),
    contextMemory: () => active()?.contextMemory || null,
    workingState,
    tickWorking: () => renderWorkingStrip(),
    formatDuration,
    formatTokens,
    getAllowAll: () => !!runtime.prefs.allowAll,
    getPrefs: () => ({ ...runtime.prefs }),
    __test: {
      reasoningSegments,
      openReasoningSegment,
      closeReasoningSegment,
      appendReasoningDelta,
      finalizeReasoningSegments,
      reasoningHtml,
      reasoningSummaryText,
      workingState,
      lastActionPreview,
      _runtime: runtime,
      _active: active
    }
  };
})();
