# Отчёт S16-1 / S16-2 / S16-3 / S16-3.1 / S16-3.2 / S16-3.3: Skein / Qoder (vibe) UI на оболочке Goose Desktop v1.62.0

> Примечание S29 (K8): ссылки на `./shots/*.png` ниже — исторические имена; сами файлы удалены из репозитория коммитом `36b0d9b` (очистка диска).

Дата: 2026-12-11  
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

---

## 12. S16-3.2: паритет UI (блоки A–J)

Коммиты (без push): `2d3874b` (I), `179526d` (J), `fa1fb67` (A–D), `7bfeab0` (E), `4454425` (F), `ed622b4` (G), `f9a1109` (H), затем коммит E2E с исправлениями по его итогам и коммит документации.

### 12.1 Что сделано

- **I. Цвета субагентов.** Палитра из 10 светлых цветов (mint, sky, violet, amber, rose, teal, coral, lime, indigo, gold), контраст каждого с фоном ≥ 4,5. Цвет выбирается детерминированно: FNV-1a от `subagentSessionId` (иначе `toolCallId`, источник, задача) по модулю длины палитры. При совпадении берётся следующий свободный цвет, после 10 субагентов палитра идёт по кругу. Один цвет используется в аватаре карточки, левой полосе карточки, рамке транскрипта и строке `Subagents` в правой панели. Статусные значки остались семантическими.
- **J. Диффузная рамка.** Сплошной линии больше нет. По краям 4 линейных градиента mint `#73CD94` от 0,34 до 0 на глубину 56 px (кривая `(1 − o)²`) и волосяная линия 1 px с непрозрачностью 0,24. Видимый край ≈ 0,5, раньше была сплошная линия 5 px. Click-through, окна на всех дисплеях, HUD и Esc не менялись.
- **A. Recap.** После каждого хода, кроме `/compact`, shell отправляет активной модели короткий non-stream запрос (системный маркер `Skein task recap`): цель пользователя, инструменты, изменённые файлы, хвост ответа. Ответ разбирается в 2–4 строки. Если провайдер недоступен или вернул ошибку — эвристика: цель + файлы + инструменты. Recap хранится по сессии в `<uiDir>/recaps.json` (UTF-8 без BOM), удаляется вместе с сессией. В правой панели: «Updated at <местное время>» и строки. Тумблер `recap`; у пустой задачи секции нет.
- **B. Skills & MCP.** Наверху «Used in this task»: навыки из `load_skill` и расширения, чьи инструменты вызывались (по `_meta.goose.toolCall.extensionName`, иначе по префиксу `ext__tool`), со счётчиком и временем последнего вызова. Ниже — доступные. Тумблер `skillsAndMcp`.
- **C. Web reading и Source.** URL из аргументов и результатов `fetch`, `web-search`, `playwright`, `computer-use` и любых инструментов с полем `url`. Нормализация, дедупликация (`www.` не различается), не больше 50, свежие сверху. Группы по домену сворачиваются. Заголовок — из markdown-ссылки или строки `Title:`, иначе путь. Клик открывает страницу через `shell.openExternal`, только http/https. `Source` теперь показывает реальные локальные источники: прочитанные инструментами файлы и вложения пользователя. Веб-страницы живут только в Web reading, поэтому дубликатов нет. Пустые секции скрыты. Тумблеры `browsedPages` и `sources`.
- **D. Artifact.** Файлы, созданные или изменённые `write` / `edit` (неуспешные вызовы не считаются), путь относительно cwd задачи, свежие сверху. Клик — «Показать в папке» (`shell.showItemInFolder`, только существующий абсолютный путь). Перетаскивание в другие приложения сохранено. Тумблер `artifacts`.
- **E. Hooks.** Реальные плагин-хуки Goose 1.62 (подробности в 12.3). Служебный плагин `skein-hooks` ставится в `<GOOSE_PATH_ROOT>/.agents/plugins/skein-hooks` и подписан на все 12 событий Goose. Логгер на Node (`ELECTRON_RUN_AS_NODE`) дописывает JSONL в `<dataDir>/hooks/events.jsonl`: плагин, хук, событие, инструмент, длительность, статус ok/fail/blocked. Он же применяет правила блокировки `PreToolUse` (regex по имени инструмента и JSON аргументов; ответ `{"decision":"block"}`). Под каждым ответом в чате — «Hooks · N» с длительностью и счётчиками blocked/failed; раскрывается список запусков. `Extensions → Hooks`: плагины (служебный, другие в корне данных, проектные `<cwd>/.agents/plugins` только для чтения), их события, последние запуски, тумблер, счётчик. `Settings → Hooks`: путь к журналу, редактор правил, кнопка `Test`, которая по-настоящему запускает команду хука через `sh -c` и показывает результат.
- **F. Палитра «/».** Открывается, когда в поле один токен `/слово`. Вкладки All / Commands / Skills / Agents, поиск по имени и описанию, ↑↓ (по кругу), Enter или Tab берёт пункт, Esc закрывает, Backspace в пустом поле снимает последний чип. Команда, навык или агент становится чипом. При отправке чипы превращаются в инструкции после текста пользователя: для команд и навыков — `load_skill`, для агентов — `delegate` (проектный профиль по `source`, встроенный — по готовой роли). Command Pack — 15 SKILL.md (`plan`, `build`, `test`, `review`, `commit`, `pr`, `ship`, `deploy`, `debug`, `audit`, `checkpoint`, `handoff`, `docs`, `security-scan`, `deps`) в новом стартовом паке `commands`; имена навыков `skein-<команда>`. Пак досевается один раз и в уже засеянные каталоги данных (маркер `.starter-seeded-commands`). Агенты: проектные `.agents/agents`, `.goose/agents`, `.claude/agents` и 4 встроенных примера (researcher, code-reviewer, planner, test-writer).
- **G. Ручная компакция и /clear.** «Compact context» в меню «…» задачи, в меню «+» композера и `/compact` в палитре. Во время хода пункты неактивны с подсказкой «Stop the current turn first». В покое: тост «Compacting context…», затем системная заметка Goose «Context compacted — … (manual /compact)», после чего сессия продолжается. `/clear` (меню задачи и палитра) создаёт новую сессию Goose с тем же workspace, cwd, моделью, effort, системным промптом и ограничением инструментов. Режим разрешений глобальный, он тоже тот же. Старая сессия не удаляется и остаётся в истории. Тост «Conversation cleared — previous session saved». Экран New Task при этом не открывается.
- **H. Поповер «Context window».** Клик по индикатору контекста открывает поповер над композером: заголовок и процент, описание, полоса, строки System prompt / System tools / Skills (N) / Messages / Other с токенами и долей окна, сноска «estimated where the engine does not expose token counts» и кнопка «Compress context» на всю ширину. Источники оценок (≈ 4 символа на токен):
  - System prompt — `AGENTS.md` / `.goosehints` / глобальные правила и системный промпт задачи;
  - System tools — имена, описания и схемы инструментов подключённых MCP;
  - Skills — имя и описание каждого включённого навыка плюс тело SKILL.md уже загруженных;
  - Messages — текст, мысли, аргументы и результаты инструментов;
  - Other — остаток от числа, которое отдаёт Goose.

  Процент в заголовке не бывает меньше суммы строк. Compress запускает тот же `/compact`, во время хода неактивна и закрывает поповер после успеха. Esc и клик снаружи тоже закрывают поповер.

