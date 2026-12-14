// S23: Skein Browser Companion side panel.
// Talks to background.js over a runtime port; the service worker owns the authenticated WebSocket.
const IS_E2E = new URLSearchParams(location.search).has('e2e');

const I18N = {
  en: {
    connecting: 'Connecting…',
    connected: 'Skein: connected',
    pairing: 'Pairing needed',
    disconnected: 'Skein offline',
    revoked: 'Pairing revoked',
    error: 'Connection error',
    noClient: 'Skein is not running',
    thisPage: 'This page',
    waitingTab: 'Waiting for the active tab…',
    usePage: 'Use this page',
    askSelection: 'Ask about selection',
    openTabs: 'Open tabs',
    emptyTitle: 'Ask about this page',
    emptyDesc: 'I can read the active tab, compare open tabs, search the web and act on the page — with your permission.',
    composer: 'Ask Skein about this page…',
    pageContextOn: 'Page context on',
    pageContextOff: 'Page context off',
    selection: 'Selection',
    send: 'Send',
    stop: 'Stop',
    settings: 'Settings',
    actionLog: 'Action Log',
    openTabsTitle: 'Open tabs',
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
    errorPrefix: 'Error',
    connectedSub: 'Browser bridge is ready.',
    pairingSub: 'Enter the 6-digit code from Skein → Settings → Computer use.',
    offlineSub: 'Start Skein and install the connector, then reconnect.',
    notConnectedToast: 'Connect the panel to Skein first',
    selectionEmpty: 'Select text on the page first',
    pairOk: 'Paired',
    pairFail: 'Pairing failed',
    remove: 'Remove',
  },
  ru: {
    connecting: 'Подключение…',
    connected: 'Skein: подключено',
    pairing: 'Нужно сопряжение',
    disconnected: 'Skein не запущен',
    revoked: 'Сопряжение отозвано',
    error: 'Ошибка соединения',
    noClient: 'Skein не запущен',
    thisPage: 'Эта страница',
    waitingTab: 'Ждём активную вкладку…',
    usePage: 'Использовать страницу',
    askSelection: 'Спросить о выделении',
    openTabs: 'Открытые вкладки',
    emptyTitle: 'Спросите об этой странице',
    emptyDesc: 'Я прочитаю активную вкладку, сравню вкладки, найду в вебе и выполню действия — с вашего разрешения.',
    composer: 'Спросите Skein об этой странице…',
    pageContextOn: 'Контекст страницы включён',
    pageContextOff: 'Контекст страницы выключен',
    selection: 'Выделение',
    send: 'Отправить',
    stop: 'Стоп',
    settings: 'Настройки',
    actionLog: 'Журнал действий',
    openTabsTitle: 'Открытые вкладки',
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
    errorPrefix: 'Ошибка',
    connectedSub: 'Мост браузера готов.',
    pairingSub: 'Введите 6-значный код из Skein → Настройки → Computer use.',
    offlineSub: 'Запустите Skein, установите коннектор и переподключитесь.',
    notConnectedToast: 'Сначала подключите панель к Skein',
    selectionEmpty: 'Сначала выделите текст на странице',
    pairOk: 'Сопряжено',
    pairFail: 'Не удалось сопрячь',
    remove: 'Убрать',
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
  return I18N[currentLang()][key] ?? I18N.en[key] ?? key;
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
    return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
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
    let part = block
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" data-open-url="$2">$1</a>')
      .replace(/(^|\s)(https?:\/\/[^\s<]+)/g, '$1<a href="$2" data-open-url="$2">$2</a>');
    html += part
      .split(/\n{2,}/)
      .map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`)
      .join('');
  });
  return html;
}

class MockTransport {
  constructor() {
    this.listeners = new Set();
    this.cancelled = new Set();
    this.connected = true;
    this.current = { id: 1, title: 'Example Domain', url: 'https://example.com/' };
    setTimeout(() => {
      this.emit({ type: 'state', state: this.publicState() });
      this.emit({ type: 'ready', state: this.publicState() });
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
    };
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
          text: example ? 'Example Domain\nThis domain is for use in illustrative examples in documents. You may use this domain in literature without prior coordination or asking for permission.' : `${tab.title} page content.`,
          markdown: example ? '# Example Domain\n\nThis domain is for use in illustrative examples in documents.' : `# ${tab.title}\n\nOpened from Sources.`,
          links: example ? [{ text: 'More information...', url: 'https://www.iana.org/domains/example' }] : [],
        },
      };
    }
    if (type === 'panel/tabs') {
      return [
        { id: 1, title: 'Example Domain', url: 'https://example.com/', active: true },
        { id: 2, title: 'Hacker News', url: 'https://news.ycombinator.com/', active: false },
        { id: 3, title: 'MDN Web Docs', url: 'https://developer.mozilla.org/', active: false },
      ];
    }
    if (type === 'panel/pair') return { ok: true };
    if (type === 'panel/open-url') {
      const url = payload?.url || 'https://example.com/';
      this.current = { id: 9, title: 'Search result', url };
      setTimeout(() => {
        this.emit({
          type: 'tab',
          tab: { ...this.current, active: true },
        });
      }, 10);
      return { ok: true };
    }
    if (type === 'panel/activate-tab') {
      const id = Number(payload?.tabId) || 1;
      this.current = { id, title: id === 1 ? 'Example Domain' : 'Active tab', url: 'https://example.com/' };
      setTimeout(() => {
        this.emit({ type: 'tab', tab: { ...this.current, active: true } });
      }, 10);
      return { ok: true };
    }
    return { ok: true };
  }
  send(msg) {
    if (msg.type === 'panel/send') {
      const requestId = msg.requestId;
      setTimeout(() => this.emit({ type: 'chat', requestId, event: { type: 'accepted' } }), 20);
      setTimeout(() => this.emit({ type: 'chat', requestId, event: { type: 'started', runId: 'r1' } }), 40);
      const prompt = String(msg.prompt || '');
      const answer = prompt.toLowerCase().includes('form')
        ? 'I inspected the form. The **Submit** button would send the form, so I need your confirmation before clicking it.'
        : prompt.toLowerCase().includes('search') || prompt.toLowerCase().includes('news')
          ? 'Here is what I found on the web:\n\n1. **Example result** — a short summary from the page.\n2. **Second source** — another relevant page.\n\nI opened the best match and read its main content.'
          : 'This page is **Example Domain**, a placeholder used in documentation. It contains one heading, one paragraph and a “More information...” link to IANA.\n\nThere are no forms, scripts or personal data on the page.';
      const chunks = answer.split(/(\s+)/);
      let i = 0;
      const tick = () => {
        if (this.cancelled.has(requestId)) return;
        if (i >= chunks.length) {
          if (prompt.toLowerCase().includes('search') || prompt.toLowerCase().includes('news')) {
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
          if (prompt.toLowerCase().includes('screenshot')) {
            this.emit({ type: 'chat', requestId, event: { type: 'image', dataUrl: mockScreenshot() } });
          }
          this.emit({ type: 'chat', requestId, event: { type: 'done' } });
          return;
        }
        this.emit({ type: 'chat', requestId, event: { type: 'delta', text: chunks[i] } });
        i += 1;
        setTimeout(tick, 12);
      };
      setTimeout(tick, 120);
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
  const grad = ctx.createLinearGradient(0, 0, 480, 260);
  grad.addColorStop(0, '#5b7cfa');
  grad.addColorStop(1, '#a78bfa');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 480, 260);
  ctx.fillStyle = 'rgba(255,255,255,.92)';
  ctx.font = '600 22px Segoe UI';
  ctx.fillText('Example Domain', 26, 64);
  ctx.font = '14px Segoe UI';
  ctx.fillText('This domain is for use in illustrative examples.', 26, 100);
  ctx.fillStyle = 'rgba(255,255,255,.75)';
  ctx.fillRect(26, 130, 300, 10);
  ctx.fillRect(26, 152, 380, 10);
  ctx.fillRect(26, 174, 240, 10);
  return canvas.toDataURL('image/png');
}

class ChromeTransport {
  constructor() {
    this.listeners = new Set();
    this.port = chrome.runtime.connect({ name: 'skein-panel' });
    this.port.onMessage.addListener((msg) => {
      if (msg?.type === 'bridge/event' && msg.event) this.emit(msg.event);
    });
    this.port.onDisconnect.addListener(() => {
      this.emit({ type: 'connection', state: { ...S, connection: 'disconnected' } });
    });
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
    this.port.postMessage(msg);
  }
}

const transport = IS_E2E ? new MockTransport() : new ChromeTransport();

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
  if (!S.modelId && S.models.length) {
    S.modelId = (S.models.find((m) => m.isDefault) || S.models[0]).id;
  }
  renderConnection();
  renderModels();
  renderSites();
  renderLog();
}

