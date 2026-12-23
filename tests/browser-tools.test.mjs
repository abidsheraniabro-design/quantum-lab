import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function createStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear()
  };
}

function createFakePageDriver({ screenshotFallback = false } = {}) {
  const history = [];
  let idx = -1;
  const dom = { inputVal: '', statusText: 'Home Page', delayedShown: false };
  return {
    dom,
    history,
    screenshotFallback,
    async navigate(url) {
      history.splice(idx + 1);
      history.push(url);
      idx = history.length - 1;
      dom.statusText = url.includes('page2') ? 'Page 2 Loaded' : 'Home Page';
    },
    async type(selector, text) {
      if (selector !== '#nameInput') throw new Error('Unknown input');
      dom.inputVal = text;
      return { ok: true };
    },
    async click(selector) {
      if (selector !== '#submitBtn') throw new Error('Unknown button');
      dom.statusText = `Hello ${dom.inputVal}`;
      return { ok: true };
    },
    async readText(selector) {
      if (selector === '#status') return { ok: true, text: dom.statusText };
      return { ok: true, text: `${dom.statusText} (${dom.inputVal})`, url: history[idx] || 'about:blank' };
    },
    async waitFor(selector, timeoutMs, isStopped) {
      const end = Date.now() + timeoutMs;
      while (!isStopped() && Date.now() < end) {
        if (selector === '#doneBanner' && dom.delayedShown) return { ok: true };
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error(isStopped() ? 'Browser control stopped by user' : 'Timed out');
    },
    async screenshot() {
      if (screenshotFallback) {
        return { ok: true, mimeType: 'text/plain', base64: '', note: 'DOM snapshot mode (non-native browser)' };
      }
      return { ok: true, mimeType: 'image/png', base64: 'ZmFrZQ==', width: 320, height: 480 };
    },
    async back() {
      if (idx <= 0) throw new Error('No back history');
      idx -= 1;
      return { ok: true, url: history[idx] };
    },
    async close() {}
  };
}

function loadBrowserAgent(extra = {}) {
  const context = {
    console,
    URL,
    TextEncoder,
    TextDecoder,
    Event: class Event { constructor(type) { this.type = type; } },
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    setTimeout,
    clearTimeout,
    ...extra
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(read('web/browser-agent.js'), context, { filename: 'web/browser-agent.js' });
  return { context, agent: context.PDLBrowserAgent };
}

function sseResponse(lines) {
  const enc = new TextEncoder();
  const chunks = lines.map((line) => enc.encode(line + '\n'));
  let i = 0;
  return {
    ok: true,
    status: 200,
    body: {
      getReader: () => ({
        read: async () => (i < chunks.length ? { done: false, value: chunks[i++] } : { done: true })
      })
    }
  };
}

function bootProviders({ fetchImpl, httpFetchImpl } = {}) {
  const fetchStub = fetchImpl || (async () => { throw new Error('no fetch stub'); });
  const httpStub = httpFetchImpl || (async () => { throw new Error('no httpFetch stub'); });
  const context = {
    console,
    TextEncoder,
    TextDecoder,
    localStorage: createStorage(),
    performance,
    fetch: fetchStub
  };
  context.window = context;
  context.PDLVault = {
    redactSecrets: (s) => s,
    httpFetch: httpStub,
    getSecret: async () => 'test-key',
    hasSecret: async () => true,
    logAudit: () => {}
  };
  vm.createContext(context);
  vm.runInContext(read('web/providers.js'), context, { filename: 'web/providers.js' });
  return context;
}

function bootChat({ streamComplete, driver, approvalProvider }) {
  const context = {
    console,
    URL,
    TextEncoder,
    TextDecoder,
    setTimeout,
    clearTimeout,
    AbortController,
    localStorage: createStorage(),
    Event: class Event { constructor(type) { this.type = type; } },
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    document: {
      body: null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {}
    }
  };
  context.window = context;
  const listeners = new Map();
  context.window.addEventListener = (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, []);
    listeners.get(type).push(fn);
  };
  context.window.dispatchEvent = (event) => {
    for (const fn of listeners.get(event.type) || []) fn(event);
    return true;
  };
  context.PDLVault = {
    loadProjects: () => [],
    listProjectFiles: async () => [],
    loadSettings: () => ({}),
    saveSettings: () => {},
    redactSecrets: (s) => s
  };
  context.PDLSettings = { contextPrompt: () => '', expandSlash: (text) => text };
  context.PDLProviders = {
    resolveChatTarget: async () => ({ providerId: 'gemini', model: 'gemini-3.6-flash' }),
    getProviderMeta: () => ({ name: 'Google Gemini', models: [] }),
    getUsage: () => ({ requests: 0, promptTokens: 0, completionTokens: 0, byProvider: {} }),
    getConnectedProviders: async () => [],
    streamComplete
  };
  vm.createContext(context);
  vm.runInContext(read('web/browser-agent.js'), context, { filename: 'web/browser-agent.js' });
  if (driver || approvalProvider) {
    context.PDLBrowserAgent.configureTestHooks({ driver, approvalProvider });
  }
  vm.runInContext(read('web/chat.js'), context, { filename: 'web/chat.js' });
  return context;
}

function bootAgents({ complete, driver, approvalProvider }) {
  const context = {
    console,
    URL,
    TextEncoder,
    TextDecoder,
    setTimeout,
    clearTimeout,
    localStorage: createStorage(),
    Event: class Event { constructor(type) { this.type = type; } },
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    document: { body: null, querySelector: () => null, querySelectorAll: () => [] }
  };
  context.window = context;
  context.window.addEventListener = () => {};
  context.window.dispatchEvent = () => true;
  context.PDLVault = {
    loadProjects: () => [{ id: 'p1', name: 'Demo', type: 'node' }],
    listProjectFiles: async () => [],
    loadSettings: () => ({}),
    saveSettings: () => {},
    writeProjectFile: async () => true,
    logAudit: () => {},
    redactSecrets: (s) => s
  };
  context.PDLProviders = {
    PROVIDERS: [{ id: 'gemini' }],
    getConnectedProviders: async () => [{ id: 'gemini' }],
    loadAgentRouting: () => ({
      architect: { provider: 'gemini', model: 'gemini-3.6-flash' },
      developer: { provider: 'gemini', model: 'gemini-3.6-flash' },
      debugger: { provider: 'gemini', model: 'gemini-3.6-flash' },
      tester: { provider: 'gemini', model: 'gemini-3.6-flash' },
      fallbackOrder: []
    }),
    getProviderState: (id) => (id === 'gemini'
      ? { id: 'gemini', connected: true, customModel: '', models: [{ id: 'gemini-3.6-flash' }] }
      : { id, connected: false, models: [] }),
    complete
  };
  vm.createContext(context);
  vm.runInContext(read('web/browser-agent.js'), context, { filename: 'web/browser-agent.js' });
  context.PDLBrowserAgent.configureTestHooks({ driver, approvalProvider });
  vm.runInContext(read('web/agents.js'), context, { filename: 'web/agents.js' });
  return context;
}

test('browser-agent exposes provider-agnostic tool schemas and runs the session gate before the first tool call', async () => {
  const { agent } = loadBrowserAgent();
  const defs = agent.toolDefinitions();
  const names = Array.from(defs, (d) => d.name).sort();
  assert.deepEqual(names, ['back', 'click', 'close', 'navigate', 'readText', 'screenshot', 'type', 'waitFor']);
  for (const def of defs) {
    assert.equal(typeof def.description, 'string');
    assert.ok(def.description.length > 0);
    assert.equal(def.parameters.type, 'object');
  }
  // Returned definitions are defensive copies.
  defs[0].name = 'mutated';
  assert.notEqual(agent.toolDefinitions()[0].name, 'mutated');

  const driver = createFakePageDriver();
  const approvals = [];
  agent.configureTestHooks({
    driver,
    approvalProvider: async (req) => { approvals.push(req); return true; }
  });
  assert.equal(agent.state().active, false);

  const nav = await agent.executeTool('navigate', { url: 'https://example.com' }, { providerId: 'gemini' });
  assert.equal(nav.ok, true);
  assert.equal(nav.url, 'https://example.com/');
  assert.equal(approvals.filter((a) => a.kind === 'session').length, 1, 'startSession must run before first tool');
  assert.ok(approvals.some((a) => a.kind === 'navigate' && a.url === 'https://example.com/'));
  assert.equal(agent.state().active, true);
  assert.deepEqual(driver.history, ['https://example.com/']);

  const typed = await agent.executeTool('type', { selector: '#nameInput', text: 'Quantum' });
  assert.equal(typed.ok, true);
  const clicked = await agent.executeTool('click', { selector: '#submitBtn' });
  assert.equal(clicked.ok, true);
  const read = await agent.executeTool('readText', { selector: '#status' });
  assert.equal(read.text, 'Hello Quantum');

  const closed = await agent.executeTool('close', {});
  assert.equal(closed.closed, true);
  assert.equal(agent.state().active, false);
});

test('browser-agent screenshot returns provider-shaped image payloads and a marked text-only fallback', async () => {
  const imageAgent = loadBrowserAgent().agent;
  imageAgent.configureTestHooks({
    driver: createFakePageDriver(),
    approvalProvider: async () => true
  });
  const forGemini = await imageAgent.executeTool('screenshot', {}, { providerId: 'gemini' });
  assert.equal(forGemini.ok, true);
  assert.equal(forGemini.type, 'image');
  assert.equal(forGemini.imageUnavailable, false);
  assert.equal(forGemini.providerPayload.gemini.inlineData.mimeType, 'image/png');
  assert.equal(forGemini.providerPayload.gemini.inlineData.data, 'ZmFrZQ==');
  assert.equal(forGemini.payload.inlineData.mimeType, 'image/png');
  assert.equal(forGemini.payload.inlineData.data, 'ZmFrZQ==');

  const forOpenai = await imageAgent.executeTool('screenshot', {}, { providerId: 'openrouter' });
  assert.equal(forOpenai.payload.type, 'image_url');
  assert.equal(forOpenai.payload.image_url.url, 'data:image/png;base64,ZmFrZQ==');

  const fallbackAgent = loadBrowserAgent().agent;
  fallbackAgent.configureTestHooks({
    driver: createFakePageDriver({ screenshotFallback: true }),
    approvalProvider: async () => true
  });
  const fallback = await fallbackAgent.executeTool('screenshot', {}, { providerId: 'gemini' });
  assert.equal(fallback.ok, true);
  assert.equal(fallback.type, 'text');
  assert.equal(fallback.imageUnavailable, true);
  assert.match(fallback.text, /Image unavailable/);
  assert.match(fallback.text, /DOM snapshot mode/);
});

test('browser-agent denial returns denied by user and dangerous schemes never reach the driver', async () => {
  const driver = createFakePageDriver();
  const agent = loadBrowserAgent().agent;
  agent.configureTestHooks({ driver, approvalProvider: async () => false });

  const sessionDenied = await agent.executeTool('navigate', { url: 'https://example.com' });
  assert.equal(sessionDenied.ok, false);
  assert.equal(sessionDenied.error, 'denied by user');
  assert.equal(agent.state().active, false);
  assert.deepEqual(driver.history, []);

  const agent2 = loadBrowserAgent().agent;
  const driver2 = createFakePageDriver();
  agent2.configureTestHooks({
    driver: driver2,
    approvalProvider: async (req) => req.kind === 'session'
  });
  const navDenied = await agent2.executeTool('navigate', { url: 'https://blocked.example/' });
  assert.equal(navDenied.ok, false);
  assert.equal(navDenied.error, 'denied by user');
  assert.equal(driver2.history.length, 0);

  const blocked = await agent2.executeTool('navigate', { url: 'file:///etc/passwd' });
  assert.equal(blocked.ok, false);
  assert.match(blocked.error, /Blocked URL scheme/);
  assert.equal(driver2.history.length, 0);

  const jsBlocked = await agent2.executeTool('navigate', { url: 'javascript:alert(1)' });
  assert.equal(jsBlocked.ok, false);
  assert.match(jsBlocked.error, /Blocked URL scheme/);
});

test('browser-agent malformed tool arguments return error results without throwing', async () => {
  const driver = createFakePageDriver();
  const agent = loadBrowserAgent().agent;
  agent.configureTestHooks({ driver, approvalProvider: async () => true });

  const badJson = await agent.executeTool('navigate', '{not json');
  assert.equal(badJson.ok, false);
  assert.match(badJson.error, /Malformed tool arguments/);

  const missingUrl = await agent.executeTool('navigate', {});
  assert.equal(missingUrl.ok, false);
  assert.match(missingUrl.error, /url/);

  const badTimeout = await agent.executeTool('waitFor', { selector: '#x', timeoutMs: -5 });
  assert.equal(badTimeout.ok, false);
  assert.match(badTimeout.error, /timeoutMs/);

  const unknown = await agent.executeTool('destroyEverything', {});
  assert.equal(unknown.ok, false);
  assert.match(unknown.error, /Unknown browser tool/);

  const arrayArgs = await agent.executeTool('click', []);
  assert.equal(arrayArgs.ok, false);
  assert.equal(agent.state().active, false);
  assert.deepEqual(driver.history, []);
});

test('providers forward tool schemas and parse Gemini + OpenAI-compatible tool calls (non-streaming and streaming)', async () => {
  const requests = [];
  const context = bootProviders({
    httpFetchImpl: async (url, options) => {
      const body = JSON.parse(options.body);
      requests.push({ url: String(url), body });
      if (String(url).includes('generativelanguage')) {
        return {
          ok: true,
          status: 200,
          body: JSON.stringify({
            candidates: [{
              content: {
                parts: [
                  { functionCall: { id: 'g1', name: 'navigate', args: { url: 'https://example.com' } } }
                ]
              }
            }],
            usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2 }
          })
        };
      }
      return {
        ok: true,
        status: 200,
        body: JSON.stringify({
          choices: [{
            message: {
              content: '',
              tool_calls: [{
                id: 'o1',
                type: 'function',
                function: { name: 'click', arguments: '{"selector":"#go"}' }
              }]
            }
          }],
          usage: {}
        })
      };
    }
  });
  const PDL = context.PDLProviders;
  const tools = [{
    name: 'navigate',
    description: 'Open URL',
    parameters: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] }
  }, {
    name: 'click',
    description: 'Click',
    parameters: { type: 'object', properties: { selector: { type: 'string' } }, required: ['selector'] }
  }];

  const gem = await PDL.complete({
    providerId: 'gemini',
    model: 'gemini-3.6-flash',
    system: 'sys',
    tools,
    skipFallback: true,
    messages: [
      { role: 'user', content: 'open it' },
      { role: 'assistant', content: '', toolCalls: [{ id: 'a1', name: 'navigate', args: { url: 'https://a.test' } }] },
      { role: 'tool', toolCallId: 'a1', name: 'navigate', result: { ok: true, url: 'https://a.test' } }
    ]
  });
  assert.deepEqual(JSON.parse(JSON.stringify(gem.toolCalls)), [{ id: 'g1', name: 'navigate', args: { url: 'https://example.com' } }]);
  const gemReq = requests.find((r) => r.url.includes('generativelanguage'));
  assert.ok(Array.isArray(gemReq.body.tools?.[0]?.functionDeclarations));
  assert.equal(gemReq.body.tools[0].functionDeclarations.length, 2);
  const modelParts = gemReq.body.contents.find((c) => c.role === 'model').parts;
  assert.ok(modelParts.some((p) => p.functionCall?.name === 'navigate'));
  const toolParts = gemReq.body.contents.find((c) => c.parts?.some((p) => p.functionResponse));
  assert.equal(toolParts.parts[0].functionResponse.name, 'navigate');
  assert.equal(toolParts.parts[0].functionResponse.response.url, 'https://a.test');

  const openai = await PDL.complete({
    providerId: 'openrouter',
    model: 'test/model',
    tools,
    skipFallback: true,
    messages: [
      { role: 'user', content: 'click it' },
      { role: 'assistant', content: '', toolCalls: [{ id: 'a2', name: 'click', args: { selector: '#go' } }] },
      { role: 'tool', toolCallId: 'a2', name: 'click', result: { ok: true } }
    ]
  });
  assert.deepEqual(JSON.parse(JSON.stringify(openai.toolCalls)), [{ id: 'o1', name: 'click', args: { selector: '#go' } }]);
  const oaReq = requests.find((r) => r.url.includes('openrouter'));
  assert.equal(oaReq.body.tools[0].type, 'function');
  assert.equal(oaReq.body.tools[0].function.name, 'navigate');
  const assistantMsg = oaReq.body.messages.find((m) => m.role === 'assistant' && m.tool_calls);
  assert.equal(assistantMsg.tool_calls[0].id, 'a2');
  assert.deepEqual(JSON.parse(assistantMsg.tool_calls[0].function.arguments), { selector: '#go' });
  const toolMsg = oaReq.body.messages.find((m) => m.role === 'tool');
  assert.equal(toolMsg.tool_call_id, 'a2');
  assert.match(toolMsg.content, /"ok":true/);

  // Streaming fragments for OpenAI tool_calls arguments.
  const streamReq = [];
  const streamContext = bootProviders({
    fetchImpl: async (url, options) => {
      streamReq.push({ url, body: JSON.parse(options.body) });
      return sseResponse([
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"s1","function":{"name":"navigate","arguments":"{\\"url\\":\\"https://ex"}}]}}]}',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"ample.com/\\"}"}}]}}]}',
        'data: [DONE]'
      ]);
    }
  });
  const streamed = await streamContext.PDLProviders.streamComplete({
    providerId: 'openrouter',
    model: 'test/model',
    tools,
    skipFallback: true,
    messages: [{ role: 'user', content: 'go' }],
    onDelta: () => {}
  });
  assert.deepEqual(JSON.parse(JSON.stringify(streamed.toolCalls)), [{ id: 's1', name: 'navigate', args: { url: 'https://example.com/' } }]);
  assert.equal(streamReq[0].body.tools[0].function.name, 'navigate');
});

