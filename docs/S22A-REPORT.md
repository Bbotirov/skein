# S22a — Worktrees + AppShot + Side tasks (RU + EN)

Дата: 2026-12-15 · Автор: **Bbotirov** · База: `51f70a7` (main, после S21.2) · Push и GitHub Release не выполнялись.
Коммиты: `e4645e7` (A, Worktrees), `3c5796f` (B, AppShot), `dfe71db` (C, Side tasks) + docs-коммит (этот отчёт, `STATUS.md`, `DEAD-BUTTONS-AUDIT.md`, `KNOWN-EXCLUSIONS.md`, фикс компиляции helper-скрипта).

---

## RU

### Что сделано

#### Блок A — Worktrees

- **Менеджер в main** — `ui/desktop/src/qoderBridge/worktreesHost.ts` (+ `shared/worktrees.ts`):
  - манифест `<dataDir>/worktrees.json` (version 1, `worktrees[]`: `id`, `repoPath`, `path`, `branch` `skein/<name>`, `name`, `taskId`, `createdAt`, `backupRef`, `patchPath`, `baseRef`, `status`, `removedAt`, `restoredAt`), атомарная запись UTF-8 без BOM;
  - корень `<dataDir>/worktrees/<repoName>-<6chars>`; id — 6 случайных символов `[a-z0-9]`, имя опционально (пусто → id), санитизация имени, конфликт ветки/имени → суффикс `-2`, `-3`…;
  - проверка допустимости: папка существует, является корнем локального git-репозитория (не подпапкой чужого репо), есть хотя бы один коммит (`gitErrorNotGit` / `gitErrorNoCommits` / `gitErrorNotFound`);
  - `git fetch --all --prune` перед созданием при `worktrees.fetchUpstream` (ошибка fetch не срывает создание — возвращается `fetchWarning`), база — upstream текущей ветки или `HEAD`; при выключенном fetch — локальный `HEAD`;
  - удаление: только управляемые пути (`WORKTREE_NOT_MANAGED` для чужих/подменённых путей в манифесте), проверка `locked` (`WORKTREE_LOCKED`), грязный worktree без бэкапа → `WORKTREE_DIRTY`; «Back up and delete» и автоочистка всегда сохраняют `refs/skein/backup/<id>` (commit из `write-tree` + `commit-tree`, включая untracked) и patch `<dataDir>/worktrees/backups/<id>.patch`, затем `git worktree remove --force` + удаление ветки; на Windows при занятой пустой папке (процесс держит её как cwd) папка очищается и остаётся пустой, `git worktree add` при Restore переиспользует её;
  - Restore: из backup-ref, а если ref пропал — из patch на записанном `baseRef`; конфликт ветки → суффикс; ошибка применения откатывает worktree;
  - автоочистка: по лимиту (1–50, по умолчанию 15) удаляются самые старые worktree **без активной задачи** (с бэкапом); worktree задач с активной (неархивной) задачей не трогаются; `autoDelete` дополнительно чистит worktree архивных/удалённых задач.
- **IPC/мост** — `WORKTREES_SNAPSHOT/CHECK/CREATE/DELETE/RESTORE/REVEAL` (`shared/ipc.ts`, `preload.ts`, `registerBridge.ts`): удаление архивирует связанную задачу в goose/meta и уведомляет рендерер (`archivedTaskId`), `reveal` проверяет управляемый путь; `sessions.create` принимает `worktree: { enabled, name? }` — worktree создаётся **до** сессии Goose, ошибка git не оставляет сессию, при ошибке `newSession` worktree откатывается; поля задачи `worktreeId/Name/Branch/RepoPath` добавлены в `SessionUiMeta`, `SessionSummary/Detail/StateFile`, `s18MetaFields`.
- **Задача в worktree**: `cwd` задачи = папка worktree, поэтому файлы, терминал, чекпоинты, diff, file access и агент работают от неё (проверено E2E: `sessions.load().cwd`, `files.list`, `terminal.create`, авто-чекпоинт с файлами worktree); основная папка не меняется.
- **UI**: в композере новой задачи — переключатель `Local / Worktree` (Worktree disabled с причиной для не-git/репо без коммитов), note «Files and terminals currently use the source workspace. The new worktree is created after you send.», поле имени; при ошибке создания draft и вложения сохраняются, тост показывает локализованную ошибку; у существующих задач переключателя нет. Чип `Worktree · <папка>` в шапке (title: ветка + полный путь), иконка и строка `skein/<name> · <путь>` в сайдбаре. Страница `Settings → Worktrees` включена в навигацию (группа Coding): настройки, «Managed worktrees» (Reveal, Delete… → при грязном «Back up and delete», Restore для бэкапов, пустое состояние), обновление списка, ниже — существующий сканер git worktree.

