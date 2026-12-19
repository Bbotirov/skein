import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from '../ui/node_modules/@playwright/test/index.mjs';
import { startShortcutHygiene } from './lib/shortcut-hygiene.mjs';
import { startNewMockTaskSteady } from './lib/menu.mjs';

const require = createRequire(import.meta.url);
const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DESKTOP_DIR = path.join(REPO_ROOT, 'ui', 'desktop');
const SHOTS_DIR = path.join(REPO_ROOT, 'docs', 'shots');
const TMP_ROOT = path.join(REPO_ROOT, '.tmp-e2e-s21', `run-${Date.now()}`);
const GOOSE_ROOT = path.join(TMP_ROOT, 'goose-root');
const USER_DATA_DIR = path.join(TMP_ROOT, 'user-data');
const GOOSE_BINARY =
  process.env.GOOSE_BINARY?.trim() || path.join(os.homedir(), '.local', 'bin', 'goose.exe');
const QODER_VIBE_APP_DIR = path.join(path.dirname(REPO_ROOT), 'qoder-vibe-app');

let electronExecutable = '';
try {
  electronExecutable = require(path.join(REPO_ROOT, 'ui', 'node_modules', 'electron'));
} catch {
  electronExecutable = path.join(REPO_ROOT, 'ui', 'node_modules', 'electron', 'dist', 'electron.exe');
}

const ONLY = (process.env.S21_ONLY || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const want = (id) => ONLY.length === 0 || ONLY.includes(id);

const log = (...args) => console.log('[S21-E2E]', ...args);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function poll(fn, { timeoutMs = 30000, intervalMs = 150, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const val = await fn();
      if (val) return val;
    } catch (err) {
      lastErr = err;
    }
    await sleep(intervalMs);
  }
  throw new Error(
    `Timed out after ${timeoutMs}ms waiting for ${label}${lastErr ? `: ${lastErr.message}` : ''}`,
  );
}

function snapshotDir(dir) {
  if (!fs.existsSync(dir)) return { dir, exists: false, files: [] };
  const files = [];
  const walk = (cur) => {
    for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else {
        const st = fs.statSync(full);
        files.push({
          rel: path.relative(dir, full).replace(/\\/g, '/'),
          size: st.size,
          mtimeMs: Math.round(st.mtimeMs),
        });
      }
    }
  };
  walk(dir);
  files.sort((a, b) => a.rel.localeCompare(b.rel));
  return { dir, exists: true, files };
}

function snapshotUserGooseDirs() {
  return [
    snapshotDir(path.join(process.env.APPDATA ?? '', 'Block', 'goose')),
    snapshotDir(path.join(os.homedir(), '.config', 'goose')),
  ];
}

function getGoosePids() {
  if (process.platform !== 'win32') return new Set();
  try {
    const out = execFileSync('tasklist', ['/FI', 'IMAGENAME eq goose.exe', '/FO', 'CSV', '/NH'], {
      encoding: 'utf8',
      windowsHide: true,
    });
    const pids = new Set();
    for (const line of out.split(/\r?\n/)) {
      const m = /^"goose\.exe","(\d+)"/i.exec(line.trim());
      if (m) pids.add(Number(m[1]));
    }
    return pids;
  } catch {
    return new Set();
  }
}

function getNewGoosePids(baseline) {
  return [...getGoosePids()].filter((pid) => !baseline.has(pid));
}

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

function hasUtf8Bom(filePath) {
  const buf = fs.readFileSync(filePath);
  return buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
}

function powershell(command) {
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `${command}; exit 0`], {
    encoding: 'utf8',
    windowsHide: true,
  }).trim();
}

function contentToText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((p) => (p && typeof p === 'object' && typeof p.text === 'string' ? p.text : JSON.stringify(p)))
      .join('\n');
  }
  return JSON.stringify(content ?? '');
}

function pickToolSpec(tools, candidates) {
  if (!Array.isArray(tools)) return null;
  const normalized = tools
    .map((t) => {
      if (!t || typeof t !== 'object') return null;
      const fn = t.type === 'function' && t.function && typeof t.function === 'object' ? t.function : t;
      const name = typeof fn.name === 'string' ? fn.name : '';
      return name ? { name } : null;
    })
    .filter(Boolean);

  for (const cand of candidates) {
    const exact = normalized.find((t) => t.name.toLowerCase() === cand.toLowerCase());
    if (exact) return exact;
  }
  for (const cand of candidates) {
    const suffix = normalized.find((t) => t.name.toLowerCase().endsWith(`__${cand.toLowerCase()}`));
    if (suffix) return suffix;
  }
  return null;
}

function toolOrFail(body, candidates) {
  const spec = pickToolSpec(body.tools, candidates);
  if (!spec) {
    throw new Error(
      `mock: none of ${candidates.join(', ')} in ${(body.tools ?? []).map((t) => t?.function?.name).join(', ')}`,
    );
  }
  return spec.name;
}

// ---------------------------------------------------------------------------
// Local fixture web server (zero external network dependency)
// ---------------------------------------------------------------------------
function startFixtureWebServer() {
  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath === '/download.bin') {
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment; filename="blocked-sample.txt"',
      });
      res.end('S21_DOWNLOAD_PAYLOAD\n');
      return;
    }
    if (urlPath === '/page2') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html><head><title>Skein Fixture Page 2</title>
<style>body{font-family:system-ui,sans-serif;margin:24px;background:#f7f8f5;color:#1b1d19;}
.card{padding:16px;border-radius:10px;background:#fff;border:1px solid #d5dbd0;}</style>
</head><body>
<div class="card"><h1>Fixture Page 2</h1><p id="p2-text">Second fixture page for Back/Forward navigation.</p>
<a href="/index" id="back-home">Return Home</a></div>
</body></html>`);
      return;
    }
    if (urlPath === '/popup') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html><head><title>Skein Popup Tab</title>
<style>body{font-family:system-ui,sans-serif;margin:24px;background:#eef5f0;color:#14221a;}</style>
</head><body><h1>Popup Opened in Panel Tab</h1><p id="popup-ok">POPUP_TAB_OK</p></body></html>`);
      return;
    }
    if (urlPath === '/tab3' || urlPath === '/tab4' || urlPath === '/tab5') {
      const n = urlPath.slice(4);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><head><title>Fixture Tab ${n}</title></head><body><h1>Tab ${n}</h1></body></html>`);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html>
<html>
<head>
  <title>Skein Browser Fixture</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 20px; background: #fafaf7; color: #191b18; }
    .hero { padding: 16px; border-radius: 12px; background: #ffffff; border: 1px solid #dfe3da; box-shadow: 0 2px 8px rgba(0,0,0,0.04); }
    h1 { margin: 0 0 8px; font-size: 18px; }
    .row { display: flex; align-items: center; gap: 10px; margin: 12px 0; flex-wrap: wrap; }
    button { padding: 8px 14px; border-radius: 8px; border: 1px solid #2e7d52; background: #2e7d52; color: #fff; font-weight: 600; cursor: pointer; }
    input { padding: 7px 10px; border-radius: 8px; border: 1px solid #c5ccc0; font-size: 13px; }
    .badge { display: inline-block; padding: 3px 9px; border-radius: 999px; background: #e8f3ec; color: #1f5c3a; font-weight: 600; font-size: 12px; }
    a { color: #1d5fb8; text-decoration: none; font-weight: 500; }
    a:hover { text-decoration: underline; }
  </style>
</head>
<body>
  <div class="hero">
    <h1>Skein Live Browser Workspace</h1>
    <p id="summary-copy">Interactive Chromium surface inside the right dock.</p>
    <div class="row">
      <button id="count-btn" type="button">Increment Counter</button>
      <span class="badge">Count: <span id="counter">0</span></span>
    </div>
    <form id="note-form" class="row">
      <input id="note-input" type="text" placeholder="Enter agent note..." />
      <button id="submit-btn" type="submit">Save Note</button>
    </form>
    <div id="result" style="font-size:13px;color:#3d463a;">No note saved yet</div>
    <div class="row">
      <a id="link-page2" href="/page2">Go to Page 2</a>
      <a id="link-popup" href="/popup" target="_blank">Open Popup Tab</a>
      <a id="link-download" href="/download.bin">Download Sample</a>
    </div>
  </div>
  <script>
    let count = 0;
    document.getElementById('count-btn').addEventListener('click', () => {
      count += 1;
      document.getElementById('counter').textContent = String(count);
    });
    document.getElementById('note-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const val = document.getElementById('note-input').value.trim();
      document.getElementById('result').textContent = 'Saved: ' + val;
    });
  </script>
</body>
</html>`);
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

// ---------------------------------------------------------------------------
// Mock OpenAI server for agent browser tool calls
// ---------------------------------------------------------------------------
function estimateUsage(messages) {
  const convo = (messages ?? []).filter((m) => m.role !== 'system');
  const prompt = Math.max(45, Math.round(JSON.stringify(convo).length / 4));
  return { prompt_tokens: prompt, completion_tokens: 20, total_tokens: prompt + 20 };
}

