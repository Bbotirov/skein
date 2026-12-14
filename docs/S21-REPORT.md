# S21 Report — Встроенный браузер агента (`Built-in browser`) / Shift Report (RU + EN)

Автор / Author: `Bbotirov`  
Дата / Date: `2026-12-14`  
Ветка / Branch: `main` (база / base: `e7de507` → закрытие / close: см. `git log`)

---

## Русская часть

### 1. Цель смены и итог

Внедрён изолированный встроенный Chromium-браузер агента в правом доке `Skein` (по образцу Qoder):

- Агент самостоятельно открывает, читает, кликает, вводит текст, прокручивает и делает скриншоты-доказательства без триггера системного `computer-use` HUD/рамки.
- Пользователь работает в том же живом `WebContentsView` (адресная строка, Back/Forward/Reload, до 5 вкладок, перехват `takeover`, `Open in external browser`, `Open in Preview`).
- Доведён до стандарта UI (hover/focus/active/disabled, тултипы, Esc-цепочка дока, RU/EN, 4 темы в dark/light, ширины `1440 px` и `1180 px`, empty/loading/error/downloading).
- Полный регресс `s16…s24`, сборка NSIS/portable + `SHA256SUMS.txt` в `Agent-Workspace\skein-runs\s21-verify\` и `smoke-installed.mjs` пройдены с кодом `0`.

### 2. Коммиты по блокам A–E

| Блок | Коммит | Содержание |
|---|---|---|
| A | `4f88cd8` | Встроенный `WebContentsView` (`persist:skein-inapp-browser`), `InAppBrowserHost`, `BrowserPanel` в `RightDock` (до 5 вкладок, Back/Forward/Reload, адресная строка, `takeover`, адаптивный drawer при `< 1400 px`), шорткат `Ctrl+Shift+B`, кнопка в `TitleBar` и `Tools`, выключение `computer-use` HUD для `browser*`. |
| B | `e41ce01` | Локальный HTTP-мост `InAppBrowserBridgeServer` (`127.0.0.1:0`, 32-байтный Bearer-токен с TTL 24 ч в `browser-bridge.json`), stdio MCP-сервер `browser` (`browser-mcp.mjs`, `browser-core.mjs`: 13 инструментов), карточка артефакта `BrowserScreenshotArtifact` в ленте ответа, стартовый скилл `skein-browser`. |
| C | `7c9cff5` | Страница настроек `Settings → Built-in browser` (`allowAgent`, `useForTerminalLinks`, `allowDownloads`, `Clear browsing data` с подтверждением), блокировка `file://` и скачиваний по умолчанию, подтверждение внешних схем (`mailto:`, и т. п.), `DevTools` отключён в packaged-сборке, индекс поиска настроек (22 экрана, 504 записи). |
| D | `627e038` | Unit-тесты (`shared/__tests__/inAppBrowser.test.ts` + `qoderBridge/__tests__/inAppBrowser.test.ts`), E2E-набор `scripts/e2e-s21.mjs` (`test:s21-e2e`: 8 сценариев + Phase B + гигиена ярлыков), скриншоты `docs/shots/S21-01..07`, исправления детального UI-прохода. |
| E | `f400613` + финальный `docs(s21)` | Сужение `{ preferInApp: true }` только на ссылки терминала и чата (чтобы клики по внешним веб-источникам в доке/инлайн-чипах открывали системный браузер), обновление `e2e-s16-3-3.mjs` под 4-ю карточку Tools, проверки в `package-skein.mjs` и `smoke-installed.mjs`, отчёты, `STATUS.md`, `KNOWN-EXCLUSIONS.md`, `DEAD-BUTTONS-AUDIT.md`, `S22-HANDOFF.md`. |

### 3. Архитектура и ключевые файлы

