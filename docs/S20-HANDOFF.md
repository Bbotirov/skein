# S20 — handoff после S19

Дата: 2026-12-12
Автор: Bbotirov
Вход: [S19-REPORT.md](./S19-REPORT.md), [KNOWN-EXCLUSIONS.md](./KNOWN-EXCLUSIONS.md) п. 18, 22, 29, 30.

S19 был сменой hardening: новых видимых функций нет. Три пункта, скрытые с S16 (KNOWN-EXCLUSIONS п. 18), остаются скрытыми и предлагаются в отдельную фича-смену. Ниже — что о них известно и что уже лежит в коде.

## Кандидат 1. Worktrees

Источник: `Qoder-vibe/docs/12-UI-CONTROL-INVENTORY.md`, п. 24 «Worktrees»; ключи настроек `worktrees.fetchUpstream` (`true`), `worktrees.autoDelete` (`false`), `worktrees.limit` (`15`) — `Qoder-vibe/docs/14-SETTINGS-REFERENCE.md`; группа строк `worktree*` — `Qoder-vibe/docs/15-I18N-STRINGS.md`.

Что нужно:
- Страница `Settings → Worktrees`: тумблер «Fetch upstream before creating worktrees», тумблер автоудаления, поле Limit (по умолчанию 15), список управляемых worktree с удалением.
- Режим задачи Worktree: задача получает свой `git worktree` в отдельной ветке, cwd задачи — этот worktree. Политика доступа к файлам (п. 22) берёт его как папку задачи.
- Автоудаление: worktree архивной или удалённой задачи (с подтверждением, если есть незакоммиченные изменения); лимит — самые старые сверх лимита предлагаются к удалению, без молчаливого удаления.
- Хранилище по ID сессии чистить в `deleteSessionCompletely`: Goose переиспользует ID (`YYYYMMDD_n`, п. 24).

Что уже есть: `listGitWorktreeDirs` и IPC `list-git-worktree-dirs` (`ui/desktop/src/main.ts`), разбор `git worktree list --porcelain` в скане workspace (`registerBridge.ts`, поле `worktrees`), строка `worktrees` в группе навигации настроек `renderer/i18n/en.ts` и `ru.ts`. Пункта навигации нет.

Проверка: E2E на временном репозитории (создание worktree, задача в нём, лимит, автоудаление), unit на разбор porcelain и на политику лимита.

## Кандидат 2. AppShot

Источник: `Qoder-vibe/docs/05-COMPUTER-USE.md` (раздел про AppShot и п. 5 плана: «глобальный шорткат снимает foreground-окно в текущую задачу»), `12-UI-CONTROL-INVENTORY.md` (секция AppShot на странице Computer use), группа строк `appshot*` в `15-I18N-STRINGS.md`.

Делить на два шага:
1. Пункт AppShot в «+» композера: захват foreground-окна (кроме самого Skein) в задачу как вложение-картинка. Без глобального хука клавиатуры.
2. Отдельно — глобальное сочетание Shift+Shift / Ctrl+Ctrl / Alt+Alt. Нужен низкоуровневый хук клавиатуры (в Qoder — отдельный нативный модуль). Риски: конфликты с IME и раскладкой, антивирусы, фоновая работа. Можно отложить на ещё одну смену.

Что уже есть: типы `AppShotPayload` (`src/shared/computerUse.ts`), каналы `COMPUTER_USE_CAPTURE_APPSHOT` / `COMPUTER_USE_APPSHOT_CAPTURED` в preload, подписка в `renderer/App.tsx`, настройки `appshotEnabled: false`, `appshotShortcut: 'shiftShift'`. Обработчик в `registerBridge.ts` сейчас бросает ошибку «AppShot is not enabled in S16-1»: перед включением UI его нужно реализовать, иначе кнопка будет мёртвой.

Проверка: E2E с Блокнотом на переднем плане (как сценарий H S16-3, состояние Блокнота сохранять и возвращать), проверка, что картинка ушла модели в мок-сервере.

## Кандидат 3. Side chats

Источник: `12-UI-CONTROL-INVENTORY.md` — контекстное меню задачи («Start Side task»), секция «Side chats» в Task feed; эксперимент «Recoverable side tasks» (п. 28 там же).

Что нужно:
- «Start Side task» в контекстном меню задачи: побочная задача с контекстом родителя (можно взять механизм ветки от сообщения, п. 24: импорт обрезанной истории в новую сессию), ссылка на родителя.
- Панель Side chats в правой панели (Task feed), тумблер в настройках Task feed.
- Политика доступа к файлам и cwd — от родителя.

Что уже есть: строки `startSideTask`, `openSideTask` в `renderer/i18n/en.ts` и `ru.ts`; ветка задачи (`parentSessionId`, `isBranch`) — основа для связи с родителем. Видимых входов нет.

Проверка: E2E на создание из меню, появление в панели, переход туда и обратно, сохранение после перезапуска.

## Прочее из S19

- Первая попытка `clean-profile-check.mjs` (до ожидания NSIS-деинсталлятора) вернула `%APPDATA%\Skein` с 331 файлом вместо 366 по счёту перед запуском. Состав недостающих файлов установить не удалось, точного списка «до» тогда не было. Повтор со сравнением списков: 331/331, без потерь. Страховочная копия: `Agent-Workspace\_tmp\s19-skein-userdata-backup`. Подробности — в [S19-REPORT.md](./S19-REPORT.md).
- Unit-тесты апдейтера пишут в `%APPDATA%\Skein\logs\main.log` (изменение после `pnpm run test:run`). Так было и до S19; стоит перевести логгер в тестах на временный каталог.
- Plan mode: слой хуков по-прежнему не блокирует субагентов (п. 15). Механизм связи child → parent из S19-A можно применить и к замку плана.

## Как проверять

- Unit и typecheck: `cd ui/desktop && pnpm run typecheck && pnpm run test:run`.
- Сборка: `cd ui/desktop && pnpm run build`. Во время E2E не пересобирать.
- E2E: `pnpm run test:<набор>-e2e` — `s16`, `s16-2`, `s16-3`, `s16-31`, `s16-3-2`, `s16-3-3`, `s16-4`, `s18`. Для `s16` нужен `NVIDIA_API_KEY` в env. Сценарий `file-access-subagent` в `s18` дополнительно запускает фазу C с node-фолбэком хуков.
- Релиз: `node scripts/package-skein.mjs`, `node scripts/smoke-installed.mjs`, `node scripts/clean-profile-check.mjs`.