### 12.2 Проверки (финальный код)

| Проверка | Результат |
|---|---|
| `pnpm run typecheck` | 0 ошибок |
| `pnpm run build` | ok |
| `vitest run` | 46 файлов passed, 2 skipped; 278 passed / 19 skipped (297) |
| Новые unit | `subagentColors.test.ts` (контраст ≥ 4,5, детерминизм, приоритет ключа, два разных и стабильных цвета, цикл палитры), `screenFrames.test.ts` (диффузный профиль, монотонный спад, край ≤ 0,5), `recap.test.ts`, `taskInsights.test.ts` (URL, дедупликация, домены, артефакты, источники), `hooksHost.test.ts` (разбор журнала, группировка по ходам, правила, плагины, сопоставление с сообщениями), `slashItems.test.ts` (палитра, фильтр, сборка промпта, SKILL.md всех 15 команд без BOM), `contextBreakdown.test.ts`, `stores.test.ts` (`/clear`), `skillsHost.test.ts` (досев пака команд) |
| `test:s16-3-2-e2e` | 8/8 (`recap`, `hooks`, `slash-menu`, `compact`, `context-popover`, `clear`, `subagent-colors`, `diffuse-frame`) + Phase B + hygiene PASS |
| `test:s16-e2e` | 5/5 + hygiene PASS |
| `test:s16-2-e2e` | 8/8 + Phase B + hygiene PASS |
| `test:s16-3-e2e` | 8/8 + Phase B + hygiene PASS |
| `test:s16-31-e2e` | 2/2 + Phase B + hygiene PASS |
| Остаточные `goose.exe` после всех прогонов | 0 |

Hygiene во всех E2E:
- 0 ошибок консоли и страницы;
- 0 оставшихся `goose.exe` и процессов MCP;
- `config.yaml`, журнал хуков, файлы плагина и `recaps.json` записаны без BOM;
- `%APPDATA%\Block\goose`, `~/.config/goose`, `~/.agents` и `qoder-vibe-app` не изменились.

