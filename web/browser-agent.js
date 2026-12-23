/* Quantum Lab — Agent-Driven Browser Control (In-App WebView Bridge + Isolated Web Driver) */
(() => {
  'use strict';

  const BLOCKED_SCHEMES = new Set(['file:', 'javascript:', 'vbscript:', 'data:']);
  const ALLOWED_SCHEMES = new Set(['http:', 'https:', 'about:']);

  const runtime = {
    active: false,
    stopped: false,
    sessionId: null,
    agentName: 'Quantum Agent',
    currentUrl: 'about:blank',
    driver: null, // custom driver (e.g. fake page in tests) or null for native/iframe
    approvalProvider: null, // optional hook for tests/headless
    barEl: null,
    iframeEl: null,
    history: [],
    historyIdx: -1
  };

  function hasNativeBrowser() {
    return !!(window.PDLNative && typeof window.PDLNative.browserAgentCommand === 'function');
  }

  function validateBrowserUrl(rawUrl, { allowDangerousScheme = false } = {}) {
    const clean = String(rawUrl || '').trim();
    if (!clean) throw new Error('URL cannot be empty');
    if (/[\x00-\x1f\x7f]/.test(clean)) throw new Error('URL contains control characters');
    let parsed;
    try {
      parsed = new URL(clean);
    } catch {
      throw new Error(`Invalid URL: ${clean}`);
    }
    const scheme = parsed.protocol.toLowerCase();
    if (BLOCKED_SCHEMES.has(scheme)) {
      if (!allowDangerousScheme) {
        throw new Error(`Blocked URL scheme: ${scheme}// (requires explicit approval)`);
      }
      return { url: clean, scheme, dangerous: true };
    }
    if (!ALLOWED_SCHEMES.has(scheme)) {
      throw new Error(`Unsupported URL scheme: ${scheme}//`);
    }
    return { url: parsed.toString(), scheme, dangerous: false };
  }

  async function requestApproval({ kind, title, message, url = '', dangerous = false }) {
    if (typeof runtime.approvalProvider === 'function') {
      return Boolean(await runtime.approvalProvider({ kind, title, message, url, dangerous }));
    }
    if (typeof window !== 'undefined' && window.PDLShell?.confirmSheet) {
      return new Promise((resolve) => {
        let settled = false;
        const finish = (v) => {
          if (settled) return;
          settled = true;
          resolve(v);
        };
        window.PDLShell.confirmSheet({
          title,
          message,
          confirmLabel: dangerous ? 'Allow restricted URL' : 'Approve',
          danger: dangerous
        }, () => finish(true));
        const wrap = document.getElementById('sheetWrap');
        if (wrap) {
          const obs = new MutationObserver(() => {
            if (wrap.hidden) { obs.disconnect(); finish(false); }
          });
          obs.observe(wrap, { attributes: true, attributeFilter: ['hidden'] });
        }
      });
    }
    return false;
  }

  function renderIndicator() {
    if (typeof document === 'undefined' || !document.body) return;
    if (!runtime.active) {
      if (runtime.barEl) {
        runtime.barEl.remove();
        runtime.barEl = null;
      }
      return;
    }
    if (!runtime.barEl) {
      const bar = document.createElement('div');
      bar.id = 'qlBrowserAgentBar';
      bar.setAttribute('role', 'status');
      bar.style.cssText = [
        'position:fixed', 'top:8px', 'left:12px', 'right:12px', 'z-index:9999',
        'display:flex', 'align-items:center', 'gap:8px', 'padding:8px 12px',
        'border-radius:12px', 'background:#0d141d', 'color:#e8eef6',
        'border:1px solid rgba(61,220,151,0.45)', 'box-shadow:0 8px 24px rgba(0,0,0,0.45)',
        'font-family:system-ui,sans-serif', 'font-size:12px'
      ].join(';');
      bar.innerHTML = `
        <span style="width:8px;height:8px;border-radius:50%;background:#3ddc97;flex:0 0 auto"></span>
        <strong style="color:#3ddc97;flex:0 0 auto">Agent Browser</strong>
        <span id="qlBrowserAgentUrl" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#8d9bad"></span>
        <button type="button" id="qlBrowserAgentStop" style="background:#c62828;color:#fff;border:0;border-radius:8px;padding:4px 10px;font-weight:700;cursor:pointer">Stop</button>
      `;
      document.body.appendChild(bar);
      bar.querySelector('#qlBrowserAgentStop')?.addEventListener('click', () => {
        stop();
      });
      runtime.barEl = bar;
    }
    const urlEl = runtime.barEl.querySelector('#qlBrowserAgentUrl');
    if (urlEl) urlEl.textContent = runtime.currentUrl || 'about:blank';
  }

  function ensureActive() {
    if (runtime.stopped) throw new Error('Browser control stopped by user');
    if (!runtime.active) throw new Error('Browser control session is not active');
  }

  function nativeExec(payload) {
    const raw = window.PDLNative.browserAgentCommand(JSON.stringify(payload));
    const parsed = JSON.parse(raw || '{}');
    if (!parsed.ok) throw new Error(parsed.error || 'Native browser action failed');
    return parsed;
  }

  async function startSession({ agentName = 'Quantum Agent', reason = 'Automate web workflow' } = {}) {
    if (runtime.active) return { ok: true, sessionId: runtime.sessionId };
    runtime.stopped = false;
    runtime.agentName = agentName;

    if (hasNativeBrowser() && !runtime.driver) {
      nativeExec({ action: 'start', agent: agentName, reason });
    } else {
      const ok = await requestApproval({
        kind: 'session',
        title: 'Allow Agent Browser Control?',
        message: `${agentName} wants to open an isolated browser session.\n\nPurpose: ${reason}\n\nYou will approve every URL before navigating and can tap Stop at any time. Credentials and vault secrets are never shared.`
      });
      if (!ok) throw new Error('Browser session declined by user');
    }

    runtime.active = true;
    runtime.sessionId = 'br_' + Date.now().toString(36);
    runtime.currentUrl = 'about:blank';
    runtime.history = ['about:blank'];
    runtime.historyIdx = 0;
    renderIndicator();
    return { ok: true, sessionId: runtime.sessionId };
  }

  async function navigate(rawUrl, { allowDangerousScheme = false } = {}) {
    ensureActive();
    const checked = validateBrowserUrl(rawUrl, { allowDangerousScheme });

    if (hasNativeBrowser() && !runtime.driver) {
      const res = nativeExec({
        action: 'navigate',
        url: checked.url,
        allowDangerousScheme: checked.dangerous
      });
      runtime.currentUrl = res.url || checked.url;
      renderIndicator();
      return { ok: true, url: runtime.currentUrl };
    }

    const approved = await requestApproval({
      kind: 'navigate',
      title: checked.dangerous ? 'Approve Restricted Scheme?' : 'Navigate Browser?',
      message: checked.dangerous
        ? `WARNING: Restricted URL scheme (${checked.scheme}//).\n\nTarget URL:\n${checked.url}`
        : `Allow ${runtime.agentName} to navigate to:\n\n${checked.url}`,
      url: checked.url,
      dangerous: checked.dangerous
    });
    if (!approved) throw new Error('Navigation cancelled by user');
    ensureActive();

    if (runtime.driver) {
      await runtime.driver.navigate(checked.url);
    } else if (typeof document !== 'undefined' && document.body) {
      if (!runtime.iframeEl) {
        const frame = document.createElement('iframe');
        frame.id = 'qlBrowserAgentFrame';
        frame.setAttribute('sandbox', 'allow-scripts allow-forms');
        frame.style.cssText = 'position:fixed;top:52px;left:12px;right:12px;bottom:76px;width:calc(100% - 24px);height:calc(100% - 132px);z-index:9998;border:1px solid rgba(255,255,255,.15);border-radius:12px;background:#fff';
        document.body.appendChild(frame);
        runtime.iframeEl = frame;
      }
      runtime.iframeEl.src = checked.url;
    }

    runtime.history = runtime.history.slice(0, runtime.historyIdx + 1);
    runtime.history.push(checked.url);
    runtime.historyIdx = runtime.history.length - 1;
    runtime.currentUrl = checked.url;
    renderIndicator();
    return { ok: true, url: checked.url };
  }

  async function screenshot() {
    ensureActive();
    if (hasNativeBrowser() && !runtime.driver) {
      return nativeExec({ action: 'screenshot' });
    }
    if (runtime.driver?.screenshot) {
      return runtime.driver.screenshot();
    }
    return { ok: true, mimeType: 'text/plain', base64: '', note: 'DOM snapshot mode (non-native browser)' };
  }

  async function click(selector) {
    ensureActive();
    if (!selector) throw new Error('Selector is required');
    if (hasNativeBrowser() && !runtime.driver) return nativeExec({ action: 'click', selector });
    if (runtime.driver) return runtime.driver.click(selector);
    const doc = runtime.iframeEl?.contentDocument;
    const el = doc?.querySelector?.(selector);
    if (!el) throw new Error(`Element not found: ${selector}`);
    el.click();
    return { ok: true };
  }

  async function type(selector, text) {
    ensureActive();
    if (!selector) throw new Error('Selector is required');
    if (hasNativeBrowser() && !runtime.driver) return nativeExec({ action: 'type', selector, text: String(text ?? '') });
    if (runtime.driver) return runtime.driver.type(selector, String(text ?? ''));
    const doc = runtime.iframeEl?.contentDocument;
    const el = doc?.querySelector?.(selector);
    if (!el) throw new Error(`Element not found: ${selector}`);
    el.value = String(text ?? '');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true };
  }

  async function readText(selector = '') {
    ensureActive();
    if (hasNativeBrowser() && !runtime.driver) return nativeExec({ action: 'readText', selector });
    if (runtime.driver) return runtime.driver.readText(selector);
    const doc = runtime.iframeEl?.contentDocument;
    const el = selector ? doc?.querySelector?.(selector) : doc?.body;
    if (!el) throw new Error(`Element not found: ${selector || 'body'}`);
    return { ok: true, text: el.innerText ?? el.textContent ?? '', url: runtime.currentUrl };
  }

  async function waitFor(selector, { timeoutMs = 5000 } = {}) {
    ensureActive();
    if (!selector) throw new Error('Selector is required');
    if (hasNativeBrowser() && !runtime.driver) return nativeExec({ action: 'waitFor', selector, timeoutMs });
    if (runtime.driver?.waitFor) return runtime.driver.waitFor(selector, timeoutMs, () => runtime.stopped);

    const deadline = Date.now() + Math.max(100, Number(timeoutMs) || 5000);
    while (!runtime.stopped && Date.now() < deadline) {
      const doc = runtime.iframeEl?.contentDocument;
      if (doc?.querySelector?.(selector)) return { ok: true };
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(runtime.stopped ? 'Browser control stopped by user' : `Timed out waiting for ${selector}`);
  }

  async function back() {
    ensureActive();
    if (hasNativeBrowser() && !runtime.driver) return nativeExec({ action: 'back' });
    if (runtime.driver?.back) {
      const res = await runtime.driver.back();
      if (res?.url) runtime.currentUrl = res.url;
      renderIndicator();
      return res;
    }
    if (runtime.historyIdx <= 0) throw new Error('No back history');
    runtime.historyIdx -= 1;
    const prev = runtime.history[runtime.historyIdx];
    runtime.currentUrl = prev;
    if (runtime.iframeEl) runtime.iframeEl.src = prev;
    renderIndicator();
    return { ok: true, url: prev };
  }

  async function close() {
    runtime.active = false;
    runtime.sessionId = null;
    if (hasNativeBrowser() && !runtime.driver) {
      try { window.PDLNative.browserAgentCommand(JSON.stringify({ action: 'close' })); } catch { /* ignore */ }
    }
    if (runtime.driver?.close) {
      try { await runtime.driver.close(); } catch { /* ignore */ }
    }
    if (runtime.iframeEl) {
      runtime.iframeEl.remove();
      runtime.iframeEl = null;
    }
    renderIndicator();
    return { ok: true };
  }

  function stop() {
    runtime.stopped = true;
    return close();
  }

  function configureTestHooks({ driver = null, approvalProvider = null } = {}) {
    runtime.driver = driver;
    runtime.approvalProvider = approvalProvider;
  }

  window.PDLBrowserAgent = {
    validateBrowserUrl,
    startSession,
    navigate,
    screenshot,
    click,
    type,
    readText,
    waitFor,
    back,
    close,
    stop,
    configureTestHooks,
    state: () => ({
      active: runtime.active,
      stopped: runtime.stopped,
      sessionId: runtime.sessionId,
      currentUrl: runtime.currentUrl
    })
  };
})();
