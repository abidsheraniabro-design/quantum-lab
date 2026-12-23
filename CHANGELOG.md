# Changelog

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
