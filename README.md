# Quantum Lab

An AI-powered software development laboratory for Android — streaming AI chat, projects, four collaborating AI agents, mobile CodeMirror IDE, a real on-device Linux terminal, GitHub Git Data sync, Project Doctor, API & SQL studios, website deployment, and real Gradle APK builds, designed to run on $0 free infrastructure.

## Current status (v1.8.2)

> v1.8.2 is the current release target on `main`: real CLI Install/Update with Node.js auto-upgrade and `--version` verification, browser/Gmail OAuth sign-in that only marks Ready after token validation, no-login OpenCode free model, and live CLI chat progress (session stage + tool calls with args/output). v1.8.1 keeps universal transparent app/PWA icons (pyramid only, no black/white/magenta backdrops or logo boxes). v1.8.0 added Media Studio for real image and video generation, and expanded the provider catalog to 20 providers + 5 CLI harnesses (adds OmniRoute local router and Pollinations AI). v1.7.7 added live Process Expo and the transparent app icon; v1.7.5 added global+project memory, update UX, agent tools (git/web_fetch/plan_todo), and local automations/reminders. The rolling `apk-latest` release always carries the newest signed APK; semver releases are published as their APKs finish building. This section records what is implemented and verified in the repo and tests, not a phone-tested release claim.

### Real CLI setup & live progress (v1.8.2)

- **Real install/update (`web/harnesses.js`)**: CLI setup runs in PRoot; upgrades Node.js to v22.24.0 (`/opt/node22`, symlinked into `/root/.local/bin`) when the runtime has Node < 20; installs `@latest` npm packages or the official Agy installer; verifies `--version` before reporting success; Update shows the verified before → after version and failures offer Retry. Native status is refreshed before stale guards in `web/terminal.js`.
- **Honest browser/Gmail sign-in**: removed the CLI API-key prompt. Gemini runs its interactive Google OAuth flow with `security.auth.selectedType = "oauth-personal"` in `/root/.gemini/settings.json`; Codex runs `codex login --device-auth` and copies the device code; Claude runs `claude auth login` with browser URL echo; Antigravity runs `agy login --no-browser`. Pasting the authorization code or full callback URL writes to the live process stdin without closing it (`writeStdin`/`keepStdinOpen`). Install logs are never parsed for auth URLs/codes, and Ready appears only after `LinuxManager` validates the saved token.
- **Auth token checks (`LinuxManager.java`)**: Gemini `/root/.gemini/oauth_creds.json` (`access_token`/`refresh_token`), Claude `/root/.claude/.credentials.json` (`claudeAiOauth.accessToken`), Codex `/root/.codex/auth.json` (API key or `tokens.access_token/id_token/refresh_token`), Antigravity `/root/.gemini/antigravity-cli/antigravity-oauth-token` plus legacy paths. Only JSON token fields / non-error token strings count.
- **OpenCode free path**: no login required; verified install marks Ready and selects `opencode/deepseek-v4.1-flash-free`.
- **Live CLI chat**: Gemini/Claude/Codex/OpenCode/Agy run with structured streaming flags; parser emits live text/reasoning deltas and session/tool progress. Chat working strip counts CLI tools and shows current action; the process timeline opens live while streaming and lists each tool with summarized args/output and running/done/error status. Auth/spawn failures become explicit setup errors.
- **Tests**: `tests/cli-live-progress.test.mjs` covers NDJSON/JSONL parsers for all 5 CLIs, tool/session progress, failure mapping, live provider progress and static wiring; `tests/chat-ui.test.mjs` adds a live CLI-progress chat test. Not phone-tested: full OAuth completion with real accounts, real-device APK update/paste/IME behavior, and Agy/Codex success event variants beyond defensive parsing.

### Universal transparent icons (v1.8.1)

- **Launcher/PWA/source icons**: regenerated from `assets/quantum-lab-glass-pyramid.svg` with the background, glow layers and drop shadow removed — every Android `mipmap-*` `ic_launcher.png`, `ic_launcher_round.png`, `ic_launcher_foreground.png`, all `web/icons/` PNGs (including `icon-maskable-512.png`) and `assets/` PNGs are now clean transparent RGBA with only the glass pyramid front (no black/white/magenta box).
- **In-app icon containers**: `.brand-mark`, `.ql-empty-icon` and settings logo wrappers in `web/styles.css` no longer paint a dark backdrop/border/shadow, so the pyramid stays transparent in dark and light themes. Adaptive icon background remains `#00000000`.
- **Not phone-tested**: launcher icon caching on specific OEM launchers (clear launcher cache or reinstall the APK if an old icon is cached).

