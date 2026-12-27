# Release notes

## [1.8.2] — 2026-12-27

- Real CLI Install / Update inside PRoot: auto-upgrades Node.js to v22.24.0 for modern npm CLIs, installs latest package/installer, verifies every binary with `--version`, shows verified before → after versions, and surfaces honest failure with Retry instead of fake success.
- Authoritative Ready state: only verified tokens count (Gemini oauth_creds, Claude claudeAiOauth.accessToken, Codex auth.json, new Agy antigravity-oauth-token path + legacy paths). Removed the API-key prompt from the CLI sign-in sheet.
- Smooth browser/Gmail OAuth: Gemini interactive OAuth URL with `oauth-personal` settings, Codex device code (auto-copied) + browser approval, Claude browser login, Antigravity `agy login --no-browser`; pasted code / full callback URL writes to live stdin without closing it; sign-in progress polls native auth state and marks Ready only after verification.
- OpenCode works with no login on the verified free model `opencode/deepseek-v4.1-flash-free`.
- Live CLI chat progress: streaming JSON parsing for Gemini/Claude/Codex/OpenCode/Agy with live reasoning + text deltas and tool/session events. Working strip shows CLI tool counts and current tool; process timeline opens live and lists each tool (`Tool: name`, args/output summary, running/done/error).
- Sign out / uninstall clean real credentials and verify removal.
- Version bump to 1.8.2; all tests pass. Not phone-tested: full OAuth completions with real accounts and live APK/WebView behavior on a physical device.

## [1.8.1] — 2026-12-27

- Universal transparent app icon: all Android launcher/round/adaptive-foreground PNGs, PWA icons (including maskable) and source `assets/` PNGs regenerated with only the glass pyramid and a fully transparent background/clean alpha edges. Removed magenta/black/white backdrop and magenta hidden-pixel fringes.
- Removed in-app dark logo boxes (`.brand-mark`, `.ql-empty-icon`, settings logo wrappers) so the pyramid is transparent in both dark and light themes.
- Adaptive icon background remains transparent (`#00000000`); source pyramid SVG cleaned (no background/glow/shadow layers).
- Version bump to 1.8.1; tests pass.
- Not phone-tested: OEM launcher icon cache refresh (clear launcher cache or reinstall if old icon persists).

## [1.8.0] — 2026-12-26

- Media Studio: real image generation via Pollinations free keyless endpoint, Gemini image models (saved Gemini key), and Pollinations Flux (Pollinations key); real video generation via Pollinations video models (Veo 3.1 Fast, Seedance 2.0 Fast, Wan 3.0; Pollinations key) and Gemini Veo 3.1 Fast (saved Gemini key) with async job progress, preview, download, and recent history.
- Honest limits in UI: video generation requires a key/balance; Pollinations free images are rate-limited (~1 per 45s per IP) and best at moderate sizes.
- Provider catalog expanded from 18 to 20 providers (+ same 5 CLI harnesses): adds OmniRoute (free self-hosted local router) and Pollinations AI (OpenAI-compatible text + media). `sk_…` keys auto-detect as Pollinations.
- Media Studio tile in Tools, image/video icons, service-worker cache/assets updated, Settings What's New updated, README/CHANGELOG/KNOWN_LIMITATIONS refreshed.
- Tests: new `tests/media.test.mjs` with mocked fetch covering image/video generation, auth headers, async polling, errors, and history; all default tests pass.
- Not phone-tested: live media generation and video playback in Android WebView, real provider media quotas/billing.

## [1.7.7] — 2026-12-26

