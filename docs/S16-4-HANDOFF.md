# Handoff: S16-3 → S16-4 (Skein на Goose Desktop v1.62.0)

Дата: 2026-12-10
Автор: Bbotirov
Репозиторий: `C:\Users\user\Desktop\Agent-Workspace\qoder-goose-shell`, ветка `main`, последний коммит S16-3 — см. `git log` (без push).

## 1. Состояние на конец S16-3

- Блоки A–H S16-3 сделаны и закоммичены; итоги и проверки — `docs/S16-REPORT.md` §7–9.
- Финальные проверки (из `ui/desktop`):
  - `pnpm run typecheck`: 0 ошибок;
  - `pnpm run test:run`: 209 passed / 19 skipped (228);
  - `pnpm run build`: ok;
  - `test:s16-e2e`: 5/5;
  - `test:s16-2-e2e`: 8/8 + Phase B;
  - `test:s16-3-e2e`: 8/8 + Phase B + hygiene.
- S16-4 не начиналась.

## 2. Скоуп S16-4 (из `Qoder-vibe/prompts/S16-AGENT-PARITY.md` §4, §7.4)

1. **Plan mode** (аналог ExitPlanMode). У Goose 1.62 нет; сначала проверить, что даёт ACP: режимы сессии и `session/set_mode`. Если подходящего нет — режим в мосте: инструменты записи запрещены, пока пользователь не утвердит план.
2. **Multi-file diff review**: просмотр изменений хода по файлам перед принятием. Источник диффа — теневой git чекпоинтов (`checkpointsHost.ts`): сравнение чекпоинта «перед prompt» с рабочим деревом.
3. **Уведомления / tray**: Electron `Notification` + tray + бейдж в Sidebar (§7.4.9). Поводы: конец хода, ожидание approval, ask_user, итог automation.
4. **Hotkeys / палитра команд**: база есть в `renderer/hooks/useGlobalShortcuts.ts`. Палитры пока нет.
5. **Параллельные задачи** (§7.4.7): проверить, как Goose обслуживает конкурентные сессии в одном `goose serve`. При ограничении — очередь с UI.
6. **`web-image-search`**: MCP с DuckDuckGo без ключа, Brave/SerpAPI по ключу из env.
7. **`image-gen`**: MCP для `/images/generations` OpenAI-compatible, NVIDIA NIM SDXL, локальный ComfyUI/SD. Ключи только из env/vault. Только картинки.
8. Правило мёртвых кнопок действует: каждый затронутый экран чистится сразу.

## 3. Открытые вопросы, найденные в S16-3

- **Нестабильность E2E S16-3 после стресс-сценария D.** Ход на 600+ сообщений при `GOOSE_CONTEXT_LIMIT=12000` нагружает Goose и renderer. Наблюдались:
  - один раз Goose перестал писать лог посреди стресс-хода (таймаут 300 с);
  - один раз F не увидел running-процесс за 45 с.

  В последнем полном прогоне всё зелёное. При таймауте F скрипт печатает строку `F diagnostics` и снимает `docs/shots/S16-3-F-failure-debug.png`. Если сбой повторится, начать с этих данных; возможный шаг — запускать D последним.
- **Меню More → Compact context** в TaskHeader теряет hover-подменю при тяжёлом ре-рендере. В тесте стоит повтор. Для пользователя стоит открывать подменю по клику, а не только по hover.
- **Builtin `memory` и `computercontroller`** пишут в лог Goose `server error … connection closed: initialize request` при старте сессий. Функционально не мешает (E2E зелёные), но причина не разобрана.
- **Hooks** (KNOWN-EXCLUSIONS п. 12) — кандидат на возврат с реальным HookRunner на событиях ACP.
- **`computer-use` MCP** — только Windows и UIA: нет скриншотов для модели и кликов по координатам (KNOWN-EXCLUSIONS п. 13).

## 4. Как работать (проверено в S16-3)

- Перед любым E2E — `pnpm run build` в `ui/desktop`: E2E запускают собранный `.vite`.
- Фильтр сценариев S16-3: `S16_3_ONLY=automations,code-index,checkpoints,compaction-retry,usage,processes,dnd,notepad`. Сохранить tmp-папку прогона: `S16_3_KEEP_TMP=1`.
- **Сценарий H (Notepad)**: перед запуском Notepad должен быть закрыт, иначе сценарий откажется работать. Сценарий снимает копию `%LOCALAPPDATA%\Packages\Microsoft.WindowsNotepad_8wekyb3d8bbwe\LocalState` и возвращает её побайтно. Не менять этот механизм без повторной проверки md5 до/после.
- Логи Goose прогона: `.tmp-e2e-s16-*/run-*/goose-root/state/logs/cli/<дата>/*.log`; main-лог Electron: `.../user-data/logs/main.log`.
- Глобальный npm-кэш на машине повреждён: зависимости `docs-reader` ставятся с собственным `--cache` (`scripts/build-all.mjs`).
- Правила смены остаются:
  - `GOOSE_PATH_ROOT` при любом ручном вызове `goose.exe`;
  - не трогать `%APPDATA%\Block\goose`, `~/.config/goose`, `qoder-vibe-app`;
  - `Qoder-vibe` только для чтения;
  - ключи только из env;
  - UTF-8 без BOM;
  - коммит после каждого блока, без push.
