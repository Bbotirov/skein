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
const TMP_ROOT = path.join(REPO_ROOT, '.tmp-e2e-s16-4', `run-${Date.now()}`);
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



const ONLY = (process.env.S16_4_ONLY || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const want = (id) => ONLY.length === 0 || ONLY.includes(id);

function log(...args) {
  console.log('[S16-4-E2E]', ...args);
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
    globalThis.__s164 = { opened: [], shown: [] };
    shell.openExternal = async (url) => {
      globalThis.__s164.opened.push(url);
    };
    shell.openPath = async (p) => {
      globalThis.__s164.opened.push(p);
      return '';
    };
    shell.showItemInFolder = (p) => {
      globalThis.__s164.shown.push(p);
    };
    void clipboard;
  });
}

const shellCalls = (electronApp) => electronApp.evaluate(() => globalThis.__s164);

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

const PLAN_TEXT_V1 = '1. Create plan-target.txt in the workspace root.\n2. Write S16_4_PLAN_CONTENT into it.\n3. Report the path. S16_4_PLAN_V1';
const PLAN_TEXT_V2 = '1. Create plan-target.txt (revised: UTF-8, one line).\n2. Write S16_4_PLAN_CONTENT.\n3. Report. S16_4_PLAN_V2';

const MOCK_ROUTES = [];

const MOCK_HANDLERS = {
  __route(args) {
    for (const route of MOCK_ROUTES) if (route(args)) return true;
    return false;
  },
};

// ---------- A: plan mode ----------
MOCK_ROUTES.push(({ body, userText, toolTurns, toolText, stats, reply }) => {
  const target = path.join(stats.cwd, 'plan-target.txt');
  if (userText.includes('S16_4_PLAN_SLOW')) {
    setTimeout(() => { try { reply.text('too late'); } catch { /* aborted */ } }, 6000);
    return true;
  }
  if (userText.includes('Plan approved. Implement it now.')) {
    stats.planApprovedSystem = JSON.stringify(stats.lastMessages.find((m) => m.role === 'system')?.content ?? '').includes('S16_4_PLAN_V');
    if (toolTurns.length === 0) {
      writeToolCall(body, reply, target, 'S16_4_PLAN_CONTENT\n');
      return true;
    }
    stats.planApplyResult = toolText;
    reply.text('Done: plan-target.txt created. S16_4_PLAN_DONE');
    return true;
  }
  if (userText.includes('Revise the plan')) {
    stats.planRevisionPrompt = userText;
    reply.text(PLAN_TEXT_V2);
    return true;
  }
  if (userText.includes('S16_4_PLAN_FILE')) {
    stats.planSystemNote = JSON.stringify(stats.lastMessages.find((m) => m.role === 'system')?.content ?? '').includes('Skein plan mode is ON');
    if (toolTurns.length === 0) {
      shellToolCall(body, reply, 'cat README.md');
      return true;
    }
    if (toolTurns.length === 1) {
      stats.planReadResult = toolText;
      writeToolCall(body, reply, target, 'should not exist\n');
      return true;
    }
    stats.planWriteResult = toolText;
    reply.text(PLAN_TEXT_V1);
    return true;
  }
  return false;
});

async function scenarioPlanMode(ctx) {
  const { mainPage: page, mock } = ctx;
  const target = path.join(ctx.defaultCwd, 'plan-target.txt');
  log('Scenario plan-mode: plan blocks writes, Reject keeps plan mode, Approve applies the plan');
  await startNewMockTask(page);
  await sendAndWait(page, 'Warm up S16_4_WARMUP', /S16_3_MOCK_OK/);

  const chip = page.locator('[data-testid="header-plan-chip"]');
  await chip.waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await chip.getAttribute('data-active'), 'false');
  await chip.click();
  assert.equal(await chip.getAttribute('data-active'), 'true', 'Plan chip toggles plan mode on');
  await page.locator('[data-testid="composer-plan-state"]').waitFor({ state: 'visible', timeout: 3000 });
  assert.match(await page.locator('[data-testid="composer-plan-state"]').innerText(), /Plan mode/);

  await sendPromptFromComposer(page, 'Create plan-target.txt with S16_4_PLAN_CONTENT S16_4_PLAN_FILE');
  const card = page.locator('[data-testid="plan-card"]');
  await poll(async () => (await card.getAttribute('data-status')) === 'ready', { timeoutMs: 60000, label: 'plan ready card' });
  assert.equal(fs.existsSync(target), false, 'plan mode: file must not be created');
  assert.ok(mock.stats.planSystemNote, 'plan-mode system note reached the model');
  assert.match(mock.stats.planReadResult ?? '', /S16_4_README_LINE/, 'read-only shell ran in plan mode');
  assert.match(mock.stats.planWriteResult ?? '', /declined|denied|reject/i, 'write was rejected in plan mode');
  assert.match(await page.locator('[data-testid="plan-card-text"]').innerText(), /S16_4_PLAN_V1/);
  assert.match(await page.locator('[data-testid="plan-card-blocked"]').innerText(), /write/i);
  assert.equal(await page.getByText(/Plan mode: blocked write/).count() > 0, true, 'blocked notice in the transcript');
  await shot(page, 'S16-4-01-plan.png');
  ctx.shots.push('S16-4-01-plan.png');

  await page.locator('[data-testid="plan-card-feedback"]').fill('one line, UTF-8');
  await page.locator('[data-testid="plan-card-reject"]').click();
  await poll(async () => (await card.getAttribute('data-status')) === 'rejected', { timeoutMs: 5000, label: 'plan rejected' });
  assert.equal(await chip.getAttribute('data-active'), 'true', 'Reject keeps plan mode');
  assert.equal(fs.existsSync(target), false, 'Reject: file still absent');
  await page.locator('[data-testid="plan-card-revise"]').click();
  await poll(async () => (await card.getAttribute('data-status')) === 'ready', { timeoutMs: 60000, label: 'revised plan ready' });
  assert.match(mock.stats.planRevisionPrompt ?? '', /one line, UTF-8/);
  assert.match(await page.locator('[data-testid="plan-card-text"]').innerText(), /S16_4_PLAN_V2/);
  assert.equal(fs.existsSync(target), false, 'revised plan: file still absent');

  await page.locator('[data-testid="plan-card-approve"]').click();
  await poll(async () => (await card.getAttribute('data-status')) === 'approved', { timeoutMs: 5000, label: 'plan approved' });
  assert.equal(await chip.getAttribute('data-active'), 'false', 'Approve leaves plan mode');
  await waitTurnIdle(page, 60000);
  await poll(() => fs.existsSync(target), { timeoutMs: 10000, label: 'file created after approve' });
  assert.equal(fs.readFileSync(target, 'utf8').trim(), 'S16_4_PLAN_CONTENT');
  assert.ok(mock.stats.planApprovedSystem, 'approved plan kept as a system note');
  await page.locator('[data-testid="plan-card-close"]').click();
  await card.waitFor({ state: 'detached', timeout: 3000 });

  await chip.click();
  await sendPromptFromComposer(page, 'Plan something slow S16_4_PLAN_SLOW');
  await poll(async () => (await card.getAttribute('data-status')) === 'drafting', { timeoutMs: 10000, label: 'drafting' });
  await page.locator('[data-testid="composer-drop-zone"] textarea').blur();
  await page.keyboard.press('Escape');
  await poll(async () => (await card.getAttribute('data-status')) === 'discarded', { timeoutMs: 15000, label: 'Esc discards the plan' });
  assert.match(await card.innerText(), /Plan discarded/);
  await waitTurnIdle(page);
  await page.locator('[data-testid="plan-card-close"]').click();
  await chip.click();
  assert.equal(await chip.getAttribute('data-active'), 'false');
  log('Scenario plan-mode PASS');
}

