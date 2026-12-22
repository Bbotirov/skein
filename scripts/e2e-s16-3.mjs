import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from '../ui/node_modules/@playwright/test/index.mjs';
import { buildPdf, buildPng, writeFixture } from '../ui/desktop/src/qoderBridge/__tests__/docFixtures.mjs';
import { startShortcutHygiene } from './lib/shortcut-hygiene.mjs';
import { clickMenuItem, startNewMockTaskSteady } from './lib/menu.mjs';
import { clickAndConfirm } from './lib/confirm.mjs';

const require = createRequire(import.meta.url);
const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DESKTOP_DIR = path.join(REPO_ROOT, 'ui', 'desktop');
const SHOTS_DIR = path.join(REPO_ROOT, 'docs', 'shots');
const TMP_ROOT = path.join(REPO_ROOT, '.tmp-e2e-s16-3', `run-${Date.now()}`);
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
        res.writeHead(200, { 'Content-Type': 'application/json' });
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
        const markers = [...new Set(JSON.stringify(messages).match(/S16_3_[A-Z_]+/g) ?? [])];
        reply.text(`Summary: the user asked ${markers.join(' ')}; work is in progress.`);
        return;
      }
      for (const [marker, handler] of Object.entries(handlers)) {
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
  await electronApp.close();
  await poll(
    () => getNewGoosePids(baselinePids).length === 0,
    { timeoutMs: 20000, intervalMs: 200, label: `0 lingering goose.exe after ${label}` },
  );
}


const ONLY = (process.env.S16_3_ONLY || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const want = (id) => ONLY.length === 0 || ONLY.includes(id);

function log(...args) {
  console.log('[S16-3-E2E]', ...args);
}

async function shot(page, name) {
  await sleep(250);
  const file = await page.evaluate((n) => window.qoder.app.capturePage(n), name);
  assert.ok(fs.existsSync(file), `${name} screenshot should exist`);
  return file;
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

const MOCK_HANDLERS = {
  S16_3_AUTOMATION_PING: ({ reply }) => reply.text('AUTOMATION_RUN_OK'),
  S16_3_CHECKPOINT: ({ body, toolTurns, reply }) => {
    if (toolTurns.length === 0) return writeToolCall(body, reply, 'notes.txt', 'CHECKPOINT_V2');
    if (toolTurns.length === 1) return writeToolCall(body, reply, 'later.txt', 'LATER_FILE');
    reply.text('CHECKPOINT_TURN_DONE');
  },
  S16_3_STRESS: ({ body, reply, stats }) => {
    stats.stressCalls = (stats.stressCalls ?? 0) + 1;
    (stats.stressTimes ??= []).push(Date.now());
    if (stats.stressCalls <= 210) {
      const spec = pickToolSpec(body.tools, ['code-index__index_status']);
      return reply.tool(spec?.name ?? 'code-index__index_status', {});
    }
    reply.text('STRESS_DONE');
  },
  S16_3_RETRY_PING: ({ reply }) => reply.text('RETRY_PING_OK'),
  S16_3_NOTEPAD_OPEN: ({ body, toolTurns, toolText, stats, reply }) => {
    const tool = (name) => pickToolSpec(body.tools, [`computer-use__${name}`])?.name;
    if (toolTurns.length === 0) {
      stats.notepadTools = (body.tools ?? []).map((t) => t?.function?.name).filter((n) => /^computer-use__/.test(n ?? ''));
      if (!tool('launch_app')) return reply.text('NOTEPAD_TOOLS_MISSING');
      return reply.tool(tool('launch_app'), {
        command: 'notepad.exe',
        args: [stats.notepadFile],
        wait_title: path.basename(stats.notepadFile, '.txt'),
      });
    }
    if (toolTurns.length === 1) {
      const hwnd = Number(/"hwnd":(\d+)/.exec(toolText)?.[1] ?? 0);
      stats.notepadHwnd = hwnd;
      if (!hwnd) return reply.text(`NOTEPAD_LAUNCH_FAILED ${toolText.slice(0, 300)}`);
      return reply.tool(tool('type_text'), { hwnd, text: NOTEPAD_MARKER });
    }
    if (toolTurns.length === 2) return reply.tool(tool('read_text'), { hwnd: stats.notepadHwnd });
    stats.notepadReadText = toolText;
    reply.text(toolText.includes(NOTEPAD_MARKER) ? `NOTEPAD_READ_OK ${NOTEPAD_MARKER}` : 'NOTEPAD_READ_MISSING');
  },
  // S20-G: only control tools show the HUD, so the long call is a launch that waits for a window
  // that never appears (rundll32 without arguments exits at once and shows nothing).
  S16_3_NOTEPAD_HOLD: ({ body, toolTurns, reply }) => {
    if (toolTurns.length === 0) {
      return reply.tool(pickToolSpec(body.tools, ['computer-use__launch_app']).name, {
        command: 'rundll32.exe',
        wait_title: 'SKEIN_H_NEVER_APPEARS',
        timeout_s: 60,
      });
    }
    reply.text('NOTEPAD_HOLD_FINISHED');
  },
  // S20-G: reading a window and waiting for one are observation: no HUD, no frame, no global Esc.
  S16_3_NOTEPAD_OBSERVE: ({ body, toolTurns, toolText, stats, reply }) => {
    const tool = (name) => pickToolSpec(body.tools, [`computer-use__${name}`]).name;
    if (toolTurns.length === 0) return reply.tool(tool('read_text'), { hwnd: stats.notepadHwnd });
    if (toolTurns.length === 1) return reply.tool(tool('list_windows'), { title_contains: 'skein-h-notepad' });
    if (toolTurns.length === 2) {
      return reply.tool(tool('wait_for_window'), { title_contains: 'SKEIN_H_OBSERVE_NEVER', timeout_s: 4 });
    }
    stats.observeText = toolText;
    reply.text('NOTEPAD_OBSERVE_DONE');
  },
  S16_3_NOTEPAD_CLOSE: ({ body, toolTurns, toolText, stats, reply }) => {
    const tool = (name) => pickToolSpec(body.tools, [`computer-use__${name}`]).name;
    if (toolTurns.length === 0) {
      return reply.tool(tool('close_document'), { hwnd: stats.notepadHwnd, title_contains: 'skein-h-notepad' });
    }
    if (toolTurns.length === 1) {
      stats.notepadCloseDoc = toolText;
      // Only close the window once our tab is gone: closing it with the unsaved tab would make
      // Notepad's session restore keep the test text.
      if (/"discardedChanges":true/.test(toolText) && /"windowOpen":true/.test(toolText)) {
        return reply.tool(tool('close_window'), { hwnd: stats.notepadHwnd });
      }
    }
    stats.notepadCloseText = toolText;
    reply.text('NOTEPAD_CLOSED');
  },
  S16_3_DND: ({ body, toolTurns, toolText, stats, reply }) => {
    if (toolTurns.length === 0) {
      stats.dndConversation = JSON.stringify((body.messages ?? []).filter((m) => m.role !== 'system'));
      const spec = pickToolSpec(body.tools, ['docs-reader__read_document']);
      stats.dndTool = spec?.name ?? null;
      const pdfPath = /([A-Za-z]:[\\/][^"\n]*?dnd-spec\.pdf)/.exec(contentToText(body.messages?.findLast?.((m) => m.role === 'user')?.content) ?? '')?.[1];
      stats.dndPdfPath = pdfPath ?? null;
      if (!spec || !pdfPath) return reply.text('DND_MISSING_TOOL_OR_PATH');
      return reply.tool(spec.name, { path: pdfPath.replace(/\\\\/g, '\\') });
    }
    stats.dndToolText = toolText;
    reply.text(toolText.includes(DND_PDF_MARKER) ? `DND_PDF_READ ${DND_PDF_MARKER}` : 'DND_PDF_NOT_READ');
  },
  S16_3_SLEEP: ({ body, toolTurns, stats, reply }) => {
    if (toolTurns.length === 0) {
      const spec = pickToolSpec(body.tools, ['shell', 'developer__shell']);
      stats.sleepTool = spec?.name ?? null;
      return reply.tool(spec?.name ?? 'shell', { command: SLEEP_COMMAND });
    }
    reply.text('SLEEP_TURN_DONE');
  },
  S16_3_USAGE_PING: ({ reply }) =>
    reply.text('USAGE_PING_OK', { prompt_tokens: 1234, completion_tokens: 56, total_tokens: 1290 }),
  S16_3_CODE_SEARCH: ({ body, toolTurns, toolText, stats, reply }) => {
    if (toolTurns.length === 0) {
      const spec = pickToolSpec(body.tools, ['code-index__search_code', 'search_code']);
      if (!spec) {
        reply.text('CODE_INDEX_TOOL_MISSING');
        return;
      }
      stats.codeSearchTool = spec.name;
      reply.tool(spec.name, { query: CODE_MARKER, limit: 5 });
      return;
    }
    stats.codeSearchResult = toolText;
    const line = toolText.split(/\r?\n/).find((l) => l.includes(CODE_MARKER)) ?? 'NO_HIT';
    reply.text(`CODE_SEARCH_FOUND ${line}`);
  },
};

const CODE_MARKER = 'SKEIN_CODE_MARKER_77';
const SLEEP_MARKER = 'S16_3_SLEEP_MARKER';
const NOTEPAD_MARKER = 'SKEIN_H_NOTEPAD_MARKER_93';
const NOTEPAD_STATE_DIR = path.join(
  process.env.LOCALAPPDATA ?? '',
  'Packages',
  'Microsoft.WindowsNotepad_8wekyb3d8bbwe',
  'LocalState',
);

function powershell(command) {
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `${command}; exit 0`], {
    encoding: 'utf8',
  }).trim();
}

function notepadPids() {
  return powershell('Get-Process notepad -ErrorAction SilentlyContinue | ForEach-Object { $_.Id }')
    .split(/\s+/)
    .map(Number)
    .filter((n) => n > 0);
}

function mcpServerPids(scriptName) {
  return powershell(
    `Get-CimInstance Win32_Process | Where-Object { $_.Name -notin @('powershell.exe', 'pwsh.exe', 'bash.exe', 'cmd.exe') -and $_.CommandLine -like '*mcp-servers*${scriptName}*' } | ForEach-Object { $_.ProcessId }`,
  )
    .split(/\s+/)
    .map(Number)
    .filter((n) => n > 0);
}

function computerUseShellPids() {
  return powershell(
    "$mcp = @(Get-CimInstance Win32_Process | Where-Object { $_.Name -notin @('powershell.exe', 'bash.exe') -and $_.CommandLine -like '*computer-use-mcp.mjs*' } | ForEach-Object { $_.ProcessId }); " +
      "Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | Where-Object { $mcp -contains $_.ParentProcessId } | ForEach-Object { $_.ProcessId }",
  )
    .split(/\s+/)
    .map(Number)
    .filter((n) => n > 0);
}

function snapshotTree(dir) {
  const out = new Map();
  for (const file of walkFiles(dir)) out.set(path.relative(dir, file), fs.readFileSync(file));
  return out;
}

function fileHasMarker(buf, marker) {
  return buf.includes(Buffer.from(marker, 'utf8')) || buf.includes(Buffer.from(marker, 'utf16le'));
}
const DND_PDF_MARKER = 'SKEIN_DND_PDF_MARKER_42';
const DND_TXT_MARKER = 'SKEIN_DND_TXT_MARKER_17';
const SLEEP_COMMAND = `node -e "setTimeout(() => {}, 30000)" ${SLEEP_MARKER}`;

function findSleepPids() {
  const out = execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*${SLEEP_MARKER}*' } | ForEach-Object { $_.ProcessId }`,
    ],
    { encoding: 'utf8' },
  );
  return out
    .split(/\r?\n/)
    .map((l) => Number(l.trim()))
    .filter((n) => n > 0);
}

