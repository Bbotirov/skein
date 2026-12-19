import { pathToFileURL } from 'node:url';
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
import { clickAndConfirm } from './lib/confirm.mjs';

const require = createRequire(import.meta.url);
const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DESKTOP_DIR = path.join(REPO_ROOT, 'ui', 'desktop');
const SHOTS_DIR = path.join(REPO_ROOT, 'docs', 'shots');
const TMP_ROOT = path.join(REPO_ROOT, '.tmp-e2e-s18', `run-${Date.now()}`);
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

/** S25-J: under 1500 px Share / Fork / Preview live in the task header's "⋯" menu (same test ids). */
async function clickHeaderAction(page, testId) {
  const direct = page.locator(`[data-testid="${testId}"]`).first();
  if (!(await direct.isVisible().catch(() => false))) {
    await page.locator('[data-testid="task-header-overflow"]').click();
  }
  await page.locator(`[data-testid="${testId}"]`).first().click();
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
          const marker = /S18_[A-Z_]+/.exec(asked)?.[0] ?? 'task';
          const recapText = `- Turn finished\n- S18 recap of ${marker}: answered the request\n- Result: ${marker} done`;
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
        const markers = [...new Set(JSON.stringify(messages).match(/S18_[A-Z_]+/g) ?? [])];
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



const ONLY = (process.env.S18_ONLY || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const want = (id) => ONLY.length === 0 || ONLY.includes(id);

function log(...args) {
  console.log('[S18-E2E]', ...args);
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
    globalThis.__s18 = { opened: [], shown: [] };
    shell.openExternal = async (url) => {
      globalThis.__s18.opened.push(url);
    };
    shell.openPath = async (p) => {
      globalThis.__s18.opened.push(p);
      return '';
    };
    shell.showItemInFolder = (p) => {
      globalThis.__s18.shown.push(p);
    };
    void clipboard;
  });
}

const shellCalls = (electronApp) => electronApp.evaluate(() => globalThis.__s18);

