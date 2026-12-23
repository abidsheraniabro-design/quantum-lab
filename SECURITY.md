# Security

## Browser tool calling (v1.5.6)

LLM tool calls are untrusted input and are routed only through `PDLBrowserAgent.executeTool()`:

- **Explicit approval gates**: `startSession()` requires user approval before the first browser tool call. Every `navigate` call requires separate per-URL approval with the target URL shown. Native Android builds use `BrowserController` `AlertDialog`s; web/tests use `PDLShell.confirmSheet` or the injected approval provider.
- **Dangerous scheme blocking**: `file:`, `javascript:`, `data:`, and `vbscript:` URLs are rejected by `validateBrowserUrl()` before any driver call, and `BrowserController` independently rejects them before `WebView.loadUrl()`. All other non-`http(s)`/`about` schemes are rejected. Tool calls cannot opt into `allowDangerousScheme`.
- **Denial reporting**: denied approvals return `{ ok: false, error: "denied by user" }` to the model; the browser driver is not invoked.
- **Argument validation**: malformed JSON, non-object arguments, missing required strings, unknown tools, and invalid timeouts return error results without throwing.
- **Stop behavior**: the persistent Agent Browser banner has a Stop button. Stop sets the session stopped, closes/clears the controlled `WebView` (`loadUrl("about:blank")` then destroy), and the chat Stop button also stops an active browser session. A stopped session requires fresh approval to restart.
- **No secret sharing**: the controlled WebView deliberately does not receive the `PDLNative` JavaScript interface. `prepare()` redacts secrets from message strings, nested tool arguments, and tool results before provider requests.
- **No unrequested surfaces**: v1.5.6 wires only browser tools. MCP, CLI bridge tool changes, shell/file tools, Teams memory, voice, and remote execution are out of scope.

## Existing invariants

- Android `MainActivity` uses a Keystore-backed vault; the release update channel pins the signing certificate SHA-256.
- CLI harness and terminal argv executors use `shell:false` and reject injection patterns (`tests/security-exec.test.mjs`).
- Local proxy binds loopback only with constant-time Bearer-token auth and rate limiting.

## Not verified

Runtime behavior of the approval dialogs, scheme blocking, WebView clearing, and screenshot handling on a real Android device remains unverified; CI runs mocked JS and static/Java compile checks only.
