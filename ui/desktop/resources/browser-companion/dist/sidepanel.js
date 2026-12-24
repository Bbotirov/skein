// S23.1: Skein Browser Companion v2 side panel (bee-dark, always dark).
// Talks to background.js over a runtime port; the service worker owns the authenticated WebSocket and tab scope.
import { validateAgentConfig } from './agentCore.mjs';
import { newestChats, parseChats, previousChats, requestHistory, restoredMessages, storedMessages } from './chatHistory.mjs';
import { blocksHtml, chatFileName, chatMarkdown, chooseModel, outcomeLabel, toolLabel } from './panelText.mjs';

const IS_E2E = new URLSearchParams(location.search).has('e2e');

const I18N = {
  en: {
    connecting: 'Connecting…',
    statusConnected: 'connected',
    pairing: 'Pairing needed',
    disconnected: 'Offline',
    revoked: 'Pairing revoked',
    error: 'Connection error',
    noClient: 'Skein is not running',
    skeinOffline: 'Skein is offline',
    standaloneBadge: 'Standalone · in Chrome',
    standaloneNotice: 'Standalone · in Chrome — working without Skein desktop. Model: {model}.',
    standaloneSub: 'Skein is offline. The standalone browser agent is ready in Chrome.',
    offlinePairedSub: 'Skein is offline. The stored pairing is kept — reconnect when Skein starts.',
    revokedSub: 'Pairing was revoked. Enter a new code from Skein to pair again.',
    pairedSub: 'Paired with Skein. No code needed after restarts.',
    onboardingAgent: 'Set up standalone agent',
    modelTitle: 'Model',
    docTitle: 'Skein Browser Companion',
    skeinDefault: 'Skein default',
    standaloneModel: 'Standalone model',
    untitled: 'Untitled',
    browserTool: 'Browser tool',
    tabsEmpty: 'No open tabs.',
    permissionEscHint: 'Press Deny or choose another action to close this dialog.',
    confirmEscHint: 'Press Cancel or choose another action to close this dialog.',
    standaloneModelTitle: 'Standalone model from Settings',
    agentStandaloneModelTitle: 'Standalone model from Settings',
    secAgent: 'Browser agent (standalone)',
    agentIntro: 'When Skein desktop is offline or the connector is off, the side panel works as an in-Chrome browser agent with your own API key. It can only read and act on web pages with your permission — no desktop, files or shell.',
    agentProviderLabel: 'Provider',
    agentProviderOpenAI: 'OpenAI-compatible',
    agentProviderAnthropic: 'Anthropic',
    agentBaseUrlLabel: 'Base URL',
    agentPresetsLabel: 'Presets',
    agentProfilesLabel: 'Model profile',
    agentProfileNameLabel: 'Profile name',
    agentProfileNamePlaceholder: 'My model',
    agentProfileNew: '+ New profile',
    agentProfileDelete: 'Delete',
    agentProfileDeleted: 'Profile deleted.',
    agentProfileSelectFailed: 'Could not switch profile',
    agentProfileNeedsKey: 'Profile selected. Enter its API key and save.',
    agentPresetOpenai: 'OpenAI',
    agentPresetOpenrouter: 'OpenRouter',
    agentPresetDeepseek: 'DeepSeek',
    agentPresetOllama: 'Ollama',
    agentPresetAnthropic: 'Anthropic',
    agentApiKeyLabel: 'API key',
    agentKeyHint: 'Stored only in chrome.storage.local on this browser, never in chat history. Ollama can be left empty.',
    agentModelLabel: 'Model',
    agentLoadModels: 'Load models',
    agentLoadModelsError: 'Load models is available for OpenAI-compatible providers.',
    agentModelPlaceholderOpenAI: 'gpt-4o-mini',
    agentModelPlaceholderAnthropic: 'claude-sonnet-4-5',
    agentSave: 'Save',
    agentTest: 'Test connection',
    agentSaving: 'Saving…',
    agentSaved: 'Saved. Standalone agent is ready.',
    agentFail: 'Could not save',
    agentTesting: 'Testing…',
    agentTestOk: 'Connection OK',
    agentTestOkModels: 'Connection OK · {n} models available',
    agentTestFail: 'Connection failed',
    agentModelsLoading: 'Loading models…',
    agentModelsLoaded: 'Loaded models: {n}',
    agentModelsNone: 'No models returned by the provider',
    agentModelsFail: 'Could not load models',
    agentStatusIdle: 'Not tested',
    page: 'Page',
    thisPage: 'This page',
    waitingTab: 'Waiting for the active tab…',
    usePage: 'Use page',
    askSelection: 'Ask about selection',
    openTabs: 'Open tabs',
    emptyTitle: 'What should we do on this page?',
    emptyDesc: 'Skein reads this tab, compares open tabs, searches the web and acts with your permission.',
    onboardingTitle: 'Connect to Skein',
    onboardingText: 'Start Skein, enable Computer use → Chrome Browser Connector, then pair this panel. Or set up the standalone browser agent with your API key in Settings.',
    onboardingBtn: 'Pair a browser',
    suggest1: 'What is on this page?',
    suggest2: 'Summarize this page in five bullets.',
    suggest3: 'Find the latest news and cite sources',
    suggest4: 'Take a screenshot and explain',
    composer: 'Ask Skein about this page…',
    pageContextOn: 'Page context on',
    pageContextOff: 'Page context off',
    selection: 'Selection',
    send: 'Send',
    stop: 'Stop',
    settings: 'Settings',
    actionLog: 'Action Log',
    openTabsTitle: 'Open tabs',
    openTabsSub: 'Pick a tab to read or add it to the Skein group.',
    logSub: 'Every browser action Skein took, newest first.',
    clearChat: 'Clear chat',
    allowOnce: 'Allow once',
    allowFull: 'Read & act',
    alwaysAllow: 'Always allow',
    readOnly: 'Read only',
    deny: 'Deny',
    cancel: 'Cancel',
    noSites: 'No sites allowed yet. Skein asks on first use.',
    clearLog: 'Clear Action Log',
    clearHistory: 'Clear chat history',
    stopped: 'Stopped',
    thinking: 'Thinking…',
    retrying: (attempt) => `The model did not answer. Trying again (${attempt})…`,
    turnLost: 'The answer was interrupted. Send the message again.',
    unknownError: 'Unknown error',
    screenshotAlt: 'Screenshot',
    errorPrefix: 'Error',
    connectedSub: 'Browser bridge is ready.',
    pairingSub: 'Enter the 6-digit code from Skein → Settings → Computer use.',
    offlineSub: 'Start Skein and install the connector, then reconnect.',
    notConnectedToast: 'Connect the panel to Skein first',
    selectionEmpty: 'Select text on the page first',
    pairOk: 'Paired',
    pairFail: 'Pairing failed',
    remove: 'Remove',
    newChat: 'New chat',
    chatHistory: 'Chat history',
    chatsTitle: 'Chat history',
    chatsSub: 'Local chats in this browser profile.',
    findChats: 'Search chat titles and messages',
    noMatches: 'No matching conversations',
    chatsEmpty: 'No saved chats yet. Your conversations stay in this browser profile.',
    chatMessages: (n) => `${n} ${n === 1 ? 'message' : 'messages'}`,
    deleteChat: 'Delete chat',
    modeAsk: 'Ask',
    modeAuto: 'Auto',
    modeHintAsk: 'Ask mode: answers and suggests. Click for Auto.',
    modeHintAuto: 'Auto mode: works on the page step by step. Click for Ask.',
    modeLabel: 'Mode',
    scopeRemove: 'Remove from Skein group',
    scopeAdd: 'Add a tab to the Skein group',
    scopeGroupTitle: 'Group tabs (green “Skein” group)',
    scopeGroupSub: 'Tabs Skein works with are grouped in Chrome.',
    scopeOffToast: 'Grouping is off in Settings → Tabs',
    inGroup: 'In group',
    groupTab: 'Group',
    ungroup: 'Remove',
    taskRunning: 'Running',
    taskWaiting: 'Waiting for permission…',
    taskDone: 'Done',
    taskStopped: 'Stopped',
    taskError: 'Error',
    workerLost: 'The browser stopped the assistant before it finished. Send the message again.',
    taskFallbackTitle: 'Browser task',
    clearSelection: 'Clear selection',
    close: 'Close',
    pair: 'Pair',
    disconnect: 'Unpair',
    reconnect: 'Reconnect',
    pairCodeLabel: 'Pairing code from Skein → Settings → Computer use',
    pairPortLabel: 'Loopback port (optional)',
    pairPortPlaceholder: 'auto from native host',
    secConnection: 'Connection',
    secScope: 'Tabs',
    secLanguage: 'Appearance & language',
    secAllowed: 'Allowed sites',
    allowAllTitle: 'Allow all sites without asking',
    rememberChatsTitle: 'Remember previous chats',
    rememberChatsHint: 'In standalone mode, share excerpts from the last 3 other chats with the selected provider, even after switching providers.',
    fullAccessTitle: 'Full browser access',
    fullAccessHint: 'Allow all sites first. Routine actions run automatically; payments, transfers, deletions, form submits, passwords and uploads still ask once.',
    allowAllSub: 'Skein may open, read and act on any site without the permission dialog.',
    secPrivacy: 'Privacy',
    secAbout: 'About',
    langLabel: 'Language',
    langAuto: 'Browser language',
    themeNote: 'The panel is always dark in Skein’s bee-dark palette.',
    privacyText: 'Pages are read only through this extension. With Skein connected, keys stay in Skein. In standalone mode your provider API key is stored only locally in chrome.storage.local and never written to chat history. Chat history is stored locally in the browser.',
    aboutLine: 'Local-only: loopback + native messaging. No cloud, no telemetry.',
    logEmpty: 'No actions yet. Every browser action appears here.',
    tabsLoading: 'Loading…',
    composerAddTab: 'Add a tab',
    clear: 'clear',
    copyAnswer: 'Copy',
    answerCopied: 'Answer copied',
    copyFailed: 'Could not copy the answer',
    retryAnswer: 'Retry',
    queueSend: 'Send after the current task',
    queueLabel: 'Next up',
    queueRemove: 'Remove from queue',
    exportChat: 'Save chat as a file',
    settingsNav: 'Settings sections',
    cursorToggleTitle: "Show Skein's cursor",
    cursorToggleSub: 'Skein moves its own yellow cursor on the page. Your mouse stays free.',
    clearAllTitle: 'Delete all chats?',
    clearAllDescription: 'Every chat saved in this browser will be deleted. This cannot be undone.',
    clearAllConfirm: 'Delete all',
    promptExplain: 'Explain the selected text in plain words.',
    promptTranslate: 'Translate the selected text into English. If it is already in English, translate it into Russian.',
    promptSummarize: 'Summarize this page: the main point first, then the key facts.',
  },
  ru: {
    connecting: 'Подключение…',
    statusConnected: 'подключено',
    pairing: 'Нужно сопряжение',
    disconnected: 'Не в сети',
    revoked: 'Сопряжение отозвано',
    error: 'Ошибка соединения',
    noClient: 'Skein не запущен',
    skeinOffline: 'Skein не запущен',
    standaloneBadge: 'Автономно · Chrome',
    standaloneNotice: 'Автономно · Chrome — работа без Skein desktop. Модель: {model}.',
    standaloneSub: 'Skein не запущен. Автономный браузерный агент готов работать в Chrome.',
    offlinePairedSub: 'Skein не запущен. Сопряжение сохранено — панель подключится сама, когда Skein откроется.',
    revokedSub: 'Сопряжение отозвано. Введите новый код из Skein, чтобы сопрячь панель снова.',
    pairedSub: 'Панель сопряжена со Skein. Код не понадобится после перезапусков.',
    onboardingAgent: 'Настроить автономного агента',
    modelTitle: 'Модель',
    docTitle: 'Браузерный компаньон Skein',
    skeinDefault: 'По умолчанию Skein',
    standaloneModel: 'Модель автономного агента',
    untitled: 'Без названия',
    browserTool: 'Инструмент браузера',
    tabsEmpty: 'Нет открытых вкладок.',
    permissionEscHint: 'Нажмите «Запретить» или выберите другое действие, чтобы закрыть диалог.',
    confirmEscHint: 'Нажмите «Отмена» или выберите другое действие, чтобы закрыть диалог.',
    standaloneModelTitle: 'Модель автономного агента из настроек',
    agentStandaloneModelTitle: 'Модель автономного агента из настроек',
    secAgent: 'Автономный агент (в Chrome)',
    agentIntro: 'Если Skein desktop не запущен или коннектор выключен, боковая панель работает как браузерный AI-агент в Chrome с вашим API-ключом. Он читает и выполняет действия только на веб-страницах и только с вашего разрешения — без доступа к ОС, файлам и shell.',
    agentProviderLabel: 'Провайдер',
    agentProviderOpenAI: 'OpenAI-совместимый',
    agentProviderAnthropic: 'Anthropic',
    agentBaseUrlLabel: 'Базовый URL',
    agentPresetsLabel: 'Пресеты',
    agentProfilesLabel: 'Профиль модели',
    agentProfileNameLabel: 'Название профиля',
    agentProfileNamePlaceholder: 'Моя модель',
    agentProfileNew: '+ Новый профиль',
    agentProfileDelete: 'Удалить',
    agentProfileDeleted: 'Профиль удалён.',
    agentProfileSelectFailed: 'Не удалось переключить профиль',
    agentProfileNeedsKey: 'Профиль выбран. Введите его API-ключ и сохраните.',
    agentPresetOpenai: 'OpenAI',
    agentPresetOpenrouter: 'OpenRouter',
    agentPresetDeepseek: 'DeepSeek',
    agentPresetOllama: 'Ollama',
    agentPresetAnthropic: 'Anthropic',
    agentApiKeyLabel: 'API-ключ',
    agentKeyHint: 'Хранится только в chrome.storage.local этого браузера и не попадает в историю чатов. Для Ollama можно оставить пустым.',
    agentModelLabel: 'Модель',
    agentLoadModels: 'Загрузить модели',
    agentLoadModelsError: 'Загрузка моделей доступна только для OpenAI-совместимых провайдеров.',
    agentModelPlaceholderOpenAI: 'gpt-4o-mini',
    agentModelPlaceholderAnthropic: 'claude-sonnet-4-5',
    agentSave: 'Сохранить',
    agentTest: 'Проверить подключение',
    agentSaving: 'Сохранение…',
    agentSaved: 'Сохранено. Автономный агент готов.',
    agentFail: 'Не удалось сохранить',
    agentTesting: 'Проверка…',
    agentTestOk: 'Подключение работает',
    agentTestOkModels: 'Подключение работает · доступно моделей: {n}',
    agentTestFail: 'Ошибка подключения',
    agentModelsLoading: 'Загрузка моделей…',
    agentModelsLoaded: 'Загружено моделей: {n}',
    agentModelsNone: 'Провайдер не вернул список моделей',
    agentModelsFail: 'Не удалось загрузить модели',
    agentStatusIdle: 'Не проверено',
    page: 'Страница',
    thisPage: 'Эта страница',
    waitingTab: 'Ждём активную вкладку…',
    usePage: 'Страница',
    askSelection: 'Спросить о выделении',
    openTabs: 'Открытые вкладки',
    emptyTitle: 'Что сделаем на этой странице?',
    emptyDesc: 'Skein прочитает вкладку, сравнит открытые вкладки, поищет в вебе и выполнит действия — с вашего разрешения.',
    onboardingTitle: 'Подключение к Skein',
    onboardingText: 'Запустите Skein, включите Computer use → Chrome Browser Connector и сопрягите панель. Или настройте автономного браузерного агента с API-ключом в Настройках.',
    onboardingBtn: 'Сопрячь браузер',
    suggest1: 'Что на этой странице?',
    suggest2: 'Кратко перескажи страницу',
    suggest3: 'Найди свежие новости и источники',
    suggest4: 'Сделай скриншот и объясни',
    composer: 'Спросите Skein об этой странице…',
    pageContextOn: 'Контекст страницы включён',
    pageContextOff: 'Контекст страницы выключен',
    selection: 'Выделение',
    send: 'Отправить',
    stop: 'Стоп',
    settings: 'Настройки',
    actionLog: 'Журнал действий',
    openTabsTitle: 'Открытые вкладки',
    openTabsSub: 'Выберите вкладку, чтобы открыть её, или добавьте в группу Skein.',
    logSub: 'Все действия Skein в браузере, новые сверху.',
    clearChat: 'Очистить чат',
    allowOnce: 'Разрешить раз',
    allowFull: 'Чтение и действия',
    alwaysAllow: 'Разрешить всегда',
    readOnly: 'Только чтение',
    deny: 'Запретить',
    cancel: 'Отмена',
    noSites: 'Пока нет разрешённых сайтов. Skein спросит при первом использовании.',
    clearLog: 'Очистить журнал',
    clearHistory: 'Очистить историю чата',
    stopped: 'Остановлено',
    thinking: 'Думает…',
    retrying: (attempt) => `Модель не ответила. Пробую ещё раз (${attempt})…`,
    turnLost: 'Ответ прервался. Отправьте сообщение ещё раз.',
    unknownError: 'Неизвестная ошибка',
    screenshotAlt: 'Снимок экрана',
    errorPrefix: 'Ошибка',
    connectedSub: 'Мост браузера готов.',
    pairingSub: 'Введите 6-значный код из Skein → Настройки → Computer use.',
    offlineSub: 'Запустите Skein, установите коннектор и переподключитесь.',
    notConnectedToast: 'Сначала подключите панель к Skein',
    selectionEmpty: 'Сначала выделите текст на странице',
    pairOk: 'Сопряжено',
    pairFail: 'Не удалось сопрячь',
    remove: 'Убрать',
    newChat: 'Новый чат',
    chatHistory: 'История чатов',
    chatsTitle: 'История чатов',
    chatsSub: 'Локальные чаты в этом профиле браузера.',
    findChats: 'Поиск по названию и сообщениям',
    noMatches: 'Совпадений нет',
    chatsEmpty: 'Сохранённых чатов пока нет. Переписка хранится только в этом профиле браузера.',
    chatMessages: (n) =>
    `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'сообщение' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'сообщения' : 'сообщений'}`,
    deleteChat: 'Удалить чат',
    modeAsk: 'Спросить',
    modeAuto: 'Авто',
    modeHintAsk: 'Режим «Спросить»: отвечает и предлагает. Нажмите для «Авто».',
    modeHintAuto: 'Режим «Авто»: выполняет задачу на странице по шагам. Нажмите для «Спросить».',
    modeLabel: 'Режим',
    scopeRemove: 'Убрать из группы Skein',
    scopeAdd: 'Добавить вкладку в группу Skein',
    scopeGroupTitle: 'Группировать вкладки (зелёная группа “Skein”)',
    scopeGroupSub: 'Вкладки, с которыми работает Skein, собираются в группу Chrome.',
    scopeOffToast: 'Группировка выключена в Настройки → Вкладки',
    inGroup: 'В группе',
    groupTab: 'В группу',
    ungroup: 'Убрать',
    taskRunning: 'Выполняется',
    taskWaiting: 'Ожидание разрешения…',
    taskDone: 'Готово',
    taskStopped: 'Остановлено',
    taskError: 'Ошибка',
    workerLost: 'Браузер остановил ассистента до завершения. Отправьте сообщение ещё раз.',
    taskFallbackTitle: 'Задача в браузере',
    clearSelection: 'Сбросить выделение',
    close: 'Закрыть',
    pair: 'Сопрячь',
    disconnect: 'Отвязать',
    reconnect: 'Переподключить',
    pairCodeLabel: 'Код сопряжения из Skein → Настройки → Computer use',
    pairPortLabel: 'Порт на loopback (необязательно)',
    pairPortPlaceholder: 'авто из native host',
    secConnection: 'Соединение',
    secScope: 'Вкладки',
    secLanguage: 'Вид и язык',
    secAllowed: 'Разрешённые сайты',
    allowAllTitle: 'Разрешать все сайты без спроса',
    rememberChatsTitle: 'Помнить прошлые чаты',
    rememberChatsHint: 'В автономном режиме отправлять выдержки из 3 последних других чатов выбранному провайдеру, даже после его смены.',
    fullAccessTitle: 'Полный доступ к браузеру',
    fullAccessHint: 'Сначала разрешите все сайты. Обычные действия выполняются автоматически; оплата, переводы, удаление, отправка форм, пароли и загрузка файлов всё равно требуют одноразового подтверждения.',
    allowAllSub: 'Skein может открывать, читать и действовать на любом сайте без запроса разрешения.',
    secPrivacy: 'Приватность',
    secAbout: 'О программе',
    langLabel: 'Язык',
    langAuto: 'Язык браузера',
    themeNote: 'Панель всегда тёмная, в палитре bee-dark.',
    privacyText: 'Страницы читаются только через это расширение. Когда Skein подключён, ключи остаются в Skein. В автономном режиме API-ключ провайдера хранится только локально в chrome.storage.local и не попадает в историю чатов. История чатов хранится локально в браузере.',
    aboutLine: 'Только локально: loopback + native messaging. Без облака и телеметрии.',
    logEmpty: 'Действий пока нет. Каждое действие в браузере появится здесь.',
    tabsLoading: 'Загрузка…',
    composerAddTab: 'Добавить вкладку',
    clear: 'сбросить',
    copyAnswer: 'Копировать',
    answerCopied: 'Ответ скопирован',
    copyFailed: 'Не удалось скопировать ответ',
    retryAnswer: 'Повторить',
    queueSend: 'Отправить после текущей задачи',
    queueLabel: 'Дальше',
    queueRemove: 'Убрать из очереди',
    exportChat: 'Сохранить чат в файл',
    settingsNav: 'Разделы настроек',
    cursorToggleTitle: 'Показывать курсор Skein',
    cursorToggleSub: 'Skein водит по странице своим жёлтым курсором. Ваша мышь остаётся свободной.',
    clearAllTitle: 'Удалить все чаты?',
    clearAllDescription: 'Все чаты, сохранённые в этом браузере, будут удалены. Вернуть их нельзя.',
    clearAllConfirm: 'Удалить все',
    promptExplain: 'Объясни выделенный текст простыми словами.',
    promptTranslate: 'Переведи выделенный текст на русский. Если он уже на русском, переведи на английский.',
    promptSummarize: 'Перескажи эту страницу: сначала главное, потом ключевые факты.',
  },
};

