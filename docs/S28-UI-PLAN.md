# S28-Ф7a — UX-аудит и план интуитивного редизайна UI Skein

**Статус:** PLAN ONLY · завершённый план для реализации в следующей persistent-сессии (Ф7c); ревизия Ф7b-fix внесена (все 26 findings ревью и 7 решений Bbotirova)  
**Дата:** 2026-12-17 · **Ревизия:** 2026-12-18 (Ф7b-fix, docs-only) · **Автор:** Bbotirov / агентная сессия S28-Ф7a  
**Репозиторий:** `C:\Users\user\Desktop\Agent-Workspace\qoder-goose-shell`, ветка `main`, база инвентаря `bf2e087`, ревизия на `b571a37`  
**Язык:** RU (основной) + EN-термины и i18n-строки.  
**Ревизия Ф7b-fix:** внесены R-01..R-26 из `docs/S28-UI-PLAN-REVIEW.md` (вердикт APPROVE WITH CHANGES) и ответы Bbotirova от 2026-12-18; traceability — `docs/S28-UI-PLAN-FIXES.md`.  
**Ограничение сессий:** код приложения, тесты, конфиги и расширение не изменялись; изменены только `docs/S28-UI-PLAN.md`, `docs/S28-UI-PROGRESS.md` и новый `docs/S28-UI-PLAN-FIXES.md`.

---

## 0. Краткое резюме

### 0.1. Что покрыто
- **Renderer:** 202 файла, 57 331 строка: **117 `.tsx`** (37 035 строк), 81 `.ts` (12 866), 2 `.css` (6 489), 1 JSON-индекс поиска настроек (787), `index.html` (154).
- **Настройки:** **16 файлов** в `ui/desktop/src/renderer/settings/` (6 205 строк), которые реализуют **22 маршрута** `SettingsPageId` в 5 группах навигации. В задании указано «16 секций» — это ровно число файлов; фактических экранов-секций 22, все перечислены в §2.6. Это расхождение зафиксировано, а не скрыто.
- **Темы:** 4 палитры (**bee, forest, mint, parchment**) × 2 режима (**dark/light**) = **8 значений** `html[data-theme]` в `tokens.css` (628 строк). В задании «4 темы» — это 4 палитры; в плане учтены все 8 вариантов. **Приёмка (B-1):** авто-смоук всех 8 схем на каждом экране (переключение + контраст-тест + 0 console errors); полные скриншоты bee-dark и bee-light на каждом экране; forest/mint/parchment (dark+light) — на 4 ключевых экранах (Home, Chat, Settings→Appearance, RepoWiki). W26 не сокращается.
- **data-testid:** в `.tsx` — **1145 вхождений в 108 файлах** (совпадает с «~1145» из задания): из них 1144 JSX-атрибута и 1 CSS-селектор (`App.tsx:1122`). Дополнительно 6 селекторов в 3 `.ts`-файлах и 5 селекторов в `global.css`. 9 `.tsx` не содержат testid и перечислены в §2.11.
- **i18n:** 11 файлов (`en.ts`, `ru.ts`, `s22a/b/c/d.ts`, `s23.ts`, `s24.ts`, `s24i.ts`, `s25.ts`, `index.ts`). После развёртки в плоские ключи с пространствами имён: **2193 EN-строки**, **2237 RU-строки**; отсутствующих в RU EN-ключей — 0; 44 RU-строки — только формы множественного числа (`_few`, `_many`), которых нет в EN; 63 значения совпадают EN/RU (часть — намеренные термины/бренды, часть — непереведённые подписи, см. §3).
- **E2E:** **23 скрипта** `scripts/e2e-*.mjs` (включая обёртку `e2e-s22-all.mjs`); все сопоставлены экранам в §2.10. В `e2e-s24.mjs` — 44 сценария (S24 + S25 + S26); отдельного `test:s25-e2e`/`test:s26-e2e` нет.
- **Расширение Browser Companion:** 26 файлов, включая `sidepanel.html` (316), `sidepanel.css` (987), `sidepanel.js` (2133); 4 шита (settings/tabs/log/chats), 78 уникальных `data-testid` в HTML/JS.
- **Приложение вне renderer:** `shared/ipc.ts` (1065 строк; ~294 строки-канала), `preload.ts` (835), `main.ts` (меню/окно; `minWidth: 560`, `minHeight: 560` — `main.ts:1348-1349`).

### 0.2. Главный вывод аудита
Skein уже функционально полон и визуально близок к Qoder, но интерфейс **перегружен параллельными способами сделать одно и то же и не имеет единого языка состояний**. Главные причины ощущения «неинтуитивно»:
1. **Нет единой иерархии внимания:** в чате одновременно конкурируют 6–8 плашек/баннеров над композером, в шапке задачи — до 8 чипов и 6 иконок, в тайтлбаре — ещё один статус, а под композером — отдельный `StatusBar` с пятью метриками.
2. **Дизайн-система есть на бумаге, но не применяется:** `tokens.css` и примитивы (`EmptyState`, `LoadingState`, `Tooltip`, `Modal`, `Skeleton`) созданы, однако в TSX **1646 inline-`style={{...}}`**, 573 inline `fontSize` с 18 разными значениями, 299 CSS-объявлений `font-size` с 30 разными значениями (включая 9.5–11.8px), 182 inline `borderRadius` с 15 значениями; `EmptyState` используется только в `BrowserPanel`, `Tooltip` — только там же.
3. **Клавиатура и модальные слои не унифицированы:** `GlobalSearch` и редактор Actions рисуют собственные модалки вместо `ModalShell`, у поповеров нет единой навигации стрелками/возврата фокуса, а `Ctrl+Shift+V` одновременно обещает «Paste and Match Style» в меню и переключает Preview глобально.
4. **RU/EN не доведены:** `MyAttentionView` почти целиком на английском, 63 совпадающих EN/RU значения, десятки захардкоженных `aria-label`/`title`/`placeholder` и сообщений тостов, а `Side task`, `Local`, `Medium`/`High` остаются английскими в русском UI.
5. **Контраст и фокус ломаются в светлых темах:** `--accent` как текст даёт 1.98:1 в bee-light и 3.42:1 в parchment-light; `--accent-strong` в forest-dark — 4.07:1; focus-ring в bee-light — 2.76:1 (<3:1); `--on-accent` на `--danger` в светлых темах — 3.58:1; жёсткие `#14140f` на `--accent` в кнопках Wiki/Record ломают forest-light/mint-light.

### 0.3. Объём плана
- **Findings:** см. итоговые счётчики в §3.0 (P0 — 3, P1 — 24, P2 — 16; итого 43 после самокритики).
- **Ревью и ревизия:** независимое ревью `docs/S28-UI-PLAN-REVIEW.md` (26 findings: 2 BLOCKER, 8 MAJOR, 12 MINOR, 4 NIT; вердикт APPROVE WITH CHANGES) — все R-01..R-26 внесены (traceability — `docs/S28-UI-PLAN-FIXES.md`).
- **Под-смены:** **33 проверяемых шага** (W0–W27, включая W2a/W2b, W2.5-STOP, W9a/W9b, W10a/W10b, W19a/W19b) + строки E2E-прогонов и резерва; точечная оценка **78.0 агент-часов**, диапазон **70–90 ч** (§6).
- **Решения Bbotirova:** все 7 вопросов закрыты 2026-12-18 (приняты все рекомендованные варианты) и применены в спеке, паритете, W-плане и приёмке (§8.2 + `docs/S28-UI-PLAN-FIXES.md`).

## 1. Метод и охват

### 1.1. Что и как читалось
1. **Исходники renderer:** все 202 файла перечислены и посчитаны скриптом; ключевые ~40 файлов/компонентов прочитаны построчно, остальные покрыты автоматическим реестром, селекторами и выборочным чтением; по всем 117 `.tsx` собран реестр (Приложение A): строки, экспорт, число `data-testid`.
2. **Стили и токены:** `tokens.css` прочитан целиком (628 строк), `global.css` — выборочно по всем ключевым блокам (оболочка, кнопки/инпуты, модалки, dock, composer, settings, wiki, terminal, preview, browser, pet), плюс автоматические срезы: количество inline-стилей, шкалы шрифтов/радиусов, hex-цвета, focus-правила.
3. **Контраст:** рассчитан по WCAG 2.x для 8 тем на реальных hex-значениях `tokens.css` (пары text/bg, accent-on-dim, semantic fg/bg, on-accent/danger, focus-ring на bg-app). Это вычисление, а не «взгляд на скриншоты».
4. **i18n:** все 11 файлов i18n развёрнуты в плоские ключи; посчитаны EN/RU, паритет, совпадающие значения, использование `t('...')` в TSX (1810 литеральных ключей; динамические плюрали/палитры учтены отдельно).
5. **Shortcuts/меню/IPC:** `useGlobalShortcuts.ts`, `DEFAULT_SHORTCUTS` (`VoiceAndAttentionPanels.tsx:100-123`), `TitleBar.tsx`, `shared/ipc.ts` (1065 строк), `preload.ts` (835), `main.ts` (меню/окно).
6. **E2E:** прочитаны заголовки/сценарии/селекторы всех 23 `scripts/e2e-*.mjs`, извлечены сценарии и используемые `data-testid`; сопоставление — §2.10.
7. **Расширение:** `sidepanel.html/css/js`, `manifest.json`, `_locales`; отчёты S23/S23.1/S23.2.
8. **Документы-источники:** `STATUS.md`, `KNOWN-EXCLUSIONS.md`, `DEAD-BUTTONS-AUDIT.md`, `S20`–`S27` отчёты, `Qoder-vibe/docs/03-UI-SPEC.md`, `docs/shots/` (241 PNG — только перечень/имена, не визуальная оценка).
9. **Чего не делалось:** приложение/Playwright не запускались (плановая сессия, нет изменений кода); скриншоты не оценивались визуально; пользовательские каталоги не затрагивались; `.tmp-*` в корне не трогались.

### 1.2. Как считалась полнота (воспроизводимо)
- `inventory`: обход `ui/desktop/src/renderer/**` (202 файла), разбивка по расширениям, строкам, экспортам.
- `data-testid`: подсчёт подстрок `data-testid` и разбор атрибутов в `.tsx`; отдельно — селекторы в `.ts`/`.css`.
- `i18n`: развёртка объектов из `i18n/*.ts` в плоские ключи; слияние с пространствами имён как в `i18n/index.ts`.
- `E2E`: 23 файла `scripts/e2e-*.mjs`; сценарии из массивов `SCENARIOS`, `log('Scenario ...')`, `SUITES`.
- `CSS`: regex-срезы по `global.css`/`tokens.css` и TSX; контраст — формула WCAG relative luminance.

### 1.3. Контрольная сверка цифр
| Метрика | Факт | Способ | Расхождение с заданием |
|---|---:|---|---|
| Файлы renderer | 202 | обход каталога | — |
| Строки renderer | 57 331 | сумма строк файлов | — |
| `.tsx` | **117** | `*.tsx` | совпадает |
| `.tsx` в настройках | **16** | `settings/*.tsx` | «16 секций» = 16 файлов; маршрутов 22 — см. §2.6 |
| `.tsx` с testid | **108** | подстрока `data-testid` | 9 `.tsx` без testid — §2.11 |
| `data-testid` в `.tsx` | **1145** | подстрока в 108 файлах | совпадает с «~1145» |
| — из них JSX-атрибутов | 1144 | разбор (985 строковых + 135 шаблонных + 24 выражения) | 1 вхождение — CSS-селектор в `App.tsx:1122` |
| — уникальных строковых id | 954 | множество значений | — |
| Селекторы `data-testid` в `.ts`/`.css` | 6 / 5 | 3 ts-файла, `global.css` | — |
| Файлы i18n | 11 (9 словарей + index) | `i18n/*` | — |
| EN / RU ключей | **2193 / 2237** | развёртка + namespace | 0 EN-ключей без RU; 44 RU-плюрала без EN |
| E2E-скриптов | **23** | `scripts/e2e-*.mjs` | включая `e2e-s22-all.mjs` (обёртка) |
| Тем | **8** (4 палитры × dark/light) | селекторы `tokens.css` | «4 темы» = 4 палитры |
| Скриншотов в `docs/shots` | 241 PNG | листинг | без визуальной оценки |
| Inline-`style={{}}` в TSX | 1646 | regex по подстроке `style={{` (альт. grep даёт 1644 — расхождение метода, R-23) | — |
| `font-size` в CSS / inline | 299 объявлений, 30 значений / 573, 18 значений | regex | — |
| Inline `borderRadius` | 182, 15 значений | regex | — |
| Каналы IPC | ~294 строки-канала в `shared/ipc.ts` | regex по строкам с `:` | контракт — не менять |

**Все 117 `.tsx` учтены в Приложении A.** 9 файлов без `data-testid` — презентационные/обёртки/примитивы (обоснование в §2.11). Все 16 файлов настроек и 22 маршрута — в §2.6. Все оверлеи — в §2.5. Все 23 E2E-скрипта — в §2.10.
> **Метод подсчёта (R-23):** строки CSS — 628 (`tokens.css`) и 5861 (`global.css`) при подсчёте split по `\n` (файлы без завершающего перевода строки); `wc -l` даёт 627/5860. Inline-стили — 1646 по regex `style={{`; альтернативный grep по границам строк даёт 1644. Оба числа описывают один и тот же снимок; в плане используются 1646 и 628/5861.

---

## 2. Полный инвентарь UI

Обозначения: `T` — строго по Приложению A (число вхождений `data-testid` в файле; дочерние/runtime-id, не входящие в подсчёт, перечисляются отдельно, R-12); `S` — шорткаты; состояния перечислены как `E` empty, `L` loading, `X` error, `D` disabled, `G` edge. E2E-колонка ссылается на скрипт и ключевые селекторы. Известные проблемы по поверхностям сведены в сводке «Известные проблемы по поверхностям» перед §3 (отдельная колонка F-ID в таблицах не дублируется — R-25).

### 2.1. Оболочка: TitleBar, LeftRail, Sidebar, TaskHeader, статусы

| Экран/панель | Файлы:строки | Элементы управления / действия | data-testid | Шорткаты | Состояния | i18n | Текущее E2E |
|---|---|---|---|---|---|---|---|
| App shell / boot | `App.tsx:1-1635` (App:48), `main.tsx:1-38`, `index.html:1-154` | маршрутизация 7 view, `__skeinTest` хуки, boot splash, глобальные оверлеи, окно/фокус | 7 (`composer-drop-zone`, `composer-model-btn`, `right-dock-quick-notes` и др.); splash — без testid | `Ctrl+W`, `F11`, `?` (обработчики в `useGlobalShortcuts`) | boot L, slow hint, fallback inactive | `app.*`, `nav.*` | s21 сц.13 (splash), s24 detail-polish |
| TitleBar | `TitleBar.tsx:26-411` | sidebar toggle, back/forward, File/Edit/View/Help, Export MD, window controls, compact menu | 2 (+`titlebar-compact-*`); `TitleBarStatusPill` 8, `NotificationCenter` 4, `WorkspaceToolsButtons` 9 | `Ctrl+N`, `Ctrl+,`, `Ctrl+W`, `Ctrl+R`, `Ctrl+Shift+R`, `Ctrl+0`, `Ctrl+=`, `Ctrl+-`, `F11` | back/forward D, max/restore, menu open, compact<760 | `menu.*` | s16-4 notifications, s24 native-menus/j-p1-a11y, s21 snap |
| TitleBarStatusPill | `TitleBarStatusPill.tsx:33-229` | статус движка/задач/очереди/процессов, открыть задачу, очистить очередь, restart, diagnostics, процессы | 8 (`titlebar-status-pill`, `titlebar-status-pop`, `status-pill-task`, `status-pill-clear-queue`, `status-pill-engine`, `status-pill-restart`, `status-pill-processes`, `status-pill-diagnostics`) | — | down/restarting/busy/idle; empty/no tasks; error lastError | `s25.statusPill.*` | s24 m-p1-ui, j-p1-ui |
| NotificationCenter | `NotificationCenter.tsx:19-113` | колокольчик, unread badge, список тостов (до 50), Clear all | 4 (`notification-center-btn`, `-badge`, `-popover`, `-clear`) | — | empty, unread 0/>0, 99+ | `s26.notifications.*`, `common.clearAll` | s24 s26-f-polish |
| WorkspaceToolsButtons (в TitleBar) | `WorkspaceToolsButtons.tsx:31-207` | Files, Terminal, Browser, More tools, plugin entries, Create plugin | 9 (`titlebar-files-btn`, `titlebar-terminal-btn`, `titlebar-browser-btn`, `titlebar-more-tools-btn`, `tools-popover`, `tools-card-*`, `tools-more-list`, `tools-plugin-*`, `tools-create-plugin`) | `Ctrl+Alt+E`, `Ctrl+Shift+J`, `Ctrl+T`, `Ctrl+Shift+B` | popover open, more open, active states, error toast | `tools.*` | s16-3-3 tools |
| LeftRail | `LeftRail.tsx:17-182` | + New Task, Home, My Attention (+badge), Extensions, Automations, Repo Wiki, профиль → Settings / Show-Hide pet / About | T=4: `left-rail-${id}` (шаблон; runtime-id: `left-rail-new-task`, `left-rail-my-attention`, `left-rail-extensions`, `left-rail-repo-wiki`), `attention-badge`, `profile-menu-pet` | `Ctrl+N`, `Ctrl+,` | active/inactive, badge 0/N, profile menu | `nav.*`, `s25.pet.*` | s16-2/s24 pet-activity (profile pet), s22b? wiki entry |
| Sidebar | `Sidebar.tsx:33-859` | New Task, Automations, Search; Workspaces: add/pick/drop/rename/color/reveal/remove; Task filter; bulk mode; task rows (state, pin, branch, worktree, menu); resize; drawer <1100 | 24 (`sidebar-search`, `workspaces-*`, `sidebar-task-*`, `sidebar-task-state`, `sidebar-bulk-*`, `sidebar-drawer`, `sidebar-workspace-*`) | `Ctrl+Shift+F`, `Ctrl+B`; row Enter/Space, ContextMenu/Shift+F10 | L boot (skeleton), E `sidebar-tasks-empty`, no workspaces, bootSlow; drawer | `nav.*`, `s21_2.loading.*`, `s21_2.taskState.*`, `s25.sidebar.*`, `s25.workspaces.*`, `branch.sidebarHint`, `s22a.worktrees.*` | s16-2 sidebar, s16-4 context-session, s24 j-p1-ui/s26-e1-e2, s21 snap |
| TaskHeader | `TaskHeader.tsx:91-414` | title (inline rename via menu), task actions (`⋯`), side chip, worktree chip, agent chip, GoalChip, SessionBudgetChip, FileAccessChip, plan chip, status chip, WorkspaceActions, Share, Fork, Preview, toggle dock, toggle layout, overflow <1500 | 12 (+`task-header-menu`, `task-header-overflow`, `task-header-overflow-menu`, `task-side-chip`, `task-worktree-chip`, `task-agent-chip`, `header-plan-chip`, `task-share-btn`, `task-fork-btn`, `task-preview-btn`, `task-actions-btn`, `actions-*`) | клик/меню; `Shift+Tab` plan | title editing, compact<1500, tight<860, ultraTight<720, running/idle, side/worktree | `taskHeader.*`, `planCard.chip*`, `s22a.*`, `s25.*` | s16-2, s20, s22a, s24 |
| StatusBar | `StatusBar.tsx:8-142` | model ID, TTFB, tokens, context %, tool latency, Export debug bundle | 7 (`status-bar`, `status-bar-model`, `-ttfb`, `-tokens`, `-context`, `-tool-latency`, `-debug-export`) | — | no model, no usage, long model truncation | `s26.diagnostics.*` | s24 s26-g5-g2-g3 |
| TaskContextMenu / WorkspaceMenu | `TaskContextMenu.tsx:32-317`, `WorkspaceMenu.tsx:18-102` | rename, pin, unread, fork, copy, export, files, archive, delete, checkpoints, more (compact/clear); workspace rename/color/reveal/remove | 8 + 5 (`task-context-rename`, `-fork`, `task-context-*`, `workspace-menu-*`) | ContextMenu / Shift+F10; Esc | submenu pinned/hover; destructive confirm | `taskMenu.*`, `s25.workspaces.*` | s16-2, s26-e1-e2, s18 archive, s16-3 checkpoints |
| HelpButton | `HelpButton.tsx:6-95` | плавающая `?`: Keyboard shortcuts, Settings→Shortcuts, Open data folder, About | 0 | `?` | popover open/closed | `shortcutsHelp.*`, `settings.*` | s24 native-menus (частично) |
| CommandPalette | `CommandPalette.tsx:67-448` | поиск команд/задач/файлов/настроек/моделей/MCP/скиллов/агентов, группы, recent, disabled reasons | 6 (`command-palette-input`, `command-palette-item`, `command-palette-reason`, `palette-group-*`) | `Ctrl+K` / `Ctrl+Shift+P`, ↑↓, Enter, Esc | empty, disabled reasons, loading sources (нет индикатора), recent | `palette.*` | s16-4 palette, s24 s26-c1-palette |
| GlobalSearch | `GlobalSearch.tsx:86-403` | query, scope task/all, tabs all/messages/files/web, ext filter, list, file preview, highlights, truncated badge, web search test | 14 (`global-search`, `-input`, `-scope-*`, `-tab-*`, `-ext-filter`, `-hit`, `-preview`, `-preview-line`, `-truncated`, `-status`, `-web-pane`, `-web-sample`) | `Ctrl+Shift+F`, ↑↓, Enter | loading, empty, no workspace, preview loading/unavailable/ready, web loading/ok/error | `search.*`, `s26.search.*`, `palette.empty` | s16-4 search-actions, s24 s26-g5-g2-g3 |
| ShortcutsHelpModal | `ShortcutsHelpModal.tsx:11-168` | поиск, категории, таблица шорткатов, Customize → Settings | T=3: `shortcuts-help-customize`, `shortcuts-help-search`, `shortcuts-help-row`; дочерний runtime-id `shortcuts-help-modal` (проп `testId` в ModalShell, `ShortcutsHelpModal.tsx:54` — вне подсчёта `data-testid`) | `?`, Esc | empty search, overrides | `shortcutsHelp.*` (лейблы — из `DEFAULT_SHORTCUTS`, EN) | s24 s26-c2-shortcuts |
| RadialQuickMenu | `RadialQuickMenu.tsx:71-264` | радиальное меню быстрых действий (24 действия из `quickActions`) | 4 (`radial-menu`, `radial-menu-node`, `radial-menu-*`) | `Shift+F10` (не в input/выделении) | open/closed, disabled actions | `s26.radial.*` | s24 radial-menu |
| SitesModal | `SitesModal.tsx:11-237` | static HTML5-сайты: список, создать, preview | 6 (`sites-*`) | — | empty, loading, error | `s26.sites.*` | s24 s26-e6-sites |
| WorkspaceActions | `WorkspaceActions.tsx:47-299` | `Zap`: список/запуск/настройка workspace actions (name/icon/command), форма + удаление | 19 (`task-actions-btn`, `actions-menu`, `actions-run`, `actions-dialog`, `actions-form`, `actions-row`, `actions-*`) | — | empty, loading, form error, custom modal | `actions.*` | s18 actions |
| FileContextMenu / FileAccessChip | `FileContextMenu.tsx:56-277`, `FileAccessChip.tsx:12-155` | контекст файла (Open/Open with/Reveal/Copy path/relative/Add to chat/Save/Share); доступ workspace/all files + risk modal | 5 + 6 (`file-access-menu`, `file-access-risk`, `file-context-menu`, `file-menu-*`) | — | closed/open, risk confirm | `fileAccess.*`, `files.*`, `common.*` | s18 file-access, s20 file-actions/file-card-menu |

### 2.2. Экраны (view)

| Экран | Файлы:строки | Управление / действия | data-testid | Шорткаты | Состояния | i18n | E2E |
|---|---|---|---|---|---|---|---|
| Boot splash | `index.html:12,145`, `App.tsx:1425-1451` | стартовый экран до hydrate: индикатор, статус, медленный хинт; чёрный фон сохранён (намеренно) | 0 (без testid) | — | boot L, slow hint, fallback | сейчас EN-хардкод + `navigator.language` (F-29); план — `s28.boot.loading/slow` из раннего ключа языка (W4) | s21 сц.13 (black splash) |
| New Task / Home | `NewTaskView.tsx:21-406`, `HomeAgentSelector.tsx:10-166`, `BackgroundTasksPill.tsx:35-86` | hero с Qoduck, HomeAgentSelector, heatmap 52×7, tool cards (Files/Browser/Terminal/More), plugin entries, Create plugin, drop-zone, Composer (mode new-task), task-mode local/worktree, worktree name, workspace picker, BackgroundTasksPill | 10 (`new-task-drop-zone`, `new-task-drop-overlay`, `newtask-tools-column`, `newtask-card-files`, `-browser`, `-terminal`, `-more`, `newtask-more-list`, `newtask-create-plugin`, `newtask-plugin-*`) + `home-agent-*` | `Ctrl+N`, `Ctrl+L`, `Ctrl+T`, `Ctrl+Alt+E`, `Ctrl+Shift+J` | drag-over, more open, worktree checking/eligible/not-git, empty workspaces, plugin error | `home.*`, `tools.*`, `composer.*`, `s22a.worktrees.*`, `s22a.appshot.*` | s21 сц.0, s18 home-agents, s22 worktrees/appshot, s24 pet-activity |
| Chat | `ChatView.tsx:26-278`, `TaskHeader.tsx`, `TranscriptView.tsx`, `Composer.tsx`, `RightDock.tsx`, `SideTaskTabs.tsx:25-185`, `ApprovalBanner.tsx`, `TodoPlanPanel.tsx`, `PlanCard.tsx`, `ChangesPanel.tsx`, `BackgroundTasksPill.tsx`, `SkillSuggestionCard.tsx`, `StatusBar.tsx` | SideTaskTabs, TaskHeader, transcript, todo/changes/plan/approval/background/skill stack, Composer, StatusBar, RightDock, drag-drop | 5 в `ChatView` (`chat-drop-zone`, `chat-drop-overlay`, `composer-drop-zone` и др.) + testids подкомпонентов | `Ctrl+L` focus, `Shift+Tab` plan, `Enter` send, `Shift+Enter` newline | no task, loading transcript, loaded; drag-over; side-task view; все состояния баннеров | `nav.noTasks`, `s21_2.loading.*`, `composer.*`, `transcript.*`, `s25.*` | почти все сценарии |
| Automations | `AutomationsView.tsx:23-525` | табы Automations/Templates/Run history, поиск, сортировка, Keep device awake, Create/Edit, Run now, Pause/Resume/Cancel, Open session, Delete (confirm), live status | 13 (`automations-view`, `automations-tab-*`, `automation-card-*`, `automation-paused/status/live/open-run/cancel/edit/run-now/delete-*`, `automation-history-item`, `automations-keep-awake-active`) | `Ctrl+Tab` cycle | L, E (нет автоматизаций/шаблонов/истории), error, live run, paused, editing | `automations.*`, `views.automationsTitle`, `s25.automations.*`, `s24.confirm.deleteAutomation` | s16-3 A, s24 automation-runs |
| My Attention | `SecondaryViews.tsx:21-176` | Now/History tabs, поиск, filter → Settings→MyAttention, refresh, карточки с Approval/Unread/status, Open → Chat | 0 собственных testid! (только общие кнопки) | `Ctrl+Tab` cycle | E (с Qoduck), список, loading? (нет), поиск | `views.myAttention*`, `views.tab*` + **жёстко зашитый EN** | s18? нет отдельного сценария (s12 screenshot) |
| Extensions | `SecondaryViews.tsx:178-585`, `McpConnectorsPanel.tsx:19-807`, `PluginsPanel.tsx:57-222`, `HooksPanels.tsx:99-366`, `AgentsPanel.tsx:9-118` | tabs Skills/Connectors/Hooks/Plugins/Agents; поиск, pack filter, import/open dir/create skill, preview; MCP list/health/check/add/edit/delete/OAuth; plugins refresh/open dir/create/enable/delete/UI; hooks overview/settings; local agents list | 14 в `SecondaryViews` (`extensions-tab-*`, `skills-*`, `hooks-counter`, `hooks-open-settings`, `plugins-counter`, `plugins-*`, `connector*`) + MCP 27, Plugins 13, Hooks 23, Agents 7 | — | L/E/X на каждом табе, OAuth pending/authorized/error, empty catalogs | `extensionsUi.*`, `s23.*`, `s24.*`, `s25.*`, `s26.d2d3.*` | s16-3 B, s24 user-hooks, s26-d2-d3-rules-skills, s22c I (OAuth), s23 settings |
| Repo Wiki | `RepoWikiView.tsx:184-1246` | Overview (hero, search, filters All/Generated/Not generated, repo cards, status, pin, Go to generate, generation panel: language/model/progress/log/Pause/Resume/Cancel); Repo tabs Overview/Wiki/Knowledge Cards; Wiki 3-pane: tree/search, doc Reader/Code, TOC, Copy/Export, pin/delete, diff, history; Cards list/search/tags/detail/pin/regenerate/delete; drawers <1400 | 84 (largest): `repo-wiki-view`, `wiki-home`, `wiki-overview`, `wiki-project-search`, `wiki-repo-card-*`, `wiki-filter-*`, `wiki-generate-btn`, `wiki-progress-*`, `wiki-pause/resume/cancel`, `wiki-log`, `wiki-tabs`, `wiki-tree`, `wiki-page-search`, `wiki-page-item-*`, `wiki-toc`, `wiki-doc`, `wiki-mode-reader/code`, `wiki-copy`, `wiki-export`, `wiki-diff`, `wiki-cards-*`, `wiki-card-*`, `wiki-drawer-backdrop`, `wiki-tree-drawer`, `wiki-toc-drawer` | `Ctrl+Tab` cycle | no workspaces, not generated/generating/paused/error; empty tree/toc/cards; drawer open; missing repo; loading generation; repo missing | `s22d.wiki.*` | s22d M2 |
| Settings | `SettingsLayout.tsx:96-348`, `SettingsPages.tsx:118-745` + 14 панелей | 22 секции в 5 группах, поиск настроек с hits, Back to app, save status, mobile snap/drawer; каждая секция — см. §2.6 | `SettingsLayout`: 7 (`settings-search`, `-search-results`, `-search-hit`, `-mobile-nav-toggle`, `-nav-drawer`, `-save-status`, `settings-nav-*`); страницы — §2.6 | `Ctrl+,`; Esc в поиске; search Enter | no results, saving/saved/error, drawer, snap <780, compact <1040 | `settings.*`, `s24i.settingsPages.*`, `s25.settingsSave.*`, `s25.settingsSearch.*` | s16-2, s24 j-p1-settings/deadSettings, s22d?; полный список — §2.10 |

### 2.3. Чат, транскрипт, композер и баннеры

| Поверхность | Файлы:строки | Действия | data-testid | Шорткаты | Состояния | i18n | E2E |
|---|---|---|---|---|---|---|---|
| TranscriptView | `transcript/TranscriptView.tsx:40-438` | скролл, выбор сообщений, сообщения user/assistant/tool/subagent, Search focus highlight, empty state? | 4 (`transcript-*`, `transcript-message`, `transcript-empty`) | — | empty conversation, loading (в ChatView), streaming, away-from-bottom | `transcript.*`, `s25.*` | s16/s17/s20/s24 много |
| MarkdownContent | `transcript/MarkdownContent.tsx:553-554` (554 строки) | GFM, Shiki code, copy code, tables, links, streaming highlight | 0 (кнопки copy внутри кода без testid — пробел F-35) | — | streaming/final, code language, long content | `transcript.*` | s20 preview? s26-a1 |
| SelectionQuickActions | `transcript/SelectionQuickActions.tsx:19-139` | плавающая панель над выделенным текстом: Copy, Quote (в composer), Explain; `role=toolbar` | T=4: `selection-quick-actions`, `selection-action-copy`, `selection-action-quote`, `selection-action-explain` | Esc закрывает; Tab/клик | hidden/visible (selection) | `s26.selection.*` | s24:3891,3897 (selection-quote) |
| UserMessage / MessageActions / MessageContextMenu | `transcript/UserMessage.tsx:71-141`, `MessageActions.tsx:21-194`, `MessageContextMenu.tsx:40-125` | copy, edit/repeat last, retry/resume, branch, ask in Side task, share selection, context menu; вложения/картинки | 3 + 13 + 5 (`transcript-message`, `message-actions`, `message-action-*`, `message-edit-*`, `message-retry`, `message-context-*`, `message-side-task`, `message-edit-box`) | — | hover actions, edit box, busy D, error retry/resume | `transcript.*`, `s25.*`, `s26.recovery.*` | s18 branch, s24 s26-a4-recovery, s24 s26-a1-timeline |
| ToolGroup / ToolMedia / TurnSummary / TurnHooks / ThinkingIndicator | `ToolGroup.tsx:46-504`, `ToolMedia.tsx:72-98`, `TurnSummary.tsx:43-98`, `TurnHooks.tsx:23-76`, `ThinkingIndicator.tsx:12-118` | раскрытие группы инструментов, бейджи модели/субагента, фильтр ошибок, копирование, diff per-hunk Accept/Reject/Explain, вложения инструментов, hook-панель под ответом, сводка хода | ToolGroup 12 (`tool-group-*`, `tool-item-*`, `tool-error-filter`, `diff-hunk-*`, `diff-explain-btn`, `tool-files`), TurnSummary 2, TurnHooks 5 | — | collapsed/expanded, running spinner, error badge, retries, hooks unavailable/available, live off | `transcript.*`, `s16.*`, `s22b.*`, `s24.*`, `s26.*` | s16-31, s16-3-2 hooks, s20 subagent-badges, s24 s26-a1/g2/g5, s22c H |
| SubagentCard / Badges / Thumbnails | `SubagentCard.tsx:152-430`, `SubagentModelBadge.tsx:23-61`, `SubagentThumbnails.tsx:78-89` | карточка субагента: статус, Stop (confirm), transcript Processed, load earlier/later, refresh, open window?; бейдж actual/inherited; миниатюры шагов | 21 + 4 + 2 (`subagent-card`, `subagent-card-toggle`, `subagent-transcript`, `subagent-load-earlier/later`, `subagent-refresh`, `subagent-live-off`, `subagent-stop`, `subagent-status`, `subagent-model-badge`, `subagent-thumb`) | — | running/completed/failed/interrupted, polling live off >6.5m, unavailable, reconnect, page earlier/later | `subagents.*`, `s26.subagentWindow.*`, `s24.*` | s16-31, s20 subagent-badges, s24 s26-h4-h5, s26 subagent-window |
| InlineSources / InteractiveUiArtifacts / AnnotatedImageArtifact / PptArtifact / AssistantVideoArtifacts / BrowserScreenshotArtifacts / JsonViewer | `InlineSources.tsx:15-68`, `InteractiveUiArtifacts.tsx:42-179`, `AnnotatedImageArtifact.tsx:16-84`, `PptArtifact.tsx:33-90`, `AssistantVideoArtifacts.tsx:13-43`, `BrowserScreenshotArtifact.tsx:17-42`, `JsonViewer.tsx:62-88` | чипы источников, UI-артефакты (preview/toggle), canvas preview/add/reveal, PPT слайды, видео, скриншоты браузера, JSON viewer copy/expand | 4 + 5 + 4 + 4 + 1 + 0 + 1 | — | empty? none; expand/collapse, loading preview, errors | `sources.*`, `s26.*`, `s22c.*`, `s22d.*`, `s20.*` | s18 sources-inline, s22a/c/d, s21 screenshot, s20 badges |
| FileCard | `files/FileCard.tsx:112-254` | карточка файла: тип/размер, preview, copy path, more menu, open with; lightbox? | 8 (`file-card`, `file-card-*`, `file-card-menu`) | Enter/Space, контекстное меню | image/text/binary/error, actions on hover/focus | `files.*`, `preview.*` | s20 file-card-menu, s18 attachments-plus |
| AttachmentLightbox | `media/AttachmentLightbox.tsx:179-494` | fullscreen просмотр вложений: prev/next, zoom, download/open, thumbnails, file text preview | 19 (`lightbox-*`, `lightbox-file-text`, `lightbox-thumb`, `lightbox-error`, `lightbox-loading`) | ←/→/Esc? | loading/error, image/video/audio/file | `s21_2.lightbox.*`, `preview.*` | s21 сц.11 |
| InlineVideoPlayer | `media/InlineVideoPlayer.tsx:32-388` | play/pause/seek/mute/fullscreen/Preview/retry, error, loading | 15 (`inline-video-*`) | Space? | loading/ready/error/playing | `s21_2.inlineVideo.*` | s21 сц.10 |
| McpAppFrame / PluginAppModal | `mcpApps/McpAppFrame.tsx:25-125`, `PluginAppModal.tsx:8-152` | sandbox iframe, bridge postMessage, reload, allowlist, close | 3 + 5 (`mcp-app-*`, `plugin-mcp-app-*`) | — | loading, error, blocked, reload | `mcpUi.*` | s22b E |
| ApprovalBanner | `ApprovalBanner.tsx:38-206` | approval request: Allow once/Always, Reject, dry-run summary, dangerous styling, timer, audit | 10 (`approval-*`, `approval-allow`, `approval-allow-always`, `approval-reject`, `approval-reject-always`, `approval-timer`, `approval-consequences`) | — | pending, allow/reject busy, dry-run, timeout, risk levels | `approval.*`, `s24.*` | s24 agent-power-ask/audit, s16-4 plan-mode |
| AskUserModal | `modals/AskUserModal.tsx:7-217` | вопрос с вариантами/своим ответом, Send/Cancel | 4 (`ask-user-*`) | Enter/Esc | options, custom, busy | `askUser.*` | s16? s24? (seedSidebarStates include ask) |
| ComputerUseBannerSurface | `ComputerUseBannerSurface.tsx:5-112` | HUD/рамка computer-use (отдельное окно, не ChatView; **в Attention slot не переносится** — R-03), Cancel/Esc | T=3 | Esc | active/cancelled | `computerUse.*` | s16-3 H / s22c G (screen-locked skips) |
| GoalEditor / GoalChip | `GoalEditor.tsx:81-197` | Goal dialog/чип: текст, авто-режим, прогресс, лимит, stop/clear | 13 (`goal-*`) | — | empty, drafting, progress, blocked, limit_reached, complete | `goal.*`, `s24.goal.*` | s24 goal-loop, s16-4 goal-mode |
| PlanCard | `PlanCard.tsx:13-139` | Plan mode draft: Approve/Reject, Execute in Goal mode | 11 (`plan-*`) | — | drafting, approved, rejected, busy | `planCard.*` | s16-4 plan-mode |
| TodoPlanPanel / ChangesPanel | `TodoPlanPanel.tsx:20-132`, `ChangesPanel.tsx:31-134` | todo list panel; turn changes: list, per-file accept/reject, accept all, diff preview/expand, error | 4 + 13 (`todo-*`, `changes-*`, `changes-accept-all`, `changes-file-*`, `changes-diff-*`) | — | empty/hidden, streaming, accept busy, diff unavailable, error | `todo.*`, `changes.*` | s16-3 C, s24 s26-g2, s16-4 diff-review |
| SessionBudgetChip | `SessionBudgetChip.tsx:20-266` | budget editor/popover: max minutes/tokens, soft/hard stop, usage summary, warning 80% | 10 (`budget-*`, `budget-chip`, `budget-usage-summary`, `budget-max-*`) | — | unset, set, warning, soft/hard stop | `s26.budget.*` | s24 s26-a3-budget |
| BackgroundTasksPill | `BackgroundTasksPill.tsx:35-86` | пилюля фоновых процессов над композером, toggle list, open processes in dock | 2 (`background-tasks-pill`, `background-task-*`) | — | 0 hidden; running count; empty | `s26.background.*` | s24 s26-h8-bg-pill |
| SkillSuggestionCard | `SkillSuggestionCard.tsx:25-236` | карточка эволюции скилла: draft name/description/body, Create, Dismiss, Never | 7 (`skill-suggestion-*`) | — | visible/editing/saving/dismissed | `s22d.skillEvolution.*` | s22d K |
| RecordControlsBar (App-уровень, вне ChatView) | `components/RecordControlsBar.tsx:9-79` | панель записи Record & Replay: elapsed/remaining, keep, discard; **в Attention slot не переносится** (R-03; только общие токены W1) | T=5: `record-controls-bar`, `record-elapsed`, `record-remaining`, `record-stop-keep`, `record-discard` | — | recording/discard/keep busy | `record.*` | s22c H (Record & Replay) |
| HomeAgentSelector | `HomeAgentSelector.tsx:10-166` | меню выбора агента/команды на Home; чип выбранного | 7 (`home-agent-*`) | ↑↓/Enter? | closed/open, empty local agents, selected | `home.*`, `agents.*` | s18 home-agents |
| HooksOverview (в transcript) | `HooksPanels.tsx:99-125` | панель Hooks · N под ответом, раскрытие ходов, переход к настройкам | 5 в TurnHooks / 23 в HooksPanels | — | none/some runs, unavailable | `hooks.*` | s16-3-2 hooks, s24 user-hooks |
| Composer | `Composer.tsx:132-2192` | textarea, attach files/folders (drag/paste/pick), attachments chips, slash menu, @file menu, chips (agent/slash/worktree), permissions menu, model/effort menus, fallback selector, send/stop/queue, queue list, plus menu (add file/folder/appshot/ppt/side task/goal/plan/compact/history/plugin/skill/snippets/sites), snippets CRUD, GoalEditor, Plan toggle, workspace picker (cycle), local/worktree mode, context meter/popover, token metrics, drop overlay | 64 (`composer-plus-btn`, `composer-plus-*`, `composer-model-btn`, `composer-add-model`, `composer-effort-btn`, `effort-unavailable`, `composer-permission-btn`, `composer-permission-locked`, `composer-stop`, `composer-queue-send`, `composer-queue-*`, `composer-drop-zone`, `composer-at-file-*`, `composer-slash-chip`, `composer-task-mode`, `composer-worktree-*`, `plus-skill-*`, `snippet-*`, `composer-fallback-*`, `composer-plugin-submenu`, `composer-skill-submenu`, `composer-snippets-submenu`, `composer-effort-option-*`) | Enter, Shift+Enter, Ctrl+L, Shift+Tab, Ctrl+Shift+X, Ctrl+Shift+K, Esc в меню, ↑↓ в slash/@file/effort | empty/disabled, no model, streaming, queue policy, attachments loading/errors, goal state, plan state, worktree checking/not eligible, drop-over | `composer.*`, `s25.composer.*`, `s22a.worktrees.*`, `s22a.sideTasks.*`, `s26.snippets.*`, `s24.*` | s16-4, s18 attachments/ppt, s24 slash-menu/m-p1-ui/s26-b4/e1-e2/a4, s21 token metrics/attachments |
| composer/ComposerAttachmentTile | `ComposerAttachmentTile.tsx:25-192` | чип вложения: preview/lightbox, remove, folder count, progress/error, reorder drag | 7 (`composer-attachment-*`) | — | image/file/folder/error/loading | `composer.*`, `attachPlus.*` | s21 сц.11, s18 attachments-plus |
| composer/SlashMenu | `SlashMenu.tsx:34-137` | slash-команды/агенты/скиллы: фильтр, выбор, disabled reasons | 4 (`slash-menu`, `slash-item`, `slash-empty`, `slash-disabled-reason`) | ↑↓, Enter/Tab, Esc | empty, no match, disabled | `slash.*`, `composer.*` | s24 slash-menu |
| composer/ContextPopover | `ContextPopover.tsx:43-146` | breakdown контекста, сжать (/compact), close | 6 (`context-popover`, `context-breakdown-*`, `context-compress-btn`) | Esc? | loading, streaming D, empty | `context.*`, `s25.context.*` | s16-3-2 context-popover, s24 context-window |
| composer/ComposerTokenMetrics | `ComposerTokenMetrics.tsx:15-87` | token speed/total/turns/last turn, aria-label | 4 (`composer-token-*`) | — | streaming/idle, zero/reset | `composer.tokenMetrics.*` | s21 сц.9 |
| ContextMeter | `ContextMeter.tsx:13-75` | 20 штрихов, %, клик → ContextPopover, scroll-to-bottom | T=1: `context-meter` (дочерние: —; `context-scroll-bottom` в коде отсутствует — ошибочное упоминание убрано) | — | percent 0-100, scroll button visible | `context.*` | s16-4 context-session, s24 context-window |

### 2.4. Правая панель (RightDock) и её поверхности

| Панель/секция | Файлы:строки | Действия | data-testid | Шорткаты | Состояния | i18n | E2E |
|---|---|---|---|---|---|---|---|
| RightDock (монитор) | `RightDock.tsx:190-991` | resizable 260–560, drawer <1400, close, collapse sections: Recap, Goal, Background processes (expand log/PID/Stop), Subagents (search, open window), Side tasks (open/reopen/close all/cleanup expired), Todo, Skills/MCP, Web reading, Sources, Artifacts (+), Quick Notes; section visibility из `taskRuntime.feed` | 31 (`right-dock`, `right-dock-resize`, `right-dock-drawer-*`, `recap-collapsed*`, `process-item`, `process-stop-*`, `process-detail-*`, `right-dock-subagents`, `dock-subagents-search`, `right-dock-subagent`, `subagent-open-window-btn`, `right-dock-side-tasks`, `dock-side-tasks-toggle`, `side-tasks-close-all`, `side-tasks-cleanup-expired`, `dock-side-task-*`, `right-dock-todo-panel`, `right-dock-quick-notes`) | `Ctrl+Alt+B`; Esc закрывает drawer | monitor mode dock/floating/off, drawer open, no task, empty each section, taskRuntime.feed hidden | `dock.*`, `recap.*`, `subagents.*`, `s22a.sideTasks.*`, `s25.dock.*`, `s26.dock.*` | s18 recap-visibility, s24 pet-activity/process-manager/s26-d1, s16-3 F processes, s22a side tasks |
| DockSections | `dock/DockSections.tsx:39-494` (DockSectionHeader:52, RecapSection:108, GoalDockRow:93, SkillsMcpSection:143, WebReadingSection:282, SourcesSection:380, ArtifactsSection:403) | Recap card, Goal row, skills/MCP used/available, web pages by domain, sources chips, artifacts list/open/reveal/add | 21 (`right-dock-goal`, `right-dock-goal-progress`, `right-dock-recap*`, `right-dock-skills-mcp`, `right-dock-used-item`, `right-dock-available-*`, `right-dock-web-*`, `right-dock-sources`, `right-dock-artifacts`, `artifact-add-btn`, `artifacts-empty`) | — | empty, collapsed, long lists, generating | `dock.*`, `recap.*`, `s22d.*` | s16-3-2 recap/web, s22d M, s18 recap |
| PreviewPanel | `dock/PreviewPanel.tsx:49-919` | tabs до 5, open/pick, navigate, close tab, overflow menu, copy path/reveal/open/save, image zoom/rotate/fit, video/audio play, PDF pages/zoom, markdown TOC/scroll, code wrap/lines/copy, HTML sandbox, annotation button, stale reload, error/too-large/none; modal variant | 34 (`preview-panel`, `preview-tabs`, `preview-tab`, `preview-tab-close`, `preview-toolbar`, `preview-name`, `-type`, `-size`, `-path`, `-more`, `-overflow-menu`, `-image*`, `-zoom-*`, `-dimensions`, `-error`, `-toc`, `-markdown`, `-code`, `-pdf*`, `-video`, `-audio`, `-html`, `-lines-count`, `-speed`, `-modal`, `file-context-menu`) | `Ctrl+Shift+V` (toggle/pick), Esc | none, too-large, loadFailed, changed/stale, truncated, loading, tabs max, <1400 collapsed | `preview.*`, `s20.*`, `s21.*`, `s22b.*` | s20 preview-*; s21 preview; s22b D/F |
| ImageAnnotator (Canvas) | `dock/ImageAnnotator.tsx:151-713` | инструменты rect/arrow/freehand/text/select/move, undo/redo, color/width, save copy, stale reload, error | 11 (`canvas-annotator`, `canvas-toolbar`, `canvas-save`, `canvas-instructions`, `canvas-stale-*`, `canvas-error`, `canvas-stage`, `canvas-text-input`, `canvas-color-*`, `canvas-width-*`) | — | saving, stale, error, text editing | `s22b.canvas.*` | s22b D |
| OfficePreview | `dock/OfficePreview.tsx:30-490` | DOCX words/warnings, PPTX outline/slides/notes, XLSX sheets/tabs/dimensions/filter, CSV table/raw/filter/copy, open external, too-large/error | 24 (`preview-docx`, `-docx-words`, `-docx-warnings`, `-pptx-outline`, `-pptx-badge`, `-pptx-count`, `-pptx-slide`, `-pptx-notes`, `-xlsx`, `-xlsx-sheet-tab`, `-xlsx-table`, `-xlsx-filter`, `-xlsx-dims`, `-csv`, `-csv-table`, `-csv-raw`, `-csv-mode-*`, `-csv-filter`, `-csv-dims`, `-csv-copy`, `-office-error`, `-office-too-large`, `-office-open-external`) | — | loading, error, too large, empty sheet/doc | `s22b.office.*` | s22b F |
| TerminalPanel | `TerminalPanel.tsx:219-481` | xterm tabs, new, kill tab, minimize, close, cwd chip, profile select (PowerShell/Bash), run selection, history popover, resizer | 13 (`terminal-xterm`, `terminal-panel`, `terminal-resizer`, `terminal-tab`, `terminal-tab-kill`, `terminal-new`, `terminal-minimize`, `terminal-close`, `terminal-cwd-chip`, `terminal-profile-select`, `terminal-run-selection-btn`, `terminal-history-btn`, `terminal-history-popover`) | `Ctrl+Shift+J`; xterm keys; Ctrl+K kill-line | closed/open/minimized, limited terminal fallback, history empty, no selection D | `tools.*`, `terminal.*`, `s26.terminal.*` | s16-3-3 terminal, s26-g6-e5-e4, smoke ConPTY |
| WorkspaceFilesPanel | `WorkspaceFilesPanel.tsx:75-317` | files tree, search, refresh, close, file actions (preview/open default/reveal/copy path), preview pane/close | 10 (`files-row`, `workspace-files-panel`, `files-refresh`, `files-close`, `files-search`, `files-preview`, `files-open-default`, `files-reveal`, `files-copy-path`, `files-preview-close`) | `Ctrl+Alt+E` | loading, empty, search empty, error, preview loading/error | `files.*`, `preview.*` | s16-3-3 files, s20 preview-tabs-esc |
| PluginsPanel / McpConnectorsPanel / AgentsPanel / HooksPanels | см. §2.2 Extensions | CRUD, health, OAuth, настройки hooks, локальные агенты | 13/27/7/23 | — | L/E/X/OAuth/D | `extensionsUi.*`, `hooks.*`, `mcp.*`, `s24.*`, `s25.*` | s22c I, s24 user-hooks/s26-d2-d3 |
| PetSurface | `pet/PetSurface.tsx:93-516` | отдельное окно питомца: drag, toggle activity, activity cards (stop/open), close, bubble, toolbar, sprite (qoduck/Petdex), thinking | 16 (`pet-surface`, `pet-sprite`, `pet-sprite-petdex`, `pet-bubble`, `pet-stack`, `pet-card*`, `pet-card-open/stop/detail`, `pet-card-sliver`, `pet-more`, `pet-toolbar`, `pet-toggle-activity`, `pet-close`) | — | disabled/closed, idle (static), running/waiting/review/failed, petdex, activity cards, drag | `s25.pet.*`, `s22d.petdex.*`, `s24.pet.*` | s24 pet-window/pet-activity, s22d J |
| SubagentWindowSurface (отдельное окно) | `SubagentWindowSurface.tsx:19-269` | окно субагента: статус, jump to parent, stop, tools, item/final view | T=7: `subagent-window`, `subagent-window-status`, `subagent-jump-parent`, `subagent-window-stop`, `subagent-window-tools`, `subagent-window-item`, `subagent-window-final` | — | loading/running/completed/error/final | `s26.subagentWindow.*`, `subagents.*` | s24 subagent-window |

### 2.5. Оверлеи, шиты, поповеры (полный перечень)

| Слой | Компонент / файл:строка | testid | Примитив / фокус | Состояния |
|---|---|---|---|---|
| Command Palette | `CommandPalette.tsx:385` | `command-palette`, `-input`, `-item`, `-reason` | `ModalShell` (focus trap/inert/Esc); listbox без `aria-activedescendant` | empty/disabled/recent |
| Global Search | `GlobalSearch.tsx:205-211` | `global-search` | **самодельный `.modal-backdrop`**, нет role=dialog/focus trap/Esc | loading/empty/web/error |
| Shortcuts Help | `ShortcutsHelpModal.tsx:52` | `shortcuts-help-modal` | `ModalShell` | empty search |
| ConfirmDialog | `ui/ConfirmDialog.tsx:45-115` | `confirm-dialog`, `confirm-ok/cancel`, `confirm-type-input` | `Modal` (zLayer confirm, trap) | danger, type-to-confirm |
| New workspace / Create automation / Quick notes / About | `modals/CoreModals.tsx:162,362,613,635` | `core-modal-newWorkspace`, `core-modal-createAutomation`, `core-modal-quickNotes`, `core-modal-about`, `automation-*`, `new-workspace-drop-zone`, `about-licenses` | `ModalShell` | validation error, drop zone, edit automation, empty |
| Manage models / Add model | `modals/ManageModelsModal.tsx:125`, `AddModelModal.tsx:181` (+ `ContextWindowField.tsx`) | `manage-models-*`, `add-model-*`, `context-window-*` | `ModalShell` | loading providers, validation, key eye, test result |
| Checkpoints | `modals/CheckpointsModal.tsx:95` | `checkpoints-modal`, `checkpoints-*`, `checkpoint-*` | `Modal` | loading, no git, empty, restore confirm, diff |
| Ask user | `modals/AskUserModal.tsx:52` | `ask-user-*` | `ModalShell` | options/custom/busy |
| Share | `modals/ShareDialog.tsx:97` | `share-*` | `ModalShell` | preview loading/error, save result |
| Sites | `SitesModal.tsx:100` | `sites-*` | `Modal` | empty/loading/error |
| Preview modal | `dock/PreviewPanel.tsx:910-919` | `preview-modal` | `ModalShell` | same as PreviewPanel |
| Plugin MCP App | `mcpApps/PluginAppModal.tsx:56` | `plugin-mcp-app-*` | `ModalShell` | loading/error/allowlist |
| File access risk | `FileAccessChip.tsx:127` | `file-access-risk` | `ModalShell role=alertdialog` | cancel focused |
| Attachment lightbox | `media/AttachmentLightbox.tsx:262+` | `lightbox-*` | `createPortal` + focus trap | loading/error |
| Workspace Actions editor | `WorkspaceActions.tsx:176-184` | `actions-dialog` | **самодельный modal-backdrop/role=dialog**, нет focus trap/aria-modal/inert | form, empty, error |
| Radial quick menu | `RadialQuickMenu.tsx:197` | `radial-menu`, `radial-menu-node` | `createPortal`, Escape/click-outside | open/closed |
| Toast host | `ui/Toasts.tsx:66-76` | `toast-item`, `toast-action`, `toast-close` | fixed bottom-right, `role=status` | info/success/error/details/action |
| Popover-меню (общий класс) | `global.css:178-200`; `TitleBar.tsx:166`, `LeftRail.tsx:131`, `HelpButton.tsx:35`, `WorkspaceToolsButtons.tsx:133`, `StatusPill:129`, `NotificationCenter.tsx:73`, `Composer.tsx:1394+`, `TaskHeader.tsx:68`, `TaskContextMenu.tsx:83`, `WorkspaceMenu.tsx:57`, `ContextPopover.tsx:91`, `SlashMenu.tsx:50`, `SessionBudgetChip.tsx:127`, `BrowserPanel.tsx:669,920`, `PreviewPanel.tsx:482`, `FileContextMenu.tsx:247`, `MessageContextMenu.tsx:68`, `TerminalPanel.tsx:418`, `HomeAgentSelector.tsx:65` | разные | `.menu-popup` + `role=menu` не везде; вне `Modal`-стека; z-index 250 | open/closed |
| Drawers / sheets | `Sidebar.tsx:846-857` (sidebar-drawer), `RightDock.tsx:345-382` (drawer <1400), `SettingsLayout.tsx:294` (settings-nav-drawer), `RepoWikiView.tsx:979-980,1076-1077` (wiki tree/toc drawers) | `sidebar-drawer`, `right-dock-drawer-*`, `settings-nav-drawer`, `wiki-tree-drawer`, `wiki-toc-drawer` | самодельные/частично dialog; Esc не везде, focus trap/inert нет | open/closed |
| Selection quick actions (popover) | `transcript/SelectionQuickActions.tsx:19` | `selection-quick-actions`, `selection-action-*` | `role=toolbar` + 3 кнопки; позиционирование по выделению (динамическая геометрия); Esc закрывает; не модалка (без focus trap), вернуть фокус/клавиатуру — W8 | hidden/visible |
| Extension sheets | `sidepanel.html:187-300` (#settingsSheet, #tabsSheet, #logSheet, #chatsSheet), модалки permission/confirm/onboarding в JS | `settings-sheet`, `tabs-sheet`, `log-sheet`, `chats-sheet`, `modal-root`, permission/confirm | CSS-шиты, `aria-hidden`; role=dialog только у `#modal` (без focus trap?) | open/closed, permission/confirm |

### 2.6. Настройки: 16 файлов → 22 маршрута (5 групп в `SettingsLayout.tsx:46-94`)

Группы текущей навигации: **account** (profile, general, myAttention, keyboardShortcuts, appearance, desktopPet), **management** (taskRuntime, models, memory, computerUse, builtInBrowser, permissions, network, usage), **extensions** (extensionManagement, agent[Beta], hooks), **coding** (git, worktrees, workspaceIndex, codeSecurity), **other** (archived). Все `settings-nav-<id>` — динамические testid в `SettingsLayout.tsx:246`.

| # | Маршрут (`SettingsPageId`) | Файл(ы):строки | Что есть (контролы) | Ключевые testid | i18n | E2E |
|---:|---|---|---|---|---|---|
| 1 | `profile` | `SettingsPages.tsx:556-658` | display name, avatar picker, Reset all (2-step confirm RESET) | `settings-reset-all` | `settings.profile.*`, `s24.profile.*`, `s24.confirm.*` | s24 audit-regressions (reset) |
| 2 | `general` | `SettingsPages.tsx:140-330` | Notifications: turnCompletion (select), permissionRequest/waitingForAnswer/automationResult/goalLimit (toggle); Privacy read-only; Local data: open folder, newTaskFileLocation pick/reset, tray.onWindowClose select | `notif-*`, `settings-data-sharing`, `settings-new-task-location`, `-reset` | `settings.general.*`, `s25.general.*` | s24 j-p1-settings/m-p1-ui |
| 3 | `myAttention` | `VoiceAndAttentionPanels.tsx:10-90` | настройки уведомлений/внимания | 0 testid в файле | `settings.myAttention.*` | s24 j-p1-settings (частично) |
| 4 | `keyboardShortcuts` | `VoiceAndAttentionPanels.tsx:126-334` | список 23 шорткатов, запись комбинаций, reset; labels из DEFAULT_SHORTCUTS | **0 testid** (только текст) | `settings.keyboardShortcuts.*`, `shortcutsHelp.*` | s24 j-p1-a11y? (частично) |
| 5 | `appearance` | `SettingsPages.tsx:331-445` + `ThemePreviewCard` | mode dark/light, 4 palette preview cards, terminalTheme, language en/ru, fontStyle, textSize, contentWidth, fileIcons | 0 testid у карточек? | `settings.appearance.*`, `s24i.settingsPages.*` | s24 detail-polish, s21 themes |
| 6 | `desktopPet` | `DesktopPetSettingsPanel.tsx:68-395` | enable pet, appearance/provider/choose, size %, activity width, activity cards, Petdex import folder/zip, refresh, delete | 14 (`pet-*`, `petdex-*`, `pet-activity-*`) | `settings.desktopPet.*`, `s22d.petdex.*` | s24 pet-window, s22d J |
| 7 | `taskRuntime` | `TaskRuntimeSettingsPanel.tsx:57-294` | inputWhileRunning, thinkingAnimation, taskMonitorMode, defaultVisibility, feed sections, skillEvolutionSuggestions, defaultArtifactLocation, side tasks experiments | 9 (`taskRuntime-*`) | `settings.taskRuntime.*`, `s24.*`, `s25.*`, `s26.*` | s24 m-p1-ui, s26-f3 |
| 8 | `models` | `SettingsPages.tsx:446-555` + `ManageModelsModal`, `AddModelModal` | provider list (default/test/edit/delete/make default), add model, Manage models | 12 + 4 + 16 (`settings-page-models`, `settings-add-model`, `models-*`, `manage-models-*`, `add-model-*`) | `settings.models.*`, `s24.models.*`, `s25.models.*` | s17-models, s24 capabilities/j-p1-settings, s20 context-window |
| 9 | `memory` | `KnowledgeSettingsPanels.tsx:15-592` | Global/Project memory list/search/CRUD/categories/source; AGENTS.md rules editor, validation, preview, save | 40 (`memory-*`, `rules-*`, `settings-page-memory`, `agents-*`) | `settings.memory.*`, `s25.memory.*`, `s26.d1.*`, `rules.*` | s24 s26-d1/d2-d3, k-p1-tools |
| 10 | `computerUse` | `ComputerUseSettingsPanel.tsx:20-351` + `BrowserConnectorSettingsSection.tsx:52-454` | Computer Use toggle, AppShot enable/shortcut/test, helper, allowed apps; Chrome Browser Connector: bridge/host/open Chrome/Edge/extension path/copy/install/uninstall/update URL/id/errors, pairing code/revoke, instances, allowed sites, log | 8 + 36 (`connector-*`, `computer-use-*`, `appshot-*`) | `computerUse.*`, `settings.computerUse.*`, `s23.*`, `s22a.appshot.*` | s23/s23b, s23c, s24 computer use |
| 11 | `builtInBrowser` | `BuiltInBrowserSettingsPanel.tsx:16-129` | enable built-in browser, clear data (confirm), ограничения/подсказки | 2 | `settings.builtinBrowser.*`, `browser.*` | s21 сц.5 |
| 12 | `permissions` | `PermissionsSettingsPanel.tsx:18-275` | default permission preset, approval timeout, tool rules allow/ask/deny add/remove, audit log clear (confirm), explanations | 14 (`permissions-*`, `rules-*`) | `settings.permissions.*`, `s24.permissions.*` | s24 permissions-page/audit |
| 13 | `network` | `NetworkAndExtensionsPanels.tsx:24-255` + `WebSearchSettingsSection.tsx:17-173` | proxy mode/URL, diagnostics run/results, images settings (provider/base/model), web search providers/keys/test | 18 + 9 (`network-*`, `settings-images-*`, `websearch-*`) | `settings.network.*`, `s25.webSearch.*`, `s26.webSearch.*` | s24 j-p1-settings/m-p1-ui |
| 14 | `usage` | `UsageSettingsPanel.tsx:188-313` | usage dashboard: period filters, cost/tokens totals, per-model table, price catalog | 11 (`usage-*`) | `settings.usage.*`, `s24.usage.*` | s16-3 usage |
| 15 | `extensionManagement` | `NetworkAndExtensionsPanels.tsx:256-554` + `WebSearchSettingsSection.tsx` | встроенные extensions, web search settings, и др. | 18 + 9 (частично пересекается с network) | `extensionsUi.*`, `settings.extensionManagement.*` | s24 j-p1-settings, s24 s26-d2-d3 |
| 16 | `agent` | `KnowledgeSettingsPanels.tsx:593-1018` (`AgentsSettingsPanel`) | Goose ACP engine card/status/restart, local subagent profiles list/create/edit/delete, validation, cancel | 7 (`agent-engine-*`, `local-subagent-*`, `settings-page-agent`) | `settings.agent.*`, `s24.agent.*`, `s25.agent.*` | s24 j-p1-settings? |
| 17 | `hooks` | `components/HooksPanels.tsx:99-366` (`HooksSettingsPanel`) | Hooks overview/plugin status, recent runs, rules per event (7 Goose events) add/remove/save, Test, unavailable reason, user hooks editor | 23 (`hooks-*`, `user-hook-*`) | `hooks.*`, `s24.hooks.*`, `s25.hooks.*` | s16-3-2 hooks, s24 user-hooks/parity-gaps |
| 18 | `git` | `CodingAndDevicesPanels.tsx:33-115` | Git integration info/status/branch/настройки | 13 суммарно по 4 панелям файла (см. Приложение A) | `settings.git.*` | s24 j-p1-settings? |
| 19 | `worktrees` | `CodingAndDevicesPanels.tsx:116-418` | Worktrees list, managed list, limit input, refresh, cleanup, empty, errors | 13 (`worktrees-*`) | `settings.worktrees.*`, `s22a.worktrees.*` | s22a A |
| 20 | `workspaceIndex` | `CodingAndDevicesPanels.tsx:419-489` | index status, Scan, stats, code-index MCP toggle, errors | те же 13 суммарно по файлу | `settings.workspaceIndex.*`, `s25.*` | s16-3 B (code-index) |
| 21 | `codeSecurity` | `CodingAndDevicesPanels.tsx:490-611` | scan secrets, masked results, filter, empty | те же 13 суммарно по файлу | `settings.codeSecurity.*` | s16-3 B? |
| 22 | `archived` | `ArchivedSettingsPanel.tsx:16-96` | archived tasks list, search, unarchive, delete one (confirm), delete all (confirm), empty | 8 (`archive-*`) | `archive.*`, `s24.confirm.*` | s18 archive |

> **Важно:** в E2E-колонке для некоторых настроек указаны сценарии, где проверяется только часть контролов; полная матрица покрытия — §2.10 и §7. Где testid у панели отсутствуют (`myAttention`, `keyboardShortcuts`), E2E опирается на текст/роль; это отмечено как пробел. Точные T для конкретного файла — в Приложении A.

### 2.7. Расширение Browser Companion (панель в Chrome)

**Файлы:** `ui/desktop/resources/browser-companion/extension/`: `sidepanel.html` (316), `sidepanel.css` (987), `sidepanel.js` (2133), `manifest.json`, `_locales/{en,ru}/messages.json`; логика — `background.js`, `content.js`, `observer.js`, `agentCore.mjs`, `agentTools.mjs`, `pairingCore.mjs`, `safetyCore.mjs`, `standalonePolicy.mjs`, `tabScopeCore.mjs`. **26 файлов** (включая `skein.crx` и иконки). **78 уникальных testid** в HTML/JS (80 вхождений).

| Зона/шит | HTML/JS строки | Элементы / действия | testid / id | Состояния | Язык |
|---|---|---|---|---|---|
| Topbar | `sidepanel.html:12-43` | бренд ✻ Skein, status pill, New chat, Chat history, Action Log, Settings | `connector-status`, `new-chat`, `open-chats`, `open-log`, `open-settings` | idle/connecting/pairing/connected/standalone/offline/revoked/error | JS-словарь EN/RU + `data-suggest-ru`; HTML-заглушки EN |
| Scope tabs | `sidepanel.html:45`, JS | чипы вкладок scope, × remove, ＋ add tab, drag in/out | `scope-tabs`, `scope-tab-chip`, `scope-add-tab` (JS генерирует `scope-tab-*`) | hidden, active, overflow scroll, drag | RU/EN |
| Context strip | `sidepanel.html:47-68` | Page/context title/meta, Use page toggle, Open tabs | `tab-context`, `use-page`, `open-tabs` | no active tab, waiting, context off | RU/EN |
| Selection row | `sidepanel.html:70-78` | выделенный текст, clear ×, Ask about selection | `selection-chip`, `ask-selection` | hidden/empty/selected; D без выделения | RU/EN |
| Task card | `sidepanel.html:80-87` | заголовок задачи, статус Running/Waiting/Done/Stopped/Error, Stop | `task-card`, `task-card-stop` | hidden/idle/running/waiting/done/stopped/error | RU/EN |
| Messages/empty | `sidepanel.html:89-131` | empty state с 4 suggestion chips (RU/EN `data-suggest`), onboarding connect/pair, standalone notice/setup, transcript, sources | `messages`, `onboarding-connect`, `onboarding-agent`, `standalone-banner`, `source-chip`, `sources`, `tool-pill` | empty/onboarding/standalone/chat/streaming/tool running | RU/EN (JS applyLanguage) |
| Composer | `sidepanel.html:133-173` | textarea, add tab, mode Ask/Auto, model select, Send/Stop, footer attach state, Clear chat | `composer`, `composer-add-tab`, `mode-toggle`, `model-select`, `send`, `stop`, `clear-history` | empty, typing, streaming, Ask/Auto | RU/EN |
| Settings sheet | `sidepanel.html:187-269` | Connection (reconnect, pair code/port, Pair, Disconnect), Browser agent standalone (provider/base URL/5 presets/key/model/Load/Save/Test/status), Tabs group toggle, language, allowed sites, privacy clear, About | `settings-sheet`, `reconnect`, `pair-code`, `pair-port`, `pair-submit`, `disconnect`, `agent-*`, `scope-group-toggle`, `language`, `sites-list`, `clear-log`, `clear-history-settings` | pairing, disconnected, connected, standalone, saving/testing, errors | RU/EN; HTML-заглушки EN |
| Tabs sheet | `sidepanel.html:271-287` | список вкладок, Group/Remove, add | `tabs-sheet`, `tabs-list`, `tab-row`, `tab-scope-add` | loading/empty/list | RU/EN |
| Log sheet | `sidepanel.html:289-300` | Action Log newest first | `log-sheet`, `log-list`, `log-entry` | empty/list | RU/EN |
| Chats sheet | `sidepanel.html:302-316` | Chat history: New chat, rows, switch, delete | `chats-sheet`, `chats-new`, `chats-list`, `chat-row` | empty/list/active | RU/EN |
| Modals permission/confirm | JS `showPermissionModal`/`showConfirmModal`; `sidepanel.html:312-315` | permission allow once/always/deny/read-only, confirm allow/cancel | `modal-root`, `permission-*`, `confirm-*` | open/closed, pending | RU/EN |
| Toast | `sidepanel.html:315` | короткие статусные уведомления | `toast` | info/error/success | RU/EN |

**Что уже отполировано (S23.1):** всегда тёмная bee-dark палитра (совпадает с `tokens.css`), 44px topbar, serif-ответы, mono-строки инструментов, композер 16px, чипы scope, permission/confirm модалки, reduced-motion. **Точечные правки — §4.11**, не полный редизайн.

### 2.8. Шорткаты (полная карта)

Источник: `DEFAULT_SHORTCUTS` (`VoiceAndAttentionPanels.tsx:100-123`) + `useGlobalShortcuts.ts` + локальные обработчики.

| ID / действие | По умолчанию | Где обрабатывается | Примечание |
|---|---|---|---|
| `input.send` | Enter | Composer textarea (`Composer.tsx:934`) | Shift+Enter — перенос; editable:false |
| `input.focus` | Ctrl+L | `useGlobalShortcuts.ts:150-158` | фокус в composer с любого экрана |
| `nav.palette` | Ctrl+K / Ctrl+Shift+P | `useGlobalShortcuts.ts:174-185` | Ctrl+Shift+P работает даже в xterm; Ctrl+K в xterm — kill-line |
| `nav.settings` | Ctrl+, | `useGlobalShortcuts.ts:78-82` | ведёт в general |
| `nav.back` / `nav.forward` | Ctrl+[ / Ctrl+] | `useGlobalShortcuts.ts:110-120` | история 40 записей |
| `nav.cycleView` | Ctrl+Tab | `useGlobalShortcuts.ts:121-127` | цикл new-task → automations → my-attention → extensions (repo-wiki/settings не в цикле) |
| `nav.sidebar` | Ctrl+B | `useGlobalShortcuts.ts:90-94` | <1100 открывает drawer |
| `nav.rightDock` | Ctrl+Alt+B | `useGlobalShortcuts.ts:101-105` | <1400 открывает drawer |
| `tools.files` | Ctrl+Alt+E | `useGlobalShortcuts.ts:95-100` | не в settings |
| `tools.terminal` | Ctrl+Shift+J | `useGlobalShortcuts.ts:96-100` | не в settings |
| `tools.preview` | Ctrl+Shift+V | `useGlobalShortcuts.ts:161-166` | **конфликт с Paste and Match Style** — F-01 |
| `tools.browser` | Ctrl+T (+Ctrl+Shift+B) | `useGlobalShortcuts.ts:167-171` | оба combo ведут к browser |
| `task.new` | Ctrl+N | `useGlobalShortcuts.ts:83-87` | — |
| `task.switchModel` | Ctrl+/ | `useGlobalShortcuts.ts:128-132` | открывает Manage models |
| `task.search` | Ctrl+Shift+F | `useGlobalShortcuts.ts:106-109` | GlobalSearch |
| `task.planMode` | Shift+Tab | `useGlobalShortcuts.ts:141-145` | toggle plan mode |
| `task.stop` | Ctrl+Shift+X | `useGlobalShortcuts.ts:171-179` | только busy |
| `task.compact` | Ctrl+Shift+K | `useGlobalShortcuts.ts:180-187` | только idle |
| `system.quickNote` | Ctrl+9 | `useGlobalShortcuts.ts:133-137` | Quick notes modal |
| `system.appshot` | Shift+Shift | main/AppShot (не глобальный keydown Skein) | editable:false |
| `system.close` | Ctrl+W | `useGlobalShortcuts.ts:138-141` | window.close |
| `help.shortcuts` | ? | `useGlobalShortcuts.ts:195-203` | не в editable; toggle |
| F11 | F11 | `useGlobalShortcuts.ts:204-207` | toggleFullscreen |
| Radial menu | Shift+F10 / ContextMenu | `RadialQuickMenu.tsx`, `Sidebar.tsx:623` | приоритет (R-20): фокус на строке/элементе с собственным контекстным меню (строка задачи Sidebar и т.п.) → его контекстное меню; иначе (вне input/выделения) → Radial; покрыть в `s28-shortcuts-parity` |
| Править сочетания | — | Settings → Keyboard shortcuts (`KeyboardShortcutsPanel`) | сохраняются в settings.shortcuts |
| Esc | Esc | модалки, drawer, wiki, slash/@file, plan stop | в composer при drafting останавливает задачу (`useGlobalShortcuts.ts:72-77`) |

### 2.9. Меню, IPC, команды (контракт)
- **TitleBar menus:** File (New, Settings, Export Markdown, Close), Edit (Undo/Redo/Cut/Copy/Paste/Paste and Match Style/Delete/Select All), View (Reload, Force Reload, Zoom Reset/In/Out, Fullscreen), Help (Open Data Folder, About). `TitleBar.tsx:120-376`. В Settings меню скрыто (`App.tsx:1571` `hideMenuBar`), остаётся Back в `SettingsLayout`.
- **Нативные меню Electron** проверяются E2E `native-menus` (s24): нельзя убирать существующие пункты/менять несовместимо; «New Window», «Open Directory», «Find…» и др. удалены намеренно ранее.
- **IPC:** `shared/ipc.ts` — 1065 строк, ~294 строки-канала; `preload.ts` — 835 строк; renderer обращается через `window.qoder.*` (app, window, settings, workspace, workspaces, sessions, chatSession, actions, attach, preview, files, artifacts, models, tools, permissions, processes, todos, subagents, recap, goal, attention, hooks, knowledge, memory, skills, mcp, automations, usage, diagnostics, terminal, plugins, webSearch, computerUse, browser, browserConnector, pet, recordReplay, sites, repoWiki и др.). **Ни один канал не удаляется/не переименовывается.** **Решение Bbotirova (B-6):** одобрен аддитивный канал `edit:pasteAndMatchStyle` — `ipcMain.on('edit:pasteAndMatchStyle', e => e.sender.pasteAndMatchStyle())`, preload получает новый метод, старые методы/каналы не меняются; clipboard-fallback (`navigator.clipboard.readText()+insertText`) отклонён. Guard-скрипты `scripts/s28-*.mjs` и тесты `__tests__/s28*.test.ts` одобрены.
- **Команды/пасхалки:** `quickActions.ts`, `promptSnippets.ts`, plugin entrypoints, slash-команды (`/compact`, скиллы, агенты). Все сохраняются.

### 2.10. E2E-матрица (все 23 скрипта)

| Скрипт | Назначение / основные сценарии | Экраны/поверхности | Ключевые селекторы/testid | Скриншоты/особенности |
|---|---|---|---|---|
**Локаторы E2E, критичные для паритета (R-01/R-02):** кроме `data-testid` скрипты массово адресуют UI текстом и структурой — 108 `hasText`, 34 `getByText/getByRole({name})`, 16 вхождений контейнера `aside button`/`locator('aside …')` в 11 скриптах, атрибутные CSS-селекторы (`[role="button"]` ×9 в s24: 2332, 2494, 2502, 3070, 3108, 3115, 3118, 3143, 4174; `[data-active="true"]`; `[aria-*]`). Полный инвентарь снимается в W0 в `S28-UI-BASELINE.json` (§5.1).
| `e2e-s16.mjs` | базовый shell, запуск, настройки/провайдеры (5 сценариев + live NVIDIA) | shell, settings, models, chat | `composer-drop-zone`, `composer-model-btn`, `settings-*` | 7 PNG; живой провайдер |
| `e2e-s16-2.mjs` | 8 сценариев: session-fork-rename-delete, effort-and-settings, mcp-echo, skills-load, memory-persist, todo-panel, ask-user-modal, agents-md-rules | Sidebar (сессии/fork/rename/delete), Settings, Extensions (MCP/Skills/Memory/Agents), Todo, AskUser | `sidebar-workspace-*`, `sidebar-task-*`, `sidebar-search`, `workspaces-add-btn`, `left-rail-*`, `settings-nav-*`, `settings-search` | 8 PNG |
| `e2e-s16-3.mjs` | A automations, B code-index, C checkpoints, D compact/retry, E usage, F processes, G DnD, H Notepad/computer-use (skip lock) | Automations, Settings, Checkpoints, dock processes, composer, CU banner | `automations-*`, `checkpoints-*`, `process-item`, `usage-*` | 17 PNG |
| `e2e-s16-3-1.mjs` | subagents cards, frames (skip lock) | transcript/subagents, CU HUD | `subagent-*`, `tool-group-*` | 4 PNG |
| `e2e-s16-3-2.mjs` | recap/web-reading, hooks, slash-menu, compact, context-popover, clear, subagent-colors, diffuse-frame | dock recap/web, Hooks, composer slash, ContextMeter, transcript | `right-dock-recap`, `right-dock-web-*`, `hooks-*`, `slash-*`, `context-meter`, `context-popover` | 10 PNG |
| `e2e-s16-3-3.mjs` | tools (files/terminal/more), files tree/preview/actions, terminal PTY, create plugin, plugin host | TitleBar tools, WorkspaceFiles, Terminal, Plugins | `titlebar-*-btn`, `tools-*`, `workspace-files-panel`, `files-*`, `terminal-*`, `plugin-*` | 7 PNG |
| `e2e-s16-4.mjs` | 10 сценариев: plan-mode, goal-mode, diff-review, palette, search-actions, images, parallel, settings-truth, context-session, notifications-tray | PlanCard, Goal, Changes, CommandPalette, GlobalSearch, Settings, TitleBar, tray | `plan-*`, `goal-*`, `changes-*`, `command-palette-*`, `global-search-*`, `notification-center-*` | 11 PNG |
| `e2e-s17.mjs` | 3 stress: long-chat, parallel-tools, cancel-mid-tool | chat/transcript, composer | `transcript-*`, `composer-*` | 1 PNG |
| `e2e-s17-audit.mjs` | аудит утечек/мёртвых элементов/тулбаров (16 testid) | shell/settings | — | без PNG |
| `e2e-s17-models.mjs` | add model / key proxy / restart / delete (10 проверок) | Settings→Models, AddModel | `settings-add-model`, `add-model-*`, `models-row-*` | 1 PNG |
| `e2e-s18.mjs` | 12 сценариев: share, recap-visibility, archive, branch, file-access, sources, actions, colors, home-agents, attachments+, ppt | ShareDialog, dock, Archived, UserMessage, FileAccess, Sources, Actions, Home, Composer, PPT | `share-*`, `recap-*`, `archive-*`, `file-access-*`, `inline-source-*`, `actions-*`, `home-agent-*`, `composer-plus-ppt` | 18 PNG |
| `e2e-s20.mjs` | 11 сценариев: file-actions, attachments-path, preview-image/video/pdf-md-code/tabs-esc, subagent badges, context-window, file-card-menu, preview-toolbar, perf-stream | FileCard/menu, Composer attachments, PreviewPanel, SubagentCard, AddModel context | `file-card-*`, `file-menu-*`, `preview-*`, `subagent-model-badge` | 13 PNG |
| `e2e-s21.mjs` | 0–15: new-task cards, browser open/navigate/tabs/settings/downloads/takeover, token metrics, inline video, lightbox, snap 960/640, black splash, sidebar states, loading clarity | NewTask, BrowserPanel, Settings builtInBrowser, InlineVideoPlayer, Lightbox, Sidebar, splash, LoadingState | `newtask-*`, `browser-*`, `inline-video-*`, `lightbox-*`, `sidebar-task-state`, `sidebar-tasks-loading`, `chat-boot-loading` | 22 PNG |
| `e2e-s22.mjs` | A worktrees, B AppShot (skip lock), C side tasks | NewTask Worktree, dock Side tasks, SideTaskTabs, Settings worktrees | `worktrees-*`, `task-worktree-chip`, `composer-task-mode-*`, `right-dock-side-tasks`, `dock-side-task-*` | 6 PNG |
| `e2e-s22-all.mjs` | обёртка: последовательно запускает s22, s22b, s22c, s22d и суммирует exit | — | — | 0 PNG; 37 строк |
| `e2e-s22b.mjs` | D canvas annotations, E MCP Apps, F Office preview | ImageAnnotator, PluginAppModal/McpAppFrame, OfficePreview | `canvas-*`, `preview-docx/xlsx/csv/pptx`, `plugin-mcp-app-*` | 5 PNG |
| `e2e-s22c.mjs` | G deep computer use (skip lock), H Record & Replay, I MCP OAuth | CU banner, RecordControlsBar, Settings→Extensions OAuth | `record-*`, `mcp-oauth-*` | 3 PNG |
| `e2e-s22d.mjs` | J Petdex, K skill evolution, M manual Artifact+, M2 Repo Wiki + Cards | Settings DesktopPet, PetSurface, SkillSuggestionCard, dock Artifacts, RepoWiki | `petdex-*`, `skill-suggestion-*`, `artifact-add-btn`, `wiki-*` | 9 PNG |
| `e2e-s23.mjs` | side panel (mock bridge) 12 проверок + content script + Settings→Computer use connector | Extension sidepanel, Settings→ComputerUse | `skein-sidepanel`, `connector-status`, `settings-sheet`, `permission-*`, `confirm-*`, `connector-*` | 25 PNG |
| `e2e-s23b.mjs` | real Chromium + loaded extension + mock loopback: pairing, WS chat, permission, tab group, chips, drag, toggle, disconnect/revoke | Extension panel + Chrome tabGroups | `connector-status`, `scope-tabs`, `scope-tab-chip`, `tabs-sheet`, `tab-row` | 3 PNG |
| `e2e-s23c.mjs` | standalone in-Chrome agent with mock SSE LLM: provider UI, permission/confirm, deny, click, Stop, mode switch | Extension settings/standalone, modals, task-card | `agent-*`, `permission-*`, `confirm-*`, `task-card`, `mode-toggle` | 6 PNG |
| `e2e-s23d-policy.mjs` | empirical Chrome 159 policy check (HKCU force-install loopback CRX) | system Chrome, loopback update endpoint | `outcome=blocked-non-corporate` | 1 PNG; меняет/чистит HKCU policy |
> Примечание: строка `e2e-s23d-policy.mjs` оставлена в инвентаре как фактическая, но скрипт **исключён из обязательного регресса** (R-19/B-5): он пишет и чистит HKCU policy системного Chrome; запускать только с явного согласия Bbotirova.
| `e2e-s24.mjs` | **44 сценария** S24–S26: agent-power-ask, security-regressions, policy-status, capabilities, goal-loop, permissions-page, audit-regressions, pet-window, pet-activity(skip lock), reliability, provider-protocols, process-manager, automation-runs, k-p1-tools, l-p1-security, j-p1-settings, j-p1-a11y, j-p1-ui, native-menus, slash-menu, m-p1-ui, parity-gaps, user-hooks, s26-a1-timeline, c2-shortcuts, c1-palette, b4-skill-submenu, f8-i18n-tails, d1-memory-source, h4-h5-subagent, h8-bg-pill, e1-e2-tasks-snippets, a3-budget, e6-sites, a4-recovery, d2-d3-rules-skills, radial-menu, subagent-window, opencode-go, g5-g2-g3, g6-e5-e4, f-polish, f3-p2, detail-polish | Почти все поверхности; 330 testid-упоминаний в скрипте | `agent-power-*`, `capabilities-*`, `permissions-*`, `slash-*`, `palette-*`, `sites-*`, `radial-*`, `budget-*`, `memory-*`, `subagent-window-*`, `terminal-*`, `approval-*` и др. | 45 PNG; требует goose.exe; часть сценариев skip при заблокированном экране |

**Пробелы E2E-покрытия:**
- Нет отдельных сценариев для `HelpButton`, `WorkspaceMenu` (частично в s16-2), `ShortcutsHelpModal` customize, `RadialQuickMenu` всех 24 действий, `MyAttention` поиск/refresh/Open, `KeyboardShortcutsPanel` записи/конфликтов, `Appearance` смены всех 8 схем, `Usage` фильтров/цен, `Git` настроек, `Worktrees` cleanup/limit ошибок, `CodeSecurity` фильтров, `Checkpoints` diff preview/empty/no-git, `ShareDialog` preview/save-from-preview, `ManageModels` default/save, `BrowserPanel` поиск/globes, `PreviewPanel` audio/HTML/too-large/changed, `OfficePreview` CSV raw/mode/error, `Canvas` stale/error/text, `extension sidepanel` RU/EN всех состояний и пустые `chats/tabs/log`, `permission/confirm` keyboard trap.
- 954 уникальных строковых testid; 320 из них не встречаются в тексте E2E-скриптов (часть проверяется по тексту/роли или вложена). Это карта для целевых проверок в W27.

### 2.11. Проверка покрытия 117 `.tsx`
- В Приложении A перечислены все 117 `.tsx` с числом testid и экспортом. Сумма строк = 37 035; сумма testid = 1145 (включая 1 селектор).
- **9 `.tsx` без `data-testid`**:
  1. `main.tsx` (38) — точка монтирования React.
  2. `components/HelpButton.tsx` (95) — кнопка «?» и меню; интерактивен, но без testid (пробел покрытия, §3).
  3. `components/ModelBrandIcon.tsx` (170) — презентационная SVG-иконка.
  4. `components/transcript/BrowserScreenshotArtifact.tsx` (42) — обёртка-фильтр.
  5. `components/transcript/MarkdownContent.tsx` (554) — рендер Markdown/Shiki; copy-кнопки без testid.
  6. `components/transcript/ThinkingIndicator.tsx` (118) — индикатор «Thinking…».
  7. `components/ui/Select.tsx` (18) — обёртка нативного `<select>`.
  8. `settings/SettingsPrimitives.tsx` (115) — презентационные `SettingRow`, `ExpanderCard`.
  9. `settings/VoiceAndAttentionPanels.tsx` (334) — **интерактивные** панели My Attention и Keyboard shortcuts без testid (пробел покрытия, §3).
- 108 `.tsx` с testid + 9 без = 117. Не-UI файлы (store, hooks, utils, i18n) не входят в 117.

---


**Известные проблемы по поверхностям (сводка):** оболочка/навигация — F-01, F-05, F-06, F-07, F-08, F-09, F-10, F-28, F-29, F-30, F-31, F-36, F-37, F-38, F-42; чат/композер/транскрипт — F-04, F-12, F-13, F-14, F-15, F-21, F-22, F-23, F-25, F-26, F-30, F-31, F-32, F-33, F-41; правый док и панели (Preview/Office/Canvas/Terminal/Browser/Files/Pet/Wiki) — F-03, F-04, F-05, F-18, F-19, F-20, F-23, F-24, F-25, F-40, F-41; настройки — F-04, F-16, F-17, F-18, F-22, F-23, F-25, F-34, F-35, F-39, F-40, F-42; расширение — F-23, F-27, F-43.

---

## 3. UX-аудит

### 3.0. Приоритеты и сводка

- **P0 — блокер:** ломает существующее действие/ввод, делает ключевой сценарий недоступным с клавиатуры/скринридера или нарушает контраст критичных элементов в ряде тем. Исправлять в первых под-сменах.
- **P1 — серьёзная UX-проблема:** перегруз, неочевидный паттерн, потеря контекста, системная несогласованность, заметная на основном сценарии. Входит в обязательный объём редизайна.
- **P2 — полировка/долг:** локальные несоответствия, мелкие a11y/i18n-хвосты, покрытие тестами. Исправлять после P0/P1.

**Итого:** **P0 — 3**, **P1 — 24**, **P2 — 16**, всего **43** finding. Все findings проверяемы по коду (файл:строка); визуальные скриншоты не использовались как доказательство.

| ID | P | Область | Кратко |
|---|---|---|---|
| F-01 | P0 | Клавиатура / меню | Ctrl+Shift+V перехватывает вставку «без форматирования» и открывает Preview; пункт меню вызывает обычный paste |
| F-02 | P0 | Оверлеи / a11y | GlobalSearch — самодельная модалка без role/focus trap/Esc/inert, z-index ниже меню/тостов |
| F-03 | P0 | Темы / контраст | accent-текст, focus ring, danger-кнопки и жёсткие hex ломают AA в светлых темах/forest-dark |
| F-04 | P1 | Дизайн-система | 1646 inline-стилей, 30 кеглей, 15 радиусов, примитивы не применяются |
| F-05 | P1 | Оверлеи | WorkspaceActions и др. вне Modal-стека, z-index 220/250/400, drawer'ы без trap |
| F-06 | P1 | Меню / a11y | Нет единой клавиатуры/ARIA у 15+ поповеров и меню |
| F-07 | P1 | TitleBar | EN-хардкоды aria/подписей, нет menuitem/стрелок у меню, неполные роли window-controls |
| F-08 | P1 | Навигация | Дубли Home/New Task, Automations, Search; div с aria-label без role, EN aria бейджа |
| F-09 | P1 | Sidebar | role=button с вложенными кнопками/checkbox; resize только мышью; EN «Task menu» |
| F-10 | P1 | TaskHeader | До 8 чипов + 6 иконок, три статус-индикатора, icon-btn без aria-label |
| F-11 | P1 | New Task | Heatmap 364 div без семантики и легенды доминирует; EN MONTHS/rgba/alt/shortcut hints |
| F-12 | P1 | Composer / Home | Клик по воркспейсу молча переключает на следующий, а не открывает выбор |
| F-13 | P1 | Chat | Пустой Chat — просто muted-текст без CTA/иллюстрации |
| F-14 | P1 | Chat | 6 блоков над композером + StatusBar под ним без приоритета внимания |
| F-15 | P1 | Composer | Меню «+» из 20+ пунктов, hover-подменю, нет aria-expanded, EN «Send»/EFFORT_LABELS |
| F-16 | P1 | Settings IA | 22 пункта в 5 группах; Account смешивает внешность/клавиши/уведомления; Back → New Task |
| F-17 | P1 | Settings search | role=listitem на кнопке, нет стрелок/выбора, только Enter на первый хит |
| F-18 | P1 | Settings/a11y | Drawer навигации и прочие drawer'ы без focus trap/inert/role=dialog |
| F-19 | P1 | RightDock | 11 секций без единого порядка/аккордеон-ARIA; process-item div onClick; resizer только pointer |
| F-20 | P1 | Terminal | role=tab на div без tabIndex/стрелок; label-кнопка внутри; resizer только pointer |
| F-21 | P1 | My Attention | Почти весь экран на EN (заголовок, поиск, бейджи, Open, toast), 0 testid |
| F-22 | P1 | i18n | 63 одинаковых EN/RU, EN-подписи Side task/Local/effort, EN ShortcutsHelp/Notification tone, хардкоды |
| F-23 | P1 | A11y | Кнопки 20–22px (<24 target): StatusBar, Changes, FileCard, queue remove, subagent window |
| F-24 | P1 | RepoWiki | Опечатка `qw-btn`, неверный title «copied» у Copy, EN aria, drawers без trap |
| F-25 | P1 | Примитивы | EmptyState/Tooltip только в BrowserPanel, Skeleton не используется, LoadingState в 9 местах |
| F-26 | P1 | StatusBar | 5 метрик 11px + кнопка 22px под композером, дублирует ContextMeter/TaskHeader |
| F-27 | P1 | Extension | Sheets/modals без role=dialog/focus trap/начального фокуса; клик-вне не закрывает шиты |
| F-28 | P2 | A11y/focus | Универсальный :focus-visible меняет border-radius пилюль/кругов на 6px |
| F-29 | P2 | Boot | Язык splash по navigator, а не по настройке; первый кадр всегда EN; чёрный splash намеренный |
| F-30 | P2 | Toasts | Error объявляется как status (не alert), info исчезает через 3 с, максимум 5 без «все» |
| F-31 | P2 | Shortcuts | Подсказки шорткатов захардкожены и врут после переназначения |
| F-32 | P2 | Command Palette | Нет combobox/aria-activedescendant, нет индикатора загрузки источников |
| F-33 | P2 | GlobalSearch | Табы/scope без tab/aria-pressed; ошибка поиска молча маскируется под пустой; ext filter 11px |
| F-34 | P2 | Settings CSS | h1 20px !important спорит с inline 22px; карточки/секции собираются inline в каждом файле |
| F-35 | P2 | E2E/покрытие | MyAttentionView и KeyboardShortcutsPanel — 0 testid; E2E зависит от текста |
| F-36 | P2 | TitleBar | В compact-меню нельзя вернуться из подменю к списку категорий |
| F-37 | P2 | Entry points | Files/Terminal/Browser открываются из 3 мест с разными подписями/подсказками/testid |
| F-38 | P2 | TaskHeader | Длинный title обрезается без title/tooltip; переименование спрятано в `⋯` |
| F-39 | P2 | Settings | Snap-drawer навигации без role=dialog/focus trap/возврата фокуса |
| F-40 | P2 | Токены | Жёсткие `#0c0d0b`, `#2a2b2e`, `rgba(137,135,122)` и др. вне токенов; ломаются в light |
| F-41 | P2 | Tooltips | Везде нативные title вместо Tooltip-примитива; нет aria-describedby/клавиатурного показа |
| F-42 | P2 | Appearance | Карточки тем — кнопки без aria-pressed/testid; палитра продублирована hex в TSX |
| F-43 | P2 | Extension | EN-заглушки в HTML до applyLanguage/lang; remove/clear кнопки 18–20px (<24) |

---

### 3.1. Findings (доказательства, последствия, исправления)

#### P0

**F-01. Ctrl+Shift+V ломает вставку «без форматирования» и открывает Preview.**
- **Где:** `hooks/useGlobalShortcuts.ts:161-166` перехватывает `tools.preview` (Ctrl+Shift+V) без проверки editable-цели и вызывает `preventDefault()`; `components/TitleBar.tsx:256-264`: пункт Edit → «Paste and Match Style» вызывает `execEdit('paste')` (то же, что обычный Paste), а не вставку без форматирования.
- **Последствие:** пользователь в любом поле ввода (композер, поиск, rename) нажимает стандартный Ctrl+Shift+V и вместо вставки текста получает открытие/закрытие Preview; пункт меню не выполняет обещанное.
- **Исправление:** в обработчике `tools.preview` пропускать событие при `isEditableTarget(e.target)` (как уже сделано для `?`), оставить глобальный Ctrl+Shift+V только вне полей; для меню Edit — **одобренный Bbotirovым (2026-12-18, B-6) аддитивный IPC** `edit:pasteAndMatchStyle`: `ipcMain.on('edit:pasteAndMatchStyle', e => e.sender.pasteAndMatchStyle())`, preload получает новый метод, старые не меняются (clipboard-fallback отклонён); обновить E2E `s26-c2-shortcuts` + новый тест вставки в композер.

**F-02. GlobalSearch рисует самодельную модалку и недоступен с клавиатуры/скринридера.**
- **Где:** `components/GlobalSearch.tsx:205-211` — `<div className="modal-backdrop"><div className="modal-card search-card">` без `role=dialog`, `aria-modal`, `aria-label/labelledby`, focus trap, inert и закрытия по Esc; backdrop z-index `220` (`styles/global.css:752-759`) ниже `.menu-popup` (`250`, `global.css:186`) и `.qv-toasts` (`350`, `tokens.css:50`), тогда как Modal — `400` (`tokens.css:49-53` + `Modal.tsx:133-155`).
- **Последствие:** Tab уходит в приложение под модалкой; скринридер не объявляет диалог; тост/меню могут перекрыть поиск; Esc не закрывает (только клик по backdrop); поведение отличается от остальных модалок.
- **Исправление:** перевести на `ModalShell` (как CommandPalette), `label={t('search.title')}`, initial focus на input; добавить Esc/backdrop через примитив; убрать самодельный `modal-backdrop`; проверить, что `global-search` и все testid сохраняются.

**F-03. Контраст accent-текста, focus ring и danger-кнопок не проходит AA в нескольких темах.**
- **Где:** `styles/tokens.css:60, 83-91, 305, 370-372, 392, 432-434, 454, 494-496, 516, 556-562, 578`; жёсткие `#14140f` в `global.css:5557` (`.record-btn-keep`) и `global.css:5722` (`.rw-btn-accent`); `global.css:3223` (`.qv-btn-danger` использует `--on-accent` на `--danger`); `global.css` 55 объявлений `color: var(--accent)` (например 367, 461, 5629, 5669, 5810, 5819); `TaskHeader.tsx:228-235` (`color: var(--accent)` на `--accent-dim`).
- **Расчёт по WCAG (real hex):** bee-light `--accent` #d4aa2a на #f3f4ea = **1.98:1**, `--accent-strong` #b68e17 = **2.76:1**, focus ring в light = `--accent-strong` = **2.76:1** (<3:1); parchment-light accent #c96442 на #f1f0ed = **3.42:1**; forest-dark accent-strong #428955 на #191b1a = **4.07:1**; `--on-accent` #171407 на `--danger` #c9363e = **3.58:1** во всех light; accent на accent-dim в light = 1.87 / 4.17 / 3.11; `danger` #ff4d4f на `danger-dim` #4a1a1b = 4.42:1 (dark).
- **Последствие:** в светлых темах активные ссылки/иконки/подсветки и текст destructive-кнопок читаются с трудом; focus-кольцо bee-light почти не видно; forest-light/mint-light ломают жёсткие кнопки Wiki/Record.
- **Исправление:** аддитивные токены §4.4.4 (`--accent-text`, `--focus-ring-color: var(--accent-text)`, `--on-danger`, `--danger-hover`, `--danger-text` для текста на `--danger-dim`, `--border-control` ≥3.17:1 для границ контролов — WCAG 1.4.11); заменить `color: var(--accent)` на `var(--accent-text)` в тексте/иконках/фокусе (fill accent остаётся для кнопок/точек); `.qv-btn-danger` → `--on-danger`; `.rw-btn-accent/.record-btn-keep` → `--on-accent`; убрать fixed #14140f; расширить `s25ColorTokens.test.ts` (или новый `s28ColorContrast.test.ts`) проверкой выполнимой матрицы реальных пар во всех 8 темах (§4.9): AA ≥4.5 текст, ≥3:1 UI/focus/`--border-control`; `text-faint` — только на `bg-app/bg-panel`.

#### P1

**F-04. Дизайн-система размыта: 1646 inline-стилей, 30 кеглей и 15 радиусов, примитивы почти не используются.**
- **Где:** `ui/desktop/src/renderer/**`: 1646 `style={{}}` в TSX; 573 inline `fontSize` (18 значений), 299 CSS `font-size` (30 значений, включая 9.5/10.5/10.8/11.2/11.5/11.8/12.2/12.5/13.5px); 182 inline `borderRadius` (15 значений: 1,2,3,4,5,6,7,8,9,10,11,12,16,999,9999); `EmptyState` импортируется только в `BrowserPanel.tsx`, `Tooltip` — только там же, `Skeleton` — только из `LoadingState`, `LoadingState` — в 9 файлах; `global.css` — 5861 строка с 9 `!important`.
- **Последствие:** экраны визуально «плывут» (разные отступы/кегли/радиусы в соседних панелях), новые фичи копируют случайные значения, полировка превращается в бесконечные точечные фиксы.
- **Исправление:** W1–W2: шкалы §4.5 и примитивы §4.6; правило **touch-and-tokenize** — в каждом затронутом компоненте inline-шрифты/радиусы/цвета убираются в токены/классы (§6); скрипт-гейт «нет новых hex/дробных px/inline fontSize» относительно baseline W0 вместо обещания полной миграции; вынос токенов и постепенная замена в W3–W23.

**F-05. Оверлеи живут в разных стеках: WorkspaceActions и др. вне Modal-примитива; z-index 220/250/400.**
- **Где:** `components/WorkspaceActions.tsx:176-184` — собственный `modal-backdrop` + `role=dialog` без `aria-modal`, focus trap, inert, возврата фокуса; Esc-обработчик висит на нефокусируемом backdrop (`180`), поэтому работает только пока фокус внутри; `media/AttachmentLightbox.tsx:262` — отдельный `createPortal`; `RadialQuickMenu.tsx:197` — свой portal; `modal-backdrop` z-index 220 (`global.css:759`) vs `menu-popup` 250 (`global.css:186`) vs `.qv-modal-scrim` 400 (`tokens.css:51-53`).
- **Последствие:** фокус может уйти под оверлей; меню/тосты рисуются поверх «модалки»; поведение Esc/клика/возврата фокуса различается.
- **Исправление:** перевести WorkspaceActions editor, GlobalSearch, AttachmentLightbox (проверить) на `Modal/ModalShell`; для drawer'ов — `Sheet`; единая шкала z-index по таблице §4.4.5 (`--z-popover 250`, `--z-drawer 300`, toast 350, modal 400, confirm 450, radial 500; `--z-dropdown 200` — документированный legacy-алиас того же уровня; маппинг 220/230/250/260/460 — там же); удалить старый `.modal-backdrop` после миграции.

**F-06. Меню и поповеры не имеют единого клавиатурного и ARIA-паттерна.**
- **Где:** `LeftRail.tsx:130-174` (popup без role/aria-expanded/Esc); `HelpButton.tsx:25-92` (то же); `TaskContextMenu.tsx:73-137` (`role=menu`, но кнопки без `role=menuitem`, нет начального фокуса/стрелок/Home/End; только Esc/клик-вне); `TitleBar.tsx:166-183` (role=menu, кнопки без menuitem/стрелок); `NotificationCenter.tsx:73-110` (role=dialog, без focus trap/начального фокуса); `Composer.tsx:1394-1780` и `2169` (popup-меню без role=menu у основного, подменю открываются onMouseEnter, фокус не перемещается); `Composer.tsx:1031/1059/1107` (permission/model/effort кнопки без aria-haspopup/aria-expanded). Единственный корректный пример — `TaskHeader.tsx:36-73` (HeaderOverflowMenu: focus/↑↓/Esc).
- **Последствие:** пользователь с клавиатуры не может пройти по пунктам меню, не понимает, открыто ли меню, фокус теряется; скринридер не знает, что это меню.
- **Исправление:** W2–W3 примитив `useMenuKeyboard`/`Menu` (§4.6); прогнать все перечисленные меню; сохранить testids; обновить E2E s24 j-p1-a11y/s26-c2.

**F-07. TitleBar: английские хардкоды и неполная семантика меню/window-controls.**
- **Где:** `TitleBar.tsx:219` «Export conversation (Markdown)»; `TitleBar.tsx:133` `aria-label="Application menu"`; `385,393,401` `aria-label="Minimize"/"Restore"/"Maximize"/"Close"` (EN, не через i18n); `TitleBar.tsx:166-183` role=menu без menuitem/стрелок; у window-controls нет `role=group/aria-label`.
- **Последствие:** русский UI содержит английские подписи для скринридера/меню; клавиатурная навигация по меню неясна; screen-reader не понимает группу кнопок окна.
- **Исправление:** ключи `s28.a11y.*`/`s28.menu.exportSession` (см. §4.8); roving-фокус и `role=menuitem`; `role=group` + `aria-label` для window-controls; testids `titlebar-compact-*` сохранить. Compact-меню «Назад» — отдельный F-36.

**F-08. Навигация дублируется и смешивает «раздел» и «действие».**
- **Где:** `LeftRail.tsx:42-47, 77-95` (Home/New Task, Automations) и `Sidebar.tsx:177-227` (New Task, Automations, Search) ведут в те же `new-task`/`automations`; `LeftRail.tsx:48` `div aria-label="Primary rail"` без `role=navigation`; `75` `aria-label={badge.count + ' waiting'}` — EN; `111-112` `Profile & Settings`/`Settings` — EN.
- **Последствие:** два конкурирующих навигационных блока; неясно, чем Home отличается от New Task; скринридер не видит landmark у rail; RU-пользователь слышит английский aria.
- **Исправление:** развести роли (Home = раздел, кнопка «Новая задача» = действие с Ctrl+N; Automations — один раздел + быстрый переход), `<nav aria-label={t('...')}>`, i18n aria; синхронизировать active-state; оставить все testid.

**F-09. Sidebar: вложенные интерактивные элементы внутри role=button, resize только мышью, EN aria.**
- **Где:** `Sidebar.tsx:606-685` — `div role="button" tabIndex=0` (строка задачи), внутри `input type=checkbox` (`633-644` в bulk), кнопка `task-row-more` (`752-764`) и рендер-инпут rename; `Sidebar.tsx:783-792` resize — `div onMouseDown` без role/tabIndex/клавиатуры; `Sidebar.tsx:761` `aria-label="Task menu"`.
- **Последствие:** вложенные контролы внутри role=button ломают семантику и клавиатурный порядок (Enter на чекбоксе/меню может открыть задачу); ширину сайдбара нельзя изменить с клавиатуры; aria на EN.
- **Исправление (R-01):** строка — контейнер `role=listitem`; кнопка-заголовок с тем же testid `sidebar-task-<id>` и **явным `role="button"`** (неявная ARIA-роль нативной кнопки не удовлетворяет CSS-селектору `[role="button"]`), на неё же переносятся `data-active` и весь видимый текст строки (title, «(copy)»); `⋯` и checkbox — соседние контролы; resize — `role=separator tabIndex=0 aria-valuenow/min/max` + ←/→; `Task menu` → `s28.sidebar.taskMenu`. E2E s24 (2332, 2494, 2502, 3070, 3108, 3115, 3118, 3143, 4174) проверяют `[data-testid^="sidebar-task-"][role="button"]`, `[data-active="true"]`, `hasText: '(copy)'`.

**F-10. TaskHeader перегружен чипами/иконками, статус дублируется в трёх местах.**
- **Где:** `TaskHeader.tsx:169-275` (side, worktree, agent, GoalChip, SessionBudgetChip, FileAccessChip, plan chip, status chip — до 8), `300-360` (WorkspaceActions + Share/Fork/Preview/Dock/Layout), `31` compact<1500; `TitleBarStatusPill.tsx:33-125` и `StatusBar.tsx:83-136` — ещё два статус-блока; у `task-fork-btn` (322), toggleDock (345), toggleLayout (356) только `title` без `aria-label`.
- **Последствие:** в 1445px шапка визуально шумная, важные сообщения (running/approval) конкурируют с декоративными чипами; скринридер не получает имя части icon-кнопок; пользователь видит три разных «статуса».
- **Исправление:** сгруппировать контекст/статус (см. §4.3), нейтрализовать вторичные чипы, оставить один accent; добавить aria-label всем icon-btn; визуально разделить глобальный статус (TitleBar), статус задачи (TaskHeader), диагностику (StatusBar); overflow-паттерн сохранить.

**F-11. New Task: heatmap и hero перетягивают внимание, heatmap недоступен, EN-хардкоды.**
- **Где:** `NewTaskView.tsx:19` `MONTHS` (Jan…Dec) — всегда EN; `118` жёсткий `rgba(115,205,148,0.48)`; `188` `alt="Qoduck"`; `201-251` heatmap 52×7 из 364 `div` без ролей/подписей/легенды; `231`; `268,288,303` хардкод «Ctrl Alt E / Ctrl T / Ctrl Shift J»; `336` «Cannot open plugin UI»; композер — в самом низу после heatmap и tools.
- **Последствие:** главный экран выглядит как дашборд, а не как приглашение начать задачу; 364 ячейки бесполезны для скринридера и не объясняют цвета; подсказки шорткатов врут после переназначения; RU-пользователь видит английские месяцы/alt.
- **Исправление:** §4.3 New Task (композер выше; **heatmap видимая по умолчанию, но тихая** (B-2в) — ячейки 10px/gap 3, `--ok` через color-mix 15/35/60/85%, без карточки-обёртки, сводка 12px muted; доступная `role=img`+aria-label/легенда/тултипы; сворачивается с запоминанием в `localStorage`, не settings; токены; i18n месяцев/alt; hints из `settings.shortcuts`; `Cannot open…` → ключ).

**F-12. Клик по имени воркспейса в композере молча переключает на следующий воркспейс.**
- **Где:** `Composer.tsx:1214-1228`: при наличии workspaces клик вычисляет `next = workspaces[(idx+1) % (workspaces.length+1)]` и вызывает `setActiveWorkspaceId(next)`; если workspaces.length===0 — открывает `newWorkspace`.
- **Последствие:** пользователь ожидает меню выбора/подтверждения, а получает случайное переключение контекста задачи; можно отправить задачу не в тот проект.
- **Исправление:** открывать Menu/Popover со списком воркспейсов (+ «Добавить воркспейс…» + **«Без воркспейса / No workspace»** — пункт с `aria-checked`, когда `activeWorkspaceId===null`, R-07); текущий помечен `aria-checked`; testids кнопки (`composer-workspace-picker`) и меню — новые (R-07); setActiveWorkspaceId сохраняется; секции «+» — плоские группы (E2E кликают `composer-plus-*` сразу после `composer-plus-btn`).

**F-13. Пустой Chat — тупик без действия.**
- **Где:** `ChatView.tsx:166-173`: при `!task` и `hydrated` выводится `<span>{t('nav.noTasks')}</span>` в центре; нет кнопки «Новая задача», нет объяснения, почему пусто.
- **Последствие:** если пользователь открыл Chat без задач (например, из истории/после удаления), непонятно, как продолжить; экран выглядит сломанным.
- **Исправление:** `EmptyState` с `s28.chat.emptyTitle/emptyHint` + кнопка `s28.chat.emptyCta` → `navigate('new-task')` + `Ctrl+L`; сохранить `chat-drop-zone`/`chat-boot-loading`.

**F-14. В чате 6 блоков над композером + StatusBar под ними без приоритета внимания.**
- **Где:** `ChatView.tsx:238-269`: в одном столбце подряд `TodoPlanPanel`, `ChangesPanel`, `PlanCard`, `ApprovalBanner`, `BackgroundTasksPill`, `SkillSuggestionCard`, `Composer`, `StatusBar`. Каждый может быть раскрыт одновременно.
- **Последствие:** при активной задаче композер и критичный approval сдвигаются вниз/теряются; пользователь не понимает, что требует действия сейчас, а что — информация.
- **Исправление:** Attention slot §4.3 + §4.7 — **только 6 компонентов ChatView** (TodoPlanPanel, ChangesPanel, PlanCard, ApprovalBanner, BackgroundTasksPill, SkillSuggestionCard): один раскрытый тяжёлый баннер; Approval — первым; todo/changes — компактные полосы; AskUser остаётся модалкой (визуально согласовать со слотом), ComputerUseBannerSurface (отдельное окно) и RecordControlsBar (App-уровень) — вне слота (R-03); StatusBar — сворачиваемая диагностика (копия в popover, оригинал остаётся в DOM, R-08); все testids/действия сохранить; проверить E2E plan-mode/approval.

**F-15. Композер перегружен: 20+ пунктов «+», hover-подменю, нет aria-expanded, EN-хардкоды.**
- **Где:** `Composer.tsx:132-2192` (2192 строки); `1394-1780+` — меню «+»: add file/folder, AppShot, PPT, side task, goal, plan, compact, history, plugin, skill, snippets, sites + вложенные popup-меню (`1616,1654,1726,1840,1998,2041,2169`), подменю открываются `onMouseEnter`; `969/1031/1059/1107` — кнопки без `aria-haspopup/aria-expanded`; `1163` `aria-label ... : 'Send'` (EN); `1120/2183` `EFFORT_LABELS` (`shared/models.ts:82-88` — EN Off/Low/Medium/High/Max).
- **Последствие:** чтобы найти «Goal» или «Skill», нужно сканировать длинное меню и вложенные подменю; с клавиатуры подменю не открываются (hover-only), скринридер не знает о раскрытии; RU-пользователь слышит/видит EN.
- **Исправление:** W9–W10: сгруппировать «+» в 3 секции с заголовками/подсказками, подменю по клику/ArrowRight, roving-фокус; добавить aria-haspopup/expanded; перевести Send/effort через ключи; сохранить все testid `composer-plus-*`, `composer-*`; тесты s24 slash-menu/b4-skill-submenu/m-p1-ui.


**F-16. Настройки: 22 пункта в 5 группах, семантика групп смешана; «Back to app» всегда ведёт на New Task.**
- **Где:** `SettingsLayout.tsx:46-94`: group `account` содержит Profile, General, My Attention, Keyboard shortcuts, Appearance, Desktop pet; `management` — Task runtime, Models, Memory, Computer use, Built-in browser, Permissions, Network, Usage; `150-160` и `266-275` (два обработчика: `SettingsLayout.tsx:155` и `:270`) Back to app всегда вызывает `navigate('new-task')`.
- **Последствие:** сложно найти настройку (внешность и клавиатура — не «аккаунт»); из чата пользователь попадает в настройки, жмёт «Back to app» и теряет задачу (возвращается на Home).
- **Исправление:** перегруппировка §4.2 (маршруты/testid не менять) — **переиспользовать существующие `settings.groups.{account,management,extensions,coding,other}`**, сменив только значения (R-14, новых group-ключей 0); **Back to app → последний активный экран/задачу** (не всегда New Task и не история навигации; fallback `new-task`; решение Bbotirova, вопрос 7; осознанное исключение — §5.7); ревизовать E2E-хелперы `backToApp()` в том же коммите (16 вызовов: s18/s21/s22/s24 и др.), при необходимости дополнив явным переходом на New Task; добавить aria-current="page" активному пункту; проверить s24 j-p1-settings.

**F-17. Поиск настроек: кнопка-результат объявлена role=listitem, нет навигации стрелками.**
- **Где:** `SettingsLayout.tsx:195-217`: `<div role="list">`, внутри `<button role="listitem" data-testid="settings-search-hit">` — role=listitem переопределяет роль кнопки; `onKeyDown` только Esc/Enter (`147-160`) — Enter открывает только `search.hits[0]`, стрелки не двигают выбор.
- **Последствие:** скринридер объявляет результаты не кнопками, а элементами списка; выбрать второй-третий результат с клавиатуры нельзя.
- **Исправление:** `role=listbox` + `role=option` на кнопках с `aria-selected` (или список кнопок без listitem-role) + ↑↓/Enter/Esc, `aria-activedescendant`/фокус на активном; testid `settings-search-hit` сохранить.

**F-18. Drawer'ы (правая панель, настройки, wiki, sidebar) не удерживают фокус и не имеют роли диалога.**
- **Где:** `RightDock.tsx:205-211` ставит фокус на close, но не делает focus trap/inert; `SettingsLayout.tsx:284-299` `settings-nav-drawer` — aside без role, focus не переносится; `RepoWikiView.tsx:979-990, 1076-1087` — drawer'ы без role/focus trap; `Sidebar.tsx:163-175` имеет role=dialog/aria-modal, но не удерживает фокус и не делает фон inert.
- **Последствие:** Tab уходит в контент под drawer'ом; Escape/backdrop есть не везде; поведение модальных слоёв непредсказуемо.
- **Исправление:** единый `Sheet`/focus-trap (W3), role=dialog/aria-modal, inert фона, возврат фокуса; сохранить testids `right-dock-drawer-*`, `settings-nav-drawer`, `wiki-tree-drawer`/`wiki-toc-drawer`.

**F-19. RightDock: 11 секций без единой иерархии, некликабельные с клавиатуры строки, mouse-only resizer.**
- **Где:** `RightDock.tsx:490-991` — секции Recap, Goal, Processes, Subagents, Side tasks, Todo, Skills/MCP, Artifacts, Web reading, Sources, Quick notes идут одним потоком; `537-599` `process-item` — `div onClick` без role/tabIndex/Enter/Space (внутри кнопка Stop — вложенный клик); `506-513` resizer `role=separator` без tabIndex/aria-valuenow/клавиатуры; заголовки-аккордеоны Processes/Subagents/Todo (`521-527, 629-637, 893-898`) без aria-expanded (только у Side tasks `745` есть).
- **Последствие:** длинная лента шумна, процессы/субагенты не открываются с клавиатуры, ширину дока нельзя изменить без мыши, скринридер не знает о свёрнутости секций.
- **Исправление:** §4.3/§4.6: sticky header + counts, порядок Attention/Context, аккордеоны с aria-expanded/controls, process-item как button/role=button + keyboard, resizer keyboard; сохранить testids и visibility-настройки `taskRuntime.feed`.

**F-20. Terminal: роль tab на div без tabIndex/стрелок, resizer только мышью, popover истории без навигации.**
- **Где:** `TerminalPanel.tsx:352` `terminal-resizer` div onPointerDown; `354-366` role=tablist, `terminal-tab` — `div role=tab` без tabIndex/keydown/стрелок, внутри кнопка-label и кнопка-close; `409-418` history popover без role/menu/клавиатуры.
- **Последствие:** вкладки терминала недоступны с клавиатуры (фокус только на внутренних кнопках), стрелки не переключают вкладки; resizer недоступен; история не читается как меню.
- **Исправление:** вкладки — кнопки с role=tab/aria-selected/tabIndex и стрелками (label и close — две отдельные кнопки внутри tablist-строки), resizer — separator keyboard, history — menu/dialog primitive; тесты s16-3-3/s26-g6-e5-e4.

**F-21. My Attention почти целиком английский, без собственных testid.**
- **Где:** `SecondaryViews.tsx:53` placeholder «Filter attention items...»; `61,69,77` aria-label Search/Filter/Refresh; `82` toast «Attention queue refreshed»; `90-93` «N task(s) waiting for your attention»; `124` alt «Calm duck»; `143,147,150` «Approval:»/«Unread»/raw status; `166` кнопка «Open»; в файле `0 data-testid`.
- **Последствие:** экран полностью ломает RU-локализацию; «1 task(s)» выглядит непрофессионально; E2E не может надёжно адресовать контролы.
- **Исправление:** все строки — в `s28.attention.*`/существующие ключи, правильные плюралы; кнопки Search/Filter/Refresh с aria-label из i18n; Open → `views.attention.open`; добавить testids (`attention-view`, `attention-tab-now/history`, `attention-item`, `attention-open`) — новые, существующие не трогать.

**F-22. Системные дыры RU/EN: 63 одинаковых значения, EN-подписи в RU, хардкоды.**
- **Где:** `i18n/*`: 63 EN/RU-совпадения, из них непереведённые: `composer.localExecution` («Local»), `composer.effortMedium/High`, `settings.pages.computerUse`, `settings.pages.worktrees`, `s22a.sideTasks.*` (6 ключей), `s22a.appshot.addMenu`, `s22d.skillEvolution.settingLabel`; `TaskContextMenu.tsx:198` «Checkpoints» (хардкод) → `s28.menu.checkpoints`; `ShortcutsHelpModal.tsx:144` `item.label` (всегда EN из `DEFAULT_SHORTCUTS`); `NotificationCenter.tsx:99` `item.tone` (raw info/success/error); `VoiceAndAttentionPanels.tsx:180-283` хардкоды «Include Ctrl…», «Conflict:…», «No matching keyboard shortcuts», «Press shortcut keys…», «Edit», «Reset», «Reset all»; `App.tsx:1589` «Exported session to…»; `NewTaskView`/`TitleBar`/`LeftRail`/`HelpButton`/`Sidebar`/`ContextMeter`/`AutomationsView`/`RightDock`/`PluginsPanel`/`NetworkAndExtensionsPanels` — см. список §4.8; 16 literal `aria-label`, 8 literal `title`, 9 literal `placeholder`.
- **Последствие:** пользователь в RU-режиме видит смесь языков; скринридер читает английские подписи; статусы тостов показываются как «info»/«error».
- **Исправление:** таблицы переименований/новых ключей §4.8; заменить хардкоды; добавить тест `s28I18n.test.ts` (все `aria-label/title/placeholder/toast` через t; ключи есть в EN и RU; нет одинаковых значений, кроме whitelist брендов/меню).

**F-23. Слишком маленькие цели (20–22px) в плотных списках и на панелях.**
- **Где:** `styles/global.css:1537` (`.changes-file-actions button` 22×22), `1821` (`.file-card--chip .file-card-btn` 20×20), `3800` (`.composer-queue-item button` 20×20), `StatusBar.tsx:132` (debug-export height 22), `RightDock.tsx:692-696` (кнопка open-window 20×20), `sidepanel.css` (`.scope-remove` 18×18 — F-43); `global.css:1617` message-action 24×24 (на границе).
- **Последствие:** промахнуться мышью/пальцем легко; WCAG 2.2 AA 2.5.8 требует ≥24×24 CSS px (или достаточный интервал); на 1180/960 становится хуже.
- **Исправление:** все интерактивные цели ≥24×24 (цель 28), hit-area через padding/псевдоэлемент, если визуально нужна меньшая иконка; §4.9; проверить в W25–W27.

**F-24. RepoWiki: опечатка класса, неверный tooltip Copy, EN aria, drawers без focus trap.**
- **Где:** `RepoWikiView.tsx:1192` `className="qw-btn rw-icon-btn"` (нет класса `qw-btn` — pin-кнопка карточки теряет стили); `1011` `title={t('s22d.wiki.copied')}` (подсказка «Скопировано» до копирования) и `aria-label="Copy page"` (EN); `979-990, 1076-1087` drawers без role/focus trap.
- **Последствие:** кнопка pin выглядит сломанной/некликабельной; скринридер слышит неверную подсказку; drawer'ы не удерживают фокус.
- **Исправление:** `qv-btn`, `title={t('s22d.wiki.copyPage')}` + aria-label из i18n (новый `s28.wiki.copyPage`), drawers → Sheet; тест s22d M2.

**F-25. Примитивы состояний созданы, но не внедрены: у экранов нет единого empty/loading/error.**
- **Где:** `EmptyState` — импорт только в `BrowserPanel.tsx`; `Tooltip` — только в `BrowserPanel.tsx`; `Skeleton` — только через `LoadingState` (9 потребителей); в `ChatView.tsx:166-173`, `SecondaryViews.tsx:88-130`, `RepoWikiView.tsx:717,993,1133,1240`, `ArchivedSettingsPanel.tsx`, `UsageSettingsPanel.tsx`, `NetworkAndExtensionsPanels.tsx` и др. — собственные разметки; `GlobalSearch.tsx:145-150` при ошибке молча ставит EMPTY.
- **Последствие:** одинаковые ситуации выглядят по-разному (то спиннер, то текст, то пустота), нет кнопки Retry, ошибки невидимы.
- **Исправление:** §4.6/§4.7: единые `EmptyState/LoadingState/ErrorState`; мигрировать все экраны и панели в W7–W23; Skeleton использовать для списков/таблиц; Tooltip — для всех icon-btn/truncated.

**F-26. StatusBar: 11px, 5 метрик и кнопка 22px конкурируют с композером.**
- **Где:** `StatusBar.tsx:83-136`: `fontSize: 11`, пять показателей (model, TTFB, tokens, context, tool latency) + debug export 22px; дублирует ContextMeter и контекст/модель в TaskHeader/Composer.
- **Последствие:** мелкий нечитаемый текст под композером, визуальный шум, на 1180px строка переносится и отъедает высоту чата; кнопка экспорта ниже target-size.
- **Исправление:** свернуть в одну строку 26px с 12px, оставить модель + context%, остальные метрики в popover «Диагностика» (R-08 «скрыть ≠ размонтировать»: оригинальные элементы остаются в DOM внутри `status-bar`, popover — копия-представление; состояние сворачивания — в `localStorage`, не settings); кнопка 24px; на <900 скрывать вторичные метрики через «Показать детали».

**F-27. Extension sidepanel: sheets и модалки без focus management/ARIA.**
- **Где:** `extension/sidepanel.js:1478-1497` `openSheet/closeSheets` только class/aria-hidden, без role=dialog, focus trap, начального/возвращаемого фокуса; `sidepanel.html:187-300` `<section class="sheet">` без role/aria-modal; `sidepanel.js:1499-1557` `showConfirm/showPermission` рисуют HTML в `#modal`, но не переводят и не удерживают фокус, нет aria-labelledby/describedby; backdrop-клика нет (шиты закрываются только крестиком/Esc, Esc не работает при открытой модалке — `2097-2100`).
- **Последствие:** пользователь с клавиатуры после открытия настроек/истории может продолжать Tab'аться по панели под шитом; скринридер не объявляет шит/модалку; фокус остаётся на невидимой кнопке.
- **Исправление:** §4.11 п.1–2: Sheet/Modal focus trap, aria-modal/labelledby, начальный фокус (Deny/Cancel для permission/confirm), возврат фокуса, backdrop close; сохранить все id/testid/`?e2e=1`.


#### P2

**F-28. Универсальный :focus-visible меняет border-radius элемента на 6px.**
- **Где:** `styles/global.css:3171-3175`: `:where(button, [role=button], ...):focus-visible { outline:none; box-shadow: var(--focus-ring); border-radius: var(--radius-sm); }`.
- **Последствие:** при фокусе с клавиатуры пилюли/круглые кнопки (toggle 9999px, send 9px, avatar) «дёргаются» в прямоугольник 6px; визуальная нестабильность.
- **Исправление:** убрать `border-radius` из универсального правила; ring через outline/box-shadow на месте; проверить focus на .qv-toggle/.qv-btn/.titlebar-icon-btn.

**F-29. Boot splash выбирает язык по navigator, а не по настройке; первый кадр EN; всегда чёрный.**
- **Где:** `index.html:145` `Loading…`; `App.tsx:1425-1430, 1448-1451` `isRuLocale = /^ru/.test(navigator.language)` переписывает статус/медленный хинт; чёрный фон — `index.html:12` и E2E `e2e-s21.mjs:1758-1764` (намеренно).
- **Последствие:** пользователь с русской ОС и английским UI (или наоборот) видит не тот язык на сплэше; первый кадр всегда EN; при этом чёрный splash — осознанный Qoder-паттерн и его менять нельзя без обновления теста.
- **Исправление:** сохранить чёрный splash; текст брать из `localStorage`/настроек (ранний ключ языка) с fallback navigator; вынести обе строки в i18n (`s28.boot.*`) и использовать их после `initSettings`.

**F-30. Тосты: ошибки объявляются как status, 3 секунды слишком мало, 5 карточек перекрывают экран.**
- **Где:** `store/appStore.ts:276-282` `durationMs = tone==='error' ? 6000 : ... 3000`, `slice(-5)`; `ui/Toasts.tsx:69-72` общий контейнер `role=status aria-live=polite` для всех тонов; `Toasts.tsx:31-53` пауза только по hover/focus, нет кнопки «показать все» (история — в NotificationCenter).
- **Последствие:** скринридер может не объявить ошибку как alert; короткие подтверждения исчезают до прочтения; при серии ошибок 5 тостов закрывают нижний правый угол/док.
- **Исправление:** error → отдельный `role=alert`/aria-live assertive (или один live-region с тоном), info/success 4000мс, error с action/деталями — до закрытия, error без действия — 8000мс, action 6000мс; пауза на hover/focus (R-22); max 3 видимых + «Ещё N» → NotificationCenter; тест `s24 detail-polish`.

**F-31. Подсказки шорткатов захардкожены и не учитывают переназначение.**
- **Где:** `NewTaskView.tsx:268,288,303` «Ctrl Alt E / Ctrl T / Ctrl Shift J»; `WorkspaceToolsButtons.tsx:101-115` title `t('tools.files') + ' (Ctrl+Alt+E)'` и т.д.; `LeftRail.tsx:52` «Ctrl+N»; `TitleBar.tsx:203-224` «Ctrl+N»/«Ctrl+,»/«Ctrl+W»; `CommandPalette.tsx:193-220` shortcut строки; `ShortcutsHelpModal` и `KeyboardShortcutsPanel` берут overrides, но тултипы/меню — нет.
- **Последствие:** пользователь переназначил сочетание, а UI показывает старое — действие «не работает» по подсказке.
- **Исправление:** единый helper `useShortcutLabel(id, fallback)`/`formatCombo(overrides[id] ?? default)`; подставлять в title/подсказки/меню; тест `s28-shortcuts`.

**F-32. CommandPalette: ARIA listbox не связан с input, нет индикатора загрузки источников.**
- **Где:** `CommandPalette.tsx:385-430`: input без `role=combobox/aria-controls/aria-activedescendant`; список `role=listbox` с кнопками `role=option` (фокус остаётся в input — это допустимо только при полном combobox-паттерне); `sources` грузятся асинхронно (`90-145`) — нет loading-строки.
- **Последствие:** скринридер не объявляет активный пункт при ↓; при холодном старте пользователь видит неполный список без объяснения.
- **Исправление:** `role=combobox aria-expanded aria-controls aria-activedescendant`, id у option, group labels; строка «Загрузка источников…» пока `loadingSources`; ошибки — footer hint; тест s24 s26-c1-palette.

**F-33. GlobalSearch: табы/scope без ARIA, ошибка поиска молча становится пустым результатом, фильтр 11px.**
- **Где:** `GlobalSearch.tsx:145-150` `.catch(() => !cancelled && setResult(EMPTY))` — ошибка не отличается от «ничего не найдено»; `234-248` scope-кнопки без `aria-pressed`; `251-260` табы — кнопки без `role=tab/aria-selected`/tablist; `264-274` ext-filter `style={{height:24,width:88,fontSize:11}}`.
- **Последствие:** скринридер не знает активную вкладку/область; сбой поиска выглядит как «нет результатов»; мелкое поле трудно читать/попадать.
- **Исправление:** role=tablist/tab/aria-selected + aria-pressed; отдельное error-состояние с Retry (`s28.common.errorAction`), не `EMPTY`; ext filter 28px/12px в toolbar; тест s16-4 search-actions.

**F-34. Settings: h1 20px !important спорит с inline 22px, секции собираются inline в каждом файле.**
- **Где:** `styles/global.css:847-849` `.settings-page-root h1 { font-size: 20px !important; }` vs `SettingsPages.tsx:149, 344, ...` `fontSize: 22`; `SettingsPages.tsx` 22 hex-цвета, `SettingsPrimitives.tsx` inline-стили cardStyle/rowStyle; часть страниц (Profile, Models) имеет собственные заголовки/отступы.
- **Последствие:** заголовки настроек разного размера/отступа, страницы визуально отличаются, !important мешает адаптиву; новые секции копируют inline.
- **Исправление:** единый `SettingsPageHeader` (h1 22px/600 + subtitle 13 muted), убрать !important; `SettingsSection`/`SettingRow` из примитивов; тесты s24 j-p1-settings/deadSettings.

**F-35. MyAttentionView и KeyboardShortcutsPanel не имеют testid — E2E хрупок и покрытие неполное.**
- **Где:** `views/SecondaryViews.tsx:21-176` — 0 data-testid; `settings/VoiceAndAttentionPanels.tsx:1-334` — 0 data-testid (в т.ч. кнопки Edit/Reset/Reset all/поиск, запись комбинации); E2E-сценарии вынуждены искать по тексту/роли (s16-2 attention, s24 j-p1-a11y).
- **Последствие:** невозможно надёжно проверить новые состояния/фокус; редизайн легко ломает тесты, зависящие от EN-текста.
- **Исправление:** добавить новые testid (не переименовывать существующие): `attention-view/tabs/item/open/search/refresh`, `shortcuts-panel/search`, `shortcut-row-<id>`, `shortcut-record-<id>`, `shortcut-reset-<id>`; обновить/добавить E2E в W27.

**F-36. Compact-меню TitleBar не позволяет вернуться к категориям.**
- **Где:** `TitleBar.tsx:166-183`: при `openMenu==='compact'` показываются кнопки file/edit/view/help, клик делает `setOpenMenu(key)`; в подменю (`185-375`) нет пункта «Назад», только закрытие/клик-вне/Esc.
- **Последствие:** на узком окне (<760) пользователь открыл Help, не нашёл нужное, хочет перейти в View — нужно закрыть меню и открыть заново; лишние движения.
- **Исправление:** в подменю compact добавить первую строку «← Меню» / «Back» с testid `titlebar-compact-back` и восстановлением фокуса на `titlebar-compact-menu`.

**F-37. Files/Terminal/Browser доступны из трёх мест с разной подачей и текстами.**
- **Где:** `WorkspaceToolsButtons.tsx:95-145` (иконки + tooltip + popover-карточки), `NewTaskView.tsx:255-315` (4 карточки-плитки), `Composer.tsx:1394-1440` (пункты «+» Add file/Add folder), плюс шорткаты; подписи/подсказки/hints различаются (напр. «Open files» vs «Add file»), а хардкод-хинты не синхронизированы (F-31).
- **Последствие:** пользователь не уверен, чем «Files» в шапке отличается от «Add file» в композере; визуальный шум на Home.
- **Исправление:** единая терминология/иконки: «Файлы / Files» (панель), «Добавить файл / Add file» (вложение), «Терминал / Terminal», «Браузер / Browser»; NewTask cards — компактные вторичные ссылки под композером; сохранить все действия/testid.

**F-38. TaskHeader: длинный заголовок обрезается без tooltip, переименование спрятано в `⋯`.**
- **Где:** `TaskHeader.tsx:148-169` `<span style={{overflow:hidden,textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{task.title}</span>` без `title`/tooltip/кнопки редактирования; rename — только через TaskContextMenu (`372-377` setRenaming).
- **Последствие:** название задачи не прочитать целиком, если оно длинное; неочевидно, что его можно переименовать через меню/двойной клик.
- **Исправление:** `title={task.title}`/Tooltip, double-click → inline rename (не ломая меню), иконка/подсказка «Переименовать» в `⋯`; тест s16-2/s24.

**F-39. Settings snap-drawer навигации без role=dialog/focus trap.**
- **Где:** `SettingsLayout.tsx:284-299`: `<aside className="settings-nav-drawer" data-testid="settings-nav-drawer">` внутри backdrop; нет role=dialog/aria-modal, фокус не переводится и не удерживается; только Escape закрывает (`104-112`).
- **Последствие:** на <780px Tab уходит в контент настроек под drawer'ом; скринридер не понимает, что открыта навигация.
- **Исправление:** тот же `Sheet` (role=dialog, aria-modal, focus trap, возврат фокуса на `settings-mobile-nav-toggle`); testid сохранить.

**F-40. Жёсткие hex/rgba вне токенов (тёмные фоны картинок, шахматка, статусы).**
- **Где:** `global.css:1318,1327` (шахматка #2a2b2e/#222326, фон #141517), `1629,1637` (#0c0d0b для image-tile/generated-image), `3618-3634` (#3fb950/#f85149), `3718`, `3786`, `5557/5722`; `NewTaskView.tsx:118` rgba; `ImageAnnotator.tsx`/`HooksPanels.tsx` hex; `TerminalPanel.tsx:14-30` (темы xterm — допустимо, но должны быть синхронизированы с appearance.terminalTheme).
- **Последствие:** в светлых темах тёмные пятна/нечитаемые статусы; тема меняется не полностью; нарушен принцип «токены».
- **Исправление:** заменить на семантические токены (`--bg-code`, `--ok`, `--danger`, `--overlay-checker-a/b` и т.п. в `tokens.css` для 8 тем); xterm-темы оставить отдельными объектами.

**F-41. Нативные `title` вместо Tooltip-примитива; подсказки недоступны с клавиатуры/на touch.**
- **Где:** `components/ui/Tooltip.tsx` используется только в `BrowserPanel.tsx`; десятки `title=...` по TSX (icon-btn, чипы, файлы, статусы); `Tooltip` имеет hover/focus + delay 400ms + Esc.
- **Последствие:** нативный title появляется с задержкой ОС, не читается скринридером как tooltip и не показывается на focus; важные объяснения (disabled reasons, путь) теряются.
- **Исправление:** заменить title на `Tooltip` для ключевых icon-btn/disabled/truncated (сохраняя title как fallback для legacy), проверить, что Tooltip wrapper не ломает flex/grid, aria-describedby.

**F-42. Appearance: карточки тем — кнопки без aria-pressed/testid, палитра продублирована hex в TSX.**
- **Где:** `SettingsPages.tsx:54-115` `ThemePreviewCard`: `<button type="button" onClick={onSelect}>` без `aria-pressed`/`aria-label`, без testid; палитра (8 hex на тему) захардкожена в TSX (`61-64`), а не берётся из `tokens.css`; mode-toggle (`346-361`) — кнопка без `aria-pressed/aria-label`, показывает текущее состояние.
- **Последствие:** скринридер не знает, какая тема выбрана; при смене палитры в tokens.css превью расходится; E2E не может кликнуть по конкретной палитре через testid.
- **Исправление:** aria-pressed={selected}, aria-label «Тема {label}»; testids `theme-card-<id>`, `theme-mode-toggle`; цвета превью — через CSS-переменные/`data-theme` на карточке (или синхронизированный словарь с тестом).

**F-43. Extension: EN-заглушки в HTML до applyLanguage и цели 18–20px.**
- **Где:** `extension/sidepanel.html:12-173, 187-316` — исходный текст EN, `<html lang="en">`; `sidepanel.js:1036-1037` `applyLanguage()` устанавливает `documentElement.lang` только после загрузки модуля; `sidepanel.css` `.scope-remove` 18×18, `.selection-clear`/close-кнопки <24; HTML-заголовки/подписи меняются JS.
- **Последствие:** при русском языке возможен краткий кадр EN и неверный lang для скринридера до инициализации; мелкие кнопки удаления вкладки/закрытия трудно нажать.
- **Исправление:** ранний вызов `applyLanguage()` (или сразу выставить lang по `chrome.storage.local` в синхронном inline-скрипте до рендера — проверить CSP manifest), перевести статические `aria-label`, поднять hit-area remove/close до 24px; тесты s23/s23b/s23c (RU/EN).

---


## 4. Спецификация редизайна

### 4.1. Принципы и «правила вкуса»

**Цель:** тот же функционал, но пользователь с первого взгляда понимает: где он, что главное, что можно сделать и что произошло. Сохраняем Qoder-подобную композицию и bee-dark палитру, не превращаем Skein в другой продукт.

1. **Один экран — один главный акцент.** На каждом экране одна primary-кнопка (accent fill) и один смысловой центр: Home — композер; Chat — транскрипт + композер; Settings — контент выбранной секции; Preview — документ.
2. **Иерархия важнее декора.** 4 уровня поверхностей: canvas (`--bg-app`) → panel (`--bg-container`/`--bg-panel`) → card (`--bg-raised`) → control (`--bg-elevated`). Вложенные карточки запрещены (карточка в карточке = только тонкая строка/разделитель). **Светлые темы (важно):** `--bg-container` и `--bg-elevated` = `#ffffff`, а `--bg-raised` отличается от них на 1–2%, поэтому 4-уровневая иерархия в light держится на `--shadow-card` (light-override), `--border-subtle` у панелей/секций и `--border-control` ≈3:1 у полей/контролов; отдельно проверять скриншотами bee-light и mint-light (темы риска «вымытости»).
3. **Одно действие — один предсказуемый паттерн.** Primary → `qv-btn-primary`; secondary → `qv-btn`; tertiary/icon → `qv-icon-btn` (28×28); destructive → `qv-btn-danger` только в подтверждениях; hover-действия строк всегда доступны с клавиатуры (focus-within).
4. **Состояния обязательны.** У каждого списка/панели есть E/L/X/Disabled; пустое состояние объясняет, что делать дальше (1 заголовок + 1 строка + 1 действие). Спиннер без текста запрещён; скелетон — только для первичной загрузки >150 мс.
5. **Меньше шума.** Максимум 1 акцентный цвет на зону; статусные цвета (ok/warn/danger/info) только для статуса, не для украшения. Тени — только у плавающих слоёв (popover/modal), не у вложенных карточек. Разделители — `--border-subtle`, не рамки вокруг всего.
6. **Текст — по делу.** Заголовок ≤ 6 слов, подпись ≤ 120 символов; технические идентификаторы (пути, id моделей, команды) — mono и с `title`/tooltip; никаких «Cannot open plugin UI» в UI — только i18n-ключи.
7. **Клавиатура — первоклассный гражданин.** Любое действие доступно с Tab/стрелками/Enter/Escape; фокус видим во всех 8 темах; закрытие слоя возвращает фокус на инициатор.
8. **Токены, не магические числа.** Новый CSS/TSX не содержит hex-цветов (кроме токенов), дробных кеглей, радиусов вне шкалы; inline-стили допустимы только для динамической геометрии (координаты popover, прогресс-бар, ширины ресайза). Правило **touch-and-tokenize**: в каждом затронутом компоненте inline-шрифты/радиусы/цвета заменяются токенами/классами; гейт — скрипт «нет новых hex/дробных px/inline fontSize» против baseline W0 (§6).
9. **Паритет превыше всего.** Ни одна функция, команда, шорткат, IPC-канал, i18n-ключ, testid, тема или поведение не удаляются. Визуальное упрощение достигается группировкой/иерархией/переносом в overflow, а не удалением. Свёрнутое/вторичное скрывается визуально, но остаётся в DOM внутри исходного testid-контейнера («скрыть ≠ размонтировать», §5.7); исключения поведения — только явно перечисленные в §5.7.
10. **Адаптивность без сюрпризов.** Приёмка (B-3): **≥1180×720 — пиксельное качество** (эталон, скриншоты, «приятно глазу»; 1445×768 и 1180×720); **560–1179 — функциональное качество** (нет горизонтального overflow, все действия достижимы через drawer/overflow, ничего не перекрыто, фокус работает; 960×700, 640×700, 560×560). Пороги сохраняются: <1400 правый док — drawer, <1100 сайдбар — drawer, <780 — snap-режим; ничего не обрезается и не вызывает горизонтальный скролл.

**Запрещено (anti-slop):** градиентные фоны и «стеклянные» карточки, эмодзи вместо иконок, случайные тени/радиусы, несколько primary-кнопок в одном блоке, декоративные анимации в idle, «пустые» тосты, подписи-заглушки, скрытые функции без альтернативного входа, произвольные hex-цвета.

### 4.2. Карта навигации и информационная архитектура

**Каноническая карта (маршруты не меняются):**
```
TitleBar (глобально)
  ├─ Sidebar toggle / Back / Forward
  ├─ File · Edit · View · Help
  ├─ [Engine status pill] [Notifications] [Tools: Files · Terminal · Browser · More]
  └─ Window controls

LeftRail (44px)                    Sidebar (224px, только wide)           Main
  + New task  ───────────────►  New task / Chat                        7 views
  Home (тот же new-task)        Automations                           ├─ NewTask
  Needs attention               Search (Ctrl+Shift+F)                 ├─ Chat
  Extensions                    Workspaces (+ добавить/меню)          ├─ Automations
  Automations                   ── Pinned / Tasks / filter / bulk ──  ├─ My Attention
  Repo Wiki                     список задач                          ├─ Extensions
  Профиль → Settings / Pet                                            ├─ Repo Wiki
                                                                       └─ Settings (22 route)
Chat:  SideTaskTabs? → TaskHeader → Transcript → [Attention slot] → Composer → StatusBar   | RightDock (320px)
Settings: Settings nav (5 групп, поиск) | Content (max 710)          | (dock скрыт)
```

**Правила IA:**
- **Один пункт = один смысл.** `Home` и `New Task` ведут в один маршрут `new-task`; в UI оставляем обе точки входа, но: LeftRail-иконка Home имеет подпись «Главная / Home», а кнопка в сайдбаре — «Новая задача / New task» (действие), активное состояние синхронизировано. `Automations` остаётся в LeftRail как раздел; строка в сайдбаре — быстрый переход к тому же разделу (не дублирует заголовок, а показывает shortcut/счётчик). `Search` в сайдбаре — кнопка глобального поиска (Ctrl+Shift+F), не отдельный экран.
- **Настройки:** 22 маршрута, 5 групп остаются, но состав групп пересобирается по смыслу (только порядок/заголовки; id и testid не меняются):
  - **Основное / Core:** Profile, General, Appearance, Keyboard shortcuts, My Attention, Desktop pet.
  - **ИИ и расширения / AI & extensions:** Models, Agent (Beta), Extension management, Hooks, Memory.
  - **Инструменты / Tools:** Task runtime, Permissions, Computer use, Built-in browser, Network, Usage.
  - **Код и Git / Code & Git:** Git, Worktrees, Workspace index, Code security.
  - **Данные / Data:** Archived.
  - **Ключи групп (R-14):** переиспользуются существующие `settings.groups.{account,management,extensions,coding,other}`, меняются только значения: account → «Основное / Core», extensions → «ИИ и расширения / AI & extensions», management → «Инструменты / Tools», coding → «Код и Git / Code & Git», other → «Данные / Data»; новых group-ключей 0.
  - **Условия Bbotirova (B-2):** перегруппировка и визуальное приглушение дублей разрешены при: (а) ни один вход не исчезает из DOM и клавиатуры («скрыть ≠ размонтировать»); (б) строки/контейнеры с E2E-локаторами меняются только вместе с тестом в том же коммите (R-02); (в) heatmap по умолчанию видимая, но тихая, сворачивается с запоминанием; Home и New Task — обе точки входа остаются.
- **Правый док:** порядок секций по частоте/важности: Recap → Goal → Attention (Background processes, Subagents, Side tasks, Todo) → Context (Skills & MCP, Web reading, Sources, Artifacts, Quick notes). Пользователь может скрывать секции через существующие настройки `taskRuntime.feed`; настройка сохраняется.
- **Глубина:** из любого экрана до Chat/New Task — ≤2 клика или Ctrl+L; в Settings — Ctrl+, из настроек «Back to app» возвращает на **последний активный экран/задачу** (не всегда New Task и не история навигации; fallback `new-task`; F-16, решение Bbotirova, вопрос 7; осознанное исключение — §5.7).

### 4.3. Layout каждого экрана и панели (адаптив <1400px)

**Брейкпоинты (сохраняем текущие пороги):**
Приёмка (B-3): ≥1180×720 — пиксельное качество (эталон, скриншоты); 560–1179 — функциональное качество (нет overflow, все действия через drawer/overflow, ничего не перекрыто, фокус работает).
- **Wide ≥1400px:** rail 44 + sidebar 224 (resizable 190–360) + main (flex) + right dock 320 (resizable 260–560). `RIGHT_DOCK_MIN_WIDTH=1400`.
- **Medium 1100–1399px:** rail 44 + sidebar 224 (или collapsed) + main; right dock — collapsed strip (иконка/recap) и drawer по Ctrl+Alt+B/клику; TaskHeader в compact-режиме (<1500).
- **Compact 780–1099px:** только rail 44 + main; sidebar — drawer (role=dialog, focus trap, Esc, backdrop); Settings nav 184px (compact) или drawer; composer на всю ширину main; правый док — drawer.
- **Snap <780px (минимум окна 560×560):** rail 44 + main; все панели (sidebar, right dock, settings nav, wiki tree/TOC) — overlay-drawer шириной `min(320px, calc(100vw - 56px))`; карточки в 1 колонку; никакого горизонтального overflow; кнопки 28px сохраняют hit-area 28px.

**TitleBar (36px):** padding 0 8px; слева: sidebar (28×26), back/forward (28×26), меню (4 кнопки 13px/500: File/Edit/View/Help); центр — drag-region; справа: status pill (24px height, radius pill), notifications (28×26), Tools (4 icon-btn 28×26 с разделителем), window controls (46×36). Все icon-btn имеют `aria-label`, `title` и видимый focus ring; в Settings меню скрыто — слева остаётся sidebar/back/forward и (новое) кнопка «Назад в приложение» в навигации настроек.

**LeftRail (44px, radius 22px, bg-raised, border-subtle):** кнопки 32×32 (radius 10), gap 4, активная — bg-active + 2px accent полоса слева; группы разделены 1px border-subtle; profile 28×28. Все подписи — i18n; badge с `aria-label` «Требует внимания: N».

**Sidebar (224px):** padding 12px 8px; секции:
1. Быстрые действия (New task 32px, Automations 32px, Search 32px — кнопка с иконкой и подсказкой Ctrl+Shift+F);
2. Workspaces: заголовок 12px/600 sentence case `--text-muted` (R-21) + «+» (28×28), список строк 32px: цветная иконка 18px, имя (ellipsis), активная — bg-active, меню `⋯` при hover/focus; drag-drop зона подсвечивается accent-border;
3. Tasks: заголовок + filter Select (28px) + Bulk (28×28); список задач 32px (40px для worktree с двумя строками), state-индикатор 16px, title ellipsis, hover/focus `⋯`; bulk-bar 36px; пустое состояние — EmptyState compact; загрузка — 4 skeleton rows;
4. Resize-handle — настоящий `role=separator` `tabIndex=0` `aria-valuenow/min/max`, стрелки ←/→ меняют ширину на 8px, Home/End — min/max.

**TaskHeader (44px):** padding 0 16px; слева title 14px/600 + `⋯` 28×26 (меню); справа — один ряд из двух групп, разделённых вертикальной линией:
- **Контекст:** side chip, worktree chip, agent chip, FileAccessChip, plan chip (все height 24, radius pill или 6; нейтральный фон, accent только у активного plan/worktree; подписи скрываются на <860, остаются иконки+tooltip);
- **Статус и действия:** GoalChip, SessionBudgetChip, один статус-чип (Running/Ready) — 24px; затем icon-btn 28×26: WorkspaceActions, Share, Fork, Preview, Dock, Layout; при <1500 — Share/Fork/Preview/Layout в overflow-меню (как сейчас), при <720 — только overflow + dock-toggle. **Убрать дублирующий статус по смыслу:** TitleBarStatusPill показывает агрегированный статус движка/очередей (глобально), TaskHeader — статус конкретной задачи, StatusBar — диагностику; визуально они разведены.

**New Task / Home:** контейнер max-width 820px по центру, padding 24px; порядок сверху вниз:
1. Hero: Qoduck 56px (alt локализован), H1 22px/600 (`home.beyondCoding`), строка 14px `home.whatCanBuild + HomeAgentSelector + home.helpYouBuild`;
2. **Composer** (главный фокус, сразу под hero);
3. Quick tools: 2×2 grid (≤820) или 4 колонки (≥1100, max-width 1040): Files / Browser / Terminal / More (все testid сохраняются; hint берётся из актуального сочетания клавиш, а не хардкод);
4. Activity: заголовок «Активность за 52 недели» + сводка 12px muted + toggle «Показать/скрыть»; **heatmap видимая по умолчанию, но тихая** (B-2в): 52×7 ячеек 10px/gap 3, цвета `--ok` через color-mix 15/35/60/85%, без карточки-обёртки; `role=img` и `aria-label` (или таблица), легенда 4 уровней, hover-tooltip «дата · N задач»; сворачивание — опция с запоминанием в `localStorage` (`skein.ui.*`), не в settings; функции/данные сохраняются;
5. Drop-zone/overlay — без изменений; на <780 tools 1 колонка, activity под ними.

**Chat:** Flex column. SideTaskTabs (если есть) 32px; TaskHeader 44px; ниже Horizontal Flex: transcript column (flex 1) + RightDock 320px.
- Transcript: max-width `var(--content-max-width)` (820px standard / 1040 wide / 100% fluid), margin auto, padding 0 24px 180px; user message 14.5px/1.5 с фоном `--user-bubble-bg`, border `--user-bubble-border`, radius 12px, max-width 85%; assistant markdown 14.5px/1.62; tool groups collapsed summary строка 32px; интервалы между сообщениями 16px, между ходами 24px.
- **Attention slot (новое, над Composer; только 6 компонентов ChatView, `ChatView.tsx:237-243`):** один контейнер-«лоток» (radius 12, строки разделены 1px `--border-subtle`, иконка семантики 14px слева, 1–2 действия справа), порядок приоритета: ApprovalBanner → PlanCard → TodoPlanPanel/ChangesPanel (компактные полосы-сводки, раскрываются по клику) → BackgroundTasksPill → SkillSuggestionCard. Одновременно раскрыт максимум один тяжёлый баннер; остальные — компактные строки 32–36px с count/иконкой и остаются в DOM (R-08). Цвет — только у иконки и тонкой левой полосы самого срочного элемента. **Вне слота:** AskUserModal остаётся модалкой уровня App (визуально согласовать со слотом: те же radius/иконка/кнопки), ComputerUseBannerSurface — отдельное окно, RecordControlsBar — App-уровень; их файлы в W10a не входят (R-03). Все testids/действия сохраняются.
- Composer: max-width `var(--content-max-width)` (820px standard, вровень с transcript; padding 0 24px 8px); container radius 14px, bg-raised, border-default; padding 10px 12px; textarea 14px/1.5, min-height 44, max-height 40vh; верхняя строка attachments (chip 28px высотой); toolbar: слева + (28px), attach (28×28), permission chip (28px); справа model+effort (28px), stop/send (32×32, radius 9, accent fill); footer line 12px: workspace picker (dropdown-меню: воркспейсы + «Добавить воркспейс…» + «Без воркспейса / No workspace» с `aria-checked` при `null`, R-07), Local/Worktree segmented 24px, token metrics (сворачиваемые в popover по клику/иконке; R-08 — оригинал остаётся в DOM, popover — копия-представление; состояние в `localStorage`), queue chip, ContextMeter (24px). StatusBar — ниже, одна строка 26px, 12px, кнопка экспорта 24px; вторичные метрики (TTFB/латентность) в popover «Диагностика» как копия-представление, оригинальные элементы остаются в DOM внутри `status-bar` (R-08: `status-bar-ttfb` — потомок `status-bar`); на <900 сворачивать; состояние — в `localStorage`.
- Правая панель: см. §4.3 «RightDock»; на <1400 — collapsed strip 44px с кнопкой drawer.

**RightDock:** 320×100%; padding 12px 14px 16px; sticky header «Обзор задачи / Task overview» (12px muted) + collapse-all/expand-all (icon 24px, aria-expanded); секции — заголовок 12px/600, height 28, chevron 12px, count pill; карточки строк 32–36px; вложенные карточки убрать (фон строки bg-raised без рамки или секция bg-container). Resizer — 6px, role=separator, tabIndex=0, aria-valuenow/min/max, pointer + стрелки. Drawer <1400: backdrop `--scrim`, panel 320px (max 92vw), role=dialog, aria-modal, focus trap, Esc, возврат фокуса на `right-dock-drawer-btn`. Свёрнутые секции остаются в DOM (`hidden`/`aria-expanded`, R-08); состояние свёрнутости — в `localStorage` (`skein.ui.*`), видимость секций — существующие настройки `taskRuntime.feed` (новых settings-ключей и миграций нет).

**Settings:** 2 колонки: nav 214 (compact 184) / content max 710 centered, padding 32 36 48. Nav: header Back to app (**последний активный экран/задача**, не всегда New Task и не история; fallback `new-task`; B-7/R-06), search 32px, `<aside>`-обёртка сохраняется (E2E `aside button`, R-02), группы заголовками 12px/600 sentence case `--text-muted` (R-21), строки 32px (icon 15, label, Beta badge); активная — bg-active + 2px accent слева; id/маршруты не меняются, ключи групп — существующие `settings.groups.*` (значения §4.2). Content: h1 22px/600 (убрать !important-переопределение 20px), подзаголовок 13px muted; секции: заголовок 13px/600 + карточка radius 12 border-subtle bg-app; поля/контролы — `--border-control` ≈3:1 (1.4.11); строки настроек min-height 52px (title 13px/500, desc 12px muted, control справа, gap 16), последняя без border; кнопки Save/Add — в шапке секции. На <1040 nav 184, <780 — snap-бар: Back + dropdown текущей секции (aria-expanded) + drawer 300px (Sheet: focus trap, Esc, backdrop). Save status — sticky в правом верхнем углу контента, не перекрывает заголовок.

**RepoWiki:** max-width 100%; Overview: контейнер max-width 1120; hero (h1 22px, подпись 14px muted, поиск 32px), фильтры-пилюли 28px, сетка repo-карточек 2 колонки (1 на <900), generation panel и settings panel в 2 колонки ≥1200 (1 на <1200). Repo: header 52px (repo name + tabs 32px + actions), 3-pane grid: sidebar 220 (pinned) | tree 232 | doc flex (min 360) | TOC 180. <1400: left tree и right TOC в drawers (role=dialog, focus trap, Esc), кнопки toggle в toolbar; doc padding 20px 24px, markdown max-width 720, table overflow-x auto; code view mono 12px; карточки знаний — list 320px + detail flex (на <1000 detail под list). Исправить `qw-btn`, `title={t('copied')}`, добавить i18n `aria-label`.

**Automations:** header 56px (h1 22, subtitle 13, primary «Create automation», вторичные: keep-awake toggle, search 220px, sort Select 32px); tabs 32px (underline active accent); cards list max-width 960, card radius 12, padding 16, title 14/600, meta 12 muted, actions 28px (одна accent на карточку — Run now), status chip, live bar; history table: строки 40px, numeric right; empty — EmptyState с CTA.

**Extensions:** header 56px (h1 22, subtitle, primary действие зависит от таба), tabs 32px (Skills/Connectors/Hooks/Plugins/Agents), toolbar 36px (search 240px, filters, secondary icon buttons), cards/list max-width 1040; MCP row: name+transport, health chip, toggle, actions (Check/Edit/OAuth/Delete) 28–32px; OAuth panel — в раскрывающейся строке; empty — EmptyState; loading — skeleton 3 строки.

**My Attention:** header 56px (h1 22: «Требует внимания: N» / «Needs attention: N», subtitle; справа иконки Search/Filter/Refresh с aria-label из i18n); tabs Now/History 32px; список max-width 820, карточка 56–64px: title 14/600, badge статуса (i18n), summary/cwd/time 12 muted, кнопка Open 28px; empty — EmptyState с Qoduck 64px; поиск — input 32px в toolbar (не всплывающий 28px).

**PreviewPanel:** header: tabs 32px (max 5, closed X 24px, overflow), meta row 36px (file type tile 28px, name 13/600, type · size · path 11.5 muted, actions 28px: Copy path/Open/Save/More); toolbar 32px (тип-специфичные кнопки); content area bg-app, padding 16; на <500 ширины meta переносится в 2 строки. PreviewModal — max-width 92vw, height 88vh, та же структура.

**BrowserPanel:** 3 строки chrome по 32px: (1) surface chip «Встроенный браузер» + agent/takeover badge + terminal/close; (2) back/forward/reload + URL input 30px + downloads/overflow; (3) tabs 30px (role=tab, aria-selected, стрелки) + new tab. Viewport flex1. Empty new tab — центрированный поиск 480px, 6 быстрых ссылок, globe tiles 2×N; error — EmptyState с Retry. Popovers (downloads/quicklinks) — Menu primitive, max-height 320 scroll.

**TerminalPanel:** высота 120–720 (resizer 6px, keyboard-accessible), header 32px: tabs (role=tab + tabIndex, стрелки), +, profile Select 28px, cwd chip, run selection, history, minimize/close; xterm flex1 padding 8px; на <780 — на всю ширину, history popover max-height 280.

**WorkspaceFilesPanel:** ширина 260 (min 220/max 360), header 36px (title, refresh, close), search 28px, tree rows 28px, preview pane 45% высоты; actions (open/reveal/copy) в строке при hover/focus; empty/loading/error — EmptyState/LoadingState; keyboard ↑↓/Enter/←→ (существующее поведение сохранить).

**Canvas/Office/Media/Pet:** Canvas toolbar 36px сверху (инструменты 28px, color swatches 20px с aria-pressed, width), stage bg-checker (только токены), status hints 12px; Office — sheet tabs 28px + table 12px mono/tabular, filter 28px; Lightbox — 100% overlay, top bar 40px, thumbs 64px; Pet — окно без изменений геометрии, карточки 28px строки, кнопки 24–28px, idle без анимации.

**Extension sidepanel:** 360px базовая; topbar 44px (5 иконок 28px + brand + status, суммарно ≤360); sheet — full-height панель, header 44px, body padding 12px, close 28px; composer 16px radius, send/stop 30×30; см. §4.11.

### 4.4. Токены (реальные значения из `tokens.css` + аддитивные)

#### 4.4.1. Базовые (не цветовые) токены — `tokens.css:1-99`
| Токен | Значение | Назначение |
|---|---|---|
| `--font-sans` | `'Instrument Sans', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif` | UI-текст |
| `--font-serif` | `ui-serif, Georgia, Cambria, 'Times New Roman', serif` | длинные ответы (опционально) |
| `--font-mono` | `'Cascadia Code', 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` | код/ID/пути |
| `--font-active` | `var(--font-sans)`; переключается `html[data-font]` | выбор пользователя |
| `--ui-font-size` / `--chat-font-size` | `13px` / `14.5px` (small 12/13.5, large 14/16) | масштаб |
| `--chat-line-height` / `--content-max-width` | `1.62` / `820px` (wide 1040, fluid 100%) | чтение |
| `--radius-sm/md/lg/xl/pill` | `6px / 8px / 12px / 14px / 9999px` | радиусы |
| `--space-1..6` | `4 / 8 / 12 / 16 / 20 / 24px` | отступы |
| `--control-h / --control-h-lg` | `28px / 32px` | контролы |
| `--icon-sm / --icon-md` | `14px / 16px` | иконки |
| `--text-xs/sm/md/lg/xl` | `11 / 12 / 13 / 15 / 18px` | шкала (аддитивно 14 и 22px — 4.4.4) |
| `--shadow-card / hover` | `0 1px 2px rgba(0,0,0,.28), 0 4px 14px rgba(0,0,0,.18)` / `0 2px 4px rgba(0,0,0,.3), 0 8px 22px rgba(0,0,0,.26)` | карточки (dark; light — мягче) |
| `--shadow-popover / modal` | `0 12px 32px rgba(0,0,0,.52), 0 0 0 1px rgba(255,255,255,.08)` / `0 24px 60px rgba(0,0,0,.68), 0 0 0 1px rgba(255,255,255,.1)` | слои |
| `--z-dropdown` / `--z-toast` / `--z-modal` / `--z-confirm` / `--z-radial` | `200` (legacy-алиас уровня popover, см. §4.4.5) / `350 / 400 / 450 / 500` | слои |
| `--motion-fast/base/slow` | `140 / 160 / 180ms` (reduced-motion → 0ms) | анимации |
| `--ease-out` | `cubic-bezier(0.2, 0.8, 0.2, 1)` | easing |
| `--transition-fast / card` | `130ms ease-out` / `150ms ease-out` | переходы |
| `--tooltip-delay` | `400ms` | тултипы |
| `--focus-ring-width / --focus-ring` | `2px` / `0 0 0 var(--focus-ring-width) var(--focus-ring-color)` | фокус |
| `--scrim` | `color-mix(in srgb, var(--bg-app) 62%, transparent)` | backdrop |
| `--tile-tint` | `15%` (light `12%`) | плитки типов файлов |
| `--task-run/queue/attention/attention-ring/pill-bg/glow-alpha` | `#d2d973 / #e2e89a / #fcbb76 / #d8f7d3 / color-mix(#23251f 92%) / 35%`; light: `#6f7414 / #7d8222 / #9a4f06 / #2f6b28 / var(--bg-elevated) 94%` | фоновые задачи |

#### 4.4.2. Поверхности и текст по 8 темам (реальные hex из `tokens.css`)
| `data-theme` | bg-app | bg-panel | bg-container | bg-raised | bg-elevated | border-subtle / default / strong | text-primary | text-secondary | text-muted | text-faint |
|---|---|---|---|---|---|---|---|---|---|---|
| bee-dark | #10110e | #12130f | #171814 | #1d1f1a | #23251f | #252721 / #30322d / #3b3d36 | #f2f1e8 | #c1bfb1 | #8f8d81 | #8c8b84 |
| forest-dark | #191b1a | #191b1a | #1f2220 | #212622 | #252b26 | #2b302c / #363c37 / #404842 | #d9dcd9 | #b3bab4 | #949d96 | #8a928c |
| mint-dark | #0b110e | #0e1411 | #121a16 | #151e1a | #1a2420 | #1d2722 / #27332e / #314039 | #eaf3ef | #b0c3ba | #788f85 | #7f8c86 |
| parchment-dark | #151310 | #171512 | #1b1815 | #201c18 | #26221d | #292520 / #352f2a / #413a33 | #f1ece5 | #c2b7ac | #95897d | #918982 |
| bee-light | #f3f4ea | #f7f8f0 | #ffffff | #fafaf6 | #ffffff | #e5e7dc / #d8dacd / #c4c7b8 | #141412 | #4a4a44 | #6d6d66 | #6f6f69 |
| forest-light | #f2f4f2 | #f6f8f6 | #ffffff | #fafbfa | #ffffff | #e2e7e4 / #d5dbd8 / #bcc6c0 | #182019 | #435045 | #657167 | #69706a |
| mint-light | #e6f5f0 | #eef6f3 | #f9fbf9 | #f4faf7 | #ffffff | #d1e4dd / #bdd8ce / #9fc7b9 | #1a3129 | #3f5c51 | #587268 | #62726b |
| parchment-light | #f1f0ed | #f5f4f1 | #fbfbfa | #f7f6f3 | #ffffff | #e5e1d9 / #d4cfc6 / #bdb6aa | #202116 | #4a463c | #6b665c | #6e6c66 |

> **Светлые темы — плоскость поверхностей:** `--bg-container` и `--bg-elevated` = `#ffffff`, `--bg-raised` отличается от них на 1–2%. Иерархия в light строится на `--shadow-card` (light-override), `--border-subtle` у панелей/секций и `--border-control` ≈3:1 у полей; отдельно проверять bee-light и mint-light на «вымытость» (W2.5, W26).
Доп. поверхности: `--bg-hover`: #252721 (bee-dark), #2b302c (forest-dark), #1d2722 (mint-dark), #292520 (parchment-dark), light: #eceee2/#e8ecea/#e1eee9/#e9e8e5; `--bg-active`: #2c2e28 / #2d332e / #232e29 / #302b26 / #e4e7d4 / #dce3df / #cfe9df / #e0ded8; `--bg-code`: #12130f / #151816 / #0a0f0d / #12100e / #f5f5ef / #f4f6f4 / #edf5f2 / #f3efe8; `--user-bubble-bg/border`: #2e2916/#463d1e, #1a2e21/#2a4735, #122a24/#21483c, #321f19/#553328; light #f6f0d6/#e2d59f, #e6efe9/#c6d9cd, #dcf1e9/#b3dccd, #f6e7e0/#e6c2b4.

#### 4.4.3. Акценты и семантика (реальные значения)
| Тема | accent | accent-hover | accent-strong | accent-dim | accent-border | on-accent |
|---|---|---|---|---|---|---|
| bee-dark | #e6ce6a | #f0da78 | #deaf43 | #2e2916 | #5a4d1f | #171407 |
| forest-dark | #4d9c61 | #62ad78 | #428955 | #14261c | #335942 | #080807 |
| mint-dark | #62c9a8 | #8de2c5 | #76d9b9 | #122a24 | #285546 | #07130f |
| parchment-dark | #e08a68 | #eea184 | #e79576 | #321f19 | #704233 | #1b0e09 |
| bee-light | #d4aa2a | #e0b93d | #b68e17 | #f5edd0 | #e0ca7c | #171407 |
| forest-light | #3f5d4c | #4b6f5a | #344c3e | #e2ece6 | #b3c9bc | #ffffff |
| mint-light | #2a7b68 | #358f79 | #1f6a57 | #d6eee5 | #9bd0be | #ffffff |
| parchment-light | #c96442 | #d87351 | #a9432a | #f5e2da | #e5a58e | #191919 |

Семантика: dark — `--danger #ff4d4f`, `--danger-soft #ff7875`, `--danger-dim #4a1a1b`, `--ok #73cd94`, `--ok-soft #9be6b3`, `--ok-dim #14261c`, `--info #5ebcff`, `--info-dim #1a2838`, `--warn #ffd666`, `--warn-dim #4a4019`; light — danger #c9363e / soft #e04b53 / dim #fdf1f0, ok #2e7d4f / #3f9a64 / #ebf7f0, info #0969a8 / #e6f7ff, warn #8a5a00 / #fffbe6 (одинаково для 4 светлых палитр).
Токены браузера: `--br-panel-bg, --br-surface-chip-bg, --br-tab-active-bg, --br-tab-hover-bg, --br-divider, --br-url-bg, --br-url-border, --br-icon-muted, --br-toggle-active-bg, --br-viewport-bg` — определены для каждой темы (bee-dark: #12130e, #222618, #2c2f28, #1c1e17, #1e1f1a, #12130e, #2b2c28, #a2a29b, #2c2f28, #171814; остальные — в `tokens.css:155-229, 269-349, 375-457`).

#### 4.4.4. Аддитивные токены (новые; существующие не переименовывать)
| Новый токен | Значение | Зачем |
|---|---|---|
| `--accent-text` | bee-dark #e6ce6a; forest-dark #62ad78; mint-dark #62c9a8; parchment-dark #e08a68; bee-light #7d5f00; forest-light #3f5d4c; mint-light #276b5b; parchment-light #9b3c24 | текст/иконки/фокус с AA ≥4.5 на `--bg-app` (расчёт: 12.09 / 6.40 / 9.48 / 7.07 / 5.40 / 6.59 / 5.59 / 6.01) |
| `--focus-ring-color` (переопределение) | `var(--accent-text)` во всех 8 темах | фокус ≥4.5 (и ≥3:1 non-text); в bee-light было 2.76 |
| `--on-danger` | dark #171407; light #ffffff | текст на `--danger`: было 3.58 в light (5.64 dark / 5.15 light) |
| `--danger-hover` | dark #ff6669; light #b02b33 | hover destructive-кнопок с тем же `--on-danger` (6.46 / 6.48 ≥4.5) |
| `--danger-text` | dark #ff7875 (= `--danger-soft`); light #c9363e (= `--danger`) | текст на `--danger-dim`: `--danger` на dim в dark даёт 4.42 — `--danger-text` даёт 5.63 (dark) / 4.66 (light), гейт выполним (R-04) |
| `--border-control` | bee-dark #717170; forest-dark #767777; mint-dark #707170; parchment-dark #727171; bee-light #878785; forest-light #878787; mint-light #848685; parchment-light #868585 | границы input/select/checkbox/toggle-off по WCAG 1.4.11: ≥3.1:1 ко всем 5 поверхностям темы; **не** для карточек (у них остаётся тихий `--border-subtle`) |
| `--space-7 / --space-8` | 32px / 48px | крупные ритмы |
| `--text-base / --text-2xl` | 14px / 22px | недостающие ступени (вместо 13.5/15.5/20/24) |
| `--radius-xs` | 4px | бейджи/мелкие чипы (вместо 3/5/7) |
| `--rail-w` / `--sidebar-w` / `--dock-w` | 44px / 224px / 320px | геометрия оболочки; min/max: 190–360 и 260–560 |
| `--z-popover / --z-drawer` | 250 / 300 | шкала z-index §4.4.5 |
| `--hit-min` | 24px | минимальный размер интерактивной цели (WCAG 2.2 AA) |

#### 4.4.5. Шкала z-index (R-16)
Единая шкала глобальных слоёв (`tokens.css`):
| Уровень | Токен | Значение | Кто использует |
|---|---|---:|---|
| dropdown/popover | `--z-popover` (новый); `--z-dropdown` — документированный legacy-алиас того же уровня (значение 200 не меняется, прямых потребителей в коде нет) | 250 | `.menu-popup` (250), `.pv-panel--floating` (250), `.tools-popover` (260→250), `.br-popover` (260→250), `.home-agent-menu` (150→250), tooltip |
| drawer | `--z-drawer` (новый) | 300 | `Sheet`: `.sidebar-drawer-backdrop` (220→300), `.settings-nav-backdrop` (230→300), RightDock/Wiki drawers |
| toast | `--z-toast` | 350 | `.qv-toasts` (без изменений) |
| modal | `--z-modal` | 400 | Modal/ModalShell; `.modal-backdrop` 220 удаляется после миграции W3; `.lb-backdrop` (460→400) |
| confirm | `--z-confirm` | 450 | ConfirmDialog всегда выше modal |
| radial | `--z-radial` | 500 | RadialQuickMenu |
| локальные 1–100 | — (не токены) | 2, 5, 15, 30, 31, 40, 45, 60, 70, 80, 85, 90, 95 | внутрипанельные слои внутри собственного stacking context (не выносить в глобальную шкалу) |

Маппинг всех встречающихся в `global.css` значений: 220 (`.modal-backdrop`, `.sidebar-drawer-backdrop`) → modal 400 (удаление после W3) / drawer 300; 230 (`.settings-nav-backdrop`) → drawer 300; 250/260 (`.menu-popup`, `.pv-panel--floating`, `.tools-popover`, `.br-popover`) → popover 250; 150 (`.home-agent-menu`) → popover 250; 460 (`.lb-backdrop`) → modal 400; 350/400/450/500 уже токены; 1–100 — локальные. Любой новый глобальный z-index — только через токен шкалы.

### 4.5. Шкалы типографики, отступов, радиусов, теней, иконок

**Типографика (8 ступеней вместо 30 значений):**
| Ступень | Размер/line-height | Вес | Где |
|---|---|---|---|
| xs | 11px / 1.4 | 500–600 | бейджи, компактные метки (заголовки групп/секций — отдельно: 12px/600 sentence case `--text-muted`, без uppercase/tracking — R-21) |
| sm | 12px / 1.45 | 400–500 | подписи, описания настроек, meta |
| md | 13px / 1.5 | 400–500 | базовый UI, кнопки, поля, nav |
| base | 14px / 1.5 | 500–600 | заголовки карточек/задач, чат-сообщения (`--chat-font-size` 14.5) |
| lg | 15px / 1.45 | 600 | подзаголовки, модальные заголовки |
| xl | 18px / 1.35 | 600 | крупные заголовки панелей |
| 2xl | 22px / 1.25 | 600 | h1 экранов и Settings (заменяет 20/22/24) |
| mono | 12px / 1.5 | 400 | код, пути, ID, команды |

Правила: не использовать дробные размеры (11.5/12.5/13.5/15.5 и т.п.); не использовать `!important` для заголовков; заголовки групп/секций — sentence case 12px/600 `--text-muted` в RU и EN (без uppercase/tracking; R-21), `letter-spacing` — только для редких коротких uppercase-бейджей; числа в таблицах — `font-variant-numeric: tabular-nums`.

**Отступы:** `4, 8, 12, 16, 20, 24, 32, 48px` (`--space-1..8`). Внутри контролов 8/12; между строками 4/6; между секциями 16/24; padding экранов 16–32; сетки — gap 12/16/24. Запрещены 5/7/9/10/13/14/18px как системные отступы (только вычисляемая геометрия).

**Радиусы:** `4px` (бейджи), `6px` (чипы, menu-item, малые кнопки), `8px` (кнопки, поля, nav-row), `12px` (карточки, main-surface), `14px` (composer, modal, preview), `9999px` (pill-статусы, toggle, avatar). Убрать 5/7/9/10/11/16/19px. Фокус-кольцо не меняет радиус элемента (убрать `border-radius: var(--radius-sm)` из универсального :focus-visible — F-28).

**Тени:** `--shadow-card` только у карточек-плиток (FileCard/artifact); `--shadow-popover` у меню/поповеров/тултипов; `--shadow-modal` у модалок; `--focus-ring` у фокуса; вложенные карточки — без тени. В light темах использовать существующие override `--shadow-card`/`--shadow-popover`/`--shadow-modal`.

**Иконки:** Lucide, `14/16px` (`--icon-sm/md`), stroke 1.8–2; в icon-btn 28×28 иконка 15–16; в status pill 12; в чипах 12; декоративные `aria-hidden`. Иконка без текста всегда имеет `aria-label` + tooltip (400ms).

### 4.6. Библиотека паттернов

| Паттерн | Классы/файлы | Спецификация | Состояния | Замена в коде |
|---|---|---|---|---|
| Button primary | `.qv-btn.qv-btn-primary` (`global.css:694-726`) | height 32 (lg) / 28 (sm), padding 0 12, radius 8, 13px/500, accent fill, on-accent; одна на блок | hover accent-hover, active translateY(0.5px), focus ring, disabled opacity .45 + cursor not-allowed | `.rw-btn-accent`/`.record-btn-keep` — на `--on-accent` (убрать #14140f) |
| Button secondary | `.qv-btn` | height 32/28, bg-raised, border-default, text-primary | hover bg-hover, border-strong; active bg-active | все inline-кнопки с `style={{height:30}}` |
| Ghost/tertiary | `.qv-btn-ghost` | без рамки, text-muted; 28px | hover bg-hover text-primary | — |
| Danger | `.qv-btn-danger / qv-btn-outline-danger` | только подтверждения/удаление; bg danger, `--on-danger`; outline — danger border/text | hover `--danger-hover`; focus | подтверждения ConfirmDialog, Archived, MCP delete, permissions clear |
| Icon button | `.titlebar-icon-btn` / `.qv-icon-btn` (алиас) | 28×28 (`--hit-min 24`), radius 6, color text-muted; активная bg-active + text-primary | hover bg-hover, focus ring, aria-pressed/expanded, tooltip | LeftRail, TaskHeader, WorkspaceTools, Panel headers, lists |
| Field | `.qv-input/.qv-select/.qv-textarea` | height 32 (compact 28), radius 8, bg-app, border-control (`--border-control` ≈3:1, WCAG 1.4.11), 13px; label 12px над/слева; hint 12px | focus border accent-text + ring; invalid danger; disabled opacity .5 | все inline input/textarea/select (кроме xterm) |
| Toggle | `components/Toggle.tsx` `.qv-toggle` | 36×20, thumb 14, role=switch, label через ToggleLabelContext; off-состояние — border `--border-control` (1.4.11) | checked accent, focus ring, disabled .4 | Settings rows |
| Chip/Badge | `.qv-badge-beta/new`, .header-mode-chip | height 24 (status) / 22 (inline), radius 999 или 6, 11–12px/500; нейтральный bg-raised; accent только активный | pressed data-active, disabled .5 | TaskHeader, Composer footer, Preview toolbar |
| Card | `.tools-card`, file-card, settings card | radius 12, border-subtle, bg-raised/container, padding 12–16; без вложенных карточек | hover border-strong, focus-within actions | NewTask tools, Automations, Settings, Wiki, Models |
| Table | Usage, OfficePreview, History | header 12px/600 sentence case `--text-muted`, row 36–40, border-subtle bottom, numeric right, hover bg-hover; `overflow-x:auto` | empty row EmptyState, loading skeleton rows | Usage/Office/History |
| Tooltip | `components/ui/Tooltip.tsx` | delay 400ms, role=tooltip, aria-describedby, Esc закрывает, placement top/bottom; применять на все icon-only и обрезанные подписи | open/closed; focus/hover | заменить нативные title на Tooltip в icon-btn/чипах/табах |
| Menu/Popover | `.menu-popup` + новый примитив `useMenuKeyboard` | role=menu/menuitem, ↑↓ Home/End, Enter/Space, Esc закрывает и возвращает фокус, клик вне; max-height 320–420 scroll; z-index `--z-popover`; подменю по ArrowRight/click (не только hover) | open/closed, disabled reason, checked | TitleBar, LeftRail, Help, TaskContextMenu, WorkspaceMenu, NotificationCenter, StatusPill, Composer plus/permission/model/effort, Header overflow, Terminal history, HomeAgentSelector |
| Modal | `components/ui/Modal.tsx` (Modal/ModalShell) | portal, role=dialog, aria-modal, aria-labelledby, focus trap, inert root, Esc, return focus; width sm 400 / md 520 / lg 680 (max 92vw), padding 16–20, title 15–16/600, footer справа | loading/error/confirm busy | **все** модалки; мигрировать GlobalSearch, WorkspaceActions, AttachmentLightbox |
| Sheet/Drawer | новый примитив `Sheet` на базе ModalShell | side=left/right, width 280–360 (max 92vw), overlay `--scrim`, role=dialog, aria-modal, focus trap, Esc, return focus; z-index `--z-drawer` | open/closed | Sidebar drawer, RightDock drawer, Settings nav drawer, Wiki tree/TOC drawers, Extension sheets |
| Tabs | `role=tablist/tab/aria-selected/tabIndex` | height 32–36, underline 2px accent, стрелки ←/→ Home/End, активация автоматическая/Enter; контент role=tabpanel aria-labelledby | active/hover/disabled | Extensions tabs, Automations tabs, Wiki tabs, Preview tabs, Browser tabs, Office sheet tabs |
| Toast | `components/ui/Toasts.tsx` | bottom-right, max 3 видимых (остальные в NotificationCenter); info/success 4s, error без действия — 8s, error с action/деталями — до закрытия, action 6s; error role=alert, info role=status; close 24px; пауза на hover/focus (R-22) | tone/action/detail | тосты из App/MyAttention/ошибок |
| Empty/Loading/Error | `EmptyState`, `LoadingState`, `Skeleton`, `Tooltip` | Empty: icon 20, title 14/600, desc 12px muted, action кнопка; Loading: spinner 15 + label + hint + skeleton; Error: danger icon, title по типу (загрузка — `s28.common.errorTitle`, действие — `s28.common.errorAction`, сохранение — `s28.common.errorSave`), detail mono, Retry | — | Sidebar, ChatView, MyAttention, Extensions (вкладки), MCP, Plugins, Hooks, Archived, Usage, Worktrees, GlobalSearch, Terminal history, Preview errors |
| Segmented control | `.search-segment / composer-task-mode` | height 28–32, radius 8, bg-raised, active bg-active + text-primary; role=group, aria-pressed | active/hover/focus | scope поиска, Local/Worktree, Ask/Auto (extension) |
| Inline banner | Attention slot (6 компонентов ChatView) / Approval / Plan | banner card radius 12, border-left 3px семантического цвета (warn/danger/info), padding 10–12, icon 16, actions справа; максимум 1 раскрытый; AskUser — отдельная модалка, CU-баннер (отдельное окно) и RecordControlsBar (App-уровень) — вне слота (R-03) | collapsed/expanded/busy | ChatView attention stack |


### 4.7. Матрица состояний по экранам (empty / loading / error / disabled / edge)

Тексты — планируемые; существующие ключи используются там, где они уже есть; новые ключи — из §4.8. Формат: `RU / EN`.

| Экран / панель | Empty | Loading | Error | Disabled / Edge |
|---|---|---|---|---|
| Sidebar (Workspaces/Tasks) | `s28.sidebar.emptyTitle / emptyHint`: «Пока нет задач / No tasks yet» + «Создайте задачу или перетащите файлы в окно / Create a task or drop files into the window» + кнопка «Новая задача» | `LoadingState` 4 skeleton rows + `s21_2.loading.tasks`; при >3.5 s — hint `s21_2.loading.slowBoot` | Ошибка загрузки задач: `s28.common.errorTitle` + `s28.common.retry` (toast остаётся для деталей) | Нет workspace: `nav.noWorkspaces + actions`; фильтр без задач: `s25.sidebar.noTasksHere`; bulk: кнопки Archive/Delete D при 0 выбранных |
| TitleBarStatusPill | Нет активных задач: `s25.statusPill.noTasks` + engine ready | Статус restarting/busy с иконкой-спиннером; aria-busy | `s25.statusPill.engineDown` + lastError mono; кнопка Restart 28px | Очередь 0 — clear-queue не рендерится; diagnostics всегда доступна |
| New Task / Home | Нет workspaces: workspace picker показывает «Выберите папку…» + открывает New workspace; плагинов нет — «More tools» без plugin-строки | `s22a.worktrees.checking` (worktree D); проверка workspace | Ошибка создания задачи — toast (`s28.common.errorAction`) + draft остаётся в composer; `s28.common.errorHint` | Worktree not eligible: кнопка D + `composer-worktree-reason`; нет модели: send D + `composer.noModel` + кнопка Add model; worktree name D до eligible |
| Chat / Transcript | `s28.chat.emptyTitle / emptyHint / emptyCta` («Начните новую задачу / Start a new task» + описание + кнопка) — вместо `nav.noTasks` | `chat-boot-loading` (sessions), `chat-task-loading` (conversation) + skeleton 3 | Ошибка загрузки сессии: EmptyState error + Retry; ошибка хода — в сообщении (красная полоса, Retry/Resume — существующие `tool-retry-btn`/`turn-resume-btn`) | Нет задачи: EmptyState + CTA; side task: permission locked chip D; streaming: send→queue/stop по `inputPolicy` |
| ApprovalBanner | — (скрыт без pending) | Allow/Reject busy: кнопки D + спиннер | Таймаут: `approval.timedOut` + иконка; ошибка ответа — toast error | Разные risk levels: цвет/иконка (danger/warn), dry-run сводка; keyboard: Esc не подтверждает, фокус на Reject/Allow по danger |
| PlanCard / GoalEditor | Нет плана/цели — секция скрыта; GoalEditor пустой — textarea + hint | executing/approving — кнопки D + status | `goal-editor-error` / `s28.common.errorAction`; лимит — `goal.limitReached` | limit_reached: progress warning, кнопка Execute D; blocked: показать причину; auto — переключатель |
| TodoPlan / Changes | Нет todo/changes — скрыто; Changes: `s28.changes.none` («Изменений нет / No changes») при раскрытии | accept/reject busy: строка с spinner; streaming — скелетон 1 строка | `changes-error` + Retry; diff unavailable — `changes-diff-unavailable` | 0 изменений: Accept all D; конфликт/бинарный файл — note `changes-file-note`; streaming: accept D |
| Composer | Пустой ввод: send D (opacity .45, aria-disabled); placeholder по mode/streaming | attachments transferring: progress на чипе; appshot busy — «Testing…» | Ошибка вложения: чип error + tooltip причины + remove; ошибка отправки — toast + draft сохранён | Нет модели: send D + `composer.addModel`; нет workspace — подсказка; permission locked — chip D; effort unavailable — D с tooltip; worktree not eligible — D + reason |
| RightDock sections | Processes: `dock.noProcesses`; Subagents: секция скрыта при 0; Side tasks: 0 — секция скрыта/count 0; Todo: скрыто; Sources/Web: `s28.dock.emptySources` («Пока нет источников / No sources yet»); Artifacts: `artifacts-empty`; Quick notes — кнопка всегда | Lazy-загрузка skills/MCP: 2 skeleton строки; subagent polling — статус running | Ошибка listSkills/listMcp — компактная строка `s28.common.errorTitle` + retry (не ломать весь dock); process kill error — toast | process completed → нет Stop (точка статуса); side task expired — `dock-side-task-expired-*` + reopen; collapsed sections сохраняются в состоянии |
| GlobalSearch | `search.empty` + подсказка вкладок; нет workspace — `search.noWorkspace` | `global-search-status data-loading=true` + spinner 12px; preview skeleton 2 строки | Ошибка поиска: EmptyState error (`s28.common.errorAction`) + Retry (сейчас молча EMPTY — F-33); web error — sample + `s26.search.configureWebSearch` | scope task D при отсутствии активной задачи + tooltip; ext filter пустой — не показывать; truncated badge |
| CommandPalette | `palette.empty`; источники пусты — группы скрыты | Добавить строку «Загрузка…» при загрузке files/skills/agents/mcp/models (сейчас нет) | Ошибки источников — silent намеренно, но в footer hint «Некоторые источники недоступны / Some sources unavailable» | disabledReason показывается в строке; recent скрыт при пустом |
| Extensions tabs | Skills: EmptyState «Нет навыков / No skills yet» + Import/Create; Connectors: EmptyState + Add; Hooks: `hooks-unavailable` + причина; Plugins: EmptyState + Open folder/Create; Agents: EmptyState + hint | Skeleton 3 строки на вкладку; OAuth pending — строка с spinner | MCP health error — `mcp-health-error`; OAuth error — `mcp-oauth-error`; plugins reload error — toast + retry | Toggle D во время busy; OAuth Clear D без токена; hooks unavailable — Test D |
| Settings (общее) | Search: `s25.settingsSearch.none`; Archived: EmptyState; Usage: EmptyState «Нет данных за период / No usage in this period» | Save status «Сохранение…»; страницы с данными — skeleton 3 строки | `s25.settingsSave.error` + Retry (кнопка) + title `s28.common.errorSave` с деталями; страница не загрузилась — EmptyState error (`s28.common.errorTitle`) | Save D при pending; Reset all D во время confirm; зависимые Select D при отсутствии данных; field validation inline |
| Settings → Appearance | 4 карточки палитры всегда (testid `theme-card-<id>`, `theme-mode-toggle`, aria-pressed — F-42); выбранная — 2px accent border | Применение темы мгновенно (без спиннера) | Ошибка сохранения — save status error (`s28.common.errorSave`) | Language EN/RU; mode toggle D? нет; preview-карточки фокусируемы |
| RepoWiki | Нет workspace — `wiki-no-workspaces` + CTA; repo not generated — `wiki-not-generated` + Go to generate; дерево/карточки пусты — EmptyState | generation progressbar + phase + skeleton строки документа; «Загрузка… / Loading…» | `wiki-repo-missing`; generation error — phase error + Resume/Cancel; card regenerate error — toast | Pause/Resume/Cancel D по состоянию генерации; Generate D без модели/workspace; pinned/copy/export D при отсутствии страницы |
| Automations | EmptyState «Пока нет автоматизаций / No automations yet» + Create; History empty; Templates empty | loading snapshot — skeleton 3 карточки; run live — status/live bar | Ошибка run — badge error + открыть задачу; ошибка сохранения — toast/form error | Pause/Resume D во время run; Cancel D после завершения; Delete confirm D? только busy |
| MyAttention | EmptyState с Qoduck: `views.myAttentionEmpty` + Present; History empty | При refresh — спиннер на кнопке Refresh (aria-busy), не блокировать список | Ошибка refresh — toast error + список остаётся | History пуст — EmptyState; Filter всегда доступен; Open — primary-outline 28px |
| Terminal | Нет вкладок — EmptyState «Откройте терминал / Open a terminal» + кнопка New (если закрыт — панель не видна); history empty — `s26.terminal.historyEmpty` | limited terminal — warning banner; spawn — строка «Запуск…» | Ошибка PTY — `s26.terminal.error` + Retry/New; exit code в табе | Run selection D без выделения; остановка таба без процесса — D; resizer edge 120/720 |
| Preview / Office / Canvas | Нет файла — панель скрыта; preview none/too-large/truncated — существующие тексты; Office empty doc — «Документ пуст / Document is empty» | Skeleton содержимого + spinner; PDF page loading | `preview-error` / `preview-office-error` / `canvas-error` + Retry/Open external; changed — stale banner + Reload | Zoom кнопки D на пределах; TOC пуст — скрыт; Canvas undo/redo D по истории; Save D во время сохранения |
| BrowserPanel | `browser-empty` (new tab search/quick links/globe tiles); downloads empty — `browser.downloadsEmpty` | `browser-loading-bar` + skeleton viewport; newtab search loading | `browser-error` + `browser-retry`; downloads blocked — policy text | Back/Forward D по истории; Zoom?; tabs max 5 — new tab D с tooltip; URL input invalid — error border |
| Extension sidepanel | Empty: «What should we do on this page?» + 4 suggestions (RU/EN); chats/log/tabs empty — EmptyState-строки; нет сайтов — «No sites allowed yet» | connecting/pairing — status pill pulse; messages streaming — typing dots; Load models — кнопка D + spinner | status=offline/revoked/error — красный pill + Reconnect; agent status error — inline text + role=status; API error — toast + текст | Send D при пустом вводе; Stop только streaming; permission/confirm — модалка требует ответа; mode Ask/Auto не D |
| Pet / окно питомца | Activity свернута — только sprite; карточек нет — пустой stack | running — анимация спрайта/thinking dots; Prepare? | Ошибка загрузки Petdex — toast + fallback Qoduck | idle — статичный кадр; Close pet обновляет настройку; карточки > лимита — «+N» sliver |
> **UI-состояния (persist):** свёрнутость heatmap, секций RightDock, «Диагностики» StatusBar и token metrics хранится в `localStorage` (`skein.ui.*`), не в settings: новых settings-ключей и миграций нет; `taskRuntime.feed` и остальные настройки не меняются. Ошибки разделены (R-17): `s28.common.errorTitle` — только загрузка, `s28.common.errorAction` — действие, `s28.common.errorSave` — сохранение.

### 4.8. Тексты, RU/EN и i18n

**Правила:**
- EN: sentence case, глагол в начале для действий («Add model», «Open folder», «Retry»), без «Please»; технические термины — как в продукте.
- RU: sentence case, инфинитив/императив для кнопок («Открыть», «Сохранить», «Повторить»); без кальки «дедлайн/чекаут»; не смешивать EN и RU в одной строке, кроме брендов и технических единиц (MCP, Git, API, URL). Термины — по глоссарию.
- Числа/плюрализация: i18next-ключи с `_one/_few/_many/_other` для RU и `_one/_other` для EN (как уже сделано для 44 RU-форм); не склеивать «1 task(s)».
- Все `aria-label`, `title`, `placeholder`, toast-сообщения — только через `t()`; динамические enum-статусы — через карту переводов.
- Ключи не удалять: существующие 2193 EN / 2237 RU сохраняются. Новые строки — в новый namespace `s28` (файл `i18n/s28.ts` или секция `s28` в `en.ts/ru.ts`, добавленная в `i18n/index.ts`). Допускается менять значения существующих ключей (переименование подписей), но не имена.
- **Каркас i18n (R-05):** `i18n/s28.ts` (пустой каркас), регистрация в `i18n/index.ts` и `__tests__/s28I18n.test.ts` создаются в W1; каждый W добавляет свои ключи EN+RU в том же коммите; W24 — только свип остатков, whitelist и переименования значений.
- **E2E-строки (R-02):** EN-значения строк, на которые есть E2E-текстовый локатор (`hasText`/`getByText`/`getByRole name`), не меняются без одновременной правки теста в том же коммите (с тем же смыслом).
- **Ключи групп настроек (R-14):** новые `s28.settings.group*` не вводятся — переиспользуются `settings.groups.{account,management,extensions,coding,other}` (меняются только значения, см. таблицу переименований).
- **Ошибки (R-17):** `errorTitle` — только загрузка, `errorAction` — действие, `errorSave` — сохранение.

**Глоссарий (RU / EN):** Task — Задача / Task; Side task — Побочная задача / Side task; Workspace — Воркспейс / Workspace; Worktree — Рабочее дерево / Worktree; Goal — Цель / Goal; Plan mode — Режим плана / Plan mode; Checkpoint — Контрольная точка / Checkpoint; Approval — Запрос подтверждения / Approval; Context — Контекст / Context; Discussion/Summary — Сводка / Summary; Artifacts — Артефакты / Artifacts; Sources — Источники / Sources; Web reading — Прочитанные страницы / Web reading; Skills & MCP — Навыки и MCP / Skills & MCP; Quick notes — Заметки / Quick notes; Extension — Расширение / Extension; Connector — Коннектор / Connector; Memory — Память / Memory; Rules — Правила / Rules; Background processes — Фоновые процессы / Background processes; Subagent — Субагент / Subagent; Fork — Ответвить / Fork; Branch — Ветка / Branch; Attention — Требует внимания / Needs attention.

**Переименования значений существующих ключей (ключи не меняются):**
| Существующий ключ | Сейчас EN / RU | Станет EN / RU | Причина |
|---|---|---|---|
| `nav.myAttention` | My Attention / Внимание | Needs attention / Требует внимания | «Внимание» не объясняет, что там; синхронизировано с `settings.pages.myAttention` (R-15) |
| `settings.pages.myAttention` | My Attention / Внимание | Needs attention / Требует внимания | Синхронизировано с `nav.myAttention` (R-15): экран и раздел настроек называются одинаково |
| `composer.askEveryTime` | Ask every time / Спрашивать всегда | Ask every time / Спрашивать каждый раз | «всегда» читается как «разрешить всё» |
| `composer.localExecution` | Local / Local | Local / Локально | RU-локализация |
| `composer.effortOff/Low/Medium/High/Max` | Off/Low/Medium/High/Max (RU те же) | Off/Low/Medium/High/Max · Выкл/Низкий/Средний/Высокий/Макс. | RU-локализация + UI должен брать `t('composer.effort...')` вместо `EFFORT_LABELS` |
| `settings.pages.computerUse` | Computer use / Computer use | Computer use / Управление компьютером | RU-локализация |
| `settings.pages.worktrees` | Worktrees / Worktrees | Worktrees / Рабочие деревья | RU-локализация |
| `s22a.sideTasks.mainTab` | Main task / Main task | Main task / Основная задача | RU-локализация |
| `s22a.sideTasks.sideTab`, `sideView` | Side task / Side task | Side task / Побочная задача | RU-локализация |
| `s22a.sideTasks.askInSide` | Ask in Side task / Ask in Side task | Ask in Side task / Спросить в побочной задаче | RU-локализация |
| `s22a.sideTasks.openSide` | Open Side task / Open Side task | Open Side task / Открыть побочную задачу | RU-локализация |
| `s22a.sideTasks.dockTitle`, `settingsSection` | Side tasks / Side tasks | Side tasks / Побочные задачи | RU-локализация |
| `s22a.appshot.addMenu` | Add AppShot / Add AppShot | Add AppShot / Сделать AppShot | RU-локализация |
| `s22d.skillEvolution.settingLabel` | Skill evolution suggestions / Skill evolution suggestions | Skill evolution suggestions / Подсказки развития навыков | RU-локализация |
| `taskHeader.statusOnline` | Agent Ready / Агент готов | Ready / Готов | Короче, не дублирует «агент» в шапке задачи |
| `menu.file/edit/view/help` | File/Edit/View/Help (RU тоже EN) | **оставить как есть** | Осознанное совпадение с Qoder-меню и E2E `native-menus`; не считать дефектом |
| `settings.groups.account` | Account preferences / Параметры аккаунта | Core / Основное | Группа «Основное» (R-14, ключ не меняется) |
| `settings.groups.extensions` | Extension management / Расширения | AI & extensions / ИИ и расширения | Группа «ИИ и расширения» (R-14) |
| `settings.groups.management` | Management / Управление | Tools / Инструменты | Группа «Инструменты» (R-14) |
| `settings.groups.coding` | Coding / Разработка | Code & Git / Код и Git | Группа «Код и Git» (R-14) |
| `settings.groups.other` | Other / Прочее | Data / Данные | Группа «Данные» (R-14) |

**Новые ключи `s28.*` (значения обязательны в EN и RU):**
| Ключ | RU | EN |
|---|---|---|
| `s28.common.retry` | Повторить | Retry |
| `s28.common.errorTitle` | Не удалось загрузить | Couldn’t load |
| `s28.common.errorAction` | Не удалось выполнить действие | Something went wrong |
| `s28.common.errorSave` | Не удалось сохранить | Couldn’t save |
| `s28.common.errorHint` | Проверьте подключение и попробуйте снова | Check the connection and try again |
| `s28.common.dismiss` | Скрыть | Dismiss |
| `s28.common.collapseAll` / `expandAll` | Свернуть всё / Развернуть всё | Collapse all / Expand all |
| `s28.nav.attentionCount` | Требует внимания: {{count}} | Needs attention: {{count}} |
| `s28.sidebar.emptyTitle` | Пока нет задач | No tasks yet |
| `s28.sidebar.emptyHint` | Создайте задачу или перетащите файлы в окно | Create a task or drop files into the window |
| `s28.sidebar.newTask` | Новая задача | New task |
| `s28.sidebar.resize` | Изменить ширину панели | Resize sidebar |
| `s28.newTask.activityTitle` | Активность за 52 недели | 52-week activity |
| `s28.newTask.activitySummary` | {{count}} задач · {{days}} активных дней | {{count}} tasks · {{days}} active days |
| `s28.newTask.activityToggle` | Показать или скрыть календарь | Show or hide calendar |
| `s28.chat.emptyTitle` | Начните новую задачу | Start a new task |
| `s28.chat.emptyHint` | Опишите, что нужно сделать, или выберите задачу слева | Describe what to do or pick a task on the left |
| `s28.chat.emptyCta` | Новая задача | New task |
| `s28.composer.addMenuTitle` | Добавить | Add |
| `s28.composer.modeMenuTitle` | Режим работы | Mode |
| `s28.composer.contextMenuTitle` | Контекст и история | Context & history |
| `s28.composer.workspacePicker` | Выбрать воркспейс | Choose workspace |
| `s28.composer.noWorkspace` | Без воркспейса | No workspace |
| `s28.composer.sendAria` | Отправить сообщение | Send message |
| `s28.composer.permissionAria` | Режим доступа: {{mode}} | Access mode: {{mode}} |
| `s28.composer.effortAria` | Усилие модели: {{effort}} | Model effort: {{effort}} |
| `s28.composer.modelAria` | Модель: {{model}} | Model: {{model}} |
| `s28.composer.metricsDetails` | Подробнее о скорости и токенах | Token speed details |
| `s28.dock.overview` | Обзор задачи | Task overview |
| `s28.dock.resize` | Изменить ширину дока | Resize dock |
| `s28.dock.emptySources` | Пока нет источников | No sources yet |
| `s28.status.ready` | Готов | Ready |
| `s28.status.diagnostics` | Диагностика | Diagnostics |
| `s28.settings.searchLabel` | Поиск по настройкам | Search settings |
| `s28.settings.noResults` | Ничего не найдено. Попробуйте другой запрос. | Nothing found. Try another search. |
| `s28.changes.none` | Изменений нет | No changes |
| `s28.wiki.copyPage` | Копировать страницу | Copy page |
| `s28.wiki.cardPin` | Закрепить карточку | Pin card |
| `s28.shortcuts.title` | Горячие клавиши | Keyboard shortcuts |
| `s28.shortcuts.labels.<id>` (23 ключа по id из DEFAULT_SHORTCUTS) | переводы подписей (напр. `input.send`: «Отправить сообщение», `task.stop`: «Остановить генерацию» и т.д.) | EN labels |
| `s28.attention.open` | Открыть | Open |
| `s28.attention.searchPlaceholder` | Фильтр задач… | Filter attention items… |
| `s28.attention.refreshed` | Список внимания обновлён | Attention queue refreshed |
| `s28.sidebar.taskMenu` | Меню задачи | Task menu |
| `s28.context.scrollBottom` | Прокрутить вниз | Scroll to bottom |
| `s28.toast.exportedSession` | Сессия экспортирована в {{path}} | Session exported to {{path}} |
| `s28.toast.tone.info` | Информация | Info |
| `s28.toast.tone.success` | Готово | Done |
| `s28.toast.tone.error` | Ошибка | Error |
| `s28.plugin.openUiError` | Не удалось открыть интерфейс плагина | Couldn’t open plugin UI |
| `s28.boot.loading` | Загрузка… | Loading… |
| `s28.boot.slow` | Загрузка занимает дольше обычного… | Still loading… |
| `s28.dock.closeLogs` | Закрыть журнал процессов | Close process logs |
| `s28.menu.exportSession` | Экспорт диалога (Markdown) | Export conversation (Markdown) |
| `s28.menu.checkpoints` | Контрольные точки | Checkpoints |
| `s28.a11y.floatingHelp` | Помощь и горячие клавиши | Help & shortcuts |
| `s28.a11y.appMenu` | Меню приложения | Application menu |
| `s28.a11y.minimize` / `maximize` / `restore` / `closeWindow` | Свернуть / Развернуть / Восстановить / Закрыть окно | Minimize / Maximize / Restore / Close window |
| `s28.extension.loadingModels` | Загрузка моделей… | Loading models… |
| `s28.extension.initializing` | Подключение… | Connecting… |

**23 ключа `s28.shortcuts.labels.<id>` (RU; EN — из `DEFAULT_SHORTCUTS`):** `input.send` — «Отправить сообщение»; `input.focus` — «Фокус на поле ввода»; `nav.palette` — «Командная палитра»; `nav.settings` — «Открыть настройки»; `nav.back` — «Назад»; `nav.forward` — «Вперёд»; `nav.cycleView` — «Следующий раздел»; `nav.sidebar` — «Показать/скрыть боковую панель»; `nav.rightDock` — «Показать/скрыть правую панель»; `tools.files` — «Файлы воркспейса»; `tools.terminal` — «Терминал»; `tools.preview` — «Превью»; `tools.browser` — «Встроенный браузер»; `task.new` — «Новая задача»; `task.switchModel` — «Модель и усилие»; `task.search` — «Глобальный поиск»; `task.planMode` — «Режим плана»; `task.stop` — «Остановить генерацию»; `task.compact` — «Сжать контекст»; `system.quickNote` — «Быстрая заметка»; `system.appshot` — «Снимок AppShot»; `system.close` — «Закрыть окно»; `help.shortcuts` — «Горячие клавиши».

**Захардкоженные строки → ключи (заменить в W4–W23):** `App.tsx:1589` «Exported session to…» → `s28.toast.exportedSession`; `NewTaskView.tsx:19` MONTHS → `Intl.DateTimeFormat(i18n.language,{month:'short'})` или ключи; `NewTaskView.tsx:336` «Cannot open plugin UI» → `s28.plugin.openUiError`; `MyAttentionView` (см. F-21) → `s28.attention.*`; `TaskContextMenu.tsx:198` «Checkpoints» (хардкод) → `s28.menu.checkpoints`; `ShortcutsHelpModal.tsx:144` label → `s28.shortcuts.labels.<id>`; `Composer.tsx:1163` «Send» → `s28.composer.sendAria`; `Composer.tsx:1120,2183` EFFORT_LABELS → `t('composer.effort...')`; `TitleBar.tsx:219,385,393,401` → `s28.*`; `LeftRail.tsx:75,111,112` → `s28.*`; `HelpButton.tsx:27-28` → `s28.a11y.floatingHelp`; `NotificationCenter.tsx:99` `item.tone` → `t('s28.toast.tone.'+item.tone)`; `RepoWikiView.tsx:1011` aria — `s28.wiki.copyPage`; `SecondaryViews.tsx:53,400,407,415` — `s28.*`; `Sidebar.tsx:761` «Task menu» → `s28.sidebar.taskMenu`; `ContextMeter.tsx:65-66` «Scroll to bottom» → `s28.context.scrollBottom`; `AutomationsView.tsx:131,230` Refresh/Sort → существующие/новые ключи; `RightDock.tsx:407` Close process logs → `s28.dock.closeLogs`; `PluginsPanel.tsx:153,156` title → i18n; `NetworkAndExtensionsPanels.tsx:76,92` → i18n; `SettingsLayout.tsx:133` «Application menu» уже i18n, проверить остальные.
> Ключи добавляются в том же W, где меняется строка (EN+RU одновременно); каркас `s28` создан в W1; W24 добирает остатки/whitelist (R-05).

### 4.9. Клавиатура, фокус, доступность (WCAG 2.2 AA)

**Карта клавиатуры:** все 23 `DEFAULT_SHORTCUTS` + F11 + Esc + Enter/Shift+Enter сохраняются (§2.8). Изменения:
1. **Ctrl+Shift+V:** если фокус в `input/textarea/contenteditable/[contenteditable]` — не перехватывать (пусть работает вставка без форматирования); вне полей — текущее поведение Preview. Пункт меню Edit → Paste and Match Style вызывает нативное действие Electron через **одобренный Bbotirovым аддитивный IPC** `edit:pasteAndMatchStyle` (`ipcMain.on('edit:pasteAndMatchStyle', e => e.sender.pasteAndMatchStyle())`; preload — новый метод, старые методы/каналы не меняются; clipboard-fallback отклонён, B-6) и не дублирует `execCommand('paste')`. Тест `s24 s26-c2-shortcuts` и новый тест на вставку.
2. **Глобальные сочетания не срабатывают при открытом `Modal`/`Sheet`**, кроме Esc и сочетаний самого слоя (проверка по стеку модалок). `Ctrl+Tab` не выходит из модалки. **Явные исключения (работают всегда; на каждое — тест):** `Ctrl+Shift+X` (stop), `Ctrl+W`, `F11`, `Shift+Shift`.
3. **Порядок Esc:** top-most modal/sheet → popover/menu → slash/@file → inline edit (rename) → plan-stop в composer (как сейчас). Esc всегда возвращает фокус на инициатор.
4. **Меню:** role=menu + role=menuitem; ↑↓/Home/End; Enter/Space; ArrowRight открывает подменю, ArrowLeft закрывает; Esc закрывает и возвращает фокус; Tab закрывает меню (или остаётся внутри по паттерну). Для `TitleBar` compact-меню — кнопка «Назад» к списку категорий. **Shift+F10/ContextMenu (R-20):** если фокус на элементе с собственным контекстным меню (строка задачи Sidebar и т.п.) — открывается его меню; иначе (вне input/выделения) — RadialQuickMenu; покрыть в `s28-shortcuts-parity`.
5. **Tabs:** role=tablist/tab, aria-selected, tabIndex=0 только у активного; стрелки ←/→, Home/End; tabpanel aria-labelledby. Применить к BrowserPanel, TerminalPanel, PreviewPanel, OfficePreview, Wiki tabs, Automations tabs, Extensions tabs.
6. **Toggle/Checkbox:** role=switch + aria-checked + aria-labelledby (существующий Toggle) — проверить все строки настроек; строку можно активировать кликом только по контролу (не по всей строке, чтобы не ломать выделение текста).
7. **Композер:** Tab идёт по toolbar; ↑↓ в slash/@file/effort; Ctrl+L фокус; сохранение черновика при Esc не требуется. Send disabled объясняется tooltip/aria-describedby.
8. **Фокус-кольцо:** `--focus-ring` 2px `--accent-text` (новый токен) + outline-offset 2px; не менять border-radius (убрать из `:where(...):focus-visible`); на светлых темах контраст ≥4.5. Видимо на всех интерактивных элементах, включая div с role=button (Sidebar task row после фикса семантики).

**ARIA / семантика:**
- `Modal/ModalShell` — единственный способ рисовать модалки; `Sheet` — для drawer's; все с `role=dialog`, `aria-modal=true`, `aria-labelledby`/`aria-label`, focus trap, inert, return focus. Исправить: `GlobalSearch` (мигрировать), `WorkspaceActions` (мигрировать), `AttachmentLightbox`/`RadialQuickMenu` (проверить trap/role/Esc), `Sidebar drawer`, `RightDock drawer`, `Settings nav drawer`, `Wiki drawers`, extension sheets/modals.
- `SettingsLayout` поиск: кнопка-хит не должна иметь `role=listitem`; контейнер `role=listbox` + `role=option` (aria-selected) или простой список кнопок; ↑↓/Enter.
- `Sidebar` (R-01, BLOCKER): task-row — не вкладывать `button`/`checkbox` в элемент с `role=button`. Обёртка — `role=listitem`; кнопка-заголовок с `data-testid="sidebar-task-<id>"` получает **явный `role="button"`** (неявная ARIA-роль нативной кнопки не удовлетворяет CSS-селектору `[role="button"]`), на неё переносятся `data-active` и весь видимый текст строки (title, «(copy)»); `⋯` и checkbox — соседние контролы. Селекторы s24 (`[data-testid^="sidebar-task-"][role="button"]`, `[data-active="true"]`, `hasText: '(copy)'` — 9 мест: 2332, 2494, 2502, 3070, 3108, 3115, 3118, 3143, 4174) продолжают находиться; проверить все E2E; риск зафиксирован в W5.
- `TaskHeader`: icon-btn с только `title` получают `aria-label`; чипы-статусы — `role=status`/`aria-live=polite` только для изменяемого статуса (не спамить); декоративные точки `aria-hidden`.
- `RightDock`: process-item — кнопка/role=button + tabIndex + Enter/Space; заголовки-аккордеоны — `aria-expanded` + `aria-controls`; resizer — separator с aria-valuenow.
- `TerminalPanel`: вкладки-кнопки без вложенных интерактивных (label и close — две соседние кнопки) с role=tab/tabIndex/стрелки; resizer — role=separator keyboard.
- `GlobalSearch`/`CommandPalette`: input role=combobox, aria-controls=listbox, aria-activedescendant на активный option; группы role=group с aria-label; disabled option aria-disabled.
- `Toast`: error → role=alert aria-live=assertive, а error с action/деталями — до закрытия / без действия — 8 с (info/success 4 с, action 6 с; пауза hover/focus, R-22); info/success → role=status polite; max 3 видимых + «Ещё» → NotificationCenter, закрытие 24px; `NotificationCenter` показывает переведённый tone.
- **«Скрыть ≠ размонтировать» (R-08):** свёрнутые/вторичные элементы (метрики StatusBar, token metrics, heatmap, секции RightDock) остаются в DOM внутри исходного testid-контейнера (`hidden`/`aria-expanded`/CSS); popover содержит копию-представление, а не оригинал; правило продублировано в §5.7.
- Landmarks: `header`, `nav` (LeftRail — `nav aria-label`, а не div), `main`, `aside` с aria-label, `footer` (StatusBar?). Headings h1→h2 без пропусков; Settings h1 22. **Сохранить `<aside>`-обёртки** навигации настроек и сайдбара (E2E использует `aside button` — 16 мест в 11 скриптах, R-02): менять роль/aria-label внутри можно, тег-обёртку не заменять.
- **Контраст (выполнимый гейт, R-04):** автоматический тест `s28ColorContrast.test.ts` (плюс не ослаблять `s25ColorTokens.test.ts`) проверяет 8 тем по **реальным парам использования**: (1) `text-primary`/`text-secondary` — на всех 5 поверхностях ≥4.5; (2) `text-muted` — на `bg-app/panel/container/raised/elevated` ≥4.5; (3) `text-faint` — **только** на `bg-app` и `bg-panel` (4.51–5.54) ≥4.5, на остальных поверхностях вместо него `--text-muted`; (4) `accent-text` на `bg-app` ≥4.5 (5.40–12.09); (5) `on-accent/accent`, `on-danger/danger` и `on-danger/danger-hover` ≥4.5 (5.64/5.15, 6.46/6.48); (6) семантика на своих dim-фонах: `ok/ok-dim` (4.59–8.23), `info/info-dim` (5.31–7.20), `warn/warn-dim` (5.70–7.39), `danger-text/danger-dim` (5.63 dark / 4.66 light — вместо `danger` 4.42 на dim в dark); (7) focus ring ≥3:1; (8) **WCAG 1.4.11:** `--border-control` ≥3:1 ко всем 5 поверхностям для input/select/checkbox/toggle-off; карточки остаются на `--border-subtle` (декоративные границы не в гейте). Никаких `#14140f` в компонентах, только токены. Исправить `--accent`→`--accent-text` в 55 местах `color: var(--accent)` (список — через grep при реализации), `.qv-btn-danger` (`--on-danger`), `.rw-btn-accent`/`.record-btn-keep` (`--on-accent`), `TaskHeader` worktree chip (accent-text на accent-dim или нейтральный), `rw-tag-chip/rw-tag/rw-toc-item/rw-status generating` и т.п.
- Target size: все интерактивные элементы ≥24×24 (icon-btn 28; close 24; в dense-таблицах 24), проверить 20/22px кнопки: `.changes-file-actions button`, `.file-card--chip .file-card-btn`, `.composer-queue-item button`, `subagent-open-window-btn` (20), `StatusBar` (22), `.scope-remove` extension (18), `.selection-clear`, `MessageActions` 24 (ok). Увеличить до 24 или padding-хит-зону.
- Reduced motion: `prefers-reduced-motion: reduce` → все transition/animation 0ms/1 итерация; убрать бесконечные декоративные (matrix blink только thinking, task dots только running, pet idle static, boot spinner → статичный индикатор, shimmer skeleton → статичный, typing dots → статичные, pulseDot → статичный). Проверить `pop-in` (120ms хардкод) через `--motion-fast`.
- Скрин-ридер: aria-live для сохранения настроек, загрузки, статуса; формы с label/for или aria-label; ошибки связаны aria-describedby; иконки-эмодзи скрыты; tooltip не единственный источник критичной информации.

### 4.10. Motion-правила и «меньше шума»

**Motion:**
- Только `opacity`, `transform`, `background-color`, `border-color`, `box-shadow`; не анимировать `width/height/top/left` (кроме ресайза, который следует за курсором без transition).
- Длительности: hover/press — `--transition-fast` 130ms / `--motion-fast` 140ms; popover/menu — 120–140ms ease-out (`pop-in` через токен); modal/sheet — `--motion-base` 160ms; drawer — `--motion-slow` 180ms; progress — linear.
- Без анимации появления контента при скролле/стриме (кроме курсора/thinking); без bounce/spring; без параллакса; без градиентных свечений.
- Бесконечные анимации допустимы только как индикатор активного процесса: спиннер загрузки, 3×3 точки running-задачи, пульс статуса connecting, thinking dots; всё остальное статично. В reduced-motion они становятся статичными/подписанными.
- Pet: idle — статичный кадр (уже); движение только при drag/running/waiting; карточки не анимируются при появлении (fade 140ms).

**«Меньше шума» (noise budget):**
- ≤1 accent fill на экран/секцию; ≤2 бейджа в одной строке; ≤1 primary кнопка в зоне; статусные цвета только для статусов (не для декора).
- Убрать дублирующие индикаторы: один статус задачи в TaskHeader (Ready/Running), агрегированный — в TitleBar pill, диагностика — в StatusBar (свернуть на <900); контекст — только в ContextMeter/попапе, не дублировать в StatusBar.
- Вторичные действия строк — icon-btn 28px, появляются на hover/focus-within, но всегда в DOM и доступны с клавиатуры; на touch/узких — всегда видны.
- Тексты-подсказки — максимум 1 строка под заголовком; длинные описания — в tooltip/expand.
- Убрать вложенные рамки: строка внутри карточки — без border, использует bg-raised/bg-hover.
- Иконки в трее/шапке — без подписей, но с tooltip; подписи только у primary/чипов состояния.
- Пустые состояния — одно на экран, не дублировать пустой текст и пустую иллюстрацию.
- **Persist UI-состояний (R-08/пропуск §4):** свёрнутость heatmap, секций RightDock, блока «Диагностика» StatusBar, token metrics — в `localStorage` под префиксом `skein.ui.*` (рендер-префы, без IPC и без новых settings-ключей/миграций); видимость секций дока по-прежнему в существующей настройке `taskRuntime.feed`. Свёрнутое остаётся в DOM («скрыть ≠ размонтировать», §5.7).

### 4.11. Панель расширения Browser Companion: что уже ок и точечные правки
**Решение Bbotirova (2026-12-18, B-4):** панель — только точечно (§4.11/W23) + обязательный тест синхронизации 10 ключевых hex с `tokens.css` bee-dark; полный редизайн панели не требуется.

**Уже ок (не трогать):**
- Всегда тёмная bee-dark палитра, совпадающая с `tokens.css` (`#10110e`, поверхности `#12130f/#171814/#1d1f1a/#23251f`, accent `#e6ce6a`, ok `#73cd94`, danger `#ff4d4f`); 44px topbar; 360px online; serif-ответы; mono-строки инструментов; композер radius 16 с жёлтой send; чипы scope; permission/confirm модалки; RU/EN словарь и `?e2e=1`; сохранены все старые id/testid.

**Точечные правки (W23, без смены стиля и без удаления testid):**
1. **Focus/ARIA шитов:** `openSheet` (`sidepanel.js:1478`) и `closeSheets` (1492) — добавить `role="dialog"`, `aria-modal="true"`, `aria-labelledby` на `section.sheet`; при открытии фокус на кнопку Close/первое поле, trap Tab внутри шита, при закрытии — возврат фокуса на кнопку topbar (Settings/History/Log/Open tabs); затемнить фон (`--scrim`) и закрывать по клику на backdrop (сейчас этого нет). Esc уже закрывает шиты (`sidepanel.js:2097-2105`).
2. **Focus/ARIA модалок permission/confirm:** `showConfirm` (1499) / `showPermission` (1522) — `aria-labelledby="permission-title/confirm-title"` + `aria-describedby` на описание/origin; focus trap; начальный фокус на `permission-deny`/`confirm-cancel` (безопасный выбор по умолчанию), возврат фокуса после ответа; Esc не должен silently разрешать действие (оставить обязательный ответ, но Esc переводит фокус на Deny и озвучивает подсказку).
3. **Target size:** `.scope-remove` (18×18, `sidepanel.css`) и `.selection-clear`/close-кнопки шитов — увеличить hit-area до 24×24 (или padding, не меняя визуальный размер); `.icon-btn.compact` 26 → 28px; проверить `.scope-chip` height 24 → 28 для комфортного тапа (topbar/чипы сохранить компактными).
4. **Доступность форм:** у полей standalone-агента (`agentBaseUrl, agentApiKey, agentModel`) уже есть label; добавить `aria-describedby` для `agentApiKey` hint (есть), `agentStatus` — role=status уже есть; `pairCode`/`pairPort` — aria-describedby на подсказки; ошибки `agent-status` — aria-live polite/assertive по тону.
5. **RU/EN первый кадр:** HTML содержит английские заглушки до `applyLanguage()` (`sidepanel.js:1036`), а `<html lang="en">` меняется только в JS. Добавить ранний inline/модульный вызов `applyLanguage()` до первого рендера (или скрыть текст до готовности), обновить `html lang` и `document.title` по выбранному языку; проверить, что все `aria-label` кнопок topbar/закрытий переводятся (сейчас часть подписей в HTML EN).
6. **Синхронизация токенов (обязательно, B-4):** панель использует собственные CSS-переменные (`--bg, --surface-*, --accent...`). Оставить (расширение не грузит tokens.css), но добавить в `sidepanel.css` комментарий-якорь «sync with ui/desktop/src/renderer/styles/tokens.css bee-dark» и **обязательный unit-тест** (`__tests__/s28ExtensionTokens.test.ts`) совпадения 10 ключевых hex (поверхности, акцент, ok/danger, текст) с `tokens.css` bee-dark; полный редизайн панели не нужен.
7. **Мелкие визуальные правки:** заголовки шитов 15px/600, body 13px; убрать дублирующие подписи; статус-пилюля в topbar — не более 1 строки с ellipsis (уже); `.task-card` — кнопка Stop 28px; `.tool-pill` — статус-иконка + имя, без переполнения; пустые `log/chats/tabs` — короткий EmptyState-текст (RU/EN) вместо пустого списка.
8. **Не менять:** структуру 4 шитов, все id/testid, `?e2e=1` API (`window.__skein`), логику `tabScopeCore`/safety/agentCore, всегда тёмную тему, размер 360px, порядок topbar-иконок (тесты s23/s23b/s23c).


## 5. Контракт паритета (нельзя менять/удалять)

**Главный принцип:** редизайн меняет представление, иерархию, тексты-значения и паттерны взаимодействия, но **не удаляет и не переименовывает** существующие контракты. Всё перечисленное ниже проверяется автоматически в W0/W27 и вручную в приёмке.

### 5.1. data-testid
- Базовая линия: **1145 вхождений в 108 .tsx** (1144 JSX-атрибута + 1 CSS-селектор `App.tsx:1122`), **954 уникальных строковых id**, **135 шаблонных** (template-literal testid) и **24 выражения** (тернарные/переменные), плюс 6 селекторов в .ts и 5 в global.css.
- **24 выражения-testid не покрываются regex-снимком** — они перечисляются в `docs/S28-UI-BASELINE.json` явно (`file:line` + возможные значения) и проверяются по местоположениям (R-26).
- **Старые id не удалять и не переименовывать.** Если элемент меняет разметку, testid остаётся на смысловом интерактивном элементе с той же ролью; для CSS-атрибутных селекторов роль должна быть **явной** (например, `[data-testid^="sidebar-task-"][role="button"]` — на кнопке-заголовке ставится явный `role="button"`; R-01).
- **Шаблонные id** сохраняют префиксы и формат: `settings-nav-<id>`, `sidebar-task-<id>`, `sidebar-workspace-<id>`, `left-rail-<id>`, `wiki-*`, `composer-*`, `automation-*`, `connector-*` и т.д.
- **Новые testid разрешены** (`attention-*`, `shortcuts-*`, `theme-card-<id>`, `theme-mode-toggle`, `sheet-*`, `s28-*`, testid меню workspace picker). Нельзя переиспользовать старый testid для другого действия.
- **Атрибутные селекторы E2E (W0, R-01):** в `S28-UI-BASELINE.json` снимается инвентарь CSS-атрибутных селекторов `[role=…]`, `[data-active]`, `[aria-*]`, `data-*`; каждый обязан продолжать находиться после каждого W (в т.ч. 9 selector-мест `[role="button"]` в `e2e-s24` и `[data-active="true"]`).
- **Текстовые/структурные локаторы E2E (W0, R-02):** снимается инвентарь по regex `hasText`, `getByText`, `getByRole({name})`, `locator('aside …')`, `innerText().includes(…)` (факт: 108 `hasText`, 34 `getByText/getByRole name`, 16 `aside button` в 11 скриптах) вместе с ключами i18n и хэшами их EN-значений, на которые опираются тесты. **Правило:** строки, на которые есть E2E-локатор, не меняются в EN-локали без одновременной правки теста в том же коммите (с тем же смыслом); `<aside>`-обёртки навигации настроек и сайдбара сохраняются; каждый W прогоняет E2E, содержащие затронутые строки/локаторы.
- Проверка: `scripts/s28-parity-check.mjs` (W0) снимает JSON-снимок (литералы + regex-паттерны шаблонов + 24 выражения + CSS/TS-селекторы + атрибутные и текстовые/структурные локаторы + `window.qoder.*`) и в W27 сравнивает: ни один старый id/локатор не исчез; количество вхождений не уменьшилось без явного документированного исключения (исключений быть не должно).

### 5.2. Шорткаты и клавиатура
- Все 23 id из `DEFAULT_SHORTCUTS` сохраняются с теми же defaultCombo и семантикой: `input.send` Enter; `input.focus` Ctrl+L; `nav.palette` Ctrl+K / Ctrl+Shift+P; `nav.settings` Ctrl+,; `nav.back` Ctrl+[; `nav.forward` Ctrl+]; `nav.cycleView` Ctrl+Tab; `nav.sidebar` Ctrl+B; `nav.rightDock` Ctrl+Alt+B; `tools.files` Ctrl+Alt+E; `tools.terminal` Ctrl+Shift+J; `tools.preview` Ctrl+Shift+V; `tools.browser` Ctrl+T (+Ctrl+Shift+B); `task.new` Ctrl+N; `task.switchModel` Ctrl+/; `task.search` Ctrl+Shift+F; `task.planMode` Shift+Tab; `task.stop` Ctrl+Shift+X; `task.compact` Ctrl+Shift+K; `system.quickNote` Ctrl+9; `system.appshot` Shift+Shift; `system.close` Ctrl+W; `help.shortcuts` ?.
- F11, Esc-слои, ↑↓/Enter в slash/@file/effort, ContextMenu/Shift+F10, Enter/Shift+Enter в композере, xterm Ctrl+K, Ctrl+Shift+P в терминале — сохраняются.
- Единственные изменения: (1) Ctrl+Shift+V не перехватывается в editable-полях (иначе ломается вставка); (2) Edit → Paste and Match Style реально выполняет свою функцию через одобренный аддитивный IPC `edit:pasteAndMatchStyle` (B-6); (3) добавляются новые клавиатурные паттерны для меню/табов/шитов; (4) Shift+F10/ContextMenu: приоритет у контекстного меню сфокусированного элемента (строка задачи Sidebar и т.п.), иначе — Radial (R-20); (5) при открытом Modal/Sheet глобальные сочетания не срабатывают, кроме Esc и явных исключений `Ctrl+Shift+X`, `Ctrl+W`, `F11`, `Shift+Shift` (на каждое — тест). Переназначение через Settings → Keyboard shortcuts продолжает работать; подсказки в UI читают overrides.
- Проверка: `s24 s26-c2-shortcuts`, `s26-a4-recovery`, `s16-4` palette/slash, новый тест `s28-shortcuts-parity` (покрывает приоритет Shift+F10/ContextMenu и исключения глобальных сочетаний).

### 5.3. IPC, preload, native API
- `ui/desktop/src/shared/ipc.ts` (1065 строк, ~294 канала) и `preload.ts` (835 строк): **ни один канал/метод `window.qoder.*` не удаляется и не переименовывается**, сигнатуры не ломаются. Допустимы только аддитивные поля/каналы. **Одобрено Bbotirovым (B-6):** аддитивный `edit:pasteAndMatchStyle` — `ipcMain.on('edit:pasteAndMatchStyle', e => e.sender.pasteAndMatchStyle())`; preload получает новый метод, старые методы/каналы не меняются; clipboard-fallback отклонён. Guard-скрипты `scripts/s28-*.mjs` и тесты `__tests__/s28*.test.ts` одобрены.
- W0 фиксирует список имён `window.qoder.*` из `preload.ts` в `S28-UI-BASELINE.json`; W27 сравнивает по именам программно (не глазами по `git diff`).
- Сохраняются все E2E-хуки: `window.qoder.app.isE2E`, `__skeinTest` (методы seed/addWorkspace/... в `App.tsx`), `QODER_E2E=1`, `?e2e=1` в расширении, `window.__skein`.
- Расширение: `manifest.json` permissions не расширяются без нужды; `pairingCore/safetyCore/agentCore/standalonePolicy/tabScopeCore` не меняются (кроме точечных UI-правок).

### 5.4. Меню, команды, действия
- TitleBar: File (New, Settings, Export Markdown при активной задаче, Close), Edit (Undo, Redo, Cut, Copy, Paste, Paste and Match Style, Delete, Select All), View (Reload, Force Reload, Zoom reset/in/out, Fullscreen), Help (Open Data Folder, About). Все пункты рабочие; добавлять новые — можно, удалять — нельзя.
- Нативные меню Electron: существующие пункты и акселераторы сохраняются; E2E `native-menus` (s24) должен остаться зелёным (он проверяет отсутствие удалённых ранее dead-пунктов и наличие Always on Top/Focus Goose Window).
- `quickActions.ts` (24 действия RadialQuickMenu), `promptSnippets.ts`, plugin entrypoints, slash-команды/скиллы/агенты, workspace actions, share/export, checkpoints, автоматизации — все действия и их обработчики сохраняются; никаких кнопок без действия (0 dead buttons).
- **Трей-меню (Electron Tray в `main.ts` / `qoderBridge/attentionHost.ts`: Show/Hide, New Task, Quit, close-to-tray) — вне скоупа редизайна, не трогать** (R-13).

### 5.5. i18n
- 2193 EN / 2237 RU ключей сохраняются; **ни один ключ не удаляется и не переименовывается** (значения существующих ключей можно менять — таблица §4.8). 44 RU-плюрала `_few/_many` сохраняются; новые ключи добавляются в EN и RU одновременно. **Каркас `i18n/s28.ts` + регистрация в `i18n/index.ts` + `__tests__/s28I18n.test.ts` создаются в W1 (R-05);** каждый W добавляет свои ключи EN+RU в том же коммите; W24 — свип остатков + whitelist + переименования значений. Существующие ключи групп `settings.groups.*` переиспользуются (значения меняются, новых group-ключей 0 — R-14); `nav.myAttention` и `settings.pages.myAttention` переименовываются синхронно (R-15); ошибки разделены `errorTitle/errorAction/errorSave` (R-17).
- Язык EN/RU, переключение через Settings → Appearance, немедленное применение i18n и `document.documentElement.lang` (`settingsStore.ts`) сохраняются.
- Динамические namespace-ключи (`settings.pages.*`, `palette.groups.*`, `s25.statusPill.*` и т.п.) должны иметь все значения; тест `s28I18n.test.ts` проверяет полноту EN/RU, отсутствие сырых литералов `aria-label/title/placeholder` (кроме whitelist) и отсутствие одинаковых EN/RU значений (кроме whitelist брендов/меню).

### 5.6. Темы и внешний вид
- 4 палитры × dark/light = 8 значений `html[data-theme]` сохраняются: `bee-dark/light, forest-dark/light, mint-dark/light, parchment-dark/light`; `data-font` (sans/serif/mono), `data-text-size` (small/medium/large), `data-content-width` (standard/wide/fluid), terminalTheme follow/dark/light, fileIcons qoder/seti — все опции работают. **Приёмка 8 схем (B-1):** авто-смоук всех 8 на каждом экране (переключение + контраст-тест + 0 console errors); полные скриншоты bee-dark и bee-light на каждом экране; forest/mint/parchment (dark+light) — на 4 ключевых экранах (Home, Chat, Settings→Appearance, RepoWiki); W26 не сокращать.
- Existing custom properties не переименовываются; новые — только аддитивно (`tokens.css`). Значения существующих `--accent` и т.д. не менять (иначе сломаются превью/семантика); для текста/фокуса вводится `--accent-text`, для текста на `--danger-dim` — `--danger-text`, для границ контролов — `--border-control` (≈3:1, WCAG 1.4.11; карточки остаются на `--border-subtle`). Светлые темы: иерархия держится на `--shadow-card` + `--border-subtle` + `--border-control`.
- Панель расширения остаётся всегда тёмной bee-dark (намеренное решение S23.1); 4 темы десктопа на неё не распространяются. Обязателен unit-тест синхронизации 10 ключевых hex панели с `tokens.css` bee-dark (B-4, W23).

### 5.7. Поведение и тесты
- Все функции сохраняются: shell/навигация, 7 view, чат/транскрипт, композер и все его меню/режимы, очередь, вложения, approvals/ask/plan/goal/budget, правый док и его 11 секций, Preview/Office/Canvas/Media, Terminal, Workspace Files, Browser, Settings 22 раздела, Automations, Extensions (5 табов), My Attention, RepoWiki, Pet, расширение (4 шита, standalone-агент, permission/confirm, tab scope).
- **«Скрыть ≠ размонтировать» (R-08):** свёрнутые/вторичные элементы остаются в DOM внутри исходного testid-контейнера (`hidden`/`aria-expanded`/CSS), а popover содержит **копию-представление**, а не оригинал. Явно для: StatusBar (метрики — потомки `status-bar`; `s26-g5-g2-g3` читает `status-bar-ttfb.innerText()`), Token metrics, heatmap (видимая по умолчанию, но тихая — B-2в), секций RightDock. Persist UI-состояний (свёрнутость) — в `localStorage` (`skein.ui.*`), не в settings; новых settings-ключей и миграций нет; существующие `taskRuntime.feed` и др. не меняются.
- **Строки/контейнеры с E2E-локаторами (R-02, B-2б):** меняются только вместе с тестом в том же коммите (с тем же смыслом проверки). EN-строки текстовых локаторов заморожены; `<aside>`-обёртки навигации настроек и сайдбара сохраняются; атрибутные селекторы (`[role=…]`, `[data-active]`, `[aria-*]`) и текстовые/структурные локаторы из baseline W0 остаются находимыми. Каждый W прогоняет релевантные E2E из минимального обязательного набора + полный регресс в W27.
- **Осознанные исключения поведения (зафиксированы явно):**
  1. `Ctrl+Shift+V` не перехватывается в editable-полях; Edit → Paste and Match Style работает через одобренный аддитивный IPC `edit:pasteAndMatchStyle` (F-01, B-6).
  2. **«Back to app» → последний активный экран/задачу** (не всегда New Task и не история навигации; fallback `new-task`) — осознанное изменение поведения по решению Bbotirova (вопрос 7, R-06). E2E-хелперы `backToApp()` (16 вызовов: s18/s21/s22/s24 и др.) ревизуются и при необходимости дополняются явным переходом на New Task **в том же коммите** W16.
  3. Глобальные сочетания при открытом Modal/Sheet не срабатывают, кроме Esc и исключений `Ctrl+Shift+X`, `Ctrl+W`, `F11`, `Shift+Shift`; Shift+F10/ContextMenu — приоритет контекстного меню сфокусированного элемента, иначе Radial (R-20).
  4. «Без воркспейса / No workspace» возвращён в picker как пункт меню (`aria-checked` при `null`) — сохранение функции снятия выбора (F-12/R-07).
- **SKIPPED-правило E2E (B-5, R-19):** для промежуточных W* SKIPPED screen-зависимого сценария при заблокированном рабочем столе допустим с явной записью в леджере. Для финального GOAL-DONE — один прогон screen-зависимых сценариев (`s16-3 H`, `s16-3-1 frames`, `s16-3-2 diffuse-frame`, `s22 B`, `s22c G`, `s24 pet-activity`) на разблокированном столе **или** письменный waiver Bbotirova в `docs/S28-UI-REPORT.md` со списком непрогнанного. `e2e-s23d-policy` **исключён из обязательного регресса** (пишет/чистит HKCU policy системного Chrome; запускать только с явного согласия Bbotirova). Обязательный регресс — 22 из 23 скриптов.
- Тесты не ослаблять: нельзя удалять/скипать проверки, менять ассерты на более слабые или подменять реальные проверки скриншотами. Допустимо обновлять селекторы/тексты/скриншоты под новое представление при сохранении смысла проверки и testid. Каждый W: минимальный обязательный набор E2E из своего шага + полный регресс (22 скрипта) в W27 (и ночной/финальный прогон).
- **Inline-стили (R-09):** правило touch-and-tokenize — в каждом затронутом компоненте inline-шрифты/радиусы/цвета заменяются токенами/классами; гейт — скрипт parity/style-gate: нет **новых** hex/дробных px/inline `fontSize` относительно baseline W0 (существующий долг заморожен и убывает в затронутых файлах; исключения — динамическая геометрия, xterm-темы, синхронизированная палитра превью).
- Никаких новых тяжёлых зависимостей: не добавлять UI-киты/иконки/анимационные библиотеки; использовать существующие React, zustand, lucide-react, i18next, CSS. Новые dev-зависимости не нужны (Playwright уже есть).
- Производительность: не ухудшать cold start/CPU/RAM бюджеты S27 (smoke-installed), не добавлять анимаций в idle; следить за bundle size (renderer). После Attention slot/Tooltip-обёрток — прогон `e2e-s20 perf-stream` (рендер на каждый токен стрима) в W8 и W10.

### 5.8. Что явно НЕ является контрактом (можно менять)
- Классы оформления (`.modal-backdrop`, `.rw-btn-accent`, `.titlebar-icon-btn` и т.п.), inline-стили, порядок секций/групп настроек (при сохранении маршрутов/testid), визуальная раскладка, тексты-значения i18n (по таблице §4.8), иконки Lucide (в пределах смысла), ширины/отступы, decorative helper-текст, свёрнутость UI-префов в `localStorage` (`skein.ui.*`).

---

## 6. План работ (под-смены)
**Правила:** один шаг = один логический коммит (или 2 атомарных коммита: код + тесты/скриншоты); перед началом шага — зелёный baseline; после шага — `typecheck` + `eslint --max-warnings 0` + затронутые unit/E2E из минимального обязательного набора; каждый шаг обратим через `git revert` (независимые шаги не смешивать). Оценка — агент-часы (без учёта ожидания CI/ревью). Все скриншоты «до/после» — `docs/shots/S28-*.png`, снимаются в изолированном temp-профиле с уборкой.

**Правила ревизии (R-02, R-05, R-09, R-10, R-19, B-5):**
- **i18n (R-05):** `i18n/s28.ts` (пустой каркас), регистрация в `i18n/index.ts` и `__tests__/s28I18n.test.ts` создаются в **W1**; каждый W добавляет свои ключи EN+RU в том же коммите; **W24** — только свип остатков, whitelist и переименования значений.
- **Touch-and-tokenize (R-09):** в каждом затронутом компоненте inline-шрифты/радиусы/цвета убираются в токены/классы; скрипт-гейт не допускает **новых** hex/дробных px/inline `fontSize` относительно baseline W0 (существующий долг заморожен; исключения — динамическая геометрия, xterm-темы, синхронизированная палитра превью).
- **E2E-набор (R-02/R-19):** каждый W прогоняет минимальный обязательный набор E2E, содержащий затронутые testid/атрибутные/текстовые/структурные локаторы; полный регресс — **22 из 23** скриптов (без `e2e-s23d-policy`, R-19/B-5) в W27 и ночной/финальный прогон. Промежуточные SKIPPED при заблокированном столе допустимы с явной записью; финальное правило — §5.7 и §7.1 п.3.
- **STOP-гейт W2.5 (R-10):** после W2.5 работа останавливается до ревью Bbotirovым скриншотов `docs/shots/S28-proto-*.png` (Home, Chat с Attention slot и стримингом, Settings→Appearance в bee-dark и bee-light, 1445×768). После утверждения эти экраны — **эталон для W5–W23**; правки по ревью идут из резервной строки R2. Без утверждённого эталона W3+ не начинаются.
- **Оценки:** 33 шага W + 2 строки резерва/прогонов; точечная сумма — **78.0 агент-часов**, диапазон **70–90 ч** (арифметика — после таблицы).

| Шаг | Оценка, ч | Файлы | Что меняется | Риски / откат | Проверка |
|---|---:|---|---|---|---|
| **W0. Baseline + guard-скрипты** | 2.5 | новые `scripts/s28-parity-check.mjs`, `scripts/s28-visual-shots.mjs` (или расширение существующих), `docs/S28-UI-BASELINE.json`, `docs/shots/S28-before-*.png` | Снять снимок: testid (литералы + шаблоны + **24 выражения явно: file:line + возможные значения**, R-26), **атрибутные селекторы E2E** (`[role=…]`, `[data-active]`, `[aria-*]`, `data-*`, R-01), **текстовые/структурные локаторы** (`hasText`, `getByText`, `getByRole name`, `locator('aside …')`, `innerText().includes`, R-02) с ключами i18n и хэшами EN-значений, список имён `window.qoder.*` из `preload.ts`, shortcuts/IPC/тем; baseline-скриншоты ключевых экранов в temp-профиле; команды проверок в `S28-UI-PROGRESS` | Риск: задеть user-data → только temp `--user-data-dir`, try/finally cleanup. Откат: revert W0 | скрипт проходит на текущем коде; baseline содержит 1145 testid / 24 выражения / атрибутные и текстовые локаторы / 2193 EN / 2237 RU / 23 shortcuts / `window.qoder.*`; git clean |
| **W1. Токены, контраст, focus + каркас i18n** | 2.5 | `styles/tokens.css`, `styles/global.css`, `__tests__/s28ColorContrast.test.ts`, `i18n/s28.ts` (пустой каркас), `i18n/index.ts`, `__tests__/s28I18n.test.ts` | Токены: `--accent-text`, `--focus-ring-color`, `--on-danger`, `--danger-hover`, `--danger-text`, `--border-control` (8 тем, ≥3.1:1, WCAG 1.4.11), `--space-7/8`, `--text-base/2xl`, `--radius-xs`, `--rail-w/--sidebar-w/--dock-w`, `--z-popover/--z-drawer`, `--hit-min`; шкала z-index §4.4.5 (маппинг 150/220/230/250/260/460); убрать `border-radius` из :focus-visible; `.qv-btn-danger` → `--on-danger`, `.rw-btn-accent/.record-btn-keep` → `--on-accent`; `color: var(--accent)` (55 мест) → `--accent-text`; focus ring 8 тем; **каркас `s28` + регистрация + тест полноты (R-05)** | Риск: визуальные сдвиги акцентов в light; откат: revert W1 (новые токены аддитивны). Проверить, что fill-кнопки остались на `--accent` | `vitest s25ColorTokens + s28ColorContrast + s28I18n`; typecheck/eslint; скриншоты appearance 8 тем |
| **W2a. Примитив Menu/useMenuKeyboard** | 2.0 | новый `components/ui/Menu.tsx` (или хук `useMenuKeyboard`), `styles/global.css`, `__tests__/s28Primitives.test.ts` (меню-часть) | `useMenuKeyboard/Menu`: role=menu/menuitem, ↑↓/Home/End, Enter/Space, Esc закрывает и возвращает фокус, ArrowRight/ArrowLeft подменю, клик-вне, `--z-popover`; подменю по клику/стрелкам, не только hover; без массового внедрения (потребители — в своих W) | Риск: конфликт с существующими обработчиками Esc/фокуса; откат: revert W2a | `vitest s28Primitives` (меню); typecheck/eslint |
| **W2b. Sheet, ErrorState, Toasts, Tooltip, типографика** | 2.0 | `components/ui/Modal.tsx`, новый `components/ui/Sheet.tsx`, новый `ErrorState.tsx`, `Toasts.tsx`, `Tooltip.tsx`, `EmptyState.tsx`, `LoadingState.tsx`, `styles/global.css`, `__tests__/s28Primitives.test.ts` | `Sheet` (drawer на ModalShell: trap/inert/Esc/return focus, `--z-drawer`); `ErrorState` (загрузка — `errorTitle`, действие — `errorAction`, сохранение — `errorSave`; Retry); Toasts (error role=alert; тайминги R-22: error с action/деталями — до закрытия, error без действия — 8 с, info/success 4 с, action 6 с; пауза hover/focus; max 3 + «Ещё»); Tooltip (inline-flex, aria-describedby); Empty/Loading; классы шкал типографики/радиусов; заголовки групп — sentence case 12px/600 muted (R-21) | Риск: сломать существующие модалки/тосты → unit-тесты + E2E s24 detail-polish/audit; откат: revert W2b | `vitest s28Primitives + polishF/p2Features`; typecheck/eslint |
| **W2.5. Визуальный эталон (STOP-гейт Bbotirova)** | 3.0 | `views/NewTaskView.tsx`, `views/ChatView.tsx` (Attention slot), `settings/SettingsPages.tsx` (Appearance), `styles/global.css` (прототип в рамках спеки), `docs/shots/S28-proto-*.png` | **R-10:** в приложении (temp-профиль) реализовать по спеке §4.3 Home (композер-центр, тихая видимая heatmap), Chat с Attention slot (**6 компонентов ChatView**) и стримингом, Settings→Appearance в **bee-dark и bee-light**; снять `S28-proto-{home,chat,settings}-{bee-dark,bee-light}.png` 1445×768; **СТОП — ревью Bbotirova**; после утверждения — эталон для W5–W23 | Риск: вкусовые расхождения → STOP до W3; откат: revert W2.5 после согласования правок; правки — из R2 | 4 PNG + визуальный чек-лист §7 (эталон), 0 console errors, смоук 8 тем; **явное утверждение Bbotirova (GO) до старта W3** |
| **W3. Унификация оверлеев** | 2.0 | `components/GlobalSearch.tsx`, `components/WorkspaceActions.tsx`, `components/media/AttachmentLightbox.tsx`, `components/RadialQuickMenu.tsx`, `components/CommandPalette.tsx`, `styles/global.css` | GlobalSearch → ModalShell (dialog/label/Esc/trap/inert); WorkspaceActions editor → ModalShell; проверить AttachmentLightbox/RadialQuickMenu (role/Esc/trap/return focus); CommandPalette — combobox/aria-activedescendant + строка загрузки источников; GlobalSearch — role=tablist/tab/aria-selected, aria-pressed, ext filter 28px/12px, отдельное error-состояние (`errorAction`) вместо EMPTY (F-33); GlobalSearch/WorkspaceActions error; z-index через шкалу §4.4.5; удалить самодельные modal-backdrop-обёртки; touch-and-tokenize | Риск: E2E s16-4 palette/search, s18 actions, s24 audit-regressions; откат: revert W3 | `e2e-s16-4` (palette/search-actions), `e2e-s18` actions, `e2e-s24` (s26-c1-palette, audit-regressions); axe/focus smoke |
| **W4. TitleBar, меню, шорткат-конфликт, boot splash** | 2.0 | `components/TitleBar.tsx`, `hooks/useGlobalShortcuts.ts`, `shared/ipc.ts`, `preload.ts`, `qoderBridge/registerBridge.ts` (или `main.ts`), `App.tsx`, `index.html`, `__tests__/shortcuts.test.ts`, `scripts/e2e-s24.mjs` (только если нужно обновить селектор при сохранении проверки) | i18n aria/подписи TitleBar; roving-фокус меню + role=menuitem; compact-меню «← Меню» (F-36); Ctrl+Shift+V не перехватывается в editable; Edit → Paste and Match Style через **одобренный аддитивный IPC** `edit:pasteAndMatchStyle` (`ipcMain.on('edit:pasteAndMatchStyle', e => e.sender.pasteAndMatchStyle())`, preload — новый метод, старые без изменений; clipboard-fallback отклонён — B-6); подсказки шорткатов из overrides в TitleBar/LeftRail/Tools; экспорт-тост через i18n; **boot splash**: язык из раннего localStorage/настройки с fallback navigator, `s28.boot.*`, чёрный фон сохранить (F-29) | Риск: IPC-регресс, конфликт шортката с Preview E2E; откат: revert W4; IPC только новый канал | `vitest shortcuts`; `e2e-s24` s26-c2-shortcuts/native-menus/j-p1-a11y; новый тест вставки Ctrl+Shift+V в композер; `e2e-s20` preview-tabs-esc; `e2e-s21` splash (сц.13) |
| **W5. Shell-навигация: LeftRail + Sidebar (R-01)** | 3.0 | `components/LeftRail.tsx`, `components/Sidebar.tsx`, `components/WorkspaceMenu.tsx`, `styles/global.css` | Rail 44px, nav landmark, i18n aria/badge, active-state sync; Sidebar: секции/отступы; **R-01 BLOCKER:** строка — контейнер `role=listitem`, кнопка-заголовок с `data-testid="sidebar-task-<id>"` и **явным `role="button"`**, на неё перенесены `data-active` и весь видимый текст строки (title, «(copy)»); `⋯`/checkbox — соседние контролы; resize keyboard+aria; Task menu i18n; EmptyState; bulk-bar; drawer через Sheet; заголовки групп sentence case 12px/600 muted; `<aside>`-обёртка сайдбара сохраняется; EN-строки с E2E-локаторами не менять без правки теста | Риск: селекторы `[data-testid^="sidebar-task-"][role="button"]`, `[data-active="true"]`, `hasText: '(copy)'` (9 мест e2e-s24: 2332, 2494, 2502, 3070, 3108, 3115, 3118, 3143, 4174), `sidebar-workspace-*`, s16-2/s24 s26-e1-e2; откат: revert W5 | `e2e-s16-2`, `e2e-s21` (snap/states), `e2e-s24` (j-p1-ui, s26-e1-e2-tasks-snippets, строки 2332…4174); keyboard smoke |
| **W6. TaskHeader, TaskContextMenu, статусы** | 2.0 | `components/TaskHeader.tsx`, `components/TaskContextMenu.tsx`, `components/TitleBarStatusPill.tsx`, `components/WorkspaceMenu.tsx`, `styles/global.css` | Группировка чипов/иконок, aria-label всем icon-btn, один accent, title tooltip + dblclick rename; TaskContextMenu — menuitem/фокус/стрелки через Menu; статус-пилюля — dialog-фокус/Esc; убрать дублирующие подписи; сохранить overflow и все testid; touch-and-tokenize | Риск: ширины 1180/1440, E2E s16-2/s20/s22a/s24; откат: revert W6 | `e2e-s24` (m-p1-ui, j-p1-ui, s26-a1), `e2e-s22` (worktree chip), `e2e-s18` branch; визуальный smoke 1445/1180 |
| **W7. New Task / Home** | 2.0 | `views/NewTaskView.tsx`, `components/HomeAgentSelector.tsx`, `styles/global.css` | Композер выше; **heatmap видимая по умолчанию, но тихая** (B-2в: ячейки 10px/gap 3, `--ok` через color-mix 15/35/60/85%, без карточки-обёртки, сводка 12px muted); доступная heatmap (role=img/aria-label/легенда/тултипы); сворачивание с запоминанием в `localStorage` (`skein.ui.*`), не settings; токены; i18n месяцев/alt/ошибок; hint из overrides; tools 2×2/4; пустые состояния; сохранить все testid/drop-zone; Home и New Task — обе точки входа | Риск: E2E s21 сц.0 newtask-карточки, s18 home-agents, s22 worktrees/appshot; откат: revert W7 | `e2e-s21` (0), `e2e-s18` home-agents, `e2e-s22` worktrees/appshot, `e2e-s24` pet-activity (home cards) |
| **W8. Транскрипт, tool-cards, SelectionQuickActions** | 2.0 | `components/transcript/*.tsx` (TranscriptView, MarkdownContent, ToolGroup, ToolMedia, SubagentCard, MessageActions, TurnSummary, TurnHooks, UserMessage, InlineSources, SelectionQuickActions, артефакты), `styles/global.css` | Шкала/отступы сообщений («тихий» транскрипт), свёрнутые tool-группы, ошибки/retry/resume, subagent card статусы/кнопки 28px, code/JSON/PPT/canvas карточки, i18n aria, EmptyState; **SelectionQuickActions → popover-примитив** (role=toolbar, клавиатура/focus/Esc, токены/z-index, 4 testid сохранены, R-13); touch-and-tokenize; не менять логику | Риск: много E2E на transcript (s16/s17/s18/s20/s24); откат: revert W8; только CSS/разметка без изменения данных | `e2e-s17` (long-chat/parallel/cancel), `e2e-s18` (branch/sources), `e2e-s20` (subagent-badges, preview-toolbar, **perf-stream**), `e2e-s24` (s26-a1/g2/g5, s26-h4-h5, selection-quote) |
| **W9a. Composer: меню «+», picker (с null), aria** | 2.0 | `components/Composer.tsx`, `components/composer/*.tsx`, `shared/models.ts` (только удалить использование EFFORT_LABELS в UI; сам экспорт сохранить), `styles/global.css` | Меню «+» в 3 **плоские** группы с заголовками (не подменю; подменю остаются только plugin/skill/snippets), подменю по клику/→, aria-haspopup/expanded, focus; **workspace picker-меню вместо цикла**: воркспейсы + «Добавить воркспейс…» + **«Без воркспейса / No workspace»** (`aria-checked` при `activeWorkspaceId===null`, R-07); testids кнопки `composer-workspace-picker` и меню — новые (R-07); aria-label Send/permission/model/effort через i18n; effort labels через t(); touch-and-tokenize | Риск: самый насыщенный E2E-поверхностью компонент (s16-4, s18, s24 slash-menu/b4/m-p1-ui/a4, s21 tokens); откат: revert W9a; не менять state-логику отправки/очереди | `e2e-s24` (slash-menu, m-p1-ui, s26-b4-skill-submenu, s26-a4-recovery), `e2e-s18` attachments/ppt, `e2e-s21` (9,11); vitest promptSnippets/s25SlashToken |
| **W9b. Composer: тулбар, футер, метрики** | 2.0 | `components/Composer.tsx`, `components/composer/ContextPopover.tsx`, `components/composer/ComposerTokenMetrics.tsx`, `components/ContextMeter.tsx`, `styles/global.css` | Тулбар/футер-иерархия, кнопки/чипы 28px; token metrics сворачиваемы (R-08: оригинал остаётся в DOM, popover — копия-представление; состояние в `localStorage`); queue chip; ContextMeter 24px; ContextPopover; touch-and-tokenize; сохранить все testid и логику | Риск: E2E s21 token metrics/context, s16-4 context-session, s24 context-window; откат: revert W9b | `e2e-s24` (m-p1-ui, s26-b4-skill-submenu, slash-menu), `e2e-s21` (9 tokens, 11 attachments), `e2e-s16-4` context-session, `e2e-s24` context-window |
| **W10a. Attention slot (6 компонентов ChatView)** | 2.0 | `views/ChatView.tsx`, `components/ApprovalBanner.tsx`, `components/PlanCard.tsx`, `components/GoalEditor.tsx`, `components/TodoPlanPanel.tsx`, `components/ChangesPanel.tsx`, `components/BackgroundTasksPill.tsx`, `components/SkillSuggestionCard.tsx`, `components/SessionBudgetChip.tsx`, `styles/global.css` | **Attention slot = только 6 компонентов ChatView** (TodoPlanPanel, ChangesPanel, PlanCard, ApprovalBanner, BackgroundTasksPill, SkillSuggestionCard; `ChatView.tsx:237-243`, R-03) — один «лоток», приоритет Approval → PlanCard → Todo/Changes (компактные полосы) → BackgroundTasksPill → SkillSuggestionCard; раскрыт максимум 1 тяжёлый; свёрнутые остаются в DOM (R-08); **AskUserModal остаётся модалкой** (визуально согласовать со слотом), **ComputerUseBannerSurface (отдельное окно) и RecordControlsBar (App-уровень) — вне слота**, их файлы не входят; `GoalEditor`/`SessionBudgetChip` в списке файлов — только согласование стиля/токенов вне слота; i18n aria; действия-ошибки — `errorAction`; Esc закрывает/снимает фокус, но не отвечает; touch-and-tokenize | Риск: approval/plan/context E2E (s16-4 plan/goal/diff, s24 goal-loop/audit, s18 archive, s16-3 checkpoints, s22c H record без переноса); откат: revert W10a; порядок DOM/условный рендер testid не ломать | `e2e-s16-4` (plan-mode, goal-mode, diff-review, context-session), `e2e-s24` (goal-loop, agent-power-ask, s26-a3-budget, s26-h8-bg-pill, s26-g2), `e2e-s22c` H record (регресс), `e2e-s20` **perf-stream** |
| **W10b. Chat empty + StatusBar** | 2.0 | `views/ChatView.tsx`, `components/StatusBar.tsx`, `styles/global.css` | Chat без задачи — EmptyState с CTA (`s28.chat.emptyTitle/emptyHint/emptyCta` → new-task, Ctrl+L) вместо голого текста (F-13), сохранить `chat-drop-zone`/`chat-boot-loading`; StatusBar: строка 26px, 12px, модель + context%; вторичные метрики (TTFB/латентность) — popover «Диагностика» как **копия-представление**, оригинальные элементы остаются в DOM внутри `status-bar` (R-08; `status-bar-ttfb` — потомок `status-bar`); кнопка экспорта 24px; на <900 сворачивать; состояние — в `localStorage`; touch-and-tokenize | Риск: `s26-g5-g2-g3` читает `status-bar-ttfb.innerText()` — потомок `status-bar` обязателен; откат: revert W10b | `e2e-s24` (s26-g5-g2-g3, goal-loop, agent-power-ask), `e2e-s16-4` context-session, `e2e-s21` (boot/loading), `e2e-s20` **perf-stream** |
| **W11. RightDock + DockSections** | 2.0 | `components/RightDock.tsx`, `components/dock/DockSections.tsx`, `styles/global.css` | Sticky header/counts; порядок Attention/Context; аккордеоны с aria-expanded/controls; **свёрнутые секции остаются в DOM** (R-08); persist свёрнутости — `localStorage` (`skein.ui.*`), видимость секций — существующие `taskRuntime.feed` (новых settings-ключей нет); process-item keyboard; resizer keyboard+aria; drawer через Sheet; EmptyState Sources/Web; кнопки 24–28px; сохранить все секции/testid | Риск: s18 recap-visibility, s16-3 F processes, s22a side tasks, s24 pet-activity/s26-d1; откат: revert W11 | `e2e-s18` recap-visibility, `e2e-s16-3` processes, `e2e-s22` sideTasks, `e2e-s24` (process-manager, s26-d1, pet-activity) |
| **W12. Preview + FileCard/FileMenu + Lightbox** | 2.0 | `components/dock/PreviewPanel.tsx`, `components/files/FileCard.tsx`, `components/FileContextMenu.tsx`, `components/media/AttachmentLightbox.tsx`, `styles/global.css` | Meta/toolbar/tabs иерархия, toolbar 28px, меню через Menu primitive, состояния (loading/error/too-large/changed) через ErrorState/EmptyState, i18n aria, target 24+; Lightbox — ModalShell/проверка trap/Esc/return (z-modal 400); touch-and-tokenize; сохранить до 5 вкладок, все testid, sandbox | Риск: s20 preview-*/file-card-menu, s21 lightbox, s16-4 markdown; откат: revert W12 | `e2e-s20` (preview-image/video/pdf-md-code/tabs-esc/file-actions/file-card-menu/preview-toolbar), `e2e-s21` (11), `e2e-s18` attachments+ |
| **W13. OfficePreview + Canvas + Media** | 1.5 | `components/dock/OfficePreview.tsx`, `components/dock/ImageAnnotator.tsx`, `components/media/InlineVideoPlayer.tsx`, `styles/global.css` | Токены для checkerboard/фонов (убрать жёсткие hex, F-40), таблицы/табы Office 28px, кнопки/aria 24+, error/too-large состояния, холст-тулбар 28px, видео-контролы aria-label, i18n; touch-and-tokenize; логика не меняется | Риск: s22b D/F, s21 inline video; откат: revert W13 | `e2e-s22b` (D, F), `e2e-s21` (10); vitest lightbox store |
| **W14. Terminal + WorkspaceFiles + SideTaskTabs/SubagentWindow** | 2.0 | `components/TerminalPanel.tsx`, `components/WorkspaceFilesPanel.tsx`, `components/SideTaskTabs.tsx`, `components/SubagentWindowSurface.tsx`, `styles/global.css` | Вкладки terminal как кнопки/role=tab+стрелки+tabIndex, resizer keyboard, history-menu; files panel header/rows/actions/target; side-task tabs/empty; **SubagentWindowSurface** (отдельное окно, 7 testid) controls/aria/EmptyState; i18n; testid сохранить; **трей-меню не трогать** (§5.4); touch-and-tokenize | Риск: s16-3-3 terminal/files, s22a sideTasks, s26 subagent-window, smoke ConPTY; откат: revert W14 | `e2e-s16-3-3` (files/terminal), `e2e-s22` (sideTasks), `e2e-s24` (subagent-window, s26-g6-e5-e4); smoke-installed ConPTY (позже) |
| **W15. BrowserPanel** | 1.5 | `components/dock/BrowserPanel.tsx`, `styles/global.css` | 3-row chrome, URL input, tabs role=tab+стрелки, downloads/overflow menus, EmptyState newtab/error, target sizes, i18n; не менять WebContentsView/logic, сохранить testid; touch-and-tokenize | Риск: s21 browser-* (8 сценариев); откат: revert W15 | `e2e-s21` (0–7, 12), `e2e-s16-3-3` tools; визуальный smoke 1180/1440/темы |
| **W16. Settings shell + примитивы страниц** | 2.0 | `settings/SettingsLayout.tsx`, `settings/SettingsPages.tsx` (только шапки/структура), `settings/SettingsPrimitives.tsx`, `settings/settingsSearch.ts` (если нужно), `styles/global.css` | Перегруппировка 5 групп (§4.2) с **переиспользованием существующих `settings.groups.{account,management,extensions,coding,other}`** и сменой только значений (R-14, новых group-ключей 0); **Back to app → последний активный экран/задача** (не New Task и не история; fallback `new-task`; B-7/R-06; оба обработчика `SettingsLayout.tsx:150-160 и 266-275`); поиск: hits как кнопки/option + ↑↓/Esc/aria, `role=listbox/option`, без `role=listitem` на кнопке; snap-drawer через Sheet; SettingsPageHeader h1 22 без !important; SettingRow/Section; aria-current; `<aside>`-обёртка nav сохраняется (E2E `aside button`); заголовки групп sentence case 12px/600 muted; строки с E2E-локаторами менять только вместе с тестом; touch-and-tokenize | Риск: s16-2/s24 j-p1-settings/deadSettings/search; `backToApp()`-хелперы (16 вызовов) — ревизия в том же коммите; откат: revert W16 | `e2e-s16-2` (settings), `e2e-s24` (j-p1-settings, j-p1-a11y); ревизия `backToApp()` в E2E-хелперах s18/s21/s22/s24 + при необходимости явный переход на New Task в том же коммите; vitest s25SettingsSearch/s25SettingsSave |
| **W17. Settings core pages** | 2.0 | `settings/SettingsPages.tsx` (profile/general/appearance/models-хедер), `settings/VoiceAndAttentionPanels.tsx`, `settings/TaskRuntimeSettingsPanel.tsx`, `settings/SettingsPrimitives.tsx` | Единые заголовки/карточки/отступы; Appearance — aria-pressed, testids `theme-card-<id>`, `theme-mode-toggle`, палитра превью через CSS-переменные/синхронный словарь с тестом (F-42); Keyboard shortcuts — i18n всех строк + новые testid (`shortcuts-panel/search`, `shortcut-row-<id>`, `shortcut-record-<id>`, `shortcut-reset-<id>`), запись/конфликт/сброс; MyAttention settings; TaskRuntime — строки/aria; General/Profile — кнопки 28–32px, i18n; сохранить id/логику; touch-and-tokenize | Риск: s24 j-p1-settings/j-p1-a11y, s16-2; откат: revert W17 | `e2e-s24` (j-p1-settings, j-p1-a11y, s26-f3-p2, detail-polish), `e2e-s16-2` settings; vitest settingsConsumers/shortcuts |
| **W18. Settings: Models, Memory/Rules, Hooks, Agent** | 2.0 | `settings/SettingsPages.tsx` (models), `components/modals/ManageModelsModal.tsx`, `components/modals/AddModelModal.tsx`, `components/modals/ContextWindowField.tsx`, `settings/KnowledgeSettingsPanels.tsx`, `components/HooksPanels.tsx` | Models row/empty/error состояния, кнопки/aria, диалоги через Modal; Memory/Rules — заголовки/секции/кнопки/empty/error, source; Hooks — строки/статусы/формы/testid; Agent — engine card/subagent rows; все testid/логика сохраняются, i18n; touch-and-tokenize | Риск: s17-models, s24 capabilities/k-p1-tools/user-hooks/s26-d1/d2-d3/parity-gaps; откат: revert W18 | `e2e-s17-models`, `e2e-s24` (capabilities, k-p1-tools, user-hooks, s26-d1-memory-source, s26-d2-d3-rules-skills, parity-gaps) |
| **W19a. Settings: Permissions, Computer use/Connector, Browser, Network, Extensions** | 2.0 | `settings/PermissionsSettingsPanel.tsx`, `settings/ComputerUseSettingsPanel.tsx`, `settings/BrowserConnectorSettingsSection.tsx`, `settings/BuiltInBrowserSettingsPanel.tsx`, `settings/NetworkAndExtensionsPanels.tsx`, `settings/WebSearchSettingsSection.tsx`, `styles/global.css` | Единые секции/строки, кнопки 28–32px, empty/loading/error, i18n aria/hardcoded (Proxy mode/URL), connector-карточки, OAuth-панели, таблицы; ошибки действий — `errorAction`, сохранения — `errorSave`; не менять логику/каналы/testid; touch-and-tokenize | Риск: s24 permissions-page/deadSettings, s16-3 B, s23 settings, s26-d2-d3; откат: revert W19a | `e2e-s24` (permissions-page, j-p1-settings, deadSettings, s26-d2-d3), `e2e-s16-3` B, `e2e-s23` settings |
| **W19b. Settings: Git/Worktrees/Index/Security, Archived, Pet** | 2.0 | `settings/CodingAndDevicesPanels.tsx`, `settings/ArchivedSettingsPanel.tsx`, `settings/DesktopPetSettingsPanel.tsx`, `styles/global.css` | Единые секции/строки, кнопки 28–32px, empty/loading/error, таблицы/статусы, i18n aria, target size; не менять логику/каналы/testid; touch-and-tokenize | Риск: s22 worktrees, s18 archive, s22d J, s24 pet-window, s16-3 B; откат: revert W19b | `e2e-s24` (j-p1-settings, pet-window), `e2e-s22` worktrees, `e2e-s18` archive, `e2e-s22d` J, `e2e-s16-3` B |
| **W20. Views: Automations, Extensions, MyAttention, Plugins/MCP** | 2.0 | `views/AutomationsView.tsx`, `views/SecondaryViews.tsx`, `components/PluginsPanel.tsx`, `components/McpConnectorsPanel.tsx` | Заголовки/табы/тулбары/карточки/пустые состояния; **MyAttention — полная локализация + новые testid** (`attention-view`, `attention-tab-now/history`, `attention-item`, `attention-open`, `attention-search`, `attention-refresh`, F-21/F-35); Extensions tabs — EmptyState/LoadingState, кнопки 28–32, i18n; MCP OAuth/панели; Automations — карточки/история/empty; сохранить все testid; touch-and-tokenize | Риск: s16-3 A, s22c I/OAuth, s24 automation-runs/s26-e1-e2/s26-d2-d3, s16-2 attention; откат: revert W20 | `e2e-s24` (automation-runs, s26-e1-e2-tasks-snippets, s26-d2-d3), `e2e-s16-3` A/B, `e2e-s16-2` (settings/skills/memory/todo/ask) |
| **W21. RepoWiki** | 2.0 | `views/RepoWikiView.tsx`, `styles/global.css` | 3-pane/2-col layout, header/tabs 32px, drawers через Sheet, кнопки/aria/target, `qw-btn→qv-btn`, Copy i18n/title, empty/loading/error, токены; сохранить все wiki-* testid и генерацию/логику; touch-and-tokenize | Риск: s22d M2 (80+ testid), узкий режим <1400; откат: revert W21 | `e2e-s22d` M2 (полный сценарий + скриншоты) |
| **W22. Pet + прочие модалки/оверлеи** | 1.5 | `pet/PetSurface.tsx`, `components/modals/CoreModals.tsx`, `components/modals/CheckpointsModal.tsx`, `components/modals/AskUserModal.tsx`, `components/modals/ShareDialog.tsx`, `components/SitesModal.tsx`, `components/RadialQuickMenu.tsx` | Кнопки/строки/empty/error, ModalShell для Workspace/Automation/QuickNotes/About, Checkpoints, AskUser (визуально согласовать со слотом; модалка остаётся), Share, Sites; Radial focus/Esc; Pet карточки/кнопки 24–28, i18n aria; не менять логику/контракты; touch-and-tokenize | Риск: s16-4, s18 share/actions, s24 s26-e6-sites/radial/pet-window, s16-3 checkpoints; откат: revert W22 | `e2e-s16-4`, `e2e-s18` share/actions, `e2e-s24` (s26-e6-sites, radial-menu, pet-window, audit-regressions), `e2e-s16-3` checkpoints |
| **W23. Browser Companion sidepanel** | 1.5 | `resources/browser-companion/extension/sidepanel.html`, `sidepanel.css`, `sidepanel.js`, новый `__tests__/s28ExtensionTokens.test.ts` (+ `scripts/build-browser-companion.mjs` — без смены логики) | Точечно §4.11: role=dialog/aria-modal/labelledby для шитов; focus trap/return focus/backdrop; permission/confirm initial focus и aria; target sizes 24; RU/EN первого кадра/lang; EmptyState строки log/chats/tabs; **обязательный тест синхронизации 10 ключевых hex с `tokens.css` bee-dark (B-4)** + якорный комментарий в `sidepanel.css`; без смены палитры/структуры/testid | Риск: e2e-s23/s23b/s23c (mock/real extension), dist пересобирается `build-browser-companion`; откат: revert W23 + пересборка dist; `e2e-s23d-policy` не обязателен | `vitest s28ExtensionTokens`; `e2e-s23`, `e2e-s23b`, `e2e-s23c`; проверить dist/BUILD.json |
| **W24. i18n-свип остатков + whitelist + переименования** | 1.5 | `i18n/s28.ts`, `i18n/index.ts`, все файлы с оставшимися хардкодами из §4.8, `__tests__/s28I18n.test.ts` | Каркас `s28` уже создан в W1, ключи каждого W уже добавлены в его коммите (R-05); W24 — свип остатков + whitelist брендов/меню + переименования значений §4.8 (включая синхронные `nav.myAttention`/`settings.pages.myAttention`, R-15, и значения `settings.groups.*`, R-14); `errorAction/errorSave`; ShortcutsHelp/KeyboardShortcuts/Panel labels; MyAttention/Notification tone; проверить множественные формы | Риск: пропуск ключа/опечатка → тест полноты EN/RU + whitelist; откат: revert W24 (ключи только добавлены) | `vitest s28I18n + существующие i18n/UI-тесты`; `e2e-s24` s26-f8-i18n-tails/detail-polish + RU-скриншоты; grep на literal aria/title/placeholder = 0 (кроме whitelist) |
| **W25. A11y и клавиатурный аудит** | 2.0 | все затронутые TSX/CSS + `ui/Modal.tsx`/`Sheet`/`Menu`; `__tests__/s28A11y.test.ts` (если нужен) | (R-18: до визуальной QA) Пройти Tab/Shift+Tab/стрелки/Esc по всем экранам; focus-visible во всех 8 темах; modal/sheet trap/inert/return; **target size ≥24**; aria-roles/labels; live regions; reduced motion (0ms, статичные индикаторы); keyboard shortcuts не конфликтуют; **приоритет Shift+F10/ContextMenu** (R-20) и исключения глобальных сочетаний — тест `s28-shortcuts-parity` | Риск: правки после W25 — повторный прогон затронутых E2E; откат: revert W25 | Playwright keyboard smoke (или ручной чек-лист + axe, если доступен без новых зависимостей); `s28ColorContrast`; `s24 j-p1-a11y`; reduced-motion скриншоты; `s28-shortcuts-parity` |
| **W26. Визуальная QA: 8 тем, адаптив, финальные скриншоты** | 2.0 | `docs/shots/S28-*.png`, при необходимости точечные CSS-правки; `scripts/s28-visual-shots.mjs` | (R-18: после a11y-аудита) Снять «после» по матрице §7: **bee-dark и bee-light полностью на каждом экране; forest/mint/parchment (dark+light) — на 4 ключевых (Home, Chat, Settings→Appearance, RepoWiki)**; авто-смоук всех 8 на каждом экране (переключение + контраст-тест + 0 console errors); **≥1180×720 — пиксельное качество (1445×768, 1180×720); 560–1179 — функциональный smoke (960×700, 640×700, 560×560): нет overflow, все действия достижимы через drawer/overflow, ничего не перекрыто, фокус работает** (B-3); RU/EN; исправить найденные дефекты (особое внимание bee-light/mint-light) | Риск: флейки скриншотов/DPI → фиксированный zoom, temp-профиль; откат: точечные правки revert | скрипт скриншотов exit 0; визуальный чек-лист §7; contrast/theme smoke; 0 console errors; сверка с утверждённым эталоном W2.5 |
| **W27. Финальный регресс, guard-тесты, отчёт** | 5.0 | `scripts/s28-parity-check.mjs`, `scripts/e2e-*.mjs` (только при необходимости поддержать новые селекторы без ослабления), `docs/S28-UI-REPORT.md`, `docs/S28-UI-PROGRESS.md`, `DEAD-BUTTONS-AUDIT.md`, `STATUS.md` | Запустить parity-check (testid + 24 выражения + атрибутные/текстовые/структурные локаторы + shortcuts/IPC/i18n/темы), typecheck/eslint/vitest/build, **полный E2E-регресс 22 из 23 скриптов (все, кроме `e2e-s23d-policy`, R-19/B-5)**; screen-зависимые сценарии (`s16-3 H`, `s16-3-1 frames`, `s16-3-2 diffuse-frame`, `s22 B`, `s22c G`, `s24 pet-activity`) — один прогон на разблокированном столе **или** письменный waiver Bbotirova в `S28-UI-REPORT.md` (B-5); smoke-installed при возможности; проверить 0 dead buttons; обновить документацию/скриншоты; зафиксировать GOAL-DONE | Риск: флейки длинных E2E/заблокированный экран; промежуточные SKIPPED допустимы с явной записью, финальное правило — выше; перезапускать упавшие на известных флейках; откат не требуется, только финальный коммит | Все гейты §7.1 (15) зелёные; git status clean; отчёт с реальными цифрами/логами/waiver (если был) |
| **R1. E2E-прогоны по шагам** | 6.0 | — | Распределённые прогоны минимальных наборов E2E и перезапуски по шагам W0–W26 (сверх времени проверок в строках шагов; R-09) | Не тратить на новые фичи | Учитывается по факту в леджере |
| **R2. Резерв: правки эталона после STOP W2.5 и флейки** | 2.5 | — | Правки утверждённого эталона Home/Chat/Appearance по ревью Bbotirova до W3; непредвиденные флейки длинных E2E (R-10) | Использовать только по факту | — |

**Арифметика оценки:** 33 шага W (W0–W27 с разбиениями W2a/W2b, W2.5, W9a/W9b, W10a/W10b, W19a/W19b) = **69.5 ч**; R1 (E2E-прогоны по шагам) = **6.0 ч**; R2 (резерв правок эталона и флейков) = **2.5 ч**; **итого 78.0 агент-часов**. Диапазон **70–90 ч**: оптимистично ~70 (без переделок ревью и флейков), точечно **78.0**, пессимистично 90 (1–2 итерации ревью, скриншот-флейки, перезапуски s24/s23b). Сумма проверена скриптом при самопроверке (см. docs/S28-UI-PROGRESS.md).

**Критический путь и порядок:** W0 → W1 → W2a → W2b → **W2.5 (STOP/ревью Bbotirova)** → W3 → W4 → W5 → W9a → W9b → W10a → W10b → W16 → W24 → W25 → W26 → W27; визуальные W6–W23 после утверждения эталона W2.5 можно вести параллельно, если файлы не пересекаются (W17–W19b делят настройки/CSS и W18/W19a/W19b — не параллелить без координации). **W25 = a11y/keyboard, W26 = визуальная QA и финальные скриншоты** (R-18). W24 после R-05 сокращён до свипа остатков (1.5 ч).

---

## 7. Чек-лист приёмки

### 7.1. Глобальные гейты (все обязательны; FAIL = не принято)
1. **Сборка/типы/линт:** `pnpm run typecheck` — 0; `pnpm exec eslint "src/**/*.{ts,tsx}" --max-warnings 0 --no-warn-ignored` — 0 ошибок/0 предупреждений; `pnpm run build` (main/preload/renderer) — exit 0; `pnpm run build:browser-companion` — exit 0.
2. **Unit:** `pnpm run test:run` — все ранее зелёные файлы/тесты зелёные; допустимы только ранее существовавшие skipped (19) + новые тесты; ни один старый тест не удалён и не ослаблен; добавленные `s28*` тесты (`s28ColorContrast`, `s28I18n`, `s28Primitives`, `s28ExtensionTokens`, shortcuts/parity и др.) зелёные.
3. **E2E-регресс (B-5/R-19):** обязательный полный регресс — **22 из 23 скриптов** `scripts/e2e-*.mjs` (все, кроме `e2e-s23d-policy`, который пишет/чистит HKCU policy системного Chrome и запускается только с явного согласия Bbotirova), включая `s16…s24`, `s23/s23b/s23c`, `s22-all`; 0 `console.error`/`pageerror`; 0 остаточных `goose.exe`/PTY; временные каталоги убраны. **Промежуточные W*:** SKIPPED screen-зависимого сценария при заблокированном столе допустим с явной записью в леджере. **Финальный GOAL-DONE:** один прогон screen-зависимых сценариев (`s16-3 H`, `s16-3-1 frames`, `s16-3-2 diffuse-frame`, `s22 B`, `s22c G`, `s24 pet-activity`) на разблокированном столе **или** письменный waiver Bbotirova в `docs/S28-UI-REPORT.md` со списком непрогнанного; сценарии не удаляются и не ослабляются.
4. **Паритет локаторов (R-01/R-02/R-26):** `s28-parity-check` PASS: ни один из 954 уникальных строковых id, шаблонных префиксов и **24 выражений-testid** (явно перечисленных в baseline) не исчез; счётчик `data-testid` в .tsx ≥1145 (с учётом добавленных); старые testid не переименованы/не переиспользованы; **атрибутные селекторы** (`[role=…]`, `[data-active]`, `[aria-*]`, `data-*`) из baseline находятся (включая 9 мест `[role="button"]` строк задач в s24); **текстовые/структурные локаторы** (`hasText`, `getByText`, `getByRole name`, `aside button`, `innerText().includes`) из baseline находятся; `<aside>`-обёртки сохранены; EN-строки с E2E-локаторами не изменены без одновременной правки теста в том же коммите.
5. **Паритет шорткатов:** все 23 `DEFAULT_SHORTCUTS` с прежними defaultCombo; переназначение работает; подсказки в UI отражают overrides; Ctrl+Shift+V в поле вставки не открывает Preview; Edit → Paste and Match Style работает; приоритет Shift+F10/ContextMenu (меню элемента → иначе Radial, R-20) и исключения глобальных сочетаний при открытом Modal/Sheet (`Ctrl+Shift+X`, `Ctrl+W`, `F11`, `Shift+Shift`) покрыты `s28-shortcuts-parity`; `s26-c2-shortcuts` и новый тест вставки зелёные.
6. **Паритет IPC/меню:** `git diff` по `shared/ipc.ts`/`preload.ts` не содержит удалённых/переименованных каналов/методов; новые — только одобренные аддитивные (`edit:pasteAndMatchStyle`); список имён `window.qoder.*` из baseline W0 не изменился; `native-menus` зелёный; трей-меню не тронуто; `quickActions` (24), snippets, slash-команды, plugin entrypoints, workspace actions работают.
7. **i18n:** ни один из 2193 EN / 2237 RU ключей не удалён; каркас `s28` создан в W1, ключи добавлялись каждым W в его коммите, W24 — свип остатков (R-05); все новые ключи есть в EN и RU; нет отсутствующих значений; `s28I18n` PASS; literal `aria-label/title/placeholder` в UI-коде — только whitelist (бренды/меню File/Edit/View/Help/тех. примеры); MyAttention/Shortcuts/Panel полностью RU/EN; `nav.myAttention` и `settings.pages.myAttention` синхронизированы (R-15); ключи групп — существующие `settings.groups.*` (R-14); `errorTitle/errorAction/errorSave` разделены (R-17); переключение языка применяется без перезагрузки и меняет `document.documentElement.lang`.
8. **Темы, контраст и стили (R-04/R-09):** `s28ColorContrast` PASS для всех 8 `data-theme` по выполнимой матрице §4.9: text-primary/secondary на всех 5 поверхностях ≥4.5; text-muted на app/panel/container/raised/elevated ≥4.5; text-faint только на bg-app/bg-panel ≥4.5; accent-text ≥4.5; on-accent/accent, on-danger/danger и danger-hover ≥4.5; ok/info/warn/danger-text на своих dim-фонах ≥4.5; focus ring ≥3:1; `--border-control` ≥3:1 ко всем 5 поверхностям для input/select/checkbox/toggle-off (WCAG 1.4.11), карточки остаются тихими; нет новых hex/rgba/дробных px/inline `fontSize` относительно baseline W0 (кроме xterm-тем и синхронизированной палитры превью); тест синхронизации 10 hex расширения PASS; 8 схем переключаются; light-темы читаемы за счёт теней/границ/контролов; нет «тёмных пятен» в light.
9. **Клавиатура/фокус/a11y:** на каждом экране Tab/Shift+Tab проходят все интерактивные элементы; focus-visible виден во всех 8 темах; все модалки/шиты/меню/табы соответствуют §4.9 (trap/inert/Esc/return focus/role/aria/стрелки); все цели ≥24×24; reduced-motion отключает анимации; ошибки объявляются alert/status корректно; Esc в approval не подтверждает и не отклоняет; нет «ловушек» фокуса кроме модалок; Shift+F10-приоритет работает.
10. **Адаптив (B-3):** **≥1180×720 — пиксельное качество** (1445×768, 1180×720: эталон, скриншоты, «приятно глазу»); **560–1179 — функциональное качество** (960×700, 640×700, 560×560: нет горизонтального overflow, все действия достижимы через drawer/overflow, ничего не перекрыто, фокус работает); на <1400 dock — drawer, <1100 sidebar — drawer, <780 settings — snap; E2E s21 сц.12 (960/640) зелёный + новые проверки 560/1180.
11. **0 dead buttons:** каждый onClick/button имеет действие/навигацию/Disable-причину; `DEAD-BUTTONS-AUDIT.md` актуализирован; новые кнопки не ведут в «заглушки»/тосты-обещания; ручной аудит + grep.
12. **Производительность/зависимости:** `package.json` не получил новых тяжёлых зависимостей (diff проверить); cold start/idle CPU/RAM не хуже бюджета S27 (smoke-installed при возможности); нет новых бесконечных анимаций в idle; `e2e-s20 perf-stream` зелёный после W8/W10; новых settings-ключей/миграций нет (UI-свёрнутость в `localStorage`, §5.7).
13. **Чистота:** `git status` clean после финального коммита; пользовательские каталоги (`~/.qoder`, Chrome-профиль, `%APPDATA%\Skein`, `%APPDATA%\Block\goose`, `~/.config/goose`) не изменены; temp-каталоги E2E/Playwright убраны; `git push` не выполнялся; `docs/S28-UI-PLAN-REVIEW.md` не изменялся.
14. **Документы:** `docs/S28-UI-REPORT.md` (что/где/проверки/скриншоты/открытые хвосты, waiver если был), `docs/S28-UI-PROGRESS.md` (все пункты [x]), `docs/S28-UI-PLAN-FIXES.md` актуален, `DEAD-BUTTONS-AUDIT.md`/`STATUS.md` обновлены; скриншоты `docs/shots/S28-*.png` на месте.
15. **Визуальный эталон (R-10):** W2.5 STOP-гейт пройден — `docs/shots/S28-proto-{home,chat,settings}-{bee-dark,bee-light}.png` (1445×768) сняты и **утверждены Bbotirovым** до старта W3 (явная запись в `S28-UI-PROGRESS.md`); утверждённые Home, Chat (Attention slot, стриминг) и Settings→Appearance — эталон для W5–W23; W26-скриншоты сверены с эталоном.

### 7.2. Per-screen матрица приёмки

Для каждого экрана: (a) скриншоты «до/после» `docs/shots/S28-<screen>-before.png` и `S28-<screen>-after.png` — **bee-dark 1445×768 и bee-light** (полные, на каждом экране), плюс RU и EN для текстовых экранов; **forest/mint/parchment (dark+light) — на 4 ключевых экранах: Home, Chat, Settings→Appearance, RepoWiki** (B-1); сверка с утверждённым эталоном W2.5 (Home, Chat, Settings→Appearance). (b) состояния E/L/X/D по §4.7. (c) **авто-смоук всех 8 схем на каждом экране** (переключение + контраст-тест + 0 console errors). (d) клавиатура/фокус. (e) зелёные релевантные E2E/юнит. (f) testid и атрибутные/текстовые/структурные локаторы сохранены. (g) адаптив (B-3): `≥1180×720` — пиксельное качество (1445×768, 1180×720); `560–1179` — функциональный smoke (960×700, 640×700, 560×560): нет overflow, все действия через drawer/overflow, ничего не перекрыто, фокус работает.

| Экран / панель | Скриншоты до/после | Состояния (мин.) | RU/EN | 4 темы (8 схем) | Клавиатура/a11y | E2E / тесты |
|---|---|---|---|---|---|---|
| TitleBar + меню + StatusPill + Notifications | S28-titlebar-* | idle/busy/down, menu open, compact | да | авто 8 + bee-dark/light | menuitem, стрелки, Esc, aria-label | s24 native-menus/m-p1-ui/s26-f-polish |
| LeftRail + Sidebar + drawer + bulk | S28-sidebar-* | loading/empty/drawer/bulk/no-workspace | да | авто 8 + bee-dark/light | nav landmark, row/listitem, resize keyboard, trap | s16-2, s21 snap, s24 s26-e1-e2 |
| New Task / Home + Agent selector + heatmap | S28-home-* | worktree checking/eligible/no-workspace/plugins | да | авто 8 + bee-dark/light + 6 схем (4 ключевых) | card buttons, picker, heatmap aria, tooltip hints | s21(0), s18 home-agents, s22 worktrees/appshot |
| Chat / Transcript + tool-cards + subagents | S28-chat-* | empty/loading/streaming/error/retry/long | да | авто 8 + bee-dark/light | transcript actions keyboard, focus | s17, s18 branch/sources, s20 badges, s24 a1/g2/g5/h4-h5 |
| Attention slot (6 компонентов ChatView: Approval/Plan/Todo/Changes/Pill/Skill) | S28-attention-* | pending/busy/dry-run/empty/limit | да | авто 8 + bee-dark/light | alertdialog, Esc не отвечает, buttons 28; AskUser — модалка; CU/Record — вне слота | s16-4 plan/goal/diff, s24 goal-loop/audit, s26-a3/a4/h8, s22c H record |
| Composer + attachments + slash/@/plus/queue/context | S28-composer-* | empty/no-model/streaming/queue/error/worktree/attachment | да | авто 8 + bee-dark/light/RU | Enter/Shift+Enter, меню/подменю, aria-expanded, target | s16-4, s18 attachments/ppt, s24 slash/b4/m-p1-ui, s21(9,11) |
| StatusBar | S28-statusbar-* | no-model/usage/wrap/compact | да | авто 8 | button 24, aria, оригинал в DOM (R-08) | s24 s26-g5-g2-g3 |
| RightDock (11 секций, drawers) | S28-dock-* | each empty/loading, drawer, collapsed | да | авто 8 + bee-dark/light | accordion aria, process keyboard, resizer | s18 recap, s16-3 processes, s22 side tasks, s24 s26-d1 |
| Preview + FileCard/Menu + Lightbox | S28-preview-* | image/video/pdf/md/code/html/audio, too-large/error/stale | да | авто 8 + bee-dark/light | tabs/arrows/Esc, menu keyboard, zoom controls | s20 preview-*/file-card-menu, s21(11), s18 attachments+ |
| OfficePreview + Canvas + InlineVideo | S28-office-* / S28-canvas-* | docx/xlsx/csv/pptx empty/error/too-large; canvas stale/error; video error | да | авто 8 | tabs/controls aria, target | s22b D/F, s21(10) |
| Terminal + WorkspaceFiles + SideTaskTabs/SubagentWindow | S28-terminal-* / S28-files-* | закрыт/открыт/minimized/limited/empty/error; side tabs | да | авто 8 + bee-dark/light | tabs keyboard, resizer, rows/actions | s16-3-3 files/terminal, s22 sideTasks, s24 subagent-window |
| BrowserPanel | S28-browser-* | newtab/loading/error/downloads/tabs/screenshot/policy | да | авто 8 + bee-dark/light | tabs/Esc/URL focus, menu | s21(0–7,12) |
| Automations | S28-automations-* | empty/templates/history/live/paused/error/edit | да | авто 8 + bee-dark/light | tabs, cards actions, confirm | s16-3 A, s24 automation-runs |
| My Attention | S28-attention-view-* | empty/history/search/loading/refresh error | да | авто 8 + bee-dark/light + RU/EN | tabs, открытый поиск, Open | новый E2E/юнит (W20/W27) + s16-2 |
| Extensions (5 табов) + MCP/Plugins/Hooks/Agents | S28-extensions-* | empty/loading/error/OAuth/unavailable/busy | да | авто 8 + bee-dark/light | tabs, forms, dialogs, target | s24 user-hooks/s26-d2-d3, s22c I, s16-3-2 hooks |
| RepoWiki (Overview/Repo/Cards + drawers) | S28-wiki-* | no-workspace/not-generated/generating/paused/error/empty/missing | да | авто 8 + bee-dark/light + 6 схем (4 ключевых) | tabs, drawers trap, tree/toc keyboard | s22d M2 |
| Settings: shell/search + 22 раздела | S28-settings-<section>-* (22 шт. или контактные листы + ключевые 6) | no-results/save-status/error/loading/drawer/snap | да | авто 8 + bee-dark/light + 6 схем (Appearance) | search listbox, nav, Sheet, формы | s16-2, s17-models, s24 j-p1-settings/deadSettings, s22 worktrees, s18 archive, s16-3 usage/B, s23 settings |
| CommandPalette + GlobalSearch + ShortcutsHelp + Radial | S28-search-* / S28-radial-* | empty/disabled/loading/error/recent | да | авто 8 + bee-dark/light | combobox/listbox, focus trap, Esc | s16-4 palette/search, s24 s26-c1/c2/radial |
| Modals: Workspace/Automation/QuickNotes/About/Models/Checkpoints/Ask/Share/Sites/PluginApp | S28-modals-* | validation/busy/error/type-to-confirm | да | авто 8 | trap/inert/Esc/return, labelledby | s16-4, s18 share, s24 s26-e6-sites/audit, s16-3 checkpoints |
| PetSurface (отдельное окно) | S28-pet-* | idle/running/waiting/review/failed/petdex | да (окно) | авто 8 (токены) | кнопки 24–28, статичный idle | s24 pet-window/pet-activity, s22d J |
| Extension sidepanel (4 шита + 2 модалки) | S28-ext-panel-* | connected/standalone/offline/revoked; sheets/modal; empty logs/chats/tabs | да (RU/EN) | всегда bee-dark (намеренно) + тест 10 hex | trap/aria/focus/target, Esc | s23, s23b, s23c; vitest s28ExtensionTokens |

**Итог приёмки:** все **15 глобальных гейтов** PASS + все строки per-screen матрицы отмечены; скриншоты приложены (bee-dark/bee-light на каждом экране, остальные 6 схем — на 4 ключевых); утверждённый эталон W2.5 приложен; отчёт содержит реальные результаты команд (без «по отчёту») и список известных ограничений (screen-зависимые сценарии — один прогон на разблокированном столе или waiver Bbotirova в `docs/S28-UI-REPORT.md`; `e2e-s23d-policy` — только с явного согласия).

---

## 8. Риски, неизвестные и открытые вопросы Bbotirovu

### 8.1. Основные риски (не вопросы, а план mitigation)
- **R1. Размер диффа и конфликт W18/W19a/W19b/W24:** 117 TSX / 5861 CSS; W18/W19a/W19b делят `SettingsPages.tsx`/`global.css`, W24 трогает оставшиеся хардкоды. Митигация: i18n-каркас в W1 (R-05), правило touch-and-tokenize и гейт «нет новых hex/дробных px/inline fontSize» (R-09), строгий порядок, отдельные коммиты, W24 — свип остатков, ребейз перед каждым шагом, parity-check на каждом шаге.
- **R2. E2E-флейки и зависимость от экрана:** s16-3 H, s16-3-1 frames, s16-3-2 diffuse-frame, s22 B, s22c G, s24 pet-activity требуют разблокированного рабочего стола; длинный s24 (44 сценария) имеет известные таймаут-флейки. Митигация (B-5): промежуточные SKIPPED с явной записью; финальный GOAL-DONE — один прогон screen-зависимых сценариев на разблокированном столе **или** письменный waiver Bbotirova в `docs/S28-UI-REPORT.md`; `e2e-s23d-policy` исключён из обязательного регресса (22 из 23 скриптов, R-19); запуск по сценариям `S24_ONLY`, перезапуски на известных флейках, тесты не ослаблять.
- **R3. Сломанные селекторы при смене разметки:** строки задач/табов/меню и текстовые локаторы. Митигация (R-01/R-02): W0 parity-check снимает testid + **атрибутные селекторы** (`[role=…]`, `[data-active]`, `[aria-*]`, `data-*`) + **текстовые/структурные локаторы** (`hasText`, `getByText`, `getByRole name`, `aside button`, `innerText().includes`); R-01 — явный `role="button"`, `data-active` и весь видимый текст строки (title, «(copy)») на кнопке-заголовке; `<aside>`-обёртки сохраняются; EN-строки с E2E-локаторами меняются только вместе с тестом в том же коммите; каждый W прогоняет E2E, содержащие затронутые локаторы (особенно W5/W16/W17/W20/W24).
- **R4. Визуальные регрессии в 8 темах:** ручные скриншоты не покрывают всё. Митигация: визуальный эталон W2.5 со STOP-ревью Bbotirova (R-10) до W3; авто-смоук всех 8 схем на каждом экране (переключение + контраст + 0 console errors); полные скриншоты bee-dark/bee-light на каждом экране + 6 схем на 4 ключевых экранах; light-темы — тени/границы/`--border-control`; порядок W25 (a11y) → W26 (визуальная QA) (R-18).
- **R5. Производительность/окно питомца:** анимации/лишние рендеры после Attention slot/Tooltip-обёрток. Митигация: только CSS-переходы на opacity/transform, reduced-motion, `e2e-s20 perf-stream` в W8/W10, не трогать логику стора, smoke-installed бюджеты.
- **R6. Случайное изменение поведения при «упрощении»:** особенно Composer (очередь/stop/queue policy), Approvals (Esc никогда не подтверждает и не отклоняет — «Esc=deny» убрано), Plan/Goal, IPC. Митигация: не менять state-логику без нужды; тесты s24/s16-4 как страховка; контракт §5. Осознанные исключения перечислены явно в §5.7: Back-to-app → последний активный экран/задача (с ревизией `backToApp()` в том же коммите, R-06/B-7), Ctrl+Shift+V в editable + IPC `edit:pasteAndMatchStyle`, исключения глобальных сочетаний (`Ctrl+Shift+X`, `Ctrl+W`, `F11`, `Shift+Shift`), приоритет Shift+F10/ContextMenu (R-20).
- **R7. Гейт контраста и новые токены:** прежняя формулировка была недостижима (danger/danger-dim 4.42, text-faint на bg-active 3.96) при запрете менять существующие токены. Митигация (R-04): гейт сведён к реальным парам использования; `--danger-text` на `--danger-dim` (5.63/4.66); `text-faint` только на `bg-app/bg-panel`, иначе `--text-muted`; `--border-control` ≈3:1 для input/select/checkbox/toggle-off (WCAG 1.4.11), карточки остаются на `--border-subtle`; существующие значения токенов не меняются (§5.6).
- **R8. Утечка UI-состояния в settings:** свёрнутость heatmap/секций дока/диагностики/token metrics может потребовать новых settings-ключей и миграций. Митигация: `localStorage` под префиксом `skein.ui.*` (без IPC и миграций); существующие настройки (`taskRuntime.feed` и др.) сохраняются как есть; новых settings-ключей нет.

### 8.2. Решения Bbotirova (2026-12-18; все 7 вопросов закрыты, приняты рекомендованные варианты)
1. **Темы (B-1):** «4 темы» = все **8 схем** (4 палитры × dark/light). Авто-смоук всех 8 на каждом экране (переключение + контраст + 0 console errors); полные скриншоты bee-dark и bee-light на каждом экране; forest/mint/parchment (dark+light) — на 4 ключевых экранах (Home, Chat, Settings→Appearance, RepoWiki). W26 не сокращать. *Применено:* §0.1, §4.4.2, §5.6, §7.1 п.8, §7.2, W26.
2. **Настройки (B-2):** перегруппировка и визуальное приглушение дублей **разрешены** при условиях: (а) ни один вход не исчезает из DOM и клавиатуры («скрыть ≠ размонтировать»); (б) строки/контейнеры с E2E-локаторами меняются только вместе с тестом (R-02); (в) heatmap по умолчанию **видимая, но тихая**, сворачивается с запоминанием. Home и New Task — обе точки входа оставить. *Применено:* §4.2, §4.3 (Home, Sidebar, Settings, RightDock), §4.10, §5.7, W7, W11, W16.
3. **Адаптив (B-3):** **≥1180×720 — пиксельное качество** (эталон, скриншоты, «приятно глазу»); **560–1179 — функциональное качество** (нет горизонтального overflow, все действия достижимы через drawer/overflow, ничего не перекрыто, фокус работает). *Применено:* §4.1 п.10, §4.3 (брейкпоинты), §7.1 п.10, §7.2, W26.
4. **Панель расширения (B-4):** точечно (§4.11/W23) + **обязательный тест синхронизации 10 ключевых hex** с `tokens.css` bee-dark. Полный редизайн панели не нужен. *Применено:* §2.7, §4.11 п.6, §5.6, §7.1 п.8, §7.2, W23 (+ `__tests__/s28ExtensionTokens.test.ts`).
5. **SKIPPED-тесты (B-5):** для промежуточных W* — SKIPPED (заблокированный стол) допустим с явной записью; для финального GOAL-DONE — один прогон screen-зависимых сценариев (`s16-3 H`, `s16-3-1 frames`, `s16-3-2 diffuse-frame`, `s22 B`, `s22c G`, `s24 pet-activity`) на разблокированном столе **или** письменный waiver Bbotirova в `docs/S28-UI-REPORT.md`. `e2e-s23d-policy` исключить из обязательного регресса. *Применено:* §2.10, §5.7, §7.1 п.3, §7.2 (итог), §8.1 R2, W27.
6. **IPC (B-6):** одобрить аддитивный `edit:pasteAndMatchStyle` (`ipcMain.on('edit:pasteAndMatchStyle', e => e.sender.pasteAndMatchStyle())`, preload получает новый метод, старые не меняются). Clipboard-fallback отклонить. Guard-скрипты `scripts/s28-*.mjs` и тесты `__tests__/s28*.test.ts` — одобрить. *Применено:* §2.9, §3.1 F-01, §4.9 п.1, §5.2, §5.3, §7.1 п.5–6, §8.1 R6, W0, W4.
7. **«Назад в приложение» (B-7, доп. вопрос R-06):** ведёт на **последний активный экран/задачу** (не всегда New Task, не история навигации). E2E-хелперы `backToApp()` ревизуются/дополняются явным переходом на New Task в том же коммите. *Применено:* §3.1 F-16, §4.2 (правила IA, «Глубина»), §4.3 (Settings), §5.7 (осознанное исключение), §8.1 R6, W16.

Открытых вопросов Bbotirovu не осталось.

---

## Приложение A. Реестр всех 117 `.tsx` (файл, строки, testid, экспорт)

Сумма строк = 37 035; сумма testid = 1145 (включая 1 селектор в `App.tsx:1122`). `⚑` — 9 файлов без testid (обоснование §2.11).

| # | Файл (.tsx) | Строк | data-testid | Экспорт:строка | Поверхность |
|---:|---|---:|---:|---|---|
| 1 | `App.tsx` | 1635 | 7 | App:48 | Точка входа / Shell |
| 2 | `main.tsx` | 38 | 0 ⚑ | — | Точка входа / Shell |
| 3 | `components/AgentsPanel.tsx` | 118 | 7 | AgentsPanel:9 | Компонент |
| 4 | `components/ApprovalBanner.tsx` | 206 | 10 | ApprovalBanner:38 | Компонент |
| 5 | `components/BackgroundTasksPill.tsx` | 86 | 2 | collectBackgroundTaskDots:10, BackgroundTasksPill:35 | Компонент |
| 6 | `components/ChangesPanel.tsx` | 134 | 13 | ChangesPanel:31 | Компонент |
| 7 | `components/CommandPalette.tsx` | 448 | 6 | CommandPalette:67 | Компонент |
| 8 | `components/Composer.tsx` | 2192 | 64 | Composer:132 | Компонент |
| 9 | `components/composer/ComposerAttachmentTile.tsx` | 192 | 7 | ComposerAttachmentTile:25 | Композер |
| 10 | `components/composer/ComposerTokenMetrics.tsx` | 87 | 4 | ComposerTokenMetrics:15 | Композер |
| 11 | `components/composer/ContextPopover.tsx` | 146 | 6 | ContextPopover:43 | Композер |
| 12 | `components/composer/SlashMenu.tsx` | 137 | 4 | isSlashItemDisabled:30, SlashMenu:34 | Композер |
| 13 | `components/ComputerUseBannerSurface.tsx` | 112 | 3 | ComputerUseBannerSurface:5 | Компонент |
| 14 | `components/ContextMeter.tsx` | 75 | 1 | ContextMeter:13 | Компонент |
| 15 | `components/dock/BrowserPanel.tsx` | 1011 | 28 | BrowserPanel:146 | Док / Preview / Browser |
| 16 | `components/dock/DockSections.tsx` | 494 | 21 | formatClock:39, DockSectionHeader:52, useTaskRecap:75, GoalDockRow:93, RecapSection:108, RecapCard:119, SkillsMcpSection:143, WebReadingSection:282, SourcesSection:380, ArtifactsSection:403 | Док / Preview / Browser |
| 17 | `components/dock/ImageAnnotator.tsx` | 713 | 11 | ImageAnnotator:151 | Док / Preview / Browser |
| 18 | `components/dock/OfficePreview.tsx` | 490 | 24 | isOfficePreviewKind:30, useOfficePreview:34, OfficeTools:139, OfficeView:278 | Док / Preview / Browser |
| 19 | `components/dock/PreviewPanel.tsx` | 919 | 34 | ToolButton:49, markdownHeadings:270, OverflowMenu:432, PreviewPanel:543, PreviewModal:910 | Док / Preview / Browser |
| 20 | `components/FileAccessChip.tsx` | 155 | 6 | FileAccessChip:12 | Компонент |
| 21 | `components/FileContextMenu.tsx` | 277 | 5 | FileContextMenu:56 | Компонент |
| 22 | `components/files/FileCard.tsx` | 254 | 8 | fileTypeVisual:32, FileTypeTile:62, FileCard:112, FileMoreButton:223 | Файлы |
| 23 | `components/GlobalSearch.tsx` | 403 | 14 | GlobalSearch:86 | Компонент |
| 24 | `components/GoalEditor.tsx` | 197 | 13 | GoalChip:15, GoalEditor:81 | Компонент |
| 25 | `components/HelpButton.tsx` | 95 | 0 ⚑ | HelpButton:6 | Компонент |
| 26 | `components/HomeAgentSelector.tsx` | 166 | 7 | HomeAgentSelector:10 | Компонент |
| 27 | `components/HooksPanels.tsx` | 366 | 23 | HooksOverview:99, useHooksCounter:126, HooksSettingsPanel:321 | Компонент |
| 28 | `components/LeftRail.tsx` | 182 | 4 | LeftRail:17 | Компонент |
| 29 | `components/mcpApps/McpAppFrame.tsx` | 125 | 3 | McpAppFrame:25 | MCP Apps |
| 30 | `components/mcpApps/PluginAppModal.tsx` | 152 | 5 | PluginAppModal:8 | MCP Apps |
| 31 | `components/McpConnectorsPanel.tsx` | 807 | 27 | McpConnectorsPanel:19, healthLabel:783, parseEnvLines:796 | Компонент |
| 32 | `components/media/AttachmentLightbox.tsx` | 494 | 19 | AttachmentLightbox:179 | Медиа |
| 33 | `components/media/InlineVideoPlayer.tsx` | 388 | 15 | InlineVideoPlayer:32 | Медиа |
| 34 | `components/modals/AddModelModal.tsx` | 551 | 16 | AddModelModal:26 | Модалка |
| 35 | `components/modals/AskUserModal.tsx` | 217 | 4 | AskUserModal:7 | Модалка |
| 36 | `components/modals/CheckpointsModal.tsx` | 246 | 7 | CheckpointsModal:21 | Модалка |
| 37 | `components/modals/ContextWindowField.tsx` | 107 | 4 | ContextWindowField:32 | Модалка |
| 38 | `components/modals/CoreModals.tsx` | 688 | 8 | CoreModals:59 | Модалка |
| 39 | `components/modals/ManageModelsModal.tsx` | 443 | 4 | ManageModelsModal:15 | Модалка |
| 40 | `components/modals/ShareDialog.tsx` | 215 | 16 | inlineSourcesFor:20, ShareDialog:30 | Модалка |
| 41 | `components/ModelBrandIcon.tsx` | 170 | 0 ⚑ | ModelBrandIcon:10 | Компонент |
| 42 | `components/NotificationCenter.tsx` | 113 | 4 | NotificationCenter:19 | Компонент |
| 43 | `components/PlanCard.tsx` | 139 | 11 | PlanCard:13 | Компонент |
| 44 | `components/PluginsPanel.tsx` | 222 | 13 | PluginsPanel:57 | Компонент |
| 45 | `components/RadialQuickMenu.tsx` | 264 | 4 | RadialQuickMenu:71 | Компонент |
| 46 | `components/RecordControlsBar.tsx` | 79 | 5 | RecordControlsBar:9 | Компонент |
| 47 | `components/RightDock.tsx` | 991 | 31 | CollapsedPreview:99, CollapsedBrowser:125, DockSurfaceSlot:151, PreviewSlot:186, RightDock:190 | Компонент |
| 48 | `components/SessionBudgetChip.tsx` | 266 | 10 | SessionBudgetChip:20 | Компонент |
| 49 | `components/ShortcutsHelpModal.tsx` | 168 | 3 | ShortcutsHelpModal:11 | Компонент |
| 50 | `components/Sidebar.tsx` | 859 | 24 | Sidebar:33 | Компонент |
| 51 | `components/SideTaskTabs.tsx` | 185 | 8 | SideTaskTabs:25 | Компонент |
| 52 | `components/SitesModal.tsx` | 237 | 6 | SitesModal:11 | Компонент |
| 53 | `components/SkillSuggestionCard.tsx` | 236 | 7 | SkillSuggestionCard:25 | Компонент |
| 54 | `components/StatusBar.tsx` | 142 | 7 | StatusBar:8 | Компонент |
| 55 | `components/SubagentWindowSurface.tsx` | 269 | 7 | SubagentWindowSurface:19 | Компонент |
| 56 | `components/TaskContextMenu.tsx` | 317 | 8 | TaskContextMenu:32 | Компонент |
| 57 | `components/TaskHeader.tsx` | 414 | 12 | TASK_HEADER_COMPACT_WIDTH:31, TaskHeader:91 | Компонент |
| 58 | `components/TerminalPanel.tsx` | 481 | 13 | xtermThemeFor:34, TerminalPanel:219 | Компонент |
| 59 | `components/TitleBar.tsx` | 411 | 2 | TitleBar:26 | Компонент |
| 60 | `components/TitleBarStatusPill.tsx` | 229 | 8 | summarizeStatus:17, TitleBarStatusPill:33 | Компонент |
| 61 | `components/TodoPlanPanel.tsx` | 132 | 4 | TodoPlanPanel:20 | Компонент |
| 62 | `components/Toggle.tsx` | 39 | 1 | ToggleLabelContext:4, Toggle:14 | Компонент |
| 63 | `components/transcript/AnnotatedImageArtifact.tsx` | 84 | 4 | AnnotatedImageArtifact:16 | Транскрипт |
| 64 | `components/transcript/AssistantVideoArtifacts.tsx` | 43 | 1 | AssistantVideoArtifacts:13 | Транскрипт |
| 65 | `components/transcript/BrowserScreenshotArtifact.tsx` | 42 | 0 ⚑ | parseBrowserScreenshotOutput:8, BrowserScreenshotArtifacts:17 | Транскрипт |
| 66 | `components/transcript/InlineSources.tsx` | 68 | 4 | INLINE_SOURCES_LIMIT:7, InlineSources:15 | Транскрипт |
| 67 | `components/transcript/InteractiveUiArtifacts.tsx` | 179 | 5 | extractUiArtifacts:18, InteractiveUiArtifactCard:42, InteractiveUiArtifacts:165 | Транскрипт |
| 68 | `components/transcript/JsonViewer.tsx` | 88 | 1 | JsonViewer:62 | Транскрипт |
| 69 | `components/transcript/MarkdownContent.tsx` | 554 | 0 ⚑ | STREAMING_HIGHLIGHT_DELAY_MS:15, CodeBlock:21, isOpenFence:351, STREAMING_MARKDOWN_INTERVAL_MS:362, MarkdownContent:553 | Транскрипт |
| 70 | `components/transcript/MessageActions.tsx` | 194 | 13 | MessageActions:21 | Транскрипт |
| 71 | `components/transcript/MessageContextMenu.tsx` | 125 | 5 | useBranchFromMessage:11, MessageContextMenu:40 | Транскрипт |
| 72 | `components/transcript/PptArtifact.tsx` | 90 | 4 | parsePptOutput:13, relativeInside:22, PptArtifacts:33 | Транскрипт |
| 73 | `components/transcript/SelectionQuickActions.tsx` | 139 | 4 | SelectionQuickActions:19 | Транскрипт |
| 74 | `components/transcript/SubagentCard.tsx` | 430 | 21 | SUBAGENT_PAGE_SIZE:20, subagentDisplayName:29, subagentTaskTitle:33, computeActivityWindow:43, SubagentCard:152 | Транскрипт |
| 75 | `components/transcript/SubagentModelBadge.tsx` | 61 | 4 | useParentModel:7, SubagentModelBadge:23 | Транскрипт |
| 76 | `components/transcript/SubagentThumbnails.tsx` | 89 | 2 | subagentImagePaths:16, SubagentThumbnails:78 | Транскрипт |
| 77 | `components/transcript/ThinkingIndicator.tsx` | 118 | 0 ⚑ | ThinkingIndicator:12 | Транскрипт |
| 78 | `components/transcript/ToolGroup.tsx` | 504 | 12 | ToolGroup:46 | Транскрипт |
| 79 | `components/transcript/ToolMedia.tsx` | 98 | 4 | ToolMedia:72 | Транскрипт |
| 80 | `components/transcript/TranscriptView.tsx` | 438 | 4 | TranscriptView:40 | Транскрипт |
| 81 | `components/transcript/TurnHooks.tsx` | 76 | 5 | formatHookDuration:6, TurnHooks:23 | Транскрипт |
| 82 | `components/transcript/TurnSummary.tsx` | 98 | 2 | computeTurnSummary:15, TurnSummary:43 | Транскрипт |
| 83 | `components/transcript/UserMessage.tsx` | 141 | 3 | UserMessage:71 | Транскрипт |
| 84 | `components/ui/ConfirmDialog.tsx` | 115 | 3 | useConfirmStore:26, confirmDialog:41, ConfirmDialogHost:45 | UI-примитив |
| 85 | `components/ui/EmptyState.tsx` | 32 | 1 | EmptyState:13 | UI-примитив |
| 86 | `components/ui/LoadingState.tsx` | 38 | 1 | LoadingState:15 | UI-примитив |
| 87 | `components/ui/Modal.tsx` | 159 | 2 | focusableIn:10, useModalBehavior:35, ModalShell:111, Modal:126 | UI-примитив |
| 88 | `components/ui/Select.tsx` | 18 | 0 ⚑ | Select:13 | UI-примитив |
| 89 | `components/ui/Skeleton.tsx` | 45 | 2 | Skeleton:12 | UI-примитив |
| 90 | `components/ui/Toasts.tsx` | 76 | 3 | Toasts:66 | UI-примитив |
| 91 | `components/ui/Tooltip.tsx` | 83 | 1 | Tooltip:11 | UI-примитив |
| 92 | `components/WorkspaceActions.tsx` | 299 | 19 | ACTION_ICON_COMPONENTS:28, WorkspaceActions:47 | Компонент |
| 93 | `components/WorkspaceFilesPanel.tsx` | 317 | 10 | WorkspaceFilesPanel:75 | Компонент |
| 94 | `components/WorkspaceMenu.tsx` | 102 | 5 | WorkspaceMenu:18 | Компонент |
| 95 | `components/WorkspaceToolsButtons.tsx` | 207 | 9 | WorkspaceToolsButtons:31 | Компонент |
| 96 | `pet/PetSurface.tsx` | 516 | 16 | PetSurface:93 | Питомец |
| 97 | `settings/ArchivedSettingsPanel.tsx` | 96 | 8 | ArchivedSettingsPanel:16 | Настройки |
| 98 | `settings/BrowserConnectorSettingsSection.tsx` | 454 | 36 | BrowserConnectorSettingsSection:52 | Настройки |
| 99 | `settings/BuiltInBrowserSettingsPanel.tsx` | 129 | 2 | BuiltInBrowserSettingsPanel:16 | Настройки |
| 100 | `settings/CodingAndDevicesPanels.tsx` | 611 | 13 | GitSettingsPanel:33, WorktreesSettingsPanel:116, WorkspaceIndexSettingsPanel:419, CodeSecuritySettingsPanel:490 | Настройки |
| 101 | `settings/ComputerUseSettingsPanel.tsx` | 351 | 8 | ComputerUseSettingsPanel:20 | Настройки |
| 102 | `settings/DesktopPetSettingsPanel.tsx` | 395 | 14 | DesktopPetSettingsPanel:68 | Настройки |
| 103 | `settings/KnowledgeSettingsPanels.tsx` | 1018 | 40 | MemoryAndRulesPanel:15, AgentsSettingsPanel:593 | Настройки |
| 104 | `settings/NetworkAndExtensionsPanels.tsx` | 554 | 18 | NetworkSettingsPanel:24, ExtensionManagementPanel:256 | Настройки |
| 105 | `settings/PermissionsSettingsPanel.tsx` | 275 | 14 | PermissionsSettingsPanel:18 | Настройки |
| 106 | `settings/SettingsLayout.tsx` | 348 | 7 | SettingsLayout:96 | Настройки |
| 107 | `settings/SettingsPages.tsx` | 745 | 12 | SettingsPageContent:118 | Настройки |
| 108 | `settings/SettingsPrimitives.tsx` | 115 | 0 ⚑ | cardStyle:11, rowStyle:18, lastRowStyle:27, sectionTitleStyle:32, SettingRow:39, ExpanderCard:65 | Настройки |
| 109 | `settings/TaskRuntimeSettingsPanel.tsx` | 294 | 9 | TaskRuntimeSettingsPanel:57 | Настройки |
| 110 | `settings/UsageSettingsPanel.tsx` | 313 | 11 | UsageSettingsPanel:188 | Настройки |
| 111 | `settings/VoiceAndAttentionPanels.tsx` | 334 | 0 ⚑ | MyAttentionSettingsPanel:10, DEFAULT_SHORTCUTS:100, formatShortcutFromEvent:126, KeyboardShortcutsPanel:153 | Настройки |
| 112 | `settings/WebSearchSettingsSection.tsx` | 173 | 9 | WebSearchSettingsSection:17 | Настройки |
| 113 | `views/AutomationsView.tsx` | 525 | 13 | AutomationsView:23 | Экран |
| 114 | `views/ChatView.tsx` | 278 | 5 | ChatView:26 | Экран |
| 115 | `views/NewTaskView.tsx` | 406 | 10 | NewTaskView:21 | Экран |
| 116 | `views/RepoWikiView.tsx` | 1246 | 84 | RepoWikiView:184 | Экран |
| 117 | `views/SecondaryViews.tsx` | 585 | 14 | MyAttentionView:21, ExtensionsView:178 | Экран |


---

*План подготовлен в режиме PLAN ONLY; ревизия Ф7b-fix (2026-12-18) — docs-only: внесены 26 findings ревью и 7 решений Bbotirova, код приложения, тесты, конфиги и расширение не изменялись. Все изначальные цифры получены статическим анализом репозитория на `bf2e087` и воспроизводимы скриптами, описанными в §1.*
