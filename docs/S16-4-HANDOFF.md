# Handoff: S16-3 / S16-3.1 / S16-3.2 / S16-3.3 → S16-4 (Skein на Goose Desktop v1.62.0)

> S16-4 завершена. Следующий handoff: [S17-HANDOFF.md](./S17-HANDOFF.md).

Дата: 2026-12-10
Автор: Bbotirov
Репозиторий: `C:\Users\user\Desktop\Agent-Workspace\qoder-goose-shell`, ветка `main`, последний коммит S16-3 — см. `git log` (без push).

## 1. Состояние на конец S16-3

- Блоки A–H S16-3 сделаны и закоммичены; итоги и проверки — `docs/S16-REPORT.md` §7–9.
- Финальные проверки (из `ui/desktop`):
  - `pnpm run typecheck`: 0 ошибок;
  - `pnpm run test:run`: 209 passed / 19 skipped (228);
  - `pnpm run build`: ok;
  - `test:s16-e2e`: 5/5;
  - `test:s16-2-e2e`: 8/8 + Phase B;
  - `test:s16-3-e2e`: 8/8 + Phase B + hygiene.
- S16-4 не начиналась.

## 1.1 Состояние после S16-3.1 (субагенты + рамка мониторов)

- Сделано: summon в изолированном конфиге и в Connectors, карточки субагентов в чате с транскриптом и Stop, секция Subagents в Task feed, read-only Local Subagents, mint-рамка на каждом дисплее. Подробности: `docs/S16-REPORT.md` §11; ACP-факты: `docs/S16-31-ACP-SUBAGENTS.md`.
- Новые проверки: `pnpm run test:s16-31-e2e` (сценарии `subagents`, `frames`; фильтр `S16_31_ONLY`, `S16_31_KEEP_TMP=1`). Unit: `subagents.test.ts`, `subagentsUi.test.ts`, `screenFrames.test.ts`.
- Что учесть в S16-4:
  - Транскрипт субагента идёт опросом `session/export` раз в 1,5 с (`renderer/store/subagentStore.ts`). Если в новой версии Goose появится стрим шагов субагента, заменить опрос на него.
  - Stop отменяет весь ход (`session/cancel`); отдельный cancel субагента в ACP нет.
  - Запросы разрешений субагента приходят с sessionId родителя. Для plan mode и параллельных задач (S16-4 п. 1, п. 5) это значит, что approval нельзя привязать к конкретному субагенту.
  - Рамка и HUD (`qoderBridge/computerUseBanner.ts`, `screenFrames.ts`) реагируют только на computer-use вызовы самой задачи.
- Отдельное окно «Open subagent» не делалось (необязательно, в Qoder 0.6.8 нет).

## 1.2 Состояние после S16-3.2 (паритет UI)

- Сделано: Recap, Skills & MCP «used in this task», Web reading и Source, Artifact, реальные плагин-хуки Goose, палитра «/» с Command Pack и агентами, ручные `/compact` и `/clear`, поповер Context window, уникальные цвета субагентов, диффузная рамка. Подробности: `docs/S16-REPORT.md` §12.
- Новые проверки: `pnpm run test:s16-3-2-e2e` (сценарии `recap`, `hooks`, `slash-menu`, `compact`, `context-popover`, `clear`, `subagent-colors`, `diffuse-frame`; фильтр `S16_32_ONLY`, `S16_32_KEEP_TMP=1`). Unit: `recap.test.ts`, `taskInsights.test.ts`, `hooksHost.test.ts`, `slashItems.test.ts`, `contextBreakdown.test.ts`, `subagentColors.test.ts`, `screenFrames.test.ts`, `clearTask` в `stores.test.ts`, досев пака в `skillsHost.test.ts`.
- Что учесть в S16-4:
  - Сообщение, которое начинается с `/имя`, Goose 1.62 перехватывает как свою slash-команду и ищет навык в том числе в домашних каталогах пользователя. Палитра поэтому ставит текст пользователя первым, а навыки команд называются `skein-*`. Пункт 4 скоупа («палитра команд») частично закрыт палитрой «/» в композере; глобальной палитры по хоткею по-прежнему нет.
  - Правая панель рендерится только при ширине окна ≥ 1400 px. E2E S16-3.2 разворачивает окно; новые E2E панели должны делать так же.
  - Хуки: `SubagentStart/Stop` Goose не эмитит; для параллельных задач (п. 5) журнал хуков общий, разделение по `session_id` уже есть.
  - `contextPercent` в store только растёт (максимум из `usage_update`). После компакции индикатор не уменьшается — кандидат на исправление вместе с plan mode.
  - Пустые сессии Goose не попадают в `sessions.list()` до первого сообщения.

