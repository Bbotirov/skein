# S26 — отчёт по смене (остаток S25 + OpenCode Go + P2 + UI-проход) / Shift Report

Дата / Date: `2026-12-13`  
Автор / Author: `Bbotirov`  
Ветка / Branch: `main` (без `git push` и GitHub Release)  
Базовый коммит / Baseline: `a0df0a0`  
Финальный кодовый коммит / Final code commit: `da4086f`

---

## RU

### 1. Сводка и коммиты по этапам (Ф0–Ф6)

| Этап | Коммит | Что реализовано | E2E / Unit | Скриншот |
|---|---|---|---|---|
| Ф0 База | `a0df0a0` | Проверено чистое дерево, `typecheck` exit 0, базовые `parity-gaps,user-hooks` | `parity-gaps,user-hooks` PASS | — |
| Ф1.1–1.3 Паритет-остаток | `27f1c5b` | Agent CRUD (`Settings → Agent`), потребители 4 тумблеров уведомлений, `parity-gaps` | `settingsConsumers.test.ts`, `parity-gaps` | `S26-01`, `S26-02` |
| Ф1.4 OpenCode Go | `6908024` | Провайдер `https://opencode.ai/inference/go` (OpenAI Chat/Responses & Anthropic Messages), ключ `oc_sk_` в vault, авто-инъекция `x-opencode-session: ses_…` без утечки другим хостам, пресет Add Model; неаутентифицированный `GET /openai/v1/models` вернул HTTP 200; живой платный запрос `deepseek-v4.1-flash` + `/usage` ожидает `oc_sk_` ключ пользователя | `opencodeGoProxy.test.ts`, `keyVaultProxy.test.ts`, `s25Providers.test.ts` (21/21), `opencode-go` | `S26-18-opencode-go.png` |
| Ф2.1 A1 | `b591ffe` | Tool timeline: бейдж модели/субагента, копирование, фильтр ошибок, `TurnSummary.tsx` | `s26-a1-timeline` | `S26-03-a1-timeline.png` |
| Ф2.2 C2 | `ec46135` | Глобальные шорткаты (`Ctrl+L`, `Ctrl+Shift+V/X/K`, `?`) и `ShortcutsHelpModal.tsx` | `s26-c2-shortcuts` | `S26-04-c2-shortcuts.png` |
| Ф2.3 C1 | `8c2cb45` | Расширенная `CommandPalette.tsx` (файлы, 21 страница настроек, модели, MCP, Preview, recents) | `s26-c1-palette` | `S26-05-c1-palette.png` |
| Ф2.4 B4 | `8010718` | Подменю `+ → Skill` с поиском, списком и клавиатурой | `s26-b4-skill-submenu` | `S26-06-b4-skill-submenu.png` |
| Ф2.5 F8/F12 | `c0d05db` | Локализация RU/EN остаточных хвостов Memory, Rules, MCP | `s26-f8-i18n-tails` | `S26-07-f8-i18n-ru.png` |
| Ф2.6 D1 | `36b97ca` | Поле `source` («Почему запомнено») в `memoryHost.ts` и панели памяти | `s26-d1-memory-source` | `S26-08-d1-memory-source.png` |
| Ф2.7 H4/H5 | `e9483b2` | Тост завершения субагента, локальная очистка и экспорт транскрипта | `s26-h4-h5-subagent` | `S26-09-h4-h5.png` |
| Ф2.8 H8 | `4fafae3` | `BackgroundTasksPill.tsx` над композером с токенами `--task-*` | `backgroundTasksPill.test.ts`, `s26-h8-bg-pill` | `S26-10-h8-bg-pill.png` |
| Ф2.9 E1/E2 | `197a1d6` | `promptSnippets.ts`, подменю сниппетов, `Duplicate task`, массовые действия Sidebar | `promptSnippets.test.ts`, `s26-e1-e2-tasks-snippets` | `S26-11-e1-e2-tasks-snippets.png` |
| Ф2.10 A3 | `8dd4444` | `sessionBudget.ts`, `budgetStore.ts`, `SessionBudgetChip.tsx`, предупреждение 80% и soft/hard стоп | `sessionBudget.test.ts`, `s26-a3-budget` | `S26-12-a3-budget.png` |
| Ф2.11 E6/B4 | `25da460` | `sitesHost.ts` + `SitesModal.tsx` + пункт `+ → Sites` (статический HTML5 UTF-8 без BOM, автор `Bbotirov`) | `sitesHost.test.ts`, `s26-e6-sites` | `S26-13-e6-sites.png` |
| Ф2.12 A4 | `ad3515b` | `turnRecovery.ts`, `tool-retry-btn`, `turn-resume-btn`, редактирование/повтор последнего сообщения | `turnRecovery.test.ts`, `s26-a4-recovery` | `S26-14-a4-recovery.png` |
| Ф2.13 D2/D3 | `0a945da` | Редактор проектных правил `AGENTS.md` + валидация/превью, редактор/тест скиллов, per-task toggle, индекс поиска | `rulesSkillsD2D3.test.ts`, `s25SettingsSearch.test.ts`, `s26-d2-d3-rules-skills` | `S26-15-d2-d3-rules-skills.png` |
| Ф2.14 I1–I7 | `08d4858` | Единый реестр `quickActions.ts` и `RadialQuickMenu.tsx` (Shift+F10, портал, пропуск input/выделения) | `quickActions.test.ts`, `radial-menu` | `S26-16-radial-menu.png` |
| Ф2.15 H1/H2 | `e2c693c` | `SubagentWindowSurface.tsx` (`surface=subagent`), singleton `BrowserWindow`, поиск в доке, `Jump to parent` | `subagentsUi.test.ts`, `subagent-window` | `S26-17-subagent-window.png` |
| Ф2.16 G5/G2/G3 | `38407d6` | `StatusBar.tsx` + экспорт debug-бандла без секретов, per-hunk Accept/Reject + `Explain diff`, `GlobalSearch` (Web-вкладка и фильтр расширений) | `diagnosticsAndDiff.test.ts`, `s26-g5-g2-g3` | `S26-19-g5-g2-g3.png` |
| Ф2.17 G6/E5/E4 | `55cf9a6` | Dry-run панель в `ApprovalBanner`, fallback-цепочка моделей + `actual-model-indicator`, профили/история/cwd/Run selection в `TerminalPanel` | `fallbackAndDryRun.test.ts`, `s26-g6-e5-e4` | `S26-20-g6-e5-e4.png` |
| Ф2.18 Polish F + B2 | `baabac6` | `Tooltip` (400мс), `Skeleton`, `NotificationCenter` в TitleBar, сохраняемый ресайз `RightDock`, `SelectionQuickActions` в транскрипте | `polishF.test.ts`, `s26-f-polish` | `S26-21-f-polish.png` |
| Ф3.1 L-P2 | `4c620fc` | `pathGuards.ts` для `resolveShotPath`, `APP_SHOW_IN_FOLDER`, `SHARE_SAVE`, `ATTACH_FROM_PATHS` | `pathGuardsL2.test.ts` (4/4) | — |
| Ф3.2 K-P2 | `fb737dc` | Каталог цен `MODEL_PRICING_CATALOG` + `estimateSessionCostUsd`, бейдж `global-search-truncated`, `@file`-пикер композера, inline diff в чекпоинтах | `p2Features.test.ts` (4/4) | — |
| Ф3.3 J-P2 | `7b51fc8` | `EmptyState.tsx`, `pluralRuEn`, светлая тема boot splash в `index.html`, аудит CSS-токенов | `p2Features.test.ts`, `s26-f3-p2` | `S26-22-f3-p2.png` |
| Ф4 UI-проход | `d689eff` | Фикс контраста/фокуса/переносов/усечения по итогам аудита S25/S26, dark/light/RU/1180px проход | `detail-polish` | `S26-23`, `S26-24`, `S26-25` |
| Ф5 Фикс регресса | `d84afbb` | Очистка завершённых карточек питомца при повторном включении, `win.setBounds` от 1px DPI-дрейфа, статический шаблон `sitesHost` без console-ошибок в Preview sandbox | `s25PetActivity.test.ts`, `sitesHost.test.ts`, полный `test:s24-e2e` (44/44) | `S25-04-pet-cards.png` |
| Ф6 Фикс PTY-смоука | `da4086f` | Отделение класса `.terminal-profile-badge` от `.terminal-limited` в `TerminalPanel.tsx` / `global.css` | `s26-g6-e5-e4`, `smoke-installed.mjs` | `S26-20-g6-e5-e4.png` |