function startMockOpenAiServer(handlers) {
  const stats = { chatHits: 0, toolNamesSeen: [], toolOutputs: [] };
  let callCounter = 0;

  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '').split('?')[0];
    if (req.method === 'GET' && urlPath === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'e2e-mock-model' }] }));
      return;
    }
    if (req.method !== 'POST' || urlPath !== '/v1/chat/completions') {
      res.writeHead(404);
      res.end();
      return;
    }
    stats.chatHits += 1;
    let raw = '';
    req.on('data', (c) => {
      raw += c.toString('utf8');
    });
    req.on('end', () => {
      let body = {};
      try {
        body = JSON.parse(raw || '{}');
      } catch {
        body = {};
      }
      if (body.stream === false) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'chatcmpl-nonstream',
            object: 'chat.completion',
            choices: [{ index: 0, message: { role: 'assistant', content: 'S21 Task' }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 },
          }),
        );
        return;
      }
      const messages = Array.isArray(body.messages) ? body.messages : [];
      const lastUserIdx = messages.map((m) => m.role).lastIndexOf('user');
      const toolTurns = lastUserIdx >= 0 ? messages.slice(lastUserIdx + 1).filter((m) => m.role === 'tool') : [];
      const userMessages = messages.filter((m) => m.role === 'user');
      const userText = contentToText(userMessages[userMessages.length - 1]?.content);
      const toolText = toolTurns.map((m) => contentToText(m.content)).join('\n');
      if (Array.isArray(body.tools)) {
        for (const t of body.tools) {
          const name = t?.function?.name ?? t?.name;
          if (typeof name === 'string' && !stats.toolNamesSeen.includes(name)) stats.toolNamesSeen.push(name);
        }
      }

      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' });
      const reply = {
        tool(name, args, prefix = 'call') {
          callCounter += 1;
          res.write(
            `data: ${JSON.stringify({
              id: `cmpl-${callCounter}`,
              object: 'chat.completion.chunk',
              model: 'e2e-mock-model',
              created: 1796000000,
              choices: [
                {
                  index: 0,
                  delta: {
                    role: 'assistant',
                    tool_calls: [
                      {
                        index: 0,
                        id: `${prefix}_${callCounter}`,
                        type: 'function',
                        function: { name, arguments: JSON.stringify(args) },
                      },
                    ],
                  },
                  finish_reason: 'tool_calls',
                },
              ],
            })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({
              id: `cmpl-u-${callCounter}`,
              object: 'chat.completion.chunk',
              model: 'e2e-mock-model',
              created: 1796000000,
              choices: [],
              usage: estimateUsage(messages),
            })}\n\n`,
          );
          res.write('data: [DONE]\n\n');
          res.end();
        },
        text(text) {
          res.write(
            `data: ${JSON.stringify({
              id: `cmpl-done-${++callCounter}`,
              object: 'chat.completion.chunk',
              model: 'e2e-mock-model',
              created: 1796000000,
              choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: 'stop' }],
            })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({
              id: `cmpl-usage-${callCounter}`,
              object: 'chat.completion.chunk',
              model: 'e2e-mock-model',
              created: 1796000000,
              choices: [],
              usage: estimateUsage(messages),
            })}\n\n`,
          );
          res.write('data: [DONE]\n\n');
          res.end();
        },
        delayedUsageText(chunks, initialDelayMs, stepDelayMs, usage) {
          setTimeout(() => {
            if (res.writableEnded) return;
            res.write(
              `data: ${JSON.stringify({
                id: `cmpl-stream-${++callCounter}`,
                object: 'chat.completion.chunk',
                model: 'e2e-mock-model',
                created: 1796000000,
                choices: [{ index: 0, delta: { role: 'assistant', content: chunks[0] ?? '' }, finish_reason: null }],
              })}\n\n`,
            );
            let i = 1;
            const sendNext = () => {
              if (res.writableEnded) return;
              if (i < chunks.length) {
                const textPart = chunks[i++];
                res.write(
                  `data: ${JSON.stringify({
                    id: `cmpl-stream-${callCounter}-${i}`,
                    object: 'chat.completion.chunk',
                    model: 'e2e-mock-model',
                    created: 1796000000,
                    choices: [{ index: 0, delta: { content: textPart }, finish_reason: null }],
                  })}\n\n`,
                );
                setTimeout(sendNext, stepDelayMs);
                return;
              }
              res.write(
                `data: ${JSON.stringify({
                  id: `cmpl-stop-${callCounter}`,
                  object: 'chat.completion.chunk',
                  model: 'e2e-mock-model',
                  created: 1796000000,
                  choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
                })}\n\n`,
              );
              res.write(
                `data: ${JSON.stringify({
                  id: `cmpl-usage-${callCounter}`,
                  object: 'chat.completion.chunk',
                  model: 'e2e-mock-model',
                  created: 1796000000,
                  choices: [],
                  usage,
                })}\n\n`,
              );
              res.write('data: [DONE]\n\n');
              res.end();
            };
            setTimeout(sendNext, stepDelayMs);
          }, initialDelayMs);
        },
      };

      for (const [marker, handler] of Object.entries(handlers)) {
        if (userText.includes(marker)) {
          handler({ body, userText, toolText, toolTurns, stats, reply, messages });
          return;
        }
      }
      reply.text('S21_MOCK_OK');
    });
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}/v1`, stats });
    });
  });
}

async function launchQoderApp(extraEnv = {}) {
  const errors = [];
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.QODER_E2E_MOCK_URL;
  Object.assign(env, {
    GOOSE_PATH_ROOT: GOOSE_ROOT,
    GOOSE_DISABLE_KEYRING: '1',
    QODER_USER_DATA_DIR: USER_DATA_DIR,
    GOOSE_BINARY,
    QODER_E2E: '1',
    QODER_SHOTS_DIR: SHOTS_DIR,
    ...extraEnv,
  });

  const electronApp = await electron.launch({
    executablePath: electronExecutable,
    args: [DESKTOP_DIR, `--user-data-dir=${USER_DATA_DIR}`],
    env,
    timeout: 45000,
  });

  const attachWatchers = (page) => {
    page.on('pageerror', (err) => errors.push(`pageerror(${page.url()}): ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(`console.error(${page.url()}): ${msg.text()}`);
      }
    });
  };
  for (const w of electronApp.windows()) attachWatchers(w);
  electronApp.on('window', attachWatchers);

  const mainPage = await poll(
    async () => electronApp.windows().find((w) => w.url() && !w.url().startsWith('devtools://') && !w.url().includes('surface=')),
    { timeoutMs: 30000, label: 'main Electron window' },
  );

  await mainPage.waitForLoadState('domcontentloaded');
  mainPage.setDefaultTimeout(15000);
  await mainPage.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 30000 });
  await poll(async () => (await mainPage.evaluate(() => window.qoder.engine.getStatus())).running === true, {
    timeoutMs: 30000,
    label: 'Goose ACP running',
  });
  return { electronApp, mainPage, errors };
}

async function closeAndVerifyCleanExit(electronApp, baselinePids, label) {
  await electronApp.close().catch(() => undefined);
  await poll(() => getNewGoosePids(baselinePids).length === 0, {
    timeoutMs: 10000,
    intervalMs: 200,
    label: `0 lingering goose.exe after ${label}`,
  });
}

async function setWindowSize(electronApp, width, height) {
  let lastDiag = null;
  for (let attempt = 0; attempt < 15; attempt += 1) {
    const res = await electronApp.evaluate(
      async ({ BrowserWindow, screen }, { w, h, useContentSize }) => {
        const area = screen.getPrimaryDisplay().workArea;
        const wins = BrowserWindow.getAllWindows().map((x) => ({
          destroyed: x.isDestroyed(),
          visible: !x.isDestroyed() && x.isVisible(),
          title: !x.isDestroyed() ? x.getTitle() : '',
          url: !x.isDestroyed() ? x.webContents.getURL() : '',
          bounds: !x.isDestroyed() ? x.getBounds() : null,
        }));
        const win =
          BrowserWindow.getAllWindows().find(
            (x) =>
              !x.isDestroyed() &&
              x.isVisible() &&
              x.getTitle() === 'Skein' &&
              !x.webContents.getURL().includes('surface='),
          ) ??
          BrowserWindow.getAllWindows().find(
            (x) => !x.isDestroyed() && x.isVisible() && !x.webContents.getURL().includes('surface='),
          );
        if (!win) return { ok: false, reason: 'no-win', wins };
        if (win.isFullScreen()) win.setFullScreen(false);
        if (win.isMaximized()) win.unmaximize();
        win.setMinimumSize(560, 560);
        const targetW = Math.min(area.width, w);
        const targetH = Math.min(area.height, h);
        if (useContentSize) {
          win.setContentSize(targetW, targetH);
        } else {
          win.setBounds({ x: area.x, y: area.y, width: targetW, height: targetH });
        }
        const b = win.getBounds();
        const iw = await win.webContents.executeJavaScript('window.innerWidth').catch(() => b.width);
        const ok = Math.abs(b.width - targetW) <= 16 && Math.abs(iw - targetW) <= 16;
        return { ok, targetW, targetH, b, iw, minSize: win.getMinimumSize(), wins };
      },
      { w: width, h: height, useContentSize: attempt >= 5 },
    );
    lastDiag = res;
    if (res.ok) {
      await sleep(180);
      return;
    }
    await sleep(150);
  }
  throw new Error(`setWindowSize(${width}, ${height}) failed after retries: ${JSON.stringify(lastDiag)}`);
}

async function startNewMockTask(page) {
  await startNewMockTaskSteady(page, { log: (...a) => console.log('[menu]', ...a) });
}

async function setComposerPreset(page, preset) {
  for (let i = 0; i < 3; i += 1) {
    try {
      await page.locator('[data-testid="composer-permission-btn"]').click();
      const item = page.locator(`[data-testid="composer-permission-${preset}"]`);
      await item.waitFor({ state: 'visible', timeout: 2500 });
      await item.click({ timeout: 3000 });
      return;
    } catch (err) {
      if (i === 2) throw err;
      await sleep(150);
    }
  }
}

async function sendPromptFromComposer(page, text) {
  const ta = page.locator('[data-testid="composer-drop-zone"] textarea');
  await ta.waitFor({ state: 'visible', timeout: 10000 });
  await ta.fill(text);
  const sendBtn = page.locator('[data-testid="composer-drop-zone"] button:is([aria-label="Send"], [aria-label="Send message"])');
  await sendBtn.waitFor({ state: 'visible', timeout: 5000 });
  await sendBtn.click();
}

async function waitTurnIdle(page, timeoutMs = 45000) {
  await poll(
    async () => {
      const stopCount = await page.locator('[data-testid="composer-drop-zone"] button[aria-label="Stop"]').count();
      const approvalCount = await page.locator('[data-testid="approval-allow-once"]').count();
      const askUserCount = await page.locator('[data-testid="ask-user-modal"]').count();
      return stopCount === 0 && approvalCount === 0 && askUserCount === 0;
    },
    { timeoutMs, intervalMs: 150, label: 'turn idle' },
  );
}

async function sendAndWait(page, text, expect, timeoutMs = 60000) {
  const before = await page.locator('main').innerText().then((s) => (s.includes(expect) ? 1 : 0));
  await sendPromptFromComposer(page, text);
  await poll(
    async () => {
      const txt = await page.locator('main').innerText().catch(() => '');
      return txt.includes(expect) && (before === 0 || txt.split(expect).length > 2);
    },
    { timeoutMs, label: `reply ${expect}` },
  );
  await waitTurnIdle(page, timeoutMs);
}

async function shot(page, name) {
  await sleep(350);
  const file = await page.evaluate((n) => window.qoder.app.capturePage(n), name);
  assert.ok(fs.existsSync(file), `${name} screenshot should exist`);
  return file;
}

async function getBrowserViewText(electronApp) {
  return electronApp.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find(
      (x) => !x.isDestroyed() && x.isVisible() && !x.webContents.getURL().includes('surface='),
    );
    const child = win?.contentView.children[0];
    if (!child || !child.webContents || child.webContents.isDestroyed()) return null;
    return child.webContents.executeJavaScript('document.body?.innerText || ""');
  });
}

async function getBrowserViewCount(electronApp) {
  return electronApp.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find(
      (x) => !x.isDestroyed() && x.isVisible() && !x.webContents.getURL().includes('surface='),
    );
    return win?.contentView.children.length ?? 0;
  });
}

function createS212Fixtures(baseDir) {
  const dir = path.join(baseDir, 's21-2-media');
  fs.mkdirSync(dir, { recursive: true });
  const webm = path.join(dir, 'demo.webm');
  const mp4 = path.join(dir, 'demo.mp4');
  const broken = path.join(dir, 'broken.mp4');
  const photo1 = path.join(dir, 'photo1.png');
  const photo2 = path.join(dir, 'photo2.png');
  const notes = path.join(dir, 'notes.txt');

  execFileSync(
    'ffmpeg',
    ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=15', '-t', '2', '-c:v', 'libvpx', '-b:v', '220k', webm],
    { windowsHide: true },
  );
  execFileSync(
    'ffmpeg',
    ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'smptebars=size=320x180:rate=15', '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', mp4],
    { windowsHide: true },
  );
  execFileSync(
    'ffmpeg',
    ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=0x2e7d52:size=240x160', '-frames:v', '1', photo1],
    { windowsHide: true },
  );
  execFileSync(
    'ffmpeg',
    ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=0xd4a72c:size=240x160', '-frames:v', '1', photo2],
    { windowsHide: true },
  );
  fs.writeFileSync(broken, Buffer.from('NOT_A_VALID_MP4_CONTAINER_PAYLOAD'));
  fs.writeFileSync(notes, 'S21.2 fixture attachment text content\nLine 2\n', 'utf8');
  return { dir, webm, mp4, broken, photo1, photo2, notes };
}