function writeToolCall(body, reply, file, content) {
  const spec = pickToolSpec(body.tools, ['write', 'developer__write']);
  const pathKey = spec?.props.includes('file_path') ? 'file_path' : 'path';
  const contentKey = spec?.props.includes('file_text') ? 'file_text' : 'content';
  reply.tool(spec?.name ?? 'developer__write', { [pathKey]: file, [contentKey]: content });
}

// ---------------------------------------------------------------------------
// C. Checkpoints / Restore
// ---------------------------------------------------------------------------
function prepareCheckpoints(ctx) {
  fs.mkdirSync(ctx.defaultCwd, { recursive: true });
  execFileSync('git', ['init', '--quiet', ctx.defaultCwd]);
  fs.writeFileSync(path.join(ctx.defaultCwd, 'notes.txt'), 'CHECKPOINT_V1');
  fs.writeFileSync(path.join(ctx.defaultCwd, '.env'), 'E2E_FAKE_SECRET=not-a-real-value');
  ctx.projectGitBefore = snapshotDir(path.join(ctx.defaultCwd, '.git'));
}

async function scenarioCheckpoints(ctx) {
  const { mainPage } = ctx;
  log('Scenario C: checkpoints (auto snapshot before prompt, restore keeps newer files)');
  await startNewMockTask(mainPage);
  await sendPromptFromComposer(mainPage, 'S16_3_CHECKPOINT rewrite notes');
  await clickApprovalsUntilIdle(mainPage, 60000);
  const notes = path.join(ctx.defaultCwd, 'notes.txt');
  const later = path.join(ctx.defaultCwd, 'later.txt');
  await poll(() => fs.existsSync(later) && fs.readFileSync(notes, 'utf8') === 'CHECKPOINT_V2', {
    timeoutMs: 20000,
    label: 'agent rewrote notes.txt and created later.txt',
  });
  // Restore is refused while a turn runs; wait for the turn's own reply, not only for the files.
  await poll(async () => (await mainPage.getByText('CHECKPOINT_TURN_DONE').count()) > 0, { timeoutMs: 30000, label: 'checkpoint turn finished' });
  await waitTurnIdle(mainPage);

  const sessions = await mainPage.evaluate(() => window.qoder.sessions.list());
  const sess = sessions.find((s) => s.title.includes('S16_3_CHECKPOINT'));
  assert.ok(sess, 'checkpoint session listed');
  const cps = await mainPage.evaluate((sid) => window.qoder.checkpoints.list(sid), sess.sessionId);
  const beforePrompt = cps.find((c) => c.reason === 'Before prompt');
  assert.ok(beforePrompt, `"Before prompt" checkpoint expected, got: ${cps.map((c) => c.reason).join(', ')}`);
  assert.ok(beforePrompt.files.includes('notes.txt'));
  assert.ok(!beforePrompt.files.some((f) => f.startsWith('.env')), '.env must be excluded');
  const shadowGit = path.join(ctx.gooseRoot, 'data', 'checkpoints', sess.sessionId, 'git');
  assert.ok(fs.existsSync(path.join(shadowGit, 'HEAD')), 'shadow repo lives in <dataDir>/checkpoints/<sessionId>');

  await mainPage.locator('button[aria-label="Task actions"]').click();
  await mainPage.locator('[data-testid="task-context-checkpoints"]').click();
  await mainPage.locator('[data-testid="checkpoints-modal"]').waitFor({ state: 'visible', timeout: 5000 });
  await mainPage.locator(`[data-checkpoint-id="${beforePrompt.id}"]`).waitFor({ state: 'visible', timeout: 5000 });
  ctx.shots.push(await shot(mainPage, 'S16-3-05-checkpoints-list.png'));
  await clickAndConfirm(mainPage, mainPage.locator(`[data-testid="checkpoint-restore-${beforePrompt.id}"]`));
  await poll(() => fs.readFileSync(notes, 'utf8') === 'CHECKPOINT_V1', {
    timeoutMs: 15000,
    label: 'notes.txt restored to V1',
  });
  // S24-K: restore v2 removes files the agent created after the checkpoint.
  assert.equal(fs.existsSync(later), false, 'files created after the checkpoint are removed by restore v2');
  await poll(
    async () => (await mainPage.evaluate((sid) => window.qoder.checkpoints.list(sid), sess.sessionId)).some((c) =>
      c.reason.startsWith('Before restore'),
    ),
    { timeoutMs: 5000, label: 'safety checkpoint before restore' },
  );
  ctx.shots.push(await shot(mainPage, 'S16-3-06-checkpoints-restored.png'));
  await mainPage.locator('[data-testid="checkpoints-modal"] button[aria-label="Close"]').click();
  assert.deepEqual(snapshotDir(path.join(ctx.defaultCwd, '.git')), ctx.projectGitBefore, 'project .git untouched');
  log('Scenario C PASS');
}

