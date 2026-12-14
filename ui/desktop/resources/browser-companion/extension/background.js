// S23: Skein Browser Connector service worker.
// Native host → local Skein instances → one authenticated WebSocket → side panel.
const NATIVE_HOST = 'com.skein.connector';
const PROTOCOL_VERSION = 2;

const browserType = (() => {
  const ua = navigator.userAgent || '';
  if (/Edg\//.test(ua)) return 'edge';
  if (/Chrome\//.test(ua)) return 'chrome';
  return 'chromium';
})();

const state = {
  nativeConnected: false,
  clients: [],
  client: null,
  ws: null,
  connection: 'idle',
  appInfo: null,
  models: [],
  sites: [],
  actionLog: [],
  lastError: '',
  reconnectTimer: null,
  reconnectDelay: 1000,
  port: null,
  panelPorts: new Set(),
  pendingConfirm: new Map(),
  pendingPermission: new Map(),
  manualPort: 0,
  actionEpoch: 0,
};

function storageGet(keys) {
  return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
}
function storageSet(values) {
  return new Promise((resolve) => chrome.storage.local.set(values, resolve));
}
function randomId(prefix) {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return `${prefix}-${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

async function browserClientId() {
  const data = await storageGet(['skeinClientId']);
  if (data.skeinClientId) return data.skeinClientId;
  const id = randomId('skein');
  await storageSet({ skeinClientId: id });
  return id;
}

async function tokenFor(client) {
  const key = `skeinToken-${client.id || client.port}`;
  const data = await storageGet([key]);
  return { key, token: data[key] || '' };
}

function broadcast(event) {
  for (const port of state.panelPorts) {
    try {
      port.postMessage({ type: 'bridge/event', event });
    } catch {
      state.panelPorts.delete(port);
    }
  }
}

function publicState() {
  return {
    nativeConnected: state.nativeConnected,
    connection: state.connection,
    appInfo: state.appInfo,
    models: state.models,
    sites: state.sites,
    actionLog: state.actionLog,
    lastError: state.lastError,
    clients: state.clients.map((c) => ({ id: c.id, name: c.name, port: c.port })),
    browserType,
    clientId: state.client?.id || '',
  };
}

function setConnection(connection, error = '') {
  state.connection = connection;
  state.lastError = error;
  broadcast({ type: 'connection', state: publicState() });
}

function connectNative() {
  if (state.nativeConnected) return;
  try {
    state.port = chrome.runtime.connectNative(NATIVE_HOST);
  } catch (err) {
    state.nativeConnected = false;
    state.lastError = err instanceof Error ? err.message : String(err);
    return;
  }
  state.nativeConnected = true;
  state.port.onMessage.addListener((msg) => {
    if (!msg) return;
    if (msg.type === 'clients' && Array.isArray(msg.clients)) {
      state.clients = msg.clients;
      broadcast({ type: 'native-clients', clients: publicState().clients });
      const next = msg.clients[0];
      if (next && (!state.client || state.client.port !== next.port)) {
        state.client = next;
        connectBridge(next);
      }
    }
  });
  state.port.onDisconnect.addListener(() => {
    state.nativeConnected = false;
    state.port = null;
    broadcast({ type: 'native-clients', clients: [] });
    setTimeout(connectNative, 5000);
  });
}

function clearReconnect() {
  if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
  state.reconnectTimer = null;
}

async function connectBridge(client) {
  clearReconnect();
  if (!client) {
    setConnection('no-client');
    return;
  }
  const { key, token } = await tokenFor(client);
  if (!token) {
    setConnection('pairing');
    return;
  }
  if (state.ws) {
    try {
      state.ws.close(1000, 'reconnect');
    } catch {
      // ignore
    }
    state.ws = null;
  }
  setConnection('connecting');
  let ws;
  try {
    ws = new WebSocket(`ws://127.0.0.1:${client.port}/extension/v2?token=${encodeURIComponent(token)}`);
  } catch (err) {
    setConnection('error', err instanceof Error ? err.message : String(err));
    scheduleReconnect();
    return;
  }
  state.ws = ws;
  ws.onopen = async () => {
    state.reconnectDelay = 1000;
    state.appInfo = { name: client.name, port: client.port };
    ws.send(
      JSON.stringify({
        type: 'extensionInfo',
        protocolVersion: PROTOCOL_VERSION,
        extensionVersion: chrome.runtime.getManifest().version,
        browserType,
        browserClientId: await browserClientId(),
        displayName: `${browserType === 'edge' ? 'Microsoft Edge' : 'Google Chrome'} · ${client.name}`,
        capabilities: ['tabs', 'read', 'screenshot', 'actions', 'search', 'chat'],
        relayToken: token,
      }),
    );
  };
  ws.onmessage = (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    handleServerMessage(msg, ws);
  };
  ws.onclose = (event) => {
    if (state.ws !== ws) return;
    state.ws = null;
    if (event.code === 1008) {
      setConnection('revoked', event.reason || 'Pairing revoked');
      storageSet({ [key]: '' });
      return;
    }
    setConnection('disconnected', event.reason || '');
    scheduleReconnect();
  };
  ws.onerror = () => {
    if (state.ws === ws) setConnection('error', 'WebSocket error');
  };
}

function scheduleReconnect() {
  clearReconnect();
  state.reconnectTimer = setTimeout(() => {
    if (state.client) connectBridge(state.client);
  }, state.reconnectDelay);
  state.reconnectDelay = Math.min(state.reconnectDelay * 2, 15000);
}

function handleServerMessage(msg, ws) {
  switch (msg.type) {
    case 'connector/ready':
      state.appInfo = { name: msg.appName, version: msg.appVersion, port: state.client?.port };
      state.models = Array.isArray(msg.models) ? msg.models : [];
      state.sites = Array.isArray(msg.sites) ? msg.sites : [];
      setConnection('connected');
      broadcast({ type: 'ready', state: publicState() });
      sendContextUpdate();
      break;
    case 'connector/revoked':
      setConnection('revoked', msg.reason || '');
      broadcast({ type: 'revoked', reason: msg.reason || '' });
      break;
    case 'connector/error':
      setConnection('error', msg.error || 'Connector error');
      break;
    case 'models/list':
      state.models = Array.isArray(msg.models) ? msg.models : [];
      broadcast({ type: 'models', models: state.models });
      break;
    case 'sites/changed':
      state.sites = Array.isArray(msg.sites) ? msg.sites : [];
      broadcast({ type: 'sites', sites: state.sites });
      break;
    case 'action-log/changed':
      state.actionLog = Array.isArray(msg.entries) ? msg.entries : [];
      broadcast({ type: 'action-log', entries: state.actionLog });
      break;
    case 'chat/event':
      broadcast({ type: 'chat', requestId: msg.requestId, event: msg.event });
      break;
    case 'invoke':
      void executeInvoke(msg.id, msg.method, msg.params || {});
      break;
    case 'cancel':
      state.actionEpoch += 1;
      break;
    case 'confirm/request':
      state.pendingConfirm.set(msg.request.id, { request: msg.request });
      broadcast({ type: 'confirm', request: msg.request });
      break;
    case 'permission/request':
      state.pendingPermission.set(msg.request.id, { request: msg.request });
      broadcast({ type: 'permission', request: msg.request });
      break;
    default:
      break;
  }
}

function sendToServer(msg) {
  if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return false;
  try {
    state.ws.send(JSON.stringify(msg));
    return true;
  } catch {
    return false;
  }
}

async function activeTab() {
  const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const tab = tabs[0] || (await chrome.tabs.query({ active: true }))[0] || null;
  return tab && !tab.incognito ? tab : null;
}

function forbidden(url) {
  if (!url) return true;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return true;
    return ['chromewebstore.google.com', 'chrome.google.com', 'microsoftedge.microsoft.com'].includes(parsed.hostname);
  } catch {
    return true;
  }
}