#### Блок B — AppShot

- **Настройка** `computerUse.appshot`: `enabled` + `shortcut: shiftShift | ctrlCtrl | altAlt | off` (по умолчанию Shift+Shift).
- **Конечный автомат** — `shared/appshot.ts`: двойное нажатие выбранного модификатора (оба края клавиши: tap ≤ 400 мс, второй tap начинается ≤ 250 мс после отпускания первого, срабатывание на отпускании второго); другой модификатор сбрасывает последовательность; не-модификаторы игнорируются; `off` выключен. Тот же алгоритм зеркалирован в C# helper-скрипте. Там же кроп-математика (`computeAppShotCrop`, `pickDisplayForWindow`, `physicalDisplayRect`), имя чипа `AppShot · <title>`.
- **Свой helper** — `qoderBridge/appshotScripts.ts`: PowerShell-скрипты пишутся в `<dataDir>/appshot/helper/`:
  - `appshot-helper.ps1` — скрытый процесс с `WH_KEYBOARD_LL` (SetWindowsHookEx + GetMessage), всегда возвращает `CallNextHookEx` (не блокирует ввод), без окон, игнорирует injected-события; при срабатывании асинхронно шлёт `POST http://127.0.0.1:<port>/appshot-trigger` с заголовком `X-Skein-Token`; чистое завершение при `dispose()`/выходе приложения; при `Off` не запускается;
  - `foreground-window.ps1` — DPI-aware Win32-проба: `GetForegroundWindow` + `DwmGetWindowAttribute(EXTENDED_FRAME_BOUNDS)`, если впереди Skein — верхнее видимое не-cloaked не-tool стороннее окно в z-порядке; JSON `{hwnd,pid,title,className,processName,rect,self,fallbackUsed}`.
- **Loopback-мост** — `qoderBridge/appshotServer.ts`: `127.0.0.1:0`, случайный токен на запуск (timing-safe сравнение), только `POST /appshot-trigger` (403 без/с неверным токеном, 404/405 на остальное), тело ≤ 4 КБ.
- **Захват** — `qoderBridge/appshotHost.ts`: проба окна → дисплей с максимальным пересечением → `desktopCapturer.getSources({ types:['screen'], thumbnailSize: physical size })` → кроп по rect окна → PNG в `<dataDir>/appshots/appshot-YYYYMMDD-HHMMSS-<rand>.png` → `AppShotPayload` с вложением (`kind: 'image'`, `name: 'AppShot · <title>'`, `path`, `previewUrl` data URL ≤ 6 МБ, `contextText` с заголовком/процессом/rect). Сериализация захватов очередью; `onCaptured` → IPC `computer-use:appshot-captured` → рендерер кладёт вложение в композер (из Settings — открывает New Task). При ошибке захвата сохраняется `lastError`, который виден в статусе.
- **UI**: в «+» композера — `Add AppShot` (то же по клику, с индикатором «Снимаем…»); чип-плитка изображения с `data-appshot="true"` и подписью `AppShot · title` (без ошибочного бейджа `by path`/`UIA` — см. фикс `shared/dnd.ts`); `Settings → Computer use → AppShot`: селектор шортката, статус (`data-running`, `data-available`, `data-enabled`, `data-shortcut`, текст + причина, честный статус недоступного рантайма без PowerShell), кнопка `Test AppShot` (кладёт снимок в новую задачу), настройка переживает рестарт.

#### Блок C — Side tasks

