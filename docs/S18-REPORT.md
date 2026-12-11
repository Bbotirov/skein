# S18 — Qoder-extras перед релизом

Дата: 2026-12-12
Автор: Bbotirov
Репозиторий: `qoder-goose-shell`, ветка `main`, без push. Вход: [S18-HANDOFF.md](./S18-HANDOFF.md), `Qoder-vibe/prompts/S18-QODER-EXTRAS.txt`. Дальше: [S19-HANDOFF.md](./S19-HANDOFF.md).

## 1. Блоки

| Блок | Коммит | Что сделано |
|---|---|---|
| A. Share | `1c435c7` | Кнопка Share в шапке задачи. Диалог «Share chat history»: JSON / Markdown / HTML / PDF, Include images, Open folder after saving, Preview, Save locally. Имя `skein-<task>-<date>.<ext>`. Секреты вычищаются по значениям из vault/env и по шаблонам ключей. PDF печатается скрытым окном, без сети |
| B. Recap | `ab5ebf9` | Карточка Recap первой в правой панели: «Updated at …» и 1–2 строки резюме. При ширине окна < 1400 px — иконка. Переключатель видимости |
| C. Archived | `f27db58` | Settings → Archived: поиск, Unarchive, Delete all. Удаляются только архивные задачи, с подтверждением; вместе с задачей чистятся meta, recap, goals и checkpoints |
| D. Ветка от сообщения | `bc9a73d` | Правый клик по сообщению → «Create a new branch task from here» и кнопка под ответом. Новая задача получает историю до выбранного сообщения (импорт в goose), ссылку на родителя и значок ветки в сайдбаре. Исходная задача не меняется |
| E. Доступ к файлам | `0eb6261`, `a021cc1` | Чип «Files: Workspace / All» в шапке задачи. Проверка в PreToolUse: «Workspace only» не даёт читать вне папки задачи, «All files» открывает чтение; запись вне папки запрещена в обоих режимах. Предупреждение о риске показывается один раз. Режим хранится в meta задачи |
| F. Sources | `d9832ef` | Под ответом с веб-инструментами — блок Sources: чипы по доменам, без дублей, только http/https, «+N more». Клик открывает источник во внешнем браузере |
| G. Actions | `51cf96f` | Молния в шапке, тултип «Configure one-click Actions for this workspace.». Add / Edit / Delete, 12 иконок, проверка полей. Запуск во встроенном терминале в папке задачи. Хранение — `<dataDir>/actions.json` по workspace |
| H. Цвета субагентов | `3810b3e` | 10 мягких пастельных градиентов (светлота 74–80 %), стабильный цвет по имени. Градиент на акценте карточки, точке и строках Task feed |
| I. Агенты на New Task | `f24a9f5` | Селектор вместо «What can Skein help you build?»: Skein, 7 примеров агентов, профили проекта, 2 команды (через summon, ≤ 5 субагентов). Чип в композере и шапке задачи. Extensions → Agents с кнопками Use |
| J. Add file / Add folder | `d6c3f8c` | Пункты в «+». Папка прикрепляется read-only: манифест до 500 файлов без `.git` и `node_modules`, чип «N files · read-only», запись в неё отклоняется |
| K. PPT | `a51961b`, `a021cc1` | Пункт PPT в «+» открывает новую задачу с запросом `skein-ppt`, без отправки. Локальный MCP `ppt` на pptxgenjs (MIT): титул + слайды + заметки, файл `<имя>-ГГГГ-ММ-ДД.pptx` в папке задачи. Карточка с Open / Show in folder |
| E2E | `36b6e82`, `a021cc1` | `scripts/e2e-s18.mjs`, `pnpm run test:s18-e2e` |

Отличие от текста задания в K: там сказано, что повторный запуск «перезаписывает по имени с датой». Существующий файл Skein не перезаписывает: повтор в тот же день сохраняется как `… (2).pptx`. Так чужой или отредактированный файл не потеряется. Если нужна именно перезапись — это одна строка в `targetPath` (`ppt-core.mjs`).

## 2. Что нашёл регресс и что исправлено

| Где | Причина | Исправление |
|---|---|---|
| S16-3, сцена G: docs-reader не прочитал перетащенный PDF | PDF лежит вне папки задачи, режим «Workspace only» блокировал чтение | Прикреплённые файлы вне папки задачи становятся read-only корнями: читать можно, писать нельзя (`a021cc1`) |
| S16-3.3, plugin-host: созданный плагин не включился | Задача Create plugin пишет `<dataDir>/settings.json`, а это вне её папки | Для задачи с папкой `<dataDir>/plugins` разрешена запись ровно в этот файл (`a021cc1`, unit-тест) |
| S18 home-agents: чип агента в шапке появлялся только после перезагрузки | Ответ `sessions:create` не содержал полей S18 (`agentLabel` и др.) | В ответ добавлены `s18MetaFields` (`36b6e82`) |
| S18 archive, Phase B: «удалённая» задача вернулась | Не ошибка продукта: goose выдаёт ID по порядку (`YYYYMMDD_n`), номер удалённой задачи получила новая | Проверка в тесте по заголовку. Отмечено в KNOWN-EXCLUSIONS п. 24 |

## 3. Проверки

