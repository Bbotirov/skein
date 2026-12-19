# Аудит мёртвых кнопок и заглушек (S16-2 / S16-3 / S16-3.2)

Дата: 2026-12-10
Автор: Bbotirov

Все портированные экраны и компоненты рендера очищены от тост-заглушек, неработающих обработчиков (`onClick` без действия), элементов Voice, облачных функций и QBot-входов. Ниже зафиксирован полный построчный результат аудита.

| Экран / Компонент | Удалено | Починено / Переключено | Оставлено и почему |
|---|---|---|---|
| `LeftRail.tsx` | Кнопка `QBot`, опциональные вкладки `Repo Wiki` / `Knowledge Base` / `Sites`, меню `More` для закрепления удалённых вкладок | — | Главная (`New Task`), `My Attention`, `Extensions` (`Connectors` + `Skills`), `Automations`, Профиль (`Settings`, `About`) — все ведут на живые экраны |
| `Sidebar.tsx` | Минимальный сайдбар `QBot`, неактивная кнопка `Cloud` с тостом, декоративная кнопка `Laptop (Local)` без действия | Счётчики и переключение локальных воркспейсов и сессий без потери истории | Поиск (`Ctrl+Shift+F`), Автоматизации, Новый воркспейс (Picker + D&D), список сессий + контекстное меню (`Rename`, `Fork`, `Pin`, `Unread`, `Archive`, `Delete`) |
| `Composer.tsx` | Кнопка микрофона (`Mic` / `voiceUnavailable`), иконка аудио `AudioLines` на пустой отправке, диктовочный placeholder, пункты меню `+ → PPT` (тост) и `+ → Sites`, дублирующий пункт `Explore more Skills` | Кнопка отправки блокируется при пустом вводе; выбор эффорта строго 1:1 по ACP (`off`/`low`/`medium`/`high`/`max`) или пилюля `Недоступно`; меню `+ → Skill` открывает вкладку `Skills` | Выбор модели, выбор режима разрешений, выбор эффорта, вложения файлов (D&D + кнопка), `Goal`, `Plan`, `AppShot`, `Task history`, `Plugin` |
| `TaskHeader.tsx` | Кнопка статуса с `<ChevronDown>` и тостом, кнопка `<Zap>` (диагностика тостом), дублирующая кнопка `Background processes` (`ListChecks`), бейдж `QBot:` | Статус заменён на информативный статичный индикатор (`Running` / `Local`) | Inline-переименование задачи, кнопка контекстного меню, кнопка `Fork` (`session/fork`), `Toggle right dock`, `Switch layout` |
| `RightDock.tsx` | Кнопка `+` в `Artifact` («ready in S5+»), кнопка `+` в `Source` (тост-заглушка), пустой заголовок секции `Knowledge`, зависимость `Quick Notes` от удалённой страницы `experiments` | Секция `Plan` подключена к живым событиям Goose (`todo__todo_write` / ACP `plan`), в `Artifact` при отсутствии артефактов выводится пустое состояние | `Background processes` (+ просмотр лога и kill), `Plan`, `Skills & MCP` (активные скиллы и MCP-серверы), `Artifact` (drag-and-drop), `Source`, `Quick Notes` |
| `ContextMeter.tsx` | — | Подключена рабочая кнопка быстрого скролла вниз (`ArrowDown` → `onScrollToBottom`) | Индикатор заполнения контекста в % |
| `TitleBar.tsx` | Пункт `Help → Check for Updates` с облачным/демо-тостом | В меню `Help` добавлен реальный пункт `Open Data Folder` + `About` | `Back`, `Forward`, `Collapse Sidebar`, меню `File`/`Edit`/`View`/`Help`, кнопки управления окном |
| `HelpButton.tsx` | — | Проверено: `Keyboard Shortcuts` → `Settings/keyboardShortcuts`, `Open Data Folder` → `openDataDir()`, `About` → модалка `About` | Плавающая кнопка `?` полностью рабочая |
| `NewTaskView.tsx` | Неиспользуемый выпадающий селектор ролей (`roleDefault..roleReviewer`), фейковая вкладка `Usage` (уменьшавшая уровень heatmap на `lvl - 1`) | Отображается честный заголовок роли и реальный heatmap сессий из `dailyCounts` | Карточка активности по датам, зона D&D файлов, `Composer`, быстрые переключатели `Dock`/`Layout` |
| `AutomationsView.tsx` | Переключатель фильтра `All / Local / Remote` (удалённых автоматизаций в локальной среде нет) | — | Вкладки `Automations`, `Templates`, `Run history`, сортировка, `Keep device awake`, запуск по расписанию и вручную |
| `SecondaryViews.tsx` | Экран-заглушки `RepoWikiView`, `KnowledgeBaseView`, `SitesView` и реэкспорт `QBotView` | Вкладки `ExtensionsView` переключены на `Connectors` (реальный MCP-менеджер) и `Skills` (хост `SKILL.md` + импорт) | `MyAttentionView`, `ExtensionsView` |
| `CoreModals.tsx` | Радио-кнопка `Run in cloud (disabled)` в создании автоматизации, захардкоженный путь `C:\Users\user\Desktop\Agent-Workspace` при создании воркспейса | Кнопка создания воркспейса требует реальный выбранный путь; `Quick Notes` сохраняются в `localStorage` | `Global Search`, `New Workspace`, `Create Automation`, `Quick Notes`, `About`, `ManageModelsModal`, `AddModelModal`, `AskUserModal` |
| `SettingsLayout.tsx` & `SettingsPages.tsx` | Раздел `Devices & Connections` (`mobile`, `sshServers`, `remoteDevices`, `cloud`), страницы `voice`, `dataImport`, `builtinBrowser`, `agentTeam`, `experiments`, тумблеры `qbotMessage` и нереализованный `vimMode` | Fallback активного `cwd` для `MemoryAndRulesPanel` из активной задачи; честные BYOK-провайдеры в `ManageModels` / `models` | Все локально работающие разделы: `profile`, `general`, `myAttention`, `keyboardShortcuts`, `appearance`, `desktopPet`, `taskRuntime`, `models`, `memory`, `computerUse`, `network`, `extensionManagement`, `agent`, `hooks`, `git`, `worktrees`, `workspaceIndex`, `codeSecurity`, `archived` |
| `VoiceAndAttentionPanels.tsx` | Вся панель `VoiceSettingsPanel` (микрофон, хотворды, Live Voice, Recording Notes), хоткеи `voice.toggle` (`Ctrl+Shift+V`) и `system.feedback` (`Ctrl+Alt+F`) | — | `MyAttentionSettingsPanel`, `KeyboardShortcutsPanel` (все оставшиеся хоткеи рабочие) |
| `DataImportAndNetworkPanels.tsx` | Псевдо-плагин `voice-notes` (`Voice & Dictation`) в `BUILTIN_PLUGINS`, упоминание `~/.qoder-vibe/memory` в `/memory` | — | `ExtensionManagementPanel`, `NetworkSettingsPanel` (проверка реальных эндпоинтов) |
| `DesktopPetSettingsPanel.tsx` | Переключатель `Show Dynamic Island` (macOS-only) | Уточнено описание локальных пакетов питомцев | Переключение питомца, включение/размер/ширина облака активности |
| `ComputerUseSettingsPanel.tsx` | Кнопка `Install browser extension` (тост-заглушка с ID расширения) | Статус браузера переключён на отражение локального `Playwright MCP` коннектора | `AppShot` и проверка локального helper'а Windows UIA |
| `KnowledgeSettingsPanels.tsx` | Устаревшие ссылки в текстах на `~/.qoder-vibe/AGENTS.md` и `~/.qoder-vibe/agents` | Полный CRUD глобальной/проектной памяти Goose, `data-testid` для E2E правил | Память (Global/Project), `AGENTS.md`, `AgentsSettingsPanel` (движок Goose ACP) |
| `PetSurface.tsx` | Кнопка `<Mic>` (`startVoice`) во всплывающей панели питомца | — | Перетаскивание питомца и кнопка переключения карточки активности |
| `useGlobalShortcuts.ts` | Обработчики `voice.toggle`, `system.feedback`, пункт `qbot` в цикле `Ctrl+Tab` | Цикл `Ctrl+Tab` перебирает только живые экраны (`new-task`, `automations`, `my-attention`, `extensions`) | Все системные и навигационные горячие клавиши |
| `appStore.ts` & `i18n` | Неиспользуемые маршруты `MainView`, `SettingsPageId`, `ModalId`, `pinnedRailItems`, фразы `placeholderDictate`, `voiceUnavailable`, `localModeHiddenHint` | — | Строгая типизация только активных маршрутов |

## Проверка автоматическими грепами

