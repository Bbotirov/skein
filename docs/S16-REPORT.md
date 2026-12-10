# Отчёт S16-1 / S16-2 / S16-3 / S16-3.1: Skein / Qoder (vibe) UI на оболочке Goose Desktop v1.62.0

Дата: 2026-12-10  
Автор: `Bbotirov`  
Репозиторий: `C:\Users\user\Desktop\Agent-Workspace\qoder-goose-shell`  
Базовый проект (upstream): `aaif-goose/goose` (тег `v1.62.0`, лицензия **Apache-2.0**)

---

## 1. Итоги S16-1 (кратко)

На смене **S16-1** UI Qoder (vibe) (`src/renderer/**`, чистые типы `src/shared/**`, `resources/branding/**`, `resources/pet/**`) перенесён поверх **Goose Desktop v1.62.0** и связан с `goose.exe` через тонкий мост `window.qoder` (`src/qoderBridge/*` + `src/preload.ts`) по ACP WebSocket (`AcpHostClient`), с отдельным `always-on-top` окном управления ПК **«Qoder (vibe) is using your computer · Esc to cancel»** и Companion Activity. Регрессия S16-1 (`test:s16-e2e`, 5/5) стабильно проходит и на S16-2.

---

## 2. Архитектура и функциональность, реализованные в S16-2

Все новые возможности встроены в тонкий мост `ui/desktop/src/qoderBridge/` и портированный UI без переноса старого движка из `qoder-vibe-app`:

1. **Сессии и Fork (`da41d1d`)**:
   - В `AcpHostClient` (`ui/desktop/src/qoderBridge/acpHost.ts`) и `registerBridge.ts` подключён `session/fork`.
   - Кнопка Fork в `TaskHeader.tsx` и контекстном меню `TaskContextMenu.tsx` создаёт ответвление от текущей сессии без потери исходной истории; `rename`, `delete` и переключение сессий в `Sidebar.tsx` полностью синхронизированы.

2. **Модели, настройки и строгий 1:1 `thinking_effort` (`69c6be2`)**:
   - Реализован `ui/desktop/src/qoderBridge/effortMapping.ts` и юнит-тест `src/qoderBridge/__tests__/effortMapping.test.ts` (4/4): допустимые значения `off`, `low`, `medium`, `high`, `max` маппятся **строго 1:1** в ACP `session/set_config_option` (`thinking_effort`). Варианты `maximum`/`extraHigh` полностью удалены; список опций берётся из ACP config options, а если модель не поддерживает эффорт — пилюля в `Composer.tsx` честно отображает «Недоступно».
   - `ManageModelsModal.tsx` и подмножество Settings (`models`, providers/BYOK, permission modes, appearance, agent) синхронизируются с Goose без сохранения ключей на диск; добавлен deny-лист опасных shell-команд (`eventTranslator.ts`).

3. **MCP-менеджер (`Extensions → Connectors`) и дефолтные MCP (`59716e8`, `bd77fd8`)**:
   - В `providerConfig.ts` и `McpConnectorsPanel.tsx` настроено чтение/включение/добавление/удаление/просмотр тулов и логов серверов в изолированном `GOOSE_PATH_ROOT/config/config.yaml` (UTF-8 без BOM).
   - Дефолтно сконфигурированы `web-search` (`ui/desktop/resources/mcp-servers/web-search-mcp.mjs`, DuckDuckGo без ключа), `fetch` (`ui/desktop/resources/mcp-servers/fetch-mcp.mjs`), `playwright` и `context7`.
   - Для keyless запуска `web-search` и `context7` поле `env_keys` оставлено пустым (`env_keys: []`), чтобы Goose не отклонял старт расширения из-за отсутствующего опционального секрета.

4. **Skills Host и курированный стартовый набор §7.3 (`6176728`, `bd77fd8`)**:
   - Реализован `ui/desktop/src/qoderBridge/skillsHost.ts` + юнит-тесты `skillsHost.test.ts` (3/3): хранение в `<dataDir>/skills/<pack>/<skill>/SKILL.md`, чтение проектных скиллов, синхронизация активных скиллов в изолированный `GOOSE_PATH_ROOT/config/skills/` для встроенного `load_skill` в Goose.
   - Упакован курированный набор §7.3 (`ui/desktop/resources/starter-skills/**`, **36 скиллов** в пакетах `backend`, `frontend`, `infra`, `quality`, `superpowers`, без видео/анимационных и лишних скиллов).
   - В `SecondaryViews.tsx` (`Extensions → Skills`) работают поиск, фильтр по пакетам, предпросмотр `SKILL.md`, создание, импорт папки и переключение активности; при возврате на вкладку `Skills` список обновляется актуальным состоянием.

