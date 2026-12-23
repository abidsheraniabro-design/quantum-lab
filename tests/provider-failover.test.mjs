import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function createStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear()
  };
}

function bootProviders({ fetchImpl } = {}) {
  const context = {
    console,
    TextEncoder,
    TextDecoder,
    localStorage: createStorage(),
    performance,
    fetch: fetchImpl || (async () => { throw new Error('no fetch stub installed'); })
  };
  context.window = context;
  context.PDLVault = {
    redactSecrets: (s) => s,
    httpFetch: fetchImpl || (async () => { throw new Error('no httpFetch stub installed'); }),
    getSecret: async () => 'test-key',
    hasSecret: async () => true,
    logAudit: () => {}
  };
  vm.createContext(context);
  const code = fs.readFileSync(path.join(root, 'web', 'providers.js'), 'utf8');
  vm.runInContext(code, context, { filename: 'web/providers.js' });
  return context;
}

function ndjsonResponse(lines) {
  const enc = new TextEncoder();
  const chunks = lines.map((l) => enc.encode(l + '\n'));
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

function sseCrashResponse() {
  const enc = new TextEncoder();
  const chunk = enc.encode('data: {"candidates":[{"content":{"parts":[{"text":"partial gemini"}]}}]}\n');
  let i = 0;
  return {
    ok: true,
    status: 200,
    body: {
      getReader: () => ({
        read: async () => (i++ === 0 ? { done: false, value: chunk } : Promise.reject(new Error('mid-stream read failure')))
      })
    }
  };
}

function sseResponse(lines) {
  const enc = new TextEncoder();
  const chunks = lines.map((l) => enc.encode(l + '\n'));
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

test('default fallback order is [deepseek, claude-cli] and getFailoverOrder builds the chain', () => {
  const context = bootProviders();
  const PDL = context.PDLProviders;

  assert.deepEqual(Array.from(PDL.DEFAULT_FALLBACK_ORDER), ['deepseek', 'claude-cli']);
  assert.deepEqual(Array.from(PDL.loadAgentRouting().fallbackOrder), ['deepseek', 'claude-cli']);
  assert.deepEqual(Array.from(PDL.getFailoverOrder('gemini')), ['gemini', 'deepseek', 'claude-cli']);
  assert.deepEqual(Array.from(PDL.getFailoverOrder('deepseek')), ['deepseek', 'claude-cli']);
  assert.deepEqual(Array.from(PDL.getFailoverOrder('claude-cli')), ['claude-cli', 'deepseek']);
});

test('complete() falls back to the next provider when the first one fails', async () => {
  const fetchImpl = async (url) => {
    if (String(url).includes('generativelanguage')) throw new Error('simulated CORS failure');
    return { ok: true, status: 200, body: JSON.stringify({ choices: [{ message: { content: 'deepseek reply' } }], usage: {} }) };
  };
  const context = bootProviders({ fetchImpl });
  const PDL = context.PDLProviders;

  const res = await PDL.complete({ providerId: 'gemini', messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(res.text, 'deepseek reply');
  assert.equal(res.providerId, 'deepseek');
  assert.equal(res.fallbackFrom, 'gemini');
});

test('complete() respects skipFallback', async () => {
  const fetchImpl = async (url) => {
    if (String(url).includes('generativelanguage')) throw new Error('simulated CORS failure');
    return { ok: true, status: 200, body: JSON.stringify({ choices: [{ message: { content: 'deepseek reply' } }], usage: {} }) };
  };
  const context = bootProviders({ fetchImpl });
  const PDL = context.PDLProviders;

  await assert.rejects(
    PDL.complete({ providerId: 'gemini', skipFallback: true, messages: [{ role: 'user', content: 'hi' }] }),
    /simulated CORS failure/
  );
});

test('streamComplete() falls back when the first provider fails with an HTTP error', async () => {
  const fetchImpl = async (url) => {
    if (String(url).includes('generativelanguage')) return { ok: false, status: 500, text: async () => '' };
    return sseResponse(['data: {"choices":[{"delta":{"content":"deepseek stream reply"}}]}', 'data: [DONE]']);
  };
  const context = bootProviders({ fetchImpl });
  const PDL = context.PDLProviders;

  const deltas = [];
  const res = await PDL.streamComplete({
    providerId: 'gemini',
    messages: [{ role: 'user', content: 'hi' }],
    onDelta: (delta) => deltas.push(delta)
  });
  assert.deepEqual(deltas, ['deepseek stream reply']);
  assert.equal(res.providerId, 'deepseek');
});

test('streamComplete() discards deltas from a provider that dies mid-stream', async () => {
  const fetchImpl = async (url) => {
    if (String(url).includes('generativelanguage')) return sseCrashResponse();
    return sseResponse(['data: {"choices":[{"delta":{"content":"deepseek stream reply"}}]}', 'data: [DONE]']);
  };
  const context = bootProviders({ fetchImpl });
  const PDL = context.PDLProviders;

  const deltas = [];
  const res = await PDL.streamComplete({
    providerId: 'gemini',
    messages: [{ role: 'user', content: 'hi' }],
    onDelta: (delta) => deltas.push(delta)
  });
  assert.deepEqual(deltas, ['deepseek stream reply']);
  assert.equal(res.providerId, 'deepseek');
});

test('streamComplete() emits deltas of the first successful provider', async () => {
  const fetchImpl = async (url) => {
    if (String(url).includes('generativelanguage')) {
      return sseResponse([
        'data: {"candidates":[{"content":{"parts":[{"text":"alpha"}]}}]}',
        'data: {"candidates":[{"content":{"parts":[{"text":"beta"}]}}]}'
      ]);
    }
    return sseResponse(['data: {"choices":[{"delta":{"content":"deepseek stream reply"}}]}', 'data: [DONE]']);
  };
  const context = bootProviders({ fetchImpl });
  const PDL = context.PDLProviders;

  const deltas = [];
  const res = await PDL.streamComplete({
    providerId: 'gemini',
    messages: [{ role: 'user', content: 'hi' }],
    onDelta: (delta) => deltas.push(delta)
  });
  assert.deepEqual(deltas, ['alpha', 'beta']);
  assert.equal(res.providerId, 'gemini');
  assert.equal(res.text, 'alphabeta');
});

test('streamComplete() respects skipFallback', async () => {
  const fetchImpl = async (url) => {
    if (String(url).includes('generativelanguage')) return { ok: false, status: 500, text: async () => '' };
    return sseResponse(['data: {"choices":[{"delta":{"content":"deepseek stream reply"}}]}', 'data: [DONE]']);
  };
  const context = bootProviders({ fetchImpl });
  const PDL = context.PDLProviders;

  await assert.rejects(
    PDL.streamComplete({ providerId: 'gemini', skipFallback: true, messages: [{ role: 'user', content: 'hi' }] }),
    /Gemini HTTP 500/
  );
});
