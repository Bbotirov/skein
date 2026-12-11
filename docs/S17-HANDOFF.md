# Handoff: S16-4 → S17 (Skein на Goose Desktop v1.62.0)

Дата: 2026-12-11
Автор: Bbotirov
Репозиторий: `C:\Users\user\Desktop\Agent-Workspace\qoder-goose-shell`, ветка `main`, без push.
Предыдущий handoff: [S16-4-HANDOFF.md](./S16-4-HANDOFF.md).

## 1. Состояние на конец S16-4

Сделаны блоки 0, A–J; итоги, проверки и скриншоты — `docs/S16-REPORT.md` §14.

| Блок | Что есть | E2E-сценарий |
|---|---|---|
| 0 | Три desktop-сценария S16-3.x перезапущены на разблокированном экране: `notepad`, `frames`, `diffuse-frame` — PASS | наборы S16-3, S16-3.1, S16-3.2 |
| A | Plan mode в мосте: approve-сессия, read-only политика, хук-замок, карточка Plan ready (Approve / Reject / Revise), Esc сбрасывает | `plan-mode` |
| B | Цель задачи с лимитом ходов/токенов, системная заметка, пауза по лимиту, чип и редактор | `goal-mode` |
| C | Ревью диффа по файлам: Accept / Reject / Reject all от чекпоинта «перед prompt» | `diff-review` |
| D | Уведомления ОС по поводам, трей Show/Hide / New Task / Quit, close-to-tray, бейдж My Attention | `notifications-tray` |
| E | Глобальная палитра Ctrl+K / Ctrl+Shift+P: команды, задачи, навыки, агенты | `palette` |
| F | Поиск по файлам (ripgrep) и сообщениям (база Goose), Copy md/text и Retry под сообщением | `search-actions` |
| G | MCP `image-search` (DuckDuckGo без ключа, Brave/SerpAPI) и `image-gen` (OpenAI-совместимый, NVIDIA NIM, A1111, ComfyUI) | `images` |
| H | Две задачи параллельно: проверено вживую, очередь не нужна; исправлены гонка replay и черновик композера | `parallel` |
| I | Правда настроек: Git → системная заметка, conversation display подключён, Worktrees/AppShot/Side chats скрыты, 8 мёртвых контролов Task runtime удалены | `settings-truth` |
| J | Индикатор контекста по `used/size` (падает после компакции), подменю More по клику, пустая задача после /clear не пропадает | `context-session` |

Запуск: `pnpm run test:s16-4-e2e` из `ui/desktop`; фильтр `S16_4_ONLY=<id,…>`, сохранить tmp — `S16_4_KEEP_TMP=1`. Сценарий `notifications-tray` идёт последним: он закрывает приложение через трей.

## 2. Что учесть в S17

- **Ключи картинок** доходят до MCP через окружение `goose serve`. Ключ, заданный в vault после старта Goose, виден только после перезапуска приложения. Если нужно применять сразу — перезапускать `goose serve` при смене секретов или передавать env в `mcpServers` сессии (тогда ключ окажется в ACP-конфиге сессии; сейчас это сознательно не сделано).
- **Живые провайдеры генерации** не вызывались (только моки). Первый реальный прогон NVIDIA NIM SDXL и ComfyUI стоит сделать вручную с ключом из env и записать в отчёт.
- **Параллельные задачи**: лимита нет. Если появятся жалобы на нагрузку или rate limit провайдера, место для лимита — `sendChatViaAcp` в `registerBridge.ts` (там создаётся `ActiveRun`).
- **Гонка replay** (`loadTask`) закрыта для сообщений, добавленных во время загрузки. Если в будущем replay начнёт менять уже существующие сообщения бегущего хода, нужно не перезаписывать задачу со статусом `running` вовсе.
- **Plan mode и субагенты**: замок на уровне approvals не отличает субагента от родителя (п. 15 KNOWN-EXCLUSIONS).
- **contextPercent** сохраняется в `session-meta.json`, только когда процент из `usage_update` (с `size`) меняется. Старые задачи, у которых в мете был «1», покажут 1% до первого нового хода.
- **Пустые задачи после /clear** держатся флагом `clearedFrom`. Удаление такой задачи идёт обычным путём (мета удаляется вместе с сессией).
- Скрытые до S18 вещи перечислены в KNOWN-EXCLUSIONS п. 18.
- Открытые вопросы из S16-4-HANDOFF §3, не закрытые в S16-4: лог Goose `connection closed: initialize request` у builtin `memory` / `computercontroller`; стресс-сценарий D в наборе S16-3 медленный: ~2 с на вызов инструмента, из них ~1 с — три запуска node для хуков `skein-hooks`. В S16-4 таймаут поднят до 600 с. Если ускорять хуки, то держать один процесс-обработчик вместо node на каждое событие.

## 3. Как работать (проверено в S16-4)

- Перед E2E — сборка в `ui/desktop`: `node scripts/build-all.mjs` (быстро) или `pnpm run build` (с ACP-клиентом). E2E грузят `.vite/build` и `.vite/renderer`.
- Лог сборки писать в `$TEMP`, не в корень репозитория.
- Playwright эмулирует фокус: `document.hasFocus()` в E2E всегда true. Фокус окна приходит из main (`WINDOW_STATE_CHANGED.isFocused`).
- Правила смены прежние: `GOOSE_PATH_ROOT` при ручных вызовах goose; не трогать `%APPDATA%\Block\goose`, `~/.config/goose`, `~/.agents`, `qoder-vibe-app`; `Qoder-vibe` только для чтения; ключи только из env/vault; UTF-8 без BOM; коммит после блока, без push.