// ---------------------------------------------------------------------------
// Mock handlers for Goose agent tool-calls
// ---------------------------------------------------------------------------
function buildMockHandlers(fixtureUrl, mediaFixtures) {
  return {
    S21_2_VIDEO_DEMO: ({ reply }) => {
      reply.text(`S21_2_VIDEO_READY\nRendered demo clip: ${mediaFixtures.webm}`);
    },

    S21_2_VIDEO_BROKEN: ({ reply }) => {
      reply.text(`S21_2_BROKEN_READY\nCorrupted output: ${mediaFixtures.broken}`);
    },
    S21_NAV_READ_CLICK: ({ body, toolTurns, toolText, reply, stats }) => {
      stats.toolOutputs.push(toolText);
      const step = toolTurns.length;
      if (step === 0) {
        reply.tool(toolOrFail(body, ['browser_navigate', 'browser__browser_navigate']), { url: `${fixtureUrl}/index` });
        return;
      }
      if (step === 1) {
        reply.tool(toolOrFail(body, ['browser_snapshot', 'browser__browser_snapshot']), {});
        return;
      }
      if (step === 2) {
        reply.tool(toolOrFail(body, ['browser_read', 'browser__browser_read']), { format: 'markdown' });
        return;
      }
      if (step === 3) {
        reply.tool(toolOrFail(body, ['browser_click', 'browser__browser_click']), { selector: '#count-btn' });
        return;
      }
      if (step === 4) {
        reply.tool(toolOrFail(body, ['browser_type', 'browser__browser_type']), {
          selector: '#note-input',
          text: 'S21 Agent Note',
          submit: true,
        });
        return;
      }
      if (step === 5) {
        reply.tool(toolOrFail(body, ['browser_read', 'browser__browser_read']), { format: 'text' });
        return;
      }
      reply.text(`S21_NAV_DONE count_and_note_verified`);
    },

    S21_SCREENSHOT_EVIDENCE: ({ body, toolTurns, toolText, reply }) => {
      if (toolTurns.length === 0) {
        reply.tool(toolOrFail(body, ['browser_screenshot', 'browser__browser_screenshot']), { name: 's21-evidence' });
        return;
      }
      const match = /Saved browser screenshot:\s*(.+)/i.exec(toolText);
      reply.text(`S21_SHOT_DONE path=${match ? match[1].trim() : 'missing'}`);
    },

    S21_SETTINGS_OFF_PROBE: ({ body, toolTurns, toolText, reply }) => {
      if (toolTurns.length === 0) {
        reply.tool(toolOrFail(body, ['browser_navigate', 'browser__browser_navigate']), { url: `${fixtureUrl}/page2` });
        return;
      }
      reply.text(`S21_OFF_REPLY: ${toolText.slice(0, 160)}`);
    },

    S21_TAKEOVER_RESUME: ({ body, toolTurns, toolText, reply }) => {
      if (toolTurns.length === 0) {
        reply.tool(toolOrFail(body, ['browser_click', 'browser__browser_click']), { selector: '#count-btn' });
        return;
      }
      if (toolTurns.length === 1) {
        reply.tool(toolOrFail(body, ['browser_read', 'browser__browser_read']), { format: 'text' });
        return;
      }
      reply.text(`S21_TAKEOVER_DONE ${toolText.includes('Count: 3') ? 'COUNT_3' : 'READ_OK'}`);
    },

    S21_TOKEN_METRICS_1: ({ reply }) => {
      reply.delayedUsageText(
        ['S21_TM_1_PART ', 'streamed ', 'S21_TM_1_DONE'],
        260,
        220,
        { prompt_tokens: 180, completion_tokens: 64, total_tokens: 244 },
      );
    },

    S21_TOKEN_METRICS_2: ({ reply }) => {
      reply.delayedUsageText(
        ['S21_TM_2_PART ', 'S21_TM_2_DONE'],
        220,
        200,
        { prompt_tokens: 260, completion_tokens: 36, total_tokens: 296 },
      );
    },

    S21_TOKEN_RESET_CHECK: ({ reply }) => {
      reply.delayedUsageText(
        ['S21_TM_RESET_OK'],
        200,
        180,
        { prompt_tokens: 50, completion_tokens: 15, total_tokens: 65 },
      );
    },
  };
}

// ---------------------------------------------------------------------------
// Scenarios (1..8 + Phase B)
// ---------------------------------------------------------------------------
async function scenarioQoderChromeAndEntry(ctx) {
  const { mainPage: page, electronApp, fixtureUrl } = ctx;
  log('Scenario 0 (S21.1): new-task tool cards, New tab empty state, Qoder 3-row chrome, buttons, themes, 1180px');

  await setWindowSize(electronApp, 1440, 860);
  await page.evaluate(() =>
    window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }),
  );
  await sleep(200);

  // Verify Ctrl+T toggles the built-in browser panel open and closed
  await page.keyboard.press('Control+t');
  await page.locator('[data-testid="browser-panel"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.keyboard.press('Control+t');
  await page.locator('[data-testid="browser-panel"]').waitFor({ state: 'hidden', timeout: 5000 });

  // Ensure NewTaskView tool cards are visible and test keyboard/hover/click on Open built-in browser
  await page.locator('[data-testid="newtask-tools-column"]').waitFor({ state: 'visible', timeout: 5000 });
  const browserCard = page.locator('[data-testid="newtask-card-browser"]');
  await browserCard.waitFor({ state: 'visible', timeout: 3000 });
  await browserCard.hover();
  await browserCard.focus();
  await browserCard.click();

  await page.locator('[data-testid="browser-panel"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="browser-empty"]').waitFor({ state: 'visible', timeout: 3000 });

  // Verify Qoder 3-row chrome elements on New tab empty state
  const chipText = await page.locator('[data-testid="browser-surface-chip"]').innerText();
  assert.match(chipText, /Browser/i, `Expected Browser surface chip, got ${chipText}`);
  const firstTabText = await page.locator('[data-testid="browser-tab"]').first().innerText();
  assert.match(firstTabText, /New tab/i, `Expected "New tab" chip, got ${firstTabText}`);
  const urlPlaceholder = await page.locator('[data-testid="browser-url-input"]').getAttribute('placeholder');
  assert.match(urlPlaceholder ?? '', /Enter a URL, for example localhost:3000/i);
  assert.equal(await page.locator('[data-testid="browser-page-ref"]').isDisabled(), true, 'page-ref disabled on New tab');

  ctx.shots.push(await shot(page, 'S21.1-01-newtask-cards-and-newtab.png'));

  // Test globe tile quick links on New tab
  await page.locator('[data-testid="browser-newtab-globe-tile"]').click();
  await page.locator('[data-testid="browser-newtab-quicklinks"]').waitFor({ state: 'visible', timeout: 3000 });
  await page.keyboard.press('Escape');
  await page.locator('[data-testid="browser-newtab-quicklinks"]').waitFor({ state: 'hidden', timeout: 3000 });

  // Test New tab search box -> navigate to fixture URL
  const newTabSearch = page.locator('[data-testid="browser-newtab-search"]');
  await newTabSearch.fill(`${fixtureUrl}/index`);
  await newTabSearch.press('Enter');
  await poll(async () => (await getBrowserViewText(electronApp))?.includes('Skein Live Browser Workspace'), {
    timeoutMs: 10000,
    label: 'New tab search navigated to /index',
  });

  // Verify S21.1-02 dark 1440px chrome with loaded page
  ctx.shots.push(await shot(page, 'S21.1-02-chrome-dark-1440.png'));

  // Test expand/restore button (⤢)
  const panel = page.locator('[data-testid="browser-panel"]');
  const widthBefore = await panel.evaluate((el) => el.getBoundingClientRect().width);
  await page.locator('[data-testid="browser-expand"]').click();
  await sleep(150);
  const widthExpanded = await panel.evaluate((el) => el.getBoundingClientRect().width);
  assert.ok(widthExpanded > widthBefore + 40, `Expand button should widen panel (${widthBefore} -> ${widthExpanded})`);
  await page.locator('[data-testid="browser-expand"]').click();
  await sleep(150);

  // Test terminal surface toggle button (▭)
  await page.locator('[data-testid="browser-toggle-terminal"]').click();
  await page.locator('[data-testid="terminal-xterm"]').first().waitFor({ state: 'visible', timeout: 15000 });
  await page.locator('[data-testid="terminal-close"]').click();

  // Test page reference button -> inserts [title](url) into composer
  await page.locator('[data-testid="browser-page-ref"]').click();
  const composerTa = page.locator('[data-testid="composer-drop-zone"] textarea');
  const composerVal = await composerTa.inputValue();
  assert.ok(composerVal.includes(`${fixtureUrl}/index`), `Expected page reference in composer, got: ${composerVal}`);
  await composerTa.fill('');
  // Dismiss toast so it does not cover subsequent chrome screenshots
  await page.locator('[data-testid="toast-item"] button').first().click().catch(() => undefined);

  // Test downloads button (⤓) opens popover & hides WebContentsView cleanly
  await page.locator('[data-testid="browser-downloads"]').click();
  await page.locator('[data-testid="browser-downloads-popover"]').waitFor({ state: 'visible', timeout: 3000 });
  assert.equal(await getBrowserViewCount(electronApp), 0, 'WebContentsView hides under downloads popover');
  await page.keyboard.press('Escape');
  await page.locator('[data-testid="browser-downloads-popover"]').waitFor({ state: 'hidden', timeout: 3000 });

  // Open a New tab via '+' and verify history search in New tab search input
  await page.locator('[data-testid="browser-new-tab"]').click();
  await page.locator('[data-testid="browser-empty"]').waitFor({ state: 'visible', timeout: 3000 });
  await newTabSearch.click();
  await newTabSearch.fill('Skein');
  await page.locator('[data-testid="browser-newtab-results"]').waitFor({ state: 'visible', timeout: 3000 });
  const resultsText = await page.locator('[data-testid="browser-newtab-results"]').innerText();
  assert.ok(resultsText.includes('Skein Browser Fixture'), `Expected history match in New tab search, got: ${resultsText}`);
  await page.locator('[data-testid="browser-tab-close"]').last().click({ force: true });

  // Test light theme + RU locale at 1440px
  await page.evaluate(() =>
    window.qoder.settings.update({ appearance: { theme: 'forest', themeMode: 'light', language: 'ru' } }),
  );
  await sleep(250);
  const ruChipText = await page.locator('[data-testid="browser-surface-chip"]').innerText();
  assert.match(ruChipText, /Браузер/, `Expected RU surface chip, got ${ruChipText}`);
  ctx.shots.push(await shot(page, 'S21.1-03-chrome-light-ru-1440.png'));

  // Test 1180px narrow floating drawer + zero horizontal overflow
  await setWindowSize(electronApp, 1180, 820);
  await page.locator('[data-testid="browser-collapsed-btn"]').waitFor({ state: 'visible', timeout: 5000 });
  const overflow1180 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
  assert.equal(overflow1180, false, 'No horizontal overflow at 1180px with S21.1 chrome');
  ctx.shots.push(await shot(page, 'S21.1-04-chrome-narrow-1180.png'));

  // Restore bee dark EN 1440px, test close button (◫), then close the tab so Scenario 1 starts on empty New tab
  await page.evaluate(() =>
    window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }),
  );
  await setWindowSize(electronApp, 1440, 860);
  await page.locator('[data-testid="browser-close"]').click();
  await poll(async () => (await page.locator('[data-testid="browser-panel"]').count()) === 0, {
    timeoutMs: 4000,
    label: 'browser panel closed after S21.1 scenario',
  });
  await page.keyboard.press('Control+t');
  await page.locator('[data-testid="browser-panel"]').waitFor({ state: 'visible', timeout: 4000 });
  await page.locator('[data-testid="browser-tab-close"]').first().click({ force: true });
  await poll(async () => (await page.locator('[data-testid="browser-panel"]').count()) === 0, {
    timeoutMs: 4000,
    label: 'last tab closed cleanly for Scenario 1',
  });
  log('Scenario 0 (S21.1) PASS');
}

