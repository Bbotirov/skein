# S23 — Chrome Browser Connector + Browser Companion (RU + EN)

Дата: 2026-12-14 · Автор: **Bbotirov** · База: `639a54d` (main) · Push/GitHub Release не выполнялись.

> **v2 (S23.1, 2026-12-16):** панель переработана в bee-dark по композиции Claude in Chrome, добавлены зелёная группа вкладок «Skein» (Chrome tabGroups), чистый набор MCP-инструментов companion-сессии, обогащённый скилл и AI-браузер функции (console/network read-only без debugger, расширенные действия, extract, snapshot compact/full, Auto-режим, история чатов, гейт connector-инструментов для основного чата). Подробности, таблица «элемент → файлы → тест/скриншот» и свежие цифры проверок — в [docs/S23.1-REPORT.md](./S23.1-REPORT.md) и [docs/S23.1-PROGRESS.md](./S23.1-PROGRESS.md). Скриншоты `S23-01..12` обновлены, новые — `S23-13-*.png`.

---

## RU

### Что сделано

Смена S23 состоит из двух связанных частей:

1. **Chrome Browser Connector (бывший S22-L)** — собственное MV3-расширение `Skein Browser Connector`, native messaging host `com.skein.connector`, loopback-мост в main Skein с pairing-кодом, Origin-проверкой, rate-limit и отзывом, `Settings → Computer use`, MCP-сервер `browser-connector` и стартовый скилл `skein-browser-connector`.
2. **Browser Companion** — боковая панель Chrome/Edge: чат на моделях Skein (BYOK через обычный сеанс Goose, стриминг), контекст вкладки и выделения, веб-поиск с источниками и открытием результатов, действия на странице только с разрешением сайта и подтверждениями, Action Log, RU/EN, тёмная/светлая тема браузера, локальная история.

### Реверс-инжиниринг эталона (Ш0–Ш5, вне git)

- Копия Qoder Connector v1.7.13: `skein-runs/browser-connector-re/analysis/qoder-extension-1.7.13/` (вне репозитория).
- `background.pretty.js` — prettier (313 КБ → 928 КБ), `analysis/PROTOCOL.md` заполнен по пунктам 1–6 (native messaging, HTTP `/app/info`, WS `/extension/v2`, handshake `extensionInfo`, `tools/discover`/`tools/invoke`, таблица инструментов, storage, таймауты/лимиты). Где поля в коде не найдены — так и указано.
- Чужой код и брендинг в репозиторий не копировались: свои имена (`com.skein.connector`), иконки и формат сообщений.

### Архитектура

```
Chrome/Edge (MV3 extension)
  background.js (service worker)
    ├─ chrome.runtime.connectNative('com.skein.connector')
    │     └─ host.mjs: читает <dataDir>/browser-connector/clients/*.json, шлёт {type:'clients', clients:[…]}
    ├─ GET http://127.0.0.1:<port>/app/info
    ├─ POST /pair {code, extensionId, browserClientId,…}  → token
    └─ WS /extension/v2?token=…  (Origin chrome-extension://<id>)
          handshake extensionInfo → connector/ready / connector/revoked
          chat/send · chat/stop · tools invoke/result · confirm/request · permission/request
  content.js (isolated world, http/https): page/context, page/snapshot, page/inspect,
          page/click, page/type, page/select, page/scroll, page/highlight
  sidepanel.html/css/js: чат, контекст, источники, подтверждения, разрешения, Action Log, настройки

Skein main (Electron)
  BrowserConnectorServer (loopback HTTP + WS, без внешних зависимостей)
    ├─ pairing.json / sites.json / action-log.json / clients/skein-<pid>.json / bridge.json
    ├─ NativeHostManager: manifest + .cmd + HKCU Chrome/Edge (install/remove/status)
    ├─ /tool (Bearer token) ← browser-connector-mcp.mjs ← Goose MCP `connector_*`
    └─ companion chat → обычный сеанс Goose (sendChatViaAcp), стрим событий в панель
```

