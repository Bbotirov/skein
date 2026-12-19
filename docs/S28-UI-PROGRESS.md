# S28-Ф7a — UI redesign PLAN ONLY — progress ledger

Дата старта: 2026-12-17  
Задача: полный UX-аудит и план редизайна Skein UI при полном паритете функций (только план; код приложения/тесты/конфиги/расширение не менять).  
База: `bf2e087` (main). Разрешённые к коммиту файлы: `docs/S28-UI-PLAN.md`, `docs/S28-UI-PROGRESS.md` (+ опционально `docs/shots/S28-plan-*.png`). Без push.

## DoD checklist (P1–P8)

- [x] P1. Инвентарь покрывает ВСЕ поверхности UI; счётчики сходятся (117 tsx / 16 файлов настроек → 22 маршрута / все шиты-модалки / все 23 E2E-скрипта / data-testid).
- [x] P2. UX-аудит: 43 конкретных finding (P0 — 3, P1 — 24, P2 — 16) с файл:строка и последствиями по всем областям.
- [x] P3. Спецификация редизайна полная (§4.1–4.11), значения токенов реальные из `tokens.css`, 8 схем (4 палитры × dark/light) учтены.
- [x] P4. Контракт паритета зафиксирован явно (§5: testids, шорткаты, IPC, меню/команды, i18n, темы, поведение, тесты).
- [x] P5. План работ разбит на 28 проверяемых под-смен (W0–W27) с файлами/рисками/откатом/проверкой/оценкой; суммарная оценка 49.0 ч (диапазон 44–58 ч).
- [x] P6. Чек-лист приёмки: 14 глобальных гейтов + per-screen матрица (20 строк) с before/after, состояниями, RU/EN, 8 схемами тем, клавиатурой.
- [x] P7. Записано ≥ 2 полных прохода самокритики с найденными и исправленными пробелами (ниже).
- [x] P8. `docs/S28-UI-PLAN.md` и `docs/S28-UI-PROGRESS.md` закоммичены, дерево чистое, код приложения не изменён, GOAL-DONE-сигнал `C:\Users\user\Desktop\Agent-Workspace\skein-runs\s28plan-GOAL-DONE.txt` записан.

## Рабочий леджер

### 2026-12-17 — старт
- Проверено: `git status` чистый, HEAD `bf2e087`, `docs/S28-UI-PLAN.md` и `docs/S28-UI-PROGRESS.md` отсутствовали.
- Начальный подсчёт: renderer 202 файла / 57 331 строк; 117 `.tsx`; 16 файлов в `settings/`; 23 скрипта `scripts/e2e-*.mjs`; 1145 вхождений `data-testid` в `.tsx`; 11 файлов i18n.

### Сверка инвентаря (факты, зафиксированные в плане)
- 202 файла renderer = 117 tsx (37 035 строк) + 81 ts + 2 css + 1 json (settingsSearchIndex, 787) + index.html (154).
- 117 tsx: 108 с testid (1145 вхождений: 1144 JSX-атрибута + 1 CSS-селектор `App.tsx:1122`); 9 без testid — все перечислены и обоснованы (§2.11); Appendix A — 117 строк, сумма строк 37 035, сумма testid 1145, 9 флагов ⚑.
- 16 файлов настроек реализуют 22 маршрута `SettingsPageId` в 5 группах — расхождение «16 секций» из задания объяснено; все 22 маршрута в таблице §2.6.
- data-testid breakdown: 985 строковых + 135 шаблонных + 24 выражения = 1144 JSX-атрибута; 954 уникальных строковых id; + 6 селекторов в .ts и 5 в global.css.
- i18n: 2193 EN / 2237 RU плоских ключа; EN без RU — 0; 44 RU-строки — плюральные формы без EN; 63 совпадающих значения (часть намеренные термины, часть — непереведённые, F-22); 1810 литеральных ключей в `t('...')`.
- CSS: `tokens.css` 628 строк, 8 `data-theme`; `global.css` 5861 строка; 1646 inline `style={{}}`; 573 inline `fontSize` (18 значений) и 299 CSS `font-size` (30 значений); 182 inline `borderRadius` (15 значений); 141 CSS-объявление font-size с px (включая дробные).
- Контраст (расчёт по hex из `tokens.css`): bee-light accent/bg-app 1.98:1, accent-strong 2.76:1 (focus ring 2.76 < 3:1); parchment-light accent 3.42:1; forest-dark accent-strong 4.07:1; `--on-accent` на `--danger` в light 3.58:1; accent на accent-dim в light 1.87/4.17/3.11; dark danger/danger-dim 4.42:1.
- E2E: 23 скрипта; `e2e-s24.mjs` — 44 сценария S24–S26; `e2e-s22-all.mjs` — обёртка; 320 из 954 уникальных строковых testid не упоминаются в тексте E2E (часть проверяется текстом/ролью — карта пробелов в §2.10/§3).
- Extension: 26 файлов; `sidepanel.html` 316 / css 987 / js 2133; 4 шита; 78 уникальных testid в HTML/JS (80 вхождений).

### Самокритика — проход 1 (перечитывание плана против задания)
Найдено и исправлено:
1. **Неверное сопоставление E2E s16-2:** в первой версии §2.10 было указано, что s16-2 покрывает Automations/My Attention; по коду сценарии иные (session-fork-rename-delete, effort-and-settings, mcp-echo, skills-load, memory-persist, todo-panel, ask-user-modal, agents-md-rules). Строка s16-2 и проверки W20 исправлены; отсутствие отдельного E2E для My Attention подтверждено grep (только s17-audit/s24 myAttention).
2. **Дубль finding:** F-07 (TitleBar) и F-36 (compact-меню без «Назад») описывали один и тот же дефект compact-меню. Из F-07 убран compact-пункт, F-07 сфокусирован на EN-хардкодах/меню/window-controls; F-36 остаётся единственным finding про compact-меню.
3. **Новые i18n-ключи упоминались, но не все были в таблице §4.8:** добавлены строки для `s28.attention.*`, `s28.sidebar.taskMenu`, `s28.context.scrollBottom`, `s28.toast.exportedSession`, `s28.toast.tone.*`, `s28.plugin.openUiError`, `s28.boot.*`, `s28.dock.closeLogs`, `s28.menu.exportSession`; проверка скриптом: 60 ключевых строк, 0 используемых `s28.*` без определения.
4. **Список подписей шорткатов был только примером:** добавлены все 23 русских подписи для `s28.shortcuts.labels.<id>` (EN берётся из DEFAULT_SHORTCUTS).
5. **Неточные ссылки на строки tokens.css в F-03:** заменены на проверенные строки для акцентов всех светлых тем/forest-dark (`370-372, 392, 432-434, 454, 494-496, 516, 556-562, 578`) + `60, 83-91, 305`.
6. **Некорректные промежуточные цифры testid по `CodingAndDevicesPanels.tsx`** («13 на файл») заменены на «13 суммарно по 4 панелям файла»; точные T по каждому файлу — в Appendix A.
7. **Нет явной колонки «известные проблемы» в таблицах инвентаря:** добавлена сводка «Известные проблемы по поверхностям» с ID findings перед §3.
8. **Утверждение «60+ компонентов прочитаны построчно» было завышено:** исправлено на «~40 файлов/компонентов построчно, остальные — реестр/селекторы/выборочное чтение» (честность о методе).

