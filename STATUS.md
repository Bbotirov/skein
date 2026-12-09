# STATUS — Qoder (vibe) on Goose Desktop v1.62.0 (`qoder-goose-shell`)

Последнее обновление: 2026-12-09  
Текущий этап: **S16-1 завершён (приёмочный вертикальный срез пройден)**  
Автор: `Bbotirov`

## Завершено в S16-1

- Импортирована база **Goose Desktop v1.62.0** (`aaif-goose/goose`, Apache-2.0) с сохранением `LICENSE` и добавлением `THIRD_PARTY_NOTICES.md`; подтверждён запуск стокового Goose Desktop на Windows (`docs/shots/S16-00-stock-goose.png`).
- Перенесён только UI Qoder (vibe): `src/renderer/**`, чистые типы `src/shared/**`, `resources/branding/**`, `resources/pet/**`; старый агентский движок из `qoder-vibe-app` не переносился.
- Реализован тонкий мост `window.qoder` (`ui/desktop/src/qoderBridge/*` + `src/preload.ts` + `src/main.ts`) напрямую к `goose.exe` через ACP WebSocket (`AcpHostClient`).
- Добавлен индикатор управления ПК (§4a): отдельное зелёное `always-on-top` окно **«Qoder (vibe) is using your computer · Esc to cancel»** (`ComputerUseBannerSurface.tsx` + `computerUseBanner.ts`) и плашка **Companion Activity** (`Running · Tool call`) с отменой активного инструмента по `Esc` (`session/cancel`).
- Подтверждён живой стриминг **NVIDIA NIM** (`nvidia/nemotron-3.5-lightning-30b-a3b`, ключ только из env `NVIDIA_API_KEY`), tool calls (`Write`, `Bash`) с `ApprovalBanner`, abort потока, переключатель `computercontroller` в MCP и восстановление сессий в `Sidebar` после рестарта (`session/list`, `session/load`).
- Полностью пройдены проверки: `pnpm run typecheck`, `pnpm run test:run` (`23 passed | 2 skipped (25)`, `171 passed | 19 skipped (190)`), `pnpm run build`, `pnpm run test:s16-e2e` (5/5 сценариев, 0 ошибок, 0 висящих `goose.exe`, скриншоты `docs/shots/S16-01..07*.png` проверены). Подробности — в [docs/S16-REPORT.md](./docs/S16-REPORT.md).

## Коммиты (локальная ветка `main`)

- `23976c8` — `chore: import Goose Desktop v1.62.0 (Apache-2.0)`
- `722d708` — `test(s16): verify stock Goose Desktop v1.62.0 launch on Windows`
- `abf881d` — `feat(ui): port Qoder (vibe) renderer UI and shared types into Goose Desktop`
- `d464622` — `feat(bridge): implement thin window.qoder bridge over Goose ACP`
- `8177c3a` — `feat(computer-use): add always-on-top computer-control banner and Companion Activity strip`
- `fbe9fdf` — `test(s16): add unit and Playwright-Electron smoke suite with screenshots`

## Следующий этап (S16-2)

- Подключить UI-экраны `QBot`, `Memory`, `Rules`, `Skills`, `Agents`, `Automations` к соответствующим механизмам Goose (recipes, `.goosehints`, extensions, schedule).
- Добавить полноценный импорт настроек, AppShot и сборку дистрибутива (`pnpm run make`).