### Media Studio & 20-provider catalog (v1.8.0)

- **Media Studio (`web/media.js` + `web/ui-studios.js`)**: Tools → Media Studio with Image and Video tabs, prompt/dimension/seed controls, duration/aspect controls, preview, one-tap download, and recent generations history (last 8 stored locally in `pdl.media.history.v1`; oversized inline media is not cached).
- **Image generation**: Pollinations free keyless endpoint (`image.pollinations.ai`, no API key; about 1 request / 45s per IP), Gemini image models using your saved Gemini API key (`gemini-3.1-flash-image-preview`, `gemini-3-pro-image-preview`), and Pollinations Flux with a Pollinations key.
- **Video generation**: Pollinations video models (Veo 3.1 Fast, Seedance 2.0 Fast, Wan 3.0) using a Pollinations key with async `Prefer: respond-async` job polling, and Gemini Veo 3.1 Fast using your saved Gemini API key. Video providers require a key/balance (Pollinations key or Google AI plan/quota); the UI states this before running — no paid service is bundled or auto-purchased.
- **Provider catalog (`web/providers.js`)**: adds **OmniRoute** (free, self-hosted local router at `http://127.0.0.1:20128/v1`, optional custom URL) and **Pollinations AI** (OpenAI-compatible text + media via `gen.pollinations.ai/v1`) to the existing 18 providers → **20 providers + 5 CLI harnesses** (Gemini CLI, Codex, Claude Code, OpenCode CLI, Antigravity CLI). `sk_…` keys auto-detect as Pollinations.
- **Tests**: `tests/media.test.mjs` mocks fetch and verifies image/video URLs, auth headers, request payloads, async job polling, error handling, and history cap/clear; all suites pass via `npm test`.
- **Not verified on a physical phone**: live image/video generation inside Android WebView, real Pollinations/Gemini media quotas and billing, and Android WebView video playback codecs.

### Memory, updates, agent tools & automations (v1.7.5)

- **Memory across chats**: `web/memory.js` stores global + per-project memories (pinned, auto-capture summaries, manual Remember). Context is injected into chat prompts; Settings provides scope/pin/delete/clear controls.
- **Update UX**: `web/updater.js` + Settings/About show current vs latest GitHub release, status badge, release changelog, and one-tap install/open release. App boot does a silent check and toasts when an update is available.
- **Agent tools**: `web/agent-tools.js` adds `git` (safe command builder routed through shell permission/dangerous-command gate), `web_fetch` (read-only http(s), localhost/private IP blocked), and `plan_todo` (local per-project plan). Wired into chat tool definitions/prompt.
- **Automations/reminders**: `web/automation.js` + Settings section provide local once/interval reminders/prompts with in-app scheduler (runs while app is open; due items trigger on next check after reopen). No server, no paid service.
- **Not verified**: real-device PRoot exec/cancel, IME/keyboard behavior, in-app APK install, live provider browser tool-loop, and background reminder reliability on physical Android.

### CLI bridge fix (v1.7.1)

- **Codex exec invocation fixed (verified)** — `server/cli-adapter.mjs` builds codex as `codex exec --json --skip-git-repo-check -C <cwd> [-m <model>] <prompt>` (flags verified against `codex exec --help`, codex-cli 0.170.0: `--skip-git-repo-check` = "Allow running Codex outside a Git repository", `-C <DIR>` = working root). Prompt is passed as a positional arg (not `-` stdin) to avoid the "Reading additional input from stdin. Close stdin to start the turn." stall; the bridge still pipes and closes stdin. `server/cli-bridge.mjs` passes workspace cwd through to the adapter and spawn.
- **Other adapters checked** — `opencode`/`gemini` per-prompt already pass prompt as arg and the bridge closes stdin; `claude` uses the long-lived stream-json session (stdin intentionally kept open). No agy/dsh adapter (intentional).

### Browser action audit & CLI bridge permission gating (v1.7.4)

- **Browser action audit** — every browser tool call (`navigate`, `screenshot`, `click`, `type`, `readText`, `waitFor`, `back`, `close`) records an audit entry via `PDLVault.logAudit` (event `browser.<tool>`, status `done`/`blocked`/`denied`/`error`, plus url/selector/text details); session start/stop record `browser.session`; invalid/unknown tool calls are audited as blocked.
- **Thinking segment UX** — reasoning deltas accumulate into per-message thinking segments (live while streaming, auto-closed at tool-call/final boundaries), each collapsible with a preview, capped at 16000 chars, with manual toggle persistence (`keepThinkingExpanded` pref).
- **CLI bridge tool-call permission gating** — CLI-requested tool calls honor Allow all (chat toggle / `auto_safe` preset) for safe tools; dangerous commands (via `PDLSettings.isDangerousCommand`), out-of-workspace paths, `external_directory`, and dangerous URL schemes always deny without a prompt, with a clear notice and a `reason` in the tool decision. `web/chat.js` exposes `PDLChat.getAllowAll()` / `getPrefs()`.

