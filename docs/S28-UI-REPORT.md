# S28-Ф7c — финальный отчёт (сегмент 3: Step 0 → W23 → W24 → W25 → W26 → W27)

> Примечание S29 (K8): скриншоты `docs/shots/*`, упомянутые в этом отчёте, удалены из репозитория коммитом `36b0d9b` (очистка диска по просьбе Bbotirova); пути оставлены как исторические имена файлов.


Дата: 2026-12-19. Репозиторий: `qoder-goose-shell`, ветка `main`. База сегмента: `cdd5fe8`. Push и публикация (GitHub Release, упаковка установщика) **не выполнялись**.

## 1. Итог и коммиты

| Шаг | Коммит | Суть |
|---|---|---|
| Step 0 | `b6f8a9c` | `fix(s28): guard fire-and-forget loadTask rejections during engine restart` — `.catch(() => undefined)` в `setActiveTaskId`/`hideTask`/`deleteTask` (`store/sessionStore.ts`) и `App.tsx` `onStateChanged`; `e2e-s17-models` → ALL 10 STEPS PASSED. |
| W23 | `0f8b724` | `feat(s28-w23): make browser companion sheets and confirms accessible with synced tokens` — sidepanel sheets `role=dialog/aria-modal/labelledby`, backdrop/`--scrim`, focus trap/return, confirm/permission `aria-labelledby/describedby`, safe initial focus, Esc→безопасная кнопка + live hint; target sizes 24/28; `aria-describedby` pair inputs; empty states; `i18n-boot.js` ранний RU/EN + `document.title`; anchor comment + `__tests__/s28ExtensionTokens.test.ts` (10 hex синхронизированы с `tokens.css` bee-dark); dist пересобран и закоммичен. |
| W24 | `07e99b8` | `feat(s28-w24): sweep i18n leftovers, whitelist literals and apply value renames` — ключи `s28.toast.tone.*`, `a11y.floatingHelp`, `changes.none/noLineDelta`, `extension.loadingModels/initializing`, `computerUse.*`, `taskRuntime.*`, network diagnostics, `wiki.refresh`; EN labels 23 shortcuts синхронизированы с `DEFAULT_SHORTCUTS`; §4.8 переименования в EN/RU; свип HelpButton/NotificationCenter/ShortcutsHelpModal/WorkspaceToolsButtons/ManageModelsModal/PluginAppModal/ComputerUseBannerSurface/Network diagnostics/TaskRuntimeSettingsPanel/ToolGroup/RepoWikiView; `s28I18n.test.ts` расширен до 10 тестов; индекс поиска настроек перегенерирован. |
| W25 | `a6573cc` | `feat(s28-w25): fix keyboard tabs, target sizes, landmarks and reduced motion` — `s28A11y.test.ts` + `s28ShortcutsParity.test.ts`; `components/ui/tabList.ts` + roving tabindex/`aria-controls`/`tabpanel` для OfficePreview, Wiki, Automations, Attention, Extensions, ManageModels, PluginAppModal, GlobalSearch, Archived, Browser/Preview/Terminal; target sizes ≥24 (toggle 40×24 и др.); focus ring 2px accent-text + outline-offset 2px; landmarks (`footer` StatusBar, aria-label aside Sidebar/RightDock/Wiki); `sr-only` подсказка `composer.noModel` через `aria-describedby`; reduced-motion: универсальный блок 0ms/1 итерация, статичные индикаторы, `pop-in` через `--motion-fast`, токены `--transition-*` → 0ms; скрин `docs/shots/S28-w25-reduced-motion.png`. |
| W26 | `251e9c8` | `feat(s28-w26): capture final 8-theme, RU and adaptive screenshot matrix` — `scripts/s28-visual-shots.mjs`: `final` (52 PNG: 4 ключевых экрана × 8 тем, RU 6, extras 14), `adapt` (28 PNG: 1180×720, 960×700, 640×700, 560×560 × 7 экранов), расширен `smoke8` (Wiki/Attention/Extensions/Automations); 0 console/page errors. |
| W27 fix | `ffb966f` | `fix(s28-w27): fix stale task reload race, computer-use focus and e2e selectors` — `store/sessionStore.ts` (`loadTask` не возвращает задачу, удалённую/скрытую во время in-flight загрузки); `resources/mcp-servers/computer-use-mcp.mjs` (`Focus-Win`: `BringWindowToTop`, повторы, Alt-fallback — Notepad/HUD сценарий H); `TaskContextMenu.tsx` (More открывается на hover и click); селекторы E2E под R-01/R-06 без потери parity (`aside button` + `.sidebar-nav-label`), fallback `.left-rail-new` в `scripts/lib/menu.mjs`, `e2e-s17-audit` (сброс persisted `skein.ui.*` оверлеев, `Toggle right panel`, `Close window`), синхронизация s16/s18/s20/s22/s24/clean-profile/smoke/visual. |
| W27 docs | `docs(s28): record segment 3 W23-W27 results and report` | этот отчёт, `docs/S28-UI-PROGRESS.md`, `docs/DEAD-BUTTONS-AUDIT.md`, `STATUS.md`; полный регресс 22/23 и 15 гейтов. |