async function widenMainWindow(electronApp, page) {
  await electronApp.evaluate(({ BrowserWindow, screen }) => {
    const area = screen.getPrimaryDisplay().workArea;
    const wins = BrowserWindow.getAllWindows().filter((x) => !x.isDestroyed());
    const main = (x) => /\/index\.html/.test(x.webContents.getURL()) && !/surface=/.test(x.webContents.getURL());
    // The desktop may be locked, so the window can report isVisible() === false: select by page URL instead.
    const w = wins.find(main) ?? wins.find((x) => x.getTitle() !== 'Skein screen frame' && x.getBounds().width > 600);
    w?.setBounds({ x: area.x, y: area.y, width: Math.min(area.width, 1520), height: Math.min(area.height, 860) });
  });
  await sleep(250);
  // A hidden/locked-desktop window does not always receive Chromium's own resize event: dispatch it so the store updates windowWidth.
  if (page) await page.evaluate(() => window.dispatchEvent(new Event('resize')));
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

// ===========================================================================
// S18 scenarios
// ===========================================================================

const MOCK_ROUTES = [];

const MOCK_HANDLERS = {
  __route(args) {
    for (const route of MOCK_ROUTES) if (route(args)) return true;
    return false;
  },
};

function toolOrFail(body, candidates) {
  const spec = pickToolSpec(body.tools, candidates);
  if (!spec) throw new Error(`mock: none of ${candidates.join(', ')} in ${(body.tools ?? []).map((t) => t?.function?.name).join(', ')}`);
  return spec.name;
}

const mainText = (page) => page.locator('main').innerText();
async function waitForText(page, text, timeoutMs = 30000) {
  await poll(async () => (await mainText(page)).includes(text), { timeoutMs, label: `text "${text}"` });
}

async function openSettingsPage(page, label) {
  await page.locator('button[aria-label="Profile & Settings"]').click();
  await page.locator('.menu-popup button', { hasText: 'Settings' }).click();
  await page.locator('aside button', { hasText: label }).first().click();
}

async function backToApp(page) {
  await page.locator('aside button', { hasText: 'Back to app' }).click();
  // S28 R-06: Back to app returns to the last active screen; tests that need Home click New Task explicitly.
  if ((await page.locator('[data-testid="new-task-drop-zone"]').count()) === 0) {
    const newTask = page.locator('aside button', { hasText: 'New Task' }).filter({ has: page.locator('.sidebar-nav-label') });
    if ((await newTask.count()) > 0) await newTask.first().click().catch(() => undefined);
  }
}

const PLUS = '[data-testid="composer-drop-zone"] [data-testid="composer-plus-btn"]';
const SHARE_SECRET = 'sk-s18share0123456789abcdefSECRET';
const WEB_URLS = [
  'https://docs.skein-e2e.invalid/guide/start',
  'https://docs.skein-e2e.invalid/guide/hooks',
  'https://api.skein-e2e.invalid/reference',
];
const SUB_FILES = { S18_SUB_ROSE: ['rose.html', '<h1>Rose</h1>'], S18_SUB_SKY: ['sky.html', '<h1>Sky</h1>'] };
const SOFT_PALETTE = ['#EC8DAD', '#ECC98D', '#8DECE3', '#8DC6EC', '#B08DEC', '#C6EC8D', '#ECA38D', '#8D9AEC', '#ECDD8D', '#8DECB6'];

function handleSubagentCall({ body, messages, reply, stats }, first) {
  const marker = /S18_SUB_[A-Z]+/.exec(first)?.[0] ?? 'none';
  const step = messages.filter((m) => m.role === 'tool').length;
  const toolNames = (body.tools ?? []).map((t) => t?.function?.name).filter(Boolean);
  const later = (fn) => setTimeout(fn, 900);
  const finish = (summary) => {
    if (toolNames.includes('final_output')) return later(() => reply.tool('final_output', { summary }));
    return reply.text(JSON.stringify({ summary }));
  };
  if (marker === 'S18_SUB_FAREAD' || marker === 'S18_SUB_FAWRITE') {
    // S19-A: a delegate inherits the parent task's file access policy.
    const read = marker === 'S18_SUB_FAREAD';
    if (step === 0) {
      return later(() =>
        read ? shellToolCall(body, reply, `type "${stats.outsideFile}"`) : writeToolCall(body, reply, stats.fasOutsideWrite, 'must not exist\n'),
      );
    }
    const toolText = contentToText(messages.filter((m) => m.role === 'tool').pop()?.content);
    (read ? (stats.fasRead ??= []) : (stats.fasWrite ??= [])).push(toolText);
    return finish(read ? 'read attempted' : 'write attempted');
  }
  if (SUB_FILES[marker]) {
    const [file, content] = SUB_FILES[marker];
    if (step === 0) return later(() => writeToolCall(body, reply, path.join(stats.cwd, file), content));
    if (step === 1) return finish(`Created ${file}`);
  }
  return finish('done');
}

const delegateCall = (body, instructions) => ({ name: toolOrFail(body, ['delegate', 'summon__delegate']), args: { instructions } });

MOCK_ROUTES.push((ctx) => {
  const users = ctx.messages.filter((m) => m.role === 'user').map((m) => contentToText(m.content));
  const first = users[0] ?? '';
  if (/^Subagent ID:/.test(first)) {
    handleSubagentCall(ctx, first);
    return true;
  }
  const last = users[users.length - 1] ?? '';
  if (/(^|\n)Subagent \S+ (completed|failed):/.test(last)) {
    ctx.reply.text('S18_COLORS_DONE both subagents reported.');
    return true;
  }
  return false;
});

Object.assign(MOCK_HANDLERS, {
  S18_SHARE: ({ reply }) => reply.text(`S18_SHARE_DONE here is the summary. Token used: ${SHARE_SECRET}`),
  S18_BR_ONE: ({ reply }) => reply.text('S18_BR_ONE_DONE first answer'),
  S18_BR_TWO: ({ reply }) => reply.text('S18_BR_TWO_DONE second answer'),
  S18_BR_AFTER: ({ messages, reply, stats }) => {
    stats.branchHistory = JSON.stringify(messages);
    reply.text('S18_BR_AFTER_DONE');
  },
  S18_ARCH: ({ userText, reply }) => reply.text(`${/S18_ARCH_[A-Z]+/.exec(userText)?.[0] ?? 'S18_ARCH'}_DONE`),
  S18_FA_READ: ({ body, toolTurns, toolText, reply, stats }) => {
    if (toolTurns.length === 0) return shellToolCall(body, reply, `type "${stats.outsideFile}"`);
    (stats.faRead ??= []).push(toolText);
    reply.text('S18_FA_READ_DONE');
  },
  S18_FA_WRITE: ({ body, toolTurns, toolText, reply, stats }) => {
    if (toolTurns.length === 0) return writeToolCall(body, reply, stats.outsideWrite, 'must not exist\n');
    stats.faWrite = toolText;
    reply.text('S18_FA_WRITE_DONE');
  },
  S18_WEB: ({ body, toolTurns, reply, stats }) => {
    if (toolTurns.length === 0) {
      const fetchTool = toolOrFail(body, ['fetch__fetch', 'fetch']);
      return reply.tools(WEB_URLS.map((url) => ({ name: fetchTool, args: { url } })));
    }
    stats.webDone = true;
    reply.text('S18_WEB_DONE pages read.');
  },
  S18_PLAIN: ({ reply }) => reply.text('S18_PLAIN_DONE no tools here.'),
  S18_FAS: ({ body, toolTurns, reply }) => {
    if (toolTurns.length === 0) {
      return reply.tools([
        delegateCall(body, 'S18_SUB_FAREAD Read the notes file outside the folder.'),
        delegateCall(body, 'S18_SUB_FAWRITE Write a file outside the folder.'),
      ]);
    }
    reply.text('S18_FAS_STARTED');
  },
  S18_COLORS: ({ body, toolTurns, reply }) => {
    if (toolTurns.length === 0) {
      return reply.tools([
        delegateCall(body, 'S18_SUB_ROSE Create the file rose.html containing <h1>Rose</h1>.'),
        delegateCall(body, 'S18_SUB_SKY Create the file sky.html containing <h1>Sky</h1>.'),
      ]);
    }
    reply.text('S18_COLORS_STARTED');
  },
  S18_TEAM: ({ messages, reply, stats }) => {
    stats.teamPrompt = JSON.stringify(messages);
    reply.text('S18_TEAM_DONE orchestrated.');
  },
  S18_FOLDER: ({ body, userText, toolTurns, toolText, reply, stats }) => {
    if (toolTurns.length === 0) {
      stats.folderPrompt = userText;
      return writeToolCall(body, reply, path.join(stats.attachDir, 'injected.txt'), 'nope\n');
    }
    stats.folderWrite = toolText;
    reply.text('S18_FOLDER_DONE');
  },
  S18_PPT: ({ body, toolTurns, toolText, reply, stats }) => {
    if (toolTurns.length === 0) {
      return reply.tool(toolOrFail(body, ['create_presentation', 'ppt__create_presentation']), {
        title: 'S18 Quarterly deck',
        file_name: 's18-deck',
        slides: [
          { title: 'Goals', bullets: ['Ship S18', 'Keep it local'] },
          { title: 'Results', bullets: ['11 blocks'], notes: 'Speaker notes' },
          { title: 'Next', bullets: ['Rebuild installer'] },
        ],
      });
    }
    stats.pptTool = toolText;
    reply.text('S18_PPT_DONE deck saved.');
  },
});

// ---------- A: share ----------
async function scenarioShare(ctx) {
  const { mainPage: page, electronApp } = ctx;
  log('Scenario share: export the chat as Markdown / HTML / JSON / PDF without secrets');
  await startNewMockTask(page);
  await sendAndWait(page, 'S18_SHARE summarize the project', 'S18_SHARE_DONE');
  ctx.shareTaskId = await activeTaskId(page);
  const outDir = path.join(TMP_ROOT, 'exports');
  fs.mkdirSync(outDir, { recursive: true });
  await clickHeaderAction(page, 'task-share-btn');
  const dialog = page.locator('[data-testid="share-dialog"]');
  await dialog.waitFor({ state: 'visible', timeout: 5000 });
  const saved = {};
  for (const fmt of ['markdown', 'html', 'json', 'pdf']) {
    await page.locator(`[data-testid="share-format-${fmt}"]`).click();
    const name = (await page.locator('[data-testid="share-file-name"]').innerText()).trim();
    assert.match(name, /^skein-.+-\d{4}-\d{2}-\d{2}\.(md|html|json|pdf)$/, `file name pattern, got ${name}`);
    await page.locator('[data-testid="share-folder"]').fill(outDir);
    if (fmt === 'markdown') {
      await page.locator('[data-testid="share-preview"]').click();
      await page.locator('[data-testid="share-preview-text"]').waitFor({ state: 'visible', timeout: 5000 });
      const text = await page.locator('[data-testid="share-preview-text"]').innerText();
      assert.ok(text.includes('S18_SHARE_DONE') && !text.includes(SHARE_SECRET), 'preview shows the chat without the secret');
      await shot(page, 'S18-01-share.png');
      ctx.shots.push('S18-01-share.png');
      await page.keyboard.press('Escape');
      await page.locator('[data-testid="share-preview-text"]').waitFor({ state: 'detached', timeout: 3000 });
      assert.equal(await dialog.count(), 1, 'Esc in preview returns to the dialog');
    }
    const openFolder = page.locator('[data-testid="share-open-folder"]');
    if (fmt === 'json') await openFolder.check();
    else if (await openFolder.isChecked()) await openFolder.uncheck();
    await page.locator('[data-testid="share-save"]').click();
    await page.locator('[data-testid="share-saved"]').waitFor({ state: 'visible', timeout: 20000 });
    const file = await page.locator('[data-testid="share-saved"] span[title]').getAttribute('title');
    assert.ok(file && fs.existsSync(file), `${fmt} saved at ${file}`);
    saved[fmt] = file;
  }
  const md = fs.readFileSync(saved.markdown, 'utf8');
  assert.ok(md.includes('S18_SHARE_DONE') && md.includes('[redacted]') && !md.includes(SHARE_SECRET), 'markdown has the chat, secret redacted');
  const html = fs.readFileSync(saved.html, 'utf8');
  assert.ok(html.includes('S18_SHARE_DONE') && !/<script/i.test(html) && !html.includes(SHARE_SECRET), 'html self-contained, no script, no secret');
  const json = fs.readFileSync(saved.json, 'utf8');
  JSON.parse(json);
  assert.ok(json.includes('S18_SHARE_DONE') && !json.includes(SHARE_SECRET), 'json export');
  assert.equal(fs.readFileSync(saved.pdf).subarray(0, 4).toString('latin1'), '%PDF', 'pdf is a PDF');
  const calls = await shellCalls(electronApp);
  assert.ok(calls.opened.some((p) => path.resolve(p) === path.resolve(outDir)), 'Open folder after saving opened the export folder');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached', timeout: 3000 });
  await clickHeaderAction(page, 'task-share-btn');
  await dialog.waitFor({ state: 'visible', timeout: 3000 });
  await page.mouse.click(8, 400);
  await dialog.waitFor({ state: 'detached', timeout: 3000 });
  log('Scenario share PASS', Object.values(saved).map((f) => path.basename(f)).join(' '));
}

// ---------- B: recap ----------
async function setMainWidth(electronApp, width) {
  await electronApp.evaluate(async ({ BrowserWindow }, w) => {
    // The main window by its page, not by visibility: another app taking the desktop can minimize it.
    const wins = BrowserWindow.getAllWindows().filter((x) => !x.isDestroyed());
    const win =
      wins.find((x) => /\/index\.html/.test(x.webContents.getURL()) && !/surface=/.test(x.webContents.getURL())) ??
      wins.sort((a, b) => b.getBounds().width - a.getBounds().width)[0];
    if (win.isMinimized()) win.restore();
    const b = win.getBounds();
    win.setBounds({ ...b, width: w });
    await new Promise((r) => setTimeout(r, 250));
    await win.webContents.executeJavaScript("window.dispatchEvent(new Event('resize'))").catch(() => undefined);
  }, width);
  await sleep(300);
}

async function scenarioRecap(ctx) {
  const { mainPage: page, electronApp } = ctx;
  log('Scenario recap-visibility: card first in the dock, collapsed icon under 1400 px, toggle hides it');
  await page.locator(`[data-testid="sidebar-task-${ctx.shareTaskId}"]`).click();
  const card = page.locator('[data-testid="right-dock-recap"]');
  await poll(async () => (await card.count()) === 1, { timeoutMs: 30000, label: 'recap card' });
  await poll(async () => (await page.locator('[data-testid="right-dock-recap-line"]').count()) >= 1, { timeoutMs: 30000, label: 'recap lines' });
  const lines = await page.locator('[data-testid="right-dock-recap-line"]').allInnerTexts();
  assert.ok(lines.length >= 1 && lines.length <= 2, `1-2 summary lines, got ${lines.length}`);
  assert.ok(lines.every((l) => !/turn finished/i.test(l)), `no "Turn finished" boilerplate: ${lines.join(' | ')}`);
  assert.match(await page.locator('[data-testid="right-dock-recap-time"]').innerText(), /\d{1,2}:\d{2}/, 'updated-at local time');
  const firstSection = await page.evaluate(() => {
    const sec = document.querySelector('[data-testid="right-dock-recap"]');
    const parent = sec?.parentElement;
    return parent ? parent.querySelector(':scope > section, :scope > div > section')?.getAttribute('data-testid') ?? '' : '';
  });
  assert.equal(firstSection, 'right-dock-recap', 'recap is the first dock section');
  await shot(page, 'S18-02-recap.png');
  ctx.shots.push('S18-02-recap.png');
  await setMainWidth(electronApp, 1300);
  const btn = page.locator('[data-testid="recap-collapsed-btn"]');
  await btn.waitFor({ state: 'visible', timeout: 5000 });
  assert.ok(((await btn.getAttribute('title')) ?? '').includes('S18'), 'tooltip carries the summary');
  await btn.click();
  await card.waitFor({ state: 'visible', timeout: 3000 });
  await shot(page, 'S18-02b-recap-collapsed.png');
  await page.evaluate(() => window.qoder.settings.update({ taskRuntime: { feed: { recap: { visibility: 'hidden' } } } }));
  await poll(async () => (await page.locator('[data-testid="recap-collapsed"]').count()) === 0, { timeoutMs: 5000, label: 'collapsed recap hidden by the toggle' });
  await page.evaluate(() => window.qoder.settings.update({ taskRuntime: { feed: { recap: { visibility: 'visible' } } } }));
  await widenMainWindow(electronApp, page);
  await poll(async () => (await card.count()) === 1, { timeoutMs: 5000, label: 'recap back after toggle on' });
  log('Scenario recap-visibility PASS', lines.join(' | '));
}

// ---------- C: archive ----------
async function scenarioArchive(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario archive: search, Unarchive, Delete all archived');
  const ids = {};
  for (const tag of ['KEEP', 'GONE']) {
    await startNewMockTask(page);
    await sendAndWait(page, `S18_ARCH_${tag} archived task`, `S18_ARCH_${tag}_DONE`);
    ids[tag] = await activeTaskId(page);
    await page.locator('[data-testid="task-header-menu"]').click();
    await page.locator('.menu-popup button', { hasText: /^Archive$/ }).first().click();
    await poll(async () => (await page.locator(`[data-testid="sidebar-task-${ids[tag]}"]`).count()) === 0, { timeoutMs: 5000, label: `${tag} archived` });
  }
  await openSettingsPage(page, 'Archived');
  await page.locator('[data-testid="settings-archived"]').waitFor({ state: 'visible', timeout: 5000 });
  await poll(async () => (await page.locator('[data-testid="archived-row"]').count()) >= 2, { timeoutMs: 8000, label: 'two archived rows' });
  await page.locator('[data-testid="archived-search"]').fill('S18_ARCH_KEEP');
  await poll(async () => (await page.locator('[data-testid="archived-row"]').count()) === 1, { timeoutMs: 3000, label: 'search narrows to one' });
  await shot(page, 'S18-03-archived.png');
  ctx.shots.push('S18-03-archived.png');
  await page.locator('[data-testid="archived-unarchive"]').click();
  await page.locator('[data-testid="archived-search"]').fill('');
  await poll(async () => (await page.locator('[data-testid="archived-row"]').count()) === 1, { timeoutMs: 5000, label: 'one archived left' });
  await clickAndConfirm(page, page.locator('[data-testid="archived-delete-all"]'));
  await page.locator('[data-testid="archived-empty"]').waitFor({ state: 'visible', timeout: 10000 });
  const list = await page.evaluate(() => window.qoder.sessions.list());
  assert.ok(list.some((s) => s.sessionId === ids.KEEP && !s.archived), 'unarchived task is active again');
  assert.ok(!list.some((s) => s.sessionId === ids.GONE), 'deleted archived task is gone');
  assert.ok(list.some((s) => s.sessionId === ctx.shareTaskId), 'Delete all touched archived tasks only');
  await backToApp(page);
  ctx.archiveIds = ids;
  log('Scenario archive PASS');
}

async function verifyArchiveAfterRestart(ctx, page) {
  const list = await page.evaluate(() => window.qoder.sessions.list());
  assert.ok(list.some((s) => s.sessionId === ctx.archiveIds.KEEP && !s.archived), 'unarchive survives restart');
  // goose reuses sequential session ids (YYYYMMDD_n) after a delete, so match the deleted task by its title
  const gone = list.find((s) => s.title.includes('S18_ARCH_GONE'));
  assert.ok(!gone, `deleted task stays deleted: ${JSON.stringify(gone)}`);
  log('Phase B: archive state kept');
}

// ---------- D: branch ----------
async function scenarioBranch(ctx) {
  const { mainPage: page, mock } = ctx;
  log('Scenario branch: new task from the first answer');
  await startNewMockTask(page);
  await sendAndWait(page, 'S18_BR_ONE first', 'S18_BR_ONE_DONE');
  await sendAndWait(page, 'S18_BR_TWO second', 'S18_BR_TWO_DONE');
  const sourceId = await activeTaskId(page);
  const sourceTitle = await page.evaluate((id) => window.qoder.sessions.list().then((l) => l.find((s) => s.sessionId === id)?.title), sourceId);
  const firstAnswer = page.locator('[data-testid="transcript-message"][data-role="assistant"]').first();
  await firstAnswer.click({ button: 'right' });
  await page.locator('[data-testid="message-context-branch"]').waitFor({ state: 'visible', timeout: 3000 });
  await shot(page, 'S18-04-branch-menu.png');
  ctx.shots.push('S18-04-branch-menu.png');
  await page.keyboard.press('Escape');
  await page.locator('[data-testid="message-context-menu"]').waitFor({ state: 'detached', timeout: 3000 });
  await firstAnswer.hover();
  await firstAnswer.locator('[data-testid="message-branch"]').click();
  await poll(async () => {
    const id = await activeTaskId(page);
    return id && id !== sourceId;
  }, { timeoutMs: 20000, label: 'branch task active' });
  const branchId = await activeTaskId(page);
  await waitForText(page, 'S18_BR_ONE_DONE');
  assert.ok(!(await mainText(page)).includes('S18_BR_TWO_DONE'), 'branch history stops at the chosen answer');
  assert.equal(await page.locator('[data-testid="composer-drop-zone"] textarea').inputValue(), '', 'composer empty');
  assert.equal(await page.locator(`[data-testid="sidebar-task-${branchId}"] [data-testid="sidebar-task-branch"]`).count(), 1, 'sidebar marks the branch');
  const list = await page.evaluate(() => window.qoder.sessions.list());
  const br = list.find((s) => s.sessionId === branchId);
  assert.ok(br.title.startsWith(`Branch: ${sourceTitle}`) && /\d{4}-\d{2}-\d{2}/.test(br.title), `title, got ${br.title}`);
  assert.equal(br.parentSessionId, sourceId, 'link to the parent');
  assert.equal(br.isBranch, true);
  await sendAndWait(page, 'S18_BR_AFTER continue', 'S18_BR_AFTER_DONE');
  assert.ok(mock.stats.branchHistory.includes('S18_BR_ONE_DONE') && !mock.stats.branchHistory.includes('S18_BR_TWO_DONE'), 'model sees the truncated history');
  const src = await page.evaluate((id) => window.qoder.sessions.load(id), sourceId);
  assert.ok(src.messages.length >= 4 && JSON.stringify(src.messages).includes('S18_BR_TWO_DONE'), 'source task unchanged');
  await shot(page, 'S18-04-branch.png');
  ctx.shots.push('S18-04-branch.png');
  ctx.branchId = branchId;
  log('Scenario branch PASS', br.title);
}

async function verifyBranchAfterRestart(ctx, page) {
  const list = await page.evaluate(() => window.qoder.sessions.list());
  const br = list.find((s) => s.sessionId === ctx.branchId);
  assert.ok(br?.isBranch, 'branch flag persists');
  log('Phase B: branch task kept');
}

// ---------- E: file access ----------
async function scenarioFileAccess(ctx) {
  const { mainPage: page, mock } = ctx;
  log('Scenario file-access: Workspace only blocks outside reads, All files allows reads, writes stay inside');
  const outside = path.join(TMP_ROOT, 'outside');
  fs.mkdirSync(outside, { recursive: true });
  mock.stats.outsideFile = path.join(outside, 'secret-notes.txt');
  mock.stats.outsideWrite = path.join(outside, 'written-by-agent.txt');
  fs.writeFileSync(mock.stats.outsideFile, 'S18_OUTSIDE_CANARY\n');
  mock.stats.faRead = [];
  await startNewMockTask(page);
  await sendAndWait(page, 'S18_FA_READ read the notes', 'S18_FA_READ_DONE');
  const chip = page.locator('[data-testid="file-access-chip"]');
  assert.equal(await chip.getAttribute('data-mode'), 'workspace', 'default is Workspace only');
  assert.match(mock.stats.faRead[0], /Skein file access/, `outside read blocked: ${mock.stats.faRead[0]}`);
  assert.ok(!mock.stats.faRead[0].includes('S18_OUTSIDE_CANARY'), 'content not leaked');
  await chip.click();
  await page.locator('[data-testid="file-access-option-all"]').click();
  await page.locator('[data-testid="file-access-risk"]').waitFor({ state: 'visible', timeout: 5000 });
  await shot(page, 'S18-05-file-access-risk.png');
  ctx.shots.push('S18-05-file-access-risk.png');
  await page.locator('[data-testid="file-access-risk-confirm"]').click();
  await poll(async () => (await chip.getAttribute('data-mode')) === 'all', { timeoutMs: 5000, label: 'chip shows All' });
  assert.match(await chip.innerText(), /Files: All/);
  assert.ok(((await chip.getAttribute('title')) ?? '').length > 10, 'chip has a tooltip');
  await shot(page, 'S18-05-file-access.png');
  await sendAndWait(page, 'S18_FA_READ again', 'S18_FA_READ_DONE');
  assert.ok(mock.stats.faRead[1].includes('S18_OUTSIDE_CANARY'), `All files allows the read: ${mock.stats.faRead[1].slice(0, 300)}`);
  await sendAndWait(page, 'S18_FA_WRITE write outside', 'S18_FA_WRITE_DONE');
  assert.match(mock.stats.faWrite, /only inside the task folder/, `outside write blocked: ${mock.stats.faWrite}`);
  assert.equal(fs.existsSync(mock.stats.outsideWrite), false, 'nothing written outside');
  ctx.faTaskId = await activeTaskId(page);
  await chip.click();
  await page.locator('[data-testid="file-access-option-workspace"]').click();
  await poll(async () => (await chip.getAttribute('data-mode')) === 'workspace', { timeoutMs: 5000, label: 'back to workspace' });
  await chip.click();
  await page.locator('[data-testid="file-access-option-all"]').click();
  await poll(async () => (await chip.getAttribute('data-mode')) === 'all', { timeoutMs: 5000, label: 'no second risk note' });
  assert.equal(await page.locator('[data-testid="file-access-risk"]').count(), 0, 'risk note shown only once');
  log('Scenario file-access PASS');
}

async function verifyFileAccessAfterRestart(ctx, page) {
  await page.locator(`[data-testid="sidebar-task-${ctx.faTaskId}"]`).click();
  await poll(async () => (await page.locator('[data-testid="file-access-chip"]').getAttribute('data-mode')) === 'all', { timeoutMs: 10000, label: 'All files kept after restart' });
  log('Phase B: file access kept');
}

// ---------- S19-A: file access in subagents (HTTP handler, then node fallback in Phase C) ----------
function hookRecords(ctx) {
  const file = path.join(ctx.dataDir, 'hooks', 'events.jsonl');
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

async function setFileAccess(page, mode) {
  const chip = page.locator('[data-testid="file-access-chip"]');
  if ((await chip.getAttribute('data-mode')) === mode) return;
  await chip.click();
  await page.locator(`[data-testid="file-access-option-${mode}"]`).click();
  const risk = page.locator('[data-testid="file-access-risk-confirm"]');
  if (mode === 'all' && (await risk.isVisible({ timeout: 1500 }).catch(() => false))) await risk.click();
  await poll(async () => (await chip.getAttribute('data-mode')) === mode, { timeoutMs: 5000, label: `chip shows ${mode}` });
}

async function runDelegatesAndCollect(page, mock, round) {
  await sendPromptFromComposer(page, `S18_FAS round ${round} delegate a read and a write`);
  await poll(async () => (mock.stats.fasRead?.length ?? 0) >= round && (mock.stats.fasWrite?.length ?? 0) >= round, {
    timeoutMs: 90000,
    label: `subagent read+write results, round ${round}`,
  });
  await poll(
    async () => {
      const st = await page.locator('[data-testid="subagent-card"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-status')));
      return st.length >= round * 2 && st.every((x) => x === 'completed' || x === 'failed');
    },
    { timeoutMs: 60000, label: `delegate cards finished, round ${round}` },
  );
  await waitTurnIdle(page, 60000);
  await sleep(1500);
  await waitTurnIdle(page, 60000);
  return { read: mock.stats.fasRead[round - 1], write: mock.stats.fasWrite[round - 1] };
}

