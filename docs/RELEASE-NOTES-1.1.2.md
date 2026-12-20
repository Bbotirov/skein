# Skein 1.1.2

Skein 1.1.2 is a hotfix for 1.1.1. It fixes chat turns failing when a custom OpenAI-compatible provider rejects the selected reasoning-effort value, and makes the model proxy recover automatically.

## What was broken in 1.1.1

- Since 1.1.0, Skein forwards the selected reasoning effort to custom OpenAI-compatible providers as `reasoning_effort` (`off` → `none`). Some providers accept only a subset of values: **NVIDIA NIM `qwen/qwen4-35b-a3b`** answers `400 Invalid request` for `max` and `medium` (while accepting `low`, `high`, `none`). In streaming mode NIM even returns **HTTP 200 with an SSE error frame** (`data: {"error":{"message":"Invalid request",...}}`) instead of a 4xx status.
- With effort `max` (or `medium`) selected, every turn on such a model failed — the message appeared to send and the model never answered.

## Fix

- The model proxy now retries a rejected effort: chosen value → `high` → the original request body without `reasoning_effort`. The fallback triggers both on a 4xx status and on an SSE error frame at the start of an HTTP 200 stream (the first bytes are inspected before the response is committed to the client).
- The working fallback is cached per `provider|model|value`, so subsequent requests go straight to the accepted value instead of repeating the failed attempt.
- Requests without an injected effort and unrelated 4xx responses are passed through unchanged.

No other user-facing changes since 1.1.1.

## Verification notes for this release

- `pnpm run typecheck` — exit 0; `eslint "src/**/*.{ts,tsx}" --max-warnings 0` — 0 warnings / 0 errors.
- Unit tests (`vitest run --maxWorkers=4`): 156 passed / 2 skipped files; 1061 passed / 19 skipped tests — including 7 tests in `s29EffortProxy` (HTTP 400 fallback, SSE error-frame fallback + cache, pass-through).
- Parity: `s28-parity-check.mjs` — PASS (1190 testids, 2453 EN / 2497 RU keys, 23 shortcuts, 296 `window.qoder.*` methods).
- Live check in the installed build: NVIDIA NIM `qwen/qwen4-35b-a3b` with effort `Max` — a sent message was answered in ~3 s ("OK."), and a second message was answered in ~3 s again through the cached fallback. Direct probes: NIM streaming with `reasoning_effort: "max"` → `200` + SSE error frame; with `high` or without the field → normal stream; OpenCode Go `deepseek-v4.1-flash` accepts all values.
- Packaging (`node scripts/package-skein.mjs` — exit 0): `Skein-1.1.2-win32-x64-setup.exe` 161,860,403 B, SHA256 `c44c2f29c0d8bd912e66fdaa19e41bb9e7c2ed46fe9d9e45f016ebc2ae426416`; `Skein-1.1.2-win32-x64-portable.zip` 238,073,731 B, SHA256 `3cda79f07466f3b716a4abca7435efdb50a375ba557e45786694853f72e1e9b6`; hashes match `SHA256SUMS.txt`. `Skein.exe` / setup metadata `1.1.2`, publisher `Bbotirov`; bundled extension dist and `skein.crx` are version `1.1.2`.
- Browser Companion: `skein.crx` repacked (CRX3, 27 files, ID `gogomfoklfffplkilfddhncghhlgmcln`, version `1.1.2`). E2E smoke on the 1.1.2 tree from the 1.1.1 run remains valid (`e2e-s23`, `e2e-s23c`, `e2e-s17-models` — PASS).

## Notes and limitations

- If a provider/model rejects the chosen effort, Skein uses `high` first, then the provider default; the desktop app does not surface a warning.
- **Windows x64 only, unsigned build** (SmartScreen "More info → Run anyway"); see `README-INSTALL.txt`.
- Custom `anthropic` / `openai-responses` providers still keep the effort in Skein without a native parameter transform (KNOWN-EXCLUSIONS §38).
- Portable and installed builds share `%APPDATA%\Skein`; upgrading keeps user data.