// ---------- B: goal mode ----------
MOCK_ROUTES.push(({ userText, stats, reply }) => {
  if (!userText.includes('S16_4_GOAL_TURN')) return false;
  const system = JSON.stringify(stats.lastMessages.find((m) => m.role === 'system')?.content ?? '');
  stats.goalTurns = (stats.goalTurns ?? 0) + 1;
  stats.goalNoteSeen = (stats.goalNoteSeen ?? 0) + (system.includes('S16_4_GOAL_TEXT') ? 1 : 0);
  stats.goalNoteAfterClear = system.includes('S16_4_GOAL_TEXT');
  reply.text(`goal turn ${stats.goalTurns}`);
  return true;
});

async function setGoal(page, text, kind, value) {
  const chip = page.locator('[data-testid="header-goal-chip"]');
  await chip.click();
  const editor = page.locator('[data-testid="goal-editor"]');
  await editor.waitFor({ state: 'visible', timeout: 3000 });
  await page.locator('[data-testid="goal-editor-text"]').fill(text);
  await page.locator('[data-testid="goal-editor-kind"]').selectOption(kind);
  if (kind !== 'none') await page.locator('[data-testid="goal-editor-value"]').fill(String(value));
  await page.locator('[data-testid="goal-editor-save"]').click();
  await editor.waitFor({ state: 'detached', timeout: 3000 });
}

async function scenarioGoalMode(ctx) {
  const { mainPage: page, mock } = ctx;
  log('Scenario goal-mode: goal with and without limits, limit stops new turns, Clear goal');
  await startNewMockTask(page);
  await sendAndWait(page, 'Goal warm up S16_4_GOAL_TURN', /goal turn \d+/);
  const taskId = await activeTaskId(page);
  ctx.goalTaskId = taskId;
  const chip = page.locator('[data-testid="header-goal-chip"]');
  assert.equal(await chip.getAttribute('data-active'), 'false');
  assert.equal(await page.locator('[data-testid="right-dock-goal"]').count(), 0, 'no goal row without a goal');

  // validation: empty text shows an error, nothing saved
  await chip.click();
  await page.locator('[data-testid="goal-editor-save"]').click();
  await page.locator('[data-testid="goal-editor-error"]').waitFor({ state: 'visible', timeout: 3000 });
  await page.keyboard.press('Escape');
  await page.locator('[data-testid="goal-editor"]').waitFor({ state: 'detached', timeout: 3000 });

  // no limit
  await setGoal(page, 'Draft the release notes S16_4_GOAL_TEXT', 'none');
  await poll(async () => (await chip.getAttribute('data-active')) === 'true', { timeoutMs: 3000, label: 'goal chip active' });
  const row = page.locator('[data-testid="right-dock-goal"]');
  await row.waitFor({ state: 'visible', timeout: 3000 });
  assert.match(await row.innerText(), /Goal: Draft the release notes S16_4_GOAL_TEXT/);
  assert.match(await row.innerText(), /0 turns/);
  const before = mock.stats.goalNoteSeen ?? 0;
  await sendAndWait(page, 'Continue S16_4_GOAL_TURN', /goal turn \d+/);
  assert.equal((mock.stats.goalNoteSeen ?? 0) - before, 1, 'goal note reached the model');
  await poll(async () => /1 turn/.test(await row.innerText()), { timeoutMs: 5000, label: 'goal progress 1 turn' });
  assert.match(await page.locator('[data-testid="right-dock-recap-goal"]').innerText(), /Goal: Draft the release notes/);

  // turn limit
  await setGoal(page, 'Draft the release notes S16_4_GOAL_TEXT', 'turns', 2);
  assert.match(await chip.innerText(), /1\/2 turns/);
  await sendAndWait(page, 'Next step S16_4_GOAL_TURN', /goal turn \d+/);
  await poll(async () => (await chip.getAttribute('data-goal-status')) === 'limit_reached', { timeoutMs: 5000, label: 'turn limit reached' });
  assert.match(await chip.innerText(), /2\/2 turns/);
  await page.getByText(/Goal limit reached — 2\/2 turns/).first().waitFor({ state: 'visible', timeout: 5000 });
  assert.match(await row.innerText(), /Goal limit reached/);
  await shot(page, 'S16-4-02-goal.png');
  ctx.shots.push('S16-4-02-goal.png');
  const hits = mock.stats.goalTurns;
  await sendPromptFromComposer(page, 'One more S16_4_GOAL_TURN');
  await page.locator('[data-testid="goal-editor"]').waitFor({ state: 'visible', timeout: 3000 });
  await page.locator('[data-testid="goal-limit-reached"]').waitFor({ state: 'visible', timeout: 3000 });
  await sleep(1500);
  assert.equal(mock.stats.goalTurns, hits, 'no new turn while the goal limit is reached');
  await page.keyboard.press('Escape');

  // token limit (each mock turn reports > 50 tokens)
  await setGoal(page, 'Token budget S16_4_GOAL_TEXT', 'tokens', 50);
  assert.equal(await chip.getAttribute('data-goal-status'), 'limit_reached', 'existing usage already counts tokens');
  await setGoal(page, 'Token budget S16_4_GOAL_TEXT', 'tokens', 100000);
  assert.equal(await chip.getAttribute('data-goal-status'), 'active');
  const goalFile = JSON.parse(fs.readFileSync(path.join(ctx.dataDir, 'goals.json'), 'utf8'));
  assert.equal(goalFile.goals[taskId].limit.kind, 'tokens');
  assert.ok(goalFile.goals[taskId].tokensUsed > 50, 'tokens come from Goose usage');
  assert.equal(hasUtf8Bom(path.join(ctx.dataDir, 'goals.json')), false);

  // clear
  await chip.click();
  await page.locator('[data-testid="goal-editor-clear"]').click();
  await page.locator('[data-testid="goal-editor"]').waitFor({ state: 'detached', timeout: 3000 });
  await poll(async () => (await chip.getAttribute('data-active')) === 'false', { timeoutMs: 3000, label: 'goal cleared' });
  assert.equal(await row.count(), 0, 'goal row gone after Clear goal');
  await sendAndWait(page, 'After clear S16_4_GOAL_TURN', /goal turn \d+/);
  assert.equal(mock.stats.goalNoteAfterClear, false, 'cleared goal no longer reaches the model');

  // goal kept for Phase B
  await setGoal(page, 'Persisted goal S16_4_GOAL_TEXT', 'turns', 1);
  assert.match(await chip.innerText(), /0\/1 turns/, 'a new goal after Clear starts from zero');
  await sendAndWait(page, 'Last S16_4_GOAL_TURN', /goal turn \d+/);
  await poll(async () => (await chip.getAttribute('data-goal-status')) === 'limit_reached', { timeoutMs: 3000, label: 'persisted goal limit' });
  log('Scenario goal-mode PASS');
}

async function verifyGoalAfterRestart(ctx, page) {
  // After 10 scenarios the restarted app lists many tasks; on a busy machine that can take longer than a click timeout.
  const row = page.locator(`[data-testid="sidebar-task-${ctx.goalTaskId}"]`);
  await row.waitFor({ state: 'visible', timeout: 60000 });
  await row.click();
  const chip = page.locator('[data-testid="header-goal-chip"]');
  await poll(async () => (await chip.getAttribute('data-goal-status')) === 'limit_reached', { timeoutMs: 15000, label: 'goal survives restart' });
  assert.match(await page.locator('[data-testid="right-dock-goal"]').innerText(), /Persisted goal S16_4_GOAL_TEXT/);
  log('Phase B: goal persisted');
}