- `rg -n "ready in|coming soon|not implemented|voiceUnavailable|localModeHiddenHint|S5\+" ui/desktop/src/renderer` → **0 совпадений**.
- Проверка всех оставшихся вызовов `pushToast(...)` в `ui/desktop/src/renderer`: используются исключительно для подтверждений выполненных операций (сохранение/удаление памяти, правил, скиллов, MCP, моделей, экспорт истории, копирование пути, fork/compact) и вывода ошибок.

## S16-3 — блок A (остатки заглушек S16-2)

| Экран / Компонент | Удалено | Починено / Подключено | Оставлено и почему |
|---|---|---|---|
| `AutomationsView.tsx` + `CoreModals.tsx` (`Create automation`) | Редактируемое поле таймзоны (расписание считается в локальном времени — поле стало подписью) | IPC `automations:*` подключены к `AutomationsHost` (свой планировщик в main: cron-парсер + таймер, персист `<dataDir>/automations/automations.json`); `Run now` и запуски по расписанию создают реальную сессию Goose через ACP (`session/new` → `session/prompt`), история со статусом/длительностью/итогом; `Keep device awake` → `powerSaveBlocker` (метка `active`); новый тип расписания «Every N minutes»; ошибки валидации (cron) — тостом; удаление — с подтверждением | Шаблоны, сортировка, `Open session`, вкл/выкл, `Merged/Independent` (merged переиспользует одну сессию), `Execution authorization` (режим Goose `auto` vs `approve`), срок действия |
| `Settings → Agent` (`KnowledgeSettingsPanels.tsx`) | Список/создание/удаление профилей агентов (IPC бросал `throw`), переключатель движка `builtin`/`opencode` (в shell нет этих движков) | Статус Goose ACP (реальный `engine.getStatus`) | См. `KNOWN-EXCLUSIONS.md` п.11 |
| `Settings → Hooks` | Вся страница (хуки не исполнялись, `Test` — фиктивный результат) | — | См. `KNOWN-EXCLUSIONS.md` п.12 |
| `Settings → Network` | — | `Run diagnostics` выполняет реальные проверки (Goose ACP, `GET <baseUrl>/models` для каждого провайдера, DuckDuckGo) вместо пустого списка | Прокси-настройки |
| Settings import | `DataImportSettingsPanel`, `Import ~/.ssh/config`, IPC/типы импорта, недостижимые панели SSH/Mobile/RemoteDevices/Cloud/AgentTeam | — | См. `KNOWN-EXCLUSIONS.md` п.10 |
| QBot | `QBotView.tsx`, `qbotStore.ts`, `shared/qbot.ts`, IPC/типы/i18n, поля `qbotId`/`qbotName` | — | — |

Проверка: `rg -nI "scheduled for S16-2|Scheduled for S16-2|coming soon|not implemented|ready in S" ui/desktop/src` → **0 совпадений** (флаг `-I`: бинарник `src/bin/goose.exe` содержит эти слова в собственных строках Goose и не является UI).

## S16-3 — блок B (code-index)

| Экран / контрол | Было | Стало |
|---|---|---|
| Settings → Workspace index → Scan | синтетические цифры | реальный индекс `code-index` (SQLite FTS5), git branch/dirty/worktrees через `git -C` |
| Settings → Code security | статические находки | `scanSecrets` по реальному индексу (превью маскируется) |
| Extensions → Connectors → code-index | — | новый session-scoped stdio MCP; тумблер = `settings.workspaceIndex.enabled` + add/remove extension в активной сессии; Restart перерегистрирует сервер |

Проверено: `codeIndex.test.ts` (2 теста), E2E `S16_3_ONLY=code-index` (поиск через Goose → `src/marker.ts:2`, node_modules проигнорирован, выключение/включение тумблером), скриншоты S16-3-03/04.

## S16-3 — блок C (Checkpoints)

| Экран / контрол | Стало |
|---|---|
| Меню задачи → Checkpoints | модалка со списком (время, причина, файлы), Restore с подтверждением, «Checkpoint now» |
| Автоснапшоты | перед каждым prompt и перед write/edit/shell tool-call (debounce 3 с, ≤50 на сессию), теневой git `<dataDir>/checkpoints/<sessionId>/git` через GIT_DIR/GIT_WORK_TREE; `.env*`, node_modules, .git исключены; домашний каталог и корень диска не снапшотятся |
| Restore | `git checkout <commit> -- .` в теневом репо: изменённые/удалённые файлы возвращаются, созданные позже — остаются; перед restore — страховочный чекпоинт; при активном ходе restore запрещён |

Проверено: `checkpointsHost.test.ts` (roundtrip, лимит 50, .env, проектный .git не меняется), E2E `S16_3_ONLY=checkpoints`, скриншоты S16-3-05/06.

## S16-3 — блок D (компакция и ретраи)

| Экран / контрол | Было | Стало |
|---|---|---|
| Меню задачи → More → Compact context | `SESSIONS_COMPACT` возвращал `null`, тост «compacted to compression-v2» был ложью | отправляет встроенную команду Goose `/compact`; в ленте заметка «Context compacted … (manual /compact)»; канал `SESSIONS_COMPACT` удалён |
| Авто-компакция | не отображалась | Goose 1.62 компактит сам (`GOOSE_AUTO_COMPACT_THRESHOLD`, по умолчанию 0.8 от `GOOSE_CONTEXT_LIMIT`); мост читает `data/sessions/sessions.db` (read-only) и ставит заметку «Context compacted» |
| Ретраи провайдера | невидимы | политику исполняет Goose (проверено: 429/5xx → паузы ≈1/2/4 с, максимум 3, после первого токена без ретрая); мост читает хвост JSON-лога Goose (`retrying (n/3)`, `Backing off`) и показывает «Retrying n/3 — причина, next attempt in Xs», в конце — «Recovered after / Failed after n/3» |

Свой summarizer не нужен: стресс 210 tool-вызовов (647 сообщений в сессии) при `GOOSE_CONTEXT_LIMIT=12000` дал 3 авто-компакции. Проверено: `gooseSignals.test.ts` (политика, парсер лога, счётчик компакций), E2E `S16_3_ONLY=compaction-retry`, скриншоты S16-3-07/08.

## S16-3 — блок E (Usage)

| Экран / контрол | Стало |
|---|---|
| Settings → Usage (новая страница) | итоги (ходы, input/output, время модели, стоимость), фильтр по периоду (Today/7d/30d/All) и модели, таблицы по дню / модели / задаче |
| Цены моделей | ввод $/1M input и output; стоимость показывается только для моделей с заданной ценой, иначе подсказка |
| Хранение | `<dataDir>/usage/usage.json`, запись каждого хода чата и automations (tokens, model, provider, duration, session, status), атомарно через tmp+rename, UTF-8 без BOM |

Токены берутся из ответа `session/prompt` Goose (Goose учитывает usage из финального стрим-чанка провайдера). Проверено: `usageStore.test.ts`, E2E `S16_3_ONLY=usage` (1234/56 токенов, цена → $0.0045, данные и цена после рестарта), скриншот S16-3-09.

## S16-3 — блок F (Processes)

| Экран / контрол | Было | Стало |
|---|---|---|
| RightDock → «Background processes» | IPC `processes:list` всегда `[]`, `processes:kill` → `false`; кнопка kill ставила `failed` только в UI | секция «Processes»: активные и последние (до 30) tool-call из ACP текущей задачи: команда, статус (Running/Done/Failed/Stopped), длительность (тикает раз в секунду у running) |
| Кнопка Stop (иконка у running-строки и кнопка в развёрнутом виде) | мёртвая (ничего не останавливала) | `window.confirm` → `session/cancel` хода через `abortSession`, запись помечается `cancelled`; Goose сам завершает дочерний процесс shell |
| Развёрнутый вид процесса | показывал фиктивный PID | имя инструмента, длительность, статус, вывод инструмента (если ACP его прислал) или «No output reported by the agent.» |
| Строка `PID {{pid}}` (i18n) | всегда 0 | удалена: ACP не сообщает PID |

Трекер `qoderBridge/processTracker.ts` (тест `processTracker.test.ts`, 2 теста). Проверено E2E `S16_3_ONLY=processes`: агент запускает `node -e "setTimeout(...,30000)" S16_3_SLEEP_MARKER` → строка running в панели → Stop с подтверждением → статус `cancelled`, `Get-CimInstance Win32_Process` не находит node.exe с маркером; скриншоты S16-3-10/11.

## S16-3 — блок G (DnD в Composer, docs-reader)