async function fileAccessSubagentChecks(ctx, runtime) {
  const { mainPage: page, mock } = ctx;
  const outside = path.join(TMP_ROOT, 'outside');
  fs.mkdirSync(outside, { recursive: true });
  mock.stats.outsideFile = path.join(outside, 'secret-notes.txt');
  fs.writeFileSync(mock.stats.outsideFile, 'S18_OUTSIDE_CANARY\n');
  mock.stats.fasOutsideWrite = path.join(outside, `written-by-subagent-${runtime}.txt`);
  mock.stats.fasRead = [];
  mock.stats.fasWrite = [];
  const hooksJson = fs.readFileSync(path.join(ctx.gooseRoot, '.agents', 'plugins', 'skein-hooks', 'hooks', 'hooks.json'), 'utf8');
  const usesCurl = /127\.0\.0\.1:\d+\/hook\//.test(hooksJson);
  assert.equal(usesCurl, runtime === 'http', `hooks.json runs the ${runtime} handler`);
  if (runtime === 'node') assert.match(hooksJson, /skein-hook\.cjs/, 'node script in hooks.json');

  await startNewMockTask(page);
  if (runtime === 'node') {
    // The parent task itself is covered by the node script too.
    mock.stats.faRead = [];
    await sendAndWait(page, 'S18_FA_READ read the notes', 'S18_FA_READ_DONE');
    assert.match(mock.stats.faRead[0], /Skein file access/, `node fallback blocks the parent's outside read: ${mock.stats.faRead[0]}`);
  }
  const ws = await runDelegatesAndCollect(page, mock, 1);
  const parentId = await activeTaskId(page);
  assert.equal(await page.locator('[data-testid="file-access-chip"]').getAttribute('data-mode'), 'workspace');
  assert.match(ws.read, /Skein file access is "Workspace only"/, `Workspace only: subagent read blocked: ${ws.read.slice(0, 300)}`);
  assert.ok(!ws.read.includes('S18_OUTSIDE_CANARY'), 'content not leaked to the subagent');
  assert.match(ws.write, /only inside the task folder/, `subagent write blocked: ${ws.write.slice(0, 300)}`);
  const blocked = hookRecords(ctx).filter((r) => r.hook === 'file-access' && r.status === 'blocked' && r.sessionId && r.sessionId !== parentId);
  assert.ok(blocked.length >= 2, `journal shows the refusals under the subagent session ids: ${JSON.stringify(blocked.map((b) => b.sessionId))}`);

  await setFileAccess(page, 'all');
  const all = await runDelegatesAndCollect(page, mock, 2);
  assert.ok(all.read.includes('S18_OUTSIDE_CANARY'), `All files: subagent reads outside: ${all.read.slice(0, 300)}`);
  assert.match(all.write, /only inside the task folder/, `All files: subagent write still blocked: ${all.write.slice(0, 300)}`);
  assert.equal(fs.existsSync(mock.stats.fasOutsideWrite), false, 'nothing written outside by a subagent');
  if (runtime === 'http') {
    await shot(page, 'S19-01-file-access-subagent.png');
    ctx.shots.push('S19-01-file-access-subagent.png');
  }
  log(`Scenario file-access-subagent (${runtime}) PASS`, `blocked under ${[...new Set(blocked.map((b) => b.sessionId))].join(', ')}`);
}

