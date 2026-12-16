// S23.2 E2E: standalone in-Chrome browser agent with a mock OpenAI-compatible SSE LLM server.
// Real Chromium + loaded dist extension, no Skein desktop: settings provider UI, permission + confirm modals,
// deny blocks the action, real click on the page, Stop aborts the stream, mode switches back to Skein on connect.
// Usage: node scripts/e2e-s23c.mjs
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

const log = (...args) => console.log('[S23C-E2E]', ...args);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SECRET = 'sk-standalone-e2e-secret-123456789';
const MODEL = 'mock-standalone-model';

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

function buildExtension() {
  execFileSync(process.execPath, [path.join(REPO, 'scripts', 'build-browser-companion.mjs')], { stdio: 'inherit' });
}

// ---------------------------------------------------------------------------
// Mock OpenAI-compatible LLM server (SSE streaming + GET /v1/models).
// Scenario is chosen by the prompt text: PAY (default), DENY, STOP.
// ---------------------------------------------------------------------------
class MockLlm {
  constructor() {
    this.server = null;
    this.port = 0;
    this.requests = [];
    this.modelsRequests = [];
    this.slowStreamClosed = false;
    this.slowStreamOpened = false;
    this.leaks = [];
    this.timers = new Set();
  }

  start() {
    this.server = http.createServer((req, res) => {
      const cors = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      };
      if (req.method === 'OPTIONS') {
        res.writeHead(204, cors);
        res.end();
        return;
      }
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        const url = req.url || '';
        const auth = String(req.headers.authorization || '');
        if (req.method === 'GET' && url.startsWith('/v1/models')) {
          this.modelsRequests.push({ url, auth });
          res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ object: 'list', data: [{ id: 'mock-model' }, { id: 'mock-model-2' }] }));
          return;
        }
        if (req.method === 'POST' && url.startsWith('/v1/chat/completions')) {
          let body = {};
          try {
            body = JSON.parse(raw || '{}');
          } catch {
            body = {};
          }
          this.requests.push({ url, auth, body, at: Date.now() });
          if (raw.includes(SECRET)) this.leaks.push('api key found in request body');
          if (auth !== `Bearer ${SECRET}`) {
            res.writeHead(401, { ...cors, 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: { message: 'Invalid API key' } }));
            return;
          }
          this.handleChat(req, res, body, cors);
          return;
        }
        res.writeHead(404, { ...cors, 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'not found' } }));
      });
    });
    return new Promise((resolve) => {
      this.server.listen(0, '127.0.0.1', () => {
        this.port = this.server.address().port;
        resolve(this.port);
      });
    });
  }

  sseHead(res, cors) {
    res.writeHead(200, {
      ...cors,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.flushHeaders?.();
  }

  sendToolCall(res, cors, id, name, argsObj) {
    this.sseHead(res, cors);
    const args = JSON.stringify(argsObj);
    const half = Math.max(1, Math.floor(name.length / 2));
    res.write(
      `data: ${JSON.stringify({
        id: 'chatcmpl-mock',
        object: 'chat.completion.chunk',
        choices: [{ index: 0, delta: { role: 'assistant', tool_calls: [{ index: 0, id, type: 'function', function: { name: name.slice(0, half), arguments: args.slice(0, 2) } }] } }],
      })}\n\n`,
    );
    res.write(
      `data: ${JSON.stringify({
        choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { name: name.slice(half), arguments: args.slice(2) } }] }, finish_reason: 'tool_calls' }],
      })}\n\n`,
    );
    res.write('data: [DONE]\n\n');
    res.end();
  }

  sendText(res, cors, parts) {
    this.sseHead(res, cors);
    for (const text of parts) {
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text } }] })}\n\n`);
    }
    res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();
  }

  handleChat(req, res, body, cors) {
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const userMsg = [...messages].reverse().find((m) => m.role === 'user');
    const userText = String(userMsg?.content || '');
    const prompt = userText.includes('[User]\n') ? userText.split('[User]\n').pop().trim() : userText.trim();
    const toolResults = messages.filter((m) => m.role === 'tool');
    if (prompt.startsWith('PAY')) {
      if (toolResults.length === 0) return this.sendToolCall(res, cors, 'call_snap', 'connector_snapshot', {});
      if (toolResults.length === 1) return this.sendToolCall(res, cors, 'call_pay', 'connector_click', { selector: '#pay' });
      return this.sendText(res, cors, ['Done: clicked **Pay now**', ' on Skein Shop.']);
    }
    if (prompt.startsWith('DENY')) {
      if (toolResults.length === 0) return this.sendToolCall(res, cors, 'call_deny', 'connector_click', { selector: '#act' });
      return this.sendText(res, cors, ['The click was cancelled by the user; nothing was changed.']);
    }
    if (prompt.startsWith('STOP')) {
      if (toolResults.length === 0) return this.sendToolCall(res, cors, 'call_stop', 'connector_snapshot', {});
      this.slowStreamOpened = true;
      this.slowStreamClosed = false;
      this.sseHead(res, cors);
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: 'Working...' } }] })}\n\n`);
      const timer = setInterval(() => {
        try {
          res.write(': keep-alive\n\n');
        } catch {
          // ignore
        }
      }, 250);
      this.timers.add(timer);
      const close = () => {
        clearInterval(timer);
        this.timers.delete(timer);
        this.slowStreamClosed = true;
      };
      req.on('close', close);
      res.on('close', close);
      return;
    }
    return this.sendText(res, cors, ['Default answer.']);
  }

  async stop() {
    for (const timer of this.timers) clearInterval(timer);
    this.timers.clear();
    await new Promise((resolve) => {
      try {
        this.server.close(() => resolve());
      } catch {
        resolve();
      }
      setTimeout(resolve, 500).unref?.();
    });
  }
}