- **Главный процесс и изоляция:**
  - `ui/desktop/src/shared/inAppBrowser.ts` — типы DTO, `BROWSER_MAX_TABS=5`, `BROWSER_PARTITION='persist:skein-inapp-browser'`, валидация URL (`validateBrowserUrl`, запрет `file://`, нормализация `localhost:port` и домена без схемы), определение внешних схем (`isExternalAppScheme`), санитайзинг имён скачиваний, форматирование DOM-снапшота с refs (`@e1`, `@e2`, …).
  - `ui/desktop/src/qoderBridge/inAppBrowserHost.ts` — управление `WebContentsView`, очередью вкладок (вытеснение самой старой неактивной при `> 5`), синхронизацией границ и скрытием под модалками/меню, композитингом в `capturePage`, детектом `takeover` по `before-input-event` (клавиатура) и `input-event` (мышь/колесо), политикой `will-download` и `window.open` → новая вкладка, персистом `browser-tabs.json` и 13 методами автоматизации (`navigate`, `snapshot`, `read`, `click`, `type`, `press`, `scroll`, `back`, `forward`, `reload`, `screenshot`, `tabs`, `close`).
  - `ui/desktop/src/qoderBridge/inAppBrowserServer.ts` — локальный JSON HTTP-мост с проверкой Bearer-токена, TTL 24 ч и динамической проверкой `settings.inAppBrowser.allowAgent` (HTTP 403 при отключении в настройках).
- **MCP и скилл:**
  - `ui/desktop/resources/mcp-servers/browser/browser-mcp.mjs`, `browser-core.mjs` — 13 stdio-инструментов (`browser_navigate`, `browser_snapshot`, `browser_read`, `browser_click`, `browser_type`, `browser_press`, `browser_scroll`, `browser_back`, `browser_forward`, `browser_reload`, `browser_screenshot`, `browser_tabs`, `browser_close`).
  - `ui/desktop/resources/starter-skills/browser/skein-browser/SKILL.md` — правила безопасной работы, цикл `navigate → snapshot → action → read/screenshot`.
- **UI и настройки:**
  - `ui/desktop/src/renderer/components/dock/BrowserPanel.tsx`, `RightDock.tsx`, `WorkspaceToolsButtons.tsx`, `BrowserScreenshotArtifact.tsx`.
  - `ui/desktop/src/renderer/settings/BuiltInBrowserSettingsPanel.tsx`.
  - `ui/desktop/src/shared/computerUse.ts` (`classifyComputerTool` возвращает `null` для `browser*` — без desktop HUD/рамки).

### 4. Детальный UI-проход: найденные и исправленные шероховатости

| Найдено при проходе (1440 / 1180 px, 4 темы, RU/EN) | Исправление |
|---|---|
| Полоса из 5 вкладок с фиксированным `min-width: 84px` вылезала за границы панели. | Переведено на `flex: 1 1 0; min-width: 44px; max-width: 172px;` (`.br-tab`), все 5 вкладок помещаются в узком доке `1180 px` без сдвига. |
| В `BuiltInBrowserSettingsPanel.tsx` у `<Toggle>` передавался `data-testid` вместо пропса `testId`. | Заменено на `testId="settings-browser-*"`. |
| На экране `Settings` плавающий `BrowserPanel` перекрывал настройки встроенного браузера. | Плавающий `BrowserPanel` скрыт на `activeView === 'settings'` (сам state/вкладки сохраняются). |
| Нижние правые тосты (`.qv-toasts`) перекрывали `WebContentsView` и композер при открытом браузере. | При открытой панели браузера тосты поднимаются по центру сверху (`top: 54px; left: 50%`). |
| `compositeIntoWindowImage` через `NativeImage.resize()` раздувал снимок `WebContentsView` в 1.25× при масштабе дисплея Windows 125% из-за 1px DIP-округления. | Заменено прямым побайтовым копированием строк BGRA/RGBA-буфера с использованием реального масштаба пиксельного буфера (`bufScale`). |
| Cleanup в `useEffect` `BrowserPanel` вызывал `setBounds(null, false)` при каждом обновлении метаданных вкладок. | Отсоединение `WebContentsView` оставлено строго на размонтирование компонента (`unmount`). |
| `validateBrowserUrl` воспринимал `localhost:5173/docs` как неизвестную внешнюю схему `localhost:`. | `LOCAL_HOST_RE` и `BARE_DOMAIN_RE` проверяются раньше `SCHEME_RE`. |
| Перехват всех `APP_OPEN_EXTERNAL` ломал сценарии внешнего браузера для карточек Sources/Recap (`e2e-s16-3-2`, `e2e-s18`). | Добавлен флаг `{ preferInApp: true }` только в `TerminalPanel.tsx` и `MarkdownContent.tsx`. |