- **Сопряжение:** одноразовый 6-значный код из `Settings → Computer use` (TTL 5 мин), ввод в панели; токен хранится в `chrome.storage.local` расширения и в `<dataDir>/browser-connector/pairing.json`; при `Revoke` токен ротируется, все WS закрываются с `connector/revoked`, активные ожидания отклоняются. Rate-limit: 8 попыток/мин.
- **Origin:** `/pair` и WS принимают только `chrome-extension://gogomfoklfffplkilfddhncghhlgmcln` (ID из `key` в manifest; проверено независимым расчётом SHA-256 public key).
- **Модели:** `models/list` отдаёт `customModels` из настроек Skein (id, label, provider, isDefault). Ключи остаются в vault main и в расширение не попадают. Запросы идут в обычный ACP-сеанс Goose; события `text_delta`/`tool_*`/`done`/`aborted`/`error` транслируются в `chat/event`.
- **Разрешения сайтов:** allowlist по origin (`allow`/`deny`, `readOnly`), первый запрос — модалка в панели (Allow once / Always allow / Read only / Deny). Для чтения и для действий запрашивается отдельно; read-only блокирует клики/ввод.
- **Подтверждения:** опасные действия (submit/оплата/вход/удаление, `formSubmit`, password-поле, чувствительная навигация, clipboard/history-типы) — отдельный диалог с описанием и origin. Отказ → ошибка инструмента и запись `denied` в Action Log.
- **Запреты:** `chrome://`, `edge://`, `file://`, `about:`, Web Store, `microsoftedge.microsoft.com`; пароли не читаются и не возвращаются; текст ввода не пишется в лог.
- **Action Log:** до 200 записей, локально в `<dataDir>/browser-connector/action-log.json`, виден в панели и в Settings; очищается кнопками.
- **Стоп:** `chat/stop` отменяет ACP-ход (`session/cancel`), снимает ожидающие вызовы инструментов и шлёт расширению `cancel` (in-flight результат помечается отменённым).
- **MCP:** сервер `browser-connector/browser-connector-mcp.mjs` с Bearer-токеном; инструменты `connector_list_tabs`, `connector_read_tab`, `connector_snapshot`, `connector_screenshot`, `connector_navigate`, `connector_click`, `connector_type`, `connector_select`, `connector_scroll`, `connector_back/forward/reload`, `connector_switch_tab`, `connector_close_tab`, `connector_web_search`. Подключается к сессии Goose при включённом коннекторе; скилл — `resources/starter-skills/browser/skein-browser-connector/SKILL.md`.
- **Веб-поиск:** логика вынесена в `resources/mcp-servers/web-search-core.mjs` (DuckDuckGo keyless, Brave/Tavily из vault, endpoint-override для E2E); используется и `web-search-mcp.mjs`, и мостом через `web-search-once.mjs`.

### Соответствие эталону

