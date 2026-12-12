# S25 — handoff после S24 (этап P0)

Дата: 2026-12-13
Автор: Bbotirov
Вход: [S24-REPORT.md](./S24-REPORT.md), задание `Qoder-vibe/prompts/S24-AGENT-POWER-UI-POLISH.txt`.

S24 закрыла этап **P0** целиком: безопасность (L-P0), модели, goal-цикл, политика без Git, approval и i18n P0 (J-P0, K-P0, M-P0, надёжность-P0). Этапы **P1** и **P2** не начаты, кроме пунктов, которые понадобились для P0 и закрыты попутно (список ниже). Тесты не сокращались: всё, что сделано, покрыто unit и E2E; всё, что не сделано, перечислено здесь и не имеет кнопок в UI.

## Уже закрыто попутно (P1 из брифа, повторно не делать)

| Пункт брифа | Что сделано | Где |
|---|---|---|
| K-P1 «Жизненный цикл approval» | Таймаут (Settings → Permissions, по умолчанию 600 с) → reject_once + событие `approval_resolved`; повторный показ баннера после reload (`APPROVAL_PENDING`) | `registerBridge.ts` (`handlePermissionRequest`, `APPROVAL_PENDING`), `App.tsx` |
| K-P1 «Режим разрешений на задачу» | Preset хранится в `session-meta` (`permissionMode`), восстанавливается при выборе задачи и после рестарта | `sessionStore.ts`, `uiStore.ts` |
| K-P1 «Checkpoint restore v2» | Удаляет файлы, созданные после чекпоинта; результат содержит `removedFiles` и `skippedPatterns` (`.env*`, `node_modules/`, `.git/`, `*.sqlite`) | `checkpointsHost.ts` |
| L-P1 «Plan mode, второй слой» | plan-lock выше `enabled===false`, regex исключает `\n\r`, hooks.json всегда держит PreToolUse | `hooksHost.ts` |
| L-P1 «CU read_text в always_allow» | убран из read-only инструментов computer-use | `registerBridge.ts` |
| J-P1 Focus-ring, контраст, модалки (частично), `window.confirm`, Toasts, i18n транскрипта | Глобальный `:focus-visible`, `--text-muted/faint` ≥ 4.5 во всех 8 темах, примитив `Modal` (CheckpointsModal переведён), все 10 `window.confirm` → `ConfirmDialog`, новый стек тостов, «Run …», «Generation stopped» на i18n | `ui/Modal.tsx`, `ui/ConfirmDialog.tsx`, `ui/Toasts.tsx`, `tokens.css`, `global.css` |
| A.2 Permission presets + per-tool + audit | Settings → Permissions: preset по умолчанию (Full — через подтверждение), таймаут, правила allow/ask/deny по инструменту, журнал с очисткой | `PermissionsSettingsPanel.tsx`, `permissionAudit.ts` |
| P2 «Мёртвые настройки: goalDrivenExecutionLimit» | теперь потолок автоходов goal-цикла | `shared/goal.ts`, `registerBridge.ts` |

## Остаток P1 (этап 2 брифа) — в этом порядке

1. **K-P1 Supervisor движка** — healthcheck `goose serve`, рестарт, reconnect, `session/load` активной задачи (`gooseServeLeaseRegistry.ts`, `acpHost.ts`). E2E `reliability-regressions`: kill goose.exe → чат продолжает работать.
2. **Надёжность-P1** — guard на `CHAT_SEND` (второй prompt в ту же сессию), Stop на этапе подготовки хода, resync run после reload renderer (сейчас сделана только часть: сообщение хода открывается по первому новому событию, `reduceStreamEventOnMessages`; ранние дельты и статус running не восстанавливаются), дренаж очереди после error/abort (`sessionStore.ts`), атомарная запись `session-meta.json` (tmp+rename, как `permissionAudit.ts`), automation-таймаут отменяет ход, `once`-automation при закрытом приложении, async-поиск без `rg`, честный статус чекпоинтов без системного git. 2 IPC-канала без отправителя и 12 настроек без потребителя — найти тестом «у каждой настройки есть потребитель».
3. **K-P1 Протоколы провайдеров** — Anthropic `/v1/messages`, OpenAI Responses; engine/auth по протоколу (`providerConfig.ts`, `modelProxy.ts`).
4. **K-P1 Локальные модели без ключа** — `authType:none` для localhost, поле ключа скрыто (`AddModelModal.tsx`, `MODELS_SAVE`).
5. **K-P1 Таймауты инструментов и Process manager** — настройка вместо 300 с, background-режим; PID/дерево, live-лог, kill процесса (`processTracker.ts`).
6. **K-P1 Стриминг tool-вывода** — in_progress-дельты в карточку (`eventTranslator.ts:366`).
7. **K-P1 Automations как прогоны** — чекпоинт, стрим, cancel, Stop; M-P1 edit/pause/cancel, live-статус.
8. **K-P1 Веб-поиск** (Settings → Web search, ключи в vault), **Ripgrep** (бандл `rg`, `grep/glob` MCP), **Правила** (`CLAUDE.md`, `.cursorrules`, вложенные AGENTS с лимитом), **Секреты MCP** (vault + `env_keys` вместо открытого текста в config.yaml).
9. **L-P1** — Preview через `resolveAllowed` с учётом `mode==='workspace'` и требование abs **и** realpath; Create plugin: регистрация/enable только диалогом, `mcp.command` — allowlist или подтверждение при первом запуске; preload `write-file` — валидация пути/размера/типа.
10. **J-P1** — остальное: мёртвые `terminalTheme/fileIcons/inAppNotifications/myTasks`; Sidebar как button/role + Enter/Space; RightDock < 1400 (drawer); перевести оставшиеся 7 модалок на `ui/Modal` (`CoreModals`, `ManageModelsModal`, `CommandPalette`, `AddModelModal`, `ShareDialog`, `AskUserModal`, FileAccess risk); Select-примитив вместо 28 `<select>` и линт на `window.confirm`; поиск по настройкам (label+desc+key); debounce 300 мс сохранения настроек со статусом; Dock Skills & MCP (счётчик-поповер); вход в Preview (палитра + Eye); клик по `file.ts:12` → Preview; Workspace CRUD; Usage-график и локаль чисел; overflow «⋯» в Task header < 1500; codemod inline-стилей на токены; JSON-viewer input в транскрипте.
11. **M-P1** — titlebar-пилюля queue/play/diagnostics, нативные акселераторы без слушателей, «Open in New Window»; slash-меню по `/` в любом месте; MCP health/edit, CU helper-статус, proxy-настройки; Sharing/data location, фильтр задач по workspace.
12. **Матрица паритета** — редактор 9 событий hooks, Agent CRUD, 6 ключей taskRuntime без UI, системные уведомления (4 тумблера).
13. **Блоки A–I** (наблюдаемость, context manager, «+» меню, Ctrl+K, память/правила/скиллы/MCP, задачи, UI-система, агент, Subagent workspace, Radial menu) — целиком, со своими E2E и скриншотами.

