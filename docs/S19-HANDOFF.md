# S19 — handoff после S18

Дата: 2026-12-12
Автор: Bbotirov
Вход: [S18-REPORT.md](./S18-REPORT.md), [KNOWN-EXCLUSIONS.md](./KNOWN-EXCLUSIONS.md) п. 18 и 22–28, [DEAD-BUTTONS-AUDIT.md](./DEAD-BUTTONS-AUDIT.md) раздел S18.

## Состояние на выходе S18

- Ветка `main`: по коммиту на каждый блок A–K, затем отдельные коммиты для E2E, документов и релизных правок. Push не делался.
- Релиз 1.0.0 пересобран после всех правок UI: `ui/desktop/out/release/` (NSIS, portable zip, `SHA256SUMS.txt`). Установщик S17 заменён. Каталог не в git.
- Новый набор `test:s18-e2e` (11 сценариев + Phase B + гигиена), фильтры `S18_ONLY=<id,...>` и `S18_KEEP_TMP=1`.
- Публикация GitHub Release в приватный `Bbotirov/skein` — после приёмки, делает супервизор (тег по версии, setup.exe, portable.zip, SHA256SUMS.txt).

## Открытые вопросы

| Что | Где видно | Предложение |
|---|---|---|
| Доступ к файлам не действует в субагентах (summon) и при node-фолбэке хуков | KNOWN-EXCLUSIONS п. 22 | Передавать политику родителя в метаданные сессии субагента; для node-фолбэка — тот же обработчик PreToolUse |
| Пути в shell-командах ищутся эвристикой | `shared/fileAccess.ts` | Если понадобится строже — запускать shell с рабочей папкой задачи и проверять итоговые пути после выполнения (через чекпоинт-дифф) |
| Goose переиспользует ID сессий (`YYYYMMDD_n`) после удаления | E2E `archive`, Phase B | Всё, что хранится по ID сессии (meta, recap, goals, checkpoints), при удалении чистится (`deleteSessionCompletely`, сверено по коду). Новым хранилищам по ID нужно то же самое |
| Чистая Windows (VM / Sandbox) | S18-HANDOFF, п. 1 | Не делалось и в S18: на машине нет VM, Sandbox выключена |
| `node-launchers.test.ts` в `resources/bin` упакованной сборки | S18-HANDOFF | Фильтр в `forge.config.ts`, затем пересборка |
| Пункты из «Скрыто до S18» (Worktrees, AppShot, Side chats) | KNOWN-EXCLUSIONS п. 18 | В S18 их не было; остаются скрытыми |

## Как проверять

- Unit и typecheck: `cd ui/desktop && npx vitest run && pnpm run typecheck`.
- Сборка: `cd ui/desktop && pnpm run build` (ставит зависимости встроенных MCP `docs-reader` и `ppt`). Во время E2E не пересобирать.
- E2E: `cd ui/desktop && pnpm run test:<набор>-e2e`, где набор — `s16`, `s16-2`, `s16-3`, `s16-31`, `s16-3-2`, `s16-3-3`, `s16-4`, `s18`. Для `s16` нужен `NVIDIA_API_KEY` в env.
- Релиз: `node scripts/package-skein.mjs`, затем `node scripts/smoke-installed.mjs` (нужен `NVIDIA_API_KEY`), затем `node scripts/s17-release-shots.mjs`.