function renderConnection() {
  const pill = $('statusPill');
  const text = $('statusText');
  const labels = {
    connected: 'connected',
    connecting: 'connecting',
    pairing: 'pairing',
    disconnected: 'disconnected',
    revoked: 'revoked',
    error: 'error',
    'no-client': 'noClient',
    idle: 'connecting',
  };
  const state = S.connection || 'idle';
  pill.dataset.state = state === 'connecting' || state === 'idle' ? 'connecting' : state;
  text.textContent = t(labels[state] || 'connecting');
  const sub = {
    connected: t('connectedSub'),
    pairing: t('pairingSub'),
    disconnected: t('offlineSub'),
    revoked: t('offlineSub'),
    error: S.lastError || t('offlineSub'),
    'no-client': t('offlineSub'),
  };
  $('settingsConnState').textContent = text.textContent;
  $('settingsConnSub').textContent = sub[state] || t('offlineSub');
}

function renderModels() {
  const select = $('modelSelect');
  const current = S.modelId;
  select.innerHTML = '';
  if (!S.models.length) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'Skein default';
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
}

function renderContext() {
  const tab = S.tab;
  $('contextTitle').textContent = tab?.title || t('thisPage');
  $('contextMeta').textContent = tab?.url || t('waitingTab');
  $('usePageBtn').setAttribute('aria-pressed', String(S.attachPage));
  $('usePageBtn').textContent = t('usePage');
  $('askSelectionBtn').textContent = t('askSelection');
  $('tabsBtn').textContent = t('openTabs');
  $('attachState').textContent = S.attachPage ? t('pageContextOn') : t('pageContextOff');
  const selection = (S.context?.selection || S.selection || '').trim();
  const chip = $('selectionChip');
  if (selection) {
    chip.classList.remove('hidden');
    $('selectionText').textContent = selection.slice(0, 160);
    $('askSelectionBtn').disabled = false;
  } else {
    chip.classList.add('hidden');
    $('askSelectionBtn').disabled = true;
  }
}