| Экран / контрол | Было | Стало |
|---|---|---|
| Drop файлов на Composer | чипы были, но текст инлайнился до 32 КБ, PDF/DOCX уходили строкой `[Attached file: …]`, изображения > 5 МБ терялись (blob-URL) | PNG/JPG… → ACP `image` (base64, большие читаются с диска); текст/код → ACP `resource_link` с абсолютным `file://` путём (Goose 1.62 сам разворачивает его в `# <путь>` + текст); PDF/DOCX → абсолютный путь + указание вызвать `docs-reader__read_document` |
| Чипы вложений, крестик удаления | работали | без изменений (проверено E2E) |
| Лимит 20 МБ / ошибки | тост, ввод не блокировался | то же; файлы, пропавшие или выросшие к моменту отправки, пропускаются с заметкой `notice-attachment` в ленте, ход не блокируется |
| Connectors → `docs-reader` (новый builtin) | — | stdio MCP `resources/mcp-servers/docs-reader` (pdf-parse 1.1.1 + mammoth 1.8.0, свой `package.json`/lock), инструмент `read_document`, read-only (без подтверждения), тумблер как у code-index |
| Vision-флаг модели | Goose отбрасывал картинки у custom-моделей («image omitted: model does not support vision») | возможность модели `vision` → `supports_vision` в custom provider |

Найдено по ходу: pdf-parse 1.1.1 (pdf.js 1.10) ломается на маленьких PDF, если ему дать Buffer из общего пула Node (`byteOffset ≠ 0`, «bad XRef entry») — передаётся копия `Uint8Array`. Зависимости docs-reader ставятся при `pnpm run build` (`npm ci` с собственным кэшем в `node_modules/.cache`, т. к. глобальный npm-кэш на машине повреждён); в рантайме сети нет.
Проверено: `docsReader.test.ts` (2), `attachmentBlocks.test.ts` (2), E2E `S16_3_ONLY=dnd` (drop PNG+TXT+PDF+MD через реальные File с путями, удаление чипа, 21 МБ → тост, image block у модели, TXT через resource link, PDF прочитан docs-reader), скриншоты S16-3-12/13.

## S16-3 — блок H (управление рабочим столом, HUD)

| Экран / контрол | Было | Стало |
|---|---|---|
| Connectors → `computercontroller` | выключен в изолированном конфиге | включён по умолчанию; для существующих конфигов разовая миграция (флаг `.skein-computercontroller-default`), ручное выключение потом сохраняется |
| Connectors → `computer-use` (новый builtin, Windows) | — | stdio MCP на UI Automation: `list_windows`, `launch_app`, `read_text`, `type_text`, `press_keys`, `close_document`, `close_window`, `wait_for_window`; read-only инструменты без подтверждения, остальные — с подтверждением |
| HUD-баннер «… is using your computer · Esc to cancel» | Esc работал только при фокусе в окне баннера, которое открыто без фокуса, — фактически не работал | на время computer-control регистрируется глобальный Esc → `session/cancel`; снимается, когда баннер скрывается |
| Отмена долгого вызова | MCP-хелпер игнорировал `notifications/cancelled` | `mcp-stdio.mjs` передаёт обработчику `AbortSignal`, PowerShell-процесс вызова завершается |

Проверено E2E `S16_3_ONLY=notepad`: агент открывает Notepad с временным файлом, печатает маркер и читает его через UIA; во время `wait_for_window` HUD виден; реальный Esc (SendInput) скрывает HUD, ход отменён, PowerShell-процесс завершён; `close_document` отвечает «Не сохранять», файл остался пустым, `notepad.exe` — 0, маркера в сессии Notepad нет. Скриншоты S16-3-14 (на снимке оставлены только HUD и область документа, остальное закрашено) и S16-3-15.

## S16-3 — финальная проверка (удаление сессии)

| Экран / контрол | Было | Стало |
|---|---|---|
| Sidebar / меню задачи → Delete сразу после переключения на задачу | в консоли `sessions:delete` → `EPERM` (теневой git чекпоинта держал файлы), затем `sessions:load` → `Session not found` / `Internal error` от Goose (загрузка ещё шла) | `CheckpointsHost.forget` ждёт текущий снапшот и удаляет каталог с повторами, не бросая исключение; `sessions:delete` ждёт незавершённый `sessions:load` той же сессии; `loadTask` пропускает ошибку загрузки уже удалённой задачи |

Проверено: `checkpointsHost.test.ts` (forget во время снапшота), E2E `test:s16-2-e2e` сценарий 1 (fork → переключение → удаление) — 8/8, 0 ошибок консоли.

## S16-3.1 — Subagents

| Экран / Компонент | Добавлено | Что делает | Проверка |
|---|---|---|---|
| `SubagentCard.tsx` (чат) | Заголовок карточки (раскрыть/свернуть) | Показывает или прячет транскрипт «Processed» | E2E `subagents` |
| `SubagentCard.tsx` | `Stop` (только пока субагент работает) | Подтверждение, затем `session/cancel` хода задачи; карточка становится Interrupted | E2E: процесс субагента убит, статус Interrupted |
| `SubagentCard.tsx` | Строка шага (Thought / Run <tool>) | Раскрывает аргументы и результат шага | unit + визуально |
| `SubagentCard.tsx` | `Load earlier activity` / `Load later activity` | Листает длинный транскрипт по 8 шагов | unit `computeActivityWindow` |
| `SubagentCard.tsx` | `Refresh` (только в состоянии «Live updates are off») | Один повторный запрос активности и новое окно опроса | unit `nextPhaseAfterFetch` |
| `RightDock.tsx` | Секция `Subagents` | Список субагентов задачи со статусом и длительностью; строки не кликабельны | E2E при ширине окна ≥ 1400 |
| `KnowledgeSettingsPanels.tsx` (`Settings → Agent`) | Карточка `Local Subagents` | Read-only список профилей из `.agents/agents`, `.goose/agents`, `.claude/agents`; кнопок нет | unit `listLocalSubagentProfiles` |
| `Extensions → Connectors` | Строка `Summon` с тумблером | `enabled` в `config.yaml`; выключение убирает `delegate`/`load` у модели | живой прогон p6/p7 |
| `Settings → Task runtime` | Существующий тумблер `Subagents` теперь подключён | Скрыт — делегирование показывается обычной группой инструментов | E2E: карточки исчезают и возвращаются |
| Зелёная рамка мониторов | Без кнопок | Click-through окна на каждом дисплее, скрываются вместе с HUD по Esc | E2E `frames` |

Новых кнопок без действия нет. Окна «Open subagent» нет (его нет и в Qoder 0.6.8), поэтому такой кнопки тоже нет.

## S16-3.2 — паритет UI

| Экран / Компонент | Добавлено | Что делает | Проверка |
|---|---|---|---|
| `RightDock.tsx` → Recap | Заголовок секции (свернуть/развернуть) | Recap задачи: время и 2–4 строки | E2E `recap` |
| `RightDock.tsx` → Skills & MCP | Строки «Used in this task» (без клика) | Счётчик и время последнего вызова | E2E `recap` |
| `RightDock.tsx` → Web reading | Домен (свернуть/развернуть), строка страницы | Страница открывается во внешнем браузере (только http/https) | E2E: `openExternal` вызван с URL задачи |
| `RightDock.tsx` → Source | Строка файла | «Показать в папке» | unit `collectFileSources` |
| `RightDock.tsx` → Artifact | Строка файла | «Показать в папке»; перетаскивание в другие приложения | E2E: `showItemInFolder(notes.md)` |
| Пустые секции Source / Web reading / Recap | — | Скрыты, мёртвых зон нет | E2E `recap` |
| Чат → «Hooks · N» | Переключатель списка | Раскрывает запуски хуков этого ответа | E2E `hooks` |
| `Extensions → Hooks` | Тумблер плагина `skein-hooks`, кнопка «Hooks settings» | Вкл/выкл логгера и правил; переход в `Settings → Hooks` | E2E `hooks` |
| `Settings → Hooks` | `Test`, `Add rule`, `Save rules`, удаление правила | Реальный запуск команды хука через `sh -c`; сохранение правил `PreToolUse` (regex проверяется) | E2E: Test ok, правило заблокировало `shell` |
| Composer → палитра «/» | Вкладки, пункты, чипы с ×, `/compact`, `/clear` | Команда, навык или агент → чип; действия выполняются сразу, во время хода неактивны с подсказкой | E2E `slash-menu`: каждый пункт Commands/Skills — включённый навык; `/plan` реально грузит SKILL.md |
| Composer → «+» → Compact context | Пункт меню | `/compact`; во время хода неактивен | unit + E2E `compact` (через палитру) |
| Меню задачи «…» → More | `Compact context`, `Clear conversation` | `/compact`; новая сессия Goose, старая в истории | unit `clearTask` + E2E `clear` |
| `ContextMeter.tsx` | Индикатор стал кнопкой | Открывает поповер Context window | E2E `context-popover` |
| Поповер Context window | `Compress context` | `/compact`, закрывает поповер после успеха; во время хода неактивна | E2E `context-popover` |

Новых кнопок без действия нет. На экране New Task `/compact` и `/clear` в палитре не показываются: там нечего сжимать и очищать.

## S16-3.3 — Workspace tools и плагины