### Provider full-control (v1.7.0)

- **Agent tools in provider tool loop**: `web/agent-tools.js` exposes project-confined tools (`list_files`, `read_file`, `write_file`, `edit_file`, `delete_file`, `mkdir`, `shell_exec`, `install_package`) and is wired into chat/provider tool calling alongside existing browser tools.
- **Safety gates**: permission presets (`smart/always_ask/auto_safe/plan_only`), Allow-all sync, dangerous-command blocking (even Allow all), deny-rule enforcement, workspace path confinement, output cap/timeout.
- **Not verified**: real on-device PRoot execution/cancel, real device symlink-escape behavior, real end-to-end provider tool loop on device. CLI bridges (agy/OpenCode/Claude/Codex) are pending v1.7.1.

### Clean Chat UI, Agent Icons & Dock Fixes (v1.6.3)
- **Implemented** — `web/agent-icons.js` provides 5 circular pastel/gradient SVG icons (`Antigravity` rainbow A, `Claude` orange starburst, `OpenCode` black square, `Codex` purple cloud/code, `DeepSeek` blue whale) wired into the chat agent row, Accounts Sheet cards, Sessions drawer filter tabs, and per-agent Settings rows with real status dots and active selection ring. Clicking switches `PDLProviders.saveChatModel` (or opens sign-in/install) and updates the composer placeholder (`Reply to <model>...`) and model pill (`✦ <model-id> ⌄`). Removed the bottom-dock Accounts slot and pinned an Accounts row with stacked avatars at the bottom of the Sessions drawer. Added `body.keyboard-open` (`visualViewport` + `focusin`/`focusout`) to hide `.tabbar` and `.term-chips` while typing.
- **Not verified** — real-device keyboard hide/restore behavior (`adjustResize` / IME timing) and visual icon rendering on a physical launcher/UI have not been tested on a phone; CI verifies JS syntax, DOM/VM unit tests, and Android Gradle build only.

### Unified Accounts Sheet (v1.6.2)
- **Implemented** — `web/accounts.js` adds an AntiGem-style Accounts bottom sheet with per-agent cards for Antigravity, Claude Code, OpenCode, Codex and DeepSeek. Cards show real status dots/pills (`Ready`, `Sign in required`, `Not installed`), real discovered CLI version chips, an optional real plan/quota chip only when present, and Sign in / Sign out / Settings actions. Triggers: bottom-dock stacked avatars, top header button and Profile row. Android `LinuxManager.collectCliAccounts()` supplies real account metadata (`cliAccounts`); `agy` CLI is mapped in `CliBridge.java` and `web/cli-bridge.js`. Release v1.6.2 includes the version bump and passing `tests/accounts-sheet.test.mjs`.
- **Not verified** — real-device Accounts Sheet interactions (open/refresh/sign-in/out/settings on a physical phone), real CLI Sign in / Sign out on hardware (state is statically/dynamically tested with mocks only), and multi-account Switch: the Switch button appears only when provider state exposes multiple accounts or `canSwitch`, but end-to-end multi-account switching is not implemented.

### Context Memory, usage bars & Working strip (v1.6.1)
- **Implemented** — collapsible Context Memory Active Summary card shown only after older turns are compressed; compression runs at 85% estimated context usage, locally summarizes older turns and keeps the last 6 raw messages in requests; per-message usage/token bars show input/output tokens, context tokens/percentage, time and model; the Working status strip shows elapsed time, tool calls, thoughts, running count and last-action preview, with Send→Stop.
- **Not verified** — real-device long-chat compression behaviour under real provider token accounting and real-device layout of the card/strip are not phone-tested; CI covers JS/static wiring and headless tests only.