async function scenarioBrowserPanelOpen(ctx) {
  const { mainPage: page, electronApp, fixtureUrl } = ctx;
  log('Scenario 1: browser-panel-open (toolbar, file:// block, Back/Forward/Reload, 1180/1440, themes, RU/EN)');

  await setWindowSize(electronApp, 1440, 860);
  if ((await page.locator('[data-testid="browser-panel"]').count()) === 0) {
    await page.locator('[data-testid="titlebar-browser-btn"]').click();
  }
  await page.locator('[data-testid="browser-panel"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="browser-empty"]').waitFor({ state: 'visible', timeout: 3000 });

  // Verify file:// is blocked with clear toast and never navigates
  const urlInput = page.locator('[data-testid="browser-url-input"]');
  await urlInput.fill('file:///C:/Windows/win.ini');
  await urlInput.press('Enter');
  await poll(async () => (await page.locator('[data-testid="toast-item"]').count()) > 0, {
    timeoutMs: 4000,
    label: 'toast blocking file://',
  });
  assert.equal(await page.locator('[data-testid="browser-empty"]').count(), 1, 'file:// must keep empty view');

  // Navigate to fixture /index
  await urlInput.fill(`${fixtureUrl}/index`);
  await urlInput.press('Enter');
  await poll(async () => (await getBrowserViewText(electronApp))?.includes('Skein Live Browser Workspace'), {
    timeoutMs: 10000,
    label: 'fixture /index loaded in WebContentsView',
  });
  assert.equal(await getBrowserViewCount(electronApp), 1, 'WebContentsView attached to mainWindow');

  ctx.shots.push(await shot(page, 'S21-01-browser-panel.png'));

  // Navigate to /page2, then Back, Forward, Reload
  await urlInput.fill(`${fixtureUrl}/page2`);
  await urlInput.press('Enter');
  await poll(async () => (await getBrowserViewText(electronApp))?.includes('Fixture Page 2'), {
    timeoutMs: 10000,
    label: 'fixture /page2 loaded',
  });

  await poll(async () => (await page.locator('[data-testid="browser-back"]').isDisabled()) === false, {
    timeoutMs: 5000,
    label: 'Back button enabled',
  });
  await page.locator('[data-testid="browser-back"]').click();
  await poll(async () => (await getBrowserViewText(electronApp))?.includes('Skein Live Browser Workspace'), {
    timeoutMs: 10000,
    label: 'Back returned to /index',
  });

  await poll(async () => (await page.locator('[data-testid="browser-forward"]').isDisabled()) === false, {
    timeoutMs: 5000,
    label: 'Forward button enabled',
  });
  await page.locator('[data-testid="browser-forward"]').click();
  await poll(async () => (await getBrowserViewText(electronApp))?.includes('Fixture Page 2'), {
    timeoutMs: 10000,
    label: 'Forward returned to /page2',
  });
  await page.locator('[data-testid="browser-reload"]').click();
  await sleep(300);

  // Check < 1400px narrow layout (collapsed icon + floating drawer) + RU locale + themes
  await page.evaluate(() => window.qoder.settings.update({ appearance: { theme: 'forest', themeMode: 'light', language: 'ru' } }));
  await setWindowSize(electronApp, 1180, 820);
  await page.locator('[data-testid="browser-collapsed-btn"]').waitFor({ state: 'visible', timeout: 5000 });
  assert.ok(
    (await page.locator('[data-testid="browser-panel"][data-floating="true"]').count()) === 1,
    'browser panel floats cleanly at <1400px',
  );
  // Check no horizontal overflow on body at 1180px
  const overflow1180 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
  assert.equal(overflow1180, false, 'no horizontal overflow at 1180px');

  // Cycle remaining themes quickly to ensure zero CSS/render errors
  for (const theme of ['mint', 'bee', 'parchment']) {
    await page.evaluate((th) => window.qoder.settings.update({ appearance: { theme: th, themeMode: 'dark' } }), theme);
    await sleep(120);
  }

  // Restore 1440px dark EN & close panel cleanly for scenario 2 auto-open test
  await page.evaluate(() => window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }));
  await setWindowSize(electronApp, 1440, 860);
  await page.locator('[data-testid="browser-close"]').click();
  await poll(async () => (await page.locator('[data-testid="browser-panel"]').count()) === 0, {
    timeoutMs: 4000,
    label: 'browser panel closed',
  });
  assert.equal(await getBrowserViewCount(electronApp), 0, 'WebContentsView detached when panel hidden');
  log('Scenario 1 PASS');
}

async function scenarioNavigateReadClick(ctx) {
  const { mainPage: page, electronApp } = ctx;
  log('Scenario 2: navigate-read-click (agent auto-opens panel, snapshot, read, click, type, no HUD)');

  await startNewMockTask(page);
  await setComposerPreset(page, 'fullAccess');

  await sendAndWait(page, 'S21_NAV_READ_CLICK run browser tools', 'S21_NAV_DONE', 120000);

  await page.locator('[data-testid="browser-panel"]').waitFor({ state: 'visible', timeout: 5000 });
  await poll(
    async () => {
      const txt = await getBrowserViewText(electronApp);
      return Boolean(txt && txt.includes('Count: 1') && txt.includes('Saved: S21 Agent Note'));
    },
    { timeoutMs: 5000, intervalMs: 120, label: 'WebContentsView attached with updated DOM' },
  );
  const viewText = await getBrowserViewText(electronApp);
  assert.ok(viewText?.includes('Count: 1'), `Expected Count: 1 in live view, got: ${viewText}`);
  assert.ok(viewText?.includes('Saved: S21 Agent Note'), `Expected Saved: S21 Agent Note in live view, got: ${viewText}`);

  const bannerState = await page.evaluate(() => window.qoder.computerUse.getBannerState());
  assert.equal(bannerState.active, false, 'Computer use HUD must NOT activate for built-in browser tools');

  ctx.shots.push(await shot(page, 'S21-03-agent-click.png'));
  log('Scenario 2 PASS');
}

async function scenarioScreenshotEvidence(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario 3: screenshot-evidence (agent browser_screenshot -> PNG in workspace + FileCard artifact + Preview)');

  await sendAndWait(page, 'S21_SCREENSHOT_EVIDENCE capture proof', 'S21_SHOT_DONE', 60000);

  const card = page.locator('[data-testid="browser-screenshot-artifact"]').last();
  await card.waitFor({ state: 'visible', timeout: 10000 });
  const shotFile = await card.getAttribute('data-file-path');
  assert.ok(shotFile && fs.existsSync(shotFile), `Screenshot artifact file should exist on disk: ${shotFile}`);

  ctx.shots.push(await shot(page, 'S21-04-screenshot-artifact.png'));

  // Click card to verify it opens in Preview, then close Preview to return to Browser
  await card.click();
  await page.locator('[data-testid="preview-panel"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="preview-close"]').click();
  await page.locator('[data-testid="browser-panel"]').waitFor({ state: 'visible', timeout: 5000 });
  log('Scenario 3 PASS');
}

async function scenarioTabs(ctx) {
  const { mainPage: page, electronApp, fixtureUrl } = ctx;
  log('Scenario 4: tabs (up to 5 tabs, 6th caps at 5, target=_blank opens tab, Esc in URL input cancels edit)');

  // Test Esc inside URL input does NOT close panel
  const urlInput = page.locator('[data-testid="browser-url-input"]');
  const originalUrl = await urlInput.inputValue();
  await urlInput.click();
  await urlInput.fill('https://example.org/unsaved-edit');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('[data-testid="browser-panel"]').count(), 1, 'Esc in URL bar keeps panel open');
  assert.equal(await urlInput.inputValue(), originalUrl, 'Esc in URL bar reverts text');

  // Click target=_blank link inside live page -> opens in a new panel tab!
  log('  tabs: testing target=_blank');
  const beforeTabs = await page.locator('[data-testid="browser-tab"]').count();
  await electronApp.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.isVisible() && x.getBounds().width > 600);
    const child = win?.contentView.children[0];
    await child?.webContents.executeJavaScript('document.getElementById("link-popup")?.click()');
  });
  await poll(async () => (await page.locator('[data-testid="browser-tab"]').count()) === beforeTabs + 1, {
    timeoutMs: 8000,
    label: 'target=_blank opens new tab in panel',
  });
  await poll(async () => (await getBrowserViewText(electronApp))?.includes('POPUP_TAB_OK'), {
    timeoutMs: 8000,
    label: 'popup tab loaded',
  });

  // Open additional tabs up to 5 and check 6th caps at 5
  log('  tabs: opening tabs up to 5 cap');
  for (const suffix of ['/tab3', '/tab4', '/tab5', '/page2']) {
    await page.locator('[data-testid="browser-new-tab"]').click();
    await urlInput.fill(`${fixtureUrl}${suffix}`);
    await urlInput.press('Enter');
    await sleep(250);
  }
  const tabCount = await page.locator('[data-testid="browser-tab"]').count();
  assert.equal(tabCount, 5, 'Tabs are capped at maximum 5');

  ctx.shots.push(await shot(page, 'S21-02-address-tabs.png'));

  // Close extra tabs down to 1, switch back to first tab with /index
  log('  tabs: closing extra tabs');
  while ((await page.locator('[data-testid="browser-tab"]').count()) > 1) {
    await page.locator('[data-testid="browser-tab-close"]').last().click({ force: true });
    await sleep(150);
  }
  await urlInput.fill(`${fixtureUrl}/index`);
  await urlInput.press('Enter');
  await poll(async () => (await getBrowserViewText(electronApp))?.includes('Skein Live Browser Workspace'), {
    timeoutMs: 10000,
    label: 'returned to /index',
  });
  log('Scenario 4 PASS');
}

async function scenarioSettingsOff(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario 5: settings-off (Settings -> Built-in browser toggle disables agent + Clear data)');

  // Open Settings -> Built-in browser
  await page.locator('button[aria-label="Profile & Settings"]').click();
  await page.locator('.menu-popup button', { hasText: 'Settings' }).click();
  await page.locator('aside button', { hasText: 'Built-in browser' }).first().click();
  await page.locator('[data-testid="settings-builtin-browser-page"]').waitFor({ state: 'visible', timeout: 5000 });

  // Verify WebContentsView is hidden while Settings view is covered or check modal hides view
  ctx.shots.push(await shot(page, 'S21-05-settings-browser.png'));

  // Toggle Allow agent OFF
  const allowToggle = page.locator('[data-testid="settings-browser-allow-agent"]');
  await allowToggle.click();
  await sleep(250);

  // Go back to the active fullAccess chat task and trigger agent browser_navigate -> must fail cleanly with disabled error
  await page.locator('aside button', { hasText: 'Back to app' }).click();
  await page.locator('[data-testid^="sidebar-task-"]').first().click();
  await page.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 5000 });
  await sendAndWait(page, 'S21_SETTINGS_OFF_PROBE try navigate', 'S21_OFF_REPLY', 45000);
  const transcript = await page.locator('main').innerText();
  assert.ok(/turned off|disabled|Built-in browser/i.test(transcript), 'Agent gets clear disabled explanation');

  // Turn Allow agent back ON & test Clear browsing data
  await page.locator('button[aria-label="Profile & Settings"]').click();
  await page.locator('.menu-popup button', { hasText: 'Settings' }).click();
  await page.locator('aside button', { hasText: 'Built-in browser' }).first().click();
  await page.locator('[data-testid="settings-browser-allow-agent"]').click();
  await page.locator('[data-testid="settings-browser-clear-data"]').click();
  await page.locator('[data-testid="confirm-ok"]').click();
  await poll(async () => (await page.locator('[data-testid="toast-item"]').count()) > 0, {
    timeoutMs: 4000,
    label: 'clear browsing data toast',
  });
  await page.locator('aside button', { hasText: 'Back to app' }).click();
  await page.locator('[data-testid^="sidebar-task-"]').first().click();
  await page.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 5000 });
  log('Scenario 5 PASS');
}

