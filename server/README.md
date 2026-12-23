# Terminal backend

A real command-execution server for the Quantum Lab **Terminal** tab.
It is a single dependency-free Node script: it speaks WebSocket, runs allowed
commands in a workspace, and streams stdout/stderr back to xterm.js.

> GitHub Pages and the Android WebView cannot spawn `git`, `npm` or `python3`.
> This server is the bridge. The app works without it (local project shell), and
> never fakes command output when it is absent.

## Quick start

```bash
git clone https://github.com/abidsheraniabro-design/quantum-lab.git
cd quantum-lab

PDL_TERM_TOKEN="$(openssl rand -hex 16)" node server/terminal-server.mjs
```

The server prints the endpoint:

```
ws://localhost:7681/term
workspace: /…/quantum-lab/terminal-workspace
```

Then in the app: **Terminal → Backend** → paste the URL and token → **Save & connect**.

Try:

```
git --version
node -v
python3 -c "print(6 * 7)"
npm install
```

`npm install` runs in the workspace; create a project there with
`git clone <your-repo>` or `npm init -y`.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `PDL_TERM_TOKEN` | **required** | Shared secret; every connection must authenticate |
| `PDL_TERM_PORT` | `7681` | Listen port |
| `PDL_TERM_HOST` | `0.0.0.0` | Bind address (use `127.0.0.1` behind a proxy) |
| `PDL_TERM_ROOT` | `./terminal-workspace` | Workspace directory; created if missing |
| `PDL_TERM_TIMEOUT` | `120` | Per-command timeout in seconds (max 600) |
| `PDL_TERM_ORIGIN` | `*` | Comma-separated allowed `Origin` values |

The app stores the URL/token in `localStorage` on the device. Treat the token
like an SSH key.

## Access from the Android APK

The APK page runs on `https://app.local`, and Android blocks cleartext traffic
by default (loopback is the exception). For a remote server use TLS:

```
wss://your-host.example.com/term
```

Put the server behind Caddy, Nginx or any TLS proxy. Certificates from Let's
Encrypt are free. Plain `ws://` works from the browser PWA on `localhost` and
from the APK only for `127.0.0.1` / `localhost`.

## Deploying

The server is plain Node 18+ with no dependencies, so any host that supports
WebSockets works: a small VPS, a container platform, or a free Node host. Start
it with the environment variables above, terminate TLS in front of it, and use
`PDL_TERM_ROOT` pointing at a dedicated directory (ideally a container volume).

GitHub Pages itself cannot host it — it only serves static files.

## Protocol

JSON text frames, one socket per terminal:

```jsonc
// client → server
{ "type": "auth", "token": "…" }
{ "type": "run", "id": "c1", "command": "git status" }
{ "type": "cancel", "id": "c1" }
{ "type": "ping" }

// server → client
{ "type": "ready", "cwd": ".", "commands": ["git", "npm", "…"], "limits": { … } }
{ "type": "chunk", "id": "c1", "data": "On branch main\n" }
{ "type": "exit", "id": "c1", "code": 0, "cwd": "." }
{ "type": "error", "id": "c1", "message": "…" }
{ "type": "pong" }
```

Health check: `GET /health` → JSON with service status, workspace and allowlist
(no secrets).

## Security model

This is a remote development shell by design. It is hardened, not magic:

- **Token auth** with constant-time comparison, 12 s auth deadline.
- **Allowlist** of executables; `sh`, `bash`, `zsh`, `cmd`, `powershell` are not
  included.
- **No shell interpreter**: the command is tokenised and passed to
  `spawn(name, args)` directly. `|`, `>`, `<`, `;`, `&&` and backticks are
  rejected instead of silently doing something surprising.
- **Workspace jail**: `cwd` is resolved under `PDL_TERM_ROOT`; `..` escapes are
  rejected.
- **Limits**: one running command per socket, 120 s default timeout, 512 KB
  output cap, 4 KB command length, 2 MB frame cap.
- **Cancellation** kills the process group.

Limits to know:

- It is **line-oriented**, not a PTY. Full-screen interactive programs such as
  `vim`, `top` or `htop` will not behave correctly.
- `python3 -c`, `node -e` and `npm` scripts can do whatever the server user can
  do. Run the server as an unprivileged user, in a container if other people can
  reach it.
- There is no per-user isolation: every valid token shares the same workspace.

## Tests

```bash
node tests/terminal-server.test.mjs
```

The test boots the server on a random port, checks `/health`, authentication,
streaming, `git`, `npm`, `python3`, allowlist rejection, shell-operator
rejection, workspace-escape rejection, `cd` persistence and cancellation.


## Persistent CLI bridge

`server/cli-bridge.mjs` is a dependency-free long-lived process manager used
by the CLI harness providers. It spawns one persistent child per CLI id
(`claude-cli`, `codex-cli`, `opencode-cli`, `gemini-cli`) with `shell:false`
and newline-delimited JSON over stdio. `server/cli-adapter.mjs` is the pure
protocol/argv adapter used by the bridge (it never spawns processes).

### Framing schema