// ---------- C: diff review ----------
MOCK_ROUTES.push(({ body, userText, toolTurns, stats, reply }) => {
  if (!userText.includes('S16_4_DIFF')) return false;
  const writes = [
    [path.join(stats.cwd, 'diff-new.txt'), 'brand new file S16_4_DIFF_NEW\nline two\n'],
    [path.join(stats.cwd, 'src', 'keep.txt'), 'keep me\nedited by the agent S16_4_DIFF_EDIT\n'],
  ];
  if (toolTurns.length < writes.length) {
    const [file, content] = writes[toolTurns.length];
    writeToolCall(body, reply, file, content);
    return true;
  }
  reply.text('Wrote two files. S16_4_DIFF_DONE');
  return true;
});

async function scenarioDiffReview(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario diff-review: two files written, reject one, accept the other');
  const newFile = path.join(ctx.defaultCwd, 'diff-new.txt');
  const editFile = path.join(ctx.defaultCwd, 'src', 'keep.txt');
  fs.writeFileSync(editFile, 'keep me\n');
  await startNewMockTask(page);
  await sendAndWait(page, 'Write two files S16_4_DIFF', /S16_4_DIFF_DONE/);
  assert.ok(fs.existsSync(newFile) && fs.readFileSync(editFile, 'utf8').includes('S16_4_DIFF_EDIT'), 'agent wrote both files');

  const panel = page.locator('[data-testid="changes-panel"]');
  await panel.waitFor({ state: 'visible', timeout: 15000 });
  assert.match(await page.locator('[data-testid="changes-count"]').innerText(), /Changes · 2 files/);
  await page.locator('[data-testid="changes-toggle"]').click();
  const rows = page.locator('[data-testid="changes-file"]');
  await poll(async () => (await rows.count()) === 2, { timeoutMs: 5000, label: 'two changed files' });
  const byPath = async (p) => page.locator(`[data-testid="changes-file"][data-path="${p}"]`);
  const newRow = await byPath('diff-new.txt');
  const editRow = await byPath('src/keep.txt');
  assert.equal(await newRow.getAttribute('data-status'), 'added');
  assert.equal(await editRow.getAttribute('data-status'), 'modified');
  assert.match(await newRow.innerText(), /\+2/);

  await editRow.locator('.changes-file-main').click();
  const diff = page.locator('[data-testid="changes-diff"]');
  await diff.waitFor({ state: 'visible', timeout: 5000 });
  await poll(async () => (await diff.locator('[data-kind="add"]').allInnerTexts()).some((l) => l.includes('S16_4_DIFF_EDIT')), { timeoutMs: 5000, label: 'diff add line' });
  assert.ok((await diff.locator('[data-kind="ctx"]').allInnerTexts()).some((l) => l.includes('keep me')), 'context line shown');
  await shot(page, 'S16-4-03-diff.png');
  ctx.shots.push('S16-4-03-diff.png');

  await newRow.locator('[data-testid="changes-file-reject"]').click();
  await poll(async () => (await rows.count()) === 1, { timeoutMs: 10000, label: 'rejected file left the list' });
  assert.equal(fs.existsSync(newFile), false, 'Reject removed the new file');
  assert.ok(fs.readFileSync(editFile, 'utf8').includes('S16_4_DIFF_EDIT'), 'the other file is untouched');
  assert.match(await page.locator('[data-testid="changes-count"]').innerText(), /Changes · 1 file\b/);

  await editRow.locator('[data-testid="changes-file-accept"]').click();
  await editRow.locator('[data-testid="changes-file-reviewed"]').waitFor({ state: 'visible', timeout: 3000 });
  assert.equal(await editRow.getAttribute('data-reviewed'), 'true');
  assert.ok(fs.readFileSync(editFile, 'utf8').includes('S16_4_DIFF_EDIT'), 'Accept keeps the file');
  assert.ok(await page.locator('[data-testid="changes-reject-all"]').isDisabled(), 'nothing left to reject');
  log('Scenario diff-review PASS');
}

// ---------- E: command palette ----------
MOCK_ROUTES.push(({ userText, reply }) => {
  if (!userText.includes('S16_4_PALETTE')) return false;
  reply.text('Palette task ready S16_4_PALETTE_OK');
  return true;
});

const paletteItems = (page) => page.locator('[data-testid="command-palette-item"]');

async function openPalette(page, combo) {
  await page.keyboard.press(combo);
  await page.locator('[data-testid="command-palette"]').waitFor({ state: 'visible', timeout: 5000 });
}

async function scenarioPalette(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario palette: Ctrl+K term -> terminal, compact -> manual /compact, Esc, no dead items');
  await startNewMockTask(page);
  await sendAndWait(page, 'Prepare S16_4_PALETTE', /S16_4_PALETTE_OK/);

  await openPalette(page, 'Control+K');
  const all = await paletteItems(page).evaluateAll((els) =>
    els.map((el) => ({
      id: el.dataset.id,
      disabled: el.dataset.disabled === 'true',
      reason: el.querySelector('[data-testid="command-palette-reason"]')?.textContent?.trim() ?? '',
    })),
  );
  for (const id of ['cmd:new-task', 'cmd:focus-composer', 'cmd:files', 'cmd:terminal', 'cmd:search', 'cmd:settings', 'cmd:compact', 'cmd:clear']) {
    assert.ok(all.some((i) => i.id === id), `palette has ${id}`);
  }
  assert.ok(all.some((i) => i.id.startsWith('task:')), 'palette lists tasks');
  assert.ok(all.some((i) => i.id.startsWith('agent:')), 'palette lists agents');
  const deadDisabled = all.filter((i) => i.disabled && !i.reason);
  assert.equal(deadDisabled.length, 0, 'disabled items carry a reason');
  await shot(page, 'S16-4-05-palette.png');
  ctx.shots.push('S16-4-05-palette.png');
  await page.keyboard.press('Escape');
  await page.locator('[data-testid="command-palette"]').waitFor({ state: 'detached', timeout: 3000 });

  await openPalette(page, 'Control+K');
  await page.locator('[data-testid="command-palette-input"]').fill('term');
  assert.equal(await paletteItems(page).first().getAttribute('data-id'), 'cmd:terminal');
  await page.keyboard.press('Enter');
  await page.locator('[data-testid="command-palette"]').waitFor({ state: 'detached', timeout: 3000 });
  await page.locator('[data-testid="terminal-panel"]').waitFor({ state: 'visible', timeout: 10000 });
  await openPalette(page, 'Control+Shift+P');
  await page.locator('[data-testid="command-palette-input"]').fill('terminal');
  await page.keyboard.press('Enter');
  await poll(async () => (await page.locator('[data-testid="terminal-panel"][data-state="open"]').count()) === 0, { timeoutMs: 10000, label: 'terminal toggled off (minimized)' });

  const notices = async () => (await page.locator('main').innerText()).split('manual /compact').length - 1;
  const before = await notices();
  await openPalette(page, 'Control+Shift+P');
  await page.locator('[data-testid="command-palette-input"]').fill('compact');
  const first = paletteItems(page).first();
  assert.equal(await first.getAttribute('data-id'), 'cmd:compact');
  assert.equal(await first.getAttribute('data-disabled'), 'false', 'compact is available on an idle task');
  await page.keyboard.press('Enter');
  await poll(async () => (await notices()) === before + 1, { timeoutMs: 45000, label: 'manual /compact notice' });
  await waitTurnIdle(page, 30000);

  await page.locator('aside button', { hasText: 'New Task' }).filter({ has: page.locator('.sidebar-nav-label') }).click();
  await openPalette(page, 'Control+K');
  await page.locator('[data-testid="command-palette-input"]').fill('compact');
  assert.equal(await paletteItems(page).first().getAttribute('data-disabled'), 'true', 'compact needs a task');
  assert.match(await paletteItems(page).first().innerText(), /Open a task first/);
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('[data-testid="command-palette"]').count(), 1, 'disabled item does not run');
  await page.locator('[data-testid="command-palette-input"]').fill('Prepare S16_4_PALETTE');
  await page.keyboard.press('Enter');
  await page.locator('[data-testid="composer-drop-zone"]').waitFor({ state: 'visible', timeout: 5000 });
  await poll(async () => (await page.getByText('S16_4_PALETTE_OK').count()) > 0, { timeoutMs: 5000, label: 'palette opened the task by name' });
  log('Scenario palette PASS');
}

