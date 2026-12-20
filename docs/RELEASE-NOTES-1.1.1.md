# Skein 1.1.1

Skein 1.1.1 is a maintenance release that ships the results of the S29 full-diagnostics campaign: 20 findings (19 fixed, 1 closed as a test-heuristic artifact) across the desktop app, the model key proxy, the Goose runtime integration and the Browser Companion. It supersedes 1.1.0; upgrades are in place and keep your data, keys and pairings.

Source, releases and issue tracker: https://github.com/Bbotirov/skein

## Highlights

- **Reasoning effort works for custom OpenAI-compatible models:** the composer now offers the full `off / low / medium / high / max` list for thinking-capable custom models, and the selected effort is applied to the outgoing request (`reasoning_effort`, with `off` mapped to `none`). Previously Goose 1.62 masked custom providers to `["off"]` and the request carried no effort at all.
- **Default model no longer resets on restart:** the fallback-model effect only adopts a model after settings and sessions have hydrated, so `defaultModelId` survives restarts.
- **Long-run stability:** Skein now caps Goose resident sessions (`GOOSE_MAX_ACTIVE_AGENTS=8`, LRU eviction) so the ~16 MCP processes per resident session no longer accumulate and later turns no longer stall; the full 44-scenario `e2e-s24` suite passes.
- **Browser Companion:** no more unchecked `runtime.lastError` noise in Chrome (`Errors` button) when the native host is absent; the standalone agent gains saved model profiles (with **DeepSeek V4.1 Flash 1214** on OpenCode Go and **Nemotron 3.5 Super VL** on NVIDIA NIM presets); and installing the native messaging host now actually works in Chrome — `manifest.path` points at the `.cmd` wrapper, so the extension discovers the connector port automatically after every app restart and reconnects with the stored pairing.
- **Cleaner proxy and test isolation:** goose-only `agent-session-id` / `agent-tool-call-request-id` headers are stripped before requests leave the app; E2E suites no longer open browser pages in the user's Chrome/Edge or leave temporary native-host registry keys behind.

## Fixes in detail (S29 findings)

| ID | Commit | Fix |
|---|---|---|
| K1 / F-001 | `e00d6b1` | Custom reasoning models: full `off/low/medium/high/max` list, ACP `thinking_effort`, and model-proxy injection of `reasoning_effort` (`off`→`none`) into OpenAI chat-completions; the masked goose `['off']` snapshot no longer overwrites the composer selection. |
| F-014 | `e00d6b1` | Model proxy no longer forwards the goose-only `agent-session-id` and `agent-tool-call-request-id` headers upstream. |
| K2 / F-002 | `e00d6b1` | Fallback model no longer overwrites `model.defaultModelId` before settings + session hydration (default model survives restarts). |
| K4 / F-004 | `9e06bed` | Resident goose sessions capped at 8 (`GOOSE_MAX_ACTIVE_AGENTS`): MCP processes no longer accumulate across dozens of tasks; full `e2e-s24` 44/44 PASS. |
| K3 / F-003 | `433e787` | Home audit overlay: the floating browser drawer is closed in `goHome` before Home controls; `e2e-s17-audit` Home has 0 click-errors. |
| K5 / F-005..F-008 | `433e787` | E2E stabilization: cleanup wait 20 s, restart reply timeout 90 s, navigation timeout 120 s, hardened teardown. |
| K6 / F-009 | `a8c60ad` | Extension reads `chrome.runtime.lastError` on native-port disconnect — no unchecked runtime errors or "Errors" button when the native host is missing. |
| K7 / F-010, F-013, F-015, F-016 | `a8c60ad`, `1cfd324`, `321a4b8` | Standalone-agent model profiles in `chrome.storage.local` (DeepSeek V4.1 Flash 1214 / Nemotron 3.5 Super VL presets, select/save/delete, legacy `skeinAgentConfig` migration), `x-opencode-session` unit test, fixed save-error i18n key, "key required" status, new-profile save fix. |
| K8 / F-011 | `0af7951` | `stage-ripgrep` preserves the full bundled `ripgrep-LICENSE.txt`; stale `docs/shots` links annotated. |
| K9 / F-012 | `0af7951` | `KNOWN-EXCLUSIONS.md` audited (items 1–45; updated 17, 38, 43). |
| F-017 | `562d10b`, `60154dc` | E2E audit no longer launches the user's Chrome/Edge (`QODER_E2E=1` guard for open-extensions), skips host-mutating controls, and `e2e-s23` restores HKCU native-host values exactly. |
| F-019 | `82970c6` | `GOOSE_MAX_ACTIVE_AGENTS` environment override accepts multi-digit values. |
| F-020 | `f6f8c09` | Native-host installer writes `manifest.path` = the `.cmd` wrapper (previously it pointed at the JSON manifest itself, so Chrome could not start the host; unit test and `e2e-s23` assertion added). |