const S = {
  connection: 'idle',
  appInfo: null,
  models: [],
  modelId: '',
  tab: null,
  context: null,
  attachPage: true,
  selection: '',
  messages: [],
  busy: false,
  requestId: null,
  actionLog: [],
  sites: [],
  confirm: null,
  permission: null,
  lang: 'auto',
  nativeConnected: false,
  clients: [],
  scope: [],
  scopeStatus: 'idle',
  scopeGrouping: true,
  allowAllSites: false,
  agentCursor: true,
  queue: [],
  chats: [],
  chatId: '',
  mode: 'ask',
  task: { state: 'idle', title: '', step: '' },
  lastError: '',
  paired: false,
  pairedAt: 0,
  agent: { configured: false, provider: 'openai', baseUrl: '', model: '', hasKey: false },
  agentProfiles: [],
  activeProfileId: '',
};

const $ = (id) => document.getElementById(id);
const escapeHtml = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function currentLang() {
  if (S.lang === 'en' || S.lang === 'ru') return S.lang;
  return (navigator.language || 'en').toLowerCase().startsWith('ru') ? 'ru' : 'en';
}
function t(key) {
  const value = I18N[currentLang()][key] ?? I18N.en[key] ?? key;
  return typeof value === 'function' ? value : value;
}
function tf(key, arg) {
  const value = I18N[currentLang()][key] ?? I18N.en[key] ?? key;
  return typeof value === 'function' ? value(arg) : value;
}

function showToast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => el.classList.remove('show'), 4200);
}

function formatTime(at) {
  try {
    const date = new Date(at);
  const time = date.toLocaleTimeString(currentLang(), { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === new Date().toDateString()) return time;
  return `${date.toLocaleDateString(currentLang(), { day: 'numeric', month: 'short' })}, ${time}`;
  } catch {
    return '';
  }
}

function markdown(text) {
  const escaped = escapeHtml(text);
  const blocks = escaped.split(/```/);
  let html = '';
  blocks.forEach((block, i) => {
    if (i % 2 === 1) {
      html += `<pre><code>${block.replace(/^\w*\n/, '')}</code></pre>`;
      return;
    }
    const part = block
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" data-open-url="$2">$1</a>')
      .replace(/(^|\s)(https?:\/\/[^\s<]+)/g, '$1<a href="$2" data-open-url="$2">$2</a>');
    html += blocksHtml(part);
  });
  return html;
}

const MOCK_FAVICON =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="#2e2916"/><circle cx="8" cy="8" r="4" fill="none" stroke="#e6ce6a" stroke-width="1.4"/><path d="M4 8h8M8 4c2.2 2.3 2.2 5.7 0 8M8 4c-2.2 2.3-2.2 5.7 0 8" fill="none" stroke="#e6ce6a" stroke-width="1.1"/></svg>',
  );

class MockTransport {
  constructor() {
    this.listeners = new Set();
    this.cancelled = new Set();
    this.connected = true;
    this.scopeGrouping = true;
    this.allowAllSites = false;
    this.agentCursor = true;
    this.tabDefs = [
      { id: 1, title: 'Example Domain', url: 'https://example.com/' },
      { id: 2, title: 'Hacker News', url: 'https://news.ycombinator.com/' },
      { id: 3, title: 'MDN Web Docs', url: 'https://developer.mozilla.org/' },
    ];
    this.scopeMap = new Map([
      [1, { origin: 'agent' }],
      [2, { origin: 'user' }],
    ]);
    this.current = { ...this.tabDefs[0] };
    setTimeout(() => {
      this.emit({ type: 'state', state: this.publicState() });
      this.emit({ type: 'ready', state: this.publicState() });
      this.emitScope();
    }, 10);
  }
  publicState() {
    return {
      connection: this.connected ? 'connected' : 'pairing',
      appInfo: { name: 'Skein', version: '1.0.0', port: 41234 },
      models: [
        { id: 'local-s25', label: 'Local Qwen 2.5', provider: 'local', isDefault: true },
        { id: 'e2e-mock-model', label: 'OpenCode Go', provider: 'opencode', isDefault: false },
      ],
      sites: [
        { origin: 'https://example.com', decision: 'allow', readOnly: false, updatedAt: Date.now() - 60000 },
        { origin: 'https://news.ycombinator.com', decision: 'allow', readOnly: true, updatedAt: Date.now() - 120000 },
      ],
      actionLog: [
        {
          id: 'a1',
          at: Date.now() - 50000,
          browserType: 'chrome',
          tabTitle: 'Example Domain',
          tabUrl: 'https://example.com/',
          action: 'Read page',
          detail: 'https://example.com',
          outcome: 'ok',
        },
        {
          id: 'a2',
          at: Date.now() - 30000,
          browserType: 'chrome',
          tabTitle: 'Example Domain',
          tabUrl: 'https://example.com/',
          action: 'Click More information…',
          detail: 'https://example.com',
          outcome: 'ok',
        },
      ],
      nativeConnected: true,
      clients: [{ id: 'skein-1', name: 'Skein', port: 41234 }],
      scopeGrouping: this.scopeGrouping,
      allowAllSites: this.allowAllSites,
      agentCursor: this.agentCursor,
    };
  }
  scopeTabs() {
    return this.tabDefs
      .filter((tab) => this.scopeMap.has(tab.id))
      .map((tab) => ({
        tabId: tab.id,
        title: tab.title,
        url: tab.url,
        favIconUrl: MOCK_FAVICON,
        active: tab.id === this.current.id,
        windowId: 1,
        origin: this.scopeMap.get(tab.id)?.origin || 'agent',
      }));
  }
  scopeSnapshot() {
    return { tabs: this.scopeTabs(), status: 'idle', grouping: this.scopeGrouping };
  }
  emitScope() {
    this.emit({ type: 'scope-changed', ...this.scopeSnapshot() });
  }
  onEvent(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  emit(event) {
    for (const cb of this.listeners) cb(event);
  }
  async request(type, payload = {}) {
    if (type === 'panel/state') return this.publicState();
    if (type === 'panel/tab-context') {
      const tab = { ...this.current, active: true };
      const example = this.current.url === 'https://example.com/';
      return {
        tab,
        context: {
          title: tab.title,
          url: tab.url,
          origin: new URL(tab.url).origin,
          selection: example ? 'This domain is for use in illustrative examples in documents.' : '',
          text: example
            ? 'Example Domain\nThis domain is for use in illustrative examples in documents. You may use this domain in literature without prior coordination or asking for permission.'
            : `${tab.title} page content.`,
          markdown: example
            ? '# Example Domain\n\nThis domain is for use in illustrative examples in documents.'
            : `# ${tab.title}\n\nOpened from Sources.`,
          links: example ? [{ text: 'More information...', url: 'https://www.iana.org/domains/example' }] : [],
        },
      };
    }
    if (type === 'panel/tabs') {
      return this.tabDefs.map((tab) => ({ ...tab, active: tab.id === this.current.id }));
    }
    if (type === 'panel/scope') return this.scopeSnapshot();
    if (type === 'panel/scope-add') {
      const id = Number(payload?.tabId);
      if (this.tabDefs.some((tab) => tab.id === id)) this.scopeMap.set(id, { origin: 'user' });
      this.emitScope();
      return { ok: true, ...this.scopeSnapshot() };
    }
    if (type === 'panel/scope-remove') {
      const id = Number(payload?.tabId);
      this.scopeMap.delete(id);
      this.emitScope();
      return { ok: true, ...this.scopeSnapshot() };
    }
    if (type === 'panel/set-scope-grouping') {
      this.scopeGrouping = Boolean(payload?.enabled);
      this.emitScope();
      return { ok: true, grouping: this.scopeGrouping, ...this.scopeSnapshot() };
    }
    if (type === 'panel/allow-all-sites') {
      this.allowAllSites = Boolean(payload?.value);
      this.emit({ type: 'state', state: this.publicState() });
      return { ok: true, value: this.allowAllSites };
    }
    if (type === 'panel/agent-cursor') {
      this.agentCursor = Boolean(payload?.value);
      this.emit({ type: 'state', state: this.publicState() });
      return { ok: true, value: this.agentCursor };
    }
    if (type === 'panel/pair') return { ok: true };
    if (type === 'panel/disconnect') {
      this.connected = false;
      this.scopeMap.clear();
      this.emitScope();
      setTimeout(() => this.emit({ type: 'connection', state: this.publicState() }), 10);
      return { ok: true };
    }
    if (type === 'panel/open-url') {
      const url = payload?.url || 'https://example.com/';
      const tab = { id: 9, title: 'Search result', url };
      if (!this.tabDefs.some((t) => t.id === 9)) this.tabDefs.push(tab);
      this.current = tab;
      this.scopeMap.set(9, { origin: 'agent' });
      setTimeout(() => {
        this.emit({ type: 'tab', tab: { ...this.current, active: true } });
        this.emitScope();
      }, 10);
      return { ok: true };
    }
    if (type === 'panel/activate-tab') {
      const id = Number(payload?.tabId) || 1;
      const found = this.tabDefs.find((tab) => tab.id === id);
      if (found) this.current = found;
      setTimeout(() => {
        this.emit({ type: 'tab', tab: { ...this.current, active: true } });
        this.emitScope();
      }, 10);
      return { ok: true };
    }
    return { ok: true };
  }
  send(msg) {
    if (msg.type === 'panel/send') {
      const requestId = msg.requestId;
      if (this.current?.id) this.scopeMap.set(this.current.id, { origin: 'agent' });
      this.emitScope();
      setTimeout(() => this.emit({ type: 'chat', requestId, event: { type: 'accepted' } }), 20);
      setTimeout(() => this.emit({ type: 'chat', requestId, event: { type: 'started', runId: 'r1' } }), 40);
      const prompt = String(msg.prompt || '');
      const lower = prompt.toLowerCase();
      const isSearch = lower.includes('search') || lower.includes('news');
      const isForm = lower.includes('form');
      const isShot = lower.includes('screenshot');
      const answer = isForm
        ? 'I inspected the form. The **Submit** button would send the form, so I need your confirmation before clicking it.'
        : isSearch
          ? 'Here is what I found on the web:\n\n1. **Example result** — a short summary from the page.\n2. **Second source** — another relevant page.\n\nI opened the best match and read its main content.'
          : 'This page is **Example Domain**, a placeholder used in documentation. It contains one heading, one paragraph and a “More information...” link to IANA.\n\nThere are no forms, scripts or personal data on the page.';
      const toolSteps = isForm
        ? ['connector_snapshot', 'connector_click']
        : isSearch
          ? ['connector_web_search', 'connector_read_tab']
          : ['connector_snapshot', 'connector_read_tab'];
      const toolDetail = (name) => (name === 'connector_click' ? 'button “Submit order”' : name === 'connector_web_search' ? '“latest news”' : 'https://example.com');
      const emitToolStart = (name) => this.emit({ type: 'chat', requestId, event: { type: 'tool', name, detail: toolDetail(name), status: 'start' } });
      const emitToolEnd = () => this.emit({ type: 'chat', requestId, event: { type: 'tool', name: '', status: 'end' } });
      let activeToolTimer = null;
      setTimeout(() => {
        if (this.cancelled.has(requestId)) return;
        emitToolStart(toolSteps[0]);
        setTimeout(() => {
          if (this.cancelled.has(requestId)) return;
          emitToolEnd();
          emitToolStart(toolSteps[1]);
          activeToolTimer = setTimeout(() => {
            if (!this.cancelled.has(requestId)) emitToolEnd();
          }, 260);
        }, 110);
      }, 70);
      const chunks = answer.split(/(\s+)/);
      let i = 0;
      const tick = () => {
        if (this.cancelled.has(requestId)) return;
        if (i >= chunks.length) {
          if (activeToolTimer) clearTimeout(activeToolTimer);
          emitToolEnd();
          if (isSearch) {
            this.emit({
              type: 'chat',
              requestId,
              event: {
                type: 'sources',
                sources: [
                  { title: 'Example result', url: 'https://example.com/result' },
                  { title: 'Second source', url: 'https://example.org/source' },
                ],
              },
            });
          }
          if (isShot) {
            this.emit({ type: 'chat', requestId, event: { type: 'image', dataUrl: mockScreenshot() } });
          }
          this.emit({ type: 'chat', requestId, event: { type: 'done' } });
          return;
        }
        this.emit({ type: 'chat', requestId, event: { type: 'delta', text: chunks[i] } });
        i += 1;
        setTimeout(tick, 14);
      };
      setTimeout(tick, 210);
    }
    if (msg.type === 'panel/stop' && msg.requestId) {
      this.cancelled.add(msg.requestId);
      setTimeout(() => this.emit({ type: 'chat', requestId: msg.requestId, event: { type: 'aborted' } }), 10);
    }
  }
}

