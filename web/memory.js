/* Quantum Lab — Persistent Memory (remembers past chats and notes) */
(() => {
  'use strict';

  const KEY = 'ql.memory.v1';
  const MAX_ENTRIES = 200;
  const MAX_TEXT = 600;

  function defaults() {
    return { entries: [], autoCapture: true };
  }

  function normalizeEntry(e) {
    if (!e || typeof e.text !== 'string' || !e.text.trim()) return null;
    const scope = e.scope === 'project' && e.projectId ? 'project' : 'global';
    return {
      id: typeof e.id === 'string' ? e.id : newId(),
      text: String(e.text).trim().slice(0, MAX_TEXT),
      source: typeof e.source === 'string' ? e.source : 'manual',
      pinned: !!e.pinned,
      at: Number(e.at) || Date.now(),
      scope,
      projectId: scope === 'project' ? String(e.projectId) : undefined
    };
  }

  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!raw || typeof raw !== 'object') return defaults();
      const entries = Array.isArray(raw.entries)
        ? raw.entries.map(normalizeEntry).filter(Boolean)
        : [];
      return { entries, autoCapture: raw.autoCapture !== false };
    } catch {
      return defaults();
    }
  }

  function save(state) {
    const trimmed = {
      autoCapture: state.autoCapture !== false,
      entries: (state.entries || []).slice(-MAX_ENTRIES).map(normalizeEntry).filter(Boolean)
    };
    try { localStorage.setItem(KEY, JSON.stringify(trimmed)); } catch { /* ignore */ }
    return trimmed;
  }

  function newId() {
    return 'mem_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  }

  function addEntry(text, { source = 'manual', pinned = false, scope = 'global', projectId = '' } = {}) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
    if (!clean) return null;
    const state = load();
    const resolvedScope = scope === 'project' && projectId ? 'project' : 'global';
    const entry = {
      id: newId(),
      text: clean,
      source,
      pinned: !!pinned,
      at: Date.now(),
      scope: resolvedScope,
      projectId: resolvedScope === 'project' ? String(projectId) : undefined
    };
    // Avoid exact duplicates in the same scope.
    const last = [...state.entries].reverse().find((e) => (e.scope || 'global') === resolvedScope && (e.projectId || '') === (entry.projectId || ''));
    if (last && last.text === clean) return last;
    state.entries.push(entry);
    save(state);
    return entry;
  }

  function removeEntry(id) {
    const state = load();
    state.entries = state.entries.filter((e) => e.id !== id);
    save(state);
  }

  function pinEntry(id, pinned) {
    const state = load();
    const entry = state.entries.find((e) => e.id === id);
    if (!entry) return false;
    entry.pinned = !!pinned;
    save(state);
    return true;
  }

  function clear({ scope, projectId } = {}) {
    const state = load();
    if (!scope) {
      state.entries = [];
    } else if (scope === 'project') {
      state.entries = state.entries.filter((e) => !(e.scope === 'project' && (!projectId || e.projectId === projectId)));
    } else {
      state.entries = state.entries.filter((e) => (e.scope || 'global') !== 'global');
    }
    save(state);
  }

  function setAutoCapture(on) {
    const state = load();
    state.autoCapture = !!on;
    save(state);
  }

  function isAutoCapture() {
    return load().autoCapture;
  }

  function list(filter = {}) {
    const entries = load().entries;
    const scope = filter && typeof filter === 'object' ? filter.scope : null;
    const projectId = filter && typeof filter === 'object' ? filter.projectId : null;
    if (!scope) return entries;
    if (scope === 'project') return entries.filter((e) => e.scope === 'project' && (!projectId || e.projectId === projectId));
    return entries.filter((e) => (e.scope || 'global') === 'global');
  }

  function count(filter = {}) {
    return list(filter).length;
  }

  // Compact context injected into system prompts. Pinned memories first,
  // then the most recent ones, capped so prompts stay small.
  function buildContext({ maxChars = 1800, projectId = '' } = {}) {
    const entries = load().entries;
    if (!entries.length) return '';

    const global = entries.filter((e) => (e.scope || 'global') === 'global');
    const project = projectId ? entries.filter((e) => e.scope === 'project' && e.projectId === projectId) : [];
    if (!global.length && !project.length) return '';

    const pick = (arr, maxPinned, maxRecent) => {
      const pinned = arr.filter((e) => e.pinned).slice(-maxPinned);
      const recent = arr.filter((e) => !e.pinned).slice(-maxRecent);
      return [...pinned, ...recent];
    };

    const sections = [];
    const pushSection = (label, arr, limitPinned, limitRecent) => {
      const ordered = pick(arr, limitPinned, limitRecent);
      const lines = [];
      for (const entry of ordered) {
        const prefix = entry.pinned ? '- [pinned] ' : '- ';
        lines.push(prefix + entry.text);
      }
      if (lines.length) sections.push({ label, lines });
    };

    pushSection('Global memories (user/project facts & preferences)', global, 10, 16);
    if (project.length) pushSection('This project memories', project, 10, 16);

    const out = [];
    let used = 0;
    for (const section of sections) {
      const header = section.label + ':';
      if (used + header.length > maxChars) break;
      out.push(header);
      used += header.length + 1;
      for (const line of section.lines) {
        if (used + line.length > maxChars) break;
        out.push(line);
        used += line.length + 1;
      }
    }
    if (out.length <= 1 && !out.some((l) => l.startsWith('- '))) return '';
    return `What you remember from earlier chats and saved notes (use when relevant; never invent beyond it):\n${out.join('\n')}`;
  }

  // Auto-capture a compact summary of a finished chat turn.
  function captureChatTurn(userText, assistantText, { projectId = '' } = {}) {
    if (!isAutoCapture()) return null;
    const user = String(userText || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    const reply = String(assistantText || '').replace(/\s+/g, ' ').trim().slice(0, 280);
    if (!user && !reply) return null;
    const text = `${user ? `User: ${user}` : ''}${reply ? `${user ? ' → ' : ''}Assistant: ${reply}` : ''}`;
    return addEntry(text, {
      source: 'chat',
      scope: projectId ? 'project' : 'global',
      projectId: projectId || ''
    });
  }

  window.PDLMemory = {
    load,
    list,
    count,
    addEntry,
    removeEntry,
    pinEntry,
    clear,
    setAutoCapture,
    isAutoCapture,
    buildContext,
    captureChatTurn
  };
})();