test('providers return empty toolCalls when the provider has no tool support (harness) or no calls', async () => {
  const context = bootProviders({
    httpFetchImpl: async () => ({
      ok: true,
      status: 200,
      body: JSON.stringify({ choices: [{ message: { content: 'plain answer' } }], usage: {} })
    })
  });
  const plain = await context.PDLProviders.complete({
    providerId: 'openrouter',
    model: 'test/model',
    tools: [{ name: 'navigate', description: 'x', parameters: { type: 'object', properties: {} } }],
    skipFallback: true,
    messages: [{ role: 'user', content: 'hi' }]
  });
  assert.equal(plain.text, 'plain answer');
  assert.deepEqual(Array.from(plain.toolCalls), []);

  let harnessSawTools = false;
  context.QLHarnesses = {
    runPrompt: async (args) => {
      harnessSawTools = Object.prototype.hasOwnProperty.call(args, 'tools');
      return { text: 'harness plain answer' };
    }
  };
  const harness = await context.PDLProviders.complete({
    providerId: 'claude-cli',
    model: 'sonnet',
    tools: [{ name: 'navigate', description: 'x', parameters: { type: 'object', properties: {} } }],
    skipFallback: true,
    messages: [{ role: 'user', content: 'hi' }]
  });
  assert.equal(harness.text, 'harness plain answer');
  assert.deepEqual(Array.from(harness.toolCalls), []);
  assert.equal(harnessSawTools, false);
});