Замороженные `docs/S28-UI-PLAN.md` и `docs/S28-UI-PLAN-REVIEW.md` не изменялись; `docs/S28-UI-PLAN-FIXES.md` актуален (traceability R-01..R-26 / B-1..B-7 не менялась).

## 2. Что/где изменено (сегмент 3)

- `ui/desktop/resources/browser-companion/extension/{sidepanel.html,sidepanel.css,sidepanel.js,i18n-boot.js}`, `dist/*` — W23.
- `ui/desktop/src/renderer/i18n/s28.ts`, `settings/settingsSearchIndex.json`, перечисленные компоненты/панели — W24.
- `ui/desktop/src/renderer/components/ui/tabList.ts`, `styles/global.css`, `styles/tokens.css`, `components/{Composer,GlobalSearch,RightDock,Sidebar,StatusBar,TerminalPanel}.tsx`, `components/dock/{BrowserPanel,OfficePreview,PreviewPanel}.tsx`, `components/modals/ManageModelsModal.tsx`, `components/mcpApps/PluginAppModal.tsx`, `settings/ArchivedSettingsPanel.tsx`, `views/{AutomationsView,RepoWikiView,SecondaryViews}.tsx`, `__tests__/{s28A11y,s28ShortcutsParity}.test.ts` — W25.
- `scripts/s28-visual-shots.mjs`, `docs/shots/S28-after-*.png` (52), `docs/shots/S28-adapt-*.png` (28) — W26.
- W27 fix `ffb966f`: `ui/desktop/src/renderer/store/sessionStore.ts`, `ui/desktop/resources/mcp-servers/computer-use-mcp.mjs`, `ui/desktop/src/renderer/components/TaskContextMenu.tsx`, `scripts/{clean-profile-check,e2e-s16,e2e-s16-3,e2e-s16-3-2,e2e-s16-3-3,e2e-s16-4,e2e-s17-audit,e2e-s17-models,e2e-s18,e2e-s20,e2e-s22,e2e-s24,s28-visual-shots,smoke-installed}.mjs`, `scripts/lib/menu.mjs`; `docs/S17-AUDIT-RAW.json`, `docs/perf/S20-stream.json`, `ui/desktop/resources/browser-companion/dist/BUILD.json` после E2E возвращены к HEAD.
- `docs/S28-UI-REPORT.md`, `docs/S28-UI-PROGRESS.md`, `docs/DEAD-BUTTONS-AUDIT.md`, `STATUS.md` — W27.

Паритет: `node scripts/s28-parity-check.mjs` — **PASS**: 1190 testid, 2453 EN / 2497 RU ключей, 23 shortcuts, 296 `window.qoder.*`, 299 attr selectors, 258 text locators; style-gate: TSX hex 77/96, дробные px 5/8, inline fontSize 333/582; global.css hex 30/35, дробные px 131/138; новых hex/дробных px/inline fontSize нет. `package.json`, `shared/ipc.ts`, `preload.ts`, `main.ts` в сегменте 3 не менялись (новых зависимостей/IPC/settings-ключей нет).

## 3. Гейты §7.1 (фактические результаты)