async function sendToTab(tabId, type, params = {}) {
  try {
    return await chrome.tabs.sendMessage(tabId, { type, params });
  } catch {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
      return await chrome.tabs.sendMessage(tabId, { type, params });
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
}

async function waitForTab(tabId, timeoutMs = 15000) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (tab) => {
      if (done) return;
      done = true;
      chrome.tabs.onUpdated.removeListener(listener);
      resolve(tab);
    };
    const listener = (id, info, tab) => {
      if (id === tabId && info.status === 'complete') finish(tab);
    };
    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.get(tabId).then((tab) => {
      if (tab.status === 'complete') finish(tab);
    }).catch(() => undefined);
    setTimeout(() => {
      if (done) return;
      chrome.tabs.get(tabId).then(finish).catch(() => finish(null));
    }, timeoutMs);
  });
}

function tabInfo(tab) {
  return tab ? { id: tab.id, title: tab.title || '', url: tab.url || '', active: Boolean(tab.active) } : { title: '', url: '' };
}

async function contextForTab(tab) {
  if (!tab || forbidden(tab.url)) return { title: tab?.title || '', url: tab?.url || '', origin: '', selection: '', text: '', markdown: '', links: [] };
  const res = await sendToTab(tab.id, 'page/context', {});
  if (!res || res.ok === false) {
    return { title: tab.title || '', url: tab.url || '', origin: '', selection: '', text: '', markdown: '', links: [], error: res?.error || '' };
  }
  return res;
}

