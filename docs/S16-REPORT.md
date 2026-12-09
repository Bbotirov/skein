# Отчёт S16-1: Qoder (vibe) UI на оболочке Goose Desktop v1.62.0

Дата: 2026-12-09  
Автор: `Bbotirov`  
Репозиторий: `C:\Users\user\Desktop\Agent-Workspace\qoder-goose-shell`  
Базовый проект (upstream): `aaif-goose/goose` (тег `v1.62.0`, лицензия **Apache-2.0**)

---

## 1. Цель этапа и архитектура

На смене **S16-1** прекращено развитие собственного агентского движка в `qoder-vibe-app` (оставлен нетронутым как источник UI и fallback). В новом репозитории объединены:

1. **Оболочка и агентский runtime — Goose Desktop `v1.62.0`**:
   - Electron + `gooseServe.ts` поднимает `goose.exe` (`C:\Users\user\.local\bin\goose.exe`, дубликат в gitignored `ui/desktop/src/bin/goose.exe`) по ACP WebSocket + REST `/status`.
   - Агентская логика (сессии, tool calls, permissions, стриминг, расширения/MCP, провайдеры) выполняется исключительно внутри `goose.exe`.
2. **Пользовательский интерфейс — портированный UI Qoder (vibe)**:
   - Из `qoder-vibe-app` перенесены **только** `src/renderer/**` (57 файлов), чистые типы `src/shared/**` (13 файлов), ассеты `resources/branding/**` (11 файлов) и `resources/pet/**` (105 файлов).
   - Модули старого `src/main/**`, `src/preload/**`, `src/main/engine/**` и `resources/computer-use/**` **не переносились**.
3. **Тонкий адаптер `window.qoder`** (`ui/desktop/src/qoderBridge/` + `src/preload.ts`):
   - `acpHost.ts` — подключение к локальному Goose ACP WebSocket (`createWebSocketStream` из `@agentclientprotocol/sdk`, `GooseExtClient` из `@aaif/goose-acp-client`), приём `session/update` и `session/request_permission`.
   - `eventTranslator.ts` — маппинг событий Goose ACP (`agent_thought_chunk`, `agent_message_chunk`, `tool_call`, `tool_call_update`, `usage_update`, `session/load` replay, permission options, `detectRiskLevel`, `isComputerControlTool`) в типы `src/shared/*` для Qoder React UI.
   - `providerConfig.ts` — подготовка изолированной конфигурации `GOOSE_PATH_ROOT` (UTF-8 **без BOM**): `config/config.yaml` (включённый `developer`, переключаемый `computercontroller`) и `config/custom_providers/custom_nvidia_nim.json` с `"api_key_env": "NVIDIA_API_KEY"`.
   - `uiStore.ts` — локальное хранение только UI-состояния (настройки темы/языка, список workspaces, метаданные сессий); секреты в файлы не записываются.
   - `registerBridge.ts` — IPC-обработчики `window.qoder.*`, делегирующие операции в `AcpHostClient` и `QoderUiStore`.
   - `computerUseBanner.ts` — менеджер оверлейных окон (§4a) для индикатора управления компьютером и плашки Companion Activity.

---

## 2. Индикатор управления ПК (§4a)

- Реализован в отдельном frameless/transparent `always-on-top` окне Electron (`BrowserWindow`, верхний край экрана по центру, `500×60`, `focusable: true`, `?surface=computer-use-banner`, компонент `ComputerUseBannerSurface.tsx`) с текстом **«Qoder (vibe) is using your computer · Esc to cancel»** и кнопкой `Cancel`.
- Активируется при появлении tool call с `isComputerControlTool(...) === true` (встроенный `computercontroller` или MCP-сервер `computer-use`), скрывается по завершении инструмента или завершении хода.
- Нажатие `Esc` в окне баннера или клик `Cancel` вызывает `window.qoder.computerUse.cancelActive()` -> ACP `session/cancel`. В smoke-тесте с mock MCP-инструментом `screen_capture` (задержка 12 с) отмена по `Esc` завершила ход за **1058 мс**.
- Параллельно в нижнем правом углу отображается окно Companion Activity (`392×82`, `?surface=companion`, `CompanionActivitySurface.tsx`) со строкой статуса **«Running · Tool call»**.
- Расширение `computercontroller` отображается в `window.qoder.mcp.list()` и переключается через `window.qoder.mcp.setEnabled(...)`.

---

## 3. Результаты проверок (после финальных правок кода)

| Проверка | Команда (из `ui/desktop`) | Результат |
| --- | --- | --- |
| TypeScript | `pnpm run typecheck` (`tsc --noEmit`) | Exit `0`, ошибок нет |
| Unit-тесты | `pnpm run test:run` (`vitest run`) | Exit `0`: **23 passed \| 2 skipped (25)** файлов, **171 passed \| 19 skipped (190)** тестов (включая `src/qoderBridge/__tests__/eventTranslator.test.ts` — 5/5, `src/renderer/__tests__/*` — 6/6) |
| Production build | `pnpm run build` (`build-goose-acp-client` + `scripts/build-all.mjs`) | Exit `0` (`main.cjs` `383.43 kB`, `preload.js` `26.00 kB`, renderer bundle собран) |
| Стоковый Goose GUI | `node scripts/smoke-stock-goose.mjs` | Exit `0` (`isManagedBackend: true`, корректный старт и завершение на Windows) |
| E2E Playwright-Electron | `pnpm run test:s16-e2e` (`scripts/e2e-s16.mjs`) | Exit `0`: все 5 сценариев пройдены, `0` `console.error`/`pageerror`, `0` остаточных `goose.exe` |

