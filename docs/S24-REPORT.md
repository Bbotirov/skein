# S24 — отчёт (Agent power & UI polish, этап P0)

Дата: 2026-12-13
Автор: Bbotirov
База: `4a2f83e` (S20). Push и GitHub Release не делались.
Задание: `Qoder-vibe/prompts/S24-AGENT-POWER-UI-POLISH.txt`. Остаток P1/P2: [S25-HANDOFF.md](./S25-HANDOFF.md).

## Итог

Этап **P0 закрыт целиком**: безопасность, модели, goal, i18n P0 и approval. Этапы **P1 и P2 не начаты**, кроме пунктов, которые понадобились для P0. Они перечислены в первой таблице S25-HANDOFF. Тесты не сокращались. Для незавершённых функций в UI нет кнопок.

## Что сделано

| Блок | Что сделано |
|---|---|
| L-P0 безопасность | Шлюз инструментов в процессе Skein: все сессии Goose в `approve`, по каждому вызову решает Skein. Учитываются preset задачи, правило инструмента, файловый доступ и классификатор риска. Destructive, запуск скрипта, `curl \| iex` и `launch_app` спрашивают подтверждение даже в Full access. Новые установки начинают с Ask every time, computer use выключен. Junction и symlink проверяются по realpath. Plan-lock работает как второй слой хуков. |
| K-P0 модели | Reasoning/Vision в Add model (заполняются по ответу `/models`) и в Manage Models (вкладки Default/Custom). Provider-файл перезаписывается, модель заново применяется к открытым сессиям. Effort доходит до Goose только у моделей с Reasoning. |
| K-P0 goal | Goal-цикл: автоходы до `[goal: done]`, blocked, лимита цели или потолка `goalDrivenExecutionLimit` (≤ 100). Видимый Stop. «Execute in Goal mode» в карточке плана. |
| K-P0 approval | Баннер возвращается после перезагрузки окна, и ответ после Allow отображается. Таймаут (по умолчанию 600 с) и журнал решений. Settings → Permissions: preset по умолчанию (Full access только через подтверждение), таймаут, правила allow/ask/deny, журнал с очисткой. |
| J-P0 / M-P0 UI | `window.confirm` везде заменён на ConfirmDialog. Новые тосты, focus-ring, контраст ≥ 4.5 во всех темах, i18n P0 (RU/EN). Честный статус политики («проверяет сам Skein» / хуки). Окно питомца стало настоящим окном (always-on-top, размер из настроек, Close pet меняет настройку). |
| Надёжность P0 | Выход из приложения ждёт очистку `goose serve`; если очистка не уложилась в 2,5 с, процесс завершается принудительно (`taskkill /t`). |

## Найдено и исправлено при проверке

1. **Запуск скрипта в обход подтверждения (безопасность).** Команда `powershell -NoProfile -ExecutionPolicy Bypass -File run.ps1` в Full access выполнялась без вопроса. Детектор останавливался на значении опции `Bypass` и до `-File` не доходил. Значения опций (`-ExecutionPolicy`, `-WindowStyle`, `node -r`, `python -X` …) теперь пропускаются, добавлены unit-кейсы. Ошибку нашёл E2E `security-regressions`: скрипт успел создать файл вне папки задачи.
2. **Правило `shell → deny` не действовало.** В журнале и баннере инструмент показан как `Bash`, а правило хранилось как `shell`. Введён канонический ключ: `Bash`/`shell`/`developer__shell`/`PowerShell` → `shell`, `Glob` → `tree`.
3. **После перезагрузки окна ответ не отображался.** Сообщение хода открывается по первому новому событию (`reduceStreamEventOnMessages`). Полная пересинхронизация хода остаётся в P1.
4. **Idle CPU установленной сборки 3,4–8,7 % ядра** (бюджет 5 %). Причина: окно питомца открыто с первого запуска и в покое крутило анимированный спрайт. В покое теперь статичный кадр, анимируются моргание и активные фазы. После правки 2,1–2,2 %.
5. Старые наборы ждали нативный `confirm`. e2e-s18, `clean-profile-check.mjs` и `smoke-installed.mjs` переведены на `scripts/lib/confirm.mjs`, как раньше s16-2/s16-3/s16-3-1/s17-models.