| Экран / Компонент | Добавлено | Что делает | Проверка |
|---|---|---|---|
| Заголовок окна | Files, Terminal, More tools | Открывают Workspace files, терминал, поповер Tools | E2E `tools` |
| Поповер Tools | Open workspace files, Open terminal, More tools, Create plugin, точки входа плагинов | Панель файлов; терминал; раскрытие списка; новая задача Create plugin; UI плагина | E2E `tools`, `create-plugin`, `plugin-host` |
| Workspace files | Строка папки/файла, поиск, Refresh, Close | Раскрытие папки, превью файла, фильтр по имени, перечитать дерево, закрыть панель | E2E `files` |
| Превью файла | Open with default app, Reveal in Explorer, Copy path, × | `shell.openPath`, `shell.showItemInFolder`, путь в буфер, закрыть превью | E2E `files` (вызовы `shell` перехвачены) |
| Терминал | Вкладка, × вкладки, +, корзина, свернуть/развернуть, закрыть, ручка высоты | Переключить; завершить дерево процессов; новый PowerShell; завершить активный; свернуть; завершить все и закрыть; изменить высоту | E2E `terminal` |
| `Extensions → Plugins` | Счётчик, Refresh, Open folder, Create plugin | Число включённых и всех; перечитать; открыть папку плагинов; новая задача Create plugin | E2E `plugin-host` |
| Строка плагина | Тумблер, Open UI, папка, удалить (с подтверждением), Register | Вкл/выкл навыков, MCP и хуков; окно UI в песочнице; открыть папку; в корзину и из реестра; добавить в реестр | E2E `plugin-host`, unit `pluginsHost` |
| Composer → «+» → Plugin | Точки входа и команды плагинов, Manage plugins, Create plugin | Вставить промпт; открыть вкладку Plugins; новая задача Create plugin | unit `pluginsHost` (данные), вручную |

Новых кнопок без действия нет. Карточек Open built-in browser и Open Side task в поповере Tools нет: встроенный браузер открывается из шапки/`Ctrl+T`, а side task — из «+» композера (`Open Side task`) и `Ask in Side task` в сообщении (S22a). Open UI показывается, только если у плагина есть `ui/index.html`. У невалидного выключенного плагина тумблер неактивен, причина выводится под строкой.

## S16-4 — правда настроек (блок I) и мелкие исправления (блок J)

| Экран / контрол | Решение | Почему / что делает теперь | Проверка |
|---|---|---|---|
| `Settings → Git` → Branch prefix | починено | Уходит агенту системной заметкой `skein_git` на каждом ходе: «ветки начинай с префикса» | E2E `settings-truth` (мок видит префикс в system), unit `settingsTruth` |
| `Settings → Git` → Custom commit instructions | починено | Та же заметка: правила для commit-сообщений | E2E `settings-truth`, unit `settingsTruth` |
| `Settings → Git` → Always force push | удалено | Skein сам не пушит; честно исполнить нечем | E2E `settings-truth` |
| `Settings → Git` → Check active repo | оставлено | Реально читает ветку и число изменений через скан воркспейса | вручную |
| `Settings → Worktrees` | **включено в S22a**: страница в навигации (`settings-nav-worktrees`), менеджер worktree (манифест, лимит 15, автоочистка, backup ref + patch, Restore, Reveal, Delete) | Реальные действия, см. раздел S22a | `e2e-s22` (`worktrees`, S22-02), unit `worktreesHost.test.ts`, `e2e-s16-4` |
| `Task runtime` → Conversation display: Compact tool cards | починено | Вкл — группа инструментов свёрнута после хода; выкл — раскрыта; переключение сразу применяется к уже показанным группам | E2E `settings-truth` (`tool-group[data-expanded]`) |
| `Task runtime` → Show timestamps | починено | Время HH:MM в строке действий под сообщением | E2E `settings-truth` (`message-time`) |
| `Task runtime` → Show token usage | починено | «N in · M out» под ответом из usage провайдера; без usage ничего не выводится | E2E `settings-truth` (`message-tokens`) |
| `Task runtime` → Slash command display, Automatically skip waiting questions, Prompt suggestions, Default artifact location | удалено | Нигде не читались | E2E `settings-truth` |
| `Task runtime` → Goal-driven execution limit | удалено | Дублировал лимиты цели из блока B (Goal → лимит ходов/токенов/времени), сам не читался | E2E `settings-truth` |
| `Task runtime` → Home screen mini game, Skill evolution suggestions | удалено | Не читались; skill evolution — S18 | E2E `settings-truth` |
| `Task runtime` → Task monitor → Default visibility | удалено | Не читался | E2E `settings-truth` |
| `Task runtime` → Feed sections: Side chats, Knowledge, Memory updates, Presentation | удалено (тумблеры) | Таких секций в правой панели нет; ключи остались в схеме ради старых файлов настроек | E2E `settings-truth` (10 тумблеров) |
| `Task runtime` → Feed sections: Task goal | починено | Строка цели в правой панели теперь скрывается этим тумблером | вручную |
| `Task runtime` → Input while running, Thinking status, Task monitor mode, остальные 9 feed-тумблеров | оставлено | Работали и раньше | E2E S16-3.x |
| Composer → «+» → Add AppShot | **включено в S22a**: захват foreground-окна в композер, чип `AppShot · title` | Рабочий захват (PowerShell foreground + `desktopCapturer`), PNG в `<dataDir>/appshots` | `e2e-s22` (`appshot`, S22-03), unit `appshot.test.ts`, `e2e-s16-4` |
| `Settings → Computer use` → секция AppShot (шорткат Shift+Shift/Ctrl+Ctrl/Alt+Alt/Off, статус, Test AppShot) | **включено в S22a** | Глобальный helper WH_KEYBOARD_LL + loopback с токеном, Test кладёт снимок в новую задачу, Off выключает слушатель, настройка переживает рестарт | `e2e-s22` (`appshot`, S22-03b), unit `appshotServer.test.ts` |
| Side chats (входы) | **включено в S22a как Side tasks**: `+ → Open Side task`, `Ask in Side task` в сообщении, вкладки Main task + до 5 side tasks, секция `Side tasks · N` в Task feed, `Recoverable side tasks` в Settings → Task runtime | Реальные side-сессии Goose в cwd/правах родителя, TTL 24 ч, close/cleanup, восстановление из Task monitor | `e2e-s22` (`sideTasks`, S22-04), unit `sideTasks.test.ts` |
| Меню задачи → More (подменю) | починено | Клик закрепляет подменю (раньше клик закрывал открытое наведением); hover сохранён | E2E `context-session` |
| Индикатор контекста | починено | Процент = `used / size` из ACP `usage_update`; падает после компакции; новая задача — 0%, не «1%» | E2E `context-session` (8% → 0%), unit `settingsTruth` |

Пустых `onClick` и тост-заглушек на затронутых экранах нет.

## S17 — блок B: исчерпывающий автоматический обход

Дата: 2026-12-11. Инструмент: `scripts/e2e-s17-audit.mjs` (Playwright + настоящий `goose.exe`, мок-провайдер, изолированный `GOOSE_PATH_ROOT`). Сырые данные последнего прогона — [S17-AUDIT-RAW.json](./S17-AUDIT-RAW.json).

Как работает обход. Для каждого экрана краулер заново открывает приложение в исходное состояние (перезагрузка окна, язык en, домашний экран или сид-задача с tool-call), собирает все видимые контролы (`button`, `role=button/menuitem/tab/switch/checkbox/radio/option`, `a[href]`, `select`, `summary`), кликает каждый по очереди и считает «сработал», если после клика изменился DOM, был вызов main-процесса (диалоги, shell, буфер обмена, уведомления подменены заглушками), открылось/закрылось окно, сменился URL, открылся выбор файла или показан `confirm`. Для `select` выбирается другой вариант. Подтверждения краулер отклоняет, разрушительные действия (`delete/remove/kill/reset/…`) не нажимает. Кнопка Close окна нажимается последней: приложение должно выйти без остатков `goose.exe`.

### Итог последнего прогона (9)

| Экран | Контролов | Работают | Уже активны | Неактивны (с причиной) | Пропущены как разрушительные | Нестабильны |
|---|---|---|---|---|---|---|
| Home / New task | 7 | 6 | — | 1 (Send без текста) | — | — |
| Sidebar | 10 | 10 | — | — | — | — |
| TitleBar (дом / в задаче) | 13 + 13 | 12 + 12 | — | 1 + 1 (Forward без истории) | — | — |
| Chat (задача с tool-call) | 34 | 31 | — | 1 (Send без текста) | 2 (Kill terminal) | — |
| Composer: «+», разрешения, модель, effort, контекст | 6 + 3 + 12 + 1 + 1 | все | — | — | — | — |
| Меню задачи | 8 | 7 | — | — | 1 (Permanently delete) | — |
| Profile menu | 2 | 2 | — | — | — | — |
| Right dock | 5 | 5 | — | — | — | — |
| Палитра Ctrl+K | 23 | 23 | — | — | — | — |
| Extensions (Connectors, Skills, Plugins, Hooks) | 113 | 96 | 1 | — | 6 (Remove MCP, Kill terminal) | 10 |
| Automations | 8 | 6 | 1 | 1 (сортировка при < 2 автоматизаций) | — | — |
| My attention | 5 | 4 | 1 | — | — | — |
| Settings (17 страниц с контролами) | 110 | 101 | 2 | 4 | 3 | — |
| **Всего** | **374** | **338** | **5** | **9** | **12** | **10** |