// ---------- F: search, copy, retry ----------
MOCK_ROUTES.push(({ userText, reply, stats }) => {
  if (userText.includes('S16_4_SEARCH_OTHER')) {
    reply.text('Other task reply S16_4_SEARCH_OTHER_OK');
    return true;
  }
  if (!userText.includes('S16_4_SEARCH_ALPHA')) return false;
  stats.alphaCount = (stats.alphaCount ?? 0) + 1;
  const n = stats.alphaCount;
  const text = `Alpha reply S16_4_SEARCH_ALPHA_REPLY with **bold** and \`code\` #${n}`;
  if (n >= 2) setTimeout(() => { try { reply.text(text); } catch { /* aborted */ } }, 2500);
  else reply.text(text);
  return true;
});

const readClipboard = (app) => app.evaluate(({ clipboard }) => clipboard.readText());

async function scenarioSearchActions(ctx) {
  const { mainPage: page, electronApp } = ctx;
  log('Scenario search-actions: file + message search, preview highlight, jump, Copy md/text, Retry');
  await startNewMockTask(page);
  await sendAndWait(page, 'Search seed S16_4_SEARCH_ALPHA', /S16_4_SEARCH_ALPHA_REPLY/);
  const alphaTask = await activeTaskId(page);
  await startNewMockTask(page);
  await sendAndWait(page, 'Another S16_4_SEARCH_OTHER', /S16_4_SEARCH_OTHER_OK/);

  await page.locator('[data-testid="sidebar-search"]').click();
  const modal = page.locator('[data-testid="global-search"]');
  await modal.waitFor({ state: 'visible', timeout: 5000 });
  await poll(async () => (await page.locator('[data-testid="global-search-hit"][data-kind="task"]').count()) >= 2, { timeoutMs: 8000, label: 'empty query lists recent tasks' });

  await page.locator('[data-testid="global-search-input"]').fill('s16_4_needle');
  const fileHit = page.locator('[data-testid="global-search-hit"][data-kind="file"]').first();
  await fileHit.waitFor({ state: 'visible', timeout: 10000 });
  assert.equal(await fileHit.getAttribute('data-id'), 'src/app.ts:1');
  assert.equal(await fileHit.locator('mark').first().innerText(), 'S16_4_NEEDLE');
  await fileHit.click();
  const preview = page.locator('[data-testid="global-search-preview"][data-state="ready"]');
  await preview.waitFor({ state: 'visible', timeout: 8000 });
  const hitLine = preview.locator('[data-testid="global-search-preview-line"][data-hit="true"]');
  assert.equal(await hitLine.getAttribute('data-line'), '1');
  assert.equal(await hitLine.locator('mark').innerText(), 'S16_4_NEEDLE');
  await shot(page, 'S16-4-06-search.png');
  ctx.shots.push('S16-4-06-search.png');
  await page.keyboard.press('Escape');
  await modal.waitFor({ state: 'detached', timeout: 3000 });

  await page.keyboard.press('Control+Shift+F');
  await modal.waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="global-search-scope-all"]').click();
  await page.locator('[data-testid="global-search-input"]').fill('S16_4_SEARCH_ALPHA_REPLY');
  const msgHit = page.locator('[data-testid="global-search-hit"][data-kind="message"]').first();
  await msgHit.waitFor({ state: 'visible', timeout: 10000 });
  assert.ok((await msgHit.getAttribute('data-id')).startsWith(`${alphaTask}:`), 'message hit belongs to the first task');
  await page.locator('[data-testid="global-search-scope-task"]').click();
  await poll(async () => (await page.locator('[data-testid="global-search-hit"][data-kind="message"]').count()) === 0, { timeoutMs: 8000, label: 'task scope excludes other tasks' });
  await page.locator('[data-testid="global-search-scope-all"]').click();
  await msgHit.waitFor({ state: 'visible', timeout: 10000 });
  await msgHit.click();
  await modal.waitFor({ state: 'detached', timeout: 3000 });
  await poll(async () => (await activeTaskId(page)) === alphaTask, { timeoutMs: 8000, label: 'jumped to the task of the message' });
  await page.locator('[data-testid="transcript-message"][data-search-hit="true"]').waitFor({ state: 'visible', timeout: 8000 });


  const assistant = page.locator('[data-testid="transcript-message"][data-role="assistant"]').last();
  await assistant.hover();
  await assistant.locator('[data-testid="message-copy-md"]').click();
  await poll(async () => (await readClipboard(electronApp)).includes('**bold**'), { timeoutMs: 3000, label: 'markdown copied' });
  await assistant.locator('[data-testid="message-copy-text"]').click();
  await poll(async () => {
    const text = await readClipboard(electronApp);
    return text.includes('with bold and code #1') && !text.includes('**');
  }, { timeoutMs: 3000, label: 'plain text copied' });

  const replies = async () => page.locator('[data-testid="transcript-message"][data-role="assistant"]').count();
  const users = async () => page.locator('[data-testid="transcript-message"][data-role="user"]').count();
  const [r0, u0] = [await replies(), await users()];
  await assistant.locator('[data-testid="message-retry"]').click();
  await page.locator('[data-testid="composer-drop-zone"] button[aria-label="Stop"]').waitFor({ state: 'visible', timeout: 8000 });
  assert.equal(await page.locator('[data-testid="message-retry"]').first().isDisabled(), true, 'Retry is disabled during a turn');
  await shot(page, 'S16-4-07-copy-retry.png');
  ctx.shots.push('S16-4-07-copy-retry.png');
  await poll(async () => (await page.getByText('S16_4_SEARCH_ALPHA_REPLY with').count()) >= 2, { timeoutMs: 30000, label: 'retry produced a new reply' });
  await waitTurnIdle(page);
  assert.equal(await users(), u0 + 1, 'retry is a new turn with the same user message');
  assert.equal(await replies(), r0 + 1, 'old reply stays');
  assert.ok((await page.locator('main').innerText()).includes('#1'), 'first reply kept');
  assert.equal(await page.locator('[data-testid="message-retry"]').first().isDisabled(), false, 'Retry enabled again');
  log('Scenario search-actions PASS');
}

// ---------- G: image search + image generation ----------
/** Small real PNG (RGB gradient) so screenshots show an actual picture. */
function makePng(w, h, color) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const [r, g, b] = color(x / w, y / h);
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
    }
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const THUMBS = Array.from({ length: 6 }, (_, i) => makePng(160, 120, (x, y) => [180 + Math.round(60 * x), 70 + i * 22, Math.round(40 + 120 * y)]));
const TINY_PNG = makePng(256, 256, (x, y) => [Math.round(30 + 60 * x), Math.round(40 + 90 * (1 - y)), Math.round(90 + 140 * y)]);