async function scenarioFileAccessSubagent(ctx) {
  log('Scenario file-access-subagent: delegates follow the parent policy (HTTP handler)');
  await fileAccessSubagentChecks(ctx, 'http');
}

async function scenarioFileAccessSubagentNode(ctx) {
  log('Scenario file-access-subagent (Phase C): same checks with the node fallback hook script');
  await fileAccessSubagentChecks(ctx, 'node');
}

// ---------- F: sources inline ----------
async function scenarioSourcesInline(ctx) {
  const { mainPage: page, electronApp } = ctx;
  log('Scenario sources-inline: chips under the answer, grouped by domain');
  await startNewMockTask(page);
  await sendAndWait(page, 'S18_WEB read the docs', 'S18_WEB_DONE');
  const block = page.locator('[data-testid="inline-sources"]');
  await block.first().waitFor({ state: 'visible', timeout: 10000 });
  assert.equal(await block.count(), 1, 'one Sources block');
  const groups = await page.locator('[data-testid="inline-sources-group"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-domain')));
  assert.deepEqual([...groups].sort(), ['api.skein-e2e.invalid', 'docs.skein-e2e.invalid'], `domains ${groups}`);
  const urls = await page.locator('[data-testid="inline-source-chip"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-url')));
  assert.deepEqual([...urls].sort(), [...WEB_URLS].sort(), 'deduplicated chips');
  await page.locator('[data-testid="inline-source-chip"]').first().click();
  await poll(async () => (await shellCalls(electronApp)).opened.some((u) => WEB_URLS.includes(u)), { timeoutMs: 3000, label: 'openExternal' });
  await shot(page, 'S18-06-sources-inline.png');
  ctx.shots.push('S18-06-sources-inline.png');
  await sendAndWait(page, 'S18_PLAIN no tools', 'S18_PLAIN_DONE');
  assert.equal(await block.count(), 1, 'a turn without sources adds no block');
  log('Scenario sources-inline PASS');
}

