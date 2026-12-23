# Quantum Lab v1.5.2 — Browser Control Wired

This release wires the agent-driven browser control that was previously dead code into the app shell, service worker, and Android native bridge.

## What changed
- **App shell** (`web/index.html`): `web/browser-agent.js` is now loaded before `app.js`.
- **Offline cache** (`web/sw.js`): `./browser-agent.js` is included in the cached assets and the cache version is bumped to `ql-shell-v1.5.2`.
- **Native bridge** (`MainActivity.java`): `NativeBridge.browserAgentCommand(actionJson)` delegates to a single `BrowserController` instance created with the Activity context (`new BrowserController(this)`) in `onCreate`.
- **Approval gates and safety** (`BrowserController.java`):
  - Session start requires a native Android confirmation dialog.
  - Each navigation requires a native Android confirmation dialog showing the target URL.
  - `file://`, `javascript:`, `data:`, `vbscript:`, and other non-http(s) schemes are rejected before `WebView.loadUrl` is called.
  - A visible "AGENT" banner with a **Stop** button is shown while the controlled WebView is open; Stop clears the WebView to `about:blank` and destroys it.
- **Tests** (`tests/browser-agent.test.mjs`): kept the v1.5.0 URL validation and fake-driver tests, and added a third wiring test that checks `index.html` script loading, `sw.js` caching, the `MainActivity.NativeBridge.browserAgentCommand` method, and `BrowserController` safety hooks. The default `npm test` script now includes this test file.
- Version bumped to `1.5.2` across `package.json`, `android/app/build.gradle`, `web/app.js`, `web/sw.js`, `web/index.html`, and `web/settings.js`.

## Not included
- CLI bridge, self-update, mobile optimization, and proxy-port features are untouched.
- No new runtime dependencies.

## Not verified
- Real Android WebView browser control (actual device dialogs, page automation, screenshots, and Stop button behavior) is unverified; only JS unit tests and static HTML/Java wiring checks run in CI.
