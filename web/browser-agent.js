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
        try {
          if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
            window.dispatchEvent(new CustomEvent('pdl:browser-stop'));
          }
        } catch { /* ignore */ }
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

  function getAuditVault() {
    try {
      if (typeof window !== 'undefined' && window.PDLVault && typeof window.PDLVault.logAudit === 'function') {
        return window.PDLVault;
      }
    } catch { /* ignore */ }
    return null;
  }

  function auditBrowserAction(event, detail = {}) {
    try {
      const vault = getAuditVault();
      if (vault) vault.logAudit(event, detail);
    } catch { /* ignore audit failures */ }
  }

  async function startSession({ agentName = 'Quantum Agent', reason = 'Automate web workflow', allowAll = false } = {}) {
    if (runtime.active) return { ok: true, sessionId: runtime.sessionId };
    runtime.stopped = false;
    runtime.agentName = agentName;

    if (hasNativeBrowser() && !runtime.driver) {
      nativeExec({ action: 'start', agent: agentName, reason });
    } else if (!allowAll) {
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
    auditBrowserAction('browser.session', { action: 'browser.session', status: 'active', reason: reason });
    return { ok: true, sessionId: runtime.sessionId };
  }

  async function navigate(rawUrl, { allowDangerousScheme = false, allowAll = false } = {}) {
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

    // Allow all only skips approval for safe http(s)/about URLs. Dangerous
    // schemes (file:, javascript:, vbscript:, data:) always require an
    // explicit approval and are rejected unless allowDangerousScheme is set.
    const skipApproval = !!allowAll && !checked.dangerous;
    if (!skipApproval) {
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
    }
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
    return close().then((res) => {
      auditBrowserAction('browser.session', { action: 'browser.session', status: 'stopped' });
      return res;
    });
  }

  function configureTestHooks({ driver = null, approvalProvider = null } = {}) {
    runtime.driver = driver;
    runtime.approvalProvider = approvalProvider;
  }

  /* ---------------- provider-agnostic tools ---------------- */

  const TOOL_DEFINITIONS = [
    {
      name: 'navigate',
      description: 'Open an http(s) URL in the isolated agent browser. The user must approve every navigation.',
      parameters: {
        type: 'object',
        properties: { url: { type: 'string', description: 'Absolute http:// or https:// URL to open.' } },
        required: ['url'],
        additionalProperties: false
      }
    },
    {
      name: 'screenshot',
      description: 'Capture a PNG screenshot of the current agent browser page (returns an image payload or an explicit image-unavailable fallback).',
      parameters: { type: 'object', properties: {}, additionalProperties: false }
    },
    {
      name: 'click',
      description: 'Click the first element matching a CSS selector in the current agent browser page.',
      parameters: {
        type: 'object',
        properties: { selector: { type: 'string', description: 'CSS selector for the element to click.' } },
        required: ['selector'],
        additionalProperties: false
      }
    },
    {
      name: 'type',
      description: 'Set the value of the first element matching a CSS selector and dispatch input/change events.',
      parameters: {
        type: 'object',
        properties: {
          selector: { type: 'string', description: 'CSS selector for the input/textarea element.' },
          text: { type: 'string', description: 'Text to enter.' }
        },
        required: ['selector', 'text'],
        additionalProperties: false
      }
    },
    {
      name: 'readText',
      description: 'Read visible text from the current agent browser page (optionally limited to a CSS selector).',
      parameters: {
        type: 'object',
        properties: { selector: { type: 'string', description: 'Optional CSS selector; defaults to the page body.' } },
        additionalProperties: false
      }
    },
    {
      name: 'waitFor',
      description: 'Wait until an element matching a CSS selector appears in the current agent browser page.',
      parameters: {
        type: 'object',
        properties: {
          selector: { type: 'string', description: 'CSS selector to wait for.' },
          timeoutMs: { type: 'number', description: 'Timeout in milliseconds (default 5000, maximum 30000).' }
        },
        required: ['selector'],
        additionalProperties: false
      }
    },
    {
      name: 'back',
      description: 'Navigate back in the agent browser history.',
      parameters: { type: 'object', properties: {}, additionalProperties: false }
    },
    {
      name: 'close',
      description: 'Close the agent browser session and clear the controlled WebView.',
      parameters: { type: 'object', properties: {}, additionalProperties: false }
    }
  ];

  function toolDefinitions() {
    return TOOL_DEFINITIONS.map((tool) => JSON.parse(JSON.stringify(tool)));
  }

  class ToolArgumentError extends Error {}

  function normalizeToolArgs(rawArgs) {
    if (rawArgs == null) return {};
    if (typeof rawArgs === 'string') {
      if (!rawArgs.trim()) return {};
      try {
        const parsed = JSON.parse(rawArgs);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new ToolArgumentError('Tool arguments must be a JSON object');
        }
        return parsed;
      } catch (err) {
        if (err instanceof ToolArgumentError) throw err;
        throw new ToolArgumentError(`Malformed tool arguments JSON: ${err.message}`);
      }
    }
    if (typeof rawArgs !== 'object' || Array.isArray(rawArgs)) {
      throw new ToolArgumentError('Tool arguments must be an object');
    }
    return rawArgs;
  }

  function requireStringArg(args, key, { allowEmpty = false } = {}) {
    const value = args[key];
    if (typeof value !== 'string') throw new ToolArgumentError(`${key} must be a string`);
    if (!allowEmpty && !value.trim()) throw new ToolArgumentError(`${key} cannot be empty`);
    return allowEmpty ? value : value.trim();
  }

  function validateToolArgs(name, args) {
    switch (name) {
      case 'navigate':
        return { url: requireStringArg(args, 'url') };
      case 'click':
        return { selector: requireStringArg(args, 'selector') };
      case 'type':
        return { selector: requireStringArg(args, 'selector'), text: requireStringArg(args, 'text', { allowEmpty: true }) };
      case 'readText':
        if (args.selector != null && typeof args.selector !== 'string') {
          throw new ToolArgumentError('selector must be a string when provided');
        }
        return { selector: args.selector ? args.selector.trim() : '' };
      case 'waitFor': {
        const selector = requireStringArg(args, 'selector');
        let timeoutMs = 5000;
        if (args.timeoutMs != null) {
          const n = Number(args.timeoutMs);
          if (!Number.isFinite(n) || n <= 0) throw new ToolArgumentError('timeoutMs must be a positive number');
          timeoutMs = Math.min(30000, Math.max(100, Math.round(n)));
        }
        return { selector, timeoutMs };
      }
      case 'screenshot':
      case 'back':
      case 'close':
        return {};
      default:
        throw new ToolArgumentError(`Unknown browser tool: ${name}`);
    }
  }

  function imageFromScreenshot(res) {
    const base64 = res && typeof res.base64 === 'string' ? res.base64 : '';
    const mimeType = res && typeof res.mimeType === 'string' ? res.mimeType : '';
    if (!base64 || !/^image\//i.test(mimeType)) return null;
    const dataUrl = `data:${mimeType};base64,${base64}`;
    return {
      mimeType,
      base64,
      dataUrl,
      width: res.width || null,
      height: res.height || null,
      gemini: { inlineData: { mimeType, data: base64 } },
      openai: { type: 'image_url', image_url: { url: dataUrl } }
    };
  }

  function normalizeScreenshotResult(res, { providerId = '' } = {}) {
    if (res && res.ok === false) {
      return { ok: false, error: res.error || 'Screenshot failed' };
    }
    const image = imageFromScreenshot(res);
    if (!image) {
      const reason = (res && (res.note || res.noteText || res.text)) || 'Browser driver returned no image data';
      return {
        ok: true,
        type: 'text',
        imageUnavailable: true,
        text: `Image unavailable: ${reason}`,
        note: String(reason)
      };
    }
    const result = {
      ok: true,
      type: 'image',
      imageUnavailable: false,
      mimeType: image.mimeType,
      base64: image.base64,
      dataUrl: image.dataUrl,
      width: image.width,
      height: image.height,
      // Provider-shaped payloads, ready to embed in Gemini/OpenAI/Ollama requests.
      providerPayload: {
        gemini: image.gemini,
        openai: image.openai,
        ollama: { images: [image.base64] }
      },
      inlineData: image.gemini.inlineData,
      image_url: image.openai.image_url
    };
    if (providerId === 'gemini') result.payload = image.gemini;
    else if (providerId === 'ollama') result.payload = { images: [image.base64] };
    else if (providerId) result.payload = image.openai;
    return result;
  }

  function toSerializableResult(raw) {
    if (!raw || typeof raw !== 'object') return { ok: true };
    try {
      const out = JSON.parse(JSON.stringify(raw));
      if (out && typeof out === 'object' && typeof out.ok === 'undefined') out.ok = true;
      return out;
    } catch {
      return { ok: true, note: 'Tool returned a non-serializable value' };
    }
  }

  async function executeTool(name, rawArgs = {}, options = {}) {
    const toolName = String(name || '').trim();
    if (!toolName) {
      auditBrowserAction('browser.tool', { action: 'browser.tool', tool: '', status: 'error', error: 'Tool name is required' });
      return { ok: false, error: 'Tool name is required' };
    }
    if (!TOOL_DEFINITIONS.some((tool) => tool.name === toolName)) {
      auditBrowserAction(`browser.${toolName}`, { action: 'browser.tool', tool: toolName, status: 'blocked', error: `Unknown browser tool: ${toolName}` });
      return { ok: false, error: `Unknown browser tool: ${toolName}` };
    }

    let args;
    try {
      args = validateToolArgs(toolName, normalizeToolArgs(rawArgs));
    } catch (err) {
      const message = err && err.message ? err.message : 'Invalid tool arguments';
      auditBrowserAction(`browser.${toolName}`, { action: 'browser.tool', tool: toolName, status: 'blocked', error: message });
      return { ok: false, error: message };
    }

    const providerId = options && typeof options.providerId === 'string' ? options.providerId : '';
    const agentName = options && options.agentName ? String(options.agentName) : 'Quantum Agent';
    const allowAll = !!(options && options.allowAll);

    try {
      if (toolName === 'close') {
        await close();
        auditBrowserAction(`browser.${toolName}`, { action: 'browser.tool', tool: toolName, status: 'done' });
        return { ok: true, closed: true };
      }

      // startSession() must run before the first tool call of any session.
      if (!runtime.active) {
        await startSession({
          agentName,
          reason: `AI requested browser tool: ${toolName}`,
          allowAll
        });
      }

      let raw;
      switch (toolName) {
        case 'navigate':
          raw = await navigate(args.url, { allowAll });
          break;
        case 'screenshot':
          raw = await screenshot();
          break;
        case 'click':
          raw = await click(args.selector);
          break;
        case 'type':
          raw = await type(args.selector, args.text);
          break;
        case 'readText':
          raw = await readText(args.selector || '');
          break;
        case 'waitFor':
          raw = await waitFor(args.selector, { timeoutMs: args.timeoutMs });
          break;
        case 'back':
          raw = await back();
          break;
        default:
          return { ok: false, error: `Unknown browser tool: ${toolName}` };
      }

      let result;
      if (toolName === 'screenshot') {
        result = normalizeScreenshotResult(raw, { providerId });
      } else {
        result = toSerializableResult(raw);
      }
      const baseAudit = { action: 'browser.tool', tool: toolName, status: 'done' };
      if (toolName === 'navigate') baseAudit.url = args.url;
      if (toolName === 'click' || toolName === 'type' || toolName === 'readText' || toolName === 'waitFor') baseAudit.selector = args.selector;
      if (toolName === 'type') baseAudit.text = args.text;
      auditBrowserAction(`browser.${toolName}`, baseAudit);
      return result;
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      if (/declined by user|denied by user|cancelled by user/i.test(message)) {
        auditBrowserAction(`browser.${toolName}`, { action: 'browser.tool', tool: toolName, status: 'denied', error: message });
        return { ok: false, error: 'denied by user' };
      }
      const status = /Blocked/.test(message) ? 'blocked' : 'error';
      auditBrowserAction(`browser.${toolName}`, { action: 'browser.tool', tool: toolName, status, error: message });
      return { ok: false, error: message };
    }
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
    toolDefinitions,
    executeTool,
    state: () => ({
      active: runtime.active,
      stopped: runtime.stopped,
      sessionId: runtime.sessionId,
      currentUrl: runtime.currentUrl
    })
  };
})();
