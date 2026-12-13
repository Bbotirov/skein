# S25 — отчёт / report

Автор / Author: Bbotirov. Ветка `main`, без push и GitHub Release. Смена закрыта досрочно по лимиту. Точный остаток записан в `docs/S26-HANDOFF.md`.

## RU

### Что сделано
Каждый этап — отдельный коммит.

| Коммит | Этап | Что вошло |
|---|---|---|
| `9431b1a` | Supervisor движка | Перезапуск `goose serve` при падении или зависшем `/status`, переподключение активной задачи. |
| `7f2b879` | Reliability-P1 | Один ход на сессию; Stop во время подготовки; ресинхронизация после перезагрузки; видимая очередь; атомарная запись meta; отмена и догон автоматизаций; асинхронный поиск; честные checkpoints без git; тесты «у каждой настройки и IPC-канала есть потребитель». |
| `57fbe98` | Протоколы провайдеров | Anthropic Messages и OpenAI Responses через key proxy; локальные модели без ключа. |
| `645d270` | Таймауты и процессы | Таймаут инструмента; фоновые команды (bg-process MCP); Process manager с реальными PID; живой вывод; kill отдельной команды. |
| `ee3a22d` | Desktop pet | Только Qoduck; карточки активности; Stop и открытие чата с карточки. |
| `0a7f08b` | Автоматизации как запуски | Запуск идёт стримом в свою задачу; checkpoint; Stop; Cancel; Pause/Resume; Edit. Авторизованные запуски идут в goose-режиме `auto` — это осознанное исключение к KNOWN-EXCLUSIONS п.36. |
| `17dd017` | Пункт 8 | Правила проекта (CLAUDE.md, .cursorrules, вложенные AGENTS); встроенный ripgrep (grep/glob MCP); ключи веб-поиска и секреты MCP в vault. |
| `a98ef8a` | L-P1 | Preview соблюдает доступ workspace и реальные пути; одобрение плагинов в vault; огороженная запись файлов. |
| `052a431` | J-P1 | Клавиатурный сайдбар; drawer дока при ширине < 1400; модалки на одном примитиве; Select; lint 0/0; поиск по настройкам; CRUD workspace; график использования и др. |
| `3c304d5` | M-P1 и паритет taskRuntime | Статус-пилюля; видимая очередь; slash-меню в любом месте строки; реальная проверка и правка MCP; проверка computer-use helper; прокси для приложения и движка; честные Sharing и data location; папка новой задачи; фильтр задач по workspace; нативные меню без мёртвых каналов; режим slash-меню; Preview в доке или модальном окне; монитор при старте. |
| `db9b393` | Handoff | S26-HANDOFF. |
| `5dec722` | Паритет: hooks + E2E | Редактор своих hooks на 7 событий Goose; скрипт на каждый хук; кнопка «Перезапустить движок», потому что goose читает hooks при старте. Новые E2E: parity-gaps (slash-меню, Preview в модальном окне, монитор закрыт при старте) и user-hooks. |

### Проверено (реальные прогоны, логи в `Agent-Workspace\_tmp\s25\`)
- Новые E2E-сценарии этапов P1 прошли: provider-protocols, process-manager, pet-activity, automation-runs, j-p1-settings, j-p1-a11y, j-p1-ui, l-p1-security, native-menus, slash-menu, m-p1-ui.
- m-p1-ui в последнем прогоне упал по таймингу мок-стрима. Стрим удлинён, повторно тест не запускался.
- Регресс после J-P1: s16-2, s16-4, s17-models, s18, s20 и reliability-regressions — PASS.
- s16-2 после M-P1 сначала падал. Причина — гонка в тесте: меню открывалось до переключения задачи. После фикса s16-2 — 8/8 PASS.
- vitest: 711 тестов прошли, один упал — известный флейк `checkpointsHost`, тот же тест при отдельном запуске проходит. tsc чистый, eslint 0/0.

### Догоняющий прогон после отчёта (13.12, вечер)
- E2E native-menus, slash-menu, m-p1-ui, parity-gaps (с фазой B) и user-hooks — PASS.
- Логи: `e2e-par-3.log`, `e2e-uh-3.log`.
- Исправлено в тестах:
  - m-p1-ui удлинён мок-стрим;
  - m-p1-ui после удаления workspace делает reload, иначе следующая задача создавалась в удалённой папке.
