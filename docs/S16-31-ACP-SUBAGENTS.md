# S16-3.1: сырые ACP-сообщения субагентов Goose 1.62.0

Дата: 2026-12-10
Автор: Bbotirov

Снято скриптом `scripts/probe-summon-acp.mjs` (`goose acp` по stdio, изолированный `GOOSE_PATH_ROOT`, провайдер NVIDIA NIM из env, модель `nvidia/nemotron-3.5-lightning-30b-a3b`). Полные логи прогонов лежат вне репозитория: `Agent-Workspace\skein-runs\s16-3.1\live\p*/acp-raw.ndjson`. Рабочий каталог в выдержках заменён на `<cwd>`.

## Прогоны

| Прогон | Режим | Что проверено | Итог |
|---|---|---|---|
| p0 | auto, summon не указан в config.yaml | список инструментов сессии | `delegate` и `load` есть: summon грузится по умолчанию |
| p6 / p7 | auto, `summon.enabled: false` / `true` | тумблер расширения | при `false` пропадают оба инструмента, при `true` возвращаются |
| p1, p2 | auto | 2 субагента параллельно: hello.html и goodbye.html | оба файла созданы субагентами `20261210_2` и `20261210_3`, ход 12–24 с |
| p3 | auto | один субагент с `ping -n 60`, `session/cancel` через 20 с | `stopReason: cancelled`; у субагента остался toolRequest без toolResponse; процесс ping не остался |
| p4 | approve | то же, что p1 | `session/request_permission` на каждый `delegate` и на каждый инструмент субагента; оба файла созданы после одобрения |
| p5 | smart_approve | то же, что p1 | запросы на `delegate` и на `write` субагентов; файлы созданы |

## Что приходит по ACP

1. Инструменты summon в 1.62 **без префикса**: `delegate` и `load`. Расширение видно только в `_meta.goose.toolCall.extensionName = "summon"`. Вызовов `summon__delegate` / `summon__load` в этой версии нет. Мост принимает обе формы.
2. `delegate` асинхронный. `tool_call_update` приходит через ~70 мс со статусом `completed`, текстом `Delegated to subagent <id>` и `_meta.goose.subagentSessionId`.
3. Шаги субагента в родительскую сессию **не стримятся**: между делегированием и итогом в родительской сессии нет ни одного `session/update`. Префиксов `[subagent:N]` в ACP нет; строка `[subagent:` есть только в бинарнике (вывод CLI).
4. Субагент — отдельная сессия Goose (`session_type: sub_agent`, `parent_session_id`). Её разговор читается во время работы через `_goose/unstable/session/export` (thinking, toolRequest/toolResponse, `final_output`), состояние — через `_goose/unstable/session/info` (`_meta.goose.activeRunId`).
5. Итог Goose сам вставляет в родительский разговор user-сообщением: `Subagent <id> completed: {"summary": …}` или `Subagent <id> failed: …`. Родитель продолжает ход только после этого.
6. Отдельного cancel для одного субагента в ACP нет. `session/cancel` родителя прерывает всех его работающих субагентов.
7. Запросы разрешений инструментов субагента приходят с `sessionId` **родителя** и `toolCallId`, которого нет среди tool-call'ов родителя.

## Выдержки

```text
P1 5414 {"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"20261210_1","update":{"sessionUpdate":"tool_call","toolCallId":"call-3fdac577-80c4-4abf-8014-0c2bf8e2a4ca","title":"delegate","rawInput":{"instructions":"Create a file named hello.html in the current directory (<cwd>) containing the HTML: <h1>Hello</h1>"},"_meta":{"goose":{"toolCall":{"toolName":"delegate","extensionName":"summon"}}}}}}
P1 5414 {"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"20261210_1","update":{"sessionUpdate":"tool_call","toolCallId":"call-a656a523-50cf-4795-aca1-ebe6dd439ad5","title":"delegate","rawInput":{"instructions":"Create a file named goodbye.html in the current directory (<cwd>) containing the HTML: <h1>Goodbye</h1>"},"_meta":{"goose":{"toolCall":{"toolName":"delegate","extensionName":"summon"}}}}}}
P1 5488 {"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"20261210_1","update":{"sessionUpdate":"tool_call_update","toolCallId":"call-a656a523-50cf-4795-aca1-ebe6dd439ad5","status":"completed","content":[{"type":"content","content":{"type":"text","text":"Delegated to subagent 20261210_2"}}],"_meta":{"goose":{"subagentSessionId":"20261210_2"}}}}}
P1 5488 {"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"20261210_1","update":{"sessionUpdate":"tool_call_update","toolCallId":"call-3fdac577-80c4-4abf-8014-0c2bf8e2a4ca","status":"completed","content":[{"type":"content","content":{"type":"text","text":"Delegated to subagent 20261210_3"}}],"_meta":{"goose":{"subagentSessionId":"20261210_3"}}}}}
P4 8074 {"jsonrpc":"2.0","id":"e1cf5e5e-9cbc-4420-a5b1-e62a61c45d4f","method":"session/request_permission","params":{"sessionId":"20261210_1","toolCall":{"toolCallId":"call-ecacb52b-8202-401f-9d38-b377b26f2777","kind":"other","status":"pending","title":"delegate","rawInput":{"instructions":"Create a file named hello.html in the current directory (<cwd>) containing the HTML content: <h1>Hello</h1>","working_dir":"<cwd>"}},"options":["…4 options…"]}}
P4 8076 {"jsonrpc":"2.0","id":"be02d0c9-a086-4700-8033-7d4e8db72bf5","method":"session/request_permission","params":{"sessionId":"20261210_1","toolCall":{"toolCallId":"call-ca72cae2-a898-400b-b316-63c1c401bd7a","kind":"other","status":"pending","title":"delegate","rawInput":{"instructions":"Create a file named goodbye.html in the current directory (<cwd>) containing the HTML content: <h1>Goodbye</h1>","working_dir":"<cwd>"}},"options":["…4 options…"]}}
P4 11415 {"jsonrpc":"2.0","id":"b6678c47-c97d-46fd-8866-d5a8a46ddd1e","method":"session/request_permission","params":{"sessionId":"20261210_1","toolCall":{"toolCallId":"a784955c-c6ed-409d-a542-3cdb214ff9d0","kind":"other","status":"pending","title":"write · goodbye.html","rawInput":{"path":"goodbye.html","content":"<h1>Goodbye</h1>"}},"options":["…4 options…"]}}
P3 21120 {"jsonrpc":"2.0","method":"session/cancel","params":{"sessionId":"20261210_1"}}
P3 21133 {"jsonrpc":"2.0","id":5,"result":{"stopReason":"cancelled","usage":{"totalTokens":15543,"inputTokens":15309,"outputTokens":234}}}
```

Строки `P1`: прогон p1 (auto), `P4`: p4 (approve, опции разрешений свёрнуты), `P3`: p3 (отмена). Число после метки — мс от старта процесса `goose acp`.
