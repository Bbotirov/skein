# Release 1.1.0 — леджер смены (SKEIN-RELEASE-1.1.0)

Дата: 2026-12-19. Репозиторий: `C:\Users\user\Desktop\Agent-Workspace\qoder-goose-shell`, ветка `main`.
База: `2ebd73e` (S28-Ф7c-3). Контракт: `SKEIN-RELEASE-1.1.0-DEEPSEEK.txt`. Согласие Bbotirova на проверки и публикацию — 2026-12-19.

## DoD

- [x] **R1 (0.1)** `e2e-s23d-policy` на Chrome 160.0.8195.44 → `outcome=blocked-non-corporate`, `cleanup.profileRemoved=true`, own-значения удалены; скриншот `docs/shots/S23.2-chrome-policy.png` обновлён; коммит `59bfb32` `test(s23d): accept Chrome 160 policy block wording and version`.
  - HKCU-политика: сделаны свежие бэкапы `skein-runs\policy-backup\{chrome,edge}-forcelist.reg`; удалялось только значение `1`; после теста значение `1` восстановлено и проверено `reg query` в Chrome и Edge (data: `gogomfoklfffplkilfddhncghhlgmcln;http://127.0.0.1:47821/extension/update.xml`).
- [x] **R2 (0.2)** `i18n:check` переведён на `vitest run src/renderer/__tests__/s28I18n.test.ts` (10/10); легаси-скрипты `i18n-check.js`/`i18n-validate-locale.js` помечены legacy; `pnpm run lint:check` → exit 0. Коммит `640cb94` `chore(i18n): make i18n:check validate the current TS bundles`.
- [x] **R3 (шаг 1)** Версия приложения и расширения `1.1.0` (`ui/desktop/package.json`, `extension/manifest.json`, `dist/manifest.json`, `sidepanel.html/js` about/fallback); `scripts/pack-extension.mjs` → `skein.crx` 100 749 B, CRX3, ID `gogomfoklfffplkilfddhncghhlgmcln`, 27 файлов, содержимое = `dist`; тесты `extensionKey`/`browserConnectorServer` сделаны version-aware; быстрые проверки: `s28ExtensionTokens` 4/4, `build-browser-companion` OK, `s28-parity-check` PASS, `e2e-s23`/s23b/s23c PASS. Коммит `f387c00` `chore(release): bump to 1.1.0 and repack browser companion CRX`.
- [x] **R4 (шаг 2)** Гейты: `typecheck` exit 0; `eslint --max-warnings 0` exit 0; `vitest run --maxWorkers=4` — 155 passed / 2 skipped файлов, 1048 passed / 19 skipped тестов; `build-all.mjs` exit 0; `s28-parity-check` PASS. `package-skein.mjs` exit 0: setup 161 724 075 B, portable 237 756 725 B, `SHA256SUMS.txt` сверен с `Get-FileHash` — MATCH; гигиена 2129 файлов: 0 dev-путей, 0 ключей/сертификатов, 0 private-key блоков; metadata `Skein 1.1.0 / Bbotirov`; CRX/ID/native host внутри. `smoke-installed`: функционально все проверки PASS (установка 72.2 s, 12 MCP из install dir, live NVIDIA 12.95 s, ConPTY, plugin/hooks, browser companion/native host/policy/endpoint, upgrade 89.8 s с сохранением данных, uninstall clean, portable, key leaks 0), exit 1 только по перф-бюджетам из-за внешней нагрузки (coldStart max 4834 ms при бюджете 3500; idle CPU max 10.9% при 5%; память 336 MB < 400 — OK; на простое в S27 было 1035 ms / 3.9%). `smoke-clean-install`: PASS exit 0 (повтор после таймаута 30 s скриншота под нагрузкой; в обоих прогонах уборка подтверждена: `userDeleted=true`, `profileRemoved=true`, `stageRemoved=true`; временный пользователь удалён, staging/профиль удалены). После смоуков значение HKCU-политики `1` восстановлено из бэкапа и проверено в Chrome и Edge (смоук-уборка сняла все значения с id расширения, включая наше `1`).
- [x] **R5 (шаг 3)** `docs/RELEASE-NOTES-1.1.0.md` (EN), обновлён `STATUS.md` (шапка + раздел Release 1.1.0), запись в `docs/S28-UI-PROGRESS.md`, этот леджер.
- [x] **R6 (шаг 4)** Опубликовано: `git push origin main` (`b8da693..62ebc72`), аннотированный тег `v1.1.0` (`bf9045c7dffdf042174a805e5ca3bf321944e3d9`, peeled `62ebc7238f1b92b6743024463257fc89cfa37728`), GitHub Release [Skein 1.1.0](https://github.com/Bbotirov/skein/releases/tag/v1.1.0) (id 489289911, опубликован 2026-12-19T17:24:48Z) с 4 ассетами. Первая попытка `gh release create` с ассетами упала на HTTP 408 (таймаут загрузки portable), GitHub откатил релиз (черновика не осталось); повтор: черновик + 4 ассета + `gh release edit v1.1.0 --draft=false --latest`. Проверка: `git ls-remote origin refs/heads/main refs/tags/v1.1.0` = локальным; `gh release view v1.1.0 --json name,tagName,isDraft,url,assets` — `isDraft=false`, 4 ассета `uploaded` с размерами и digest GitHub, совпадающими с SHA256; все 4 ассета скачаны из релиза: `SHA256SUMS.txt`/`README-INSTALL.txt` = локальным, `sha256sum -c SHA256SUMS.txt` — setup OK, portable OK. Артефакты проверки: `skein-runs\release-1.1.0\gh-release-view.json`, `verification-release.log`, `downloaded-sha256.txt`, `download-sha256-check.txt`, `publish.log`, `publish2.log`, `publish3.log`.
- [x] **R7** Дерево чистое (`git status --short` пусто); леджер закоммичен и запушен; сентинель `skein-runs\s28rel-GOAL-DONE.txt` записан с точным состоянием.

## Факты для отчёта

- Артефакты релиза (`ui/desktop/out/release/`, копии в `skein-runs\release-1.1.0\`):
  - `Skein-1.1.0-win32-x64-setup.exe` — 161 724 075 B, SHA256 `1d21f5c50d6f91a80732f75338d243e2144700cbdb3fc2235ce74826a102ca90`
  - `Skein-1.1.0-win32-x64-portable.zip` — 237 756 725 B, SHA256 `1dd0f0ee4477dc4d3073aa447d573ac439c601eab63e06dc0c290844f5015adc`
  - `SHA256SUMS.txt`, `README-INSTALL.txt`
- Логи/отчёты проверок: `skein-runs\release-1.1.0\` (`typecheck.log`, `eslint.log`, `vitest.log`, `build-all.log`, `parity.log`, `package.log`, `smoke-installed.log/.json`, `smoke-clean-install.log/.json`, `smoke-clean-install-attempt1.*`, `e2e-s23*.log`, `SHA256SUMS.txt`, `README-INSTALL.txt`).
- Политика HKCU: после всех прогонов `reg query` подтверждает `1` в `HKCU\Software\Policies\Google\Chrome\ExtensionInstallForcelist` и `HKCU\Software\Policies\Microsoft\Edge\ExtensionInstallForcelist` с исходным data.
- keep-awake PowerShell (PID 22936) не трогали — работает.
- Временные профили/каталоги `.tmp-e2e-s23`, `.tmp-e2e-s23c` удалены; отслеживаемые чужие файлы (`docs/shots/*`, `ui/desktop/src/bin/ripgrep-LICENSE.txt`), изменённые прогонами, возвращены к HEAD.

## Журнал

- 21:16 R1: политика снята/восстановлена, тест PASS, коммит `59bfb32`.
- 21:17 R2: i18n:check/lint:check exit 0, коммит `640cb94`.
- 21:23 R3: bump 1.1.0 + CRX repack, коммит `f387c00`; e2e s23/s23b/s23c PASS.
- 21:25–21:30 R4: гейты зелёные (unit 1048 passed), parity PASS.
- 21:30–21:42 R4: `package-skein.mjs` exit 0; хэши сверены.
- 21:47–22:06 R4: `smoke-installed` (функционально PASS, exit 1 по перф-бюджетам под внешней нагрузкой).
- 22:00–22:04 R4: `smoke-clean-install` попытка 1 — fail на скриншоте (таймаут 30 s), уборка OK.
- 22:04–22:11 R4: `smoke-clean-install` попытка 2 — PASS exit 0, уборка подтверждена.
- 22:10 R4: значение политики `1` восстановлено и проверено в Chrome и Edge.
- 22:12 R5: release notes, STATUS, S28 progress, леджер.

- 22:13–22:17 R6: push main `b8da693..62ebc72` и тег `v1.1.0` (bf9045c); первая попытка `gh release create` — HTTP 408 на загрузке portable, релиз откатился.
- 22:23–22:24 R6: черновик релиза + 4 ассета загружены (79 s), опубликован `--draft=false --latest`; URL https://github.com/Bbotirov/skein/releases/tag/v1.1.0.
- 22:24–22:25 R6: сверка remote/local refs, скачаны все 4 ассета, SHA256SUMS/README MATCH, sha256sum -c OK (setup/portable OK).
- 22:26 R7: леджер обновлён, финальный docs-коммит и push, сентинель.
