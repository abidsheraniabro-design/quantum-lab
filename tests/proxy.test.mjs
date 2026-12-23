/*
 * Tests for the OpenAI-compatible proxy server (server/proxy.mjs).
 *
 * Run: node tests/proxy.test.mjs
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import { createProxyServer, generateToken, tokenMatches, checkRateLimit } from '../server/proxy.mjs';

const TOKEN = 'proxy-test-token';

function whenListening(proxy) {
  return new Promise((resolve, reject) => {
    if (proxy.listening) { resolve(proxy.address()); return; }
    const timer = setTimeout(() => reject(new Error('proxy did not start listening')), 3000);
    proxy.once('listening', () => { clearTimeout(timer); resolve(proxy.address()); });
  });
}

async function startProxy(options = {}) {
  const proxy = createProxyServer(options);
  await whenListening(proxy);
  return proxy;
}

async function call(port, path, { method = 'POST', token, body, headers } = {}) {
  const init = { method };
  if (token) init.headers = { authorization: `Bearer ${token}` };
  if (body !== undefined) {
    init.headers = { ...(init.headers || {}), 'content-type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  if (headers) init.headers = { ...(init.headers || {}), ...headers };
  const res = await fetch(`http://127.0.0.1:${port}${path}`, init);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text, headers: res.headers };
}

async function main() {
  // generateToken: 64 hex chars, unique per call.
  const t1 = generateToken();
  assert.match(t1, /^[0-9a-f]{64}$/);
  assert.notEqual(t1, generateToken());

  // tokenMatches: constant-time comparison semantics.
  assert.equal(tokenMatches(TOKEN, TOKEN), true);
  assert.equal(tokenMatches('nope', TOKEN), false);
  assert.equal(tokenMatches(TOKEN, 'nope'), false);
  assert.equal(tokenMatches('short', 'much-longer-token'), false); // length mismatch, no throw
  assert.equal(tokenMatches('', ''), false);

  // checkRateLimit: default limit is 30 per 60s, per token.
  let last;
  for (let i = 0; i < 30; i++) last = checkRateLimit('unit-token');
  assert.equal(last.allowed, true);
  assert.equal(checkRateLimit('unit-token').allowed, false);
  assert.equal(checkRateLimit('unit-token-2').allowed, true);

  // Host must be 127.0.0.1 only.
  const hostProxy = createProxyServer({ port: 0, token: TOKEN });
  assert.equal(hostProxy.host, '127.0.0.1');
  const hostAddr = await whenListening(hostProxy);
  assert.equal(hostAddr.address, '127.0.0.1');
  hostProxy.close();

  // Auth: missing or wrong token -> 401.
  const proxy = await startProxy({ port: 0, token: TOKEN, baseUrl: null });
  const port = proxy.address().port;

  const r401a = await call(port, '/v1/chat/completions', { body: { model: 'm', messages: [] } });
  assert.equal(r401a.status, 401);
  const r401b = await call(port, '/v1/chat/completions', { token: 'wrong', body: { model: 'm', messages: [] } });
  assert.equal(r401b.status, 401);

  // Chat completions without upstream (baseUrl: null) -> canned OpenAI JSON.
  const r3 = await call(port, '/v1/chat/completions', {
    token: TOKEN,
    body: { model: 'gpt-4o', messages: [{ role: 'user', content: 'hi' }] }
  });
  assert.equal(r3.status, 200);
  assert.equal(r3.json.object, 'chat.completion');
  assert.equal(r3.json.model, 'gpt-4o');
  assert.equal(r3.json.choices[0].message.role, 'assistant');
  assert.equal(r3.json.choices[0].message.content, 'hi');
  assert.equal(r3.json.choices[0].finish_reason, 'stop');

  // Streaming without upstream -> SSE chunks ending with [DONE].
  const r4 = await call(port, '/v1/chat/completions', {
    token: TOKEN,
    body: { model: 'gpt-4o', messages: [{ role: 'user', content: 'hi' }], stream: true }
  });
  assert.equal(r4.status, 200);
  assert.match(r4.headers.get('content-type') || '', /text\/event-stream/);
  assert.match(r4.text, /"object":"chat.completion.chunk"/);
  assert.match(r4.text, /"delta":\{"content":"hi"\}/);
  assert.match(r4.text, /data: \[DONE\]/);

  // Rate limit: maxRequests: 2 per 60s, per token.
  const rlProxy = await startProxy({ port: 0, token: 'rl-token', maxRequests: 2, windowMs: 60000, baseUrl: null });
  const rlPort = rlProxy.address().port;
  for (let i = 0; i < 2; i++) {
    const rr = await call(rlPort, '/v1/chat/completions', { token: 'rl-token', body: { model: 'm', messages: [] } });
    assert.equal(rr.status, 200);
  }
  const rr429 = await call(rlPort, '/v1/chat/completions', { token: 'rl-token', body: { model: 'm', messages: [] } });
  assert.equal(rr429.status, 429);

  // With a configured upstream: requests are forwarded and responses relayed.
  const seen = [];
  const upstream = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      seen.push({ url: req.url, body });
      if (body.stream) {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write('data: {"id":"1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"role":"assistant","content":"Hi"},"finish_reason":null}]}\n\n');
        res.write('data: [DONE]\n\n');
        res.end();
      } else {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          object: 'chat.completion',
          model: body.model,
          choices: [{ index: 0, message: { role: 'assistant', content: 'upstream reply' }, finish_reason: 'stop' }]
        }));
      }
    });
  });
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const upAddr = upstream.address();
  const relayProxy = await startProxy({ port: 0, token: TOKEN, baseUrl: `http://127.0.0.1:${upAddr.port}` });
  const relayPort = relayProxy.address().port;

  const rr3b = await call(relayPort, '/v1/chat/completions', {
    token: TOKEN,
    body: { model: 'gpt-4o', messages: [{ role: 'user', content: 'q' }] }
  });
  assert.equal(rr3b.status, 200);
  assert.equal(rr3b.json.choices[0].message.content, 'upstream reply');
  assert.equal(seen[0].url, '/chat/completions');
  assert.equal(seen[0].body.model, 'gpt-4o');

  const rr4b = await call(relayPort, '/v1/chat/completions', {
    token: TOKEN,
    body: { model: 'gpt-4o', messages: [{ role: 'user', content: 'q' }], stream: true }
  });
  assert.equal(rr4b.status, 200);
  assert.match(rr4b.text, /Hi/);
  assert.match(rr4b.text, /data: \[DONE\]/);

  proxy.close();
  rlProxy.close();
  relayProxy.close();
  upstream.close();

  console.log('proxy tests passed');
}

main().catch((err) => { console.error(err); process.exit(1); });