function startImageMockServer(stats) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      stats.imageRequests = stats.imageRequests ?? [];
      stats.imageRequests.push(url.pathname);
      if (url.pathname === '/ddg/') {
        stats.ddgQuery = url.searchParams.get('q');
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html><script>vqd="4-777";</script></html>');
        return;
      }
      if (url.pathname === '/ddg/i.js') {
        stats.ddgVqd = url.searchParams.get('vqd');
        const base = `http://127.0.0.1:${server.address().port}`;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          results: Array.from({ length: 6 }, (_, i) => ({
            title: `Red panda ${i + 1}`,
            url: `https://pandas.example/photo-${i + 1}`,
            thumbnail: `${base}/thumb/${i + 1}.png`,
            image: `${base}/full/${i + 1}.png`,
            source: 'pandas.example',
          })),
        }));
        return;
      }
      if (url.pathname.startsWith('/thumb/')) {
        res.writeHead(200, { 'Content-Type': 'image/png' });
        res.end(THUMBS[(Number(url.pathname.match(/(\d+)/)?.[1]) - 1) % THUMBS.length || 0]);
        return;
      }
      if (url.pathname === '/img/v1/images/generations' && req.method === 'POST') {
        let body = '';
        req.on('data', (c) => { body += c; });
        req.on('end', () => {
          stats.genAuthOk = req.headers.authorization === `Bearer ${SECRET_CANARY}`;
          stats.genBody = JSON.parse(body || '{}');
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ data: [{ b64_json: TINY_PNG.toString('base64') }] }));
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

MOCK_ROUTES.push(({ body, userText, toolTurns, toolText, stats, reply }) => {
  if (userText.includes('S16_4_IMG_SEARCH')) {
    if (toolTurns.length === 0) {
      stats.imageSearchTool = pickToolSpec(body.tools, ['image-search__search_images'])?.name ?? null;
      reply.tool(stats.imageSearchTool ?? 'image-search__search_images', { query: 'red panda', max_results: 6 });
      return true;
    }
    stats.imageSearchResult = toolText;
    reply.text('Here are red panda pictures S16_4_IMG_SEARCH_DONE');
    return true;
  }
  if (userText.includes('S16_4_IMG_GEN')) {
    if (toolTurns.length === 0) {
      stats.imageGenTool = pickToolSpec(body.tools, ['image-gen__generate_image'])?.name ?? null;
      reply.tool(stats.imageGenTool ?? 'image-gen__generate_image', { prompt: 'A small lighthouse at dusk', size: '512x512' });
      return true;
    }
    stats.imageGenResult = toolText;
    reply.text('Your image is ready S16_4_IMG_GEN_DONE');
    return true;
  }
  return false;
});

async function prepareImages(ctx) {
  const server = await startImageMockServer(ctx.mock.stats);
  ctx.extraServers.push(server);
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    SKEIN_IMAGE_SEARCH_DDG_BASE: `${base}/ddg`,
    SKEIN_IMAGE_GEN_BASE_URL: `${base}/img/v1`,
    SKEIN_IMAGE_GEN_API_KEY: SECRET_CANARY,
  };
}

async function scenarioImages(ctx) {
  const { mainPage: page, electronApp, mock } = ctx;
  log('Scenario images: image-search grid via main proxy, click opens source; image-gen saves to dataDir/generated');
  await startNewMockTask(page);
  await sendAndWait(page, 'Find pictures S16_4_IMG_SEARCH', /S16_4_IMG_SEARCH_DONE/, 90000);
  assert.ok(mock.stats.imageSearchTool, 'image-search tool is offered to the model');
  assert.equal(mock.stats.ddgQuery, 'red panda');
  assert.equal(mock.stats.ddgVqd, '4-777');
  const grid = page.locator('[data-testid="image-search-grid"]').last();
  await grid.waitFor({ state: 'visible', timeout: 15000 });
  const tiles = grid.locator('[data-testid="image-search-tile"]');
  assert.equal(await tiles.count(), 6);
  await poll(async () => (await grid.locator('[data-testid="image-search-tile"][data-loaded="true"]').count()) === 6, { timeoutMs: 15000, label: 'thumbnails loaded through the proxy' });
  const src = await tiles.first().locator('img').getAttribute('src');
  assert.ok(src.startsWith('data:image/png;base64,'), 'renderer gets a data URL, not the remote host');
  assert.ok(mock.stats.imageRequests.filter((p) => p.startsWith('/thumb/')).length >= 6, 'thumbnails fetched by the main process');
  await shot(page, 'S16-4-08-image-search.png');
  ctx.shots.push('S16-4-08-image-search.png');
  await tiles.nth(1).click();
  await poll(async () => (await shellCalls(electronApp)).opened.includes('https://pandas.example/photo-2'), { timeoutMs: 5000, label: 'tile click opens the source page' });

  await sendAndWait(page, 'Draw something S16_4_IMG_GEN', /S16_4_IMG_GEN_DONE/, 90000);
  assert.equal(mock.stats.genAuthOk, true, 'key reached the provider only as a Bearer header');
  assert.equal(mock.stats.genBody.size, '512x512');
  const genDir = path.join(ctx.dataDir, 'generated');
  const files = fs.existsSync(genDir) ? fs.readdirSync(genDir).filter((f) => f.endsWith('.png')) : [];
  assert.equal(files.length, 1, 'one PNG saved in dataDir/generated');
  assert.ok(fs.readFileSync(path.join(genDir, files[0])).equals(TINY_PNG));
  const gen = page.locator('[data-testid="generated-image"]').last();
  await gen.waitFor({ state: 'visible', timeout: 15000 });
  await poll(async () => (await gen.getAttribute('data-loaded')) === 'true', { timeoutMs: 10000, label: 'generated image shown' });
  assert.ok((await gen.locator('[data-testid="generated-image-path"]').innerText()).endsWith(files[0]));
  assert.ok(!(mock.stats.imageGenResult ?? '').includes(SECRET_CANARY), 'tool result has no key');
  await shot(page, 'S16-4-09-image-gen.png');
  ctx.shots.push('S16-4-09-image-gen.png');
  log('Scenario images PASS');
}

// ---------- D: notifications & tray ----------
MOCK_ROUTES.push(({ userText, reply }) => {
  const m = userText.match(/S16_4_NOTIFY_(\w+)/);
  if (!m) return false;
  setTimeout(() => { try { reply.text(`Background result S16_4_NOTIFY_DONE_${m[1]}`); } catch { /* aborted */ } }, 2500);
  return true;
});

async function mockNotifications(electronApp) {
  await electronApp.evaluate(({ Notification }) => {
    globalThis.__s164Notifs = [];
    Notification.prototype.show = function show() {
      globalThis.__s164Notifs.push(this);
    };
  });
}

const notifCount = (app) => app.evaluate(() => globalThis.__s164Notifs.length);

async function blurMainWindow(electronApp) {
  return electronApp.evaluate(({ BrowserWindow }) => {
    const win = globalThis.__skeinAttention.deps.getWindow();
    win.blur();
    const other = BrowserWindow.getAllWindows().find((w) => w !== win && !w.isDestroyed() && w.isVisible());
    other?.focus();
    if (win.isFocused()) win.minimize();
    return { focused: win.isFocused() && !win.isMinimized(), minimized: win.isMinimized() };
  });
}

