import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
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

function bootProviders() {
  const context = {
    console,
    TextEncoder,
    TextDecoder,
    localStorage: createStorage(),
    performance,
    fetch: async () => { throw new Error('no fetch stub installed'); }
  };
  context.window = context;
  context.PDLVault = {
    redactSecrets: (s) => s,
    httpFetch: async () => { throw new Error('no httpFetch stub installed'); },
    getSecret: async () => 'test-key',
    hasSecret: async () => true,
    logAudit: () => {}
  };
  vm.createContext(context);
  vm.runInContext(read('web/providers.js'), context, { filename: 'web/providers.js' });
  return context.PDLProviders;
}

const DEPRECATED = new Set([
  'gemini-2.0-flash',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-pro'
]);
const CURRENT = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];

test('Gemini provider catalogs expose current model IDs and no deprecated IDs', () => {
  const providers = bootProviders();
  const geminiProviders = providers.PROVIDERS.filter((p) =>
    p.id === 'gemini' || p.id === 'antigravity' || p.id === 'gemini-cli'
  );
  assert.equal(geminiProviders.length, 3, 'gemini, antigravity and gemini-cli catalogs are present');
  for (const provider of geminiProviders) {
    const ids = provider.models.map((m) => m.id);
    assert.ok(ids.includes('gemini-3.5-flash-lite'), `${provider.id} includes gemini-3.5-flash-lite`);
    for (const id of CURRENT) assert.ok(ids.includes(id), `${provider.id} includes current model ${id}`);
    for (const id of ids) {
      assert.ok(!DEPRECATED.has(id), `${provider.id} does not expose deprecated ${id}`);
      assert.match(id, /^gemini-3\./, `${provider.id} uses a current Gemini 3.x id: ${id}`);
    }
  }
});

test('hardcoded Gemini defaults, routing and opencode.json contain no deprecated IDs', () => {
  const providers = bootProviders();
  const routing = providers.loadAgentRouting();
  for (const [agentId, route] of Object.entries(routing)) {
    if (route && route.provider === 'gemini') {
      assert.ok(!DEPRECATED.has(route.model), `${agentId} routing uses current Gemini model`);
      assert.match(route.model, /^gemini-3\./);
    }
  }
  const opencode = JSON.parse(read('opencode.json'));
  assert.ok(!DEPRECATED.has(opencode.models.gemini), 'opencode.json uses current Gemini model');
  assert.equal(opencode.models.gemini, 'gemini-3.6-flash');

  for (const rel of ['web/providers.js', 'web/app.js', 'web/settings.js', 'opencode.json']) {
    const source = read(rel);
    assert.doesNotMatch(source, /gemini-(?:2\.0|2\.5)-/, `${rel} has no deprecated Gemini model IDs`);
  }
});