- AI chat UX: smarter auto-scroll (no jump when reading up), follow-up suggestion chips after replies, user message Edit/Copy actions, and more empty-state quick suggestions (including "Check system").
- Process Expo: tool-call steps now shown live in the process timeline (running/done/error/denied/stopped) with detail.
- Model picker: search + recent models.
- Agent: new `system_info` tool (safe app/runtime/tool/provider/CLI status, no secrets) and better tool guidance in chat prompt.
- Android Dev Tools: separate install buttons for Java (JDK 17), Kotlin, Gradle, Build essentials, Android SDK, Flutter SDK (+ existing React Native/C/C++/Python/Web). Install sheet shows estimated size and apt dry-run download/disk-remaining info.
- Permissions Center (Settings): mic/camera/notification status + request actions, files picker shortcut, link open mode setting, Android app/notification settings shortcuts.
- Tools Manager (Settings): quick view/refresh for system tools and AI CLI versions/status.
- Android launcher icon fix: transparent background applied to Android mipmap/adaptive icon resources (pink background removed).
- Includes v1.7.6 process expo timeline and transparent PWA icon updates.

## [1.7.6] — 2026-12-26

- Process Expo (AntiGem-style): live collapsible process timeline in assistant messages (Preparing context → Waiting for first token → Thinking/Writing/Tool → Done/Error) with ticking elapsed time, so long waits no longer feel blank.
- App icon: removed pink background (transparent) for web/PWA icons, kept pyramid front.

## [1.7.5] — 2026-12-26

- Memory across chats: global + per-project scoped memories (pinned, auto-capture summaries, manual Remember) injected into system prompts; Settings Memory manager supports scope, pin/unpin, and clear global/all.
- Real update UX: Settings → About shows current vs latest version, status badge, latest release changelog, and one-tap install/open release; silent boot check shows an "Update available" toast when a newer release exists.
- Agent power-ups (safety-gated): new `git` tool (safe action builder routed through shell permission/dangerous-command gate), `web_fetch` (read-only http(s), blocks localhost/private IP ranges), and `plan_todo` (local per-project task/plan list, allowed in plan mode).
- Local automations/reminders: local schedule store + 30s in-app scheduler (once/interval), Settings UI to add/toggle/run/delete; triggers while app is open (and on next check after reopen). No server, no paid service.
- Polish: KNOWN_LIMITATIONS and Settings "What's New" updated for v1.7.0–v1.7.5.

## [1.7.4] — 2026-12-26

- Live streaming thinking/reasoning: expanded live block with elapsed/char counter, auto-scroll (when near bottom), 16KB cap, bottom fade.
- Multiple reasoning segments per turn (thinking → tool → thinking → answer), each collapsible with preview; auto-collapses to `Thought for Xs · Y chars · tap to view` on answer/end; persists collapsed across reload.
- Working strip shows latest thinking line when no tool is running.
- Thinking OFF hides/does not request reasoning; non-reasoning models show no fake block.
- Browser tool action audit: every browser tool call (navigate, screenshot, click, type, readText, waitFor, back, close) and session start/stop now write an audit entry via PDLVault.logAudit.
- Fix: Allow all ON no longer auto-denies safe CLI tool requests; dangerous commands/paths always blocked with clear `Blocked: ...` (no misleading "user rejected" prompt path).
- Not verified: real-device live streaming feel/long reasoning performance; real CLI reasoning streams on device; real device permission-bridge streams.

## [1.7.3] — 2026-12-26

- Fix CLI status: real installed/ready state, no "Not bundled" hardcode for detected CLIs, no "CLI CLI" duplicate label.
- Sign-in auto-detects paste mode for remote-callback OAuth URLs / "Paste the authorization code" prompts (code input auto-shown); localhost callback stays browser-first.
- On-demand CLI Update/Uninstall in Agent CLIs (PRoot, streamed log/progress). No APK-bundled binaries.
- Verified (npm view): @openai/codex@0.180.0, @anthropic-ai/claude-code@2.1.358, @google/gemini-cli@0.74.1, opencode-ai@1.19.6. Device install/paste/callback not verified.
- Thinking segment UX: reasoning modeled as per-message segments (live while streaming, auto-closed at tool-call/final boundaries), collapsible with preview, 16000-char cap, manual toggle persistence.
- Browser tool action audit: every browser tool call (navigate, screenshot, click, type, readText, waitFor, back, close) and session start/stop now write an audit entry via PDLVault.logAudit.
- CLI bridge tool-call permission gating: CLI-requested tool calls honor Allow all; dangerous commands/paths/schemes always deny without a prompt (with reason).