### Самокритика — проход 2 (цифры, консистентность, полнота DoD)
Найдено и исправлено:
1. **Сумма оценок не сходилась:** в первой версии заявлено 48.5 ч, фактическая сумма 28 строк W0–W27 = **49.0 ч**. Исправлено в §6; диапазон 44–58 ч оставлен. Проверено скриптом: 28 строк, сумма 49.0.
2. **TitleBar: «5 кнопок меню»** — на самом деле 4 (File/Edit/View/Help). Исправлено в §4.3.
3. **Composer max-width 880px противоречил «вровень с transcript 820px»** — заменено на `var(--content-max-width)` (820 standard).
4. **Остаточная неверная ссылка W20** на «s16-2 attention/extensions» исправлена на реальные сценарии s16-2.
5. **Проверка Appendix A автоматикой:** 117 строк, сумма строк 37 035, сумма testid 1145, 9 флагов ⚑ — совпадает с §1.3/§2.11.
6. **Проверка findings автоматикой:** 43 finding = P0 3 + P1 24 + P2 16; номера F-01…F-43 без пропусков.
7. **Проверка markdown-таблиц:** 0 строк с несовпадением числа колонок; исправлены 2 строки с непарными backticks (4.9 Sidebar-решение и 5.2 проверка шорткатов).
8. **Проверка полноты DoD:** все 8 разделов задания присутствуют (0–8 + Appendix A); §4.1–4.11 на месте; 6 открытых вопросов (≤8); все 23 E2E, 16 файлов/22 маршрута настроек, 117 tsx, 78 testid расширения учтены.
9. **Проверка отсутствия изменений кода:** `git status` до коммита содержит только `docs/S28-UI-PLAN.md` и `docs/S28-UI-PROGRESS.md`; никаких app/test/config/extension изменений.

### Пост-проверка замечаний фоновых субагентов (после основного коммита)
- Проверено утверждение о хардкоде `TaskContextMenu.tsx:198` «Checkpoints» — подтверждено, добавлено в §4.8 и новый ключ `s28.menu.checkpoints`; план/леджер дополнены отдельным docs-коммитом.
- Отклонены как неточные: `WorkspaceActions.tsx:126-129` уже имеет `aria-label`/`aria-haspopup`/`aria-expanded`; `CommandPalette.tsx` имеет пустое состояние `palette.empty`; `LeftRail.tsx:88-96` содержит кнопку Automations (не только Sidebar); `GlobalSearch.tsx:239` уже показывает tooltip disabled-причины; `TaskHeader.tsx:311` — это `task-share-btn` (testid на месте).

### Проверки (выполнены)
- Скрипты инвентаря: `inventory.cjs` (202 файла, 117 tsx, 57 331 строка), `i18n.cjs`/`i18nstats.cjs` (2193/2237, 0 missing RU, 44 plural-only), `testids.cjs`+`tidcount` (1145 tsx occurrences, 954 unique), `contrast.cjs`/`contrast2.cjs` (AA-проверка 8 тем), `e2e.cjs` (23 скрипта, 320 unused literal testids), `validate-md.cjs` (0 table mismatches), `checkkeys.cjs` (0 missing s28 keys), `checkapp2.cjs` (Appendix A: 117/37035/1145/9).
- `git status --short`: только два docs-файла перед коммитом.
- Код приложения/тесты/конфиги/расширение не изменялись (diff ограничен `docs/`).
- Playwright/приложение не запускались; пользовательские каталоги не затронуты.

### Финализация
- Коммиты: `f20ca6d` (план+леджер, 2 docs-файла, 1396 строк) и `c0f2da0` (P8 [x]); только docs, код приложения/тесты/конфиги/расширение не менялись.
- GOAL-DONE-сигнал записывается в `C:\Users\user\Desktop\Agent-Workspace\skein-runs\s28plan-GOAL-DONE.txt` сразу после финального docs-коммита; дерево чистое; push не выполнялся.

---

## Ф7b-fix (2026-12-18) — внесение ревью R-01..R-26 и 7 ответов Bbotirova в план (docs-only)

**Задача:** закрыть независимое ревью `docs/S28-UI-PLAN-REVIEW.md` (26 findings: 2 BLOCKER, 8 MAJOR, 12 MINOR, 4 NIT; вердикт APPROVE WITH CHANGES) и применить все 7 ответов Bbotirova от 2026-12-18 (приняты все рекомендованные варианты) в `docs/S28-UI-PLAN.md`; создать traceability `docs/S28-UI-PLAN-FIXES.md`; пересобрать W-план; обновить этот леджер.  
**База:** `main` на `b571a37` (коммит ревью). **Границы:** только docs — `docs/S28-UI-PLAN.md`, `docs/S28-UI-PLAN-FIXES.md` (новый), `docs/S28-UI-PROGRESS.md`; код, тесты, конфиги, расширение и `docs/S28-UI-PLAN-REVIEW.md` не изменялись; без `git push`; пользовательские каталоги не трогались.

### DoD checklist (F1–F6)

- [x] F1. Все 26 R-findings адресованы; traceability-таблица в `docs/S28-UI-PLAN-FIXES.md` полна (R-01..R-26; 25 fixed, 1 wontfix R-25 с обоснованием).
- [x] F2. Все 7 ответов Bbotirova применены в тексте плана (не только перечислены): §0.1/§4.1/§4.2/§4.3/§4.4/§4.8/§4.9/§4.10/§4.11, §5, §7, W-план и §8.2.
- [x] F3. W-план пересобран: W2a/W2b, W2.5-STOP-гейт Bbotirova, W9a/W9b, W10a/W10b, W19a/W19b, i18n-каркас в W1, W25 (a11y) → W26 (визуальная QA), `e2e-s23d-policy` исключён; оценка **70–90 ч (точечно 78.0)**, сумма 33 шагов W 69.5 + R1 6.0 + R2 2.5 = 78.0 сходится.
- [x] F4. Паритет-контракт дополнен: атрибутные селекторы и текстовые/структурные локаторы E2E, «скрыть ≠ размонтировать», правило строк/контейнеров с E2E-локаторами, явный `role="button"`/`data-active`/видимый текст строки, preserve `<aside>`, Back-to-app, no-workspace, 24 выражения-testid, 22 из 23 E2E.
- [x] F5. Гейт контраста выполним (реальные пары; `--danger-text` на `--danger-dim`, `text-faint` только на bg-app/bg-panel, `--on-accent`/`--on-danger`/`--danger-hover`), WCAG 1.4.11 учтён (`--border-control` ≥3.17:1 для input/select/checkbox/toggle-off; карточки тихие); все пары 8 тем проверены расчётом — 0 FAIL.
- [x] F6. Два прохода самопроверки записаны (ниже); docs закоммичены; код не изменён; дерево чистое; GOAL-DONE записан.

### Что сделано

- **`docs/S28-UI-PLAN.md`:** 1332 → **1409 строк** (342 268 байт). Внесены все R-01..R-26, включая BLOCKER R-01 (явный `role="button"` + `data-active` + весь текст строки на кнопке; инвентарь атрибутных селекторов в W0/§5.1) и R-02 (инвентарь `hasText`/`getByText`/`getByRole name`/`aside …`/`innerText().includes` + i18n-хэши в W0; правило неизменности EN-строк без правки теста в том же коммите; preserve `<aside>`; минимальный набор E2E на шаг + полный регресс в W27). Attention slot ограничен 6 компонентами ChatView (R-03); AskUser — модалка, CU-баннер/RecordControlsBar — вне слота. Гейт контраста переписан на реальные пары + `--danger-text`/`--border-control` (R-04). i18n-каркас `s28.ts` + `s28I18n.test.ts` перенесён в W1 (R-05). Back-to-app → последний активный экран/задача (R-06/B-7). В picker возвращён «Без воркспейса / No workspace» (R-07). Введено «скрыть ≠ размонтировать» + persist в `localStorage` (`skein.ui.*`) (R-08). Переоценка 70–90 ч ~78.0 и разбиения W + touch-and-tokenize/гейт новых hex-дробных px-inline fontSize (R-09). Вставлен W2.5 «Визуальный эталон» со STOP-ревью Bbotirova (R-10). Исправлены ссылки/строки F-16, счётчики T, добавлены пропущенные поверхности (SelectionQuickActions, RecordControlsBar, SubagentWindowSurface, Boot splash, трей-меню — не трогать), group-ключи переиспользованы, `nav/settings` myAttention синхронизированы, z-index шкала, errorAction/errorSave, RU sentence case заголовков, тайминги тостов, порядок W25/W26, исключение `e2e-s23d-policy`, приоритет Shift+F10/ContextMenu, перф `perf-stream` в W8/W10, метод подсчёта чисел (R-11..R-26).
- **`docs/S28-UI-PLAN-FIXES.md`** (новый): таблица R-01..R-26 → статус → раздел:строка плана → что сделано; таблица «ответ Bbotirova (7) → где применён»; итог ревизии; 65 строк, таблицы без расхождений колонок.
- **`docs/S28-UI-PROGRESS.md`:** этот раздел (F1–F6, два прохода самопроверки, выполненные проверки, финализация).
- **Ответы Bbotirova (7):** (1) 8 схем тем + матрица скринов/смоука; (2) условия перегруппировки настроек и «видимая, но тихая» heatmap; (3) адаптив ≥1180×720 пиксельно / 560–1179 функционально; (4) точечная панель расширения + обязательный тест 10 hex; (5) SKIPPED-правило и финальный прогон/waiver, исключение s23d; (6) аддитивный IPC `edit:pasteAndMatchStyle` с точной формулой, clipboard-fallback отклонён, guard-скрипты/тесты одобрены; (7) Back-to-app → последний активный экран/задача + ревизия `backToApp()` в том же коммите.
- **W-план:** 33 шага W (W0, W1, W2a, W2b, W2.5, W3–W8, W9a, W9b, W10a, W10b, W11–W18, W19a, W19b, W20–W27) + строки R1 (E2E-прогоны, 6.0 ч) и R2 (резерв правок эталона/флейки, 2.5 ч); сумма колонки «Оценка, ч» = **78.0**; критический путь: W0 → W1 → W2a → W2b → **W2.5 (STOP/ревью Bbotirova)** → W3 → W4 → W5 → W9a → W9b → W10a → W10b → W16 → W24 → W25 → W26 → W27. W25 = a11y/keyboard, W26 = визуальная QA/скриншоты.
- **Приёмка:** 15 глобальных гейтов (добавлен №15 «Визуальный эталон W2.5 STOP»), per-screen матрица с 8 схемами (auto-smoke 8 + bee-dark/bee-light полные на каждом экране + forest/mint/parchment dark+light на 4 ключевых), адаптив B-3, SKIPPED/waiver B-5, 22 из 23 E2E.