// ---------------------------------------------------------------------------
// B. code-index MCP
// ---------------------------------------------------------------------------
function prepareCodeIndex(ctx) {
  fs.mkdirSync(path.join(ctx.defaultCwd, 'src'), { recursive: true });
  fs.writeFileSync(
    path.join(ctx.defaultCwd, 'src', 'marker.ts'),
    `export const a = 1;\n// ${CODE_MARKER} lives here\nexport const b = 2;\n`,
  );
  fs.mkdirSync(path.join(ctx.defaultCwd, 'node_modules', 'dep'), { recursive: true });
  fs.writeFileSync(path.join(ctx.defaultCwd, 'node_modules', 'dep', 'index.js'), `// ${CODE_MARKER} ignored\n`);
}

async function clickApprovalsUntilIdle(page, timeoutMs = 45000) {
  await poll(
    async () => {
      const allow = page.locator('[data-testid="approval-allow-once"]');
      if ((await allow.count()) > 0) await allow.first().click().catch(() => undefined);
      const stopCount = await page.locator('[data-testid="composer-drop-zone"] button[aria-label="Stop"]').count();
      return stopCount === 0 && (await allow.count()) === 0;
    },
    { timeoutMs, intervalMs: 200, label: 'turn idle (approvals auto-clicked)' },
  );
}

async function scenarioCodeIndex(ctx) {
  const { mainPage, mock } = ctx;
  log('Scenario B: code-index MCP (search_code via Goose, Connectors toggle)');
  const list = await mainPage.evaluate(() => window.qoder.mcp.list());
  const ci = list.find((s) => s.name === 'code-index');
  assert.ok(ci, 'code-index must be listed among MCP servers');
  assert.equal(ci.enabled, true, 'code-index enabled by default');
  assert.equal(ci.scope, 'builtin');

  await startNewMockTask(mainPage);
  await sendPromptFromComposer(mainPage, `S16_3_CODE_SEARCH find ${CODE_MARKER}`);
  await clickApprovalsUntilIdle(mainPage, 60000);
  const answer = await poll(
    async () => {
      const txt = await mainPage.locator('body').innerText();
      return txt.includes('CODE_SEARCH_FOUND') ? txt : null;
    },
    { timeoutMs: 20000, label: 'code search answer rendered' },
  );
  assert.ok(mock.stats.codeSearchTool, 'mock must have seen the code-index search tool');
  assert.match(mock.stats.codeSearchTool, /code-index__search_code$/);
  assert.match(mock.stats.codeSearchResult ?? '', /src\/marker\.ts:2:/, 'tool result must contain path:line');
  assert.ok(!/node_modules/.test(mock.stats.codeSearchResult ?? ''), 'node_modules must be ignored');
  assert.match(answer, /CODE_SEARCH_FOUND\s+src\/marker\.ts:2\s*:\s*\/\/ SKEIN_CODE_MARKER_77/);
  const dbDir = path.join(ctx.gooseRoot, 'data', 'code-index');
  assert.ok(fs.existsSync(dbDir) && fs.readdirSync(dbDir).some((f) => f.endsWith('.sqlite')), 'index db in <dataDir>/code-index');
  ctx.shots.push(await shot(mainPage, 'S16-3-03-code-index-answer.png'));

  await openSettingsPage(mainPage, 'Extension management');
  await mainPage.locator('button.qv-btn', { hasText: /^Connectors$/ }).click();
  const toggle = mainPage.locator('[data-testid="mcp-toggle-code-index"]');
  await toggle.waitFor({ state: 'visible', timeout: 10000 });
  await toggle.scrollIntoViewIfNeeded();
  ctx.shots.push(await shot(mainPage, 'S16-3-04-code-index-connectors.png'));
  await toggle.click();
  await poll(
    async () => (await mainPage.evaluate(() => window.qoder.mcp.list())).find((s) => s.name === 'code-index')?.enabled === false,
    { timeoutMs: 10000, label: 'code-index disabled' },
  );
  const settingsOff = await mainPage.evaluate(() => window.qoder.settings.get());
  assert.equal(settingsOff.workspaceIndex.enabled, false);
  await toggle.click();
  await poll(
    async () => (await mainPage.evaluate(() => window.qoder.mcp.list())).find((s) => s.name === 'code-index')?.enabled === true,
    { timeoutMs: 10000, label: 'code-index re-enabled' },
  );
  await backToApp(mainPage);
  log('Scenario B PASS');
}

// ---------------------------------------------------------------------------
// A. Automations
// ---------------------------------------------------------------------------
async function scenarioAutomations(ctx) {
  const { mainPage } = ctx;
  log('Scenario A: automations (create every-minute, run-now, scheduled run, keep-awake)');
  await mainPage.locator('button[aria-label="Automations"]').click();
  await mainPage.locator('[data-testid="automations-view"]').waitFor({ state: 'visible', timeout: 10000 });
  await mainPage.locator('button', { hasText: 'New automation' }).first().click();
  await mainPage.locator('[data-testid="automation-name-input"]').fill('E2E Minute Job');
  await mainPage.locator('[data-testid="automation-prompt-input"]').fill('S16_3_AUTOMATION_PING');
  await mainPage.locator('[data-testid="automation-schedule-select"]').selectOption('interval');
  await mainPage.locator('[data-testid="automation-interval-input"]').fill('1');
  const modelSelect = mainPage.locator('.modal-card select.qv-select').nth(1);
  const mockValue = await modelSelect.evaluate((el) =>
    Array.from(el.options).find((o) => o.textContent.includes('e2e-mock-model'))?.value ?? '',
  );
  if (mockValue) await modelSelect.selectOption(mockValue);
  await mainPage.locator('[data-testid="automation-create-submit"]').click();

  const created = await poll(
    async () => {
      const snap = await mainPage.evaluate(() => window.qoder.automations.list());
      return snap.automations.find((a) => a.name === 'E2E Minute Job') ?? null;
    },
    { timeoutMs: 10000, label: 'automation created' },
  );
  assert.equal(created.cronExpr, '* * * * *');
  assert.equal(created.scheduleLabel, 'Every minute');
  assert.ok(created.nextRunAt, 'nextRunAt must be computed');
  ctx.automationId = created.id;

  await mainPage.locator(`[data-testid="automation-run-now-${created.id}"]`).click();
  const manual = await poll(
    async () => {
      const snap = await mainPage.evaluate(() => window.qoder.automations.list());
      return snap.history.find((h) => h.automationId === created.id && h.trigger === 'manual' && h.status !== 'running') ?? null;
    },
    { timeoutMs: 45000, label: 'manual automation run finished' },
  );
  assert.equal(manual.status, 'success', `manual run failed: ${manual.error}`);
  assert.match(manual.summary ?? '', /AUTOMATION_RUN_OK/);
  assert.ok(manual.sessionId, 'run must create a real Goose session');
  assert.ok(typeof manual.durationMs === 'number' && manual.durationMs > 0);
  const sessions = await mainPage.evaluate(() => window.qoder.sessions.list());
  assert.ok(
    sessions.some((s) => s.sessionId === manual.sessionId && s.title.includes('Automation: E2E Minute Job')),
    'automation session must be listed in Goose sessions',
  );

  await mainPage.locator('[data-testid="automations-keep-awake-toggle"]').click();
  await poll(
    async () => (await mainPage.evaluate(() => window.qoder.automations.list())).keepAwakeActive === true,
    { timeoutMs: 5000, label: 'powerSaveBlocker active' },
  );

  log('Waiting for scheduled (cron) run...');
  const scheduled = await poll(
    async () => {
      const snap = await mainPage.evaluate(() => window.qoder.automations.list());
      return (
        snap.history.find((h) => h.automationId === created.id && h.trigger === 'schedule' && h.status !== 'running') ??
        null
      );
    },
    { timeoutMs: 100000, intervalMs: 1000, label: 'scheduled automation run' },
  );
  assert.equal(scheduled.status, 'success', `scheduled run failed: ${scheduled.error}`);

  await mainPage.locator('[data-testid="automations-tab-history"]').click();
  await mainPage.locator('[data-testid="automation-history-item"]').first().waitFor({ state: 'visible', timeout: 5000 });
  ctx.shots.push(await shot(mainPage, 'S16-3-01-automations-history.png'));
  await mainPage.locator('[data-testid="automations-tab-automations"]').click();
  ctx.shots.push(await shot(mainPage, 'S16-3-02-automations-list.png'));

  // Disable so it does not keep firing during other scenarios; keep it for Phase B persistence.
  await mainPage.locator(`[data-testid="automation-enabled-${created.id}"]`).click();
  await poll(
    async () => {
      const snap = await mainPage.evaluate(() => window.qoder.automations.list());
      return snap.automations.find((a) => a.id === created.id)?.enabled === false;
    },
    { timeoutMs: 5000, label: 'automation disabled' },
  );
  ctx.automationRuns = (await mainPage.evaluate(() => window.qoder.automations.list())).history.length;
  log('Scenario A PASS');
}