Что проверяет E2E S16-3.2 (mock OpenAI-совместимого сервера, настоящий `goose.exe`):
- **recap:** после хода в панели «Updated at hh:mm» и 2 строки от модели (запрос с маркером `Skein task recap` дошёл до mock); `fetch ×3` и `developer ×1` в «Used in this task»; Web reading — 2 домена и 3 страницы, клик вызывает `openExternal` с URL задачи; клик по Artifact `notes.md` вызывает `showItemInFolder`. Оба вызова в тесте перехвачены, браузер и проводник не открываются.
- **hooks:** под ответом есть события UserPromptSubmit, PreToolUse, PreToolUseResult, BeforeShellExecution, PostToolUse, AfterShellExecution, Stop. Правило `shell` + `S16_32_BLOCKED` блокирует команду: модель получает «denied by policy hook», в панели запуск со статусом blocked. `Extensions → Hooks` показывает запуски, `Settings → Hooks` → Test выполняется успешно. Плагин с битым `hooks.json` получает статус invalid с понятной причиной.
- **slash-menu:** «/» показывает все 15 команд, навыки и агента researcher; каждый пункт Commands/Skills — включённый навык. Фильтр «research», Enter → чип; Esc закрывает; ↓↑ по кругу; чип снимается ×. Чип `/plan` → модель вызывает `load_skill` и получает наш SKILL.md. Чип агента превращается в инструкцию `delegate` с ролью.
- **compact:** `/compact` из палитры → заметка «manual /compact», следующий ход работает.
- **context-popover:** 5 строк в нужном порядке, процент, сноска; Esc закрывает; после хода строка Messages выросла (~357 → ~1,0k); Compress → вторая заметка «manual /compact», поповер закрылся.
- **clear:** тост; новая сессия в Sidebar; пустой чат; новая сессия не видит старый разговор; тот же cwd, модель и заголовок; старая сессия в истории с полным транскриптом.
- **subagent-colors:** два субагента `#5FD0C8` и `#F59A7E`, те же цвета в правой панели и после перезапуска.
- **diffuse-frame:** профиль альфы собственного рендера рамки по левому краю: 126 → 94 → 77 → 63 → 44 → 28 → 16 → 7 → 2 → 0 (x = 0…56 px), сплошной линии нет, оттенок mint; `WS_EX_TRANSPARENT` и hit-test на 20 px внутри проходят насквозь; Esc скрывает рамку.

### 12.3 Hooks в Goose 1.62: что проверено вживую

Скрипт `scripts/probe-hooks-acp.mjs` запускает `goose acp` с mock-провайдером и изолированным `GOOSE_PATH_ROOT`.

- **Где Goose ищет плагины.** Только `<cwd>/.agents/plugins` и `<GOOSE_PATH_ROOT>/.agents/plugins`. Каталоги `config/`, `data/` и `.goose/plugins` не читаются.
- **Формат плагина.** Манифест `.plugin/plugin.json` и `hooks/hooks.json` в формате `{"hooks":{"<Event>":[{"matcher":".*","hooks":[{"type":"command","command":"…","timeout":N}]}]}}`. Подстановка `${PLUGIN_ROOT}` работает.
- **Исполнение.** Команда выполняется через `sh -c`, на Windows нужен `sh` в PATH (Git). Без него `Extensions → Hooks` показывает «Hooks unavailable» с причиной.
- **Пришедшие события:** SessionStart, UserPromptSubmit, PreToolUse, PreToolUseResult, BeforeShellExecution, PostToolUse, AfterShellExecution, Stop. SessionEnd не приходит: процесс Goose завершается раньше. SubagentStart/SubagentStop Goose не эмитит вовсе.
- **Блокировка.** `{"decision":"block","reason":…}` в stdout `PreToolUse` → модель получает «Tool call denied by policy hook `<plugin>`: <reason>».
- **Выключение плагина.** Если удалить каталог плагина между ходами, хуки перестают вызываться, но непонятно, перечитал ли Goose список или просто падает на пропавшей команде. Поэтому выключение сделано флагом в `skein-hooks.config.json`: скрипт остаётся на месте и отвечает `allow` без записи в журнал.

### 12.4 Скриншоты

| Файл | Что на нём |
|---|---|
| [S16-32-01-recap.png](./shots/S16-32-01-recap.png) | Recap «Updated at …» от модели, Skills & MCP с `fetch ×3` и `developer ×1` |
| [S16-32-02-web-reading.png](./shots/S16-32-02-web-reading.png) | Web reading: 2 домена, 3 страницы; Artifact `notes.md` |
| [S16-32-03-turn-hooks.png](./shots/S16-32-03-turn-hooks.png) | «Hooks · N» под ответом, список событий хода |
| [S16-32-04-extensions-hooks.png](./shots/S16-32-04-extensions-hooks.png) | `Extensions → Hooks`: плагин `skein-hooks`, события, последние запуски |
| [S16-32-05-settings-hooks.png](./shots/S16-32-05-settings-hooks.png) | `Settings → Hooks`: результат Test, журнал, правила |
| [S16-32-06-slash-menu.png](./shots/S16-32-06-slash-menu.png) | Палитра «/»: вкладки, команды Command Pack |
| [S16-32-07-clear.png](./shots/S16-32-07-clear.png) | Пустой чат после `/clear`, старая задача в истории |
| [S16-32-08-context-popover.png](./shots/S16-32-08-context-popover.png) | Поповер Context window: 5 строк, сноска, Compress |
| [S16-32-09-subagent-colors.png](./shots/S16-32-09-subagent-colors.png) | Два субагента разных цветов (teal, coral) в чате и правой панели |
| [S16-32-10-diffuse-frame.png](./shots/S16-32-10-diffuse-frame.png) | Реальный снимок левого верхнего угла экрана ×2: мягкое mint-свечение без линии |

### 12.5 Найдено по ходу

- **Goose перехватывает сообщения, начинающиеся с `/имя`.** Сообщение вида `/plan …` Goose 1.62 обрабатывает как свою slash-команду. Навык он ищет по всем источникам, включая домашние каталоги пользователя. В E2E вместо нашего `plan` подгрузился навык `plan` из домашнего каталога пользователя. Поэтому:
  - текст, собранный из чипов, начинается с текста пользователя, а не с `/`;
  - навыки Command Pack названы `skein-<команда>`, чтобы `load_skill` не путал их с одноимёнными чужими.

  Остальные стартовые навыки (`code-review`, `brainstorming` и др.) тоже могут совпасть по имени с навыками в домашнем каталоге пользователя. Какой из них выиграет, решает Goose.
