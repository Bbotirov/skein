# S26 — остаток S25 / S25 remainder

Автор / Author: Bbotirov. Ветка `main`, без push и Release. Спецификация: `docs/S25-HANDOFF.md`. Бриф: `Qoder-vibe/prompts/S24-AGENT-POWER-UI-POLISH.txt`, блоки A–I — строки 28–109 (Qoder-vibe только читать). Логи прогонов: `Agent-Workspace\_tmp\s25\`.

## RU

### Состояние на конец S25 (последний коммит `5dec722`, git status чистый)
- Готово и покрыто E2E: P1 пункты 1–8, L-P1, J-P1, M-P1 (см. `docs/S25-REPORT.md`).
- Матрица паритета, сделанная часть:
  - **6 ключей taskRuntime**:
    - `slashCommandDisplay`, `defaultArtifactLocation` (правая панель или модальное окно; `inline` исключён), `taskMonitor.defaultVisibility` — UI и потребитель;
    - `promptSuggestions`, `homeScreenGame`, `skillEvolutionSuggestions` переведены в SCHEMA_ONLY: функции в Skein нет.
  - **Редактор hooks** (Settings → Hooks → «Ваши хуки»):
    - предлагаются 7 событий, которые Goose реально отправляет; `PermissionRequest` и `StopFailure` в схеме есть, но Goose их не шлёт, в UI их нет;
    - на каждый хук пишется скрипт-файл в `<dataDir>/hooks/user`, текст пользователя в командную строку не вставляется;
    - Goose читает hooks при старте `goose serve`, поэтому после сохранения в редакторе есть кнопка «Перезапустить движок».
- E2E, прошедшие в последних прогонах:
  - native-menus, slash-menu, m-p1-ui, parity-gaps (вместе с фазой B), user-hooks;
  - s16-2: 8/8 после фикса гонки в тесте.

### Сделать дальше, строго по порядку
1. **Паритет, остаток**:
   - Agent CRUD: `AgentsSettingsPanel` в `renderer/settings/KnowledgeSettingsPanels.tsx`;
   - системные уведомления, 4 тумблера: `general.notifications.permissionRequest|waitingForAnswer|automationResult|goalLimit` в `shared/settings.ts:192`. Проверить, что каждый читается в `qoderBridge/attentionHost.ts`; если нет — подключить. UI есть, потребителя проверить;
   - добавить проверки в E2E `parity-gaps`.
2. **Блоки A–I** — таблица аудита ниже. Делать в указанном порядке (от простого к сложному). Каждому пункту свой E2E и скриншот.
3. **P2**: списки K-P2, L-P2, J-P2 в `docs/S25-HANDOFF.md:40`.
4. **Полный регресс s16…s24** и полный vitest.
   - s16-3 перепроверить: падал на «Could not bring window to the foreground» — Windows не дала тесту вывести окно на передний план.
   - Известный флейк: `checkpointsHost` под нагрузкой падает по таймауту, отдельно проходит.
5. **Конец смены**:
   - KNOWN-EXCLUSIONS: исключение к п.36 — авторизованные автоматизации в goose-режиме `auto`; Preview `inline`; три скрытых ключа taskRuntime; события PermissionRequest/StopFailure; смена data location;
   - DEAD-BUTTONS: секция S25;
   - дописать `docs/S25-REPORT.md`;
   - `node scripts/package-skein.mjs` и `scripts/smoke-installed.mjs`;
   - чистый git status.

### Аудит блоков A–I (13.12.2026, по коду)
Итог: **DONE 4 · PARTIAL 31 · MISSING 21**. Пути от `ui/desktop/src/renderer/`.

| Пункт | Статус | Что уже есть | Чего не хватает |
|---|---|---|---|
| A1 | PARTIAL | `transcript/ToolGroup.tsx` | модель или субагент на вызов, копирование, фильтр ошибок, сводка хода (TTFB, время инструментов, ретраи) |
| A2 | PARTIAL | `settings/PermissionsSettingsPanel.tsx` | пресеты Ask/Auto/Full вместо Read-only/Workspace/Full |
| A3 | MISSING | есть только лимит goal-цикла | бюджет сессии: ходы, время, токены; предупреждение на 80%; мягкая и жёсткая остановка |
| A4 | PARTIAL | retry, branch, checkpoints | повтор упавшего инструмента, Resume после Stop, правка последнего сообщения |
| B1 | PARTIAL | `composer/ContextPopover.tsx` | оценка токенов на чип, pin/exclude |
| B2 | MISSING | — | быстрые действия по выделению |
| B3 | DONE | paste/drop в Composer | E2E light drop-overlay |
| B4 | PARTIAL | «+» меню в Composer | пункт Sites; поиск и список в подменю Skill; Explore; recent/empty/error; клавиатура |
| C1 | PARTIAL | `components/CommandPalette.tsx` | файлы, страницы настроек, модели, MCP, команды Preview, недавние |
| C2 | PARTIAL | `hooks/useGlobalShortcuts.ts` | шорткаты фокуса композера, Preview, Stop, Compact; шпаргалка `?` |
| C3 | PARTIAL | — | шорткат и tooltip у каждого пункта меню |
| D1 | PARTIAL | память | «почему запомнено»: нужно поле source в MemoryEntry |
| D2 | PARTIAL | глобальный AGENTS.md | AGENTS.md проекта, валидация, предпросмотр влияния |
| D3 | PARTIAL | скиллы | редактирование и тест скилла, включение на задачу |
| D4 | DONE | — | поле OAuth-токена скрыть до S22-I |
| E1 | PARTIAL | — | массовые действия над задачами |
| E2 | PARTIAL | экспорт, fork | шаблоны и сниппеты, дублирование задачи |
| E3 | DONE | уведомления и трей | — |
| E4 | PARTIAL | терминал | профили, запуск выделенного, history, чип cwd |
| E5 | PARTIAL | — | fallback-цепочка, авто-выбор, фактическая модель в чате |
| E6 | MISSING | — | панель Sites (папки с `index.html`), пункт в «+» |
| F1–F7, F10–F12 | PARTIAL | — | токены вместо примерно 1268 inline-стилей; компонент tooltip 400 мс; скелетоны; ресайз панелей с сохранением; центр уведомлений; английские строки в Memory/Rules/MCP |
| F9 | DONE | — | — |
| G1 | PARTIAL | — | запуск субагента с ролью/моделью из UI, бюджет |
| G2 | PARTIAL | — | accept/reject по хункам, «Explain this diff» |
| G3 | PARTIAL | — | поиск по вебу и задачам, фильтры |
| G4 | DONE | — | — |
| G5 | PARTIAL | — | статус-бар, debug-бандл без ключей |
| G6 | MISSING | — | dry-run для опасных действий |
| H1–H7 | PARTIAL / MISSING | — | вкладка Subagents в доке; отдельное окно на субагента (singleton, Jump to parent); тост при завершении; очистка и экспорт; E2E `subagent-window` |
| H8 | MISSING | — | pill «Background tasks running · N»: токены `--task-queue`/`--task-attention`, E2E `background-tasks-pill` |
| I1–I7 | MISSING | — | реестр `QuickAction`, затем радиальное меню; E2E `radial-menu` |

Порядок «от простого к сложному» — пункты блоков A–I:
1. A1 add-ons.
2. Шорткаты C2 и шпаргалка `?`.
3. Палитра C1.
4. Подменю Skill (B4).
5. i18n-хвосты F8/F12.
6. «Почему запомнено» (D1).
7. H4/H5.
8. Pill фоновых задач (H8).
9. E1/E2.
10. Бюджет сессии (A3).
11. Sites (E6) и пункт в «+» (B4).
12. A4.
13. D2/D3.
14. Реестр QuickAction (I5), затем радиальное меню.
15. Окно субагента (H1/H2).
16. G5/G2/G3.
17. G6/E5/E4.
18. Полировка F.

Известный разрыв в оценке: всего этого примерно на десятки часов работы.

## EN

### State
- Last commit `5dec722`, clean git status.
- P1 items 1–8, L-P1, J-P1 and M-P1 are done with E2E.
- Parity, done:
  - all 6 taskRuntime keys (3 have UI and a consumer, 3 are schema-only because Skein has no such feature);
  - user hooks editor: 7 events Goose really sends; one script per hook; engine restart to apply, because goose loads plugin hooks when it starts.
- Passed E2E: native-menus, slash-menu, m-p1-ui, parity-gaps (with Phase B), user-hooks, s16-2.

### Next, in order
1. Agent CRUD, the 4 notification toggles (check their consumers), and their checks in `parity-gaps`.
2. Blocks A–I, in the order of the audit table above.
3. P2.
4. Full regression and vitest.
5. End of shift: exclusions, dead buttons, report, packaging and smoke test.