Остаточное визуальное наблюдение (честная фиксация): при первичном автооткрытии новой панели агентом до монтирования `BrowserPanel` при масштабе дисплея Windows 125% первый моментальный композитный кадр (`S21-03`/`S21-04`) может иметь лёгкое масштабирование внутри `WebContentsView` до первого resize/повторной навигации; при открытой панели (`S21-01`/`02`/`06`/`07`) рендер строго 1:1.

### 5. Проверки и полный регресс (`s16…s24`)

Команды запущены в окружении Windows (PowerShell 5.1, `C:\Program Files\Git\usr\bin` в `PATH` для hook-тестов с `sh -c`; для `vitest` переменная `GOOSE_BINARY` не задаётся, для `test:s*-e2e` задаётся `ui\desktop\src\bin\goose.exe`).

| Проверка | Статус | Результат / метрики | Относительно финальной правки кода (`f400613`) |
|---|---|---|---|
| `pnpm run typecheck` | PASS (exit `0`) | 0 ошибок TypeScript | После |
| `pnpm exec eslint "src/**/*.{ts,tsx}" --max-warnings 0 --no-warn-ignored` | PASS (exit `0`) | 0 ошибок, 0 предупреждений | После |
| `pnpm run build` | PASS (exit `0`) | main + preload + renderer собраны | После |
| `pnpm run test:run` (`vitest`) | PASS (exit `0`) | 117 passed \| 2 skipped (119) файлов, 769 passed \| 19 skipped (788) тестов | После |
| `pnpm run test:s21-e2e` | PASS (exit `0`) | 8 сценариев + Phase B + гигиена ярлыков, скриншоты `S21-01..07` | После |
| `pnpm run test:s16-e2e` | PASS (exit `0`) | 5 сценариев + гигиена | До правки `preferInApp` (`openExternal` не используется) |
| `pnpm run test:s16-2-e2e` | PASS (exit `0`) | 8 сценариев + Phase B + гигиена | До правки `preferInApp` (`openExternal` не используется) |
| `pnpm run test:s16-31-e2e` | PASS (exit `0`) | 2 сценария + Phase B + гигиена | До правки `preferInApp` (`openExternal` не используется) |
| `pnpm run test:s16-3-e2e` | PASS (exit `0`) | 8 сценариев + Phase B + гигиена | До правки `preferInApp` (`openExternal` не используется) |
| `pnpm run test:s16-3-2-e2e` | PASS (exit `0`) | 8 сценариев + Phase B + гигиена | После |
| `pnpm run test:s16-3-3-e2e` | PASS (exit `0`) | 5 сценариев + Phase B + гигиена (обновлено ожидание 4 карточек Tools) | После |
| `pnpm run test:s16-4-e2e` | PASS (exit `0`) | 10 сценариев + Phase B + гигиена | После |
| `pnpm run test:s17-e2e` | PASS (exit `0`) | 3 сценария + 5 циклов start/stop + гигиена | После |
| `pnpm run test:s17-models-e2e` | PASS (exit `0`) | 10 шагов + гигиена | После |
| `pnpm run test:s18-e2e` | PASS (exit `0`) | 12 сценариев + Phase B + Phase C + гигиена | После |
| `pnpm run test:s20-e2e` | PASS (exit `0`) | 11 сценариев + Phase B + гигиена | После |
| `pnpm run test:s24-e2e` | PASS (exit `0`) | Все сценарии s24/s25/s26 (повтор после 1px DPI-флейка высоты `173→174` в `pet-activity`) | После |
| `node scripts/package-skein.mjs` | PASS (exit `0`) | NSIS + portable.zip + `SHA256SUMS.txt` | После |
| `node scripts/smoke-installed.mjs` | PASS (exit `0`) | См. метрики ниже (`S21` встроенный браузер проверен в установленном приложении) | После |

#### Метрики `smoke-installed.mjs` (`%TEMP%\s17\smoke-installed.json`)

- Установка: `22 656 ms` → `C:\Users\user\AppData\Local\Programs\Skein` (`Skein · 1.0.0 · Bbotirov`), `12` проверенных файлов, все `3` нативных бинарника `node-pty` на месте.
- Холодный старт (3 запуска): `2020 ms`, `1260 ms`, `1152 ms` (макс. `2020 ms < 3500 ms` — OK).
- Память idle (`main + renderer`): `299 MB`, `389 MB`, `392 MB` (макс. `392 MB < 400 MB` — OK).
- CPU idle (от 1 ядра): `3.7%`, `4.6%`, `0.7%` (макс. `4.6% < 5%` — OK).
- Живой чат (NVIDIA NIM `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning`): ответ за `6989 ms`, 0 утечек ключа по скану `523` файлов.
- Проверка S21 в установленной сборке: `mcpRegistered: true`, `starterSkill: true`, `panelToggle: true`, всего 18 bundled MCP-серверов из `resources/`.
- Тихое удаление: `exeRemoved: true`, `appsEntryRemoved: true`, `userDataKept: true`, 0 посторонних ярлыков (`72 → 72`).

