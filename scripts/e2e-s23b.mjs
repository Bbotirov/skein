// S23.1 E2E: real Chromium + loaded Browser Companion extension + mock loopback bridge.
// Verifies pairing, tab context, chat over WS, site permission modal, green Skein tab group,
// scope chips, tab removal/drag-in/drag-out, toggle, disconnect/revoke cleanup, screenshots.
// Usage: node scripts/e2e-s23b.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const REPO = path.resolve(import.meta.dirname, '..');
const SHOTS = path.join(REPO, 'docs', 'shots');
const DESKTOP = path.join(REPO, 'ui', 'desktop');
const DIST = path.join(DESKTOP, 'resources', 'browser-companion', 'dist');
const { chromium } = require(path.join(REPO, 'ui', 'node_modules', '@playwright', 'test'));
const { WebSocketServer } = require(path.join(REPO, 'ui', 'node_modules', 'ws'));

const log = (...args) => console.log('[S23B-E2E]', ...args);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TOKEN = 'e2e-token';

async function poll(fn, { timeoutMs = 20000, intervalMs = 100, label = 'condition' } = {}) {
  const end = Date.now() + timeoutMs;
  let last;
  while (Date.now() < end) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (err) {
      last = err;
    }
    await sleep(intervalMs);
  }
  throw new Error(`timeout waiting for ${label}${last ? `: ${last.message}` : ''}`);
}