function renderMessages() {
  const root = $('messages');
  const empty = $('emptyState');
  if (S.messages.length === 0) {
    empty.classList.remove('hidden');
    for (const el of [...root.querySelectorAll('.msg')]) el.remove();
    return;
  }
  empty.classList.add('hidden');
  for (const el of [...root.querySelectorAll('.msg')]) el.remove();
  for (const msg of S.messages) {
    const wrap = document.createElement('div');
    wrap.className = `msg ${msg.role}`;
    wrap.dataset.testid = `msg-${msg.role}`;
    if (msg.role === 'assistant' && msg.status === 'error') {
      wrap.innerHTML = `<div class="msg-role">Skein · ${t('errorPrefix')}</div><div class="bubble" style="color:var(--danger)">${escapeHtml(msg.text)}</div>`;
    } else if (msg.role === 'user') {
      wrap.innerHTML = `<div class="bubble">${escapeHtml(msg.text)}</div>`;
    } else {
      const tools = (msg.tools || [])
        .map(
          (tool) =>
            `<span class="tool-pill" data-status="${tool.status === 'failed' || tool.status === 'error' ? 'error' : 'running'}" data-testid="tool-pill">⚙ ${escapeHtml(tool.name || 'Browser tool')}${tool.status === 'end' || tool.status === 'completed' ? ' ✓' : tool.status === 'error' || tool.status === 'failed' ? ' ✕' : '…'}</span>`,
        )
        .join('');
      const sources = (msg.sources || [])
        .map(
          (source, i) =>
            `<button class="source-chip" data-source-index="${i}" data-url="${escapeHtml(source.url)}" data-testid="source-chip" title="${escapeHtml(source.url)}">${i + 1}. ${escapeHtml(source.title || source.url)}</button>`,
        )
        .join('');
      const images = (msg.images || []).map((src) => `<img class="answer-image" alt="Screenshot" src="${src}" />`).join('');
      wrap.innerHTML = `<div class="msg-role">Skein${msg.stopped ? ` · ${t('stopped')}` : ''}</div><div class="bubble">${markdown(msg.text || '')}${
        tools ? `<div class="meta-line" style="margin-top:8px">${tools}</div>` : ''
      }${images}${sources ? `<div class="sources" data-testid="sources">${sources}</div>` : ''}</div>`;
    }
    root.appendChild(wrap);
  }
  for (const link of root.querySelectorAll('[data-open-url]')) {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      void transport.request('panel/open-url', { url: link.dataset.openUrl });
    });
  }
  for (const chip of root.querySelectorAll('[data-testid="source-chip"]')) {
    chip.addEventListener('click', () => void transport.request('panel/open-url', { url: chip.dataset.url }));
  }
  root.scrollTop = root.scrollHeight;
}