function mockScreenshot() {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 260;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#12130f';
  ctx.fillRect(0, 0, 480, 260);
  ctx.strokeStyle = '#30322d';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 478, 258);
  ctx.fillStyle = '#e6ce6a';
  ctx.fillRect(26, 34, 4, 34);
  ctx.fillStyle = '#f2f1e8';
  ctx.font = '600 24px Georgia';
  ctx.fillText('Example Domain', 44, 60);
  ctx.fillStyle = '#8f8d81';
  ctx.font = '14px Segoe UI';
  ctx.fillText('This domain is for use in illustrative examples.', 26, 112);
  ctx.fillStyle = '#252721';
  ctx.fillRect(26, 142, 300, 8);
  ctx.fillRect(26, 164, 380, 8);
  ctx.fillRect(26, 186, 240, 8);
  ctx.fillStyle = '#2e2916';
  ctx.strokeStyle = '#5a4d1f';
  ctx.beginPath();
  ctx.roundRect(26, 214, 150, 26, 7);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#e6ce6a';
  ctx.font = '12px Segoe UI';
  ctx.fillText('More information...', 42, 231);
  return canvas.toDataURL('image/png');
}

// Chrome stops the extension worker when idle, which closes the panel port.
const PORT_RECONNECT_MS = 250;

class ChromeTransport {
  constructor() {
    this.listeners = new Set();
    this.port = null;
    this.connect();
  }
  connect() {
    if (this.port) return;
    this.port = chrome.runtime.connect({ name: 'skein-panel' });
    this.port.onMessage.addListener((msg) => {
      if (msg?.type === 'bridge/event' && msg.event) this.emit(msg.event);
    });
    this.port.onDisconnect.addListener(() => {
      this.port = null;
      this.emit({ type: 'worker-lost' });
      setTimeout(() => this.reconnect(), PORT_RECONNECT_MS);
    });
  }
  reconnect() {
    try {
      this.connect();
    } catch {
      this.emit({ type: 'connection', state: { connection: 'disconnected' } });
    }
  }
  onEvent(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  emit(event) {
    for (const cb of this.listeners) cb(event);
  }
  request(type, payload = {}) {
    return chrome.runtime.sendMessage({ type, ...payload });
  }
  send(msg) {
    this.connect();
    this.port.postMessage(msg);
  }
}

const transport = IS_E2E ? new MockTransport() : new ChromeTransport();

// ---------- Global state rendering ----------

function applyState(next) {
  if (!next) return;
  S.connection = next.connection ?? S.connection;
  S.appInfo = next.appInfo ?? S.appInfo;
  S.models = Array.isArray(next.models) ? next.models : S.models;
  S.actionLog = Array.isArray(next.actionLog) ? next.actionLog : S.actionLog;
  S.sites = Array.isArray(next.sites) ? next.sites : S.sites;
  S.nativeConnected = Boolean(next.nativeConnected ?? S.nativeConnected);
  S.lastError = next.lastError ?? S.lastError;
  S.clients = Array.isArray(next.clients) ? next.clients : S.clients;
  if (typeof next.scopeGrouping === 'boolean') S.scopeGrouping = next.scopeGrouping;
  if (Array.isArray(next.browserHooks)) S.browserHooks = next.browserHooks;
  if (typeof next.fullAccess === 'boolean') S.fullAccess = next.fullAccess;
  if (typeof next.allowAllSites === 'boolean') S.allowAllSites = next.allowAllSites;
  if (typeof next.agentCursor === 'boolean') S.agentCursor = next.agentCursor;
  if (typeof next.paired === 'boolean') S.paired = next.paired;
  if (typeof next.pairedAt === 'number') S.pairedAt = next.pairedAt;
  if (next.agent && typeof next.agent === 'object') S.agent = next.agent;
  if (S.connection === 'connected') S.modelId = chooseModel(S.models, S.modelId || savedModelId());
  renderConnection();
  renderModels();
  renderSites();
  renderLog();
  renderScopeToggle();
  renderOnboarding();
}

function standaloneReady() {
  return Boolean(S.agent?.configured);
}

function needsPairingCode() {
  return S.connection !== 'connected' && (S.connection === 'pairing' || S.connection === 'revoked' || !S.paired);
}

function statusInfo() {
  const state = S.connection || 'idle';
  if (state === 'connected') {
    const short = t('statusConnected');
    return { state, dataState: 'connected', mode: 'skein', short, full: `Skein: ${short}` };
  }
  if (standaloneReady()) {
    const label = t('standaloneBadge');
    return { state, dataState: 'standalone', mode: 'standalone', short: label, full: label };
  }
  const key = {
    connecting: 'connecting',
    pairing: 'pairing',
    disconnected: 'disconnected',
    revoked: 'revoked',
    error: 'error',
    'no-client': 'noClient',
    idle: 'connecting',
  }[state] || 'connecting';
  const offline = state === 'disconnected' || state === 'no-client';
  const short = offline ? t('skeinOffline') : t(key);
  const dataState = state === 'idle' ? 'connecting' : state === 'no-client' ? 'disconnected' : state;
  return { state, dataState, mode: 'offline', short, full: short };
}

function renderConnection() {
  const pill = $('statusPill');
  const info = statusInfo();
  pill.dataset.state = info.dataState;
  pill.dataset.mode = info.mode;
  pill.setAttribute('title', info.full);
  pill.setAttribute('aria-label', info.full);
  $('statusPrefix').classList.toggle('hidden', info.mode !== 'skein');
  $('statusText').textContent = info.short;
  let subText;
  if (info.state === 'connected') subText = t('connectedSub');
  else if (standaloneReady()) subText = t('standaloneSub');
  else if (info.state === 'pairing') subText = t('pairingSub');
  else if (info.state === 'revoked') subText = t('revokedSub');
  else if (info.state === 'error') subText = S.lastError || t('offlineSub');
  else if (S.paired) subText = t('offlinePairedSub');
  else subText = t('offlineSub');
  $('settingsConnState').textContent = info.full;
  $('settingsConnSub').textContent = subText;
  const hidePair = !needsPairingCode();
  $('pairFields').classList.toggle('hidden', hidePair);
  $('pairBtn').classList.toggle('hidden', hidePair);
  $('disconnectBtn').classList.toggle('hidden', !S.paired && S.connection !== 'connected');
  renderOnboarding();
}

function renderOnboarding() {
  if (!S.messages.length) {
    const ready = standaloneReady();
    const show = needsPairingCode() && !ready;
    $('onboardingConnect').classList.toggle('hidden', !show);
    $('onboardingActions').classList.toggle('hidden', !show);
    $('suggestions').classList.toggle('hidden', show);
    const notice = $('standaloneNotice');
    const showNotice = S.connection !== 'connected' && ready;
    notice.classList.toggle('hidden', !showNotice);
    if (showNotice) notice.textContent = t('standaloneNotice').replace('{model}', S.agent?.model || '—');
  }
}

function renderModels() {
  const select = $('modelSelect');
  const current = S.modelId;
  select.innerHTML = '';
  select.setAttribute('aria-label', t('modelTitle'));
  if (S.connection === 'connected') {
    select.disabled = false;
    select.title = t('modelTitle');
    if (!S.models.length) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = t('skeinDefault');
      select.appendChild(opt);
      return;
    }
    for (const model of S.models) {
      const opt = document.createElement('option');
      opt.value = model.id;
      opt.textContent = model.label || model.id;
      if (model.id === current) opt.selected = true;
      select.appendChild(opt);
    }
    return;
  }
  const usableProfiles = S.agentProfiles.filter((profile) => validateAgentConfig(profile).ok);
  if (standaloneReady() && usableProfiles.length > 1) {
    select.disabled = false;
    select.title = t('modelTitle');
    for (const profile of usableProfiles) {
      const option = document.createElement('option');
      option.value = profile.id;
      option.textContent = profile.name || profile.model;
      select.appendChild(option);
    }
    select.value = S.activeProfileId || usableProfiles[0].id;
    return;
  }
  select.disabled = true;
  select.title = t('agentStandaloneModelTitle');
  const opt = document.createElement('option');
  opt.value = '';
  if (standaloneReady()) {
    opt.textContent = S.agent?.model || t('standaloneModel');
  } else {
    opt.textContent = t('skeinDefault');
  }
  select.appendChild(opt);
}

function renderContext() {
  const tab = S.tab;
  $('contextTitle').textContent = tab?.title || t('thisPage');
  $('contextMeta').textContent = tab?.url || t('waitingTab');
  $('usePageBtn').setAttribute('aria-pressed', String(S.attachPage));
  $('usePageBtn').setAttribute('title', t('usePage'));
  $('usePageLabel').textContent = t('usePage');
  $('askSelectionBtn').textContent = t('askSelection');
  $('askSelectionBtn').setAttribute('data-testid', 'ask-selection');
  $('attachState').textContent = S.attachPage ? t('pageContextOn') : t('pageContextOff');
  const selection = (S.context?.selection || S.selection || '').trim();
  const chip = $('selectionChip');
  const row = $('selectionRow');
  if (selection) {
    chip.classList.remove('hidden');
    row.classList.remove('hidden');
    $('selectionText').textContent = selection.slice(0, 160);
    $('askSelectionBtn').disabled = false;
  } else {
    chip.classList.add('hidden');
    row.classList.add('hidden');
    $('askSelectionBtn').disabled = true;
  }
}

function toolStatus(tool) {
  if (tool.status === 'error' || tool.status === 'failed') return 'error';
  if (tool.status === 'aborted' || tool.status === 'stopped') return 'stopped';
  if (tool.status === 'end' || tool.status === 'completed' || tool.status === 'ok' || tool.status === 'done') return 'ok';
  return 'running';
}