| Элемент | Как у Qoder / Claude in Chrome | Как в Skein | Тест / скриншот |
|---|---|---|---|
| Соединение | Native messaging (`com.qoder.app.connector`) + WS `/extension/v2` + `extensionInfo` | `com.skein.connector`, свой host, `/app/info`, `/pair`, WS `/extension/v2?token=…`, `extensionInfo`, `connector/ready`/`connector/revoked` | `browserConnectorServer.test.ts`, `nativeHost.test.ts` |
| Native host | `clients/*.json`, сортировка по timestamp, проверка pid, watch | `host.mjs`: framed stdio, фильтр `product=skein`, проверка pid, watch + poll 2 с, `{clients:[…]}` | ручной прогон host, `e2e-s23` (HKCU round-trip) |
| Установка host | Qoder ставит сам | `Settings → Computer use`: Install / Remove / статус, manifest + `.cmd`, HKCU Chrome и Edge | `e2e-s23`, `S23-09-pairing-settings.png`, `S23-09b-native-host-installed.png` |
| Сопряжение | relayToken из `clients/*.json` | Одноразовый код 6 цифр (5 мин), токен в `chrome.storage.local`, Origin, rate-limit, Revoke | `browserConnectorServer.test.ts`, `S23-09` |
| Несколько браузеров | список relay-клиентов | Список instances, Active / Switch connection, Revoke pairing | `browserConnectorServer.test.ts` (2 инстанса) |
| Инструменты чтения | `list_tabs`, `tabs_content`, `tab_screenshot`, `tab_ax_get_state`, … | `connector_list_tabs`, `connector_read_tab`, `connector_snapshot`, `connector_screenshot` | `browserConnectorServer.test.ts`, `e2e-s23` content |
| Навигация | `create_tab`, `close_tab`, `activate_tab`, `navigate_tab_*`, scroll | `connector_navigate`, `connector_switch_tab`, `connector_close_tab`, `connector_back/forward/reload`, `connector_scroll` | `e2e-s23` content, unit |
| Действия | `click`, `type`, Playwright-локаторы, CDP/CUA | `connector_click`, `connector_type`, `connector_select` по ref/селектору/тексту; isolated world content script | `e2e-s23` (`runContentScript`), unit |
| Подтверждения | `browserAgentConfirm*` (CDP, clipboard, history, upload, submit, script, WebMCP, sensitive nav) | Диалог в панели: form-submit / dangerous-action / password-field / sensitive-navigation / clipboard / history; остальные возможности не подключаются (нет мёртвых кнопок) | `S23-06-action-confirm.png`, `browserConnectorServer.test.ts` |
| Разрешения сайтов | Claude-подход: Allow on this site / Always / Deny | Allow once / Always allow / Read only / Deny, allowlist по origin в панели и Settings | `S23-07`, `S23-07b`, `S23-11`, unit |
| Side panel | Qoder side panel: статус, вкладки, чат, cloud sharing | Skein Browser Companion: чат, модель, контекст, выделение, вкладки, источники, Action Log, настройки, RU/EN; без облака | `S23-01..08`, `S23-10`, `e2e-s23` |
| Веб-поиск | `web_search` + источники | `connector_web_search` (DuckDuckGo/Brave/Tavily), чипы Sources, открытие результата вкладкой | `S23-04`, `S23-05`, unit `web_search` |
| Action Log | журнал действий агента | До 200 записей, локально, в панели и Settings, очистка | `S23-08`, `S23-12`, unit |
| Stop | Остановка модели и действий | `chat/stop`: `session/cancel` + отмена ожидающих инструментов + `cancel` расширению | `S23-10-stop.png`, `e2e-s23` |
| Безопасность | Origin, токен, запрет опасных страниц, пароли не читаются | Origin + токен + rate-limit + revoke; `chrome://`/`edge://`/`file://`/Web Store запрещены; пароли скрыты; внешних запросов из расширения нет | unit, `e2e-s23`, ревью |
| Сборка | — | `resources/browser-companion/{extension,dist}`, `resources/native-messaging-host`, extraResource + проверка в `package-skein.mjs` | package + smoke |

### Тесты и проверки

- `pnpm run typecheck` — exit 0.
- `pnpm exec eslint "src/**/*.{ts,tsx}" --max-warnings 0 --no-warn-ignored` — exit 0.
- `pnpm run build` — exit 0.
- `pnpm run test:run` — exit 0: **121 passed / 2 skipped** файлов, **792 passed / 19 skipped** тестов.
- `node scripts/e2e-s23.mjs` (`pnpm run test:s23-e2e`) — exit 0: side panel в Chrome (mock bridge) — 12 проверок и 9 скриншотов; реальный `content.js` на локальной тестовой странице — refs, context, selection, inspect, click, type, select, scroll, guard пароля; Settings → Computer use — включение моста, код сопряжения, установка/снятие native host в HKCU, allowlist, Revoke, остановка моста.
- Регресс — exit 0: `test:s16-e2e` (5/5 + hygiene), `test:s16-3-3-e2e` (5/5 + Phase B), `test:s21-e2e` (8/8 + Phase B + hygiene).
- `node scripts/package-skein.mjs` — exit 0; setup `fa2a9978dbb11053d3cef1729ce0e02fa0cf163e52e041e309ceec0c4c5cf322`, portable `a5cf0ba6a30d23758ae805fc6929cc446a30e93d03b030107858650aead3dc53`; артефакты и `SHA256SUMS.txt` в `skein-runs/s23-verify/`.
- `node scripts/smoke-installed.mjs` — exit 0: установка, живая задача NVIDIA NIM `4759 ms`, ConPTY, plugin UI + hooks, 18 bundled MCP из каталога установки, S21 browser MCP/skill/toggle, удаление модели, деинсталляция, 0 новых ярлыков; `coldStartMs` max `1805` (бюджет 3500), `idleMainRendererMB` max `233` (400), `idleCpuPercent` max `2.3%` (5%).
- Гигиена: `~/.qoder`, профиль Chrome, `%APPDATA%/Block/goose`, `~/.config/goose` не изменялись; `analysis/` лежит вне git; `git status` чистый; push не выполнялся.