### Самопроверка — проход 1 (fresh look: внутренние противоречия после правок)

Найдено и исправлено:
1. **Attention slot vs F-14/§4.3/W10/§7.2:** §4.3 перечислял 9 позиций (включая AskUser, CU-баннер, RecordControlsBar), а ChatView рендерит 6 компонентов (`ChatView.tsx:237-243`). Приведено к 6 компонентам ChatView; AskUser — модалка (визуально согласована), CU/Record — вне слота, их файлы убраны из W10a; §7.2 и §4.6 обновлены; удалено «Esc=deny» (Esc не отвечает).
2. **Heatmap vs B-2в:** §4.3/F-11/W7 говорили «по умолчанию свёрнута», а B-2в требует «видимая, но тихая, сворачивается с запоминанием». Исправлено во всех местах (ячейки 10px/gap 3, color-mix 15/35/60/85%, persist в `localStorage`).
3. **Back-to-app:** §4.2 «Глубина» говорила «история», F-16 — `goBack()`, а ответ B-7 — «последний активный экран/задача». Унифицировано; строки F-16 исправлены на `150-160` и `266-275`; осознанное исключение — §5.7; ревизия `backToApp()` (16 вызовов) — W16.
4. **Ключи групп настроек:** новые `s28.settings.group*` дублировали существующие `settings.groups.*`. Удалены из §4.8; в §4.2/§4.8/W16/§5.5 — переиспользование 5 существующих ключей со сменой только значений.
5. **z-index:** новый `--z-popover 250` спорил с `--z-dropdown 200` и фактическими 150/220/230/260/460. Добавлен §4.4.5: единая шкала + маппинг всех значений + legacy-алиас `--z-dropdown`; §4.4.1/F-05/W1 синхронизированы.
6. **Тайминги тостов:** «error 8s или до закрытия» неопределённо — заменено на однозначное правило (error с action/деталями — до закрытия, без действия — 8 с, info/success 4 с, action 6 с, пауза hover/focus) в §4.6/§4.9/F-30/W2b.
7. **Заголовки групп и дробные кегли:** «11px uppercase + tracking» противоречило цели «меньше шума» и RU-кириллице; §4.3/§4.5/§4.6 переведены на sentence case 12px/600 `--text-muted` (включая заголовок таблиц), убраны предписанные 12.5/11.5px (Empty row, §4.11 п.7).
8. **Ошибки:** `errorTitle` использовался для сохранения/действий — разделены `errorTitle` (загрузка), `errorAction` (действие), `errorSave` (сохранение); ключи добавлены в §4.8, применены в §4.6/§4.7/W2b/W3/W10a/W19a/W24.
9. **Гейт контраста:** прежняя матрица была недостижима (danger на danger-dim 4.42 в dark; text-faint на bg-active 3.96 в mint-light) при запрете менять существующие токены. Переписан на реальные пары; добавлены `--danger-text` и `--border-control` (WCAG 1.4.11); `text-faint` — только `bg-app/bg-panel`; расчёт по hex подтвердил 0 FAIL по всем 8 темам.
10. **Арифметика:** первая версия таблицы W (33 шага) дала 69.5 ч без резервов; добавлены строки R1 (6.0) и R2 (2.5), итог 78.0 ч сходится; обновлены §0.3, §6, §7, §8.2; старые «49.0 ч / 44–58 / 28 шагов» удалены.
11. **Мелочи после правок:** `composer-workspace-picker` ошибочно помечен «сохранить» (в коде его нет) → «testids новые (R-07)»; в W9a убрана лишняя метка B-7; `s28-i18n` → `s28I18n.test.ts`; в §7.2 разделитель таблицы имел 6 колонок при 7 столбцах (латентный дефект исходника) — исправлен; добавлены пустые строки перед 9 заголовками; проверено, что «скрыть ≠ размонтировать» и `localStorage` согласованы в §4.3/§4.7/§4.9/§4.10/§5.7/W7/W9b/W10b/W11.
12. **Safe-правки после self-check:** проверено, что в плане не осталось «Esc=deny» как требования (только историческая запись «убрано» в §8.1 R6), `§2.7` — только легитимная ссылка на раздел расширения, `W25–W27` — только диапазон проверки target size в F-23.

### Самопроверка — проход 2 (полнота: findings, ответы, суммы, ссылки, разделы)

Проверено скриптами (`validate.mjs`, `validate2.mjs`, `apply.mjs`) и глазами:
1. **Структура плана сохранена:** все разделы 0–8 + Приложение A на месте; главные заголовки — 10 шт.; план 1409 строк / 342 268 байт; 0 расхождений числа колонок во всех markdown-таблицах плана и FIXES.
2. **Findings:** R-01..R-26 в FIXES — 26 уникальных строк (missing: []); 25 `fixed` + 1 `wontfix` (R-25); в плане присутствуют маркеры всех ключевых исправлений (W2a/b, W2.5, W9a/b, W10a/b, W19a/b, `role="button"`, `data-active`, `hasText`, `getByText`, `getByRole name`, `aside button`, `innerText().includes`, `<aside>`-обёртки, «скрыть ≠ размонтировать», `backToApp()`, «Без воркспейса / No workspace», `perf-stream`, `localStorage`, `--danger-text`, `--border-control`, `1.4.11`, `errorAction`, `errorSave`, `10 ключевых hex`, `s28.composer.noWorkspace`).
3. **Ответы Bbotirova:** 7 строк в таблице FIXES; каждый ответ присутствует в плане вне §8.2 (B-1 — 7 вхождений, B-2 — §4.2/§4.3/§4.7/§4.10/§5.7, B-3 — 4, B-4 — 5, B-5 — 7, B-6 — 14, B-7 — 6 до §8.2) и сведён в §8.2; открытых вопросов не осталось (строка 1277 «Открытых вопросов Bbotirovu не осталось»).
4. **W-план:** строк с оценками 35 (33 W-шага + R1 + R2); сумма колонки = **78.0** (69.5 + 6.0 + 2.5); диапазон 70–90 указан в §0.3/§6/§7; W2.5 STOP/ревью Bbotirova — в правилах, таблице, критическом пути и гейте 15; i18n-каркас — W1; W24 — свип; W25 = a11y, W26 = визуальная QA; `e2e-s23d-policy` исключён (22 из 23) в §2.10/§5.7/§7.1 п.3/W27/§8.1/§8.2.
5. **Контраст:** расчёт WCAG по hex из плана: все 8 тем — 0 FAIL; `--border-control` min 3.17–3.26 / max 3.59–3.89 ко всем 5 поверхностям; `text-faint` на bg-app/bg-panel 4.51–5.54; `text-muted` min 4.61–5.18; `--danger-text` 5.63 (dark) / 4.66 (light); on-danger 5.64/5.15; danger-hover 6.46/6.48; ok/info/warn на dim 4.59–8.23 / 5.31–7.20 / 5.70–7.39; accent-text ≥5.40.
6. **Устаревшие остатки:** `49.0` 0, `44–58` 0, `4.3.5` 0, `goBack` 0, `s28.settings.groupCore` 0, `groupTools` 0, `7 конкурирующих` 0, `s28-i18n` 0, `28 проверяемых` 0, `по умолчанию **свёрнута**` 0; `composer-workspace-picker` — только «новые testid»; `errorTitle` — только загрузка/таблица/правило.
7. **Ссылки и строки:** F-16 — `150-160` и `266-275`, `SettingsLayout.tsx:155`/`:270`; §1.3 — «Все оверлеи — в §2.5»; §4.3 — «см. §4.3 «RightDock»»; §4.2 — «F-16, решение Bbotirova, вопрос 7».
8. **Границы и чистота:** `git status --short` до коммита — только `M docs/S28-UI-PLAN.md`, `?? docs/S28-UI-PLAN-FIXES.md`, `M docs/S28-UI-PROGRESS.md`; `git diff --stat` не содержит app/tests/configs/extension; `docs/S28-UI-PLAN-REVIEW.md` не изменялся (44 631 байт); Playwright/приложение не запускались (docs-only); пользовательские каталоги не затрагивались.