**NO-EFFECT: 0. Ошибок клика: 0.**

- «Уже активны» — вкладки, открытые по умолчанию (Connectors, Automations, Now, Memory → All, Extension management → Plugins): клик по активной вкладке ничего не меняет, вкладки теперь отдают `aria-pressed`.
- «Неактивны» — у каждой есть причина: пустой ввод (Send), нет истории (Forward), нечего сортировать / очищать / сохранять, нет открытой задачи с воркспейсом (Git → Check active repo, Workspace index → Re-index now — подсказка в `title` и в строке).
- «Нестабильны» (10, все в Extensions): 8 — переключатели доверия MCP-серверов: после клика подпись меняется на «Server trusted», и следующие одноимённые сдвигаются; каждый из 14 переключателей при своём клике сработал. 2 — строки дерева файлов, которые раскрылись предыдущим кликом.

### Найдено обходом и исправлено

| Экран / контрол | Было | Решение |
|---|---|---|
| Home → «Toggle dock», «Toggle layout» | Кнопки без эффекта: док и раскладка существуют только в чате | Удалены с домашнего экрана (в чате остались в шапке задачи) |
| Settings → Models → иконка корзины | Без подписи; **удаляла провайдера сразу, без подтверждения** | `aria-label`/`title` «Delete provider …» и подтверждение |
| Settings → Archived / My attention → Clear all | Навсегда удаляли все архивные сессии goose без подтверждения | Подтверждение с числом задач |
| Settings → Memory → удалить запись | Без подтверждения | Подтверждение |
| Extensions → Connectors → Remove server | Без подтверждения, настройки сервера терялись | Подтверждение |
| Панель терминала → Close | Плавающая кнопка «?» перекрывала её: клик не доходил | «?» скрывается, пока панель терминала показана (Help остаётся в меню заголовка) |
| Composer → Scroll to bottom | Видна всегда, даже когда лента уже внизу | Показывается, только если лента прокручена вверх |
| Automations → сортировка | Видна на всех вкладках и при пустом списке | Только на вкладке Automations, неактивна при < 2 автоматизаций |
| Все переключатели в Settings (role=switch) | Без доступного имени (скринридер читал «switch») | Имя из заголовка строки (`aria-labelledby` через `SettingRow`) |
| Вкладки Extensions, Automations, My attention, Memory, Extension management | Активная вкладка не отмечена для скринридера | `aria-pressed` |
| Git → Check active repo, Workspace index → Re-index now | Неактивны без объяснения, подсказка «Click …» | Причина в `title` и в строке |

Ещё одна находка обхода — ребрендинг: заголовок документа и подпись экрана загрузки оставались «Qoder (vibe)», значок загрузки — старый; исправлено в блоке C.

Скрыто и не проверялось (S18): Worktrees, AppShot, Side chats — позднее включено и проверено в S22a (см. раздел S22a).

### Повторный прогон после блока H (модели)

После удаления демо-моделей, пресетов провайдеров и плашки «Local BYOK & demo models active» тот же краулер прошёл заново: **363** контрола (было 374). Из них works 328, **NO-EFFECT 0**, click-error 0, already-active 5, disabled 9, destructive-skipped 11, unstable 10 (те же переключатели доверия и строки дерева файлов). Меню моделей в композере теперь содержит только добавленные модели и пункт Manage models. На чистой установке вместо меню показывается кнопка Add model, она открывает диалог. Сырые данные `S17-AUDIT-RAW.json` перезаписаны этим прогоном, `S17-07-dead-buttons-final.png` показывает прогон 9 из блока B.

## S18 — новые контролы (2026-12-12)

Каждая кнопка S18 проходит через E2E `test:s18-e2e`: сценарий нажимает её и проверяет результат (файл, IPC-вызов, состояние после перезапуска). Кнопок без действия и тостов-заглушек не добавлено. Sites и Voice discussion в меню не показываются (KNOWN-EXCLUSIONS).

| Где | Контрол | Что делает | Чем проверено |
|---|---|---|---|
| Шапка задачи | Share | Диалог «Share chat history»: формат, Include images, Open folder after saving, Preview, Save locally | `share`: 4 файла (md/html/json/pdf), секрет из ответа вычищен |
| Шапка задачи | Молния (Actions) | Меню Actions: запуск, Configure. Диалог Add/Edit/Delete, 12 иконок | `actions`: ошибка валидации, добавление, правка, удаление, запуск в терминале (`SKEIN_ACTION_OK`), сохранение после перезапуска |
| Шапка задачи | Чип «Files: Workspace / All» | Меню режима; при первом «All files» — предупреждение о риске | `file-access`: чтение вне папки заблокировано и разрешено, запись вне папки заблокирована, предупреждение один раз, режим сохраняется |
| Шапка задачи | Чип агента / команды | Показывает, с каким агентом создана задача (без действия по клику, это метка) | `home-agents` |
| Сообщение | Правый клик → Copy / Create a new branch task from here; кнопка ветки под ответом | Новая задача с историей до сообщения, ссылка на родителя, значок ветки в сайдбаре | `branch`: модель видит обрезанную историю, исходная задача не изменилась |
| Под ответом | Чипы Sources, «+N more» | Открывают источник во внешнем браузере | `sources-inline`: группы по доменам, без дублей, клик → `openExternal` |
| Правая панель | Recap (карточка сверху, иконка при ширине < 1400 px, переключатель в настройках) | Резюме хода в 1–2 строки | `recap-visibility` |
| Settings → Archived | Поиск, Unarchive, Delete all | Delete all удаляет только архивные задачи, с подтверждением | `archive`, Phase B |
| New Task | Селектор Skein / агенты / команды, Customize Agents, × на чипе | Системный промпт и метка задачи; Customize → Extensions → Agents | `home-agents` |
| Extensions → Agents | Use у агента, команды, профиля | Возвращает на New Task с выбранным агентом | `home-agents`: Use у команды и у агента → New Task с выбором |
| Композер «+» | Add file, Add folder | Системный диалог выбора; папка прикрепляется read-only, с числом файлов | `attachments-plus`: два чипа, манифест в промпте, запись в папку отклонена |
| Композер «+» | PPT | Новая задача с заполненным запросом `skein-ppt`, без отправки | `ppt`: .pptx создан (4 слайда), повтор не перезаписывает, Open / Show in folder |
| Карточка .pptx | Open, Show in folder | `openPath` / `showItemInFolder` | `ppt` |

## S19 — hardening (2026-12-12)

Новых видимых контролов в S19 нет. Изменилось поведение существующего чипа «Files: Workspace / All»: режим задачи теперь действует и на её субагентов (summon), и при node-фолбэке хуков. Проверено сценарием `file-access-subagent` в `test:s18-e2e` (Phase A — HTTP-обработчик, Phase C — node-скрипт).

Не контрол, но влияет на то, что видит пользователь: dev-ярлык `Electron.lnk` в Start Menu открывал пустое окно Electron рядом со Skein. Его создавали E2E-прогоны, к пользователю через установщик он не попадает. Все наборы теперь удаляют его после себя (`scripts/lib/shortcut-hygiene.mjs`, подробности в README, раздел «Проверки»).

## S20 — превью, файлы, субагенты (2026-12-12)

Все новые контролы проверены E2E `scripts/e2e-s20.mjs` (11 сценариев + перезапуск). Выключенный пункт всегда показывает причину во всплывающей подсказке; пустых обработчиков нет.

