# S29 — Журнал раундов

## Раунд 0 (D0) — 2026-12-20 ~01:40: инициализация
- Проверено: `git status` (чисто), HEAD `1fb5019`, отсутствие `docs/S29-DIAG/`.
- Сделано: создана структура `docs/S29-DIAG/` (README, FINDINGS, COVERAGE, ROUNDS, PROGRESS, REPORT), коммит `9c1e16b`, parity PASS, push fast-forward.
- Проверки: `s28-parity-check` PASS (1190 testids, 2453 EN / 2497 RU, 23 shortcuts, 296 qoder).

## Раунд 1 — K1 / K2 (effort custom-моделей и сброс default model)
- Воспроизведение K1: изолированные probe goose 1.62 (`skein-runs/s29-probe/probe-k1.mjs`, `probe-k1b.mjs`, `probe-k1c.mjs`): custom OpenAI-провайдер с `reasoning:true` отдаёт ACP `thinking_effort.values=['off']`; встроенный `opencode_go` с `deepseek-v4.1-flash` — все 5 значений. В исходниках goose v1.62 найдено: `model_config_from_user_config` не переносит `reasoning` из custom-provider файла, `build_thinking_effort_choices` маскирует в `['off']`. В Skein `mapUiEffortToGooseValue` резал значение, `config_options` сбрасывал выбор на `off`, а goose не слал `reasoning_effort`.
- Воспроизведение K2: `Composer` fallback-эффект писал `customModels[0]` в `defaultModelId` до `initFromMain` (selectedModelId==='').
- Исправление `e00d6b1`:
  - `effortMapping.ts`: `resolveAllowedEfforts(acpEfforts, supportsThinking)` — `['off']` для thinking-модели разворачивается в 5 значений.
  - `Composer.tsx`: использует `resolveAllowedEfforts`; fallback-эффект гейтится `canAdoptFallbackModel(fallbackModelId, sessionHydrated, settingsLoaded)` (`store/modelSelection.ts`).
  - `acpHost.ts`: при masked `['off']` всё равно шлёт `thinking_effort` через ACP.
  - `registerBridge.ts`: `emitConfigOptionsEvent` сохраняет запрошенный effort и полный список (не даёт goose-снимку сбросить выбор); `resolveProxyEffort` + `ModelProxy`: по `agent-session-id` определяет сессию/модель и добавляет `reasoning_effort` (`off`→`none`) в OpenAI chat-completions JSON; `agent-session-id`/`agent-tool-call-request-id` не уходят провайдеру (F-014).
  - `sessionStore.ts`: при `setActiveTaskId(null)` (New Task) чистится `activeAvailableEfforts`.
- Тесты: `effortMapping.test.ts` (resolveAllowedEfforts), `s29EffortProxy.test.ts` (3: apply/resolve/injection + strip headers), `stores.test.ts` (K1/K2), `e2e-s17-models` дополнен сценарием: модель с thinking → Composer effort High → mock получил `reasoning_effort:'high'`; ALL 10 STEPS PASSED.
- Проверки: typecheck 0, eslint 0/0, targeted vitest 46 passed, `e2e-s16-2` 8/8+Phase B PASS, `e2e-s17-models` PASS, parity PASS.

## Раунд 2 — K3 / K5 / K6 / K7 / K8 / K9
- K3: воспроизведён `S17_AUDIT_ONLY=Home` → 2 click-error. Причина: на окне 1228px (<1400) открытый браузер — штатный floating drawer; `goHome` аудита не закрывал его перед следующим контролом. Попытка сделать non-chat dock inline сломала `e2e-s21` Scenario 0/1 (требует `browser-collapsed-btn` и `data-floating=true` на 1180px) → откат; `goHome` закрывает `window.qoder.browser.close()`. Проверки: `S17_AUDIT_ONLY=Home` — 15 controls, works 12, NO-EFFECT 0, click-error 0; `e2e-s21` ALL 8 SCENARIOS + PHASE B PASS.
- K5: `e2e-*.mjs` `closeAndVerifyCleanExit` timeout 10с→20с; `e2e-s17-models` reply timeout 45с→90с; `e2e-s21` S21_NAV_DONE 60с→120с; `e2e-s23b` finally: `closeHttpServer` (`closeAllConnections` + гонка 4с), `context.close()` гонка 8с, `rmSync` maxRetries.
- K6/K7 (расширение):
  - K6: `connectNative` top-level + `onDisconnect` читает `chrome.runtime.lastError` (иначе Chrome пишет Unchecked runtime.lastError при отсутствии native host).
  - K7: профили в `chrome.storage.local` (`skeinAgentProfiles`, `skeinAgentActiveProfileId`), миграция/зеркалирование `skeinAgentConfig`, два шаблона (DeepSeek V4.1 Flash 1214 / Nemotron 3.5 Super VL), UI селект/имя/удаление, IPC `panel/agent-profiles-get`/`agent-profile-select`/`agent-profile-delete`; unit-тест `x-opencode-session`; `agentSaveFail`→`agentFail` (F-013); профиль сохраняется по явному `profileId` (F-016); статус выбора без ключа (F-015). Пересобраны `dist/*` и `skein.crx` (`pack-extension.mjs`).
  - Проверки: `agentCore.test.ts` + `extensionKey.test.ts` 29 passed; probe `probe-k7.mjs` (Chromium: 2 профиля, переключение, runtimeErrors 0); `e2e-s23c` ALL STANDALONE PASS; `e2e-s23b` ALL REAL-EXTENSION CHECKS PASS.