### 6. Артефакты сборки (`C:\Users\user\Desktop\Agent-Workspace\skein-runs\s21-verify\`)

| Файл | Размер (байты) | SHA-256 |
|---|---|---|
| `Skein-1.0.0-win32-x64-setup.exe` | `165823997` (`158.1 MB`) | `9182c9817edafbd7b8cc77472c9aa4a9038ad9853aab49aa6285de0d1ab7c744` |
| `Skein-1.0.0-win32-x64-portable.zip` | `241786524` (`230.6 MB`) | `75df86ca02639eebb93d6142062f4c86fa0b6988e2108d44639aa4076b72a9ef` |
| `SHA256SUMS.txt` | — | Содержит обе контрольные суммы (совпадение подтверждено `Get-FileHash`) |

---

## English Summary

Shift **S21** delivers an isolated built-in Chromium browser (`WebContentsView` under `persist:skein-inapp-browser`) inside `RightDock` alongside the agent and terminal, modeled on Qoder's in-app browser workflow:

- **Block A (`4f88cd8`)**: `InAppBrowserHost` and `BrowserPanel` in `RightDock` supporting Back/Forward/Reload, address bar, up to 5 tabs (FIFO eviction of oldest inactive tab), `Ctrl+Shift+B` shortcut, TitleBar/Tools/Preview switches, user takeover detection (`before-input-event` + `input-event`), responsive `< 1400 px` floating drawer, and suppression of `computer-use` HUD/mint border for `browser*` tools.
- **Block B (`e41ce01`)**: Local loopback HTTP bridge (`InAppBrowserBridgeServer` with 32-byte hex Bearer token and 24h TTL in `browser-bridge.json`), stdio `browser` MCP (`browser-mcp.mjs` / `browser-core.mjs` implementing all 13 tools: `navigate`, `snapshot`, `read`, `click`, `type`, `press`, `scroll`, `back`, `forward`, `reload`, `screenshot`, `tabs`, `close`), `BrowserScreenshotArtifact` card in chat, and the `skein-browser` starter skill.
- **Block C (`7c9cff5`)**: `Settings → Built-in browser` panel (`allowAgent` enforced dynamically on HTTP bridge, `useForTerminalLinks`, opt-in `allowDownloads` into `<workspace>/downloads`, `Clear browsing data` with confirmation), `file://` block, external protocol confirmation, and DevTools disabled in packaged builds.
- **Block D (`627e038`)**: Unit tests (`inAppBrowser.test.ts` in `shared/` and `qoderBridge/`), `scripts/e2e-s21.mjs` (`test:s21-e2e`, 8 scenarios + Phase B restart persistence + shortcut hygiene), screenshots `docs/shots/S21-01..07`, and UI polish fixes (5-tab flex sizing, Settings `Toggle` `testId`, hiding floating panel on Settings, top-center toast placement, 125% DPI buffer compositing, unmount-only `WebContentsView` detach, `localhost:port` URL normalization).
- **Block E (`f400613` + `docs(s21)`)**: Scoped `{ preferInApp: true }` link routing strictly to chat Markdown & Terminal links so external source chips/dock pages preserve system browser behavior; updated Tools popover assertion (`e2e-s16-3-3.mjs`), NSIS packaging verification (`package-skein.mjs`), and installed smoke check (`smoke-installed.mjs`).
- **Verification**: `typecheck`, `eslint`, `build`, `vitest run` (`117` passed / `2` skipped files; `769` passed / `19` skipped tests), all S21 + regression E2E suites (`s16…s24`), `package-skein.mjs`, and `smoke-installed.mjs` (cold start max `2020 ms`, idle RAM max `392 MB`, idle CPU max `4.6%`, `0` key leaks across `523` files) exited `0`. Release binaries copied to `C:\Users\user\Desktop\Agent-Workspace\skein-runs\s21-verify\`.
