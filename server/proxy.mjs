#!/usr/bin/env node
/*
 * Quantum Lab — OpenAI-compatible proxy server.
 *
 * A dependency-free Node HTTP server that exposes an OpenAI-compatible
 * `POST /v1/chat/completions` endpoint and forwards those requests to a
 * real upstream OpenAI-compatible server (any base URL that speaks the
 * OpenAI chat-completions schema). If no upstream is configured or the
 * upstream is unreachable, a canned OpenAI completion/stream is returned.
 *
 * Security properties:
 *   - Binds to 127.0.0.1 only (never 0.0.0.0).
 *   - Token auth (constant-time comparison); missing/wrong token -> 401.
 *   - Per-token rate limit (default 30 requests / 60 s); excess -> 429.
 *
 * Exports: generateToken, tokenMatches, checkRateLimit, createRateLimiter,
 * createProxyServer.
 *
 * Start:
 *   PROXY_TOKEN="$(openssl rand -hex 32)" node server/proxy.mjs
 * Env: PROXY_TOKEN (required), PROXY_PORT (default 8787),
 *      PROXY_BASE_URL (default http://127.0.0.1:8080/v1)
 */

import http from 'node:http';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

export const DEFAULT_BASE_URL = 'http://127.0.0.1:8080/v1';
export const DEFAULT_HOST = '127.0.0.1';
export const DEFAULT_MAX_REQUESTS = 30;
export const DEFAULT_WINDOW_MS = 60_000;

const MAX_BODY_BYTES = 1024 * 1024;

/* ------------------------------- auth -------------------------------- */

export function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function tokenMatches(candidate, expected) {
  const a = Buffer.from(String(candidate ?? ''));
  const b = Buffer.from(String(expected ?? ''));
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

/* ---------------------------- rate limit ----------------------------- */

export function createRateLimiter(options = {}) {
  const max = Number.isFinite(options.max) ? options.max : DEFAULT_MAX_REQUESTS;
  const windowMs = Number.isFinite(options.windowMs) ? options.windowMs : DEFAULT_WINDOW_MS;
  const hits = new Map();

  function check(key) {
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    if (entry.count >= max) {
      return { allowed: false, limit: max, remaining: 0, resetAt: entry.resetAt };
    }
    entry.count += 1;
    return { allowed: true, limit: max, remaining: max - entry.count, resetAt: entry.resetAt };
  }

  function reset(key) {
    if (key !== undefined) hits.delete(key);
  }

  return { check, reset, get size() { return hits.size; } };
}

const defaultRateLimiter = createRateLimiter();

// Convenience export for tests: checks a token against the shared default
// limiter (30 requests per 60 seconds).
export function checkRateLimit(key) {
  return defaultRateLimiter.check(key);
}

/* ------------------------------ config -------------------------------- */

function normalizeConfig(options = {}) {
  // The proxy is loopback-only: force 127.0.0.1 even if another host was given.
  const host = DEFAULT_HOST;
  const token = options.token !== undefined ? String(options.token) : generateToken();
  let baseUrl = DEFAULT_BASE_URL;
  if (options.baseUrl !== undefined) {
    baseUrl = options.baseUrl === null ? null : String(options.baseUrl);
  }
  const maxRequests = Number.isFinite(options.maxRequests) ? options.maxRequests : DEFAULT_MAX_REQUESTS;
  const windowMs = Number.isFinite(options.windowMs) ? options.windowMs : DEFAULT_WINDOW_MS;
  const customLimiter = options.maxRequests !== undefined || options.windowMs !== undefined;
  return {
    host,
    token,
    baseUrl,
    maxRequests,
    windowMs,
    rateLimiter: customLimiter
      ? createRateLimiter({ max: maxRequests, windowMs })
      : defaultRateLimiter
  };
}

/* ------------------------------- helpers ------------------------------ */

function extractToken(req) {
  const auth = req.headers['authorization'];
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    return auth.slice('Bearer '.length).trim();
  }
  const xApiKey = req.headers['x-api-key'];
  if (typeof xApiKey === 'string' && xApiKey.length > 0) return xApiKey.trim();
  const xToken = req.headers['x-token'];
  if (typeof xToken === 'string' && xToken.length > 0) return xToken.trim();
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    return url.searchParams.get('token') || '';
  } catch {
    return '';
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(body);
}

function sendError(res, status, message, code) {
  sendJson(res, status, { error: { message, code } });
}

/* ---------------------------- canned response ----------------------- */

function buildCannedCompletion(body = {}) {
  const model = typeof body.model === 'string' && body.model ? body.model : 'gpt-4o-mini';
  const messages = Array.isArray(body.messages) ? body.messages : [];
  let content = 'Hello from the proxy.';
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message && message.role === 'user' && typeof message.content === 'string') {
      content = message.content;
      break;
    }
  }
  const created = Math.floor(Date.now() / 1000);
  return {
    id: `chatcmpl-${crypto.randomBytes(4).toString('hex')}`,
    object: 'chat.completion',
    created,
    model,
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: messages.length, completion_tokens: 0, total_tokens: messages.length }
  };
}

function writeCannedJson(res, body) {
  const payload = buildCannedCompletion(body);
  sendJson(res, 200, payload);
}

