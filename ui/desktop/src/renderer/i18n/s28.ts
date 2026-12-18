/** S28: additive redesign strings. EN/RU stay in lockstep; each W adds its own keys in the same commit. */
export const s28En = {
  common: {
    retry: 'Retry',
    errorTitle: 'Couldn’t load',
    errorAction: 'Something went wrong',
    errorSave: 'Couldn’t save',
    errorHint: 'Check the connection and try again',
    dismiss: 'Dismiss',
  },
  toast: {
    more: 'More',
    exportedSession: 'Session exported to {{path}}',
  },
  boot: {
    loading: 'Loading…',
    slow: 'Still loading…',
  },
  menu: {
    exportSession: 'Export conversation (Markdown)',
    back: 'Back to menu',
    checkpoints: 'Checkpoints',
  },
  a11y: {
    appMenu: 'Application menu',
    minimize: 'Minimize',
    maximize: 'Maximize',
    restore: 'Restore',
    closeWindow: 'Close window',
    profileMenu: 'Profile & Settings',
    taskActions: 'Task actions',
  },
  nav: {
    attentionCount: 'Needs attention: {{count}}',
    railAria: 'Primary navigation',
  },
  sidebar: {
    emptyTitle: 'No tasks yet',
    emptyHint: 'Create a task or drop files into the window',
    newTask: 'New task',
    emptyCta: 'Create a task',
    resize: 'Resize sidebar',
    taskMenu: 'Task menu',
  },
  newTask: {
    activityTitle: '52-week activity',
    activitySummary: '{{count}} tasks · {{days}} active days',
    activityToggle: 'Show or hide calendar',
    activityCell: '{{date}} · {{count}} tasks',
    duckAlt: 'Qoduck',
  },
  plugin: {
    openUiError: 'Couldn’t open plugin UI',
  },
  palette: {
    loadingSources: 'Loading sources…',
  },
};

export const s28Ru = {
  common: {
    retry: 'Повторить',
    errorTitle: 'Не удалось загрузить',
    errorAction: 'Не удалось выполнить действие',
    errorSave: 'Не удалось сохранить',
    errorHint: 'Проверьте подключение и попробуйте снова',
    dismiss: 'Скрыть',
  },
  toast: {
    more: 'Ещё',
    exportedSession: 'Сессия экспортирована в {{path}}',
  },
  boot: {
    loading: 'Загрузка…',
    slow: 'Загрузка занимает дольше обычного…',
  },
  menu: {
    exportSession: 'Экспорт диалога (Markdown)',
    back: 'Назад к меню',
    checkpoints: 'Контрольные точки',
  },
  a11y: {
    appMenu: 'Меню приложения',
    minimize: 'Свернуть',
    maximize: 'Развернуть',
    restore: 'Восстановить',
    closeWindow: 'Закрыть окно',
    profileMenu: 'Профиль и настройки',
    taskActions: 'Действия задачи',
  },
  nav: {
    attentionCount: 'Требует внимания: {{count}}',
    railAria: 'Основная навигация',
  },
  sidebar: {
    emptyTitle: 'Пока нет задач',
    emptyHint: 'Создайте задачу или перетащите файлы в окно',
    newTask: 'Новая задача',
    emptyCta: 'Создать задачу',
    resize: 'Изменить ширину панели',
    taskMenu: 'Меню задачи',
  },
  newTask: {
    activityTitle: 'Активность за 52 недели',
    activitySummary: '{{count}} задач · {{days}} активных дней',
    activityToggle: 'Показать или скрыть календарь',
    activityCell: '{{date}} · {{count}} задач',
    duckAlt: 'Qoduck',
  },
  plugin: {
    openUiError: 'Не удалось открыть интерфейс плагина',
  },
  palette: {
    loadingSources: 'Загрузка источников…',
  },
};