test('providers parse Gemini streaming functionCall parts and embed screenshot image payloads in provider shape', async () => {
  const streamContext = bootProviders({
    fetchImpl: async () => sseResponse([
      'data: {"candidates":[{"content":{"parts":[{"functionCall":{"id":"gs1","name":"screenshot","args":{}}}]}}]}',
      'data: [DONE]'
    ])
  });
  const streamed = await streamContext.PDLProviders.streamComplete({
    providerId: 'gemini',
    model: 'gemini-3.6-flash',
    tools: [{ name: 'screenshot', description: 'shot', parameters: { type: 'object', properties: {} } }],
    skipFallback: true,
    messages: [{ role: 'user', content: 'take a screenshot' }],
    onDelta: () => {}
  });
  assert.deepEqual(JSON.parse(JSON.stringify(streamed.toolCalls)), [{ id: 'gs1', name: 'screenshot', args: {} }]);

  const imageResult = {
    ok: true,
    type: 'image',
    mimeType: 'image/png',
    base64: 'ZmFrZQ==',
    dataUrl: 'data:image/png;base64,ZmFrZQ==',
    inlineData: { mimeType: 'image/png', data: 'ZmFrZQ==' },
    image_url: { url: 'data:image/png;base64,ZmFrZQ==' },
    providerPayload: {
      gemini: { inlineData: { mimeType: 'image/png', data: 'ZmFrZQ==' } },
      openai: { type: 'image_url', image_url: { url: 'data:image/png;base64,ZmFrZQ==' } }
    }
  };
  const requests = [];
  const context = bootProviders({
    httpFetchImpl: async (url, options) => {
      requests.push({ url: String(url), body: JSON.parse(options.body) });
      return String(url).includes('generativelanguage')
        ? { ok: true, status: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: 'seen' }] } }] }) }
        : { ok: true, status: 200, body: JSON.stringify({ choices: [{ message: { content: 'seen' } }] }) };
    }
  });
  await context.PDLProviders.complete({
    providerId: 'gemini',
    model: 'gemini-3.6-flash',
    skipFallback: true,
    messages: [
      { role: 'user', content: 'shot' },
      { role: 'assistant', content: '', toolCalls: [{ id: 's', name: 'screenshot', args: {} }] },
      { role: 'tool', toolCallId: 's', name: 'screenshot', result: imageResult }
    ]
  });
  const gemBody = requests.find((r) => r.url.includes('generativelanguage')).body;
  const gemToolTurn = gemBody.contents.find((c) => c.parts?.some((p) => p.functionResponse));
  const gemInline = gemToolTurn.parts.find((p) => p.inlineData);
  assert.equal(gemInline.inlineData.mimeType, 'image/png');
  assert.equal(gemInline.inlineData.data, 'ZmFrZQ==');

  await context.PDLProviders.complete({
    providerId: 'openrouter',
    model: 'test/model',
    skipFallback: true,
    messages: [
      { role: 'user', content: 'shot' },
      { role: 'assistant', content: '', toolCalls: [{ id: 's', name: 'screenshot', args: {} }] },
      { role: 'tool', toolCallId: 's', name: 'screenshot', result: imageResult }
    ]
  });
  const oaBody = requests.find((r) => r.url.includes('openrouter')).body;
  const imageMsg = oaBody.messages.find((m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'image_url'));
  assert.ok(imageMsg, 'OpenAI-compatible request must include image_url content when a screenshot is returned');
  assert.equal(imageMsg.content.find((p) => p.type === 'image_url').image_url.url, 'data:image/png;base64,ZmFrZQ==');
});