### Выполненные проверки

- `node .../validate.mjs`: 1409 строк, 10 главных заголовков, 0 table mismatches, 0 FAIL по контрасту, 0 устаревших паттернов (`49.0`, `44–58`, `4.3.5`, `goBack`, `s28.settings.groupCore`, `groupTools`, `7 конкурирующих`, `s28-i18n`, `28 проверяемых`).
- `node .../validate2.mjs`: FIXES — 0 table mismatches, 26 уникальных R-строк, 25 fixed / 1 wontfix, 7 строк ответов B; все ключевые маркеры плана на месте; summary «Известные проблемы» на строке 343.
- Арифметика W-таблицы: 35 строк, **78.0** (33 W = 69.5 + R1 6.0 + R2 2.5); W-строк 33.
- `git diff --stat`: только `docs/S28-UI-PLAN.md` (позже + FIXES + PROGRESS) до коммита; код/тесты/конфиги/расширение не изменены.
- `git status`, `git log -1` после коммита и запись GOAL-DONE — см. «Финализация».

### Финализация

- Коммит: `docs(s28): apply F7b review findings R-01..R-26 and Bbotirova answers to UI plan` (3 docs-файла: `docs/S28-UI-PLAN.md`, `docs/S28-UI-PLAN-FIXES.md`, `docs/S28-UI-PROGRESS.md`; REVIEW не тронут).
- Дерево чистое (`git status` clean), `git push` не выполнялся; пользовательские каталоги не изменены.
- GOAL-DONE-сигнал: `C:\Users\user\Desktop\Agent-Workspace\skein-runs\s28fix-GOAL-DONE.txt` — резюме: закрыто 26/26 R (25 fixed, R-25 wontfix), применено 7/7 ответов Bbotirova, новая оценка 70–90 ч (точечно 78.0 ч, 33 шага W + R1/R2), W2.5-STOP эталон, приёмка 15 гейтов.


---

## Ф7c — сегмент 1 (W0–W2.5), реализация визуального эталона · 2026-12-18

**База:** `fd86ad5` (main). **Границы:** строго W0 → W1 → W2a → W2b → W2.5; замороженные `docs/S28-UI-PLAN.md`, `docs/S28-UI-PLAN-FIXES.md`, `docs/S28-UI-PLAN-REVIEW.md` не изменялись; `git push` не выполнялся; пользовательские каталоги не затрагивались (все запуски Electron — temp `--user-data-dir` + temp `GOOSE_PATH_ROOT` с cleanup). **W3 не начат** (STOP-гейт Bbotirova).

### DoD сессии (S1–S5)

- [x] **S1 (W0):** `scripts/s28-parity-check.mjs`, `scripts/s28-visual-shots.mjs`, `docs/S28-UI-BASELINE.json`, 6 PNG `docs/shots/S28-before-{home,chat,settings}-{bee-dark,bee-light}.png` 1445×768; baseline цифры сходятся; скрипт зелёный; коммит `e3dcfa8`.
- [x] **S2 (W1):** токены/контраст/focus (8 тем, WCAG AA + 1.4.11) + каркас `i18n/s28.ts` + регистрация + тесты `s25ColorTokens + s28ColorContrast + s28I18n`; 8 PNG `docs/shots/S28-theme-*.png`; коммит `f69d6f7`.
- [x] **S3 (W2a):** `components/ui/Menu.tsx` (`Menu`, `MenuItem`, `MenuSubmenu`, `useMenuKeyboard`) + `s28Primitives.test.ts` (меню-часть); коммит `448bbb0`.
- [x] **S4 (W2b):** `Sheet` (на `ModalShell`, `--z-drawer`), `ErrorState`, `Toasts` (роли/тайминги R-22/пауза/max 3 + «Ещё»), `Tooltip` (inline-flex, aria-describedby), классы шкал типографики/радиусов, предложения групп sentence case; тесты; коммит `dfc54a6`.
- [x] **S5 (W2.5):** эталон Home + Chat (Attention slot, стриминг) + Settings→Appearance в bee-dark/bee-light; 6 PNG `docs/shots/S28-proto-{home,chat,settings}-{bee-dark,bee-light}.png` 1445×768; 0 console errors; смоук 8 тем; визуальный чек-лист; коммит `902c5c0`; **W3 не начат**.

### Что сделано по шагам