Documentation for the campaign lives in `docs/S29-DIAG/` (`README.md`, `FINDINGS.md`, `COVERAGE.md`, `ROUNDS.md`, `REPORT.md`, `PROGRESS.md`).

## Upgrade notes

- No configuration changes are required. Browser Companion pairings and API keys in `chrome.storage.local` survive the update; the legacy single-config `skeinAgentConfig` is migrated into the profile store on first run.
- Custom `anthropic` / `openai-responses` providers keep the selected effort in Skein but do not receive a native reasoning parameter on the wire (see `docs/KNOWN-EXCLUSIONS.md` §38).
- `GOOSE_MAX_ACTIVE_AGENTS` may be overridden via the environment (default `8`); tasks older than the last 8 resident sessions are reloaded from `sessions.db` on demand.

## Verification notes for this release

- `pnpm run typecheck` — exit 0; `eslint "src/**/*.{ts,tsx}" --max-warnings 0` — 0 warnings / 0 errors.
- Unit tests (`vitest run --maxWorkers=4`): 156 passed / 2 skipped files; 1057 passed / 19 skipped tests.
- Build: `pnpm run build` — OK; `build-browser-companion.mjs` + `pack-extension.mjs` — OK (`skein.crx` CRX3, 27 files, version `1.1.1`, extension ID `gogomfoklfffplkilfddhncghhlgmcln`).
- Parity: `s28-parity-check.mjs` — PASS (1190 testids, 2453 EN / 2497 RU keys, 23 shortcuts, 296 `window.qoder.*` methods, 300 attribute selectors, 258 text locators).
- E2E: full S29 regression 22/23 PASS on the S29 tree (all suites except `e2e-s23d-policy`, covered by the 1.1.0 release run on Chrome 160.0.8195.44). Post-bump smoke on 1.1.1: `e2e-s23`, `e2e-s23c`, `e2e-s17-models` — PASS.
- Packaging (`node scripts/package-skein.mjs` — exit 0): `Skein-1.1.1-win32-x64-setup.exe` 161,891,029 B, SHA256 `27ae0b1baf5dbceb58f7d89a26441712cf4fb75065a5f5a9635f151e93dab818`; `Skein-1.1.1-win32-x64-portable.zip` 238,072,806 B, SHA256 `14e4c5c871331fe6d6520f0d6ed1d4ac8deddab5d6624c3151efe96482759436`; hashes match `SHA256SUMS.txt`. `Skein.exe` / setup metadata `1.1.1`, publisher `Bbotirov`; bundled extension dist and `skein.crx` are version `1.1.1`.
- Live checks on the installed build: effort menu `off/low/medium/high/max`; a captured outgoing chat request carried `reasoning_effort: "high"` and, in a second run, `"max"` (HTTP 200 from the provider); the extension profile test connections passed with 40 models (OpenCode Go) and 33 models (NVIDIA NIM).

## Limitations and notes

- **Windows x64 only, unsigned build:** SmartScreen may show "Windows protected your PC" on first run — click "More info → Run anyway" after checking SHA256 (see `README-INSTALL.txt`). Signing hooks are available (`CSC_LINK`/`CSC_KEY_PASSWORD`, `AZURE_SIGNING_*`).
- **Custom anthropic / openai-responses providers:** effort is stored but not transformed natively (KNOWN-EXCLUSIONS §38).
- **Audit heuristics:** `e2e-s17-audit` reports a few NO-EFFECT/unstable artifacts that are test-heuristics rather than app bugs (F-018).
- **Portable data:** portable and installed builds intentionally share `%APPDATA%\Skein`; uninstalling keeps user data in place.
