/** S28: additive redesign strings. EN/RU stay in lockstep; each W adds its own keys in the same commit. */
export const s28En = {
  common: {
    retry: 'Retry',
    errorTitle: 'Couldn’t load',
    errorAction: 'Something went wrong',
    errorSave: 'Couldn’t save',
    errorHint: 'Check the connection and try again',
    dismiss: 'Dismiss',
    collapseAll: 'Collapse all',
    expandAll: 'Expand all',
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
  composer: {
    addMenuTitle: 'Add',
    modeMenuTitle: 'Mode',
    contextMenuTitle: 'Context & history',
    workspacePicker: 'Choose workspace',
    noWorkspace: 'No workspace',
    addWorkspace: 'Add workspace…',
    sendAria: 'Send message',
    permissionAria: 'Access mode: {{mode}}',
    effortAria: 'Model effort: {{effort}}',
    modelAria: 'Model: {{model}}',
    metricsDetails: 'Token speed details',
  },
  context: {
    usageAria: 'Context usage {{percent}}%',
    scrollBottom: 'Scroll to bottom',
  },
  chat: {
    emptyTitle: 'Start a new task',
    emptyHint: 'Describe what to do or pick a task on the left',
    emptyCta: 'New task',
  },
  status: {
    ready: 'Ready',
    diagnostics: 'Diagnostics',
  },
  terminal: {
    resize: 'Resize terminal',
  },
  settings: {
    searchLabel: 'Search settings',
    noResults: 'Nothing found. Try another search.',
    navLabel: 'Settings sections',
  },
  dock: {
    overview: 'Task overview',
    resize: 'Resize dock',
    emptySources: 'No sources yet',
    emptyWeb: 'No web pages read yet',
    closeLogs: 'Close process logs',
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
    collapseAll: 'Свернуть всё',
    expandAll: 'Развернуть всё',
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
  composer: {
    addMenuTitle: 'Добавить',
    modeMenuTitle: 'Режим работы',
    contextMenuTitle: 'Контекст и история',
    workspacePicker: 'Выбрать воркспейс',
    noWorkspace: 'Без воркспейса',
    addWorkspace: 'Добавить воркспейс…',
    sendAria: 'Отправить сообщение',
    permissionAria: 'Режим доступа: {{mode}}',
    effortAria: 'Усилие модели: {{effort}}',
    modelAria: 'Модель: {{model}}',
    metricsDetails: 'Подробнее о скорости и токенах',
  },
  context: {
    usageAria: 'Использование контекста {{percent}}%',
    scrollBottom: 'Прокрутить вниз',
  },
  chat: {
    emptyTitle: 'Начните новую задачу',
    emptyHint: 'Опишите, что нужно сделать, или выберите задачу слева',
    emptyCta: 'Новая задача',
  },
  status: {
    ready: 'Готов',
    diagnostics: 'Диагностика',
  },
  terminal: {
    resize: 'Изменить высоту терминала',
  },
  settings: {
    searchLabel: 'Поиск по настройкам',
    noResults: 'Ничего не найдено. Попробуйте другой запрос.',
    navLabel: 'Разделы настроек',
  },
  dock: {
    overview: 'Обзор задачи',
    resize: 'Изменить ширину дока',
    emptySources: 'Пока нет источников',
    emptyWeb: 'Пока нет прочитанных страниц',
    closeLogs: 'Закрыть журнал процессов',
  },
  palette: {
    loadingSources: 'Загрузка источников…',
  },
};
