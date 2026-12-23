/* Quantum Lab — Persistent Memory (remembers past chats and notes) */
(() => {
  'use strict';

  const KEY = 'ql.memory.v1';
  const MAX_ENTRIES = 120;
  const MAX_TEXT = 600;

  function defaults() {
    return { entries: [], autoCapture: true };
  }

  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!raw || typeof raw !== 'object') return defaults();
      const entries = Array.isArray(raw.entries)
        ? raw.entries.filter((e) => e && typeof e.text === 'string' && e.text.trim())
        : [];
      return { entries, autoCapture: raw.autoCapture !== false };
    } catch {
      return defaults();
    }
  }

  function save(state) {
    const trimmed = {
      autoCapture: state.autoCapture !== false,
      entries: (state.entries || []).slice(-MAX_ENTRIES)
    };
    try { localStorage.setItem(KEY, JSON.stringify(trimmed)); } catch { /* ignore */ }
    return trimmed;
  }

  function newId() {
    return 'mem_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  }

  function addEntry(text, { source = 'manual', pinned = false } = {}) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
    if (!clean) return null;
    const state = load();
    const entry = { id: newId(), text: clean, source, pinned: !!pinned, at: Date.now() };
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

  function clear() {
    const state = load();
    state.entries = [];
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

  function list() {
    return load().entries;
  }

  // Compact context injected into system prompts. Pinned memories first,
  // then the most recent ones, capped so prompts stay small.
  function buildContext({ maxChars = 1600 } = {}) {
    const entries = list();
    if (!entries.length) return '';
    const pinned = entries.filter((e) => e.pinned).slice(-10);
    const recent = entries.filter((e) => !e.pinned).slice(-20);
    const ordered = [...pinned, ...recent];

    const lines = [];
    let used = 0;
    for (const entry of ordered) {
      const prefix = entry.pinned ? '- [pinned] ' : '- ';
      const line = prefix + entry.text;
      if (used + line.length > maxChars) break;
      lines.push(line);
      used += line.length + 1;
    }
    if (!lines.length) return '';
    return `What you remember from earlier chats and notes (use it when relevant; never invent beyond it):\n${lines.join('\n')}`;
  }

  // Auto-capture a compact summary of a finished chat turn.
  function captureChatTurn(userText, assistantText) {
    if (!isAutoCapture()) return null;
    const user = String(userText || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    const reply = String(assistantText || '').replace(/\s+/g, ' ').trim().slice(0, 280);
    if (!user && !reply) return null;
    const text = `${user ? `User: ${user}` : ''}${reply ? `${user ? ' → ' : ''}Assistant: ${reply}` : ''}`;
    const state = load();
    const last = state.entries[state.entries.length - 1];
    if (last && last.text === text) return null; // no duplicates
    return addEntry(text, { source: 'chat' });
  }

  window.PDLMemory = {
    load,
    list,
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
