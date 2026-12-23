# Quantum Lab v1.5.1 — Security Release

This is a security-only release based on v1.4.1. It fixes shell injection in the CLI harnesses.

## What changed
- **No shell-string interpolation in CLI harnesses** (`web/harnesses.js`): all CLI invocations now pass explicit argument arrays. Prompts are never embedded in a shell command or decoded through a shell pipeline.
- **True argv execution with `shell:false`**: added `PDLTerminal.runNativeStreamArgv` / `PDLTerminal.runArgvChecked` in `web/terminal.js`, bridged through `MainActivity.java` to `LinuxManager.java`, which launches processes with `ProcessBuilder` argv arrays and no shell.
- **Input validation**: prompt text is checked for NUL and disallowed control characters before execution; model IDs and strict arguments reject quotes, shell metacharacters, and Windows `%VAR%` patterns.
- **Tests**: `tests/security-exec.test.mjs` is now included in the default `npm test` run and verifies literal argv handling of injection payloads, `shell:false` enforcement, path canonicalization, and the absence of shell-string calls in `web/harnesses.js`.

## Not included
- No browser-control, CLI bridge, self-update, mobile optimization, or proxy-port features.
- No new runtime dependencies.
