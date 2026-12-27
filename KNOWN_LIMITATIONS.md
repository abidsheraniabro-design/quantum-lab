# Known limitations

## Current (v1.8.1)

### App icons (v1.8.1)
- All bundled launcher/adaptive-foreground/PWA/source icons are transparent RGBA with the pyramid only (no black/white/magenta backdrop).
- Some OEM launchers may cache the old icon or draw their own legacy-icon backplate; clear launcher cache/reinstall to refresh. Real-device launcher icon rendering is not phone-tested.

### Media Studio (v1.8.0)
- Image generation: Pollinations free keyless endpoint works without an API key but is rate-limited (~1 request / 45s per IP) and quality is best around moderate sizes; Gemini image models and Pollinations Flux require your own saved key.
- Video generation: all listed video models require a key/balance (Pollinations key or Google Gemini plan/quota). Pollinations jobs poll in the foreground (default 5s, up to ~10 min) while the sheet stays open; closing/reloading the app does not resume a job.
- Recent generations keep at most 8 local entries; large media data URLs are not stored inline (history keeps prompt/metadata and URL when available).
- Not verified: live media generation and video playback in Android WebView, real provider quotas/billing, and every model's exact query-parameter support.

### Mobile shell / keyboard
- Pinned shell and keyboard inset handling are covered by static/headless checks only. Real Android WebView IME behavior (`adjustResize` vs overlay, keyboard animation, `visualViewport` timing, third-party keyboards) is not verified on a physical device.
- Landscape AI chat can feel cramped because top controls, composer, header, and tab bar consume most viewport height.

### Agent tools (v1.7.0+)
- Project agent tools are available: `list_files`, `read_file`, `write_file`, `edit_file`, `delete_file`, `mkdir`, `shell_exec`, `install_package`, `git`, `web_fetch`, `plan_todo`. File paths are confined to the active project workspace; dangerous shell commands are blocked by gate rules (even when Allow all is on).
- `web_fetch` is read-only http(s) and blocks localhost/private IP ranges; it does not do JS rendering/login flows.
- `plan_todo` is local per-project storage (not synced).
- Not verified on real device: real PRoot execution/cancel behavior, real symlink-escape behavior on device filesystem, and end-to-end provider tool-loop behavior on device.

### Browser tool calling
- Browser tools exposed to models: `navigate`, `screenshot`, `click`, `type`, `readText`, `waitFor`, `back`, `close`. Every browser session/navigation requires manual approval. Browser actions are audit-logged.
- Tool loop is capped at 6 provider rounds per chat reply/agent turn.
- Tool calling depends on provider support. Gemini and OpenAI-compatible endpoints are implemented; Ollama is best-effort. CLI harness providers do not receive browser tools.
- Screenshots are sent only when the browser driver returns image bytes (native WebView / fake driver). Non-native DOM-snapshot mode returns an explicit `Image unavailable:` text result.
- Real Android device behavior (native dialogs, WebView automation, Stop clearing the WebView) and live provider tool calling are not fully phone-tested.

### Memory, updates, automations (new)
- Memory is local (`localStorage`): global + per-project entries, auto-capture summaries, manual Remember/pin/delete. No cloud sync.
- Updates are checked via GitHub Releases (public API). In-app install verifies SHA-256 and signing certificate before installing; APK install requires Android package-install permission and a compatible signing key.
- Automations/reminders are local and run while Quantum Lab is open (or on next check after reopen). Android WebView background execution is limited; there is no guaranteed background service.

### CLI / sign-in
- CLI install/sign-in flows depend on the on-device Ubuntu/PRoot runtime and network. Real-device install/paste/callback and live CLI reasoning streams are not fully verified.
