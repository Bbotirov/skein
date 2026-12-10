# STATUS — Skein / Qoder (vibe) on Goose Desktop v1.62.0 (`qoder-goose-shell`)

Последнее обновление: 2026-12-10  
Текущий этап: **S16-2 завершён (агентский паритет на оболочке Goose Desktop v1.62.0 принят к сдаче)**  
Автор: `Bbotirov`

## Завершено в S16-1

- Импортирована база **Goose Desktop v1.62.0** (`aaif-goose/goose`, Apache-2.0) с сохранением `LICENSE` и добавлением `THIRD_PARTY_NOTICES.md`; подтверждён запуск стокового Goose Desktop на Windows (`docs/shots/S16-00-stock-goose.png`).
- Перенесён UI Qoder (vibe) (`src/renderer/**`, чистые типы `src/shared/**`, `resources/branding/**`, `resources/pet/**`) поверх тонкого моста `window.qoder` (`src/qoderBridge/*` + `src/preload.ts`) к `goose.exe` через ACP WebSocket (`AcpHostClient`).
- Реализован индикатор управления ПК (§4a): отдельное зелёное `always-on-top` окно **«Qoder (vibe) is using your computer · Esc to cancel»** и плашка Companion Activity с отменой по `Esc` (`session/cancel`).

## Завершено в S16-2

- **Сессии и fork**: подключены `rename`, `delete`, `session/fork` (кнопка Fork в `TaskHeader` и контекстном меню), переключение в `Sidebar` без потери истории.
- **Модели, настройки и строгий 1:1 `thinking_effort`**: реализован маппинг эффорта `off`, `low`, `medium`, `high`, `max` строго 1:1 в ACP `session/set_config_option` (`thinking_effort`) без `maximum`/`extraHigh`, с честной пилюлей `Недоступно` если модель не поддерживает эффорт (`effortMapping.ts` + юнит-тест `effortMapping.test.ts`); `ManageModels` / Settings-подмножество (`models`, BYOK, permission modes, appearance, agent) синхронизируются с Goose без утечки секретов и с deny-листом опасных shell-команд.
- **MCP-менеджер (`Extensions → Connectors`)**: список/переключение/добавление/удаление/статус инструментов, плюс дефолтный набор (`web-search` DuckDuckGo keyless, `fetch`, `playwright`, `context7`) в изолированном `GOOSE_PATH_ROOT` (секреты только через env, пустой `env_keys: []` без навязанных обязательных ключей).
- **Skills Host**: каталог `<dataDir>/skills/<pack>/<skill>/SKILL.md`, синхронизация в изолированный `GOOSE_PATH_ROOT/config/skills`, курированный стартовый набор §7.3 (36 скиллов из `resources/starter-skills` без видео/анимационных и тяжёлых нецелевых скиллов), UI поиска/включения/импорта папки/просмотра `SKILL.md` и вызов `load_skill` из Goose (`skillsHost.ts`).
- **Memory**: включено встроенное расширение Goose `memory` и UI Memory в Settings (CRUD и поиск для Global/Project в UTF-8 без BOM, `memoryHost.ts`).
- **Todo / Plan панель**: включено встроенное расширение `todo` (`todo__todo_write`) + обработка ACP `plan`/`plan_update`, живая панель `Task plan` в `ChatView` и `RightDock` с прогрессом (`todoParser.ts`, `TodoPlanPanel.tsx`).
- **`ask_user` + ACP Elicitation**: MCP-сервер `ui/desktop/resources/mcp-servers/ask-user-mcp.mjs`, loopback callback-сервер с Bearer-токеном (`askUserServer.ts`), `AskUserModal` (выбор варианта / кастомный ответ / отмена) и поддержка `createElicitation`.
- **`AGENTS.md` и глобальные правила**: чтение проектных `AGENTS.md` / `.goosehints` / `.qoder/AGENTS.md` и глобальных правил `<dataDir>/rules/AGENTS.md` (`rulesHost.ts`) с инъекцией в system prompt сессии Goose через `_goose/unstable/session/system-prompt/set`.
- **Чистка мёртвых кнопок и аудит**: удалены тост-заглушки, элементы Voice, облачные разделы и QBot (`0` совпадений по грепу заглушек); оформлены [docs/DEAD-BUTTONS-AUDIT.md](./docs/DEAD-BUTTONS-AUDIT.md) и [docs/KNOWN-EXCLUSIONS.md](./docs/KNOWN-EXCLUSIONS.md).