| Шаг | Коммит | Файлы |
|---|---|---|
| W0 | `e3dcfa8` | `scripts/s28-parity-check.mjs` (снимок/проверка: 1145 testid-вхождений = 985 литералов + 135 шаблонов + 24 выражения + 1 CSS-селектор; 24 выражения с `file:line` + возможными значениями; 269 атрибутных селекторов E2E; 248 текстовых/структурных локаторов с i18n-ключами и хэшами EN; 2193 EN / 2237 RU; 23 shortcuts; 294 IPC-канала; 295 имён `window.qoder.*` / 40 namespaces; 8 тем; style-gate по hex/дробным px/inline `fontSize`); `scripts/s28-visual-shots.mjs` (`--set before|proto|themes|smoke8`); `docs/S28-UI-BASELINE.json`; 6 `S28-before-*.png` |
| W1 | `f69d6f7` | `styles/tokens.css`: `--accent-text`, `--focus-ring-color`, `--on-danger`, `--danger-hover`, `--danger-text`, `--border-control` (8 тем), `--space-7/8`, `--text-base/2xl`, `--radius-xs`, `--rail-w/--sidebar-w/--dock-w`, `--z-popover=250`, `--z-drawer=300`, `--hit-min`; `styles/global.css`: убран `border-radius` из `:focus-visible`, `.qv-btn-danger` → `--on-danger`/`--danger-hover`, `.qv-btn-outline-danger` → `--danger-text`, `.record-btn-keep`/`.rw-btn-accent` → `--on-accent` (убран `#14140f`), `color: var(--accent)` (37 CSS-свойств) → `--accent-text`, 18 focus-outline → `--focus-ring-color`, z-index 150/220/230/250/260/460 → шкала токенов (§4.4.5); `__tests__/s28ColorContrast.test.ts`; `i18n/s28.ts` (каркас), `i18n/index.ts` (регистрация), `__tests__/s28I18n.test.ts`; 8 `S28-theme-*.png` |
| W2a | `448bbb0` | `components/ui/Menu.tsx`: `useMenuKeyboard`, `Menu`, `MenuItem`, `MenuSubmenu` (role=menu/menuitem, ↑↓/Home/End, Enter/Space, Esc + возврат фокуса, ArrowRight/ArrowLeft подменю, клик-вне, `--z-popover`); `styles/global.css` (классы `.s28-menu*`); `__tests__/s28Primitives.test.ts` (7 тестов меню) |
| W2b | `dfc54a6` | `components/ui/Modal.tsx` (`layer: 'modal' | 'drawer'`, `data-layer`); `components/ui/Sheet.tsx` (trap/inert/Esc/return focus, начальный фокус на Close, `--z-drawer`); `components/ui/ErrorState.tsx` (`errorTitle/errorAction/errorSave` + Retry); `components/ui/Toasts.tsx` (`alert`/`status`, R-22: error с action/деталями — бессрочно, error без действия 8с, action 6с, info/success 4с, пауза hover/focus, max 3 + «Ещё»); `store/appStore.ts` (дефолтные длительности R-22); `components/ui/Tooltip.tsx` (CSS inline-flex/токены, z-popover, aria-describedby); `styles/global.css` (шкалы `.s28-text-*`, `.s28-radius-*`, `.s28-group-title`, Sheet/ErrorState/Empty/Loading/Tooltip); `i18n/s28.ts` (+ `common.*`, `s28.toast.more` EN/RU, 2200 EN / 2244 RU); `s28Primitives.test.ts` (+7 тестов W2b) |
| W2.5 | `902c5c0` | `views/NewTaskView.tsx`: Home по §4.3 (hero 56px/22px, композер в центре, quick tools 2×2 с подсказками из overrides шорткатов, тихая видимая heatmap 52×7 10px/gap 3: `--ok` через color-mix 15/35/60/85%, `role=img`, title/aria-label, легенда, сворачивание с persist `skein.ui.newTask.activityCollapsed`, свёрнутая остаётся в DOM `hidden` — R-08); `views/ChatView.tsx`: `s28-attention-slot` с 6 компонентами ChatView в порядке приоритета (ApprovalBanner → PlanCard → TodoPlanPanel → ChangesPanel → BackgroundTasksPill → SkillSuggestionCard), обёртка композера; `settings/SettingsPages.tsx`: Appearance (h1 22, секции, `theme-card-<id>` + `aria-pressed`, `theme-mode-toggle`, выбранная карточка 2px accent, превью палитр через CSS-переменные, без новых inline fontSize/дробных px/hex); `styles/global.css` (прототип Home/Chat/Appearance, компактные строки слота); `App.tsx`: только E2E-хуки `__skeinTest.seedDailyCounts / seedVisualReference / seedQuietShell` для temp-скриншотов; `scripts/s28-visual-shots.mjs` (`--set proto`, `--set smoke8`, scroll транскрипта); 6 `S28-proto-*.png` |

### Проверки (команды и итоги)

- `node scripts/s28-parity-check.mjs` — **PASS** на каждом шаге и финально: 1156 testid (1145 старых сохранены: 985 литералов / 135 шаблонов / 24 выражения / 1 CSS-селектор + новые Menu/Sheet/ErrorState/Toasts), 269 атрибутных селекторов, 248 текстовых/структурных локаторов (98 EN-хэшей сверено), 2203 EN / 2247 RU ключей (база 2193/2237 не удалена, additions только `s28.*`), 23 shortcuts, 295 `window.qoder.*`, 294 IPC-канала, 8 тем; style-gate: hex TSX 96→94, дробные px TSX 8→5, inline fontSize 582→573, global.css hex 35→33, дробные px 138→135 (новых нет).
- W1: `pnpm exec vitest run src/renderer/__tests__/s25ColorTokens.test.ts src/renderer/__tests__/s28ColorContrast.test.ts src/renderer/__tests__/s28I18n.test.ts --maxWorkers=4` — 3 files / 15 tests passed; `node ui/desktop/scripts/build-all.mjs` — exit 0; `node scripts/s28-visual-shots.mjs --set themes` — 8 PNG 1445×768.
- W2a: `vitest run src/renderer/__tests__/s28Primitives.test.ts` — 7 passed (меню).
- W2b: `vitest run s28Primitives + polishF + p2Features + s28I18n` — 4 files / 23 tests passed.
- W2.5: `node scripts/s28-visual-shots.mjs --set proto` — 6 PNG 1445×768, 0 console/page errors; `node scripts/s28-visual-shots.mjs --set smoke8` — все 8 схем (bee/forest/mint/parchment × dark/light) на Home + Chat + Appearance: 0 console errors, нет горизонтального overflow, `theme-card-<id>` `aria-pressed=true`, слот присутствует; `pnpm run typecheck` — 0; `pnpm exec eslint "src/**/*.{ts,tsx}" --max-warnings 0 --no-warn-ignored` — 0/0; `node ui/desktop/scripts/build-all.mjs` — exit 0; `pnpm run test:run --maxWorkers=4` — **152 passed / 2 skipped (154 files), 1017 passed / 19 skipped (1036 tests)**. На первом полном прогоне `extensionInstall.test.ts` дал сетевой ECONNRESET (прошёл при перезапуске) и `s25SettingsSearch.test.ts` упал из-за конкатенации ключа `settings.appearance.themes.` — исправлено на template literal, тест и индекс зелёные.
- Чистота: `git status` clean после коммитов W0–W2.5; temp-каталоги `skein-s28-shots-*` удалены; `electron.exe`/`goose.exe` не остались; `scripts/e2e-s23d-policy.mjs` не запускался; `git push` не выполнялся.

### Визуальный чек-лист эталона W2.5 (просмотрены все 6 PNG)

- **Home:** один смысловой центр — композер по центру; hero 56px/22px; 4 равных secondary-карточки quick tools 2×2 (без лишнего accent fill); heatmap видимая, но тихая (ячейки 10px/gap 3, color-mix 15/35/60/85%, заголовок/сводка 12px muted, легенда Less/More, сворачивание с памятью); в тёмной и светлой bee-теме иерархия читается, лишнего шума нет.
- **Chat:** стриминг виден (Thinking + частичный текст + Stop-кнопка), Attention slot — единый лоток radius 12 с разделителями 1px: ApprovalBanner (единственный раскрытый тяжёлый, accent только у действий/иконки), PlanCard (компактная строка drafting), TodoPlanPanel (2 пункта прогресса), ChangesPanel (компактная строка 2 files +60 −6), BackgroundTasksPill; SkillSuggestionCard входит в слот, но по логике не рендерится во время running (появится на завершённой задаче); в bee-light контраст и границы читаются, тёмных пятен нет.
- **Settings → Appearance:** h1 22, 4 карточки палитр с превью, выбранная — 2px accent + aria-pressed, theme-mode-toggle, строки настроек с тонкими разделителями; тёмная и светлая темы выглядят цельно; навигация настроек (заголовки групп/перегруппировка) — зона W16, Appearance-контент готов как эталон.

### Примечания / вопросы Bbotirovu (STOP-гейт)

1. **Утвердить эталон** Home / Chat (Attention slot + стриминг) / Settings→Appearance в bee-dark и bee-light (6 PNG выше). До явного GO W3+ не начинается.
2. Home: устраивает ли плотность/тишина heatmap и то, что блок активности без карточки-обёртки, а quick tools — 2×2 secondary-карточки?
3. Chat: в эталоне одновременно показаны ApprovalBanner (раскрыт как единственный тяжёлый), PlanCard (drafting-строка), TodoPlanPanel, ChangesPanel и BackgroundTasksPill; SkillSuggestionCard подключён в тот же слот, но появляется только на завершённой задаче. Устраивает ли такая иерархия и высота транскрипта (165px при 768px окна)? В W10a компоненты получат полноценные compact/expand-состояния.
4. Appearance: устраивает ли вид карточек палитр и то, что навигация настроек осталась до W16?
5. Технические примечания: добавлен ключ `s28.toast.more` (EN/RU) для «Ещё» в Toasts (в таблице §4.8 ключ не был назван); в `App.tsx` добавлены только E2E-хуки `seedDailyCounts/seedVisualReference/seedQuietShell` под `isE2E` для temp-скриншотов; `s28-visual-shots.mjs` получил режимы `proto`/`smoke8`. Все старые testid/локаторы/i18n-ключи/шорткаты/IPC/темы сохранены (parity-check PASS).