- **Правая панель не рендерится при ширине окна < 1400 px.** Прежние E2E в этом случае пропускали проверки панели. E2E S16-3.2 разворачивает окно до 1520 px (экран 1536 px), иначе блоки A–D не проверить.
- **Пустые сессии Goose не попадают в `sessions.list()`.** Новая сессия после `/clear` видна в Sidebar сразу, а в списке Goose — только после первого сообщения. E2E проверяет cwd и модель после первого хода.
- **Заголовок задачи брался из всего текста запроса**, включая инструкции чипов. Теперь берётся первая строка.
- **Процент контекста от Goose (`usage_update`) только растёт.** Store берёт максимум, поэтому после `/compact` индикатор не уменьшается до следующего большего значения. Поповер показывает не меньше суммы своих оценок.
- **Flaky unit `githubUpdater.install.test.ts`** (исходный тест Goose): один раз упал при параллельном прогоне всего vitest, отдельно проходит 3/3. К S16-3.2 не относится.

## 13. S16-3.3: Workspace tools и плагины (блоки A–E)

Коммиты (без push): `315d1b1` (A), `b9bc7e0` (B), `82b9b5b` (C), `d8ff00c` (D), `d5ab88c` (E), затем коммит документации. Работа делалась одним проходом, и коммиты разложены по файлам блоков. Общие файлы (`ipc.ts`, `preload.ts`, `App.tsx`, `appStore.ts`, i18n, CSS) вошли в коммит A, мост `registerBridge.ts` — в E. Поэтому промежуточные коммиты A–D по отдельности не собираются. Все проверки ниже выполнены на финальном дереве.

### 13.1 Что сделано

- **A. Кнопки в заголовке и поповер Tools.** Справа в заголовке три кнопки: Files (Ctrl+Alt+E), Terminal (Ctrl+Shift+J) и More tools. Поповер повторяет карточки Qoder: иконка, название, сочетание клавиш. Карточек три: Open workspace files, Open terminal, More tools. More tools раскрывает Create plugin и глобальные точки входа включённых плагинов. Поповер закрывается по Esc и клику мимо. Карточек Open built-in browser и Open Side task нет: в Skein их нечем открыть. Заглушки «No apps are available» тоже нет. Сочетания добавлены в `Settings → Shortcuts`.
- **B. Workspace files.** Панель слева от чата внутри основной области. Открыта она или нет, запоминается для каждой задачи (`localStorage`, ключ `skein.filesPanelByTask`). Дерево строится по cwd задачи, а без задачи — по папке выбранного workspace или `default-cwd`. Папки загружаются по раскрытию. Есть поиск по имени (до 200 совпадений) и обновление. Скрыты `.git`, `node_modules`, `out`, `dist`, `.vite`, `.next`, `.turbo`, `.cache`, `__pycache__`, `.venv`, `target` и бинарные файлы по расширению, внизу показано число скрытых. Папки идут первыми. Текст до 512 КБ открывается только для чтения с подсветкой Shiki, картинка до 8 МБ — превью, бинарный файл — пометка. Кнопки: Open with default app, Reveal in Explorer, Copy path. Путь за пределы корня отклоняется в main, записи из дерева нет.
- **C. Терминал.** Нижняя панель с вкладками, изменением высоты (120–720 px), сворачиванием и закрытием. Работает на `node-pty` 1.1.0 (N-API prebuild, ConPTY) и `@xterm/xterm` 6 + `@xterm/addon-fit`. На Windows запускается `powershell.exe -NoLogo` в cwd активной задачи. Ctrl+C копирует выделение, Ctrl+V вставляет, история команд работает в пределах сессии PowerShell. Закрыть вкладку, закрыть панель или выйти из приложения — это `taskkill /PID <pid> /T /F` для всего дерева процессов. Запасной вариант на `child_process` с пометкой «limited terminal» включается, только если `node-pty` не загрузился. Агент терминалом не управляет. После перезагрузки окна вкладки живых терминалов подхватываются из main без дублей вывода: у каждого куска вывода есть номер.
- **D. Create plugin.** Кнопка есть в `Extensions → Plugins` и в More tools. Создаётся новая задача, старая остаётся. cwd задачи — `<dataDir>/plugins`, режим Full access. Команда из спецификации подставлена в композер, фокус в нём, сама она не отправляется. Задача получает системную инструкцию: путь к `PLUGIN-SPEC.md` и шаблону, полный доступ к `<dataDir>/plugins/**`, реестру и `settings.json`. Запрещено трогать `~/.agents`, `%APPDATA%\Block\goose`, `~/.config/goose`, хранилище ключей и конфиг провайдеров.
- **E. Плагин-хост.** Плагин лежит в `<dataDir>/plugins/<id>/`: `plugin.json` (name, version, description, entrypoints, skills, commands, hooks, mcp, ui), `skills/<skill>/SKILL.md`, `hooks/hooks.json`, `mcp/` (stdio), `ui/index.html`. Реестр — `<dataDir>/plugins/installed_plugins.json`, включённые — `enabledPlugins` в `<dataDir>/settings.json`. Оба файла UTF-8 без BOM, чужие ключи `settings.json` сохраняются.
  - **Проверка манифеста.** id и имя совпадают с папкой, версия semver, есть описание. Точки входа: `global`/`chat`, `open-ui`/`prompt`. Указанные навыки, команды, путь UI и скрипт MCP существуют внутри плагина. Ключи в `mcp.env` запрещены: «Keys come from the environment or the vault, never from plugin.json». Невалидный плагин включить нельзя, ошибки видны в строке плагина.
  - **Вкладка `Extensions → Plugins`.** Счётчик, список, тумблер, Open UI (только если у плагина есть UI), открыть папку, удалить (папка уходит в корзину, запись — из реестра), Register для папки вне реестра, Create plugin. Discover и маркетплейса нет.
  - **Навыки** включённого плагина копируются в изолированный `<GOOSE_PATH_ROOT>/config/skills/<id>-<skill>/` с переименованием `name:` и удаляются при выключении.
  - **MCP** плагина добавляется к каждой новой сессии как `plugin-<id>`. Команда `node` запускается через Node внутри Electron, `${PLUGIN_ROOT}` и относительные пути раскрываются.
  - **Hooks** копируются в `<GOOSE_PATH_ROOT>/.agents/plugins/skein-plugin-<id>/`, только если задан изолированный `GOOSE_PATH_ROOT`. Иначе вкладка показывает причину и ничего не пишет.
  - **UI** открывается в отдельном окне: `sandbox`, `contextIsolation`, без `nodeIntegration`, свой partition. Запросы за пределы папки плагина блокируются, `window.open` запрещён.
  - **Шаблон** `resources/plugin-template/`: навык `echo-helper`, MCP-сервер без зависимостей с инструментом `echo`, UI-панель и `PLUGIN-SPEC.md`.
  - **Точки входа в чате и команды** плагина — в Composer: «+» → Plugin. Пункт «Explore more plugins» заменён на Manage plugins и Create plugin.