function renderToolRows(tools) {
  if (!tools?.length) return '';
  return tools
    .map((tool) => {
      const status = toolStatus(tool);
      const glyph = status === 'error' ? '✕' : status === 'ok' ? '✓' : status === 'stopped' ? '–' : '<span class="spinner" aria-hidden="true"></span>';
      const detail = tool.detail ? `<span class="tool-arg">· ${escapeHtml(tool.detail)}</span>` : '';
      return `<div class="tool-pill" data-status="${status}" data-tool="${escapeHtml(tool.name || '')}" title="${escapeHtml(tool.name || '')}" data-testid="tool-pill"><span class="tool-glyph" aria-hidden="true">${glyph}</span><span class="tool-name">${escapeHtml(tool.name ? toolLabel(tool.name, currentLang()) : t('browserTool'))}</span>${detail}</div>`;
    })
    .join('');
}

function sourceChip(source, i) {
  const url = escapeHtml(source.url);
  return `<button class="source-chip" data-source-index="${i}" data-url="${url}" data-testid="source-chip" title="${url}">${i + 1}. ${escapeHtml(source.title || source.url)}</button>`;
}

function messageActions(msg) {
  if (msg.role !== 'assistant' || msg.status === 'streaming') return '';
  const copy = msg.text
    ? `<button class="msg-action" data-msg-action="copy" data-testid="msg-copy" type="button">${escapeHtml(t('copyAnswer'))}</button>`
    : '';
  return `<div class="msg-actions">${copy}<button class="msg-action msg-retry" data-msg-action="retry" data-testid="msg-retry" type="button">${escapeHtml(t('retryAnswer'))}</button></div>`;
}

function messageHtml(msg) {
  if (msg.role === 'user') return `<div class="bubble">${escapeHtml(msg.text)}</div>`;
  const failed = msg.status === 'error';
  const label = failed ? t('errorPrefix') : msg.stopped ? t('stopped') : '';
  const toolRows = renderToolRows(msg.tools);
  const typing = msg.status === 'streaming' ? '<span class="typing" aria-hidden="true"><i></i><i></i><i></i></span>' : '';
  const sources = (msg.sources || []).map(sourceChip).join('');
  return [
    label && `<div class="msg-meta">Skein · ${label}</div>`,
    toolRows && `<div class="tool-steps">${toolRows}</div>`,
    `<div class="assistant-body">${markdown(msg.text || '')}${typing}</div>`,
    msg.notice && `<div class="turn-notice" data-testid="turn-notice">${escapeHtml(msg.notice)}</div>`,
    failed && `<div class="msg-error" data-testid="msg-error">${escapeHtml(msg.error || t('unknownError'))}</div>`,
    ...(msg.images || []).map((src) => `<img class="answer-image" alt="${t('screenshotAlt')}" src="${src}" />`),
    sources && `<div class="sources" data-testid="sources">${sources}</div>`,
    messageActions(msg),
  ]
    .filter(Boolean)
    .join('');
}

const FOLLOW_DISTANCE_PX = 60;
const STREAM_RENDER_MS = 40;
/** @type {WeakMap<object, { el: HTMLElement, html: string }>} */
const renderedMessages = new WeakMap();
let streamRenderTimer = null;

function messageElement(msg) {
  let entry = renderedMessages.get(msg);
  if (!entry) {
    const el = document.createElement('div');
    el.className = `msg ${msg.role}`;
    el.dataset.testid = `msg-${msg.role}`;
    entry = { el, html: '' };
    renderedMessages.set(msg, entry);
  }
  if (msg.role === 'assistant') entry.el.dataset.status = msg.status || 'done';
  const html = messageHtml(msg);
  if (html !== entry.html) {
    entry.el.innerHTML = html;
    entry.html = html;
  }
  return entry.el;
}

/** Only messages that changed are redrawn, and the reader's scroll position is kept unless they are at the end. */
function renderMessages({ follow = false } = {}) {
  clearTimeout(streamRenderTimer);
  streamRenderTimer = null;
  const root = $('messages');
  const atEnd = root.scrollHeight - root.scrollTop - root.clientHeight < FOLLOW_DISTANCE_PX;
  const wanted = S.messages.map(messageElement);
  const kept = new Set(wanted);
  for (const el of root.querySelectorAll('.msg')) if (!kept.has(el)) el.remove();
  for (const el of wanted) if (!el.isConnected) root.appendChild(el);
  $('emptyState').classList.toggle('hidden', S.messages.length > 0);
  root.setAttribute('aria-busy', String(S.busy));
  if (!S.messages.length) renderOnboarding();
  else if (follow || atEnd) root.scrollTop = root.scrollHeight;
}

function scheduleMessagesRender() {
  streamRenderTimer ??= setTimeout(renderMessages, STREAM_RENDER_MS);
}

function openMessageLink(event) {
  const target = event.target.closest('[data-open-url], .source-chip');
  if (!target) return;
  event.preventDefault();
  void transport.request('panel/open-url', { url: target.dataset.openUrl || target.dataset.url }).catch(() => undefined);
}

function faviconHtml(url, cls = 'scope-favicon') {
  if (url && /^(https?:|data:)/i.test(url)) return `<img class="${cls}" src="${escapeHtml(url)}" alt="" />`;
  return `<span class="scope-dot" aria-hidden="true"></span>`;
}

function renderScopeTabs() {
  const row = $('scopeTabs');
  const tabs = Array.isArray(S.scope) ? S.scope : [];
  if (!tabs.length) {
    row.classList.add('hidden');
    row.innerHTML = '';
    return;
  }
  row.classList.remove('hidden');
  const chips = tabs
    .map((tab) => {
      const title = tab.title || tab.url || t('untitled');
      const active = Boolean(tab.active);
      return `<div class="scope-chip${active ? ' active' : ''}" role="button" tabindex="0" data-testid="scope-tab-chip" data-tab-id="${tab.tabId}" data-active="${active}" aria-current="${active ? 'page' : 'false'}" title="${escapeHtml(title)}">${faviconHtml(tab.favIconUrl)}<span class="scope-chip-title">${escapeHtml(title)}</span><button type="button" class="scope-remove" data-scope-remove="${tab.tabId}" aria-label="${escapeHtml(t('scopeRemove'))}" title="${escapeHtml(t('scopeRemove'))}">×</button></div>`;
    })
    .join('');
  row.innerHTML = `${chips}<button type="button" class="scope-add" data-testid="scope-add-tab" title="${escapeHtml(t('scopeAdd'))}" aria-label="${escapeHtml(t('scopeAdd'))}">＋</button>`;
  row.setAttribute('aria-label', t('scopeGroupTitle'));
}

function renderScopeToggle() {
  const input = $('scopeGroupToggle');
  if (input) input.checked = Boolean(S.scopeGrouping);
  $('agentCursorToggle').checked = S.agentCursor;
  const allowAll = $('allowAllSitesToggle');
  $('fullAccessToggle').disabled = !S.allowAllSites;
  $('fullAccessToggle').checked = Boolean(S.fullAccess && S.allowAllSites);
  if (allowAll) allowAll.checked = Boolean(S.allowAllSites);
}

function renderLog() {
  const list = $('logList');
  const hooks = S.browserHooks || [];
  const latest = hooks.at(-1);
  const summary = latest ? '<details class="log-entry"><summary>' + (currentLang() === 'ru' ? 'Хуки браузера' : 'Browser hooks') +
    ' · ' + hooks.length + '</summary>' + [...hooks].reverse().map((row) =>
    '<div class="log-meta">' + escapeHtml(row.event + ' · ' + row.method + ' · ' + row.status + ' · ' + row.durationMs + ' ms') + '</div>').join('') + '</details>' : '';
  if (!S.actionLog.length && !summary) {
    list.innerHTML = `<p class="empty-list">${escapeHtml(t('logEmpty'))}</p>`;
    return;
  }
  list.innerHTML = summary + [...S.actionLog]
    .reverse()
    .slice(0, 100)
    .map(
      (entry) => `<div class="log-entry" data-testid="log-entry">
        <div class="log-action">${escapeHtml(entry.action)}</div>
        <span class="log-outcome" data-outcome="${escapeHtml(entry.outcome)}">${escapeHtml(outcomeLabel(entry.outcome, currentLang()))}</span>
        <div class="log-meta">${formatTime(entry.at)} · ${escapeHtml(entry.tabTitle || entry.detail || '')}</div>
      </div>`,
    )
    .join('');
}

function renderSites() {
  const list = $('sitesList');
  if (!S.sites.length) {
    list.innerHTML = `<p class="fine-print">${escapeHtml(t('noSites'))}</p>`;
    return;
  }
  list.innerHTML = S.sites
    .map(
      (site) => `<div class="row" data-testid="site-row">
        <div class="row-main">
          <div class="row-title">${escapeHtml(site.origin)}</div>
          <div class="row-sub">${site.readOnly ? t('readOnly') : t('allowFull')}</div>
        </div>
        <button class="btn small danger" data-remove-site="${escapeHtml(site.origin)}" type="button">${t('remove')}</button>
      </div>`,
    )
    .join('');
  for (const btn of list.querySelectorAll('[data-remove-site]')) {
    btn.addEventListener('click', () => {
      transport.send({ type: 'panel/site-remove', origin: btn.dataset.removeSite });
      S.sites = S.sites.filter((s) => s.origin !== btn.dataset.removeSite);
      renderSites();
    });
  }
}

function chatTitleFrom(messages) {
  const firstUser = messages.find((m) => m.role === 'user' && m.text);
  const text = String(firstUser?.text || '').replace(/\s+/g, ' ').trim();
  if (!text) return t('newChat');
  return text.length > 58 ? `${text.slice(0, 57)}…` : text;
}

function renderChats() {
  const list = $('chatsList');
  if (!S.chats.length) {
    list.innerHTML = `<p class="empty-list">${escapeHtml(t('chatsEmpty'))}</p>`;
    return;
  }
  const query = $('chatFilter').value.trim().toLocaleLowerCase();
  const matches = S.chats.filter((chat) => !query || chat.title.toLocaleLowerCase().includes(query) ||
    chat.messages.some((m) => m.text?.toLocaleLowerCase().includes(query)));
  if (!matches.length) {
    list.innerHTML = '<p class="empty-list">' + escapeHtml(t('noMatches')) + '</p>';
    return;
  }
  list.innerHTML = matches
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .map((chat) => {
      const count = (chat.messages || []).filter((m) => m.role === 'user').length || 1;
      return `<div class="chat-entry${chat.id === S.chatId ? ' current' : ''}" data-testid="chat-row">
        <button class="chat-open" data-open-chat="${escapeHtml(chat.id)}" type="button">
          <span class="row-title chat-title">${escapeHtml(chat.title || t('newChat'))}</span>
          <span class="row-sub">${formatTime(chat.updatedAt)} · ${escapeHtml(tf('chatMessages', count))}</span>
        </button>
        <button class="chat-export" data-export-chat="${escapeHtml(chat.id)}" data-testid="chat-export" type="button" aria-label="${escapeHtml(t('exportChat'))}" title="${escapeHtml(t('exportChat'))}">↓</button>
        <button class="chat-delete" data-delete-chat="${escapeHtml(chat.id)}" type="button" aria-label="${escapeHtml(t('deleteChat'))}" title="${escapeHtml(t('deleteChat'))}">×</button>
      </div>`;
    })
    .join('');
}

function applyLanguage() {
  document.documentElement.lang = currentLang();
  document.title = t('docTitle');
  $('composer').placeholder = t('composer');
  $('composer').setAttribute('aria-label', t('composer'));
  $('sendBtn').setAttribute('aria-label', t('send'));
  $('sendBtn').setAttribute('title', t('send'));
  $('stopBtn').setAttribute('aria-label', t('stop'));
  $('stopBtn').setAttribute('title', t('stop'));
  $('settingsBtn').setAttribute('aria-label', t('settings'));
  $('settingsBtn').setAttribute('title', t('settings'));
  $('logBtn').setAttribute('aria-label', t('actionLog'));
  $('logBtn').setAttribute('title', t('actionLog'));
  $('chatFilter').placeholder = t('findChats');
  $('chatFilter').setAttribute('aria-label', t('findChats'));
  $('chatsBtn').setAttribute('aria-label', t('chatHistory'));
  $('chatsBtn').setAttribute('title', t('chatHistory'));
  $('newChatBtn').setAttribute('aria-label', t('newChat'));
  $('newChatBtn').setAttribute('title', t('newChat'));
  $('attachBtn').setAttribute('aria-label', t('composerAddTab'));
  $('attachBtn').setAttribute('title', t('composerAddTab'));
  $('tabsBtn').setAttribute('aria-label', t('openTabs'));
  $('tabsBtn').setAttribute('title', t('openTabs'));
  $('taskCardStop').setAttribute('aria-label', t('stop'));
  $('taskCardStop').setAttribute('title', t('stop'));
  $('clearSelectionBtn').setAttribute('aria-label', t('clearSelection'));
  $('clearSelectionBtn').setAttribute('title', t('clearSelection'));
  $('contextEyebrow').textContent = t('page');
  $('emptyState').querySelector('.empty-title').textContent = t('emptyTitle');
  $('emptyState').querySelector('.empty-desc').textContent = t('emptyDesc');
  $('onboardingConnect').querySelector('.onboarding-title').textContent = t('onboardingTitle');
  $('onboardingText').textContent = t('onboardingText');
  $('onboardingBtn').textContent = t('onboardingBtn');
  $('onboardingAgentBtn').textContent = t('onboardingAgent');
  for (let i = 0; i < 4; i += 1) {
    const btn = document.querySelectorAll('[data-suggest]')[i];
    if (!btn) continue;
    const text = currentLang() === 'ru' ? btn.dataset.suggestRu : btn.dataset.suggestEn;
    btn.textContent = text;
    btn.dataset.suggest = text;
  }
  $('clearHistoryBtn').textContent = t('clearChat');
  $('clearHistoryBtn').setAttribute('aria-label', t('clearChat'));
  $('settingsTitle').textContent = t('settings');
  $('secConnection').textContent = t('secConnection');
  $('secAgent').textContent = t('secAgent');
  $('agentIntro').textContent = t('agentIntro');
  $('agentProfileSelectLabel').textContent = t('agentProfilesLabel');
  $('agentProfileNameLabel').textContent = t('agentProfileNameLabel');
  $('agentProfileName').placeholder = t('agentProfileNamePlaceholder');
  $('agentProfileDelete').textContent = t('agentProfileDelete');
  renderAgentProfiles();
  $('agentProviderLabel').textContent = t('agentProviderLabel');
  $('agentProvider').options[0].textContent = t('agentProviderOpenAI');
  $('agentProvider').options[1].textContent = t('agentProviderAnthropic');
  $('agentBaseUrlLabel').textContent = t('agentBaseUrlLabel');
  $('agentPresetsLabel').textContent = t('agentPresetsLabel');
  for (const btn of document.querySelectorAll('[data-agent-preset]')) {
    const name = btn.dataset.agentPreset || '';
    const key = `agentPreset${name ? name[0].toUpperCase() + name.slice(1) : ''}`;
    btn.textContent = t(key);
  }
  $('agentApiKeyLabel').textContent = t('agentApiKeyLabel');
  $('agentKeyHint').textContent = t('agentKeyHint');
  $('agentModelLabel').textContent = t('agentModelLabel');
  $('agentLoadModels').textContent = t('agentLoadModels');
  $('agentSave').textContent = t('agentSave');
  $('agentTest').textContent = t('agentTest');
  renderAgentSettings();
  if ($('agentStatus').dataset.state === 'idle') setAgentStatus(t('agentStatusIdle'), 'idle');
  $('secScope').textContent = t('secScope');
  $('secLanguage').textContent = t('secLanguage');
  $('secAllowed').textContent = t('secAllowed');
  $('allowAllTitle').textContent = t('allowAllTitle');
  $('rememberChatsTitle').textContent = t('rememberChatsTitle');
  $('rememberChatsHint').textContent = t('rememberChatsHint');
  $('fullAccessTitle').textContent = t('fullAccessTitle');
  $('fullAccessHint').textContent = t('fullAccessHint');
  $('allowAllSub').textContent = t('allowAllSub');
  $('secPrivacy').textContent = t('secPrivacy');
  $('secAbout').textContent = t('secAbout');
  $('reconnectBtn').textContent = t('reconnect');
  $('pairCodeLabel').textContent = t('pairCodeLabel');
  $('pairPortLabel').textContent = t('pairPortLabel');
  $('pairPort').placeholder = t('pairPortPlaceholder');
  $('pairBtn').textContent = t('pair');
  $('disconnectBtn').textContent = t('disconnect');
  $('scopeToggleTitle').textContent = t('scopeGroupTitle');
  $('scopeToggleSub').textContent = t('scopeGroupSub');
  $('langLabel').textContent = t('langLabel');
  $('langSelect').options[0].textContent = t('langAuto');
  $('themeNote').textContent = t('themeNote');
  $('clearLogBtn').textContent = t('clearLog');
  $('clearHistorySettingsBtn').textContent = t('clearHistory');
  $('privacyText').textContent = t('privacyText');
  $('aboutVersion').parentElement.innerHTML = `<span id="aboutVersion"></span><br />${escapeHtml(t('aboutLine'))}`;
  $('tabsTitle').textContent = t('openTabsTitle');
  $('tabsSub').textContent = t('openTabsSub');
  $('logTitle').textContent = t('actionLog');
  $('logSub').textContent = t('logSub');
  $('chatsTitle').textContent = t('chatsTitle');
  $('chatsSub').textContent = t('chatsSub');
  $('chatsNewBtn').textContent = t('newChat');
  $('chatsNewBtn').setAttribute('aria-label', t('newChat'));
  for (const closeBtn of document.querySelectorAll('[data-close]')) {
    closeBtn.setAttribute('aria-label', t('close'));
    closeBtn.setAttribute('title', t('close'));
  }
  const version = typeof chrome !== 'undefined' && chrome.runtime?.getManifest ? chrome.runtime.getManifest().version : '';
  $('aboutVersion').textContent = `Skein Browser Connector ${version}`.trimEnd();
  $('cursorToggleTitle').textContent = t('cursorToggleTitle');
  $('cursorToggleSub').textContent = t('cursorToggleSub');
  $('queueLabel').textContent = t('queueLabel');
  renderSettingsNav();
  renderMode();
  renderAll();
  renderQueue();
  document.documentElement.classList.remove('i18n-pending');
}