### Сценарии `scripts/e2e-s16.mjs`

1. **`boot`**: запуск встроенного UI Qoder на Goose ACP (`running: true`, `runningEngine: 'goose'`), проверка модалки «About Qoder» (`Goose Desktop v1.62.0`, `Apache-2.0`).
2. **`stream-nvidia`**: живой стриминг через NVIDIA NIM (`custom_nvidia_nim`, модель `nvidia/nemotron-3.5-lightning-30b-a3b`, ключ только из `process.env.NVIDIA_API_KEY`) — получен токен `S16_NVIDIA_STREAM_OK`.
3. **`tool-approval-abort`**:
   - В режиме `Ask every time`: вызов `Write` показан в `ApprovalBanner` -> клик `Allow once` -> файл `s16-write-ok.txt` создан в изолированном `GOOSE_PATH_ROOT/default-cwd` с содержимым `S16_GOOSE_WRITE_VERIFIED`;
   - Вызов `Bash` показан в `ApprovalBanner` -> клик `Deny` -> маркер `s16-shell-denied.txt` **не** создан;
   - Медленный SSE-поток остановлен кнопкой `Stop` -> сервер зафиксировал обрыв соединения (`abortObserved === true`).
4. **`computer-use-banner`**: проверено чтение/переключение `computercontroller` через `window.qoder.mcp`, вызов `computer-use__screen_capture` (через `scripts/mock-computer-use-mcp.mjs`, без воздействия на ОС) поднял зелёный `always-on-top` баннер и Companion Activity (`Running · Tool call`), нажатие `Esc` на баннере отменило выполнение за `1058 мс`.
5. **`restart`**: повторный запуск Electron на том же `GOOSE_PATH_ROOT` + `QODER_USER_DATA_DIR` показал сохранённые сессии в `Sidebar`, клик по сессии восстановил транскрипт через `session/load`, follow-up запрос `S16_FOLLOWUP_TEST` получил ответ `S16_FOLLOWUP_CONFIRMED`.

---

## 4. Скриншоты (`docs/shots/`)

| Файл | Сценарий | Что подтверждает |
| --- | --- | --- |
| `docs/shots/S16-00-stock-goose.png` | Блок 1 | Запуск стокового Goose Desktop v1.62.0 на Windows |
| `docs/shots/S16-01-qoder-ui-home.png` | `boot` | Стартовый экран Qoder (vibe) в оболочке Goose, выбрана модель `nvidia/nemotron-3.5-lightning-30b-a3b` |
| `docs/shots/S16-02-nvidia-stream.png` | `stream-nvidia` | Живой ответ NVIDIA NIM `S16_NVIDIA_STREAM_OK` и индикатор контекста |
| `docs/shots/S16-03-approval-banner.png` | `tool-approval-abort` | Подтверждение `Write` в `ApprovalBanner` (`Allow once` / `Deny`) |
| `docs/shots/S16-04-tools-done.png` | `tool-approval-abort` | Итог по инструментам: `Write` выполнен (`613ms`), `Bash` отклонён, поток прерван (`Generation stopped by user.`) |
| `docs/shots/S16-05-computer-use-banner.png` | `computer-use-banner` | Отдельное зелёное окно `«Qoder (vibe) is using your computer · Esc to cancel»` |
| `docs/shots/S16-06-companion-activity.png` | `computer-use-banner` | Плашка Companion Activity со статусом `Running · Tool call` |
| `docs/shots/S16-07-restart-sessions.png` | `restart` | Список сессий в `Sidebar` после рестарта, восстановленная история и новый ответ |

---

## 5. Безопасность, изоляция и лицензирование

- **Изоляция**: в тестах использовались `GOOSE_PATH_ROOT`, `GOOSE_DISABLE_KEYRING=1` и `--user-data-dir`; пользовательские директории `%APPDATA%\Block\goose`, `~/.config/goose` и репозиторий `qoder-vibe-app` не изменялись (проверено автоснимками до/после и `git status`).
- **Секреты и кодировка**: `NVIDIA_API_KEY` считывается только из переменной окружения; в `custom_nvidia_nim.json` сохраняется лишь имя переменной (`"api_key_env": "NVIDIA_API_KEY"`). Все конфиги Goose записываются в UTF-8 **без BOM**.
- **Apache-2.0**: сохранены корневой `LICENSE`, добавлен `THIRD_PARTY_NOTICES.md`, атрибуция добавлена в окно «About Qoder» (`Powered by Goose Desktop v1.62.0 (Apache-2.0)`).

---

## 6. Отложено на S16-2

- Адаптация вторичных экранов к backend-механизмам Goose: `QBot` -> Goose recipes/subagents, `Memory` / `Rules` / `Skills` / `Agents` / `Automations` (поверх `goose schedule` и `.goosehints`/recipes).
- Реальный вызов AppShot / OS computer-use с пользовательского рабочего стола (поверх проверенного в S16-1 контура `computercontroller` / MCP и зелёного баннера `Esc to cancel`).
- Полноценный Settings import/diagnostics и упаковка установщика (`electron-forge make`).