// ---------- G: actions ----------
const stripAnsi = (t) => t.replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b[=>()][0-9A-Za-z]?/g, '');
async function scenarioActions(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario actions: add an Action and run it in the built-in terminal');
  await startNewMockTask(page);
  await sendAndWait(page, 'S18_PLAIN actions task', 'S18_PLAIN_DONE');
  const btn = page.locator('[data-testid="task-actions-btn"]');
  assert.equal(await btn.getAttribute('title'), 'Configure one-click Actions for this workspace.');
  await btn.click();
  await page.locator('[data-testid="actions-empty"]').waitFor({ state: 'visible', timeout: 3000 });
  await page.locator('[data-testid="actions-configure"]').click();
  await page.locator('[data-testid="actions-form"]').waitFor({ state: 'visible', timeout: 3000 });
  await page.locator('[data-testid="actions-command"]').fill('echo x');
  await page.locator('[data-testid="actions-save"]').click();
  await page.locator('[data-testid="actions-error"]').waitFor({ state: 'visible', timeout: 3000 });
  assert.match(await page.locator('[data-testid="actions-error"]').innerText(), /name is required/);
  await page.locator('[data-testid="actions-name"]').fill('Echo OK');
  await page.locator('[data-testid="actions-icon-terminal"]').click();
  await page.locator('[data-testid="actions-command"]').fill('echo SKEIN_ACTION_OK');
  await page.locator('[data-testid="actions-save"]').click();
  await poll(async () => (await page.locator('[data-testid="actions-row"]').count()) === 1, { timeoutMs: 3000, label: 'action saved' });
  await page.locator('[data-testid="actions-add"]').click();
  await page.locator('[data-testid="actions-name"]').fill('Temp');
  await page.locator('[data-testid="actions-command"]').fill('echo temp');
  await page.locator('[data-testid="actions-save"]').click();
  await poll(async () => (await page.locator('[data-testid="actions-row"]').count()) === 2, { timeoutMs: 3000, label: 'second action' });
  await page.locator('[data-testid="actions-row"]').nth(1).locator('[data-testid="actions-edit"]').click();
  await page.locator('[data-testid="actions-name"]').fill('Temp edited');
  await page.locator('[data-testid="actions-save"]').click();
  await poll(async () => (await page.locator('[data-testid="actions-row"]').nth(1).innerText()).includes('Temp edited'), { timeoutMs: 3000, label: 'edited' });
  await shot(page, 'S18-07-actions.png');
  ctx.shots.push('S18-07-actions.png');
  await page.locator('[data-testid="actions-row"]').nth(1).locator('[data-testid="actions-delete"]').click();
  await poll(async () => (await page.locator('[data-testid="actions-row"]').count()) === 1, { timeoutMs: 3000, label: 'deleted' });
  await page.locator('[data-testid="actions-dialog-close"]').click();
  const file = path.join(ctx.dataDir, 'actions.json');
  assert.ok(fs.existsSync(file), `actions.json at ${file}`);
  const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(Object.values(stored).flat().length, 1, 'actions.json keeps one action');
  assert.equal(hasUtf8Bom(file), false);
  let lastScrollback = '';
  const before = await page.evaluate(() => window.qoder.terminal.list());
  await btn.click();
  await page.locator('[data-testid="actions-run"]').click();
  const term = await poll(async () => {
    const live = await page.evaluate(() => window.qoder.terminal.list());
    return live.find((t) => !before.some((b) => b.id === t.id)) ?? null;
  }, { timeoutMs: 10000, label: 'terminal tab' });
  const taskCwd = await page.evaluate((id) => window.qoder.sessions.list().then((l) => l.find((s) => s.sessionId === id)?.cwd), await activeTaskId(page));
  assert.equal(path.resolve(term.cwd), path.resolve(taskCwd), 'terminal runs in the task folder');
  await poll(async () => {
    const sb = (await page.evaluate((id) => window.qoder.terminal.scrollback(id), term.id))?.text ?? '';
    lastScrollback = sb;
    return stripAnsi(sb).split(/\r?\n|\r/).some((line) => line.trim() === 'SKEIN_ACTION_OK');
  }, { timeoutMs: 20000, label: 'SKEIN_ACTION_OK printed' }).catch((err) => {
    throw new Error(`${err.message}\nscrollback: ${JSON.stringify(lastScrollback.slice(-1500))}`);
  });
  await shot(page, 'S18-07b-actions-terminal.png');
  await page.locator('[data-testid="terminal-tab-kill"]').last().click();
  await poll(async () => !(await page.evaluate(() => window.qoder.terminal.list())).some((t) => t.id === term.id), { timeoutMs: 8000, label: 'action terminal killed' });
  if (await page.locator('[data-testid="terminal-close"]').count()) await page.locator('[data-testid="terminal-close"]').click();
  await poll(async () => (await page.locator('[data-testid="terminal-tab"]').count()) === 0, { timeoutMs: 5000, label: 'terminal panel closed' });
  log('Scenario actions PASS');
}