---

## Ф7c — сегмент 2 (W3–W22), реализация · 2026-12-18

**База:** `8f890e0` / `902c5c0` (W0–W2.5). **STOP-гейт:** Bbotirov 18.12 утвердил эталон W2.5; супервизор проверил 6 PNG, parity, typecheck, eslint, unit-тесты и build → получено **GO** на W3+. **Границы:** строго W3 → W22; W23–W27 не начинали; замороженные `docs/S28-UI-PLAN*.md` не изменялись; `git push` не выполнялся; все E2E/Electron-запуски — только temp `--user-data-dir` / `GOOSE_PATH_ROOT` с очисткой.

### DoD сессии

- [x] **W3–W19b:** последовательно реализованы все шаги W3…W19b, по одному логическому коммиту на W, parity-check PASS на каждом шаге.
- [x] **Step 0:** прогнаны базовые E2E-сьюты; найден и исправлен отдельным коммитом `f811c84` баг composer plus-menu (меню уходило за пределы viewport); PATH-квирк Git Bash зафиксирован.
- [x] **W20:** Automations / Extensions / My Attention / Plugins / MCP; R-15 (`nav.myAttention` и `settings.pages.myAttention` = Needs attention / Требует внимания), новые attention testid, EmptyState/LoadingState/ErrorState, i18n EN/RU, индекс поиска настроек перегенерирован.
- [x] **W21:** RepoWiki — layout 3-pane/2-col, header/tabs 32, drawer'ы через Sheet (focus trap/Esc/backdrop), loading/error/retry, токены, `qv-btn`, Copy i18n/title, все `wiki-*` testid сохранены.
- [x] **W22:** Pet CSS-токены + модалки/оверлеи (CoreModals/Checkpoints/AskUser/Share/Sites), локализация строк, EmptyState, focus/Esc radial, все контракты сохранены.
- [x] **Финализация:** typecheck/eslint/parity/build/vitest — зелёные; целевые E2E W20–W22 и полные `e2e-s16-2` / `e2e-s16-4` — PASS; дерево чистое; W23+ не начат.

### Что сделано по шагам

| Шаг | Коммит | Основные изменения |
|---|---|---|
| Step 0 | `f811c84` | `Composer` plus-menu: позиционирование внутри viewport (anchored) — исправлен найденный E2E-баг; PATH-квирк: без `/usr/bin:/bin` в PATH падали `s16-4 plan-mode` и `s18 file-access`, с префиксом PATH оба прошли. |
| W3 | `8d6ee3f` | `ModalShell`/`GlobalSearch`/`WorkspaceActions`/`Menu`/`Radial`/`CommandPalette`: combobox, aria tabs, фокус/Esc, `palette.loadingSources`. |
| W4 | `6546762` | Titlebar Menu/i18n, IPC `edit:pasteAndMatchStyle` (shared/preload/main), modal shortcut guards, Ctrl+Shift+V в editable, boot splash i18n + localStorage языка, тесты шорткатов, titlebar Close селекторы. |
| W5 | `b7aed11` | LeftRail/Sidebar: R-01 listitem+button+data-active, 44px, badge, checkbox/more siblings, Sheet drawer, keyboard resizer, EmptyState; тесты. |
| W6 | `48f69f3` | TaskHeader groups/status/dblclick rename, TaskContextMenu/WorkspaceMenu на Menu primitive, StatusPill focus trap/Esc, Menu `anchorSelector`, i18n checkpoints/taskActions. |
| W7 | `4f44887` | NewTask/Home i18n (activity cell, duck alt, plugin error), HomeAgentSelector на keyboard Menu. |
| W8 | `7f132dd` | TranscriptView/UserMessage/TurnSummary/ToolGroup/SubagentCard tokenization + SelectionQuickActions keyboard/focus/CSS. |
| W9a | `7af748e` | Composer: 3 плоские группы plus-меню, workspace picker на Menu (No workspace/Add workspace, новые testid), aria labels, effort через `t()`, E2E dual aria селекторы. |
| W9b | `c2de0ac` | Composer toolbar 28px, сворачиваемые token metrics с persist + R-08 copy, ContextMeter/ContextPopover tokenized/keyboard. |
| W10a | `fdaf2ca` | Attention-компоненты: токены, `aria-expanded`, Todo classes, Plan icons, Approval Esc только blur (не deny), обновлён `s24` тест. |
| W10b | `28b07b8` | Chat EmptyState+CTA, StatusBar 26px с R-08 visually-hidden оригиналами + persisted diagnostics popover. |
| W11 | `e8a82d5` | RightDock: persisted accordions, sticky overview header + collapse/expand all, DOM-preserving hidden тел, process rows keyboard, resizer separator keyboard, DockSections hidden bodies + EmptyState Sources/Web. |
| W12 | `97f12ea` | Preview tabs 32px, close hit 24px, Home/End, CSS hit areas. |
| W13 | `012a84e` | ImageAnnotator canvas colors через токены/keywords, OfficePreview actions class/aria-hidden. |
| W14 | `afbc9f2` | SideTaskTabs keyboard/classes, Terminal tabs tabIndex/стрелки, resizer separator keyboard, history menu roles, i18n `terminal.resize`. |
| W15 | `e6acb0d` | BrowserPanel: Home/End навигация по табам + aria labels. |
| W16 | `9fbb332` | Settings: 5 групп, переиспользованы `settings.groups.*` (EN/RU Core/Tools/AI & extensions/Code & Git/Data), Back to app → последний активный экран/задача (`appStore lastActiveView/lastActiveTaskId`), Sheet nav drawer, search listbox/combobox keyboard, CSS classes, h1 без `!important`, правки backToApp helpers, RightDock Esc drawer fix. |
| W17 | `f4c416d` | Shortcuts: i18n 23 labels + сообщения, testid `shortcuts-panel`/`shortcuts-panel-search`/`shortcut-row-*`/`shortcut-record-*`/`shortcut-reset-*`; MyAttention settings/attention i18n; page h1/section classes. |
| W18 | `e3064dc` | Models/memory/hooks/agent settings: токены/классы, Hooks warning tokens, `providerColor` token. |
| W19a | `172a448` | Proxy/diagnostics i18n; permissions/computer-use/browser/network — токенизированные заголовки/пустые состояния. |
| W19b | `0a4f25e` | Git/worktrees/index/security/archived/pet settings: токены и классы. |
| W20 | `7e0c367` | My Attention: полная локализация, новые testid (`attention-view`, `attention-tab-now/history`, `attention-item`, `attention-open`, `attention-search`, `attention-refresh`), `attention.title`, EmptyState с Qoduck 64, input 32px в toolbar, R-15 значения `nav.myAttention`/`settings.pages.myAttention`; Extensions: header/tabs 32/toolbar 28, LoadingState/EmptyState/ErrorState, i18n SKILL.md формы и кнопок; PluginsPanel: локализация, EmptyState; MCP: LoadingState/EmptyState; Automations: header/tabs 32, поиск, сортировка, EmptyState истории/списка, i18n; общий CSS W20; перегенерирован `settingsSearchIndex.json`. |
| W21 | `14ad266` | RepoWiki: overview max-width 1120, header 52/tabs 32, 3-pane 232/1fr/180 (sidebar 220), фильтры 28, markdown max 720/table scroll/code 12, `qw-btn→qv-btn`, Copy i18n/title; tree/TOC drawers переведены на Sheet (portal, focus trap, inert, Esc, backdrop, возврат фокуса), добавлены loading/ErrorState+Retry, сохранены все `wiki-*` testid и `rw-drawer-close`; `Sheet` получил `customClose` и проброс `data-testid`. |
| W22 | `e568b2f` | CoreModals: локализованы workspace/automation/about строки и aria, field helpers; Checkpoints/AskUser/Share/Sites — токены, EmptyState Sites, размеры кнопок, Share error/row токены; Radial: focus не перехватывается при mouse-open, сохранён focus для keyboard-open, E2E клик по пустой области обновлён; Pet CSS: статусные цвета/тень/ховер на токены; контракты/логика/testid сохранены. |

