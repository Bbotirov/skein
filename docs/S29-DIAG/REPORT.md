# S29 — Финальный отчёт полной диагностики Skein (приложение + Browser Companion)

Дата: 2026-12-20. Репозиторий: `qoder-goose-shell`, ветка `main`, база `1fb5019`, смена в рамках 24-часового окна (старт ~01:40 UTC+5).
Артефакты: `docs/S29-DIAG/{README,FINDINGS,COVERAGE,ROUNDS,PROGRESS,REPORT}.md`; логи прогонов — `C:\Users\user\Desktop\Agent-Workspace\skein-runs\`.

## 1. Итог
- Найдено: **20 находок** (F-001..F-020): **19 fixed**, **1 wontfix** (F-018 — артефакт эвристики аудита, не баг), open 0. F-019 (regex env-override `GOOSE_MAX_ACTIVE_AGENTS`, S5) и F-020 (native host: `manifest.path` указывал на JSON вместо `.cmd`-обёртки, S2) найдены и исправлены супервизором на приёмке (`82970c6`, `f6f8c09`).
- По серьёзности: **S1 — 0**, **S2 — 4** (F-001, F-002, F-004, F-020), **S3 — 8** (F-003, F-005..F-010, F-017), **S4 — 6** (F-011..F-016), **S5 — 2** (F-018, F-019).
- Закрыты все известные баги супервизора K1..K9. K4 вскрыл реальную S2-утечку: Goose держал до 100 сессий с ~16 MCP-процессами каждая, и после ~44 задач новые ходы зависали.
- Ветка `main` запушена fast-forward (без force), релиз 1.1.0 не менялся.

## 2. Исправленные баги и коммиты
| F-ID | Суть | Коммит |
|---|---|---|
| F-001 (K1, S2) | Custom reasoning-модели: полный список `off/low/medium/high/max` в UI, ACP `thinking_effort`, инъекция `reasoning_effort` в model proxy (`off`→`none`); снимок goose `['off']` больше не затирает выбор | `e00d6b1` |
| F-002 (K2, S2) | Fallback модели в Composer не перезаписывает `defaultModelId` до гидратации settings+session | `e00d6b1` |
| F-003 (K3, S3) | `e2e-s17-audit` Home: floating drawer браузера закрывается в `goHome` перед контролами; поведение S21 (drawer <1400px) сохранено; Home 0 click-error | `433e787` |
| F-004 (K4, S2) | Причина зависания s24: лимит резидентных сессий Goose (100) вёл к накоплению сотен MCP-процессов; Skein передаёт `GOOSE_MAX_ACTIVE_AGENTS=8` (LRU-вытеснение). Доп.: гонка `automation-runs` и таймаут `s26-g6-e5-e4` | `9e06bed`, `433e787` |
| F-005..F-008 (K5a-d, S3) | Стабилизация E2E: cleanup 20с, s17-models reply 90с, s21 S21_NAV_DONE 120с, s23b teardown (`closeAllConnections`+гонки+rmSync retries) | `433e787` |
| F-009 (K6, S3) | Расширение: чтение `chrome.runtime.lastError` в `port.onDisconnect` — нет Unchecked runtime.lastError / кнопки «Ошибки» при отсутствии native host | `a8c60ad` |
| F-010 (K7, S3) | Профили моделей standalone-агента в `chrome.storage.local` + два шаблона (DeepSeek V4.1 Flash 1214 / Nemotron 3.5 Super VL), миграция и зеркалирование `skeinAgentConfig`, UI, IPC, unit-тест `x-opencode-session` | `a8c60ad` |
| F-011 (K8, S4) | `stage-ripgrep` не затирает полный `ripgrep-LICENSE.txt`; в 5 доков добавлены пометки об удалённых `docs/shots` (`36b0d9b`) | `0af7951` |
| F-012 (K9, S4) | Аудит `docs/KNOWN-EXCLUSIONS.md` (п.1–45), актуализированы п.17, 38, 43 | `0af7951`, `9e06bed` |
| F-013 (S4) | `agentSaveFail`→`agentFail` в sidepanel (литерал ключа в ошибке сохранения) | `a8c60ad` |
| F-014 (S4) | Model proxy больше не пересылает `agent-session-id`/`agent-tool-call-request-id` провайдеру | `e00d6b1` |
| F-015..F-016 (S4) | Статус «нужен ключ» при выборе шаблона профиля; «+ New profile» создаёт новый профиль, а не перезаписывает активный | `1cfd324`, `321a4b8` |
| F-017 (S3) | E2E-аудит больше не запускает реальные Chrome/Edge при клике «Open chrome://extensions/edge://extensions» (`QODER_E2E=1` guard в IPC) | `562d10b` |
| F-018 (S5) | Аудит-замечания NO-EFFECT/unstable — артефакты эвристики (select без DOM-мутации, E2E no-op, динамические списки), не баги; wontfix с обоснованием | — |

## 3. Гейты и проверки (финальное дерево)
- `pnpm run typecheck` — **0**; `eslint "src/**/*.{ts,tsx}" --max-warnings 0` — **0/0**.
- `pnpm run test:run --maxWorkers=4` — **156 passed / 2 skipped файлов; 1057 passed / 19 skipped тестов** (новые: `s29EffortProxy`, расширены `effortMapping`, `stores`, `agentCore`, `gooseServe`).
- `pnpm run build` — OK; `node scripts/build-browser-companion.mjs` — OK; `node scripts/pack-extension.mjs` — OK (`skein.crx` CRX3, 27 файлов, id `gogomfoklfffplkilfddhncghhlgmcln`); `extensionKey.test.ts` PASS.
- `node scripts/s28-parity-check.mjs` — **PASS** (1190 testids, 2453 EN / 2497 RU, 23 shortcuts, 296 `window.qoder.*`, 299 attr selectors, 258 text locators; новых hex/дробных px/inline fontSize нет).
- `node scripts/s28-visual-shots.mjs --set smoke8` — PASS (8 тем, 0 console/page errors); `--set adapt` — PASS (28 PNG, 1180/960/640/560).
- Живые проверки: goose 1.62 ACP probe (custom provider only off vs built-in `opencode_go` 5 значений); Playwright-Chromium с распакованным `dist` (`probe-k7.mjs`: 2 профиля, переключение, runtimeErrors 0); `e2e-s23b`/s23c на реальном расширении.
- `e2e-s17-audit` (полный): 543 controls, works 476, NO-EFFECT 4 (объяснены F-018), single-option 1, **click-error 0**, unstable 22, disabled 21, destructive-skipped 12; exit 0.
- Пользовательские данные не изменялись намеренно (профили/сессии Skein, Chrome/Edge, keep-awake не трогались; но см. F-017 — первый прогон аудита до guard открыл extensions-страницы в уже работающих Chrome/Edge; после guard проверено, что новые renderer-процессы не создаются).

## 4. E2E-регресс (22/23; `e2e-s23d-policy` не запускался — HKCU-политика только с согласия Bbotirova)
| Набор | Результат |
|---|---|
| e2e-s16 | PASS (5/5, 39s) |
| e2e-s16-2 | PASS (8/8 + Phase B, 72s, финальный билд) |
| e2e-s16-3 | PASS (240s) |
| e2e-s16-3-1 | PASS (38s) |
| e2e-s16-3-2 | PASS (54s) |
| e2e-s16-3-3 | PASS (45s) |
| e2e-s16-4 | PASS (109s) |
| e2e-s17 | PASS (170s) |
| e2e-s17-audit | PASS (финальный полный прогон exit 0, 0 click-error; см. §3) |
| e2e-s17-models | PASS (10/10, 54s, включая reasoning_effort='high' через proxy) |
| e2e-s18 | PASS (120s) |
| e2e-s20 | PASS (69s) |
| e2e-s21 | PASS (8/8 + Phase B, 98s) |
| e2e-s22-all | PASS (4 сьюта, 215s) |
| e2e-s23 | PASS (24s) |
| e2e-s23b | PASS (real Chromium extension, 19s) |
| e2e-s23c | PASS (standalone agent, 14s) |
| e2e-s24 | PASS (44/44 + Phase B + hygiene, EXIT 0; `s29-s24-full3.log`) |
| e2e-s23d-policy | не запускался (нужно согласие Bbotirova) |
Итог: **22 из 23**; единственный непройденный — `e2e-s23d-policy` по процедурному ограничению. Логи: `skein-runs/s29-full-e2e/` (`summary.txt`, `summary-final.txt`, `s17-audit-retry.log`).

## 5. Остаточные риски / ограничения
- Обход Goose 1.62 для custom reasoning-моделей работает через proxy-инъекцию `reasoning_effort` только для OpenAI Chat Completions; для custom `anthropic`/`openai-responses` усилие сохраняется в Skein, но нативный параметр не трансформируется (KNOWN-EXCLUSIONS §38).
- `GOOSE_MAX_ACTIVE_AGENTS=8`: возврат к давней (>8 сессий назад) задаче перезагружает её из `sessions.db` (возможна задержка первого хода); активные ходы не вытесняются.
- `e2e-s23d-policy` не проверялся; `e2e-s17-audit` первый полный запуск завершился транзиентным exit 127 Node после экрана Extensions 166 controls (Electron остался жив); повторный полный прогон — PASS exit 0.
- Остальные осознанные ограничения — в `docs/KNOWN-EXCLUSIONS.md`.