function renderLog() {
  const list = $('logList');
  if (!S.actionLog.length) {
    list.innerHTML = '<p style="color:var(--muted);font-size:12px">No actions yet. Every browser action appears here.</p>';
    return;
  }
  list.innerHTML = [...S.actionLog]
    .reverse()
    .slice(0, 100)
    .map(
      (entry) => `<div class="log-entry" data-testid="log-entry">
        <div class="log-action">${escapeHtml(entry.action)} <span class="log-outcome" data-outcome="${entry.outcome}">${entry.outcome}</span></div>
        <div class="log-meta">${formatTime(entry.at)} · ${escapeHtml(entry.tabTitle || entry.detail || '')}</div>
      </div>`,
    )
    .join('');
}

function renderSites() {
  const list = $('sitesList');
  if (!S.sites.length) {
    list.innerHTML = `<p>${t('noSites')}</p>`;
    return;
  }
  list.innerHTML = S.sites
    .map(
      (site) => `<div class="row" data-testid="site-row">
        <div class="row-main">
          <div class="row-title">${escapeHtml(site.origin)}</div>
          <div class="row-sub">${site.readOnly ? t('readOnly') : t('allowFull')}</div>
        </div>
        <button class="btn small danger" data-remove-site="${escapeHtml(site.origin)}">${t('remove')}</button>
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

function renderAll() {
  renderConnection();
  renderModels();
  renderContext();
  renderMessages();
  renderSites();
  renderLog();
}

function assistantMessage() {
  let msg = S.messages[S.messages.length - 1];
  if (!msg || msg.role !== 'assistant') {
    msg = { role: 'assistant', text: '', tools: [], sources: [], images: [], status: 'streaming' };
    S.messages.push(msg);
  }
  return msg;
}

function handleChatEvent(requestId, event) {
  if (requestId && S.requestId && requestId !== S.requestId) return;
  switch (event.type) {
    case 'accepted':
    case 'started':
      S.busy = true;
      assistantMessage();
      break;
    case 'delta': {
      const msg = assistantMessage();
      msg.text += event.text || '';
      break;
    }
    case 'tool': {
      const msg = assistantMessage();
      if (event.name) msg.tools.push({ name: event.name, status: 'start' });
      else if (msg.tools.length) msg.tools[msg.tools.length - 1].status = event.status || 'end';
      break;
    }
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
    case 'done':
      S.busy = false;
      assistantMessage().status = 'done';
      saveHistory();
      break;
    case 'aborted':
      S.busy = false;
      assistantMessage().stopped = true;
      assistantMessage().status = 'aborted';
      saveHistory();
      break;
    case 'error':
      S.busy = false;
      assistantMessage().status = 'error';
      assistantMessage().text = event.error || 'Unknown error';
      saveHistory();
      break;
    default:
      break;
  }
  renderBusy();
  renderMessages();
}

function renderBusy() {
  $('sendBtn').classList.toggle('hidden', S.busy);
  $('stopBtn').classList.toggle('hidden', !S.busy);
  $('composer').disabled = false;
}

function onEvent(event) {
  switch (event.type) {
    case 'state':
      applyState(event.state);
      break;
    case 'connection':
      applyState(event.state);
      break;
    case 'ready':
      applyState(event.state);
      break;
    case 'revoked':
      S.connection = 'revoked';
      renderConnection();
      break;
    case 'models':
      S.models = event.models || [];
      renderModels();
      break;
    case 'sites':
      S.sites = event.sites || [];
      renderSites();
      break;
    case 'action-log':
      S.actionLog = event.entries || [];
      renderLog();
      break;
    case 'chat':
      handleChatEvent(event.requestId, event.event || {});
      break;
    case 'confirm':
      showConfirm(event.request);
      break;
    case 'permission':
      showPermission(event.request);
      break;
    case 'tab':
      S.tab = event.tab;
      renderContext();
      void refreshTab();
      break;
    default:
      break;
  }
}

function openSheet(id) {
  for (const sheet of ['settingsSheet', 'tabsSheet', 'logSheet']) $(sheet).classList.remove('open');
  $(id).classList.add('open');
  if (id === 'settingsSheet') renderSites();
  if (id === 'logSheet') renderLog();
  if (id === 'tabsSheet') void loadTabs();
}
function closeSheets() {
  for (const sheet of ['settingsSheet', 'tabsSheet', 'logSheet']) $(sheet).classList.remove('open');
}

function showConfirm(request) {
  S.confirm = request;
  const root = $('modalRoot');
  $('modal').innerHTML = `
    <h2 data-testid="confirm-title">${escapeHtml(request.title)}</h2>
    <p>${escapeHtml(request.description)}</p>
    <p class="modal-origin">${escapeHtml(request.origin || '')}</p>
    <div class="modal-actions">
      <button class="btn" data-confirm="0" data-testid="confirm-cancel">${escapeHtml(request.cancelLabel || t('cancel'))}</button>
      <button class="btn primary" data-confirm="1" data-testid="confirm-allow">${escapeHtml(request.confirmLabel || t('allowOnce'))}</button>
    </div>`;
  root.classList.add('open');
  $('modal').querySelectorAll('[data-confirm]').forEach((btn) => {
    btn.addEventListener('click', () => {
      transport.send({ type: 'panel/confirm', id: request.id, approved: btn.dataset.confirm === '1' });
      root.classList.remove('open');
      S.confirm = null;
    });
  });
}

function showPermission(request) {
  S.permission = request;
  const root = $('modalRoot');
  $('modal').innerHTML = `
    <h2 data-testid="permission-title">${escapeHtml(request.title)}</h2>
    <p>${escapeHtml(request.description)}</p>
    <p class="modal-origin">${escapeHtml(request.origin || '')}</p>
    <div class="modal-actions">
      <button class="btn" data-perm="deny" data-testid="permission-deny">${escapeHtml(request.denyLabel || t('deny'))}</button>
      <button class="btn" data-perm="readOnly" data-testid="permission-readonly">${escapeHtml(request.readOnlyLabel || t('readOnly'))}</button>
      <button class="btn" data-perm="always" data-testid="permission-always">${escapeHtml(request.allowAlwaysLabel || t('alwaysAllow'))}</button>
      <button class="btn primary" data-perm="once" data-testid="permission-allow">${escapeHtml(request.allowLabel || t('allowOnce'))}</button>
    </div>`;
  root.classList.add('open');
  $('modal').querySelectorAll('[data-perm]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.dataset.perm;
      transport.send({
        type: 'panel/permission',
        id: request.id,
        decision: kind === 'deny' ? 'deny' : 'allow',
        always: kind === 'always',
        readOnly: kind === 'readOnly',
      });
      root.classList.remove('open');
      S.permission = null;
    });
  });
}

async function refreshTab() {
  try {
    const res = await transport.request('panel/tab-context');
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

async function loadTabs() {
  const list = $('tabsList');
  list.innerHTML = '<p style="color:var(--muted);font-size:12px">Loading…</p>';
  try {
    const tabs = await transport.request('panel/tabs');
    if (!Array.isArray(tabs)) throw new Error('No tabs');
    list.innerHTML = tabs
      .map(
        (tab) => `<div class="row" data-testid="tab-row">
          <div class="row-main">
            <div class="row-title">${escapeHtml(tab.title || 'Untitled')}</div>
            <div class="row-sub">${escapeHtml(tab.url)}</div>
          </div>
          <button class="btn small" data-tab-id="${tab.id}" ${tab.active ? 'disabled' : ''}>${tab.active ? 'Active' : 'Open'}</button>
        </div>`,
      )
      .join('');
    for (const btn of list.querySelectorAll('[data-tab-id]')) {
      btn.addEventListener('click', async () => {
        await transport.request('panel/activate-tab', { tabId: Number(btn.dataset.tabId) });
        closeSheets();
        await refreshTab();
      });
    }
  } catch (err) {
    list.innerHTML = `<p style="color:var(--danger)">${escapeHtml(err instanceof Error ? err.message : String(err))}</p>`;
  }
}

function sendPrompt(text) {
  const prompt = String(text ?? $('composer').value).trim();
  if (!prompt) return;
  if (S.busy) return;
  if (S.connection !== 'connected' && !IS_E2E) {
    showToast(t('notConnectedToast'));
    openSheet('settingsSheet');
    return;
  }
  S.requestId = `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  S.messages.push({ role: 'user', text: prompt });
  S.messages.push({ role: 'assistant', text: '', tools: [], sources: [], images: [], status: 'streaming' });
  S.busy = true;
  $('composer').value = '';
  renderMessages();
  renderBusy();
  void transport
    .request('panel/tabs')
    .catch(() => [])
    .then((tabs) => {
      transport.send({
        type: 'panel/send',
        requestId: S.requestId,
        prompt,
        modelId: S.modelId,
        tab: S.tab,
        selection: S.attachPage ? S.context?.selection || S.selection || '' : '',
        pageText: S.attachPage ? S.context?.markdown || S.context?.text || '' : '',
        tabs: Array.isArray(tabs) ? tabs : undefined,
      });
    });
  void refreshTab();
}

function stopPrompt() {
  if (!S.requestId) return;
  transport.send({ type: 'panel/stop', requestId: S.requestId });
  S.busy = false;
  const last = S.messages[S.messages.length - 1];
  if (last?.role === 'assistant' && last.status === 'streaming') {
    last.stopped = true;
    last.status = 'aborted';
  }
  renderBusy();
  renderMessages();
  saveHistory();
}

function newChat() {
  if (S.busy) stopPrompt();
  S.messages = [];
  S.requestId = null;
  renderMessages();
  saveHistory();
}

function historyKey() {
  return 'skeinHistory';
}

function saveHistory() {
  const plain = S.messages
    .filter((m) => m.role === 'user' || (m.role === 'assistant' && m.text))
    .slice(-40)
    .map((m) => ({ role: m.role, text: m.text, sources: m.sources || [] }));
  try {
    localStorage.setItem(historyKey(), JSON.stringify(plain));
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.set({ [historyKey()]: plain });
    }
  } catch {
    // storage may be full
  }
}