### Mobile shell layout & keyboard anchoring (v1.5.6)
- **Pinned shell** — `web/styles.css` makes `html`/`body`/`.app` a fixed `100dvh` non-scrolling flex column. The top bar (`.topbar`) and bottom tab bar (`.tabbar`) are non-shrinking flex items; `main#main` is the only vertical scroll container. `web/app.js` `setView()` now resets `main#main` scroll instead of the window.
- **Stable AI chat & bottom controls** — the composer dock (`.ai-composer-dock`) is in-flow at the bottom of the chat pane instead of `position: fixed`; the chat thread (`.ai-chat-scroll`) is the only scrolling region within chat. `body.is-chat-mode` no longer hides the tab bar or changes shell padding/height, and Team Chat/Agent team tabs only toggle their inner panes. Terminal toolbar (`.term-top`) and chips row (`.term-chips`) have stable `min-height` values.
- **Keyboard anchoring** — `web/app.js` tracks `visualViewport` occlusion into `--keyboard-inset` without resizing the outer shell; the tab bar lifts by the inset and `main` reserves bottom padding, while `web/chat.js` re-anchors a pinned chat thread when the viewport changes without jumping a user who has scrolled up.
- **Tests** — added shell-pinning and keyboard-inset assertions in `tests/mobile-optimization.test.mjs`; verified headless Chromium portrait (390×844) and landscape (844×390) tab-switch coordinates and chat-only scrolling.
- **Not verified** — real Android `adjustResize`/IME keyboard open/close behavior (including visualViewport timing, animation, and third-party IMEs) has not been tested on a physical device; CI has no WebView keyboard. Headless Chromium confirms fixed top/bottom coordinates and main-only scrolling only.

### Browser-agent tool calling for chat & agent team (v1.5.6)
- **Provider-agnostic tool schemas** — `web/browser-agent.js` exports `toolDefinitions()` for `navigate(url)`, `screenshot()`, `click(selector)`, `type(selector,text)`, `readText()`, `waitFor(selector,timeoutMs)`, `back()`, and `close()`, plus `executeTool(name, args)` which validates arguments, starts the approved browser session before the first tool call, invokes the existing browser actions, and returns JSON-serializable results. Invalid or malformed arguments return an error result instead of crashing.
- **Screenshot payloads** — `screenshot()` returns a provider-shaped image payload (Gemini `inlineData`, OpenAI-compatible `image_url`, and Ollama `images` forms) when the browser driver supplies image bytes; text-only drivers return a clear `Image unavailable:` fallback marked `imageUnavailable: true`.
- **Provider tool calling** — `web/providers.js` preserves structured tool-call/tool-result messages in `prepare()`, forwards provider tool schemas, parses `functionCall` / `tool_calls` for Gemini and OpenAI-compatible providers (including streaming argument fragments), and supports Ollama best-effort. `complete()` and `streamComplete()` now return `{ text, toolCalls: [{ id, name, args }] }`. CLI harness providers do not receive browser tools and return an empty `toolCalls` array.
- **Chat agentic loop** — `web/chat.js` runs up to 6 tool rounds per reply, feeds tool results back to the model, renders tool calls/results/approval state in the transcript, and keeps the existing no-provider toast + model-picker path. The system prompt now advertises the browser tools honestly and no longer contradicts their use. An active browser banner with **Stop** is shown by the browser agent; chat Stop aborts generation and stops the active browser session (clearing the native WebView to `about:blank`).
- **Agent-team tool loop** — `web/agents.js` `runTurn()` runs an equivalent bounded 6-round tool loop for each specialist while preserving `file:` fenced-block parsing and diff proposals.
- **Safety gates** — every LLM browser call passes through the existing session approval, per-URL navigate approval, and dangerous-scheme blocking (`file:`, `javascript:`, `data:`, `vbscript:`). A denied approval returns `{ "error": "denied by user" }` to the model; the browser driver is never invoked.
- **Tests** — `tests/browser-tools.test.mjs` uses mocked providers and fake browser drivers only: navigate loop with approvals + result fed back + final text, screenshot image payload + text-only fallback, denial path, 6-round cap, malformed tool args, provider without tool support returning empty `toolCalls`, streaming tool-call fragments, and `agents.js` preserving `file:` blocks. Added to `npm test`.
- **Not verified**: real-device browser automation from an LLM chat/agent turn (native Android approval dialogs, WebView `loadUrl`, live model tool-call behavior, screenshot image round-trip to real providers, and Stop clearing the real WebView) has not been tested on a phone. CI runs JS/static wiring tests and Java compilation only. Ollama tool calling is best-effort and untested against live model servers.
- **Also included**: Gemini model catalog/default updates from `main` (`gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`; no deprecated 2.x IDs).

