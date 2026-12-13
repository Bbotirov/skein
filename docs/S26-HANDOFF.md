# S26 — остаток S25 / S25 remainder

Автор / Author: Bbotirov. Ветка `main`, без push / no push. Спецификация: `docs/S25-HANDOFF.md`, бриф: `Qoder-vibe/prompts/S24-AGENT-POWER-UI-POLISH.txt` (только читать).

## RU

### Сделано в S25 (коммиты)
- P1 пункты 1–7, Pet addenda, пункт 8, L-P1, J-P1 (`052a431`).
- M-P1 + часть матрицы паритета (`3c304d5`):
  - статус-пилюля в заголовке;
  - видимая очередь промптов;
  - slash-меню в любом месте строки;
  - реальная проверка и редактирование MCP;
  - проверка computer-use helper;
  - прокси применяется к приложению и движку;
  - честные Data sharing / data location;
  - папка новой задачи;
  - фильтр задач по workspace;
  - нативные меню без мёртвых каналов;
  - taskRuntime: `slashCommandDisplay` (UI + потребитель), `defaultArtifactLocation` (правая панель / модальное окно; `inline` не предлагается), `taskMonitor.defaultVisibility` (UI + применяется при старте);
  - `promptSuggestions`, `homeScreenGame`, `skillEvolutionSuggestions` перенесены в SCHEMA_ONLY: функции в Skein нет, в UI не показываются.

### Проверено
| Проверка | Результат |
|---|---|
| tsc, eslint (0 предупреждений) | зелёные |
| vitest `settingsConsumers` и `s25SlashToken` | 8/8 |
| E2E `native-menus` | PASS (`_tmp/s25/e2e-m1-5.log`) |
| E2E `slash-menu` | PASS (`_tmp/s25/e2e-m1-5.log`) |
| E2E `m-p1-ui` | PASS ранее (`e2e-m1-4.log`); в `e2e-m1-5` упал по таймингу |
| s16-2 | 8/8 PASS после фикса гонки в тесте |

Подробности по `m-p1-ui` и s16-2:
- `m-p1-ui`: мок-стрим длился около 9 с, и очередь успевала отправиться сама. Стрим удлинён до 30 с, но **после этой правки тест не перезапускался**.
- s16-2: тест открывал меню до переключения на форк. Добавлено ожидание.

### Не проверено после последних правок
- Новый код паритета не собран (`build-all`) и не прогнан в E2E: Preview в модальном окне, монитор при старте, UI-селекты.

### Осталось (по порядку)
1. Пересобрать: `cd ui/desktop && node scripts/build-all.mjs`.
2. Прогнать `S24_ONLY=native-menus,slash-menu,m-p1-ui`.
3. Новый E2E-сценарий `parity-gaps`:
   - селекты `taskRuntime-slashDisplay`, `taskRuntime-artifactLocation`, `taskRuntime-monitorDefault`;
   - в режиме modal Preview открывается как `preview-modal`, Esc закрывает его;
   - при `hidden` правая панель после перезапуска закрыта;
   - в режиме flat в slash-меню нет вкладок.
4. Остаток матрицы паритета:
   - редактор хуков на 9 событий (`components/HooksPanels.tsx`);
   - CRUD агентов (`AgentsSettingsPanel` в `KnowledgeSettingsPanels.tsx`);
   - системные уведомления: 4 переключателя с потребителем.
5. Блоки A–I из `S25-HANDOFF.md`.
6. P2: списки K-P2, L-P2, J-P2 из `S25-HANDOFF.md`.
7. Полный регресс s16…s24. Перепроверить s16-3: падал на «Could not bring window to the foreground» — Windows запретила тесту вывести окно на передний план, это не баг кода.
8. Полный vitest. Известный флейк: `checkpointsHost` падает по таймауту под нагрузкой и проходит отдельно.
9. Конец смены:
   - S25-REPORT.md (RU+EN);
   - KNOWN-EXCLUSIONS, включая исключение к п.36 (авторизованные автоматизации в goose-режиме `auto`), `inline` для Preview и три скрытых ключа taskRuntime;
   - DEAD-BUTTONS, секция S25;
   - `node scripts/package-skein.mjs` и `scripts/smoke-installed.mjs`;
   - чистый git status.

### Что включить в отчёт
- В goose найден `secrets.yaml`.
- Секреты MCP применяются только после перезапуска движка.
- Плагины требуют повторного одобрения.
- Неизвестные имена env-переменных считаются секретами.
- Скрыт пункт «Open in New Window».
- Смена data location исключена.
- Телеметрия goose выключается через env, когда Sharing = off.
- `i18n:check` сломан в upstream: нет `src/i18n/messages/en.json`.
- В конфиге lint выключено правило `no-undef`.
- Проверка в s17-models поправлена под селект протокола.

## EN

### Done
- Commits `052a431`: P1 1–7, pet addenda, item 8, L-P1, J-P1.
- Commit `3c304d5`: M-P1 and the taskRuntime part of the parity matrix:
  - slash display, Preview location (dock or modal; `inline` not offered), monitor visibility at start;
  - three keys moved to SCHEMA_ONLY because Skein has no such feature: prompt suggestions, home-screen game, skill evolution.

### Verified
| Check | Result |
|---|---|
| tsc, eslint 0/0 | green |
| targeted vitest | 8/8 |
| E2E `native-menus` | PASS |
| E2E `slash-menu` | PASS |
| E2E `m-p1-ui` | passed earlier; the last run failed on mock-stream timing |
| s16-2 | 8/8 after the fork-switch race in the test was fixed |

- `m-p1-ui`: the mock stream is now 30 s instead of about 9 s. The test has not been re-run since.

### Not verified
- The parity code is not built and has no E2E yet.

### Remainder
Same order as the RU list:
1. Build.
2. Re-run `S24_ONLY=native-menus,slash-menu,m-p1-ui`.
3. New E2E `parity-gaps`.
4. Hooks editor (9 events), agent CRUD, system notifications.
5. Blocks A–I.
6. P2 (K, L, J).
7. Full regression s16…s24 (re-check s16-3).
8. Full vitest.
9. End of shift: report, exclusions, dead buttons, package and smoke test, clean git status.
