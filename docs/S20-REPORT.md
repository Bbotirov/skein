# S20 — отчёт (SKVOZA-parity и правая панель Preview)

Дата: 2026-12-12
Автор: Bbotirov
База: `e61a6a0`. Push и GitHub Release не делались.
Вход: [S20-HANDOFF.md](./S20-HANDOFF.md). Дальше: [S21-HANDOFF.md](./S21-HANDOFF.md).

## Блоки и коммиты

| Блок | Что сделано | Коммит |
|---|---|---|
| G | HUD-баннер, рамка и глобальный Esc только для инструментов, которые управляют ПК; чтение окон и офисные файлы их не показывают | `cd30e30` |
| I | Context window добавленных моделей (Auto, 128k…1M, Custom 8k–2M) → `context_limit` в custom provider JSON, поповер и порог 80 % | `fb2622a` |
| A/B/C | Действия с файлами (Open с подтверждением для исполняемых, Show in folder, Copy path/relative); вложения по пути (> 20 МиБ, бинарные, Alt); панель Preview (`skein-preview://`, grant, Range, CSP, до 5 вкладок, Esc) | `2dd633d` |
| D/E | Бейджи модели субагента (≠, ↻, inherited, Model not specified), миниатюры картинок шага | `c52a0d4` |
| H | Постоянный UIA-worker, коалесинг дельт в main и renderer, Shiki только для закрытых блоков | `b2988a2` |
| F | `scripts/e2e-s20.mjs`, колонка Preview вне чата, восстановление чипов «by path» после перезапуска, исправление пути миниатюры | `6594f0c` |
| J | `FileCard`, полное меню файла с подменю «Open with», toolbar и overflow в Preview | `4d62c5a` |
| Регресс | s16-3-1 и s16-3-2 обновлены под S20-D/G, документы | последний коммит |

## Сверка с референсом Qoder (блок J)

1. Карточка файла получила плитку типа 38 px с цветом типа (только из токенов), строку «MD · 74 B», радиус 12 px, мягкую тень, hover с кнопками Preview/Copy path и всегда видимую «…».
2. Меню разбито на три группы, как в референсе: просмотр/сохранение/чат/Open with ▸ — Проводник/пути — Поделиться. Подменю «Open with» открывается наведением и стрелкой →.
3. В шапке Preview теперь та же плитка, тип, размер и путь, справа действия и «…». Ниже отдельная панель инструментов под тип файла.

Скриншоты: `docs/shots/S20-10-file-card-menu.png`, `S20-11-preview-toolbar.png` (и S20-01…09).

## Проверки

| Проверка | Результат |
|---|---|
| `tsc --noEmit` | чисто |
| vitest | 78 файлов passed / 2 skipped; 551 тест passed / 19 skipped |
| `pnpm run build` | exit 0 |
| E2E s20 | **11/11 + Phase B + гигиена**: file-actions, attachments-path, preview-image, preview-video, preview-pdf-md-code, preview-tabs-esc, subagent-badges, context-window, file-card-menu, preview-toolbar, perf-stream |
| perf-uia | все бюджеты: list_windows 16 мс, read_text 5, type_text 217, press_keys 93, launch_app 539, холодный 1165 (PERF.md) |
| perf-stream | p95 кадра 7,1 мс; IPC 2001 → 21 |
| Регресс, прогон 1 | s16 5/5, s16-2 8/8, s16-3-3 5/5 + B, s16-4 10/10 + B, s17 3/3 + 5 циклов, s17-models 10/10, s18 12/12 + B — зелёные. Упали s16-3, s16-3-1, s16-3-2 |
| s16-3-1 | тест не знал бейджа S20-D `(inherited)`; тест обновлён → **PASS** |
| s16-3-2 | рамку вызывал `wait_for_window`, а по S20-G это наблюдение; тест переведён на `launch_app`. Повтор упал раньше, на шаге hooks (`S16_32_CMD_DONE`), который в прогоне 1 прошёл. Сценарий diffuse-frame после правки не проверен |
| s16-3 | Прогон 1: таймаут вкладки Run history после планового запуска автоматизации. Повтор: таймаут ответа code search. Падения в разных местах, оба шага S20 не затрагивал; дефект не локализован |

## Приёмка после остановки исполнителя (2026-12-13)

Исполнитель остановился на 5-часовом лимите; приёмка выполнена в сессии Qoder по поручению Bbotirov.

- **Причина красного s16-3**: сценарий G ждал тост «Skipped oversize», а S20-B вкладывает файлы > 20 МиБ и бинарные с OS-путём «по пути». Тест обновлён: проверяется 4-й чип с бейджем «by path» и отсутствие тоста; остальное поведение сценария (image block, resource links, docs-reader) не менялось.
- **Повторные прогоны**: s16-3 — 8/8 + Phase B + гигиена; s16-3-1 — 2/2 + Phase B + гигиена; s16-3-2 — 8/8 + Phase B + гигиена. 0 `console.error`/`pageerror`, 0 остаточных процессов, ярлыки удалены.
- **Код**: `tsc --noEmit` чисто; vitest 78 файлов / 551 тест passed (19 skipped); `pnpm run build` exit 0; `node scripts/package-skein.mjs` exit 0, проверка содержимого пакета прошла (в `resources/bin` нет тестов; на месте `goose.exe`, `ppt` MCP с `pptxgenjs`, `starter-skills`, `plugin-template`, `node-pty` 3 `.node`).
- **Артефакты** (`ui/desktop/out/release`): setup 170 440 540 B `86b5f98f10b73931ee88c7edfa833b1a2748848c69e9a9a30023b79aad3dc8b0`; portable 245 825 995 B `f602769cd92319a8b88d0bf4e5953630ef250d20f5b9da406ab78be3b977224a`; SHA256SUMS.txt.
- **`smoke-installed.mjs`**: функционально всё PASS — тихая установка, живая задача NVIDIA (8,4–8,6 с), ConPTY, UI плагина и hooks Test, MCP-процессы только из каталога установки, удаление модели (vault 0), деинсталляция, гигиена ярлыков. RAM/CPU в бюджете. Красный только cold start первого запуска после установки: 3550 и 3663 мс при бюджете 3500. Контрольная сборка до S20 в тех же условиях дала 4912 мс (тёплые 1838/1935), у S20 тёплые 1011–1384 мс; трасса goose-serve: первый healthcheck 2122 мс против 253–379 мс у последующих. Это среда (первый запуск свежеустановленных бинарников), не регрессия S20.
- **Release**: GitHub Release v1.0.0 пока содержит сборку до S20; установщик S20 не публиковался.

## Остатки

KNOWN-EXCLUSIONS п. 31–35 (Preview, меню файла, вложения по пути, бейджи, UIA/стриминг). DEAD-BUTTONS-AUDIT — раздел S20.