> S21 (встроенный браузер) по условиям смены не входит и не трогался.

---

### 2. Детальный UI-аудит и исправления (Ф4)

| Элемент | Найдено | Исправлено | E2E-сценарий |
|---|---|---|---|
| `.terminal-limited` (`global.css`) | Жёсткий цвет `rgba(230,206,106,0.14)` / `#e6ce6a` терял контраст в светлых темах | Переведено на токен `--warn` (тёмный `#ffd666`, светлый `#8a5a00` с AA-контрастом) | `detail-polish` (`S26-24-detail-light-1440.png`) |
| `TerminalPanel` бейдж профиля | Использовал `.terminal-limited` на реальном PTY-терминале, ломал детектор fallback без PTY | Вынесен отдельный класс `.terminal-profile-badge` с нейтральными токенами (`--bg-elevated`, `--text-muted`) | `s26-g6-e5-e4`, `smoke-installed.mjs` |
| Новые S26-контролы (`TerminalPanel`, `SelectionQuickActions`, `NotificationCenter`, `@file`) | Не хватало явных `:focus-visible`, `:active` и `aria-expanded` стилей | Добавлены `:focus-visible` (`--focus-ring-color`), `:active`, `aria-expanded` и hover-переходы | `detail-polish`, `s26-f-polish` |
| `StatusBar.tsx` модель | Длинный ID модели (`opencode-go::...`) мог расширять панель на 1180px | Добавлены `maxWidth: 220`, `textOverflow: 'ellipsis'`, `whiteSpace: 'nowrap'` и `title` | `detail-polish` (`S26-25-detail-ru-1180.png`) |
| `ApprovalBanner.tsx` (Dry-run) | `buildDryRunSummary` вызывался до проверки `!approval` → ошибка рендера при отсутствии pending approval | Добавлен guard `approval ? buildDryRunSummary(approval) : null` + защита `null`/`undefined` в `shared/dryRun.ts` | `s26-g6-e5-e4` (`S26-20-g6-e5-e4.png`) |
| CSS-токены (`tokens.css`) | Ссылки на `--warning`, `--space-5`, `--bg-surface`, `--bg-canvas`, `--border`, `--accent-soft`, `--shadow-sm`, `--shadow-md` отсутствовали в `:root` | Определены в `:root` через базовые токены темы для всех 8 тем | `s26-f3-p2` (`S26-22-f3-p2.png`) |
| Boot splash (`index.html`) | Только тёмный фон при старте даже при светлой теме ОС | Добавлен `@media (prefers-color-scheme: light)` со светлыми токенами | `detail-polish` |
| `sitesHost.ts` стартовый HTML | Инлайн `<script>` внутри `sites/<name>/index.html` блокировался песочницей Preview `sandbox=""`, засоряя консоль | Заменён на чистый статический HTML5 + CSS шаблон без `<script>` (0 ошибок консоли) | `s26-e6-sites`, полный `test:s24-e2e` |
| `PetActivityModel` и `computerUseBanner.ts` | Старые завершённые карточки (90с) и 1px DPI-сдвиг `win.setPosition` ломали `pet-activity` при полном прогоне | Добавлен `clearFinished()` при включении питомца и `win.setBounds` с сохранённым размером при перетаскивании | полный `test:s24-e2e` |

