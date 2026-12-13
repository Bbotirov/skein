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
};
