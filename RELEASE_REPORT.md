# Release report — v1.5.6 browser tool calling

## Scope
- Wired v1.5.2 browser-agent actions into LLM chat (`web/chat.js`) and multi-agent turns (`web/agents.js`) through provider tool calling.
- Browser tools only; MCP, CLI bridge, shell/file tools, Teams memory, voice, on-device models, plugin SDK, REA, remote execution excluded.

## Changed files (key locations)

- `web/browser-agent.js`
  - `renderIndicator()` Stop dispatch (`pdl:browser-stop`) and existing Stop button.
  - `TOOL_DEFINITIONS`, `toolDefinitions()` (8 provider-agnostic schemas), `executeTool()` validation/session gate/approval denial mapping/screenshot provider payload shapes and text fallback, exports.
- `web/providers.js`
  - `prepare()` deep redaction preserving tool-call/tool-result structures.
  - Tool helpers: schema normalization, Gemini/OpenAI/Ollama message conversion, tool call parsing, streaming call accumulators, image extraction.
  - `callSingleProvider()`, `complete()`, `streamSingleProvider()`, `streamComplete()` accept/forward `tools` and return `toolCalls` (empty for harness / no calls).
- `web/chat.js`
  - `browserToolsAvailable()`, `systemPrompt()` honest tool advertisement / removed contradictory restriction.
  - `summarizeToolResult()`, `toolEventsHtml()`, assistant tool activity render.
  - `MAX_TOOL_ROUNDS = 6` agentic loop in `generate()`, approval/tool statuses, denial/isolation handling, Stop stops active browser, `pdl:browser-stop` abort listener.
- `web/agents.js`
  - `MAX_TOOL_ROUNDS = 6`, browser tool schemas in `runTurn()` provider messages, bounded loop, tool events persisted, `file:` fenced-block proposal parsing preserved.
- `web/app.js`
  - Agent thread rendering for `toolEvents`.
- `web/styles.css`
  - `.ai-tools`, `.ai-tool` status/args/result styles.
- `tests/browser-tools.test.mjs` — 12 mocked tests for schemas, approval, screenshot, denial, malformed args, 6-round cap, provider parsing/streaming, unsupported provider empty toolCalls, chat loop, agents file blocks.
- `package.json` — includes `tests/browser-tools.test.mjs` in `npm test`; version already `1.5.6`.
- Docs: `README.md`, `CHANGELOG.md`, `RELEASE_NOTES.md`, `TESTING.md`, `SECURITY.md`, `KNOWN_LIMITATIONS.md`, `RELEASE_REPORT.md`.
- Version files already 1.5.6 from Gemini fix commit: `android/app/build.gradle`, `web/app.js`, `web/sw.js`, `web/index.html`, `web/settings.js`, `android/.../MainActivity.java`, `AppUpdater.java`.

## Tests

- `npm test`: node test runner reports **75 passed / 0 failed** (including 12 new `tests/browser-tools.test.mjs` tests), plus core, terminal-server, and proxy script tests passed.
- `for f in web/*.js; do node --check "$f"; done`: passed.

## CI / release

- Branch: `feat/v1.5.6-browser-tool-calling`
- CI run IDs and APK checksums: to be filled after branch CI completes.
- Tag: `v1.5.6` (feature branch commit; not merged to `main` until phone-tested).
- Do not merge to `main` until phone testing completes.

## Unverified (phone/live runtime)

- Real Android device: session/navigate native AlertDialogs, WebView `loadUrl`, live page automation, screenshot round-trip, Stop clearing WebView, banner behavior.
- Live provider tool calling: Gemini, OpenAI-compatible endpoints, vision image handling, Ollama best-effort.
- In-place APK update and release endpoint serving v1.5.6 on a device.
