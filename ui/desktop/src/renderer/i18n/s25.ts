/** S25: strings of the P1 stage (engine supervisor, reliability, providers, processes …). */
export const s25En = {
  engine: {
    running: 'Goose ACP running',
    ready: 'Goose ACP ready',
    missing: 'goose.exe missing',
    restarting: 'Restarting the engine…',
    down: 'Engine stopped',
    external: 'External backend',
    restarts_one: '{{count}} restart',
    restarts_other: '{{count}} restarts',
    restart: 'Restart engine',
    restartDesc: 'Stops goose serve and starts it again; the current turn is interrupted.',
    restartedToast: 'The engine was restarted. The task was loaded again — you can continue.',
    restartingToast: 'The engine stopped responding. Restarting…',
    downToast: 'The engine could not be restarted: {{error}}',
  },
  composer: {
    queued_one: '{{count}} prompt queued',
    queued_other: '{{count}} prompts queued',
    clearQueue: 'Clear',
  },
  models: {
    protocol: 'API format',
    protocolOpenai: 'OpenAI Chat Completions',
    protocolResponses: 'OpenAI Responses',
    protocolAnthropic: 'Anthropic Messages',
    protocolHint: 'How Skein talks to this endpoint. Most servers and gateways use OpenAI Chat Completions.',
    noKey: 'This local server needs no API key',
    noKeyHint: 'Ollama, LM Studio and llama.cpp usually run without a key. Allowed only for localhost.',
  },
  processes: {
    background: 'Background command',
  },
  taskRuntime: {
    toolTimeout: 'Tool timeout',
    toolTimeoutDesc: 'How long one tool call may run before goose stops it (30–86400 s). Applies to new tasks. For dev servers and watchers the agent uses background commands (Process manager).',
    seconds: 's',
  },
  checkpoints: {
    noGit: 'Checkpoints need Git, and Git was not found on this computer. Install Git for Windows and restart Skein; until then file changes are not snapshotted.',
  },
};

/** Same keys as s25En (Russian plurals add _few/_many); parity: s25Ui.test.ts. */
export const s25Ru = {
  engine: {
    running: 'Goose ACP работает',
    ready: 'Goose ACP готов',
    missing: 'нет goose.exe',
    restarting: 'Перезапуск движка…',
    down: 'Движок остановлен',
    external: 'Внешний бэкенд',
    restarts_one: '{{count}} перезапуск',
    restarts_few: '{{count}} перезапуска',
    restarts_many: '{{count}} перезапусков',
    restarts_other: '{{count}} перезапуска',
    restart: 'Перезапустить движок',
    restartDesc: 'Останавливает goose serve и запускает заново; текущий ход прерывается.',
    restartedToast: 'Движок перезапущен. Задача загружена снова — можно продолжать.',
    restartingToast: 'Движок перестал отвечать. Перезапускаю…',
    downToast: 'Не удалось перезапустить движок: {{error}}',
  },
  composer: {
    queued_one: 'В очереди {{count}} запрос',
    queued_few: 'В очереди {{count}} запроса',
    queued_many: 'В очереди {{count}} запросов',
    queued_other: 'В очереди {{count}} запроса',
    clearQueue: 'Очистить',
  },
  models: {
    protocol: 'Формат API',
    protocolOpenai: 'OpenAI Chat Completions',
    protocolResponses: 'OpenAI Responses',
    protocolAnthropic: 'Anthropic Messages',
    protocolHint: 'Как Skein обращается к этому адресу. Большинство серверов и шлюзов используют OpenAI Chat Completions.',
    noKey: 'Этому локальному серверу ключ не нужен',
    noKeyHint: 'Ollama, LM Studio и llama.cpp обычно работают без ключа. Разрешено только для localhost.',
  },
  processes: {
    background: 'Фоновая команда',
  },
  taskRuntime: {
    toolTimeout: 'Таймаут инструмента',
    toolTimeoutDesc: 'Сколько может выполняться один вызов инструмента, прежде чем goose его остановит (30–86400 с). Действует для новых задач. Для dev-серверов и watcher-ов агент использует фоновые команды (Process manager).',
    seconds: 'с',
  },
  checkpoints: {
    noGit: 'Для чекпоинтов нужен Git, а на этом компьютере он не найден. Установите Git для Windows и перезапустите Skein; до этого изменения файлов не сохраняются.',
  },
};
