import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

function loadProviders() {
  const code = fs.readFileSync(new URL('../web/providers.js', import.meta.url), 'utf8');
  const sandbox = {
    window: {},
    localStorage: { _m: new Map(), getItem(k){return this._m.get(k)||null;}, setItem(k,v){this._m.set(k,String(v));}, removeItem(k){this._m.delete(k);} },
    navigator: { userAgent: 'test' },
    fetch: async () => { throw new Error('no network in test'); },
    console,
    setTimeout,
    clearTimeout,
    crypto: { getRandomValues(arr){ return arr; } },
    TextEncoder,
    TextDecoder,
  };
  sandbox.window.window = sandbox.window;
  const fn = new Function('window','localStorage','navigator','fetch','console','setTimeout','clearTimeout','crypto','TextEncoder','TextDecoder', code + '\n; return window.PDLProviders;');
  return fn(sandbox.window, sandbox.localStorage, sandbox.navigator, sandbox.fetch, sandbox.console, sandbox.setTimeout, sandbox.clearTimeout, sandbox.crypto, TextEncoder, TextDecoder);
}

test('detectProviderFromKey maps common prefixes', () => {
  const P = loadProviders();
  assert.equal(P.detectProviderFromKey('AIzaSyABC123'), 'gemini');
  assert.equal(P.detectProviderFromKey('sk-ant-api03-abc'), 'claude');
  assert.equal(P.detectProviderFromKey('sk-or-v1-abc'), 'openrouter');
  assert.equal(P.detectProviderFromKey('gsk_abc'), 'groq');
  assert.equal(P.detectProviderFromKey('pplx-abc'), 'perplexity');
  assert.equal(P.detectProviderFromKey('hf_abc'), 'huggingface');
  assert.equal(P.detectProviderFromKey('sk_abc'), 'pollinations');
  assert.equal(P.detectProviderFromKey('sk-proj-abc'), 'openai');
  assert.equal(P.detectProviderFromKey(''), null);
  assert.equal(P.detectProviderFromKey('unknown'), null);
});