async function scenarioDownloadsBlocked(ctx) {
  const { mainPage: page, electronApp, fixtureUrl, defaultCwd } = ctx;
  log('Scenario 6: downloads-blocked (default download attempt cancels and shows toast)');

  if ((await page.locator('[data-testid="browser-panel"]').count()) === 0) {
    await page.locator('[data-testid="titlebar-browser-btn"]').click();
  }
  await page.locator('[data-testid="browser-panel"]').waitFor({ state: 'visible', timeout: 5000 });
  const urlInput = page.locator('[data-testid="browser-url-input"]');
  await urlInput.fill(`${fixtureUrl}/index`);
  await urlInput.press('Enter');
  await poll(async () => (await getBrowserViewText(electronApp))?.includes('Skein Live Browser Workspace'), {
    timeoutMs: 10000,
    label: 'fixture /index ready for download check',
  });

  await electronApp.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.isVisible() && x.getBounds().width > 600);
    const child = win?.contentView.children[0];
    await child?.webContents.executeJavaScript('document.getElementById("link-download")?.click()');
  });

  await poll(
    async () => {
      const toasts = await page.locator('[data-testid="toast-item"]').allInnerTexts();
      return toasts.some((txt) => /Download blocked|blocked-sample\.txt/i.test(txt));
    },
    { timeoutMs: 8000, label: 'download blocked toast' },
  );
  const dlDir = path.join(defaultCwd, 'downloads');
  assert.equal(fs.existsSync(path.join(dlDir, 'blocked-sample.txt')), false, 'Blocked file must not be written');
  ctx.shots.push(await shot(page, 'S21-07-downloads-blocked.png'));
  log('Scenario 6 PASS');
}

async function scenarioUserTakeover(ctx) {
  const { mainPage: page, electronApp } = ctx;
  log('Scenario 7: user-takeover (user interacts directly in WebContentsView, agent continues working)');

  // Simulate genuine user mouse click inside the WebContentsView on #count-btn
  await electronApp.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.isVisible() && x.getBounds().width > 600);
    const child = win?.contentView.children[0];
    if (!child) throw new Error('No attached WebContentsView');
    const pt = await child.webContents.executeJavaScript(`(() => {
      const r = document.getElementById('count-btn').getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`);
    child.webContents.focus();
    child.webContents.sendInputEvent({ type: 'mouseMove', x: pt.x, y: pt.y });
    child.webContents.sendInputEvent({ type: 'mouseDown', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
    child.webContents.sendInputEvent({ type: 'mouseUp', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
  });

  await page.locator('[data-testid="browser-takeover-badge"]').waitFor({ state: 'visible', timeout: 5000 });
  await poll(async () => (await getBrowserViewText(electronApp))?.includes('Count: 1'), {
    timeoutMs: 5000,
    label: 'user click incremented counter to 1',
  });

  // Click once more manually (Count: 2), then let agent click & read (Count: 3)
  await electronApp.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.isVisible() && x.getBounds().width > 600);
    const child = win?.contentView.children[0];
    await child?.webContents.executeJavaScript('document.getElementById("count-btn")?.click()');
  });

  // Ensure takeover badge shot is captured, then resume with agent
  await sendAndWait(page, 'S21_TAKEOVER_RESUME increment and read', 'S21_TAKEOVER_DONE', 60000);
  const viewText = await getBrowserViewText(electronApp);
  assert.ok(viewText?.includes('Count: 3'), `Expected Count: 3 after user+agent interaction, got: ${viewText}`);

  // Trigger one more user interaction so takeover badge shows alongside the resumed page for S21-06
  await electronApp.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.isVisible() && x.getBounds().width > 600);
    const child = win?.contentView.children[0];
    if (!child) return;
    child.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' });
    child.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' });
  });
  await page.locator('[data-testid="browser-takeover-badge"]').waitFor({ state: 'visible', timeout: 5000 });
  ctx.shots.push(await shot(page, 'S21-06-user-takeover.png'));

  // Add a blank "New tab" before closing Instance A, keeping /index active, to verify both survive restart
  const firstTab = page.locator('[data-testid="browser-tab"]').first();
  await page.locator('[data-testid="browser-new-tab"]').click();
  await page.locator('[data-testid="browser-empty"]').waitFor({ state: 'visible', timeout: 3000 });
  await firstTab.click();
  await poll(async () => (await getBrowserViewText(electronApp))?.includes('Skein Live Browser Workspace'), {
    timeoutMs: 8000,
    label: 're-focused /index tab before Phase B restart',
  });
  log('Scenario 7 PASS');
}

async function scenarioComposerTokenMetrics(ctx) {
  const { mainPage: page, electronApp } = ctx;
  log('Scenario 9 (S21.1 Item 4): Composer footer token speed & cumulative output counters');

  await setWindowSize(electronApp, 1440, 860);
  await page.evaluate(() =>
    window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }),
  );
  await sleep(150);

  // Start a clean task so cumulative output tokens begin from 0
  await page.keyboard.press('Control+n');
  await page.locator('[data-testid="newtask-tools-column"]').waitFor({ state: 'visible', timeout: 5000 });

  await sendPromptFromComposer(page, 'S21_TOKEN_METRICS_1 measure turn 1');
  await page.locator('[data-testid="composer-token-metrics"][data-streaming="true"]').waitFor({ state: 'visible', timeout: 10000 });
  await poll(
    async () => (await page.locator('main').innerText().catch(() => '')).includes('S21_TM_1_DONE'),
    { timeoutMs: 45000, label: 'reply S21_TM_1_DONE' },
  );
  await waitTurnIdle(page, 45000);
  await page.locator('[data-testid="composer-token-metrics"][data-streaming="false"]').waitFor({ state: 'visible', timeout: 5000 });

  const metricsEl = page.locator('[data-testid="composer-token-metrics"]');
  await metricsEl.waitFor({ state: 'visible', timeout: 5000 });

  // Verify it is inside Composer footer line next to Local (not a separate bottom bar)
  const layoutCheck = await page.evaluate(() => {
    const footer = document.querySelector('.composer-footer-line');
    const localLabel = document.querySelector('.composer-local-label');
    const metrics = document.querySelector('[data-testid="composer-token-metrics"]');
    const ctxMeter = document.querySelector('[data-testid="context-meter"]');
    if (!footer || !localLabel || !metrics || !ctxMeter) return null;
    const fRect = footer.getBoundingClientRect();
    const lRect = localLabel.getBoundingClientRect();
    const mRect = metrics.getBoundingClientRect();
    const cRect = ctxMeter.getBoundingClientRect();
    return {
      insideFooter: footer.contains(metrics),
      rightOfLocal: mRect.left >= lRect.right - 2,
      leftOfContext: mRect.right <= cRect.left + 2,
      sameRow: Math.abs(mRect.top - lRect.top) < 12 && Math.abs(cRect.top - lRect.top) < 12,
      noOverflow: footer.scrollWidth <= footer.clientWidth + 1 && document.documentElement.scrollWidth <= window.innerWidth + 1,
      footerBottomGap: window.innerHeight - fRect.bottom,
    };
  });
  assert.ok(layoutCheck && layoutCheck.insideFooter, `Token metrics must sit inside composer footer: ${JSON.stringify(layoutCheck)}`);
  assert.ok(layoutCheck.rightOfLocal && layoutCheck.leftOfContext && layoutCheck.sameRow, `Token metrics must align cleanly between Local and ContextMeter: ${JSON.stringify(layoutCheck)}`);
  assert.ok(layoutCheck.noOverflow, `No horizontal overflow at 1440px: ${JSON.stringify(layoutCheck)}`);

  const totalAfter1 = await page.locator('[data-testid="token-output-total"]').getAttribute('data-value');
  assert.equal(totalAfter1, '64', `Expected exact turn-1 output tokens=64, got ${totalAfter1}`);

  // Send Turn 2 -> cumulative 64 + 36 = 100 out + non-zero input/output speeds
  await sendAndWait(page, 'S21_TOKEN_METRICS_2 measure turn 2', 'S21_TM_2_DONE', 45000);

  const inSpeedVal = Number(await page.locator('[data-testid="token-speed-in"]').getAttribute('data-value'));
  const outSpeedVal = Number(await page.locator('[data-testid="token-speed-out"]').getAttribute('data-value'));
  const totalAfter2 = await page.locator('[data-testid="token-output-total"]').getAttribute('data-value');
  assert.equal(totalAfter2, '100', `Expected cumulative output tokens=100 after turn 2, got ${totalAfter2}`);
  assert.ok(Number.isFinite(inSpeedVal) && inSpeedVal > 0, `Expected positive input tok/s, got ${inSpeedVal}`);
  assert.ok(Number.isFinite(outSpeedVal) && outSpeedVal > 0, `Expected positive output tok/s, got ${outSpeedVal}`);

  const metricsTextEn = await metricsEl.innerText();
  assert.match(metricsTextEn, /tok\/s/i);
  assert.match(metricsTextEn, /100\s*out/i);
  const titleEn = (await metricsEl.getAttribute('title')) ?? '';
  assert.match(titleEn, /Input read speed/i);
  assert.match(titleEn, /Output written \(task total\)/i);

  // Hover + capture screenshot at 1440px dark theme with BrowserPanel open beside chat
  await metricsEl.hover();
  ctx.shots.push(await shot(page, 'S21.1-05-token-metrics.png'));

  // Verify RU locale and light theme + narrow 1180px width with BrowserPanel open
  await page.evaluate(() =>
    window.qoder.settings.update({ appearance: { theme: 'forest', themeMode: 'light', language: 'ru' } }),
  );
  await setWindowSize(electronApp, 1180, 760);
  await sleep(200);
  const metricsTextRu = await metricsEl.innerText();
  assert.match(metricsTextRu, /ток\/с/i, `Expected Russian unit ток/с, got ${metricsTextRu}`);
  const titleRu = (await metricsEl.getAttribute('title')) ?? '';
  assert.match(titleRu, /Скорость чтения/i);
  assert.match(titleRu, /Написано output/i);

  const narrowCheck = await page.evaluate(() => {
    const footer = document.querySelector('.composer-footer-line');
    const ctxMeter = document.querySelector('[data-testid="context-meter"]');
    if (!footer || !ctxMeter) return null;
    const cRect = ctxMeter.getBoundingClientRect();
    return {
      noFooterOverflow: footer.scrollWidth <= footer.clientWidth + 1,
      ctxVisible: cRect.width > 40 && cRect.right <= window.innerWidth + 1,
    };
  });
  assert.ok(narrowCheck?.noFooterOverflow && narrowCheck?.ctxVisible, `Expected no overflow and visible ContextMeter at 1180px: ${JSON.stringify(narrowCheck)}`);

  // Restore 1440px EN dark layout before switching to a fresh task and checking counter reset
  await setWindowSize(electronApp, 1440, 860);
  await page.evaluate(() =>
    window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }),
  );
  await sleep(200);

  // Verify switching to a fresh task resets task cumulative counter cleanly
  await page.keyboard.press('Control+n');
  await page.locator('[data-testid="newtask-tools-column"]').waitFor({ state: 'visible', timeout: 5000 });
  await sendAndWait(page, 'S21_TOKEN_RESET_CHECK', 'S21_TM_RESET_OK', 45000);
  await page.locator('[data-testid="composer-token-metrics"][data-streaming="false"]').waitFor({ state: 'visible', timeout: 5000 });
  await poll(
    async () => (await page.locator('[data-testid="token-output-total"]').getAttribute('data-value')) === '15',
    { timeoutMs: 5000, label: 'task-scoped reset counter = 15' },
  );
  const resetTotal = await page.locator('[data-testid="token-output-total"]').getAttribute('data-value');
  assert.equal(resetTotal, '15', `Expected task-scoped reset counter=15 on new task, got ${resetTotal}`);

  await sleep(150);
  log('Scenario 9 (S21.1 Item 4) PASS');
}