async function sendInBackground(ctx, tag) {
  const { mainPage: page, electronApp } = ctx;
  await sendPromptFromComposer(page, `Long job S16_4_NOTIFY_${tag}`);
  await page.locator('[data-testid="composer-drop-zone"] button[aria-label="Stop"]').waitFor({ state: 'visible', timeout: 10000 });
  const state = await blurMainWindow(electronApp);
  assert.equal(state.focused, false, 'main window lost focus');
  await poll(async () => (await page.getByText(`S16_4_NOTIFY_DONE_${tag}`).count()) > 0, { timeoutMs: 30000, label: `reply ${tag}` });
  await waitTurnIdle(page);
  return state;
}

async function scenarioNotificationsTray(ctx) {
  const { mainPage: page, electronApp } = ctx;
  log('Scenario notifications-tray: blur -> turn end notification, badge, click focuses; close-to-tray; tray Quit');
  await mockNotifications(electronApp);
  await page.evaluate(() => window.qoder.settings.update({ general: { notifications: { turnCompletion: 'onlyWhenUnfocused' } } }));
  await startNewMockTask(page);
  // Earlier scenarios may leave tasks that finished in the background unread; count from here.
  const badge = page.locator('[data-testid="attention-badge"]');
  const badgeBefore = (await badge.count()) > 0 ? Number(await badge.innerText()) : 0;
  const state = await sendInBackground(ctx, 'ONE');
  await poll(async () => (await notifCount(electronApp)) === 1, { timeoutMs: 5000, label: 'turn-end notification shown' });
  const n = await electronApp.evaluate(() => {
    const x = globalThis.__s164Notifs[0];
    return { title: x.title, body: x.body };
  });
  assert.ok(n.body.includes('S16_4_NOTIFY_DONE_ONE'), `notification body carries the reply: ${n.body}`);
  assert.ok(n.title.length > 0, 'notification has the task title');
  await badge.waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await badge.innerText(), String(badgeBefore + 1));
  assert.equal(await electronApp.evaluate(() => globalThis.__skeinAttention.getBadge()), badgeBefore + 1, 'tray badge mirrors the count');
  if (!state.minimized) {
    await shot(page, 'S16-4-04-notifications.png');
    ctx.shots.push('S16-4-04-notifications.png');
  }

  const otherTask = await activeTaskId(page);
  await page.locator('aside button', { hasText: 'New Task' }).filter({ has: page.locator('.sidebar-nav-label') }).click();
  await electronApp.evaluate(() => globalThis.__s164Notifs[0].emit('click'));
  const focused = await poll(
    () => electronApp.evaluate(() => {
      const w = globalThis.__skeinAttention.deps.getWindow();
      return w.isVisible() && !w.isMinimized() && w.isFocused();
    }),
    { timeoutMs: 5000, label: 'notification click focuses the window' },
  );
  assert.ok(focused);
  await poll(async () => (await activeTaskId(page)) === otherTask, { timeoutMs: 5000, label: 'notification click opens its task' });
  if (badgeBefore === 0) await badge.waitFor({ state: 'detached', timeout: 5000 });
  else await poll(async () => (await badge.innerText()) === String(badgeBefore), { timeoutMs: 5000, label: 'opened task leaves the badge' });
  assert.equal(await electronApp.evaluate(() => globalThis.__skeinAttention.getBadge()), badgeBefore);
  if (state.minimized) {
    log('note: blur fell back to minimize; screenshot taken after restore');
  }

  await page.evaluate(() => window.qoder.settings.update({ general: { notifications: { turnCompletion: 'never' } } }));
  await sendInBackground(ctx, 'TWO');
  await sleep(500);
  assert.equal(await notifCount(electronApp), 1, 'turnCompletion=never: no new notification');
  const logEntry = await electronApp.evaluate(() => globalThis.__skeinAttention.log.at(-1));
  assert.equal(logEntry.reason, 'turn');
  assert.equal(logEntry.shown, false);
  await electronApp.evaluate(() => {
    const w = globalThis.__skeinAttention.deps.getWindow();
    if (w.isMinimized()) w.restore();
    w.show();
    w.focus();
  });
  await page.evaluate(() => window.qoder.settings.update({ general: { notifications: { turnCompletion: 'onlyWhenUnfocused' } } }));

  assert.equal(await electronApp.evaluate(() => globalThis.__skeinAttention.hasTray()), true, 'Skein tray exists');
  const items = await electronApp.evaluate(() => globalThis.__skeinAttention.trayItems().map((i) => i.label));
  assert.deepEqual(items, ['Hide', 'New Task', 'Quit']);

  await page.evaluate(() => window.qoder.settings.update({ general: { tray: { onWindowClose: 'minimizeToTray' } } }));
  await page.evaluate(() => window.qoder.window.close());
  await poll(() => electronApp.evaluate(() => !globalThis.__skeinAttention.deps.getWindow().isVisible()), { timeoutMs: 5000, label: 'close hides to tray' });
  assert.equal(await electronApp.evaluate(() => globalThis.__skeinAttention.deps.getWindow() !== null), true, 'window still alive');
  assert.deepEqual(await electronApp.evaluate(() => globalThis.__skeinAttention.trayItems()[0].label), 'Show');
  await electronApp.evaluate(() => globalThis.__skeinAttention.runTrayAction('new-task'));
  await poll(() => electronApp.evaluate(() => globalThis.__skeinAttention.deps.getWindow().isVisible()), { timeoutMs: 5000, label: 'tray New Task shows the window' });
  await page.locator('[data-testid="new-task-drop-zone"]').waitFor({ state: 'visible', timeout: 5000 });
  await electronApp.evaluate(() => globalThis.__skeinAttention.runTrayAction('toggle'));
  await poll(() => electronApp.evaluate(() => !globalThis.__skeinAttention.deps.getWindow().isVisible()), { timeoutMs: 5000, label: 'tray Hide' });
  await electronApp.evaluate(() => globalThis.__skeinAttention.runTrayAction('toggle'));
  await poll(() => electronApp.evaluate(() => globalThis.__skeinAttention.deps.getWindow().isVisible()), { timeoutMs: 5000, label: 'tray Show' });

  await page.evaluate(() => window.qoder.settings.update({ general: { tray: { onWindowClose: 'quit' } } }));
  await sleep(200);
  const proc = electronApp.process();
  const exited = new Promise((resolve) => proc.once('exit', resolve));
  await electronApp.evaluate(() => {
    setTimeout(() => globalThis.__skeinAttention.runTrayAction('quit'), 50);
  });
  await Promise.race([exited, sleep(15000).then(() => { throw new Error('tray Quit did not exit the app'); })]);
  ctx.appExited = true;
  log('Scenario notifications-tray PASS');
}

// ---------- H: parallel tasks ----------
const PAR_DELAYS = { A: 9000, B: 1500, LONGA: 25000, LONGB: 6000 };
MOCK_ROUTES.push(({ userText, stats, reply }) => {
  const m = userText.match(/S16_4_PAR_(LONGA|LONGB|A|B)\b/);
  if (!m) return false;
  const tag = m[1];
  stats.par = stats.par ?? {};
  stats.par[tag] = { start: Date.now() };
  setTimeout(() => {
    try {
      reply.text(`Parallel reply S16_4_PAR_DONE_${tag}`);
      stats.par[tag].end = Date.now();
    } catch { stats.par[tag].aborted = true; }
  }, PAR_DELAYS[tag]);
  return true;
});

const taskRow = (page, id) => page.locator(`[data-testid="sidebar-task-${id}"]`);
async function openTask(page, id) {
  await taskRow(page, id).click();
  await poll(async () => (await activeTaskId(page)) === id, { timeoutMs: 5000, label: `open task ${id}` });
}

