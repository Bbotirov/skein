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

const require = createRequire(import.meta.url);
const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DESKTOP_DIR = path.join(REPO_ROOT, 'ui', 'desktop');
const SHOTS_DIR = path.join(REPO_ROOT, 'docs', 'shots');
const TMP_ROOT = path.join(REPO_ROOT, '.tmp-e2e-s17', `run-${Date.now()}`);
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
  await page.locator('aside button', { hasText: 'New Task' }).click();
  await page.locator('[data-testid="new-task-drop-zone"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="composer-model-btn"]').click();
  const mockOpt = page
    .locator('.menu-popup button.menu-item')
    .filter({ hasText: 'e2e-mock-model' })
    .first();
  await mockOpt.waitFor({ state: 'visible', timeout: 5000 });
  await mockOpt.click();
}

async function sendPromptFromComposer(page, text) {
  const ta = page.locator('[data-testid="composer-drop-zone"] textarea');
  await ta.waitFor({ state: 'visible', timeout: 10000 });
  await ta.fill(text);
  const sendBtn = page.locator('[data-testid="composer-drop-zone"] button[aria-label="Send"]');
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
    { timeoutMs: 10000, intervalMs: 200, label: `0 lingering goose.exe after ${label}` },
  );
}



const ONLY = (process.env.S17_ONLY || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const want = (id) => ONLY.length === 0 || ONLY.includes(id);

function log(...args) {
  console.log('[S17-E2E]', ...args);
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


// ======================= S17: stress, leaks, idle perf =======================
const LONG_TOOL_CALLS = Number(process.env.S17_LONG_CALLS || 110);
const PAR_TOOL_CALLS = 25;
const CANCEL_CMD = 'ping -n 41 127.0.0.1';
const CYCLES = Number(process.env.S17_CYCLES || 5);
const perf = { coldStartMs: [], idle: [], longChat: null, parallel: null, cancel: null };

const MOCK_ROUTES = [];
const MOCK_HANDLERS = {
  __route(args) {
    for (const route of MOCK_ROUTES) if (route(args)) return true;
    return false;
  },
};

MOCK_ROUTES.push(({ body, userText, toolTurns, stats, reply }) => {
  if (userText.includes('S17_LONG_LOOP')) {
    if (toolTurns.length < LONG_TOOL_CALLS) {
      (stats.longTimes ??= []).push(Date.now());
      shellToolCall(body, reply, `echo S17_L${toolTurns.length + 1}`);
    } else reply.text('Long loop finished S17_LONG_DONE');
    return true;
  }
  const t = userText.match(/S17_TURN_(\d+)/);
  if (t) {
    reply.text(`Turn reply S17_TURN_OK_${t[1]}`);
    return true;
  }
  const p = userText.match(/S17_PAR_(A|B)\b/);
  if (p) {
    const tag = p[1];
    stats.par ??= {};
    stats.par[tag] ??= { calls: [] };
    if (toolTurns.length < PAR_TOOL_CALLS) {
      stats.par[tag].calls.push(Date.now());
      shellToolCall(body, reply, `echo S17_PAR_${tag}_${toolTurns.length + 1}`);
    } else {
      stats.par[tag].end = Date.now();
      reply.text(`Parallel done S17_PAR_DONE_${tag}`);
    }
    return true;
  }
  if (userText.includes('S17_CANCEL')) {
    if (toolTurns.length === 0) {
      stats.cancelToolSent = Date.now();
      shellToolCall(body, reply, CANCEL_CMD);
    } else {
      stats.cancelGotResult = Date.now();
      reply.text('Cancel scenario must not reach this S17_CANCEL_LEAKED');
    }
    return true;
  }
  if (userText.includes('S17_AFTER_CANCEL')) {
    reply.text('Still alive S17_AFTER_CANCEL_OK');
    return true;
  }
  return false;
});

const surfaceText = (page) => page.locator('.main-surface').innerText();

function cancelProcs() {
  return powershell(
    `Get-CimInstance Win32_Process -Filter "Name='PING.EXE' or Name='ping.exe'" | Where-Object { $_.CommandLine -like '*-n 41 127.0.0.1*' } | ForEach-Object { $_.ProcessId }`,
  )
    .split(/\s+/)
    .map(Number)
    .filter((n) => n > 0);
}

async function scenarioLongChat(ctx) {
  const { mainPage: page, mock } = ctx;
  log(`Scenario long-chat: ${LONG_TOOL_CALLS} tool calls in one turn + 6 turns (200+ messages), switch and scroll`);
  await startNewMockTask(page);
  const t0 = Date.now();
  await sendPromptFromComposer(page, 'Stress S17_LONG_LOOP');
  await poll(async () => (await page.getByText('S17_LONG_DONE').count()) > 0, { timeoutMs: 600000, intervalMs: 1000, label: 'long loop finished' });
  await waitTurnIdle(page, 60000);
  const loopMs = Date.now() - t0;
  const longTask = await activeTaskId(page);
  for (let i = 1; i <= 6; i += 1) await sendAndWait(page, `Quick S17_TURN_${i}`, `S17_TURN_OK_${i}`);
  const dbPath = path.join(ctx.gooseRoot, 'data', 'sessions', 'sessions.db');
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const messages = Number(db.prepare('SELECT COUNT(*) AS n FROM messages WHERE session_id = ?').get(longTask).n);
  db.close();
  assert.ok(messages >= 200, `expected 200+ messages in the long task, got ${messages}`);

  // Switch away and back: time until the newest reply is on screen again.
  await startNewMockTask(page);
  await sendAndWait(page, 'Other S17_TURN_99', 'S17_TURN_OK_99');
  const s0 = Date.now();
  await openTask(page, longTask);
  await poll(async () => (await page.getByText('S17_TURN_OK_6').count()) > 0, { timeoutMs: 30000, intervalMs: 50, label: 'long task re-rendered' });
  const switchMs = Date.now() - s0;
  // Scroll the transcript to the top and back to the bottom.
  const scrolled = await page.evaluate(() => {
    const els = [...document.querySelectorAll('.main-surface *')].filter((e) => e.scrollHeight > e.clientHeight + 200 && getComputedStyle(e).overflowY !== 'visible');
    const el = els.sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
    if (!el) return null;
    el.scrollTop = 0;
    const top = el.scrollTop;
    el.scrollTop = el.scrollHeight;
    return { top, bottom: el.scrollTop, height: el.scrollHeight };
  });
  assert.ok(scrolled && scrolled.bottom > scrolled.top, `transcript scrolls: ${JSON.stringify(scrolled)}`);
  // The composer still reacts after the long render.
  const ta = page.locator('[data-testid="composer-drop-zone"] textarea');
  const k0 = Date.now();
  await ta.fill('typing check');
  await poll(async () => (await ta.inputValue()) === 'typing check', { timeoutMs: 3000, intervalMs: 20, label: 'composer input' });
  const typeMs = Date.now() - k0;
  await ta.fill('');
  const times = mock.stats.longTimes ?? [];
  const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
  perf.longChat = { toolCalls: LONG_TOOL_CALLS, messages, loopMs, perCallMedianMs: gaps[Math.floor(gaps.length / 2)] ?? null, switchBackMs: switchMs, fillMs: typeMs, scrollHeight: scrolled.height };
  await shot(page, 'S17-10-long-chat.png');
  ctx.shots.push('S17-10-long-chat.png');
  log('long-chat', JSON.stringify(perf.longChat));
  log('Scenario long-chat PASS');
}

async function scenarioParallelTools(ctx) {
  const { mainPage: page, mock } = ctx;
  log(`Scenario parallel-tools: two tasks run ${PAR_TOOL_CALLS} tool calls each at the same time`);
  await startNewMockTask(page);
  await sendPromptFromComposer(page, 'Par S17_PAR_A');
  await page.locator('[data-testid="composer-drop-zone"] button[aria-label="Stop"]').waitFor({ state: 'visible', timeout: 10000 });
  const taskA = await activeTaskId(page);
  await startNewMockTask(page);
  await sendPromptFromComposer(page, 'Par S17_PAR_B');
  await poll(async () => (await activeTaskId(page)) && (await activeTaskId(page)) !== taskA, { timeoutMs: 10000, label: 'task B opened' });
  const taskB = await activeTaskId(page);
  await poll(async () => mock.stats.par?.A?.end && mock.stats.par?.B?.end, { timeoutMs: 300000, intervalMs: 500, label: 'both loops finished' });
  const { A, B } = mock.stats.par;
  assert.equal(A.calls.length, PAR_TOOL_CALLS);
  assert.equal(B.calls.length, PAR_TOOL_CALLS);
  const overlapMs = Math.min(A.end, B.end) - Math.max(A.calls[0], B.calls[0]);
  assert.ok(overlapMs > 0, `loops overlapped (${overlapMs} ms)`);
  for (const [id, tag] of [[taskA, 'A'], [taskB, 'B']]) {
    await openTask(page, id);
    await poll(async () => (await page.getByText(`S17_PAR_DONE_${tag}`).count()) > 0, { timeoutMs: 30000, label: `task ${tag} reply` });
    await waitTurnIdle(page);
    assert.equal(await page.getByText(`S17_PAR_DONE_${tag === 'A' ? 'B' : 'A'}`).count(), 0, `no cross-talk into ${tag}`);
  }
  perf.parallel = { toolCallsEach: PAR_TOOL_CALLS, overlapMs, aMs: A.end - A.calls[0], bMs: B.end - B.calls[0] };
  log('parallel-tools', JSON.stringify(perf.parallel));
  log('Scenario parallel-tools PASS');
}

async function scenarioCancelMidTool(ctx) {
  const { mainPage: page, mock } = ctx;
  log('Scenario cancel-mid-tool: Stop while a shell tool runs; the turn ends and the child process is gone');
  assert.deepEqual(cancelProcs(), [], 'no stray ping before the scenario');
  await startNewMockTask(page);
  await sendPromptFromComposer(page, 'Cancel S17_CANCEL');
  const running = await poll(async () => (cancelProcs().length ? cancelProcs() : null), { timeoutMs: 30000, intervalMs: 300, label: 'shell tool process running' });
  const stop = page.locator('[data-testid="composer-drop-zone"] button[aria-label="Stop"]');
  await stop.waitFor({ state: 'visible', timeout: 5000 });
  const c0 = Date.now();
  await stop.click();
  await waitTurnIdle(page, 15000);
  const turnStopMs = Date.now() - c0;
  await poll(async () => cancelProcs().length === 0, { timeoutMs: 15000, intervalMs: 300, label: `cancelled tool process exits (pids ${running.join(',')})` });
  const procGoneMs = Date.now() - c0;
  await sleep(1500);
  assert.equal(await page.getByText('S17_CANCEL_LEAKED').count(), 0, 'the cancelled turn did not continue');
  await sendAndWait(page, 'Next S17_AFTER_CANCEL', 'S17_AFTER_CANCEL_OK');
  perf.cancel = { turnStopMs, procGoneMs, modelGotToolResult: Boolean(mock.stats.cancelGotResult) };
  log('cancel', JSON.stringify(perf.cancel));
  log('Scenario cancel-mid-tool PASS');
}

const taskRow = (page, id) => page.locator(`[data-testid="sidebar-task-${id}"]`);
async function openTask(page, id) {
  await taskRow(page, id).click();
  await poll(async () => (await activeTaskId(page)) === id, { timeoutMs: 5000, label: `open task ${id}` });
}

/** app.getAppMetrics over a quiet window: memory of main+renderer and CPU of all app processes, plus goose.exe. */
async function measureIdle(electronApp, quietMs = 10000) {
  await electronApp.evaluate(({ app }) => app.getAppMetrics());
  await sleep(quietMs);
  const metrics = await electronApp.evaluate(({ app }) => app.getAppMetrics());
  const kb = (types) => metrics.filter((m) => types.includes(m.type)).reduce((s, m) => s + (m.memory?.workingSetSize ?? 0), 0);
  const cpu = metrics.reduce((s, m) => s + (m.cpu?.percentCPUUsage ?? 0), 0);
  const goose = powershell(`Get-Process goose -ErrorAction SilentlyContinue | ForEach-Object { [int]($_.WorkingSet64/1MB) }`)
    .split(/\s+/)
    .map(Number)
    .filter((n) => n > 0);
  return {
    mainRendererMB: Math.round(kb(['Browser', 'Tab']) / 1024),
    allElectronMB: Math.round(kb(metrics.map((m) => m.type)) / 1024),
    cpuPercent: Math.round(cpu * 10) / 10,
    gooseMB: goose.reduce((a, b) => a + b, 0),
    processes: metrics.map((m) => m.type).join(','),
  };
}

async function timedLaunch(extraEnv) {
  const t0 = Date.now();
  const inst = await launchQoderApp(extraEnv);
  const ms = Date.now() - t0;
  perf.coldStartMs.push(ms);
  return { ...inst, startMs: ms };
}

async function terminalCycle(inst) {
  const page = inst.mainPage;
  await page.locator('[data-testid="titlebar-terminal-btn"]').click();
  const list = await poll(async () => {
    const l = await page.evaluate(() => window.qoder.terminal.list());
    return l.length ? l : null;
  }, { timeoutMs: 20000, label: 'terminal listed' });
  return list.map((t) => t.pid).filter(Boolean);
}

const SCENARIOS = [
  { id: 'long-chat', run: scenarioLongChat },
  { id: 'parallel-tools', run: scenarioParallelTools },
  { id: 'cancel-mid-tool', run: scenarioCancelMidTool },
];

function runDirProcesses() {
  return powershell(
    `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${TMP_ROOT.replace(/'/g, "''")}*' -and $_.Name -ne 'powershell.exe' } | ForEach-Object { $_.Name + ':' + $_.ProcessId }`,
  );
}

async function main() {
  const shortcutHygiene = startShortcutHygiene('S17-E2E');
  assert.ok(fs.existsSync(GOOSE_BINARY), `goose.exe not found at ${GOOSE_BINARY}`);
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  fs.mkdirSync(GOOSE_ROOT, { recursive: true });
  fs.mkdirSync(USER_DATA_DIR, { recursive: true });
  const baselinePids = getGoosePids();
  const userGooseBefore = snapshotUserGooseDirs();
  const userAgentsDir = path.join(os.homedir(), '.agents');
  const userAgentsBefore = snapshotDir(userAgentsDir);
  const qoderVibeBefore = fs.existsSync(QODER_VIBE_APP_DIR) ? execFileSync('git', ['-C', QODER_VIBE_APP_DIR, 'status', '--porcelain'], { encoding: 'utf8' }) : '';
  const allErrors = [];
  const defaultCwd = path.join(GOOSE_ROOT, 'default-cwd');
  seedWorkspace(defaultCwd);
  const mock = await startMockOpenAiServer(MOCK_HANDLERS);
  const ctx = { mock, defaultCwd, shots: [], gooseRoot: GOOSE_ROOT };
  const selected = SCENARIOS.filter((s) => want(s.id));
  const extraEnv = { QODER_E2E_MOCK_URL: mock.baseUrl };
  try {
    // Cycle 1 runs the stress scenarios; the rest are bare start/idle/stop cycles, one of them with a live terminal.
    for (let cycle = 1; cycle <= CYCLES; cycle += 1) {
      log(`=== Cycle ${cycle}/${CYCLES} ===`);
      const inst = await timedLaunch(extraEnv);
      let termPids = [];
      try {
        ctx.mainPage = inst.mainPage;
        ctx.electronApp = inst.electronApp;
        await widenMainWindow(inst.electronApp);
        await inst.mainPage.evaluate(() => window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }));
        await sleep(150);
        if (cycle === 2 || cycle === CYCLES) {
          const idle = await measureIdle(inst.electronApp);
          perf.idle.push({ cycle, ...idle });
          log('idle', JSON.stringify(idle));
        }
        if (cycle === 1) for (const s of selected) await s.run(ctx);
        if (cycle === 1 && selected.length) {
          const idle = await measureIdle(inst.electronApp);
          perf.idle.push({ cycle, afterStress: true, ...idle });
          log('idle after stress', JSON.stringify(idle));
        }
        if (cycle === 3) termPids = await terminalCycle(inst);
        allErrors.push(...inst.errors);
      } finally {
        await closeAndVerifyCleanExit(inst.electronApp, baselinePids, `cycle ${cycle}`);
      }
      await poll(async () => runDirProcesses() === '', { timeoutMs: 15000, intervalMs: 500, label: `no run-dir processes after cycle ${cycle}` });
      for (const pid of termPids) await poll(async () => !pidAlive(pid), { timeoutMs: 10000, label: `terminal pid ${pid} gone after quit` });
      assert.deepEqual(cancelProcs(), [], `no stray tool process after cycle ${cycle}`);
      log(`cycle ${cycle}: start ${inst.startMs} ms, clean exit${termPids.length ? `, terminal pids ${termPids.join(',')} gone` : ''}`);
    }
  } finally {
    mock.server.closeAllConnections?.();
    await new Promise((resolve) => mock.server.close(() => resolve()));
  }

  assert.equal(allErrors.length, 0, `Unexpected console/page errors:\n${allErrors.join('\n')}`);
  assert.equal(getNewGoosePids(baselinePids).length, 0, 'No lingering goose.exe processes allowed');
  const electronLeft = powershell(`Get-CimInstance Win32_Process -Filter "Name='electron.exe'" | Where-Object { $_.CommandLine -like '*${USER_DATA_DIR.replace(/'/g, "''")}*' } | ForEach-Object { $_.ProcessId }`);
  assert.equal(electronLeft, '', `no electron.exe of this run left: ${electronLeft}`);
  for (const f of [path.join(GOOSE_ROOT, 'config', 'config.yaml'), ...walkFiles(USER_DATA_DIR).filter((x) => x.endsWith('.json') && !x.includes('Local Storage'))]) {
    if (fs.existsSync(f)) assert.equal(hasUtf8Bom(f), false, `${path.relative(TMP_ROOT, f)} must NOT have UTF-8 BOM`);
  }
  assert.deepEqual(snapshotUserGooseDirs(), userGooseBefore, 'User AppData/config Goose directories must remain untouched');
  assert.deepEqual(snapshotDir(userAgentsDir), userAgentsBefore, '~/.agents must remain untouched');
  if (fs.existsSync(QODER_VIBE_APP_DIR)) {
    const after = execFileSync('git', ['-C', QODER_VIBE_APP_DIR, 'status', '--porcelain'], { encoding: 'utf8' });
    assert.equal(after, qoderVibeBefore, 'qoder-vibe-app must remain untouched');
  }
  const summary = { at: new Date().toISOString(), cycles: CYCLES, ...perf };
  log('perf', JSON.stringify(summary));
  if (process.env.S17_PERF_OUT) fs.appendFileSync(process.env.S17_PERF_OUT, `${JSON.stringify(summary)}\n`);
  if (!process.env.S17_KEEP_TMP) fs.rmSync(path.join(REPO_ROOT, '.tmp-e2e-s17'), { recursive: true, force: true });
  shortcutHygiene.check();
  log(`ALL ${selected.length} SCENARIOS + ${CYCLES} START/STOP CYCLES + HYGIENE PASSED (0 errors, clean exit).`);
  for (const f of ctx.shots) log('shot:', f);
}

main().catch((err) => {
  console.error('[S17-E2E] FAILED:', err);
  process.exitCode = 1;
});