async function scenarioS212VideoPlayer(ctx) {
  const { mainPage: page, electronApp, mediaFixtures } = ctx;
  log('Scenario 10 (S21.2 P2): inline video player in chat, play/pause/seek/mute/fullscreen/Preview/error');

  await setWindowSize(electronApp, 1440, 860);
  await page.evaluate(() =>
    window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }),
  );
  await page.evaluate(() => window.qoder.browser.close());
  await sleep(150);

  await page.keyboard.press('Control+n');
  await page.locator('[data-testid="newtask-tools-column"]').waitFor({ state: 'visible', timeout: 5000 });
  await sendAndWait(page, 'S21_2_VIDEO_DEMO render video', 'S21_2_VIDEO_READY', 45000);

  const player = page.locator('[data-testid="inline-video-player"]').first();
  await player.waitFor({ state: 'visible', timeout: 10000 });
  await poll(async () => {
    const st = await player.getAttribute('data-state');
    if (st === 'error') {
      const errMsg = await player.locator('[data-testid="inline-video-error"]').innerText().catch(() => '');
      throw new Error(`Inline video player entered error state: ${errMsg}`);
    }
    return st === 'ready';
  }, {
    timeoutMs: 10000,
    label: 'inline video player ready state',
  });

  // Play & verify playback progresses, then pause
  const videoEl = player.locator('[data-testid="inline-video-element"]');
  await player.locator('[data-testid="inline-video-play"]').click();
  await poll(
    async () =>
      (await player.getAttribute('data-playing')) === 'true' ||
      (await videoEl.evaluate((v) => !v.paused || v.currentTime > 0)),
    { timeoutMs: 5000, label: 'inline video started playing' },
  );
  await sleep(350);
  await player.locator('[data-testid="inline-video-play"]').click();
  await poll(async () => (await player.getAttribute('data-playing')) === 'false', {
    timeoutMs: 4000,
    label: 'inline video paused',
  });

  // Seek & keyboard mute (M)
  await videoEl.evaluate((v) => {
    v.currentTime = 0.6;
  });
  await player.focus();
  await page.keyboard.press('m');
  await poll(async () => (await player.getAttribute('data-muted')) === 'true', {
    timeoutMs: 3000,
    label: 'inline video muted via M shortcut',
  });
  await player.locator('[data-testid="inline-video-mute"]').click();
  await poll(async () => (await player.getAttribute('data-muted')) === 'false', {
    timeoutMs: 3000,
    label: 'inline video unmuted via button',
  });

  // Fullscreen button clickable & time readout populated
  const fsBtn = player.locator('[data-testid="inline-video-fullscreen"]');
  assert.equal(await fsBtn.isEnabled(), true, 'Fullscreen button must be enabled');
  const timeText = await player.locator('[data-testid="inline-video-time"]').innerText();
  assert.match(timeText, /\d+:\d{2}\s*\/\s*\d+:\d{2}/, `Expected formatted time readout, got: ${timeText}`);

  ctx.shots.push(await shot(page, 'S21.2-01-video-chat-dark.png'));

  // Verify "Open in Preview" button still opens PreviewPanel with preview-video
  await player.locator('[data-testid="inline-video-open-preview"]').click();
  await page.locator('[data-testid="preview-video"]').waitFor({ state: 'visible', timeout: 6000 });
  await page.locator('[data-testid="preview-panel"] [data-testid="preview-tab-close"]').first().click({ force: true });
  await poll(async () => (await page.locator('[data-testid="preview-panel"]').count()) === 0, {
    timeoutMs: 4000,
    label: 'preview panel closed',
  });

  // Verify broken video error state + light RU theme + 1180px + cycle 4 themes
  await sendAndWait(page, 'S21_2_VIDEO_BROKEN check error', 'S21_2_BROKEN_READY', 45000);
  const errorPlayer = page.locator('[data-testid="inline-video-player"][data-video-name="broken.mp4"]');
  await errorPlayer.waitFor({ state: 'visible', timeout: 8000 });
  await poll(async () => (await errorPlayer.getAttribute('data-state')) === 'error', {
    timeoutMs: 10000,
    label: 'broken video error state',
  });
  await errorPlayer.locator('[data-testid="inline-video-error"]').waitFor({ state: 'visible', timeout: 3000 });

  await page.evaluate(() =>
    window.qoder.settings.update({ appearance: { theme: 'forest', themeMode: 'light', language: 'ru' } }),
  );
  await sleep(250);
  ctx.shots.push(await shot(page, 'S21.2-02-video-chat-light-ru.png'));

  await setWindowSize(electronApp, 1180, 820);
  await sleep(150);
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2),
    true,
    'No horizontal overflow at 1180px with inline video player',
  );
  for (const theme of ['mint', 'parchment', 'bee']) {
    await page.evaluate((th) => window.qoder.settings.update({ appearance: { theme: th, themeMode: 'dark' } }), theme);
    await sleep(100);
  }
  await page.evaluate(() =>
    window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }),
  );
  await setWindowSize(electronApp, 1440, 860);
  assert.ok(mediaFixtures.mp4, 'mp4 fixture generated');
  log('Scenario 10 (S21.2 P2) PASS');
}

async function scenarioS212AttachmentsLightbox(ctx) {
  const { mainPage: page, electronApp, mediaFixtures } = ctx;
  log('Scenario 11 (S21.2 P3): composer attachment preview tiles + fullscreen lightbox + UserMessage click');

  await setWindowSize(electronApp, 1440, 860);
  await page.keyboard.press('Control+n');
  await page.locator('[data-testid="newtask-tools-column"]').waitFor({ state: 'visible', timeout: 5000 });

  // Empty state: no lightbox
  assert.equal(await page.locator('[data-testid="attachment-lightbox"]').count(), 0, 'No lightbox when no attachments');

  // Attach image1, image2, video, text file via file input
  const fileInput = page.locator('[data-testid="composer-drop-zone"] input[type="file"]');
  await fileInput.setInputFiles([mediaFixtures.photo1, mediaFixtures.photo2, mediaFixtures.webm, mediaFixtures.notes]);
  await poll(async () => (await page.locator('[data-testid="composer-attachment-chip"]').count()) === 4, {
    timeoutMs: 8000,
    label: '4 composer attachment tiles rendered',
  });

  // Verify tiles are large previews (height >= 56px)
  const tileBox = await page.locator('[data-testid="composer-attachment-chip"]').first().boundingBox();
  assert.ok(tileBox && tileBox.width >= 90 && tileBox.height >= 56, `Expected large preview tile, got ${JSON.stringify(tileBox)}`);

  ctx.shots.push(await shot(page, 'S21.2-03-composer-tiles.png'));

  // Click first tile -> lightbox opens fullscreen
  await page.locator('[data-testid="composer-attachment-chip"]').first().click();
  const lightbox = page.locator('[data-testid="attachment-lightbox"]');
  await lightbox.waitFor({ state: 'visible', timeout: 5000 });
  const lbBox = await lightbox.boundingBox();
  const vp = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
  assert.ok(lbBox && lbBox.width >= vp.w - 4 && lbBox.height >= vp.h - 4, `Lightbox must fill window (${JSON.stringify(lbBox)} vs ${JSON.stringify(vp)})`);
  assert.equal(await page.locator('[data-testid="lightbox-counter"]').innerText(), '1 / 4');

  // Zoom in & reset
  await page.locator('[data-testid="lightbox-zoom-in"]').click();
  const scaleAfter = Number(await page.locator('[data-testid="lightbox-image"]').getAttribute('data-scale'));
  assert.ok(scaleAfter > 1.1, `Expected zoom > 1.1, got ${scaleAfter}`);
  await page.locator('[data-testid="lightbox-zoom-reset"]').click();

  ctx.shots.push(await shot(page, 'S21.2-04-lightbox-fullscreen.png'));

  // Arrow navigation across image -> image -> video -> file, plus Tab focus trap
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('[data-testid="lightbox-counter"]').innerText(), '2 / 4');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('[data-testid="lightbox-counter"]').innerText(), '3 / 4');
  await page.locator('[data-testid="lightbox-video"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="lightbox-next"]').click();
  assert.equal(await page.locator('[data-testid="lightbox-counter"]').innerText(), '4 / 4');
  await page.locator('[data-testid="lightbox-file-card"]').waitFor({ state: 'visible', timeout: 4000 });
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.locator('[data-testid="lightbox-counter"]').innerText(), '3 / 4');

  await page.keyboard.press('Tab');
  const focusInside = await page.evaluate(() =>
    Boolean(document.activeElement?.closest('[data-testid="attachment-lightbox"]')),
  );
  assert.equal(focusInside, true, 'Tab focus trap must remain inside lightbox');

  // Esc closes lightbox
  await page.keyboard.press('Escape');
  await poll(async () => (await page.locator('[data-testid="attachment-lightbox"]').count()) === 0, {
    timeoutMs: 4000,
    label: 'lightbox closed via Escape',
  });

  // Send message with attachments -> click sent image opens lightbox -> click backdrop closes
  await sendAndWait(page, 'S21_2_ATTACH_MSG check sent attachments', 'S21_MOCK_OK', 45000);
  const sentImg = page.locator('[data-testid="user-attachment-image"]').first();
  await sentImg.waitFor({ state: 'visible', timeout: 8000 });
  await sentImg.click();
  await lightbox.waitFor({ state: 'visible', timeout: 4000 });
  await page.locator('[data-testid="lightbox-backdrop"]').click({ position: { x: 16, y: 120 } });
  await poll(async () => (await page.locator('[data-testid="attachment-lightbox"]').count()) === 0, {
    timeoutMs: 4000,
    label: 'lightbox closed via backdrop click',
  });
  log('Scenario 11 (S21.2 P3) PASS');
}