function renderSettingsNav() {
  const nav = $('settingsNav');
  nav.setAttribute('aria-label', t('settingsNav'));
  nav.innerHTML = [...document.querySelectorAll('#settingsSheet .sheet-section h3[id]')]
    .map((heading) => `<button type="button" class="sheet-nav-item" data-goto="${heading.id}">${escapeHtml(heading.textContent)}</button>`)
    .join('');
}

function goToSettingsSection(event) {
  const item = event.target.closest('[data-goto]');
  if (!item) return;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  $(item.dataset.goto).scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
}

function renderMode() {
  const btn = $('modeBtn');
  const auto = S.mode === 'auto';
  btn.dataset.mode = auto ? 'auto' : 'ask';
  btn.setAttribute('aria-pressed', String(auto));
  btn.setAttribute('title', auto ? t('modeHintAuto') : t('modeHintAsk'));
  btn.setAttribute('aria-label', `${t('modeLabel')}: ${auto ? t('modeAuto') : t('modeAsk')}`);
  $('modeLabel').textContent = auto ? t('modeAuto') : t('modeAsk');
}

function renderTaskCard() {
  const card = $('taskCard');
  const visible = S.mode === 'auto' && S.task.state !== 'idle';
  card.classList.toggle('hidden', !visible);
  if (!visible) return;
  const state = S.task.state;
  card.dataset.state = state;
  $('taskCardTitle').textContent = S.task.title || t('taskFallbackTitle');
  let meta = '';
  if (state === 'running') meta = `${t('taskRunning')}${S.task.step ? ` · ${toolLabel(S.task.step, currentLang())}` : ''}`;
  else if (state === 'waiting') meta = t('taskWaiting');
  else if (state === 'done') meta = t('taskDone');
  else if (state === 'stopped') meta = t('taskStopped');
  else if (state === 'error') meta = t('taskError');
  $('taskCardMeta').textContent = meta;
}

function renderAll() {
  renderConnection();
  renderModels();
  renderContext();
  renderMessages();
  renderScopeTabs();
  renderScopeToggle();
  renderTaskCard();
  renderSites();
  renderLog();
  renderChats();
}

// ---------- Chat state and stream events ----------

function assistantMessage() {
  let msg = S.messages[S.messages.length - 1];
  if (!msg || msg.role !== 'assistant') {
    msg = { role: 'assistant', text: '', tools: [], sources: [], images: [], status: 'streaming' };
    S.messages.push(msg);
  }
  return msg;
}

function setTaskWaiting(waiting) {
  if (waiting) {
    if (S.mode === 'auto' && (S.task.state === 'running' || S.task.state === 'waiting')) {
      S.task.state = 'waiting';
      renderTaskCard();
    }
  } else if (S.task.state === 'waiting') {
    S.task.state = S.busy ? 'running' : 'idle';
    if (S.task.state === 'idle') S.task.step = '';
    renderTaskCard();
  }
}

function settleOpenTools(msg, status) {
  if (!msg?.tools?.length) return;
  for (const tool of msg.tools) {
    if (tool.status === 'start' || tool.status === 'running') tool.status = status;
  }
}

function finishTurn() {
  S.requestId = null;
  forgetRunningTurn();
  saveHistory();
}

function handleChatEvent(requestId, event) {
  if (requestId && requestId !== S.requestId) return;
  if (event.type === 'thinking' && S.messages.at(-1)?.notice === t('thinking')) return;
  assistantMessage().notice = '';
  switch (event.type) {
    case 'accepted':
    case 'started':
      S.busy = true;
      assistantMessage();
      if (S.task.state === 'idle' || S.task.state === 'done' || S.task.state === 'stopped' || S.task.state === 'error') {
        const lastUser = [...S.messages].reverse().find((m) => m.role === 'user');
        S.task = { state: 'running', title: lastUser ? chatTitleFrom([lastUser]).slice(0, 64) : t('taskFallbackTitle'), step: '' };
      } else if (S.task.state !== 'waiting') {
        S.task.state = 'running';
      }
      break;
    case 'tool': {
      const msg = assistantMessage();
      if (event.name) {
        msg.tools.push({ name: event.name, detail: event.detail || '', status: 'start' });
        S.task.step = event.name;
        if (S.task.state === 'running' || S.task.state === 'idle') S.task.state = 'running';
      } else if (msg.tools.length) {
        msg.tools[msg.tools.length - 1].status = event.status || 'end';
        if (event.error) msg.tools[msg.tools.length - 1].detail = event.error;
      }
      break;
    }
    case 'delta': {
      const msg = assistantMessage();
      msg.text += event.text || '';
      scheduleMessagesRender();
      return;
    }
    case 'thinking':
      assistantMessage().notice = t('thinking');
      break;
    case 'retry':
      assistantMessage().notice = tf('retrying', event.attempt || 1);
      break;
    case 'sources': {
      const msg = assistantMessage();
      const existing = new Set(msg.sources.map((s) => s.url));
      for (const source of event.sources || []) {
        if (!existing.has(source.url)) msg.sources.push(source);
      }
      break;
    }
    case 'image': {
      const msg = assistantMessage();
      msg.images.push(event.dataUrl);
      break;
    }
    case 'done': {
      S.busy = false;
      if (S.confirm || S.permission) closeModal();
      const msg = assistantMessage();
      settleOpenTools(msg, 'end');
      msg.status = 'done';
      S.task.state = 'done';
      S.task.step = '';
      finishTurn();
      break;
    }
    case 'aborted': {
      S.busy = false;
      if (S.confirm || S.permission) closeModal();
      const msg = assistantMessage();
      settleOpenTools(msg, 'aborted');
      msg.stopped = true;
      msg.status = 'aborted';
      S.task.state = 'stopped';
      S.task.step = '';
      finishTurn();
      break;
    }
    case 'error': {
      S.busy = false;
      if (S.confirm || S.permission) closeModal();
      const msg = assistantMessage();
      settleOpenTools(msg, 'error');
      msg.status = 'error';
      msg.error = event.error || t('unknownError');
      S.task.state = 'error';
      S.task.step = '';
      finishTurn();
      break;
    }
    default:
      break;
  }
  renderBusy();
  renderTaskCard();
  renderMessages();
  if (event.type === 'done') sendNextQueued();
  if (event.type === 'aborted' || event.type === 'error') returnQueueToComposer();
}

function sendNextQueued() {
  const [next, ...rest] = S.queue;
  if (!next) return;
  S.queue = rest;
  renderQueue();
  sendPrompt(next);
}

function returnQueueToComposer() {
  if (!S.queue.length) return;
  const composer = $('composer');
  composer.value = [...S.queue, composer.value.trim()].filter(Boolean).join('\n\n');
  S.queue = [];
  renderQueue();
  autoResizeComposer();
  updateComposerState();
}

function renderQueue() {
  $('queueRow').classList.toggle('hidden', !S.queue.length);
  $('queueItems').innerHTML = S.queue
    .map(
      (prompt, index) =>
        `<li class="queue-item" data-testid="queue-item"><span class="queue-text" title="${escapeHtml(prompt)}">${escapeHtml(prompt)}</span><button type="button" class="queue-remove" data-unqueue="${index}" aria-label="${escapeHtml(t('queueRemove'))}" title="${escapeHtml(t('queueRemove'))}">×</button></li>`,
    )
    .join('');
}

function removeQueued(event) {
  const button = event.target.closest('[data-unqueue]');
  if (!button) return;
  const removed = Number(button.dataset.unqueue);
  S.queue = S.queue.filter((_, index) => index !== removed);
  renderQueue();
  $('composer').focus();
}

function updateComposerState() {
  const send = $('sendBtn');
  const hasText = Boolean($('composer').value.trim());
  send.disabled = !hasText;
  send.classList.toggle('hidden', S.busy && !hasText);
  const sendTitle = t(S.busy ? 'queueSend' : 'send');
  send.title = sendTitle;
  send.setAttribute('aria-label', sendTitle);
  $('composer').disabled = false;
}

function renderBusy() {
  $('stopBtn').classList.toggle('hidden', !S.busy);
  updateComposerState();
}

function onEvent(event) {
  switch (event.type) {
    case 'state':
    case 'connection':
    case 'ready':
      applyState(event.state);
      break;
    case 'worker-lost':
      if (S.busy) handleChatEvent(S.requestId, { type: 'error', error: t('workerLost') });
      break;
    case 'revoked':
      S.connection = 'revoked';
      S.paired = false;
      renderConnection();
      break;
    case 'models':
      S.models = event.models || [];
      S.modelId = chooseModel(S.models, S.modelId || savedModelId());
      renderModels();
      break;
    case 'sites':
      S.sites = event.sites || [];
      renderSites();
      break;
    case 'browser-hook':
      S.browserHooks = [...(S.browserHooks || []), event.entry].slice(-100);
      if ($('logSheet').classList.contains('open')) renderLog();
      break;
    case 'browser-hooks':
      S.browserHooks = event.entries || [];
      if ($('logSheet').classList.contains('open')) renderLog();
      break;
    case 'allow-all-sites':
      S.allowAllSites = Boolean(event.value);
      renderScopeToggle();
      break;
    case 'action-log':
      S.actionLog = event.entries || [];
      renderLog();
      break;
    case 'chat':
      if (resuming && event.requestId === S.requestId) resuming.push(event);
      else handleChatEvent(event.requestId, event.event || {});
      break;
    case 'confirm':
      showConfirm(event.request);
      break;
    case 'permission':
      showPermission(event.request);
      break;
    case 'wait-for-user':
      showWaitForUser(event.request);
      break;
    case 'wait-for-user-resolved':
      hideWaitForUser(event.id);
      break;
    case 'tab':
      if (event.tab?.id !== S.tab?.id || event.tab?.url !== S.tab?.url) {
        S.context = null;
        S.selection = '';
      }
      S.tab = event.tab;
      renderContext();
      void refreshTab();
      break;
    case 'scope-changed':
      applyScopeSnapshot(event);
      break;
    case 'ask':
      void takePendingAsk();
      break;
    case 'stop-request':
      stopPrompt();
      break;
    default:
      break;
  }
}

function applyScopeSnapshot(snapshot) {
  if (!snapshot) return;
  if (Array.isArray(snapshot.tabs)) S.scope = snapshot.tabs;
  if (typeof snapshot.status === 'string') S.scopeStatus = snapshot.status;
  if (typeof snapshot.grouping === 'boolean') S.scopeGrouping = snapshot.grouping;
  renderScopeTabs();
  renderScopeToggle();
}

// ---------- Sheets, modal ----------

const SHEETS = ['settingsSheet', 'tabsSheet', 'logSheet', 'chatsSheet'];
const SHEET_TRIGGERS = { settingsSheet: 'settingsBtn', tabsSheet: 'tabsBtn', logSheet: 'logBtn', chatsSheet: 'chatsBtn' };
let sheetReturnFocus = null;
let modalReturnFocus = null;