## Проверки

| Проверка | Результат |
|---|---|
| `tsc --noEmit` | чисто |
| vitest | **81 файл passed / 2 skipped; 614 тестов passed / 19 skipped** |
| `pnpm run build` | exit 0 |
| `test:s24-e2e` | **8/8 + Phase B + гигиена**: agent-power-ask, security-regressions, policy-status (hooks), capabilities, goal-loop, permissions-page, audit-regressions, pet-window |
| Регресс, прогон 1 (экран заблокирован) | s16 5/5, s16-2 8/8, s16-3-3 5/5, s16-4 10/10, s17 3/3, s17-models 10/10, s20 11/11. s16-3 (H, Блокнот), s16-3-1 (рамка) и s16-3-2 (diffuse frame) упали из-за блокировки экрана (LogonUI, снимок экрана недоступен), как в S18. s18 упал на нативном `confirm` (п. 5). |
| Регресс, прогон 2 (экран разблокирован, после исправлений) | s16 5/5, s16-2 8/8, s16-3-1 2/2 + B, s16-3-2 8/8 + B, s16-3-3 5/5 + B, s17 3/3 + 5 циклов, s17-models 10/10, s18 12/12 + B + C, s20 11/11 + B — зелёные. s16-3 упал на H: UIA не прочитал маркер из Блокнота. Отдельный прогон H — PASS, полный повтор s16-3 — **8/8 + B**; повтор до него упал на сценарии A (ожидание ручного запуска automation, ответ мока без инструментов). s16-4 упал на записи PNG (`UNKNOWN: open …S16-4-11-parallel.png`), повтор — **10/10 + B**. |
| `node scripts/package-skein.mjs` | exit 0; проверка содержимого: в `resources/bin` нет тестов, на месте goose, ppt MCP, starter-skills, plugin-template, node-pty (3 `.node`) |
| `smoke-installed.mjs` (финальная сборка) | **exit 0**: тихая установка, живая задача NVIDIA за 5140 мс, ConPTY, plugin-template и hooks Test, 6 MCP только из каталога установки, удаление модели (vault 0), деинсталляция, гигиена ярлыков. Cold start 1517/1235/1224 мс (бюджет 3500), idle main+renderer ≤ 388 МБ (бюджет 400), idle CPU ≤ 2,2 % ядра (бюджет 5) |