---

### 3. Проверки Ф5 (логи в `Agent-Workspace\_tmp\s26\`)

| Проверка | Команда | Результат | Примечание |
|---|---|---|---|
| TypeScript | `pnpm run typecheck` | Exit `0` | Повторено после финальных правок |
| ESLint | `pnpm exec eslint "src/**/*.{ts,tsx}" --max-warnings 0 --no-warn-ignored` | Exit `0` (0/0) | Строго без предупреждений |
| `lint:check` | `pnpm run lint:check` | Exit `1` | Ожидаемое падение upstream `i18n:check` (`src/i18n/messages/en.json` отсутствует — используется `renderer/i18n/{en,ru}.ts`, как зафиксировано в `S25-REPORT.md`); `tsc` и `eslint` внутри проходят чисто |
| Vitest | `pnpm run test:run` | Exit `0` | `115 passed \| 2 skipped (117)` файлов, `759 passed \| 19 skipped (778)` тестов (2 файла и 19 тестов — исходные skip в `node-launchers.test.ts`, `githubUpdater.staging.test.ts`, `gooseServe.test.ts`, `desktopFileAccess.test.ts`) |
| E2E s16 | `pnpm run test:s16-e2e` | Exit `0` | 5/5 + живой NVIDIA NIM + гигиена |
| E2E s16-2 | `pnpm run test:s16-2-e2e` | Exit `0` | 8/8 + Phase B + гигиена |
| E2E s16-3 | `pnpm run test:s16-3-e2e` | Exit `0` | 8/8 (A–H, в т.ч. Notepad HUD) + Phase B + гигиена |
| E2E s16-31 | `pnpm run test:s16-31-e2e` | Exit `0` | 2/2 (subagents, frames) + Phase B + гигиена |
| E2E s16-3-2 | `pnpm run test:s16-3-2-e2e` | Exit `0` | 8/8 + Phase B + гигиена |
| E2E s16-3-3 | `pnpm run test:s16-3-3-e2e` | Exit `0` | 5/5 + Phase B + гигиена |
| E2E s16-4 | `pnpm run test:s16-4-e2e` | Exit `0` | 10/10 + Phase B + гигиена |
| E2E s17 | `pnpm run test:s17-e2e` | Exit `0` | 3 стресс-сценария + 5 циклов + гигиена |
| E2E s17-models | `pnpm run test:s17-models-e2e` | Exit `0` | 10/10 + проверка утечек vault |
| E2E s18 | `pnpm run test:s18-e2e` | Exit `0` | 12/12 + Phase B + Phase C + гигиена |
| E2E s20 | `pnpm run test:s20-e2e` | Exit `0` | 11/11 + Phase B + гигиена |
| E2E s24 (полный) | `pnpm run test:s24-e2e` | Exit `0` | 44/44 сценариев + Phase B + гигиена, 0 ошибок консоли, 0 остаточных `goose.exe` |