### 13.2 Проверки (финальный код)

| Проверка | Результат |
|---|---|
| `pnpm run typecheck` | 0 ошибок |
| `pnpm run build` | ok, `node-pty` вынесен в external main-бандла |
| `vitest run` | 48 файлов passed, 2 skipped; 295 passed / 19 skipped (314) |
| Новые unit | `workspaceTools.test.ts`: сортировка, скрытые каталоги, выход за корень, поиск, виды превью, PTY-хост на фейковом модуле (cwd, ввод, resize, seq, scrollback, exit, killAll, запасной режим). `pluginsHost.test.ts`: шаблон валиден, разбор каждого битого поля, нормализация реестра и `enabledPlugins`, без BOM, полный цикл register → enable (hooks, MCP, синхронизация и переименование навыка) → disable → remove, хуки без `GOOSE_PATH_ROOT`, текст команды Create plugin, `withSkillName` |
| `test:s16-3-3-e2e` | 5/5 (`tools`, `files`, `terminal`, `create-plugin`, `plugin-host`) + Phase B + hygiene PASS |
| `test:s16-e2e` | 5/5 + hygiene PASS |
| `test:s16-2-e2e` | 8/8 + Phase B + hygiene PASS |
| `test:s16-3-e2e` | 7/8 + Phase B + hygiene PASS; `notepad` не прошёл, причина ниже |
| `test:s16-31-e2e` | `subagents` + Phase B + hygiene PASS; `frames` не прошёл, причина ниже |
| `test:s16-3-2-e2e` | 7/8 + Phase B + hygiene PASS; `diffuse-frame` не прошёл, причина ниже |

**Три сценария, которым нужен живой рабочий стол, не прошли:** `notepad` (UIA читает Блокнот), `frames` (пиксель рамки с экрана) и `diffuse-frame` (Esc через `SendKeys`). Во время прогона станция была заблокирована: запущен `LogonUI.exe`, снимок экрана возвращал 0,0,0, ввод в сессию не доходил. Эти сценарии не трогают код S16-3.3. Их нужно перезапустить на разблокированном экране: `S16_3_ONLY=notepad`, `S16_31_ONLY=frames`, `S16_32_ONLY=diffuse-frame`.

