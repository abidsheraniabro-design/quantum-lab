# Changelog

## [1.5.5] — 2026-12-23

### Added
- Added `MobileOptimizationService.java`, an Android foreground service with a notification and `PARTIAL_WAKE_LOCK` during long CLI runs, registered in `AndroidManifest.xml` with `FOREGROUND_SERVICE` and `WAKE_LOCK` permissions. `LinuxManager` starts it before streaming commands (`runStreamCommand` / `runArgvInternal` streaming paths) and stops it in the command `finally` block; `MainActivity.NativeBridge` exposes `mobileOptimizationStart` / `mobileOptimizationStop`.
- Wired `web/agents.js` to `window.PDNative.notifyAgentWorking(true|false)` based on `runtime.busy` and non-idle `runtime.agentStatuses`; `MainActivity.NativeBridge.notifyAgentWorking` posts or clears a persistent agent-working notification.
- Added a `visualViewport` resize listener in `web/terminal.js` (`mount`) so the terminal refits when the mobile keyboard changes the viewport.
- Bumped version strings to 1.5.5 across `package.json`, `android/app/build.gradle`, `MainActivity.java`, `web/app.js`, `web/settings.js`, `web/sw.js`, `web/index.html`, `web/updater.js`, and the wiring tests. Added `tests/mobile-optimization.test.mjs` to `npm test`.

### Not verified
- Real-device foreground service, wake-lock retention, notification delivery, and keyboard reflow behavior (CI compiles the Java sources and runs static/JS wiring checks only).

## [1.5.4] — 2026-12-23

### Added
- Added the in-app APK self-update state machine in `web/updater.js`: release discovery from GitHub releases, semver comparison, SHA256SUMS.txt parsing, SHA-256 checksum verification, signing-certificate comparison, and browser fallback when the Android updater bridge is unavailable.
- Wired `web/updater.js` into `web/index.html` and the service worker cache (`ql-shell-v1.5.4`). The Settings → About Updates panel now checks GitHub releases and exposes install, permission, restart, and release-page actions based on updater state.
- Added `AppUpdater.java` and `MainActivity.NativeBridge` methods `updaterCheck`, `updaterDownload`, and `updaterVerifyAndInstall`, delegating to the new two-stage Android updater flow. Stage 1 downloads and verifies the APK against SHA256SUMS.txt, package ID, and the installed signing certificate; stage 2 installs in place via `PackageInstaller.Session` (`MODE_FULL_INSTALL`) on Android 10+ and via a `FileProvider` `ACTION_VIEW` fallback on Android 8/9 and older.
- Added the Android `REQUEST_INSTALL_PACKAGES` permission and dynamic package-installer result receiver handling.
- `AppUpdater` key-mismatch messaging is actionable: it states that the signing key differs, that uninstall is required, and to back up/export data first, then install the release APK manually.
- `android.yml` now emits `SHA256SUMS.txt` for the built APKs and uploads it to the `apk-latest` release; it also pins the update-channel signing certificate (SHA-256 `109bba41d52e05decd46177eb5818b4a6f0c5674b9819ec92502dc74fbb7831e`) so a rotated key fails CI instead of breaking in-place updates.
- Added `tests/updater.test.mjs` (SHA256SUMS parsing, checksum verification, same-key vs key mismatch with actionable message, release picking, state machine transitions, browser fallback, native download → ready_to_install → verify/install handoff, and static wiring checks). Included in `npm test`.
- Confirmed the update channel is pinned to the same V2 signer SHA-256 certificate `109bba41d52e05decd46177eb5818b4a6f0c5674b9819ec92502dc74fbb7831e`; v1.5.2, v1.5.3, and v1.5.4 were verified to match.

### Not verified
- Real-device in-app self-update installation (requires a phone with Android 10+ and the install-unknown-apps setting). CI compiles the Android app and runs static JS/Java wiring checks only.

## [1.5.3] — 2026-12-23

### Added
- Added `server/cli-bridge.mjs`: a real long-lived CLI bridge keeping one child process per CLI (`claude`, `codex`, `opencode`, `gemini`) with `shell:false`, stdio pipes, line-delimited JSON framing, request/response ids, `AbortController` timeouts, malformed-line error events, crash reporting/respawn, clean shutdown, and secret-stripped child environments.
- Reworked `server/cli-adapter.mjs` into a pure protocol adapter: safe argv builders for Claude (`--print --input-format=stream-json --output-format=stream-json --verbose`, verified against CLI `--help`), Codex (`exec --json`, verified per-prompt), OpenCode (`run --format json`, verified per-prompt), and Gemini (`-p`, unverified); `agy`/`dsh` are not wrapped. Added Claude stream-json normalization and tool-approval decision handling.
- Wired `web/cli-bridge.js` into `web/index.html`, `web/sw.js`, and `web/terminal.js` (`ql:cli-event` forwarding). `web/providers.js` now tries the bridge and falls back to the existing shell-free argv harness path when unavailable.
- Added `CliBridge.java` and `MainActivity.NativeBridge` methods `linuxDiscoverCli`, `linuxConfirmAndStartCli`, `linuxSendCliLine`, and `linuxStopCli` running the persistent CLI inside Ubuntu/PRoot with a native first-use approval dialog showing binary path and version.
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