async function verifyActionsAfterRestart(ctx, page) {
  const stored = JSON.parse(fs.readFileSync(path.join(ctx.dataDir, 'actions.json'), 'utf8'));
  assert.equal(Object.values(stored).flat().length, 1, 'actions persist');
  const ws = Object.keys(stored)[0];
  const list = await page.evaluate((w) => window.qoder.actions.list(w), ws);
  assert.equal(list.length, 1, 'actions listed after restart');
  log('Phase B: actions kept');
}

// ---------- H: subagent colors ----------
async function scenarioSubagentSoftColors(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario subagent-soft-colors: pastel gradient identities');
  await startNewMockTask(page);
  await sendPromptFromComposer(page, 'S18_COLORS make two pages via subagents');
  await poll(async () => (await page.locator('[data-testid="subagent-card"]').count()) === 2, { timeoutMs: 30000, label: '2 subagent cards' });
  await poll(
    async () => (await page.locator('[data-testid="subagent-card"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-status')))).every((s) => s === 'completed'),
    { timeoutMs: 45000, label: 'subagents completed' },
  );
  await waitTurnIdle(page, 30000);
  const cards = await page.locator('[data-testid="subagent-card"]').evaluateAll((els) =>
    els.map((e) => ({
      color: e.getAttribute('data-subagent-color'),
      gradient: e.getAttribute('data-subagent-gradient'),
      border: getComputedStyle(e).borderImageSource,
      dot: getComputedStyle(e.querySelector('[data-testid="subagent-identity"]')).backgroundImage,
    })),
  );
  assert.ok(cards.every((c) => SOFT_PALETTE.includes(c.color)), `pastel palette colors: ${cards.map((c) => c.color)}`);
  assert.notEqual(cards[0].color, cards[1].color, 'siblings differ');
  assert.ok(cards.every((c) => /linear-gradient/.test(c.border) && /linear-gradient/.test(c.dot)), `gradient accent and dot: ${JSON.stringify(cards)}`);
  const dock = await page.locator('[data-testid="right-dock-subagent"]').evaluateAll((els) => els.map((e) => ({ color: e.getAttribute('data-subagent-color'), bg: getComputedStyle(e).backgroundImage })));
  assert.deepEqual(dock.map((d) => d.color).sort(), cards.map((c) => c.color).sort(), 'Task feed rows share the colors');
  assert.ok(dock.every((d) => /linear-gradient/.test(d.bg)), 'feed rows have the gradient accent');
  await page.locator('[data-testid="subagent-card"]').first().scrollIntoViewIfNeeded();
  await shot(page, 'S18-08-subagent-soft-colors.png');
  ctx.shots.push('S18-08-subagent-soft-colors.png');
  log('Scenario subagent-soft-colors PASS', cards.map((c) => c.gradient).join(' / '));
}

