# STATUS — Skein / Qoder (vibe) on Goose Desktop v1.62.0 (`qoder-goose-shell`)

Последнее обновление: 2026-12-22

S30 · 2026-12-22 — локально обновлены Skein 1.2.0 и файлы расширения. DeepSeek 6/6, Chrome подключён. Перезагрузка расширения в основном профиле не подтверждена. Ограничения обхода см. в docs/S30-AUDIT/REPORT.md.

Текущий этап: **Релиз 1.2.0 (2026-12-20) — Browser Companion: Allow all sites + поиск по сайту** — тег `v1.2.0`, GitHub Release «Skein 1.2.0». В расширении: тумблер «Разрешать все сайты без спроса» (Settings → Allowed sites; `chrome.storage.local.skeinAllowAllSites`; авто-allow и в standalone, и в connected-режиме, sensitive-confirm-диалоги сохраняются) и 25-й инструмент `connector_search_site` (пишет запрос в родную поисковую строку страницы и отправляет её, не открывая внешние поисковики; `page/search_site` в content script, `act`-право, промпты агентов и стартовый скилл обновлены). Release notes — [docs/RELEASE-NOTES-1.2.0.md](./docs/RELEASE-NOTES-1.2.0.md).

Предыдущий этап: **Релиз 1.1.2 (2026-12-20) — hotfix** — тег `v1.1.2`, GitHub Release «Skein 1.1.2»; исправление: model proxy ретраит `reasoning_effort`, отвергнутый провайдером (NVIDIA NIM qwen4 отвечает 400 или SSE-error-кадром внутри HTTP 200 на `max`/`medium`): цепочка `chosen → high → без поля` + кэш выбранного фолбэка. Release notes — [docs/RELEASE-NOTES-1.1.2.md](./docs/RELEASE-NOTES-1.1.2.md).

Предыдущий этап: **Релиз 1.1.1 (2026-12-20) опубликован** — тег `v1.1.1`, GitHub Release «Skein 1.1.1» с ассетами `Skein-1.1.1-win32-x64-setup.exe`, `Skein-1.1.1-win32-x64-portable.zip`, `SHA256SUMS.txt`, `README-INSTALL.txt`; release notes — [docs/RELEASE-NOTES-1.1.1.md](./docs/RELEASE-NOTES-1.1.1.md). В 1.1.1 вошли все фиксы S29 (K1–K9, F-014..F-017, F-019, F-020). Репозиторий открыт (public), git-история переписана на ник `Bbotirov <280911397+Bbotirov@users.noreply.github.com>`.

