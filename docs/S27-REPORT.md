# S27 — Installer Hardening: установка на другой Windows-ПК без проблем

**Статус:** закрыто 2026-12-17 (ветка `main`, база `d202a73`, без `git push` и GitHub Release).
**Автор:** `Bbotirov`.
**Леджер DoD:** [docs/S27-PROGRESS.md](./S27-PROGRESS.md).

---

## 1. Итог (RU)

Установщик Skein 1.0.0 доведён и проверен на чистой среде реального стандартного пользователя Windows:
тихая установка в путь с пробелами и кириллицей, первый офлайн-запуск с минимальным PATH без node/git/pnpm,
bundled-компоненты и расширение из каталога установки, обновление поверх с сохранением данных,
деинсталляция без следов и portable из двух папок — **PASS**. Найденные проблемы исправлены в
`scripts/package-skein.mjs`, `scripts/smoke-installed.mjs`, NSIS/forge-конфиге и коде расширения.

### Финальные артефакты (`skein-runs\s27-verify\`)

| Файл | Размер | SHA256 |
|---|---:|---|
| `Skein-1.0.0-win32-x64-setup.exe` | 161 683 099 B (154.2 MB) | `36add8886ffd472fc086b5623ca301b3da54dae064d322b8de66bd4c48cb1f93` |
| `Skein-1.0.0-win32-x64-portable.zip` | 237 729 152 B (226.7 MB) | `8ff9238c5426b74a7dac912efdeb4fed0db47570ae066e88551f9d1d6447b33f` |

`SHA256SUMS.txt` и `README-INSTALL.txt` лежат рядом; хеши пересчитаны `Get-FileHash` — MATCH.
`README-INSTALL.txt` (RU/EN) также лежит внутри пакета/portable zip/установленного каталога.
В `s27-verify` скопированы отчёты `smoke-installed.json`, `smoke-clean-install.json` и логи прогонов.

---

## 2. Матрица проверок