function focusableIn(root) {
  return [...root.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(
    (el) => el.getClientRects().length > 0,
  );
}

function trapTab(event, root) {
  const items = focusableIn(root);
  if (!items.length) {
    event.preventDefault();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  if (event.shiftKey) {
    if (document.activeElement === first || !root.contains(document.activeElement)) {
      event.preventDefault();
      last.focus();
    }
  } else if (document.activeElement === last || !root.contains(document.activeElement)) {
    event.preventDefault();
    first.focus();
  }
}

function restoreModalFocus() {
  const target = modalReturnFocus;
  modalReturnFocus = null;
  if (target && target.isConnected && typeof target.focus === 'function') target.focus();
}

// ---------- Standalone browser agent settings ----------

const AGENT_PRESETS = {
  openai: { provider: 'openai', baseUrl: 'https://api.openai.com/v1' },
  openrouter: { provider: 'openai', baseUrl: 'https://openrouter.ai/api/v1' },
  deepseek: { provider: 'openai', baseUrl: 'https://api.deepseek.com/v1' },
  ollama: { provider: 'openai', baseUrl: 'http://localhost:11434/v1' },
  anthropic: { provider: 'anthropic', baseUrl: 'https://api.anthropic.com' },
};

function setAgentStatus(text, state = 'idle') {
  const el = $('agentStatus');
  if (!el) return;
  el.textContent = text || '';
  el.dataset.state = state;
  el.setAttribute('aria-live', state === 'error' ? 'assertive' : 'polite');
}

function readAgentDraft() {
  return {
    name: $('agentProfileName').value.trim(),
    provider: $('agentProvider').value === 'anthropic' ? 'anthropic' : 'openai',
    baseUrl: $('agentBaseUrl').value.trim(),
    apiKey: $('agentApiKey').value.trim(),
    model: $('agentModel').value.trim(),
  };
}

function renderAgentProfiles() {
  const select = $('agentProfileSelect');
  if (!select) return;
  const profiles = Array.isArray(S.agentProfiles) ? S.agentProfiles : [];
  const active = S.activeProfileId || '';
  select.innerHTML = '';
  const fresh = document.createElement('option');
  fresh.value = '';
  fresh.textContent = t('agentProfileNew');
  select.appendChild(fresh);
  for (const profile of profiles) {
    const opt = document.createElement('option');
    opt.value = profile.id;
    opt.textContent = profile.name || profile.model || profile.id;
    select.appendChild(opt);
  }
  select.value = profiles.some((p) => p.id === active) ? active : '';
  const del = $('agentProfileDelete');
  if (del) del.disabled = !S.activeProfileId;
}

function renderAgentSettings() {
  const provider = $('agentProvider').value === 'anthropic' ? 'anthropic' : 'openai';
  const baseUrl = $('agentBaseUrl').value.trim().replace(/\/+$/, '');
  $('agentBaseUrl').placeholder = provider === 'anthropic' ? 'https://api.anthropic.com' : 'https://api.openai.com/v1';
  $('agentModel').placeholder = provider === 'anthropic' ? 'claude-sonnet-4-5' : 'gpt-4o-mini';
  const loadBtn = $('agentLoadModels');
  loadBtn.disabled = provider === 'anthropic';
  loadBtn.title = provider === 'anthropic' ? t('agentLoadModelsError') : '';
  for (const btn of document.querySelectorAll('[data-agent-preset]')) {
    const preset = AGENT_PRESETS[btn.dataset.agentPreset];
    const active = Boolean(preset && preset.provider === provider && preset.baseUrl === baseUrl);
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
}

async function loadAgentConfigIntoForm() {
  try {
    const profiles = await transport.request('panel/agent-profiles-get');
    if (profiles?.ok) {
      S.agentProfiles = Array.isArray(profiles.profiles) ? profiles.profiles : [];
      S.activeProfileId = profiles.activeProfileId || '';
      renderAgentProfiles();
    }
  } catch {
    // background may be waking up
  }
  try {
    const cfg = await transport.request('panel/agent-config-get');
    if (cfg && typeof cfg === 'object' && typeof cfg.provider === 'string') {
      $('agentProvider').value = cfg.provider === 'anthropic' ? 'anthropic' : 'openai';
      $('agentBaseUrl').value = cfg.baseUrl || '';
      $('agentApiKey').value = cfg.apiKey || '';
      $('agentModel').value = cfg.model || '';
      const active = (S.agentProfiles || []).find((p) => p.id === (cfg.activeProfileId || S.activeProfileId));
      $('agentProfileName').value = active?.name || '';
      if (cfg.activeProfileId !== undefined) S.activeProfileId = cfg.activeProfileId || '';
    }
  } catch {
    // background may be waking up
  }
  renderAgentProfiles();
  renderAgentSettings();
}

async function saveAgentConfig() {
  const draft = readAgentDraft();
  setAgentStatus(t('agentSaving'), 'pending');
  const res = await transport
    .request('panel/agent-config-save', { ...draft, profileId: S.activeProfileId || '' })
    .catch((err) => ({ ok: false, error: String(err) }));
  if (res?.ok) {
    if (res.agent && typeof res.agent === 'object') S.agent = res.agent;
    if (Array.isArray(res.profiles)) S.agentProfiles = res.profiles;
    if (res.activeProfileId !== undefined) S.activeProfileId = res.activeProfileId || '';
    const active = (S.agentProfiles || []).find((p) => p.id === S.activeProfileId);
    if (active) $('agentProfileName').value = active.name || '';
    renderAgentProfiles();
    renderAgentSettings();
    setAgentStatus(t('agentSaved'), 'ok');
    renderAll();
  } else {
    setAgentStatus(`${t('agentFail')}${res?.error || ''}`, 'error');
  }
}

async function selectAgentProfile(profileId) {
  if (!profileId) {
    S.activeProfileId = '';
    renderAgentProfiles();
    return;
  }
  const res = await transport.request('panel/agent-profile-select', { profileId }).catch((err) => ({ ok: false, error: String(err) }));
  if (!res?.ok) {
    setAgentStatus(`${t('agentProfileSelectFailed')}: ${res?.error || ''}`, 'error');
    await loadAgentConfigIntoForm();
    return;
  }
  if (Array.isArray(res.profiles)) S.agentProfiles = res.profiles;
  S.activeProfileId = res.activeProfileId || profileId;
  if (res.agent && typeof res.agent === 'object') S.agent = res.agent;
  const cfg = res.config || {};
  $('agentProvider').value = cfg.provider === 'anthropic' ? 'anthropic' : 'openai';
  $('agentBaseUrl').value = cfg.baseUrl || '';
  $('agentApiKey').value = cfg.apiKey || '';
  $('agentModel').value = cfg.model || '';
  const active = (S.agentProfiles || []).find((p) => p.id === S.activeProfileId);
  $('agentProfileName').value = active?.name || '';
  renderAgentProfiles();
  renderAgentSettings();
  const configured = Boolean(res.agent?.configured);
  setAgentStatus(configured ? t('agentSaved') : t('agentProfileNeedsKey'), configured ? 'ok' : 'idle');
  renderAll();
}

async function deleteAgentProfile() {
  if (!S.activeProfileId) return;
  const res = await transport.request('panel/agent-profile-delete', { profileId: S.activeProfileId }).catch((err) => ({ ok: false, error: String(err) }));
  if (!res?.ok) {
    setAgentStatus(`${t('agentFail')}${res?.error || ''}`, 'error');
    return;
  }
  if (Array.isArray(res.profiles)) S.agentProfiles = res.profiles;
  S.activeProfileId = res.activeProfileId || '';
  if (res.agent && typeof res.agent === 'object') S.agent = res.agent;
  const cfg = res.config || {};
  $('agentProvider').value = cfg.provider === 'anthropic' ? 'anthropic' : 'openai';
  $('agentBaseUrl').value = cfg.baseUrl || '';
  $('agentApiKey').value = cfg.apiKey || '';
  $('agentModel').value = cfg.model || '';
  const active = (S.agentProfiles || []).find((p) => p.id === S.activeProfileId);
  $('agentProfileName').value = active?.name || '';
  renderAgentProfiles();
  renderAgentSettings();
  setAgentStatus(t('agentProfileDeleted'), 'ok');
  renderAll();
}

async function testAgentConnection() {
  const draft = readAgentDraft();
  setAgentStatus(t('agentTesting'), 'pending');
  const res = await transport.request('panel/agent-test', draft).catch((err) => ({ ok: false, error: String(err) }));
  if (res?.ok) {
    const count = Array.isArray(res.models) ? res.models.length : 0;
    const text = count ? t('agentTestOkModels').replace('{n}', String(count)) : t('agentTestOk');
    setAgentStatus(text, 'ok');
  } else {
    setAgentStatus(`${t('agentTestFail')}${res?.error || ''}`, 'error');
  }
}

async function loadAgentModels() {
  const draft = readAgentDraft();
  if (draft.provider === 'anthropic') {
    setAgentStatus(t('agentLoadModelsError'), 'error');
    return;
  }
  setAgentStatus(t('agentModelsLoading'), 'pending');
  const res = await transport.request('panel/agent-load-models', draft).catch((err) => ({ ok: false, error: String(err) }));
  if (res?.ok && Array.isArray(res.models)) {
    const list = $('agentModelList');
    list.innerHTML = '';
    for (const model of res.models.slice(0, 300)) {
      const opt = document.createElement('option');
      opt.value = model;
      list.appendChild(opt);
    }
    const text = res.models.length ? t('agentModelsLoaded').replace('{n}', String(res.models.length)) : t('agentModelsNone');
    setAgentStatus(text, res.models.length ? 'ok' : 'error');
  } else {
    setAgentStatus(`${t('agentModelsFail')}${res?.error || ''}`, 'error');
  }
}

function closeModal() {
  $('modalRoot').classList.remove('open');
  S.confirm = null;
  S.permission = null;
  $('modal').innerHTML = '';
  $('modal').removeAttribute('aria-labelledby');
  $('modal').removeAttribute('aria-describedby');
  setTaskWaiting(false);
  restoreModalFocus();
}

function openSheet(id) {
  if (!SHEETS.includes(id)) return;
  if (!sheetReturnFocus) {
    const fallback = $(SHEET_TRIGGERS[id]);
    const active = document.activeElement;
    sheetReturnFocus = active instanceof HTMLElement && active !== document.body && active.isConnected ? active : fallback;
  }
  for (const sheet of SHEETS) {
    $(sheet).classList.remove('open');
    $(sheet).setAttribute('aria-hidden', sheet === id ? 'false' : 'true');
  }
  const target = $(id);
  target.classList.add('open');
  $('sheetBackdrop').classList.remove('hidden');
  if (id === 'settingsSheet') {
    renderSites();
    renderScopeToggle();
    renderAgentSettings();
    void loadAgentConfigIntoForm();
  }
  if (id === 'logSheet') renderLog();
  if (id === 'tabsSheet') void loadTabs();
  if (id === 'chatsSheet') renderChats();
  const focusTarget = target.querySelector('[data-close]') || focusableIn(target)[0];
  if (focusTarget) focusTarget.focus();
}

function closeSheets() {
  const wasOpen = SHEETS.some((sheet) => $(sheet).classList.contains('open'));
  for (const sheet of SHEETS) {
    $(sheet).classList.remove('open');
    $(sheet).setAttribute('aria-hidden', 'true');
  }
  $('sheetBackdrop').classList.add('hidden');
  const target = sheetReturnFocus;
  sheetReturnFocus = null;
  if (wasOpen && target && target.isConnected && typeof target.focus === 'function') target.focus();
}

let activeWaitForUserId = '';

function showWaitForUser(request) {
  if (!request?.id) return;
  activeWaitForUserId = request.id;
  const banner = $('waitUserBanner');
  if (!banner) return;
  const titleEl = $('waitUserTitle');
  const msgEl = $('waitUserMessage');
  const cancelBtn = $('waitUserCancel');
  const continueBtn = $('waitUserContinue');
  const isRu = lang() === 'ru';
  if (titleEl) titleEl.textContent = isRu ? 'Жду вашего действия' : 'Waiting for you';
  if (msgEl) msgEl.textContent = request.message || request.reason || '';
  if (cancelBtn) {
    cancelBtn.textContent = isRu ? 'Отменить' : 'Cancel';
    cancelBtn.onclick = () => {
      transport.send({ type: 'panel/user-cancel', id: request.id });
      hideWaitForUser(request.id);
    };
  }
  if (continueBtn) {
    continueBtn.textContent = isRu ? 'Продолжить' : 'Continue';
    continueBtn.onclick = () => {
      transport.send({ type: 'panel/user-continue', id: request.id });
      hideWaitForUser(request.id);
    };
  }
  banner.classList.remove('hidden');
  setTaskWaiting(true);
}

function hideWaitForUser(id) {
  if (id && activeWaitForUserId && id !== activeWaitForUserId) return;
  activeWaitForUserId = '';
  const banner = $('waitUserBanner');
  if (banner) banner.classList.add('hidden');
  setTaskWaiting(false);
}

function showConfirm(request) {
  S.confirm = request;
  if (!request.onAnswer) setTaskWaiting(true);
  if (!modalReturnFocus && document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
    modalReturnFocus = document.activeElement;
  }
  const root = $('modalRoot');
  const modal = $('modal');
  modal.setAttribute('aria-labelledby', 'confirm-title');
  modal.setAttribute('aria-describedby', request.origin ? 'confirm-desc confirm-origin' : 'confirm-desc');
  modal.innerHTML = `
    <h2 id="confirm-title" data-testid="confirm-title">${escapeHtml(request.title)}</h2>
    <p id="confirm-desc">${escapeHtml(request.description)}</p>
    <p class="modal-origin" id="confirm-origin">${escapeHtml(request.origin || '')}</p>
    <div class="modal-actions">
      <button class="btn ghost" data-confirm="0" data-testid="confirm-cancel" type="button">${escapeHtml(request.cancelLabel || t('cancel'))}</button>
      <button class="btn primary" data-confirm="1" data-testid="confirm-allow" type="button">${escapeHtml(request.confirmLabel || t('allowOnce'))}</button>
    </div>
    <p class="modal-hint" id="confirm-hint" role="status" aria-live="assertive"></p>`;
  root.classList.add('open');
  modal.querySelectorAll('[data-confirm]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const approved = btn.dataset.confirm === '1';
      if (!request.onAnswer) transport.send({ type: 'panel/confirm', id: request.id, approved });
      closeModal();
      if (request.onAnswer) request.onAnswer(approved);
    });
  });
  const cancel = modal.querySelector('[data-testid="confirm-cancel"]');
  if (cancel) cancel.focus();
}

function showPermission(request) {
  S.permission = request;
  setTaskWaiting(true);
  if (!modalReturnFocus && document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
    modalReturnFocus = document.activeElement;
  }
  const root = $('modalRoot');
  const modal = $('modal');
  modal.setAttribute('aria-labelledby', 'permission-title');
  modal.setAttribute('aria-describedby', request.origin ? 'permission-desc permission-origin' : 'permission-desc');
  modal.innerHTML = `
    <h2 id="permission-title" data-testid="permission-title">${escapeHtml(request.title)}</h2>
    <p id="permission-desc">${escapeHtml(request.description)}</p>
    <p class="modal-origin" id="permission-origin">${escapeHtml(request.origin || '')}</p>
    <div class="modal-actions">
      <button class="btn ghost" data-perm="deny" data-testid="permission-deny" type="button">${escapeHtml(request.denyLabel || t('deny'))}</button>
      <button class="btn" data-perm="readOnly" data-testid="permission-readonly" type="button">${escapeHtml(request.readOnlyLabel || t('readOnly'))}</button>
      <button class="btn" data-perm="always" data-testid="permission-always" type="button">${escapeHtml(request.allowAlwaysLabel || t('alwaysAllow'))}</button>
      <button class="btn primary" data-perm="once" data-testid="permission-allow" type="button">${escapeHtml(request.allowLabel || t('allowOnce'))}</button>
    </div>
    <p class="modal-hint" id="permission-hint" role="status" aria-live="assertive"></p>`;
  root.classList.add('open');
  modal.querySelectorAll('[data-perm]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.dataset.perm;
      transport.send({
        type: 'panel/permission',
        id: request.id,
        decision: kind === 'deny' ? 'deny' : 'allow',
        always: kind === 'always',
        readOnly: kind === 'readOnly',
      });
      closeModal();
    });
  });
  const deny = modal.querySelector('[data-testid="permission-deny"]');
  if (deny) deny.focus();
}