## [1.7.2] — 2026-12-26

Browser-first CLI Google sign-in (auto-ready, no mandatory code paste):
- Sign-in opens OAuth URL in Chrome and auto-polls auth state; when auth file appears, status becomes Ready automatically.
- agy: default `agy login` localhost-callback flow (redirect_uri http://localhost:<port>/auth/callback, verified agy 1.6.4). `--no-browser` is paste fallback.
- codex: prefers `codex login` localhost callback (http://localhost:1455, verified codex-cli 0.170.0) before `--device-auth`.
- claude: remote callback + "Paste code here if prompted" (verified claude auth login 2.1.329) — browser opened, paste kept as fallback.
- opencode: interactive/TUI login (not auto-URL-parsed). Code paste remains optional fallback toggle.

## [1.7.1] — 2026-12-25

Codex CLI bridge fix (verified against `codex exec --help`, codex-cli 0.170.0):
- Prompt passed as positional arg to `codex exec` (not `-` stdin); piped stdin is closed by the bridge so Codex does not stall on "Reading additional input from stdin. Close stdin to start the turn."
- Adds `--skip-git-repo-check` and `-C <workspace>` so Codex runs in the active project workspace and does not fail with "Not inside a trusted directory and --skip-git-repo-check was not specified."
- Other adapters checked: opencode/gemini per-prompt already close stdin and pass prompt args; claude long-lived stream-json intentionally keeps stdin open; agy/dsh not wrapped.

Harness/CLI sign-in + settings fixes:
- Browser sign-in OAuth code paste: full selectable URL + Copy/Open, always-visible code/callback paste input, submit writes code to running CLI stdin (keep-stdin-open native stream). Cancel kills child.
- CLI installer download progress: best-effort %/received/total/speed/ETA parsed from stream output (unknown totals not faked).
- Provider key paste/blur auto-detect (AIza/sk-ant-/sk-or-/gsk_/pplx-/hf_/sk-) + auto-validate/fetch models with status; keys never logged.

## [1.7.0] — 2026-12-25

Quantum Lab v1.7.0 ships provider full-control foundations (rebuild includes Android wake-lock hardening: 2h PARTIAL_WAKE_LOCK timeout + isHeld() guard): project-confined file/shell agent tools wired into the provider tool loop (alongside browser tools), with permission presets and dangerous-command/path-confinement safety gates.

- File/shell tools: `list_files`, `read_file`, `write_file`, `edit_file`, `delete_file`, `mkdir`, `shell_exec`, `install_package` (workspace-confined).
- Safety: dangerous commands always blocked (even Allow all), deny rules enforced, path traversal/absolute/symlink-escape protections, output cap/timeout.
- Not verified on device: real PRoot execution/cancel, real symlink escape on device fs, real end-to-end provider tool loop.
- CLI bridges (agy/OpenCode/Claude/Codex) are not shipped as new adapters in v1.7.0; pending v1.7.1.

## [1.6.3] — 2026-12-25

### Added
- 5 circular agent SVG icons (`Antigravity`, `Claude`, `OpenCode`, `Codex`, `DeepSeek`) with soft pastel/gradient backgrounds, synced status dots (green/purple/grey), and green active ring, wired into the chat row, Accounts Sheet cards, Sessions drawer filter tabs, and per-agent Settings rows.
- Clean AntiGem-style chat layout: streamlined top bar (`New Chat` + `projects ▾` pill + `+`), robot mascot empty state (`How can I help you today?`), 5-icon row, 4 control pills, and rounded composer (`Reply to <model>...`, `✦ <model-id> ⌄`, `↑`/`■`).
- Accounts trigger pinned at the bottom of the Sessions/History drawer; bottom-dock Accounts slot removed.
- Mobile keyboard-open handling (`body.keyboard-open`) hiding the bottom dock and terminal toolbar while typing and restoring on blur/close.

### Changed
- Version bumped to 1.6.3 across app, Android, service worker (`ql-shell-v1.6.3` including `agent-icons.js`), docs and tests.

### Not verified
- Real-device keyboard hide/restore and real-device icon rendering on launcher/UI remain untested on physical hardware.

## [1.6.2] — 2026-12-24

### Added
- Unified Accounts Sheet with cards for Antigravity, Claude Code, OpenCode, Codex and DeepSeek: real Ready / Sign in required / Not installed status, real CLI version chips, optional real quota/plan chip, and Sign in / Sign out / Settings actions.
- Bottom-dock stacked avatars, header and Profile triggers; real `cliAccounts` metadata from Android and `agy` CLI mapping.

### Changed
- Version bumped to 1.6.2 across app, Android, service worker, docs and tests; service-worker cache includes `accounts.js`.

### Tests
- Added `tests/accounts-sheet.test.mjs`; full suite 123/123 passing.

## [1.6.1] — 2026-12-24

### Added
- Context Memory Active Summary card, automatic older-turn compression at 85% context usage keeping the last 6 raw messages, per-message usage/token bars, and a live Working status strip with Send→Stop.
- Bundled terminal-server auto-start and updater semver/`pickLatestRelease`/`apk-latest` fixes remain covered in the 1.6.x line.

### Tests
- Expanded chat UI tests; full suite passing at release time.

## [1.6.0] — 2026-12-24

### Added
- AntiGem-style AI Chat UI with New chat / Select project / status top bar, five agent chips with live status dots, and four control pills (Build/Plan, Allow all, Effort, Thinking).
- Multimodal composer (images + text files, vision capability checks, model pill, voice-to-text) and collapsible thinking/tool cards with persisted expand state.
- Bundled `terminal-server.mjs` asset copied to `/root/.quantum-lab/terminal-server.mjs` and auto-started for "This phone".

### Fixed
- `Allow all` only skips safe approvals; dangerous commands and blocked URL schemes are still refused.
- Gemini/OpenAI requests now forward effort and thinking settings; CLI prompts flatten multimodal content.

### Tests
- Added `tests/chat-ui.test.mjs`; updated version and settings assertions; full suite green.


## [1.5.9] — 2026-12-24

### Fixed
- **In-app APK self-update on Android 13+**: register the dynamic `PackageInstaller` result receiver with `Context.RECEIVER_EXPORTED` (API >= 33 guard) and log every install callback status/message.
- **Install dialog handoff**: handle `STATUS_PENDING_USER_ACTION` on the UI thread with `FLAG_ACTIVITY_NEW_TASK`, and emit a clear error when `EXTRA_INTENT` is missing or launch fails.
- **"Files still open"**: close the `PackageInstaller.Session` write stream (`openWrite`/`fsync`) before `session.commit()`; the previous try-with-resources kept the stream open during commit. HTTP streams/connections are closed before `ready_to_install` is emitted.
- **Stale download state**: reset the `DownloadTracker` (aborting in-flight HEAD checks) and clear download-job flags before `ready_to_install`; reset stale state when opening Updates.
- **Install fallback**: added a manual **Install now** button for pending verified APKs and a 20-second installer-callback timeout that surfaces an error plus the **Open release page** fallback.

### Tests
- Added coverage for the exported receiver guard, `STATUS_PENDING_USER_ACTION` handling, write-stream-before-commit ordering, manual install retry, install-timeout fallback, and `DownloadTracker.reset()` aborting in-flight requests.
- Bumped version strings to 1.5.9 across `package.json`, `android/app/build.gradle`, `AppUpdater.java`, `web/app.js`, `web/settings.js`, `web/sw.js`, `web/updater.js`, `web/index.html` and test expectations.

## [1.5.8] — 2026-12-24

### Added
- Universal Download Progress system (DownloadTracker module) shared across all download paths: CLI installers, APK self-update, npm/apt installs, asset downloads
- Download size displayed before any download starts (via HEAD request, shows "Size: calculating…" then known size)
- Live download progress: MB / total, MB/s speed, remaining MB, ETA, progress bar, Cancel button
- Gemini CLI label fix: renamed from 'Gemini CLI' to 'Gemini' to eliminate duplicate "CLI" in harness badge
- Download progress UI in confirm/modal screens for both CLI installer and self-update

### Changed
- Version bump to 1.5.8 across package.json, android/app/build.gradle, web/app.js, web/index.html, web/settings.js
- DownloadTracker state machine: idle → checking_size → ready(sizeKnown) → downloading(bytes,total,speed,eta,percent) → completed | error | cancelled
- Formatters: formatBytes, formatSpeed, formatETA with KB/MB/GB support
- ETA: remainingBytes / smoothedSpeed with rolling speed window (last 3-5s samples)
- Speed: rolling window average or cumulative bytes/elapsed, updated at least every 250-500ms
- Unknown Content-Length handled gracefully: indeterminate bar + MB downloaded + speed + elapsed (no ETA)
- Gemini CLI name fixed from 'Gemini CLI' to 'Gemini' in harnesses.js

### Fixed
- Duplicate label "Gemini CLI CLI" → "Gemini CLI" in harnesses.js badge/name
- Version display updated from v1.5.7 to v1.5.8 in web/index.html

## [1.5.6] — 2026-12-23 (branch; not merged to main until phone-tested)

### Added
- Browser-agent tool calling in AI chat and the agent team: `web/browser-agent.js` exposes `toolDefinitions()` and `executeTool()`; `web/providers.js` preserves structured tool messages, forwards tool schemas for Gemini and OpenAI-compatible providers, parses non-streaming and streaming tool calls, supports Ollama best-effort, and returns `{ text, toolCalls }` from `complete()` / `streamComplete()`. CLI harness providers return empty `toolCalls`.
- `web/chat.js` runs a bounded 6-round agentic loop, renders tool calls/results/approval state, advertises browser tools in the system prompt, preserves the no-provider toast + model-picker flow, and stops both generation and the active browser session on Stop. `web/agents.js` runs the equivalent bounded loop per agent without breaking `file:` fenced-block proposals.
- Screenshot tool results include Gemini `inlineData`, OpenAI `image_url`, and Ollama `images` payload forms when image data is returned; text-only drivers return an explicit `Image unavailable:` result with `imageUnavailable: true`.
- Added `tests/browser-tools.test.mjs` with mocked provider/fake-driver coverage for the loop, approval and denial paths, screenshot payload/fallback, 6-round cap, malformed arguments, empty toolCalls for unsupported providers, streaming fragments, and agents.js file blocks.

### Security / Safety
- Every model browser call uses the existing session approval, per-URL navigate approval, and dangerous-scheme blocks before the driver/WebView loads a URL. Denied approval is returned to the model as `{ error: "denied by user" }`. Stop ends the session and clears the native WebView.

### Mobile shell layout fix
- Pinned top header and bottom tab bar in a fixed `100dvh` flex shell with `main#main` as the only scroll container; `setView()` resets main scroll. Removed the AI-chat shell overrides that hid the tab bar and changed padding/height; AI Chat ↔ Team Chat ↔ Terminal switches keep the bottom bar mounted with stable terminal toolbar/chip heights and an in-flow chat composer dock.
- Added `visualViewport`-driven `--keyboard-inset` handling in `web/app.js` and pinned-chat anchoring in `web/chat.js` so the bottom bar stays above the keyboard without resizing the outer shell or double-jumping.
- Added static shell/keyboard assertions in `tests/mobile-optimization.test.mjs`; headless Chromium confirmed stable top/bottom coordinates across portrait (390×844) and landscape (844×390) tab switches and chat-only scrolling.

### Not verified
- Real Android device keyboard open/close behavior (`adjustResize`/IME animation, `visualViewport` timing) is not testable in CI and has not been phone-tested; headless Chromium only verifies geometry and simulated insets.
- Real Android device end-to-end LLM browser turns (native AlertDialogs, WebView loadUrl, Stop clear, live screenshot image round-trip) and live provider tool-calling behavior (including Ollama best-effort) remain unverified. CI runs mocked JS/static tests and Android Java compilation only.

### Fixed
- Updated Gemini model catalogs, OpenAI-compatible Gemini, Gemini CLI, routing defaults, and `opencode.json` to current IDs (`gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`) and removed deprecated 2.x IDs.

## [1.5.5] — 2026-12-23 (branch; not tagged or released yet)

### Added
- Mobile optimization: Android `MobileOptimizationService` foreground notification + `PARTIAL_WAKE_LOCK`, wired into `LinuxManager` streaming/argv runs and `CliBridge.java` long-lived sessions (starts when a session spawns, stops when the last session stops/exits). `stopWork()` sends `ACTION_STOP` via `startService()` so Android O+ does not require `startForeground()` for stop-only commands. `NotificationChannel` creation in `MainActivity.notifyAgentWorking` is guarded by `Build.VERSION.SDK_INT >= Build.VERSION_CODES.O`.
- Local OpenAI-compatible proxy wiring: `server/proxy.mjs` is wired through `web/proxy.js`, Settings → Local Proxy (status, port, token, copy/rotate/start/stop), a running banner with Stop button, `PDLVault` token generation (`proxy.token`), native `AlertDialog` approval before start, and PRoot Node launch from `LinuxManager` using `PROXY_TOKEN`/`PROXY_PORT`/`PROXY_BASE_URL` env vars on loopback `127.0.0.1`.
- Provider failover tests fixed (`tests/provider-failover.test.mjs`) and included in `npm test` alongside `tests/proxy-wiring.test.mjs` and `tests/mobile-optimization.test.mjs`; `opencode.json` import/export documented.

### Not verified
- Real-device foreground service/wake-lock/notification/keyboard reflow behavior, CliBridge wake-service lifecycle, proxy start/stop/native approval/banner under the bundled PRoot Node runtime, real Claude/Codex/OpenCode/Gemini CLI harness execution, browser-agent WebView runtime, and in-app self-update installation. CI compiles Java sources and runs JS/static wiring tests only.

## [1.5.4] — 2026-12-23

### Added
- Added the in-app APK self-update state machine in `web/updater.js`: release discovery from GitHub releases, semver comparison, SHA256SUMS.txt parsing, SHA-256 checksum verification, signing-certificate comparison, and browser fallback when the Android updater bridge is unavailable.
- Wired `web/updater.js` into `web/index.html` and the service worker cache (`ql-shell-v1.5.4`). The Settings → About Updates panel now checks GitHub releases and exposes install, permission, restart, and release-page actions based on updater state.
- Added `AppUpdater.java` and `MainActivity.NativeBridge` methods `updaterCheck`, `updaterDownload`, and `updaterVerifyAndInstall`, delegating to the new two-stage Android updater flow. Stage 1 downloads and verifies the APK against SHA256SUMS.txt, package ID, and the installed signing certificate; stage 2 installs in place via `PackageInstaller.Session` (`MODE_FULL_INSTALL`) on Android 10+ and via a `FileProvider` `ACTION_VIEW` fallback on Android 8/9 and older.
- Added the Android `REQUEST_INSTALL_PACKAGES` permission and dynamic package-installer result receiver handling.
- `AppUpdater` key-mismatch messaging is actionable: it states that the signing key differs, that uninstall is required, and to back up/export data first, then install the release APK manually.
- `android.yml` now emits `SHA256SUMS.txt` for the built APKs and uploads it to the `apk-latest` release; it also pins the update-channel signing certificate (SHA-256 `109bba41d52e05decd46177eb5818b4a6f0c5674b9819ec92502dc74fbb7831e`) so a rotated key fails CI. An in-place update remains unverified on a real device.
- Added `tests/updater.test.mjs` (SHA256SUMS parsing, checksum verification, same-key vs key mismatch with actionable message, release picking, state machine transitions, browser fallback, native download → ready_to_install → verify/install handoff, and static wiring checks). Included in `npm test`.
- Confirmed the update channel is pinned to the same V2 signer SHA-256 certificate `109bba41d52e05decd46177eb5818b4a6f0c5674b9819ec92502dc74fbb7831e`; v1.5.2, v1.5.3, and v1.5.4 were verified to match.

### Not verified
- Real-device in-app self-update installation (requires a phone with Android 10+ and the install-unknown-apps setting). CI compiles the Android app and runs static JS/Java wiring checks only.

## [1.5.3] — 2026-12-23

### Added
- Added `server/cli-bridge.mjs`: a persistent CLI bridge module with `shell:false`, stdio pipes, line-delimited JSON framing, request/response ids, `AbortController` timeouts, malformed-line error events, crash reporting/respawn, clean shutdown, and secret-stripped child environments. The wired Android path keeps a persistent child for Claude; Codex/OpenCode/Gemini run per-prompt and long-lived sessions for them are planned.
- Reworked `server/cli-adapter.mjs` into a pure protocol adapter: safe argv builders for Claude (`--print --input-format=stream-json --output-format=stream-json --verbose`, verified against CLI `--help`), Codex (`exec --json`, verified per-prompt), OpenCode (`run --format json`, verified per-prompt), and Gemini (`-p`, unverified); `agy`/`dsh` are not wrapped. Added Claude stream-json normalization and tool-approval decision handling.
- Wired `web/cli-bridge.js` into `web/index.html`, `web/sw.js`, and `web/terminal.js` (`ql:cli-event` forwarding). `web/providers.js` now tries the bridge and falls back to the existing shell-free argv harness path when unavailable.
- Added `CliBridge.java` and `MainActivity.NativeBridge` methods `linuxDiscoverCli`, `linuxConfirmAndStartCli`, `linuxSendCliLine`, and `linuxStopCli` running the persistent Claude child inside Ubuntu/PRoot with a native first-use approval dialog showing binary path and version; Codex/OpenCode/Gemini use per-prompt execution.
- Added fake-CLI protocol tests (`tests/cli-bridge.test.mjs`) covering round-trip streaming, tool approval/denial, malformed lines, timeout, crash/respawn, env secret stripping, and shutdown, plus adapter/wiring tests (`tests/cli-bridge-wiring.test.mjs`). Included both in `npm test`.

### Not verified
- Real Claude/Codex/OpenCode/Gemini CLI process behavior and the native Android PRoot `CliBridge` runtime (dialogs, process IO, WebView event delivery) remain unverified. Gemini flags were not checked with `--help` because the binary was unavailable.

## [1.5.2] — 2026-12-23

### Added
- Wired agent-driven browser control into the app:
  - `web/index.html` now loads `web/browser-agent.js`; `web/sw.js` caches it.
  - `MainActivity.NativeBridge.browserAgentCommand` delegates to `BrowserController`, instantiated with the Activity context in `MainActivity.onCreate`.
  - `BrowserController` shows native session and per-URL approval dialogs, displays the target URL, rejects `file://`, `javascript:`, `data:`, `vbscript:`, and other non-http(s) schemes before `WebView.loadUrl`, and provides a visible Stop banner that clears the WebView to `about:blank` and tears it down.
- Added a third wiring test in `tests/browser-agent.test.mjs` and included the test file in the default `npm test` script.

### Not verified
- Runtime browser control on a real Android WebView (device-level dialogs, page automation, and Stop UI behavior) remains unverified; CI runs JS unit tests and static Java/HTML wiring checks only.

## [1.5.1] — 2026-12-23

### Security
- Fixed shell-string interpolation in `web/harnesses.js` CLI harness flows. Prompts, models, sign-in steps, sign-out paths, and GitHub CLI login arguments now use explicit argv arrays instead of shell command strings.
- Added a native argv execution bridge (`web/terminal.js`, `MainActivity.java`, `LinuxManager.java`) that runs commands directly with `ProcessBuilder` and no shell, validates argv/env inputs, and rejects NUL bytes and disallowed control characters.
- Prompt and model validation rejects NUL bytes, control characters, embedded quotes in strict arguments, and Windows `%VAR%` expansion patterns. Prompt text is passed as a literal argument.
- Added `tests/security-exec.test.mjs` to the default `npm test` script.

## [1.4.1] — prior release
- Added update notifications for old installed app versions.
- Real signed Android APK builds, installable PWA, on-device Linux terminal, four-agent AI team, mobile IDE, GitHub Studio, and APK builder.