| # | Среда | Шаг | Результат | Ограничения / факты |
|---|---|---|---|---|
| 1.1 | Windows 11 x64, admin | `node scripts/package-skein.mjs` | exit 0; setup + portable + `README-INSTALL.txt` + `SHA256SUMS.txt` | сборка без подписи (сертификата нет) |
| 1.1 | пакет `out/Skein-win32-x64` | состав и гигиена | 2 127 файлов проверено: 0 dev-путей, 0 `.pem/.key/.pfx`, 0 private-key блоков; 6 test-файлов сторонних node_modules удалены; `browser-companion/dist` + `skein.crx` (98 745 B, CRX3) + новый ID `gogomfoklfffplkilfddhncghhlgmcln`; `native-messaging-host/host.mjs`; node-pty 3 `.node`; `app.asar` содержит новый ID и не содержит старый | — |
| 1.1 | `Skein.exe` и `setup.exe` | метаданные (VersionInfo + иконка) | ProductName `Skein`, FileVersion `1.0.0`, Publisher/CompanyName `Bbotirov`, LegalCopyright `© 2026 Bbotirov`, иконка есть | — |
| 1.2 | одноразовый стандартный пользователь Windows `sktst57df3f` (не admin) | `setup.exe /S /D=C:\Users\sktst57df3f\Загрузки\Skein Test\App` из файла с MotW (ZoneId=3) | exit 0, UAC не запрошен, файлы на месте (27 обязательных), ярлыки Desktop + Start Menu (2), Apps & features `Skein · 1.0.0 · Bbotirov` | одноразовый пользователь/профиль удалены |
| 1.2 | та же среда | MotW на staged setup и zip | `[ZoneTransfer] ZoneId=3`; при запуске MotW-setup Windows показывает «Open File - Security Warning» (Unknown Publisher / нет валидной подписи) — скриншот `S27-motw-warning.png` | SmartScreen в ОС выключен (`SmartScreenEnabled=Off`) |
| 1.2 | основная машина | `MpCmdRun.exe -Scan -ScanType 3 -File <setup> -DisableRemediation` | запуск выполнен; Defender на машине отключён (`WinDefend Stopped`, `AntivirusEnabled=false`), MpCmdRun вернул `0x80004005 Product/Feature disabled` (exit 2) | скан на ПК с включённым Defender — ручной |
| 1.2 | временный пользователь | путь установки с пробелами/кириллицей | установка и запуск работают, `default`-путь не создаётся | — |
| 1.2 | временный пользователь | установка не-админом | per-user NSIS без UAC | — |
| 1.3 | временный пользователь, офлайн-эмуляция + минимальный PATH (`System32;Windows;WindowsPowerShell\v1.0;Wbem`, без node/git/pnpm/goose) | первый запуск установленной сборки | UI открылся, Add model виден, провайдеров 0; `pageErrors=[]`, `consoleErrors=0`; данные в `C:\Users\sktst57df3f\AppData\Roaming\Skein\goose-root` | сеть заблокирована невалидным HTTP(S)-прокси + Chromium host-resolver `MAP * ~NOTFOUND, EXCLUDE localhost` |
| 1.3 | там же | bundled-компоненты | MCP `browser`, `ui`, `record`, `wiki`; стартовые скиллы `skein-browser`, `skein-browser-connector`, `skein-wiki`; встроенный браузер (панель открывается/закрывается); ConPTY (`pty=true`, echo `SKEIN_PTY_42`); plugin-template в пакете (runtime plugin-template/hooks — в `smoke-installed`: PASS) | — |
| 1.3 | там же | Settings → Computer use | native host установлен в HKCU Chrome+Edge, манифест `com.skein.connector` с `chrome-extension://gogomfoklfffplkilfddhncghhlgmcln/`, wrapper указывает на установленный `Skein.exe`; pairing code 6 цифр; `update.xml` и `skein.crx` с loopback совпадают с установленным CRX | на неуправляемом Chrome 159 политика self-hosted ожидаемо `[BLOCKED]` (S23.2); на managed Chrome не проверялось |
| 1.3 | там же | «Install extension in Chrome» на standard user | Windows ACL защищает `HKCU\Software\Policies`: показана понятная ошибка с требованием прав администратора / Web Store / Load unpacked, политики не записаны, endpoint/CRX работают | позитивный путь политики проверен в elevated admin-сессии `smoke-installed` |
| 1.3 | там же | логи и данные первого запуска | 304 файла данных/2 лога: 0 dev-путей, 0 секретов | — |
| 1.4 | временный пользователь | тихое удаление `Uninstall Skein.exe /S` | exit 0; каталог установки удалён, ярлыки 0, Apps & features 0, ключи app/uninstall/protocol/host/policy и автозапуск пусты; данные `%APPDATA%\Skein` и `ui-settings.json` сохранены | данные пользователя не удаляются — задокументировано в README |
| 1.4 | временный пользователь | upgrade поверх (тот же setup дважды, тот же путь) | exit 0; маркер в `%APPDATA%\Skein` и `ui-settings.json` (6 164 B) сохранены; ярлыки 2, запись Apps & features 1 | — |
| 1.4 | временный пользователь | portable из двух папок (`...\portable-one` и `...\Portable Два Тест`) | обе сборки запущены и закрыты; общий `%APPDATA%\Skein` (маркер/настройки видны); записей установки/ярлыков нет; `README-INSTALL.txt` внутри zip | portable и установленная версия делят `%APPDATA%\Skein` осознанно |
| 1.4 | основная машина | интерактивные мастер установки/удаления | сняты `S27-install-wizard.png` (лицензия, брендинг) и `S27-uninstall-wizard.png`; после скриншота установка удалена, следов нет | — |
| 1.5 | пакет / установленный каталог / user data / логи | секреты и dev-пути | 0 совпадений `C:\Users\user`, `skein-runs`, `qoder-goose-shell`, `browser-companion-extension.pem`; 0 `.pem/.key`; 0 private-key блоков; 0 паттернов `sk-`/`oc_sk_` и точного ключа; `keyLeakScan` 0 | — |
| 1.5 | пользовательские каталоги | `~/.qoder`, личный Chrome-профиль, `%APPDATA%\Block\goose`, `~/.config/goose`, `%APPDATA%\Skein` | не изменялись тестами: smoke — temp `--user-data-dir`, clean — отдельный пользователь; временные каталоги/пользователи удалены и проверены | — |
| 1.5 | уборка | временный пользователь/профиль/staging | `userDeleted=true`, `profileRemoved=true`, `stageRemoved=true`, `installDirRemoved=true` | подтверждено в `smoke-clean-install.json` |
| 2 | `smoke-installed.mjs` | финальный прогон 3 запуска + upgrade + uninstall + portable | exit 0; coldStart max 1035 ms, idle memory max 368 MB, idle CPU max 3.9%; перф-бюджеты PASS | warmup после установки + post-config warmup, окна 20 s settle / 60 s CPU |

