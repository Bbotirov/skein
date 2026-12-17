# S27 — Installer Hardening: установка на другой Windows-ПК без проблем (PERSISTENT GOAL)

Дата старта: 2026-12-17. Репозиторий: `C:\Users\user\Desktop\Agent-Workspace\qoder-goose-shell`, ветка `main`, база `d202a73`.
Дедлайн: 2026-12-17 15:45 UTC+5. Без `git push` и без GitHub Release.
Документы и UI — RU + EN. Леджер DoD обновляется по ходу.
Автор: `Bbotirov`.

## Definition of Done

- [x] D1. Setup, portable zip и `SHA256SUMS.txt` собраны на финальном коде; хеши сверены; артефакты в `skein-runs\s27-verify`.
  - setup: `Skein-1.0.0-win32-x64-setup.exe` — 161 683 099 B, SHA256 `36add8886ffd472fc086b5623ca301b3da54dae064d322b8de66bd4c48cb1f93`.
  - portable: `Skein-1.0.0-win32-x64-portable.zip` — 237 729 152 B, SHA256 `8ff9238c5426b74a7dac912efdeb4fed0db47570ae066e88551f9d1d6447b33f`.
  - `README-INSTALL.txt` (RU/EN, SHA256 + SmartScreen) лежит рядом с setup/zip и внутри пакета/zip/установленного каталога.
  - `package-skein.mjs`: exit 0; проверки состава, нового ID/CRX3, метаданных `Skein.exe`/`setup.exe` (ProductName `Skein`, FileVersion `1.0.0`, Publisher `Bbotirov`, иконка), гигиены (2 127 файлов: 0 dev-путей, 0 `.pem/.key`, 0 приватных ключей, 6 тестовых файлов сторонних node_modules удалены).
- [x] D2. Чистая среда (одноразовый локальный стандартный пользователь Windows `sktst57df3f`, без прав администратора): установка, первый запуск, bundled-компоненты, расширение (dist/ID/crx/native host) — PASS.
  - Установка `/S /D=C:\Users\sktst57df3f\Загрузки\Skein Test\App` (пробелы + кириллица) из файла с MotW (ZoneId=3), без UAC; ярлыки Desktop + Start Menu (2), запись Apps & features `1.0.0 · Bbotirov`; скан установленного каталога: 2 318 файлов, 0 dev-путей/секретов.
  - Офлайн-первый запуск: `HTTP(S)_PROXY=http://127.0.0.1:9`, Chromium `host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost`, минимальный PATH только системных каталогов Windows (без node/git/pnpm/goose); UI открылся, провайдеров 0, Add model виден, `pageErrors=0`, `consoleErrors=0`; данные под `C:\Users\sktst57df3f\AppData\Roaming\Skein\goose-root`.
  - Bundled: MCP `browser`, `ui`, `record`, `wiki` зарегистрированы; стартовые скиллы `skein-browser`, `skein-browser-connector`, `skein-wiki`; панель встроенного браузера; терминал на ConPTY (`SKEIN_PTY_42`); plugin-template в пакете (runtime-проверка plugin-template/hooks — в `smoke-installed`).
  - Расширение: `dist`/ID `gogomfoklfffplkilfddhncghhlgmcln`/ `skein.crx` (98 745 B, CRX3) и `native-messaging-host/host.mjs` из каталога установки; native host установлен в HKCU Chrome+Edge, манифест `allowed_origins=[chrome-extension://gogomfoklfffplkilfddhncghhlgmcln/]`, wrapper указывает на установленный `Skein.exe`, subsequent remove чист; pairing code 6 цифр; loopback endpoint `/extension/update.xml`+`/extension/skein.crx` отдаёт установленный CRX. На стандартном пользователе запись HKCU `Software\Policies` заблокирована Windows ACL — приложение возвращает понятную ошибку с правами администратора, политики не пишутся (см. D4/отчёт); позитивный путь политики и установки расширения проверен в admin/elevated сессии `smoke-installed`.