---

### 4. Сборка установщика и smoke установленной сборки (Ф6)

- Сборка `node scripts/package-skein.mjs`: **Exit `0`** (без изменения версии `1.0.0`, артефакты продублированы в `C:\Users\user\Desktop\Agent-Workspace\skein-runs\s26-verify\`):
  - `Skein-1.0.0-win32-x64-setup.exe` (`158.1 MB`), SHA256: `738baa937d7b5fd69990e4bee381ece953b588bce43e57f3564a248a86ab22e6`
  - `Skein-1.0.0-win32-x64-portable.zip` (`230.6 MB`), SHA256: `fa9dbb57dba21d5f2ff7af8ad20110ee23146f8097151fb6eedc37dafab4d818`
- Smoke установленной сборки `node scripts/smoke-installed.mjs`: **Exit `0`**, `LINGERING=0`:
  - Тихая установка NSIS `23544 ms`; живой прогон NVIDIA NIM (`nvidia/nemotron-3-nano-omni-30b-a3b-reasoning`, ответ за `4819 ms`); терминал на ConPTY (`pid 22908`, 0 `.terminal-limited`); 16 встроенных MCP; плагин + hooks Test ok; утечек ключа в `%APPDATA%\Skein` нет (`0`); деинсталляция `/S` прошла чисто.
  - Метрики 3 запусков: `coldStartMs` max `2091` (бюджет `< 3500`), `idleMainRendererMB` max `391` (бюджет `< 400`), `idleCpuPercent` max `4.8%` (бюджет `< 5%`).

---

## EN

Shift S26 completed the full S25 remainder plus Phase 1.4 (`OpenCode Go`), all 18 blocks A–I, P2 (`L-P2`, `K-P2`, `J-P2`), the detailed UI polish pass (`detail-polish` across `1440px` dark/light EN and `1180px` dark RU), full regression (`typecheck` 0, `eslint` 0/0, `vitest` 115 passed / 2 skipped, all 12 E2E suites `s16`…`s24` exit `0`, 0 lingering processes), and NSIS + portable packaging with `smoke-installed.mjs` passing all budgets (`exit 0`). S21 (built-in browser) remained excluded as specified, and live paid `OpenCode Go` `deepseek-v4.1-flash` `/usage` verification awaits a user `oc_sk_` Console key (unauthenticated `GET /inference/go/openai/v1/models` returned HTTP 200). No `git push` or GitHub Release was executed.