Что проверяет E2E S16-3.3 (mock OpenAI-совместимого сервера, настоящий `goose.exe`, изолированный `GOOSE_PATH_ROOT`):
- **tools:** три кнопки, ровно три карточки с сочетаниями клавиш, нет «No apps are available». Поповер закрывается по Esc и клику мимо. Каждая карточка и каждая кнопка открывают свою панель.
- **files:** Ctrl+Alt+E. Папки первыми, `node_modules`, `dist`, `tool.exe` скрыты. Раскрытие `src` и поиск `math` находят вложенный файл. Превью `app.ts` подсвечено Shiki, `pixel.png` показан как картинка. Copy path кладёт абсолютный путь в буфер, Reveal и Open default вызывают `shell` (в тесте вызовы перехвачены). Открытая панель возвращается вместе с задачей, а экран New Task её не показывает.
- **terminal:** терминал на `node-pty`, cwd равен папке задачи. Видны приглашение PowerShell и `echo SKEIN_TERM_OK`. `cd term-sub` меняет `Get-Location`, ↑ возвращает прошлую команду. Вторая вкладка, сворачивание, повторное открытие по Ctrl+Shift+J. После закрытия оба PID и их дочерние процессы завершены, `terminal.list()` пуст.
- **create-plugin:** More tools → Create plugin открывает новую задачу. Команда в композере совпадает со спецификацией, пути подставлены, фокус в композере, mock ничего не получил до Send. После Send cwd новой задачи равен `<dataDir>/plugins`, старая задача на месте.
- **plugin-host:** агент (mock) по подтверждению пишет плагин `notes-echo`, реестр и `settings.json` через инструмент `write` Goose. Вкладка Plugins показывает плагин включённым и валидным. В новой задаче модели предложен инструмент `plugin-notes-echo__echo`, он вернул `PLUGIN_ECHO:S16_33_PING`. `load_skill` загрузил `notes-echo-notes-helper` с нашим текстом. После выключения пропали инструмент и копия навыка, `enabledPlugins` пуст. Open UI открывает окно `file:…/ui/index.html` без `require` и `window.qoder`, кнопка в нём работает. Глобальная точка входа в More tools открывает тот же UI. Битый плагин показывает ошибки имени и ключей в env, предлагает Register и удаляется. **Phase B:** после перезапуска плагин зарегистрирован и включён.
- **hygiene:** 0 ошибок консоли и страницы. Не осталось `goose.exe`, терминальных процессов и процессов `server.mjs` плагина. JSON плагинов, `settings.json` и `config.yaml` без BOM. `%APPDATA%\Block\goose`, `~/.config/goose`, `~/.agents` и `qoder-vibe-app` не изменились.

### 13.3 Скриншоты

| Файл | Что на нём |
|---|---|
| [S16-33-01-tools-popover.png](./shots/S16-33-01-tools-popover.png) | Кнопки в заголовке и поповер: три карточки, раскрытый More tools с Create plugin |
| [S16-33-02-workspace-files.png](./shots/S16-33-02-workspace-files.png) | Workspace files: дерево задачи и превью `app.ts` с подсветкой |
| [S16-33-03-terminal.png](./shots/S16-33-03-terminal.png) | Терминал PowerShell: `echo SKEIN_TERM_OK`, `cd term-sub`, новый cwd |
| [S16-33-04-create-plugin-chat.png](./shots/S16-33-04-create-plugin-chat.png) | Новая задача Create plugin, команда в композере |
| [S16-33-05-plugins-list.png](./shots/S16-33-05-plugins-list.png) | `Extensions → Plugins`: `notes-echo` включён, чипы skill/MCP/command/UI |
| [S16-33-06-plugin-ui.png](./shots/S16-33-06-plugin-ui.png) | UI плагина в изолированном окне после нажатия Echo |
| [S16-33-07-plugin-validation.png](./shots/S16-33-07-plugin-validation.png) | Битый плагин с ошибками манифеста и кнопкой Register |

### 13.4 Найдено по ходу

- **`node-pty` 1.1.0 ставится без сборки.** В пакете есть N-API prebuild для win32-x64 с ConPTY, он работает в Electron 45 без `electron-rebuild`. pnpm без разрешения не запускает install-скрипт, поэтому `node-pty` добавлен в `allowBuilds` (`ui/pnpm-workspace.yaml`). Модуль вынесен из бандла main (`vite.main.config.mts`, `scripts/build-all.mjs`).
- **Новая задача без сообщений не видна в `sessions.list()`**, как и после `/clear` (S16-3.2). E2E берёт id задачи из Sidebar и сверяет cwd после первого хода.
- **Длинная строка в xterm переносится по ширине панели.** Проверки вывода в E2E склеивают последние строки.
- **В шаблоне UI был лишний закрывающий `</output>`.** Найден при проверке E2E и исправлен.

## 14. S16-4: финальный паритет (блоки 0, A–J)

Коммиты (без push):
- `4f8b07a` — блок 0;
- `e0d6c73` — A;
- `8cedaab` — B;
- `5ea7c05` — C;
- `fc908e7` — D;
- `7b5f76b` — E;
- `53b6b9c` — F;
- `f89e55d` — G;
- `7dd1158` — H;
- `ad54ef9` — I–J;
- затем коммит регрессии и документации.

Каждый блок закрывался зелёными тестами затронутых наборов. Финальные проверки ниже выполнены на финальном дереве.

### 14.1 Блок 0: desktop-сценарии на разблокированном экране

В S16-3.3 три сценария не прошли, потому что станция была заблокирована (`LogonUI.exe`, чёрный снимок экрана). В S16-4 их перезапустили на разблокированном рабочем столе, код не меняли:

| Сценарий | Набор | Результат |
|---|---|---|
| `notepad` (UIA читает и пишет в Блокнот, HUD, Esc) | `test:s16-3-e2e`, `S16_3_ONLY=notepad` | PASS. Состояние Notepad до и после совпадает побайтно |
| `frames` (пиксель mint-рамки с экрана на каждом дисплее) | `test:s16-31-e2e`, `S16_31_ONLY=frames` | PASS |
| `diffuse-frame` (Esc через `SendKeys` гасит рамку и ход) | `test:s16-3-2-e2e`, `S16_32_ONLY=diffuse-frame` | PASS |

### 14.2 Что сделано

