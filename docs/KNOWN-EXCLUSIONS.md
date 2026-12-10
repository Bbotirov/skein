# Осознанные исключения локальной сборки Skein (S16-2/S16-3, §2.6)

Дата: 2026-12-10
Автор: Bbotirov

В соответствии со спецификацией паритета (`S16-AGENT-PARITY.md` §2.6) и принципом отказа от облачных/заглушечных разделов, следующие функции исключены из локальной сборки на базе Goose Desktop (`v1.62.0`) без потери основной агентской функциональности:

1. **Voice / Live Voice / Recording Notes**
   - Причина: не требуется в локальном десктоп-режиме S16 и опиралось на серверную/заглушечную инфраструктуру.
   - Что удалено: кнопка микрофона и `AudioLines` в `Composer`, кнопка голоса на `PetSurface`, страница настроек `Voice`, хоткей `Ctrl+Shift+V`, карточка `voice-notes` в списке встроенных плагинов.

2. **QBot (конструктор ролевых ботов)**
   - Причина: решение пользователя 2026-12-09 — QBot не нужен.
   - Что удалено (S16-2/S16-3): пункт `QBot` в `LeftRail`, сайдбар, бейдж в `TaskHeader`; в S16-3 полностью удалены остатки — `QBotView.tsx`, `qbotStore.ts`, `shared/qbot.ts`, IPC `qbots:*`, `window.qoder.qbots`, поля `qbotId`/`qbotName` в сессиях и запросах чата, настройка `qbotMessage`, ключи i18n.

3. **Sites (Хостинг и превью статических сайтов)**
   - Причина: завязано на облачный хостинг/инфраструктуру деплоя. Для локальной веб-разработки агент использует терминал, локальный сервер и `Playwright MCP`.
   - Что удалено: вкладка `Sites`, пункт меню `+ → Sites` в `Composer`.

4. **Repo Wiki (Облачная генерация вики репозитория)**
   - Причина: сервис индексации/публикации Repo Wiki в облаке не портируется. Вместо него агент напрямую читает кодовую базу через расширение `developer` и `AGENTS.md`.
   - Что удалено: вкладка и экран `RepoWikiView`.

5. **Knowledge Base (Облачная RAG-база знаний)**
   - Причина: облачные векторные коллекции исключены. Локальной заменой выступают встроенное расширение Goose `memory` (Global/Project `.txt` блоки с тегами), скиллы (`SKILL.md`) и правила `AGENTS.md`.
   - Что удалено: вкладка и экран `KnowledgeBaseView`, пустой заголовок `Knowledge` в `RightDock`.

6. **Cloud Sync / Account Billing / Usage Credits**
   - Причина: используется строго локальный запуск с собственными API-ключами (BYOK) и бесплатными/локальными провайдерами (`NVIDIA NIM`, OpenAI-совместимые, Anthropic).
   - Что удалено: кнопка `Cloud` в `Sidebar`, опция `Run in cloud` в диалоге автоматизаций, фильтр `Remote` в автоматизациях, фейковая вкладка `Usage / Credits` в `NewTaskView`, пункт меню `Help → Check for Updates`.

7. **Mobile Companion / Remote Devices / SSH Servers UI**
   - Причина: облачный relay к мобильным устройствам и удалённым агентам вне локальной машины отсутствует; при необходимости SSH/удалённых команд используется терминал/скрипты.
   - Что удалено: вся группа настроек `Devices and connections` (`mobile`, `sshServers`, `remoteDevices`, `cloud`).

8. **Облачный Marketplace плагинов и вложений (`PPT`, сторонний импорт, Experiments)**
   - Причина: установка и управление инструментами переведены на локальный менеджер `Extensions → Connectors` (MCP-серверы в изолированном `config.yaml`) и `Extensions → Skills` (`SKILL.md`).
   - Что удалено: кнопка `+ → PPT` в `Composer`, экран `Data Import`, страница настроек `Experiments`, страница `Built-in Browser`, кнопка установки внешнего Chrome-расширения в `Computer Use`, макосовский тумблер `Dynamic Island` в `Desktop Pet`.

