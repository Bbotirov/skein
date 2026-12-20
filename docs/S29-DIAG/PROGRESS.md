# S29 — Прогресс и DoD

## DoD (docs/S29-DIAG/PROGRESS.md)
- [x] D0. Создана структура `docs/S29-DIAG/` (README/FINDINGS/COVERAGE/ROUNDS/PROGRESS/REPORT); первый коммит `9c1e16b`.
- [x] D1. Воспроизведены и закрыты K1..K9 (F-001..F-016) с коммитами и проверками (K1/K2 `e00d6b1`, K3/K5 `433e787`, K4 `9e06bed`, K6/K7 `a8c60ad`+`1cfd324`+`321a4b8`, K8/K9 `0af7951`).
- [x] D2. `COVERAGE.md`: строки матрицы пройдены (static review, unit, E2E, fault-injection, perf/security/a11y/i18n/visual — см. COVERAGE).
- [x] D3. Все находки реестра имеют статус: 17 fixed, 1 wontfix (F-018 — артефакты эвристики аудита, обосновано), open 0 (всего 18: F-001..F-018).
- [x] D4. Гейты: typecheck 0; eslint 0/0; полный vitest — 156 passed / 2 skipped файлов, 1057 passed / 19 skipped тестов; build OK; `build-browser-companion` + `pack-extension` OK; `s28-parity-check` PASS; `s28-visual-shots --set smoke8` и `--set adapt` OK.
- [x] D5. Полный E2E-регресс 22/23: PASS (см. ROUNDS раунд 5 / REPORT §4 / `skein-runs/s29-full-e2e/summary*.txt`); `e2e-s23d-policy` не запускался (нужно согласие Bbotirova).
- [x] D6. K7: профили моделей в расширении реализованы, протестированы (unit `agentCore.test.ts`+ `extensionKey.test.ts`, probe Chromium, `e2e-s23c`), обратная совместимость с `skeinAgentConfig` сохранена.
- [x] D7. `docs/S29-DIAG/REPORT.md` + `STATUS.md`; дерево чистое; всё запушено в `origin main` (fast-forward); сентинель записан.

## Журнал смены
- 2026-12-20 ~01:40: старт, D0 (`9c1e16b`).
- ~02:10: K1/K2 исправлены и проверены (`e00d6b1`).
- ~02:35: K3/K5/K6/K7/K8/K9 исправлены (`a8c60ad`, `433e787`, `0af7951`, `1cfd324`, `321a4b8`).
- ~03:00: найден и исправлен корень K4 — утечка резидентных сессий/MCP-процессов Goose (`9e06bed`); полный `e2e-s24` 44/44 PASS.
- ~03:05: полный vitest 1057 passed / 19 skipped; симуляция K8 и visual smoke8/adapt PASS.
- ~03:10–04:20: финальный E2E-регресс 22/23 PASS (`s29-full-e2e/`), полный `s17-audit` PASS (exit 0, 543 controls, 0 click-error), быстрый финальный повтор 5 наборов PASS; F-017 guard + exact-registry-restore (`562d10b`, `60154dc`); очистка temp-артефактов и HKCU-ключей, оставшихся от E2E.
- Приёмка супервизором (15:50): typecheck 0, eslint 0/0, parity PASS, vitest 156/1057 passed; найден F-019 (regex `/^[1-9]d*$/` → `/^[1-9]\d*$/`, env-override ≥10 не работал), исправлен `82970c6` + тест `'12'`.
- Применение фиксов на D:\Apps\Skein (16:00–16:20): найден F-020 — `NativeHostManager.install()` писал в `manifest.path` путь JSON-манифеста вместо `.cmd`-обёртки, поэтому Chrome не запускал native host и расширение не находило порт коннектора. Исправлено (`f6f8c09`), тест и `e2e-s23` дополнены; после фикса Chrome↔Skein подключились по native host со старым токеном пары.
