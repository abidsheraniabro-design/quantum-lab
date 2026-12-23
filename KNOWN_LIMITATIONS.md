# Known limitations

## v1.5.6 browser tool calling

- Only the browser tools are exposed to models: `navigate`, `screenshot`, `click`, `type`, `readText`, `waitFor`, `back`, `close`. MCP, shell/file tools, Teams memory, voice, on-device models, plugin SDK, remote execution, and CLI bridge tool-calling changes are not part of this release.
- The agentic tool loop is capped at 6 provider rounds per chat reply or agent turn. If the loop cap is reached without a final answer, chat reports the 6-round limit.
- Tool calling depends on provider support. Gemini and OpenAI-compatible endpoints are implemented; Ollama is best-effort and may vary by model/server version. CLI harness providers do not receive browser tools and return empty `toolCalls`.
- Screenshot images are sent only when the browser driver returns image bytes (native WebView / fake driver). The non-native DOM-snapshot mode returns an explicit `Image unavailable:` text result marked `imageUnavailable: true`.
- OpenAI-compatible tool messages are text-only in chat-completions; screenshot images are attached as a following `user` message with `image_url` for vision-capable models. Models without vision may ignore or reject the image payload.
- Every browser session and navigation requires manual approval. There is no “remember this site” option in v1.5.6.
- Real Android device behavior (native dialogs, WebView automation, Stop clearing the WebView) and live provider tool calling have not been phone-tested yet. CI runs mocked provider tests and Java compilation only.
- The v1.5.6 tag is created on the feature branch while phone testing is pending; `main` is not merged until testing completes.
