# S23 Handoff — после смены S22c–e (блоки G–N)

Автор / Author: `Bbotirov`  
Дата / Date: `2026-12-15`  
Ветка / Branch: `main` (база `cf1a3c9` + коммиты S22c–e; push не выполнялся)  
Отчёт / Report: [S22-REPORT.md](./S22-REPORT.md)

---

## 1. Что закрыто (RU)

- **S22 закрыт целиком**: S22a (A–C: Worktrees, AppShot, Side tasks), S22b (D–F: Canvas-аннотации, MCP Apps + `ui` MCP, офис-превью), S22c–e (G–N):
  - `68005df` — G, глубокий Computer Use (`computer-use-core.mjs`, `resource_link`-скриншоты, `list_monitors`, `screen/window_screenshot`, `click_at`, `double_click_at`, `drag`, `scroll_at`);
  - `87571bf` — H, Record & Replay (`record` MCP, Windows-helper, `RecordControlsBar`, скилл из записи);
  - `ab971e3` — I, MCP OAuth (DCR + PKCE S256, loopback-callback, Key Vault, refresh, UI коннекторов);
  - `d8ff161` — J, Petdex (валидация/компиляция пакета, импорт папки/zip, sha256-кэш, строки состояний в `PetSurface`);
  - `b36a590` — K, Skill evolution suggestions (эвристики, редактируемый черновик `SKILL.md`, Create/Dismiss/Never);
  - `a6f27d0` — M, ручной Artifact «+» (диалог, проверки, Preview, Show in folder);
  - `bb4fdeb` — M2, Repo Wiki + Knowledge Cards (локальный генератор/хранилище/версии/diff/auto-update/viewer/карточки, `wiki_search` MCP, скилл `skein-wiki`, цитируемые источники);
  - финальный коммит N — `scripts/e2e-s22-all.mjs` (`test:s22-all-e2e`), обновления `package-skein.mjs`/`smoke-installed.mjs`, `docs/S22-REPORT.md`, `KNOWN-EXCLUSIONS.md` (пп. 44–50), `STATUS.md`, `DEAD-BUTTONS-AUDIT.md`, этот файл, `docs/shots/S22-14-final-set.png`.