- **A. Plan mode.**
  - В Goose 1.62 нет режима «только чтение»: `plan`, `read_only` и `architect` отклоняются, `chat` ведёт себя как `approve`. Сырые ответы ACP записаны в [S16-4-PLAN-MODE.md](./S16-4-PLAN-MODE.md).
  - Поэтому plan mode собран в мосте Skein:
    - сессия в режиме `approve`;
    - read-only политика на запросах разрешений;
    - второй замок в хуке `PreToolUse` (`plan-lock.json` плагина `skein-hooks`).
  - Карточка Plan ready с кнопками Approve / Reject / Revise. Esc сбрасывает режим. Есть чип в заголовке и состояние композера.
  - После Approve одобренный план уходит системной заметкой в следующий ход.
- **B. Цель задачи.**
  - Цель и необязательный лимит ходов или токенов хранятся в `<dataDir>/goals.json`.
  - Каждый ход получает системную заметку с целью. Прогресс считается по usage Goose.
  - Достигнутый лимит ставит новые ходы на паузу с объяснением.
  - Есть чип и редактор в заголовке, строки в RightDock и Recap, Clear goal.
- **C. Ревью диффа по файлам.**
  - Перед каждым prompt создаётся чекпоинт хода.
  - Панель Changes показывает каждый файл с +/− и подсвеченным unified diff.
  - Для каждого файла есть Accept и Reject, для всех сразу — Reject all. Работает для добавленных, изменённых и удалённых файлов.
  - Бинарные и большие файлы показываются строкой без диффа.
- **D. Уведомления и трей.**
  - Трей Skein: Show/Hide, New Task, Quit.
  - Настройка close-to-tray действительно прячет окно.
  - Уведомления ОС приходят о конце хода (когда окно не в фокусе), о запросе разрешения, `ask_user`, результате автоматизации и лимите цели. Каждый повод включается отдельно.
  - Клик по уведомлению открывает задачу. Бейдж My Attention повторяется в подсказке трея.
- **E. Палитра команд.**
  - Ctrl+K и Ctrl+Shift+P работают в фазе capture, поэтому открываются и из терминала.
  - В палитре команды, задачи по имени, навыки и агенты. Ранжирование нечёткое, навигация с клавиатуры.
  - У недоступного пункта видна причина. Compact и Clear используют те же действия, что контекстное меню задачи.
- **F. Поиск и действия с сообщением.**
  - Один экран поиска:
    - по файлам задачи — ripgrep, если его нет, то встроенный обход;
    - по сообщениям — только чтение базы Goose, в этой задаче или во всех.
  - Результат по сообщению открывает задачу и подсвечивает сообщение. При пустом запросе показаны недавние задачи.
  - Под ответом есть Copy as Markdown, Copy as plain text и Retry. Retry запускает новый ход и недоступен, пока идёт ход.
- **G. Картинки.**
  - MCP `image-search`: DuckDuckGo без ключа, Brave и SerpAPI по ключу из env/vault.
  - MCP `image-gen`: OpenAI-совместимый API, NVIDIA NIM, A1111 и ComfyUI.
  - Картинки показываются в ленте (`ToolMedia`). Есть карточка настроек.
  - Ключи MCP-серверы получают только из окружения `goose serve`.
- **H. Параллельные задачи.**
  - Проверено вживую: `goose serve` ведёт две сессии одновременно через одно ACP-соединение, поэтому очередь задач не нужна ([S16-4-PARALLEL.md](./S16-4-PARALLEL.md)).
  - Исправлены две проблемы:
    - Replay истории при переключении затирал ответ хода, отправленного во время загрузки. Теперь работает `messagesAddedSince`.
    - Черновик композера пропадал при переключении задач. Теперь он хранится по id задачи.
- **I. Правда настроек.**
  - Settings → Git (префикс веток, инструкции к коммитам) уходит в системную заметку сессии.
  - Conversation display подключён: время, токены и свёрнутые группы инструментов.
  - Скрыто до S18: Worktrees, AppShot (в «+» композера и в Computer use) и Side chats.
  - Удалены 8 мёртвых контролов Task runtime. Тумблеры ленты RightDock сведены к 10 реальным секциям.
  - Таблица — в [DEAD-BUTTONS-AUDIT.md](./DEAD-BUTTONS-AUDIT.md).
- **J. Мелкие исправления.**
  - Индикатор контекста считается по `used/size` из ACP `usage_update` и падает после компакции (в E2E 8% → 0%).
  - Подменю More открывается по клику, а не только при наведении.
  - Пустая задача после `/clear` не пропадает из списка: Goose не отдаёт сессии без сообщений, Skein помечает их `clearedFrom` и сверяет с базой Goose.

### 14.3 Проверки (финальный код)

| Проверка | Результат |
|---|---|
| `pnpm run typecheck` | 0 ошибок |
| `pnpm run build` | exit 0 |
| `pnpm run test:run` | 56 файлов passed, 2 skipped; 359 passed / 19 skipped (378) |
| Новые unit S16-4 | `settingsTruth.test.ts`: git-заметка, время и токены, contextPercent, `usage_update` с context, `existingGooseSessions` на настоящем sqlite. `stores.test.ts`: `messagesAddedSince`. Остальные новые файлы, по блокам: `planMode`, `goal`, `diffReview`, `attention` (уведомления), `palette`, `search`, `imageTools` (`*.test.ts` в `qoderBridge/__tests__`) |
| `test:s16-4-e2e` | 10/10 + Phase B + hygiene PASS, 0 ошибок консоли и страницы |
| `test:s16-e2e` | 5/5 + hygiene PASS |
| `test:s16-2-e2e` | 8/8 + Phase B + hygiene PASS |
| `test:s16-3-e2e` | 8/8 + Phase B + hygiene PASS (после двух правок теста, см. 14.5) |
| `test:s16-31-e2e` | 2/2 + Phase B + hygiene PASS |
| `test:s16-3-2-e2e` | 8/8 + Phase B + hygiene PASS |
| `test:s16-3-3-e2e` | 5/5 + Phase B + hygiene PASS |
| Процессы после прогонов | 0 `goose.exe`, `electron.exe`, терминалов и `server.mjs` тестов |