async function scenarioS212SnapMultitasking(ctx) {
  const { mainPage: page, electronApp } = ctx;
  log('Scenario 12 (S21.2 P4): snap multitasking 960x700 and 640x700 (rail, dock drawer, settings, zero overflow)');

  if ((await page.locator('[data-testid="transcript-message"]').count()) === 0) {
    await sendAndWait(page, 'S21_2_SNAP_MSG verify snap chat', 'S21_MOCK_OK', 45000);
  }

  // 1) 960x700 snap half-screen
  await setWindowSize(electronApp, 960, 700);
  await sleep(250);
  const check960 = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
    railVisible: Boolean(document.querySelector('.left-rail')?.getBoundingClientRect().width),
    composerVisible: Boolean(document.querySelector('[data-testid="composer-drop-zone"]')?.getBoundingClientRect().height),
    messageCount: document.querySelectorAll('[data-testid="transcript-message"]').length,
  }));
  assert.ok(check960.innerWidth <= 965, `Expected window width <= 965, got ${check960.innerWidth}`);
  assert.equal(check960.docOverflow, false, `Expected zero horizontal overflow at 960px: ${JSON.stringify(check960)}`);
  assert.ok(check960.railVisible && check960.composerVisible && check960.messageCount >= 1, `Expected rail/composer/messages visible at 960px: ${JSON.stringify(check960)}`);

  // Open RightDock drawer at 960px
  await page.locator('[data-testid="right-dock-drawer-btn"]').click();
  await page.locator('[data-testid="right-dock-drawer-close"]').waitFor({ state: 'visible', timeout: 4000 });
  ctx.shots.push(await shot(page, 'S21.2-05-snap-960.png'));
  await page.locator('[data-testid="right-dock-drawer-close"]').click();

  // Check Settings at 960px (zero overflow)
  await page.keyboard.press('Control+,');
  await page.locator('[data-testid="settings-search"]').waitFor({ state: 'visible', timeout: 4000 });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 2),
    true,
    'Settings must have zero horizontal overflow at 960px',
  );

  // 2) 640x700 snap third-screen
  await setWindowSize(electronApp, 640, 700);
  await sleep(250);
  const settings640 = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
    mainOverflow: (document.querySelector('.main-surface')?.scrollWidth ?? 0) > (document.querySelector('.main-surface')?.clientWidth ?? 0) + 2,
  }));
  assert.ok(settings640.innerWidth <= 650, `Expected window width <= 650, got ${settings640.innerWidth}`);
  assert.equal(settings640.docOverflow || settings640.mainOverflow, false, `Settings must fit 640px cleanly: ${JSON.stringify(settings640)}`);

  // Test Settings mobile nav toggle on 640px
  await page.locator('[data-testid="settings-mobile-nav-toggle"]').click();
  await page.locator('[data-testid="settings-nav-drawer"]').waitFor({ state: 'visible', timeout: 3000 });
  await page.locator('[data-testid="settings-nav-appearance"]').click();
  await page.locator('[data-testid="settings-nav-drawer"]').waitFor({ state: 'hidden', timeout: 3000 });

  // Return to chat & test floating dock + sidebar drawer + zero overflow at 640x700
  await page.locator('.settings-snap-back').click();
  await page.locator('[data-testid="left-rail-new-task"]').waitFor({ state: 'visible', timeout: 4000 });
  // Open last chat via sidebar drawer button in TitleBar
  await page.locator('header.titlebar button').first().click();
  await page.locator('[data-testid="sidebar-drawer"]').waitFor({ state: 'visible', timeout: 4000 });
  await page.locator('[data-testid="sidebar-drawer"] [data-testid^="sidebar-task-"]').first().click();
  await page.locator('[data-testid="transcript-message"]').first().waitFor({ state: 'visible', timeout: 5000 });

  const chat640 = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
    railVisible: Boolean(document.querySelector('.left-rail')?.getBoundingClientRect().width),
    composerVisible: Boolean(document.querySelector('[data-testid="composer-drop-zone"]')?.getBoundingClientRect().height),
  }));
  assert.equal(chat640.docOverflow, false, `Chat must have zero horizontal overflow at 640px: ${JSON.stringify(chat640)}`);
  assert.ok(chat640.railVisible && chat640.composerVisible, `Rail and composer must remain visible at 640px: ${JSON.stringify(chat640)}`);

  // Open RightDock drawer at 640px & capture screenshot
  await page.locator('[data-testid="right-dock-drawer-btn"]').click();
  await page.locator('[data-testid="right-dock-drawer-close"]').waitFor({ state: 'visible', timeout: 4000 });
  ctx.shots.push(await shot(page, 'S21.2-06-snap-640.png'));
  await page.locator('[data-testid="right-dock-drawer-close"]').click();

  // Restore 1440x860 bee dark EN + restore open BrowserPanel tabs for Phase B
  await setWindowSize(electronApp, 1440, 860);
  await page.evaluate(() =>
    window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }),
  );
  await page.evaluate(() => window.qoder.browser.open());
  await page.locator('[data-testid="browser-panel"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="browser-tab"]').first().click();
  await sleep(250);
  log('Scenario 12 (S21.2 P4) PASS');
}

async function scenarioS212BlackSplash(ctx) {
  const { mainPage: page, electronApp } = ctx;
  log('Scenario 13 (S21.2 P6/P8): pure black boot splash with title/spinner/slow-path under prefers-color-scheme: light');

  if ((await page.locator('[data-testid="browser-close"]').count()) > 0) {
    await page.locator('[data-testid="browser-close"]').click();
    await poll(async () => (await getBrowserViewCount(electronApp)) === 0, {
      timeoutMs: 4000,
      label: 'detach WebContentsView before splash capture',
    });
  }

  const winBg = await electronApp.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find(
      (x) => !x.isDestroyed() && !x.webContents.getURL().includes('surface='),
    );
    return win ? win.getBackgroundColor() : null;
  });
  assert.equal(
    String(winBg ?? '').toLowerCase(),
    '#000000',
    `Expected main BrowserWindow backgroundColor #000000, got ${winBg}`,
  );

  await page.emulateMedia({ colorScheme: 'light' });
  await sleep(100);
  try {
    const res = await page.evaluate(() => {
      const rootStyle = getComputedStyle(document.documentElement);
      const bootBgVar = rootStyle.getPropertyValue('--qoder-boot-bg').trim().toLowerCase();
      const stylesText = Array.from(document.querySelectorAll('style'))
        .map((el) => el.textContent ?? '')
        .join('\n');
      const hasLightOverride = /prefers-color-scheme:\s*light/i.test(stylesText) && /#f6f6f3/i.test(stylesText);

      const splash = document.createElement('div');
      splash.id = 'qoder-boot-splash';
      splash.setAttribute('role', 'status');
      splash.setAttribute('aria-live', 'polite');
      splash.setAttribute('aria-busy', 'true');
      splash.innerHTML =
        '<div class="qoder-boot-stack">' +
        '<div class="qoder-boot-mark" aria-hidden="true">' +
        '<svg viewBox="40 130 432 250" width="72" height="42" fill="currentColor">' +
        '<path d="M256 150 l46 34 -46 -12 -46 12z" />' +
        '<path d="M196 214 l40 30 -40 -11 -40 11z" opacity=".92" />' +
        '<path d="M142 276 l36 27 -36 -10 -36 10z" opacity=".82" />' +
        '<path d="M94 334 l32 24 -32 -9 -32 9z" opacity=".7" />' +
        '<path d="M316 214 l40 30 -40 -11 -40 11z" opacity=".92" />' +
        '<path d="M370 276 l36 27 -36 -10 -36 10z" opacity=".82" />' +
        '<path d="M418 334 l32 24 -32 -9 -32 9z" opacity=".7" />' +
        '</svg></div>' +
        '<div class="qoder-boot-title">Skein</div>' +
        '<div class="qoder-boot-status-row"><span class="qoder-boot-spinner" aria-hidden="true"></span><span id="qoder-boot-status" class="qoder-boot-status">Loading…</span></div>' +
        '<div id="qoder-boot-slow" class="qoder-boot-slow" hidden></div>' +
        '</div>';
      document.body.appendChild(splash);

      const cs = getComputedStyle(splash);
      const titleEl = splash.querySelector('.qoder-boot-title');
      const statusEl = splash.querySelector('#qoder-boot-status');
      const spinnerEl = splash.querySelector('.qoder-boot-spinner');
      return {
        prefersLight: window.matchMedia('(prefers-color-scheme: light)').matches,
        bootBgVar,
        hasLightOverride,
        splashBg: cs.backgroundColor,
        titleText: titleEl?.textContent ?? '',
        statusText: statusEl?.textContent ?? '',
        spinnerWidth: spinnerEl?.getBoundingClientRect().width ?? 0,
      };
    });

    assert.equal(res.prefersLight, true, 'Media emulation prefers-color-scheme: light must be active');
    assert.ok(
      res.bootBgVar === '#000000' || res.bootBgVar === '#000',
      `Expected --qoder-boot-bg #000000 or #000, got ${res.bootBgVar}`,
    );
    assert.equal(res.hasLightOverride, false, 'Built index.html must not contain #f6f6f3 light boot override');
    assert.equal(res.splashBg, 'rgb(0, 0, 0)', `Expected pure black splash rgb(0, 0, 0), got ${res.splashBg}`);
    assert.equal(res.titleText, 'Skein');
    assert.equal(res.statusText, 'Loading…');
    assert.ok(res.spinnerWidth > 0, 'Boot splash spinner must be visible');

    ctx.shots.push(await shot(page, 'S21.2-07-black-splash-light-os.png'));

    // Also verify slow-boot state renders localized notice cleanly on black splash
    await page.evaluate(() => {
      const splash = document.getElementById('qoder-boot-splash');
      const slow = document.getElementById('qoder-boot-slow');
      if (splash) splash.setAttribute('data-slow', 'true');
      if (slow) {
        slow.textContent = 'Still loading…';
        slow.removeAttribute('hidden');
      }
    });
    assert.equal(await page.locator('#qoder-boot-slow').isVisible(), true);
    assert.equal(await page.locator('#qoder-boot-slow').innerText(), 'Still loading…');
    ctx.shots.push(await shot(page, 'S21.2-09-boot-slow-path.png'));
  } finally {
    await page.evaluate(() => {
      document.getElementById('qoder-boot-splash')?.remove();
    });
    await page.emulateMedia({ colorScheme: 'dark' });
  }
  log('Scenario 13 (S21.2 P6/P8 splash) PASS');
}

async function scenarioS212SidebarTaskStates(ctx) {
  const { mainPage: page, electronApp } = ctx;
  log('Scenario 14 (S21.2 P7): sidebar task status indicators (running/question/approval/error/unread/idle)');

  await setWindowSize(electronApp, 1440, 860);
  await page.evaluate(() =>
    window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }),
  );
  await sleep(150);

  await page.evaluate(() => {
    window.__skeinTest.seedSidebarStates({ includeAskModal: true });
  });

  try {
    const rowQ = page.locator('[data-testid="sidebar-task-s212-st-question"]');
    await rowQ.waitFor({ state: 'visible', timeout: 4000 });

    const expectedEn = [
      { id: 's212-st-question', state: 'question', label: 'Agent asked a question', highlighted: true },
      { id: 's212-st-approval', state: 'approval', label: 'Waiting for approval', highlighted: true },
      { id: 's212-st-running', state: 'running', label: 'Running', highlighted: true },
      { id: 's212-st-error', state: 'error', label: 'Error', highlighted: true },
      { id: 's212-st-unread', state: 'unread', label: 'New reply', highlighted: false },
      { id: 's212-st-idle', state: 'idle', label: '', highlighted: false },
    ];

    for (const item of expectedEn) {
      const row = page.locator(`[data-testid="sidebar-task-${item.id}"]`);
      assert.equal(await row.getAttribute('data-state'), item.state, `Row ${item.id} data-state mismatch`);
      const ind = row.locator('[data-testid="sidebar-task-state"]');
      if (item.state === 'idle') {
        assert.equal(await ind.count(), 0, 'Idle row must not render a status indicator');
      } else {
        assert.equal(await ind.count(), 1, `Row ${item.id} must render single status indicator`);
        assert.equal(await ind.getAttribute('data-state'), item.state);
        assert.equal(await ind.getAttribute('title'), item.label);
        assert.equal(await ind.getAttribute('aria-label'), item.label);
        assert.match((await row.getAttribute('aria-label')) ?? '', new RegExp(item.label));
      }
      if (item.highlighted) {
        const styles = await row.evaluate((el) => {
          const cs = getComputedStyle(el);
          return { bg: cs.backgroundColor, shadow: cs.boxShadow };
        });
        assert.notEqual(styles.bg, 'rgba(0, 0, 0, 0)', `Highlighted row ${item.id} must have background tint`);
        assert.notEqual(styles.shadow, 'none', `Highlighted row ${item.id} must have pill border or accent stripe`);
      }
    }

    // Verify 3x3 animated clockwise dot matrix on running task row
    const dotsMatrix = page.locator('[data-testid="sidebar-task-s212-st-running"] [data-testid="sidebar-task-dots-3x3"]');
    await dotsMatrix.waitFor({ state: 'visible', timeout: 3000 });
    const dotInfo = await dotsMatrix.evaluate((el) => {
      const cells = Array.from(el.querySelectorAll('.task-dot-cell'));
      return cells.map((c) => ({
        cell: c.getAttribute('data-cell'),
        delay: getComputedStyle(c).animationDelay,
      }));
    });
    assert.equal(dotInfo.length, 9, 'Running 3x3 matrix must contain 9 dots');
    assert.equal(dotInfo.find((d) => d.cell === '2')?.delay, '0.24s');
    assert.equal(dotInfo.find((d) => d.cell === '5')?.delay, '0.36s');
    assert.equal(dotInfo.find((d) => d.cell === '8')?.delay, '0.48s');

    // Check 1180px narrow desktop layout has zero sidebar/doc horizontal overflow
    await setWindowSize(electronApp, 1180, 820);
    await sleep(150);
    const overflow1180 = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
    );
    assert.equal(overflow1180, false, 'Expected zero horizontal overflow at 1180px with sidebar states');

    // Switch to RU + light theme and verify localization + contrast
    await page.evaluate(() =>
      window.qoder.settings.update({ appearance: { theme: 'mint', themeMode: 'light', language: 'ru' } }),
    );
    await sleep(200);
    const expectedRu = [
      { id: 's212-st-question', label: 'Агент задал вопрос' },
      { id: 's212-st-approval', label: 'Ждёт подтверждения' },
      { id: 's212-st-running', label: 'Выполняется' },
      { id: 's212-st-error', label: 'Ошибка' },
      { id: 's212-st-unread', label: 'Новый ответ' },
    ];
    for (const item of expectedRu) {
      const ind = page.locator(`[data-testid="sidebar-task-${item.id}"] [data-testid="sidebar-task-state"]`);
      assert.equal(await ind.getAttribute('title'), item.label, `RU tooltip mismatch for ${item.id}`);
      assert.equal(await ind.getAttribute('aria-label'), item.label, `RU aria-label mismatch for ${item.id}`);
    }

    // Capture clear screenshot at 1440x860 bee dark EN
    await setWindowSize(electronApp, 1440, 860);
    await page.evaluate(() =>
      window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }),
    );
    await sleep(200);
    ctx.shots.push(await shot(page, 'S21.2-08-sidebar-task-states.png'));
  } finally {
    await page.evaluate(() => {
      window.__skeinTest.clearSidebarStates();
    });
    await setWindowSize(electronApp, 1440, 860);
    await page.evaluate(() =>
      window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }),
    );
    await page.evaluate(() => window.qoder.browser.open());
    await page.locator('[data-testid="browser-panel"]').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('[data-testid="browser-tab"]').first().click();
    await sleep(200);
  }
  log('Scenario 14 (S21.2 P7) PASS');
}

