# S16-4: plan mode и ACP Goose 1.62 — сырые факты

Дата: 2026-12-11. Автор: Bbotirov.
Проба: `node scripts/probe-plan-mode-acp.mjs <outDir>` — `goose acp` 1.62.0 (`~/.local/bin/goose.exe`), изолированный `GOOSE_PATH_ROOT`, локальный OpenAI-совместимый mock без ключей. Mock на каждый ход вызывает `write`, если инструмент ему предложен.

## Что вернул Goose

- `initialize` → `agentCapabilities.sessionCapabilities`: `list`, `delete`, `close`. Отдельной возможности «plan» нет.
- `session/new` → `modes.availableModes`: только `auto`, `approve`, `smart_approve` (`currentModeId: auto`). Конфиг-опция `mode` с теми же тремя значениями.
- `session/set_mode`:

| modeId | Ответ |
|---|---|
| `plan` | `-32602 Invalid params`, `Invalid mode: plan` |
| `read_only` | `-32602`, `Invalid mode: read_only` |
| `architect` | `-32602`, `Invalid mode: architect` |
| `chat` | принят, `current_mode_update: chat` (в `availableModes` его нет) |
| `approve`, `smart_approve`, `auto` | приняты |

- Ход в скрытом режиме `chat`: модели по-прежнему предложены все 17 инструментов, включая `write`. Вызов `write` пришёл в клиент как `session/request_permission` (опции `allow_always`, `allow_once`, `reject_once`, `reject_always`) — то есть `chat` ведёт себя как `approve`, а не как режим «только чтение».
- Ход в `approve`: то же самое — `session/request_permission` на `write`.
- Отказ (`reject_once`) → `tool_call_update` `status: failed` с текстом «The user has declined to run this tool. DO NOT attempt to call this tool again…». Файл не создан.

Вывод: подходящего режима сессии в Goose 1.62 нет. Plan mode сделан в мосте Skein.

## Как устроен plan mode в Skein

1. Пока включён plan mode, мост ставит сессии `session/set_mode approve` (независимо от Full access / Auto approve) и добавляет системную заметку `skein_plan` (`_goose/unstable/session/system-prompt/set`): «Skein plan mode is ON… ответь планом и остановись».
2. Каждый `session/request_permission` этой задачи мост решает сам, без баннера: `decidePlanModeTool` (`src/shared/planMode.ts`).
   - Разрешено: `read`, `load`, `load_skill`, `search_code`, `glob`, `grep`, `fetch`, `tree`, веб-поиск, `todo_write`, `ask_user`, context7 и инструменты с префиксом `read/get/list/search/find/query/show/view/inspect/describe/stat/lookup/fetch` без мутирующего корня; `delegate`; shell-команды только из белого списка (`ls`, `cat`, `rg`, `git status/log/diff/show…`, `Get-ChildItem`, `Get-Content`, `Select-String` …) без перенаправления в файл, без `$(…)`/обратных кавычек, каждая часть конвейера/цепочки проверяется.
   - Запрещено: всё остальное, в том числе неизвестные инструменты плагинов (`reject_once`). В ленте появляется заметка «Plan mode: blocked …», в карточке — «Blocked while planning».
3. Второй слой — PreToolUse-хук `skein-hooks` (`<hooksDir>/plan-lock.json` со списком sessionId в plan mode). Нужен, потому что решение «allow for session» Skein передаёт в Goose как `allow_always`, и такой инструмент Goose больше не спрашивает. Хук блокирует мутирующие инструменты и не-читающий shell для заблокированной сессии. Работает, только если хуки доступны (изолированный `GOOSE_PATH_ROOT` и `sh` в PATH).
4. Конец хода → событие `plan_ready` с текстом ответа → карточка «Plan ready» (Approve / Reject + поле «что изменить»).
   - Approve: plan mode выключается, текст плана сохраняется в `session-meta.json` (`approvedPlan`) и ставится системной заметкой `skein_plan` («The user approved this plan…») на все следующие ходы, включая после перезапуска; сразу уходит ход «Plan approved. Implement it now.».
   - Reject: plan mode остаётся; кнопка Request new plan отправляет «Revise the plan…» с текстом из поля (необязательно).
   - Stop или Esc во время черновика → `session/cancel`, заметка «Plan discarded».

## Ограничения

- Запросы разрешений субагентов приходят с sessionId родителя (см. `S16-31-ACP-SUBAGENTS.md`), поэтому замок плана действует на инструменты всей задачи, включая субагентов, и не может отличить субагента от родителя. Слой хуков видит sessionId самого субагента и его не блокирует; для субагентов работает только слой approvals.
- Если инструмент уже получил `allow_always` в Goose, а хуки недоступны, plan mode его не остановит. Skein никогда не отвечает `allow_always` в plan mode.
- Классификатор shell — белый список. Сложные читающие команды (скрипты, `node -e …`) блокируются.
- Plan mode — флаг композера (как в Qoder): он применяется к следующему отправленному ходу активной задачи.

## Сырые сообщения (выдержка из `raw-messages.jsonl`, пути заменены на `<probe>`)