### Mobile optimization, local proxy & provider failover (v1.5.5)
- **Mobile optimization (implemented)** — `MobileOptimizationService.java` uses a foreground notification and `PARTIAL_WAKE_LOCK` for long operations. `LinuxManager` starts/stops it around streaming shell commands and argv runs, and `CliBridge.java` now starts it when a long-lived CLI session spawns and calls `refreshMobileOptimization()` to release it when the last session stops/exits. `web/agents.js` drives `PDNative.notifyAgentWorking`, whose `NotificationChannel` creation is guarded by `Build.VERSION.SDK_INT >= Build.VERSION_CODES.O`; `MobileOptimizationService.stopWork()` sends `ACTION_STOP` with `startService()` rather than `startForegroundService()` so Android O+ does not demand `startForeground()` for a stop-only command. `web/terminal.js` refits the terminal on `visualViewport` resize.
- **Local OpenAI-compatible proxy (implemented)** — `server/proxy.mjs` (loopback `127.0.0.1` only, constant-time Bearer-token auth, rate limiting) is wired into the app through `web/proxy.js`, a Settings → Local Proxy section (`web/settings.js`) showing status, port, token, copy/rotate/start/stop controls, and a running banner with a Stop button in `web/index.html`. `PDLProxy` generates a random 64-hex token into `PDLVault` secret `proxy.token` on first start. `MainActivity.NativeBridge.proxyStart` shows a native `AlertDialog` approval before start; `LinuxManager.startLocalProxy` writes the bundled `server/proxy.mjs` asset into the rootfs and launches it with the bundled PRoot Node using `PROXY_TOKEN` / `PROXY_PORT` / `PROXY_BASE_URL` environment variables. Covered by `tests/proxy.test.mjs`, `tests/proxy-wiring.test.mjs`, and live bad-token → 401 auth checks.
- **Provider failover tests (fixed)** — `tests/provider-failover.test.mjs` no longer compares VM realm arrays with strict `deepEqual` and uses SSE mocks for DeepSeek's `readSSE` path; all 7 tests pass. The file is now included in `package.json`'s `test` script so `npm test` runs all test files.
- **opencode.json (implemented)** — Settings → `opencode.json` imports `./opencode.json` (provider chain/models/base URLs and failover order) and exports a config blob; defaults and import/export are implemented in `web/settings.js` and documented in the changelog.
- **Not verified**: runtime behavior on a real Android device for foreground service/wake lock/notifications/keyboard reflow, CliBridge wake-service lifecycle, proxy start/stop/native approval/banner under the bundled PRoot Node runtime, real Claude/Codex/OpenCode/Gemini CLI harness execution, browser-agent WebView control, and in-app self-update installation. CI runs Java compilation plus JS/static wiring tests only.

### Persistent CLI bridge (v1.5.3)
- **Long-lived stdio bridge** — `server/cli-bridge.mjs` implements a persistent child process bridge with `shell:false`, stdio pipes, newline-delimited JSON framing, request ids, `AbortController` timeouts, tool approval decisions, crash detection, malformed-line recovery, and clean shutdown. In the wired Android `CliBridge.java` path, the persistent long-lived child is implemented for Claude; Codex, OpenCode, and Gemini use their per-prompt CLI adapters, and long-lived persistent sessions for them are planned.
- **Protocol adapters** — `server/cli-adapter.mjs` builds safe argv (no shell) and normalizes output. Claude uses its verified `--print --input-format=stream-json --output-format=stream-json --verbose` mode and is the only CLI with the persistent long-lived path wired. Codex (`exec --json`) and OpenCode (`run --format json`) are verified against `--help` and run per-prompt because no verified stdio server mode is wired; Gemini (`-p`) is marked **unverified** because its binary was unavailable during development. `agy` and `dsh` are intentionally not wrapped.
- **App wiring** — `web/cli-bridge.js` is loaded by `web/index.html` and cached by `web/sw.js`. `web/terminal.js` forwards native `cli-line` / `cli-exit` events. `MainActivity.NativeBridge` exposes `linuxDiscoverCli`, `linuxConfirmAndStartCli`, `linuxSendCliLine`, and `linuxStopCli`, delegating to the new `CliBridge.java`, which runs the bridge inside the Ubuntu/PRoot runtime.
- **First-use approval** — a native Android `AlertDialog` shows the CLI binary path and version before a persistent process starts. Mutating tool calls also require approval.
- **Safe fallback** — when the bridge is unavailable or unsupported for a CLI, `web/providers.js` falls back to the existing argv harness path (shell-free since v1.5.1).
- **Tests** — fake CLI scripts speaking the line-delimited protocol cover round-trip streaming, tool approval/denial, malformed lines, timeout, crash/respawn, secret-env stripping, and clean shutdown. Static wiring tests cover adapters, HTML/SW, Android methods and fallback.
- **Not verified**: real Claude/Codex/OpenCode/Gemini CLIs and the Android PRoot `CliBridge.java` runtime have not been executed on hardware/CI; only fake-CLI unit tests, static wiring checks, and the Java compile run.