| Проверка | Результат |
|---|---|
| `pnpm run typecheck` | 0 ошибок |
| `npx vitest run` | 67 файлов passed, 2 skipped; 432 passed / 19 skipped (451) |
| `pnpm run build` | exit 0 |
| `test:s18-e2e` | **11/11 + Phase B + гигиена PASS**, 0 console/page errors, чистый выход |
| `test:s16-e2e` | 5/5 + гигиена PASS (живой NVIDIA NIM) |
| `test:s16-2-e2e` | 8/8 + гигиена PASS |
| `test:s16-3-3-e2e` | 5/5 + Phase B + гигиена PASS (после исправления plugin-host) |
| `test:s16-4-e2e` | 10/10 + Phase B + гигиена PASS |
| `test:s16-3-e2e` | сцены A–G PASS (G — после исправления PDF); сцена H — см. ниже |
| `test:s16-31-e2e` | сцена subagents PASS; проверка рамки — см. ниже |
| `test:s16-3-2-e2e` | 7 сцен PASS; diffuse-frame — см. ниже |

Сцены, которые снимают экран (`CopyFromScreen`), шлют клавиши (`SendKeys`) или читают окно Блокнота через UIA, упали с «Отказано в доступе»: ночью экран был заблокирован (процесс `LogonUI`). Это S16-3 H, рамка в S16-3.1 и diffuse-frame в S16-3.2. Код этих сцен в S18 не менялся, в S17 они проходили. Повторный прогон — после разблокировки экрана (раздел 6).

Гигиена S18 проверяет после каждого прогона: нет `goose.exe` и процессов из каталога прогона, JSON и YAML без BOM, канарейка секрета не попала в файлы, `%APPDATA%\Block\goose`, `~/.config/goose`, `~/.agents` и `qoder-vibe-app` не изменились. Отдельно после прогонов проверено: процессов Notepad, goose и electron не осталось.

## 4. Скриншоты (`docs/shots/`)

| Файл | Что |
|---|---|
| `S18-01-share.png` | Диалог Share с превью |
| `S18-02-recap.png`, `S18-02b-recap-collapsed.png` | Recap сверху справа; иконка на узком окне |
| `S18-03-archived.png` | Settings → Archived с поиском |
| `S18-04-branch-menu.png`, `S18-04-branch.png` | Контекстное меню сообщения; ветка в сайдбаре |
| `S18-05-file-access-risk.png`, `S18-05-file-access.png` | Предупреждение «All files»; чип в шапке |
| `S18-06-sources-inline.png` | Sources под ответом |
| `S18-07-actions.png`, `S18-07b-actions-terminal.png` | Диалог Actions; запуск в терминале |
| `S18-08-subagent-soft-colors.png` | Карточки и Task feed с пастельными градиентами |
| `S18-09-home-agents.png`, `S18-09b-extensions-agents.png` | Селектор на New Task; Extensions → Agents |
| `S18-10-attachments-plus-menu.png`, `S18-10-attachments-plus.png` | Меню «+»; чипы файла и папки |
| `S18-11-ppt.png` | Карточка .pptx с Open / Show in folder |

## 5. Релиз 1.0.0 (пересобран после всех правок UI)

`node scripts/package-skein.mjs` → `ui/desktop/out/release/` (установщик S17 заменён):

| Файл | Размер | SHA256 |
|---|---|---|
| `Skein-1.0.0-win32-x64-setup.exe` | 170 456 204 байт | `20869485120491c8bb34d44b4f6701e815c2f8f3eb933e20b4f70972f23a57be` |
| `Skein-1.0.0-win32-x64-portable.zip` | 245 795 492 байт | `a2cd88b57ec22bf7f627f808567743fd0ce1fa3ab611efce086dfd5460aa8818` |

- `sha256sum -c SHA256SUMS.txt` — оба OK.
- `resources/app.asar.unpacked/node_modules/node-pty` на месте (`conpty.node`, `pty.node`).
- `resources/mcp-servers/ppt` с `node_modules` (pptxgenjs, jszip и зависимости), `resources/starter-skills/office/ppt/SKILL.md` на месте.
- `node scripts/smoke-installed.mjs`: установка (NSIS /S) 25 с → запуск → живая задача через Add model (NVIDIA NIM, ответ за 4,7 с) → терминал на ConPTY → плагин и хуки → удаление модели (в vault 0 записей) → деинсталляция. Встроенных MCP — 14, все из каталога установки.
- Бюджеты PERF по трём запускам: холодный старт ≤ 2624 мс (бюджет 3500), main + renderer в простое ≤ 273 МБ (бюджет 400), CPU в простое 0 % (бюджет 5).
- `scripts/s17-release-shots.mjs` не запускался: он переснимает кадры S17, а для S18 сняты свои кадры (раздел 4).

## 6. Не сделано / открыто

- Повторить S16-3 (H), S16-3.1 и S16-3.2 при разблокированном экране: `cd ui/desktop && pnpm run test:s16-3-e2e && pnpm run test:s16-31-e2e && pnpm run test:s16-3-2-e2e`.
- Ограничения S18 — KNOWN-EXCLUSIONS п. 22–28, следующие шаги — [S19-HANDOFF.md](./S19-HANDOFF.md).
- GitHub Release в `Bbotirov/skein` — после приёмки, делает супервизор.