- **Модель** — `shared/sideTasks.ts`: TTL 24 ч от `createdAt` (граница точная, отсутствие/битая дата не считаются истёкшими), лимит 5 неистёкших side-задач на родителя (закрытые recoverable учитываются, истёкшие — нет), выбор активной вкладки с откатом на Main при закрытой/истёкшей, заголовок, `buildSideTaskContext` (заголовок родителя + до 4 строк recap + опционально выбранное сообщение ≤ 2000 символов; полная история не копируется), `clampPresetToParent` / `clampFileAccessToParent` (права не шире родителя), `sideTaskInheritance`.
- **Мост** (`registerBridge.ts`, `SIDE_TASKS_CREATE/CLOSE/REOPEN/CLEANUP`): `createSideTask` — проверка родителя (не side-задача → без вложенности) и лимита, отдельная сессия Goose в `cwd`/`workspaceId` родителя, модель/effort родителя, `permissionMode` = preset родителя (или дефолт настроек), `fileAccess`/`readOnlyRoots` родителя, системный промпт с унаследованным контекстом (`injectRulesIntoSession`), meta `sideTask: true`, `sideClosed`, `sideContext`, `parentSessionId`, `isSideTask: true`; фактические side-задачи помечены `sideTask`, чтобы не путать их с форками (у форков остаётся только `isSideTask`);
  - `closeSideTask`: временная (или истёкшая) — удаляется полностью (`deleteSessionCompletely`, каскад side-задач при удалении родителя); recoverable — `sideClosed: true`, остаётся в meta/goose;
  - `reopenSideTask`: истёкшую открыть нельзя (`SIDE_TASK_EXPIRED`), снимает `sideClosed`;
  - `cleanupSideTasks`: `expired` — удаляет истёкшие; `all` — recoverable помечает закрытыми, временные удаляет;
  - при старте (`reconcileSideTasksOnBoot` в `listSessionsSummary`): если `recoverableSideTasks` выключен — временные side-задачи удаляются (не переживают рестарт), сироты без родителя удаляются; пустые side-сессии (без сообщений) возвращаются в список из meta (`emptySideTasks`), т.к. `session/list` Goose их пропускает;
  - `createdAt` берётся из meta Skein (важно для TTL); права: `sessions.setFileAccess` клампит file access по родителю, `sendChatViaAcp` клампит `permissionMode` запроса по текущему preset родителя и синхронизирует meta; сайдбары/поиск/глобальный поиск/выбор активной задачи при старте исключают side-задачи.
- **UI**: `SideTaskTabs` в области задачи (Main task + открытые side tabs + «+»; running-индикатор, Expired-бейдж и disabled для истёкших; «+» disabled на лимите с причиной; close × с подтверждением); `ChatView` показывает выбранную side-вкладку со своим транскриптом/композером/стримингом, основная задача не меняется (её `activeTaskId`, статус и сообщения нетронуты); в side-вкладке селектор разрешений заменён на заблокированный чип с причиной, `FileAccessChip` скрыт, в шапке чип `Side task` с унаследованным контекстом в title. «+ → Open Side task» (`composer-plus-open-side-task`), «Ask in Side task» в контекстном меню сообщения (`message-context-side-task`) и в действиях под сообщением (`message-side-task`). В Task feed (`RightDock`) секция `Side tasks · N`: строки со статусом (Running/Idle/Closed/Expired), меткой Temporary/Recoverable, контекстом, кнопкой Reopen для закрытых recoverable, `Close all` и `Clean up expired` (с подтверждениями, disabled с причиной при отсутствии целей). `Settings → Task runtime → Recoverable side tasks` (`taskRuntime-recoverableSideTasks`). Строки RU+EN в `renderer/i18n/s22a.ts` (новый модуль, экспорт `s22aEn`/`s22aRu`, 2 строки в `i18n/index.ts`).

### Таблица «блок → что сделано → файлы → тесты → скриншоты»