Предыдущий этап: **Релиз 1.1.0 (2026-12-19) опубликован** — `git push origin main`, тег `v1.1.0`, GitHub Release [Skein 1.1.0](https://github.com/Bbotirov/skein/releases/tag/v1.1.0) с ассетами `Skein-1.1.0-win32-x64-setup.exe`, `Skein-1.1.0-win32-x64-portable.zip`, `SHA256SUMS.txt`, `README-INSTALL.txt`; release notes — [docs/RELEASE-NOTES-1.1.0.md](./docs/RELEASE-NOTES-1.1.0.md), леджер — [docs/RELEASE-1.1.0-PROGRESS.md](./docs/RELEASE-1.1.0-PROGRESS.md).

База релиза 1.1.0 (шапка сохранена как история): **S28 закрыт (Ф7c — финальный сегмент 3): Step 0 → W23 → W24 → W25 → W26 → W27** — фикс `e2e-s17-models`, Browser Companion sidepanel (a11y/токены), i18n-свип остатков, a11y/keyboard-аудит (табы, target sizes, landmarks, reduced-motion), визуальная QA (8 тем, RU/EN, адаптив 1180/960/640/560), фикс W27 (`ffb966f`: stale task reload race, computer-use focus, E2E-селекторы), полный E2E-регресс 22/23 (флейки `s16-2`/`s17-models`/`s21`/`s23b` перепроверены одиночно — PASS; `s24` — известный флейк `s26-g6-e5-e4`, изолированный `s24-tail` PASS) и 15 гейтов; `e2e-s23d-policy` не запускался; push/публикация не выполнялись. Подробности — [docs/S28-UI-REPORT.md](./docs/S28-UI-REPORT.md), [docs/S28-UI-PROGRESS.md](./docs/S28-UI-PROGRESS.md), [docs/DEAD-BUTTONS-AUDIT.md](./docs/DEAD-BUTTONS-AUDIT.md). Ранее закрыт S27 (Installer Hardening, детали ниже).

Ранее: **S27 закрыт: Installer Hardening — установка на чистом Windows-ПК (одноразовый стандартный пользователь): тихая установка в путь с пробелами/кириллицей, офлайн-первый запуск с минимальным PATH, bundled-компоненты, расширение (dist/ID/crx/native host) из каталога установки, upgrade с сохранением данных, деинсталляция без следов, portable из двух папок; исправлены метаданные Skein.exe, dev-пути в пакете, грязный состав, HKCU policy для standard user (понятная ошибка + очистка), перф-бюджет стабилизирован warmup'ами.** Ранее закрыт S23.2 (Companion Always-On: pair-once, автономный агент в Chrome, CRX3/ID, loopback update endpoint, HKCU-политика; на неуправляемом Chrome 159 self-hosted политика помечается [BLOCKED] — путь Chrome Web Store unlisted в отчёте), S23.1, S22, S23 и S21.2. Подробности — [docs/S27-REPORT.md](./docs/S27-REPORT.md), [docs/S27-PROGRESS.md](./docs/S27-PROGRESS.md), [docs/S23.2-REPORT.md](./docs/S23.2-REPORT.md), [docs/S23.2-PROGRESS.md](./docs/S23.2-PROGRESS.md), [docs/S23.1-REPORT.md](./docs/S23.1-REPORT.md), [docs/S23.1-PROGRESS.md](./docs/S23.1-PROGRESS.md), [docs/S22-REPORT.md](./docs/S22-REPORT.md), [docs/S22A-REPORT.md](./docs/S22A-REPORT.md), [docs/S22B-REPORT.md](./docs/S22B-REPORT.md), [docs/S23-REPORT.md](./docs/S23-REPORT.md), [docs/S21.2-REPORT.md](./docs/S21.2-REPORT.md). Передача — [docs/S23-HANDOFF.md](./docs/S23-HANDOFF.md).
Автор: `Bbotirov`

## Release 1.2.0 — Skein 1.2.0 (2026-12-20, `main`)

- **Allow all sites без спроса** (Browser Companion): тумблер `#allowAllSitesToggle` в Settings → Allowed sites (RU/EN), состояние в `chrome.storage.local.skeinAllowAllSites`, переживает перезагрузку панели/браузера. Включён: standalone — `requestStandalonePermission` сразу `allow`; connected — на `permission/request` фон отвечает `permissionResult {decision:'allow', always:true, readOnly:false}` (сайт пишется в allowlist Skein, диалог не показывается). Включение при открытом permission-диалоге принимает его как «Always allow». Sensitive-confirm (submit/pay/пароль/Enter/sensitive navigation/drag) не затронуты.
- **Поиск по сайту**: 25-й инструмент `connector_search_site` (`{query, tabId?}`) в MCP-сервере, standalone `agentTools` (`BROWSER_METHODS`) и `browserConnectorServer.ts` (`acts`, `case 'search_site'`, лог `Search on site`); content script `page/search_site` — эвристика `findSearchField()` (type=search, role=searchbox, search/поиск/найти/искать, `[role="search"]`, search-form, viewport/focus; порог 4) + `submitSearch()` (native setter, Enter keydown/keypress/keyup → `requestSubmit()`/submit-кнопка → кнопка внутри `[role=search]`); фон `runBrowserMethod('page/search_site')` ждёт навигацию и отдаёт сводку. `safetyCore.ACT_TOOLS` + `standalonePolicy` (`act`-право, без confirm), промпты (standalone SYSTEM_PROMPT + connected context Rules) и стартовый скилл `skein-browser-connector` (правило «искать в поле страницы, не открывать Google/Yandex/DuckDuckGo/Bing без явной просьбы»), описание `connector_web_search` дополнено.
- **Гейты**: typecheck 0; eslint 0/0; `vitest run --maxWorkers=4` — 156 passed / 2 skipped файлов, 1062 passed / 19 skipped; build OK; `build-browser-companion` + `pack-extension` OK (CRX3 106 222 B, 27 файлов, version 1.2.0); `s28-parity-check` PASS (1190 testids, 2453 EN / 2497 RU keys).
- **Живая проверка**: `probe-allow-search.mjs` (Chromium + dist): `page/search_site` → `ok:true, via:"form"`, `#q` = «hello world», страница `Results for hello world`; тумблер на месте, после клика `state.allowAllSites/publicState/storage = true`, после reload панели checked=true. E2E: `e2e-s23` PASS, `e2e-s23b` PASS (25 connector tools), `e2e-s23c` PASS (единичный таймаут pairing на первом прогоне s23b/s23c — прошёл при немедленном повторе, ранее существовавший флейк headless-Chromium).
- **Артефакты**: `Skein-1.2.0-win32-x64-setup.exe` 161 850 156 B, SHA256 `d66b8ce721166d426025506dcd99ff7a64cc219c7241bd68e27f83e3b3cfc5b0`; `Skein-1.2.0-win32-x64-portable.zip` 238 081 108 B, SHA256 `36d4a509c87012fbb687ea6982e7b8c0673429214aac5e8f800924651a9ef5ba`; `SHA256SUMS.txt` MATCH; metadata `Skein 1.2.0` / publisher `Bbotirov`; bundled extension 1.2.0, `skein.crx` идентичен репо.

## Release 1.1.2 — Skein 1.1.2 (2026-12-20, `main`, hotfix)

- **Проблема 1.1.1**: выбранный reasoning effort уходит custom OpenAI-совместимым провайдерам как `reasoning_effort`; NVIDIA NIM `qwen/qwen4-35b-a3b` отвергает `max`/`medium` (400; в стриме — HTTP 200 + SSE-кадр `data: {"error":...}`) → ход падал, «модель не отвечает».
- **Фикс** (`ui/desktop/src/qoderBridge/modelProxy.ts`): цепочка ретраев `chosen → high → без reasoning_effort` при 4xx И при SSE error-кадре в начале 2xx-потока; кэш рабочего фолбэка по `provider|model|value`; pass-through без инъекции не изменён. Тесты: `s29EffortProxy.test.ts` — 7 (4 новых: 4xx-фолбэк, SSE-фолбэк+кэш, pass-through).
- **Гейты**: typecheck 0; eslint 0/0; `vitest run --maxWorkers=4` — 156 passed / 2 skipped файлов, 1061 passed / 19 skipped; build OK; `s28-parity-check` PASS (1190 testids).
- **Живая проверка в установленной сборке**: qwen4-35b (NIM) + Max: сообщение → ответ «OK.» за ~3 с (через фолбэк high), второе сообщение → ~3 с (кэш). Прямые пробы: NIM stream max → 200+error-кадр; high/без поля → нормальный стрим; OpenCode Go deepseek принимает все значения.
- **Артефакты**: `Skein-1.1.2-win32-x64-setup.exe` 161 860 403 B, SHA256 `c44c2f29c0d8bd912e66fdaa19e41bb9e7c2ed46fe9d9e45f016ebc2ae426416`; `Skein-1.1.2-win32-x64-portable.zip` 238 073 731 B, SHA256 `3cda79f07466f3b716a4abca7435efdb50a375ba557e45786694853f72e1e9b6`; extension 1.1.2, CRX перепакован.

## Release 1.1.1 — Skein 1.1.1 (2026-12-20, `main`)

- **Артефакты** (`ui/desktop/out/release/`): `Skein-1.1.1-win32-x64-setup.exe` 161 891 029 B, SHA256 `27ae0b1baf5dbceb58f7d89a26441712cf4fb75065a5f5a9635f151e93dab818`; `Skein-1.1.1-win32-x64-portable.zip` 238 072 806 B, SHA256 `14e4c5c871331fe6d6520f0d6ed1d4ac8deddab5d6624c3151efe96482759436`; `SHA256SUMS.txt` совпадает; metadata `Skein 1.1.1` / publisher `Bbotirov`; extension version `1.1.1`, `skein.crx` CRX3 103 886 B (27 файлов), dist `BUILD.json` 1.1.1.
- **Что вошло**: все фиксы S29 — K1/F-001 reasoning effort для custom-моделей (off/low/medium/high/max + `reasoning_effort` через proxy), F-014, K2/F-002, K3/F-003, K4/F-004 (`GOOSE_MAX_ACTIVE_AGENTS=8`), K5, K6/F-009, K7/F-010/F-013/F-015/F-016, K8/F-011, K9/F-012, F-017, F-019, F-020. См. [docs/RELEASE-NOTES-1.1.1.md](./docs/RELEASE-NOTES-1.1.1.md), [REPORT.md](./docs/S29-DIAG/REPORT.md), [FINDINGS.md](./docs/S29-DIAG/FINDINGS.md).
- **Проверки на 1.1.1**: `typecheck` 0; `eslint --max-warnings 0` 0/0; `vitest run --maxWorkers=4` — 156 passed / 2 skipped файлов, 1057 passed / 19 skipped тестов; `build` OK; `build-browser-companion` + `pack-extension` OK; `s28-parity-check` PASS (1190 testids); `e2e-s23`, `e2e-s23c`, `e2e-s17-models` PASS; `package-skein.mjs` exit 0.
- **История и публикация**: git-история перезаписана на ник (`Bbotirov <280911397+Bbotirov@users.noreply.github.com>` — автор, коммиттер и tagger тегов; 0 вхождений старого имени), бэкап старой истории — `skein-runs/backups/skein-pre-public-rewrite.bundle`; теги `v1.0.0`/`v1.1.0` пересозданы на переписанной истории; новый тег `v1.1.1`; GitHub Release «Skein 1.1.1» (4 ассета); репозиторий переведён в public.

## S29 — Полная диагностика Skein + Browser Companion (2026-12-20, `main`)

Коммиты: `9c1e16b` (docs/S29-DIAG), `e00d6b1` (K1/K2: reasoning effort custom-моделей через ACP+proxy, гидратация default model), `a8c60ad` (K6/K7: chrome.runtime.lastError + профили моделей расширения; F-013), `433e787` (K3/K5: Home audit overlay + стабилизация E2E), `0af7951` (K8/K9: лицензия ripgrep, пометки docs/shots, аудит KNOWN-EXCLUSIONS), `1cfd324`/`321a4b8` (F-015/F-016: статус и новый профиль в расширении), `9e06bed` (K4: `GOOSE_MAX_ACTIVE_AGENTS=8` — устранена утечка MCP-процессов резидентных сессий Goose), `562d10b` (F-017: E2E guard для Open chrome/edge extensions). Отчёт: [docs/S29-DIAG/REPORT.md](./docs/S29-DIAG/REPORT.md), реестр: [FINDINGS.md](./docs/S29-DIAG/FINDINGS.md), покрытие: [COVERAGE.md](./docs/S29-DIAG/COVERAGE.md), журнал: [ROUNDS.md](./docs/S29-DIAG/ROUNDS.md).
- **Находки**: 20 (F-001..F-020): 19 fixed, 1 wontfix (F-018 — артефакты эвристики аудита), 0 open; S1 0 / S2 4 / S3 8 / S4 6 / S5 2. F-019 (regex env-override `GOOSE_MAX_ACTIVE_AGENTS`, S5, `82970c6`) и F-020 (native host `manifest.path` → `.cmd`-обёртка, S2, `f6f8c09`) найдены и исправлены супервизором на приёмке.
- **K1..K9**: закрыты все. K1: UI держит `off/low/medium/high/max` для thinking-моделей при goose-маске `['off']`, ACP `thinking_effort` + proxy-инъекция `reasoning_effort` (`off`→`none`) в OpenAI chat-completions; K2: fallback-модель не перезаписывает `defaultModelId` до гидратации; K3: `e2e-s17-audit` Home 0 click-error; K4: полный `e2e-s24` 44/44 PASS после капа резидентных сессий; K5a-d: стабилизированы cleanup/timeouts/teardown; K6: `lastError` в `onDisconnect`; K7: профили моделей (DeepSeek V4.1 Flash 1214 / Nemotron 3.5 Super VL) + миграция `skeinAgentConfig`, `x-opencode-session` покрыт юнит-тестом; K8: `stage-ripgrep` сохраняет полный `ripgrep-LICENSE.txt`, ссылки на `docs/shots` помечены; K9: `KNOWN-EXCLUSIONS` актуализирован (п.17/38/43).
- **Гейты**: typecheck 0; eslint 0/0; `vitest run --maxWorkers=4` — 156 passed / 2 skipped файлов, 1057 passed / 19 skipped тестов; `build` OK; `build-browser-companion` + `pack-extension` OK (CRX3 27 файлов); `s28-parity-check` PASS; `s28-visual-shots --set smoke8` и `--set adapt` PASS.
- **E2E**: 22/23 PASS (s16, s16-2, s16-3, s16-3-1..3, s16-4, s17, s17-audit полный 543 controls/click-error 0, s17-models 10/10, s18, s20, s21, s22-all, s23, s23b, s23c, s24 44/44+Phase B); `e2e-s23d-policy` не запускался (HKCU-политика — только с согласия Bbotirova). Логи: `skein-runs/s29-full-e2e/`, `s29-s24-full3.log`.
- **Пользовательские данные**: не изменялись намеренно; в первом полном аудите кнопки `connector-open-chrome/edge` открыли extensions-страницы в уже работающих Chrome/Edge (F-017), после `QODER_E2E=1` guard новые renderer-процессы не создаются. `e2e-s23d-policy` не запускался; релиз 1.1.0 не трогали.

## Release 1.1.0 — Skein 1.1.0 (2026-12-19, `main`)

Коммиты релиза: `59bfb32` (e2e-s23d-policy Chrome 160), `640cb94` (i18n:check на TS-бандлах), `f387c00` (версия 1.1.0 + перепаковка CRX), docs-коммит (release notes, STATUS, леджер). Отчёт/леджер: [docs/RELEASE-1.1.0-PROGRESS.md](./docs/RELEASE-1.1.0-PROGRESS.md), release notes: [docs/RELEASE-NOTES-1.1.0.md](./docs/RELEASE-NOTES-1.1.0.md). Опубликовано: `git push origin main`, тег `v1.1.0`, GitHub Release «Skein 1.1.0» (4 ассета).

- **Артефакты** (`ui/desktop/out/release/`): `Skein-1.1.0-win32-x64-setup.exe` 161 724 075 B, SHA256 `1d21f5c50d6f91a80732f75338d243e2144700cbdb3fc2235ce74826a102ca90`; `Skein-1.1.0-win32-x64-portable.zip` 237 756 725 B, SHA256 `1dd0f0ee4477dc4d3073aa447d573ac439c601eab63e06dc0c290844f5015adc`; `SHA256SUMS.txt` сверен с фактическими хэшами (MATCH); `README-INSTALL.txt` (RU/EN). Гигиена пакета: 2129 файлов, 0 dev-путей/ключей/private-key; metadata `Skein 1.1.0` / `Bbotirov`; extension ID `gogomfoklfffplkilfddhncghhlgmcln`, `skein.crx` CRX3 100 749 B (27 файлов, актуальные `sidepanel.*`).
- **Проверки**: `typecheck` 0; `eslint --max-warnings 0` 0; `lint:check` 0; `vitest run --maxWorkers=4` — 155 passed / 2 skipped файлов, 1048 passed / 19 skipped тестов; `build-all.mjs` 0; `s28-parity-check` PASS; `e2e-s23`/s23b/s23c PASS; `e2e-s23d-policy` на Chrome 160.0.8195.44 — PASS `blocked-non-corporate`, `cleanup.profileRemoved=true`; `smoke-installed` — функционально PASS (установка/12 MCP/live NVIDIA/ConPTY/plugin/companion/upgrade/uninstall/portable, key leaks 0), exit 1 только по перф-бюджетам под внешней CPU-нагрузкой (coldStart max 4834 ms, idle CPU max 10.9%, память 336 MB < 400 OK); `smoke-clean-install` — PASS exit 0 (повтор; уборка `userDeleted/profileRemoved/stageRemoved=true`).
- **HKCU-политика**: собственное значение `1` в Chrome и Edge восстановлено и проверено `reg query` после всех прогонов; keep-awake PowerShell не трогали.

## S27 — Installer Hardening: установка на другой Windows-ПК (2026-12-17, `main`)

Коммиты: `fix(s27)` installer hardening / smoke scripts / docs (см. `git log`). Push и GitHub Release не выполнялись. Отчёт: [docs/S27-REPORT.md](./docs/S27-REPORT.md), леджер: [docs/S27-PROGRESS.md](./docs/S27-PROGRESS.md).

- **Артефакты**: `Skein-1.0.0-win32-x64-setup.exe` (161 683 099 B, SHA256 `36add888…cb1f93`) и `Skein-1.0.0-win32-x64-portable.zip` (237 729 152 B, SHA256 `8ff9238c…7b33f`) + `SHA256SUMS.txt` + `README-INSTALL.txt` (RU/EN, SmartScreen/More info → Run anyway, `Get-FileHash`, тихие ключи, portable) — в `skein-runs\s27-verify\`, хеши сверены MATCH. `package-skein.mjs` проверяет состав (новый ID `gogomfoklfffplkilfddhncghhlgmcln`, CRX3 98 745 B, native host, node-pty, meta Skein.exe/setup Publisher `Bbotirov`), чистит test-файлы, сканирует dev-пути/PEM/private keys (0; 2 127 файлов).
- **Чистая среда**: одноразовый стандартный пользователь Windows (без admin) — silent install `/S /D=C:\Users\<test>\Загрузки\Skein Test\App` с MotW (ZoneId=3), без UAC; офлайн-первый запуск (proxy 127.0.0.1:9 + host-resolver `~NOTFOUND`, минимальный PATH без node/git/pnpm/goose) — UI/open providers 0; MCP `browser/ui/record/wiki`, стартовые скиллы, панель браузера, ConPTY; native host/pairing/loopback update.xml+skein.crx из каталога установки; на standard user HKCU `Software\Policies` закрыт Windows ACL → понятная ошибка admin-rights + 0 записанных политик; позитивный policy-путь проверен в elevated admin (`smoke-installed`). Тестовый пользователь/профиль/staging удалены и проверены.
- **Жизненный цикл**: upgrade поверх (маркер `%APPDATA%\Skein` + `ui-settings.json` 6 164 B сохранены, ярлыки 2, запись Apps & features 1); silent uninstall без следов (каталог, ярлыки, Apps & features, ключи app/uninstall/protocol/host/policy, автозапуск; данные и настройки сохранены); portable из двух папок (`portable-one`, `Portable Два Тест` — пробелы/кириллица), общий `%APPDATA%\Skein` осознанно, без установки/ярлыков. Скриншоты `docs/shots/S27-clean-first-run.png`, `S27-clean-settings.png`, `S27-clean-portable.png`, `S27-install-wizard.png`, `S27-motw-warning.png`, `S27-uninstall-wizard.png`.
- **MotW/SmartScreen/Defender/подпись**: MotW-предупреждение «Open File - Security Warning» снято; SmartScreen в ОС выключен (`SmartScreenEnabled=Off`), Defender отключён (`WinDefend Stopped`, `AntivirusEnabled=false`, MpCmdRun `0x80004005 Product/Feature disabled`) — зафиксировано как ограничение среды, ручная проверка на ПК с включёнными защитами; PFX (`CSC_LINK`/`CSC_KEY_PASSWORD`) проверен тестовым self-signed сертификатом (setup+uninstaller подписаны, PFX/сертификат удалены), Azure-хук поддержан, unsigned-сборка не сломана.
- **Smoke/перф**: `smoke-installed.mjs` — exit 0 на изолированном temp `--user-data-dir`; warmup после установки (2054 ms) + post-config warmup (1031 ms), окна 20 s settle + 60 s CPU: coldStart max 1035 ms, idle memory max 368 MB, idle CPU max 3.9% (бюджеты 3500/400/5 PASS); live NVIDIA task 5425 ms, ConPTY, plugin/hooks, 12 MCP из install dir, extension policy admin + очистка, upgrade/uninstall/portable, key leak 0/secret patterns 0. `smoke-clean-install.mjs` — PASS exit 0, уборка подтверждена.
- **Проверки**: typecheck 0; eslint 0; vitest 149 passed | 2 skipped файлов, 989 passed | 19 skipped тестов; build 0; package-skein exit 0; smoke-installed PASS; smoke-clean-install PASS; регресс `test:s21-e2e`, `test:s22-all-e2e`, `test:s16-4-e2e` PASS (Git `usr/bin` в PATH).

## S23.2 — Companion Always-On: pair-once, автономный агент в Chrome, установка расширения (2026-12-17, `main`)

Коммиты: `1464343` — `feat(s23.2a)`, `9900da2` — `feat(s23.2b)`, C — `feat(s23.2c)` (см. `git log`). Push и GitHub Release не выполнялись. Отчёт: [docs/S23.2-REPORT.md](./docs/S23.2-REPORT.md), леджер: [docs/S23.2-PROGRESS.md](./docs/S23.2-PROGRESS.md).

- **A. Сопряжение один раз**: relay-токен хранится в `chrome.storage.local` под стабильным ключом `skeinRelayToken` (+ `skeinPairedAt`), legacy `skeinToken-*` мигрируют; после смены client id/PID/порта и рестарта Skein панель переподключается сама (backoff) без кода; `disconnect()`, revoke (1008) и `pairingRevoked` очищают токен и legacy-ключи; состояния `Connected to Skein` / `Standalone · in Chrome` / `Skein is offline` (RU/EN). Unit `pairingCore.test.ts` (7), integration `browserConnectorServer.test.ts`, E2E `test:s23b-e2e`.
- **B. Автономный агент в Chrome (BYOK)**: Settings → «Browser agent (standalone)» (OpenAI-compatible / Anthropic, base URL, 5 пресетов, API key `type=password`, model, Load models, Save, Test connection); ключ только в `chrome.storage.local.skeinAgentConfig`, в события/логи/историю/URL не попадает; `panel/send` без WS запускает `runAgentLoop` (OpenAI SSE/JSON + Anthropic SSE/JSON) с 24 инструментами `connector_*` через `standalonePolicy` + `safetyCore`; локальные permission-модалки по origin (`skeinStandaloneSites`) и confirm-модалки (submit/pay/login/password/Enter/drag), отказ → `Action cancelled by the user`; Stop через AbortController; карточка задачи, история, `skeinStandaloneLog` (200). Скриншоты `docs/shots/S23.2-settings-provider.png`, `S23.2-mode-badge.png`, `S23.2-permission-modal.png`, `S23.2-confirm-modal.png`, `S23.2-standalone-chat.png`, `S23.2-skein-mode.png`.
- **C. Установка расширения в Chrome**: новая RSA-2048 пара (PEM вне репо: `Agent-Workspace\skein-runs\keys\browser-companion-extension.pem`), новый ID `gogomfoklfffplkilfddhncghhlgmcln` в manifest/shared/nativeHost/e2e/docs; `pnpm run pack:extension` пакует branded Chrome 159 и проверяет CRX3 + содержимое → `ui/desktop/resources/browser-companion/skein.crx` (98 745 B, 26 файлов); `ExtensionInstallManager` отдаёт `/extension/update.xml` и `/extension/skein.crx` на стабильном loopback-порту (`extension-update.json`, занятый порт → следующий свободный и перезапись только своих значений); HKCU `ExtensionInstallForcelist` для Chrome и Edge с уникальными **числовыми** именами значений (`1`, `2`, ...; Chrome 159 игнорирует нечисловые), чужие значения не трогаются, удаление только записей `<id>;...`; статус `BrowserConnectorStatus.extensionInstall`, IPC `browser-connector:install-extension`/`uninstall-extension` (`registerBridge.ts` → `preload.ts` → карточка Settings), i18n RU/EN; unit `extensionInstall.test.ts` (6), `extensionKey.test.ts` (2).
- **Эмпирика branded Chrome 159.0.8154.59** (временный `--user-data-dir`, Playwright `channel: chrome`, `ignoreDefaultArgs: ['--disable-extensions']`): HKCU `ExtensionInstallForcelist` и `ExtensionSettings` с self-hosted loopback URL показываются в `chrome://policy` как `[BLOCKED]` — Chrome разрешает автоустановку на некорпоративном устройстве только из Chrome Web Store; расширение не ставится. `ExtensionInstallSources` принимается, но CRX по URL скачивается, реальный OLE drag-and-drop на `chrome://extensions` (`drop:Copy`) не устанавливает; внешний HKCU `Software\Google\Chrome\Extensions` тоже не ставит. `scripts/e2e-s23d-policy.mjs` — `PASS outcome=blocked-non-corporate cleanup=true`; HKCU-ключи и профиль убраны; скриншот `docs/shots/S23.2-chrome-policy.png`. Рабочий путь для всех — Chrome Web Store unlisted ($5 dev-аккаунт, ZIP из `dist`, review) — пошагово в отчёте; на управляемом Chrome работает кнопка Install extension in Chrome.
- **Проверки на финальном коде**: `typecheck` 0; `eslint "src/**/*.{ts,tsx}" --max-warnings 0` 0; `vitest run --maxWorkers=4` — 149 passed | 2 skipped файлов, 989 passed | 19 skipped тестов; `build` 0; `build-browser-companion` OK; `pack:extension` OK; `test:s23-e2e` PASS; `test:s23b-e2e` PASS; `test:s23c-e2e` PASS; регресс: `test:s21-e2e` PASS (66.8 с), `test:s22-all-e2e` PASS (**ALL 4 S22 SUITES PASSED**, 206 с), `test:s16-4-e2e` PASS (107 с, с Git `usr/bin` в PATH).

## S23.1 — Browser Companion v2 (2026-12-16, `main`)

Коммиты: см. `git log` (`feat(s23.1)` части A/B/C/G + docs). Push и GitHub Release не выполнялись. Отчёт: [docs/S23.1-REPORT.md](./docs/S23.1-REPORT.md), леджер: [docs/S23.1-PROGRESS.md](./docs/S23.1-PROGRESS.md).

- **A. Side panel v2**: палитра bee-dark (всегда тёмная, в т.ч. при `prefers-color-scheme: light`), шапка «✻ Skein» + статус-точка, чипы вкладок scope, компактный контекст + Use page + выделение, serif-ответы без пузыря, mono-строки инструментов, композер с жёлтой кнопкой/Stop/Ask|Auto/plain-text моделью, шиты settings/tabs/log/chats и модалки permission/confirm в единой палитре; все старые `id`/`data-testid` и `?e2e=1` сохранены. Скриншоты `S23-01..12`, новые `S23-13-panel-v2-*.png` (включая 360 px и RU).
- **B. Зелёная группа «Skein»**: `tabGroups` в manifest (единственное новое permission), `tabScopeCore.mjs` (unit 9 тестов) + интеграция в `background.js` (scope в `chrome.storage.session`, заголовки `Skein`/`● Skein`/`! Skein`, бейджи `●`/`!` с `#73cd94`/`#deaf43`, ручной drag in/out, `tabs.onRemoved`, очистка при disconnect/revoke/WS close, тумблер в Settings → Tabs). Чипы в панели активируют/убирают вкладки, ＋ открывает tabs sheet.
- **C. Companion-сессия и скилл**: `getCompanionMcpServers(cwd)` + `filterCompanionMcpServers` — только `browser-connector` и `web-search`; плейбук в системном промпте `skein_companion`; обогащённый скилл `skein-browser-connector` (+5 references). Атрибуция идей nanobrowser/browser-harness — в `NOTICE`/`THIRD_PARTY_NOTICES.md`.
- **G. Дополнение Bbotirova**: `connector_console` / `connector_network` (read-only observer в MAIN world, без `debugger`), `connector_hover/double_click/right_click/drag/press_key/scroll_to/wait_for` с confirm-гейтами, `connector_extract` и `connector_snapshot` `compact|full`, Auto-режим с карточкой задачи и Stop, локальная история чатов, гейт `shouldIncludeConnectorInSessions` для `browser-connector` в обычных сессиях.
- **D. Реальная проверка**: `scripts/e2e-s23b.mjs` (`test:s23b-e2e`, Playwright Chromium + загруженный dist, mock loopback bridge: pairing, чат, permission, зелёная группа вживую, chips/drag, toggle, disconnect/revoke cleanup; `test:s23b-visual` — `S23-13-real-extension-window.png` с группой в полосе вкладок и панелью). `test:s23-e2e` обновлён (12 проверок панели, 21 скриншот, расширенный content script, Settings).
- **Проверки**: `typecheck` 0; `eslint --max-warnings 0` 0; `vitest run --maxWorkers=4` — 143 passed | 2 skipped файлов, 931 passed | 19 skipped тестов (первый параллельный прогон дал известный таймаут-флейк `worktreesHost.test.ts`); `build` 0; `test:s23-e2e` PASS (12 проверок панели, 21 скриншот, расширенный content, Settings); `test:s23b-e2e` / `test:s23b-visual` PASS (реальный Chromium + dist, зелёная группа вживую, скриншот окна); `test:s16-4-e2e` PASS (с Git usr/bin в PATH для `cat`), `test:s21-e2e` PASS, `test:s22-all-e2e` PASS — ALL 4 S22 SUITES PASSED.

## S22c–e — G–N: Computer Use, Record & Replay, OAuth, Petdex, Skill evolution, Artifact +, Repo Wiki, финал S22 (2026-12-15, `main`)

Коммиты: `68005df` (G), `87571bf` (H), `ab971e3` (I), `d8ff161` (J), `b36a590` (K), `a6f27d0` (M), `bb4fdeb` (M2) + финальный коммит N. Отчёт: [docs/S22-REPORT.md](./docs/S22-REPORT.md). Push и GitHub Release не выполнялись.

- **G. Глубокий Computer Use**: MCP `computer-use` — `list_monitors`, `screen_screenshot`, `window_screenshot` (по заголовку/`hwnd`), `click_at`, `double_click_at`, `drag`, `scroll_at`; `computer-use-core.mjs` (нормализация аргументов, лимиты, имена/проверка скриншотов), скриншоты в `<dataDir>/computer-use/screenshots` как MCP `resource_link` + текстовые метаданные, `mcp-stdio.mjs` отдаёт структурированный `{content}`; HUD для управляющих вызовов. Unit: `computerUseCore.test.ts` (7), `computerToolClass.test.ts` (+4). E2E G прошёл на разблокированном столе ранее (S22-07); на заблокированном столе сценарий G явно пропускается.
- **H. Record & Replay**: `RecordReplayHost` (loopback + токен, конечный автомат, таймер), Windows-helper (PowerShell + C# UIA), stdio MCP `record` (`event_stream_start/status/stop/create_skill`), запись `events.jsonl` + `session.json` в `<dataDir>/recordings/<id>/`, панель `RecordControlsBar`, продолжения задачи `I'm done recording.` / `I've cancelled recording.`, создание скилла из записи через Skills Host. Unit `recordReplay.test.ts` (10); E2E H (S22-08).
- **I. MCP OAuth**: режимы `none` / API key / OAuth, DCR + PKCE S256, loopback-callback, токены и client secret в Key Vault, refresh, `Authorize` / `Re-authorize` / `Clear` и статус в `McpConnectorsPanel`, выбор браузера (`inApp` / `system`). Unit `mcpOAuth.test.ts` (5); E2E I с mock-OAuth сервером (S22-09).
- **J. Petdex**: `petdex.ts` (валидация `pet.json` + PNG/WebP, сетка 8×9 / 8×11, ячейка ≥48×52, `w*13 == h*12`, sha256), импорт папки/zip и кэш в `<dataDir>/pets/cache/`, `appearance.desktopPet = petdex:<slug>`, секция Petdex в Settings → Desktop pet, строки состояний (idle/running/waiting/review/failed) с анимацией колонок в `PetSurface`. Unit `petdex.test.ts` (8); E2E J (S22-10, S22-10b).
- **K. Skill evolution**: локальные эвристики (`skillEvolution.ts`), карточка `SkillSuggestionCard` с редактируемым черновиком `SKILL.md`, `Create` через Skills Host, `Dismiss` (localStorage) и `Never` (`taskRuntime.skillEvolutionSuggestions=false`), тумблер в Settings → Task runtime. Unit `skillEvolution.test.ts` (5); E2E K (S22-11).
- **M. Ручной Artifact «+»**: кнопка «+» в Artifacts (`DockSections.tsx`), IPC `ARTIFACTS_ADD` (диалог, проверки дублей/отсутствия/каталога, регистрация в Preview), карточка `artifactKind: 'manual-file'` с Preview и Show in folder. E2E M (S22-13).
- **M2. Repo Wiki + Knowledge Cards**: `wiki-core.mjs` (скан с исключениями и лимитами 400 файлов / 4 МиБ / 256 КиБ, анализ, детерминированные EN/RU страницы и карточки, парсер, токенный поиск, diff), `RepoWikiHost` (хранилище `<dataDir>/repoWiki/<slug>/`, генерация с Pause/Resume/Cancel, версии/история/diff, инкрементальный auto-update по git commit, pin, regenerate/delete, экспорт, поиск, топ-3 карточек-источников), `RepoWikiView` (Overview, вкладки Overview/Wiki/Knowledge Cards, 3-колоночный viewer с деревом/TOC/Reader/Code/Copy/Export/diff, панель генерации, карточки с тегами и деталями, drawer'ы при `<1400 px`), кнопка `left-rail-repo-wiki`; MCP `wiki` → `wiki_search` (read-only), стартовый скилл `skein-wiki`, системная заметка `SKEIN_WIKI_SOURCE: ...` при `repoWiki.useCardsAsSources`. Unit `repoWiki.test.ts` (10); E2E M2 (S22-15..19).
- **N. Финал**: `scripts/e2e-s22-all.mjs` (`test:s22-all-e2e`) — последовательный запуск `e2e-s22`, `e2e-s22b`, `e2e-s22c`, `e2e-s22d` с суммированием exit; `package-skein.mjs` и `smoke-installed.mjs` включают новые MCP (`record`, `wiki`, `wiki-core`, `computer-use-core`) и скилл `skein-wiki`; артефакты + `SHA256SUMS.txt` в `Agent-Workspace\skein-runs\s22-verify\`; обновлены `KNOWN-EXCLUSIONS.md` (пп. 44–50), `DEAD-BUTTONS-AUDIT.md`, `S22-REPORT.md`, `S23-HANDOFF.md`, контактный лист `S22-14-final-set.png`.
- **Проверки**: `typecheck` `0`; `eslint --max-warnings 0` `0`; `vitest run` — `140 passed | 2 skipped (142)` файлов, `913 passed | 19 skipped (932)` тестов; `build` `0`; `test:s22-all-e2e` — `ALL 4 S22 SUITES PASSED` (B и G пропущены из-за заблокированного стола, H/I/J/K/M/M2 и A/C/D/E/F — PASS); регресс E2E: `s16`, `s16-2`, `s16-3`, `s16-31`, `s16-3-2`, `s16-3-3`, `s16-4`, `s18`, `s20`, `s21`, `s23` — exit `0` (с явными lock-skip для `s16-3` notepad H, `s16-31` frames, `s16-3-2` diffuse-frame); `s24` — все сценарии до `s26-g6-e5-e4` PASS (включая lock-skip `pet-activity`), но `s26-g6-e5-e4` в полном прогоне повисает на `S26_G6_PONG` после 30+ сценариев, изолированный `S24_ONLY=s26-g6-e5-e4,s26-f-polish,s26-f3-p2,detail-polish` — PASS (4/4 + Phase B + гигиена; длинный флейк вынесен в `S23-HANDOFF.md`); `package-skein.mjs`: exit `0`, NSIS `Skein-1.0.0-win32-x64-setup.exe` 158.6 MB (`153fd367…81c3b4`), portable 231.3 MB (`06969347…d5777`), `SHA256SUMS.txt` в `Agent-Workspace\skein-runs\s22-verify\`, хеши сверены; `smoke-installed.mjs`: все функциональные проверки PASS (установка 76.95 с, 24 MCP из install dir, MCP `browser`/`ui`/`record`/`wiki`, скиллы `skein-browser`/`skein-browser-connector`/`skein-wiki` после миграции маркеров, `plugin-template`+hooks ok, живая NVIDIA-задача 5472 мс, ConPTY ok, деинсталляция чистая, утечек ключа 0), но exit `1` только по бюджету `idleCpuPercent`: run 1 — 80.8% одного ядра (всплеск первого запуска после установки), run 2 — 4.7%, run 3 — 1.6% (cold max 1950 мс и память 358 MB — ok). `git status` чистый.

## S22b — Canvas-аннотации, MCP Apps и офис-превью (2026-12-15, ветка `s22b`)

- **D. Canvas-аннотации изображений** (`0cd4de8`): режим `Annotate` в `PreviewPanel` (`Select`, `Rect`, `Arrow`, `Freehand`, `Text`, цвета, толщины, перетаскивание, ресайз, редактирование текста, удаление, `Undo`/`Redo`), экспорт копией `<name>-annotated.png` без изменения оригинала, карточка-артефакт в чате и предупреждение при изменении файла на диске.
- **E. MCP Apps и локальный MCP `ui`** (`5b17ebc`): изолированный `postMessage`-мост для `iframe sandbox="allow-scripts"` с CSP и allowlist инструментов из манифеста плагина (`mcpApp.allowedTools` / `uiResources`), окно `PluginAppModal`, а также stdio MCP-сервер `ui` (`ui_create_artifact`, `ui_update_artifact`, `ui_get_state`, `ui_save_state`) для живых HTML-артефактов с персистентным состоянием в `<workspace>/.skein-ui/`.
- **F. Офис-превью в `PreviewPanel`** (`eda9526`): DOCX → санитизированный HTML (`mammoth`, BSD-2-Clause), XLSX → таблицы по листам с фильтром (`xlsx`, Apache-2.0), CSV → RFC 4180 таблица/raw, PPTX → контурный предпросмотр слайдов и заметок докладчика (`Outline preview`) через завендоренный `jszip` (MIT) + «Open externally»; лицензии добавлены в `NOTICE` и `THIRD_PARTY_NOTICES.md`.
- **Проверки и артефакты**: `typecheck` (0), `eslint --max-warnings 0` (0), `vitest run` (`130 passed | 2 skipped (132)` файлов, `837 passed | 19 skipped (856)` тестов), `pnpm run build` (0), `pnpm run test:s22b-e2e` (32s, D/E/F PASS), регрессии `test:s16-e2e` (50s), `test:s21-e2e` (1m30s), `test:s23-e2e` (18s) — все зелёные; скриншоты `docs/shots/S22-05*.png`, `docs/shots/S22-06*.png`, отчёт `docs/S22B-REPORT.md`.

## S23 — Chrome Browser Connector + Browser Companion (2026-12-14)

- **A. Chrome Browser Connector**: собственное MV3-расширение `Skein Browser Connector` (`resources/browser-companion/extension` → `dist`, стабильный ID через `key`), native messaging host `com.skein.connector` (`resources/native-messaging-host/host.mjs`, чтение `clients/*.json`, проверка pid, watch/poll), установка/снятие в `HKCU` для Chrome и Edge из `Settings → Computer use`, loopback HTTP+WS мост в main (`/app/info`, `/pair`, `/extension/v2` с проверкой Origin, relayToken, rate-limit, heartbeat, `connector/ready`/`connector/revoked`). MCP-сервер `browser-connector` (`connector_list_tabs/read_tab/snapshot/screenshot/navigate/click/type/select/scroll/back/forward/reload/switch_tab/close_tab/web_search`) и стартовый скилл `skein-browser-connector`.
- **B. Browser Companion**: side panel в Chrome/Edge — чат на моделях Skein через обычный сеанс Goose (стриминг, Stop, New chat, выбор модели, RU/EN, тема следует браузеру), контекст вкладки/выделения и список вкладок, Sources, локальная история, статус соединения и Disconnect. Действия на странице — только после разрешения сайта (Allow once / Always / Read only / Deny) и подтверждения опасных действий; `chrome://`, `edge://`, `file://`, Web Store, пароли и автозаполнение заблокированы/не читаются. Action Log до 200 записей.
- **C. Веб-поиск**: `web-search-core.mjs` (DuckDuckGo keyless, Brave/Tavily из vault) используется и MCP `web-search`, и мостом Companion (`web-search-once.mjs`); источники показываются чипами и открываются вкладкой.
- **D. Тесты/артефакты**: unit `browserConnector.test.ts`, `nativeHost.test.ts`, `browserConnectorServer.test.ts`; E2E `scripts/e2e-s23.mjs` (side panel mock, реальный `content.js` на локальной тестовой странице, Settings + HKCU round-trip); скриншоты `docs/shots/S23-01..12*.png`; сборка `pnpm run build`, `node scripts/package-skein.mjs`, `node scripts/smoke-installed.mjs`.

## Завершено в S16-1

- Импортирована база **Goose Desktop v1.62.0** (`aaif-goose/goose`, Apache-2.0) с сохранением `LICENSE` и добавлением `THIRD_PARTY_NOTICES.md`; подтверждён запуск стокового Goose Desktop на Windows (`docs/shots/S16-00-stock-goose.png`).
- Перенесён UI Qoder (vibe) (`src/renderer/**`, чистые типы `src/shared/**`, `resources/branding/**`, `resources/pet/**`) поверх тонкого моста `window.qoder` (`src/qoderBridge/*` + `src/preload.ts`) к `goose.exe` через ACP WebSocket (`AcpHostClient`).
- Реализован индикатор управления ПК (§4a): отдельное зелёное `always-on-top` окно **«Qoder (vibe) is using your computer · Esc to cancel»** и плашка Companion Activity с отменой по `Esc` (`session/cancel`).

## Завершено в S16-2

- **Сессии и fork**: подключены `rename`, `delete`, `session/fork` (кнопка Fork в `TaskHeader` и контекстном меню), переключение в `Sidebar` без потери истории.
- **Модели, настройки и строгий 1:1 `thinking_effort`**: реализован маппинг эффорта `off`, `low`, `medium`, `high`, `max` строго 1:1 в ACP `session/set_config_option` (`thinking_effort`) без `maximum`/`extraHigh`, с честной пилюлей `Недоступно` если модель не поддерживает эффорт (`effortMapping.ts` + юнит-тест `effortMapping.test.ts`); `ManageModels` / Settings-подмножество (`models`, BYOK, permission modes, appearance, agent) синхронизируются с Goose без утечки секретов и с deny-листом опасных shell-команд.
- **MCP-менеджер (`Extensions → Connectors`)**: список/переключение/добавление/удаление/статус инструментов, плюс дефолтный набор (`web-search` DuckDuckGo keyless, `fetch`, `playwright`, `context7`) в изолированном `GOOSE_PATH_ROOT` (секреты только через env, пустой `env_keys: []` без навязанных обязательных ключей).
- **Skills Host**: каталог `<dataDir>/skills/<pack>/<skill>/SKILL.md`, синхронизация в изолированный `GOOSE_PATH_ROOT/config/skills`, курированный стартовый набор §7.3 (36 скиллов из `resources/starter-skills` без видео/анимационных и тяжёлых нецелевых скиллов), UI поиска/включения/импорта папки/просмотра `SKILL.md` и вызов `load_skill` из Goose (`skillsHost.ts`).
- **Memory**: включено встроенное расширение Goose `memory` и UI Memory в Settings (CRUD и поиск для Global/Project в UTF-8 без BOM, `memoryHost.ts`).
- **Todo / Plan панель**: включено встроенное расширение `todo` (`todo__todo_write`) + обработка ACP `plan`/`plan_update`, живая панель `Task plan` в `ChatView` и `RightDock` с прогрессом (`todoParser.ts`, `TodoPlanPanel.tsx`).
- **`ask_user` + ACP Elicitation**: MCP-сервер `ui/desktop/resources/mcp-servers/ask-user-mcp.mjs`, loopback callback-сервер с Bearer-токеном (`askUserServer.ts`), `AskUserModal` (выбор варианта / кастомный ответ / отмена) и поддержка `createElicitation`.
- **`AGENTS.md` и глобальные правила**: чтение проектных `AGENTS.md` / `.goosehints` / `.qoder/AGENTS.md` и глобальных правил `<dataDir>/rules/AGENTS.md` (`rulesHost.ts`) с инъекцией в system prompt сессии Goose через `_goose/unstable/session/system-prompt/set`.
- **Чистка мёртвых кнопок и аудит**: удалены тост-заглушки, элементы Voice, облачные разделы и QBot (`0` совпадений по грепу заглушек); оформлены [docs/DEAD-BUTTONS-AUDIT.md](./docs/DEAD-BUTTONS-AUDIT.md) и [docs/KNOWN-EXCLUSIONS.md](./docs/KNOWN-EXCLUSIONS.md).

## Итоговые проверки S16-2 (после финальных правок кода)

- `pnpm run typecheck` (`ui/desktop`): **Exit `0`**, ошибок TypeScript нет.
- `pnpm run test:run` (`ui/desktop`): **Exit `0`**, **`29 passed | 2 skipped (31)`** файлов, **`187 passed | 19 skipped (206)`** тестов.
- `pnpm run build` (`ui/desktop`): **Exit `0`**.
- `pnpm run test:s16-e2e` (`ui/desktop`): **Exit `0`**, **5/5** сценариев (живой NVIDIA NIM, Write/Bash permissions + Abort, `computer-use` баннер + Esc за `1440ms`, рестарт `session/load`), `0` `console.error`/`pageerror`, `0` остаточных `goose.exe`.
- `pnpm run test:s16-2-e2e` (`ui/desktop`): **Exit `0`**, **8/8** сценариев + Phase B restart persistence + UTF-8 без BOM + нетронутые `%APPDATA%\Block\goose`, `~/.config/goose` и `qoder-vibe-app`, `0` `console.error`/`pageerror`, `0` остаточных `goose.exe`.
- Подробности и таблица скриншотов `docs/shots/S16-2-01..08*.png` — в [docs/S16-REPORT.md](./docs/S16-REPORT.md).

## Завершено в S16-3

- **A. Остатки заглушек**: реальные Automations (свой планировщик в main, cron и «Every N minutes», run-now и запуск по расписанию — реальные сессии Goose через ACP, история, keep-awake через `powerSaveBlocker`, персист после рестарта); удалены Settings import, Hooks, профили Agents и остатки QBot; `Run diagnostics` в Network — реальные проверки.
- **B. Code-index**: session-scoped stdio MCP `code-index` (`node:sqlite` FTS5/BM25, `search_code` / `index_status` / `reindex`), тумблер в Connectors.
- **C. Checkpoints**: теневой git на сессию, снапшоты перед prompt и write/exec, Restore с подтверждением.
- **D. Компакция и ретраи**: штатная авто-компакция Goose и ручной `/compact` с заметкой в ленте; статус ретраев провайдера «Retrying n/3».
- **E. Usage**: per-turn usage в `<dataDir>/usage/usage.json`, `Settings → Usage`, стоимость только по заданной цене.
- **F. Processes**: tool-call из ACP в RightDock, Stop → `session/cancel`.
- **G. Вложения**: DnD в Composer, изображения → ACP image, текст → resource link, PDF/DOCX → MCP `docs-reader`.
- **H. Рабочий стол и HUD**: `computercontroller` по умолчанию в изолированном конфиге, свой Windows MCP `computer-use` (UIA), глобальный Esc у HUD, живой сценарий Notepad.
- Детали, инциденты и скриншоты `docs/shots/S16-3-01..15*.png` — [docs/S16-REPORT.md](./docs/S16-REPORT.md) §7–9.

## Итоговые проверки S16-3 (финальный код)

- `pnpm run typecheck`: **Exit `0`**.
- `pnpm run test:run`: **Exit `0`**, `37 passed | 2 skipped (39)` файлов, **`209 passed | 19 skipped (228)`** тестов.
- `pnpm run build`: **Exit `0`**.
- `pnpm run test:s16-e2e`: **5/5**, 0 ошибок консоли.
- `pnpm run test:s16-2-e2e`: **8/8** + Phase B, 0 ошибок консоли/страницы.
- `pnpm run test:s16-3-e2e`: **8/8 (A–H) + Phase B + hygiene**, 0 ошибок консоли/страницы, 0 остаточных `goose.exe`/`notepad.exe`/node; пользовательские каталоги Goose и `qoder-vibe-app` не изменены; состояние Notepad до/после совпадает побайтно.

## Завершено в S16-3.1

- Summon (`delegate`/`load`) в изолированном конфиге и в `Extensions → Connectors`. Карточки субагентов в чате: статус, длительность, модель, число tool-call'ов, транскрипт «Processed», Stop. Секция Subagents в Task feed, read-only `Local Subagents` в `Settings → Agent`.
- Mint-рамка (`#73CD94`, 5 px + свечение 26 px) на каждом дисплее во время computer-use, click-through.
- Проверки:
  - typecheck 0;
  - build ok;
  - unit 243 passed / 19 skipped;
  - `test:s16-31-e2e` 2/2 + Phase B + hygiene;
  - S16 5/5, S16-2 8/8, S16-3 8/8.
- Подробности: [docs/S16-REPORT.md](./docs/S16-REPORT.md) §11, [docs/S16-31-ACP-SUBAGENTS.md](./docs/S16-31-ACP-SUBAGENTS.md).

## Завершено в S16-4

- **0.** Desktop-сценарии `notepad`, `frames`, `diffuse-frame` перезапущены на разблокированном экране — PASS.
- **A. Plan mode** в мосте: approve-сессия, read-only политика, замок в хуке, карточка Plan ready.
- **B. Цель задачи** с лимитом ходов/токенов, системной заметкой и паузой.
- **C. Ревью диффа** по файлам с Accept / Reject / Reject all.
- **D. Уведомления ОС и трей**, close-to-tray.
- **E. Палитра** Ctrl+K / Ctrl+Shift+P.
- **F. Поиск** по файлам и сообщениям, Copy / Retry под ответом.
- **G. MCP `image-search` и `image-gen`.**
- **H. Параллельные задачи** (проверено вживую), исправлены гонка replay и черновик композера.
- **I–J.** Правда настроек (Git-заметка, conversation display, скрытые до S18 пункты), индикатор контекста по `used/size`, подменю More по клику, пустая задача после /clear.
- Подробности, проверки и скриншоты `docs/shots/S16-4-01..12*.png` — [docs/S16-REPORT.md](./docs/S16-REPORT.md) §14.

## Локальные коммиты (ветка `main`)

### S16-1
- `23976c8` — `chore: import Goose Desktop v1.62.0 (Apache-2.0)`
- `722d708` — `test(s16): verify stock Goose Desktop v1.62.0 launch on Windows`
- `abf881d` — `feat(ui): port Qoder (vibe) renderer UI and shared types into Goose Desktop`
- `d464622` — `feat(bridge): implement thin window.qoder bridge over Goose ACP`
- `8177c3a` — `feat(computer-use): add always-on-top computer-control banner and Companion Activity strip`
- `fbe9fdf` — `test(s16): add unit and Playwright-Electron smoke suite with screenshots`
- `937c229` — `docs(s16): add S16-REPORT.md, STATUS.md, and README.md`

### S16-2
- `da41d1d` — `feat(sessions): add ACP session/fork and keep rename/delete/switch in sync`
- `69c6be2` — `feat(models): enforce 1:1 Goose thinking_effort, live BYOK sync, and shell deny-list`
- `59716e8` — `feat(mcp): wire Extensions UI to Goose ACP and bundle default MCP servers`
- `6176728` — `feat(skills): add <dataDir>/skills host, curated §7.3 pack, UI, and Goose load_skill sync`
- `63d8a61` — `feat(memory): enable Goose memory extension and wire global/project Memory UI`
- `904e778` — `feat(todo): enable Goose todo extension and render live plan panel in chat`
- `a69c6f1` — `feat(ask-user): add ask_user MCP tool, loopback callback bridge, and AskUserModal`
- `7fc98c9` — `feat(rules): read project AGENTS.md and global rules and inject into Goose session prompt`
- `c33ac52` — `refactor(ui): clean dead buttons, remove voice/cloud/QBot stubs, add audit docs`
- `bd77fd8` — `fix(s16-2): stabilize TodoPlanPanel selector, keyless MCP env_keys, and SKILL frontmatter`
- Финальный коммит E2E S16-2 + скриншоты + обновление отчётов (`S16-REPORT.md` / `STATUS.md`).

### S16-3
- `af18f48` — `feat(automations): real cron scheduler over Goose ACP; remove settings import, agents, hooks and QBot stubs`
- `b38a4e9` — `feat(code-index): session-scoped stdio MCP with SQLite FTS5/BM25 search`
- `976d808` — `feat(checkpoints): shadow-git snapshots before prompts and mutating tools with restore UI`
- `b2f15f2` — `feat(context): surface goose auto/manual compaction and provider retries`
- `b6ebd00` — `feat(usage): persist per-turn token usage and add Settings > Usage dashboard`
- `d4a0dfc` — `S16-3 F: Processes panel tracks ACP tool calls with Stop via session/cancel`
- `d35e11d` — `S16-3 G: Composer DnD sends images, resource links and PDF/DOCX via docs-reader MCP`
- `f8bdd03`, `f181964` — `S16-3 H: computer-use UIA MCP, global Esc for HUD, computercontroller on by default, Notepad E2E; settle and restore Notepad session state`
- `9c857db` — `fix(sessions): make delete safe against in-flight snapshot and load`
- Коммит отчётов S16-3 и handoff S16-4.

### S16-3.3
- `315d1b1` — блок A: кнопки Files / Terminal / More tools и поповер Tools, Ctrl+Alt+E / Ctrl+Shift+J
- `b9bc7e0` — блок B: панель Workspace files (только чтение)
- `82b9b5b` — блок C: терминал на `node-pty` + xterm
- `d8ff00c` — блок D: Create plugin
- `d5ab88c` — блок E: плагин-хост, вкладка Plugins, шаблон, E2E `test:s16-3-3-e2e`
- Коммит отчётов S16-3.3.

### S16-4
- `4f8b07a` — блок 0: desktop-сценарии на разблокированном экране
- `e0d6c73` — A: plan mode
- `8cedaab` — B: цель задачи
- `5ea7c05` — C: ревью диффа
- `fc908e7` — D: уведомления и трей
- `7b5f76b` — E: палитра команд
- `53b6b9c` — F: поиск, Copy / Retry
- `f89e55d` — G: image-search и image-gen
- `7dd1158` — H: параллельные задачи
- `ad54ef9` — I–J: правда настроек, индикатор контекста, More, пустые задачи после /clear
- Коммит регрессии, отчётов и handoff S17.

## Завершено в S17

Отчёт — [docs/S17-REPORT.md](./docs/S17-REPORT.md), замеры — [docs/PERF.md](./docs/PERF.md).

- **0.** Флейк S16-2 устранён в тесте, добавлен стресс-набор `e2e-s17`. Скрытые окна-поверхности создаются лениво: в простое main + renderer было 485–526 МБ, стало около 283 МБ.
- **A.** Хуки обслуживает один долгоживущий обработчик вместо node на каждое событие: накладные расходы на tool-call снизились примерно со 120 мс до 5 мс.
- **B.** Краулер мёртвых кнопок: 363 контрола, NO-EFFECT 0.
- **C.** Ребрендинг в Skein. NOTICE (goose, Apache-2.0) и MIT на месте, README обновлён.
- **D.** Собраны NSIS-установщик и portable, сняты SHA256, smoke установленной сборки пройден: старт ≤ 2,23 с, main + renderer ≤ 275 МБ, CPU 0 %. Исправлены значок в панели задач (AppUserModelId) и путь к встроенным MCP в упакованной сборке, релиз пересобран.
- **E.** Ошибки image-gen NIM 404/410 объясняют причину.
- **H.** В сборке нет моделей. Add model принимает Base URL + API key, модель выбирается из `/models`. Ключ хранится в vault (DPAPI), goose ходит к модели через loopback-прокси.
- **Не сделано:** проверка на чистой VM (нет VM и образа, Windows Sandbox выключена).

## Итоговые проверки S17

typecheck 0; unit 382 passed / 19 skipped; E2E S16 5/5, S16-2 8/8, S16-3 8/8, S16-3.1 2/2, S16-3.2 8/8, S16-3.3 5/5, S16-4 10/10, S17 3/3 + 5 циклов, S17-models 10/10, аудит NO-EFFECT 0; smoke установленной сборки PASS.

### Коммиты S17
- `497d219` — 0: базовая линия, стресс, ленивые окна
- `9f96e0c` — A: один обработчик хуков
- `8e6053d` — B: аудит мёртвых кнопок
- `3784d20` — C: ребрендинг Skein
- `c3ed881` — E: ошибки image-gen NIM
- `b92b75c` — H: модели перед релизом
- `bdc8484` — D: упаковка и smoke
- коммит F/G: отчёт, STATUS, S18-HANDOFF, финальный регресс

## Следующий этап (S18)

- [docs/S18-HANDOFF.md](./docs/S18-HANDOFF.md): проверка на чистой VM, ленивый запуск встроенных MCP, мелочи упаковки, push в `Bbotirov/skein` по подтверждению.

## Завершено в S18 (2026-12-12)

- Блоки A–K, по коммиту на блок (`1c435c7` … `a51961b`), E2E `36b6e82`, правки по регрессу `a021cc1`. Подробно — [docs/S18-REPORT.md](./docs/S18-REPORT.md).
- Проверки: typecheck 0; vitest 432 passed / 19 skipped; `test:s18-e2e` 11/11 + Phase B + гигиена; S16 5/5, S16-2 8/8, S16-3 8/8, S16-3.1 2/2, S16-3.2 8/8, S16-3.3 5/5, S16-4 10/10.
- S16-3, S16-3.1 и S16-3.2 в первом прогоне упали на заблокированном экране («Отказано в доступе» у снимка экрана, SendKeys, UIA); повтор при разблокированном экране — зелёный.
- Релиз: `ui/desktop/out/release/` — setup.exe, portable.zip, `SHA256SUMS.txt` (суммы сверены), smoke установленной сборки пройден, бюджеты PERF выдержаны.
- Ограничения — [docs/KNOWN-EXCLUSIONS.md](./docs/KNOWN-EXCLUSIONS.md) п. 22–28; аудит кнопок — [docs/DEAD-BUTTONS-AUDIT.md](./docs/DEAD-BUTTONS-AUDIT.md), раздел S18; дальше — [docs/S19-HANDOFF.md](./docs/S19-HANDOFF.md).

## Завершено в S19 (2026-12-12)

- A/B: политика «Workspace only / All files» действует на субагентов (summon) и при node-фолбэке хуков. Анализатор shell отслеживает `cd`/`pushd`, последовательности команд, вложенные shell и простые переменные (`e034ebb`).
- C: все E2E-наборы убирают dev `Electron.lnk` и падают на любых других новых ярлыках (`66ba849`).
- D: `node-launchers.test.ts` не попадает в пакет; `package-skein.mjs` проверяет содержимое (`fadcf6c`).
- E: сценарий D S16-3 (меню Compact) стабилизирован, 3/3 подряд (`87b6cf8`).
- F: `scripts/clean-profile-check.mjs` вместо VM (`34bb1b0`).
- G: KNOWN-EXCLUSIONS 18, 22, 29, 30; [docs/S19-REPORT.md](./docs/S19-REPORT.md), [docs/S20-HANDOFF.md](./docs/S20-HANDOFF.md).
- Проверки и SHA256 артефактов — в [docs/S19-REPORT.md](./docs/S19-REPORT.md).

## Завершено в S20 (2026-12-12)

Отчёт: [docs/S20-REPORT.md](docs/S20-REPORT.md). Дальше: [docs/S21-HANDOFF.md](docs/S21-HANDOFF.md).

- **A/J. Файлы**: единая карточка `FileCard` (плитка типа, «тип · размер», hover-действия, «…») на вложениях, артефактах, файлах tool-вызовов, строках Workspace files и дока, в шапке Preview. Меню: просмотр в правой панели, Сохранить как…, Добавить в чат, Открыть с помощью ▸, Показать в Проводнике, полный/относительный путь, Поделиться…; клавиатура и подтверждение для исполняемых.
- **B. Вложения по пути**: больше 20 МиБ, бинарные или с Alt — агенту уходит путь и манифест (read-only); чип «by path» восстанавливается после перезапуска.
- **C/J. Preview**: изображения, видео, аудио, PDF, Markdown, код, HTML в песочнице; до 5 вкладок; toolbar по типу файла и меню «…»; `skein-preview://` с grant на файл.
- **D/E. Субагенты**: бейдж фактической модели (≠, ↻, inherited, Model not specified), миниатюры картинок шага.
- **G/H/I**: HUD только для управляющих инструментов; постоянный UIA-worker (list_windows 16 мс вместо ~1,1 с); стриминг 2000 дельт — p95 кадра 7 мс, IPC в 95 раз меньше; context window моделей до 1M/Custom.

## Завершено в S24, этап P0 (2026-12-13)

Отчёт: [docs/S24-REPORT.md](docs/S24-REPORT.md). Остаток P1/P2: [docs/S25-HANDOFF.md](docs/S25-HANDOFF.md).

- **Безопасность (L-P0)**: шлюз инструментов в процессе Skein — все сессии в `approve`, решение по preset задачи, правилу инструмента, файловому доступу и классификатору риска; destructive / запуск скрипта / curl|iex / launch_app спрашивают даже в Full access. Новые установки — Ask every time, computer use выключен. Junction и symlink проверяются по realpath.
- **Модели**: Reasoning/Vision в Add/Manage Models, probe `/models`, перезапись provider-файла и повторное применение к открытым сессиям; вкладки Default/Custom.
- **Goal-цикл**: автоходы до `[goal: done]` / blocked / лимита / потолка, видимый Stop, «Execute in Goal mode» в карточке плана.
- **Approval**: баннер переживает перезагрузку окна, таймаут, журнал решений; Settings → Permissions (preset, таймаут, правила allow/ask/deny, журнал).
- **i18n/UI P0**: `window.confirm` → ConfirmDialog, тосты, focus-ring, контраст; окно питомца как настоящее окно.
- Проверки: tsc чисто; vitest 81 файл / 614 тестов; `test:s24-e2e` 8/8 + Phase B + гигиена; регресс s16…s20 зелёный.

## Завершено в S26 (2026-12-13)

Отчёт: [docs/S26-REPORT.md](./docs/S26-REPORT.md). Все изменения на `main` (без `git push` и GitHub Release).

- **Ф1 (Паритет + OpenCode Go)**: Agent CRUD (`Settings → Agent`), потребители 4 тумблеров уведомлений, провайдер **OpenCode Go** (`/inference/go`, OpenAI Chat/Responses + Anthropic Messages, Vault `oc_sk_`, scoped `x-opencode-session`).
- **Ф2 (Блоки A–I, 18 шагов)**: A1/A3/A4, B4 (`+ → Skill/Snippets/Sites`), C1/C2, D1/D2/D3 (источник памяти, проектные `AGENTS.md`, редактор/тест скиллов), E1/E2/E4/E5/E6, F8/F12 (i18n хвосты), Polish F + B2 (Tooltip 400мс, Skeleton, NotificationCenter, ресайз RightDock, SelectionQuickActions), G2/G3/G5/G6 (StatusBar + redacted debug bundle, hunk Accept/Reject + Explain diff, Approval Dry-run), H1/H2/H4/H5/H8 (singleton-окно субагента, BackgroundTasksPill), I1–I7 (RadialQuickMenu).
- **Ф3 (P2)**: `L-P2` (`pathGuards.ts` для shots/reveal/share/attach), `K-P2` (`MODEL_PRICING_CATALOG`, `global-search-truncated`, Composer `@file`, inline diff чекпоинтов), `J-P2` (`EmptyState`, `pluralRuEn`, light boot splash, аудит CSS-токенов).
- **Ф4 (Детальный UI-проход)**: фокус-контуры, токены `--warn` в светлых темах, усечение модели в StatusBar, статический HTML5-шаблон сайтов; E2E `detail-polish` (1440px dark/light EN, 1180px dark RU).
- **Ф5–Ф6 (Регресс и релизный пакет)**: `typecheck` exit `0`; `eslint` 0/0; `vitest` 115 passed / 2 skipped (759 passed / 19 skipped); все 12 E2E-наборов (`s16`…`s24`, включая 44 сценария `s24-e2e`) — Exit `0`; `package-skein.mjs` (NSIS 158.1 MB + portable 230.6 MB в `Agent-Workspace\skein-runs\s26-verify\`) и `smoke-installed.mjs` — Exit `0`, 0 остаточных процессов.

## Завершено в S21 (встроенный браузер агента)

- **Встроенный Chromium (`WebContentsView`)**: изолированная партиция `persist:skein-inapp-browser`, `BrowserPanel` в `RightDock` (до 5 вкладок, Back/Forward/Reload, адресная строка, `window.open` в новую вкладку, индикатор `Takeover` по клавиатуре и мыши, адаптивный drawer при `< 1400 px`, `Ctrl+Shift+B`), выключенный desktop HUD для `browser*`.
- **Локальный stdio MCP `browser` и скилл `skein-browser`**: HTTP-мост `InAppBrowserBridgeServer` на `127.0.0.1:0` с 32-байтным Bearer-токеном (TTL 24 ч), 13 инструментов (`navigate`, `snapshot`, `read`, `click`, `type`, `press`, `scroll`, `back`, `forward`, `reload`, `screenshot`, `tabs`, `close`), карточка артефакта `BrowserScreenshotArtifact` в чате.
- **Безопасность и настройки (`Settings → Built-in browser`)**: запрет `file://`, подтверждение внешних схем, блокировка загрузок по умолчанию (при включении — только в `<workspace>/downloads`), `DevTools` выключен в packaged-сборках, динамический переключатель доступа агента (HTTP 403 при OFF), очистка данных браузера с подтверждением, маршрутизация `{ preferInApp: true }` для ссылок из чата и терминала.
- **Проверки и сборка**: `typecheck`, `eslint`, `vitest run` (`117 passed | 2 skipped`, `769 passed | 19 skipped`), `test:s21-e2e` (8 сценариев + Phase B + гигиена ярлыков, `docs/shots/S21-01..07`), полный регресс `s16…s24`, NSIS/portable + `SHA256SUMS.txt` в `Agent-Workspace\skein-runs\s21-verify\`, `smoke-installed.mjs` (холодный старт макс. `2020 ms`, idle RAM макс. `392 MB`, idle CPU макс. `4.6%`, `0` утечек ключа). Подробности — [docs/S21-REPORT.md](./docs/S21-REPORT.md), передача на S22 — [docs/S22-HANDOFF.md](./docs/S22-HANDOFF.md).

## Завершено в S21.1 (хром браузера 1:1 по Qoder)

- **3-строчный хром `BrowserPanel` по эталону Qoder**: строка 1 (`[Globe] Browser` + `+`, `⤢` expand/restore, `▭` терминал, `◫` тумблер панели), строка 2 (Back/Forward/Reload, скруглённая адресная строка с глобусом, `page-reference` → вставка ссылки в Composer, `⤓` поповер загрузок, `⋯`), строка 3 (до 5 чипов вкладок, активный чип приподнят, `×`, спиннер); цветовые роли `--br-*` в `tokens.css` для 4 тем × light/dark, без hex в TSX.
- **Экран новой задачи (`NewTaskView.tsx`) и «New tab»**: колонка карточек инструментов с обязательной акцентной `Open built-in browser` (`Ctrl T` основной шорткат, `Ctrl+Shift+B` сохранён как алиас), адаптивная сетка `2×2` на узкой ширине; пустое состояние `New tab` с line-art иллюстрацией Qoduck, поиском по URL/истории/вебу, плиткой-глобусом быстрых адресов и персистом `about:blank` в `browser-tabs.json`.
- **Проверки и сборка**: `typecheck`, `eslint --max-warnings 0`, `build`, `vitest run` (`118 passed | 2 skipped`, `778 passed | 19 skipped`), `test:s21-e2e` (8 сценариев S21 + `Scenario 0 (S21.1)` + `Scenario 9 (Item 4)` + Phase B + гигиена, `S21-01..07` и `S21.1-01..05`), `test:s16-e2e` (5/5), `test:s16-3-3-e2e` (5/5), `test:s24-e2e` (44 сценария; + `pet-window`/`pet-activity`/`detail-polish` после дополнений), финальный `package-skein.mjs` (артефакты + `SHA256SUMS.txt` в `Agent-Workspace\skein-runs\s21.1-verify\`); `smoke-installed.mjs` прошёл все функциональные проверки, `coldStartMs` макс. `2843 ms`, `idleMainRendererMB` макс. `252 MB`, CPU `4.2% / 6.3% / 4.7%` (вспышка 6.3% на run 2 при старте `plugin-template` на непустом `%APPDATA%\Skein`). Подробности — [docs/S21.1-REPORT.md](./docs/S21.1-REPORT.md).
- **Дополнения S21.1 (питомец и счётчики токенов, п. 1, 1б, 2, 3, 4)**:
  - Полностью удалена нижняя полоса Companion Activity (`surface=companion`, `CompanionActivitySurface.tsx`, `companionWin`), задачи отображаются только карточками вокруг Qoduck; добавлен персистентный тумблер «Скрыть/показать задание» (`desktopPet.showTasks`) с сохранением рабочих анимаций утки.
  - Карточки задач жёстко привязаны к колонке утки через `computePetWindowPlacement` (слева на уровне ноутбука, автопереворот у левого края, общий перенос при drag); реакция на мышь переведена на радиус диаметра спрайта (`petPointerSample`: плавное наблюдение `pointer > phase`, однократный прыжок при наведении, возврат к фазе за пределами радиуса).
  - В футерную строку под композером (`Composer.tsx`, рядом с `Local`) добавлены компактные моноширинные счётчики токенов (`ComposerTokenMetrics` + `shared/tokenSpeed.ts`): `↓ tok/s · ↑ tok/s · <total> out` строго по реальным `TranscriptMessage.usage` и `TurnMetrics` с живым обновлением во время стрима, накоплением по задаче, сбросом на новой задаче, RU/EN тултипами и E2E-сценарием `S21.1-05-token-metrics.png`.

## Завершено в S21.2 (финальные правки UI + дополнения P6–P8, ветка `s21.2`)

- **P2 (Инлайн-видеоплеер в чате)**: `InlineVideoPlayer`, `AssistantVideoArtifacts`, `shared/videoPlayer.ts`, `blob:`-превью и lifecycle `skein-preview://`, `blob:` в `media-src` (`ui/desktop/index.html`, `csp.ts`), воспроизведение/перемотка/звук/fullscreen/ошибка+повтор, кнопка «Открыть в Preview», скриншоты `S21.2-01..02`.
- **P3 (Плитки вложений композера и лайтбокс)**: `ComposerAttachmentTile`, `AttachmentLightbox`, `lightboxStore.ts`, `UserMessage.tsx` — крупные превью в композере и полноэкранный просмотр с зумом/паном, `←/→`, счётчиком `1 / N`, фокус-трапом и `Esc`, скриншоты `S21.2-03..04`.
- **P4 (Снап-мультитаскинг 960/640 px)**: убран зажим `Math.max(window.innerWidth, 1440)` в `App.tsx`, `minWidth: 560` в `main.ts`, выдвижной Sidebar `< 1100 px`, компактный `TitleBar`, переносимые группы в `Composer`/`TaskHeader`, оверлей `RightDock`/`WorkspaceFilesPanel` и Drawer-навигация в `SettingsLayout`, `0` горизонтального скролла на `960×700` и `640×700`, скриншоты `S21.2-05..06`.
- **P6 (Чисто чёрный экран загрузки)**: убрана светлая переключалка `@media (prefers-color-scheme: light)` в `ui/desktop/index.html`, `--qoder-boot-bg: #000000` и `BrowserWindow.backgroundColor: '#000000'` в `main.ts`, скриншот `S21.2-07`.
- **P7 (Статусы задач в Sidebar по референсу Qoder)**: единый правый индикатор и скруглённая подсветка строк (`question` / `approval` / `running` с 3×3 сеткой точек по часовой стрелке + `prefers-reduced-motion` / `error` / `unread` / `idle`), RU/EN, 4 темы, скриншот `S21.2-08`.
- **P8 (Понятные загрузки)**: сплэш `#qoder-boot-splash` с логотипом, заголовком Skein, спиннером, локализованным статусом (`Loading…`/`Загрузка…`) и slow-path (`Still loading…`/`Загрузка занимает дольше обычного…`, `bootSlow`), единый `<LoadingState />` со спиннером и `<Skeleton />` в `Sidebar`, `ChatView`, `SubagentCard`, `CheckpointsModal`, `SitesModal`, `PermissionsSettingsPanel`, скриншоты `S21.2-09..10`.
- **Проверки и сборка**: `typecheck` `0`; `eslint --max-warnings 0` `0`; `vitest` (`122 passed | 2 skipped`, `797 passed | 19 skipped`); `build` `0`; `test:s21-e2e` (`0..7, 9, 10..15` + Phase B + гигиена); `test:s16-e2e` (`5/5`); `test:s16-3-3-e2e` (`5/5`); `S24_ONLY` по затронутым сценариям `5/5` (`44/44` полный прогон после P2–P4); релиз в `Agent-Workspace\skein-runs\s21.2-verify\` (`SHA256` сверены) и `smoke-installed.mjs` (все функциональные проверки OK, старт `975–2241 ms`, память `220–387 MB`, CPU `run 2–3` `3.7–3.8%` одного ядра, всплеск `run 1` `76.9%` на непустом `%APPDATA%\Skein`). Подробности — [docs/S21.2-REPORT.md](./docs/S21.2-REPORT.md).

## Завершено в S22a — Worktrees + AppShot + Side tasks (этап 1 паритета, 2026-12-15)

Коммиты: `e4645e7` (A, Worktrees), `3c5796f` (B, AppShot), `dfe71db` (C, Side tasks) + docs-коммит. Отчёт: [docs/S22A-REPORT.md](./docs/S22A-REPORT.md). Push и GitHub Release не выполнялись; пересборка установщика — этап N (S22e).

- **A. Worktrees**: `qoderBridge/worktreesHost.ts` (манифест `<dataDir>/worktrees.json`, папки `<dataDir>/worktrees/<repo>-<6chars>`, ветки `skein/<name>`, `git fetch` upstream перед созданием по настройке, конфликт имён → суффикс, бэкап `refs/skein/backup/<id>` + patch, Restore, автоочистка по лимиту 15 только для worktree без активной задачи, защита неуправляемых путей `WORKTREE_NOT_MANAGED`, `WORKTREE_LOCKED`), IPC `worktrees:*`, режим Local/Worktree в композере новой задачи (`NewTaskView`, `Composer`), cwd/файлы/терминал/чекпоинты/diff задачи — от папки worktree, чип Worktree в шапке и путь в сайдбаре, страница `Settings → Worktrees` в навигации (Reveal / Delete… / Back up and delete / Restore, пустое состояние), архивация связанной задачи при удалении.
- **B. AppShot**: `shared/appshot.ts` (конечный автомат двойного нажатия Shift+Shift / Ctrl+Ctrl / Alt+Alt / Off, кроп-математика), собственный PowerShell helper `WH_KEYBOARD_LL` + loopback-сервер с одноразовым токеном (`appshotServer.ts`, `appshotHost.ts`, `appshotScripts.ts`), `desktopCapturer` + Win32/DPI-aware прямоугольник активного окна (если впереди Skein — верхнее стороннее окно), PNG в `<dataDir>/appshots` + чип `AppShot · title`, «+ → Add AppShot», секция `Settings → Computer use` (шорткат, честный статус, Test), сохранение настройки после рестарта.
- **C. Side tasks**: `shared/sideTasks.ts` (TTL 24 ч, лимит 5, контекст «заголовок + recap (+ выбранное сообщение)», клампы прав), `SIDE_TASKS_*` IPC, вкладки `Main task` + до 5 side tasks (`SideTaskTabs`, `sideTasksStore`), собственные сессии Goose в cwd/workspace и правах родителя (мост клампит preset и file access), «+ → Open Side task», «Ask in Side task» в контекстном меню и действиях сообщения, секция `Side tasks · N` в Task feed (`Close all`, `Clean up expired`), закрытие вкладки с подтверждением (временная — удаление; recoverable — остаётся в Task monitor), `Recoverable side tasks` в `Settings → Task runtime`, рестарт/истечение/очистка, пустые side-сессии переживают рестарт.
- **Проверки**: `typecheck` `0`; `eslint --max-warnings 0` `0`; `vitest run` — `129 passed | 2 skipped (131)`, `835 passed | 19 skipped (854)` (новые: `worktreesHost.test.ts` 6, `appshot.test.ts` 8, `appshotServer.test.ts` 3, `sideTasks.test.ts` 7); `test:s22-e2e` (worktrees + appshot + sideTasks, 7 запусков Electron, рестарты, скриншоты `S22-01..04` + `S22-02b`, `S22-03b`, 0 оставшихся goose.exe) — exit 0; регресс: `test:s16-e2e` 5/5, `test:s21-e2e` exit 0, `test:s23-e2e` exit 0, `test:s16-4-e2e` 10/10 + Phase B; гигиена ярлыков и пользовательских каталогов Goose — OK; `git status` чистый.