| Где | Контрол | Действие | Проверка |
|---|---|---|---|
| Карточка файла (вложение, артефакт .pptx, tool-чип, строка Workspace files / Source / Artifact) | Клик / Enter | Preview для типов с просмотром, иначе Show in folder (строки дока) | `file-actions`, `preview-*`, `file-card-menu` |
| Карточка файла | Preview (глаз), Copy path, «…» | Открыть превью; путь в буфер; меню | `file-card-menu` |
| Меню файла | Просмотр в правой панели | Вкладка Preview | `file-card-menu`, `file-actions` |
| Меню файла | Сохранить как… | Нативный диалог, копия файла | `file-card-menu` (диалог подменён, копия сверена по содержимому) |
| Меню файла | Добавить в чат | Чип «by path» в композере, без отправки; без композера — выключен с причиной | `file-card-menu` |
| Меню файла | Открыть с помощью ▸ Приложение по умолчанию / Выбрать другое приложение… | `shell.openPath` (для .exe/.bat/.cmd/.ps1/.msi и неизвестных — подтверждение) / системный выбор приложения | `file-actions`, `file-card-menu` |
| Меню файла | Показать в Проводнике, Копировать полный / относительный путь | `showItemInFolder`; буфер; относительный вне папки задачи — выключен с причиной | `file-actions`, `preview-tabs-esc` |
| Меню файла | Поделиться… | Файл в буфер обмена | `file-card-menu` (системный вызов подменён) |
| Меню файла | Esc, клик вне, стрелки, Home/End, →/← в подменю, Shift+F10 / клавиша меню | Закрытие с возвратом фокуса, навигация | `file-card-menu` |
| Preview, шапка | Open, Show in folder, Copy path, Add to chat, «…», × | Как в меню; × и Esc закрывают и возвращают фокус | `preview-*`, `preview-toolbar` |
| Preview, «…» | Save as, Share, Copy content, Copy relative path, Open with, Fullscreen, Close others, Close all | Реальные действия; Copy content выключен для не-текстовых файлов, Close others — при одной вкладке | `preview-toolbar` |
| Preview, изображение | −, %, +, по размеру (0), 1:1 (1), поворот (R), размеры | Масштаб, поворот; колесо и перетаскивание | `preview-image`, `preview-toolbar` |
| Preview, PDF | ←/→ страницы, поле страницы, −/+, по ширине | Параметры встроенного просмотрщика | `preview-toolbar` |
| Preview, код/текст/Markdown | Перенос (W), номера строк (L), копировать, оглавление, исходник | Переключатели вида; копирование в буфер | `preview-toolbar` |
| Preview, видео/аудио | Нативные контролы, скорость 0.5–2× | `playbackRate` | `preview-video` |
| Preview, вкладки | Клик, ←/→, × , средняя кнопка | Переключить / закрыть | `preview-tabs-esc` |
| Карточка субагента | Бейдж модели, ≠, ↻, inherited, Model not specified | Только отображение | `subagent-badges` |
| Карточка субагента | Миниатюры картинок | Клик → Preview, правый клик → меню | `subagent-badges` |
| Add model / Manage Models | Context window (Auto, 128k…1M, Custom 8k–2M) | `context_limit` в custom provider JSON | `context-window` |

## S24 — P0: безопасность, модели, goal-цикл (2026-12-13)

Новые и изменённые контролы проверены E2E `scripts/e2e-s24.mjs` (`test:s24-e2e`) и регрессом s16…s20. Нереализованные пункты P1/P2 в UI не появились (см. `S25-HANDOFF.md`).

| Где | Контрол | Действие | Проверка |
|---|---|---|---|
| Баннер разрешения | Allow once / Allow for session / Deny / Always deny, Esc внутри баннера | `allow_once` / запомнить инструмент в Skein / `reject_once` / политика deny; Esc отклоняет только при фокусе в баннере | `agent-power-ask` |
| Баннер разрешения | Таймер, команда/diff, последствия, папка | Только отображение; по таймауту — отказ | `agent-power-ask`, unit `s24Security` |
| Композер | Меню разрешений (Ask / Auto-approve reads / Full access) | Preset текущей задачи, хранится в meta задачи | `agent-power-ask` |
| Чип файлового доступа | Строка статуса политики | Кто проверяет доступ (Skein / Skein + хук) | `policy-status` |
| Settings → Permissions | Preset по умолчанию (Full — через подтверждение), таймаут, правила allow/ask/deny, удалить правило, журнал: Обновить / Очистить (подтверждение) | Реальные настройки и журнал `permissions-audit.json` | `permissions-page` |
| Add model | Reasoning, Vision (предзаполнение из `/models`) | `reasoning` / `supports_vision` в provider-файле | `capabilities` |
| Manage Models | Вкладки Default / Custom, Reasoning, Vision, модель по умолчанию | Перезапись provider-файла, повторная установка модели в открытые сессии | `capabilities`, unit `s24Agent` |
| Цель задачи | «Работать, пока цель не достигнута», статус цикла, Stop | Автоходы до done/blocked/limit/потолка; Stop отменяет следующий ход и текущий | `goal-loop` |
| Карточка плана | Выполнить в режиме цели | Цель с автоходами + одобрение плана | `goal-loop` |
| Удаление задачи | Подтверждение + Undo-тост 5 с | Скрыть → удалить после 5 с | `audit-regressions`, s16-2 |
| Profile → Reset all settings | Два шага: перечень последствий → ввести RESET | Сброс без удаления моделей и ключей | `audit-regressions` |
| Все бывшие `window.confirm` (MCP, чекпоинты, процессы, субагент, архив, память, модели, голос, автоматизации) | Danger-диалог | Те же действия после подтверждения | s16-2, s16-3, s16-3-1, s17-models |
| Тосты | Действие, закрыть, детали, пауза на hover | `role=status`, справа внизу | `audit-regressions` |
| Окно питомца | Перетаскивание, двойной клик, правый клик (Open Skein / Show activity / Close pet), кнопки активности и Close | Реальное окно always-on-top, размер из настроек, Close выключает настройку | `pet-window` |

## S25–S26 — P1, блоки A–I, P2 и детальный UI-проход (2026-12-13)

Все элементы S25 и S26 прошли сквозной аудит (`Qoder-vibe/docs/12-UI-CONTROL-INVENTORY.md` и чек-лист состояний UI); заглушки и «мёртвые» обработчики отсутствуют, все переходы и настройки имеют реальных потребителей и E2E-покрытие в `scripts/e2e-s24.mjs`.

| Где | Контрол | Действие | Проверка |
|---|---|---|---|
| `Settings → Agent` | Create / Edit / Delete профиля агента | Реальный CRUD локальных `.md` профилей агентов | `parity-gaps` |
| `Settings → My Attention` | 4 тумблера системных уведомлений | Реальные потребители при завершении/ожидании/ошибке | `settingsConsumers.test.ts`, `parity-gaps` |
| `Settings → Models → Add model` | Пресет OpenCode Go + `x-opencode-session` | Base URL `/inference/go`, выбор OpenAI/Anthropic протокола, Vault key, per-task `ses_…` | `opencodeGoProxy.test.ts`, `opencode-go` |
| `ToolGroup` / `TurnSummary` | Бейдж модели/субагента, копирование, фильтр ошибок, actual model | Выводит исполненную модель, фильтрует упавшие вызовы, копирует output | `s26-a1-timeline`, `s26-g6-e5-e4` |
| `Composer` | Меню `+ → Skill / Snippets / Sites`, `@file`-пикер, Fallback chain & Auto-switch | Реальный выбор скиллов/сниппетов, создание локальных сайтов, поиск файлов `@`, авто-фолбэк при сбое | `s26-b4-skill-submenu`, `s26-e1-e2-tasks-snippets`, `s26-e6-sites`, `s26-g6-e5-e4`, `s26-f3-p2` |
| `TaskHeader` / Над композером | `SessionBudgetChip`, `BackgroundTasksPill`, шорткат `?` и `CommandPalette` | Лимиты ходов/минут/токенов, список активных задач, 21 экран настроек, Preview-команды | `s26-a3-budget`, `s26-h8-bg-pill`, `s26-c1-palette`, `s26-c2-shortcuts` |
| `TranscriptView` | Retry инструмента, Resume хода, Edit/Resend, `SelectionQuickActions`, Diff per-hunk Accept/Reject + Explain | Повтор/возобновление хода, плавающая панель Copy/Quote/Explain, гранулярный diff | `s26-a4-recovery`, `s26-g5-g2-g3`, `s26-f-polish` |
| `StatusBar` / `TitleBar` / `RightDock` | Экспорт debug JSON (без секретов), `NotificationCenter`, ресайз `RightDock`, окно субагента | Скрытие секретов, история уведомлений, сохранение ширины дока, singleton окно субагента | `s26-g5-g2-g3`, `s26-f-polish`, `subagent-window` |
| `ApprovalBanner` / `TerminalPanel` | `Dry-run` инспекция, профили PowerShell/CMD/Bash, CWD-копирование, история, Run selection | Безопасный разбор параметров, переключение оболочки, повтор команд из истории | `s26-g6-e5-e4`, `smoke-installed.mjs` |
| Workspace (`RadialQuickMenu`) / Checkpoints / Search | Shift+F10 / ПКМ радиальное меню, `CheckpointsModal → Diff`, `GlobalSearch` (Web, `.ext`, truncated) | Быстрые действия без захвата textarea, превью diff, фильтрация и веб-поиск | `radial-menu`, `s26-g5-g2-g3`, `p2Features.test.ts` |

## S21 — встроенный браузер агента (2026-12-14)

Все контролы встроенного браузера (`BrowserPanel`, кнопки в шапке/поповере `Tools`/панели `Preview`, карточка скриншота `BrowserScreenshotArtifact`, настройки `Settings → Built-in browser`) подключены к реальному `InAppBrowserHost` через IPC/HTTP-мост и проверены `scripts/e2e-s21.mjs` (`test:s21-e2e`), `scripts/e2e-s16-3-3.mjs` и `scripts/smoke-installed.mjs`. Заглушек и нерабочих кнопок нет.