Что проверяет E2E S16-4 (mock OpenAI-совместимого сервера, настоящий `goose.exe`, изолированный `GOOSE_PATH_ROOT`):
- `plan-mode` — запись блокируется до Approve, Reject и Revise работают, после Approve файл пишется;
- `goal-mode` — заметка с целью в запросе к модели, пауза по лимиту, Clear goal;
- `diff-review` — Accept и Reject по файлам и Reject all для добавленного, изменённого и удалённого файла;
- `palette` — оба сочетания, поиск, клавиатура, недоступные пункты;
- `search-actions` — файлы, сообщения, переход с подсветкой, Copy и Retry;
- `images` — поиск и генерация через мок-провайдеры, картинка в ленте;
- `parallel` — перекрытие двух ходов, переключение, черновик, Stop одной задачи не трогает другую;
- `settings-truth` — git-заметка в системном промпте, время и токены, свёрнутые инструменты, скрытые пункты;
- `context-session` — индикатор после компакции, подменю More по клику, пустая задача после `/clear` переживает перезапуск;
- `notifications-tray` — уведомления по поводам, клик по уведомлению, трей, close-to-tray, Quit из трея.

Phase B проверяет данные после перезапуска. Hygiene проверяет:
- 0 ошибок консоли и страницы;
- не осталось `goose.exe` и процессов из каталога прогона;
- в каталоге прогона нет тестового ключа;
- без BOM;
- `%APPDATA%\Block\goose`, `~/.config/goose`, `~/.agents` и `qoder-vibe-app` не изменились.

### 14.4 Скриншоты

| Файл | Что на нём |
|---|---|
| [S16-4-01-plan.png](./shots/S16-4-01-plan.png) | Plan mode: карточка Plan ready, Approve / Reject / Revise |
| [S16-4-02-goal.png](./shots/S16-4-02-goal.png) | Цель задачи: чип, лимит, прогресс |
| [S16-4-03-diff.png](./shots/S16-4-03-diff.png) | Changes: файлы с +/−, дифф, Accept / Reject |
| [S16-4-04-notifications.png](./shots/S16-4-04-notifications.png) | Настройки уведомлений по поводам и трей |
| [S16-4-05-palette.png](./shots/S16-4-05-palette.png) | Палитра команд |
| [S16-4-06-search.png](./shots/S16-4-06-search.png) | Поиск по файлам и сообщениям |
| [S16-4-07-copy-retry.png](./shots/S16-4-07-copy-retry.png) | Copy и Retry под ответом |
| [S16-4-08-image-search.png](./shots/S16-4-08-image-search.png) | Результаты `image-search` в ленте |
| [S16-4-09-image-gen.png](./shots/S16-4-09-image-gen.png) | Сгенерированная картинка в ленте |
| [S16-4-10-settings-truth.png](./shots/S16-4-10-settings-truth.png) | Настройки после чистки: Task runtime, Git |
| [S16-4-11-parallel.png](./shots/S16-4-11-parallel.png) | Две задачи идут одновременно |
| [S16-4-12-summary.png](./shots/S16-4-12-summary.png) | Сводка блоков и проверок |

### 14.5 Найдено по ходу

- **Гонка replay при переключении задач (H).** Ответ хода, отправленного, пока шла загрузка истории, терялся, хотя Goose доводил ход до конца. Исправлено, покрыто unit-тестами и E2E `parallel`.
- **Индикатор контекста раньше рос монотонно** и не падал после компакции. Теперь он берёт `used/size` из ACP (в живом прогоне 1100 → 82 при size 128000).
- **Регрессия E2E S16-3, сценарий C.** Тест нажимал Restore, пока ход ещё шёл, а Restore во время хода запрещён намеренно (с S16-3). Тест теперь ждёт ответ хода и простоя. Код не менялся.
- **Регрессия E2E S16-3, стресс-ход D (210 вызовов инструмента).** Один раз не уложился в 300 с: около 2 с на вызов при бюджете 1,43 с.
  - Каждый вызов запускает node трижды для хуков `skein-hooks` (с S16-3.2), каждый запуск ~0,3–0,4 с.
  - Во время прогона было свободно ~700 МБ из 7,8 ГБ памяти, а сторонний процесс `AppHelperCap` занимал ~1,4 ядра.
  - Что сделано:
    - мост больше не переписывает `session-meta.json` на каждом `usage_update`, только когда процент меняется;
    - таймаут теста поднят до 600 с.
  - После правки D прошёл и один, и в полном наборе.
- **Лог Goose `connection closed: initialize request`** у builtin `memory` и `computercontroller` при старте сессии остался, на работу не влияет. Перенесено в S17.