test('chat generate() runs a browser tool loop: approval, fake driver, tool result fed back, final text', async () => {
  const driver = createFakePageDriver();
  const approvals = [];
  const calls = [];
  const context = bootChat({
    driver,
    approvalProvider: async (req) => { approvals.push(req); return true; },
    streamComplete: async (args) => {
      calls.push(args);
      if (calls.length === 1) {
        return {
          text: '',
          toolCalls: [{ id: 'call_nav', name: 'navigate', args: { url: 'https://example.com' } }],
          providerId: 'gemini',
          model: args.model
        };
      }
      const toolMsg = args.messages.find((m) => m.role === 'tool');
      assert.ok(toolMsg, 'tool result must be fed back to provider');
      assert.equal(toolMsg.toolCallId, 'call_nav');
      assert.equal(toolMsg.name, 'navigate');
      assert.equal(toolMsg.result.url, 'https://example.com/');
      const assistantMsg = args.messages.find((m) => m.role === 'assistant' && Array.isArray(m.toolCalls));
      assert.equal(assistantMsg.toolCalls[0].name, 'navigate');
      assert.ok(args.tools.some((t) => t.name === 'navigate'));
      args.onDelta('Navigated ', {});
      args.onDelta('successfully.', {});
      return { text: 'Navigated successfully.', toolCalls: [], providerId: 'gemini', model: args.model };
    }
  });

  const result = await context.PDLChat.send('Open https://example.com');
  assert.equal(result.ok, true);
  assert.equal(result.text, 'Navigated successfully.');
  assert.equal(calls.length, 2);
  assert.deepEqual(driver.history, ['https://example.com/']);
  assert.ok(approvals.some((a) => a.kind === 'session'));
  assert.ok(approvals.some((a) => a.kind === 'navigate' && a.url === 'https://example.com/'));
  assert.match(calls[0].system, /navigate/);
  assert.match(calls[0].system, /approval/i);
  assert.doesNotMatch(calls[0].system, /Never claim you ran code, opened the internet/);
  assert.ok(Array.isArray(calls[0].tools) && calls[0].tools.length === 8);

  const sessions = context.PDLChat.sessions();
  const lastAssistant = sessions[0].messages.filter((m) => m.role === 'assistant').at(-1);
  assert.equal(lastAssistant.text, 'Navigated successfully.');
  assert.equal(lastAssistant.toolEvents.length, 1);
  assert.equal(lastAssistant.toolEvents[0].name, 'navigate');
  assert.equal(lastAssistant.toolEvents[0].status, 'done');
  assert.equal(lastAssistant.toolEvents[0].approval, 'approved');
  assert.match(lastAssistant.toolEvents[0].resultSummary, /example\.com/);
});