async function verifyAutomationsPersisted(ctx, mainPage) {
  const snap = await mainPage.evaluate(() => window.qoder.automations.list());
  const auto = snap.automations.find((a) => a.id === ctx.automationId);
  assert.ok(auto, 'automation must persist after restart');
  assert.equal(auto.enabled, false);
  assert.ok(snap.history.length >= ctx.automationRuns, 'history must persist after restart');
  assert.ok(snap.history.some((h) => h.trigger === 'schedule' && h.status === 'success'));
  assert.equal(snap.keepAwake, true, 'keep-awake preference must persist');
  log('Phase B: automations persisted');
}

// ---------------------------------------------------------------------------
// D. Compaction (goose auto + manual /compact) and provider retries
// ---------------------------------------------------------------------------
function countSessionMessages(dbPath, sessionId) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    return db
      .prepare(
        `SELECT COUNT(*) AS messages,
                SUM(metadata_json LIKE '%"compaction":{"request":true,"manual":false%') AS auto,
                SUM(metadata_json LIKE '%"compaction":{"request":true,"manual":true%') AS manual
         FROM messages WHERE session_id = ?`,
      )
      .get(sessionId);
  } finally {
    db.close();
  }
}

function prepareCompaction(ctx) {
  ctx.extraEnv = { ...(ctx.extraEnv ?? {}), GOOSE_CONTEXT_LIMIT: '12000' };
}

async function scenarioCompactionRetry(ctx) {
  const { mainPage, mock } = ctx;
  log('Scenario D: auto-compaction under 200+ messages, manual /compact, retry 429x2 -> 200');
  await startNewMockTask(mainPage);
  // S17 perf floor: the same turn with skein-hooks off (hooks.json emptied for sessions created after this).
  if (process.env.S17_HOOKS_OFF === '1') await mainPage.evaluate(() => window.qoder.hooks.setEnabled('skein-hooks', false));
  const stressStarted = Date.now();
  await sendPromptFromComposer(mainPage, 'S16_3_STRESS loop index_status');
  await poll(async () => (await mainPage.locator('main').innerText()).includes('STRESS_DONE'), {
    timeoutMs: 600000, // 210 tool calls x 3 hook spawns; ~2 s per call under memory pressure
    intervalMs: 1000,
    label: 'stress turn finished',
  });
  await waitTurnIdle(mainPage, 30000);
  const sessions = await mainPage.evaluate(() => window.qoder.sessions.list());
  const sess = sessions.find((s) => s.title.includes('S16_3_STRESS'));
  assert.ok(sess, 'stress session listed');
  const dbPath = path.join(ctx.gooseRoot, 'data', 'sessions', 'sessions.db');
  const counts = countSessionMessages(dbPath, sess.sessionId);
  log('stress session', JSON.stringify(counts), 'compactionRequests', mock.stats.compactionRequests);
  {
    // S17 perf: gap between consecutive model requests = one tool call incl. hooks and Goose overhead.
    const times = mock.stats.stressTimes ?? [];
    const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
    const q = (f) => (gaps.length ? gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * f))] : null);
    const hookEvents = (() => {
      try {
        const txt = fs.readFileSync(path.join(ctx.gooseRoot, 'data', 'hooks', 'events.jsonl'), 'utf8');
        return txt.split(/\r?\n/).filter((l) => l.includes(sess.sessionId)).length;
      } catch {
        return null;
      }
    })();
    const hooksJson = (() => {
      try {
        return fs.readFileSync(path.join(ctx.gooseRoot, '.agents', 'plugins', 'skein-hooks', 'hooks', 'hooks.json'), 'utf8');
      } catch {
        return '';
      }
    })();
    const perf = {
      handler: process.env.S17_HOOKS_OFF === '1' ? 'off' : /curl/.test(hooksJson) ? 'http' : /skein-hook\.cjs/.test(hooksJson) ? 'node' : 'none',
      turnMs: Date.now() - stressStarted,
      modelRequests: times.length,
      gapMedianMs: q(0.5),
      gapP90Ms: q(0.9),
      hookEvents,
    };
    log('stress perf', JSON.stringify(perf));
    if (process.env.S17_PERF_OUT) fs.appendFileSync(process.env.S17_PERF_OUT, `${JSON.stringify({ at: new Date().toISOString(), ...perf })}\n`);
  }
  assert.ok(Number(counts.messages) >= 200, `expected 200+ messages, got ${counts.messages}`);
  assert.ok(Number(counts.auto) >= 1, 'goose must auto-compact under the context limit');
  const autoNotice = mainPage.locator('[data-testid="notice-compaction"]').first();
  await autoNotice.waitFor({ state: 'visible', timeout: 10000 });
  assert.match(await autoNotice.innerText(), /Context compacted.*automatic/);
  await autoNotice.scrollIntoViewIfNeeded();
  ctx.shots.push(await shot(mainPage, 'S16-3-07-compaction-auto.png'));

  const before = mock.stats.compactionRequests;
  // After a 600+ message turn the chat re-renders heavily and can drop the hover submenu
  // between hover and click (S19-E). Each attempt: open Task actions, wait for the open popup,
  // hover More twice with a pause, then click Compact with a long timeout. Between attempts the
  // menu is closed by a click on an empty spot of the chat, not Escape (Escape can also reach
  // the composer and the running-turn handlers).
  const closeMenus = async () => {
    if ((await mainPage.locator('.menu-popup').count()) === 0) return;
    const box = await mainPage.locator('main').boundingBox();
    if (box) await mainPage.mouse.click(box.x + 3, box.y + box.height / 2);
    await poll(async () => (await mainPage.locator('.menu-popup').count()) === 0, { timeoutMs: 3000, label: 'menus closed' }).catch(() => undefined);
  };
  for (let attempt = 1; ; attempt += 1) {
    try {
      await closeMenus();
      await mainPage.locator('button[aria-label="Task actions"]').click({ timeout: 10000 });
      await mainPage.locator('.menu-popup').first().waitFor({ state: 'visible', timeout: 5000 });
      const more = mainPage.locator('.menu-popup button.menu-item', { hasText: /^More$/ });
      await more.hover({ timeout: 5000 });
      await sleep(400);
      await more.hover({ timeout: 5000 });
      const compact = mainPage.locator('[data-testid="task-context-compact"]');
      await compact.waitFor({ state: 'visible', timeout: 5000 });
      await compact.click({ timeout: 10000 });
      if (attempt > 1) log(`compact menu opened on attempt ${attempt}`);
      break;
    } catch (err) {
      if (attempt >= 5) throw err;
      log(`compact menu attempt ${attempt} failed (${String(err.message).split('\n')[0]}), retrying`);
      await sleep(1500);
    }
  }
  await poll(
    async () =>
      (await mainPage.locator('[data-testid="notice-compaction"]').allInnerTexts()).some((t) => t.includes('manual /compact')),
    { timeoutMs: 60000, label: 'manual compaction notice' },
  );
  await waitTurnIdle(mainPage, 30000);
  assert.ok(mock.stats.compactionRequests > before, 'manual /compact must reach the provider');
  assert.ok(Number(countSessionMessages(dbPath, sess.sessionId).manual) >= 1);

  mock.stats.faults.set('S16_3_RETRY_PING', { status: 429, times: 2 });
  await startNewMockTask(mainPage);
  // Start observing before sending. A busy host can miss a whole retry between Playwright polls.
  await mainPage.evaluate(() => {
    const seen = new Set();
    const observer = new MutationObserver(() => {
      for (const el of document.querySelectorAll('[data-testid="notice-retry"]')) {
        const match = /Retrying (\d)\/3/.exec(el.innerText);
        if (match) seen.add(match[1]);
      }
    });
    observer.observe(document.body, { childList: true, characterData: true, subtree: true });
    window.finishRetryObservation = () => {
      observer.disconnect();
      delete window.finishRetryObservation;
      return [...seen];
    };
  });
  await sendPromptFromComposer(mainPage, 'S16_3_RETRY_PING hello');
  const seen = new Set();
  await poll(
    async () => {
      for (const t of await mainPage.locator('[data-testid="notice-retry"]').allInnerTexts()) {
        const m = /Retrying (\d)\/3/.exec(t);
        if (m) seen.add(m[1]);
      }
      return (await mainPage.locator('main').innerText()).includes('RETRY_PING_OK');
    },
    { timeoutMs: 60000, intervalMs: 100, label: 'retry then success' },
  );
  await waitTurnIdle(mainPage, 15000);
  for (const attempt of await mainPage.evaluate(() => window.finishRetryObservation())) seen.add(attempt);
  assert.ok(seen.has('2'), `"Retrying 2/3" status expected, seen: ${[...seen].join(',')}`);
  assert.equal(mock.stats.faultHits.get('S16_3_RETRY_PING'), 2);
  assert.match(await mainPage.locator('[data-testid="notice-retry"]').first().innerText(), /Recovered after 2\/3/);
  ctx.shots.push(await shot(mainPage, 'S16-3-08-retry-recovered.png'));
  log('Scenario D PASS');
}