Логи прогонов: `Agent-Workspace\_tmp\s24\` (`regress\`, `regress2\`, `e2e-s24-*.log`, `smoke-installed*.log`).

## Независимая приёмка (2026-12-13)

Проверено в сессии Qoder по поручению Bbotirov на `401b6ae`: чтение кода S24 и собственные прогоны, не по отчёту исполнителя.

| Проверка | Результат |
|---|---|
| `tsc --noEmit` | exit 0 |
| vitest | 81 файл passed / 2 skipped; **614 тестов passed / 19 skipped** — совпадает с отчётом |
| `pnpm run build` | exit 0 |
| `test:s24-e2e` | **8/8 + Phase B + гигиена**, 0 page/console errors |
| Полный регресс | s16 5/5, s16-2 8/8, s16-31 2/2 + B, s16-3-2 8/8 + B, s16-3-3 5/5 + B, s16-4 10/10 + B, s17 3/3 + 5 циклов, s17-models 10/10, s18 12/12 + B + C, s20 11/11 + B — зелёные |
| s16-3 | Прогоны 1–3 упали на разных известных флейках: H (UIA не прочитал маркер Блокнота), F (окно не расширилось до 1400 px, RightDock заменён recap), Phase B (goose serve при рестарте не ответил `/status` за 30 с). Прогон 4 — **8/8 + Phase B + гигиена** |
| Артефакты | `sha256sum -c SHA256SUMS.txt` — оба файла OK, суммы совпадают с таблицей |
| Smoke | Лог исполнителя проверен: cold start 1517/1235/1224 мс, idle main+renderer ≤ 388 МБ, CPU ≤ 2,2 %, установка/удаление и гигиена PASS. Независимо не перезапускался: S25 всё равно пересоберёт установщик |

Замечание для S25: KNOWN-EXCLUSIONS п. 36 говорит «все сессии Goose в `approve`», но authorized automations запускаются с mode `auto` (`registerBridge.ts:559`). Поведение оставлено как есть (осознанная авторизация прогона), фактическая формулировка передана в S25.

Логи: `Agent-Workspace\skein-runs\s24-verify\` (`summary.txt`, логи всех suite'ов, три неудачных прогона s16-3 и зелёный `e2e-s16-3-rerun3.log`).

## Артефакты

`ui/desktop/out/release`, суммы сверены `sha256sum -c SHA256SUMS.txt`:

| Файл | Размер, B | SHA256 |
|---|---|---|
| `Skein-1.0.0-win32-x64-setup.exe` | 170 483 516 | `0f5454274f2db655e4f7d0f0fdd027cfd35d8cc6b658de1c4fe02592fe02197e` |
| `Skein-1.0.0-win32-x64-portable.zip` | 245 850 023 | `9381d067a89228404488d600af2928f9325bd7118db0f2a3970d4c26f22b1409` |

## Скриншоты

`docs/shots/`: S24-03-permissions, S24-20-confirm-dialogs, S24-22-model-capabilities, S24-23-goal-loop, S24-24-destructive-confirm, S24-25-security-confirm, S24-27-pet-window. Остальные из S24-01..27 снимаются вместе со своими блоками P1/P2 (список в S25-HANDOFF).

## Коммиты

- `77331d1` — S24-P0: шлюз инструментов, capabilities, goal-цикл, approval, Permissions, тесты и документы.
- следующий коммит — статичный кадр питомца в покое, этот отчёт, скриншоты smoke.

## Документы

KNOWN-EXCLUSIONS п. 36–40, DEAD-BUTTONS раздел «S24 — P0», STATUS, S25-HANDOFF.

---

## English summary

S24 closed the whole **P0 stage**:
- an in-process tool gate (Ask by default; destructive, script, `curl | iex` and `launch_app` calls always confirmed, even in Full access; realpath checks for junctions);
- model capabilities (Reasoning/Vision, `/models` probe, provider rewrite, effort only for reasoning models);
- the goal loop with a visible Stop and "Execute in Goal mode";
- the approval lifecycle (survives a reload, timeout, audit log, Settings → Permissions);
- i18n/UI P0 (in-app confirm dialogs, toasts, focus ring, contrast);
- the desktop pet as a real window, and a clean app exit with `goose serve`.

**P1 and P2 are not started.** See [S25-HANDOFF.md](./S25-HANDOFF.md).

Verification found and fixed four real defects:
- a script launch bypassed confirmation when it had an option value (`-ExecutionPolicy Bypass`);
- `shell → deny` rules did not match the `Bash` display name;
- the reply after a reload was not shown;
- idle CPU of the installed build was 3.4–8.7 % of a core, caused by the always-animated pet. It is now 2.1–2.2 %.

Results:
- tsc clean; vitest 81 files / 614 tests; `test:s24-e2e` 8/8 + Phase B + hygiene.
- The s16…s20 regression is green. The s16-3 and s16-4 failures in the second run passed when re-run: s16-3 failed in Notepad UIA (H) and s16-4 on a PNG write.
- package-skein exit 0; smoke-installed exit 0 within every budget.
- SHA256 values are in the table above.