class MockBridge {
  constructor() {
    this.server = null;
    this.wss = null;
    this.ws = null;
    this.port = 0;
    this.connections = 0;
    this.messages = [];
    this.results = new Map();
    this.waiters = new Map();
    this.permissionResults = [];
    this.confirmResults = [];
    this.info = null;
    this.lastContext = null;
    this.nextId = 1;
  }
  async start() {
    this.server = http.createServer((req, res) => {
      const headers = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Content-Type': 'application/json',
      };
      if (req.method === 'OPTIONS') {
        res.writeHead(204, headers);
        res.end();
        return;
      }
      if (req.method === 'POST' && req.url === '/pair') {
        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', () => {
          let parsed = {};
          try { parsed = JSON.parse(body || '{}'); } catch { parsed = {}; }
          if (parsed.code !== '123456') {
            res.writeHead(400, headers);
            res.end(JSON.stringify({ ok: false, error: 'Invalid pairing code' }));
            return;
          }
          res.writeHead(200, headers);
          res.end(JSON.stringify({ ok: true, token: TOKEN }));
        });
        return;
      }
      res.writeHead(404, headers);
      res.end(JSON.stringify({ ok: false }));
    });
    this.wss = new WebSocketServer({ noServer: true });
    this.server.on('upgrade', (req, socket, head) => {
      let url;
      try { url = new URL(req.url, 'http://127.0.0.1'); } catch { socket.destroy(); return; }
      if (url.pathname !== '/extension/v2' || url.searchParams.get('token') !== TOKEN) {
        socket.destroy();
        return;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.ws = ws;
        this.connections += 1;
        ws.on('message', (data) => this.onMessage(String(data)));
        ws.on('close', () => { if (this.ws === ws) this.ws = null; });
      });
    });
    await new Promise((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.port = this.server.address().port;
  }
  onMessage(raw) {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    this.messages.push(msg);
    if (msg.type === 'extensionInfo') {
      this.info = msg;
      this.send({
        type: 'connector/ready',
        appName: 'Skein',
        appVersion: '1.0.0',
        models: [
          { id: 'mock-model', label: 'Mock model', provider: 'mock', isDefault: true },
          { id: 'mock-model-2', label: 'Mock model 2', provider: 'mock', isDefault: false },
        ],
        sites: [],
      });
      return;
    }
    if (msg.type === 'context/update') { this.lastContext = msg.context; return; }
    if (msg.type === 'permissionResult') { this.permissionResults.push(msg); return; }
    if (msg.type === 'confirmResult') { this.confirmResults.push(msg); return; }
    if (msg.type === 'result') {
      this.results.set(msg.id, msg);
      const waiter = this.waiters.get(msg.id);
      if (waiter) { this.waiters.delete(msg.id); waiter(msg); }
    }
  }
  send(msg) {
    if (!this.ws || this.ws.readyState !== 1) throw new Error('bridge WebSocket is not open');
    this.ws.send(JSON.stringify(msg));
  }
  invoke(method, params = {}, timeoutMs = 20000) {
    const id = `inv-${this.nextId++}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiters.delete(id); reject(new Error(`timeout waiting for result ${id} (${method})`)); }, timeoutMs);
      this.waiters.set(id, (msg) => { clearTimeout(timer); resolve(msg); });
      this.send({ type: 'invoke', id, method, params });
    });
  }
  sendPermission(request) { this.send({ type: 'permission/request', request }); }
  sendConfirm(request) { this.send({ type: 'confirm/request', request }); }
  sendChatEvent(requestId, event) { this.send({ type: 'chat/event', requestId, event }); }
  closeWs(code, reason) {
    if (this.ws) this.ws.close(code, reason);
  }
  async stop() {
    try { this.ws?.terminate(); } catch { /* ignore */ }
    try { this.wss?.close(); } catch { /* ignore */ }
    await closeHttpServer(this.server);
  }
}

async function closeHttpServer(server) {
  if (!server) return;
  try { server.closeAllConnections?.(); } catch { /* ignore */ }
  await Promise.race([
    new Promise((resolve) => server.close(() => resolve())),
    sleep(4000),
  ]);
  try { server.closeAllConnections?.(); } catch { /* ignore */ }
}

async function startPages() {
  const html = (title) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
    <style>body{font-family:system-ui,sans-serif;margin:0;padding:28px;background:#f6f5ef;color:#171814}h1{font-size:24px}button{padding:10px 16px;font-size:15px;border-radius:8px;border:1px solid #30322d;background:#e6ce6a;color:#171407;cursor:pointer}table{border-collapse:collapse;margin-top:16px}td,th{border:1px solid #999;padding:4px 8px}</style>
    </head><body><h1>${title}</h1><p id="message">Hello from ${title}</p>
    <button id="act" onclick="document.getElementById('message').textContent='clicked ${title}'">Click me</button>
    <input id="name" placeholder="Name" />
    <table id="data"><tr><th>Name</th><th>Role</th></tr><tr><td>Ada</td><td>Engineer</td></tr></table>
    <script>
      window.addEventListener('DOMContentLoaded', () => {
        console.log('${title} loaded', 7);
        fetch('/api/health').then((r) => r.text()).then((t) => { document.getElementById('message').dataset.health = t; });
      });
    </script></body></html>`;
  const server = http.createServer((req, res) => {
    if ((req.url || '').startsWith('/api/health')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    const which = req.url?.startsWith('/b') ? 'Skein Beta' : req.url?.startsWith('/c') ? 'Skein Gamma' : 'Skein Alpha';
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html(which));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  return { server, port, urlA: `http://127.0.0.1:${port}/a`, urlB: `http://127.0.0.1:${port}/b`, urlC: `http://127.0.0.1:${port}/c` };
}

function buildExtension() {
  execFileSync(process.execPath, [path.join(REPO, 'scripts', 'build-browser-companion.mjs')], { stdio: 'inherit' });
}

async function shot(page, name) {
  const file = path.join(SHOTS, name);
  await sleep(220);
  await page.screenshot({ path: file });
  assert.ok(fs.existsSync(file), `${name} screenshot should exist`);
  log('shot', name);
}

buildExtension();
let bridge = new MockBridge();
const allBridges = [bridge];
const pages = await startPages();
await bridge.start();
const tmp = path.join(REPO, '.tmp-e2e-s23', `real-${Date.now()}`);
const profile = path.join(tmp, 'profile');
fs.mkdirSync(profile, { recursive: true });

let context;
try {
  context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: true,
    viewport: { width: 400, height: 840 },
    deviceScaleFactor: 2,
    locale: 'en-US',
    colorScheme: 'light',
    args: [
      `--disable-extensions-except=${DIST}`,
      `--load-extension=${DIST}`,
      '--no-first-run',
      '--no-default-browser-check',
    ],
  });

  const sw = await poll(async () => context.serviceWorkers().find((w) => w.url().startsWith('chrome-extension://')), { timeoutMs: 15000, label: 'extension service worker' });
  const extId = new URL(sw.url()).host;
  log('service worker', extId, 'bridge port', bridge.port);
  assert.equal(extId, 'gogomfoklfffplkilfddhncghhlgmcln', 'stable extension id from manifest key');

  const panelUrl = `chrome-extension://${extId}/sidepanel.html`;
  const pageA = context.pages()[0] || (await context.newPage());
  await pageA.goto(pages.urlA);
  await pageA.bringToFront();
  const panel = await context.newPage();
  await panel.goto(panelUrl);
  await panel.waitForSelector('[data-testid="skein-sidepanel"]');

  const panelEval = (fn, arg) => panel.evaluate(fn, arg);
  const panelClick = (selector) =>
    panelEval((sel) => {
      const el = document.querySelector(sel);
      if (!el) throw new Error(`missing element ${sel}`);
      el.click();
    }, selector);
  const panelCount = (selector) => panelEval((sel) => document.querySelectorAll(sel).length, selector);
  const panelText = (selector) => panelEval((sel) => document.querySelector(sel)?.innerText ?? '', selector);
  const panelHidden = (selector) => panelEval((sel) => {
    const el = document.querySelector(sel);
    return !el || el.classList.contains('hidden') || getComputedStyle(el).display === 'none';
  }, selector);

  const listTabs = () => sw.evaluate(async () => (await chrome.tabs.query({})).map((t) => ({ id: t.id, url: t.url, title: t.title, status: t.status, groupId: t.groupId, active: t.active, windowId: t.windowId })));
  const tabByPath = async (suffix) => {
    const tabs = await listTabs();
    return tabs.find((t) => t.url && new URL(t.url).pathname === suffix);
  };
  const groupInfo = (groupId) => sw.evaluate(async (gid) => {
    try {
      const g = await chrome.tabGroups.get(gid);
      return { id: g.id, title: g.title, color: g.color };
    } catch {
      return null;
    }
  }, groupId);
  const badgeText = (tabId) => sw.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tabId);
  const scopeStorage = () => sw.evaluate(async () => (await chrome.storage.session.get('skein.scope'))['skein.scope'] || null);

  // 1. Pairing through the real panel form -> loopback mock bridge -> WS connected.
  await panelClick('[data-testid="open-settings"]');
  await panel.waitForSelector('#settingsSheet.open');
  await panel.fill('[data-testid="pair-code"]', '123456');
  await panel.fill('[data-testid="pair-port"]', String(bridge.port));
  await panelClick('[data-testid="pair-submit"]');
  await poll(async () => (await panelEval(() => document.querySelector('[data-testid="connector-status"]')?.dataset.state)) === 'connected', { timeoutMs: 15000, label: 'panel connected after pairing' });
  assert.match(await panelText('[data-testid="connector-status"]'), /Skein: connected/i);
  assert.equal(bridge.connections, 1);
  assert.equal(bridge.info?.protocolVersion, 2);
  assert.ok(await panelHidden('[data-testid="pair-fields"]'), 'pairing code fields hidden once paired');
  await panelEval(() => { document.getElementById('pairCode').value = ''; });
  await panelClick('[data-close="settings"]');
  log('pairing + WS connected PASS');

  await panelEval(() => document.querySelector('#allowAllSitesToggle').click());
  await poll(() => panelEval(() => !document.querySelector('#fullAccessToggle').disabled), { label: 'full access available' });
  await panelEval(() => document.querySelector('#fullAccessToggle').click());
  await poll(() => panelEval(async () => (await chrome.storage.local.get('skeinFullAccess')).skeinFullAccess), { label: 'full access saved' });
  // v2 policy change: even with Full Access enabled, sensitive confirmations (e.g. Enter/submit,
  // payments, transfers, deletions, passwords, uploads) MUST still require one-time user approval.
  bridge.sendConfirm({ id: 'test-enter', kind: 'dangerous-action', title: 'Press Enter', description: 'Test', expiresAt: Date.now() + 60000 });
  await sleep(350);
  assert.equal(bridge.confirmResults.some((r) => r.id === 'test-enter'), false, 'Enter must NOT be auto-approved under v2 Full Access policy');
  await panel.waitForSelector('[data-testid="confirm-allow"]', { state: 'visible', timeout: 10000 });
  await panelClick('[data-testid="confirm-allow"]');
  await poll(() => bridge.confirmResults.some((r) => r.id === 'test-enter' && r.approved), { label: 'connected Enter approved after explicit confirm' });
  await panelEval(() => document.querySelector('#allowAllSitesToggle').click());
  await poll(() => panelEval(async () => (await chrome.storage.local.get('skeinFullAccess')).skeinFullAccess === false), { label: 'full access reset' });
  log('connected full access v2 policy (sensitive confirm preserved) and reset PASS');

  // 2. Active tab context reaches the real panel.
  await pageA.bringToFront();
  await poll(async () => /Skein Alpha/.test(await panelText('#contextTitle')), { label: 'panel context title' });
  assert.match(await panelText('#contextMeta'), /\/a$/);
  await poll(async () => (bridge.lastContext?.url || '').endsWith('/a'), { label: 'context/update to bridge' });
  log('tab context PASS');

  // 3. Chat over the real panel -> background -> WS: tab enters the green Skein group, busy/badge/done states.
  await panelEval(() => {
    const c = document.getElementById('composer');
    c.value = 'What is on this page?';
    c.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('[data-testid="send"]').click();
  });
  await poll(() => bridge.messages.some((m) => m.type === 'chat/send'), { label: 'chat/send at bridge' });
  const chatSend = bridge.messages.find((m) => m.type === 'chat/send');
  const pageAId = (await tabByPath('/a')).id;
  assert.equal(chatSend.params.tab.id, pageAId, 'chat/send carries the active tab id');
  assert.match(chatSend.params.pageText, /Hello from Skein Alpha/);
  const requestId = chatSend.requestId;
  const groupedA = await poll(async () => {
    const tab = await tabByPath('/a');
    return tab && tab.groupId >= 0 ? tab : null;
  }, { label: 'pageA grouped' });
  let groupId = groupedA.groupId;
  await poll(async () => (await groupInfo(groupId))?.color === 'green', { label: 'group color green' });
  await poll(async () => (await groupInfo(groupId))?.title === '● Skein', { label: 'group title busy' });
  assert.equal(await badgeText(pageAId), '●');
  const bg = await sw.evaluate((id) => chrome.action.getBadgeBackgroundColor({ tabId: id }), pageAId);
  assert.deepEqual(bg, [115, 205, 148, 255], 'busy badge background is #73cd94');

  bridge.sendChatEvent(requestId, { type: 'started', runId: 'run-1' });
  bridge.sendChatEvent(requestId, { type: 'tool', name: 'connector_snapshot', detail: 'active tab', status: 'start' });
  bridge.sendChatEvent(requestId, { type: 'tool', name: '', status: 'end' });
  bridge.sendChatEvent(requestId, { type: 'tool', name: 'connector_read_tab', detail: 'http://127.0.0.1/a', status: 'start' });
  bridge.sendChatEvent(requestId, { type: 'delta', text: 'Skein Alpha is open in the connected tab.' });
  await poll(async () => (await panelCount('[data-testid="tool-pill"]')) >= 2 && /Skein Alpha is open/.test(await panelText('[data-testid="msg-assistant"]')), { label: 'panel streams answer + tool rows' });
  bridge.sendChatEvent(requestId, { type: 'tool', name: '', status: 'end' });
  bridge.sendChatEvent(requestId, { type: 'delta', text: ' The **Click me** button is visible.' });
  bridge.sendChatEvent(requestId, { type: 'done' });
  await poll(async () => (await panelHidden('[data-testid="stop"]')), { label: 'stream finished in panel' });
  await poll(async () => (await groupInfo(groupId))?.title === 'Skein', { label: 'group title idle' });
  assert.equal(await badgeText(pageAId), '');
  log('chat + green tab group + busy/done titles + badges PASS');

  // 3b. S23.2 pair-once: Skein restarts with a new PID/client id + port; the stored relay token reconnects with no code.
  const storageSnapshot = () => sw.evaluate(async () => chrome.storage.local.get(null));
  const storage1 = await storageSnapshot();
  assert.equal(storage1.skeinRelayToken, TOKEN, 'token stored under the stable skeinRelayToken key');
  assert.equal(Object.keys(storage1).filter((k) => k.startsWith('skeinToken-')).length, 0, 'no per-client legacy token keys after pairing');
  const oldBridgePort = bridge.port;
  const oldBridge = bridge;
  await oldBridge.stop();
  await poll(async () => (await panelEval(() => document.querySelector('[data-testid="connector-status"]')?.dataset.state)) === 'disconnected', { timeoutMs: 10000, label: 'panel disconnected after Skein closed' });
  assert.notEqual((await panelEval(() => document.querySelector('[data-testid="connector-status"]')?.dataset.state)), 'pairing', 'token stays paired while Skein is offline');
  assert.equal(await panelEval(() => document.querySelector('[data-testid="connector-status"]')?.dataset.mode), 'offline');
  const bridge2 = new MockBridge();
  allBridges.push(bridge2);
  await bridge2.start();
  assert.notEqual(bridge2.port, oldBridgePort, 'restarted Skein listens on a new port');
  bridge = bridge2;
  // Native host would push the new client {id: skein-<new pid>, port, relayToken}; connectBridge is the path it triggers.
  await sw.evaluate(({ port }) => {
    const bg = globalThis.__skeinBackground;
    bg.state.client = { id: 'skein-999999', port, name: 'Skein' };
    return bg.connectBridge(bg.state.client);
  }, { port: bridge2.port });
  await poll(async () => (await panelEval(() => document.querySelector('[data-testid="connector-status"]')?.dataset.state)) === 'connected', { timeoutMs: 15000, label: 'auto-reconnected to restarted Skein without code' });
  assert.equal(bridge2.connections, 1, 'new bridge accepted one authenticated websocket');
  assert.equal(bridge2.info?.relayToken, TOKEN, 'reconnect reused the stored relay token');
  assert.equal(await panelEval(() => document.getElementById('pairCode').value), '', 'no pairing code typed');
  const storage2 = await storageSnapshot();
  assert.equal(storage2.skeinRelayToken, TOKEN, 'stable token survives reconnect');
  assert.equal(Object.keys(storage2).filter((k) => k.startsWith('skeinToken-')).length, 0);
  await panelEval(() => {
    const c = document.getElementById('composer');
    c.value = 'After restart';
    c.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('[data-testid="send"]').click();
  });
  await poll(() => bridge2.messages.some((m) => m.type === 'chat/send'), { label: 'chat/send after auto-reconnect' });
  const restartSend = bridge2.messages.find((m) => m.type === 'chat/send');
  bridge2.sendChatEvent(restartSend.requestId, { type: 'started', runId: 'run-restart' });
  bridge2.sendChatEvent(restartSend.requestId, { type: 'delta', text: 'Still paired.' });
  bridge2.sendChatEvent(restartSend.requestId, { type: 'done' });
  await poll(async () => /Still paired\./.test(await panelEval(() => {
    const all = [...document.querySelectorAll('[data-testid="msg-assistant"]')];
    return all[all.length - 1]?.innerText || '';
  })), { label: 'answer after auto-reconnect' });
  const regroupedAfterRestart = await poll(async () => {
    const tab = await tabByPath('/a');
    return tab && tab.groupId >= 0 ? tab : null;
  }, { label: 'pageA regrouped after reconnect chat' });
  groupId = regroupedAfterRestart.groupId;
  await poll(async () => (await groupInfo(groupId))?.title === 'Skein', { label: 'group idle after reconnect chat' });
  log('pair-once reconnect after client id/PID change PASS');

  // 4. Permission modal (from bridge) -> ! Skein / ! badge -> Allow once result -> back to Skein.
  bridge.sendPermission({
    id: 'perm-1',
    origin: `http://127.0.0.1:${pages.port}`,
    title: `Allow Skein on http://127.0.0.1:${pages.port}?`,
    description: 'Skein will read and act on this page (click, type, scroll). You can allow once, always, or deny.',
    allowLabel: 'Allow once',
    allowAlwaysLabel: 'Always allow',
    denyLabel: 'Deny',
    readOnlyLabel: 'Read only',
    expiresAt: Date.now() + 60000,
  });
  await poll(async () => !(await panelHidden('[data-testid="permission-allow"]')), { label: 'permission modal visible' });
  await poll(async () => (await groupInfo(groupId))?.title === '! Skein', { label: 'group title attention' });
  assert.equal(await badgeText(pageAId), '!');
  const attColor = await sw.evaluate((id) => chrome.action.getBadgeBackgroundColor({ tabId: id }), pageAId);
  assert.deepEqual(attColor, [222, 175, 67, 255], 'attention badge background is #deaf43');
  await poll(async () => panelEval(() => !document.getElementById('toast').classList.contains('show')), { timeoutMs: 6000, label: 'toast hidden before screenshot' });
  await shot(panel, 'S23-13-real-extension-permission.png');
  await panelClick('[data-testid="permission-allow"]');
  await poll(() => bridge.permissionResults.some((r) => r.id === 'perm-1'), { label: 'permissionResult at bridge' });
  assert.equal(bridge.permissionResults[0].decision, 'allow');
  assert.equal(bridge.permissionResults[0].always, false);
  assert.equal(bridge.permissionResults[0].readOnly, false);
  await poll(async () => (await groupInfo(groupId))?.title === 'Skein', { label: 'group title back to Skein' });
  assert.equal(await badgeText(pageAId), '');
  log('permission modal + attention state PASS');

  // 5. Bridge tools work on the real page (tab/context + page/click + tabs/open newTab joins the group).
  const ctxRes = await bridge.invoke('tab/context', { tabId: pageAId });
  assert.equal(ctxRes.ok, true, `tab/context ok: ${ctxRes.error || ''}`);
  assert.match(ctxRes.text, /Skein Alpha/);
  const clickRes = await bridge.invoke('page/click', { tabId: pageAId, selector: '#act' });
  assert.equal(clickRes.ok, true, `page/click ok: ${clickRes.error || ''}`);
  assert.equal(await pageA.locator('#message').innerText(), 'clicked Skein Alpha');

  // G1/G3: MAIN-world observer captures console/network; extract + snapshot modes work on the real page.
  const consoleRes = await bridge.invoke('page/console', { tabId: pageAId });
  assert.equal(consoleRes.ok, true, `page/console ok: ${consoleRes.error || ''}`);
  assert.match(consoleRes.text, /Skein Alpha loaded 7/);
  const netRes = await poll(async () => {
    const r = await bridge.invoke('page/network', { tabId: pageAId });
    return r.ok && /\/api\/health/.test(r.text) && r.data?.entries?.some((e) => /\/api\/health$/.test(e.url) && e.status === 200 && e.type === 'fetch') ? r : null;
  }, { label: 'real extension network observer' });
  assert.match(netRes.text, /GET 200 fetch .*\/api\/health/);
  const extractRes = await bridge.invoke('page/extract', { tabId: pageAId });
  assert.equal(extractRes.ok, true, `page/extract ok: ${extractRes.error || ''}`);
  assert.ok(extractRes.data.tables.some((t) => t.rows?.[1]?.includes('Ada')), 'extract includes table rows');
  assert.ok(extractRes.data.fields.some((f) => f.id === 'name'), 'extract includes form fields');
  assert.match(extractRes.text, /Links \(/);
  const fullSnap = await bridge.invoke('page/snapshot', { tabId: pageAId, mode: 'full' });
  assert.equal(fullSnap.ok, true);
  assert.equal(fullSnap.data.mode, 'full');
  const hoverRes = await bridge.invoke('page/hover', { tabId: pageAId, selector: '#act' });
  assert.equal(hoverRes.ok, true, `page/hover ok: ${hoverRes.error || ''}`);
  const waitRes = await bridge.invoke('page/wait_for', { tabId: pageAId, selector: '#message', state: 'visible', timeoutMs: 1500 });
  assert.equal(waitRes.ok, true, `page/wait_for ok: ${waitRes.error || ''}`);
  log('console/network/extract/snapshot modes/extended actions PASS');

  const openRes = await bridge.invoke('tabs/open', { url: pages.urlB, newTab: true, active: false });
  assert.equal(openRes.ok, true, `tabs/open ok: ${openRes.error || ''}`);
  const pageB = await poll(async () => {
    const tab = await tabByPath('/b');
    return tab && tab.groupId === groupId ? tab : null;
  }, { label: 'pageB opened into Skein group' });
  assert.equal(await badgeText(pageB.id), '');
  await poll(async () => (await panelCount('[data-testid="scope-tab-chip"]')) === 2, { label: 'panel scope chips = 2' });
  const scope1 = await scopeStorage();
  const originB = scope1?.tabs?.[String(pageB.id)]?.origin;
  assert.equal(originB, 'agent', 'companion-opened tab enters scope as agent');
  await shot(panel, 'S23-13-real-extension-panel.png');
  log('real page tools + companion-opened tab in group PASS');

  // 6. Panel scope chips: × removes from group, tabs sheet + adds back; drag-out/drag-in simulated through Chrome APIs.
  await panelEval((tabId) => {
    const chip = document.querySelector(`[data-testid="scope-tab-chip"][data-tab-id="${tabId}"]`);
    chip?.querySelector('[data-scope-remove]')?.click();
  }, pageB.id);
  await poll(async () => (await tabByPath('/b'))?.groupId === -1, { label: 'pageB ungrouped via chip ×' });
  assert.equal((await tabByPath('/b'))?.id, pageB.id, 'pageB stays open after ungroup');
  await poll(async () => (await panelCount('[data-testid="scope-tab-chip"]')) === 1, { label: 'chips = 1 after remove' });
  assert.ok(await panelEval(() => document.getElementById('scopeTabs').classList.contains('hidden')) === false, 'chips row still shows pageA');

  const addPageBFromSheet = async () => {
    await panelClick('[data-testid="open-tabs"]');
    await panel.waitForSelector('#tabsSheet.open');
    await poll(async () => (await panelCount('[data-testid="tabs-list"] [data-testid="tab-row"]')) >= 2, { label: 'tabs sheet rows' });
    await panelEval((url) => {
      const rows = [...document.querySelectorAll('[data-testid="tabs-list"] [data-testid="tab-row"]')];
      const row = rows.find((r) => r.textContent?.includes(url));
      const btn = row?.querySelector('[data-testid="tab-scope-add"]');
      if (!btn) throw new Error(`Group button not found for ${url}`);
      btn.click();
    }, pages.urlB);
    await poll(async () => (await tabByPath('/b'))?.groupId === groupId, { label: 'pageB re-grouped from tabs sheet' });
    await poll(async () => (await panelCount('[data-testid="scope-tab-chip"]')) === 2, { label: 'chips = 2 after add from sheet' });
    await panelClick('[data-close="tabs"]');
  };
  await addPageBFromSheet();
  await sleep(750); // let the scope's own re-entrance guard expire before simulating a user drag

  // Simulated user drag-out (ungroup from outside the scope): background removes it from scope.
  await sw.evaluate((id) => chrome.tabs.ungroup(id), pageB.id);
  await poll(async () => (await panelCount('[data-testid="scope-tab-chip"]')) === 1, { label: 'drag-out removes chip' });
  await poll(async () => (await tabByPath('/b'))?.groupId === -1, { label: 'drag-out ungroups pageB' });
  await addPageBFromSheet();

  // Simulated user drag-in: a foreign tab grouped into the Skein group joins scope with origin user.
  const pageCId = await sw.evaluate(async (url) => (await chrome.tabs.create({ url, active: false })).id, pages.urlC);
  await poll(async () => {
    const tab = await tabByPath('/c');
    return tab && tab.status === 'complete';
  }, { label: 'pageC loaded' });
  const beforeC = await tabByPath('/c');
  assert.equal(beforeC?.groupId, -1, 'pageC starts outside the group');
  await poll(async () => (await panelCount('[data-testid="scope-tab-chip"]')) === 2, { label: 'chips stay 2 before drag-in' });
  await sw.evaluate(({ tabId, gid }) => chrome.tabs.group({ groupId: gid, tabIds: [tabId] }), { tabId: pageCId, gid: groupId });
  await poll(async () => (await panelCount('[data-testid="scope-tab-chip"]')) === 3, { label: 'drag-in adds chip' });
  const scope2 = await scopeStorage();
  assert.equal(scope2?.tabs?.[String(pageCId)]?.origin, 'user', 'dragged-in tab origin is user');
  await panelEval((tabId) => {
    const chip = document.querySelector(`[data-testid="scope-tab-chip"][data-tab-id="${tabId}"]`);
    chip?.querySelector('[data-scope-remove]')?.click();
  }, pageCId);
  await poll(async () => (await panelCount('[data-testid="scope-tab-chip"]')) === 2, { label: 'chips back to 2 after removing pageC' });
  log('scope chips + tabs sheet add + drag-out/drag-in PASS');

  // 7. Settings toggle: off leaves existing group intact, clears badges, persists; on restores presentation.
  await panelClick('[data-testid="open-settings"]');
  await panel.waitForSelector('#settingsSheet.open');
  assert.equal(await panelEval(() => document.getElementById('scopeGroupToggle').checked), true);
  await panelEval(() => document.getElementById('scopeGroupToggle').click());
  await poll(async () => (await sw.evaluate(async () => (await chrome.storage.local.get('skein.scopeGrouping'))['skein.scopeGrouping'])) === false, { label: 'grouping setting persisted false' });
  assert.ok((await tabByPath('/a')).groupId === groupId, 'existing group is kept when toggle goes off');
  await panelEval(() => document.getElementById('scopeGroupToggle').click());
  await poll(async () => (await sw.evaluate(async () => (await chrome.storage.local.get('skein.scopeGrouping'))['skein.scopeGrouping'])) === true, { label: 'grouping setting persisted true' });
  await panelClick('[data-close="settings"]');
  log('settings tab-group toggle PASS');

  // 8. Disconnect ungroups all scope tabs, clears scope/badges, closes WS.
  await panelClick('[data-testid="open-settings"]');
  await panel.waitForSelector('#settingsSheet.open');
  await panelClick('[data-testid="disconnect"]');
  await poll(async () => (await tabByPath('/a'))?.groupId === -1, { label: 'pageA ungrouped on disconnect' });
  await poll(async () => (await tabByPath('/b'))?.groupId === -1, { label: 'pageB ungrouped on disconnect' });
  await poll(async () => (await panelEval(() => document.querySelector('[data-testid="connector-status"]')?.dataset.state)) === 'pairing', { label: 'panel pairing after disconnect' });
  await poll(async () => {
    const s = await scopeStorage();
    return !s || Object.keys(s.tabs || {}).length === 0;
  }, { label: 'scope storage cleared on disconnect' });
  assert.equal(await badgeText(pageAId), '');
  assert.ok(await panelHidden('[data-testid="scope-tabs"]'), 'scope chips hidden after disconnect');
  log('disconnect cleanup PASS');

  // 9. Re-pair, group again, then revoked WS close (1008) also ungroups and clears scope.
  await panel.fill('[data-testid="pair-code"]', '123456');
  await panel.fill('[data-testid="pair-port"]', String(bridge.port));
  await panelClick('[data-testid="pair-submit"]');
  await poll(async () => (await panelEval(() => document.querySelector('[data-testid="connector-status"]')?.dataset.state)) === 'connected', { timeoutMs: 15000, label: 'reconnected' });
  await panelClick('[data-close="settings"]');
  await pageA.bringToFront();
  await poll(async () => /Skein Alpha/.test(await panelText('#contextTitle')), { label: 'context restored before second chat' });
  await panelEval(() => {
    const c = document.getElementById('composer');
    c.value = 'Second task';
    c.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('[data-testid="send"]').click();
  });
  await poll(() => bridge.messages.filter((m) => m.type === 'chat/send').length >= 2, { label: 'second chat/send' });
  const secondSend = bridge.messages.filter((m) => m.type === 'chat/send')[1];
  const regroupedA = await poll(async () => {
    const tab = await tabByPath('/a');
    return tab && tab.groupId >= 0 ? tab : null;
  }, { label: 'pageA regrouped for revoke test' });
  bridge.sendChatEvent(secondSend.requestId, { type: 'started', runId: 'run-2' });
  bridge.sendChatEvent(secondSend.requestId, { type: 'delta', text: 'Working.' });
  bridge.sendChatEvent(secondSend.requestId, { type: 'done' });
  await poll(async () => (await groupInfo(regroupedA.groupId))?.title === 'Skein', { label: 'group idle before revoke' });
  bridge.closeWs(1008, 'Pairing revoked');
  await poll(async () => (await panelEval(() => document.querySelector('[data-testid="connector-status"]')?.dataset.state)) === 'revoked', { timeoutMs: 10000, label: 'panel revoked state' });
  await poll(async () => (await tabByPath('/a'))?.groupId === -1, { label: 'pageA ungrouped on revoke' });
  await poll(async () => {
    const s = await scopeStorage();
    return !s || Object.keys(s.tabs || {}).length === 0;
  }, { label: 'scope storage cleared on revoke' });
  const storageAfterRevoke = await storageSnapshot();
  assert.equal(storageAfterRevoke.skeinRelayToken || '', '', 'revoke clears the stable relay token');
  assert.equal(Object.keys(storageAfterRevoke).filter((k) => k.startsWith('skeinToken-') && storageAfterRevoke[k]).length, 0, 'revoke leaves no legacy token keys');
  assert.equal(await panelEval(() => document.querySelector('[data-testid="connector-status"]')?.dataset.mode), 'offline');
  const connectionsBeforeRevokeRetry = bridge.connections;
  await sw.evaluate(({ port }) => {
    const bg = globalThis.__skeinBackground;
    bg.state.client = { id: 'skein-999999', port, name: 'Skein' };
    return bg.connectBridge(bg.state.client);
  }, { port: bridge.port });
  await sleep(700);
  assert.equal(bridge.connections, connectionsBeforeRevokeRetry, 'revoked token is not reused to reconnect');
  assert.equal(await panelEval(() => document.querySelector('[data-testid="connector-status"]')?.dataset.state), 'revoked');
  log('revoke cleanup + token cleared PASS');

  log('ALL REAL-EXTENSION CHECKS PASS');
} finally {
  // S29-K5d: never let browser shutdown or an idle keep-alive socket hang the finally block.
  await Promise.race([context?.close().catch(() => undefined), sleep(8000)]);
  for (const b of allBridges) await b.stop().catch(() => undefined);
  await closeHttpServer(pages.server);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
}

async function runVisualStage() {
  // Headful pass: main Chromium window with the green Skein tab group + extension panel in a popup window, captured from the desktop.
  const vBridge = new MockBridge();
  const vPages = await startPages();
  await vBridge.start();
  const vTmp = path.join(REPO, '.tmp-e2e-s23', `visual-${Date.now()}`);
  const vProfile = path.join(vTmp, 'profile');
  fs.mkdirSync(vProfile, { recursive: true });
  let vContext;
  try {
    vContext = await chromium.launchPersistentContext(vProfile, {
      channel: 'chromium',
      headless: false,
      viewport: null,
      locale: 'en-US',
      colorScheme: 'light',
      args: [
        `--disable-extensions-except=${DIST}`,
        `--load-extension=${DIST}`,
        '--window-size=810,690',
        '--window-position=0,0',
        '--no-first-run',
        '--no-default-browser-check',
      ],
    });
    const vSw = await poll(async () => vContext.serviceWorkers().find((w) => w.url().startsWith('chrome-extension://')), { timeoutMs: 15000, label: 'visual service worker' });
    const vExtId = new URL(vSw.url()).host;
    const pageA = vContext.pages()[0] || (await vContext.newPage());
    await pageA.goto(vPages.urlA);
    await pageA.bringToFront();
    const panelUrl = `chrome-extension://${vExtId}/sidepanel.html`;
    const created = await vSw.evaluate(async (url) => {
      const win = await chrome.windows.create({ url, type: 'popup', focused: false });
      await new Promise((resolve) => setTimeout(resolve, 300));
      const placed = await chrome.windows.update(win.id, { left: 795, top: 0, width: 430, height: 690, focused: false });
      return { id: placed.id, left: placed.left, top: placed.top, width: placed.width, height: placed.height, type: placed.type };
    }, panelUrl);
    log('visual panel window', JSON.stringify(created));
    const panel = await poll(async () => vContext.pages().find((p) => p.url().startsWith(panelUrl)), { timeoutMs: 10000, label: 'visual panel page' });
    await panel.waitForSelector('[data-testid="skein-sidepanel"]');
    const pEval = (fn, arg) => panel.evaluate(fn, arg);
    const pClick = (sel) => pEval((s) => document.querySelector(s)?.click(), sel);
    await pClick('[data-testid="open-settings"]');
    await panel.waitForSelector('#settingsSheet.open');
    await panel.fill('[data-testid="pair-code"]', '123456');
    await panel.fill('[data-testid="pair-port"]', String(vBridge.port));
    await pClick('[data-testid="pair-submit"]');
    await poll(async () => (await pEval(() => document.querySelector('[data-testid="connector-status"]')?.dataset.state)) === 'connected', { timeoutMs: 15000, label: 'visual panel connected' });
    await pClick('[data-close="settings"]');
    await pageA.bringToFront();
    await poll(async () => /Skein Alpha/.test(await pEval(() => document.getElementById('contextTitle')?.textContent || '')), { label: 'visual panel context' });
    // Second page grouped through the bridge before the streamed answer, so the tab strip shows a green two-tab Skein group.
    const vTabs = await vSw.evaluate(async () => (await chrome.tabs.query({})).map((t) => ({ id: t.id, url: t.url })));
    const pageAId = vTabs.find((t) => t.url?.endsWith('/a'))?.id;
    assert.ok(pageAId, 'visual page A tab exists');
    const openRes = await vBridge.invoke('tabs/open', { url: vPages.urlB, newTab: true, active: false });
    assert.equal(openRes.ok, true, `visual tabs/open: ${openRes.error || ''}`);
    await pageA.bringToFront();
    await pEval(() => {
      const c = document.getElementById('composer');
      c.value = 'What is on this page?';
      c.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('[data-testid="send"]').click();
    });
    await poll(() => vBridge.messages.some((m) => m.type === 'chat/send'), { label: 'visual chat/send' });
    const req = vBridge.messages.find((m) => m.type === 'chat/send');
    vBridge.sendChatEvent(req.requestId, { type: 'started', runId: 'visual-run' });
    vBridge.sendChatEvent(req.requestId, { type: 'tool', name: 'connector_snapshot', detail: 'active tab', status: 'start' });
    vBridge.sendChatEvent(req.requestId, { type: 'tool', name: '', status: 'end' });
    vBridge.sendChatEvent(req.requestId, { type: 'tool', name: 'connector_read_tab', detail: 'http://127.0.0.1/a', status: 'start' });
    vBridge.sendChatEvent(req.requestId, { type: 'tool', name: '', status: 'end' });
    vBridge.sendChatEvent(req.requestId, { type: 'delta', text: 'Skein Alpha is a local test page. The **Click me** button is visible, and the page has a small table with one row.' });
    vBridge.sendChatEvent(req.requestId, { type: 'done' });
    await poll(async () => !(await pEval(() => document.getElementById('stopBtn') && !document.getElementById('stopBtn').classList.contains('hidden'))), { label: 'visual answer done' });
    await poll(async () => (await pEval(() => document.querySelectorAll('[data-testid="scope-tab-chip"]').length)) === 2, { label: 'visual scope chips' });
    await poll(async () => {
      const s = await vSw.evaluate(async () => (await chrome.storage.session.get('skein.scope'))['skein.scope'] || null);
      return s && Object.keys(s.tabs || {}).length === 2 ? s : null;
    }, { label: 'visual scope storage' });
    await poll(async () => pEval(() => !document.getElementById('toast').classList.contains('show')), { timeoutMs: 7000, label: 'visual toast hidden' });
    await pageA.bringToFront();
    await sleep(600);
    const psScript = path.join(vTmp, 'capture.ps1');
    fs.writeFileSync(
      psScript,
      [
        'param([string]$Out)',
        'Add-Type -AssemblyName System.Windows.Forms',
        'Add-Type -AssemblyName System.Drawing',
        'Add-Type @"',
        'using System;',
        'using System.Text;',
        'using System.Runtime.InteropServices;',
        'public class SkeinWin {',
        '  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);',
        '  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);',
        '  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr lParam);',
        '  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder sb, int max);',
        '  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);',
        '  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);',
        '  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }',
        '}',
        '"@',
        '$targets = New-Object System.Collections.ArrayList',
        '$cb = [SkeinWin+EnumProc]{',
        '  param($h, $l)',
        '  if ([SkeinWin]::IsWindowVisible($h)) {',
        '    $sb = New-Object System.Text.StringBuilder 512',
        '    [void][SkeinWin]::GetWindowText($h, $sb, 512)',
        '    $title = $sb.ToString()',
        '    $rect = New-Object SkeinWin+RECT',
        '    [void][SkeinWin]::GetWindowRect($h, [ref]$rect)',
        '    $isPanel = ($rect.Left -ge 900 -and $rect.Right -le 1536 -and $title.Length -gt 0 -and ($rect.Right - $rect.Left) -le 700)',
        '    if ($title -match "Skein Alpha" -or ($title -match "Skein Browser Companion") -or $isPanel) {',
        '      if ($rect.Right - $rect.Left -gt 200 -and $rect.Bottom - $rect.Top -gt 200) { [void]$targets.Add($h); Write-Output ("target: " + $title + " [" + $rect.Left + "," + $rect.Top + "," + $rect.Right + "," + $rect.Bottom + "]") }',
        '    }',
        '  }',
        '  return $true',
        '}',
        '[void][SkeinWin]::EnumWindows($cb, [IntPtr]::Zero)',
        'foreach ($h in $targets) { [void][SkeinWin]::SetWindowPos($h, [IntPtr](-1), 0, 0, 0, 0, 0x0003) }',
        'Start-Sleep -Milliseconds 700',
        '$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds',
        '$bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height',
        '$g = [System.Drawing.Graphics]::FromImage($bmp)',
        '$g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)',
        '$g.Dispose()',
        '$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)',
        '$bmp.Dispose()',
        'foreach ($h in $targets) { [void][SkeinWin]::SetWindowPos($h, [IntPtr](-2), 0, 0, 0, 0, 0x0003) }',
      ].join('\r\n'),
      'utf8',
    );
    const out = path.join(SHOTS, 'S23-13-real-extension-window.png');
    execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psScript, '-Out', out], { stdio: 'inherit' });
    assert.ok(fs.existsSync(out), 'window screenshot exists');
    log('shot S23-13-real-extension-window.png');
  } finally {
    await Promise.race([vContext?.close().catch(() => undefined), sleep(8000)]);
    await vBridge.stop().catch(() => undefined);
    await closeHttpServer(vPages.server);
    fs.rmSync(vTmp, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}

if (process.argv.includes('--visual')) {
  await runVisualStage();
}