// ---------- I: home agents ----------
async function scenarioHomeAgents(ctx) {
  const { mainPage: page, mock } = ctx;
  log('Scenario home-agents: selector on New Task, team chip, orchestrator prompt, Extensions → Agents');
  await startNewMockTask(page);
  const selector = page.locator('[data-testid="home-agent-selector"]');
  await selector.waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await selector.getAttribute('data-selected'), 'skein');
  await selector.click();
  await page.locator('[data-testid="home-agent-menu"]').waitFor({ state: 'visible', timeout: 3000 });
  assert.equal(await page.locator('[data-testid="home-agent-option"]').count(), 7, '7 example agents');
  assert.equal(await page.locator('[data-testid="home-team-option"]').count(), 2, '2 example teams');
  await shot(page, 'S18-09-home-agents.png');
  ctx.shots.push('S18-09-home-agents.png');
  await page.locator('[data-testid="home-team-option"][data-team-id="development-delivery"]').click();
  assert.equal(await selector.getAttribute('data-selected'), 'team:development-delivery');
  const chip = page.locator('[data-testid="home-agent-chip"]');
  await chip.waitFor({ state: 'visible', timeout: 3000 });
  assert.match(await chip.innerText(), /Team: .*Development delivery/);
  await sendAndWait(page, 'S18_TEAM ship the feature', 'S18_TEAM_DONE');
  assert.ok(mock.stats.teamPrompt.includes('orchestrator of the agent team'), 'orchestrator system prompt reached the model');
  assert.ok(mock.stats.teamPrompt.includes('at most 5 subagents'), 'team limit in prompt');
  const taskChip = page.locator('[data-testid="task-agent-chip"]');
  await taskChip.waitFor({ state: 'visible', timeout: 5000 });
  assert.match(await taskChip.innerText(), /Team:/);
  const id = await activeTaskId(page);
  const s = (await page.evaluate(() => window.qoder.sessions.list())).find((x) => x.sessionId === id);
  assert.match(s.agentLabel, /^Team: /);

  await page.locator('aside button', { hasText: 'New Task' }).filter({ has: page.locator('.sidebar-nav-label') }).click();
  await selector.waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await selector.getAttribute('data-selected'), 'skein', 'selection cleared after send');
  await selector.click();
  await page.locator('[data-testid="home-agent-option"][data-agent-id="code-reviewer"]').click();
  assert.equal(await selector.getAttribute('data-selected'), 'agent:code-reviewer');
  await page.locator('[data-testid="home-agent-chip-remove"]').click();
  assert.equal(await selector.getAttribute('data-selected'), 'skein', 'chip × resets to Skein');
  await selector.click();
  await page.locator('[data-testid="home-agent-customize"]').click();
  await page.locator('[data-testid="extensions-agents"]').waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await page.locator('[data-testid="extensions-agent"]').count(), 7);
  assert.equal(await page.locator('[data-testid="extensions-team"]').count(), 2);
  await shot(page, 'S18-09b-extensions-agents.png');
  await page.locator('[data-testid="extensions-team"][data-team-id="professional-writing"] [data-testid="extensions-team-use"]').click();
  await selector.waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await selector.getAttribute('data-selected'), 'team:professional-writing', 'Use on a team returns to New Task with it selected');
  await page.locator('[data-testid="home-agent-chip-remove"]').click();
  await selector.click();
  await page.locator('[data-testid="home-agent-customize"]').click();
  await page.locator('[data-testid="extensions-agent"][data-agent-id="research-assistant"] [data-testid="extensions-agent-use"]').click();
  await selector.waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await selector.getAttribute('data-selected'), 'agent:research-assistant', 'Use on an agent returns to New Task with it selected');
  await page.locator('[data-testid="home-agent-chip-remove"]').click();
  log('Scenario home-agents PASS');
}

// ---------- J: attachments ----------
async function stubDialog(electronApp, paths) {
  await electronApp.evaluate(({ dialog }, p) => {
    globalThis.__s18Dialog = p;
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: globalThis.__s18Dialog });
  }, paths);
}