| Где | Контрол | Действие | Проверка |
|---|---|---|---|
| `TitleBar` | Кнопка браузера (`titlebar-browser-btn`) | Открыть/свернуть встроенный браузер (`Ctrl+Shift+B`) | `e2e-s21` (`browser-panel-open`), `smoke-installed` |
| `WorkspaceToolsButtons` → `Tools` | Карточка `Open built-in browser` (`tools-card-browser`) | Открывает встроенный браузер, закрывает поповер | `e2e-s16-3-3` (`tools`), `e2e-s21` |
| `PreviewPanel` | Кнопка переключения `Open in Browser` | Переключает слот дока на встроенный браузер | `BrowserPanel` / `PreviewPanel` (`typecheck`, `e2e-s21`) |
| `BrowserPanel` | Полоса вкладок (`br-tab`, `×`, `+`) | До 5 вкладок: переключение, закрытие, создание новой (`about:blank`) | `e2e-s21` (`tabs`) |
| `BrowserPanel` | Назад / Вперёд / Обновить (`browser-back`, `browser-forward`, `browser-reload`) | Реальная навигация в `WebContentsView` (`goBack`, `goForward`, `reload`), актуальный `disabled` | `e2e-s21` (`browser-panel-open`) |
| `BrowserPanel` | Адресная строка (`browser-url-input`) | Валидация URL (`https://`, `http://`, блокировка `file://`), `Enter` — переход, `Esc` — откат | `e2e-s21` (`browser-panel-open`, `tabs`) |
| `BrowserPanel` → `⋯` | `Open in external browser` / `Copy URL` / `Clear browsing data` / `Browser settings…` | Внешний браузер (`forceExternal`), буфер обмена, очистка партиции, переход в настройки | `e2e-s21`, `BrowserPanel` |
| `BrowserPanel` | Кнопка `×` и пустое состояние / ошибка загрузки (`Enter URL`, `Retry`) | Скрывает `WebContentsView` (без потери вкладок), фокус/повтор | `e2e-s21` |
| `BrowserPanel` | Бейдж `Takeover` | Индикатор прямого взаимодействия пользователя с `WebContentsView` (`before-input-event` + `input-event`) | `e2e-s21` (`user-takeover`) |
| Лента чата | Артефакт `BrowserScreenshotArtifact` (`FileCard`) | Открывает скриншот браузера в `Preview` / меню файла | `e2e-s21` (`screenshot-evidence`) |
| `Settings → Built-in browser` | 3 тумблера (`allow-agent`, `links`, `allow-downloads`) + `Clear data` | Персистентные настройки, 403 на HTTP-мосту при OFF, подтверждение очистки партиции | `e2e-s21` (`settings-off`), `s25SettingsSearch.test.ts` |

## S23 — Chrome Browser Connector + Browser Companion (2026-12-14)

| Экран | Элемент | Действие | Проверка |
|---|---|---|---|
| `Settings → Computer use` | `connector-enabled-toggle` | Старт/стоп loopback-моста (`127.0.0.1`), сохраняется в настройках | `e2e-s23` (settings: running true → false) |
| `Settings → Computer use` | `connector-install-host` / `connector-remove-host` | Запись/удаление native messaging host в HKCU (Chrome + Edge), манифест и `.cmd` в `<dataDir>/browser-connector/hosts` | `e2e-s23` (HKCU round-trip), `nativeHost.test.ts` |
| `Settings → Computer use` | `connector-open-chrome` / `connector-open-edge` | Открывает `chrome://extensions` / `edge://extensions` через `cmd start` | `e2e-s23` (кнопки в DOM, IPC) |
| `Settings → Computer use` | `connector-copy-path` | Копирует папку `resources/browser-companion/dist` для Load unpacked | `e2e-s23` (кнопка активна) |
| `Settings → Computer use` | `connector-generate-code` | Одноразовый 6-значный код на 5 минут | `e2e-s23`, `browserConnectorServer.test.ts` |
| `Settings → Computer use` | `connector-revoke` | Диалог подтверждения → отзыв токена, разрыв WS, очистка кода | `e2e-s23` (confirm-ok), `browserConnectorServer.test.ts` |
| `Settings → Computer use` | `connector-switch-*` | Переключение активного браузера при нескольких подключениях | `browserConnectorServer.test.ts` (2 инстанса) |
| `Settings → Computer use` | `connector-remove-site-*`, `connector-clear-log` | Удаление origin из allowlist, очистка Action Log | `browserConnectorServer.test.ts` |
| Side panel | `send` / `composer` / model select | Чат через мост Skein со стримингом, выбор модели, RU/EN | `e2e-s23` (mock bridge, 12 проверок) |
| Side panel | `use-page`, `ask-selection`, `open-tabs` | Контекст текущей вкладки, выделение, список вкладок | `e2e-s23` |
| Side panel | `source-chip` | Открывает URL источника в новой вкладке | `e2e-s23` (`S23-05`) |
| Side panel | `stop`, `new-chat`, `clear-history` | Остановка стрима и очереди действий, новый чат, очистка локальной истории | `e2e-s23` (`S23-10`) |
| Side panel | `confirm-allow` / `confirm-cancel` | Подтверждение опасных действий (submit, оплата, пароль, чувствительная навигация) | `e2e-s23`, `browserConnectorServer.test.ts` (deny/allow) |
| Side panel | `permission-allow` / `permission-always` / `permission-readonly` / `permission-deny` | Разрешение сайта: раз / всегда / только чтение / запрет | `e2e-s23`, `browserConnectorServer.test.ts` |
| Side panel | `open-log`, `open-settings`, `pair-submit`, `disconnect` | Action Log, настройки/сопряжение, отключение токена | `e2e-s23` |
| Content script | `page/context`, `page/snapshot`, `page/inspect`, `page/click`, `page/type`, `page/select`, `page/scroll` | Чтение и действия на локальной тестовой странице; refs; пароли не возвращаются | `e2e-s23` (`runContentScript`) |

## S22a — Worktrees + AppShot + Side tasks (2026-12-15)

Новые и ранее скрытые контролы включены и проверены `scripts/e2e-s22.mjs` (`test:s22-e2e`: сценарии `worktrees`, `appshot`, `sideTasks`, 7 запусков Electron с рестартами) и unit-тестами `worktreesHost.test.ts`, `appshot.test.ts`, `appshotServer.test.ts`, `sideTasks.test.ts`. Выключенные элементы показывают причину в `title`; мёртвых обработчиков и тост-заглушек нет. См. [S22A-REPORT.md](./S22A-REPORT.md).

| Где | Контрол | Действие | Проверка |
|---|---|---|---|
| Композер новой задачи | `Local` / `Worktree` (`composer-task-mode-*`), имя worktree (`composer-worktree-name`), note над композером | Worktree доступен только для локального git-репозитория с коммитом (иначе disabled + причина); при отправке создаётся управляемый worktree, задача идёт в его папке; ошибка git сохраняет draft; существующие задачи режим не меняют | `e2e-s22` (`worktrees`, S22-01), unit `worktreesHost.test.ts` |
| Шапка и сайдбар задачи | Чип Worktree (`task-worktree-chip`), иконка и путь (`sidebar-task-worktree`, `sidebar-task-worktree-path`) | Показывают ветку `skein/<name>` и папку worktree | `e2e-s22` (S22-01) |
| Settings → Worktrees | 3 настройки (fetch upstream, auto-delete, limit 1–50), Refresh, Reveal, Delete… (+ «Back up and delete» для грязного), Restore | Манифест `<dataDir>/worktrees.json`, бэкап `refs/skein/backup/<id>` + patch в `<dataDir>/worktrees/backups`, архивация связанной задачи, автоочистка по лимиту только для worktree без активной задачи, чужие пути не удаляются (`WORKTREE_NOT_MANAGED`), заблокированные — `WORKTREE_LOCKED` | `e2e-s22` (S22-02, S22-02b), unit |
| Композер «+» | `Add AppShot` (`composer-plus-appshot`) | Захват foreground-окна (если впереди Skein — верхнее стороннее окно), PNG в `<dataDir>/appshots`, чип `AppShot · title` в композере | `e2e-s22` (`appshot`, S22-03), unit `appshot.test.ts` |
| Settings → Computer use | Селектор шортката (`appshot-shortcut-select`: Shift+Shift / Ctrl+Ctrl / Alt+Alt / Off), статус (`appshot-status`), `Test AppShot` (`appshot-test-btn`) | Свой PowerShell helper WH_KEYBOARD_LL + loopback с токеном; Off выключает слушатель; Test кладёт снимок в новую задачу; настройка переживает рестарт; честный статус недоступного рантайма | `e2e-s22` (S22-03b), unit `appshotServer.test.ts` |
| Вкладки задачи | `Main task`, вкладки side tasks, «+», «×» (`side-tab-*`) | Своя сессия Goose в cwd/workspace/правах родителя; до 5; закрытие с подтверждением (временная удаляется, recoverable остаётся в Task monitor); заблокированный селектор разрешений в side-вкладке | `e2e-s22` (`sideTasks`, S22-04), unit `sideTasks.test.ts` |
| Композер «+» / сообщение | `Open Side task` (`composer-plus-open-side-task`), `Ask in Side task` (`message-context-side-task`, `message-side-task`) | Контекст = заголовок + recap родителя (+ выбранное сообщение), полная история не копируется; права не шире родителя (мост клампит preset и file access) | `e2e-s22` |
| Task feed (RightDock) | `Side tasks · N`, строки side tasks, `Close all`, `Clean up expired` | Открытие/повторное открытие recoverable, статусы (Running/Idle/Expired/Closed, Temporary/Recoverable), очистка истёкших (TTL 24 ч) | `e2e-s22` |
| Settings → Task runtime | `Recoverable side tasks` (`taskRuntime-recoverableSideTasks`) | Side tasks переживают закрытие вкладки и рестарт; временные удаляются при закрытии/рестарте | `e2e-s22` |