test('chat generate() feeds a denial result back to the model and keeps no driver side effects', async () => {
  const driver = createFakePageDriver();
  const calls = [];
  const context = bootChat({
    driver,
    approvalProvider: async (req) => req.kind === 'session',
    streamComplete: async (args) => {
      calls.push(args);
      if (calls.length === 1) {
        return {
          text: '',
          toolCalls: [{ id: 'call_denied', name: 'navigate', args: { url: 'https://blocked.example/' } }],
          providerId: 'gemini',
          model: args.model
        };
      }
      const toolMsg = args.messages.find((m) => m.role === 'tool');
      assert.equal(toolMsg.result.error, 'denied by user');
      assert.equal(toolMsg.result.ok, false);
      args.onDelta('Navigation was denied by the user.', {});
      return { text: 'Navigation was denied by the user.', toolCalls: [], providerId: 'gemini', model: args.model };
    }
  });

  const result = await context.PDLChat.send('Open blocked.example');
  assert.equal(result.ok, true);
  assert.equal(result.text, 'Navigation was denied by the user.');
  assert.deepEqual(driver.history, []);
  const lastAssistant = context.PDLChat.sessions()[0].messages.filter((m) => m.role === 'assistant').at(-1);
  assert.equal(lastAssistant.toolEvents[0].status, 'denied');
  assert.equal(lastAssistant.toolEvents[0].approval, 'denied');
  assert.equal(lastAssistant.toolEvents[0].error, 'denied by user');
});