| # | Гейт | Результат |
|---|---|---|
| 1 | typecheck / eslint / build / build:browser-companion | **PASS**: `pnpm run typecheck` 0; `pnpm exec eslint "src/**/*.{ts,tsx}" --max-warnings 0 --no-warn-ignored` 0/0; `pnpm run build` exit 0; `pnpm run build:browser-companion` exit 0 (после сборки `dist/BUILD.json` возвращён к HEAD). |
| 2 | Unit | **PASS**: `pnpm run test:run --maxWorkers=4` — **155 passed / 2 skipped (157 files), 1048 passed / 19 skipped (1067 tests)**; новые `s28A11y` (10), `s28ShortcutsParity` (5), `s28ExtensionTokens` (5), `s28I18n` (10), `s28ColorContrast`, `s28Primitives` зелёные; старые тесты не удалялись/не ослаблялись. |
| 3 | E2E-регресс 22/23 | **PASS** (с учётом повторных одиночных прогонов, см. §4): 14 из 19 запусков основного прогона exit 0; `s16-2`, `s17-models`, `s21`, `s23b` — timeout/cleanup-флейки основного прогона, одиночные перезапуски exit 0; `s24` — полный прогон упал на известном флейке `s26-g6-e5-e4`, изолированный `s24-tail` (4 сценария + Phase B + hygiene) PASS; `e2e-s23d-policy` не запускался. |
| 4 | Паритет локаторов | **PASS**: `s28-parity-check` PASS; 24 выражения-testid по местоположениям, атрибутные/текстовые локаторы и `<aside>` сохранены. |
| 5 | Паритет шорткатов | **PASS**: 23 `DEFAULT_SHORTCUTS` неизменны; `s28ShortcutsParity.test.ts` (modal guard + исключения Ctrl+Shift+X/Ctrl+W/F11, Shift+Shift main-process инвариант, Ctrl+Shift+V editable guard, Esc plan-stop, приоритет Shift+F10/ContextMenu) + `shortcuts.test.ts` зелёные; `e2e-s24` `s26-c2-shortcuts` в полном регрессе. |
| 6 | Паритет IPC/меню | **PASS**: `shared/ipc.ts`/`preload.ts`/`main.ts` не изменялись в сегменте 3; `native-menus` в `e2e-s24` зелёный; 296 `window.qoder.*` сохранены. |
| 7 | i18n | **PASS**: 2453 EN / 2497 RU ключей (+22 RU плюральных форм), ни один ключ не удалён; `s28I18n` 10/10; literal attr whitelist 9 записей; переключение языка меняет `document.documentElement.lang` (W26 RU-снимки). |
| 8 | Темы/контраст/стили | **PASS**: `s28ColorContrast` все 8 тем WCAG AA + 1.4.11; `s25ColorTokens` зелёный; `s28ExtensionTokens` 5/5; 8 схем переключаются, 0 console errors на всех экранах W26; style-gate без новых hex/дробных px/inline fontSize. |
| 9 | Клавиатура/фокус/a11y | **PASS**: `s28A11y` 10/10, `s28ShortcutsParity` 5/5; `e2e-s24` `j-p1-a11y` PASS; focus ring 2px accent-text во всех 8 темах; target ≥24; reduced-motion 0ms/статика (runtime-смоук: transition 0s, animation none); approval Esc не подтверждает. |
| 10 | Адаптив | **PASS**: W26 `--set adapt`: 1180×720, 960×700, 640×700, 560×560 × 7 экранов — 0 horizontal overflow, focusable controls > 0, Tab focus работает, 28 PNG ожидаемых размеров; `smoke8` 8 тем × 7 экранов — 0 overflow; `e2e-s21` сц.12 (960/640) в полном регрессе. |
| 11 | 0 dead buttons | **PASS**: автогрепы 0 совпадений; `e2e-s17-audit` — 547 контролов: works 467, NO-EFFECT 0, already-active 3, single-option 0, click-error 2 (Home overlay перехватывает `newtask-card-more`/`newtask-activity-toggle`), unstable 33, disabled 30, destructive-skipped 12; целевой допрогон `Composer model menu,Composer effort menu,Context popover,Right dock` — 22 контрола: works 17, NO-EFFECT 1 (контекстный `dock-expand-all` при уже развёрнутых секциях), single-option 1, unstable 1, disabled 2; `docs/DEAD-BUTTONS-AUDIT.md` актуализирован (раздел S28 W23–W27); новых кнопок-заглушек нет. |
| 12 | Перф/зависимости | **PASS**: `package.json` без новых зависимостей; новых settings-ключей/миграций нет; бесконечные анимации только у индикаторов процессов и статичны в reduced-motion; `e2e-s20` (включая perf-stream) в полном регрессе. |
| 13 | Чистота | **PASS**: дерево чистое после финального docs-коммита; temp-каталоги удалены; пользовательские каталоги не затронуты; `git push` не выполнялся; `docs/S28-UI-PLAN-REVIEW.md` не изменялся. |
| 14 | Документы | **PASS**: этот отчёт, `docs/S28-UI-PROGRESS.md` (все пункты [x]), `docs/DEAD-BUTTONS-AUDIT.md`, `STATUS.md`; `docs/S28-UI-PLAN-FIXES.md` актуален; `docs/shots/S28-*.png` на месте. |
| 15 | Визуальный эталон W2.5 | **PASS**: эталон 6 PNG `S28-proto-{home,chat,settings}-{bee-dark,bee-light}.png` утверждён Bbotirovым (сегмент 2); W26-снимки `S28-after-*-bee-{dark,light}.png` сверены: RMSE 0.077–0.126 к proto (осознанные изменения W3–W25), цвета/иерархия/токены сохранены; before/proto/theme/after/adapt снимки в `docs/shots`. |