5. **Memory UI + встроенное расширение Goose `memory` (`63d8a61`)**:
   - В `config.yaml` включено встроенное расширение `memory`.
   - Реализован `ui/desktop/src/qoderBridge/memoryHost.ts` + `memoryHost.test.ts` (2/2) и UI Memory в `KnowledgeSettingsPanels.tsx`: создание, редактирование, удаление и поиск записей Global/Project в совместимом с Goose формате `<category>.txt` (UTF-8 без BOM).

6. **Todo-панель в чате (`904e778`, `bd77fd8`)**:
   - В `config.yaml` включено встроенное расширение Goose `todo` (`todo__todo_write`).
   - Реализован `ui/desktop/src/qoderBridge/todoParser.ts` + `todoParser.test.ts` (4/4), трансляция live-обновлений и replay при `session/load`/`session/fork` в `IPC_CHANNELS.TODOS_UPDATE`, компонент `TodoPlanPanel.tsx` в `ChatView.tsx` и секция Plan в `RightDock.tsx` (с зафиксированным `EMPTY_TODOS` селектором под React 19 / Zustand v5).

7. **`ask_user` MCP + `AskUserModal` + ACP Elicitation (`a69c6f1`)**:
   - Добавлен stdio MCP-сервер `ui/desktop/resources/mcp-servers/ask-user-mcp.mjs`, зарегистрированный по умолчанию в `getSessionMcpServers()` для всех сессий (`newSession`, `loadSession`, `forkSession`).
   - Локальный loopback HTTP callback-сервер (`ui/desktop/src/qoderBridge/askUserServer.ts` + `askUserServer.test.ts`) на `127.0.0.1:0` с одноразовым Bearer-токеном передаёт вопрос от инструмента `ask_user__ask_user` в `AskUserModal.tsx` (и обрабатывает `createElicitation` в `acpHost.ts`), возвращая выбор/свой ответ пользователя или отмену обратно в Goose без угадывания.

8. **`AGENTS.md` и глобальные правила Skein (`7fc98c9`)**:
   - Реализован `ui/desktop/src/qoderBridge/rulesHost.ts` + `rulesHost.test.ts` (2/2): чтение `<dataDir>/rules/AGENTS.md` (UTF-8 без BOM) и проектных `AGENTS.md`, `.goosehints`, `.qoder/AGENTS.md`.
   - Правила инъектируются в активную сессию Goose через ACP `_goose/unstable/session/system-prompt/set` (`mode: 'append'`, ключ `skein_rules`) и редактируются в `KnowledgeSettingsPanels.tsx` (`Agent Rules (AGENTS.md)`).

9. **Чистка мёртвых кнопок и аудит (`c33ac52`)**:
   - Удалены тост-заглушки, элементы Voice, входные точки облачных разделов и QBot.
   - Составлены [docs/DEAD-BUTTONS-AUDIT.md](./DEAD-BUTTONS-AUDIT.md) и [docs/KNOWN-EXCLUSIONS.md](./KNOWN-EXCLUSIONS.md).
   - Проверка `rg -n "ready in|coming soon|not implemented|voiceUnavailable|localModeHiddenHint|S5\+" ui/desktop/src/renderer` даёт **0 совпадений**.

---

## 3. Результаты проверок (после финальных правок кода)

| Проверка | Команда (из `ui/desktop`) | Результат |
| --- | --- | --- |
| TypeScript | `pnpm run typecheck` (`tsc --noEmit`) | Exit `0`, **0 ошибок** |
| Unit-тесты | `pnpm run test:run` (`vitest run`) | Exit `0`: **`29 passed \| 2 skipped (31)`** файлов, **`187 passed \| 19 skipped (206)`** тестов (все новые тесты S16-2 в `src/qoderBridge/__tests__/*` пройдены: `effortMapping` 4/4, `skillsHost` 3/3, `memoryHost` 2/2, `todoParser` 4/4, `rulesHost` 2/2, `askUserServer` 1/1, `eventTranslator` 5/5) |
| Production build | `pnpm run build` (`build-goose-acp-client` + `scripts/build-all.mjs`) | Exit `0` |
| Регрессия S16-1 | `pnpm run test:s16-e2e` (`scripts/e2e-s16.mjs`) | Exit `0`: **5/5** сценариев (живой NVIDIA NIM `S16_NVIDIA_STREAM_OK`, Write/Bash permissions + Abort, `computer-use` баннер + `Esc` за `1440 мс`, рестарт `session/load`), `0` ошибок консоли, `0` остаточных `goose.exe` |
| E2E S16-2 | `pnpm run test:s16-2-e2e` (`scripts/e2e-s16-2.mjs`) | Exit `0`: **8/8** сценариев + Phase B restart persistence, UTF-8 без BOM, нетронутые `%APPDATA%\Block\goose`, `~/.config/goose` и `qoder-vibe-app`, `0` ошибок консоли, `0` остаточных `goose.exe` |

