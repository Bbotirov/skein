# Отчёт S16-1 / S16-2: Skein / Qoder (vibe) UI на оболочке Goose Desktop v1.62.0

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