## 1.3 Состояние после S16-3.3 (Workspace tools и плагины)

- Сделано: кнопки Files/Terminal/More tools и поповер Tools, панель Workspace files, терминал на `node-pty`, Create plugin, плагин-хост (`<dataDir>/plugins`, `installed_plugins.json`, `enabledPlugins`) с вкладкой `Extensions → Plugins`, шаблоном и UI в песочнице. Подробности: `docs/S16-REPORT.md` §13.
- Новые проверки: `pnpm run test:s16-3-3-e2e` (сценарии `tools`, `files`, `terminal`, `create-plugin`, `plugin-host`; фильтр `S16_33_ONLY`, `S16_33_KEEP_TMP=1`). Unit: `workspaceTools.test.ts`, `pluginsHost.test.ts`.
- Что учесть в S16-4:
  - Перезапустить на разблокированном экране три desktop-сценария, которые в S16-3.3 не прошли из-за заблокированной станции: `S16_3_ONLY=notepad`, `S16_31_ONLY=frames`, `S16_32_ONLY=diffuse-frame`.
  - Нет моста MCP Apps для UI плагина (KNOWN-EXCLUSIONS п. 14). Если он нужен, нужен preload окна плагина с узким API: вызов инструмента своего MCP и отправка промпта в задачу.
  - MCP плагина подключается при создании сессии. Чтобы тумблер действовал на открытую задачу, нужен перезапуск её сессии.
  - `node-pty` — нативный модуль вне бандла. При упаковке (`electron-forge make`) проверить, что `node_modules/node-pty` с prebuild попадает в asar-unpacked.
  - Песочницы путей в Goose нет: границы задачи Create plugin держатся на системной инструкции.

## 2. Скоуп S16-4 (из `Qoder-vibe/prompts/S16-AGENT-PARITY.md` §4, §7.4)

1. **Plan mode** (аналог ExitPlanMode). У Goose 1.62 нет; сначала проверить, что даёт ACP: режимы сессии и `session/set_mode`. Если подходящего нет — режим в мосте: инструменты записи запрещены, пока пользователь не утвердит план.
2. **Multi-file diff review**: просмотр изменений хода по файлам перед принятием. Источник диффа — теневой git чекпоинтов (`checkpointsHost.ts`): сравнение чекпоинта «перед prompt» с рабочим деревом.
3. **Уведомления / tray**: Electron `Notification` + tray + бейдж в Sidebar (§7.4.9). Поводы: конец хода, ожидание approval, ask_user, итог automation.
4. **Hotkeys / палитра команд**: база есть в `renderer/hooks/useGlobalShortcuts.ts`. Палитры пока нет.
5. **Параллельные задачи** (§7.4.7): проверить, как Goose обслуживает конкурентные сессии в одном `goose serve`. При ограничении — очередь с UI.
6. **`web-image-search`**: MCP с DuckDuckGo без ключа, Brave/SerpAPI по ключу из env.
7. **`image-gen`**: MCP для `/images/generations` OpenAI-compatible, NVIDIA NIM SDXL, локальный ComfyUI/SD. Ключи только из env/vault. Только картинки.
8. Правило мёртвых кнопок действует: каждый затронутый экран чистится сразу.

## 3. Открытые вопросы, найденные в S16-3

- **Нестабильность E2E S16-3 после стресс-сценария D.** Ход на 600+ сообщений при `GOOSE_CONTEXT_LIMIT=12000` нагружает Goose и renderer. Наблюдались:
  - один раз Goose перестал писать лог посреди стресс-хода (таймаут 300 с);
  - один раз F не увидел running-процесс за 45 с.

  В последнем полном прогоне всё зелёное. При таймауте F скрипт печатает строку `F diagnostics` и снимает `docs/shots/S16-3-F-failure-debug.png`. Если сбой повторится, начать с этих данных; возможный шаг — запускать D последним.