## Остаток P2 (этап 3)

K-P2 (autostart automations, реальные пробы MCP, FTS-поиск с флагом truncated, память в dataDir, image-блоки tool-результатов, инлайновый diff из чекпоинта, @file-пикер, тумблер recap, каталог цен, честный UI отмены субагента), L-P2 (пути `resolveShotPath`, `APP_SHOW_IN_FOLDER`, `SHARE_SAVE`, `ATTACH_FROM_PATHS`), J-P2 (heatmap, DockSectionHeader, дубли примитивов, composer submenu flip, Preview tabs/PDF, splash/System-тема, неопределённые токены, EmptyState + плюрализация, unified diff, theme control).

## E2E `test:s24-e2e` — что есть и что добавить

Есть (`scripts/e2e-s24.mjs`, `SKEIN_E2E_SAFE_DEFAULTS=1`): `agent-power-ask` (Ask по умолчанию, CU выключен, баннер после reload, destructive в Full access, Esc в баннере, preset задачи после reload, audit), `security-regressions` (create_file → `powershell -File`, junction), `policy-status`, `capabilities` (probe `/models`, provider-файл, setCapabilities), `goal-loop` (до `[goal: done]`, Stop), `permissions-page` (deny-политика, журнал, Full access с подтверждением), `audit-regressions` (delete + Undo, focus-trap, reset в два шага), `pet-window`, Phase B.

Добавить по брифу (блок N): palette, shortcuts, timeline, permissions (Read-only/Workspace), context chips, memory, quick actions, empty/error/loading, keyboard-only, a11y (axe), темы, < 1400 px, `subagent-window`, `radial-menu`, `background-tasks-pill`, `composer-plus-menu`, `sites-local`, остаток `audit-regressions` (поиск/сохранение настроек, sidebar keyboard, dock < 1400, вход в Preview, light drop-overlay в браузере), остаток `security-regressions` (Preview blocked path, plan `\n` через UI, plugin mcp confirm, attach paths), `parity-gaps`, `reliability-regressions`, `native-menus`, `slash-menu`; в `agent-power` — process manager и Stop automation.

## Скриншоты

Сняты: S24-03 (permissions), S24-20 (confirm-диалоги), S24-22 (capabilities), S24-23 (goal-цикл), S24-24 (destructive confirm), S24-25 (security confirm), S24-27 (pet window). Остальные из S24-01..27 (палитра, timeline, context popover, чипы, quick actions, memory, skills, MCP, diff accept, статус-бар, светлая тема, < 1400, шпаргалка, subagent workspace/окно, radial menu, pill фоновых задач, «+» меню, Sites, light drop-overlay, hooks/agent/task runtime) — вместе с соответствующими блоками.

---

## English summary

S24 closed the whole **P0 stage**: security (script launch, junction realpath, computer use off by default, an in-process tool gate with Ask as the default and destructive / script / curl|iex / launch_app always confirmed), model capabilities (reasoning/vision in Add/Manage Models, `/models` probe, provider file rewrite, effort overrides reaching goose), the goal loop (auto turns until `[goal: done]` / blocked / limit / cap, visible Stop, "Execute in Goal mode"), an honest policy status without Git, approval lifecycle, i18n P0, the pet window, Manage Models Default/Custom tabs and the app-exit race with `goose serve`.

**P1 and P2 are not started** apart from the items listed in the first table. The ordered remainder is above; start with the engine supervisor and the reliability P1 items, then providers, processes and streaming, then the UI P1 work and blocks A–I. Every unfinished feature has no button in the UI, so nothing is dead.