- Аудит блоков A–I по коду: DONE 4, PARTIAL 31, MISSING 21. Таблица и порядок работ — в `docs/S26-HANDOFF.md`.

### Не сделано или не проверено
- Не сделано:
  - CRUD агентов; проверка потребителей 4 тумблеров уведомлений;
  - блоки A–I;
  - весь P2;
  - полный регресс s16…s24;
  - KNOWN-EXCLUSIONS и DEAD-BUTTONS;
  - package-skein и smoke-installed.
- s16-3 падал на «Could not bring window to the foreground»: Windows не дала тесту вывести окно на передний план. Нужна перепроверка.

### Находки и решения
- В goose обнаружен `secrets.yaml`. Секреты Skein хранятся в собственном vault.
- Новые секреты MCP и свои hooks применяются только после перезапуска движка: goose читает hooks плагинов при старте `goose serve`.
- PermissionRequest и StopFailure есть в схеме hooks, но Goose их не отправляет. В редакторе их нет.
- После переноса одобрений в vault плагины нужно одобрить заново.
- Неизвестные имена env-переменных по умолчанию считаются секретами и в renderer не попадают.
- Скрыт пункт «Open in New Window»: модель приложения однооконная.
- Смена data location исключена. Показывается реальный путь.
- Preview `inline` не предлагается: есть только правая панель или модальное окно.
- `promptSuggestions`, `homeScreenGame`, `skillEvolutionSuggestions` остались только в схеме, в UI не показываются: таких функций в Skein нет.
- Телеметрия goose выключается через env, когда Sharing = off.
- `i18n:check` сломан в upstream: нет `src/i18n/messages/en.json`.
- В конфиге lint выключено правило `no-undef`: эту проверку выполняет TypeScript.
- Проверка в s17-models поправлена под селект протокола.

## EN

### Done
One commit per stage:

| Commit | Stage |
|---|---|
| `9431b1a` | Supervisor |
| `7f2b879` | Reliability |
| `57fbe98` | Provider protocols |
| `645d270` | Timeouts and Process manager |
| `ee3a22d` | Pet |
| `0a7f08b` | Automations as runs. Authorized runs use goose mode `auto`, a deliberate exception to exclusion item 36. |
| `17dd017` | Item 8 |
| `a98ef8a` | L-P1 |
| `052a431` | J-P1 |
| `3c304d5` | M-P1 and the taskRuntime parity keys |
| `5dec722` | User hooks editor (7 Goose events, engine restart to apply); E2E parity-gaps and user-hooks |
| `db9b393` | S26 handoff |

### Verified
- All new P1 E2E scenarios passed. The last m-p1-ui run failed on mock-stream timing; the stream was lengthened and the test has not been re-run.
- s16-2 passes 8/8 after fixing a race in the test.
- The targeted regression after J-P1 passed.
- vitest: 711 pass and 1 fails. The failure is the known `checkpointsHost` flake, which passes on its own.
- tsc is clean and eslint reports 0/0.

### Open
- The block A–I audit found 4 done, 31 partial and 21 missing items; the table is in `docs/S26-HANDOFF.md`.
- Not done:
  - agent CRUD; consumers of the 4 notification toggles;
  - blocks A–I;
  - P2;
  - the full s16…s24 regression;
  - updates to the exclusions and dead-buttons docs;
  - packaging and smoke test.
- s16-3 needs a re-check: it failed because Windows refused to bring the test window to the foreground.
- Exact order of the remaining work: `docs/S26-HANDOFF.md`.

### Findings
- goose keeps a `secrets.yaml`. Skein stores its secrets in its own vault.
- New MCP secrets take effect only after an engine restart.
- Plugins must be approved again after their approvals moved to the vault.
- Env names that are not known plain names are treated as secrets.
- "Open in New Window" is hidden.
- Changing the data location is excluded.
- Preview `inline` is excluded.
- Three taskRuntime keys stay schema-only.
- goose telemetry is turned off through env when Sharing = off.
- `i18n:check` is broken upstream.
- The lint rule `no-undef` is off; TypeScript does that check.