// ---------------------------------------------------------------------------
// E. Usage dashboard
// ---------------------------------------------------------------------------
async function scenarioUsage(ctx) {
  const { mainPage } = ctx;
  log('Scenario E: usage persisted per turn, dashboard totals, price -> cost');
  await startNewMockTask(mainPage);
  await sendPromptFromComposer(mainPage, 'S16_3_USAGE_PING count tokens');
  await poll(async () => (await mainPage.locator('main').innerText()).includes('USAGE_PING_OK'), {
    timeoutMs: 45000,
    label: 'usage turn answered',
  });
  await waitTurnIdle(mainPage, 15000);
  const report = await poll(
    async () => {
      const r = await mainPage.evaluate(() => window.qoder.usage.report({ range: 'all' }));
      return r.bySession.some((row) => row.label.includes('S16_3_USAGE_PING')) ? r : null;
    },
    { timeoutMs: 10000, label: 'usage record written' },
  );
  const row = report.bySession.find((x) => x.label.includes('S16_3_USAGE_PING'));
  log('usage row', JSON.stringify(row), 'stream_options', JSON.stringify(ctx.mock.stats.lastStreamOptions));
  assert.ok(row.inputTokens > 0 && row.outputTokens > 0, 'turn usage must have input/output tokens > 0');
  assert.ok(row.durationMs > 0);
  assert.equal(report.totals.costUsd, null, 'no cost without a price');
  const modelKey = report.byModel.find((m) => m.key.endsWith('/e2e-mock-model'))?.key;
  assert.ok(modelKey, 'mock model listed');
  ctx.usageModelKey = modelKey;
  ctx.usageSessionInput = row.inputTokens;
  const file = path.join(ctx.gooseRoot, 'data', 'usage', 'usage.json');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  const rec = saved.records.find((r) => r.sessionTitle.includes('S16_3_USAGE_PING'));
  assert.ok(rec && rec.provider && rec.model === 'e2e-mock-model' && rec.sessionId && rec.status === 'done');

  await openSettingsPage(mainPage, 'Usage');
  await mainPage.locator('[data-testid="settings-page-usage"]').waitFor({ state: 'visible', timeout: 10000 });
  await mainPage.locator('[data-testid="usage-range"]').selectOption('all');
  await poll(async () => (await mainPage.locator('[data-testid="usage-total-input"]').innerText()).match(/[1-9]/), {
    timeoutMs: 5000,
    label: 'input total > 0 in UI',
  });
  assert.equal(await mainPage.locator('[data-testid="usage-total-cost"]').count(), 0, 'cost hidden without price');
  await mainPage.locator(`[data-testid="usage-price-in-${modelKey}"]`).fill('3');
  await mainPage.locator(`[data-testid="usage-price-out-${modelKey}"]`).fill('15');
  await mainPage.locator(`[data-testid="usage-price-save-${modelKey}"]`).click();
  const costTile = mainPage.locator('[data-testid="usage-total-cost"]');
  await costTile.waitFor({ state: 'visible', timeout: 5000 });
  assert.match(await costTile.innerText(), /\$\d/);
  await mainPage.locator('[data-testid="usage-model"]').selectOption(modelKey);
  await poll(async () => (await mainPage.locator('[data-testid="usage-by-model-row"]').count()) === 1, {
    timeoutMs: 5000,
    label: 'model filter applied',
  });
  await mainPage.locator('[data-testid="usage-model"]').selectOption('');
  ctx.shots.push(await shot(mainPage, 'S16-3-09-usage-dashboard.png'));
  await backToApp(mainPage);
  log('Scenario E PASS');
}

async function verifyUsagePersisted(ctx, mainPage) {
  const report = await mainPage.evaluate(() => window.qoder.usage.report({ range: 'all' }));
  const row = report.bySession.find((x) => x.label.includes('S16_3_USAGE_PING'));
  assert.ok(row, 'usage must survive restart');
  assert.equal(row.inputTokens, ctx.usageSessionInput);
  assert.deepEqual(report.prices[ctx.usageModelKey], { inputPerMTok: 3, outputPerMTok: 15 });
  assert.ok(report.totals.costUsd > 0, 'cost computed after restart');
  log('Phase B: usage persisted');
}

// ---------------------------------------------------------------------------
// F. Processes panel
// ---------------------------------------------------------------------------
async function scenarioProcesses(ctx) {
  const { mainPage, electronApp, mock } = ctx;
  log('Scenario F: processes panel shows running tool call, Stop cancels it, no orphans');
  await electronApp.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.isVisible()) ?? BrowserWindow.getAllWindows()[0];
    win.setSize(1500, 900);
  });
  await startNewMockTask(mainPage);
  await sendPromptFromComposer(mainPage, 'S16_3_SLEEP run a long command');
  const item = mainPage.locator('[data-testid="process-item"][data-status="running"]');
  await poll(
    async () => {
      const allow = mainPage.locator('[data-testid="approval-allow-once"]');
      if ((await allow.count()) > 0) await allow.first().click().catch(() => undefined);
      // Windows display scaling can leave <1400 CSS pixels even after setSize(1500, 900).
      const drawer = mainPage.locator('[data-testid="right-dock-drawer-btn"]');
      if (await drawer.isVisible()) await drawer.click({ timeout: 2000 }).catch(() => undefined);
      return (await item.count()) > 0;
    },
    { timeoutMs: 45000, intervalMs: 200, label: 'running process visible in RightDock' },
  ).catch(async (err) => {
    const diag = await mainPage
      .evaluate(async () => ({
        main: (await window.qoder.processes.list()).map((p) => `${p.sessionId}|${p.status}|${p.command.slice(0, 60)}`),
        dockItems: document.querySelectorAll('[data-testid="process-item"]').length,
        width: window.innerWidth,
        approvals: document.querySelectorAll('[data-testid="approval-allow-once"]').length,
      }))
      .catch((e) => String(e));
    log('F diagnostics', JSON.stringify(diag), 'sleepTool', mock.stats.sleepTool);
    await shot(mainPage, 'S16-3-F-failure-debug.png').catch(() => undefined);
    throw err;
  });
  assert.ok(mock.stats.sleepTool, 'shell tool must be offered to the model');
  const pidsRunning = await poll(() => {
    const pids = findSleepPids();
    return pids.length > 0 ? pids : null;
  }, { timeoutMs: 15000, label: 'sleep node.exe started by the agent' });
  log('sleep pids', pidsRunning.join(','));
  const text = await item.first().innerText();
  assert.ok(text.includes(SLEEP_MARKER), `process row shows the command, got: ${text}`);
  const procId = await item.first().getAttribute('data-process-id');
  const listed = await mainPage.evaluate(() => window.qoder.processes.list());
  assert.ok(listed.some((p) => p.id === procId && p.status === 'running' && p.command.includes(SLEEP_MARKER)));
  await sleep(1200);
  ctx.shots.push(await shot(mainPage, 'S16-3-10-processes-running.png'));

  const dialogMessage = await clickAndConfirm(mainPage, mainPage.locator(`[data-testid="process-stop-${procId}"]`));
  await mainPage
    .locator(`[data-testid="process-item"][data-process-id="${procId}"][data-status="cancelled"]`)
    .waitFor({ state: 'visible', timeout: 15000 });
  assert.match(dialogMessage, /session\/cancel/, 'Stop asks for confirmation');
  await waitTurnIdle(mainPage, 20000);
  await poll(() => findSleepPids().length === 0, { timeoutMs: 15000, label: 'sleep node.exe terminated after Stop' });
  const after = await mainPage.evaluate(() => window.qoder.processes.list());
  const rec = after.find((p) => p.id === procId);
  assert.equal(rec.status, 'cancelled');
  assert.ok(rec.durationMs > 0);
  ctx.shots.push(await shot(mainPage, 'S16-3-11-processes-stopped.png'));
  log('Scenario F PASS');
}