### Сценарии `scripts/e2e-s16-2.mjs`

1. **`session-fork-rename-delete`**: переименование родительской задачи в `Parent Renamed`, клик Fork (`Fork: Parent Renamed`), отправка `S16_2_FORK_ONLY` только в форк и проверка изоляции от родителя, переключение без потери истории, удаление временной сессии.
2. **`effort-and-settings`**: проверка 1:1 значений пилюли `thinking_effort` (без `maximum`/`extraHigh`, честное отображение допустимых опций или `Unavailable`), отображение `E2E Mock OpenAI` + `NVIDIA NIM` (`ENV:NVIDIA_API_KEY`) в `Settings → Models`.
3. **`mcp-echo-via-goose`**: проверка дефолтного набора коннекторов (`web-search`, `fetch`, `playwright`, `context7`, `memory`, `todo`), добавление MCP-сервера `echo` (`scripts/mock-echo-mcp.mjs`) через UI, вызов `echo__echo` реальным `goose.exe` (`ECHO_ROUNDTRIP_OK:S16-2-PING`), удаление коннектора.
4. **`skills-load`**: проверка курированного стартового набора §7.3 (без исключённых `gflow`, `dan-koe`, `subtitle-studio`, `zach-d-films`, `low-poly`), импорт папки `demo-e2e-skill`, поиск и предпросмотр в UI, вызов `load_skill` внутри `goose.exe` (`SKILL_LOADED_VERIFIED`).
5. **`memory-persist`**: создание/редактирование/удаление Global & Project памяти в UI + вызов `memory__remember_memory(is_global: false)` со стороны `goose.exe` + проверка сохранения после полного перезапуска Electron (Phase B).
6. **`todo-panel`**: вызов `todo__todo_write` со стороны `goose.exe`, отображение `Task plan 1 / 3` (`completed`, `in_progress`, `pending`) в `TodoPlanPanel`.
7. **`ask-user-modal`**: вызов `ask_user__ask_user` со стороны `goose.exe`, появление модалки `AskUserModal` («Deploy target»), выбор `Option Beta`, отправка и возобновление генерации (`ASK_USER_CONFIRMED:Option Beta`).
8. **`agents-md-rules`**: создание проектного `AGENTS.md` и сохранение глобальных правил в UI, проверка попадания обоих маркеров (`SKEIN_GLOBAL_RULE_99`, `SKEIN_PROJ_RULE_42`) в system prompt `goose.exe` (`RULES_VERIFIED_BOTH`) и сохранение после рестарта (Phase B).

---

## 4. Скриншоты (`docs/shots/`)

### Новые скриншоты S16-2 (проверены визуально)

| Файл | Сценарий | Что подтверждает |
| --- | --- | --- |
| [S16-2-01-session-fork.png](./shots/S16-2-01-session-fork.png) | `session-fork-rename-delete` | Форк `Fork: Parent Renamed` в `Sidebar` и `TaskHeader`, сохранённое сообщение родителя и сообщение форка, тост `Session forked` |
| [S16-2-02-effort-settings.png](./shots/S16-2-02-effort-settings.png) | `effort-and-settings` | Раздел `Settings → Models` (`E2E Mock OpenAI`, `NVIDIA NIM (ENV:NVIDIA_API_KEY)`), чистый сайдбар настроек без облачных/голосовых заглушек |
| [S16-2-03-mcp-manager.png](./shots/S16-2-03-mcp-manager.png) | `mcp-echo-via-goose` | Экран `Extensions → Connectors` с встроенными/MCP серверами (`developer`, `memory`, `todo`) и статусом подключённых инструментов |
| [S16-2-04-skills-ui.png](./shots/S16-2-04-skills-ui.png) | `skills-load` | Экран `Extensions → Skills` (`37 / 37`), фильтры по пакетам, поиск и предпросмотр `SKILL.md` (`demo-e2e-skill`) |
| [S16-2-05-memory-ui.png](./shots/S16-2-05-memory-ui.png) | `memory-persist` | Раздел `Settings → Memory` с сохранёнными записями `global` (`global-rule-note`) и `project` (`project_facts: e2e s16-2`), плюс секция `Agent Rules (AGENTS.md)` |
| [S16-2-06-todo-panel.png](./shots/S16-2-06-todo-panel.png) | `todo-panel` | Вызов `todo__todo_write` и панель `Task plan 1 / 3` в `ChatView` (`Setup environment`, `Implement handler`, `Verify suite`) |
| [S16-2-07-ask-user-modal.png](./shots/S16-2-07-ask-user-modal.png) | `ask-user-modal` | Модалка `AskUserModal` поверх активного tool call `ask_user__ask_user` с вариантами `Option Alpha` / `Option Beta` и кастомным полем |
| [S16-2-08-agents-md-rules.png](./shots/S16-2-08-agents-md-rules.png) | `agents-md-rules` | Ответ `RULES_VERIFIED_BOTH`, подтверждающий инъекцию проектного `AGENTS.md` и глобальных правил в system prompt Goose |