- [x] D3. MotW/SmartScreen/Defender проверены и зафиксированы; инструкция «Подробнее → Выполнить всё равно» + SHA256 оформлена; подпись подключаема при появлении сертификата.
  - MotW: ZoneId=3 на setup/zip; при запуске MotW setup на этой машине показано предупреждение «Open File - Security Warning» (Unknown Publisher, недействительная цифровая подпись) — скриншот `docs/shots/S27-motw-warning.png`.
  - SmartScreen: на этой машине выключен в ОС (`HKLM\...\Explorer\SmartScreenEnabled = Off`), поэтому окно SmartScreen не появляется; сценарий «Windows protected your PC → More info → Run anyway» задокументирован в `README-INSTALL.txt` и отчёте; проверка на ПК с включённым SmartScreen остаётся ручной.
  - Defender: `MpCmdRun.exe -Scan -ScanType 3 -File <setup>` запущен; на машине Defender отключён (`WinDefend Stopped`, `AntivirusEnabled=false`, `0x80004005 Product/Feature disabled`), поэтому 0 угроз получить нельзя — зафиксировано как ограничение среды; `WinDefend` возвращён в Stopped.
  - Подпись: по умолчанию unsigned-сборка не сломана; поддержан локальный PFX (`CSC_LINK`/`WIN_CSC_LINK` + `CSC_KEY_PASSWORD` — electron-builder подписывает setup+uninstaller), Azure-хук `ui/desktop/scripts/sign-windows-installer.js` подключается при наличии `AZURE_SIGNING_*`; проверено сборкой без сертификата (skip signing) и сборкой с временным self-signed PFX: uninstaller+setup подписаны, `Get-AuthenticodeSignature` показал `CN=Skein S27 SelfSigned Test` (Status UnknownError самоподписи), PFX/сертификат удалены (`certsLeft=0`), release не изменён.
- [x] D4. Тихая установка/удаление, обновление поверх (данные сохранены), деинсталляция без следов, portable из двух папок, пути с пробелами/кириллицей — PASS.
  - Тихая установка `/S` (+ `/D=...`) и тихое удаление `Uninstall Skein.exe /S` — exit 0.
  - Upgrade поверх существующей установки (тот же setup дважды): маркер в `%APPDATA%\Skein` и `ui-settings.json` (6 164 B) сохранены; ярлыки 2, запись Apps & features 1 (без дубликатов).
  - Деинсталляция: каталог установки, 2 ярлыка, запись Apps & features, `HKCU\Software\com.bbotirov.skein`, uninstall-ключ, `goose`-протокол, native host/policy ключи и автозапуск удалены; данные `%APPDATA%\Skein` и настройки остаются (задокументировано); процессов нет.
  - Portable: распакован в две папки (`portable-one` и `Portable Два Тест` — пробелы+кириллица), оба запущены, работают с общим `%APPDATA%\Skein` (осознанно, данные/маркер видны), записей установки/ярлыков не создают.
- [x] D5. В пакете нет dev-путей, `.pem`/ключей, тестовых файлов; утечек ключа 0; пользовательские каталоги не тронуты.
  - `package-skein.mjs`: 0 `C:\Users\user`/ `skein-runs`/ `qoder-goose-shell`/ `.pem`/private-key в пакете; starter-skill `windows-toolchain` очищен от абсолютного пути; ACP `clientInfo.name` сменён с `qoder-goose-shell` на `skein`; тестовые файлы node_modules вычищаются.
  - Установленный каталог/данные пользователя: `sk-`/`oc_sk_`/PEM/private-key паттерны и точный ключ — 0; логи без dev-путей; 2 лог-файла проверены.
  - Пользовательские каталоги (`~/.qoder`, личный Chrome-профиль, `%APPDATA%\Block\goose`, `~/.config/goose`, реальный `%APPDATA%\Skein`) не изменялись: smoke использует изолированный временный `--user-data-dir`, clean-install — отдельного временного пользователя; все временные пользователи/профили/каталоги удалены и проверены.
