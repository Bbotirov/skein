# Skein 1.2.0

Skein 1.2.0 is a feature release for the Browser Companion extension: an **Allow all sites** mode that skips the per-site permission dialog, and **site search** — the agent types a query into the page's own search field instead of opening DuckDuckGo, Yandex, Google or Bing.

## Allow all sites without asking

- New switch in the side panel → Settings → Allowed sites: **Allow all sites without asking** (RU: «Разрешать все сайты без спроса»). The setting is stored in `chrome.storage.local` (`skeinAllowAllSites`) and survives panel reloads and browser restarts.
- When it is on:
  - **Standalone mode (in Chrome):** the extension answers every site-permission request immediately with *allow* — no permission modal for any new site.
  - **Connected to Skein:** the extension answers the desktop app's `permission/request` with `allow, always: true`, so the site is recorded as allowed on the Skein side too and no dialog is shown.
- If the switch is flipped while a permission dialog is open, the dialog is accepted as *Always allow*.
- Scope: this only skips the **site access** dialog. Dangerous-action confirmations (form submit, pay-like clicks, password fields, Enter, sensitive navigation, drag) still ask as before. The switch can be turned off at any time; existing per-site allows remain.

## Site search without leaving the page

- New connector tool `connector_search_site` (`{ query, tabId? }`) — the 25th `connector_*` tool, available both to the standalone in-Chrome agent and to the connected Skein app (and in the `browser-connector` MCP server).
- What it does: finds the page's own search field, puts the query into it natively, presses Enter and, if the page did not handle Enter, submits the surrounding form (`requestSubmit()` or its submit button) or clicks the search-scope button. It stays on the site — no external search engine tab or navigation. The result reports the field, how it was submitted, the new URL/title; the agent then reads the results with `connector_snapshot`.
- Field detection heuristics (`content.js`): `input[type=search]`, `role=searchbox`, attributes/placeholders/aria-labels matching search / поиск / найти / искать, fields inside `[role="search"]` or a search form, in-viewport and focused fields; textareas/contenteditable are damped; a minimum score of 4 is required, otherwise the tool fails with `No search field found on this page` (the agent can then fall back to `connector_web_search` or normal navigation).
- Permissions and safety: treated as an `act` tool — needs the site's act permission (auto-allowed when Allow all is on), no confirmation dialog, no external navigation; registered in `safetyCore.ACT_TOOLS`, `standalonePolicy.mjs`, `browserConnectorServer.ts` (`acts`, action log entry `Search on site`), and both agent prompts now tell the agent to prefer `connector_search_site` on the current site and not to open Google/Yandex/DuckDuckGo/Bing unless the user explicitly asks for a web search or the page has no search field.
- `connector_web_search` description now points to `connector_search_site` for the current site. The bundled starter skill `skein-browser-connector` documents the new tool, the search rule and the Allow-all switch.

## Verification notes for this release

- `pnpm run typecheck` — exit 0; `eslint "src/**/*.{ts,tsx}" --max-warnings 0 --no-warn-ignored` — 0 warnings / 0 errors.
- Unit tests (`vitest run --maxWorkers=4`): 156 passed / 2 skipped files; 1062 passed / 19 skipped tests — including the new `standalonePolicy` test for `connector_search_site` (act permission, no confirm dialog) and the updated `agentCore` (25 standalone tools) / `browserConnectorMcp` tool-list tests.
- Build: `build-browser-companion` (manifest 1.2.0, 22 files) + `pack-extension` (CRX3, 106 222 B, 27 files, ID `gogomfoklfffplkilfddhncghhlgmcln`, version 1.2.0) + `pnpm run build` — OK.
- Parity: `s28-parity-check.mjs` — PASS (1190 testids, 2453 EN / 2497 RU keys, 23 shortcuts, 296 `window.qoder.*` methods).
- Live probe in real Chromium with the built extension (`probe-allow-search.mjs`): `page/search_site {query:"hello world"}` on a test page with a `role="search"` form → `ok: true`, `via: "form"`, field `input[type=search] "Site search"`, page state `searched:"hello world"`, `Results for hello world`; the Allow-all toggle is present in the side panel settings, flipping it sets `state.allowAllSites = true`, `publicState().allowAllSites = true`, `chrome.storage.local.skeinAllowAllSites = true`, and stays checked after a panel reload.
- E2E on the 1.2.0 tree: `e2e-s23` PASS (side panel scenarios, content script scenarios, settings connector), `e2e-s23b` PASS (25 connector tools sent, pairing, permission modal, scope, revoke), `e2e-s23c` PASS (standalone agent flow, deny, Stop, Skein ↔ standalone switch). Note: the first run of `e2e-s23b` and `e2e-s23c` each hit a one-off "panel connected after pairing" timeout in headless Chromium; both passed on an immediate rerun (pre-existing pairing timing flake, unrelated to this change).
- Packaging (`node scripts/package-skein.mjs` — exit 0): `Skein-1.2.0-win32-x64-setup.exe` 161,850,156 B, SHA256 `d66b8ce721166d426025506dcd99ff7a64cc219c7241bd68e27f83e3b3cfc5b0`; `Skein-1.2.0-win32-x64-portable.zip` 238,081,108 B, SHA256 `36d4a509c87012fbb687ea6982e7b8c0673429214aac5e8f800924651a9ef5ba`; hashes match `SHA256SUMS.txt`. `Skein.exe` / setup metadata `1.2.0`, publisher `Bbotirov`; bundled extension dist and `skein.crx` are version `1.2.0` and identical to the repo copy.

## Notes and limitations

- Allow all is a browser-profile setting of the extension; turning it off returns to per-site prompts. Existing allow/deny entries are kept.
- Site search depends on the page exposing a detectable search box; dynamically mounted search fields that appear only after a click may not be found — the agent then falls back to snapshot + click/type or `connector_web_search`.
- **Windows x64 only, unsigned build** (SmartScreen "More info → Run anyway"); see `README-INSTALL.txt`.
- Portable and installed builds share `%APPDATA%\Skein`; upgrading keeps user data, API keys and pairing.