| Блок | Что сделано | Файлы (основные) | Тесты | Скриншоты |
|---|---|---|---|---|
| A. Worktrees | Менеджер worktree (манифест, fetch, конфликты, бэкап ref+patch, Restore, лимит/автоочистка, защита чужих путей), режим Local/Worktree в новой задаче, задача в папке worktree, чипы в шапке/сайдбаре, Settings → Worktrees в навигации, архивация задачи | `shared/worktrees.ts`, `qoderBridge/worktreesHost.ts`, `qoderBridge/registerBridge.ts`, `qoderBridge/uiStore.ts`, `shared/ipc.ts`, `preload.ts`, `shared/session.ts`, `renderer/views/NewTaskView.tsx`, `renderer/components/Composer.tsx`, `TaskHeader.tsx`, `Sidebar.tsx`, `settings/CodingAndDevicesPanels.tsx`, `SettingsLayout.tsx`, `store/sessionStore.ts`, `utils/worktreeMessages.ts`, `i18n/s22a.ts` | unit `worktreesHost.test.ts` (6); E2E `e2e-s22.mjs` → `worktrees` | `S22-01-worktree-task.png`, `S22-02-settings-worktrees.png`, `S22-02b-settings-worktrees-light-ru.png` |
| B. AppShot | FSM двойного нажатия, свой PowerShell helper + loopback с токеном, Win32/DPI-проба активного окна + `desktopCapturer`-кроп, PNG в dataDir, чип `AppShot · title`, «+ → Add AppShot», Settings → Computer use (шорткат/статус/Test), персист настройки | `shared/appshot.ts`, `shared/computerUse.ts`, `shared/settings.ts`, `shared/dnd.ts`, `qoderBridge/appshotServer.ts`, `appshotHost.ts`, `appshotScripts.ts`, `registerBridge.ts`, `preload.ts`, `shared/ipc.ts`, `renderer/App.tsx`, `components/Composer.tsx`, `components/composer/ComposerAttachmentTile.tsx`, `settings/ComputerUseSettingsPanel.tsx` | unit `appshot.test.ts` (8), `appshotServer.test.ts` (3); E2E `e2e-s22.mjs` → `appshot` (3 запуска с рестартами) | `S22-03-appshot-chip.png`, `S22-03b-settings-appshot.png` |
| C. Side tasks | TTL/лимит/контекст/клампы прав, отдельные Goose-сессии side tasks, вкладки Main + до 5, «+ → Open Side task», «Ask in Side task», Task feed `Side tasks · N` + Close all/Clean up expired, закрытие с подтверждением, Recoverable side tasks + рестарт/истечение | `shared/sideTasks.ts`, `qoderBridge/registerBridge.ts`, `qoderBridge/uiStore.ts`, `shared/ipc.ts`, `preload.ts`, `shared/session.ts`, `renderer/store/sessionStore.ts`, `store/sideTasksStore.ts`, `views/ChatView.tsx`, `components/SideTaskTabs.tsx`, `components/RightDock.tsx`, `components/TaskHeader.tsx`, `components/Composer.tsx`, `components/transcript/MessageActions.tsx`, `MessageContextMenu.tsx`, `utils/sideTaskActions.ts`, `settings/TaskRuntimeSettingsPanel.tsx`, `Sidebar.tsx`, `i18n/s22a.ts` | unit `sideTasks.test.ts` (7); E2E `e2e-s22.mjs` → `sideTasks` (3 запуска с рестартами и истечением) | `S22-04-side-task-tab.png` |

### Проверки (финальный прогон)

| Проверка | Результат |
|---|---|
| `pnpm run typecheck` (ui/desktop) | exit 0 |
| `pnpm exec eslint "src/**/*.{ts,tsx}" --max-warnings 0 --no-warn-ignored` | exit 0 (0 errors / 0 warnings) |
| `pnpm run test:run` | exit 0: **129 passed / 2 skipped** файлов (131), **835 passed / 19 skipped** тестов (854). Новые: `worktreesHost.test.ts` 6, `appshot.test.ts` 8, `appshotServer.test.ts` 3, `sideTasks.test.ts` 7 |
| `node scripts/e2e-s22.mjs` (`test:s22-e2e`) | exit 0: `worktrees` PASS, `appshot` PASS, `sideTasks` PASS; 7 запусков Electron (включая рестарты), 0 ошибок консоли, `0 lingering goose.exe`, гигиена ярлыков (72 до, 0 новых), пользовательские каталоги Goose не изменены |
| Регресс `test:s16-e2e` | exit 0: 5/5 сценариев + instance C + гигиена |
| Регресс `test:s21-e2e` | exit 0: все сценарии S21/S21.1/S21.2 + Phase B + гигиена |
| Регресс `test:s23-e2e` | exit 0: side panel (12 проверок), content script, settings connector |
| `test:s16-4-e2e` (обновлены ожидания «скрыто» → включено) | exit 0: 10/10 сценариев + Phase B + гигиена |
| Проверка helper-скрипта | `appshot-helper.ps1` компилируется Windows PowerShell 5.1 (`Add-Type`, после замены `TickCount64` на wrap-safe `Environment.TickCount`); `foreground-window.ps1` проверен реальным запуском и E2E-захватом |
| `git status` | чистый; push не выполнялся; `resources/**` не менялись (упаковка `package-skein.mjs` не затронута) |

### Известные ограничения

- Реальный глобальный хук клавиатуры (физическое двойное нажатие Shift) в E2E не нажимался: E2E проверяет весь путь через loopback-мост с токеном (как его использует helper) и отдельно — компиляцию helper-скрипта; FSM проверен unit-тестами. Рекомендуется ручной smoke: `Settings → Computer use → AppShot → Test`, затем два быстрых Shift подряд на любом окне.
- AppShot снимает одну текущую активную панель дисплея (мультимониторный кроп выбирает дисплей с максимальным пересечением; отрицательные координаты/смешанный DPI разных мониторов не проверялись вживую).
- Worktree на Windows: если процесс (например, только что работавшая сессия) держит папку worktree как cwd, после удаления папка может остаться пустой до выхода процесса; запись помечается удалённой, ветка/файлы удалены, backup сохранён, Restore переиспользует пустую папку. Это поведение покрыто E2E (реальная сессия Goose).
- Side tasks: вложенность запрещена; в E2E не проверялся сценарий «несколько side-задач стримятся одновременно» (проверены параллельный стрим side + main и независимые ответы).
- Установщик (NSIS/portable) и `smoke-installed.mjs` в эту смену не пересобирались — это этап N/S22e; `resources/**` не изменялись, `package-skein.mjs` не затронут.
- Пустые side-сессии (без сообщений) переживают рестарт при включённой настройке Recoverable; их transcript пуст до первого вопроса.