- [x] D6. `package-skein` + `smoke-installed` PASS (перф-бюджет объяснён/стабилизирован); регресс s21/s22-all/s16-4 зелёный; отчёт/PROGRESS/STATUS/скриншоты на месте; GOAL-DONE записан.
  - `smoke-installed.mjs` (финальный прогон): exit 0; coldStart max 1035 ms (<3500), idleMainRendererMB max 368 (<400), idleCpuPercent max 3.9% (<5); warmup после установки 2054 ms и post-config warmup 1031 ms; 20 s settle + 60 s CPU-окно; «живая» NVIDIA-задача 5425 ms; ConPTY; plugin+hooks; 12 bundled MCP из install dir; browser companion native host + extension policy + loopback CRX endpoint; upgrade (settingsPreserved=true); uninstall; portable; утечки ключа 0, secret patterns 0.
  - `smoke-clean-install.mjs`: PASS (exit 0), тестовый пользователь `sktst57df3f` удалён, профиль/staging/install удалены.
  - `pnpm run typecheck` 0; `eslint "src/**/*.{ts,tsx}" --max-warnings 0` 0; `pnpm exec vitest run --maxWorkers=4` — 149 passed | 2 skipped файлов, 989 passed | 19 skipped тестов; `pnpm run build` 0; регресс `test:s21-e2e`, `test:s22-all-e2e`, `test:s16-4-e2e` — PASS (см. S27-REPORT.md).
  - Скриншоты S27: `S27-clean-first-run.png`, `S27-clean-settings.png`, `S27-clean-portable.png`, `S27-install-wizard.png`, `S27-motw-warning.png`, `S27-uninstall-wizard.png`.

## Матрица проверок (сводка)

| Область | Среда | Результат | Ограничения |
|---|---|---|---|
| Сборка `package-skein` | основная машина, Windows 11 x64, admin | PASS: setup/portable/README/SHA256; состав, ID, CRX3, метаданные, гигиена | без сертификата → unsigned |
| Чистая среда | временный локальный пользователь без admin | PASS: установка в пробелы+кириллицу, офлайн-первый запуск, минимальный PATH | — |
| MotW / SmartScreen / Defender | MotW setup/zip | MotW-предупреждение снято (скриншот); SmartScreen/Defender в ОС выключены | нужна ручная проверка на ПК с включёнными SmartScreen/Defender |
| Расширение | установленный каталог | dist/ID/crx/native host/pairing/endpoint PASS; HKCU policy на standard user → понятная ошибка admin-rights; в elevated admin → policy PASS и очищена | Chrome Web Store unlisted / managed Chrome — ручные шаги |
| Жизненный цикл | тот же временный пользователь | silent install/uninstall, upgrade (данные/настройки сохранены), portable 2 папки, пути с пробелами/кириллицей — PASS | — |
| Smoke установленной сборки | изолированный temp userData | PASS: функциональные проверки + перф-бюджеты (3.9% CPU, 368 MB, 1035 ms) | — |
| Безопасность/гигиена | пакет, install dir, userData, логи | 0 dev-путей, 0 `.pem`/private-key, 0 утечек ключа; пользовательские каталоги не тронуты | — |
| Регресс | s21 / s22-all / s16-4 | PASS (логи `s27-tools/final-*.log`) | s16-4 требует Git `usr/bin` в PATH (как и раньше) |

## Ход работ

- F0: база `d202a73`, дерево чистое; создан леджер.
- Найдено и исправлено: метаданные `Skein.exe` (GitHub, Inc. → Bbotirov); dev-пути в starter-skill и имя `qoder-goose-shell` в app.asar; в пакет попадали test-файлы сторонних node_modules; отсутствие `README-INSTALL`; стандартный пользователь не может писать HKCU Policies (теперь понятная ошибка + очистка пустых policy-ключей); перф-шум первого запуска и первого запуска после смены конфигурации (warmup + окна 20/60); smoke трогал `%APPDATA%\Skein` (теперь изолированный temp userData); upgrade-проверка в smoke смотрела не тот файл настроек.
- Новый `scripts/smoke-clean-install.mjs`: временный пользователь, MotW, Defender-попытка, кастомный путь, офлайн/minimal PATH, bundled, расширение, upgrade, uninstall, portable ×2, гигиена, обязательная уборка с проверкой.
- Финальные артефакты: `skein-runs\s27-verify\` (setup, portable, `SHA256SUMS.txt`, `README-INSTALL.txt`, `smoke-installed.json`, `smoke-clean-install.json`, логи); хеши сверены — MATCH.
- Коммиты: `fix(s27)` installer hardening / smoke scripts / docs (см. `git log`), без push.