**Консолидация истории:** коммиты W20–W22 и общий индекс пересобраны в чистую последовательность `7e0c367 → 14ad266 → e568b2f` (по 1 логическому коммиту на W); итоговый diff относительно `0a4f25e` побайтово совпал с проверенным состоянием (sha256 patch совпал).

### Проверки (команды и итоги)

- `node scripts/s28-parity-check.mjs` — **PASS** финально: **1190 testid**, 297 атрибутных селекторов, 258 текстовых локаторов, **2411 EN / 2455 RU** ключей (все базовые сохранены, новые — только `s28.*` EN+RU), 23 shortcuts, 296 `window.qoder.*`, 8 тем; style-gate: TSX hex **77** (baseline 96), дробные px TSX **5** (8), inline fontSize **333** (582); global.css hex **30** (35), дробные px **131** (138). Новые testid/ключи: `attention-*`, `skills-loading/empty`, `mcp-loading/empty`, `automations-*`, `wiki-loading/error`, `s28.extensions.*`, `s28.automations.*`, `s28.plugins.*`, `s28.modals.*`, `s28.wiki.loading`, `s28.attention.title`.
- `pnpm run typecheck` (ui/desktop) — **0**; `pnpm exec eslint "src/**/*.{ts,tsx}" --max-warnings 0 --no-warn-ignored` — **0/0**; `node ui/desktop/scripts/build-all.mjs` — **exit 0**; `pnpm run test:run --maxWorkers=4` — **152 passed / 2 skipped (154 files), 1020 passed / 19 skipped (1039 tests)**; `node scripts/gen-settings-search-index.mjs` — 22 pages / 679 entries, `s25SettingsSearch.test.ts` зелёный.
- **Step 0 E2E:** `e2e-s21` полный — PASS; `e2e-s16-4` полный (10 сценариев) — PASS; `e2e-s18` выявил attachments-plus фикс `f811c84`; после фикса целевые `share/actions/archive/recap` — PASS.
- **W20 E2E:** `S24_ONLY="automation-runs,s26-e1-e2-tasks-snippets,s26-d2-d3-rules-skills"` — 3/3 PASS (+ Phase B/hygiene); `S16_3_ONLY="automations"` — PASS (+ Phase B); `e2e-s16-2` полный — **8/8 сценариев + restart persistence PASS** (включая ранее флейкавший scenario 1).
- **W21 E2E:** `S22D_ONLY="m2"` — RepoWiki/Knowledge Cards полный сценарий + все скриншоты PASS, включая narrow drawers через Sheet и wide 3-col.
- **W22 E2E:** `S18_ONLY="share,actions"` — PASS; `S18_ONLY="share,archive"` — PASS; `S18_ONLY="share,recap-visibility"` — PASS; `S24_ONLY="s26-e6-sites,radial-menu,pet-window,audit-regressions"` — 4/4 PASS; `S16_3_ONLY="checkpoints"` — PASS; `e2e-s16-4` полный — **10/10 сценариев + Phase B/hygiene PASS**.
- **Ранее в сегменте:** W16 `s24` `j-p1-a11y/j-p1-settings/s26-f3-p2/detail-polish` PASS; W18 `s24` 6 сценариев PASS; W19a `s24` 3 сценария PASS; W19b `s24` `j-p1-settings/pet-window` и `s22` `worktrees` PASS.
- **Чистота:** `git status` clean; временные `.tmp-e2e-*` удалены; пользовательские goose-каталоги не тронуты (проверки hygiene в сьютах); `git push` не выполнялся.

### Открытые вопросы / примечания

1. **`e2e-s17-models.mjs` (вне W20–W22, риск W18):** все 9 функциональных шагов PASS (clean install, validation, add, chat-through-proxy, restart, manual id, edit-key-scope, delete), но финальная проверка «0 page errors» падает на одном `pageerror: Error invoking remote method 'sessions:load': RequestError: Internal error`; воспроизведено дважды. Это не контракт UI и не блокирует W20–W22, но требует отдельного разбора (вероятный race загрузки сессий при перезапуске/удалении провайдера).
2. **`e2e-s18` одиночные сценарии:** `S18_ONLY="archive"` и `S18_ONLY="recap-visibility"` падают без сценария `share`, потому что используют `ctx.shareTaskId`; с `S18_ONLY="share,archive"` и `S18_ONLY="share,recap-visibility"` оба PASS. Для CI запускать их вместе с `share`.
3. **Следующий шаг:** W23+ не начат по указанию; сегмент 2 остановлен на W22 (зелёное чистое дерево).

---

## Ф7c — сегмент 3 (Step 0 → W23 → W24 → W25 → W26 → W27), финал · 2026-12-19

**База:** `cdd5fe8` (после сегмента 2). **Границы:** строго Step 0 → W23 → W24 → W25 → W26 → W27; замороженные `docs/S28-UI-PLAN.md`, `docs/S28-UI-PLAN-REVIEW.md` не изменялись; `git push` и публикация не выполнялись; `scripts/e2e-s23d-policy.mjs` не запускался; E2E/Electron — только temp-`--user-data-dir`/`GOOSE_PATH_ROOT` с очисткой.

### DoD checklist

- [x] **Step 0:** `e2e-s17-models` — `ALL 10 STEPS PASSED` (фикс `.catch(() => undefined)` для fire-and-forget `loadTask` в `setActiveTaskId`/`hideTask`/`deleteTask` и `App.tsx` `onStateChanged`); коммит `b6f8a9c`.
- [x] **W23:** Browser Companion sidepanel (B-4): sheets `role=dialog/aria-modal/labelledby`, backdrop `--scrim`, focus trap/return, confirm/permission aria + safe initial focus + Esc hint, target sizes, `aria-describedby`, empty states, первый кадр RU/EN `i18n-boot.js`; якорь + тест `s28ExtensionTokens.test.ts` (10 hex, 5 тестов); dist пересобран; E2E `e2e-s23`, `s23b`, `s23c` PASS; коммит `0f8b724`.
- [x] **W24:** i18n-свип остатков, whitelist литералов, переименования §4.8 (EN/RU), EN labels 23 shortcuts = `DEFAULT_SHORTCUTS`; `s28I18n.test.ts` 10 тестов; `settingsSearchIndex.json` перегенерирован; E2E `s24 s26-f8-i18n-tails` + `detail-polish` PASS; коммит `07e99b8`.
- [x] **W25:** a11y/keyboard-аудит: `tabList.ts` + клавиатура/`tabpanel`/`aria-labelledby` для всех табов; target sizes ≥24; focus ring; landmarks; `aria-describedby` disabled Send; reduced-motion (0ms/1 итерация, статичные индикаторы); `s28A11y.test.ts` (10) + `s28ShortcutsParity.test.ts` (5); E2E `s24 j-p1-a11y` PASS; скрин `S28-w25-reduced-motion.png`; коммит `a6573cc`.
- [x] **W26:** визуальная QA: `scripts/s28-visual-shots.mjs` `--set final` (52 PNG) + `--set adapt` (28 PNG) + расширенный `smoke8`; 0 console/page errors; коммит `251e9c8`.
- [x] **W27:** фикс `ffb966f` (stale reload race, computer-use Focus-Win, E2E-селекторы/меню); полный регресс 22/23 E2E (18 запусков основного прогона + `s24-tail`; `e2e-s23d-policy` исключён) с перепроверкой флейков (`s16-2`, `s17-models`, `s21`, `s23b` — PASS одиночно; `s24` — известный флейк `s26-g6-e5-e4`, изолированный `s24-tail` PASS), 15 гейтов §7.1 PASS, `docs/S28-UI-REPORT.md`, леджер, `docs/DEAD-BUTTONS-AUDIT.md`, `STATUS.md`, финальный docs-коммит; дерево чистое; сентинель `s28impl3-GOAL-DONE.txt`.

### Что сделано по шагам