function finalCheckProcesses() {
  assert.equal(findSleepPids().length, 0, 'no orphan sleep node.exe after the run');
}

// ---------------------------------------------------------------------------
// G. Drag & drop into the Composer (PNG + TXT + PDF)
// ---------------------------------------------------------------------------
async function prepareDnd(ctx) {
  const dir = path.join(ctx.tmpRoot, 'dnd-files');
  ctx.dndFiles = {
    png: writeFixture(dir, 'dnd-shot.png', buildPng(16, 16)),
    txt: writeFixture(dir, 'dnd-notes.txt', `notes ${DND_TXT_MARKER}\n`),
    pdf: writeFixture(dir, 'dnd-spec.pdf', buildPdf(`Spec ${DND_PDF_MARKER}`)),
    extra: writeFixture(dir, 'dnd-extra.md', '# extra'),
  };
  const big = path.join(dir, 'dnd-big.bin');
  fs.writeFileSync(big, '');
  fs.truncateSync(big, 21 * 1024 * 1024);
  ctx.dndFiles.big = big;
}

async function dropFilesOnComposer(page, files) {
  await page.evaluate(() => {
    document.getElementById('e2e-dnd-input')?.remove();
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.id = 'e2e-dnd-input';
    input.style.display = 'none';
    document.body.appendChild(input);
  });
  // Files picked through a real <input type=file> carry their OS path (webUtils.getPathForFile),
  // exactly like files dragged from Explorer.
  await page.locator('#e2e-dnd-input').setInputFiles(files);
  await page.evaluate(() => {
    const input = document.getElementById('e2e-dnd-input');
    const zone = document.querySelector('[data-testid="composer-drop-zone"]');
    const dt = new DataTransfer();
    for (const f of input.files) dt.items.add(f);
    for (const type of ['dragenter', 'dragover', 'drop']) {
      zone.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
    }
    input.remove();
  });
}

async function scenarioDnd(ctx) {
  const { mainPage, mock } = ctx;
  const f = ctx.dndFiles;
  log('Scenario G: DnD PNG+TXT+PDF → image block, resource links, docs-reader reads the PDF');
  await startNewMockTask(mainPage);
  const chips = mainPage.locator('[data-testid="composer-attachment-chip"]');

  await dropFilesOnComposer(mainPage, [f.png, f.txt, f.pdf, f.extra]);
  await poll(async () => (await chips.count()) === 4, { timeoutMs: 10000, label: '4 attachment chips' });
  assert.equal(await mainPage.locator('[data-testid="composer-attachment-chip"][data-attachment-kind="image"]').count(), 1);

  await mainPage.locator('[data-testid="composer-attachment-chip"][data-attachment-name="dnd-extra.md"] [data-testid="composer-attachment-remove"]').click();
  await poll(async () => (await chips.count()) === 3, { timeoutMs: 5000, label: 'chip removed' });

  // S20-B: a > 20 MiB binary with an OS path is attached by path, not oversize-skipped.
  await dropFilesOnComposer(mainPage, [f.big]);
  const bigChip = mainPage.locator('[data-testid="composer-attachment-chip"][data-attachment-name="dnd-big.bin"]');
  await poll(async () => (await chips.count()) === 4, { timeoutMs: 5000, label: 'by-path attachment chip' });
  await bigChip.waitFor({ state: 'visible', timeout: 5000 });
  assert.match(await bigChip.innerText(), /by path/i, 'big binary file must be attached by path');
  assert.ok(
    !(await mainPage.locator('body').innerText()).includes('Skipped oversize'),
    'a pathed file is not oversize-skipped',
  );
  const ta = mainPage.locator('[data-testid="composer-drop-zone"] textarea');
  assert.equal(await ta.isEditable(), true, 'errors must not block typing');
  ctx.shots.push(await shot(mainPage, 'S16-3-12-dnd-chips.png'));

  await sendPromptFromComposer(mainPage, 'S16_3_DND what is in these files');
  await clickApprovalsUntilIdle(mainPage, 60000);
  const answer = await poll(
    async () => {
      const t = await mainPage.locator('main').innerText();
      return /DND_PDF_(READ|NOT_READ)|DND_MISSING/.test(t) ? t : null;
    },
    { timeoutMs: 45000, label: 'DnD turn answered' },
  );
  const convo = mock.stats.dndConversation ?? '';
  log('dnd tool', mock.stats.dndTool, 'pdf path', mock.stats.dndPdfPath);
  assert.match(convo, /data:image\/png;base64,|"type":"image/, 'PNG must reach the model as an image block');
  const txtJson = JSON.stringify(f.txt).slice(1, -1);
  assert.ok(convo.includes(txtJson) || convo.includes(f.txt.replace(/\\/g, '/')), 'TXT absolute path must reach the model');
  // Goose expands a file:// resource_link into a "# <absolute path>" header followed by the file text
  // in a code fence; `convo` is JSON, so newlines appear as a literal backslash-n.
  const fence = '`'.repeat(3);
  assert.ok(
    convo.includes(`# ${txtJson}\\n${fence}\\nnotes ${DND_TXT_MARKER}`),
    'TXT must arrive as a resource link (expanded by Goose)',
  );
  assert.ok(!convo.includes('%PDF-'), 'PDF bytes must never be inlined');
  assert.match(mock.stats.dndTool ?? '', /docs-reader__read_document$/);
  assert.ok(answer.includes(`DND_PDF_READ ${DND_PDF_MARKER}`), 'docs-reader must return the PDF text');
  assert.match(mock.stats.dndToolText ?? '', /Type: PDF, 1 page/);
  ctx.shots.push(await shot(mainPage, 'S16-3-13-dnd-answer.png'));
  log('Scenario G PASS');
}

// ---------------------------------------------------------------------------
// H. Desktop control (computer-use UIA MCP) on Notepad, HUD + Esc
// ---------------------------------------------------------------------------
function prepareNotepad(ctx) {
  assert.equal(process.platform, 'win32', 'scenario H needs Windows');
  assert.deepEqual(notepadPids(), [], 'Close Notepad before running scenario H (it must start with 0 notepad.exe)');
  ctx.notepadStateBefore = fs.existsSync(NOTEPAD_STATE_DIR) ? snapshotTree(NOTEPAD_STATE_DIR) : null;
  const dir = path.join(ctx.tmpRoot, 'notepad');
  fs.mkdirSync(dir, { recursive: true });
  ctx.notepadFile = path.join(dir, 'skein-h-notepad.txt');
  fs.writeFileSync(ctx.notepadFile, '');
  ctx.mock.stats.notepadFile = ctx.notepadFile;
}

async function bannerWindowVisible(electronApp) {
  return electronApp.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().some(
      (w) => !w.isDestroyed() && w.webContents.getURL().includes('surface=computer-use-banner') && w.isVisible(),
    ),
  );
}

/**
 * Screenshot of the real desktop that keeps only the HUD banner and Notepad's document area:
 * everything else (other windows, the user's own Notepad tabs) is painted over before saving.
 */