let tabRevision = 0;
async function refreshTab() {
  const revision = ++tabRevision;
  try {
    const res = await transport.request('panel/tab-context');
    if (revision !== tabRevision) return;
    if (res?.tab) S.tab = res.tab;
    if (res?.context) {
      S.context = res.context;
      S.selection = res.context.selection || '';
    }
    renderContext();
  } catch {
    // the tab may be changing
  }
}

async function refreshScope() {
  try {
    const res = await transport.request('panel/scope');
    if (res && Array.isArray(res.tabs)) applyScopeSnapshot(res);
  } catch {
    // background may be waking up
  }
}

async function activateScopeTab(tabId) {
  if (!Number.isInteger(tabId)) return;
  try {
    await transport.request('panel/activate-tab', { tabId });
    await refreshTab();
    await refreshScope();
  } catch {
    // tab may have been closed
  }
}

async function addScopeTab(tabId) {
  if (!S.scopeGrouping) {
    showToast(t('scopeOffToast'));
    return false;
  }
  try {
    const res = await transport.request('panel/scope-add', { tabId: Number(tabId) });
    if (res?.tabs) applyScopeSnapshot(res);
    if (res && res.ok === false) showToast(t('scopeOffToast'));
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

async function removeScopeTab(tabId) {
  try {
    const res = await transport.request('panel/scope-remove', { tabId: Number(tabId) });
    if (res?.tabs) applyScopeSnapshot(res);
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

async function loadTabs() {
  const list = $('tabsList');
  list.innerHTML = `<p class="empty-list">${escapeHtml(t('tabsLoading'))}</p>`;
  try {
    const tabs = await transport.request('panel/tabs');
    if (!Array.isArray(tabs)) throw new Error('No tabs');
    if (!tabs.length) {
      list.innerHTML = `<p class="empty-list">${escapeHtml(t('tabsEmpty'))}</p>`;
      return;
    }
    const scopeIds = new Set((S.scope || []).map((tab) => tab.tabId));
    list.innerHTML = tabs
      .map((tab) => {
        const inScope = scopeIds.has(tab.id);
        return `<div class="tab-row" data-testid="tab-row" data-tab-id="${tab.id}">
          <button class="tab-open" data-open-tab="${tab.id}" type="button">
            ${faviconHtml(tab.favIconUrl, 'tab-favicon')}
            <span class="row-main">
              <span class="row-title">${escapeHtml(tab.title || t('untitled'))}</span>
              <span class="row-sub">${escapeHtml(tab.url)}</span>
            </span>
          </button>
          <div class="tab-actions">
            ${inScope ? `<span class="tab-in-scope">✓ ${t('inGroup')}</span><button class="btn small ghost" data-remove-scope-tab="${tab.id}" type="button">${t('ungroup')}</button>` : `<button class="btn small" data-add-scope-tab="${tab.id}" data-testid="tab-scope-add" type="button">${t('groupTab')}</button>`}
          </div>
        </div>`;
      })
      .join('');
    for (const btn of list.querySelectorAll('[data-open-tab]')) {
      btn.addEventListener('click', async () => {
        await transport.request('panel/activate-tab', { tabId: Number(btn.dataset.openTab) });
        closeSheets();
        await refreshTab();
        await refreshScope();
      });
    }
    for (const btn of list.querySelectorAll('[data-add-scope-tab]')) {
      btn.addEventListener('click', async () => {
        if (await addScopeTab(btn.dataset.addScopeTab)) await loadTabs();
      });
    }
    for (const btn of list.querySelectorAll('[data-remove-scope-tab]')) {
      btn.addEventListener('click', async () => {
        if (await removeScopeTab(btn.dataset.removeScopeTab)) await loadTabs();
      });
    }
  } catch (err) {
    list.innerHTML = `<p class="empty-list empty-list-error">${escapeHtml(err instanceof Error ? err.message : String(err))}</p>`;
  }
}

// ---------- Sending ----------

const TAB_LIST_WAIT_MS = 800;

/** The tab list only adds context, so a slow browser must not hold the message back. */
async function openTabsForPrompt() {
  const list = transport.request('panel/tabs').catch(() => undefined);
  const timeout = new Promise((resolve) => setTimeout(resolve, TAB_LIST_WAIT_MS));
  const tabs = await Promise.race([list, timeout]);
  return Array.isArray(tabs) ? tabs : undefined;
}

function clearComposer() {
  $('composer').value = '';
  autoResizeComposer();
}

function sendPrompt(text) {
  const prompt = String(text ?? $('composer').value).trim();
  if (!prompt) return;
  const fromComposer = text === undefined;
  if (S.busy) {
    S.queue = [...S.queue, prompt];
    if (fromComposer) clearComposer();
    renderQueue();
    updateComposerState();
    return;
  }
  if (!S.chatId) S.chatId = newChatId();
  const requestId = `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const request = {
    type: 'panel/send',
    requestId,
    chatId: S.chatId,
    history: requestHistory(S.messages),
    previousChats: $('rememberChatsToggle').checked ? previousChats(S.chats, S.chatId) : '',
    prompt,
    modelId: S.modelId,
    tab: S.tab,
    selection: S.attachPage ? S.context?.selection || S.selection || '' : '',
    pageText: S.attachPage ? S.context?.markdown || S.context?.text || '' : '',
    mode: S.mode,
  };
  S.requestId = requestId;
  S.messages.push({ role: 'user', text: prompt });
  S.messages.push({ role: 'assistant', text: '', tools: [], sources: [], images: [], status: 'streaming' });
  S.busy = true;
  S.task = { state: 'running', title: prompt.length > 64 ? `${prompt.slice(0, 63)}…` : prompt, step: '' };
  if (fromComposer) clearComposer();
  renderMessages({ follow: true });
  renderBusy();
  renderTaskCard();
  saveHistory();
  rememberRunningTurn();
  // Pin the page at send time. Its title can arrive before its content after a tab switch.
  const attached = S.attachPage;
  const snapshot = attached && request.tab?.id
    ? transport.request('panel/tab-context', { tabId: request.tab.id, url: request.tab.url }).catch(() => null)
    : Promise.resolve(null);
  void Promise.all([openTabsForPrompt(), Promise.race([snapshot, new Promise((resolve) => setTimeout(resolve, 2500))])])
    .then(([tabs, fresh]) => {
      if (S.requestId !== requestId) return;
      if (attached && request.tab?.id) {
        const ctx = fresh?.tab?.id === request.tab.id && fresh.tab.url === request.tab.url ? fresh.context : null;
        const same = ctx?.url === request.tab.url ? ctx : null;
        request.pageText = same?.markdown || same?.text || '';
        request.selection = same?.selection || (same ? request.selection : '');
      }
      transport.send({ ...request, tabs });
    });
}

function stopPrompt() {
  if (!S.requestId) return;
  const requestId = S.requestId;
  transport.send({ type: 'panel/stop', requestId });
  handleChatEvent(requestId, { type: 'aborted' });
}

function dropQueue() {
  S.queue = [];
  renderQueue();
}

async function handleMessageAction(event) {
  const button = event.target.closest('[data-msg-action]');
  if (!button) return;
  const element = button.closest('.msg');
  const index = S.messages.findIndex((m) => renderedMessages.get(m)?.el === element);
  if (index < 0) return;
  if (button.dataset.msgAction === 'copy') {
    try {
      await navigator.clipboard.writeText(S.messages[index].text);
      showToast(t('answerCopied'));
    } catch {
      showToast(t('copyFailed'));
    }
    return;
  }
  retryFrom(index);
}

function retryFrom(index) {
  if (S.busy) return;
  const asked = S.messages.slice(0, index).findLastIndex((m) => m.role === 'user');
  if (asked < 0) return;
  const { text } = S.messages[asked];
  S.messages = S.messages.slice(0, asked);
  sendPrompt(text);
}

function exportChat(id) {
  const current = id === S.chatId && S.messages.length > 0;
  const chat = S.chats.find((item) => item.id === id);
  const messages = current ? S.messages : chat?.messages;
  if (!messages?.length) return;
  const title = chat?.title || chatTitleFrom(messages);
  const url = URL.createObjectURL(
    new Blob([chatMarkdown(messages, { title, lang: currentLang() })], { type: 'text/markdown' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = chatFileName(title);
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function askToClearHistory() {
  showConfirm({
    title: t('clearAllTitle'),
    description: t('clearAllDescription'),
    confirmLabel: t('clearAllConfirm'),
    onAnswer: (approved) => {
      if (approved) clearHistory();
    },
  });
}

async function takePendingAsk() {
  const answer = await transport.request('panel/take-ask').catch(() => null);
  if (!answer?.ask) return;
  const { kind, text } = answer.ask;
  closeSheets();
  await refreshTab().catch(() => undefined);
  S.attachPage = true;
  if (text) {
    S.selection = text;
    S.context = { ...S.context, selection: text };
  }
  renderAll();
  const prompt = { explain: t('promptExplain'), translate: t('promptTranslate'), summarize: t('promptSummarize') }[kind];
  const ready = S.connection === 'connected' || standaloneReady();
  if (prompt && ready) {
    sendPrompt(prompt);
    return;
  }
  if (prompt) $('composer').value = prompt;
  autoResizeComposer();
  updateComposerState();
  $('composer').focus();
}

function savedModelId() {
  try {
    return localStorage.getItem('skeinModel') || '';
  } catch {
    return '';
  }
}

function chooseComposerModel(event) {
  if (S.connection !== 'connected') {
    void selectAgentProfile(event.target.value);
    return;
  }
  S.modelId = event.target.value;
  try {
    localStorage.setItem('skeinModel', S.modelId);
  } catch {
    // Storage can be blocked; the choice then lasts for this session only.
  }
}

async function loadAgentProfiles() {
  const answer = await transport.request('panel/agent-profiles-get').catch(() => null);
  if (!answer?.ok || !Array.isArray(answer.profiles)) return;
  S.agentProfiles = answer.profiles;
  S.activeProfileId = answer.activeProfileId || '';
  renderModels();
}

// ---------- A turn that outlives the panel ----------

const RUNNING_TURN_KEY = 'skeinRunningTurn';
/** Events that arrive while the worker's copy of the turn is being loaded. */
let resuming = null;

function rememberRunningTurn() {
  try {
    localStorage.setItem(RUNNING_TURN_KEY, JSON.stringify({ requestId: S.requestId, chatId: S.chatId }));
  } catch {
    // storage may be full
  }
}

function forgetRunningTurn() {
  try {
    localStorage.removeItem(RUNNING_TURN_KEY);
  } catch {
    // ignore
  }
}

function readRunningTurn() {
  try {
    return JSON.parse(localStorage.getItem(RUNNING_TURN_KEY) || 'null');
  } catch {
    return null;
  }
}

/** The panel was closed during a turn: show what the turn did meanwhile and keep following it. */
async function resumeRunningTurn() {
  const running = readRunningTurn();
  if (!running?.requestId || running.chatId !== S.chatId) return;
  const { requestId } = running;
  if (S.messages.at(-1)?.role === 'assistant') S.messages.pop();
  S.requestId = requestId;
  S.busy = true;
  resuming = [];
  handleChatEvent(requestId, { type: 'started' });
  const turn = await transport.request('panel/resume', { requestId }).catch(() => null);
  const missed = resuming;
  resuming = null;
  if (S.requestId !== requestId) return;
  if (!turn) {
    handleChatEvent(requestId, { type: 'error', error: t('turnLost') });
    return;
  }
  for (const event of turn.events) handleChatEvent(requestId, event);
  for (const { seq, event } of missed) if (seq > turn.seq) handleChatEvent(requestId, event);
  if (S.requestId !== requestId) return;
  if (turn.permission) showPermission(turn.permission);
  else if (turn.confirm) showConfirm(turn.confirm);
}

function autoResizeComposer() {
  const el = $('composer');
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
}

// ---------- Local chat history ----------

const CHATS_KEY = 'skeinChats';
const CURRENT_CHAT_KEY = 'skeinCurrentChat';
const LEGACY_HISTORY_KEY = 'skeinHistory';

function newChatId() {
  return `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

const HISTORY_TIME = 'skeinChatsUpdated';
const MEMORY_KEY = 'skeinRememberChats';

function mirrorStorage(values) {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) chrome.storage.local.set(values);
  } catch {
    // chrome.storage is unavailable in plain file mode
  }
}

function persistChatStore() {
  S.chats = newestChats(S.chats);
  const chats = S.chats;
  const changed = Date.now();
  mirrorStorage({ [CHATS_KEY]: chats, [CURRENT_CHAT_KEY]: S.chatId || '', [HISTORY_TIME]: changed });
  try {
    localStorage.setItem(CHATS_KEY, JSON.stringify(chats));
    localStorage.setItem(CURRENT_CHAT_KEY, S.chatId || '');
    localStorage.setItem(HISTORY_TIME, String(changed));
  } catch {
    // storage may be full
  }
}

function saveHistory() {
  const plain = storedMessages(S.messages);
  if (!S.chatId) S.chatId = newChatId();
  const idx = S.chats.findIndex((chat) => chat.id === S.chatId);
  if (plain.length) {
    const existing = idx >= 0 ? S.chats[idx] : null;
    const title = existing?.title || chatTitleFrom(plain);
    const unchanged = existing && JSON.stringify(existing.messages) === JSON.stringify(plain);
    const entry = { id: S.chatId, title, messages: plain, updatedAt: unchanged ? existing.updatedAt : Date.now() };
    if (idx >= 0) S.chats[idx] = entry;
    else S.chats.push(entry);
  } else if (idx >= 0) {
    S.chats.splice(idx, 1);
  }
  persistChatStore();
  renderChats();
}

async function loadHistory() {
  let backup = {};
  try {
    backup = await chrome.storage.local.get([CHATS_KEY, CURRENT_CHAT_KEY, HISTORY_TIME, MEMORY_KEY]);
  } catch { /* file preview or storage unavailable */ }
  let chats = [];
  try {
    chats = parseChats(JSON.parse(localStorage.getItem(CHATS_KEY) || '[]'));
    if (!chats.length) {
      const legacyRaw = localStorage.getItem(LEGACY_HISTORY_KEY);
      const legacy = legacyRaw ? JSON.parse(legacyRaw) : [];
      if (Array.isArray(legacy) && legacy.length) {
        const messages = storedMessages(legacy);
        if (messages.length) {
          const id = newChatId();
          chats = [{ id, title: chatTitleFrom(messages), messages, updatedAt: Date.now() }];
          localStorage.removeItem(LEGACY_HISTORY_KEY);
        }
      }
    }
  } catch {
    chats = [];
  }
  let localTime = 0;
  try { localTime = Number(localStorage.getItem(HISTORY_TIME)) || 0; } catch { /* storage unavailable */ }
  const useBackup = Array.isArray(backup[CHATS_KEY]) && (backup[HISTORY_TIME] > localTime || (!chats.length && !localTime));
  if (useBackup) chats = parseChats(backup[CHATS_KEY]);
  S.chats = chats;
  let currentId = '';
  try {
    currentId = localStorage.getItem(CURRENT_CHAT_KEY) || '';
  } catch {
    currentId = '';
  }
  if (useBackup) currentId = backup[CURRENT_CHAT_KEY] || '';
  if (typeof backup[MEMORY_KEY] === 'boolean') $('rememberChatsToggle').checked = backup[MEMORY_KEY];
  const current = S.chats.find((chat) => chat.id === currentId) || (!currentId && S.chats[0]);
  if (current) {
    S.chatId = current.id;
    S.messages = restoredMessages(current.messages);
  } else {
    S.chatId = newChatId();
    S.messages = [];
  }
}

function newChat() {
  dropQueue();
  if (S.busy) stopPrompt();
  saveHistory();
  S.messages = [];
  S.requestId = null;
  S.chatId = newChatId();
  S.task = { state: 'idle', title: '', step: '' };
  persistChatStore();
  renderMessages();
  renderTaskCard();
  renderBusy();
  renderChats();
}

function clearHistory() {
  dropQueue();
  if (S.busy) stopPrompt();
  S.messages = [];
  S.chats = [];
  mirrorStorage({ [CHATS_KEY]: [], [CURRENT_CHAT_KEY]: '', [LEGACY_HISTORY_KEY]: [], [HISTORY_TIME]: Date.now() });
  S.requestId = null;
  S.chatId = newChatId();
  S.task = { state: 'idle', title: '', step: '' };
  try {
    localStorage.removeItem(CHATS_KEY);
    localStorage.removeItem(CURRENT_CHAT_KEY);
    localStorage.removeItem(LEGACY_HISTORY_KEY);
    localStorage.removeItem(HISTORY_TIME);
  } catch {
    // ignore
  }
  renderMessages();
  renderTaskCard();
  renderBusy();
  renderChats();
}

function openChat(id) {
  if (id === S.chatId) {
    closeSheets();
    return;
  }
  dropQueue();
  if (S.busy) stopPrompt();
  saveHistory();
  const chat = S.chats.find((entry) => entry.id === id);
  if (!chat) return;
  S.chatId = chat.id;
  S.messages = restoredMessages(chat.messages);
  S.task = { state: 'idle', title: '', step: '' };
  persistChatStore();
  renderMessages();
  renderTaskCard();
  renderBusy();
  renderChats();
  closeSheets();
}

function deleteChat(id) {
  if (S.chatId === id) dropQueue();
  if (S.busy && S.chatId === id) stopPrompt();
  S.chats = S.chats.filter((chat) => chat.id !== id);
  if (S.chatId === id) {
    S.messages = [];
    S.chatId = newChatId();
    S.task = { state: 'idle', title: '', step: '' };
    renderMessages();
    renderTaskCard();
    renderBusy();
  }
  persistChatStore();
  renderChats();
}

function setMode(mode) {
  S.mode = mode === 'auto' ? 'auto' : 'ask';
  try {
    localStorage.setItem('skeinMode', S.mode);
  } catch {
    // ignore
  }
  renderMode();
  renderTaskCard();
}

// ---------- Wiring ----------

async function wire() {
  try {
    const savedLang = localStorage.getItem('skeinLang');
    if (savedLang === 'en' || savedLang === 'ru' || savedLang === 'auto') {
      S.lang = savedLang;
      $('langSelect').value = savedLang;
    }
    const savedMode = localStorage.getItem('skeinMode');
    if (savedMode === 'auto' || savedMode === 'ask') S.mode = savedMode;
  } catch {
    // ignore
  }
  try { $('rememberChatsToggle').checked = localStorage.getItem(MEMORY_KEY) === 'true'; } catch { /* local storage unavailable */ }
  await loadHistory();
  transport.onEvent(onEvent);
  transport
    .request('panel/state')
    .then((state) => {
      applyState(state);
      void loadAgentProfiles();
      void takePendingAsk();
    })
    .catch(() => undefined);
  void refreshTab();
  void refreshScope();
  renderAll();
  applyLanguage();
  renderMode();
  renderTaskCard();
  renderBusy();
  void resumeRunningTurn();

  $('messages').addEventListener('click', openMessageLink);
  $('messages').addEventListener('click', handleMessageAction);
  $('queueItems').addEventListener('click', removeQueued);
  $('settingsNav').addEventListener('click', goToSettingsSection);
  $('sendBtn').addEventListener('click', () => sendPrompt());
  $('stopBtn').addEventListener('click', stopPrompt);
  $('taskCardStop').addEventListener('click', stopPrompt);
  $('newChatBtn').addEventListener('click', newChat);
  $('chatsNewBtn').addEventListener('click', () => {
    newChat();
    closeSheets();
  });
  $('composer').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      sendPrompt();
    }
  });
  $('composer').addEventListener('input', () => {
    autoResizeComposer();
    updateComposerState();
  });
  for (const suggestion of document.querySelectorAll('[data-suggest]')) {
    suggestion.addEventListener('click', () => sendPrompt(suggestion.dataset.suggest));
  }
  $('usePageBtn').addEventListener('click', () => {
    S.attachPage = !S.attachPage;
    renderContext();
  });
  $('askSelectionBtn').addEventListener('click', () => {
    const selection = (S.context?.selection || S.selection || '').trim();
    if (!selection) {
      showToast(t('selectionEmpty'));
      return;
    }
    S.attachPage = true;
    $('composer').value = currentLang() === 'ru' ? 'Объясни выделенный текст: ' : 'Explain this selection: ';
    autoResizeComposer();
    updateComposerState();
    $('composer').focus();
    renderContext();
  });
  $('clearSelectionBtn').addEventListener('click', () => {
    S.selection = '';
    if (S.context) S.context.selection = '';
    $('askSelectionBtn').disabled = true;
    renderContext();
  });
  $('tabsBtn').addEventListener('click', () => openSheet('tabsSheet'));
  $('attachBtn').addEventListener('click', () => openSheet('tabsSheet'));
  $('logBtn').addEventListener('click', () => openSheet('logSheet'));
  $('settingsBtn').addEventListener('click', () => openSheet('settingsSheet'));
  $('chatFilter').addEventListener('input', renderChats);
  $('chatsBtn').addEventListener('click', () => {
    $('chatFilter').value = '';
    openSheet('chatsSheet');
  });
  $('onboardingBtn').addEventListener('click', () => {
    openSheet('settingsSheet');
    setTimeout(() => $('pairCode').focus(), 60);
  });
  $('onboardingAgentBtn').addEventListener('click', () => {
    openSheet('settingsSheet');
    setTimeout(() => {
      $('agentSection').scrollIntoView({ block: 'start' });
      $('agentBaseUrl').focus();
    }, 80);
  });
  $('agentProfileSelect').addEventListener('change', (event) => void selectAgentProfile(event.target.value));
  $('agentProfileDelete').addEventListener('click', () => void deleteAgentProfile());
  $('agentProvider').addEventListener('change', () => renderAgentSettings());
  $('agentBaseUrl').addEventListener('input', () => renderAgentSettings());
  for (const btn of document.querySelectorAll('[data-agent-preset]')) {
    btn.addEventListener('click', () => {
      const preset = AGENT_PRESETS[btn.dataset.agentPreset];
      if (!preset) return;
      $('agentProvider').value = preset.provider;
      $('agentBaseUrl').value = preset.baseUrl;
      renderAgentSettings();
    });
  }
  $('agentSave').addEventListener('click', () => void saveAgentConfig());
  $('agentTest').addEventListener('click', () => void testAgentConnection());
  $('agentLoadModels').addEventListener('click', () => void loadAgentModels());
  for (const close of document.querySelectorAll('[data-close]')) {
    close.addEventListener('click', closeSheets);
  }
  $('sheetBackdrop').addEventListener('click', closeSheets);
  $('modelSelect').addEventListener('change', chooseComposerModel);
  window.addEventListener('focus', () => {
    if (S.connection === 'connected') void transport.request('panel/refresh-models').catch(() => undefined);
  });
  $('modeBtn').addEventListener('click', () => setMode(S.mode === 'auto' ? 'ask' : 'auto'));
  $('reconnectBtn').addEventListener('click', () => {
    transport.request('panel/connect-native').catch(() => undefined);
    transport.send({ type: 'panel/refresh' });
  });
  $('pairBtn').addEventListener('click', async () => {
    const code = $('pairCode').value.trim();
    const port = Number($('pairPort').value.trim()) || 0;
    if (!/^\d{6}$/.test(code)) {
      showToast(t('pairingSub'));
      return;
    }
    const res = await transport.request('panel/pair', { code, port }).catch((err) => ({ ok: false, error: String(err) }));
    if (res?.ok) {
      showToast(t('pairOk'));
      closeSheets();
      await refreshTab();
    } else {
      showToast(`${t('pairFail')}: ${res?.error || ''}`);
    }
  });
  $('disconnectBtn').addEventListener('click', async () => {
    await transport.request('panel/disconnect').catch(() => undefined);
    S.connection = 'pairing';
    S.paired = false;
    renderConnection();
  });
  $('langSelect').addEventListener('change', (event) => {
    S.lang = event.target.value;
    try {
      localStorage.setItem('skeinLang', S.lang);
    } catch {
      // ignore
    }
    applyLanguage();
  });
  $('scopeGroupToggle').addEventListener('change', async (event) => {
    const enabled = Boolean(event.target.checked);
    S.scopeGrouping = enabled;
    try {
      const res = await transport.request('panel/set-scope-grouping', { enabled });
      if (res) applyScopeSnapshot(res);
    } catch {
      renderScopeToggle();
    }
  });
  $('agentCursorToggle').addEventListener('change', (event) => {
    S.agentCursor = event.target.checked;
    transport.request('panel/agent-cursor', { value: S.agentCursor }).catch(() => undefined);
  });
  const rememberChats = $('rememberChatsToggle');
  rememberChats.addEventListener('change', () => {
    try {
      mirrorStorage({ [MEMORY_KEY]: rememberChats.checked });
      localStorage.setItem(MEMORY_KEY, String(rememberChats.checked));
    } catch { /* extension storage is independent */ }
  });
  $('fullAccessToggle').addEventListener('change', async (event) => {
    const fullAccess = event.target.checked;
    if (!S.allowAllSites) return;
    const result = await transport.request('panel/allow-all-sites', { value: true, fullAccess }).catch(() => null);
    if (!result?.ok) event.target.checked = Boolean(S.fullAccess);
  });
  const allowAllToggle = $('allowAllSitesToggle');
  if (allowAllToggle) allowAllToggle.addEventListener('change', async (event) => {
    const enabled = Boolean(event.target.checked);
    S.allowAllSites = enabled;
    try {
      const res = await transport.request('panel/allow-all-sites', { value: enabled });
      if (res && typeof res.value === 'boolean') S.allowAllSites = res.value;
    } catch {
      // keep the local toggle value
    }
    renderScopeToggle();
    if (S.allowAllSites && S.permission) {
      const once = $('modal')?.querySelector('[data-perm="once"]');
      if (once instanceof HTMLElement) once.click();
    }
  });
  $('clearLogBtn').addEventListener('click', () => {
    S.browserHooks = [];
    transport.send({ type: 'panel/clear-log' });
    S.actionLog = [];
    renderLog();
  });
  $('clearHistoryBtn').addEventListener('click', () => deleteChat(S.chatId));
  $('clearHistorySettingsBtn').addEventListener('click', askToClearHistory);
  $('scopeTabs').addEventListener('click', (event) => {
    const remove = event.target.closest('[data-scope-remove]');
    if (remove) {
      event.stopPropagation();
      void removeScopeTab(remove.dataset.scopeRemove);
      return;
    }
    const add = event.target.closest('.scope-add');
    if (add) {
      openSheet('tabsSheet');
      return;
    }
    const chip = event.target.closest('.scope-chip');
    if (chip) void activateScopeTab(Number(chip.dataset.tabId));
  });
  $('scopeTabs').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const chip = event.target.closest('.scope-chip');
    if (!chip || event.target.closest('.scope-remove')) return;
    event.preventDefault();
    void activateScopeTab(Number(chip.dataset.tabId));
  });
  $('chatsList').addEventListener('click', (event) => {
    const exported = event.target.closest('[data-export-chat]');
    if (exported) {
      exportChat(exported.dataset.exportChat);
      return;
    }
    const del = event.target.closest('[data-delete-chat]');
    if (del) {
      event.stopPropagation();
      deleteChat(del.dataset.deleteChat);
      return;
    }
    const open = event.target.closest('[data-open-chat]');
    if (open) openChat(open.dataset.openChat);
  });
  document.addEventListener('keydown', (event) => {
    const modalOpen = $('modalRoot').classList.contains('open');
    if (modalOpen) {
      if (event.key === 'Escape') {
        event.preventDefault();
        const safe = $('modal').querySelector('[data-testid="permission-deny"], [data-testid="confirm-cancel"]');
        const isPermission = Boolean($('modal').querySelector('[data-testid="permission-deny"]'));
        const hint = isPermission ? $('permission-hint') : $('confirm-hint');
        if (hint) hint.textContent = t(isPermission ? 'permissionEscHint' : 'confirmEscHint');
        if (safe) safe.focus();
        return;
      }
      if (event.key === 'Tab') trapTab(event, $('modal'));
      return;
    }
    const openSheetId = SHEETS.find((sheet) => $(sheet).classList.contains('open'));
    if (!openSheetId) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeSheets();
      return;
    }
    if (event.key === 'Tab') trapTab(event, $(openSheetId));
  });
}

if (IS_E2E) {
  window.__skein = {
    state: S,
    transport,
    applyState,
    handleChatEvent,
    showConfirm,
    showPermission,
    openSheet,
    closeSheets,
    sendPrompt,
    stopPrompt,
    setMode,
    renderAll,
    refreshScope,
    seed(result) {
      if (result.mode) setMode(result.mode);
      if (result.prompt) sendPrompt(result.prompt);
      if (result.confirm) showConfirm(result.confirm);
      if (result.permission) showPermission(result.permission);
      if (result.sheet) openSheet(result.sheet);
      if (result.task) {
        S.task = { ...S.task, ...result.task };
        renderTaskCard();
      }
    },
    mockScreenshot,
  };
}

wire();