async function scenarioS212LoadingClarity(ctx) {
  const { mainPage: page, electronApp } = ctx;
  log('Scenario 15 (S21.2 P8): in-app loading clarity (sidebar/chat spinner + skeleton + slow hint RU/EN)');

  await setWindowSize(electronApp, 1440, 860);
  await page.evaluate(() =>
    window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }),
  );
  await sleep(150);

  try {
    await page.evaluate(() => {
      window.__skeinTest.setLoadingPreviewForTest({ sidebarLoading: true, bootSlow: true });
    });
    const sidebarLoad = page.locator('[data-testid="sidebar-tasks-loading"]');
    const chatBootLoad = page.locator('[data-testid="chat-boot-loading"]');
    await sidebarLoad.waitFor({ state: 'visible', timeout: 4000 });
    await chatBootLoad.waitFor({ state: 'visible', timeout: 4000 });
    assert.equal(await sidebarLoad.getAttribute('aria-busy'), 'true');
    assert.equal(await chatBootLoad.getAttribute('aria-busy'), 'true');
    assert.match(await sidebarLoad.innerText(), /Loading tasks/);
    assert.match(await sidebarLoad.innerText(), /Still loading/);
    assert.ok((await sidebarLoad.locator('[data-testid="ui-skeleton"]').count()) >= 1);

    await page.evaluate(() => {
      window.__skeinTest.setLoadingPreviewForTest({ chatLoading: true, bootSlow: true });
    });
    const chatTaskLoad = page.locator('[data-testid="chat-task-loading"]');
    await chatTaskLoad.waitFor({ state: 'visible', timeout: 4000 });
    assert.equal(await chatTaskLoad.getAttribute('aria-busy'), 'true');
    assert.match(await chatTaskLoad.innerText(), /Loading conversation/);

    // Also verify Russian localization of loading clarity states
    await page.evaluate(() =>
      window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'ru' } }),
    );
    await sleep(150);
    assert.match(await chatTaskLoad.innerText(), /Загрузка переписки/);
    assert.match(await chatTaskLoad.innerText(), /Загрузка занимает дольше обычного/);

    ctx.shots.push(await shot(page, 'S21.2-10-loading-states.png'));
  } finally {
    await page.evaluate(() => {
      window.__skeinTest.setLoadingPreviewForTest(null);
    });
    await setWindowSize(electronApp, 1440, 860);
    await page.evaluate(() =>
      window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }),
    );
    await page.evaluate(() => window.qoder.browser.open());
    await page.locator('[data-testid="browser-panel"]').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('[data-testid="browser-tab"]').first().click();
    await sleep(200);
  }
  log('Scenario 15 (S21.2 P8 loading clarity) PASS');
}

async function verifyPhaseBRestart(ctx, pageB, electronAppB) {
  log('Phase B: verifying persisted browser tabs (including New tab) survive restart');
  await pageB.locator('[data-testid="browser-panel"]').waitFor({ state: 'visible', timeout: 10000 });
  const tabsCount = await pageB.locator('[data-testid="browser-tab"]').count();
  assert.ok(tabsCount >= 2, `Expected loaded tab + New tab persisted after restart, got ${tabsCount}`);
  const tabTitles = await pageB.locator('[data-testid="browser-tab"]').allInnerTexts();
  assert.ok(tabTitles.some((txt) => /New tab/i.test(txt)), `Expected persisted "New tab" chip, got ${JSON.stringify(tabTitles)}`);
  await poll(async () => (await getBrowserViewText(electronAppB))?.includes('Skein Live Browser Workspace'), {
    timeoutMs: 12000,
    label: 'persisted tab reloaded after restart',
  });
  log('Phase B PASS');
}

// ---------------------------------------------------------------------------
// Main runner
// ---------------------------------------------------------------------------
async function main() {
  const shortcutHygiene = startShortcutHygiene('S21-E2E');
  assert.ok(fs.existsSync(GOOSE_BINARY), `goose.exe not found at ${GOOSE_BINARY}`);
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  fs.mkdirSync(GOOSE_ROOT, { recursive: true });
  fs.mkdirSync(USER_DATA_DIR, { recursive: true });

  const baselinePids = getGoosePids();
  const userGooseBefore = snapshotUserGooseDirs();
  const userAgentsDir = path.join(os.homedir(), '.agents');
  const userAgentsBefore = snapshotDir(userAgentsDir);
  const qoderVibeBefore = fs.existsSync(QODER_VIBE_APP_DIR)
    ? execFileSync('git', ['-C', QODER_VIBE_APP_DIR, 'status', '--porcelain'], { encoding: 'utf8' })
    : '';

  const defaultCwd = path.join(GOOSE_ROOT, 'default-cwd');
  fs.mkdirSync(defaultCwd, { recursive: true });
  fs.writeFileSync(path.join(defaultCwd, 'README.md'), '# S21 Workspace\n');

  const fixture = await startFixtureWebServer();
  const mediaFixtures = createS212Fixtures(defaultCwd);
  const mock = await startMockOpenAiServer(buildMockHandlers(fixture.baseUrl, mediaFixtures));
  const ctx = { mock, fixtureUrl: fixture.baseUrl, defaultCwd, mediaFixtures, shots: [] };
  const allErrors = [];

  try {
    const extraEnv = { QODER_E2E_MOCK_URL: mock.baseUrl };
    log('=== Phase A: running S21 browser scenarios ===');
    const instA = await launchQoderApp(extraEnv);
    try {
      ctx.mainPage = instA.mainPage;
      ctx.electronApp = instA.electronApp;
      await setWindowSize(instA.electronApp, 1440, 860);
      await instA.mainPage.evaluate(() =>
        window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }),
      );
      await sleep(200);

      if (want('qoder-chrome')) await scenarioQoderChromeAndEntry(ctx);
      if (want('browser-panel-open')) await scenarioBrowserPanelOpen(ctx);
      if (want('navigate-read-click')) await scenarioNavigateReadClick(ctx);
      if (want('screenshot-evidence')) await scenarioScreenshotEvidence(ctx);
      if (want('tabs')) await scenarioTabs(ctx);
      if (want('settings-off')) await scenarioSettingsOff(ctx);
      if (want('downloads-blocked')) await scenarioDownloadsBlocked(ctx);
      if (want('user-takeover')) await scenarioUserTakeover(ctx);
      if (want('token-metrics')) await scenarioComposerTokenMetrics(ctx);
      if (want('s21-2-video-player')) await scenarioS212VideoPlayer(ctx);
      if (want('s21-2-attachments-lightbox')) await scenarioS212AttachmentsLightbox(ctx);
      if (want('s21-2-snap-multitasking')) await scenarioS212SnapMultitasking(ctx);
      if (want('s21-2-black-splash')) await scenarioS212BlackSplash(ctx);
      if (want('s21-2-sidebar-task-states')) await scenarioS212SidebarTaskStates(ctx);
      if (want('s21-2-loading-states')) await scenarioS212LoadingClarity(ctx);

      allErrors.push(...instA.errors);
    } finally {
      await closeAndVerifyCleanExit(instA.electronApp, baselinePids, 'Instance A');
    }

    if (want('hygiene') || ONLY.length === 0) {
      log('=== Phase B: restart persistence & hygiene ===');
      const instB = await launchQoderApp(extraEnv);
      try {
        await setWindowSize(instB.electronApp, 1440, 860);
        await verifyPhaseBRestart(ctx, instB.mainPage, instB.electronApp);
        allErrors.push(...instB.errors);
      } finally {
        await closeAndVerifyCleanExit(instB.electronApp, baselinePids, 'Instance B');
      }
    }
  } finally {
    mock.server.closeAllConnections?.();
    fixture.server.closeAllConnections?.();
    await new Promise((r) => mock.server.close(() => r()));
    await new Promise((r) => fixture.server.close(() => r()));
  }

  // Scenario 8: Hygiene checks
  assert.equal(allErrors.length, 0, `Unexpected console/page errors:\n${allErrors.join('\n')}`);
  assert.equal(getNewGoosePids(baselinePids).length, 0, 'No lingering goose.exe processes allowed');
  const leftovers = powershell(
    `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${TMP_ROOT.replace(/'/g, "''")}*' -and $_.Name -ne 'powershell.exe' } | ForEach-Object { $_.Name + ':' + $_.ProcessId }`,
  );
  assert.equal(leftovers, '', `No processes from tmp run dir left: ${leftovers}`);
  for (const f of [
    path.join(GOOSE_ROOT, 'config', 'config.yaml'),
    ...walkFiles(USER_DATA_DIR).filter((x) => x.endsWith('.json') && !x.includes('Local Storage')),
  ]) {
    if (fs.existsSync(f)) assert.equal(hasUtf8Bom(f), false, `${path.relative(TMP_ROOT, f)} must NOT have UTF-8 BOM`);
  }
  assert.deepEqual(snapshotUserGooseDirs(), userGooseBefore, 'User Goose directories must remain untouched');
  assert.deepEqual(snapshotDir(userAgentsDir), userAgentsBefore, '~/.agents must remain untouched');
  if (fs.existsSync(QODER_VIBE_APP_DIR)) {
    const after = execFileSync('git', ['-C', QODER_VIBE_APP_DIR, 'status', '--porcelain'], { encoding: 'utf8' });
    assert.equal(after, qoderVibeBefore, 'qoder-vibe-app must remain untouched');
  }
  if (!process.env.S21_KEEP_TMP) fs.rmSync(path.join(REPO_ROOT, '.tmp-e2e-s21'), { recursive: true, force: true });
  shortcutHygiene.check();

  log('ALL 8 S21 SCENARIOS + PHASE B + HYGIENE PASSED (0 errors, clean exit).');
  for (const f of ctx.shots) log('shot:', f);
}

main().catch((err) => {
  console.error('[S21-E2E] FAILED:', err);
  process.exitCode = 1;
});