async function scenarioParallel(ctx) {
  const { mainPage: page, mock } = ctx;
  log('Scenario parallel: two tasks stream at once, Stop one keeps the other, switching keeps state');
  await startNewMockTask(page);
  await sendPromptFromComposer(page, 'Parallel task A S16_4_PAR_A');
  await page.locator('[data-testid="composer-drop-zone"] button[aria-label="Stop"]').waitFor({ state: 'visible', timeout: 10000 });
  const taskA = await activeTaskId(page);
  await startNewMockTask(page);
  await sendPromptFromComposer(page, 'Parallel task B S16_4_PAR_B');
  await poll(async () => (await activeTaskId(page)) && (await activeTaskId(page)) !== taskA, { timeoutMs: 10000, label: 'task B opened' });
  const taskB = await activeTaskId(page);
  await poll(async () => (await page.getByText('S16_4_PAR_DONE_B').count()) > 0, { timeoutMs: 30000, label: 'B finished first' });
  const par = mock.stats.par;
  assert.ok(par.A && par.B, 'both requests reached the provider');
  assert.ok(par.B.start < (par.A.end ?? Infinity), `B started (${par.B.start}) before A finished (${par.A.end})`);
  assert.equal(await taskRow(page, taskA).getAttribute('data-status'), 'running', 'A still running while B is done');
  assert.ok(!par.A.end, 'A had not finished yet');
  ctx.parallelFacts = { overlapMs: (par.A.end ?? Date.now()) - par.B.start };
  await waitTurnIdle(page);

  await openTask(page, taskA);
  assert.ok((await page.getByText('Parallel task A S16_4_PAR_A').count()) > 0, 'A transcript kept on switch');
  await page.locator('[data-testid="composer-drop-zone"] button[aria-label="Stop"]').waitFor({ state: 'visible', timeout: 5000 });
  await poll(async () => (await page.getByText('S16_4_PAR_DONE_A').count()) > 0, { timeoutMs: 30000, label: 'A finished' });
  await waitTurnIdle(page);
  await openTask(page, taskB);
  assert.ok((await page.getByText('S16_4_PAR_DONE_B').count()) > 0, 'B transcript kept on switch back');

  // Stop one, the other keeps going.
  await page.locator('[data-testid="composer-drop-zone"] textarea').fill('draft kept in B');
  await openTask(page, taskA);
  await sendPromptFromComposer(page, 'Long A S16_4_PAR_LONGA');
  await page.locator('[data-testid="composer-drop-zone"] button[aria-label="Stop"]').waitFor({ state: 'visible', timeout: 10000 });
  await openTask(page, taskB);
  const draft = await page.locator('[data-testid="composer-drop-zone"] textarea').inputValue();
  await page.locator('[data-testid="composer-drop-zone"] textarea').fill('');
  await sendPromptFromComposer(page, 'Long B S16_4_PAR_LONGB');
  await page.locator('[data-testid="composer-drop-zone"] button[aria-label="Stop"]').waitFor({ state: 'visible', timeout: 10000 });
  await poll(async () => (await taskRow(page, taskA).getAttribute('data-status')) === 'running' && (await taskRow(page, taskB).getAttribute('data-status')) === 'running', { timeoutMs: 10000, label: 'both running' });
  await shot(page, 'S16-4-11-parallel.png');
  ctx.shots.push('S16-4-11-parallel.png');
  await openTask(page, taskA);
  await page.locator('[data-testid="composer-drop-zone"] button[aria-label="Stop"]').click();
  await poll(async () => (await taskRow(page, taskA).getAttribute('data-status')) !== 'running', { timeoutMs: 15000, label: 'A stopped' });
  assert.equal(await taskRow(page, taskB).getAttribute('data-status'), 'running', 'B unaffected by stopping A');
  await openTask(page, taskB);
  await poll(async () => (await page.getByText('S16_4_PAR_DONE_LONGB').count()) > 0, { timeoutMs: 30000, label: 'B finished after A was stopped' });
  await waitTurnIdle(page);
  assert.ok(mock.stats.par.LONGB.end, 'B reply delivered');
  assert.ok(!mock.stats.par.LONGA?.end, 'stopped A never delivered a reply');
  assert.equal(await page.getByText('S16_4_PAR_DONE_LONGA').count(), 0);
  assert.equal(draft, 'draft kept in B', 'composer draft survives a task switch');
  log(`parallel facts: overlap ${ctx.parallelFacts.overlapMs} ms`);
  log('Scenario parallel PASS');
}

// ---------- I: settings truth ----------
MOCK_ROUTES.push(({ body, userText, toolTurns, stats, reply }) => {
  if (userText.includes('S16_4_GITNOTE')) {
    const system = JSON.stringify(stats.lastMessages.find((m) => m.role === 'system')?.content ?? '');
    stats.gitNote = { prefix: system.includes('s164/'), rule: system.includes('S16_4_COMMIT_RULE') };
    reply.text('Git note seen S16_4_GITNOTE_OK');
    return true;
  }
  if (userText.includes('S16_4_TOOLS')) {
    if (toolTurns.length === 0) {
      shellToolCall(body, reply, 'echo S16_4_TOOL_OUT');
      return true;
    }
    reply.text('Tools done S16_4_TOOLS_OK');
    return true;
  }
  return false;
});

const setSettings = (page, patch) => page.evaluate((p) => window.qoder.settings.update(p), patch);