### Регрессионные скриншоты S16-1 (обновлены финальным прогоном `test:s16-e2e`)

- `docs/shots/S16-01-qoder-ui-home.png`, `S16-02-nvidia-stream.png`, `S16-03-approval-banner.png`, `S16-04-tools-done.png`, `S16-05-computer-use-banner.png`, `S16-06-companion-activity.png`, `S16-07-restart-sessions.png`.

---

## 5. Безопасность, изоляция и выявленные нюансы Windows

- **Изоляция и секреты**: все E2E-прогоны выполнены в `.tmp-e2e-s16*` (`GOOSE_PATH_ROOT`, `GOOSE_DISABLE_KEYRING=1`, `--user-data-dir`), без модификации `%APPDATA%\Block\goose`, `~/.config/goose` и `qoder-vibe-app`. API-ключи считываются из env, конфигурация и правила пишутся в UTF-8 **без BOM**.
- **Нюанс 1 (Goose `memory` с `is_global: true` на Windows)**: встроенный инструмент `goose.exe` для `is_global: true` обращается к Windows Roaming `%APPDATA%\Block\goose\config\memory`, игнорируя `GOOSE_PATH_ROOT`. Локальный UI `memoryHost.ts` и проектная память `is_global: false` (`<cwd>/.goose/memory`) полностью изолированы и работают в рамках `GOOSE_PATH_ROOT`.
- **Нюанс 2 (YAML-фронтматтер скиллов и `env_keys`)**: парсер `serde_yaml` внутри `goose.exe` строго требует закавыченные `description:` в `SKILL.md` при наличии `: ` или кавычек (исправлено в `frontend/shadcn/SKILL.md` и `quality/verification-loop/SKILL.md`), а переменные в `env_keys` `config.yaml` считаются обязательными при старте MCP (для keyless `web-search`/`context7` использовано `env_keys: []`).

---

## 6. Передача смене S16-3

1. Интегрировать экран **Automations** (`AutomationsView.tsx`) с `goose schedule` / recipes (создание, cron-триггеры, ручной запуск и история).
2. Расширить **Agents / Worktrees / Git UI** поверх встроенных возможностей Goose (`delegate` / subagents, git worktrees).
3. Финализировать сборку дистрибутива под Windows (`electron-forge make`) и прогон реального AppShot / Windows UIA сценария вне mock-режима.

---

## 7. S16-3: что сделано (блоки A–H)

Дата: 2026-12-10. Все блоки встроены в тонкий мост `ui/desktop/src/qoderBridge/` и портированный UI; старый движок `qoder-vibe-app` не переносился (из него взят только DnD-каркас, репозиторий не менялся).