function loadHistory() {
  try {
    const raw = localStorage.getItem(historyKey());
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed) && parsed.length) {
      S.messages = parsed.map((m) => ({ ...m, tools: [], images: [], status: 'done' }));
    }
  } catch {
    S.messages = [];
  }
}

function clearHistory() {
  S.messages = [];
  S.requestId = null;
  try {
    localStorage.removeItem(historyKey());
    if (typeof chrome !== 'undefined' && chrome.storage?.local) chrome.storage.local.remove(historyKey());
  } catch {
    // ignore
  }
  renderMessages();
}

function applyLanguage() {
  $('composer').placeholder = t('composer');
  $('sendBtn').setAttribute('aria-label', t('send'));
  $('stopBtn').setAttribute('aria-label', t('stop'));
  $('settingsBtn').setAttribute('aria-label', t('settings'));
  $('logBtn').setAttribute('aria-label', t('actionLog'));
  $('emptyState').querySelector('.empty-title').textContent = t('emptyTitle');
  $('emptyState').querySelector('div:nth-child(2)').textContent = t('emptyDesc');
  $('clearHistoryBtn').textContent = t('clearChat');
  $('clearLogBtn').textContent = t('clearLog');
  $('clearHistorySettingsBtn').textContent = t('clearHistory');
  document.documentElement.lang = currentLang();
  renderAll();
}