9. **Collaboration / Multi-user Agent Team**
   - Причина: многопользовательские командные пространства и облачный биллинг команды не применимы в персональном локальном приложении. Делегирование в рамках одной задачи реализуется встроенным механизмом `delegate` / субагентами Goose.
   - Что удалено: страница настроек `Agent Team`.

10. **Settings import (импорт настроек Qoder/Codex/SSH)** — S16-3
    - Причина: импорт был Qoder-специфичным (чтение `~/.qoder-vibe`, Codex, `~/.ssh/config`) и в shell не имел реализации (IPC возвращал заглушку).
    - Что удалено: `DataImportSettingsPanel`, кнопка `Import ~/.ssh/config`, IPC `settings:scanImport` / `settings:runImport` / `settings:pickImportFile`, методы `window.qoder.settings.scanImportSources/runImport/pickImportFile`, типы `ImportSourceId`/`ImportSourceSummary`/`ImportRunResult`. Заодно удалён недостижимый код панелей `SshServersPanel`, `MobileSettingsPanel`, `RemoteDevicesSettingsPanel`, `CloudSettingsPanel`, `AgentTeamSettingsPanel`.

11. **UI профилей субагентов (Agents)** — S16-3
    - Проверено: Goose v1.62.0 даёт субагентов через встроенное platform-расширение `summon` (инструменты `summon__load` / `summon__delegate`, ad-hoc делегирование и запуск именованных источников). Источники агентов Goose ищет в проекте (`.goose/agents`, `.agents/agents`, `.claude/agents`) и глобально только в `~/.agents/agents/` — вне `GOOSE_PATH_ROOT`. Запись туда нарушает изоляцию (правило: пользовательские каталоги не трогать), отдельного ACP-метода для управления профилями нет.
    - Решение: панель профилей и IPC `knowledge:agents-*` удалены (без throw-заглушек). Делегирование работает штатно через `summon__delegate`; проектные профили пользователь кладёт в `<workspace>/.agents/agents/*.md`. Страница `Settings → Agent` показывает только реальный статус движка Goose ACP; переключатель движка `builtin`/`opencode` удалён (в shell есть только Goose).

12. **Hooks (HookRunner)** — S16-3
    - Причина: страница `Settings → Hooks` сохраняла хуки, которые никогда не исполнялись, а кнопка `Test` возвращала фиктивный результат (`HOOKS_TEST` без запуска команды). Перехват `PreToolUse`/`PermissionRequest` поверх Goose требует отдельного HookRunner на событиях ACP — в скоуп S16-3 не входит.
    - Что удалено: страница `Hooks` в настройках, IPC `hooks:test` / `hooks:history`, `window.qoder.hooks`, типы `HooksApi`/`HookSingleResultDto`/`HookHistoryEntryDto`. Возврат — отдельным блоком (кандидат S16-4/S17) с реальным исполнением хуков.

13. **Desktop control: что не вошло в блок H** — S16-3
    - Встроенный `computercontroller` Goose v1.62.0 включён по умолчанию в изолированном конфиге, но управлять рабочим столом не умеет: у него только `docx_tool`, `pdf_tool` и `xlsx_tool` (проверено по списку инструментов, который Goose отдаёт модели). Основной драйвер рабочего стола — свой stdio MCP `computer-use` (UI Automation через PowerShell/.NET), только для Windows.
    - Нет скриншотов экрана для модели, кликов по координатам, drag-and-drop и работы с несколькими мониторами. Есть: окна, запуск приложения, чтение текста, ввод, клавиши, закрытие документа без сохранения, ожидание окна.
    - `press_keys` использует синтаксис SendKeys. При нелатинской раскладке сочетания вида Ctrl+буква могут не сработать: буква уходит Unicode-пакетом, и акселератор приложения его не видит. `close_document` поэтому жмёт Ctrl+W виртуальными кодами клавиш.
    - E2E-сценарий H требует закрытого Notepad перед запуском. Он копирует папку состояния Notepad (Win11 Notepad восстанавливает вкладки) и после теста возвращает её байт в байт.