| Блок | Коммит(ы) | Итог |
| --- | --- | --- |
| A. Остатки заглушек | `af18f48` | **Automations**: свой планировщик в main (`AutomationsHost`: cron-парсер + таймер, тип «Every N minutes»), `Run now` и запуски по расписанию создают реальную сессию Goose через ACP (`session/new` → `session/prompt`); история со статусом, длительностью и итогом; `Keep device awake` через `powerSaveBlocker`; данные в `<dataDir>/automations/automations.json` сохраняются после рестарта. **Settings import**, **Hooks**, **профили Agents** и остатки **QBot** удалены вместе с IPC/типами/i18n (решения — `KNOWN-EXCLUSIONS.md` п. 10–12). `Settings → Network → Run diagnostics` теперь делает реальные проверки. Греп `scheduled for S16-2\|Scheduled for S16-2\|coming soon\|not implemented\|ready in S` по `ui/desktop/src` (с `-I`) — **0**. |
| B. Code-index | `b38a4e9` | stdio MCP `code-index` на `node:sqlite` (FTS5, BM25, сниппеты `path:line`), инструменты `search_code` / `index_status` / `reindex`; workspace сессии передаётся через `SKEIN_WORKSPACE`; игнор `.git`/`node_modules`/`dist`/`out`/бинарников >1 МБ, инкрементально по mtime; БД `<dataDir>/code-index/<hash>.sqlite`. Виден в `Extensions → Connectors`, выключается тумблером. `Workspace index` и `Code security` в настройках работают по реальному индексу. |
| C. Checkpoints | `976d808` | Теневой git `<dataDir>/checkpoints/<sessionId>/git` (GIT_DIR/GIT_WORK_TREE, проектный `.git` не трогается): снапшот перед prompt и перед write/edit/shell, debounce 3 с, ≤50 на сессию, `.env*` исключены. Меню задачи → Checkpoints: список (время, причина, файлы), Restore с подтверждением; файлы, созданные после чекпоинта, остаются. |
| D. Компакция и ретраи | `b2f15f2` | Авто-компакция — штатная у Goose 1.62 (`GOOSE_AUTO_COMPACT_THRESHOLD`, 0.8); свой summarizer не понадобился. Мост показывает «Context compacted» (авто и ручной `/compact` из меню задачи). Ретраи провайдера исполняет Goose (429/5xx, паузы ≈1/2/4 с, максимум 3, после первого токена — без ретрая); UI показывает «Retrying n/3» и итог. |
| E. Usage | `b6ebd00` | `<dataDir>/usage/usage.json` (атомарная запись, UTF-8 без BOM): токены, модель, провайдер, длительность, сессия на каждый ход чата и automations. `Settings → Usage`: итоги, фильтры по периоду и модели, разрезы по дню/модели/задаче; стоимость — только при заданной цене модели. |
| F. Processes | `d4a0dfc` | Трекер tool-call из ACP (`processTracker.ts`): секция «Processes» в RightDock — команда, статус, тикающая длительность, вывод (если ACP его прислал). Stop → подтверждение → `session/cancel`; Goose завершает дочерний shell. Мёртвый PID из UI удалён (ACP его не сообщает). |
| G. Вложения | `d35e11d` | Drop в Composer: изображения → ACP `image` (base64), текст/код → `resource_link` с абсолютным путём, PDF/DOCX → путь + MCP `docs-reader` (pdf-parse 1.1.1 + mammoth 1.8.0, свой `package.json`/lock, ставится при сборке, в рантайме сети нет). Лимит 20 МБ, ошибки не блокируют ввод. |
| H. Рабочий стол и HUD | `f8bdd03`, `f181964` | `computercontroller` включён по умолчанию в изолированном конфиге (разовая миграция). Свой Windows MCP `computer-use` на UI Automation (окна, запуск, чтение, ввод, клавиши, закрытие документа без сохранения, ожидание окна). HUD: на время управления регистрируется глобальный Esc → `session/cancel`. MCP-хелпер обрабатывает `notifications/cancelled` и завершает PowerShell вызова. |
| Финальные исправления | `9c857db` | Найдено регрессией S16-2 на финальной проверке (см. §9). |

Подробные таблицы «было → стало» по каждому экрану — в [DEAD-BUTTONS-AUDIT.md](./DEAD-BUTTONS-AUDIT.md), исключения — в [KNOWN-EXCLUSIONS.md](./KNOWN-EXCLUSIONS.md) (п. 10–13).

## 8. S16-3: результаты проверок (финальный код, коммит `9c857db`)

| Проверка | Команда (из `ui/desktop`) | Результат |
| --- | --- | --- |
| TypeScript | `pnpm run typecheck` | Exit `0`, **0 ошибок** |
| Unit-тесты | `pnpm run test:run` | Exit `0`: **37 passed \| 2 skipped (39)** файлов, **209 passed \| 19 skipped (228)** тестов. Новые файлы S16-3: `automationsHost`, `codeIndex`, `checkpointsHost`, `gooseSignals`, `usageStore`, `processTracker`, `docsReader`, `attachmentBlocks` |
| Production build | `pnpm run build` | Exit `0` (включая `npm ci` зависимостей `docs-reader`) |
| Регрессия S16-1 | `pnpm run test:s16-e2e` | Exit `0`: **5/5**, баннер computer-use + Esc за `3901 мс`, 0 ошибок консоли |
| Регрессия S16-2 | `pnpm run test:s16-2-e2e` | Exit `0`: **8/8** + Phase B, 0 ошибок консоли/страницы |
| E2E S16-3 | `pnpm run test:s16-3-e2e` (`scripts/e2e-s16-3.mjs`) | Exit `0`: **8/8 сценариев (A–H) + Phase B + hygiene**, 0 ошибок консоли/страницы, 0 остаточных `goose.exe`/`notepad.exe`/node-таймеров и MCP-процессов; `%APPDATA%\Block\goose`, `~/.config/goose` и `qoder-vibe-app` не изменены; папка состояния Notepad до и после прогона совпадает побайтно (сверка md5 всех файлов) |

Phase B (рестарт Electron) в S16-3 проверяет: расписания и история automations, keep-awake, usage и цены моделей сохраняются.

### Скриншоты S16-3 (`docs/shots/`)