async function startPageServer() {
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Skein Shop</title>
    <style>body{font-family:system-ui,sans-serif;margin:0;padding:28px;background:#f6f5ef;color:#171814}h1{font-size:24px}button{padding:10px 16px;font-size:15px;border-radius:8px;border:1px solid #30322d;background:#e6ce6a;color:#171407;cursor:pointer;margin-right:8px}input{padding:8px;margin-top:12px}table{border-collapse:collapse;margin-top:16px}td,th{border:1px solid #999;padding:4px 8px}</style>
    </head><body><h1>Skein Shop</h1><p id="message">Ready</p>
    <button id="pay" onclick="document.getElementById('message').textContent='paid'">Pay now</button>
    <button id="act" onclick="document.getElementById('message').textContent='clicked'">Click me</button>
    <input id="name" placeholder="Name" />
    <table id="data"><tr><th>Item</th><th>Price</th></tr><tr><td>Bee mug</td><td>12</td></tr></table>
    <script>
      window.addEventListener('DOMContentLoaded', () => {
        console.log('Skein Shop loaded', 7);
        fetch('/api/health').then((r) => r.text()).then((t) => { document.getElementById('message').dataset.health = t; });
      });
    </script></body></html>`;
  const server = http.createServer((req, res) => {
    if ((req.url || '').startsWith('/api/health')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  return { server, port, origin: `http://127.0.0.1:${port}`, url: `http://127.0.0.1:${port}/shop` };
}

// Minimal loopback bridge to prove the panel switches to Skein when connected and back to standalone after unpair.
async function startMockBridge() {
  const TOKEN = 's23c-bridge-token';
  const bridge = { port: 0, server: null, wss: null, ws: null, connections: 0 };
  bridge.server = http.createServer((req, res) => {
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
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        let parsed = {};
        try {
          parsed = JSON.parse(raw || '{}');
        } catch {
          parsed = {};
        }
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
    res.end('{}');
  });
  bridge.wss = new WebSocketServer({ noServer: true });
  bridge.server.on('upgrade', (req, socket, head) => {
    let url;
    try {
      url = new URL(req.url, 'http://127.0.0.1');
    } catch {
      socket.destroy();
      return;
    }
    if (url.pathname !== '/extension/v2' || url.searchParams.get('token') !== TOKEN) {
      socket.destroy();
      return;
    }
    bridge.wss.handleUpgrade(req, socket, head, (ws) => {
      bridge.ws = ws;
      bridge.connections += 1;
      ws.on('message', (data) => {
        let msg;
        try {
          msg = JSON.parse(String(data));
        } catch {
          return;
        }
        if (msg.type === 'extensionInfo') {
          ws.send(
            JSON.stringify({
              type: 'connector/ready',
              appName: 'Skein',
              appVersion: '1.0.0',
              models: [
                { id: 'skein-mock-1', label: 'Skein mock model', provider: 'mock', isDefault: true },
                { id: 'skein-mock-2', label: 'Skein mock model 2', provider: 'mock', isDefault: false },
              ],
              sites: [],
            }),
          );
        }
      });
    });
  });
  await new Promise((resolve) => bridge.server.listen(0, '127.0.0.1', resolve));
  bridge.port = bridge.server.address().port;
  bridge.stop = async () => {
    try {
      bridge.ws?.terminate();
    } catch {
      // ignore
    }
    try {
      bridge.wss?.close();
    } catch {
      // ignore
    }
    await new Promise((resolve) => {
      try {
        bridge.server.close(() => resolve());
      } catch {
        resolve();
      }
      setTimeout(resolve, 500).unref?.();
    });
  };
  return bridge;
}

async function shot(page, name) {
  const file = path.join(SHOTS, name);
  await sleep(250);
  await page.screenshot({ path: file });
  assert.ok(fs.existsSync(file), `${name} screenshot should exist`);
  log('shot', name);
}

buildExtension();
const llm = new MockLlm();
await llm.start();
const llmBase = `http://127.0.0.1:${llm.port}/v1`;
const page1 = await startPageServer();
const page2 = await startPageServer();
const bridge = await startMockBridge();
const tmp = path.join(REPO, '.tmp-e2e-s23c', `real-${Date.now()}`);
const profile = path.join(tmp, 'profile');
fs.mkdirSync(profile, { recursive: true });

const panelLogs = [];
let context;
try {
  context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: true,
    viewport: { width: 400, height: 840 },
    deviceScaleFactor: 2,
    locale: 'en-US',
    colorScheme: 'light',
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`, '--no-first-run', '--no-default-browser-check'],
  });
  const sw = await poll(async () => context.serviceWorkers().find((w) => w.url().startsWith('chrome-extension://')), {
    timeoutMs: 15000,
    label: 'extension service worker',
  });
  const extId = new URL(sw.url()).host;
  log('service worker', extId, 'llm port', llm.port, 'pages', page1.port, page2.port);

  const pageA = context.pages()[0] || (await context.newPage());
  await pageA.goto(page1.url);
  await pageA.bringToFront();
  const panel = await context.newPage();
  panel.on('pageerror', (e) => panelLogs.push(`PAGEERROR ${e.stack || e.message}`));
  panel.on('console', (m) => panelLogs.push(`${m.type()}: ${m.text()}`));
  await panel.goto(`chrome-extension://${extId}/sidepanel.html`);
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
  const panelHidden = (selector) =>
    panelEval((sel) => {
      const el = document.querySelector(sel);
      return !el || el.classList.contains('hidden') || getComputedStyle(el).display === 'none';
    }, selector);
  const modalOpen = () => panelEval(() => document.getElementById('modalRoot').classList.contains('open'));
  const modalText = () => panelEval(() => document.getElementById('modal').innerText || '');
  const pill = () =>
    panelEval(() => {
      const el = document.querySelector('[data-testid="connector-status"]');
      return { state: el?.dataset.state || '', mode: el?.dataset.mode || '', text: el?.innerText || '' };
    });
  const lastAssistant = () =>
    panelEval(() => {
      const all = [...document.querySelectorAll('[data-testid="msg-assistant"]')];
      const last = all[all.length - 1];
      return last ? { status: last.dataset.status || '', text: last.innerText || '' } : null;
    });
  const sendPrompt = async (text) => {
    await panelEval((t) => {
      const c = document.getElementById('composer');
      c.value = t;
      c.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('[data-testid="send"]').click();
    }, text);
  };
  const waitToastHidden = () =>
    poll(async () => panelEval(() => !document.getElementById('toast').classList.contains('show')), { timeoutMs: 7000, label: 'toast hidden' }).catch(() => undefined);

  // -------------------------------------------------------------------------
  // 0. Before a provider is configured: chat is not blocked, clear error explains Settings.
  // -------------------------------------------------------------------------
  await poll(async () => !(await panelHidden('[data-testid="onboarding-connect"]')), { label: 'no-config onboarding visible' });
  assert.equal(await panelEval(() => document.getElementById('composer').disabled), false, 'composer is usable without Skein');
  await sendPrompt('What is on this page?');
  await poll(async () => {
    const last = await lastAssistant();
    return last && last.status === 'error';
  }, { timeoutMs: 10000, label: 'standalone not-configured error bubble' });
  const noKeyText = await panelText('[data-testid="msg-assistant"]');
  assert.match(noKeyText, /not configured/i);
  assert.match(noKeyText, /Settings/i);
  assert.match(noKeyText, /API key/i);
  assert.equal(llm.requests.length, 0, 'no LLM request is sent without config');
  assert.equal(await panelEval(() => document.getElementById('settingsSheet').classList.contains('open')), false, 'panel does not force-open settings');
  assert.equal(await panelEval(() => document.getElementById('composer').disabled), false);
  await panelClick('[data-testid="new-chat"]');
  log('no-key error + composer available PASS');

  // -------------------------------------------------------------------------
  // 1. Settings → Browser agent (standalone): validation, presets, Load models, Test, Save.
  // -------------------------------------------------------------------------
  await panelClick('[data-testid="open-settings"]');
  await panel.waitForSelector('#settingsSheet.open');
  await panel.waitForSelector('[data-testid="agent-settings-section"]', { state: 'visible' });
  assert.equal(await panelEval(() => document.getElementById('agentProvider').value), 'openai');
  assert.equal(await panelEval(() => document.getElementById('agentApiKey').type), 'password');
  // Preset OpenAI sets base URL and marks itself active.
  await panelClick('[data-testid="agent-preset-openai"]');
  assert.deepEqual(
    await panelEval(() => ({
      baseUrl: document.getElementById('agentBaseUrl').value,
      provider: document.getElementById('agentProvider').value,
      pressed: document.querySelector('[data-testid="agent-preset-openai"]').getAttribute('aria-pressed'),
    })),
    { baseUrl: 'https://api.openai.com/v1', provider: 'openai', pressed: 'true' },
  );
  // Validation: bad base URL is rejected and nothing is saved.
  await panel.fill('[data-testid="agent-base-url"]', 'not a valid url');
  await panel.fill('[data-testid="agent-api-key"]', SECRET);
  await panel.fill('[data-testid="agent-model"]', MODEL);
  await panelClick('[data-testid="agent-save"]');
  await poll(async () => /Could not save|Base URL must be a valid/i.test(await panelText('[data-testid="agent-status"]')), { label: 'invalid base URL rejected' });
  assert.equal(await panelEval(() => document.getElementById('agentStatus').dataset.state), 'error');
  assert.equal((await sw.evaluate(() => chrome.storage.local.get('skeinAgentConfig'))).skeinAgentConfig, undefined, 'invalid config is not stored');
  // Save without model is rejected too.
  await panel.fill('[data-testid="agent-base-url"]', llmBase);
  await panel.fill('[data-testid="agent-model"]', '');
  await panelClick('[data-testid="agent-save"]');
  await poll(async () => /Model is required/i.test(await panelText('[data-testid="agent-status"]')), { label: 'missing model rejected' });
  assert.equal(await panelEval(() => document.getElementById('agentStatus').dataset.state), 'error');
  // Load models + Test connection with real mock server.
  await panel.fill('[data-testid="agent-model"]', MODEL);
  await panelClick('[data-testid="agent-load-models"]');
  await poll(async () => /Loaded models: 2/i.test(await panelText('[data-testid="agent-status"]')), { label: 'models loaded' });
  assert.equal(await panelEval(() => document.getElementById('agentStatus').dataset.state), 'ok');
  assert.equal(await panelEval(() => document.querySelectorAll('#agentModelList option').length), 2);
  await panelClick('[data-testid="agent-test"]');
  await poll(async () => /Connection OK/i.test(await panelText('[data-testid="agent-status"]')), { label: 'connection test ok' });
  assert.equal(await panelEval(() => document.getElementById('agentStatus').dataset.state), 'ok');
  assert.ok(llm.modelsRequests.length >= 2, 'load models + test connection contacted GET /v1/models');
  assert.ok(llm.modelsRequests.every((r) => r.auth === `Bearer ${SECRET}`), 'models requests carried the API key');
  assert.ok(!(await panelText('[data-testid="agent-status"]')).includes(SECRET), 'status text never shows the API key');
  // Save valid config.
  await panelClick('[data-testid="agent-save"]');
  await poll(async () => /Saved/i.test(await panelText('[data-testid="agent-status"]')), { label: 'config saved' });
  assert.equal(await panelEval(() => document.getElementById('agentStatus').dataset.state), 'ok');
  const savedConfig = (await sw.evaluate(() => chrome.storage.local.get('skeinAgentConfig'))).skeinAgentConfig;
  assert.deepEqual(savedConfig, { provider: 'openai', baseUrl: llmBase, model: MODEL, apiKey: SECRET });
  const publicState = await panelEval(() => chrome.runtime.sendMessage({ type: 'panel/state' }));
  assert.equal(publicState.agent.configured, true);
  assert.equal(publicState.agent.model, MODEL);
  assert.equal('apiKey' in publicState.agent, false, 'public state never exposes the API key');
  assert.ok(!JSON.stringify(publicState).includes(SECRET));
  await poll(async () => (await pill()).state === 'standalone' && (await pill()).mode === 'standalone', { label: 'standalone status pill after save' });
  assert.match((await pill()).text, /Standalone · in Chrome/i);
  await panelEval(() => document.getElementById('agentSection').scrollIntoView({ block: 'start' }));
  await waitToastHidden();
  await shot(panel, 'S23.2-settings-provider.png');
  await panelClick('[data-close="settings"]');
  log('settings provider: validation/load models/test connection/save PASS');

  // -------------------------------------------------------------------------
  // 2. Standalone mode badge, model chip, banner, context.
  // -------------------------------------------------------------------------
  await pageA.bringToFront();
  await poll(async () => /Skein Shop/.test(await panelText('#contextTitle')), { label: 'panel context title' });
  assert.match(await panelText('#contextMeta'), new RegExp(page1.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  const modelChip = await panelEval(() => {
    const s = document.getElementById('modelSelect');
    return { disabled: s.disabled, options: [...s.options].map((o) => o.textContent) };
  });
  assert.deepEqual(modelChip, { disabled: true, options: [MODEL] });
  assert.ok(!(await panelHidden('[data-testid="standalone-banner"]')), 'standalone banner shown');
  assert.match(await panelText('[data-testid="standalone-banner"]'), new RegExp(MODEL));
  assert.match((await pill()).text, /Standalone · in Chrome/i);
  assert.equal((await pill()).state, 'standalone');
  await shot(panel, 'S23.2-mode-badge.png');
  log('standalone mode badge + model chip + context PASS');

  // -------------------------------------------------------------------------
  // 3. Main flow: snapshot -> permission -> click Pay now -> permission + confirm -> real click -> answer.
  // -------------------------------------------------------------------------
  if ((await panelEval(() => document.getElementById('modeBtn').dataset.mode)) !== 'auto') {
    await panelClick('[data-testid="mode-toggle"]');
  }
  assert.equal(await panelEval(() => document.getElementById('modeBtn').dataset.mode), 'auto');
  await sendPrompt('PAY for the item');
  // First tool call: connector_snapshot (read permission modal).
  await poll(async () => (await modalOpen()) && (await panelEval(() => !!document.querySelector('[data-testid="permission-allow"]'))), { timeoutMs: 15000, label: 'read permission modal' });
  assert.match(await panelText('[data-testid="permission-title"]'), new RegExp(`Allow Skein on ${page1.origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\?`));
  assert.match(await modalText(), /read this page and its visible text/i);
  assert.ok(!(await panelHidden('[data-testid="permission-deny"]')) && !(await panelHidden('[data-testid="permission-readonly"]')) && !(await panelHidden('[data-testid="permission-always"]')));
  await waitToastHidden();
  await shot(panel, 'S23.2-permission-modal.png');
  await panelClick('[data-testid="permission-allow"]');
  await poll(async () => !(await modalOpen()), { label: 'read permission modal closed' });
  // Second tool call: connector_click #pay -> act permission modal.
  await poll(async () => (await modalOpen()) && (await panelEval(() => !!document.querySelector('[data-testid="permission-always"]'))), { timeoutMs: 15000, label: 'act permission modal' });
  assert.match(await modalText(), /read and act on this page/i);
  await panelClick('[data-testid="permission-always"]');
  // Confirm modal for "Pay now" (dangerous click).
  await poll(async () => (await modalOpen()) && (await panelEval(() => !!document.querySelector('[data-testid="confirm-allow"]'))), { timeoutMs: 10000, label: 'confirm modal for Pay now' });
  assert.equal(await panelText('[data-testid="confirm-title"]'), 'Submit this form?');
  assert.match(await modalText(), /Click Pay now/);
  assert.equal(await pageA.locator('#message').innerText(), 'Ready', 'page is unchanged before confirmation');
  await shot(panel, 'S23.2-confirm-modal.png');
  await panelClick('[data-testid="confirm-allow"]');
  await poll(async () => !(await modalOpen()), { label: 'confirm modal closed' });
  await poll(async () => (await pageA.locator('#message').innerText()) === 'paid', { label: 'real Pay now click changed the page', timeoutMs: 10000 });
  await poll(async () => {
    const last = await lastAssistant();
    return last && last.status === 'done' && /Done: clicked\s+Pay now/i.test(last.text) && /Skein Shop/.test(last.text);
  }, { timeoutMs: 15000, label: 'final answer after click' });
  await poll(async () => await panelHidden('[data-testid="stop"]'), { label: 'stopped busy state' });
  await poll(async () => {
    const card = await panelEval(() => ({ state: document.querySelector('[data-testid="task-card"]').dataset.state, hidden: document.querySelector('[data-testid="task-card"]').classList.contains('hidden') }));
    return !card.hidden && card.state === 'done';
  }, { label: 'task card done' });
  const toolPills = await panelEval(() => [...document.querySelectorAll('[data-testid="tool-pill"]')].map((el) => ({ name: el.querySelector('.tool-name')?.textContent || '', status: el.dataset.status || '' })));
  assert.deepEqual(toolPills.slice(-2), [
    { name: 'connector_snapshot', status: 'ok' },
    { name: 'connector_click', status: 'ok' },
  ]);
  // Local site permission + action log stored in chrome.storage.local.
  const storedSites = (await sw.evaluate(() => chrome.storage.local.get('skeinStandaloneSites'))).skeinStandaloneSites;
  assert.equal(storedSites?.[page1.origin]?.decision, 'allow');
  assert.equal(storedSites?.[page1.origin]?.readOnly, false);
  const storedLog = (await sw.evaluate(() => chrome.storage.local.get('skeinStandaloneLog'))).skeinStandaloneLog;
  assert.ok(Array.isArray(storedLog) && storedLog.length >= 2, 'standalone action log stored');
  assert.ok(storedLog.some((e) => e.action === 'Accessibility snapshot (compact)' && e.outcome === 'ok'));
  assert.ok(storedLog.some((e) => e.action === 'Click Pay now' && e.outcome === 'ok'));
  // LLM request assertions: only mock base URL, Bearer auth, connector_* tools, no OS tools, context block, tool results.
  assert.ok(llm.requests.length >= 3, 'three OpenAI-compatible requests for the PAY turn');
  for (const r of llm.requests) {
    assert.equal(r.auth, `Bearer ${SECRET}`);
    assert.equal(r.url, '/v1/chat/completions');
    assert.equal(r.body.stream, true);
    assert.equal(r.body.model, MODEL);
    assert.ok(Array.isArray(r.body.tools) && r.body.tools.length === 24, '24 connector tools sent');
    const names = r.body.tools.map((t) => t.function.name);
    assert.ok(names.every((n) => n.startsWith('connector_')));
    assert.ok(!names.includes('connector_web_search'));
    assert.ok(names.every((n) => !/desktop|shell|file|exec|terminal|eval/i.test(n)));
  }
  const payRequests = llm.requests.filter((r) => JSON.stringify(r.body.messages).includes('PAY for the item'));
  assert.equal(payRequests.length, 3);
  const payUser = payRequests[0].body.messages[1].content;
  assert.match(payUser, /\[User\]\nPAY for the item/);
  assert.match(payUser, new RegExp(`URL: ${page1.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  assert.match(JSON.stringify(payRequests[1].body.messages), /connector_snapshot/);
  assert.match(JSON.stringify(payRequests[2].body.messages), /connector_click/);
  assert.deepEqual(llm.leaks, []);
  // Chat history + DOM never contain the API key.
  const historyCheck = await panelEval(() => ({
    chats: localStorage.getItem('skeinChats') || '',
    current: localStorage.getItem('skeinCurrentChat') || '',
    history: localStorage.getItem('skeinHistory') || '',
    bodyText: document.body.innerText,
  }));
  assert.ok(!historyCheck.chats.includes(SECRET) && !historyCheck.current.includes(SECRET) && !historyCheck.history.includes(SECRET), 'API key is not in chat history');
  assert.ok(!historyCheck.bodyText.includes(SECRET), 'API key is not rendered in the panel DOM');
  assert.match(historyCheck.chats, /Pay now/);
  const storedHistory = await sw.evaluate(() => chrome.storage.local.get(['skeinChats', 'skeinCurrentChat', 'skeinStandaloneLog', 'skeinStandaloneSites']));
  assert.ok(!JSON.stringify(storedHistory).includes(SECRET), 'API key not in stored chats/log/sites');
  await waitToastHidden();
  await shot(panel, 'S23.2-standalone-chat.png');
  log('main flow: snapshot -> permission -> click -> confirm -> real page click -> answer PASS');

  // -------------------------------------------------------------------------
  // 4. Deny blocks the action: permission denied on the DENY page, page untouched, tool error shown.
  // -------------------------------------------------------------------------
  const pageB = await context.newPage();
  await pageB.goto(page2.url);
  await pageB.bringToFront();
  await poll(async () => new RegExp(page2.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(await panelText('#contextMeta')), { label: 'panel context on page2' });
  await panelClick('[data-testid="new-chat"]');
  const reqBeforeDeny = llm.requests.length;
  await sendPrompt('DENY click Click me');
  await poll(async () => (await modalOpen()) && (await panelEval(() => !!document.querySelector('[data-testid="permission-deny"]'))), { timeoutMs: 15000, label: 'permission modal for DENY page' });
  assert.match(await panelText('[data-testid="permission-title"]'), new RegExp(page2.origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  await panelClick('[data-testid="permission-deny"]');
  await poll(async () => !(await modalOpen()), { label: 'permission modal closed after deny' });
  await poll(async () => {
    const last = await lastAssistant();
    return last && last.status === 'done' && /cancelled by the user/i.test(last.text);
  }, { timeoutMs: 15000, label: 'answer after denied click' });
  assert.equal(await pageB.locator('#message').innerText(), 'Ready', 'denied click did not change the page');
  const deniedPill = await poll(async () => {
    const pills = await panelEval(() => [...document.querySelectorAll('[data-testid="tool-pill"]')].map((el) => ({ name: el.querySelector('.tool-name')?.textContent || '', status: el.dataset.status || '', text: el.innerText || '' })));
    return pills.find((p) => p.status === 'error');
  }, { label: 'denied tool pill shows error' });
  assert.match(deniedPill.name, /connector_click/);
  assert.match(deniedPill.text, /Action cancelled by the user/);
  assert.equal(llm.requests.length, reqBeforeDeny + 2, 'DENY turn made 2 LLM requests (tool call + final answer)');
  const denyToolResult = llm.requests[reqBeforeDeny + 1].body.messages.filter((m) => m.role === 'tool').pop();
  assert.match(String(denyToolResult?.content || ''), /Error: Action cancelled by the user/);
  const sitesAfterDeny = (await sw.evaluate(() => chrome.storage.local.get('skeinStandaloneSites'))).skeinStandaloneSites;
  assert.equal(sitesAfterDeny?.[page2.origin], undefined, 'deny is not stored as an allow');
  await poll(async () => await panelHidden('[data-testid="stop"]'), { label: 'idle after deny' });
  log('permission deny blocks action + error fed to agent PASS');

  // -------------------------------------------------------------------------
  // 5. Stop aborts the streaming answer and closes the provider request.
  // -------------------------------------------------------------------------
  await pageA.bringToFront();
  await poll(async () => new RegExp(page1.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(await panelText('#contextMeta')), { label: 'panel context back on page1' });
  await panelClick('[data-testid="new-chat"]');
  const reqBeforeStop = llm.requests.length;
  await sendPrompt('STOP slow task');
  await poll(async () => llm.slowStreamOpened, { timeoutMs: 15000, label: 'slow LLM stream opened' });
  await poll(async () => {
    const last = await lastAssistant();
    return last && /Working\.\.\./.test(last.text);
  }, { timeoutMs: 10000, label: 'streamed delta visible in panel' });
  await poll(async () => !(await panelHidden('[data-testid="stop"]')), { label: 'stop button visible while streaming' });
  await panelClick('[data-testid="stop"]');
  await poll(async () => await panelHidden('[data-testid="stop"]'), { timeoutMs: 8000, label: 'stop button hidden after Stop' });
  await poll(async () => {
    const last = await lastAssistant();
    return last && last.status === 'aborted';
  }, { timeoutMs: 10000, label: 'message marked aborted' });
  await poll(async () => llm.slowStreamClosed, { timeoutMs: 6000, label: 'mock LLM slow stream closed by abort' });
  await sleep(500);
  assert.equal(llm.requests.length, reqBeforeStop + 2, 'no further LLM request after Stop');
  assert.equal((await panelEval(() => document.querySelector('[data-testid="task-card"]').dataset.state)), 'stopped');
  log('Stop aborts streaming + closes request PASS');

  // -------------------------------------------------------------------------
  // 6. Return to Skein when connected, back to standalone after unpair.
  // -------------------------------------------------------------------------
  await panelClick('[data-testid="open-settings"]');
  await panel.waitForSelector('#settingsSheet.open');
  await panel.fill('[data-testid="pair-code"]', '123456');
  await panel.fill('[data-testid="pair-port"]', String(bridge.port));
  await panelClick('[data-testid="pair-submit"]');
  await poll(async () => (await pill()).state === 'connected' && (await pill()).mode === 'skein', { timeoutMs: 15000, label: 'panel switched to Skein connected' });
  assert.match((await pill()).text, /Skein: connected/i);
  assert.equal(await panelEval(() => document.getElementById('statusPrefix').classList.contains('hidden')), false, 'Skein prefix visible when connected');
  const skeinModels = await panelEval(() => {
    const s = document.getElementById('modelSelect');
    return { disabled: s.disabled, options: [...s.options].map((o) => o.textContent) };
  });
  assert.equal(skeinModels.disabled, false, 'Skein model select active when connected');
  assert.equal(skeinModels.options.length, 2);
  assert.ok(skeinModels.options.includes('Skein mock model'));
  await panelClick('[data-close="settings"]');
  await waitToastHidden();
  await shot(panel, 'S23.2-skein-mode.png');
  await panelClick('[data-testid="open-settings"]');
  await panel.waitForSelector('#settingsSheet.open');
  await panelClick('[data-testid="disconnect"]');
  await poll(async () => (await pill()).state === 'standalone' && (await pill()).mode === 'standalone', { timeoutMs: 10000, label: 'panel back to standalone after unpair' });
  assert.match((await pill()).text, /Standalone · in Chrome/i);
  await panelClick('[data-close="settings"]');
  log('Skein <-> standalone mode switch PASS');

  // -------------------------------------------------------------------------
  // 7. Hygiene: no page errors, API key absent from logs, only connector_* tools, only configured baseUrl.
  // -------------------------------------------------------------------------
  assert.ok(!panelLogs.some((line) => line.startsWith('PAGEERROR')), `panel page errors: ${panelLogs.join('\n').slice(0, 600)}`);
  assert.ok(!panelLogs.join('\n').includes(SECRET), 'API key never appears in panel console logs');
  assert.ok(!llm.requests.some((r) => r.url !== '/v1/chat/completions'), 'all chat requests hit the configured baseUrl /v1/chat/completions');
  assert.ok(!llm.requests.some((r) => JSON.stringify(r.body).includes(SECRET)), 'API key never in request bodies');
  assert.ok(!JSON.stringify(await sw.evaluate(() => globalThis.__skeinBackground?.state?.client || {})).includes(SECRET));
  log('hygiene: no page errors, no key leaks, connector_* only PASS');

  log('ALL STANDALONE IN-CHROME AGENT CHECKS PASS');
} finally {
  await context?.close().catch(() => undefined);
  await bridge.stop().catch(() => undefined);
  await llm.stop().catch(() => undefined);
  await new Promise((resolve) => page1.server.close(resolve));
  await new Promise((resolve) => page2.server.close(resolve));
  fs.rmSync(tmp, { recursive: true, force: true });
}
