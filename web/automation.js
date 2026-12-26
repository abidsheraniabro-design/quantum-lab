/* Quantum Lab — Local Automations & Reminders (no server, runs while app is open) */
(() => {
  'use strict';

  const KEY = 'ql.automations.v1';
  const TICK_MS = 30000;

  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(raw) ? raw.filter((x) => x && typeof x.id === 'string') : [];
    } catch { return []; }
  }

  function save(items) {
    try { localStorage.setItem(KEY, JSON.stringify((items || []).slice(0, 200))); } catch {}
  }

  function uid() { return 'auto_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7); }

  function now() { return Date.now(); }

  function computeNextRun(item, from = now()) {
    const s = item && item.schedule ? item.schedule : {};
    if (s.kind === 'interval') {
      const mins = Math.max(1, Number(s.everyMinutes) || 60);
      return from + mins * 60 * 1000;
    }
    if (s.kind === 'once') {
      const at = Date.parse(s.at || '');
      return Number.isFinite(at) ? at : null;
    }
    return null;
  }

  function normalize(item) {
    const type = item.type === 'chat_prompt' ? 'chat_prompt' : 'reminder';
    const kind = item?.schedule?.kind === 'interval' ? 'interval' : 'once';
    const everyMinutes = Math.max(1, Number(item?.schedule?.everyMinutes) || 60);
    const at = item?.schedule?.at ? String(item.schedule.at) : '';
    const nextRunAt = Number(item.nextRunAt) || computeNextRun({ schedule: { kind, everyMinutes, at } }, Number(item.createdAt) || now());
    return {
      id: String(item.id || uid()),
      title: String(item.title || '').trim().slice(0, 120) || 'Reminder',
      type,
      text: String(item.text || '').trim().slice(0, 2000),
      enabled: item.enabled !== false,
      createdAt: Number(item.createdAt) || now(),
      lastRunAt: Number(item.lastRunAt) || 0,
      schedule: { kind, everyMinutes, at },
      nextRunAt: nextRunAt || null
    };
  }

  function list() { return load().map(normalize).sort((a, b) => (a.nextRunAt || Infinity) - (b.nextRunAt || Infinity)); }

  function upsert(item) {
    const items = list();
    const norm = normalize(item);
    const idx = items.findIndex((x) => x.id === norm.id);
    if (idx >= 0) items[idx] = norm; else items.push(norm);
    save(items);
    return norm;
  }

  function remove(id) {
    save(list().filter((x) => x.id !== id));
  }

  function setEnabled(id, enabled) {
    const items = list();
    const it = items.find((x) => x.id === id);
    if (!it) return;
    it.enabled = !!enabled;
    if (it.enabled && !it.nextRunAt) it.nextRunAt = computeNextRun(it, now());
    save(items);
  }

  function dueItems(ts = now()) {
    return list().filter((x) => x.enabled && x.nextRunAt && x.nextRunAt <= ts);
  }

  function markRan(id, ts = now()) {
    const items = list();
    const it = items.find((x) => x.id === id);
    if (!it) return null;
    it.lastRunAt = ts;
    if (it.schedule.kind === 'interval') {
      it.nextRunAt = computeNextRun(it, ts);
      it.enabled = true;
    } else {
      it.nextRunAt = null;
      it.enabled = false; // one-shot
    }
    save(items);
    return it;
  }

  function formatWhen(ts) {
    if (!ts) return '—';
    try { return new Date(ts).toLocaleString(); } catch { return String(ts); }
  }

  async function notify(item) {
    const title = item.type === 'chat_prompt' ? `Automation: ${item.title}` : `Reminder: ${item.title}`;
    const body = item.text || item.title;
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        new Notification(title, { body: String(body).slice(0, 200) });
      }
    } catch {}
    try { window.dispatchEvent(new CustomEvent('pdl:automation-due', { detail: { item } })); } catch {}
    try { window.dispatchEvent(new CustomEvent('pdl:toast', { detail: { message: `${title}${body && body !== item.title ? ' — ' + String(body).slice(0, 80) : ''}` } })); } catch {}
  }

  async function tick() {
    const due = dueItems(now());
    for (const item of due) {
      markRan(item.id, now());
      await notify(item);
    }
    if (due.length) {
      try { window.dispatchEvent(new CustomEvent('pdl:automation-changed')); } catch {}
    }
  }

  let timer = null;
  function start() {
    if (timer) return;
    timer = setInterval(() => { tick().catch(() => {}); }, TICK_MS);
    // initial check after small delay
    setTimeout(() => { tick().catch(() => {}); }, 3000);
  }
  function stop() { if (timer) { clearInterval(timer); timer = null; } }

  window.PDLAutomation = {
    list,
    upsert,
    remove,
    setEnabled,
    markRan,
    dueItems,
    tick,
    start,
    stop,
    formatWhen,
    computeNextRun,
    _normalize: normalize
  };
})();