| Файл | Что подтверждает |
| --- | --- |
| [S16-3-01-automations-history.png](./shots/S16-3-01-automations-history.png) | История запусков automation (run-now и по расписанию) со статусом и длительностью |
| [S16-3-02-automations-list.png](./shots/S16-3-02-automations-list.png) | Список automations, keep-awake |
| [S16-3-03-code-index-answer.png](./shots/S16-3-03-code-index-answer.png) | Ответ агента через `code-index__search_code` с `src/marker.ts:2` |
| [S16-3-04-code-index-connectors.png](./shots/S16-3-04-code-index-connectors.png) | `code-index` в Connectors с тумблером |
| [S16-3-05-checkpoints-list.png](./shots/S16-3-05-checkpoints-list.png) | Список чекпоинтов сессии |
| [S16-3-06-checkpoints-restored.png](./shots/S16-3-06-checkpoints-restored.png) | Результат Restore |
| [S16-3-07-compaction-auto.png](./shots/S16-3-07-compaction-auto.png) | Заметка «Context compacted (automatic)» после стресс-хода |
| [S16-3-08-retry-recovered.png](./shots/S16-3-08-retry-recovered.png) | «Retrying n/3» и восстановление после 429×2 |
| [S16-3-09-usage-dashboard.png](./shots/S16-3-09-usage-dashboard.png) | `Settings → Usage` с токенами и стоимостью по заданной цене |
| [S16-3-10-processes-running.png](./shots/S16-3-10-processes-running.png) | Running-процесс в RightDock |
| [S16-3-11-processes-stopped.png](./shots/S16-3-11-processes-stopped.png) | Процесс после Stop |
| [S16-3-12-dnd-chips.png](./shots/S16-3-12-dnd-chips.png) | Чипы вложений в Composer |
| [S16-3-13-dnd-answer.png](./shots/S16-3-13-dnd-answer.png) | Ответ агента по PNG/TXT/PDF |
| [S16-3-14-hud-notepad.png](./shots/S16-3-14-hud-notepad.png) | HUD поверх Notepad (оставлены только HUD и область документа, остальное закрашено) |
| [S16-3-15-hud-esc-cancelled.png](./shots/S16-3-15-hud-esc-cancelled.png) | Ход отменён по Esc |

## 9. S16-3: найденное по ходу и инциденты

- **Особенности Goose 1.62 по ACP.**
  - `resource_link` с `file://` Goose разворачивает в текст файла. PDF превращался в сырые байты, поэтому PDF/DOCX передаются путём и читаются через `docs-reader`.
  - Изображения Goose отбрасывает, если у custom-модели нет `supports_vision: true`. Теперь флаг берётся из возможности модели `vision`.
  - Builtin `computercontroller` не умеет управлять рабочим столом: у него только docx/pdf/xlsx. Отсюда свой MCP `computer-use`.
- **Инцидент с Notepad (исправлен, данные пользователя не потеряны).**
  - Что случилось: первая версия сценария H закрывала окно Notepad с несохранённой вкладкой. Win11 Notepad сохранил эту тестовую вкладку в своей сессии (`%LOCALAPPDATA%\Packages\Microsoft.WindowsNotepad_8wekyb3d8bbwe\LocalState`).
  - Как исправлено: перед ручной правкой сделана полная резервная копия (`Agent-Workspace\_tmp\notepad-state-backup-2026-12-10`). Затем удалён только файл тестовой вкладки, а `WindowState` возвращён к последней сессии пользователя. Вкладки и черновики пользователя на месте.
  - Как теперь работает сценарий: перед тестом проверяет, что Notepad закрыт, и снимает копию состояния. Вкладку закрывает через «Не сохранять» и только после подтверждения закрывает окно. Затем дожидается поздних файлов, которые Notepad пишет после выхода, и возвращает состояние побайтно.
  - Первые два полноэкранных HUD-снимка показали имена вкладок Notepad пользователя. Они удалены и в git не попадали. Новые снимки закрашивают всё, кроме HUD и документа.
- **Регрессия S16-2 на финальной проверке (`9c857db`).** Удаление сессии (`sessions:delete`) сразу после переключения на неё давало две ошибки:
  - `EPERM`: теневой git чекпоинта ещё держал файлы. Теперь `forget` ждёт цепочку снапшотов и удаляет каталог с повторами, без исключения.
  - `Session not found` от Goose: загрузка сессии ещё шла. Теперь delete ждёт незавершённый `sessions:load`, а `loadTask` молча пропускает ошибку уже удалённой задачи.
- **Нестабильность E2E S16-3 (под наблюдением).** Сбои за 4 полных прогона финального этапа:
  - Сценарий D: пункт меню `Compact context` иногда отсоединяется от DOM после хода на 600+ сообщений. Добавлен повтор открытия меню (до 3 попыток); в последнем зелёном прогоне он сработал со второй попытки.
  - Один раз Goose перестал писать лог посреди стресс-хода D (таймаут 300 с).
  - Один раз F не увидел running-процесс за 45 с после D.

  Отдельно и в связке D→E→F оба сценария проходят. Для F добавлен дамп диагностики (список процессов в main, число строк в dock, approvals) и скриншот при таймауте. Причина не установлена.