### Аудит мёртвых кнопок

`docs/DEAD-BUTTONS-AUDIT.md` обновлён: строки S16-4 про `Settings → Worktrees`, `+ → AppShot`, секцию AppShot в Computer use и Side chats переведены из «скрыто» в «включено в S22a» со ссылками на проверки; добавлен раздел «S22a — Worktrees + AppShot + Side tasks» с таблицей всех новых контролов; уточнено, что `Open Side task` находится в «+» композера и в меню сообщения. `docs/KNOWN-EXCLUSIONS.md` (п. 13, 18) и `STATUS.md` обновлены.

---

## English Summary

Shift **S22a** (stage 1 of Qoder parity: blocks A–C) is complete on `main` in three green commits: `e4645e7` (Worktrees), `3c5796f` (AppShot), `dfe71db` (Side tasks). No push, no GitHub Release, no installer rebuild; `resources/**` untouched.

| Block | What was built | Tests | Screenshots |
|---|---|---|---|
| A. Worktrees | Main-process manager (`worktreesHost.ts`) with manifest `<dataDir>/worktrees.json`, managed folders `<dataDir>/worktrees/<repo>-<6chars>`, branches `skein/<name>`, optional `git fetch` before create, suffix on conflicts, backup `refs/skein/backup/<id>` + patch, Restore, limit-15 auto-cleanup only for worktrees without an active task, unmanaged/locked path guards. Local/Worktree mode in the New Task composer (git repo with commits only, draft survives failures), task cwd/files/terminal/checkpoints/diff inside the worktree, header chip + sidebar path, Settings → Worktrees in navigation (Reveal / Delete / Back up and delete / Restore), linked task archived on delete | unit `worktreesHost.test.ts` (6); E2E `worktrees` | `S22-01`, `S22-02`, `S22-02b` |
| B. AppShot | Modifier double-tap FSM (Shift+Shift default, Ctrl+Ctrl, Alt+Alt, Off), own hidden PowerShell `WH_KEYBOARD_LL` helper + token-protected loopback trigger server, DPI-aware Win32 foreground window probe (top-most foreign window when Skein is in front) + `desktopCapturer` crop, PNG under `<dataDir>/appshots`, composer chip `AppShot · title`, `+ → Add AppShot`, Settings → Computer use (shortcut selector, honest runtime status, Test into a new task), setting survives restart | unit `appshot.test.ts` (8), `appshotServer.test.ts` (3); E2E `appshot` (3 launches) | `S22-03`, `S22-03b` |
| C. Side tasks | TTL 24 h, limit 5, inherited context (parent title + recap + optional selected message, no full history), own Goose sessions in parent cwd/workspace with clamped permission preset and file access; Main + up to 5 side tabs, `+ → Open Side task`, `Ask in Side task` (message menu/actions), Task feed `Side tasks · N` with Close all / Clean up expired, close confirmation (temporary deletes; recoverable stays in Task monitor), `Recoverable side tasks` toggle, restart/expiry/cleanup, empty side sessions restored, cascade delete with parent | unit `sideTasks.test.ts` (7); E2E `sideTasks` (3 launches incl. restart and expiry) | `S22-04` |

Verification: typecheck exit 0; eslint 0/0; `vitest run` 129 passed / 2 skipped files, 835 passed / 19 skipped tests; `node scripts/e2e-s22.mjs` exit 0 (all three scenarios, 0 console errors, 0 lingering goose processes, shortcut/user-dir hygiene OK); regressions `test:s16-e2e` 5/5, `test:s21-e2e` exit 0, `test:s23-e2e` exit 0, `test:s16-4-e2e` 10/10 + Phase B. Known limitations: real physical keyboard double-tap was not pressed in E2E (loopback bridge path + helper compilation are verified; manual smoke recommended), single active display capture, Windows may leave an empty deleted worktree folder while a process holds it as cwd (restore reuses it), installer/smoke out of scope (S22e).