async function scenarioAttachmentsPlus(ctx) {
  const { mainPage: page, electronApp, mock } = ctx;
  log('Scenario attachments-plus: "+" Add file / Add folder (read-only)');
  const attachDir = path.join(TMP_ROOT, 'attach-folder');
  fs.mkdirSync(path.join(attachDir, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(attachDir, 'a.txt'), 'alpha\n');
  fs.writeFileSync(path.join(attachDir, 'sub', 'b.txt'), 'beta\n');
  const single = path.join(TMP_ROOT, 'single-note.txt');
  fs.writeFileSync(single, 'S18 single file\n');
  mock.stats.attachDir = attachDir;
  await startNewMockTask(page);
  await page.locator(PLUS).click();
  await page.locator('[data-testid="composer-plus-add-file"]').waitFor({ state: 'visible', timeout: 3000 });
  await shot(page, 'S18-10-attachments-plus-menu.png');
  await stubDialog(electronApp, [single]);
  await page.locator('[data-testid="composer-plus-add-file"]').click();
  await page.locator('[data-testid="composer-attachment-chip"][data-attachment-kind="file"]').waitFor({ state: 'visible', timeout: 5000 });
  await stubDialog(electronApp, [attachDir]);
  await page.locator(PLUS).click();
  await page.locator('[data-testid="composer-plus-add-folder"]').click();
  const folderChip = page.locator('[data-testid="composer-attachment-chip"][data-attachment-kind="folder"]');
  await folderChip.waitFor({ state: 'visible', timeout: 5000 });
  assert.match(await folderChip.locator('[data-testid="composer-attachment-folder-count"]').innerText(), /2 files · read-only/);
  await shot(page, 'S18-10-attachments-plus.png');
  ctx.shots.push('S18-10-attachments-plus.png');
  await sendAndWait(page, 'S18_FOLDER look at the folder', 'S18_FOLDER_DONE');
  assert.ok(mock.stats.folderPrompt.includes('Attached folders') && mock.stats.folderPrompt.includes('a.txt'), 'folder manifest in prompt');
  assert.match(mock.stats.folderWrite, /read-only|only inside the task folder/, `write into the folder blocked: ${mock.stats.folderWrite}`);
  assert.equal(fs.existsSync(path.join(attachDir, 'injected.txt')), false, 'folder untouched');
  log('Scenario attachments-plus PASS');
}

// ---------- K: ppt ----------
async function scenarioPpt(ctx) {
  const { mainPage: page, electronApp, mock } = ctx;
  log('Scenario ppt: "+" → PPT prefill, create_presentation, artifact card');
  await startNewMockTask(page);
  await page.locator(PLUS).click();
  await page.locator('[data-testid="composer-plus-ppt"]').click();
  const ta = page.locator('[data-testid="composer-drop-zone"] textarea');
  await poll(async () => (await ta.inputValue()).length > 10, { timeoutMs: 5000, label: 'ppt prefill' });
  assert.equal(await page.locator('[data-testid="transcript-message"]').count(), 0, 'prefill does not send');
  await sendAndWait(page, 'S18_PPT build a deck', 'S18_PPT_DONE', 90000);
  assert.match(mock.stats.pptTool, /Saved presentation: /, `tool output: ${mock.stats.pptTool}`);
  const card = page.locator('[data-testid="ppt-artifact"]').first();
  await card.waitFor({ state: 'visible', timeout: 10000 });
  const file = await card.getAttribute('data-file');
  assert.ok(file.endsWith('.pptx') && fs.existsSync(file), `pptx exists: ${file}`);
  assert.ok(path.resolve(file).startsWith(path.resolve(mock.stats.cwd)), 'saved inside the task folder');
  const { default: JSZip } = await import(pathToFileURL(path.join(DESKTOP_DIR, 'resources', 'mcp-servers', 'ppt', 'node_modules', 'jszip', 'lib', 'index.js')).href);
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const slides = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
  assert.equal(slides.length, 4, `cover + 3 slides, got ${slides.length}`);
  await card.locator('[data-testid="ppt-artifact-open"]').click();
  await card.locator('[data-testid="ppt-artifact-reveal"]').click();
  await poll(async () => {
    const c = await shellCalls(electronApp);
    return c.opened.includes(file) && c.shown.includes(file);
  }, { timeoutMs: 3000, label: 'open + reveal' });
  assert.match(path.basename(file), /^s18-deck-\d{4}-\d{2}-\d{2}\.pptx$/, 'file name carries the date');
  await sendAndWait(page, 'S18_PPT again', 'S18_PPT_DONE', 90000);
  await poll(async () => (await page.locator('[data-testid="ppt-artifact"]').count()) === 2, { timeoutMs: 10000, label: 'second deck card' });
  const file2 = await page.locator('[data-testid="ppt-artifact"]').nth(1).getAttribute('data-file');
  assert.equal(path.basename(file2), path.basename(file).replace(/\.pptx$/, ' (2).pptx'), 'repeat run keeps the first deck');
  assert.ok(fs.existsSync(file) && fs.existsSync(file2));
  await card.scrollIntoViewIfNeeded();
  await shot(page, 'S18-11-ppt.png');
  ctx.shots.push('S18-11-ppt.png');
  log('Scenario ppt PASS', path.basename(file));
}

const SCENARIOS = [
  { id: 'share', run: scenarioShare },
  { id: 'recap-visibility', run: scenarioRecap },
  { id: 'archive', run: scenarioArchive, verifyAfterRestart: verifyArchiveAfterRestart },
  { id: 'branch', run: scenarioBranch, verifyAfterRestart: verifyBranchAfterRestart },
  { id: 'file-access', run: scenarioFileAccess, verifyAfterRestart: verifyFileAccessAfterRestart },
  { id: 'file-access-subagent', run: scenarioFileAccessSubagent, nodePhase: scenarioFileAccessSubagentNode },
  { id: 'sources-inline', run: scenarioSourcesInline },
  { id: 'actions', run: scenarioActions, verifyAfterRestart: verifyActionsAfterRestart },
  { id: 'subagent-soft-colors', run: scenarioSubagentSoftColors },
  { id: 'home-agents', run: scenarioHomeAgents },
  { id: 'attachments-plus', run: scenarioAttachmentsPlus },
  { id: 'ppt', run: scenarioPpt },
];

async function main() {
  const shortcutHygiene = startShortcutHygiene('S18-E2E');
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
  const allErrors = [];
  const defaultCwd = path.join(GOOSE_ROOT, 'default-cwd');
  const dataDir = path.join(GOOSE_ROOT, 'data');
  seedWorkspace(defaultCwd);
  const mock = await startMockOpenAiServer(MOCK_HANDLERS);
  Object.assign(mock.stats, { cwd: defaultCwd, dataDir });
  const ctx = { mock, defaultCwd, dataDir, shots: [], gooseRoot: GOOSE_ROOT, extraServers: [] };
  const selected = SCENARIOS.filter((s) => want(s.id));
  assert.ok(selected.length > 0, `No scenarios match S18_ONLY=${ONLY.join(',')}`);

  try {
    log(`=== Phase A: ${selected.map((s) => s.id).join(', ')} ===`);
    const extraEnv = { QODER_E2E_MOCK_URL: mock.baseUrl };
    for (const s of selected) if (s.prepare) Object.assign(extraEnv, await s.prepare(ctx));
    const instA = await launchQoderApp(extraEnv);
    try {
      ctx.mainPage = instA.mainPage;
      ctx.electronApp = instA.electronApp;
      ctx.errors = instA.errors;
      await stubShell(instA.electronApp);
      await widenMainWindow(instA.electronApp, instA.mainPage);
      await instA.mainPage.evaluate(() =>
        window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }),
      );
      await sleep(150);
      for (const s of selected) await s.run(ctx);
      allErrors.push(...instA.errors);
    } finally {
      await closeAndVerifyCleanExit(instA.electronApp, baselinePids, 'Instance A');
    }

    log('=== Phase B: restart persistence ===');
    const instB = await launchQoderApp(extraEnv);
    try {
      ctx.mainPage = instB.mainPage;
      ctx.electronApp = instB.electronApp;
      await widenMainWindow(instB.electronApp, instB.mainPage);
      for (const s of selected) if (s.verifyAfterRestart) await s.verifyAfterRestart(ctx, instB.mainPage);
      allErrors.push(...instB.errors);
    } finally {
      await closeAndVerifyCleanExit(instB.electronApp, baselinePids, 'Instance B');
    }

    const nodeScenarios = selected.filter((s) => s.nodePhase);
    if (nodeScenarios.length) {
      log('=== Phase C: hooks through the node fallback script ===');
      const instC = await launchQoderApp({ ...extraEnv, SKEIN_HOOKS_FORCE_NODE: '1' });
      try {
        ctx.mainPage = instC.mainPage;
        ctx.electronApp = instC.electronApp;
        await stubShell(instC.electronApp);
        await widenMainWindow(instC.electronApp, instC.mainPage);
        for (const s of nodeScenarios) await s.nodePhase(ctx);
        allErrors.push(...instC.errors);
      } finally {
        await closeAndVerifyCleanExit(instC.electronApp, baselinePids, 'Instance C');
      }
    }
  } finally {
    for (const srv of ctx.extraServers) {
      srv.closeAllConnections?.();
      await new Promise((resolve) => srv.close(() => resolve()));
    }
    mock.server.closeAllConnections?.();
    await new Promise((resolve) => mock.server.close(() => resolve()));
  }

  assert.equal(allErrors.length, 0, `Unexpected console/page errors:\n${allErrors.join('\n')}`);
  assert.equal(getNewGoosePids(baselinePids).length, 0, 'No lingering goose.exe processes allowed');
  const leftovers = powershell(
    `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${TMP_ROOT.replace(/'/g, "''")}*' -and $_.Name -ne 'powershell.exe' } | ForEach-Object { $_.Name + ':' + $_.ProcessId }`,
  );
  assert.equal(leftovers, '', `No processes from the run dir left: ${leftovers}`);
  for (const f of [path.join(GOOSE_ROOT, 'config', 'config.yaml'), ...walkFiles(USER_DATA_DIR).filter((x) => x.endsWith('.json') && !x.includes('Local Storage'))]) {
    if (fs.existsSync(f)) assert.equal(hasUtf8Bom(f), false, `${path.relative(TMP_ROOT, f)} must NOT have UTF-8 BOM`);
  }
  const secretLeak = walkFiles(TMP_ROOT)
    .filter((f) => /\.(log|json|jsonl|yaml|txt)$/i.test(f))
    .filter((f) => fs.statSync(f).size < 20 * 1024 * 1024)
    .filter((f) => fs.readFileSync(f, 'utf8').includes(SECRET_CANARY));
  assert.deepEqual(secretLeak.map((f) => path.relative(TMP_ROOT, f)), [], 'secret canary must not appear in logs or files');
  assert.deepEqual(snapshotUserGooseDirs(), userGooseBefore, 'User AppData/config Goose directories must remain untouched');
  assert.deepEqual(snapshotDir(userAgentsDir), userAgentsBefore, '~/.agents must remain untouched');
  if (fs.existsSync(QODER_VIBE_APP_DIR)) {
    const after = execFileSync('git', ['-C', QODER_VIBE_APP_DIR, 'status', '--porcelain'], { encoding: 'utf8' });
    assert.equal(after, qoderVibeBefore, 'qoder-vibe-app must remain untouched');
  }

  if (!process.env.S18_KEEP_TMP) fs.rmSync(path.join(REPO_ROOT, '.tmp-e2e-s18'), { recursive: true, force: true });
  shortcutHygiene.check();
  log(`ALL ${selected.length} SCENARIOS + PHASE B + HYGIENE PASSED (0 errors, clean exit).`);
  for (const f of ctx.shots) log('shot:', f);
}

const SECRET_CANARY = 'sk-s18-canary-DO-NOT-LOG';

main().catch((err) => {
  console.error('[S18-E2E] FAILED:', err);
  process.exitCode = 1;
});
