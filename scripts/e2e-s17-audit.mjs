import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from '../ui/node_modules/@playwright/test/index.mjs';
import { startShortcutHygiene } from './lib/shortcut-hygiene.mjs';
import { clickMenuItem, startNewMockTaskSteady } from './lib/menu.mjs';

const require = createRequire(import.meta.url);
const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DESKTOP_DIR = path.join(REPO_ROOT, 'ui', 'desktop');
const SHOTS_DIR = path.join(REPO_ROOT, 'docs', 'shots');
const TMP_ROOT = path.join(REPO_ROOT, '.tmp-e2e-s17-audit', `run-${Date.now()}`);
const GOOSE_ROOT = path.join(TMP_ROOT, 'goose-root');
const USER_DATA_DIR = path.join(TMP_ROOT, 'user-data');
const GOOSE_BINARY =
  process.env.GOOSE_BINARY?.trim() || path.join(os.homedir(), '.local', 'bin', 'goose.exe');
const QODER_VIBE_APP_DIR = path.join(path.dirname(REPO_ROOT), 'qoder-vibe-app');

let electronExecutable = '';
try {
  electronExecutable = require(path.join(REPO_ROOT, 'ui', 'node_modules', 'electron'));
} catch {
  electronExecutable = path.join(
    REPO_ROOT,
    'ui',
    'node_modules',
    'electron',
    'dist',
    'electron.exe',
  );
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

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

function pickToolSpec(tools, candidates) {
  if (!Array.isArray(tools)) return null;
  const normalized = tools
    .map((t) => {
      if (!t || typeof t !== 'object') return null;
      const fn = t.type === 'function' && t.function && typeof t.function === 'object' ? t.function : t;
      const name = typeof fn.name === 'string' ? fn.name : '';
      const props =
        fn.parameters && typeof fn.parameters === 'object' && fn.parameters.properties
          ? Object.keys(fn.parameters.properties)
          : [];
      return name ? { name, props } : null;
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


function contentToText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((p) => (p && typeof p === 'object' && typeof p.text === 'string' ? p.text : JSON.stringify(p)))
      .join('\n');
  }
  return JSON.stringify(content ?? '');
}

/**
 * OpenAI-compatible mock. Each turn is routed by a marker in the latest user message.
 * `handlers` maps marker -> ({ body, userText, toolText, toolTurns, stats, reply }) => void
 */
function estimateUsage(messages) {
  const convo = (messages ?? []).filter((m) => m.role !== 'system');
  const prompt = Math.max(45, Math.round(JSON.stringify(convo).length / 4));
  return { prompt_tokens: prompt, completion_tokens: 20, total_tokens: prompt + 20 };
}

function startMockOpenAiServer(handlers) {
  const stats = {
    chatHits: 0,
    toolNamesSeen: [],
    lastUserContent: null,
    lastMessages: [],
    faults: new Map(),
    faultHits: new Map(),
    usageCalls: 0,
  };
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
    req.on('data', (chunk) => {
      raw += chunk.toString('utf8');
    });
    req.on('end', () => {
      let body = {};
      try {
        body = JSON.parse(raw || '{}');
      } catch {
        body = {};
      }
      if (body.stream === false) {
        const system = contentToText((body.messages ?? []).find((m) => m.role === 'system')?.content);
        const isRecap = system.includes('Skein task recap');
        if (isRecap) stats.recapRequests = (stats.recapRequests ?? 0) + 1;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        if (isRecap) {
          const asked = contentToText((body.messages ?? []).filter((m) => m.role === 'user').pop()?.content);
          const marker = /S16_4_[A-Z_]+/.exec(asked)?.[0] ?? 'task';
          const recapText = marker === 'S16_4_WEB' ? '- S16_4 recap: fetched the docs pages\n- Wrote notes.md with the findings' : `- S16_4 recap of ${marker}\n- Turn finished, see the transcript`;
          res.end(
            JSON.stringify({
              id: 'chatcmpl-recap',
              object: 'chat.completion',
              choices: [{ index: 0, message: { role: 'assistant', content: recapText }, finish_reason: 'stop' }],
              usage: { prompt_tokens: 30, completion_tokens: 12, total_tokens: 42 },
            }),
          );
          return;
        }
        res.end(
          JSON.stringify({
            id: 'chatcmpl-nonstream',
            object: 'chat.completion',
            choices: [{ index: 0, message: { role: 'assistant', content: 'S16-3 Task' }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 },
          }),
        );
        return;
      }
      const messages = Array.isArray(body.messages) ? body.messages : [];
      stats.lastMessages = messages;
      stats.lastStreamOptions = body.stream_options ?? null;
      const lastUserIdx = messages.map((m) => m.role).lastIndexOf('user');
      const toolTurns = lastUserIdx >= 0 ? messages.slice(lastUserIdx + 1).filter((m) => m.role === 'tool') : [];
      const userMessages = messages.filter((m) => m.role === 'user');
      const lastUser = userMessages[userMessages.length - 1];
      stats.lastUserContent = lastUser?.content ?? null;
      const userText = contentToText(lastUser?.content);
      const toolText = toolTurns.map((m) => contentToText(m.content)).join('\n');
      if (Array.isArray(body.tools)) {
        for (const t of body.tools) {
          const name = t?.function?.name ?? t?.name;
          if (typeof name === 'string' && !stats.toolNamesSeen.includes(name)) stats.toolNamesSeen.push(name);
        }
      }

      for (const [marker, fault] of stats.faults.entries()) {
        if (!userText.includes(marker) || toolTurns.length > 0) continue;
        const hits = stats.faultHits.get(marker) ?? 0;
        if (hits < fault.times) {
          stats.faultHits.set(marker, hits + 1);
          res.writeHead(fault.status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: `mock fault ${fault.status}`, type: 'rate_limit_error' } }));
          return;
        }
      }

      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' });
      const reply = {
        tools(calls, prefix = 'call') {
          res.write(
            `data: ${JSON.stringify({
              id: `cmpl-${++callCounter}`,
              object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000,
              choices: [
                {
                  index: 0,
                  delta: {
                    role: 'assistant',
                    tool_calls: calls.map((c, index) => ({
                      index,
                      id: `${prefix}_${callCounter}_${index}`,
                      type: 'function',
                      function: { name: c.name, arguments: JSON.stringify(c.args) },
                    })),
                  },
                  finish_reason: 'tool_calls',
                },
              ],
            })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({ id: `cmpl-u-${callCounter}`, object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000, choices: [], usage: estimateUsage(messages) })}\n\n`,
          );
          res.write('data: [DONE]\n\n');
          res.end();
        },
        tool(name, args, prefix = 'call') {
          callCounter += 1;
          res.write(
            `data: ${JSON.stringify({
              id: `cmpl-${callCounter}`,
              object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000,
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
            `data: ${JSON.stringify({ id: `cmpl-u-${callCounter}`, object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000, choices: [], usage: estimateUsage(messages) })}\n\n`,
          );
          res.write('data: [DONE]\n\n');
          res.end();
        },
        text(text, usage = estimateUsage(messages)) {
          stats.usageCalls += 1;
          res.write(
            `data: ${JSON.stringify({
              id: `cmpl-done-${++callCounter}`,
              object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000,
              choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: 'stop' }],
            })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({ id: `cmpl-usage-${callCounter}`, object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000, choices: [], usage })}\n\n`,
          );
          res.write('data: [DONE]\n\n');
          res.end();
        },
      };

      if (userText.includes('is being compacted')) {
        stats.compactionRequests = (stats.compactionRequests ?? 0) + 1;
        const markers = [...new Set(JSON.stringify(messages).match(/S16_4_[A-Z_]+/g) ?? [])];
        reply.text(`Summary: the user asked ${markers.join(' ')}; work is in progress.`);
        return;
      }
      if (handlers.__route) {
        const routed = handlers.__route({ body, userText, toolText, toolTurns, stats, reply, messages });
        if (routed) return;
      }
      for (const [marker, handler] of Object.entries(handlers)) {
        if (marker.startsWith('__')) continue;
        if (userText.includes(marker)) {
          handler({ body, userText, toolText, toolTurns, stats, reply, messages });
          return;
        }
      }
      reply.text('S16_3_MOCK_OK');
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
  delete env.QODER_E2E_MCP_SERVERS;
  delete env.QODER_E2E_FAULTS;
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

  const attachErrorWatchers = (page) => {
    page.on('pageerror', (err) => {
      errors.push(`pageerror(${page.url()}): ${err.message}`);
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        errors.push(`console.error(${page.url()}): ${text}`);
      }
    });
  };

  for (const w of electronApp.windows()) {
    attachErrorWatchers(w);
  }
  electronApp.on('window', (w) => {
    attachErrorWatchers(w);
  });

  const mainPage = await poll(
    async () => {
      const wins = electronApp.windows();
      for (const w of wins) {
        const u = w.url();
        if (u && !u.startsWith('devtools://') && !u.includes('surface=')) {
          return w;
        }
      }
      return null;
    },
    { timeoutMs: 30000, label: 'main Electron window' },
  );

  await mainPage.waitForLoadState('domcontentloaded');
  await mainPage.locator('[data-testid="composer-drop-zone"] textarea').waitFor({
    state: 'visible',
    timeout: 30000,
  });
  await poll(
    async () => {
      const st = await mainPage.evaluate(() => window.qoder.engine.getStatus());
      return st.running === true && st.runningEngine === 'goose';
    },
    { timeoutMs: 30000, label: 'Goose ACP running status' },
  );

  return { electronApp, mainPage, errors };
}

async function startNewMockTask(page) {
  await startNewMockTaskSteady(page, { log: (...a) => console.log('[menu]', ...a) });
}

async function sendPromptFromComposer(page, text) {
  const ta = page.locator('[data-testid="composer-drop-zone"] textarea');
  await ta.waitFor({ state: 'visible', timeout: 10000 });
  await ta.fill(text);
  const sendBtn = page.locator('[data-testid="composer-drop-zone"] button:is([aria-label="Send"], [aria-label="Send message"])');
  await sendBtn.waitFor({ state: 'visible', timeout: 5000 });
  await poll(
    async () => {
      const value = await ta.inputValue().catch(() => '');
      if (value !== text) throw new Error(`composer text changed after fill (now ${JSON.stringify(value)})`);
      return sendBtn.isEnabled();
    },
    { timeoutMs: 5000, intervalMs: 50, label: 'Send enabled with the typed text' },
  );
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
    { timeoutMs, intervalMs: 150, label: 'turn idle (no Stop/Approval/AskUser)' },
  );
}

async function closeAndVerifyCleanExit(electronApp, baselinePids, label) {
  await electronApp.close().catch(() => undefined);
  await poll(
    () => getNewGoosePids(baselinePids).length === 0,
    { timeoutMs: 20000, intervalMs: 200, label: `0 lingering goose.exe after ${label}` },
  );
}



const ONLY = (process.env.S17_AUDIT_ONLY || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const want = (id) => ONLY.length === 0 || ONLY.includes(id);

function log(...args) {
  console.log('[S17-AUDIT]', ...args);
}

async function shot(page, name) {
  await sleep(300);
  const file = await page.evaluate((n) => window.qoder.app.capturePage(n), name);
  assert.ok(fs.existsSync(file), `${name} screenshot should exist`);
  return file;
}

function powershell(command) {
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `${command}; exit 0`], {
    encoding: 'utf8',
    windowsHide: true,
  }).trim();
}

function pidAlive(pid) {
  return powershell(`Get-Process -Id ${pid} -ErrorAction SilentlyContinue | ForEach-Object { $_.Id }`) !== '';
}

function childPids(pid) {
  return powershell(`Get-CimInstance Win32_Process -Filter "ParentProcessId=${pid}" | ForEach-Object { $_.ProcessId }`)
    .split(/\s+/)
    .map(Number)
    .filter((n) => n > 0);
}

function writeToolCall(body, reply, file, content) {
  const spec = pickToolSpec(body.tools, ['write', 'developer__write']);
  const pathKey = spec?.props.includes('file_path') ? 'file_path' : 'path';
  const contentKey = spec?.props.includes('file_text') ? 'file_text' : 'content';
  reply.tool(spec?.name ?? 'write', { [pathKey]: file, [contentKey]: content });
}

function shellToolCall(body, reply, command) {
  const spec = pickToolSpec(body.tools, ['shell', 'developer__shell']);
  reply.tool(spec?.name ?? 'shell', { command });
}

async function stubShell(electronApp) {
  await electronApp.evaluate(({ shell, clipboard }) => {
    globalThis.__s17 = { opened: [], shown: [] };
    shell.openExternal = async (url) => {
      globalThis.__s17.opened.push(url);
    };
    shell.openPath = async (p) => {
      globalThis.__s17.opened.push(p);
      return '';
    };
    shell.showItemInFolder = (p) => {
      globalThis.__s17.shown.push(p);
    };
    void clipboard;
  });
}

const shellCalls = (electronApp) => electronApp.evaluate(() => globalThis.__s17);

async function widenMainWindow(electronApp) {
  await electronApp.evaluate(({ BrowserWindow, screen }) => {
    const area = screen.getPrimaryDisplay().workArea;
    const w = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.isVisible() && x.getBounds().width > 600);
    w?.setBounds({ x: area.x, y: area.y, width: Math.min(area.width, 1520), height: Math.min(area.height, 860) });
  });
  await sleep(300);
}

function seedWorkspace(dir) {
  const files = {
    'README.md': '# Fixture workspace S16_4_README_LINE\n',
    'src/app.ts': 'export const answer = 42; // S16_4_NEEDLE\n',
    'src/keep.txt': 'keep me\n',
  };
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
}

/** Send a prompt and wait until the assistant reply containing `expect` is in the transcript and the turn is idle. */
async function sendAndWait(page, text, expect, timeoutMs = 60000) {
  const before = await page.getByText(expect).count();
  await sendPromptFromComposer(page, text);
  await poll(async () => (await page.getByText(expect).count()) > before, { timeoutMs, label: `reply ${expect}` });
  await waitTurnIdle(page, timeoutMs);
}

const activeTaskId = async (page) =>
  (await page.locator('[data-testid^="sidebar-task-"][data-active="true"]').first().getAttribute('data-testid'))?.slice('sidebar-task-'.length);


// ======================= S17 block B: dead-button crawler =======================
// Every visible control on every screen is clicked once from a fresh screen state. A click "works" when it
// changes the DOM, opens/closes a window or calls a stubbed main-process side effect (dialog, shell, clipboard,
// notification). Destructive controls are listed but not clicked (covered by named E2E scenarios).
const REPORT = path.join(REPO_ROOT, 'docs', `S17-AUDIT-RAW${process.env.S17_AUDIT_ONLY ? '-partial' : ''}.json`);
// "Restore" of a window or a minimized terminal is not a checkpoint restore, and picking a <select> option
// (for example "Quit application / Minimize to tray") changes a setting, it does not quit.
function isDestructive(c, screen) {
  if (c.tag === 'select') return false;
  if (c.label === 'Restore' && (screen.scope === '.titlebar' || c.testid === 'terminal-minimize')) return false;
  return DESTRUCTIVE.test(c.label) || DESTRUCTIVE.test(c.testid);
}

const DESTRUCTIVE = /\b(delete|remove|uninstall|quit|exit|clear (all|goal|history)|reset|wipe|reject all|restore|archive all|kill|discard)\b/i;

const MOCK_ROUTES = [];
const MOCK_HANDLERS = {
  __route({ body, userText, toolTurns, reply }) {
    if (userText.includes('S17_AUDIT_SEED')) {
      if (toolTurns.length === 0) shellToolCall(body, reply, 'echo S17_AUDIT_TOOL');
      else reply.text('Audit seed reply S17_AUDIT_REPLY\n\n```js\nconsole.log(1)\n```\n\n- item one\n- [link](https://example.com)');
      return true;
    }
    return false;
  },
};

/** Controls that mutate the host (HKCU native host, real Chrome/Edge); covered by e2e-s23, never clicked by the audit. */
const AUDIT_SYSTEM_SKIP_TESTIDS = new Set([
  'connector-install-host',
  'connector-remove-host',
  'connector-open-chrome',
  'connector-open-edge',
]);

async function stubMain(electronApp) {
  await electronApp.evaluate(({ dialog, shell, clipboard, Notification, BrowserWindow }) => {
    const calls = [];
    globalThis.__auditCalls = calls;
    const rec = (name) => (...args) => {
      calls.push(name);
      return undefined;
    };
    dialog.showOpenDialog = async () => (calls.push('dialog.open'), { canceled: true, filePaths: [] });
    dialog.showSaveDialog = async () => (calls.push('dialog.save'), { canceled: true });
    dialog.showMessageBox = async () => (calls.push('dialog.message'), { response: 1, checkboxChecked: false });
    dialog.showErrorBox = rec('dialog.error');
    shell.openExternal = async () => void calls.push('shell.openExternal');
    shell.openPath = async () => (calls.push('shell.openPath'), '');
    shell.showItemInFolder = rec('shell.showItemInFolder');
    shell.trashItem = async () => void calls.push('shell.trashItem');
    const wt = clipboard.writeText.bind(clipboard);
    clipboard.writeText = (t, type) => (calls.push('clipboard'), wt(t, type));
    const show = Notification.prototype.show;
    Notification.prototype.show = function () {
      calls.push('notification');
      return show.call(this);
    };
    globalThis.__auditWindows = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && w.isVisible()).length;
  });
}

/** Every step reloads the app; the old pages pile up to gigabytes and can end the renderer on an 8 GB machine. */
async function freeReloadedPages(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.detach();
}

async function mainState(electronApp) {
  return electronApp.evaluate(() => ({ calls: globalThis.__auditCalls.length, windows: globalThis.__auditWindows(), last: globalThis.__auditCalls.slice(-3) }));
}

/** Tags the visible, enabled controls inside `scope` with data-audit-idx and returns their labels. */
async function collect(page, scope) {
  return page.evaluate((scopeSel) => {
    const roots = scopeSel ? [...document.querySelectorAll(scopeSel)] : [document.body];
    const sel = 'button, [role="button"], [role="menuitem"], [role="tab"], [role="switch"], [role="checkbox"], [role="radio"], [role="option"], a[href], input[type="checkbox"], input[type="radio"], select, summary';
    const out = [];
    const seen = new Set();
    document.querySelectorAll('[data-audit-idx]').forEach((e) => e.removeAttribute('data-audit-idx'));
    for (const root of roots) {
      for (const el of root.querySelectorAll(sel)) {
        if (seen.has(el)) continue;
        seen.add(el);
        const r = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        if (r.width < 2 || r.height < 2 || style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) continue;
        if (el.closest('[aria-hidden="true"]')) continue;
        const disabled = el.disabled || el.getAttribute('aria-disabled') === 'true';
        const labelledBy = (el.getAttribute('aria-labelledby') || '').split(/\s+/).map((id) => id && document.getElementById(id)?.innerText).filter(Boolean).join(' ');
        const label = (el.getAttribute('aria-label') || labelledBy || el.getAttribute('title') || el.innerText || el.getAttribute('data-testid') || el.getAttribute('placeholder') || el.tagName).replace(/\s+/g, ' ').trim().slice(0, 80);
        el.setAttribute('data-audit-idx', String(out.length));
        const active = !!el.closest('[role="tab"][aria-selected="true"]') || el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-current') === 'page' || el.getAttribute('data-active') === 'true' || /(^|\s)(active|is-active|selected)(\s|$)/.test(el.className || '');
        out.push({ idx: out.length, label, testid: el.getAttribute('data-testid') || '', tag: el.tagName.toLowerCase(), role: el.getAttribute('role') || '', disabled, active, why: disabled ? el.getAttribute('title') || el.getAttribute('aria-description') || '' : '' });
      }
    }
    return out;
  }, scope);
}

async function clickAndObserve(page, electronApp, idx) {
  await page.evaluate(() => {
    window.__auditMut = 0;
    window.__auditObs?.disconnect();
    window.__auditObs = new MutationObserver((list) => {
      window.__auditMut += list.length;
    });
    window.__auditObs.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  });
  const before = await mainState(electronApp);
  const url0 = page.url();
  const el = page.locator(`[data-audit-idx="${idx}"]`);
  let clickError = '';
  let fileChooser = false;
  const onChooser = () => {
    fileChooser = true;
  };
  page.on('filechooser', onChooser);
  // A confirm() is the control working: record it and answer "Cancel" so nothing is deleted.
  let confirmText = '';
  const onDialog = (d) => {
    confirmText = d.message().slice(0, 120);
    void d.dismiss();
  };
  page.on('dialog', onDialog);
  let action = 'click';
  try {
    const tag = await el.evaluate((n) => n.tagName.toLowerCase());
    if (tag === 'select') {
      // A native select only opens an OS list on click; pick another option instead.
      action = 'select';
      const next = await el.evaluate((n) => {
        const opts = [...n.options].filter((o) => !o.disabled);
        const other = opts.find((o) => o.value !== n.value);
        return other ? other.value : null;
      });
      if (next === null) action = 'select-single-option';
      else await el.selectOption(next, { timeout: 3000 });
    } else {
      await el.click({ timeout: 3000 });
    }
  } catch (err) {
    const msg = String(err.message || err);
    const why = msg.split('\n').find((l) => /intercepts pointer events|not visible|outside of the viewport|not stable/.test(l)) || '';
    clickError = `${msg.split('\n')[0].slice(0, 120)}${why ? ` | ${why.trim().slice(0, 160)}` : ''}`;
  }
  await sleep(450);
  const changed = async () => (await page.evaluate(() => window.__auditMut).catch(() => -1)) > 0 || fileChooser || !!confirmText || (await mainState(electronApp)).calls > before.calls;
  if (!clickError && !(await changed())) await sleep(1500); // async actions (fork, IPC round trips)
  page.off('filechooser', onChooser);
  page.off('dialog', onDialog);
  const mut = await page.evaluate(() => {
    window.__auditObs?.disconnect();
    return window.__auditMut;
  }).catch(() => -1);
  const after = await mainState(electronApp);
  return {
    action,
    fileChooser,
    confirmText,
    mutations: mut,
    mainCalls: after.calls - before.calls,
    mainLast: after.calls > before.calls ? after.last : [],
    windowsDelta: after.windows - before.windows,
    navigated: page.url() !== url0,
    clickError,
  };
}

const settingsPages = ['profile', 'general', 'myAttention', 'keyboardShortcuts', 'appearance', 'desktopPet', 'taskRuntime', 'models', 'memory', 'computerUse', 'network', 'usage', 'extensionManagement', 'agent', 'hooks', 'git', 'workspaceIndex', 'codeSecurity', 'archived'];

async function escapeAll(page) {
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('Escape').catch(() => undefined);
  await sleep(120);
}

/**
 * Fresh screen state for every click: reload the window (drops open menus, modals, overlays) and undo
 * persisted UI changes an earlier click may have made (language, collapsed sidebar).
 */
async function goHome(page) {
  await page.evaluate(() => window.qoder.settings.update({ appearance: { language: 'en' } })).catch(() => undefined);
  await page
    .evaluate(() => {
      localStorage.removeItem('skein.ui.statusBar.diagnosticsOpen');
      localStorage.removeItem('skein.ui.composer.tokenMetricsCollapsed');
      localStorage.removeItem('skein.ui.newTask.activityCollapsed');
      localStorage.removeItem('skein.ui.dock.collapsed');
    })
    .catch(() => undefined);
  await page.reload();
  await page.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 30000 });
  await sleep(250);
  if (!(await page.locator('aside button', { hasText: 'New Task' }).filter({ has: page.locator('.sidebar-nav-label') }).count())) {
    const toggle = page.locator('.titlebar button[aria-label="Collapse left sidebar"]').first();
    if (await toggle.count()) await toggle.click();
  }
  const back = page.locator('aside button', { hasText: 'Back to app' });
  if (await back.count()) await back.first().click();
  await page.locator('aside button', { hasText: 'New Task' }).filter({ has: page.locator('.sidebar-nav-label') }).first().click({ timeout: 10000 });
  // S29-K3: a previous click on "Open built-in browser" may leave the narrow floating drawer over Home;
  // close it so each audited control is clicked on the Home screen itself, not through an overlay.
  await page.evaluate(() => window.qoder?.browser?.close?.()).catch(() => undefined);
  await page.locator('[data-testid="new-task-drop-zone"]').waitFor({ state: 'visible', timeout: 5000 });
}

async function openSeedTask(page, ctx) {
  await goHome(page);
  const row = page.locator(`[data-testid="sidebar-task-${ctx.seedTask}"]`);
  if (!(await row.count())) {
    // An earlier screen's "Archive" hid the seed task: bring it back instead of failing every later screen.
    await page.evaluate((id) => window.qoder.sessions.archive(id, false), ctx.seedTask);
    await goHome(page);
  }
  await row.click();
  await poll(async () => (await page.getByText('S17_AUDIT_REPLY').count()) > 0, { timeoutMs: 15000, label: 'seed task open' });
}

async function openSettings(page, id) {
  await goHome(page);
  await page.locator('button[aria-label="Profile & Settings"]').click();
  await page.locator('.menu-popup button', { hasText: 'Settings' }).click();
  await page.locator(`[data-testid="settings-nav-${id}"]`).click();
  await sleep(300);
}

function screens(ctx) {
  const list = [
    { name: 'Home / New task', scope: 'main, .main-surface', setup: (p) => goHome(p) },
    { name: 'Sidebar', scope: 'aside', setup: (p) => goHome(p) },
    { name: 'TitleBar', scope: '.titlebar', setup: (p) => goHome(p) },
    { name: 'Chat (task with tool call)', scope: '.main-surface', setup: (p) => openSeedTask(p, ctx) },
    { name: 'TitleBar (in task)', scope: '.titlebar', setup: (p) => openSeedTask(p, ctx) },
    { name: 'Composer "+" menu', scope: '.menu-popup', setup: async (p) => { await openSeedTask(p, ctx); await p.locator('[data-testid="composer-drop-zone"] button:is([aria-label="Composer options"], [aria-label="Add"])').click(); } },
    { name: 'Composer permissions menu', scope: '.menu-popup', setup: async (p) => { await openSeedTask(p, ctx); await p.locator('[data-testid="composer-permission-btn"]').click(); } },
    { name: 'Composer model menu', scope: '.menu-popup', setup: async (p) => { await openSeedTask(p, ctx); await p.locator('[data-testid="composer-model-btn"]').click(); } },
    { name: 'Composer effort menu', scope: '[data-testid="composer-effort-menu"]', setup: async (p) => { await openSeedTask(p, ctx); const b = p.locator('[data-testid="composer-effort-btn"]'); if (await b.count()) await b.click(); } },
    { name: 'Context popover', scope: '.menu-popup, [data-testid="context-popover"]', setup: async (p) => { await openSeedTask(p, ctx); const b = p.locator('[data-testid="context-meter"], button[aria-label*="ontext"]').first(); if (await b.count()) await b.click(); } },
    { name: 'Task actions menu', scope: '.menu-popup, [role="menu"]', setup: async (p) => { await openSeedTask(p, ctx); await p.locator('button[aria-label="Task actions"]').click(); } },
    { name: 'Profile menu', scope: '.menu-popup', setup: async (p) => { await goHome(p); await p.locator('button[aria-label="Profile & Settings"]').click(); } },
    { name: 'Right dock', scope: '[data-testid="right-dock"]', setup: async (p) => { await openSeedTask(p, ctx); if (!(await p.locator('[data-testid="right-dock"]').count())) await p.locator('button[aria-label="Toggle right panel"], button[aria-label="Toggle dock"]').first().click(); } },
    { name: 'Palette (Ctrl+K)', scope: '[data-testid="command-palette"], [role="dialog"]', setup: async (p) => { await openSeedTask(p, ctx); await p.keyboard.press('Control+K'); await sleep(300); } },
    { name: 'Extensions', scope: 'main, .main-surface', setup: async (p) => { await goHome(p); await p.locator('[data-testid="left-rail-extensions"]').first().click(); await sleep(300); } },
    { name: 'Automations', scope: 'main, .main-surface', setup: async (p) => { await goHome(p); await p.locator('aside button', { hasText: 'Automations' }).first().click(); await sleep(300); } },
    { name: 'My attention', scope: 'main, .main-surface', setup: async (p) => { await goHome(p); await p.locator('[data-testid="left-rail-my-attention"]').first().click(); await sleep(300); } },
  ];
  for (const id of settingsPages) list.push({ name: `Settings → ${id}`, scope: 'main, .main-surface, .settings-content', setup: (p) => openSettings(p, id), settings: id });
  return list;
}

async function main() {
  const shortcutHygiene = startShortcutHygiene('S17-AUDIT');
  assert.ok(fs.existsSync(GOOSE_BINARY), `goose.exe not found at ${GOOSE_BINARY}`);
  fs.mkdirSync(GOOSE_ROOT, { recursive: true });
  fs.mkdirSync(USER_DATA_DIR, { recursive: true });
  const baselinePids = getGoosePids();
  const defaultCwd = path.join(GOOSE_ROOT, 'default-cwd');
  seedWorkspace(defaultCwd);
  const mock = await startMockOpenAiServer(MOCK_HANDLERS);
  const ctx = { mock, defaultCwd, gooseRoot: GOOSE_ROOT };
  const inst = await launchQoderApp({ QODER_E2E_MOCK_URL: mock.baseUrl });
  const results = [];
  try {
    const page = inst.mainPage;
    await widenMainWindow(inst.electronApp);
    await page.evaluate(() => window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }));
    await stubMain(inst.electronApp);
    await startNewMockTask(page);
    await sendAndWait(page, 'Audit S17_AUDIT_SEED', 'S17_AUDIT_REPLY');
    ctx.seedTask = await activeTaskId(page);
    const only = ONLY;
    for (const screen of screens(ctx)) {
      if (only.length && !only.some((o) => screen.name.toLowerCase().includes(o.toLowerCase()))) continue;
      try {
        await screen.setup(page);
      } catch (err) {
        results.push({ screen: screen.name, setupError: String(err.message || err).split('\n')[0] });
        log(`${screen.name}: setup failed: ${err.message}`);
        continue;
      }
      await freeReloadedPages(page);
      const controls = await collect(page, screen.scope);
      log(`${screen.name}: ${controls.length} controls`);
      for (const c of controls) {
        const row = { screen: screen.name, ...c };
        if (c.idx % 10 === 9) await freeReloadedPages(page);
        if (c.disabled) {
          row.outcome = 'disabled';
        } else if (AUDIT_SYSTEM_SKIP_TESTIDS.has(c.testid)) {
          row.outcome = 'system-skipped';
        } else if (isDestructive(c, screen)) {
          row.outcome = 'skipped-destructive';
        } else if (screen.scope === '.titlebar' && (c.label === 'Close' || c.label === 'Close window' || c.label === 'Close Window')) {
          row.outcome = 'deferred-close';
        } else {
          await screen.setup(page).catch(() => undefined);
          // Match by what the control is, not by position: an open terminal panel or a reordered list shifts indexes.
          const key = (x) => `${x.tag}|${x.testid}|${x.label.replace(/\(\d+\)/g, '(n)')}`;
          const nth = controls.slice(0, c.idx).filter((x) => key(x) === key(c)).length;
          const again = await collect(page, screen.scope);
          const same = again.filter((x) => key(x) === key(c))[nth];
          if (!same) {
            row.outcome = 'unstable';
          } else {
            const obs = await clickAndObserve(page, inst.electronApp, same.idx);
            Object.assign(row, obs);
            if (screen.scope === '.titlebar' && c.label === 'Minimize') {
              const minimized = await inst.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.isMinimized()));
              if (minimized) obs.windowsDelta = obs.windowsDelta || 1;
              row.minimized = minimized;
              await inst.electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.isMinimized() && w.restore()));
            }
            const effect = obs.mutations > 0 || obs.mainCalls > 0 || obs.windowsDelta !== 0 || obs.navigated || obs.fileChooser || !!obs.confirmText;
            row.outcome = obs.clickError ? 'click-error' : effect ? 'works' : obs.action === 'select-single-option' ? 'single-option' : c.active ? 'already-active' : 'NO-EFFECT';
          }
        }
        results.push(row);
      }
    }
    await goHome(page).catch(() => undefined);
    const errs = inst.errors.filter((e) => !/net::ERR_|Failed to load resource/.test(e));
    results.push({ screen: '__errors', errors: errs });
    // The title-bar Close button ends the app, so it is clicked last: the app must exit and leave no goose.exe.
    const closeRows = results.filter((r) => r.outcome === 'deferred-close');
    if (closeRows.length) {
      // The crawl picks the other option of "On window close" (Minimize to tray); Close must quit, so restore the default.
      await page.evaluate(() => window.qoder.settings.update({ general: { tray: { onWindowClose: 'quit' } } }));
      const closed = new Promise((resolve) => inst.electronApp.once('close', () => resolve(true)));
      await page.locator('.titlebar .window-controls button[aria-label="Close"], .titlebar .window-controls button[aria-label="Close window"]').click();
      const ok = await Promise.race([closed, sleep(15000).then(() => false)]);
      let gooseGone = false;
      if (ok) gooseGone = await poll(() => getNewGoosePids(baselinePids).length === 0, { timeoutMs: 10000, intervalMs: 200, label: 'goose.exe gone after Close' }).then(() => true, () => false);
      for (const r of closeRows) Object.assign(r, { outcome: ok && gooseGone ? 'works' : 'NO-EFFECT', note: `app exited: ${ok}, goose.exe gone: ${gooseGone}` });
    }
  } finally {
    await closeAndVerifyCleanExit(inst.electronApp, baselinePids, 'audit');
    mock.server.closeAllConnections?.();
    await new Promise((resolve) => mock.server.close(() => resolve()));
  }
  fs.writeFileSync(REPORT, `${JSON.stringify(results, null, 1)}\n`, 'utf8');
  const by = (o) => results.filter((r) => r.outcome === o).length;
  log(`controls: ${results.filter((r) => r.outcome).length}; works ${by('works')}, NO-EFFECT ${by('NO-EFFECT')}, already-active ${by('already-active')}, single-option ${by('single-option')}, click-error ${by('click-error')}, unstable ${by('unstable')}, disabled ${by('disabled')}, destructive-skipped ${by('skipped-destructive')}, system-skipped ${by('system-skipped')}`);
  for (const r of results.filter((x) => ['NO-EFFECT', 'click-error', 'unstable'].includes(x.outcome))) log(`  ${r.outcome}: [${r.screen}] ${r.label} ${r.testid ? `(${r.testid})` : ''} ${r.clickError ?? ''}`);
  if (!process.env.S17_KEEP_TMP) fs.rmSync(path.join(REPO_ROOT, '.tmp-e2e-s17-audit'), { recursive: true, force: true });
  log(`report: ${REPORT}`);
  shortcutHygiene.check();
}

main().catch((err) => {
  console.error('[S17-AUDIT] FAILED:', err);
  process.exitCode = 1;
});