### In-app APK self-update (v1.5.4)
- **State machine** — `web/updater.js` discovers releases, compares semver, parses `SHA256SUMS.txt`, verifies the APK checksum and signing certificate, and falls back to the release page in a browser when the Android bridge is unavailable.
- **Native bridge** — `MainActivity.NativeBridge` exposes `updaterCheck`, `updaterDownload`, and `updaterVerifyAndInstall`, delegating to `AppUpdater.java`. Stage 1 downloads and verifies; stage 2 installs in place via `PackageInstaller.Session` on Android 10+, or via a `FileProvider` fallback on Android 8/9 and older.
- **Signing-key check** — `PDL_KEYSTORE_BASE64` is set in CI secrets, and the v1.5.2, v1.5.3, and v1.5.4 APKs were verified to share the same V2 signer SHA-256 certificate `109bba41d52e05decd46177eb5818b4a6f0c5674b9819ec92502dc74fbb7831e`. `android.yml` pins that certificate so a rotated key fails CI; it does not by itself prove an in-place update. Real-device in-place self-update remains unverified.
- **Actionable key mismatch** — a signing-key mismatch tells the user to uninstall because the signing key differs, after backing up/exporting data, and install the release APK manually.
- **Not verified**: real-device self-update installation (requires a phone with Android 10+ and the install-unknown-apps setting).

### Agent-driven browser control (v1.5.2)
- **Wired browser agent** — `web/browser-agent.js` is loaded by the app shell and cached by the service worker. `MainActivity.NativeBridge.browserAgentCommand` delegates to `BrowserController`, which creates an isolated in-app `WebView` using the Activity context.
- **Native approval gates** — starting a session and every URL navigation require Android `AlertDialog` confirmation; the URL dialog shows the target URL.
- **Scheme blocking** — `file://`, `javascript:`, `data:`, `vbscript:`, and other non-http(s) schemes are rejected before `WebView.loadUrl` is called.
- **Stop banner** — a persistent "Agent Browser" bar is shown while the agent controls the browser; **Stop** clears the controlled WebView to `about:blank` and tears it down.
- **Unverified**: runtime browser control on a real Android WebView (device-level dialogs, actual page automation, and Stop UI behavior) has not been tested on hardware; only JS unit tests and static wiring checks run in CI.

### Security fix (v1.5.1)
- **CLI harness shell-injection fix** — `web/harnesses.js` no longer builds shell command strings or interpolates prompts into `bash -lc`. CLI sign-in, GitHub CLI login, sign-out and prompt execution now pass explicit argument arrays through a native argv bridge (`PDLTerminal.runNativeStreamArgv` / `PDLTerminal.runArgvChecked`) that executes with `shell:false`. Prompt text and model IDs are validated and treated as literal arguments; NUL bytes, control characters, embedded quotes in strict arguments and Windows `%VAR%` patterns are rejected.
- **Security test added to the default suite** — `tests/security-exec.test.mjs` now runs as part of `npm test`.