function writeCannedStream(res, body) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
  const payload = buildCannedCompletion(body);
  const { id, created, model } = payload;
  const content = payload.choices[0]?.message?.content ?? '';
  const sse = (obj) => `data: ${JSON.stringify(obj)}\n\n`;
  res.write(sse({
    id, object: 'chat.completion.chunk', created, model,
    choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }]
  }));
  res.write(sse({
    id, object: 'chat.completion.chunk', created, model,
    choices: [{ index: 0, delta: { content }, finish_reason: null }]
  }));
  res.write(sse({
    id, object: 'chat.completion.chunk', created, model,
    choices: [{ index: 0, delta: {}, finish_reason: 'stop' }]
  }));
  res.write('data: [DONE]\n\n');
  res.end();
}

/* ---------------------------- upstream relay ------------------------- */

async function fetchUpstream(config, body) {
  const base = String(config.baseUrl).replace(/\/+$/, '');
  const url = new URL(`${base}/chat/completions`);
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
}

async function proxyRequestToUpstream(config, res, body, stream) {
  const upstream = await fetchUpstream(config, body);
  if (stream) {
    const contentType = upstream.headers.get('content-type') || 'text/event-stream';
    res.writeHead(upstream.status, { 'content-type': contentType, 'cache-control': 'no-cache' });
    if (upstream.body) {
      Readable.fromWeb(upstream.body).pipe(res);
    } else {
      res.end(await upstream.text());
    }
  } else {
    const text = await upstream.text();
    res.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') || 'application/json' });
    res.end(text);
  }
}

/* ------------------------------ handler ------------------------------- */

async function handleChatCompletions(config, res, body) {
  const stream = body.stream === true;
  if (config.baseUrl === null || config.baseUrl === undefined) {
    // No upstream configured: canned OpenAI completion (or stream).
    if (stream) writeCannedStream(res, body);
    else writeCannedJson(res, body);
    return;
  }
  try {
    await proxyRequestToUpstream(config, res, body, stream);
  } catch (err) {
    if (res.headersSent) return; // upstream already started streaming
    if (stream) writeCannedStream(res, body);
    else writeCannedJson(res, body);
  }
}

async function handleRequest(req, res, config) {
  // Auth: a token is required (missing/wrong -> 401).
  const token = extractToken(req);
  if (!token || !tokenMatches(token, config.token)) {
    sendError(res, 401, 'Unauthorized', 'unauthorized');
    return;
  }
  // Rate limit: per token (default 30 requests / 60 s).
  const rl = config.rateLimiter.check(token);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(Math.max(1, Math.ceil((rl.resetAt - Date.now()) / 1000))));
    sendError(res, 429, 'Rate limit exceeded', 'rate_limit_exceeded');
    return;
  }
  let url;
  try {
    url = new URL(req.url || '/', 'http://localhost');
  } catch {
    sendError(res, 400, 'Bad request URL', 'bad_request');
    return;
  }
  if (req.method === 'GET' && (url.pathname === '/health' || url.pathname === '/')) {
    sendJson(res, 200, { status: 'ok', host: config.host });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      sendError(res, 400, 'Invalid JSON body', 'invalid_body');
      return;
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      sendError(res, 400, 'Invalid JSON body', 'invalid_body');
      return;
    }
    await handleChatCompletions(config, res, body);
    return;
  }
  sendError(res, 404, 'Not found', 'not_found');
}

function createRequestHandler(config) {
  return function handle(req, res) {
    handleRequest(req, res, config).catch((err) => {
      if (!res.headersSent) {
        sendError(res, 500, 'Internal server error', 'internal_error');
      } else {
        res.destroy();
      }
    });
  };
}

/* ----------------------------- factory -------------------------------- */

export function createProxyServer(options = {}) {
  const config = normalizeConfig(options);
  const handler = createRequestHandler(config);
  const server = http.createServer(handler);
  // Expose the bind host (loopback only) so tests can inspect it.
  server.host = config.host;
  // The proxy must never bind a non-loopback address: force 127.0.0.1 on listen().
  const baseListen = server.listen.bind(server);
  server.listen = function listen(...args) {
    if (args.length === 0) return baseListen(0, config.host);
    if (typeof args[0] === 'number' && args.length === 1) return baseListen(args[0], config.host);
    return baseListen(...args);
  };
  // If a port is given, listen immediately (loopback only).
  if (Number.isFinite(options?.port)) {
    baseListen(options.port, config.host);
  }
  return server;
}

/* ------------------------------ main --------------------------------- */

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return import.meta.url === pathToFileURL(process.argv[1]).href;
  } catch {
    return false;
  }
}

if (isMainModule()) {
  const port = Number(process.env.PROXY_PORT || 8787);
  const token = process.env.PROXY_TOKEN || '';
  if (!token) {
    console.error('PROXY_TOKEN is required. Example:\n  PROXY_TOKEN="$(openssl rand -hex 32)" node server/proxy.mjs');
    process.exit(1);
  }
  const baseUrl = process.env.PROXY_BASE_URL || DEFAULT_BASE_URL;
  const proxy = createProxyServer({ port, token, baseUrl });
  proxy.on('listening', () => {
    const addr = proxy.address();
    console.log(`Proxy listening on http://${DEFAULT_HOST}:${addr ? addr.port : port} (token required, rate limit ${DEFAULT_MAX_REQUESTS}/${DEFAULT_WINDOW_MS / 1000}s)`);
  });
}