## S22c–e — G–N: Computer Use, Record & Replay, OAuth, Petdex, Skill evolution, Artifact +, Repo Wiki (2026-12-15)

Все новые контролы подключены к реальным обработчикам и проверены `scripts/e2e-s22c.mjs` (`test:s22c-e2e`), `scripts/e2e-s22d.mjs` (`test:s22d-e2e`), сводным прогоном `scripts/e2e-s22-all.mjs` (`test:s22-all-e2e`) и unit-тестами. Мёртвых кнопок и тост-заглушек нет. См. [S22-REPORT.md](./S22-REPORT.md).

| Где | Контрол | Действие | Проверка |
|---|---|---|---|
| Computer Use MCP `computer-use` (G) | `list_monitors`, `screen_screenshot`, `window_screenshot`, `click_at`, `double_click_at`, `drag`, `scroll_at` | Реальные мониторы/окна, скриншоты в `<dataDir>/computer-use/screenshots` как MCP `resource_link`, ввод через Windows `SendInput`; HUD для управляющих вызовов | `e2e-s22c` (G, на разблокированном столе ранее), unit `computerUseCore.test.ts`, `computerToolClass.test.ts` |
| Record & Replay (H) | `record-mcp` (`event_stream_start/status/stop/create-skill`), `RecordControlsBar`, настройки записи | Старт/пауза/стоп потока событий helper'а, `events.jsonl` + `session.json` в `<dataDir>/recordings/<id>/`, возврат задачи сообщением `I'm done recording.` / `I've cancelled recording.`, создание скилла из записи через Skills Host | `e2e-s22c` (H, S22-08), unit `recordReplay.test.ts` |
| Extensions → Connectors (I) | Режим авторизации MCP (`none` / API key / OAuth), поля OAuth, `Authorize` / `Re-authorize` / `Clear`, статус и срок токена | DCR + PKCE S256, loopback-callback, токены в Key Vault, refresh, очистка; выбор браузера (`inApp` / `system`) | `e2e-s22c` (I, S22-09), unit `mcpOAuth.test.ts` |
| Settings → Desktop pet (J) | Секция Petdex: Import folder / Import zip, выбор питомца, Remove, статус ошибок | Валидация `pet.json` + спрайт-листа (8×9 / 8×11, ячейка ≥48×52, 13:12), кэш по `sha256`, `appearance.desktopPet = petdex:<slug>`, рендер состояний в `PetSurface` | `e2e-s22d` (J, S22-10, S22-10b), unit `petdex.test.ts` |
| Chat после завершённой задачи (K) | `SkillSuggestionCard`: правка name/description/body, `Create`, `Dismiss`, `Never` | Локальные эвристики, создание `SKILL.md` через Skills Host, Dismiss в `localStorage`, Never → `taskRuntime.skillEvolutionSuggestions=false` | `e2e-s22d` (K, S22-11), unit `skillEvolution.test.ts` |
| Settings → Task runtime (K) | `Skill evolution suggestions` (`taskRuntime-skillEvolutionSuggestions`) | Включение/выключение подсказок эволюции скиллов | `e2e-s22d` (K), `settingsConsumers.test.ts` |
| RightDock → Artifacts (M) | Кнопка «+» (`artifact-add-btn`), чип `manual-file`, Preview, Show in folder | Системный выбор существующего файла, проверка дублей/отсутствия/каталога, регистрация в Preview, карточка-артефакт в доке | `e2e-s22d` (M, S22-13) |
| LeftRail → Repo Wiki (M2) | `Turn code into Repo Wiki`: поиск, фильтры All/Generated/Not generated, карточки репозиториев, pin, `Go to generate` | Overview со статусами, pin, переход к генерации выбранного репозитория | `e2e-s22d` (M2, S22-15) |
| Repo Wiki → вкладки Overview / Wiki / Knowledge Cards (M2) | Панель генерации (язык, модель, прогресс, лог), Pause/Resume/Cancel, auto-update (`wiki-auto-update-toggle`), источники (`wiki-sources-toggle`), история версий, дерево страниц, TOC, Reader/Code, Copy, Export, diff, pin страниц/карточек, regenerate/delete карточки, поиск и теги | Локальная генерация с паузой/отменой, версии и diff, инкрементальный auto-update по коммиту, карточки знаний с деталями, экспорт, `wiki_search` MCP и `skein-wiki`; `wiki-sources-toggle` включает/выключает системную заметку `SKEIN_WIKI_SOURCE: ...` для агента (`repoWiki.useCardsAsSources`); при `<1400 px` дерево/TOC в drawer'ах | `e2e-s22d` (M2, S22-16..19), unit `repoWiki.test.ts` |

## S28 (сегмент 3, W23–W27) — финальный аудит мёртвых кнопок и заглушек (2026-12-19)

- Автогрепы по UI и Browser Companion: `ready in S|coming soon|not implemented|voiceUnavailable|localModeHiddenHint|scheduled for S16|placeholder action|TODO.*button|FIXME` → **0 совпадений** в `ui/desktop/src/renderer` и `ui/desktop/resources/browser-companion/extension` (dist/JSON исключены).
- W23 (Browser Companion sidepanel): новые/изменённые контролы — кнопки закрытия/backdrop шитов, confirm/permission (Deny/Allow/Cancel/Confirm), target-size обёртки scope-remove/selection-clear/compact/Stop; все имеют обработчики, закрытие возвращает фокус, E2E `e2e-s23`, `e2e-s23b`, `e2e-s23c` — PASS.
- W24 (i18n-свип): новые ключи только аддитивные EN+RU в `i18n/s28.ts`; литеральные `aria-label/title/placeholder/alt` — только whitelist; новых кнопок-заглушек нет.
- W25 (a11y/keyboard): у `Composer` disabled-Send объясняется `title` + `aria-describedby` на скрытую подсказку `composer.noModel` — это не мёртвая кнопка, а явная Disable-причина; `toggle`, табы, меню, модалки/шиты — живые (unit `s28A11y`/`s28ShortcutsParity`, E2E `s24 j-p1-a11y` PASS).
- W26 (визуальная QA): новых контролов не добавлялось; CSS-правки только размеры целей ≥24, focus-ring, reduced-motion (0ms, статичные индикаторы), токены; 0 console/page errors на всех снятых экранах.
- W27: исправлены реальные дефекты — stale `loadTask` race в `sessionStore.ts` (удалённая/скрытая задача больше не «воскресает»), `Focus-Win` в `computer-use-mcp.mjs` (`BringWindowToTop`/повторы/Alt-fallback — Notepad HUD H), `More` в `TaskContextMenu.tsx` (hover+click); E2E-селекторы приведены к R-01/R-06 без потери parity. Новых зависимостей нет (`package.json` не менялся), новых settings-ключей/миграций нет, IPC/preload не менялись; `s28-parity-check` PASS (1190 testid, 23 shortcuts, 296 window.qoder, 299 attr selectors, 258 text locators, 2453 EN / 2497 RU).
- W27 `e2e-s17-audit` (полный прогон): **547 контролов** — works 467, NO-EFFECT **0**, already-active 3, single-option 0, click-error 2 (Home overlay перехватывает `newtask-card-more` и `newtask-activity-toggle`), unstable 33, disabled 30, destructive-skipped 12; Right dock в полном прогоне собрал 0 контролов. Целевой допрогон `Composer model menu,Composer effort menu,Context popover,Right dock`: **22 контрола** (Right dock 16) — works 17, NO-EFFECT 1 (контекстный `dock-expand-all` при уже развёрнутых секциях), single-option 1, unstable 1, disabled 2. Мёртвых кнопок с нулевым эффектом без контекстного объяснения нет.
- Итог: **0 мёртвых кнопок/заглушек**; существующие живые действия сохранены.