function wire() {
  transport.onEvent(onEvent);
  transport.request('panel/state').then(applyState).catch(() => undefined);
  void refreshTab();
  loadHistory();
  renderAll();
  applyLanguage();

  $('sendBtn').addEventListener('click', () => sendPrompt());
  $('stopBtn').addEventListener('click', stopPrompt);
  $('newChatBtn').addEventListener('click', newChat);
  $('composer').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      sendPrompt();
    }
  });
  $('composer').addEventListener('input', () => {
    const el = $('composer');
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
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
    $('composer').focus();
    renderContext();
  });
  $('clearSelectionBtn').addEventListener('click', () => {
    S.selection = '';
    if (S.context) S.context.selection = '';
    renderContext();
  });
  $('tabsBtn').addEventListener('click', () => openSheet('tabsSheet'));
  $('logBtn').addEventListener('click', () => openSheet('logSheet'));
  $('settingsBtn').addEventListener('click', () => openSheet('settingsSheet'));
  for (const close of document.querySelectorAll('[data-close]')) {
    close.addEventListener('click', closeSheets);
  }
  $('modelSelect').addEventListener('change', (event) => {
    S.modelId = event.target.value;
  });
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
  $('clearLogBtn').addEventListener('click', () => {
    transport.send({ type: 'panel/clear-log' });
    S.actionLog = [];
    renderLog();
  });
  $('clearHistoryBtn').addEventListener('click', clearHistory);
  $('clearHistorySettingsBtn').addEventListener('click', clearHistory);
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    closeSheets();
    $('modalRoot').classList.remove('open');
  });
  try {
    const savedLang = localStorage.getItem('skeinLang');
    if (savedLang === 'en' || savedLang === 'ru' || savedLang === 'auto') {
      S.lang = savedLang;
      $('langSelect').value = savedLang;
      applyLanguage();
    }
  } catch {
    // ignore
  }
  const version = typeof chrome !== 'undefined' && chrome.runtime?.getManifest ? chrome.runtime.getManifest().version : '1.0.0';
  $('aboutVersion').textContent = `Skein Browser Connector ${version}`;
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
    seed(result) {
      if (result.prompt) sendPrompt(result.prompt);
      if (result.confirm) showConfirm(result.confirm);
      if (result.permission) showPermission(result.permission);
      if (result.sheet) openSheet(result.sheet);
    },
    mockScreenshot,
  };
}

wire();