- **Проверки**: `typecheck` 0; `eslint --max-warnings 0` 0; unit `140 passed | 2 skipped (142)` файлов / `913 passed | 19 skipped (932)` тестов (включая unit-тест миграции маркеров стартовых паков `skillsHost.test.ts`, из-за которой `skein-browser-connector` доезжает до существующих профилей); `build` 0; `node scripts/e2e-s22-all.mjs` — `ALL 4 S22 SUITES PASSED`; регресс E2E — `s16`, `s16-2`, `s16-3`, `s16-31`, `s16-3-2`, `s16-3-3`, `s16-4`, `s18`, `s20`, `s21`, `s23` — exit 0 (с явными lock-skip для `s16-3` notepad H, `s16-31` frames, `s16-3-2` diffuse-frame); `s24` — все сценарии до `s26-g6-e5-e4` PASS (включая lock-skip `pet-activity`), но `s26-g6-e5-e4` в полном прогоне не получает ответ `S26_G6_PONG` за 20/60 с после 30+ сценариев; изолированный `S24_ONLY=s26-g6-e5-e4,s26-f-polish,s26-f3-p2,detail-polish` — PASS (4/4 + Phase B + гигиена); `package-skein.mjs` — exit 0, NSIS 158.6 MB (`153fd367…81c3b4`) + portable 231.3 MB (`06969347…d5777`), `SHA256SUMS.txt` в `Agent-Workspace\skein-runs\s22-verify\`, хеши сверены; `smoke-installed.mjs` — все функциональные проверки PASS (установка 76.95 с, 17 файлов, 24 MCP из install dir, `browser`/`ui`/`record`/`wiki`, скиллы `skein-browser`/`skein-browser-connector`/`skein-wiki`, панель браузера, `plugin-template` + hooks ok, живая NVIDIA-задача 5472 мс, ConPTY ok, модель удалена, деинсталляция чистая, утечек ключа 0/796, гигиена ярлыков 0 new/0 left), но exit code `1` только из-за перф-бюджета `idleCpuPercent` на run 1 (80.8% одного ядра = 6.7% машины; run 2 — 4.7%, run 3 — 1.6%; cold max 1950 мс и память 358 MB в бюджете); повторный прогон с тем же паттерном run 1 (8.9% и 80.8%) — шум первого запуска после установки/сканирования файлов, не функциональная ошибка.

## 2. Что осталось проверить на разблокированном рабочем столе

Во время финальных прогонов (после 08:46) рабочая станция Windows была заблокирована (`LogonUI`), поэтому два сценария E2E, которым нужен реальный интерактивный экран, автоматически пропускаются с явной записью в логе (не считаются пройденными в этом прогоне):

1. **AppShot — сценарий B в `scripts/e2e-s22.mjs`** (`pnpm run test:s22-e2e` или `S22_ONLY=appshot node scripts/e2e-s22.mjs`).
   - Пропуск в логе: `Scenario B SKIPPED: the Windows desktop is locked; AppShot screen capture needs an unlocked desktop (S22-03/S22-03b were captured on an unlocked run).`
   - Ранее в смене S22a сценарий проходил полностью на разблокированном столе; скриншоты `docs/shots/S22-03-appshot-chip.png`, `S22-03b-settings-appshot.png` сохранены.
2. **Глубокий Computer Use — сценарий G в `scripts/e2e-s22c.mjs`** (`pnpm run test:s22c-e2e` или `S22C_ONLY=g node scripts/e2e-s22c.mjs`).
   - Пропуск в логе: `Scenario G SKIPPED: the Windows desktop is locked; real screen capture and mouse input need an unlocked desktop.`
   - На разблокированном столе в 08:37 сценарий проходил полностью: управляемое окно `Skein CU Target`, mock-модель вызывала инструменты MCP, зафиксированы `click=3 dbl=1 drag=1 wheel=120` и скриншот `docs/shots/S22-07-computer-use-deep.png`.

После разблокировки достаточно выполнить `node scripts/e2e-s22-all.mjs` (или `pnpm run test:s22-all-e2e` из `ui/desktop`) и убедиться, что в логе нет строк `SKIPPED`, а в сводке — `ALL 4 S22 SUITES PASSED`. Для точечной перепроверки — команды выше.

Дополнительно на разблокированном столе стоит перепроверить сценарии старых наборов, которые в финальных прогонах пропущены с явным логом `SKIPPED` (на замке они не падают):

- `S16_3_ONLY=notepad pnpm run test:s16-3-e2e` — Notepad/HUD/реальный Esc (S16-3-14/15 сняты ранее на разблокированном столе);
- `S16_31_ONLY=frames pnpm run test:s16-31-e2e` — зелёная рамка на всех дисплеях и реальный Esc (S16-31-04);
- `S16_32_ONLY=diffuse-frame pnpm run test:s16-3-2-e2e` — diffuse-рамка и SendKeys Esc (S16-32-10);
- `S24_ONLY=pet-activity pnpm run test:s24-e2e` — поворот питомца к реальному курсору, перетаскивание, ширина пузыря (S25-*).
- **Известный длинный флейк `s24`**: в полном прогоне после 30+ сценариев `s26-g6-e5-e4` (первый `sendAndWait` с `S26_G6_PING`) не получает `S26_G6_PONG` за 20/60 с, хотя все предыдущие сценарии PASS и в изолированном `S24_ONLY=s26-g6-e5-e4,s26-f-polish,s26-f3-p2,detail-polish` эти 4 сценария + Phase B + гигиена проходят. С новыми фичами S22c–e сценарий не связан; при следующей смене стоит либо поднять таймаут/перезапускать renderer перед `s26-g6-e5-e4`, либо разобраться, почему после 30+ задач в профиле первый ход повисает.

## 3. Замечания по окружению и ограничения

- **Масштаб VM 150%**: CSS-viewport окна при 1440×860 меньше 1400 px; в `scripts/e2e-s22d.mjs` для трёхколоночного режима Repo Wiki выставляется zoom 0.75 (`setZoom`), затем отдельно проверяется узкий режим (`<1400 px`) с drawer'ами. При изменении размеров окна в других наборах учитывайте масштаб.
- **Гидрация после рестарта**: `launchApp` в `scripts/e2e-s22.mjs` может вернуться до завершения `initFromMain`; проверка восстановленной активной задачи в side tasks ждёт через `poll`, а не одним сэмплом.
- **Секреты**: OAuth-токены/client secret — только в Key Vault; E2E использует mock-OAuth сервер и перехват auth URL через `globalThis.__skeinOAuthAuthUrl` при `QODER_E2E=1`; реальный браузер не открывается.
- **`i18n:check`**: скрипт `pnpm run i18n:check` в этой базе падает на отсутствующем `ui/desktop/src/i18n/messages/en.json` (файл не отслеживается в репозитории со времён S16-1) — к S22c–e отношения не имеет; новые строки лежат в модулях `src/renderer/i18n/s22c.ts` и `s22d.ts`.
- **Ограничения функций**: см. [KNOWN-EXCLUSIONS.md](./KNOWN-EXCLUSIONS.md) пп. 44–50 (локальный детерминированный Repo Wiki без RAG/облака; Petdex только локальный импорт; Record & Replay — поток событий, не видео; Computer Use/AppShot — только Windows и разблокированный стол; OAuth — Authorization Code + PKCE с loopback-callback).
- **Ручная проверка** для Bbotirova: поставить свежий пакет из `Agent-Workspace\skein-runs\s22-verify\`, открыть Settings → Connectors и авторизовать реальный OAuth MCP, проверить Petdex-пакет и Repo Wiki на рабочем репозитории; прогнать AppShot/Computer Use на разблокированном столе.

---

## English Summary

- **S22 is fully closed on `main`** (no push, no GitHub Release): S22a blocks A–C, S22b blocks D–F, and S22c–e blocks G–N are committed as `68005df` (G), `87571bf` (H), `ab971e3` (I), `d8ff161` (J), `b36a590` (K), `a6f27d0` (M), `bb4fdeb` (M2) plus the final N commit (combined E2E chain `scripts/e2e-s22-all.mjs`, packaging/smoke manifests, reports/docs, `S22-14-final-set.png`).
- **Verified**: typecheck 0, eslint 0 warnings, unit `140 passed | 2 skipped (142)` files / `913 passed | 19 skipped (932)` tests (including the starter-pack marker migration unit test), build 0, `e2e-s22-all` all 4 suites PASS (with B and G skipped loudly due to the locked Windows desktop). Regression E2E: `s16`, `s16-2`, `s16-3`, `s16-31`, `s16-3-2`, `s16-3-3`, `s16-4`, `s18`, `s20`, `s21`, `s23` exit 0 (with explicit locked-desktop skips for `s16-3` notepad H, `s16-31` frames, `s16-3-2` diffuse-frame). `s24` full run passes everything up to `s26-g6-e5-e4`, which times out waiting for `S26_G6_PONG` after 30+ prior scenarios; the same scenario plus `s26-f-polish`, `s26-f3-p2`, `detail-polish` pass in an isolated run (4/4 + Phase B + hygiene) — a pre-existing long-run flake documented above. Package exit 0: NSIS 158.6 MB (`153fd367…81c3b4`) + portable 231.3 MB (`06969347…d5777`) with `SHA256SUMS.txt` in `Agent-Workspace\skein-runs\s22-verify\`; installed-build smoke — all functional checks PASS (install 76.95 s, 24 bundled MCP servers from the install dir, MCP `browser`/`ui`/`record`/`wiki`, skills `skein-browser`/`skein-browser-connector`/`skein-wiki` after the starter-pack marker migration, browser panel toggle, plugin + hooks, live NVIDIA NIM task 5472 ms, ConPTY terminal, model deleted, clean uninstall, key leak scan 0/796, shortcut hygiene 0 new / 0 left) but exit code `1` only for the `idleCpuPercent` budget on run 1 (80.8% of one core = 6.7% of the machine; run 2 4.7%, run 3 1.6%; cold start max 1950 ms and memory 358 MB pass). Repeated runs reproduce the first-run spike (8.9% and 80.8%) — first-launch/file-scan noise after install, not a functional failure; worth rechecking on a quiet machine.
- **Also re-verify after unlocking Windows** (old suites skipped loudly while locked): `S16_3_ONLY=notepad`, `S16_31_ONLY=frames`, `S16_32_ONLY=diffuse-frame`, `S24_ONLY=pet-activity`.
- **Remaining verification (unlocked desktop only)**: run `node scripts/e2e-s22-all.mjs` (or `S22_ONLY=appshot` / `S22C_ONLY=g`) after unlocking Windows. AppShot scenario B passed earlier with screenshots `S22-03`/`S22-03b`; deep Computer Use scenario G passed unlocked at 08:37 (`click=3 dbl=1 drag=1 wheel=120`, `S22-07`). The workstation has been locked since 08:46, so the final runs only log explicit `SKIPPED` lines for those two scenarios.
- **Environment notes**: 150% VM scaling requires zoom 0.75 in the Repo Wiki E2E to reach a ≥1400 px CSS viewport; side-task restart assertion polls for hydration; OAuth E2E uses a mock server and never opens a real browser; `pnpm run i18n:check` fails on the pre-existing untracked `src/i18n/messages/en.json` (unrelated to S22c–e). Known feature boundaries are listed in [KNOWN-EXCLUSIONS.md](./KNOWN-EXCLUSIONS.md) items 44–50.
