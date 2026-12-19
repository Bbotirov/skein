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

const require = createRequire(import.meta.url);
const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DESKTOP_DIR = path.join(REPO_ROOT, 'ui', 'desktop');
const SHOTS_DIR = path.join(REPO_ROOT, 'docs', 'shots');
const TMP_ROOT = path.join(REPO_ROOT, '.tmp-e2e-s20', `run-${Date.now()}`);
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
      res.end(JSON.stringify({ data: [{ id: 'e2e-mock-model' }, { id: 'ctx-big-model' }] }));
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
          const marker = /S20_[A-Z_]+/.exec(asked)?.[0] ?? 'task';
          const recapText = `- Turn finished\n- S20 recap of ${marker}: answered the request\n- Result: ${marker} done`;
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
        /** Streams `chunks` as separate SSE deltas, `perTick` of them every `gapMs` (S20 perf flood). */
        stream(chunks, gapMs = 1, perTick = 1, usage = estimateUsage(messages)) {
          stats.usageCalls += 1;
          const id = `cmpl-stream-${++callCounter}`;
          let i = 0;
          const next = () => {
            if (i < chunks.length) {
              for (const end = Math.min(chunks.length, i + perTick); i < end; ) {
                const piece = chunks[i++];
                res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000, choices: [{ index: 0, delta: { role: 'assistant', content: piece }, finish_reason: null }] })}\n\n`);
              }
              setTimeout(next, gapMs);
              return;
            }
            res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
            res.write(`data: ${JSON.stringify({ id: `${id}-u`, object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000, choices: [], usage })}\n\n`);
            res.write('data: [DONE]\n\n');
            res.end();
          };
          next();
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
        const markers = [...new Set(JSON.stringify(messages).match(/S20_[A-Z_]+/g) ?? [])];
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
        // Asserted on purpose: the sandboxed HTML preview must not run the fixture's script,
        // and a file changed after its grant answers 409 (the "Reload" path).
        if (/^Blocked script execution in 'skein-preview:\/\/file\/[^']+\/page\.html'/.test(text)) return;
        if (/status of 409 \(Conflict\)/.test(text) && EXPECT_409.active) return;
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



const ONLY = (process.env.S20_ONLY || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const want = (id) => ONLY.length === 0 || ONLY.includes(id);

function log(...args) {
  console.log('[S20-E2E]', ...args);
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

// ===========================================================================
// S20 scenarios
// ===========================================================================

/** Set only while the changed-file (409) path is being exercised. */
const EXPECT_409 = { active: false };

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

async function stubDialog(electronApp, paths) {
  await electronApp.evaluate(({ dialog }, p) => {
    globalThis.__s20Dialog = p;
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: globalThis.__s20Dialog });
  }, paths);
}

// ---------------------------------------------------------------------------
// Fixtures (no network): png, webm (1 s, ffmpeg), pdf, md, ts, html, cmd
// ---------------------------------------------------------------------------
const FIX_DIR = path.join(TMP_ROOT, 'fixtures');

async function buildFixtures(cwd) {
  const { buildPdf, buildPng } = await import(pathToFileURL(path.join(DESKTOP_DIR, 'src', 'qoderBridge', '__tests__', 'docFixtures.mjs')).href);
  fs.mkdirSync(FIX_DIR, { recursive: true });
  const media = path.join(cwd, 'media');
  fs.mkdirSync(media, { recursive: true });
  const f = {
    png: path.join(media, 'shot.png'),
    webm: path.join(media, 'clip.webm'),
    pdf: path.join(media, 'spec.pdf'),
    md: path.join(media, 'notes.md'),
    ts: path.join(media, 'main.ts'),
    html: path.join(media, 'page.html'),
    big: path.join(FIX_DIR, 'big-data.bin'),
    subPng: path.join(media, 'sub-source.png'),
  };
  fs.writeFileSync(f.png, buildPng(320, 200, [88, 150, 214]));
  fs.writeFileSync(f.subPng, buildPng(240, 160, [214, 120, 88]));
  fs.writeFileSync(f.pdf, buildPdf('S20 PDF fixture page'));
  fs.writeFileSync(f.md, '# S20 Notes heading\n\n- first point\n- second point\n\n```ts\nconst x = 1;\n```\n');
  fs.writeFileSync(f.ts, 'export function greet(name: string): string {\n  return `Hello, ${name}`; // S20_CODE_LINE\n}\n');
  fs.writeFileSync(f.html, '<h1>S20 html</h1><script>document.title = "ran"</script>');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=10', '-t', '1', '-c:v', 'libvpx', '-b:v', '200k', f.webm], { windowsHide: true });
  fs.writeFileSync(f.big, '');
  fs.truncateSync(f.big, 21 * 1024 * 1024);
  return f;
}

async function stubSystem(electronApp) {
  await electronApp.evaluate(({ shell, clipboard, dialog }) => {
    globalThis.__s20 = { opened: [], shown: [], clipboard: [], confirm: [], confirmAnswer: 2, saveTo: null, saveDialogs: [], openWith: [], shared: [] };
    // S20-J: Save as answers with the path the test picked; Open with / Share never reach the real system.
    dialog.showSaveDialog = async (...args) => {
      const opts = args.length > 1 ? args[1] : args[0];
      globalThis.__s20.saveDialogs.push(opts?.defaultPath ?? '');
      return globalThis.__s20.saveTo ? { canceled: false, filePath: globalThis.__s20.saveTo } : { canceled: true, filePath: '' };
    };
    const ops = globalThis.__skeinSystemFileOps;
    if (!ops) throw new Error('QODER_E2E system file ops hook missing');
    ops.openWith = async (file) => void globalThis.__s20.openWith.push(file) || '';
    ops.shareFile = async (file) => void globalThis.__s20.shared.push(file) || '';
    shell.openExternal = async (url) => void globalThis.__s20.opened.push(url);
    shell.openPath = async (p) => {
      globalThis.__s20.opened.push(p);
      return '';
    };
    shell.showItemInFolder = (p) => void globalThis.__s20.shown.push(p);
    clipboard.writeText = (t) => void globalThis.__s20.clipboard.push(t);
    dialog.showMessageBox = async (...args) => {
      const opts = args.length > 1 ? args[1] : args[0];
      globalThis.__s20.confirm.push(opts?.message ?? '');
      return { response: globalThis.__s20.confirmAnswer, checkboxChecked: false };
    };
  });
}
const sys = (electronApp) => electronApp.evaluate(() => globalThis.__s20);

/** "Open with ▸ Default app" in the open file menu. */
async function openDefaultFromMenu(page) {
  await page.locator('[data-testid="file-context-menu"] [data-testid="file-menu-open-with"]').click();
  const item = page.locator('[data-testid="file-menu-open-with-submenu"] [data-testid="file-menu-open"]');
  await item.waitFor({ state: 'visible', timeout: 3000 });
  await item.click();
}

async function attachViaDialog(page, electronApp, file, { alt = false } = {}) {
  await stubDialog(electronApp, [file]);
  await page.locator(PLUS).click();
  const item = page.locator('[data-testid="composer-plus-add-file"]');
  await item.waitFor({ state: 'visible', timeout: 3000 });
  await item.click(alt ? { modifiers: ['Alt'] } : undefined);
  const chip = page.locator('[data-testid="composer-attachment-chip"]', { hasText: path.basename(file) });
  await chip.waitFor({ state: 'visible', timeout: 5000 });
  return chip;
}

async function expandToolGroups(page) {
  for (const g of await page.locator('[data-testid="tool-group"][data-expanded="false"]').all()) {
    await g.locator('button').first().click();
  }
}

async function previewName(page) {
  return (await page.locator('[data-testid="preview-name"]').textContent().catch(() => '')) ?? '';
}

async function waitPreview(page, name) {
  await poll(async () => (await previewName(page)) === name, { timeoutMs: 10000, label: `preview of ${name}` });
}

// ---------------------------------------------------------------------------
// Mock routes
// ---------------------------------------------------------------------------
function handleSubagentCall({ body, messages, reply, stats }) {
  const step = messages.filter((m) => m.role === 'tool').length;
  stats.subModels = [...(stats.subModels ?? []), body.model];
  const toolNames = (body.tools ?? []).map((t) => t?.function?.name).filter(Boolean);
  const finish = (summary) => (toolNames.includes('final_output') ? reply.tool('final_output', { summary }) : reply.text(JSON.stringify({ summary })));
  if (step === 0) {
    const dst = path.join(stats.cwd, 'sub-shot.png');
    return setTimeout(() => shellToolCall(body, reply, `copy "${stats.fixtures.subPng}" "${dst}"`), 700);
  }
  return setTimeout(() => finish('Saved sub-shot.png'), 500);
}

MOCK_ROUTES.push((ctx) => {
  const users = ctx.messages.filter((m) => m.role === 'user').map((m) => contentToText(m.content));
  const first = users[0] ?? '';
  if (/^Subagent ID:/.test(first)) {
    if (ctx.toolTurns.length) ctx.stats.subToolText = contentToText(ctx.messages.filter((m) => m.role === 'tool').pop()?.content);
    handleSubagentCall(ctx);
    return true;
  }
  const last = users[users.length - 1] ?? '';
  if (/(^|\n)Subagent \S+ (completed|failed):/.test(last)) {
    ctx.reply.text('S20_SUB_DONE the subagent reported.');
    return true;
  }
  return false;
});

Object.assign(MOCK_HANDLERS, {
  S20_FILES: ({ body, toolTurns, reply, stats }) => {
    if (toolTurns.length === 0) return writeToolCall(body, reply, path.join(stats.cwd, 'out', 'report.md'), '# Report\n\nS20 report body\n');
    reply.text('S20_FILES_DONE report written.');
  },
  S20_RISKY: ({ body, toolTurns, reply, stats }) => {
    if (toolTurns.length === 0) return writeToolCall(body, reply, path.join(stats.cwd, 'out', 'run.cmd'), '@echo S20 risky\n');
    reply.text('S20_RISKY_DONE script written.');
  },
  S20_BYPATH: ({ body, userText, toolTurns, toolText, reply, stats, messages }) => {
    if (toolTurns.length === 0) {
      stats.byPathPrompt = userText;
      stats.byPathRaw = JSON.stringify(messages[messages.length - 1] ?? {});
      return writeToolCall(body, reply, stats.fixtures.big, 'overwrite attempt\n');
    }
    stats.byPathWrite = toolText;
    reply.text('S20_BYPATH_DONE read the manifest.');
  },
  S20_SUB: ({ body, toolTurns, reply, stats }) => {
    if (toolTurns.length === 0) {
      const spec = pickToolSpec(body.tools, ['delegate', 'summon__delegate']);
      stats.delegateProps = spec?.props ?? [];
      const args = { instructions: 'S20_SUB_SHOT Copy the screenshot into the task folder.' };
      if (stats.delegateProps.includes('model')) args.model = 'gemini-mock-flash';
      return reply.tool(spec?.name ?? 'delegate', args);
    }
    reply.text('S20_SUB_STARTED');
  },
  S20_CTX: ({ body, reply, stats }) => {
    stats.ctxModel = body.model;
    reply.text('S20_CTX_DONE big context.');
  },
  S20_STREAM: ({ reply }) => {
    const chunks = Array.from({ length: 2000 }, (_, i) => `w${i} `);
    chunks.push('S20_STREAM_END');
    reply.stream(chunks, 1, 20);
  },
});

// ---------------------------------------------------------------------------
// A: file actions
// ---------------------------------------------------------------------------
async function scenarioFileActions(ctx) {
  const { mainPage: page, electronApp, mock } = ctx;
  log('Scenario file-actions: menu on a tool file chip, copy/relative/reveal/open, confirmation for scripts');
  await startNewMockTask(page);
  await sendAndWait(page, 'S20_FILES write a report', 'S20_FILES_DONE');
  await expandToolGroups(page);
  const chip = page.locator('[data-testid="tool-file-chip"]', { hasText: 'report.md' }).last();
  await chip.waitFor({ state: 'visible', timeout: 10000 });
  const report = path.join(mock.stats.cwd, 'out', 'report.md');
  await chip.click({ button: 'right' });
  const menu = page.locator('[data-testid="file-context-menu"]');
  await menu.waitFor({ state: 'visible', timeout: 3000 });
  for (const id of ['file-menu-preview', 'file-menu-save-as', 'file-menu-add-to-chat', 'file-menu-open-with', 'file-menu-reveal', 'file-menu-copy-path', 'file-menu-copy-relative', 'file-menu-share']) {
    assert.equal(await menu.locator(`[data-testid="${id}"]`).count(), 1, `${id} in the menu`);
  }
  await shot(page, 'S20-01-file-menu.png');
  ctx.shots.push('S20-01-file-menu.png');
  await menu.locator('[data-testid="file-menu-copy-path"]').click();
  await chip.click({ button: 'right' });
  await menu.locator('[data-testid="file-menu-copy-relative"]').click();
  await chip.click({ button: 'right' });
  await menu.locator('[data-testid="file-menu-reveal"]').click();
  await chip.click({ button: 'right' });
  await openDefaultFromMenu(page);
  await poll(async () => (await sys(electronApp)).opened.length === 1, { timeoutMs: 5000, label: 'open called' });
  const s = await sys(electronApp);
  assert.equal(path.resolve(s.clipboard[0]).toLowerCase(), path.resolve(report).toLowerCase(), 'Copy path');
  assert.equal(s.clipboard[1], 'out/report.md', 'Copy relative path');
  assert.equal(path.resolve(s.shown[0]).toLowerCase(), path.resolve(report).toLowerCase(), 'Show in folder');
  assert.equal(s.confirm.length, 0, 'a Markdown file opens without a confirmation');

  await chip.click({ button: 'right' });
  await menu.locator('[data-testid="file-menu-preview"]').click();
  await waitPreview(page, 'report.md');
  await page.keyboard.press('Escape');
  await poll(async () => (await page.locator('[data-testid="preview-panel"]').count()) === 0, { timeoutMs: 3000, label: 'Esc closes preview' });

  await sendAndWait(page, 'S20_RISKY write a script', 'S20_RISKY_DONE');
  await expandToolGroups(page);
  const risky = page.locator('[data-testid="tool-file-chip"]', { hasText: 'run.cmd' }).last();
  await risky.click({ button: 'right' });
  await openDefaultFromMenu(page);
  await poll(async () => (await sys(electronApp)).confirm.length === 1, { timeoutMs: 5000, label: 'confirmation shown for .cmd' });
  await sleep(300);
  assert.equal((await sys(electronApp)).opened.length, 1, 'Cancel keeps the script closed');
  await electronApp.evaluate(() => {
    globalThis.__s20.confirmAnswer = 0;
  });
  await risky.click({ button: 'right' });
  await openDefaultFromMenu(page);
  await poll(async () => (await sys(electronApp)).opened.some((p) => p.endsWith('run.cmd')), { timeoutMs: 5000, label: 'Open after confirming' });

  const sid = await activeTaskId(page);
  const outside = await page.evaluate((id) => window.qoder.preview.fileAction(id, 'C:\\Windows\\win.ini', 'copyPath'), sid);
  assert.equal(outside.ok, false, 'a path the task does not show is refused');
  const rel = await page.evaluate((id) => window.qoder.preview.fileAction(id, 'out/report.md', 'open'), sid);
  assert.equal(rel.ok, false, 'relative paths are refused');
  log('Scenario file-actions PASS');
}

// ---------------------------------------------------------------------------
// B: attachments by path
// ---------------------------------------------------------------------------
async function scenarioAttachmentsPath(ctx) {
  const { mainPage: page, electronApp, mock } = ctx;
  const fx = mock.stats.fixtures;
  log('Scenario attachments-path: >20 MiB goes by path, Alt forces by path, write refused');
  await startNewMockTask(page);
  const bigChip = await attachViaDialog(page, electronApp, fx.big);
  assert.equal(await bigChip.locator('[data-testid="composer-attachment-by-path"]').count(), 1, '21 MiB file is attached by path');
  const pngChip = await attachViaDialog(page, electronApp, fx.png, { alt: true });
  assert.equal(await pngChip.locator('[data-testid="composer-attachment-by-path"]').count(), 1, 'Alt forces by path');
  await shot(page, 'S20-02-attach-by-path.png');
  ctx.shots.push('S20-02-attach-by-path.png');
  await sendAndWait(page, 'S20_BYPATH use the big file', 'S20_BYPATH_DONE', 60000);
  const prompt = mock.stats.byPathPrompt;
  const size = fs.statSync(fx.big).size;
  assert.match(prompt, /by path/i, 'manifest heading');
  assert.ok(prompt.includes(fx.big) && prompt.includes(`${size} bytes`), `manifest has path and size:\n${prompt}`);
  assert.ok(prompt.includes(fx.png), 'png listed by path');
  assert.ok(!/image_url|data:image/.test(mock.stats.byPathRaw), 'no inline image content for the by-path png');
  assert.match(mock.stats.byPathWrite, /read-only|only inside the task folder|denied|not allowed/i, `write to the by-path file refused: ${mock.stats.byPathWrite}`);
  assert.equal(fs.statSync(fx.big).size, size, 'big file untouched');
  // Big binary renders as a FileCard with the "by path" badge; since S21.2 P3 a by-path image renders as a preview image tile.
  await poll(async () => (await page.locator('[data-testid="user-attachment-by-path"]').count()) === 1
    && (await page.locator('[data-testid="user-attachment-image"]').count()) === 1, { timeoutMs: 5000, label: 'by-path chips in the message' });
  ctx.byPathTask = await activeTaskId(page);
  log('Scenario attachments-path PASS');
}

async function verifyAttachmentsPathAfterRestart(ctx, page) {
  if (!ctx.byPathTask) return;
  await page.locator(`[data-testid="sidebar-task-${ctx.byPathTask}"]`).click();
  try {
    // big-data.bin is a FileCard (user-attachment); the by-path image renders as a preview image tile since S21.2 P3.
    await poll(async () => (await page.locator('[data-testid="user-attachment"]').count()) >= 1
      && (await page.locator('[data-testid="user-attachment-image"]').count()) >= 1, { timeoutMs: 30000, label: 'attachments after restart' });
  } catch (err) {
    await page.screenshot({ path: path.join(REPO_ROOT, '_tmp-s20-restart-fail.png') });
    log('restart transcript:', (await page.locator('[data-testid="transcript-message"]').allInnerTexts()).join(' | ').slice(0, 800));
    throw err;
  }
  ctx.byPathAfterRestart = await page.locator('[data-testid="user-attachment-by-path"]').count();
  log('by-path chips after restart:', ctx.byPathAfterRestart);
}

// ---------------------------------------------------------------------------
// C: preview panel
// ---------------------------------------------------------------------------
async function openFromChip(page, electronApp, file) {
  const chip = await attachViaDialog(page, electronApp, file);
  // Since S21.2 P3 a composer attachment tile opens the lightbox; Preview opens from the lightbox action.
  await chip.locator('[data-testid="composer-attachment-name"]').click();
  await page.locator('[data-testid="attachment-lightbox"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="lightbox-open-preview"]').click();
  await page.locator('[data-testid="attachment-lightbox"]').waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined);
  await waitPreview(page, path.basename(file));
}

async function scenarioPreviewImage(ctx) {
  const { mainPage: page, electronApp, mock } = ctx;
  log('Scenario preview-image: wheel zoom and drag');
  await startNewMockTask(page);
  await openFromChip(page, electronApp, mock.stats.fixtures.png);
  const img = page.locator('[data-testid="preview-image"]');
  await poll(async () => (await img.evaluate((el) => el.naturalWidth)) === 320, { timeoutMs: 8000, label: 'image decoded from skein-preview://' });
  assert.match(await img.getAttribute('src'), /^skein-preview:\/\/file\//, 'served on the preview scheme');
  const box = page.locator('[data-testid="preview-image-box"]');
  const bb = await box.boundingBox();
  await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -240);
  await poll(async () => Number(await box.getAttribute('data-scale')) > 1.2, { timeoutMs: 3000, label: 'zoomed in' });
  const before = await img.evaluate((el) => getComputedStyle(el).transform);
  await page.mouse.down();
  await page.mouse.move(bb.x + bb.width / 2 + 60, bb.y + bb.height / 2 + 30, { steps: 5 });
  await page.mouse.up();
  const after = await img.evaluate((el) => getComputedStyle(el).transform);
  assert.notEqual(after, before, 'drag pans the image');
  assert.match(await page.locator('[data-testid="preview-size"]').innerText(), /KB|B/);
  await shot(page, 'S20-03-preview-image.png');
  ctx.shots.push('S20-03-preview-image.png');
  log('Scenario preview-image PASS');
}

async function scenarioPreviewVideo(ctx) {
  const { mainPage: page, electronApp, mock } = ctx;
  log('Scenario preview-video: webm plays and seeks (range requests)');
  await openFromChip(page, electronApp, mock.stats.fixtures.webm);
  const video = page.locator('[data-testid="preview-video"]');
  await poll(async () => (await video.evaluate((v) => v.readyState)) >= 1, { timeoutMs: 10000, label: 'video metadata' });
  const duration = await video.evaluate((v) => v.duration);
  assert.ok(duration > 0.5 && duration < 2, `1 s clip, got ${duration}`);
  const seeked = await video.evaluate(
    (v) =>
      new Promise((resolve) => {
        v.addEventListener('seeked', () => resolve(v.currentTime), { once: true });
        v.currentTime = 0.6;
        setTimeout(() => resolve(-1), 5000);
      }),
  );
  assert.ok(seeked > 0.4, `seek works, currentTime ${seeked}`);
  await shot(page, 'S20-04-preview-video.png');
  ctx.shots.push('S20-04-preview-video.png');
  log('Scenario preview-video PASS');
}

async function scenarioPreviewDocs(ctx) {
  const { mainPage: page, electronApp, mock } = ctx;
  const fx = mock.stats.fixtures;
  log('Scenario preview-pdf-md-code: PDF, Markdown, code with copy, sandboxed HTML');
  await openFromChip(page, electronApp, fx.pdf);
  const pdf = page.locator('[data-testid="preview-pdf"]');
  const pdfUrl = await pdf.getAttribute('src');
  assert.match(pdfUrl, /^skein-preview:\/\//);
  const head = await page.evaluate(async (u) => {
    const r = await fetch(u, { method: 'HEAD' });
    return { status: r.status, type: r.headers.get('content-type') };
  }, pdfUrl);
  assert.deepEqual(head, { status: 200, type: 'application/pdf' });
  await sleep(1500);
  await shot(page, 'S20-05b-preview-pdf.png');
  ctx.shots.push('S20-05b-preview-pdf.png');

  await openFromChip(page, electronApp, fx.md);
  await poll(async () => (await page.locator('[data-testid="preview-markdown"]').innerText().catch(() => '')).includes('S20 Notes heading'), { timeoutMs: 5000, label: 'markdown rendered' });

  await openFromChip(page, electronApp, fx.html);
  const frame = page.locator('[data-testid="preview-html"]');
  assert.equal(await frame.getAttribute('sandbox'), '', 'HTML iframe fully sandboxed');
  const csp = await page.evaluate(async (u) => (await fetch(u)).headers.get('content-security-policy'), await frame.getAttribute('src'));
  assert.ok(csp.includes("default-src 'none'") && csp.includes('sandbox') && !csp.includes('script-src'), `html CSP: ${csp}`);

  await openFromChip(page, electronApp, fx.ts);
  const code = page.locator('[data-testid="preview-code"]');
  await poll(async () => (await code.getAttribute('data-language')) === 'typescript', { timeoutMs: 5000, label: 'code language' });
  await poll(async () => (await code.innerText()).includes('S20_CODE_LINE'), { timeoutMs: 5000, label: 'code text' });
  await poll(async () => (await code.locator('[data-highlighted="true"]').count()) === 1, { timeoutMs: 8000, label: 'Shiki highlight' });
  await shot(page, 'S20-05-preview-pdf-code.png');
  ctx.shots.push('S20-05-preview-pdf-code.png');

  // A file changed after it was opened is refused (409) and offers Reload.
  await page.locator('[data-testid="preview-tab"]', { hasText: 'notes.md' }).click();
  fs.appendFileSync(fx.md, '\nchanged after open\n');
  EXPECT_409.active = true;
  await page.locator('[data-testid="preview-tab"]', { hasText: 'main.ts' }).click();
  await page.locator('[data-testid="preview-tab"]', { hasText: 'notes.md' }).click();
  await poll(async () => (await page.locator('[data-testid="preview-error"]').count()) === 1, { timeoutMs: 5000, label: 'changed-file notice' });
  await page.locator('[data-testid="preview-error"] button').first().click();
  await poll(async () => (await page.locator('[data-testid="preview-markdown"]').innerText().catch(() => '')).includes('changed after open'), { timeoutMs: 5000, label: 'reloaded' });
  EXPECT_409.active = false;
  log('Scenario preview-pdf-md-code PASS');
}

async function scenarioPreviewTabsEsc(ctx) {
  const { mainPage: page, electronApp } = ctx;
  log('Scenario preview-tabs-esc: 5 tabs max, Esc returns focus, collapses under 1400 px, Workspace files double-click');
  const tabs = page.locator('[data-testid="preview-tab"]');
  assert.equal(await tabs.count(), 5, `png, webm, pdf, md, html, ts opened → 5 tabs kept, got ${await tabs.count()}`);
  assert.equal(await tabs.filter({ hasText: 'shot.png' }).count(), 0, 'the oldest tab was dropped');
  await shot(page, 'S20-06-preview-tabs.png');
  ctx.shots.push('S20-06-preview-tabs.png');
  await tabs.filter({ hasText: 'main.ts' }).locator('[data-testid="preview-tab-close"]').click();
  assert.equal(await tabs.count(), 4, 'close one tab');

  const chipName = page.locator('[data-testid="composer-attachment-name"]').first();
  await chipName.click();
  await page.locator('[data-testid="lightbox-open-preview"]').click();
  await page.locator('[data-testid="preview-panel"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.keyboard.press('Escape');
  await poll(async () => (await page.locator('[data-testid="preview-panel"]').count()) === 0, { timeoutMs: 3000, label: 'Esc closes the panel' });
  const focusedTestId = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.tagName ?? '');
  assert.ok(['composer-attachment-chip', 'composer-attachment-name'].includes(focusedTestId), `focus returns to the attachment tile (got ${focusedTestId})`);

  await page.locator('[data-testid="titlebar-files-btn"]').click();
  const row = page.locator('[data-testid="files-row"][data-rel="media"]');
  await row.waitFor({ state: 'visible', timeout: 5000 });
  await row.click();
  const pngRow = page.locator('[data-testid="files-row"][data-rel="media/shot.png"]');
  await pngRow.waitFor({ state: 'visible', timeout: 5000 });
  await pngRow.dblclick();
  await waitPreview(page, 'shot.png');
  await pngRow.click({ button: 'right' });
  await page.locator('[data-testid="file-menu-copy-relative"]').click();
  assert.equal((await sys(electronApp)).clipboard.at(-1), 'media/shot.png', 'Workspace files: copy relative path');
  await page.locator('[data-testid="files-close"]').click();

  // Under 1400 px the preview is an icon; the panel floats next to it and the icon toggles it.
  await setMainWidth(electronApp, 1200);
  const icon = page.locator('[data-testid="preview-collapsed-btn"]');
  await icon.waitFor({ state: 'visible', timeout: 5000 });
  const panel = page.locator('[data-testid="preview-panel"]');
  if ((await icon.getAttribute('aria-expanded')) === 'true') {
    assert.equal(await panel.getAttribute('data-floating'), 'true', 'floating panel in a narrow window');
    await icon.click();
    await poll(async () => (await panel.count()) === 0, { timeoutMs: 3000, label: 'icon hides the floating panel' });
  }
  await icon.click();
  await panel.waitFor({ state: 'visible', timeout: 3000 });
  assert.equal(await panel.getAttribute('data-floating'), 'true');
  await shot(page, 'S20-06b-preview-collapsed.png');
  ctx.shots.push('S20-06b-preview-collapsed.png');
  await page.keyboard.press('Escape');
  await poll(async () => (await page.locator('[data-testid="preview-collapsed-btn"]').count()) === 0, { timeoutMs: 3000, label: 'Esc closes the preview' });
  await setMainWidth(electronApp, 1520);
  log('Scenario preview-tabs-esc PASS');
}

async function setMainWidth(electronApp, width) {
  await electronApp.evaluate(async ({ BrowserWindow }, w) => {
    const wins = BrowserWindow.getAllWindows().filter((x) => !x.isDestroyed());
    const win =
      wins.find((x) => /\/index\.html/.test(x.webContents.getURL()) && !/surface=/.test(x.webContents.getURL())) ??
      wins.find((x) => x.getBounds().width > 600);
    if (!win) return;
    const b = win.getBounds();
    win.setBounds({ ...b, width: w });
    await new Promise((r) => setTimeout(r, 250));
    await win.webContents.executeJavaScript("window.dispatchEvent(new Event('resize'))").catch(() => undefined);
  }, width);
  await sleep(400);
}

async function verifyPreviewAfterRestart(ctx, page) {
  assert.equal(await page.locator('[data-testid="preview-panel"]').count(), 0, 'preview tabs are not restored after restart (by design)');
  assert.equal(await page.locator('[data-testid="preview-collapsed-btn"]').count(), 0);
}

// ---------------------------------------------------------------------------
// D/E: subagent model badges and thumbnails
// ---------------------------------------------------------------------------
async function scenarioSubagentBadges(ctx) {
  const { mainPage: page, mock } = ctx;
  log('Scenario subagent-badges: actual model, ≠ / inherited, Task feed, image thumbnail');
  await startNewMockTask(page);
  await sendPromptFromComposer(page, 'S20_SUB delegate the screenshot');
  const card = page.locator('[data-testid="subagent-card"]').first();
  await card.waitFor({ state: 'visible', timeout: 30000 });
  await poll(async () => (await card.getAttribute('data-status')) === 'completed', { timeoutMs: 90000, label: 'subagent completed' });
  await waitTurnIdle(page, 60000);
  const badge = card.locator('[data-testid="subagent-model"]');
  await poll(async () => (await badge.getAttribute('data-source')) === 'actual', { timeoutMs: 15000, label: 'model from the session export' });
  const model = await badge.getAttribute('data-model');
  const overridden = mock.stats.delegateProps.includes('model');
  log('delegate props', mock.stats.delegateProps.join(','), '→ subagent model', model, 'requests', [...new Set(mock.stats.subModels)].join(','));
  if (overridden && model === 'gemini-mock-flash') {
    assert.equal(await badge.getAttribute('data-differs'), 'true', '≠ for another family');
    assert.equal(await badge.locator('[data-testid="subagent-model-differs"]').innerText(), '≠');
    ctx.badgeMode = 'differs';
  } else {
    assert.equal(model, 'e2e-mock-model', 'subagent runs on the parent model');
    assert.equal(await badge.getAttribute('data-inherited'), 'true', 'inherited from the parent');
    assert.equal(await badge.getAttribute('data-differs'), 'false');
    ctx.badgeMode = 'inherited';
  }
  const feed = page.locator('[data-testid="right-dock-subagent-model"]').first();
  await feed.waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await feed.getAttribute('data-model'), model, 'Task feed shows the same model');
  await card.scrollIntoViewIfNeeded();
  await shot(page, 'S20-07-subagent-badges.png');
  ctx.shots.push('S20-07-subagent-badges.png');

  log('subagent tool output:', String(mock.stats.subToolText ?? '').slice(0, 200));
  assert.ok(fs.existsSync(path.join(mock.stats.cwd, 'sub-shot.png')), 'the subagent copied the image');
  const thumb = card.locator('[data-testid="subagent-thumb"][data-path$="sub-shot.png"]').first();
  await thumb.waitFor({ state: 'visible', timeout: 15000 });
  await poll(async () => (await thumb.getAttribute('data-loaded')) === 'true', { timeoutMs: 8000, label: 'thumbnail loaded' });
  await poll(async () => (await thumb.locator('img').evaluate((i) => i.naturalWidth)) === 240, { timeoutMs: 5000, label: 'thumbnail decoded' });
  await thumb.hover();
  await sleep(300);
  const scale = await thumb.locator('img').evaluate((i) => getComputedStyle(i).transform);
  assert.notEqual(scale, 'none', 'hover enlarges');
  await shot(page, 'S20-08-subagent-thumb.png');
  ctx.shots.push('S20-08-subagent-thumb.png');
  await thumb.click();
  await waitPreview(page, 'sub-shot.png');
  await page.keyboard.press('Escape');
  await poll(async () => (await page.locator('[data-testid="preview-panel"]').count()) === 0, { timeoutMs: 3000, label: 'Esc closes preview' });
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-testid')), 'subagent-thumb', 'Esc returns focus to the thumbnail');
  log('Scenario subagent-badges PASS', ctx.badgeMode);
}

// ---------------------------------------------------------------------------
// I: context window of an added model
// ---------------------------------------------------------------------------
function customProviderFor(modelName) {
  const dir = path.join(GOOSE_ROOT, 'config', 'custom_providers');
  for (const f of fs.readdirSync(dir)) {
    const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const m = (j.models ?? []).find((x) => x.name === modelName);
    if (m) return { file: f, model: m };
  }
  return null;
}

async function openSettingsModels(page) {
  await page.keyboard.press('Escape').catch(() => undefined);
  await page.locator('button[aria-label="Profile & Settings"]').click();
  await page.locator('.menu-popup button', { hasText: 'Settings' }).click();
  await page.locator('[data-testid="settings-nav-models"]').click();
  await page.locator('[data-testid="settings-page-models"]').waitFor({ state: 'visible', timeout: 5000 });
}

async function scenarioContextWindow(ctx) {
  const { mainPage: page, mock } = ctx;
  log('Scenario context-window: Add model with 400k → context_limit 400000 → popover 400k / ≈320k');
  await openSettingsModels(page);
  await page.locator('[data-testid="settings-add-model"]').click();
  const modal = page.locator('[data-testid="add-model-modal"]');
  await modal.waitFor({ state: 'visible', timeout: 5000 });
  await modal.locator('[data-testid="add-model-base-url"]').fill(mock.baseUrl);
  await modal.locator('[data-testid="add-model-api-key"]').fill('sk-s20-local-mock');
  await modal.locator('[data-testid="add-model-connect"]').click();
  const list = modal.locator('[data-testid="add-model-list"]');
  await list.waitFor({ state: 'visible', timeout: 20000 });
  await list.locator('[data-testid="add-model-option"]', { hasText: 'ctx-big-model' }).first().click();
  await modal.locator('[data-testid="add-model-context-select"]').selectOption('400000');
  assert.match(await modal.locator('[data-testid="add-model-context-hint"]').innerText(), /320k/);
  await modal.locator('[data-testid="add-model-save"]').click();
  await modal.waitFor({ state: 'hidden', timeout: 20000 });
  await poll(() => customProviderFor('ctx-big-model')?.model.context_limit === 400000, { timeoutMs: 10000, label: 'context_limit 400000 in the provider file' });
  await backToApp(page);

  await startNewMockTask(page);
  await page.locator('[data-testid="composer-model-btn"]').click();
  await page.locator('.menu-popup .menu-item', { hasText: 'ctx-big-model' }).first().click();
  await sendAndWait(page, 'S20_CTX hello', 'S20_CTX_DONE');
  assert.equal(mock.stats.ctxModel, 'ctx-big-model', 'turn ran on the added model');
  await page.locator('[data-testid="context-meter"]').click();
  const win = page.locator('[data-testid="context-popover-window"]');
  await win.waitFor({ state: 'visible', timeout: 5000 });
  await poll(async () => (await win.getAttribute('data-window')) === '400000', { timeoutMs: 10000, label: 'popover window 400k' });
  const text = await win.innerText();
  assert.ok(text.includes('400k') && text.includes('320k'), `popover: ${text}`);
  await shot(page, 'S20-09-context-window.png');
  ctx.shots.push('S20-09-context-window.png');
  await page.keyboard.press('Escape');
  log('Scenario context-window PASS');
}

async function verifyContextWindowAfterRestart(ctx, page) {
  assert.equal(customProviderFor('ctx-big-model')?.model.context_limit, 400000, 'context_limit kept');
  const s = await page.evaluate(() => window.qoder.settings.get());
  const m = s.model.customModels.find((x) => x.model === 'ctx-big-model');
  assert.equal(m?.contextWindow, 400000, 'CustomModelConfig.contextWindow kept');
}

// ---------------------------------------------------------------------------
// J: file card + full file menu, Preview toolbar
// ---------------------------------------------------------------------------
async function clearComposerAttachments(page) {
  for (let i = 0; i < 20; i++) {
    const rm = page.locator('[data-testid="composer-attachment-remove"]').first();
    if ((await rm.count()) === 0) return;
    await rm.click();
  }
}

const focusedTestId = (page) => page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? '');

async function scenarioFileCardMenu(ctx) {
  const { mainPage: page, electronApp, mock } = ctx;
  const fx = mock.stats.fixtures;
  log('Scenario file-card-menu: card look, full menu, keyboard, Preview, Copy path, Add to chat, Save as, Open with, Share, Esc/outside');
  await startNewMockTask(page);
  await clearComposerAttachments(page);
  await attachViaDialog(page, electronApp, fx.md);
  await sendAndWait(page, 'S20 card please', 'S16_3_MOCK_OK');
  const card = page.locator('[data-testid="user-attachment"]', { hasText: 'notes.md' }).last();
  await card.waitFor({ state: 'visible', timeout: 5000 });

  // Look: rounded, bordered, soft shadow, type tile with its colour, "TYPE · size".
  const look = await card.evaluate((el) => {
    const cs = getComputedStyle(el);
    const tile = el.querySelector('[data-testid="file-tile"]');
    return {
      radius: parseFloat(cs.borderTopLeftRadius),
      border: cs.borderTopWidth,
      shadow: cs.boxShadow,
      tile: tile ? { w: tile.getBoundingClientRect().width, tone: tile.getAttribute('data-tone') } : null,
      meta: el.querySelector('.file-card-meta')?.textContent ?? '',
    };
  });
  assert.ok(look.radius >= 10 && look.radius <= 14, `card radius 10–14 px, got ${look.radius}`);
  // 1 CSS px; the computed value follows the window zoom (0.8px at 125 % scaling).
  assert.ok(parseFloat(look.border) > 0 && parseFloat(look.border) <= 1, `card border 1px, got ${look.border}`);
  assert.notEqual(look.shadow, 'none', 'card has a soft shadow');
  assert.ok(look.tile && look.tile.w >= 36 && look.tile.w <= 40, `type tile 36–40 px, got ${JSON.stringify(look.tile)}`);
  assert.match(look.meta, /^MD · \d/, `"TYPE · size" line, got ${look.meta}`);
  const restBg = await card.evaluate((el) => getComputedStyle(el).backgroundColor);
  await card.hover();
  await sleep(250);
  assert.notEqual(await card.evaluate((el) => getComputedStyle(el).backgroundColor), restBg, 'hover highlights the card');
  assert.equal(await card.locator('[data-testid="file-card-preview"]').evaluate((el) => getComputedStyle(el).opacity), '1', 'hover reveals Preview');

  // The "…" menu: groups and every item, as in the reference.
  await card.locator('[data-testid="file-card-more"]').click();
  const menu = page.locator('[data-testid="file-context-menu"]');
  await menu.waitFor({ state: 'visible', timeout: 3000 });
  const order = await menu.evaluate((el) => Array.from(el.children).map((c) => c.getAttribute('data-testid') || c.getAttribute('role')));
  assert.deepEqual(
    order,
    ['file-menu-preview', 'file-menu-save-as', 'file-menu-add-to-chat', 'file-menu-open-with', 'separator', 'file-menu-reveal', 'file-menu-copy-path', 'file-menu-copy-relative', 'separator', 'file-menu-share'],
    'menu order and groups',
  );
  assert.equal(await focusedTestId(page), 'file-menu-preview', 'the menu takes focus on its first item');
  await page.keyboard.press('ArrowDown');
  assert.equal(await focusedTestId(page), 'file-menu-save-as', 'ArrowDown');
  await page.keyboard.press('End');
  assert.equal(await focusedTestId(page), 'file-menu-share', 'End');
  await page.locator('[data-testid="file-menu-open-with"]').hover();
  const sub = page.locator('[data-testid="file-menu-open-with-submenu"]');
  await sub.waitFor({ state: 'visible', timeout: 3000 });
  assert.equal(await sub.locator('[role="menuitem"]').count(), 2, 'Open with ▸ Default app, Choose another app…');
  await shot(page, 'S20-10-file-card-menu.png');
  ctx.shots.push('S20-10-file-card-menu.png');
  // Keyboard into and out of the submenu, then Esc closes and focus goes back to "…".
  await page.locator('[data-testid="file-menu-open-with"]').focus();
  await page.keyboard.press('ArrowRight');
  await poll(async () => (await focusedTestId(page)) === 'file-menu-open', { timeoutMs: 2000, label: 'ArrowRight opens the submenu' });
  await page.keyboard.press('ArrowLeft');
  assert.equal(await focusedTestId(page), 'file-menu-open-with', 'ArrowLeft back to the parent');
  await page.keyboard.press('Escape');
  await poll(async () => (await menu.count()) === 0, { timeoutMs: 2000, label: 'Esc closes the menu' });
  assert.equal(await focusedTestId(page), 'file-card-more', 'focus returns to "…"');
  assert.equal(await page.locator('[data-testid="preview-panel"]').count(), 0, 'Esc on the menu does not touch the Preview');

  // Outside click closes.
  await card.locator('[data-testid="file-card-more"]').click();
  await menu.waitFor({ state: 'visible', timeout: 3000 });
  await page.mouse.click(8, 300);
  await poll(async () => (await menu.count()) === 0, { timeoutMs: 2000, label: 'outside click closes the menu' });

  // Shift+F10 on the focused card opens it too.
  await card.focus();
  await page.keyboard.press('Shift+F10');
  await menu.waitFor({ state: 'visible', timeout: 3000 });
  await menu.locator('[data-testid="file-menu-copy-path"]').click();
  await poll(async () => (await sys(electronApp)).clipboard.at(-1)?.toLowerCase() === path.resolve(fx.md).toLowerCase(), { timeoutMs: 3000, label: 'Copy absolute path' });

  // Add to chat: a by-path chip in the composer, nothing sent.
  const sentBefore = await page.locator('[data-testid="transcript-message"]').count();
  await card.locator('[data-testid="file-card-more"]').click();
  await menu.locator('[data-testid="file-menu-add-to-chat"]').click();
  const chip = page.locator('[data-testid="composer-attachment-chip"]', { hasText: 'notes.md' });
  await chip.waitFor({ state: 'visible', timeout: 3000 });
  assert.equal(await chip.locator('[data-testid="composer-attachment-by-path"]').count(), 1, 'added as a by-path link');
  await sleep(500);
  assert.equal(await page.locator('[data-testid="transcript-message"]').count(), sentBefore, 'Add to chat sends nothing');
  await clearComposerAttachments(page);

  // Save as: native dialog (stubbed) and a real copy.
  const saveTo = path.join(FIX_DIR, 'notes-copy.md');
  fs.rmSync(saveTo, { force: true });
  await electronApp.evaluate((_e, p) => {
    globalThis.__s20.saveTo = p;
  }, saveTo);
  await card.locator('[data-testid="file-card-more"]').click();
  await menu.locator('[data-testid="file-menu-save-as"]').click();
  await poll(async () => fs.existsSync(saveTo), { timeoutMs: 5000, label: 'Save as wrote the copy' });
  assert.equal(fs.readFileSync(saveTo, 'utf8'), fs.readFileSync(fx.md, 'utf8'), 'the copy has the same content');
  assert.match((await sys(electronApp)).saveDialogs.at(-1), /notes\.md$/, 'the dialog suggests the file name');

  // Open with ▸ Choose another app…, Share…
  await card.locator('[data-testid="file-card-more"]').click();
  await page.locator('[data-testid="file-menu-open-with"]').click();
  await page.locator('[data-testid="file-menu-open-chooser"]').click();
  await card.locator('[data-testid="file-card-more"]').click();
  await menu.locator('[data-testid="file-menu-share"]').click();
  await poll(async () => {
    const st = await sys(electronApp);
    return st.openWith.length === 1 && st.shared.length === 1;
  }, { timeoutMs: 3000, label: 'Open with and Share reached the system' });

  // Preview in right sidebar.
  await card.locator('[data-testid="file-card-more"]').click();
  await menu.locator('[data-testid="file-menu-preview"]').click();
  await waitPreview(page, 'notes.md');
  await page.keyboard.press('Escape');
  await poll(async () => (await page.locator('[data-testid="preview-panel"]').count()) === 0, { timeoutMs: 3000, label: 'Esc closes preview' });

  log('Scenario file-card-menu PASS');
}

async function scenarioPreviewToolbar(ctx) {
  const { mainPage: page, electronApp, mock } = ctx;
  const fx = mock.stats.fixtures;
  log('Scenario preview-toolbar: image zoom/rotate/fit, code wrap/lines, markdown TOC, PDF pages, overflow, tabs');
  await startNewMockTask(page);
  await clearComposerAttachments(page);
  await openFromChip(page, electronApp, fx.png);
  const toolbar = page.locator('[data-testid="preview-toolbar"]');
  await toolbar.waitFor({ state: 'visible', timeout: 5000 });
  const box = page.locator('[data-testid="preview-image-box"]');
  await poll(async () => (await page.locator('[data-testid="preview-dimensions"]').innerText().catch(() => '')).includes('320 × 200'), { timeoutMs: 5000, label: 'image dimensions' });
  await page.locator('[data-testid="preview-zoom-in"]').click();
  await page.locator('[data-testid="preview-zoom-in"]').click();
  assert.ok(Number(await box.getAttribute('data-scale')) > 1.5, 'zoom in');
  await page.locator('[data-testid="preview-zoom-out"]').click();
  assert.ok(Math.abs(Number(await box.getAttribute('data-scale')) - 1.25) < 0.01, 'zoom out');
  await page.locator('[data-testid="preview-zoom-actual"]').click();
  await poll(async () => (await page.locator('[data-testid="preview-zoom-level"]').innerText()) === '100%', { timeoutMs: 2000, label: '1:1 shows 100%' });
  await page.locator('[data-testid="preview-rotate"]').click();
  assert.equal(await box.getAttribute('data-rotation'), '90', 'rotate 90°');
  // Shortcuts while the panel has focus.
  await page.locator('[data-testid="preview-rotate"]').focus();
  await page.keyboard.press('0');
  assert.equal(Number(await box.getAttribute('data-scale')), 1, '0 fits');
  await page.keyboard.press('r');
  assert.equal(await box.getAttribute('data-rotation'), '180', 'R rotates');
  for (const id of ['preview-zoom-in', 'preview-zoom-out', 'preview-zoom-fit', 'preview-zoom-actual', 'preview-rotate']) {
    assert.ok((await page.locator(`[data-testid="${id}"]`).getAttribute('title'))?.length > 2, `${id} has a tooltip`);
  }
  await shot(page, 'S20-11-preview-toolbar.png');
  ctx.shots.push('S20-11-preview-toolbar.png');

  // Code: wrap and line numbers.
  await openFromChip(page, electronApp, fx.ts);
  const code = page.locator('[data-testid="preview-code"]');
  await code.waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await code.getAttribute('data-line-numbers'), 'true', 'line numbers on by default');
  await page.locator('[data-testid="preview-wrap"]').click();
  assert.equal(await code.getAttribute('data-wrap'), 'true', 'wrap toggles');
  await page.locator('[data-testid="preview-line-numbers"]').click();
  assert.equal(await code.getAttribute('data-line-numbers'), 'false', 'line numbers toggle');
  await page.locator('[data-testid="preview-copy-content"]').click();
  await poll(async () => ((await sys(electronApp)).clipboard.at(-1) ?? '').includes('S20_CODE_LINE'), { timeoutMs: 3000, label: 'Copy content' });

  // Markdown: contents and source.
  await openFromChip(page, electronApp, fx.md);
  await page.locator('[data-testid="preview-markdown"]').waitFor({ state: 'visible', timeout: 5000 });
  const toc = page.locator('[data-testid="preview-toc"] button');
  assert.ok((await toc.count()) >= 1, 'Markdown contents list');
  await page.locator('[data-testid="preview-md-source"]').click();
  await page.locator('[data-testid="preview-code"][data-language="markdown"]').waitFor({ state: 'visible', timeout: 3000 });
  await page.locator('[data-testid="preview-md-source"]').click();

  // PDF: pages and zoom through the viewer parameters.
  await openFromChip(page, electronApp, fx.pdf);
  await poll(async () => /\/ \d+/.test(await page.locator('[data-testid="preview-pdf-pages"]').innerText()), { timeoutMs: 5000, label: 'PDF page count' });
  await page.locator('[data-testid="preview-pdf-zoom-in"]').click();
  assert.match(await page.locator('[data-testid="preview-pdf"]').getAttribute('src'), /#page=1&zoom=125$/, 'zoom goes to the viewer');
  await page.locator('[data-testid="preview-pdf-fit"]').click();
  assert.match(await page.locator('[data-testid="preview-pdf"]').getAttribute('src'), /#page=1&view=FitH$/, 'fit width');

  // Overflow: every item, then Close others / Close all.
  await page.locator('[data-testid="preview-more"]').click();
  const over = page.locator('[data-testid="preview-overflow-menu"]');
  await over.waitFor({ state: 'visible', timeout: 3000 });
  const items = await over.locator('[role="menuitem"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  assert.deepEqual(items, [
    'preview-more-save-as',
    'preview-more-share',
    'preview-more-copy-content',
    'preview-more-copy-relative',
    'preview-more-open-with',
    'preview-more-fullscreen',
    'preview-more-close-others',
    'preview-more-close-all',
  ]);
  assert.equal(await over.locator('[data-testid="preview-more-copy-content"]').getAttribute('aria-disabled'), 'true', 'PDF has no text content to copy');
  await page.keyboard.press('Escape');
  await poll(async () => (await over.count()) === 0, { timeoutMs: 2000, label: 'Esc closes the overflow' });
  assert.equal(await page.locator('[data-testid="preview-panel"]').count(), 1, 'Esc on the overflow keeps the panel');
  const tabs = page.locator('[data-testid="preview-tab"]');
  assert.ok((await tabs.count()) >= 3, 'several tabs open');
  await page.locator('[data-testid="preview-more"]').click();
  await over.locator('[data-testid="preview-more-close-others"]').click();
  assert.equal(await tabs.count(), 1, 'Close others keeps the active tab');
  await page.locator('[data-testid="preview-more"]').click();
  await over.locator('[data-testid="preview-more-close-all"]').click();
  await poll(async () => (await page.locator('[data-testid="preview-panel"]').count()) === 0, { timeoutMs: 2000, label: 'Close all' });
  await clearComposerAttachments(page);
  log('Scenario preview-toolbar PASS');
}

// ---------------------------------------------------------------------------
// H: streaming budget
// ---------------------------------------------------------------------------
async function scenarioPerfStream(ctx) {
  const { mainPage: page, electronApp } = ctx;
  log('Scenario perf-stream: 2000 deltas into a 500-message task');
  await startNewMockTask(page);
  await sendAndWait(page, 'S20 perf warm-up', 'S16_3_MOCK_OK');
  const sid = await activeTaskId(page);
  await page.evaluate((id) => {
    const msgs = Array.from({ length: 500 }, (_, i) => ({
      id: `seed-${i}`,
      role: i % 2 ? 'assistant' : 'user',
      blocks: [{ type: 'text', text: `Seed message ${i}: ${'lorem ipsum '.repeat(12)}\n\n\`\`\`ts\nconst n${i} = ${i};\n\`\`\`` }],
      timestamp: new Date(1796000000000 + i * 1000).toISOString(),
      status: 'done',
    }));
    window.__skeinTest.seedMessages(id, msgs);
  }, sid);
  await sleep(1500);
  const before = await electronApp.evaluate(() => JSON.parse(JSON.stringify(globalThis.__skeinPerf)));
  await page.evaluate(() => {
    const frames = [];
    let last = performance.now();
    let on = true;
    const tick = (t) => {
      frames.push(t - last);
      last = t;
      if (on) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    window.__s20Frames = { frames, stop: () => (on = false) };
  });
  await sendAndWait(page, 'S20_STREAM go', 'S20_STREAM_END', 90000);
  const frames = await page.evaluate(() => {
    window.__s20Frames.stop();
    return window.__s20Frames.frames.slice(2);
  });
  const after = await electronApp.evaluate(() => JSON.parse(JSON.stringify(globalThis.__skeinPerf)));
  const sorted = [...frames].sort((a, b) => a - b);
  const p95 = sorted[Math.floor(sorted.length * 0.95)];
  const deltasIn = after.coalescer.deltasReceived - (before.coalescer?.deltasReceived ?? 0);
  const deltasOut = after.coalescer.deltasEmitted - (before.coalescer?.deltasEmitted ?? 0);
  const text = await page.locator('[data-testid="transcript-message"]').last().innerText();
  ctx.perf = { frames: frames.length, p95, deltasIn, deltasOut, ratio: deltasIn / Math.max(1, deltasOut), firstTokenMs: after.firstTokenMs.at(-1) };
  log('perf', JSON.stringify(ctx.perf));
  assert.ok(text.includes('w0 ') && text.includes('w1999 '), 'every delta reached the transcript');
  assert.ok(p95 <= 50, `frame p95 ${p95.toFixed(1)} ms ≤ 50 ms`);
  assert.ok(ctx.perf.ratio >= 10, `IPC deltas ${deltasIn} → ${deltasOut}, ≥10× fewer`);
  assert.ok(typeof ctx.perf.firstTokenMs === 'number', 'send → first token recorded');
  fs.writeFileSync(path.join(REPO_ROOT, 'docs', 'perf', 'S20-stream.json'), `${JSON.stringify({ at: new Date().toISOString(), ...ctx.perf }, null, 2)}\n`);
  log('Scenario perf-stream PASS');
}