```jsonc
// parent -> child
{ "type": "prompt", "id": "req_123", "prompt": "...", "model": "", "cwd": "" }
{ "type": "tool.decision", "id": "req_123", "callId": "call_1", "approved": true }
{ "type": "cancel", "id": "req_123" }
{ "type": "shutdown" }

// child -> parent (and normalized Claude stream-json)
{ "id": "req_123", "event": "message.delta", "delta": "Hello", "reasoning": false }
{ "id": "req_123", "event": "tool.call", "callId": "call_1", "tool": "write_file", "args": {}, "requiresApproval": true }
{ "id": "req_123", "event": "tool.result", "callId": "call_1", "ok": true, "output": "..." }
{ "id": "req_123", "event": "done", "text": "Hello", "usage": {} }
{ "id": "req_123", "event": "error", "message": "...", "code": "..." }
```

Claude stream-json user messages use Claude's native shape
`{ "type": "user", "session_id": "<req-id>", "message": { "role": "user", "content": "..." } }`;
`normalizeCliLine` maps Claude `stream_event`/`assistant`/`result` lines into the
schema above. A malformed JSON line emits `MALFORMED_LINE` to the active request
without killing the process. Timeouts use `AbortController` semantics and reject
with `AbortError` / `TIMEOUT`; unexpected exits reject active requests with
`PROCESS_CRASH` and clean up the session.

### Adapter verification status

| CLI | Invocation | Status |
| --- | --- | --- |
| Claude | `claude --print --input-format=stream-json --output-format=stream-json --verbose` | Verified against CLI `--help` (Claude Code 2.1.329); persistent runtime unverified |
| Codex | `codex exec --json [-m model] -` | Verified against CLI `--help` (codex-cli 0.170.0); per-prompt only (experimental app-server not wired) |
| OpenCode | `opencode run --format json [-m model] <prompt>` | Verified against CLI `--help` (opencode 2.5.1); per-prompt only (server/ACP not wired) |
| Gemini | `gemini [-m model] -p <prompt>` | **Unverified** (binary not installed in dev environment) |

`agy` and `dsh` are not wrapped. The Android app runs `CliBridge.java` inside
the bundled Ubuntu/PRoot rootfs and asks for first-use approval with a native
dialog showing the binary path and version. Real CLIs and device runtime are
documented as unverified; tests use fake node CLI scripts.

```bash
node --test tests/cli-bridge.test.mjs tests/cli-bridge-wiring.test.mjs
```

## OpenAI-compatible proxy (`server/proxy.mjs`)

`server/proxy.mjs` is a dependency-free HTTP proxy that exposes an
OpenAI-compatible `POST /v1/chat/completions` endpoint. It forwards requests to
an upstream OpenAI-compatible server (`baseUrl`) and returns a minimal canned
OpenAI completion (or SSE stream) when no upstream is configured or reachable.

### Start

```bash
PROXY_TOKEN="$(openssl rand -hex 32)" node server/proxy.mjs
```

Or via npm: `PROXY_TOKEN="$(openssl rand -hex 32)" npm run proxy`.

It listens on `http://127.0.0.1:8787` by default and forwards to
`http://127.0.0.1:8080/v1`. Set `PROXY_BASE_URL` to point at the real upstream
(for example `http://127.0.0.1:11434/v1`).

### Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `PROXY_TOKEN` | **required** | Shared secret; clients send `Authorization: Bearer <token>` |
| `PROXY_PORT` | `8787` | Listen port |
| `PROXY_BASE_URL` | `http://127.0.0.1:8080/v1` | Upstream OpenAI-compatible base URL |

### Loopback only

The server binds to `127.0.0.1` only — never `0.0.0.0`. `createProxyServer(options)`
ignores any non-loopback host and forces `127.0.0.1`, and `listen()` without a
host also defaults to `127.0.0.1`. To reach it from another device, put a TLS
reverse proxy (Caddy, Nginx, …) in front of it; never expose the proxy port
directly.

### Authentication

Every request requires the token. Send it as `Authorization: Bearer <token>`
(`x-api-key` is also accepted). Missing or wrong tokens get `401 Unauthorized`.
Comparison uses `crypto.timingSafeEqual` (`tokenMatches`) so it does not leak
timing information. Generate tokens with `generateToken()` (32 random bytes as
hex) or `openssl rand -hex 32`.

### Rate limit

Each token is limited to **30 requests per 60 seconds** (fixed window).
Requests over the limit get `429 Too Many Requests` with a `Retry-After` header.
The limiter is exposed for tests as `createRateLimiter()` and
`checkRateLimit(token)`; `createProxyServer({ maxRequests, windowMs })`
overrides the defaults.

### Endpoint

```
POST /v1/chat/completions
Authorization: Bearer <token>
Content-Type: application/json

{ "model": "gpt-4o", "messages": [{ "role": "user", "content": "hello" }], "stream": false }
```

Returns OpenAI chat-completion JSON, or `text/event-stream` chunks ending in
`data: [DONE]` when `"stream": true`. `GET /health` returns `{ "status": "ok" }`
(authenticated). Unmatched routes return `404`.

### Programmatic use

```js
import { createProxyServer, generateToken, tokenMatches, checkRateLimit } from './server/proxy.mjs';

const token = generateToken();
const proxy = createProxyServer({ port: 0, token, baseUrl: 'http://127.0.0.1:11434/v1' });
// proxy.host === '127.0.0.1'; proxy.address() after 'listening' reports 127.0.0.1
```

Options: `port` (listen immediately when it is a number), `token`, `baseUrl`
(`null` = always return the canned response), `maxRequests` (default 30),
`windowMs` (default 60000).

### Tests

```bash
node tests/proxy.test.mjs
```

Covers loopback-only binding, authentication (`401`), canned OpenAI JSON and
SSE streaming, upstream relay, per-token rate limiting (`429`) and timing-safe
token comparison.