## 10. Передача смене S16-4

Подробный handoff: [S16-4-HANDOFF.md](./S16-4-HANDOFF.md). Кратко — скоуп S16-4 по заданию: plan mode, multi-file diff, уведомления/tray, hotkeys, параллельные задачи, image-search/image-gen. S16-4 в этой смене не начиналась.

## 11. S16-3.1: субагенты и рамка мониторов

Коммиты: `67360d2` (блок 1), `bc9f735` (блоки 2–3), `464991c` (блок 3.1), `ec1f79d` (тесты), затем коммит документации.

### 11.1 Движок и конфиг (блок 1)

- **Живая проверка.** Скрипт `scripts/probe-summon-acp.mjs` — 8 прогонов `goose acp` с NVIDIA NIM из env, изолированный `GOOSE_PATH_ROOT`. Таблица прогонов и сырые сообщения: [S16-31-ACP-SUBAGENTS.md](./S16-31-ACP-SUBAGENTS.md).
- **Имена инструментов.** В Goose 1.62 summon грузится и без записи в конфиге. Инструменты называются `delegate` и `load` без префикса `summon__`; расширение видно в `_meta.goose.toolCall.extensionName`.
- **Конфиг.** В шаблон изолированного `config.yaml` добавлено `summon: { enabled: true, type: platform, name: summon }`. Старые конфиги получают его один раз (флаг `.skein-summon-default`), выключение пользователя сохраняется. Summon с тумблером появился в `Extensions → Connectors`; `enabled: false` убирает оба инструмента (прогоны p6/p7).
- **Параллельный delegate.** Два задания (hello.html, goodbye.html) создали оба файла (p1, p2).
- **Как Goose отдаёт субагента в ACP.**
  - `delegate` асинхронный. `tool_call_update` приходит сразу с текстом `Delegated to subagent <id>` и `_meta.goose.subagentSessionId`.
  - Шаги субагента в родительскую сессию не стримятся, префиксов `[subagent:N]` нет. Субагент — отдельная сессия (`session_type: sub_agent`).
  - Итог Goose вставляет user-сообщением `Subagent <id> completed: …` / `failed: …`.
- **Режимы одобрения.** Субагенты работают в `auto`, `approve` и `smart_approve`: `delegate` и инструменты субагента приходят обычными `session/request_permission` (p4, p5). Молчаливого отказа нет, поэтому отдельный статус не понадобился. При отказе карточка показывает Failed.

### 11.2 UI (блоки 2–3)

- **Маппинг инструментов.** `delegate` / `summon__delegate` → `RunSubagent`. `load` от summon → `LoadSource`; `load` от `developer` остаётся `Load`.
- **Карточка субагента в чате** (`SubagentCard.tsx`):
  - заголовок: имя или «Ad-hoc subagent» и задача;
  - статус: «Subagent running for Ns» → «completed in Ns» / «failed after Ns» / «interrupted after Ns»;
  - мета: источник, модель, «N tool calls», бейдж статуса;
  - Stop с подтверждением.
- **Транскрипт «Processed».** Thought, `Run <Tool>` (раскрываются аргументы и результат), Answer. Есть «Load earlier/later activity», «Subagent is working…», «Reconnecting to activity…», «Live updates are off» + Refresh, «Subagent content is unavailable».
- **Откуда данные.** Транскрипт идёт из `_goose/unstable/session/export` субагента, опрос раз в 1,5 с. Признак «ещё работает» — `activeRunId` из `session/info`. Итог — сообщение-вердикт в разговоре родителя.
- **Stop.** `session/cancel` хода родителя: per-subagent cancel в ACP нет. Работающие субагенты становятся Interrupted, процесс команды субагента завершается (проверено в E2E).
- **Task feed.** Тумблер `Subagents` в `Settings → Task runtime` теперь работает: при выключении делегирование показывается обычной группой инструментов. В правой панели есть секция `Subagents (N)`.
- **Settings → Agent → Local Subagents.** Read-only список `*.md` из `<workspace>/.agents/agents`, `.goose/agents`, `.claude/agents` (frontmatter name/description/model). В `~/.agents/agents` ничего не пишется.
- **Отдельное окно «Open subagent»** не делалось: оно необязательное, в Qoder 0.6.8 его нет.

### 11.3 Рамка мониторов (блок 3.1)