### Скриншоты

| Файл | Что показано |
|---|---|
| `docs/shots/S23-01-panel-page.png` | Side panel: ответ модели о текущей странице |
| `docs/shots/S23-02-tab-context.png` | Контекст вкладки и список открытых вкладок |
| `docs/shots/S23-03-ask-selection.png` | Ask about selection + чип выделения |
| `docs/shots/S23-04-web-search-sources.png` | Веб-поиск с чипами Sources |
| `docs/shots/S23-05-open-result.png` | Открытие результата (контекст обновился на новую вкладку) |
| `docs/shots/S23-06-action-confirm.png` | Подтверждение опасного действия |
| `docs/shots/S23-07-site-allowlist.png` | Allowlist сайтов в настройках панели |
| `docs/shots/S23-07b-site-permission.png` | Запрос разрешения сайта (Allow once / Always / Read only / Deny) |
| `docs/shots/S23-08-action-log.png` | Action Log |
| `docs/shots/S23-09-pairing-settings.png` | Settings → Computer use: мост, native host, pairing-код |
| `docs/shots/S23-09b-native-host-installed.png` | Native host установлен (HKCU round-trip) |
| `docs/shots/S23-10-stop.png` | Stop во время стрима |
| `docs/shots/S23-11-settings-sites.png` | Allowlist сайтов в Settings |
| `docs/shots/S23-12-settings-connector.png` | Action Log в Settings |

### Ручной smoke в Chrome/Edge (Bbotirov)

1. `Settings → Computer use` → включить **Enable Browser Connector** → **Install native host** (статус «Native host installed»).
2. Открыть `chrome://extensions` (или `edge://extensions`), включить **Developer mode**, **Load unpacked** → выбрать папку `ui/desktop/resources/browser-companion/dist` (в установленной сборке — `<Skein>/resources/browser-companion/dist`; кнопка **Copy extension folder** копирует путь).
3. Убедиться, что расширение **Skein Browser Connector 1.0.0** загрузилось с ID `gogomfoklfffplkilfddhncghhlgmcln`, открыть боковую панель Skein (иконка на панели).
4. В `Settings → Computer use` нажать **Generate pairing code**, ввести 6 цифр в панели → **Pair**. Статус в панели: «Skein: connected», в Settings появится подключённый браузер.
5. На обычной https-странице: задать вопрос о странице, выделить текст → **Ask about selection**, открыть **Open tabs**, спросить «найди в вебе … и открой лучший результат» (Sources → клик по чипу).
6. Попросить нажать кнопку/заполнить форму: первый раз — разрешение сайта, для submit/оплаты/пароля — подтверждение; проверить Action Log в панели и в Settings.
7. Нажать **Stop** во время ответа — стрим и действия останавливаются. **Revoke pairing** в Settings — панель показывает «Pairing revoked», доступ обрывается.
8. **Remove native host** — ключи HKCU удаляются; расширение можно удалить в `chrome://extensions` без следов в Skein (очистить `<dataDir>/browser-connector` при желании).

### Известные ограничения

См. `docs/KNOWN-EXCLUSIONS.md` §43: без CDP/debugger, history/downloads/clipboardRead/management/WebMCP/custom script/file upload; без облачного шэринга; без автоустановки расширения; native host только Windows; `connector_snapshot` — упрощённый a11y-снимок; ручной Chrome-smoke — за Bbotirov.

---

## EN

> **v2 (S23.1, 2026-12-16):** the side panel is redesigned in bee-dark following Claude in Chrome, adds the green “Skein” tab group (Chrome tabGroups), a clean companion MCP list, an expanded skill, and the AI-browser addendum (read-only console/network without debugger, extended actions, extract, snapshot compact/full, Auto task card, chat history, ordinary-session connector gate). See [docs/S23.1-REPORT.md](./S23.1-REPORT.md) and [docs/S23.1-PROGRESS.md](./S23.1-PROGRESS.md); new screenshots are `S23-13-*.png`.

### Summary

S23 delivers both parts of the brief:

1. **Chrome Browser Connector** — an in-house MV3 extension `Skein Browser Connector`, native messaging host `com.skein.connector`, a loopback relay in the Skein main process (one-time pairing code, extension Origin check, rate limit, revoke), `Settings → Computer use` controls, the `browser-connector` MCP server and the `skein-browser-connector` starter skill.
2. **Browser Companion** — a Chrome/Edge side panel: chat on Skein models (BYOK through a normal Goose session, streamed), tab and selection context, web search with sources and opening results, page actions only after site permission and explicit confirmations, Action Log, RU/EN, browser light/dark theme, local history.