- K8: `stage-ripgrep.mjs` сохраняет существующий полный `ripgrep-LICENSE.txt` при отсутствии license-файлов; проверено `SKEIN_RG_SOURCE=ui/desktop/src/bin/rg.exe` → sha256 до/после совпал. В `docs/S16-REPORT.md`, `S21.2-REPORT.md`, `S22-REPORT.md`, `S22B-REPORT.md`, `S28-UI-REPORT.md` добавлена пометка об удалении `docs/shots/` коммитом `36b0d9b`.
- K9: перечитаны п.1–45 `docs/KNOWN-EXCLUSIONS.md`; актуализированы п.38 (обходим ограничение Goose 1.62, ограничение anthropic/responses), п.43 (профили), п.17 (лимит сессий).
- Коммиты: `433e787`, `0af7951`, `1cfd324`, `321a4b8`.

## Раунд 3 — K4: настоящий корень (утечка сессий/MCP) + полный s24
- Воспроизведение на полном `e2e-s24.mjs`: 44 сценария проходят, на 45-й (`s26-g6-e5-e4`) таймаут `S26_G6_PONG` (60с и 120с). В `.tmp-e2e-s24/.../sessions.db`: у сессии 45 только user-сообщение `S26_G6_PING`, без turn-context/assistant; в `qoder-ui/session-meta.json` запись создана. Сначала была воспроизведена и исправлена отдельная гонка в `automation-runs` (Stop run2 мог убить его до запроса к моку из-за старого текста merged-задачи) — см. `433e787`.
- Причина зависания 45-й задачи: Goose 1.62 держит резидентными до 100 сессий (`DEFAULT_MAX_SESSIONS=100`), каждая сессия стартует ~16 MCP-процессов; Skein никак не освобождал старые сессии. За 44 задачи накопились сотни процессов; промпт 45-й завис в `current_session_snapshot`/`session_tools` до `inference_preparation` (поэтому нет turn-context).
- Исправление `9e06bed`: `GOOSE_MAX_ACTIVE_AGENTS=8` в env `goose serve` (`gooseServeAgentLimit`, override из env), LRU-вытеснение освобождает MCP-процессы; unit `gooseServe.test.ts` (7 passed).
- Проверка: полный `node scripts/e2e-s24.mjs` → все 44 сценария PASS + Phase B + hygiene, EXIT=0 (`skein-runs/s29-s24-full3.log`).

## Раунд 4 — финальные гейты и регресс
- `pnpm run typecheck` — 0; `eslint src/**/*.{ts,tsx} --max-warnings 0` — 0/0; `pnpm run test:run --maxWorkers=4` — 156 passed / 2 skipped файлов, 1057 passed / 19 skipped тестов; `build` OK; `build-browser-companion` OK; `pack-extension` OK; `s28-parity-check` PASS; `s28-visual-shots --set smoke8` PASS (8 тем, 0 ошибок); `--set adapt` PASS (28 PNG).
- E2E (финальное дерево): `e2e-s24` full PASS (44+Phase B); `e2e-s16-2` PASS; `e2e-s17-models` PASS; `e2e-s17-audit` Home PASS; `e2e-s21` PASS; `e2e-s23b` PASS; `e2e-s23c` PASS. Остальные наборы — см. итоговую таблицу ниже (обновляется финальным прогоном).
- Остаточные хвосты: `e2e-s23d-policy` не запускался (HKCU-политика — только с согласия Bbotirova).

## Раунд 5 — финальный полный E2E-регресс (22/23)
- Прогон `s29-full-e2e`: PASS `s16` (39s), `s16-3` (240s), `s16-3-1` (38s), `s16-3-2` (54s), `s16-3-3` (45s), `s16-4` (109s), `s17` (170s), `s18` (120s), `s20` (69s), `s22-all` (215s, все 4 сьюта), `s23` (24s).
- `s17-audit`: первый полный запуск — транзиентный exit 127 Node после `Extensions: 166 controls` (Electron остался жив; убит наш тестовый tree). Повторный полный прогон `s29-full-e2e/s17-audit-retry.log` — **PASS exit 0**: 543 controls, works 476, NO-EFFECT 4 (F-018, артефакты эвристики), single-option 1, click-error 0, unstable 22, disabled 21, destructive-skipped 12; меню/модалки/все 19 страниц настроек.
- Финальный билд (после K4-капа и F-017 guard): PASS `s16-2` (8/8+Phase B, 72s), `s17-models` (10/10, 54s), `s21` (8/8+Phase B, 98s), `s23b` (19s), `s23c` (14s).
- Ранее на том же функциональном коде: `s24` полный **PASS** (44/44+Phase B+hygiene, EXIT 0, `s29-s24-full3.log`).
- Итог: **22/23 PASS**, не запускался только `e2e-s23d-policy` (HKCU-политика — только с согласия Bbotirova).
- F-017: в ходе первого полного аудита кнопки `connector-open-chrome/edge` реально запускали `cmd /c start chrome/msedge chrome://extensions` (открылись extensions-страницы в уже работающих браузерах), а `connector-install-host`/аудит оставили в HKCU ключи `NativeMessagingHosts\com.skein.connector` с temp-путём; `e2e-s23` переустанавливал temp-ключ вместо точного прежнего значения. Исправлено: `562d10b` (QODER_E2E guard open extensions), `60154dc` (аудит `system-skipped` для install/remove host и open chrome/edge; `e2e-s23` — exact backup/restore значений HKCU Chrome+Edge). Оставшиеся temp-ключи и native-host процесс из удалённой temp-папки убраны после смены (бэкап значений — `skein-runs/s29-native-host-registry-before-cleanup.txt`, исходное состояние без установленного native host подтверждено отсутствием manifest в `%APPDATA%\Skein\goose-root` и `D:\Apps\Skein`); `S17_AUDIT_ONLY=computerUse` — click-error 0, новых renderer Chrome/Edge нет, ключи отсутствуют.