// ---------------------------------------------------------------------------
const SCENARIOS = [
  { id: 'file-actions', run: scenarioFileActions },
  { id: 'attachments-path', run: scenarioAttachmentsPath, verifyAfterRestart: verifyAttachmentsPathAfterRestart },
  { id: 'preview-image', run: scenarioPreviewImage },
  { id: 'preview-video', run: scenarioPreviewVideo },
  { id: 'preview-pdf-md-code', run: scenarioPreviewDocs },
  { id: 'preview-tabs-esc', run: scenarioPreviewTabsEsc, verifyAfterRestart: verifyPreviewAfterRestart },
  { id: 'subagent-badges', run: scenarioSubagentBadges },
  { id: 'context-window', run: scenarioContextWindow, verifyAfterRestart: verifyContextWindowAfterRestart },
  { id: 'file-card-menu', run: scenarioFileCardMenu },
  { id: 'preview-toolbar', run: scenarioPreviewToolbar },
  { id: 'perf-stream', run: scenarioPerfStream },
];

async function main() {
  const shortcutHygiene = startShortcutHygiene('S20-E2E');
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
  seedWorkspace(defaultCwd);
  const fixtures = await buildFixtures(defaultCwd);
  const mock = await startMockOpenAiServer(MOCK_HANDLERS);
  Object.assign(mock.stats, { cwd: defaultCwd, fixtures });
  const ctx = { mock, defaultCwd, shots: [] };
  const selected = SCENARIOS.filter((s) => want(s.id));
  assert.ok(selected.length > 0, `No scenarios match S20_ONLY=${ONLY.join(',')}`);

  try {
    log(`=== Phase A: ${selected.map((s) => s.id).join(', ')} ===`);
    const extraEnv = { QODER_E2E_MOCK_URL: mock.baseUrl };
    const instA = await launchQoderApp(extraEnv);
    try {
      ctx.mainPage = instA.mainPage;
      ctx.electronApp = instA.electronApp;
      await stubSystem(instA.electronApp);
      await widenMainWindow(instA.electronApp, instA.mainPage);
      await instA.mainPage.evaluate(() => window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }));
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
  const keyLeak = walkFiles(TMP_ROOT)
    .filter((f) => /\.(log|json|jsonl|yaml|txt)$/i.test(f))
    .filter((f) => fs.statSync(f).size < 20 * 1024 * 1024)
    .filter((f) => fs.readFileSync(f, 'utf8').includes('sk-s20-local-mock'));
  assert.deepEqual(keyLeak.map((f) => path.relative(TMP_ROOT, f)), [], 'the added model key is kept in the vault, not in files');
  assert.deepEqual(snapshotUserGooseDirs(), userGooseBefore, 'User AppData/config Goose directories must remain untouched');
  assert.deepEqual(snapshotDir(userAgentsDir), userAgentsBefore, '~/.agents must remain untouched');
  if (fs.existsSync(QODER_VIBE_APP_DIR)) {
    const after = execFileSync('git', ['-C', QODER_VIBE_APP_DIR, 'status', '--porcelain'], { encoding: 'utf8' });
    assert.equal(after, qoderVibeBefore, 'qoder-vibe-app must remain untouched');
  }
  if (!process.env.S20_KEEP_TMP) fs.rmSync(path.join(REPO_ROOT, '.tmp-e2e-s20'), { recursive: true, force: true });
  shortcutHygiene.check();
  log(`ALL ${selected.length} SCENARIOS + PHASE B + HYGIENE PASSED (0 errors, clean exit).`);
  if (ctx.byPathAfterRestart !== undefined) log('by-path chips after restart:', ctx.byPathAfterRestart);
  if (ctx.perf) log('perf:', JSON.stringify(ctx.perf));
  for (const f of ctx.shots) log('shot:', f);
}

main().catch((err) => {
  console.error('[S20-E2E] FAILED:', err);
  process.exitCode = 1;
});