async function sendContextUpdate() {
  const tab = await activeTab();
  if (!tab) return;
  const info = tabInfo(tab);
  sendToServer({ type: 'context/update', context: info });
  broadcast({ type: 'tab', tab: info });
}

async function executeInvoke(id, method, params) {
  const epoch = state.actionEpoch;
  let result;
  try {
    result = await runBrowserMethod(method, params);
  } catch (err) {
    result = { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  if (epoch !== state.actionEpoch) result = { ok: false, error: 'Cancelled by the user' };
  const tab = await activeTab();
  sendToServer({
    type: 'result',
    id,
    ok: Boolean(result?.ok),
    text: result?.text,
    error: result?.error,
    data: { ...(result?.data || {}), tab: tabInfo(tab) },
  });
}

async function runBrowserMethod(method, params) {
  const tab = await activeTab();
  const tabId = Number(params.tabId) || tab?.id;
  switch (method) {
    case 'tabs/list': {
      const tabs = await chrome.tabs.query({});
      const list = tabs
        .filter((t) => !t.incognito && !forbidden(t.url))
        .map((t) => ({ id: t.id, title: t.title || '', url: t.url || '', active: Boolean(t.active) }));
      const lines = list.map((t) => `${t.active ? '*' : '-'} [${t.id}] ${t.title || 'Untitled'} (${t.url})`);
      return { ok: true, text: `Tabs (${list.length}):\n${lines.join('\n') || '(none)'}`, data: { tabs: list } };
    }
    case 'tab/info': {
      const wanted = Number(params.tabId) || tab?.id;
      const target = wanted ? await chrome.tabs.get(wanted).catch(() => tab) : tab;
      return { ok: true, text: target?.title || '', data: { tab: tabInfo(target) } };
    }
    case 'tabs/open': {
      const url = String(params.url || '').trim();
      if (!/^https?:\/\//i.test(url)) throw new Error('Only http(s) URLs can be opened');
      if (forbidden(url)) throw new Error('This URL is blocked');
      let opened;
      if (params.newTab) {
        opened = await chrome.tabs.create({ url, active: params.active !== false });
      } else if (tab) {
        opened = await chrome.tabs.update(tab.id, { url, active: true });
      } else {
        opened = await chrome.tabs.create({ url, active: true });
      }
      const settled = (await waitForTab(opened.id)) || opened;
      await sendContextUpdate();
      return {
        ok: true,
        text: `Opened ${settled.url || url}\nTitle: ${settled.title || '(untitled)'}\nTab: ${settled.id}`,
        data: { tab: tabInfo(settled) },
      };
    }
    case 'tabs/activate': {
      const id = Number(params.tabId);
      const updated = await chrome.tabs.update(id, { active: true });
      await sendContextUpdate();
      return { ok: true, text: `Switched to tab ${id}: ${updated?.title || ''}`, data: { tab: tabInfo(updated) } };
    }
    case 'tabs/close': {
      const id = Number(params.tabId) || tab?.id;
      await chrome.tabs.remove(id);
      return { ok: true, text: `Closed tab ${id}`, data: { tab: tabInfo(tab) } };
    }
    case 'tabs/back':
      if (tab) await chrome.tabs.goBack(tab.id).catch(() => undefined);
      await waitForTab(tab?.id);
      return { ok: true, text: 'Went back', data: { tab: tabInfo(await chrome.tabs.get(tab.id).catch(() => tab)) } };
    case 'tabs/forward':
      if (tab) await chrome.tabs.goForward(tab.id).catch(() => undefined);
      await waitForTab(tab?.id);
      return { ok: true, text: 'Went forward', data: { tab: tabInfo(await chrome.tabs.get(tab.id).catch(() => tab)) } };
    case 'tabs/reload':
      if (tab) await chrome.tabs.reload(tab.id);
      await waitForTab(tab?.id);
      return { ok: true, text: 'Reloaded', data: { tab: tabInfo(await chrome.tabs.get(tab.id).catch(() => tab)) } };
    case 'tab/context': {
      if (!tabId) throw new Error('No active tab');
      const target = await chrome.tabs.get(tabId);
      if (forbidden(target.url)) throw new Error('This page cannot be read (chrome://, Web Store, file:// or an internal page)');
      const ctx = await contextForTab(target);
      const text = `Title: ${ctx.title}\nURL: ${ctx.url}\n\n${ctx.markdown || ctx.text}`;
      return { ok: true, text: text.slice(0, 52000), data: ctx };
    }
    case 'tab/screenshot': {
      if (!tab) throw new Error('No active tab');
      if (forbidden(tab.url)) throw new Error('This page cannot be captured');
      const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
      return {
        ok: true,
        text: `Screenshot of ${tab.title || tab.url} (${dataUrl.length} bytes base64)`,
        data: { dataUrl, title: tab.title, url: tab.url },
      };
    }
    case 'page/inspect':
    case 'page/click':
    case 'page/type':
    case 'page/select':
    case 'page/scroll':
    case 'page/highlight':
    case 'page/snapshot': {
      if (!tabId) throw new Error('No active tab');
      const target = await chrome.tabs.get(tabId);
      if (forbidden(target.url)) throw new Error('This page cannot be controlled');
      const res = await sendToTab(tabId, method, { ...params, tabId });
      if (!res?.ok) throw new Error(res?.error || 'Page action failed');
      const { ok, ...rest } = res;
      return {
        ok: true,
        text: method === 'page/snapshot' ? rest.refs : `${method.replace('page/', '')} ok`,
        data: { ...rest, tab: tabInfo(target) },
      };
    }
    default:
      throw new Error(`Unknown connector method: ${method}`);
  }
}

async function pair(code, portOverride) {
  const client = state.client || (portOverride ? { id: `manual-${portOverride}`, port: portOverride, name: 'Skein' } : null);
  if (!client) return { ok: false, error: 'Skein is not running or the native host is not installed' };
  const clientId = await browserClientId();
  try {
    const resp = await fetch(`http://127.0.0.1:${client.port}/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code,
        extensionId: chrome.runtime.id,
        extensionVersion: chrome.runtime.getManifest().version,
        browserType,
        browserClientId: clientId,
        displayName: browserType === 'edge' ? 'Microsoft Edge' : 'Google Chrome',
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.ok) return { ok: false, error: data.error || `HTTP ${resp.status}` };
    const key = `skeinToken-${client.id || client.port}`;
    await storageSet({ [key]: data.token });
    state.client = client;
    connectBridge(client);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function disconnect() {
  if (state.client) {
    const { key } = await tokenFor(state.client);
    await storageSet({ [key]: '' });
  }
  if (state.ws) {
    state.ws.close(1000, 'Disconnected in the side panel');
    state.ws = null;
  }
  setConnection('pairing');
  return { ok: true };
}

function openPanel(tab) {
  try {
    chrome.sidePanel.open({ tabId: tab?.id }).catch(() => undefined);
  } catch {
    // sidePanel.open needs a user gesture on older Chrome
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create('skein-connector-keepalive', { periodInMinutes: 1 });
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
  connectNative();
});
chrome.runtime.onStartup.addListener(() => connectNative());
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== 'skein-connector-keepalive') return;
  if (!state.nativeConnected) connectNative();
  if (state.connection !== 'connected' && state.client) connectBridge(state.client);
  if (state.ws && state.ws.readyState === WebSocket.OPEN) sendToServer({ type: 'ping' });
});
chrome.action.onClicked.addListener((tab) => openPanel(tab));

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'skein-panel') return;
  state.panelPorts.add(port);
  port.postMessage({ type: 'bridge/event', event: { type: 'state', state: publicState() } });
  if (!state.nativeConnected) connectNative();
  if (state.connection !== 'connected' && state.client) connectBridge(state.client);
  port.onDisconnect.addListener(() => state.panelPorts.delete(port));
  port.onMessage.addListener((msg) => {
    if (!msg || typeof msg.type !== 'string') return;
    if (msg.type === 'panel/send') {
      sendToServer({
        type: 'chat/send',
        requestId: msg.requestId,
        params: {
          prompt: msg.prompt,
          modelId: msg.modelId,
          tab: msg.tab,
          selection: msg.selection,
          pageText: msg.pageText,
          tabs: msg.tabs,
        },
      });
    }
    if (msg.type === 'panel/stop') sendToServer({ type: 'chat/stop', requestId: msg.requestId });
    if (msg.type === 'panel/confirm') {
      const pending = state.pendingConfirm.get(msg.id);
      if (pending) {
        state.pendingConfirm.delete(msg.id);
        sendToServer({ type: 'confirmResult', id: msg.id, approved: Boolean(msg.approved) });
      }
    }
    if (msg.type === 'panel/permission') {
      const pending = state.pendingPermission.get(msg.id);
      if (pending) {
        state.pendingPermission.delete(msg.id);
        sendToServer({
          type: 'permissionResult',
          id: msg.id,
          decision: msg.decision,
          always: Boolean(msg.always),
          readOnly: Boolean(msg.readOnly),
        });
      }
    }
    if (msg.type === 'panel/refresh') {
      sendContextUpdate();
      port.postMessage({ type: 'bridge/event', event: { type: 'state', state: publicState() } });
    }
    if (msg.type === 'panel/site-remove') sendToServer({ type: 'site/remove', origin: msg.origin });
    if (msg.type === 'panel/clear-log') sendToServer({ type: 'log/clear' });
  });
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string') return false;
  if (msg.type === 'panel/state') {
    sendResponse(publicState());
    return false;
  }
  if (msg.type === 'panel/pair') {
    pair(msg.code, msg.port).then(sendResponse);
    return true;
  }
  if (msg.type === 'panel/disconnect') {
    disconnect().then(sendResponse);
    return true;
  }
  if (msg.type === 'panel/tab-context') {
    (async () => {
      const tab = await activeTab();
      sendResponse({ tab: tabInfo(tab), context: await contextForTab(tab) });
    })();
    return true;
  }
  if (msg.type === 'panel/tabs') {
    chrome.tabs.query({}).then((tabs) => {
      sendResponse(tabs.filter((t) => !t.incognito && !forbidden(t.url)).map((t) => ({ id: t.id, title: t.title || '', url: t.url || '', active: Boolean(t.active) })));
    });
    return true;
  }
  if (msg.type === 'panel/activate-tab') {
    chrome.tabs.update(Number(msg.tabId), { active: true }).then(async () => {
      await sendContextUpdate();
      sendResponse({ ok: true });
    });
    return true;
  }
  if (msg.type === 'panel/open-url') {
    runBrowserMethod('tabs/open', { url: msg.url, newTab: true, active: true }).then(sendResponse);
    return true;
  }
  if (msg.type === 'panel/connect-native') {
    if (!state.nativeConnected) connectNative();
    sendResponse({ ok: true });
    return false;
  }
  return false;
});

chrome.tabs.onActivated.addListener(() => void sendContextUpdate());
chrome.tabs.onUpdated.addListener((_id, info) => {
  if (info.status === 'complete' || info.active) void sendContextUpdate();
});
chrome.webNavigation.onCommitted.addListener((details) => {
  if (details.frameId === 0) void sendContextUpdate();
});

connectNative();