- **Меню More → Compact context** в TaskHeader теряет hover-подменю при тяжёлом ре-рендере. В тесте стоит повтор. Для пользователя стоит открывать подменю по клику, а не только по hover.
- **Builtin `memory` и `computercontroller`** пишут в лог Goose `server error … connection closed: initialize request` при старте сессий. Функционально не мешает (E2E зелёные), но причина не разобрана.
- **Hooks** — возвращены в S16-3.2 как реальные плагин-хуки Goose (KNOWN-EXCLUSIONS п. 12).
- **`computer-use` MCP** — только Windows и UIA: нет скриншотов для модели и кликов по координатам (KNOWN-EXCLUSIONS п. 13).

## 4. Как работать (проверено в S16-3)

- Перед любым E2E — `pnpm run build` в `ui/desktop`: E2E запускают собранный `.vite`.
- Фильтр сценариев S16-3: `S16_3_ONLY=automations,code-index,checkpoints,compaction-retry,usage,processes,dnd,notepad`. Сохранить tmp-папку прогона: `S16_3_KEEP_TMP=1`.
- **Сценарий H (Notepad)**: перед запуском Notepad должен быть закрыт, иначе сценарий откажется работать. Сценарий снимает копию `%LOCALAPPDATA%\Packages\Microsoft.WindowsNotepad_8wekyb3d8bbwe\LocalState` и возвращает её побайтно. Не менять этот механизм без повторной проверки md5 до/после.
- Логи Goose прогона: `.tmp-e2e-s16-*/run-*/goose-root/state/logs/cli/<дата>/*.log`; main-лог Electron: `.../user-data/logs/main.log`.
- Глобальный npm-кэш на машине повреждён: зависимости `docs-reader` ставятся с собственным `--cache` (`scripts/build-all.mjs`).
- Правила смены остаются:
  - `GOOSE_PATH_ROOT` при любом ручном вызове `goose.exe`;
  - не трогать `%APPDATA%\Block\goose`, `~/.config/goose`, `qoder-vibe-app`;
  - `Qoder-vibe` только для чтения;
  - ключи только из env;
  - UTF-8 без BOM;
  - коммит после каждого блока, без push.

## 5. Дополнение по финальному аудиту (2026-12-10)

Источник: `Qoder-vibe/prompts/FINAL-FUNCTION-AUDIT.md` (полная матрица Qoder → Skein).

Найдены «портированные, но инертные» контролы — их обязательно закрыть в S16-4 (подключить или удалить):
- **Goal mode / Plan mode** в композере: поля `goalMode`/`planMode` доходят до `shared/chat.ts`,
  но мост их игнорирует — режимы визуальные. Сделать реальными (план до инструментов; цель + лимит).
- **Task goal / Task monitor**: монитор-режим влияет на RightDock, но goal-хедера и лимита нет.
- **Уведомления/tray**: General.notifications и tray.onWindowClose сохраняются, но не применяются;
  MyAttention notifications тоже. Подключить Notification/tray + close-to-tray.
- **Git settings** (branch prefix, commit instructions, force push): сохраняются, не используются —
  прокинуть в rules/system prompt (force push — в deny-policy) или убрать страницу.
- **Worktrees**: страница сканирует git worktrees, но управления нет — скрыть или сделать базовый
  менеджер (кандидат S18).
- **Conversation display** (compact tool cards, timestamps, token metrics): настройки не влияют на
  TranscriptView — подключить или убрать.
- **AppShot**: API-заглушка с ошибкой «not enabled in S16-1» — скрыть контрол или реализовать (S18).

Также в S16-4: поиск по файлам/сообщениям (сейчас только заголовки чатов), действия сообщений
(copy ответа, retry через fork), Source/Web reading (если не закрыты в S16-3.2), и сплошной
«правда настроек» аудит: каждая настройка имеет эффект либо удалена.