### 1. Build & Distribution
- **Real signed Android APK** — GitHub Actions compiles the Android shell (`android/`) with Gradle 8.7 + AGP 8.5.2 (compileSdk 34, minSdk 24), signs it with the release keystore, verifies with `apksigner`, pins the shared update-channel signing certificate, and publishes the APK plus `SHA256SUMS.txt` to [`apk-latest`](https://github.com/abidsheraniabro-design/quantum-lab/releases/tag/apk-latest).
- **Installable PWA** — deployed to [GitHub Pages](https://abidsheraniabro-design.github.io/quantum-lab/) with offline Service Worker caching.
- **Native Android Security Bridge** — `MainActivity.java` provides an Android `KeyStore` AES-256-GCM encrypted vault (`PDLNative`), native `ACTION_CREATE_DOCUMENT` file/ZIP export, and HTTPS-only loopback-aware bridge; the PWA falls back to WebCrypto AES-GCM in IndexedDB.

### 2. Streaming AI Chat, Four Collaborating Agents & Free Provider Catalog
- **Antigem-style AI chat (`web/chat.js` + `web/chat-ui.js`)**: multiple device-local chats with auto-generated titles, rename/delete, token-by-token streaming, stop & regenerate, GitHub-flavored Markdown (tables, lists, code blocks with copy), reasoning panel, and per-chat token usage.
- **Model picker & project context**: switch between any connected provider/model mid-chat, and attach a project to send trimmed file context (~9k chars). The four-agent team lives beside it in the Agent team tab.
- **Four specialists in one shared project thread**: Architect AI, Developer AI, Debugger AI, and Tester & Reviewer AI (`web/agents.js`).
- **Six collaboration modes**: All Agents, Architect, Developer, Debugging, Code Review, and Autonomous Mode (with approval-gate toggle).
- **Inline Diff Cards & Approval Gates**: Proposed `file:<path>` edits render line-by-line diffs with **Approve & Apply** / **Reject** controls and automatic version snapshots.
- **20 providers + 5 CLI harnesses (`web/providers.js`, `web/harnesses.js`)**: honest BYOK adapters with live connection tests, native SSE/NDJSON streaming, token usage tracking, per-agent routing, and fallback order for Google Gemini (native + OpenAI-compatible), OpenRouter free routes, Groq, Cerebras, Mistral, GitHub Models, Hugging Face, Together, SambaNova, NVIDIA NIM, Cloudflare Workers AI, Ollama, LM Studio, OpenCode Server, DeepSeek, Qwen, OmniRoute (local router), Pollinations AI, and any custom OpenAI-compatible endpoint — plus Gemini CLI, Codex, Claude Code, OpenCode CLI, and Antigravity CLI harnesses.

### 3. Mobile IDE & Project Wizard
- **CodeMirror 6** (`web/workspace.js` + `web-src/`): 20+ languages, tabs, file explorer, project-wide search, JSON formatting, light & dark themes, per-file version history & restore, ZIP import & export.
- **Sandboxed Live Preview**: Phone / Tablet / Desktop presets, Portrait / Landscape orientation toggle, console & fetch network bridge inside `sandbox="allow-scripts allow-forms allow-modals allow-popups"`.
- **Project Creation Wizard**: Create from Templates, Blank project, AI Prompt scaffolding, GitHub Repository clone, ZIP archive, or local files.

### 4. GitHub Integration, Project Doctor & APK Builder
- **GitHub Studio (`web/github.js`)**: Encrypted PAT login, repo browser/search, repo creation, clone into IndexedDB, branch creation, local-vs-remote diffs, multi-file commit & push via Git Data API, pull with conflict resolver, commit history, PRs, Issues, and AI repo analysis.
- **Project Doctor & Sandboxed JS Runner (`web/doctor.js`)**: Offline static scanner (JSON/JS/CSS/HTML syntax, secret leaks, missing relative assets) + AI diagnosis/fix/test generation + isolated sandboxed JS & `test()`/`assert()` runner.
- **User Project APK Builder (`web/apk-builder.js`)**: Generates real Android Gradle projects (or uses native Android files) with custom `applicationId`, version, orientation, and `.github/workflows/pdl-build-apk.yml`, pushes & triggers real Gradle builds on GitHub Actions, or exports a complete Android Gradle ZIP.

### 5. Real On-Device Linux Terminal (no root, no Termux)
- **Bundled Ubuntu 24.04 userland + PRoot (`android/app/src/main/assets/linux/`)**: the APK ships a compressed Ubuntu Base 24.04 arm64 bootstrap (about 50 MB) that is extracted into app-private storage on first launch. It is executed with **PRoot** using `--link2symlink`, so no root, no chroot and no Termux install are required.
- **Genuine programs run locally**: `bash`, `apt` / `apt-get`, `python3` 3.12, Node.js 18.19.1, `npm` 10.9.2, `curl`, `nano`, and anything else you install with apt. Nothing is faked — output is streamed from a real PTY.
- **Real PTY (`android/pty/pdlpty.c`)**: a small NDK helper built on bionic `forkpty` provides a genuine `/dev/pts` terminal with ANSI colors, live `stty size` resize, Ctrl+C, and clean exit. The TypeScript-free xterm.js front-end talks to it over an `@JavascriptInterface` bridge, so no loopback WebSocket is needed (the page runs at `https://app.local`, where mixed-content rules would block `ws://`).
- **Terminal UX (`web/terminal.js`)**: the **Linux** button installs/starts Ubuntu, shows extraction progress, auto-starts the shell after install, and supports restart / reinstall. Quick chips, `linux` as a command in the local shell, and reattach when returning to the tab are handled too.
- **AI can run commands (`web/chat.js`)**: shell commands tagged ` ```run ` in an AI reply render a **Run** button that executes them in the real Ubuntu terminal; `/run <command>` does the same from the chat input. The assistant is instructed never to claim it ran something it did not.
- **Portable fallback**: the original local project shell and the optional [`server/terminal-server.mjs`](server/terminal-server.mjs) WebSocket backend remain available on the web build and in the APK.

```bash
# Web build fallback: start the real backend (Node 18+), then Terminal → Backend
PDL_TERM_TOKEN="$(openssl rand -hex 16)" node server/terminal-server.mjs
# Default endpoint: ws://127.0.0.1:7681/term
```

### 6. Developer Studios & Marketplace
- **Media Studio (`web/media.js`)**: Image generation (Pollinations free keyless, Gemini image models, Pollinations Flux) and video generation (Veo/Seedance/Wan via Pollinations key, Veo via Gemini key) with preview, download, and recent history.
- **API Studio (`web/devtools.js`)**: Real REST client (GET/POST/PUT/PATCH/DELETE), headers, body, timing, pretty JSON & history.
- **Database Studio**: In-browser SQL engine (`CREATE TABLE`, `INSERT`, `SELECT`, `UPDATE`, `DELETE`, `SHOW TABLES`, `DESCRIBE`) + Supabase PostgREST connector.
- **Website Deployment Studio**: Deploy directly to GitHub Pages, Netlify (File Digest API), and Vercel, plus per-project env vars.
- **Extensions Marketplace (`web/marketplace.js`)**: Installable functional plugins, service connectors, AI skill prompt packs, and local extension publisher.

### 7. Settings & Preferences (AntiGem-style)
- **New settings hub (`web/settings.js`)**: opened from the gear, the drawer, or Profile → Settings & Preferences. 32 sections grouped like AntiGem (including the v1.5.5 Local Proxy and opencode.json sections), with live status badges and local persistence in `pdl.prefs.v1`.
- **Themes & appearance**: Auto/Light/Dark modes, the full 25-palette gallery, chat text scaling from 75–160% with presets and live preview, code wrapping, compact chat, reduce-motion and header-icon toggles.
- **Connectivity & agents**: WebSocket bridge URL/token with a real auth probe, MCP server registry with reachability checks, GitHub account status, agent enable/disable and global instructions, Antigravity/Claude/OpenCode provider pages.
- **Tools & runtime**: terminal font/cursor/scrollback/palette controls applied to the live xterm, bundled Ubuntu install/start/stop controls, custom slash commands expanded in chat, permission presets and allow/deny/ask rules enforced on AI Run buttons, and a network inspector plus floating HUD.
- **Data & assistant**: JSON backup/restore (secrets excluded), project ZIP export, Space Manager cache clearing and typed-phrase factory reset, plus a working Jarvis voice orb using Web Speech recognition and TTS.
- Unsupported AntiGem surfaces (SSH, ADB, Android Automation, Termux:API, X11) are shown honestly as unavailable instead of pretending to work.

## Download

| Artifact | Link |
| --- | --- |
| Signed release APK | https://github.com/abidsheraniabro-design/quantum-lab/releases/download/apk-latest/quantum-lab-release.apk |
| Web app (PWA) | https://abidsheraniabro-design.github.io/quantum-lab/ |
| Build runs | https://github.com/abidsheraniabro-design/quantum-lab/actions |

## Verification

```bash
for f in web/*.js; do node --check "$f"; done
npm test                             # all node test files (includes failover, proxy wiring, mobile optimization)
node tests/core.test.mjs
node tests/terminal-server.test.mjs   # starts a real backend on a private port
node --test tests/native-bundle.test.mjs  # checks the bundled PRoot/Ubuntu assets
node --test tests/security-exec.test.mjs  # checks safe argv execution and injection rejection
node --test tests/browser-agent.test.mjs  # browser agent unit tests + static wiring checks
node --test tests/browser-tools.test.mjs  # mocked-provider tool schema, parsing, chat/agents loops, safety gates
node --test tests/cli-bridge.test.mjs tests/cli-bridge-wiring.test.mjs  # fake CLI bridge + adapters/wiring
cd web-src && pnpm build              # rebuilds CodeMirror + xterm bundles
```

### Linux runtime requirements

- Android 10 or newer, arm64 device. The bundled userland is Ubuntu Base 24.04 arm64.
- About 400 MB of free app storage for the one-time extraction (≈300 MB installed). The APK itself is about 51 MB; no first-run download is needed.
- `targetSdk` is 28 on purpose: Android 10+ only allows executing binaries from app-private storage for apps targeting API 28 or lower. That makes the APK suitable for sideloading, not for publishing on Google Play (which requires a newer target).
- Reinstalling from the Linux sheet erases the extracted rootfs, including packages installed with `apt`.
- The runtime is device-local. Network access works through the device's DNS servers, but nothing is exposed to other apps.

The terminal backend and protocol are documented in [`server/README.md`](server/README.md). The bundled Ubuntu userland, PRoot, Node.js and the rest of the third-party runtime are documented in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

## License

MIT — see [LICENSE](LICENSE). Bundled third-party components keep their own licenses.