## 4. Полный E2E-регресс (22 из 23; `e2e-s23d-policy` не запускался)

Условия: Git Bash, `export PATH=/usr/bin:/bin:$PATH`, temp-профили, разблокированный стол; `e2e-s23d-policy.mjs` исключён (HKCU policy системного Chrome — только с явного согласия Bbotirova).

Основной прогон: `skein-runs/w27-e2e-final-all/summary.txt` (18 запусков + `s24-tail`). Повторные одиночные прогоны флейков: `skein-runs/w27-e2e-retry/summary.txt`.

| Скрипт | Результат | Время | Примечание |
|---|---|---|---|
| `e2e-s16` | PASS | 36s | — |
| `e2e-s16-2` | PASS после перезапуска | 50s → 42s | В основном прогоне все 8 сценариев PASS, exit 1 на очистке: `Timed out after 10000ms waiting for 0 lingering goose.exe after Instance A`; одиночный перезапуск exit 0. |
| `e2e-s16-3` | PASS | 227s | Включая Notepad HUD-сценарий H. |
| `e2e-s16-3-1` | PASS | 37s | — |
| `e2e-s16-3-2` | PASS | 51s | — |
| `e2e-s16-3-3` | PASS | 39s | — |
| `e2e-s16-4` | PASS | 104s | — |
| `e2e-s17` | PASS | 164s | — |
| `e2e-s17-audit` | PASS | 1038s | 547 контролов: works 467, NO-EFFECT 0, already-active 3, single-option 0, click-error 2 (Home overlay перехватывает `newtask-card-more`/`newtask-activity-toggle`), unstable 33, disabled 30, destructive-skipped 12; Right dock в полном прогоне собрал 0 контролов (целевой допрогон — 22 контрола, NO-EFFECT 1 контекстный `dock-expand-all`). |
| `e2e-s17-models` | PASS после перезапуска | 94s → 45s | В основном прогоне первые 5 шагов PASS, затем timeout 45s ожидания ответа `MODELS_ADD_OK via demo-chat-small` после restart; одиночный перезапуск — `ALL 10 STEPS PASSED`, exit 0. |
| `e2e-s18` | PASS | 130s | — |
| `e2e-s20` | PASS | 71s | Включая perf-stream; артефакт `docs/perf/S20-stream.json` возвращён к HEAD. |
| `e2e-s21` | PASS после перезапуска | 80s → 65s | В основном прогоне сценарии 0/1 PASS, сценарий 2 `navigate-read-click` — timeout 60s ожидания `S21_NAV_DONE`; одиночный перезапуск exit 0. |
| `e2e-s22-all` | PASS | 214s | Объединяет `s22`/`s22b`/`s22c`/`s22d`. |
| `e2e-s23` | PASS | 22s | — |
| `e2e-s23b` | PASS после перезапуска | 110s → 9s | В основном прогоне лог дошёл до `ALL REAL-EXTENSION CHECKS PASS`, затем зависание в `finally` (node убит, exit 127); одиночный перезапуск exit 0. |
| `e2e-s23c` | PASS | 12s | — |
| `e2e-s24` | FAIL (известный флейк) | 395s | 40 сценариев PASS, затем `s26-g6-e5-e4`: timeout 60s ожидания `S26_G6_PONG`. |
| `e2e-s24 S24_ONLY=s26-g6-e5-e4,s26-f-polish,s26-f3-p2,detail-polish` | PASS | 30s | 4 сценария + Phase B (restart state) + hygiene, 0 errors, `docs/shots/S26-*` возвращены к HEAD. |

