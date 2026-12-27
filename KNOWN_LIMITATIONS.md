# Known limitations

## Current (v1.8.2)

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

### CLI / sign-in (v1.8.2)
- CLI install/update and browser sign-in depend on the on-device Ubuntu/PRoot runtime, device network and the CLI vendor's OAuth service. Node.js 22.24.0 is downloaded from nodejs.org when the runtime has Node < 20; a blocked network fails honestly with Retry.
- Verified locally in PRoot: install/version checks, Gemini/Claude/Codex/Agy OAuth URL + paste prompts + failure/status behavior, and OpenCode's no-login free model. Full successful token exchange with real Google/OpenAI/Anthropic accounts was not tested in CI (no real credentials).
- Agy and Codex `stream-json`/`--json` success event families are parsed defensively (multiple common event/item shapes); exact vendor event names may evolve. Gemini/Claude/OpenCode parsers match observed schemas.
- Live CLI chat process timeline, working-strip CLI counters, paste-to-stdin and WebView IME/clipboard behavior are verified by headless tests/static checks only, not on a physical phone. If a CLI prints an unexpected auth error not matched by the error detector, the chat surfaces the raw CLI failure and a setup hint rather than guessing success.
- OpenCode requires no login, so it has no Sign out action; use Uninstall to remove it (and its saved local auth files).
- Real-device install/update over slow connections, npm registry rate limits, and OEM background killing of long PRoot installs are not phone-tested.