test('chat generate() caps the agentic tool loop at 6 rounds', async () => {
  const driver = createFakePageDriver();
  let providerCalls = 0;
  const context = bootChat({
    driver,
    approvalProvider: async () => true,
    streamComplete: async () => {
      providerCalls += 1;
      return {
        text: '',
        toolCalls: [{ id: `call_${providerCalls}`, name: 'readText', args: {} }],
        providerId: 'gemini',
        model: 'gemini-3.6-flash'
      };
    }
  });

  const result = await context.PDLChat.send('Loop forever');
  assert.equal(providerCalls, 6, 'provider must not be called more than 6 rounds');
  assert.equal(result.ok, false);
  assert.match(result.error, /6-round browser tool limit/);
  const lastAssistant = context.PDLChat.sessions()[0].messages.filter((m) => m.role === 'assistant').at(-1);
  assert.equal(lastAssistant.toolEvents.length, 6);
  assert.equal(lastAssistant.streaming, false);
});

test('chat generate() returns malformed tool args as an error result without crashing', async () => {
  const driver = createFakePageDriver();
  const calls = [];
  const context = bootChat({
    driver,
    approvalProvider: async () => true,
    streamComplete: async (args) => {
      calls.push(args);
      if (calls.length === 1) {
        return {
          text: '',
          toolCalls: [{ id: 'bad_click', name: 'click', args: { selector: '' } }],
          providerId: 'gemini',
          model: args.model
        };
      }
      const toolMsg = args.messages.find((m) => m.role === 'tool');
      assert.equal(toolMsg.result.ok, false);
      assert.match(toolMsg.result.error, /selector/);
      args.onDelta('The click tool call was invalid.', {});
      return { text: 'The click tool call was invalid.', toolCalls: [], providerId: 'gemini', model: args.model };
    }
  });

  const result = await context.PDLChat.send('Click nothing');
  assert.equal(result.ok, true);
  assert.equal(calls.length, 2);
  const lastAssistant = context.PDLChat.sessions()[0].messages.filter((m) => m.role === 'assistant').at(-1);
  assert.equal(lastAssistant.toolEvents[0].status, 'error');
  assert.match(lastAssistant.toolEvents[0].error, /selector/);
});

