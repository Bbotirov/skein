# S18 — handoff после S17

Дата: 2026-12-11
Автор: Bbotirov
Вход: [S17-REPORT.md](./S17-REPORT.md), [PERF.md](./PERF.md), [KNOWN-EXCLUSIONS.md](./KNOWN-EXCLUSIONS.md) п. 18.

## Состояние на выходе S17

- Ветка `main`, блоки S17 закоммичены по одному коммиту на блок, push не делался.
- Релиз 1.0.0 собран: `ui/desktop/out/release/` (NSIS-установщик, portable zip, `SHA256SUMS.txt`). Каталог не в git, при пересборке суммы меняются.
- Smoke установленной сборки на рабочей машине пройден, бюджеты PERF.md выполнены (раздел D отчёта).
- Модели: в сборке ни одной. Add model принимает Base URL и API key, ключ хранится в vault (DPAPI), а goose ходит к модели через loopback-прокси.

## Не сделано в S17

1. **Чистая Windows (Hyper-V).** На машине нет VM и образа Windows, Windows Sandbox выключена, а её включение требует перезагрузки. Пользователь решил оставить пункт невыполненным. Что сделать: поднять VM или Sandbox, скопировать туда `Skein-1.0.0-win32-x64-setup.exe` и `scripts/smoke-installed.mjs` (вместе с `scripts/lib/add-model.mjs`; нужны Node и Playwright, или отдельный portable-прогон), прогнать smoke, сверить старт, память и CPU с бюджетами.
2. **Push в `Bbotirov/skein`** — только по явному подтверждению пользователя.

## Найдено, но не исправлено

| Что | Где видно | Предложение |
|---|---|---|
| Node-помощники — 7 процессов `Skein.exe` в режиме Node (встроенные MCP и хуки), 442–671 МБ в простое после первой задачи | PERF.md, установленная сборка | Запускать встроенные MCP лениво, при первом вызове инструмента; проверить, что процессы не дублируются |
| Окна, запущенные из исходников (dev и E2E), показывают в панели задач атом: Electron держит в «Пуске» свой `Electron.lnk` на `electron.exe` с dev-ID `com.bbotirov.skein.dev`, и Windows берёт значок оттуда | панель задач во время тестов | Косметика, установленная сборка не затронута. Можно задать `Electron.lnk` иконку Skein или в dev не выставлять AppUserModelId (проверить, что уведомления в E2E не ломаются) |
| В `resources/bin` упакованной сборки лежит `node-launchers.test.ts` | содержимое `out/Skein-win32-x64/resources/bin` | Фильтр в `forge.config.ts` (extraResource), затем пересобрать и заново снять SHA256 |
| Загрузочный сплэш однажды не снялся за 30 с (1 раз на чистом root, не воспроизводится) | S17-REPORT, раздел H | Стоит страховка на 8 с в `App.tsx`. Если повторится, смотреть `boot-hang.log` из `e2e-s17-models` |
| Unit `desktopFileAccess` «does not truncate a replacement file…» один раз упал в полном прогоне, в изоляции и при повторе зелёный | vitest | Гонка в тесте апстрима, Skein-кода не касается; стабилизировать или пометить |
| В реестре остался `HKCU\Software\Classes\goose`, указывает на dev-`electron.exe` из `qoder-goose-shell\ui\node_modules` | `reg query` | Оставлено как есть: ключ мог создать старый dev-запуск, а сам Skein `goose://` больше не регистрирует. Удалять по решению пользователя: если установлен настоящий Goose Desktop, ссылка принадлежит ему |
| Сборка без подписи кода, при первом запуске SmartScreen | README | Для личного использования достаточно. Подпись — если сборка пойдёт другим |

## Скрыто до S18 (KNOWN-EXCLUSIONS п. 18)

- `Settings → Worktrees` (нет менеджера worktree).
- AppShot (API был заглушкой).
- Side chats / Start Side task.

## Дальше (вне текущего скоупа)

- Версия для macOS (`S17-QA-RELEASE.md` §6). Computer-use сейчас на Windows-хелпере (WinForms), на macOS нужен computercontroller goose или свой хелпер. Подпись и нотаризация — по желанию, но предупредить о Gatekeeper.

## Как проверять

- Unit и typecheck: `cd ui/desktop && npx vitest run && npx tsc --noEmit -p .`
- E2E (из корня, после `node scripts/build-all.mjs` в `ui/desktop`; во время E2E не пересобирать): `node scripts/e2e-<набор>.mjs`, где набор — `s16`, `s16-2`, `s16-3`, `s16-3-1`, `s16-3-2`, `s16-3-3`, `s16-4`, `s17`, `s17-models`, `s17-audit`. `GOOSE_BINARY` — абсолютный путь к `ui/desktop/src/bin/goose.exe`. Для `s16` нужен `NVIDIA_API_KEY` в env.
- Релиз: `node scripts/package-skein.mjs`, затем `node scripts/smoke-installed.mjs` (нужен `NVIDIA_API_KEY`), затем `node scripts/s17-release-shots.mjs`.