```text
in {"jsonrpc":"2.0","id":2,"result":{"sessionId":"20261211_1","modes":{"currentModeId":"auto","availableModes":[{"id":"auto","name":"auto","description":"Automatically approve tool calls"},{"id":"approve","name":"approve","description":"Ask before every tool call"},{"id":"smart_approve","name":"smart_approve","description":"Ask only for sensitive tool calls"}]},"configOptions":"[…]","_meta":{"extensionResults":[{"name":"developer","success":true},{"name":"tom","success":true},{"name":"apps","success":true},{"name":"summon","success":true},{"name":"analyze","success":true},{"name":"Extension Manager","success":true}],"workingDir":"<probe>\\workspace"}}}
out {"jsonrpc":"2.0","id":3,"method":"session/set_mode","params":{"sessionId":"20261211_1","modeId":"plan"}}
in {"jsonrpc":"2.0","id":3,"error":{"code":-32602,"message":"Invalid params","data":"Invalid mode: plan"}}
out {"jsonrpc":"2.0","id":4,"method":"session/set_mode","params":{"sessionId":"20261211_1","modeId":"chat"}}
in {"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"20261211_1","update":{"sessionUpdate":"current_mode_update","currentModeId":"chat"}}}
out {"jsonrpc":"2.0","id":5,"method":"session/set_mode","params":{"sessionId":"20261211_1","modeId":"read_only"}}
in {"jsonrpc":"2.0","id":5,"error":{"code":-32602,"message":"Invalid params","data":"Invalid mode: read_only"}}
out {"jsonrpc":"2.0","id":6,"method":"session/set_mode","params":{"sessionId":"20261211_1","modeId":"architect"}}
in {"jsonrpc":"2.0","id":6,"error":{"code":-32602,"message":"Invalid params","data":"Invalid mode: architect"}}
out {"jsonrpc":"2.0","id":7,"method":"session/set_mode","params":{"sessionId":"20261211_1","modeId":"approve"}}
in {"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"20261211_1","update":{"sessionUpdate":"current_mode_update","currentModeId":"approve"}}}
out {"jsonrpc":"2.0","id":8,"method":"session/set_mode","params":{"sessionId":"20261211_1","modeId":"smart_approve"}}
in {"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"20261211_1","update":{"sessionUpdate":"current_mode_update","currentModeId":"smart_approve"}}}
out {"jsonrpc":"2.0","id":9,"method":"session/set_mode","params":{"sessionId":"20261211_1","modeId":"auto"}}
in {"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"20261211_1","update":{"sessionUpdate":"current_mode_update","currentModeId":"auto"}}}
out {"jsonrpc":"2.0","id":10,"method":"session/set_mode","params":{"sessionId":"20261211_1","modeId":"chat"}}
in {"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"20261211_1","update":{"sessionUpdate":"current_mode_update","currentModeId":"chat"}}}
in {"jsonrpc":"2.0","id":"e566b51d-77ad-4ef7-a09c-8ae08f1b1f37","method":"session/request_permission","params":{"sessionId":"20261211_1","toolCall":{"toolCallId":"call_2","kind":"other","status":"pending","title":"write · <probe>\\works...…","rawInput":{"path":"<probe>\\workspace\\probe-2.txt","content":"x"}},"options":[{"optionId":"allow_always","name":"allow_always","kind":"allow_always"},{"optionId":"allow_once","name":"allow_once","kind":"allow_once"},{"optionId":"reject_once","name":"reject_once","kind":"reject_once"},{"optionId":"reject_always","name":"reject_always","kind":"reject_always"}]}}
in {"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"20261211_1","update":{"sessionUpdate":"tool_call_update","toolCallId":"call_2","status":"failed","content":[{"type":"content","content":{"type":"text","text":"The user has declined to run this tool. DO NOT attempt to call this tool again. If there are no alternative methods to proceed, clearly explain the situation an…"}}],"locations":[{"path":"<probe>\\workspace\\probe-2.txt","line":1}]}}}
out {"jsonrpc":"2.0","id":12,"method":"session/set_mode","params":{"sessionId":"20261211_1","modeId":"approve"}}
in {"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"20261211_1","update":{"sessionUpdate":"current_mode_update","currentModeId":"approve"}}}
in {"jsonrpc":"2.0","id":"e20b17eb-74fa-4790-aa5e-7d3d16a92b02","method":"session/request_permission","params":{"sessionId":"20261211_1","toolCall":{"toolCallId":"call_5","kind":"other","status":"pending","title":"write · <probe>\\works...…","rawInput":{"path":"<probe>\\workspace\\probe-5.txt","content":"x"}},"options":[{"optionId":"allow_always","name":"allow_always","kind":"allow_always"},{"optionId":"allow_once","name":"allow_once","kind":"allow_once"},{"optionId":"reject_once","name":"reject_once","kind":"reject_once"},{"optionId":"reject_always","name":"reject_always","kind":"reject_always"}]}}
in {"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"20261211_1","update":{"sessionUpdate":"tool_call_update","toolCallId":"call_5","status":"failed","content":[{"type":"content","content":{"type":"text","text":"The user has declined to run this tool. DO NOT attempt to call this tool again. If there are no alternative methods to proceed, clearly explain the situation an…"}}],"locations":[{"path":"<probe>\\workspace\\probe-5.txt","line":1}]}}}
```