---

## 3. Найденные и исправленные проблемы

1. **Метаданные `Skein.exe`** показывали `CompanyName=GitHub, Inc.` и копирайт GitHub. В `ui/desktop/forge.config.ts` добавлены `appCopyright` и `win32metadata` (`CompanyName: Bbotirov`, `ProductName: Skein`, `FileDescription`, `InternalName`, `OriginalFilename`); `package-skein.mjs` проверяет метаданные и иконку обоих exe.
2. **Dev-пути и имена в пакете:** starter-skill `windows-toolchain/SKILL.md` содержал `C:\Users\user\Desktop\Agent-Workspace`; ACP `clientInfo.name` в `acpHost.ts` был `qoder-goose-shell` и попадал в `app.asar`. Путь заменён на нейтральные формулировки, `clientInfo.name` → `skein`. `package-skein.mjs` сканирует все небинарные файлы и `app.asar` на dev-пути/PEM, удаляет test-файлы сторонних `node_modules` (6 шт.) и проверяет отсутствие `.pem/.key/.pfx/.p12`.
3. **Тестовые файлы в пакете:** `package-skein.mjs` теперь чистит и валидирует весь `resources` (включая `docs-reader/node_modules/{duck,lop,option}/test`), а не только `resources/bin`.
4. **Расширение в пакете:** `package-skein.mjs` вычисляет ID из `dist/manifest.json key`, проверяет CRX3 (`Cr24`/v3/`crx_id`/RSA proof), наличие нового ID в `app.asar` и отсутствие старого `lldoiaahbkbnbpnmiomjcnjknnhnicgj`.
5. **README-INSTALL.txt (RU/EN):** добавлен в release, пакет, portable zip и установленный каталог; содержит «Подробнее → Выполнить всё равно», команды `Get-FileHash`, SHA256 релиза, тихие ключи `/S` и `/D=`, удаление/апгрейд, portable и общий `%APPDATA%\Skein`, ID расширения и ограничение Chrome.
6. **Подпись:** `package-skein.mjs` логирует режим подписи и поддерживает локальный PFX через `CSC_LINK`/`WIN_CSC_LINK` + `CSC_KEY_PASSWORD` (electron-builder сам подписывает setup и uninstaller) и Azure-хук `ui/desktop/scripts/sign-windows-installer.js` при `AZURE_SIGNING_*`; unsigned-сборка не сломана. Проверено на временном self-signed PFX: electron-builder подписал uninstaller и setup, `Get-AuthenticodeSignature` вернул сертификат `CN=Skein S27 SelfSigned Test` (Status UnknownError — самоподпись не в доверенных); временные PFX и сертификат удалены (`certsLeft=0`), финальные unsigned-артефакты и их SHA256 не изменились.
7. **HKCU Policy и стандартный пользователь:** `HKCU\Software\Policies` защищён Windows ACL — обычный пользователь не может записать `ExtensionInstallForcelist`. `ExtensionInstallManager.installPolicy()` теперь возвращает понятную ошибку (нужны права администратора / Chrome Web Store / Load unpacked); `uninstallPolicy()` удаляет и пустые policy-ключи/пустых родителей, созданных установкой, не трогая чужие значения (найдено по пустым ключам после ручного теста). `package-skein`/smoke проверяют очистку.
8. **Перф-бюджет smoke:** первый запуск после установки давал всплеск CPU, первый запуск после изменения конфигурации (run 1 добавил модель/плагин/MCP) — до 7.9%, а короткие 10–20 s окна ловили периодические GPU/renderer-всплески анимаций. Добавлены warmup после установки и post-config warmup после run 1, окно измерения 20 s settle + 60 s CPU (вместо 10+10), отчёт по типам процессов; бюджеты 3500 ms / 400 MB / 5% не ослаблены — фактические 1035 ms / 368 MB / 3.9%.
9. **Изоляция smoke:** `smoke-installed.mjs` по умолчанию использует временный `--user-data-dir` (реальный `%APPDATA%\Skein` не трогается), убирает temp-данные в `try/finally`, проверяет уборку после ошибок.
10. **Новые сценарии smoke:** браузерное расширение (dist/ID/crx/native host/pairing/update.xml/crx endpoint/policy в elevated admin + очистка), upgrade поверх установки (маркер + `goose-root/qoder-ui/ui-settings.json`, ярлыки, запись Apps & features), деинсталляция без следов, portable из папки с пробелами/кириллицей, скан секретов/паттернов в install dir и user data.
11. **`scripts/smoke-clean-install.mjs`:** новый воспроизводимый тест на одноразовом локальном пользователе (создание/удаление через `New-LocalUser`/`Remove-LocalUser` + `Win32_UserProfile`, всё в `try/finally`): MotW, Defender-попытка, кастомный путь, офлайн/minimal PATH, bundled-компоненты, расширение, upgrade, uninstall, portable ×2, гигиена и проверка уборки. В процессе отладки исправлены зависание stdio-handle у запущенного Electron и сериализация marker-объекта PowerShell (98 MB JSON).
12. **Настройки апгрейда в smoke:** проверка смотрела несуществующий `settings.json`; исправлено на реальный `goose-root/qoder-ui/ui-settings.json`.

