# Changelog

## [1.8.2] — 2026-12-27

### Fixed
- **CLI Install / Update is real** (`web/harnesses.js`, `web/terminal.js`): install/update runs inside PRoot, upgrades the bundled Node.js to v22.24.0 when older than 20 (modern npm CLIs such as Gemini/Codex/Claude need it), and verifies the installed binary with `--version` before reporting success. The update sheet shows the verified before → after versions; failures show an error + Retry and never open a fake success flow. Native status refresh now runs before stale `runtime.native.installed` guards in `web/terminal.js` so the env never looks unavailable after boot.
- **No fake "Ready" states** (`web/harnesses.js`, `LinuxManager.java`): Ready requires a verified token/install. Auth readiness validates Gemini `oauth_creds.json` token fields, Claude `claudeAiOauth.accessToken`, Codex `auth.json` tokens/API key, and Antigravity's new `/root/.gemini/antigravity-cli/antigravity-oauth-token` (plus legacy token paths). Installed-only/exit-0/`connected` flags can no longer mark an auth CLI as ready.
- **Browser sign-in without API-key prompts**: removed the Quick AI Studio Key button from the CLI auth sheet. Gemini opens its OAuth URL with `oauth-personal` settings (merged, not overwriting existing settings), Codex uses device auth (`codex login --device-auth`) with copy-code browser approval, Claude opens browser login, and Antigravity runs `agy login --no-browser`; pasted authorization codes / callback URLs are written to the live process stdin without closing it (`writeStdin`/`keepStdinOpen`). Auth URL/code parsing never runs during install logs.
- **OpenCode no-login free path**: OpenCode needs no account; it is marked Ready after install verification and uses `opencode/deepseek-v4.1-flash-free` (`DeepSeek V4.1 Flash (free)`).
- **Sign out / uninstall** remove real credential files (including Agy's new token path) and uninstall the package/binary, verifying the CLI no longer responds.

### Added
- **Live CLI chat processing** (`web/harnesses.js`, `web/providers.js`, `web/chat.js`): `runPrompt` now requests structured streaming (`gemini --output-format stream-json`, `claude --output-format stream-json --verbose --include-partial-messages`, `codex exec --json`, `opencode run --format json --thinking`, `agy --output-format stream-json`), parses events defensively per CLI, streams text + reasoning deltas live, and emits session/model and tool progress events (tool name, summarized args/output, running/done/error). Auth failures and spawn errors throw explicit setup/auth errors instead of returning fake text.
- **Visible progress in chat**: the working strip counts CLI tools/running and shows the current CLI step/tool; the process timeline opens live while streaming and updates tool rows in place, keeping tool counts and statuses after completion. Provider streaming uses the harness progress path and keeps buffered/discard failover semantics for HTTP providers.
- **Tests**: added `tests/cli-live-progress.test.mjs` (live parsers for all 5 CLIs, tool/session progress, auth/spawn failure handling, live provider progress, static wiring) and a CLI-progress chat UI test; `npm test` passes all suites.

### Not phone-tested
- Full successful OAuth token exchange for Gemini/Claude/Codex/Antigravity (no real credentials in CI; URL, prompt, feedback and failure paths were verified locally in PRoot). Agy/Codex success JSON variants are parsed defensively.
- Real-device APK install/update, paste-clipboard, WebView IME, and live CLI chat rendering on a physical phone; CI verifies JS static/VM tests and the Gradle Android build only.

## [1.8.1] — 2026-12-27

### Fixed
- **Universal transparent app icon (pyramid only)** — regenerated all launcher/PWA/source icons from the glass pyramid SVG without background/glow/shadow layers: Android `mipmap-*` `ic_launcher.png`, `ic_launcher_round.png`, `ic_launcher_foreground.png`, `web/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png` (previously opaque magenta), and `assets/*.png` are now clean transparent RGBA with no black/white/magenta backdrop and no hidden color fringes in transparent pixels.
- **In-app logo backgrounds removed** — `web/styles.css` `.brand-mark`, `.ql-empty-icon`, settings hero/about image wrappers now use transparent backgrounds/no border/no shadow so the pyramid floats cleanly in dark and light themes.
- Adaptive icon background stays `#00000000`; `assets/quantum-lab-glass-pyramid.svg` no longer contains the magenta background rect, ambient glow ellipses or drop shadow.

### Tests
- `npm test` (166 tests) remains green; version bumped across package/gradle/web/tests.

### Not verified
- Launcher icon cache refresh on physical OEM launchers (may need reinstall/clear launcher cache).

## [1.8.0] — 2026-12-26

### Added
- **Media Studio (image + video generation)** — new `web/media.js` and Tools → Media Studio in `web/ui-studios.js` with Image/Video tabs, prompt/width/height/seed controls, duration/aspect controls, preview, download, and recent history (last 8 entries, capped inline storage).
  - **Image**: Pollinations free keyless endpoint (`image.pollinations.ai`), Gemini image models (`gemini-3.1-flash-image-preview`, `gemini-3-pro-image-preview`) via saved Gemini key, Pollinations Flux via Pollinations key.
  - **Video**: Pollinations models (Veo 3.1 Fast, Seedance 2.0 Fast, Wan 3.0) via Pollinations key with async job polling, and Veo 3.1 Fast via saved Gemini key. Video requires a key/balance (honest note shown in UI).
- **Provider catalog expanded to 20 providers + 5 harnesses** — added **OmniRoute** (free self-hosted local router, optional custom URL) and **Pollinations AI** (OpenAI-compatible text + media, `gen.pollinations.ai/v1`) to `web/providers.js`; `sk_…` key prefix auto-detects as Pollinations. CLI harnesses remain Gemini CLI, Codex, Claude Code, OpenCode CLI, Antigravity CLI.
- **UI wiring** — Media Studio tool tile + `i-image`/`i-video` icons in `web/index.html`, `web/app.js`; scripts and service-worker asset list include `media.js`; Settings What's New entry for 1.8.0.
- **Tests** — added `tests/media.test.mjs` (11 tests) covering catalogs, URL builders, Pollinations free/Gemini/Pollinations-key images, Pollinations async video job + failure path, Gemini Veo operation polling/download, errors, and history cap/clear. All test files updated for v1.8.0.

### Not verified
- Real-device WebView live image/video generation, real Pollinations/Gemini media quotas/billing, and Android WebView video playback codecs.

## [1.7.7] — 2026-12-26

- Process Expo (AntiGem-style): live collapsible process timeline in assistant messages (Preparing context → Waiting for first token → Thinking/Writing/Tool → Done/Error) with ticking elapsed time, so long waits no longer feel blank.
- App icon: removed pink background (transparent), kept pyramid front.

## [1.7.5] — 2026-12-26

- Memory across chats: global + per-project scoped memories (pinned, auto-capture summaries, manual Remember) injected into system prompts; Settings Memory manager supports scope, pin/unpin, and clear global/all.
- Real update UX: Settings → About shows current vs latest version, status badge, latest release changelog, and one-tap install/open release; silent boot check shows an "Update available" toast when a newer release exists.
- Agent power-ups (safety-gated): new `git` tool (safe action builder routed through shell permission/dangerous-command gate), `web_fetch` (read-only http(s), blocks localhost/private IP ranges), and `plan_todo` (local per-project task/plan list, allowed in plan mode).
- Local automations/reminders: local schedule store + 30s in-app scheduler (once/interval), Settings UI to add/toggle/run/delete; triggers while app is open (and on next check after reopen). No server, no paid service.
- Polish: KNOWN_LIMITATIONS and Settings "What's New" updated for v1.7.0–v1.7.5.

## [1.7.4] — 2026-12-26

### Added
- **Live streaming thinking/reasoning display** (`web/chat.js`, `web/styles.css`): reasoning text streams live line-by-line while the model thinks (auto-expanded, ~80-120ms paint throttle). Live header shows `Thinking… · elapsed · chars`; thinking box is scrollable (max ~38vh) with bottom fade and auto-scroll only when near bottom. Long reasoning is capped (last ~16KB kept, older truncated with a note).
- **Multiple reasoning segments per turn** (`web/chat.js`): each contiguous reasoning run renders as its own collapsible block (`.ai-reason.ai-think`) with a preview snippet. A tool-call boundary or answer text closes the current segment and starts a new one on the next reasoning delta. Segments persist per message (`reasoningSegments`) across reload and render collapsed after reload.
- **Auto-collapse + summary** (`web/chat.js`): when answer text starts or a reasoning segment ends, the segment auto-collapses (unless user manually toggled or `keepThinkingExpanded` pref is on). Summary: `Thought for Xs · Y chars · tap to view`; tap expands.
- **Working strip thinking preview** (`web/chat.js`): when no tool is currently running, the working strip shows the latest thinking line (truncated).
- **Browser tool action audit** (`web/browser-agent.js`): every browser tool call (`navigate`, `screenshot`, `click`, `type`, `readText`, `waitFor`, `back`, `close`) records an audit entry via `PDLVault.logAudit` (event `browser.<tool>`, status `done`/`blocked`/`denied`/`error`, plus url/selector/text details); session start/stop record `browser.session`; invalid/unknown tool calls are audited as blocked.

### Fixed
- **CLI permission bridge auto-deny with Allow all ON** (`web/cli-bridge.js`, `web/chat.js`): bridge now actively responds for tool approval requests. With Allow all ON, safe tool calls are auto-accepted (no prompt). Dangerous commands/paths (`rm -rf /`, external/out-of-workspace paths, dangerous URL schemes) are always auto-denied with a clear `Blocked: ...` reason/notice (no "user rejected" prompt path). Allow-all detection reads chat/settings prefs. Exports `PDLChat.getAllowAll()/getPrefs()` for reliable bridge checks.

### Tests
- `tests/cli-bridge-permission.test.mjs` (6 cases: allow-all auto-accept/deny, dangerous command, external_directory, prompt-required when allow-all off)
- `tests/browser-agent-audit.test.mjs` (5 cases: session/tool audit entries, blocked URL scheme, unknown tool, invalid args, user-denied navigation)
- `tests/chat-thinking.test.mjs` (reasoning segment rendering, persistence, truncation, Thinking OFF)

### Behavior / honesty
- Thinking pill semantics unchanged (ON = request + show; OFF = neither). Thinking OFF hides reasoning blocks and does not request.
- Non-reasoning models: no fake reasoning block is shown (nothing rendered when no reasoning segments arrive).
- Provider/CLI capture uses existing streamed reasoning deltas (`meta.reasoning` / provider reasoning fields) already wired; no speculative CLI reasoning parsing added.

### Not verified
- Real device live streaming feel/smoothness, long-reasoning performance on low-end devices.
- Real CLI reasoning streams where available (Claude stream-json thinking events / Codex/OpenCode reasoning) on device; no speculative CLI parsing added.
- Real Android device permission-bridge behavior with live opencode/claude/codex permission streams (unit-tested with fake requests).

## [1.7.3] — 2026-12-26

### Fixed
- **CLI status/labels** (`web/settings.js`): engine CLI card shows real installed/ready status (from harness/env state) instead of hardcoded "Not bundled/Unavailable"; removes duplicate "CLI CLI" label (e.g. "Antigravity CLI"). agy-cli section wired to `agy-cli` harness state.
- **Sign-in paste-mode auto-detect** (`web/harnesses.js`): parses OAuth redirect_uri/text; remote callback (e.g. `antigravity.google/oauth-callback`, `platform.claude.com/oauth/code/callback`) or "Paste the authorization code" switches to paste mode (code input auto-shown, "Paste the authorization code from Chrome"); localhost/127.0.0.1 callback stays browser-first. Submit writes code+newline to CLI stdin.

### Added
- **On-demand CLI install/update/uninstall manager** (`web/harnesses.js`, Agent CLIs sheet): Update/Uninstall actions; install/update runs in PRoot with streamed log + best-effort progress parsing; uninstall removes npm/global binary. No binaries bundled in APK.
  - Verified package names/versions (npm view, this environment): `@openai/codex@0.180.0`, `@anthropic-ai/claude-code@2.1.358`, `@google/gemini-cli@0.74.1`, `opencode-ai@1.19.6`.
  - agy install uses existing official installer URL download then `bash install.sh` (no curl|sh).

### Not verified
- Real device install/update of each CLI inside PRoot; real paste submit on device; real localhost callback completion on device.

## [1.7.2] — 2026-12-26

### Changed (browser-first CLI sign-in)
- **Browser-first Google/CLI sign-in (default)** (`web/harnesses.js`): opens OAuth URL in system browser (Chrome) and auto-polls CLI auth state (`getEnvStatus()` / auth-file flags) every 1.5s; when auth becomes ready, modal auto-closes and status flips to Ready (no manual paste/check). Code paste is kept as an optional fallback toggle ("Use a code instead (fallback)") for flows that require it.
- **agy**: uses default `agy login` (localhost callback redirect_uri `http://localhost:<port>/auth/callback`, verified from `agy login` output; agy 1.6.4) instead of paste-first. `agy login --no-browser` (verified) is remote-callback + paste fallback.
- **codex**: prefers `codex login` (localhost callback server on `http://localhost:1455`, redirect `http://127.0.0.1:1455/auth/callback`, verified from real output; codex-cli 0.170.0) before `codex login --device-auth`.
- **claude**: `claude auth login` (verified) prints remote callback URL (`https://platform.claude.com/oauth/code/callback`, `code=true`) and waits for pasted code ("Paste code here if prompted >") — no localhost callback observed; browser-first open + auto-poll still used, paste remains fallback.
- **opencode**: `opencode auth login` is interactive/TUI picker in non-interactive mode (verified: "Pass an integration ID..." failure) — no browser URL parse flow; existing behavior retained.

### Step 0 findings (real, this environment)
- `agy login --help` (1.6.4): `--no-browser` (print URL + paste code), `--status`.
- `codex login --help` (0.170.0): `--device-auth`, `--with-api-key`, `--with-access-token`.
- `claude auth login --help` (2.1.329): `--claudeai` (default), `--console`, `--sso`, `--email`.
- `opencode login --help` (2.6.7): auth login alias; interactive.
- Auth file checks (LinuxManager.java): gemini `.gemini/oauth_creds.json`, codex `.codex/auth.json`, claude `.claude/.credentials.json`/`.claude.json`, agy `.antigravity/oauth_creds.json|auth.json|.config/agy/auth.json|.agy/auth.json`, opencode `.local/share/opencode/auth.json`.
- Localhost reachability: node http server on 127.0.0.1 fetch returned 200 OK in this environment; PRoot shares Android network namespace (expected same loopback) — Android Chrome -> localhost callback not device-verified here.

## [1.7.1] — 2026-12-25

### Fixed
- **Codex CLI bridge invocation** (`server/cli-adapter.mjs`, `server/cli-bridge.mjs`): pass prompt as positional arg to `codex exec` (not `-` stdin) and always close piped stdin so Codex does not stall with "Reading additional input from stdin. Close stdin to start the turn." Pass `--skip-git-repo-check` (verified: "Allow running Codex outside a Git repository") and `-C <workspace>` (verified: "Tell the agent to use the specified directory as its working root") so Codex runs in the active workspace instead of failing with "Not inside a trusted directory...". Flags verified against `codex exec --help` (codex-cli 0.170.0). Other adapters checked: opencode/gemini already pass arg prompts and bridge closes stdin; claude long-lived stream-json keeps stdin open by design; agy/dsh intentionally not wrapped.
- **CLI harness browser sign-in OAuth code paste** (`web/harnesses.js`, `web/terminal.js`, `android/.../MainActivity.java`, `android/.../linux/LinuxManager.java`): auth modal shows full selectable OAuth URL + Copy/Open, always-visible paste field for authorization code/callback URL, and submits code to the running CLI stdin (interactive keep-stdin-open stream write/close). Prevents premature dead-end when CLI prints "no graphical browser"/URL; cancel kills child.
- **CLI installer download progress** (`web/harnesses.js`): curl installer download uses progress output and stream parser shows best-effort % / received-total / speed / ETA in auth sheet; unknown totals not faked.
- **Provider key auto-detect/validate** (`web/providers.js`, `web/ui-studios.js`): on key paste/blur (debounced) detects provider prefix (AIza/sk-ant-/sk-or-/gsk_/pplx-/hf_/sk-), auto-validates and fetches models, shows status; keys stored via existing vault, never logged.

### Tests
- `tests/cli-bridge.test.mjs`: codex per-prompt spawn test (stdin closed, cwd passed, args include `exec --json --skip-git-repo-check -C <cwd> -m <model> <prompt>`) + buildSpawnSpec codex arg/flag test.
- `tests/provider-key-detect.test.mjs`: key-prefix provider detection.
- `tests/agent-setup.test.mjs`: updated for interactive auth markers and curl progress flag.

## [1.7.0] — 2026-12-25

### Added (provider full-control)
- **Agent tools wired to provider tool loop**: `web/agent-tools.js` (tracked) exposes project-confined tools (`list_files`, `read_file`, `write_file`, `edit_file`, `delete_file`, `mkdir`, `shell_exec`, `install_package`) and is merged with browser tools in `web/chat.js`; provider requests send merged tool schemas (Gemini + OpenAI-compatible tool calling paths in `web/providers.js`).
- **Permission presets & gating**: `smart`, `always_ask`, `auto_safe`, `plan_only` presets with legacy policy mapping, Allow-all chat pref sync, and preset-aware command gating (`web/settings.js`, `web/vault.js` path hardening + file write/delete audit).

### Safety
- Android wake-lock hardening (v1.7.0 rebuild): `MobileOptimizationService` uses 2h PARTIAL_WAKE_LOCK timeout + `isHeld()`-guarded release; release paths (ACTION_STOP/onDestroy/onTaskRemoved) retained.
- Workspace path confinement rejects traversal/absolute/drive/UNC/control-char escapes; root delete refused.
- Dangerous shell commands blocked even with Allow all / auto_safe; deny rules apply; shell execution uses timeout/output-cap and cancel when runner supports it.
- Tool results reported back to the model; bounded tool loop retained.

### Tests
- Added `tests/agent-tools.test.mjs` (path confinement, dangerous-shell block, approval/deny path, confined write/read/delete, root-delete refusal).
- Version expectation tests updated to 1.7.0; full `npm test` green.

### Not verified / pending (v1.7.1)
- Real PRoot shell tool execution/cancel on device.
- Real symlink-escape behavior on device filesystem.
- Real provider tool-loop end-to-end with Gemini/OpenAI-compatible models on device.
- CLI bridges/adapters (agy ACP, OpenCode serve/run mode wiring, Claude permission-mode tightening, Codex app-server/exec adapter) — pending v1.7.1. Existing CLI bridge/harness code remains as-is.

## [1.6.3] — 2026-12-25

### Added
- **Circular agent SVG icons** (`web/agent-icons.js`): original geometric SVG glyphs inside soft pastel/gradient circular backgrounds (`Antigravity` rainbow A, `Claude` orange starburst, `OpenCode` black square, `Codex` purple cloud/code, `DeepSeek` blue whale) with synced status dots (green ready, purple auth-needed, grey missing) and green active selection ring.
- **Wired icons & switching**: wired the 5 circular icons into the AI Chat agent row, Accounts Sheet cards, Sessions drawer filter tabs (`#drawerAgentFilter`), and per-agent Settings rows (`web/settings.js`). Clicking an icon switches the active model via `PDLProviders.saveChatModel` (or routes to sign-in/install), updates the composer placeholder (`Reply to <model>...`), and updates the composer model pill (`✦ <model-id> ⌄`).
- **Drawer-bottom Accounts trigger**: moved the stacked-avatars Accounts Sheet trigger out of the bottom dock (`nav.tabbar`) and pinned it at the bottom of the Sessions/History drawer (`#drawerAccountsBtn`, independent of drawer chat history scroll), keeping the header and Profile triggers intact.
- **Mobile keyboard dock hide**: `web/app.js` and `web/styles.css` toggle `body.keyboard-open` on `visualViewport` shrink and text-input `focusin`/`focusout` fallback to hide `.tabbar` and `.term-chips` while typing and restore them on blur/close.

### Changed
- **Clean AntiGem-style Chat layout**: streamlined the chat top bar (`hamburger | "New Chat" | project pill | Accounts | "+"`), empty state (robot mascot + `"How can I help you today?"` + `"Ask a question, brainstorm ideas, or start coding"`), 5-icon agent row, 4 control pills (`Build`, `Allow all` orange warning style, `Effort · Default`, `Thinking` green active), and rounded composer (`↑` send / `■` stop), hiding redundant chat top/model bars.
- Version bumped to `1.6.3` across `package.json`, `android/app/build.gradle`, `AppUpdater.java`, `web/app.js`, `web/settings.js`, `web/sw.js`, `web/updater.js`, `web/index.html` and tests; service-worker cache is `ql-shell-v1.6.3` and includes `agent-icons.js`.

### Not verified
- Real Android device keyboard hide/restore behavior (`adjustResize` / third-party IME timing) and real-device visual icon rendering on the launcher/UI are not tested in CI.

## [1.6.2] — 2026-12-24

### Added
- **Unified Accounts Sheet** (`web/accounts.js`): AntiGem-style bottom sheet with per-agent cards for Antigravity, Claude Code, OpenCode, Codex and DeepSeek; real status dots/pills (`Ready`, `Sign in required`, `Not installed`), real discovered CLI version chips, an optional real plan/quota chip only when present, and Sign in / Sign out / Settings actions.
- **Account triggers**: stacked account avatars in the bottom dock, plus header and Profile entry points; all open the same unified sheet and refresh CLI discovery without blocking.
- **Real account metadata**: `LinuxManager.collectCliAccounts()` reads existing CLI auth files (Claude, Antigravity, Codex, OpenCode, Gemini) into `cliAccounts`; `agy-cli` is mapped in `CliBridge.java` and `web/cli-bridge.js`.

### Changed
- Version bumped to `1.6.2` across `package.json`, `android/app/build.gradle`, `AppUpdater.java`, `web/app.js`, `web/settings.js`, `web/sw.js`, `web/updater.js`, `web/index.html` and tests; the service-worker cache is `ql-shell-v1.6.2` and includes `accounts.js`.
- `tests/accounts-sheet.test.mjs` normalizes VM-realm values to plain JSON before strict `deepEqual` (assertions unchanged in meaning).

### Included / verified from the 1.6.x line
- Updater fixes remain in place: semver extraction, `pickLatestRelease` selecting the highest version, and `apk-latest` release-name parsing.
- Bundled `terminal-server.mjs` copy + auto-start for "This phone" remains in place and is covered by tests.

### Tests
- Added `tests/accounts-sheet.test.mjs`; full suite 123/123 passing and `node --check web/*.js` clean.

## [1.6.1] — 2026-12-24

### Added
- **Context Memory card**: collapsible "Context Memory · Active Summary" card in chat, shown only when older turns have been compressed; the summary is stored per session in `session.contextMemory`.
- **Automatic context compression**: when estimated context usage reaches 85%, older turns are locally summarized and sent as a Context Memory block, while the last 6 raw messages remain uncompressed. Original messages stay stored on-device.
- **Usage/token bar**: per-message bar shows input/output tokens, estimated context tokens/percentage, generation time and model; the header pill shows context percentage and token count.
- **Working status strip**: live `Working Xs · N tool calls · M thoughts · K running` line plus last-action preview; the composer Send button switches to Stop while generating.

### Included / verified from the 1.6.x line
- Bundled `terminal-server.mjs` auto-start for "This phone" and updater fixes (semver extraction, `pickLatestRelease` highest-version selection, `apk-latest` parsing) are present in this release line and covered by passing tests.

### Tests
- Added chat UI coverage for compression threshold/recent-turn retention, Context Memory rendering, usage bars, working strip and Stop control.

## [1.6.0] — 2026-12-24

### Added
- **AntiGem-style AI Chat UI**: New chat top bar (New chat, Select project, live status), five agent/provider chips (`Antigravity`, `Claude`, `OpenCode`, `Codex`, `DeepSeek`) with real discovery/auth status dots (green ready, purple auth/limited, grey missing) and active model persistence on click.
- **Four control pills**: `Build`/`Plan` toggle, `Allow all` warning-style toggle (safe actions only; dangerous commands and blocked URL schemes always refused), `Effort · Default` selector persisted and passed to supporting providers (`reasoning_effort` for OpenAI-compatible, `thinkingConfig` for Gemini), and `Thinking` toggle for reasoning capture/display.
- **Multimodal composer**: attach images and text files (`+` button, preview chips, remove), vision capability detection (image parts for vision providers; graceful warning/omission for non-vision models), model pill, and voice-to-text via Web Speech API with graceful unsupported fallback.
- **Collapsible thinking and tool/command cards**: compact `<details>` cards with spinner/check/error state, label and summary, expandable command/args/full output/error, persisted expand state, multiple cards per turn, and no raw tool/command output dumps. `/run` command output now renders as a compact terminal card.
- **Bundled terminal-server auto-start**: Gradle bundles `server/terminal-server.mjs`; when "This phone" (`servers.mode === 'local'`) is selected, the Android bridge copies it to `/root/.quantum-lab/terminal-server.mjs`, auto-starts it, surfaces clear setup errors, and forwards `terminal-bridge-status` events to the UI.

### Changed
- `web/browser-agent.js`: `allowAll` skips approvals only for safe `http(s)`/`about` navigation; blocked schemes (`file:`, `javascript:`, `vbscript:`, `data:`) always fail with `Blocked URL scheme`.
- `web/settings.js`: fixed `gateCommand` ordering (dangerous-command detector + deny rules first, then allow rules, `allowAll` safe-only, then policy/autoRun/confirm); separated chat `allowAll` from legacy `permissions.autoRun`.
- `web/providers.js` / `web/harnesses.js` / `LinuxManager.java`: threaded effort/reasoning/thinking through streaming and fallback paths, flattened multimodal history for CLI prompts, and added `agyAuthed` discovery for Antigravity.
- Version bumped to `1.6.0` across `package.json`, `android/app/build.gradle`, `web/app.js`, `web/settings.js`, `web/sw.js`, `web/updater.js`, `web/index.html` and tests.

### Tests
- Added `tests/chat-ui.test.mjs` and updated `tests/settings.test.mjs`, `tests/mobile-optimization.test.mjs`, `tests/native-bundle.test.mjs`, `tests/updater.test.mjs` for the 1.6.0 controls, Allow-all safety, collapsible cards, thinking/effort propagation, multimodal vision handling and terminal-server asset/bridge auto-start.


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

## [1.5.7] — 2026-12-23

### Added
- Persistent memory (`web/memory.js`): a local memory store injected into every chat and agent system prompt. Chat turns are auto-captured as compact summaries (deduped, capped at 120 entries), AI replies get a **Remember** button, and Settings → Memory can add, delete, pin, clear and toggle auto-capture.
- Provider account options (`web/providers.js`, `web/chat.js`, `web/settings.js`): `isEnabled` / `setEnabled` / `signOutProvider` plus On/Off, Log out, Switch account and Sign in controls in the model picker and in a new Settings → Models & Accounts section. Disabled providers are skipped for chat and agent routing.
- Team Leader (Turbo) mode (`web/agents.js`): the leader plans the request, divides focused tasks between the specialists, injects each assignment into that agent's turn and posts a final summary. `parseLeaderPlan` is exported and tested.
- `tests/memory.test.mjs` and leader/wiring checks in `tests/agent-setup.test.mjs`, included in `npm test`.

### Fixed
- Chat and provider requests auto-switch to a working model when the selected model id is retired: the live provider model list is fetched, chat-capable models are ranked (free routes first, same family preferred) and up to 3 candidates are retried. Auth, quota and rate-limit errors are never auto-switched. Adds `rankWorkingModels` / `pickWorkingModel` helpers with tests.

### Changed
- Bumped version strings to 1.5.7 across `package.json`, `android/app/build.gradle`, `web/app.js`, `web/settings.js`, `web/sw.js`, `web/index.html`, `web/updater.js`, `MainActivity.java` and `AppUpdater.java`.

## [1.5.8] — 2026-12-24

### Added
- Universal Download Progress system (DownloadTracker module) shared across all download paths: CLI installers, APK self-update, npm/apt installs, asset downloads
- Download size displayed before any download starts (via HEAD request, shows "Size: calculating…" then known size)
- Live download progress: MB / total, MB/s speed, remaining MB, ETA, progress bar, Cancel button
- Gemini CLI label fix: renamed from 'Gemini CLI' to 'Gemini' to eliminate duplicate "CLI" in harness badge
- Download progress UI in confirm/modal screens for both CLI installer and self-update

### Fixed
- Duplicate label "Gemini CLI CLI" → "Gemini CLI" in harnesses.js badge/name
- Version display updated from v1.5.7 to v1.5.8 in web/index.html

## [1.5.6] — 2026-12-23

### Added
- Wired the v1.5.2 browser-agent actions into LLM chat and the four-agent team through provider tool calling (`web/browser-agent.js`, `web/providers.js`, `web/chat.js`, `web/agents.js`, `web/app.js`, `web/styles.css`).
- `web/browser-agent.js`: exported `toolDefinitions()` (provider-agnostic schemas for `navigate`, `screenshot`, `click`, `type`, `readText`, `waitFor`, `back`, `close`) and `executeTool(name, args)`. Tool calls validate arguments, require `startSession()` approval before the first action, preserve per-URL navigate approval and dangerous-scheme blocking, map denials to `{ error: "denied by user" }`, and return serializable results. Screenshot returns Gemini `inlineData` / OpenAI `image_url` / Ollama `images` payloads when image data exists, or a text-only `Image unavailable:` result marked `imageUnavailable: true`.
- `web/providers.js`: `prepare()` now preserves tool-call/tool-result structures; Gemini, OpenAI-compatible (including streaming `tool_calls` argument fragments), and best-effort Ollama adapters forward tool schemas and parse `functionCall` / `tool_calls`; `complete()` and `streamComplete()` accept `tools` and return `{ text, toolCalls: [{ id, name, args }] }`. Harness providers return empty `toolCalls`.
- `web/chat.js`: bounded 6-round agentic tool loop, tool call/result/approval rendering in the transcript, honest browser-tool system prompt, existing no-provider toast/model-picker path retained, and Stop aborts generation plus ends the active browser session. Active browser banner with Stop is provided by the browser agent.
- `web/agents.js`: equivalent bounded 6-round tool loop in `runTurn()` while keeping `file:` fenced-block proposal parsing intact; `web/app.js` renders agent tool events.
- Added `tests/browser-tools.test.mjs` (mock providers/fake drivers only) and included it in `npm test`: navigate tool loop with approval + result feedback + final text, screenshot image and text-only fallback, denied path, 6-round cap, malformed args without crash, provider without tool support returning empty `toolCalls`, Gemini/OpenAI streaming tool parsing, and `agents.js` preserving file blocks.
- Renamed user-facing build/release naming from Pocket Dev Lab / PocketDevLab to Quantum Lab: `quantum-lab-release.apk`, `quantum-lab-debug.apk`, CI artifact `quantum-lab-<run>`, Android project name `QuantumLab`, shell user-agent tag `QuantumLab/1.0.0`, marketplace author, docs links, release notes, and updater defaults. Kept the Android application ID / Java package `com.pocketdevlab.app` unchanged so existing installs can update in place with the same signing key.
- Added implementation/security/testing/release documentation: `TESTING.md`, `SECURITY.md`, `KNOWN_LIMITATIONS.md`, `RELEASE_REPORT.md`, plus README v1.5.6 section and Not verified notes.

### Fixed
- Mobile shell layout: pinned top bar and bottom tab bar with only `main#main` scrolling (`web/styles.css`: `html`/`body`/`.app` fixed `100dvh` flex column, `main` `flex:1; min-height:0; overflow-y:auto`; `web/app.js` `setView()` resets `main` scroll). Removed `body.is-chat-mode` shell overrides that hid the tab bar and changed padding/height; tab switching only toggles `#aiPaneChat`/`#aiPaneAgents`.
- Stabilized AI chat and bottom controls: `.ai-composer-dock` is in-flow rather than fixed, `.ai-chat-scroll` is the chat scroll region, and `.term-top` / `.term-chips` have stable `min-height` so Terminal and Team Chat toolbars no longer shift.
- Added `visualViewport`/`--keyboard-inset` handling in `web/app.js` and `anchorViewport()` in `web/chat.js` so the tab bar stays above the keyboard without resizing the shell or double-jumping, and a pinned chat stays anchored only when the user is at the bottom.
- Added shell-pinning/keyboard assertions to `tests/mobile-optimization.test.mjs`; verified headless Chromium portrait and landscape tab-switch coordinates and main-only scrolling.

### Not verified
- Real Android device IME/keyboard behavior (`adjustResize` vs overlay, `visualViewport` timing/animation, third-party keyboards) for the pinned shell has not been phone-tested; headless Chromium only verifies layout geometry and simulated viewport insets.
- Real-device LLM-driven browser control (native approval dialogs, WebView loadUrl, Stop clearing the real WebView, live screenshot round-trips to providers) and live Ollama tool calling have not been exercised on a phone or real model endpoint. CI compiles Java and runs mocked JS/static tests only.

### Fixed
- Updated the Gemini provider model catalog, OpenAI-compatible Gemini provider and Gemini CLI models to current model IDs: `gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3.5-flash-lite`, and `gemini-3.1-flash-lite`. Removed deprecated/shut-down IDs `gemini-2.5-flash`, `gemini-2.5-flash-lite`, `gemini-2.0-flash`, and `gemini-2.5-pro`.
- Updated hardcoded Gemini defaults in `web/providers.js`, `web/app.js`, `web/settings.js` (`opencode.json` defaults), and `opencode.json` to `gemini-3.6-flash`; added `tests/gemini-models.test.mjs` to guard against deprecated IDs and included it in `npm test`.
- Bumped version strings to 1.5.6 across `package.json`, `android/app/build.gradle`, `MainActivity.java`, `AppUpdater.java`, `web/app.js`, `web/settings.js`, `web/sw.js`, `web/index.html`, `web/updater.js`, and version assertions.

## [1.5.5] — 2026-12-23

### Added
- Added `MobileOptimizationService.java`, an Android foreground service with a notification and `PARTIAL_WAKE_LOCK` during long CLI runs, registered in `AndroidManifest.xml` with `FOREGROUND_SERVICE` and `WAKE_LOCK` permissions. `LinuxManager` starts it before streaming commands (`runStreamCommand` / `runArgvInternal` streaming paths) and stops it in the command `finally` block; `MainActivity.NativeBridge` exposes `mobileOptimizationStart` / `mobileOptimizationStop`.
- Wired `web/agents.js` to `window.PDNative.notifyAgentWorking(true|false)` based on `runtime.busy` and non-idle `runtime.agentStatuses`; `MainActivity.NativeBridge.notifyAgentWorking` posts or clears a persistent agent-working notification.
- Added a `visualViewport` resize listener in `web/terminal.js` (`mount`) so the terminal refits when the mobile keyboard changes the viewport.
- Bumped version strings to 1.5.5 across `package.json`, `android/app/build.gradle`, `MainActivity.java`, `web/app.js`, `web/settings.js`, `web/sw.js`, `web/index.html`, `web/updater.js`, and the wiring tests. Added `tests/mobile-optimization.test.mjs` to `npm test`.
- Wired `MobileOptimizationService.startWork` into `CliBridge.startSession` (when the long-lived child spawns) and `refreshMobileOptimization()` to stop the service when the last CLI session stops or exits. Fixed `MobileOptimizationService.stopWork` to send `ACTION_STOP` via `startService()` (not `startForegroundService()`) so Android O+ does not require `startForeground()` for a stop-only command, and guarded `NotificationChannel` creation in `MainActivity.notifyAgentWorking` with `Build.VERSION.SDK_INT >= Build.VERSION_CODES.O`.
- Wired local OpenAI-compatible proxy `server/proxy.mjs` into the app: `web/proxy.js` controller, Settings → Local Proxy (status, port, token, copy/rotate/save/start/stop), running banner + Stop button in `web/index.html`, service worker cache entry, vault token generation/storage (`proxy.token`), native `AlertDialog` approval in `MainActivity.NativeBridge.proxyStart`, and `LinuxManager` launch of the bundled proxy asset through PRoot Node with `PROXY_TOKEN`/`PROXY_PORT`/`PROXY_BASE_URL` env vars on `127.0.0.1`. Added `tests/proxy-wiring.test.mjs` static/runtime/UI and auth-rejection tests.
- Fixed `tests/provider-failover.test.mjs` (cross-realm array comparisons and DeepSeek SSE mocks) and added it to `package.json`'s `test` script so `npm test` includes all test files.
- Documented the implemented `opencode.json` import/export defaults and actions in Settings.

### Not verified
- Real-device foreground service, wake-lock retention, notification delivery, CliBridge wake-service lifecycle, proxy start/stop/native approval/banner under the bundled PRoot Node runtime, keyboard reflow behavior, real Claude/Codex/OpenCode/Gemini CLI harness execution, browser-agent WebView runtime, and in-app self-update installation (CI compiles the Java sources and runs static/JS wiring tests only).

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