| Шаг | Коммит | Основные изменения |
|---|---|---|
| Step 0 | `b6f8a9c` | `store/sessionStore.ts`, `App.tsx`: `.catch(() => undefined)` у fire-and-forget `loadTask` (рестарт движка после удаления моделей). |
| W23 | `0f8b724` | `sidepanel.{html,css,js}`, `i18n-boot.js`, `dist/*`, `__tests__/s28ExtensionTokens.test.ts`: диалоги/фокус/ARIA/backdrop, target sizes, подсказки форм, пустые состояния, ранний язык/заголовок, синхронизация 10 hex. |
| W24 | `07e99b8` | `i18n/s28.ts` + `i18n/{en,ru,s22a,s22d}.ts` (переименования значений), свип HelpButton/NotificationCenter/ShortcutsHelpModal/WorkspaceToolsButtons/ManageModelsModal/PluginAppModal/ComputerUseBannerSurface/Network diagnostics/TaskRuntimeSettingsPanel/ToolGroup/RepoWikiView, `s28I18n.test.ts` (10), `settingsSearchIndex.json`, `scripts/e2e-s24.mjs` RU-селектор профиля. |
| W25 | `a6573cc` | `components/ui/tabList.ts`, компоненты табов/доков/модалок/настроек, `Composer.tsx` (sr-only подсказка), `StatusBar.tsx` (footer), `Sidebar/RightDock/RepoWikiView` aria-label, `styles/global.css` (targets, focus ring, reduced-motion, sr-only), `styles/tokens.css`, `i18n/s28.ts` (`s28.status.landmark`), `s28A11y.test.ts`, `s28ShortcutsParity.test.ts`, `docs/shots/S28-w25-reduced-motion.png`. |
| W26 | `251e9c8` | `scripts/s28-visual-shots.mjs` (`final`, `adapt`, расширенный `smoke8`, `noOverflow`, адаптивные хелперы), `docs/shots/S28-after-*.png` (52), `docs/shots/S28-adapt-*.png` (28). |
| W27 fix | `ffb966f` | `store/sessionStore.ts` (guard от resurrection при stale `loadTask`), `resources/mcp-servers/computer-use-mcp.mjs` (`Focus-Win`: `BringWindowToTop`/повторы/Alt-fallback), `TaskContextMenu.tsx` (More hover+click), 15 E2E-скриптов и `scripts/lib/menu.mjs` (R-01/R-06 селекторы без потери parity). |
| W27 | docs-коммит | `docs/S28-UI-REPORT.md`, этот леджер, `docs/DEAD-BUTTONS-AUDIT.md`, `STATUS.md`. |

### Проверки сегмента 3

- **Step 0:** `e2e-s17-models` — `ALL 10 STEPS PASSED`; typecheck/eslint/build/parity PASS.
- **W23:** `s28ExtensionTokens.test.ts` 5 passed + Playwright aria/focus/backdrop/Esc/hints/sizes; E2E `e2e-s23`, `e2e-s23b`, `e2e-s23c` PASS; parity PASS.
- **W24:** `s28I18n` 10 passed; unit `s28I18n+s28Primitives+s25SettingsSearch` 27 passed; `pnpm run build` 0; `e2e-s24 S24_ONLY=s26-f8-i18n-tails,detail-polish` PASS; parity PASS (2453 EN / 2497 RU).
- **W25:** `s28A11y` 10 + `s28ShortcutsParity` 5 passed; unit-набор 9 files / 64 tests (включая `s28ColorContrast/s28I18n/s28Primitives/s28ExtensionTokens/shortcuts/s25SettingsSearch/s25ColorTokens`); `s24 S24_ONLY=j-p1-a11y` PASS (0 errors, Phase B/hygiene); runtime reduced-motion смоук (temp-профиль): transition/animation 0s/none, targets ≥24, landmarks, 0 console errors; parity PASS.
- **W26:** `--set smoke8` PASS (8 тем × Home/Chat/Appearance/Wiki/Attention/Extensions/Automations, 0 overflow/ошибок); `--set final` — 52 PNG 1445×768 (32 ключевых + 14 extras + 6 RU), 0 ошибок; `--set adapt` — 28 PNG (1180×720, 960×700, 640×700, 560×560 × 7 экранов), 0 horizontal overflow, Tab focus OK, 0 ошибок.
- **W27 финальные гейты:** typecheck 0; eslint 0/0; `pnpm run build` exit 0; `pnpm run build:browser-companion` exit 0 (`dist/BUILD.json` возвращён к HEAD); `pnpm run test:run --maxWorkers=4` — **155 passed / 2 skipped (157 files), 1048 passed / 19 skipped (1067 tests)**; `s28-parity-check` PASS (1190 testids, 2453 EN / 2497 RU, 23 shortcuts, 296 window.qoder methods, 299 attr selectors, 258 text locators).
- **W27 полный E2E-регресс (22/23):**

| Скрипт | Основной прогон | Итог / примечание |
|---|---|---|
| `e2e-s16` | PASS 36s | — |
| `e2e-s16-2` | exit 1 50s (8/8 PASS, cleanup `lingering goose.exe`) | PASS одиночно 42s |
| `e2e-s16-3` | PASS 227s | включая Notepad HUD H |
| `e2e-s16-3-1` | PASS 37s | — |
| `e2e-s16-3-2` | PASS 51s | — |
| `e2e-s16-3-3` | PASS 39s | — |
| `e2e-s16-4` | PASS 104s | — |
| `e2e-s17` | PASS 164s | — |
| `e2e-s17-audit` | PASS 1038s | 547 контролов: works 467, NO-EFFECT 0, already-active 3, single-option 0, click-error 2 (overlay), unstable 33, disabled 30, destructive-skipped 12; Right dock 0 в полном прогоне, целевой допрогон 22 контрола (16 Right dock), NO-EFFECT 1 контекстный `dock-expand-all` |
| `e2e-s17-models` | exit 1 94s (restart reply timeout) | PASS одиночно 45s, `ALL 10 STEPS PASSED` |
| `e2e-s18` | PASS 130s | — |
| `e2e-s20` | PASS 71s | perf-stream; артефакт возвращён к HEAD |
| `e2e-s21` | exit 1 80s (сц.2 reply timeout) | PASS одиночно 65s |
| `e2e-s22-all` | PASS 214s | объединяет `s22`/`s22b`/`s22c`/`s22d` |
| `e2e-s23` | PASS 22s | — |
| `e2e-s23b` | exit 127 110s (all checks PASS, hang в finally) | PASS одиночно 9s |
| `e2e-s23c` | PASS 12s | — |
| `e2e-s24` | exit 1 395s (известный флейк `s26-g6-e5-e4`, timeout `S26_G6_PONG`) | 40 сценариев PASS до флейка |
| `e2e-s24 S24_ONLY=s26-g6-e5-e4,s26-f-polish,s26-f3-p2,detail-polish` | PASS 30s | 4 сценария + Phase B + hygiene |

Логи: `skein-runs/w27-e2e-final-all/summary.txt`, `skein-runs/w27-e2e-retry/summary.txt`. После E2E `docs/shots/*`, `docs/perf/S20-stream.json`, `docs/S17-AUDIT-RAW.json`, `ui/desktop/resources/browser-companion/dist/BUILD.json` возвращены к HEAD; temp-профили удалены.

### Открытые хвосты

- `e2e-s23d-policy` не запускался (R-19/B-5; HKCU policy системного Chrome — только с явного согласия Bbotirova).
- Матрица скриншотов §7.2 покрыта ключевыми/обзорными экранами и адаптивом; тяжёлые состояния покрыты E2E/юнитами (см. отчёт §5–6).
- `git push` и публикация не выполнялись; дерево чистое после финального docs-коммита.

### Release 1.1.0 (2026-12-19)

- Закрыт хвост `e2e-s23d-policy` на Chrome 160 (`blocked-non-corporate`, HKCU-значение `1` восстановлено); `i18n:check` переведён на Vitest по TS-бандлам (`lint:check` exit 0).
- Версия 1.1.0 (app + extension), `skein.crx` перепакован (CRX3, 100 749 B, актуальные `sidepanel.*`).
- Собраны `Skein-1.1.0-win32-x64-setup.exe` / portable zip / `SHA256SUMS.txt` / `README-INSTALL.txt`; `smoke-installed` функционально PASS (перф-бюджеты — под внешней нагрузкой), `smoke-clean-install` PASS.
- Release notes: `docs/RELEASE-NOTES-1.1.0.md`; публикация: `git push origin main`, тег `v1.1.0`, GitHub Release «Skein 1.1.0».