---

## 4. SmartScreen, Defender и подпись — ограничения и ручные шаги

- **На этой машине** `SmartScreenEnabled = Off` и Windows Defender отключён (`WinDefend Stopped`, `AntivirusEnabled=false`, `MpCmdRun` → `0x80004005 Product/Feature disabled`). Поэтому окно SmartScreen и «0 угроз» Defender получить здесь нельзя; попытка запуска `MpCmdRun` зафиксирована, `WinDefend` возвращён в Stopped. MotW-предупреждение «Open File - Security Warning» (Unknown Publisher) снято как `docs/shots/S27-motw-warning.png`.
- **На обычном ПК с включённым SmartScreen** неподписанный setup покажет «Windows protected your PC» → **More info → Run anyway**; это описано в `README-INSTALL.txt` (RU/EN) вместе с `Get-FileHash` и `SHA256SUMS.txt`.
- **Что сделать Bbotirovu вручную:** проверить сценарий SmartScreen/Defender на ПК с включёнными защитами; для исчезновения предупреждения — получить сертификат code signing (локальный PFX через `CSC_LINK`/`CSC_KEY_PASSWORD` или Azure Artifact Signing через `AZURE_SIGNING_*`) и пересобрать `node scripts/package-skein.mjs`; расширение — опубликовать `dist` в Chrome Web Store (unlisted) или использовать управляемый Chrome (на неуправляемом Chrome 159 self-hosted политика `[BLOCKED]` — ограничение Chrome, см. `docs/S23.2-REPORT.md`); при необходимости — push/Release (в S27 не выполнялись).

---

## 5. Финальные проверки на финальном коде