test('agents runTurn() runs a bounded tool loop and preserves file: fenced-block proposals', async () => {
  const driver = createFakePageDriver();
  const approvals = [];
  const calls = [];
  const fileText = 'Created the app.\n\n```file:src/app.js\nconsole.log("hi");\n```';
  const context = bootAgents({
    driver,
    approvalProvider: async (req) => { approvals.push(req); return true; },
    complete: async (args) => {
      calls.push(args);
      if (calls.length === 1) {
        return {
          text: '',
          toolCalls: [{ id: 'agent_nav', name: 'navigate', args: { url: 'https://agents.example/' } }],
          providerId: 'gemini',
          model: 'gemini-3.6-flash'
        };
      }
      const toolMsg = args.messages.find((m) => m.role === 'tool');
      assert.ok(toolMsg, 'tool result must be fed back to the agent');
      assert.equal(toolMsg.toolCallId, 'agent_nav');
      assert.equal(toolMsg.result.url, 'https://agents.example/');
      assert.ok(args.tools.some((t) => t.name === 'navigate'));
      assert.match(args.system, /Browser tools available/);
      return { text: fileText, toolCalls: [], providerId: 'gemini', model: 'gemini-3.6-flash' };
    }
  });

  await context.PDLAgents.runTurn({ projectId: 'p1', mode: 'developer', userText: 'create the app' });
  assert.equal(calls.length, 2);
  assert.deepEqual(driver.history, ['https://agents.example/']);
  assert.ok(approvals.some((a) => a.kind === 'session'));
  assert.ok(approvals.some((a) => a.kind === 'navigate'));

  const thread = context.PDLAgents.loadThread('p1');
  const msg = thread.find((m) => m.role === 'agent');
  assert.ok(msg.text.includes('```file:src/app.js'));
  assert.equal(msg.proposals.length, 1);
  assert.equal(msg.proposals[0].path, 'src/app.js');
  assert.equal(msg.proposals[0].content, 'console.log("hi");\n');
  assert.equal(msg.proposals[0].status, 'pending');
  assert.equal(msg.toolEvents.length, 1);
  assert.equal(msg.toolEvents[0].status, 'done');
});