Итог: 22/23 скриптов покрыты; `e2e-s23d-policy` не запускался. После прогона отслеживаемые не-S28 файлы (`docs/shots/*`, `docs/perf/S20-stream.json`, `docs/S17-AUDIT-RAW.json`, `ui/desktop/resources/browser-companion/dist/BUILD.json`) возвращены к HEAD, временные профили удалены.

## 5. Скриншоты

- `docs/shots/S28-before-{home,chat,settings}-{bee-dark,bee-light}.png` (6, W0) и `S28-proto-{home,chat,settings}-{bee-dark,bee-light}.png` (6, W2.5 эталон) — сохранены.
- `docs/shots/S28-after-<screen>-<palette>-<mode>.png`: 4 ключевых экрана (home, chat, settings→Appearance, RepoWiki) × 8 схем = 32 PNG, 1445×768.
- `docs/shots/S28-after-{automations,attention,extensions,palette,global-search,models,shortcuts}-bee-{dark,light}.png`: 14 PNG, 1445×768.
- `docs/shots/S28-after-{home,chat,settings,wiki,attention,extensions}-ru-bee-dark.png`: 6 PNG, 1445×768.
- `docs/shots/S28-adapt-{1180x720,960x700,640x700,560x560}-{home,chat,settings,wiki,attention,extensions,automations}.png`: 28 PNG, точные размеры вьюпорта.
- `docs/shots/S28-theme-<palette>-<mode>.png` (8, W1) и `docs/shots/S28-w25-reduced-motion.png` — сохранены.
- Итого `S28-*.png`: 101 файл (~8.3 МБ). Все `after`/`adapt` файлы имеют заявленные размеры, непустые (ImageMagick mean/std), 0 console/page errors при съёмке.

## 6. Открытые хвосты / ограничения

- `e2e-s23d-policy` не запускался (исключён по R-19/B-5; требует явного согласия Bbotirova).
- Флейки основного прогона (перепроверены одиночно на финальном дереве, все PASS): `s16-2` — очистка `lingering goose.exe`; `s17-models` — restart-persistence reply; `s21` — `navigate-read-click` reply; `s23b` — зависание в `finally` после `ALL REAL-EXTENSION CHECKS PASS`.
- `s24` в полном прогоне падает на известном флейке `s26-g6-e5-e4` (timeout ожидания `S26_G6_PONG`); изолированный хвост `s24-tail` (4 сценария + Phase B + hygiene) PASS, как и в статусе S27.
- Матрица §7.2 покрыта снимками ключевых экранов и доступных поверхностей (Home, Chat, Settings→Appearance, RepoWiki, Automations, My Attention, Extensions, CommandPalette/GlobalSearch/ManageModels/Shortcuts, адаптив 4 размеров); тяжёлые состояния (файловый Preview/Office/Terminal/Browser с контентом, Pet-окно) покрыты соответствующими E2E/юнитами и не имеют отдельных W26-снимков (осознанное ограничение времени сегмента; поведение и паритет подтверждены E2E-регрессом).
- Push, GitHub Release и публикация установщика не выполнялись.