async function scenarioSettingsTruth(ctx) {
  const { mainPage: page, mock } = ctx;
  log('Scenario settings-truth: hidden stubs, Git note reaches the agent, conversation display toggles');
  await openPalette(page, 'Control+Shift+P');
  await page.locator('[data-testid="command-palette-input"]').fill('settings');
  await page.locator('[data-testid="command-palette-item"][data-id="cmd:settings"]').click();
  await page.locator('[data-testid="settings-nav-git"]').waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await page.locator('[data-testid="settings-nav-worktrees"]').count(), 1, 'Worktrees page is in settings navigation (S22a)');
  await page.locator('[data-testid="settings-nav-git"]').click();
  await page.locator('[data-testid="settings-git-branch-prefix"]').fill('s164/');
  await page.locator('[data-testid="settings-git-commit-instructions"]').fill('Start every commit subject with S16_4_COMMIT_RULE');
  assert.equal(await page.getByText('Always force push').count(), 0, 'force-push stub removed');
  await page.locator('[data-testid="settings-nav-taskRuntime"]').click();
  const runtime = page.locator('[data-testid="settings-page-taskRuntime"]');
  await runtime.waitFor({ state: 'visible', timeout: 5000 });
  const runtimeText = await runtime.innerText();
  for (const dead of ['Prompt suggestions', 'Home screen mini game', 'Default artifact location', 'Slash command display', 'Goal-driven execution limit', 'Side chats', 'Default visibility']) {
    assert.ok(!runtimeText.includes(dead), `dead control removed: ${dead}`);
  }
  // Skill evolution is a real control since S22c-e (K), no longer a hidden schema-only key.
  assert.equal(await page.locator('[data-testid="taskRuntime-skillEvolutionSuggestions"]').count(), 1, 'Skill evolution toggle is a real control');
  assert.equal(await page.locator('[data-testid^="feed-toggle-"]').count(), 10, 'only rendered feed sections have toggles');
  await shot(page, 'S16-4-10-settings-truth.png');
  ctx.shots.push('S16-4-10-settings-truth.png');

  await setSettings(page, { taskRuntime: { conversationDisplay: { compactTools: true, showTimestamps: false, showTokenUsage: false } } });
  await openPalette(page, 'Control+Shift+P');
  await page.locator('[data-testid="command-palette-input"]').fill('new task');
  await page.locator('[data-testid="command-palette-item"][data-id="cmd:new-task"]').click();
  await page.locator('aside button', { hasText: 'New Task' }).filter({ has: page.locator('.sidebar-nav-label') }).waitFor({ state: 'visible', timeout: 5000 });
  await startNewMockTask(page);
  await page.locator('[data-testid="composer-drop-zone"] button:is([aria-label="Composer options"], [aria-label="Add"])').click();
  await page.locator('.menu-popup').first().waitFor({ state: 'visible', timeout: 3000 });
  assert.equal(await page.locator('.menu-popup').getByText('Add AppShot').count(), 1, 'Add AppShot is a working composer menu item (S22a)');
  await page.keyboard.press('Escape');
  await sendAndWait(page, 'Check git prefs S16_4_GITNOTE', /S16_4_GITNOTE_OK/);
  assert.deepEqual(mock.stats.gitNote, { prefix: true, rule: true }, 'Settings → Git reached the system prompt');

  assert.equal(await page.locator('[data-testid="message-time"]').count(), 0, 'no timestamps by default');
  assert.equal(await page.locator('[data-testid="message-tokens"]').count(), 0, 'token usage off');
  await setSettings(page, { taskRuntime: { conversationDisplay: { showTimestamps: true, showTokenUsage: true } } });
  await poll(async () => (await page.locator('[data-testid="message-time"]').count()) >= 2, { timeoutMs: 5000, label: 'timestamps shown' });
  assert.match(await page.locator('[data-testid="message-time"]').first().innerText(), /^\d{2}:\d{2}$/);
  await poll(async () => (await page.locator('[data-testid="message-tokens"]').count()) >= 1, { timeoutMs: 5000, label: 'token usage shown' });
  assert.match(await page.locator('[data-testid="message-tokens"]').first().innerText(), /\d+(\.\d)?k? in · \d+(\.\d)?k? out/);

  await sendAndWait(page, 'Run a tool S16_4_TOOLS', /S16_4_TOOLS_OK/);
  const group = page.locator('[data-testid="tool-group"]').last();
  await poll(async () => (await group.getAttribute('data-expanded')) !== null, { timeoutMs: 5000, label: 'tool group rendered' });
  await setSettings(page, { taskRuntime: { conversationDisplay: { compactTools: false } } });
  await poll(async () => (await group.getAttribute('data-expanded')) === 'true', { timeoutMs: 5000, label: 'expanded tool cards' });
  await setSettings(page, { taskRuntime: { conversationDisplay: { compactTools: true } } });
  await poll(async () => (await group.getAttribute('data-expanded')) === 'false', { timeoutMs: 5000, label: 'compact tool cards' });
  await setSettings(page, { git: { branchPrefix: '', commitInstructions: '' }, taskRuntime: { conversationDisplay: { showTimestamps: false, showTokenUsage: true } } });
  log('Scenario settings-truth PASS');
}

// ---------- J: context meter, More submenu, /clear ----------
MOCK_ROUTES.push(({ userText, reply }) => {
  if (!userText.includes('S16_4_CTX')) return false;
  reply.text('Context grown S16_4_CTX_OK');
  return true;
});

const meterPercent = async (page) => Number(await page.locator('[data-testid="context-meter"]').getAttribute('data-percent'));

async function openMoreMenu(page) {
  const more = page.locator('[data-testid="task-context-more"]');
  await clickMenuItem(page, {
    label: 'Task actions → More',
    log,
    open: () => page.locator('[data-testid="task-header-menu"]').click({ timeout: 10000 }),
    item: () => more,
    done: async () => (await more.getAttribute('data-open')) === 'true',
  });
  await page.mouse.move(5, 5);
  await sleep(250);
  assert.equal(await more.getAttribute('data-open'), 'true', 'More submenu stays open after click and hover-out');
}

async function scenarioContextSession(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario context-session: meter drops after compaction, More submenu by click, /clear task survives restart');
  await startNewMockTask(page);
  await sendAndWait(page, `S16_4_CTX ${'grow the context window '.repeat(1600)}`, /S16_4_CTX_OK/);
  await poll(async () => (await meterPercent(page)) >= 3, { timeoutMs: 10000, label: 'meter grows' });
  const before = await meterPercent(page);
  const notices = async () => (await page.locator('main').innerText()).split('manual /compact').length - 1;
  const n0 = await notices();
  await openMoreMenu(page);
  await page.locator('[data-testid="task-context-compact"]').click();
  await poll(async () => (await notices()) === n0 + 1, { timeoutMs: 45000, label: 'compaction finished' });
  await waitTurnIdle(page);
  await poll(async () => (await meterPercent(page)) < before, { timeoutMs: 10000, label: `meter drops below ${before}% after compaction` });
  const after = await meterPercent(page);
  log(`context meter: ${before}% -> ${after}% after compaction`);

  const oldId = await activeTaskId(page);
  await openMoreMenu(page);
  await page.locator('[data-testid="task-context-clear"]').click();
  await poll(async () => (await activeTaskId(page)) && (await activeTaskId(page)) !== oldId, { timeoutMs: 15000, label: 'cleared task opened' });
  const clearedId = await activeTaskId(page);
  assert.equal(await page.locator('[data-testid="transcript-message"]').count(), 0, 'cleared task starts empty');
  await taskRow(page, clearedId).waitFor({ state: 'visible', timeout: 5000 });
  ctx.clearedTaskId = clearedId;
  ctx.clearedFromId = oldId;
  log('Scenario context-session PASS');
}

async function verifyClearedAfterRestart(ctx, page) {
  await taskRow(page, ctx.clearedTaskId).waitFor({ state: 'visible', timeout: 15000 });
  await taskRow(page, ctx.clearedFromId).waitFor({ state: 'visible', timeout: 5000 });
  await openTask(page, ctx.clearedTaskId);
  assert.equal(await page.locator('[data-testid="transcript-message"]').count(), 0, 'empty cleared task reopens empty');
  log('Phase B: empty cleared task kept in the list');
}

const SCENARIOS = [
  { id: 'plan-mode', run: scenarioPlanMode },
  { id: 'goal-mode', run: scenarioGoalMode, verifyAfterRestart: verifyGoalAfterRestart },
  { id: 'diff-review', run: scenarioDiffReview },
  { id: 'palette', run: scenarioPalette },
  { id: 'search-actions', run: scenarioSearchActions },
  { id: 'images', run: scenarioImages, prepare: prepareImages },
  { id: 'parallel', run: scenarioParallel },
  { id: 'settings-truth', run: scenarioSettingsTruth },
  { id: 'context-session', run: scenarioContextSession, verifyAfterRestart: verifyClearedAfterRestart },
  // keep last: it quits the app through the tray
  { id: 'notifications-tray', run: scenarioNotificationsTray },
];

async function main() {
  const shortcutHygiene = startShortcutHygiene('S16-4-E2E');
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
  assert.ok(selected.length > 0, `No scenarios match S16_4_ONLY=${ONLY.join(',')}`);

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

  if (!process.env.S16_4_KEEP_TMP) fs.rmSync(path.join(REPO_ROOT, '.tmp-e2e-s16-4'), { recursive: true, force: true });
  shortcutHygiene.check();
  log(`ALL ${selected.length} SCENARIOS + PHASE B + HYGIENE PASSED (0 errors, clean exit).`);
  for (const f of ctx.shots) log('shot:', f);
}

const SECRET_CANARY = 'sk-s164-canary-DO-NOT-LOG';

main().catch((err) => {
  console.error('[S16-4-E2E] FAILED:', err);
  process.exitCode = 1;
});