## Итоговые проверки S16-2 (после финальных правок кода)

- `pnpm run typecheck` (`ui/desktop`): **Exit `0`**, ошибок TypeScript нет.
- `pnpm run test:run` (`ui/desktop`): **Exit `0`**, **`29 passed | 2 skipped (31)`** файлов, **`187 passed | 19 skipped (206)`** тестов.
- `pnpm run build` (`ui/desktop`): **Exit `0`**.
- `pnpm run test:s16-e2e` (`ui/desktop`): **Exit `0`**, **5/5** сценариев (живой NVIDIA NIM, Write/Bash permissions + Abort, `computer-use` баннер + Esc за `1440ms`, рестарт `session/load`), `0` `console.error`/`pageerror`, `0` остаточных `goose.exe`.
- `pnpm run test:s16-2-e2e` (`ui/desktop`): **Exit `0`**, **8/8** сценариев + Phase B restart persistence + UTF-8 без BOM + нетронутые `%APPDATA%\Block\goose`, `~/.config/goose` и `qoder-vibe-app`, `0` `console.error`/`pageerror`, `0` остаточных `goose.exe`.
- Подробности и таблица скриншотов `docs/shots/S16-2-01..08*.png` — в [docs/S16-REPORT.md](./docs/S16-REPORT.md).

## Локальные коммиты (ветка `main`)

### S16-1
- `23976c8` — `chore: import Goose Desktop v1.62.0 (Apache-2.0)`
- `722d708` — `test(s16): verify stock Goose Desktop v1.62.0 launch on Windows`
- `abf881d` — `feat(ui): port Qoder (vibe) renderer UI and shared types into Goose Desktop`
- `d464622` — `feat(bridge): implement thin window.qoder bridge over Goose ACP`
- `8177c3a` — `feat(computer-use): add always-on-top computer-control banner and Companion Activity strip`
- `fbe9fdf` — `test(s16): add unit and Playwright-Electron smoke suite with screenshots`
- `937c229` — `docs(s16): add S16-REPORT.md, STATUS.md, and README.md`

### S16-2
- `da41d1d` — `feat(sessions): add ACP session/fork and keep rename/delete/switch in sync`
- `69c6be2` — `feat(models): enforce 1:1 Goose thinking_effort, live BYOK sync, and shell deny-list`
- `59716e8` — `feat(mcp): wire Extensions UI to Goose ACP and bundle default MCP servers`
- `6176728` — `feat(skills): add <dataDir>/skills host, curated §7.3 pack, UI, and Goose load_skill sync`
- `63d8a61` — `feat(memory): enable Goose memory extension and wire global/project Memory UI`
- `904e778` — `feat(todo): enable Goose todo extension and render live plan panel in chat`
- `a69c6f1` — `feat(ask-user): add ask_user MCP tool, loopback callback bridge, and AskUserModal`
- `7fc98c9` — `feat(rules): read project AGENTS.md and global rules and inject into Goose session prompt`
- `c33ac52` — `refactor(ui): clean dead buttons, remove voice/cloud/QBot stubs, add audit docs`
- `bd77fd8` — `fix(s16-2): stabilize TodoPlanPanel selector, keyless MCP env_keys, and SKILL frontmatter`
- Финальный коммит E2E S16-2 + скриншоты + обновление отчётов (`S16-REPORT.md` / `STATUS.md`).

## Следующий этап (S16-3)

- Подключить экран **Automations** и триггеры к `goose schedule` / recipes (создание, cron, ручной прогон и история запусков).
- Довести паритет по subagents/recipes (`delegate` + `AgentsSettingsPanel` профили) и Worktrees / Git UI.
- Полировка Settings diagnostics/import (без облачных сервисов), AppShot / Windows UIA pass и сборка установщика (`electron-forge make`).