function captureHudShot(file, hwnd, banner) {
  const keep = powershell(
    // Physical pixels for both the screen grab and UI Automation rectangles.
    "Add-Type -Name Dpi -Namespace Skein -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool SetProcessDPIAware();'; " +
      '[Skein.Dpi]::SetProcessDPIAware() | Out-Null; ' +
      'Add-Type -AssemblyName System.Windows.Forms, System.Drawing, UIAutomationClient, UIAutomationTypes; ' +
      '$A = [System.Windows.Automation.AutomationElement]; ' +
      `$win = $A::FromHandle([IntPtr]${Number(hwnd)}); ` +
      '$cond = New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty, [System.Windows.Automation.ControlType]::Document); ' +
      '$doc = $win.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $cond); ' +
      '$r = $doc.Current.BoundingRectangle; ' +
      `$rects = @((New-Object System.Drawing.Rectangle([int]$r.X, [int]$r.Y, [int]$r.Width, [int]$r.Height)), (New-Object System.Drawing.Rectangle(${banner.x}, ${banner.y}, ${banner.width}, ${banner.height}))); ` +
      '$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; ' +
      '$shot = New-Object System.Drawing.Bitmap $b.Width, $b.Height; ' +
      '$g = [System.Drawing.Graphics]::FromImage($shot); $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size); $g.Dispose(); ' +
      '$out = New-Object System.Drawing.Bitmap $b.Width, $b.Height; ' +
      '$o = [System.Drawing.Graphics]::FromImage($out); $o.Clear([System.Drawing.Color]::FromArgb(28, 29, 31)); ' +
      'foreach ($rr in $rects) { $o.DrawImage($shot, $rr, $rr, [System.Drawing.GraphicsUnit]::Pixel) }; $o.Dispose(); ' +
      `$out.Save('${file.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png); $shot.Dispose(); $out.Dispose(); ` +
      "'{0},{1},{2},{3}' -f [int]$r.X, [int]$r.Y, [int]$r.Width, [int]$r.Height",
  );
  log('HUD shot keeps document rect', keep, 'banner', JSON.stringify(banner));
  assert.ok(fs.existsSync(file), `${file} must exist`);
  assert.match(keep, /^\d+,\d+,[1-9]\d*,[1-9]\d*$/, 'Notepad document area must be found for the HUD shot');
  return file;
}

function desktopIsLocked() {
  try {
    const out = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; try { $bmp=New-Object System.Drawing.Bitmap 4,4; $g=[System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen(0,0,0,0,(New-Object System.Drawing.Size 4,4)); $g.Dispose(); $bmp.Dispose(); Write-Output 'unlocked' } catch { Write-Output 'locked' }",
      ],
      { encoding: 'utf8', windowsHide: true },
    ).trim();
    return out !== 'unlocked';
  } catch {
    return false;
  }
}

async function scenarioNotepad(ctx) {
  if (desktopIsLocked()) {
    log('Scenario H (notepad) SKIPPED: the Windows desktop is locked; real Notepad input and screen capture need an unlocked desktop.');
    log('Run S16_3_ONLY=notepad again on an unlocked desktop to verify the Notepad/HUD/Esc scenario (S16-3-14/S16-3-15 were captured on an unlocked run).');
    ctx.notepadMarkerFound = [];
    return;
  }
  try {
    await runNotepadScenario(ctx);
  } finally {
    const left = notepadPids();
    if (left.length > 0) {
      log(`Scenario H cleanup: stopping leftover notepad.exe ${left.join(',')}`);
      powershell(`Stop-Process -Id ${left.join(',')} -Force -ErrorAction SilentlyContinue`);
      await poll(() => notepadPids().length === 0, { timeoutMs: 10000, label: 'leftover notepad stopped' });
    }
    await restoreNotepadState(ctx);
  }
}

function sameTree(a, b) {
  return a.size === b.size && [...a].every(([rel, buf]) => b.get(rel)?.equals(buf));
}

// Notepad keeps writing its session files for a moment after notepad.exe is gone.
async function settledNotepadState() {
  let prev = snapshotTree(NOTEPAD_STATE_DIR);
  for (let i = 0; i < 12; i += 1) {
    await sleep(1500);
    const next = snapshotTree(NOTEPAD_STATE_DIR);
    if (sameTree(prev, next)) return next;
    prev = next;
  }
  return prev;
}

function changedFiles(now, before) {
  return [...new Set([...now.keys(), ...before.keys()])].filter((rel) => {
    const a = now.get(rel);
    const b = before.get(rel);
    return !a || !b || !a.equals(b);
  });
}

async function restoreNotepadState(ctx) {
  if (!ctx.notepadStateBefore) return;
  const after = await settledNotepadState();
  ctx.notepadMarkerFound = [...after].filter(([, buf]) => fileHasMarker(buf, NOTEPAD_MARKER)).map(([rel]) => rel);
  writeBackNotepadState(ctx, after);
}

function writeBackNotepadState(ctx, after) {
  const changed = changedFiles(after, ctx.notepadStateBefore);
  // Notepad rewrites its own session files on exit; put the user's state back byte for byte.
  for (const rel of changed) {
    const target = path.join(NOTEPAD_STATE_DIR, rel);
    const original = ctx.notepadStateBefore.get(rel);
    if (original) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, original);
    } else {
      fs.rmSync(target, { force: true });
    }
  }
  ctx.notepadStateRestored = changed;
  if (changed.length > 0) log(`Notepad session state restored: ${changed.join(', ')}`);
}

async function runNotepadScenario(ctx) {
  const { mainPage, electronApp, mock } = ctx;
  log('Scenario H: computer-use MCP drives Notepad, HUD visible, Esc cancels, closed without saving');
  const list = await mainPage.evaluate(() => window.qoder.mcp.list());
  assert.ok(list.some((s) => s.name === 'computer-use' && s.enabled), 'computer-use MCP enabled by default');
  const cfg = fs.readFileSync(path.join(ctx.gooseRoot, 'config', 'config.yaml'), 'utf8');
  assert.match(cfg, /\n {2}computercontroller:\n {4}enabled: true/, 'builtin computercontroller enabled in the isolated config');

  await startNewMockTask(mainPage);
  await sendPromptFromComposer(mainPage, 'S16_3_NOTEPAD_OPEN type a marker into Notepad');
  await clickApprovalsUntilIdle(mainPage, 90000);
  const opened = await poll(
    async () => {
      const t = await mainPage.locator('main').innerText();
      return /NOTEPAD_(READ_OK|READ_MISSING|TOOLS_MISSING|LAUNCH_FAILED)/.test(t) ? t : null;
    },
    { timeoutMs: 30000, label: 'Notepad turn answered' },
  );
  log('notepad tools', (mock.stats.notepadTools ?? []).join(','), 'hwnd', mock.stats.notepadHwnd);
  assert.ok(opened.includes(`NOTEPAD_READ_OK ${NOTEPAD_MARKER}`), `UIA read back the marker: ${(mock.stats.notepadReadText ?? '').slice(0, 300)}`);
  assert.ok(notepadPids().length > 0, 'notepad.exe is running');

  // S20-G: observation calls (read_text, list_windows, a 4 s wait_for_window) never show the HUD.
  await sendPromptFromComposer(mainPage, 'S16_3_NOTEPAD_OBSERVE read the window');
  const observeSamples = [];
  let observeShot = false;
  await poll(
    async () => {
      const visible = await bannerWindowVisible(electronApp);
      const state = await mainPage.evaluate(() => window.qoder.computerUse.getBannerState());
      const frames = await electronApp.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && w.getTitle() === 'Skein screen frame' && w.isVisible()).length,
      );
      observeSamples.push({ visible, active: state.active, frames });
      const running = (await mainPage.locator('main').innerText()).match(/wait_for_window/i);
      if (running && !observeShot) {
        observeShot = true;
        ctx.shots.push(await shot(mainPage, 'S20-10-observe-no-hud.png'));
      }
      return (await mainPage.locator('main').innerText()).includes('NOTEPAD_OBSERVE_DONE');
    },
    { timeoutMs: 45000, intervalMs: 150, label: 'observe turn answered' },
  );
  if (!observeShot) ctx.shots.push(await shot(mainPage, 'S20-10-observe-no-hud.png'));
  log('observe samples', observeSamples.length, 'with HUD', observeSamples.filter((x) => x.visible || x.active || x.frames).length);
  assert.ok(observeSamples.length >= 10, 'sampled the HUD during the observe turn');
  assert.deepEqual(
    observeSamples.filter((x) => x.visible || x.active || x.frames),
    [],
    'no HUD banner, state or screen frame on read_text / list_windows / wait_for_window',
  );

  await sendPromptFromComposer(mainPage, 'S16_3_NOTEPAD_HOLD launch and wait for a window');
  await poll(() => bannerWindowVisible(electronApp), { timeoutMs: 20000, label: 'HUD banner visible during computer-use call' });
  const banner = await mainPage.evaluate(() => window.qoder.computerUse.getBannerState());
  assert.equal(banner.active, true);
  assert.match(banner.toolName ?? '', /launch_app|computer-use/i);
  assert.ok(computerUseShellPids().length > 0, 'UIA PowerShell worker is running');
  await sleep(800);
  // Only the green pill itself: the banner window is transparent around it.
  const bannerBounds = await electronApp.evaluate(async ({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows().find(
      (w) => !w.isDestroyed() && w.webContents.getURL().includes('surface=computer-use-banner'),
    );
    const b = win.getBounds();
    const pill = await win.webContents.executeJavaScript(
      `JSON.parse(JSON.stringify(document.querySelector('[data-testid="computer-use-banner"]').getBoundingClientRect()))`,
    );
    const scale = screen.getDisplayMatching(b).scaleFactor;
    return {
      x: Math.round((b.x + pill.x) * scale),
      y: Math.round((b.y + pill.y) * scale),
      width: Math.round(pill.width * scale),
      height: Math.round(pill.height * scale),
    };
  });
  ctx.shots.push(captureHudShot(path.join(SHOTS_DIR, 'S16-3-14-hud-notepad.png'), mock.stats.notepadHwnd, bannerBounds));

  powershell("Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('{ESC}')");
  await poll(async () => !(await bannerWindowVisible(electronApp)), { timeoutMs: 10000, label: 'HUD hidden after Esc' });
  await poll(async () => (await mainPage.locator('main').innerText()).includes('Generation stopped by user'), {
    timeoutMs: 15000,
    label: 'turn cancelled by Esc',
  });
  assert.ok(!(await mainPage.locator('main').innerText()).includes('NOTEPAD_HOLD_FINISHED'));
  await poll(() => computerUseShellPids().length === 0, { timeoutMs: 15000, label: 'UIA PowerShell worker stopped after Esc' });
  await waitTurnIdle(mainPage, 15000);
  ctx.shots.push(await shot(mainPage, 'S16-3-15-hud-esc-cancelled.png'));

  await sendPromptFromComposer(mainPage, 'S16_3_NOTEPAD_CLOSE close without saving');
  await clickApprovalsUntilIdle(mainPage, 60000);
  await poll(async () => (await mainPage.locator('main').innerText()).includes('NOTEPAD_CLOSED'), {
    timeoutMs: 30000,
    label: 'close turn answered',
  });
  log('close_document', (mock.stats.notepadCloseDoc ?? '').slice(0, 2000));
  assert.match(mock.stats.notepadCloseDoc ?? '', /"discardedChanges":true/, 'save prompt answered with "Don\'t save"');
  await poll(() => notepadPids().length === 0, { timeoutMs: 15000, label: '0 notepad.exe after close' });
  assert.equal(fs.readFileSync(ctx.notepadFile, 'utf8'), '', 'Notepad closed without saving');
  log('Scenario H PASS');
}

