# Skein

Личный настольный агент для Windows: интерфейс Skein поверх движка **goose** (Goose Desktop v1.62.0, `aaif-goose/goose`, Apache-2.0). Весь агентский цикл, сессии, подтверждения инструментов и MCP выполняет процесс `goose.exe` по протоколу ACP. Слой `ui/desktop/src/qoderBridge` переводит ACP в API `window.qoder` для React-интерфейса.

Автор: **Bbotirov** (`Botirov Baxtiyor`). Сборка для себя, не для публикации.

## Что умеет

- Задачи с историей, fork, переименование, параллельные задачи, поиск по файлам и сообщениям, палитра команд (Ctrl+K).
- Модели по своим ключам (BYOK), эффорт мышления, режимы разрешений, plan mode с одобрением плана, цель задачи с лимитом.
- MCP: web-search (DuckDuckGo без ключа), fetch, playwright, context7, code-index, docs-reader (PDF/DOCX), image-search, image-gen, ask_user; менеджер в Extensions → Connectors.
- Навыки (36 стартовых), плагины, хуки Goose с журналом и правилами блокировки.
- Чекпоинты и ревью диффа по файлам, автоматизации по расписанию, usage, память.
- Управление рабочим столом (computer-use через UIA) с плашкой и Esc-отменой, mint-рамка на мониторах.
- Встроенный терминал (PowerShell через ConPTY), трей и уведомления ОС.

## Установка

Файлы релиза лежат в `ui/desktop/out/release/` (собираются командой ниже):

- `Skein-<версия>-win32-x64-setup.exe` — установщик NSIS, ставится для текущего пользователя, без прав администратора;
- `Skein-<версия>-win32-x64-portable.zip` — та же сборка без установки: распаковать и запустить `Skein.exe`;
- `SHA256SUMS.txt` — контрольные суммы.

Проверка суммы перед запуском:

```powershell
Get-FileHash .\Skein-1.0.0-win32-x64-setup.exe -Algorithm SHA256
```

**SmartScreen.** Сборка не подписана, поэтому при первом запуске Windows покажет «Windows protected your PC». Нажать «More info» → «Run anyway». Это ожидаемо для личной сборки без сертификата.

Удаление: «Параметры → Приложения → Skein → Удалить». Данные остаются в `%APPDATA%\Skein` (удалить вручную, если не нужны).

## Где хранятся данные

- Установленный Skein держит конфиг goose, сессии, навыки, плагины и журнал хуков в `%APPDATA%\Skein\goose-root`. Каталоги обычного goose (`%APPDATA%\Block\goose`, `~/.config/goose`) и `~/.agents` он не трогает.
- Переменная окружения `GOOSE_PATH_ROOT` переопределяет этот путь.

## Ключи (BYOK)

- После установки список моделей пуст: встроенных моделей и пресетов провайдеров нет. Модель добавляется через **Add model** (в composer или Settings → Models): Base URL OpenAI-совместимого endpoint'а и API-ключ, затем Connect загружает список с `{Base URL}/models`. Если endpoint не отдаёт список, Model ID вводится вручную.
- Ключ хранится в `goose-root\qoder-ui\key-vault.json`, зашифрованный средствами Windows (DPAPI через Electron safeStorage). goose ключа не видит: в его конфиге модель указывает на локальный прокси Skein (`127.0.0.1`, случайный токен на каждый запуск), прокси сам подставляет заголовок `Authorization`. Удаление модели удаляет и её ключ.
- Ключи для картинок (`BRAVE_API_KEY`, `SERPAPI_API_KEY`, ключ image-gen) MCP-серверы получают из окружения `goose serve`. Ключ, добавленный в хранилище после запуска, начнёт работать после перезапуска Skein.
- Ключи не пишутся в логи, конфиги и журнал хуков; E2E-тесты проверяют это канарейкой.

## Безопасность

- Хуки, ask_user и прочие внутренние каналы слушают только `127.0.0.1` и требуют токен, который меняется при каждом запуске.
- Режимы разрешений в composer: Ask every time / Auto approve (спрашивает только при риске) / Full access; plan mode блокирует изменения до одобрения плана (два замка: на подтверждениях и в хуке `PreToolUse`).
- Список опасных shell-команд, которые всегда требуют подтверждения, — в Settings → Code security.
- Skein не регистрирует себя обработчиком ссылок `goose://` и не проверяет обновления (своего канала обновлений нет).

## Ограничения

- Только Windows x64 (computer-use сделан на Windows UI Automation).
- Без облачных функций Qoder: нет облачной синхронизации, аккаунта, телеметрии, облачных агентов.
- Голосовой ввод удалён.
- Хуки работают через `sh -c` (так их запускает goose): нужен Git for Windows (`sh` в PATH). Без него Extensions → Hooks показывает причину.
- MCP playwright и context7 запускаются через `npx`: без Node.js на машине они выключены по умолчанию. Остальные встроенные MCP-серверы Skein запускает сам (`Skein.exe` в режиме Node), Node.js для них не нужен.
- Скрыто до S18: Worktrees, AppShot, Side chats.
- Подробно — [docs/KNOWN-EXCLUSIONS.md](./docs/KNOWN-EXCLUSIONS.md).

## Сборка из исходников

Нужны Node.js ≥ 24, pnpm ≥ 10, `goose.exe` v1.62.0 в `ui/desktop/src/bin/`, 7-Zip в PATH.

```powershell
cd ui/desktop
pnpm install
pnpm run build
pnpm run start-gui
```

Релиз (установщик, portable, суммы):

```powershell
node scripts/package-skein.mjs
```

## Проверки

```powershell
cd ui/desktop
pnpm run typecheck
pnpm run test:run
pnpm run test:s16-e2e
pnpm run test:s16-2-e2e
pnpm run test:s16-3-e2e
pnpm run test:s16-31-e2e
pnpm run test:s16-3-2-e2e
pnpm run test:s16-3-3-e2e
pnpm run test:s16-4-e2e
pnpm run test:s17-e2e
pnpm run test:s18-e2e
```

Все E2E-наборы проверяют гигиену ярлыков (`scripts/lib/shortcut-hygiene.mjs`). Причина: dev-запуск Electron, показавший уведомление Windows, создаёт `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Electron.lnk` (AUMID `com.bbotirov.skein.dev`, цель `ui\node_modules\electron\dist\electron.exe`). Через этот ярлык Windows потом активирует Electron, и рядом со Skein открывается пустое окно (инцидент 2026-12-12). Набор снимает список ярлыков Start Menu и панели задач до прогона, после прогона удаляет созданный им `Electron.lnk` (и при падении тоже) и падает, если остался любой другой новый ярлык. В установленной сборке AUMID другой (`com.bbotirov.skein`), ярлык создаёт установщик и убирает деинсталлятор.

Состояние и отчёты: [STATUS.md](./STATUS.md), [docs/S17-REPORT.md](./docs/S17-REPORT.md), [docs/PERF.md](./docs/PERF.md).

## Лицензии

- goose и все взятые из него файлы — Apache License 2.0, см. [LICENSE](./LICENSE) и [NOTICE](./NOTICE); сторонние компоненты — [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
- Собственный код Skein — MIT, см. [LICENSE-MIT](./LICENSE-MIT).
- Установщик показывает NOTICE и обе лицензии на странице лицензии и кладёт их рядом с `Skein.exe`. Окно About показывает «Powered by Goose Desktop v1.62.0 (Apache-2.0)».