### Reference analysis (out of git)

The Qoder Connector v1.7.13 reference was copied to `skein-runs/browser-connector-re/analysis/qoder-extension-1.7.13/`, `background.js` pretty-printed, and the transport documented in `analysis/PROTOCOL.md` (native messaging, `/app/info`, `/extension/v2`, `extensionInfo`, `tools/discover`/`tools/invoke`, tool table, storage, timeouts). No Qoder code, names or branding were copied into Skein.

### Architecture

- `ui/desktop/resources/browser-companion/extension/` — source (`manifest.json`, `background.js`, `content.js`, `sidepanel.{html,css,js}`, `icons/`, `_locales/{en,ru}`); `scripts/build-browser-companion.mjs` copies it to `dist/` (shipped in the package).
- `ui/desktop/resources/native-messaging-host/host.mjs` — stdio framed host: reads `clients/*.json`, filters `product=skein`, checks pid liveness, watches the folder (plus 2 s poll), pushes `{type:'clients', clients:[…]}`.
- `ui/desktop/resources/mcp-servers/browser-connector/browser-connector-mcp.mjs` — MCP stdio server (`connector_*` tools), calls `POST /tool` with a Bearer token.
- `ui/desktop/resources/mcp-servers/web-search-core.mjs` + `web-search-once.mjs` — shared web search (DuckDuckGo keyless, Brave/Tavily from the vault).
- `ui/desktop/src/shared/browserConnector.ts` — shared types, origin/allowlist rules, forbidden/sensitive URL checks, dangerous action classification.
- `ui/desktop/src/qoderBridge/browserConnectorServer.ts` — HTTP `/app/info`, `/pair`, `/tool`, WS `/extension/v2`, pairing, instances, permissions, confirmations, Action Log, chat forwarding, sources/images.
- `ui/desktop/src/qoderBridge/wsLoopback.ts` — minimal RFC 6455 WebSocket server (no external dependency).
- `ui/desktop/src/qoderBridge/browserConnector/nativeHost.ts` — native host manifest, `.cmd` wrapper, HKCU registry install/remove/status for Chrome and Edge.
- `ui/desktop/src/qoderBridge/registerBridge.ts` — lifecycle, IPC, companion ACP session (`startCompanionTurn`/`stopCompanionTurn`), session MCP wiring, stream forwarding.
- `ui/desktop/src/renderer/settings/BrowserConnectorSettingsSection.tsx` + `i18n/s23.ts` — `Settings → Computer use` section (RU/EN) with bridge toggle, status, host install/remove, extension folder copy, pairing code, instances/switch/revoke, site allowlist, Action Log.
- `ui/desktop/src/shared/browserConnector.test.ts`, `src/qoderBridge/browserConnector/nativeHost.test.ts`, `src/qoderBridge/__tests__/browserConnectorServer.test.ts`, `scripts/e2e-s23.mjs`.

### Conformance table