test('providers rank live models so a retired model auto-switches to a working one', () => {
  const context = bootProviders();
  const { PDLProviders } = context;
  assert.equal(
    PDLProviders.pickWorkingModel(['anthropic/claude-sonnet-4.5', 'deepseek/deepseek-chat:free'], 'anthropic/claude-sonnet-4'),
    'deepseek/deepseek-chat:free'
  );
  assert.equal(PDLProviders.pickWorkingModel(['text-embedding-3-small', 'qwen/qwen3-coder:free'], ''), 'qwen/qwen3-coder:free');
  assert.equal(PDLProviders.pickWorkingModel([], 'x'), '');
  const ranked = PDLProviders.rankWorkingModels(
    ['openai/gpt-4.1-mini', 'meta-llama/llama-4-maverick:free', 'qwen/qwen3-coder:free'],
    'openai/gpt-4.1-mini',
    2
  );
  assert.deepEqual([...ranked], ['meta-llama/llama-4-maverick:free', 'qwen/qwen3-coder:free']);
});

test('complete() auto-switches to a live model when the provider retires the selected one', async () => {
  const calls = [];
  const httpFetchImpl = async (url, opts) => {
    calls.push(String(url));
    if (String(url).includes('/models')) {
      return { ok: true, status: 200, body: JSON.stringify({ data: [{ id: 'new/model:free' }, { id: 'other/model:free' }] }) };
    }
    const model = JSON.parse(opts.body).model;
    if (model === 'old/retired') {
      return { ok: false, status: 404, body: JSON.stringify({ error: { message: 'This model is unavailable. Use this slug instead: new/model' } }) };
    }
    return { ok: true, status: 200, body: JSON.stringify({ choices: [{ message: { content: `OK from ${model}` } }], usage: { prompt_tokens: 3, completion_tokens: 2 } }) };
  };
  const context = bootProviders({ httpFetchImpl });
  const out = await context.PDLProviders.complete({
    providerId: 'openrouter',
    model: 'old/retired',
    messages: [{ role: 'user', content: 'hi' }],
    skipFallback: true
  });
  assert.equal(out.model, 'new/model:free');
  assert.equal(out.modelSwitchedFrom, 'old/retired');
  assert.match(out.text, /OK from new\/model:free/);
  assert.equal(context.PDLProviders.getChatModel().model, 'new/model:free');
  assert.ok(calls.some((u) => u.includes('/models')), 'live model list was fetched');

  // Auth/quota errors must NOT trigger a model switch.
  const authContext = bootProviders({ httpFetchImpl: async () => ({ ok: false, status: 401, body: JSON.stringify({ error: { message: 'Invalid API key' } }) }) });
  await assert.rejects(
    () => authContext.PDLProviders.complete({ providerId: 'openrouter', model: 'm', messages: [{ role: 'user', content: 'hi' }], skipFallback: true }),
    /Invalid API key/
  );
});