- **Как сделана.** На каждый дисплей своё окно: прозрачное, без рамки, `focusable: false`, `skipTaskbar`, `setIgnoreMouseEvents(true)`, always-on-top уровня `screen-saver`, границы равны `display.bounds`.
- **Цвет по эталону.** Линия 5 px `#73CD94` по краям, свечение внутрь 26 px с непрозрачностью 0,25 (`inset 0 0 26px 6px rgba(115,205,148,0.25)`). Сверено с `skein-runs/s16-3.1/qoder-green-frame-reference.png`: светлый mint, а не тёмно-зелёный.
- **Когда видна.** Показывается вместе с HUD, пока активен computer-use вызов. Скрывается по концу, ошибке и Esc. Окна пересобираются на `display-added` / `display-removed` / `display-metrics-changed`.

### 11.4 Проверки (финальный код)

| Проверка | Результат |
|---|---|
| `pnpm run typecheck` | 0 ошибок |
| `pnpm run build` | ok |
| `vitest run` | 40 файлов passed, 2 skipped; 243 passed / 19 skipped (262) |
| Новые unit | `subagents.test.ts` 18 (маппинг, id, replay, разбор export, вердикт, таблица статусов, host running→completed→Stop→interrupted, миграция конфига, Local Subagents read-only); `subagentsUi.test.ts` (фазы опроса, вид карточки, длительность, окно транскрипта, группировка, тумблер видимости); `screenFrames.test.ts` (окно на каждый дисплей, пересборка, скрытие, HTML mint) |
| `test:s16-31-e2e` | `subagents` PASS, `frames` PASS, Phase B (статусы после перезапуска) PASS, hygiene PASS |
| `test:s16-e2e` | 5/5 + hygiene PASS (после правки теста — см. ниже) |
| `test:s16-2-e2e` | 8/8 + Phase B + hygiene PASS |
| `test:s16-3-e2e` | 8/8 (A–H) + Phase B + hygiene PASS |

- **E2E `subagents`** (mock OpenAI-совместимого сервера, настоящий `goose serve`):
  - summon в конфиге и в Connectors;
  - две карточки Running с id субагентов, затем Completed;
  - файлы созданы, транскрипт показывает «Run Write», «1 tool call», модель;
  - вердикт родителя дошёл до ответа;
  - тумблер Subagents скрывает и возвращает карточки;
  - Stop на долгом субагенте: диалог, Interrupted, процесс `node … SLEEP_MARKER` убит;
  - режим «Ask every time»: баннер одобрения с `RunSubagent`, Deny → карточка Failed;
  - после перезапуска статусы восстанавливаются.
- **E2E `frames`:**
  - окон столько же, сколько дисплеев (на машине 1 дисплей 1536×864 при масштабе 1,25), границы совпадают с дисплеем;
  - окна не фокусируются; ex-styles `WS_EX_TRANSPARENT | WS_EX_LAYERED | WS_EX_NOACTIVATE`; `WindowFromPoint` проходит сквозь рамку;
  - пиксель края на снимке — (115, 205, 148);
  - Esc скрывает рамку и отменяет ход; обычный ход после этого рамку не показывает.

### 11.5 Скриншоты

| Файл | Что на нём |
|---|---|
| [S16-31-01-delegate-running.png](./shots/S16-31-01-delegate-running.png) | Два субагента Running, у одного уже есть шаг в транскрипте |
| [S16-31-02-delegate-completed.png](./shots/S16-31-02-delegate-completed.png) | Оба Completed за 7 с, транскрипт Run Write → Answer, итог родителя |
| [S16-31-03-transcript-stop.png](./shots/S16-31-03-transcript-stop.png) | Долгий субагент после Stop: Interrupted, оборванный Bash, «Generation stopped by user» |
| [S16-31-04-green-frame.png](./shots/S16-31-04-green-frame.png) | Mint-рамка по краю монитора и HUD. Оставлены только полоса 40 px по краю и область HUD, остальное закрашено |

### 11.6 Найдено по ходу

- **Ошибка длительности (исправлена).** После Stop у уже завершённых субагентов длительность росла: 7 с → 15 с, концом бралось время Stop. Теперь время Stop берётся только для субагента, прерванного этим Stop; добавлен unit-тест.
- **Запросы разрешений субагента.** Приходят с `sessionId` родителя и `toolCallId`, которого нет среди вызовов родителя. Показываются в баннере задачи без пометки «от субагента».
- **HUD и рамка не видят computer-use вызовы внутри субагента.** До родителя такие вызовы не доходят.
- **Повторный delegate с тем же id.** Если `delegate` возобновляет уже завершённого субагента с тем же id, карточка не переподписывается на опрос: запись уже в состоянии idle. Нужно запускать опрос заново по новому `tool_call` delegate.
- **Гонка в E2E S16, сценарий 3 (исправлен тест).** В полной регрессии проверка `abortObserved` один раз упала. Причина: UI становится idle сразу после Stop, а Goose закрывает поток провайдера чуть позже; в логе Goose `prompt cancelled` есть. Тест теперь ждёт закрытия соединения mock'ом до 5 с. После правки S16 — 5/5 в двух прогонах подряд.