| Element | Qoder / Claude in Chrome | Skein | Test / screenshot |
|---|---|---|---|
| Connection | Native messaging + WS `/extension/v2` + `extensionInfo` | `com.skein.connector`, `/app/info`, `/pair`, authenticated WS, `connector/ready`/`connector/revoked` | `browserConnectorServer.test.ts`, `nativeHost.test.ts` |
| Native host | `clients/*.json`, pid check, watch | framed stdio host, pid check, watch + poll, HKCU Chrome/Edge install/remove | `e2e-s23` (HKCU round-trip), `S23-09`, `S23-09b` |
| Pairing | relay token | one-time 6-digit code (5 min), token in extension storage, Origin check, rate limit, revoke | unit, `S23-09` |
| Multiple browsers | relay client list | instances list, Active / Switch connection, Revoke pairing | unit (2 instances) |
| Read tools | tabs/read/screenshot/a11y | `connector_list_tabs`, `connector_read_tab`, `connector_snapshot`, `connector_screenshot` | unit, `e2e-s23` content |
| Actions | click/type/locators/CDP | `connector_click/type/select` by ref/selector/text in an isolated content script | `e2e-s23` (`runContentScript`) |
| Confirmations | `browserAgentConfirm*` | side-panel dialog: form submit, dangerous click, password field, sensitive navigation, clipboard/history types; unused capabilities are not exposed | `S23-06`, unit |
| Site permissions | Allow on this site / Always / Deny | Allow once / Always allow / Read only / Deny, allowlist in panel + Settings | `S23-07`, `S23-07b`, `S23-11`, unit |
| Side panel | status, tabs, chat, cloud sharing | chat, model select, context, selection, tabs, sources, Action Log, settings, RU/EN; no cloud | `S23-01..08`, `S23-10`, `e2e-s23` |
| Web search | `web_search` + sources | `connector_web_search`, Sources chips, open result in a tab | `S23-04`, `S23-05`, unit |
| Action Log | agent action journal | local JSON, max 200, panel + Settings, clear | `S23-08`, `S23-12`, unit |
| Stop | stops model and actions | `session/cancel`, rejects pending tool calls, sends `cancel` to the extension | `S23-10`, `e2e-s23` |
| Security | Origin, token, blocked pages, no password reads | Origin + token + rate limit + revoke; `chrome://`/`edge://`/`file://`/Web Store blocked; passwords never returned; extension has no external calls | unit, `e2e-s23` |
| Packaging | — | `resources/browser-companion/{extension,dist}`, `resources/native-messaging-host`, extraResource + package check | package + smoke |

### Verification summary

- typecheck: PASS
- eslint: PASS (0 warnings)
- build: PASS
- unit (`test:run`): PASS — 121 files passed / 2 skipped; 792 tests passed / 19 skipped
- `test:s23-e2e`: PASS — side panel (12 checks, 9 screenshots), real `content.js` on a local test page (refs, context, selection, inspect, click, type, select, scroll, password guard), Settings + HKCU native host round-trip
- regression: `test:s16-e2e` 5/5 + hygiene; `test:s16-3-3-e2e` 5/5 + Phase B; `test:s21-e2e` 8/8 + Phase B + hygiene — all exit 0
- `package-skein.mjs`: exit 0 — setup `fa2a9978dbb11053d3cef1729ce0e02fa0cf163e52e041e309ceec0c4c5cf322`, portable `a5cf0ba6a30d23758ae805fc6929cc446a30e93d03b030107858650aead3dc53`, copied to `skein-runs/s23-verify/` with `SHA256SUMS.txt`
- `smoke-installed.mjs`: exit 0 — live NVIDIA NIM task 4759 ms, 18 bundled MCP servers from the install dir, S21 browser MCP/skill/toggle, clean uninstall, 0 new shortcuts; cold start max 1805 ms (3500), main+renderer max 233 MB (400), idle CPU max 2.3% (5%)
- git status clean; no push, no GitHub Release.

### Manual Chrome/Edge smoke (Bbotirov)

1. `Settings → Computer use` → enable **Enable Browser Connector** → **Install native host**.
2. Open `chrome://extensions` / `edge://extensions`, enable **Developer mode**, **Load unpacked** → choose `ui/desktop/resources/browser-companion/dist` (or the packaged `<Skein>/resources/browser-companion/dist`; **Copy extension folder** copies the path).
3. Confirm **Skein Browser Connector 1.0.0** is loaded with ID `gogomfoklfffplkilfddhncghhlgmcln`; open the Skein side panel.
4. Press **Generate pairing code** in Settings and enter it in the panel → **Pair**; the panel shows “Skein: connected” and Settings lists the browser.
5. On a regular https page: ask about the page, select text → **Ask about selection**, open **Open tabs**, ask to search the web and open the best result (Sources → click a chip).
6. Ask to click a button / fill a form: first a site permission prompt, then a confirmation for submit/payment/password; verify Action Log in the panel and Settings.
7. Press **Stop** during an answer; press **Revoke pairing** in Settings → the panel shows “Pairing revoked”.
8. **Remove native host** removes the HKCU keys; the extension can be removed in `chrome://extensions` without leaving anything in Skein.

### Known exclusions

See `docs/KNOWN-EXCLUSIONS.md` §43: no CDP/debugger, history/downloads/clipboardRead/management/WebMCP/custom script/file upload; no cloud sharing; no automatic extension install; Windows-only native host; simplified a11y snapshot; manual Chrome smoke is performed by Bbotirov.