function finalCheckNotepad(ctx) {
  assert.deepEqual(notepadPids(), [], 'no orphan notepad.exe');
  if (ctx.notepadStateBefore) {
    assert.deepEqual(ctx.notepadMarkerFound, [], 'Notepad session must not have kept the test text');
    let restored = snapshotTree(NOTEPAD_STATE_DIR);
    if (!sameTree(restored, ctx.notepadStateBefore)) {
      // Notepad can still drop an empty companion file well after it exited.
      log(`Notepad wrote late session files: ${changedFiles(restored, ctx.notepadStateBefore).join(', ')}`);
      for (const [rel, buf] of restored) assert.ok(!fileHasMarker(buf, NOTEPAD_MARKER), `${rel} has no test text`);
      writeBackNotepadState(ctx, restored);
      restored = snapshotTree(NOTEPAD_STATE_DIR);
    }
    assert.equal(restored.size, ctx.notepadStateBefore.size);
    for (const [rel, buf] of ctx.notepadStateBefore) assert.ok(restored.get(rel)?.equals(buf), `${rel} restored`);
  }
}

const SCENARIOS = [
  { id: 'automations', run: scenarioAutomations, verifyAfterRestart: verifyAutomationsPersisted },
  { id: 'code-index', prepare: prepareCodeIndex, run: scenarioCodeIndex },
  { id: 'checkpoints', prepare: prepareCheckpoints, run: scenarioCheckpoints },
  { id: 'compaction-retry', prepare: prepareCompaction, run: scenarioCompactionRetry },
  { id: 'usage', run: scenarioUsage, verifyAfterRestart: verifyUsagePersisted },
  { id: 'processes', run: scenarioProcesses, finalCheck: finalCheckProcesses },
  { id: 'dnd', prepare: prepareDnd, run: scenarioDnd },
  { id: 'notepad', prepare: prepareNotepad, run: scenarioNotepad, finalCheck: finalCheckNotepad },
];

async function main() {
  const shortcutHygiene = startShortcutHygiene('S16-3-E2E');
  assert.ok(fs.existsSync(GOOSE_BINARY), `goose.exe not found at ${GOOSE_BINARY}`);
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  fs.mkdirSync(GOOSE_ROOT, { recursive: true });
  fs.mkdirSync(USER_DATA_DIR, { recursive: true });

  const baselinePids = getGoosePids();
  const userGooseBefore = snapshotUserGooseDirs();
  const qoderVibeBefore = fs.existsSync(QODER_VIBE_APP_DIR)
    ? execFileSync('git', ['-C', QODER_VIBE_APP_DIR, 'status', '--porcelain'], { encoding: 'utf8' })
    : '';
  const allErrors = [];
  const defaultCwd = path.join(GOOSE_ROOT, 'default-cwd');
  const mock = await startMockOpenAiServer(MOCK_HANDLERS);
  const ctx = { mock, defaultCwd, shots: [], tmpRoot: TMP_ROOT, gooseRoot: GOOSE_ROOT, baselinePids };
  const selected = SCENARIOS.filter((s) => want(s.id));
  assert.ok(selected.length > 0, `No scenarios match S16_3_ONLY=${ONLY.join(',')}`);

  try {
    log(`=== Phase A: ${selected.map((s) => s.id).join(', ')} ===`);
    for (const s of selected) await s.prepare?.(ctx);
    const instA = await launchQoderApp({ QODER_E2E_MOCK_URL: mock.baseUrl, ...(ctx.extraEnv ?? {}) });
    try {
      ctx.mainPage = instA.mainPage;
      ctx.electronApp = instA.electronApp;
      await instA.mainPage.evaluate(() =>
        window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }),
      );
      await sleep(150);
      for (const s of selected) {
        await s.run(ctx);
      }
      allErrors.push(...instA.errors);
    } finally {
      await closeAndVerifyCleanExit(instA.electronApp, baselinePids, 'Instance A');
    }
    for (const s of selected) await s.afterClose?.(ctx);

    log('=== Phase B: restart persistence ===');
    const instB = await launchQoderApp({ QODER_E2E_MOCK_URL: mock.baseUrl, ...(ctx.extraEnv ?? {}) });
    try {
      for (const s of selected) {
        if (s.verifyAfterRestart) await s.verifyAfterRestart(ctx, instB.mainPage);
      }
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
  if (process.platform === 'win32') {
    await poll(() => mcpServerPids('.mjs').length === 0, { timeoutMs: 10000, label: '0 bundled MCP server processes left' });
  }
  for (const s of selected) await s.finalCheck?.(ctx);

  const configYaml = path.join(GOOSE_ROOT, 'config', 'config.yaml');
  assert.equal(hasUtf8Bom(configYaml), false, 'config.yaml must NOT have UTF-8 BOM');
  for (const file of walkFiles(path.join(GOOSE_ROOT, 'data')).filter((f) => /\.(json|md|txt|yaml)$/i.test(f))) {
    assert.equal(hasUtf8Bom(file), false, `${file} must NOT have UTF-8 BOM`);
  }
  assert.deepEqual(snapshotUserGooseDirs(), userGooseBefore, 'User AppData/config Goose directories must remain untouched');
  if (fs.existsSync(QODER_VIBE_APP_DIR)) {
    const after = execFileSync('git', ['-C', QODER_VIBE_APP_DIR, 'status', '--porcelain'], { encoding: 'utf8' });
    assert.equal(after, qoderVibeBefore, 'qoder-vibe-app must remain untouched');
  }

  if (!process.env.S16_3_KEEP_TMP) fs.rmSync(path.join(REPO_ROOT, '.tmp-e2e-s16-3'), { recursive: true, force: true });
  shortcutHygiene.check();
  log(`ALL ${selected.length} SCENARIOS + PHASE B + HYGIENE PASSED (0 errors, clean exit).`);
  for (const f of ctx.shots) log('shot:', path.relative(REPO_ROOT, f));
}

main().catch((err) => {
  console.error('[S16-3-E2E] FAILED:', err);
  process.exitCode = 1;
});