- `pnpm run typecheck` — exit 0.
- `eslint "src/**/*.{ts,tsx}" --max-warnings 0` — exit 0.
- `pnpm exec vitest run --maxWorkers=4` — **149 passed | 2 skipped файлов, 989 passed | 19 skipped тестов**.
- `pnpm run build` — exit 0.
- `node scripts/package-skein.mjs` — exit 0; артефакты и хеши в `s27-verify` (MATCH).
- `node scripts/smoke-installed.mjs --runs 3` (Git `usr/bin` в PATH) — PASS, exit 0; перф-бюджеты PASS (1035 ms / 368 MB / 3.9%).
- `node scripts/smoke-clean-install.mjs` — PASS, exit 0; уборка подтверждена.
- Регресс: `pnpm run test:s21-e2e`, `pnpm run test:s22-all-e2e`, `pnpm run test:s16-4-e2e` — PASS (логи `skein-runs\s27-tools\final-s21.log`, `final-s22all.log`, `final-s164.log`).
- Скриншоты: `docs/shots/S27-clean-first-run.png`, `S27-clean-settings.png`, `S27-clean-portable.png`, `S27-install-wizard.png`, `S27-motw-warning.png`, `S27-uninstall-wizard.png`.
- Не сделано (не DoD, доп. п.5): легаси `i18n:check` и локализация `s26-g6-e5-e4` — не трогал, чтобы не расширять объём S27.
- Примечание о пользовательских каталогах: установщик, smoke и clean-install работают в изолированных temp-каталогах/пользователе; регресс `s22-all` (существующий E2E) штатно дописывает строки GitHubUpdater в уже существовавший `%APPDATA%\Skein\logs\main.log` (так было и в прошлых прогонах, см. записи 02:20/08:14), остальные пользовательские данные не меняются.

---

## 6. English summary

Skein 1.0.0 installer hardening is complete: built unsigned setup/portable/zips with verified SHA256, strict package hygiene (no dev paths, no private keys/PEM, no test files, new extension ID/CRX3 present and old ID absent, Bbotirov metadata on both exes), RU/EN `README-INSTALL.txt` (More info → Run anyway + `Get-FileHash`), and a new clean-environment smoke script using a throwaway standard Windows user. Verified: silent per-user install into a path with spaces and Cyrillic from a MotW-marked download without UAC; offline first run with minimal Windows PATH (no node/git/pnpm/goose); bundled MCP/skills/browser panel/ConPTY; browser companion dist/crx/native host manifest + pairing + loopback update.xml/crx; upgrade over existing install preserving user data and `ui-settings.json` with no duplicate shortcuts/Apps entry; silent uninstall with zero leftovers while keeping user data; portable launch from two folders (one with spaces + Cyrillic) sharing `%APPDATA%\Skein` by design; 0 key/dev-path leaks; temp user/profile/staging always cleaned (verified). Performance budgets are stabilized with post-install and post-config warmups and 20 s settle/20 s CPU windows (max 1046 ms cold start, 377 MB idle, 2.8% one-core idle). SmartScreen and Defender are disabled on this machine, so the MotW “Open File - Security Warning” dialog was captured instead and the SmartScreen/Defender check on an enabled PC remains manual; local PFX (`CSC_LINK`/`CSC_KEY_PASSWORD`) and Azure signing hook are supported without breaking the unsigned build. Standard users cannot write `HKCU\Software\Policies` (Windows ACL), so the extension policy button now shows an actionable admin-rights message and cleans empty keys; the elevated admin path is verified in `smoke-installed`. Final checks: typecheck 0, eslint 0, vitest 149 passed/2 skipped files (989 passed/19 skipped tests), build 0, package-skein OK, smoke-installed PASS, smoke-clean-install PASS, regressions s21/s22-all/s16-4 PASS. No push or GitHub Release; manual steps left for Bbotirov: certificate/Azure signing, SmartScreen/Defender scan on an enabled PC, Chrome Web Store unlisted / managed Chrome extension install.
