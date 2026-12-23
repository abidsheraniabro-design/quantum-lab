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
- Code commit CI (`4a5e6aa28691a72a74de2c364f711592f41fce18`):
  - Tests run `51292671361` — **success** (Web JS syntax check + `npm test`: 75/75 passed)
  - Android APK run `51292681231` — **success** (debug + signed release APK built, pinned cert verified)
  - Android artifact (`pocket-dev-lab-33`, checksums verified with `sha256sum -c`):
    - `pocket-dev-lab-release.apk` — 55,349,470 bytes, SHA-256 `e835f1df651de029592018a53bf0041903e5ca675c32384671d6f03aa049ec03`
    - `pocket-dev-lab-debug.apk` — SHA-256 `b5a4687f1789add29c9613097c8c0ecbe321025360a149a92d0fb0cf20d6cd85`
- Existing release `apk-latest` asset remains the `main` build from `c681ace` (Gemini model fix only): 55,349,470 bytes, SHA-256 `fdcf112e5c174a5b529a559d6e8f56eebbe8b5defa932fd25376120b7ba62511`. Feature-branch Android CI does not publish to `apk-latest`.
- Tag: `v1.5.6` on the tested feature-branch commit; not merged to `main` until phone-tested.
- Do not merge to `main` until phone testing completes.

## Unverified (phone/live runtime)

- Real Android device: session/navigate native AlertDialogs, WebView `loadUrl`, live page automation, screenshot round-trip, Stop clearing WebView, banner behavior.
- Live provider tool calling: Gemini, OpenAI-compatible endpoints, vision image handling, Ollama best-effort.
- In-place APK update and release endpoint serving v1.5.6 on a device.

## Naming follow-up
- Replaced user-facing `Pocket Dev Lab` / `PocketDevLab` naming with `Quantum Lab` / `QuantumLab` across build/release asset names (`quantum-lab-release.apk`, `quantum-lab-debug.apk`, CI artifact `quantum-lab-<run>`), Gradle root project name, WebView user-agent tag, updater defaults, marketplace author, README link, and release notes.
- Internal Android application ID and Java package name (`com.pocketdevlab.app` / `com.pocketdevlab.*`) were intentionally kept unchanged to preserve in-place updates and signing compatibility.
