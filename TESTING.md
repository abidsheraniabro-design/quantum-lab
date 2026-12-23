# Testing

## Automated test suite

Run from the repository root:

```bash
for f in web/*.js; do node --check "$f"; done
npm test
```

`npm test` runs:

- `node tests/core.test.mjs`
- `node tests/terminal-server.test.mjs`
- `node tests/proxy.test.mjs`
- `node --test` across:
  - `tests/native-bundle.test.mjs`
  - `tests/settings.test.mjs`
  - `tests/security-exec.test.mjs`
  - `tests/browser-agent.test.mjs`
  - `tests/browser-tools.test.mjs`
  - `tests/cli-bridge.test.mjs`
  - `tests/cli-bridge-wiring.test.mjs`
  - `tests/updater.test.mjs`
  - `tests/mobile-optimization.test.mjs`
  - `tests/provider-failover.test.mjs`
  - `tests/proxy-wiring.test.mjs`
  - `tests/gemini-models.test.mjs`

Focused browser tool checks:

```bash
node --test tests/browser-agent.test.mjs tests/browser-tools.test.mjs
```

## v1.5.6 browser tool coverage (`tests/browser-tools.test.mjs`)

All provider interactions are mocked — no API keys, no network calls, and no real browser are used.

- Tool schema surface (`toolDefinitions()` returns the 8 browser tools; defensive copies).
- `executeTool()` starts the session with the approval gate before the first action, invokes a fake driver, validates arguments, and returns serializable results.
- Navigate loop in `web/chat.js`: session + per-URL approval, fake driver navigation, tool result fed back to the model, and final streamed text.
- Screenshot result: provider-shaped image payloads for Gemini (`inlineData`), OpenAI-compatible (`image_url`), and Ollama (`images`), plus explicit `Image unavailable:` text fallback marked `imageUnavailable: true`.
- Denial path: denied approval returns `{ ok: false, error: "denied by user" }` to the model with no driver side effects.
- Dangerous schemes (`file:`, `javascript:`) are blocked before the driver sees a URL.
- Malformed tool arguments return error results without throwing or starting a session.
- Maximum agentic loop cap: exactly 6 provider rounds, never more.
- Provider without tool support (CLI harness or a response with no calls) returns `toolCalls: []`.
- Provider payloads/parsing: Gemini + OpenAI-compatible non-streaming and streaming tool calls, tool-result message preservation, and screenshot image embedding.
- `web/agents.js` `runTurn()` tool loop still parses and proposes `file:path` fenced blocks.

## Not covered by CI

- Real Android device runtime: native `AlertDialog` approvals, `BrowserController` WebView `loadUrl`, live screenshots, and Stop clearing the WebView.
- Live provider/model tool-calling behavior (Gemini, OpenAI-compatible endpoints, Ollama best-effort).
- Real on-device APK installation and phone testing of v1.5.6. CI compiles Java and runs mocked JS/static tests only.
