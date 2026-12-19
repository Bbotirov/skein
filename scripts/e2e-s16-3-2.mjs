import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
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
const TMP_ROOT = path.join(REPO_ROOT, '.tmp-e2e-s16-32', `run-${Date.now()}`);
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
          const marker = /S16_32_[A-Z_]+/.exec(asked)?.[0] ?? 'task';
          const recapText = marker === 'S16_32_WEB' ? '- S16_32 recap: fetched the docs pages\n- Wrote notes.md with the findings' : `- S16_32 recap of ${marker}\n- Turn finished, see the transcript`;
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
        const markers = [...new Set(JSON.stringify(messages).match(/S16_32_[A-Z_]+/g) ?? [])];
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
  await electronApp.close();
  await poll(
    () => getNewGoosePids(baselinePids).length === 0,
    { timeoutMs: 10000, intervalMs: 200, label: `0 lingering goose.exe after ${label}` },
  );
}


const ONLY = (process.env.S16_32_ONLY || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const want = (id) => ONLY.length === 0 || ONLY.includes(id);

function log(...args) {
  console.log('[S16-3.2-E2E]', ...args);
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
function powershell(command) {
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `${command}; exit 0`], {
    encoding: 'utf8',
  }).trim();
}

function mcpServerPids(scriptName) {
  return powershell(
    `Get-CimInstance Win32_Process | Where-Object { $_.Name -notin @('powershell.exe', 'pwsh.exe', 'bash.exe', 'cmd.exe') -and $_.CommandLine -like '*mcp-servers*${scriptName}*' } | ForEach-Object { $_.ProcessId }`,
  )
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

function toolOrFail(body, candidates) {
  const spec = pickToolSpec(body.tools, candidates);
  if (!spec) throw new Error(`mock: none of ${candidates.join(', ')} in ${(body.tools ?? []).map((t) => t?.function?.name).join(', ')}`);
  return spec.name;
}

const WEB_URLS = [
  'https://docs.skein-e2e.invalid/guide/start',
  'https://docs.skein-e2e.invalid/guide/hooks',
  'https://api.skein-e2e.invalid/reference',
];

const SUB_FILES = {
  S16_32_SUB_RED: ['red.html', '<h1>Red</h1>'],
  S16_32_SUB_BLUE: ['blue.html', '<h1>Blue</h1>'],
};

function handleSubagentCall({ body, messages, reply, stats }, first) {
  const marker = /S16_32_SUB_[A-Z]+/.exec(first)?.[0] ?? 'none';
  const step = messages.filter((m) => m.role === 'tool').length;
  const toolNames = (body.tools ?? []).map((t) => t?.function?.name).filter(Boolean);
  const later = (fn) => setTimeout(fn, 900);
  const finish = (summary) => {
    if (toolNames.includes('final_output')) return later(() => reply.tool('final_output', { summary }));
    return reply.text(JSON.stringify({ summary }));
  };
  if (SUB_FILES[marker]) {
    const [file, content] = SUB_FILES[marker];
    if (step === 0) return later(() => writeToolCall(body, reply, path.join(stats.cwd, file), content));
    if (step === 1) return finish(`Created ${file}`);
  }
  return reply.text(JSON.stringify({ summary: 'done' }));
}

function delegateCall(body, instructions) {
  return { name: toolOrFail(body, ['delegate', 'summon__delegate']), args: { instructions } };
}

const MOCK_HANDLERS = {
  __route: (ctx) => {
    const users = ctx.messages.filter((m) => m.role === 'user').map((m) => contentToText(m.content));
    const first = users[0] ?? '';
    if (/^Subagent ID:/.test(first)) {
      handleSubagentCall(ctx, first);
      return true;
    }
    const last = users[users.length - 1] ?? '';
    if (/(^|\n)Subagent \S+ (completed|failed):/.test(last)) {
      ctx.reply.text('S16_32_COLORS_DONE both subagents reported.');
      return true;
    }
    return false;
  },
  S16_32_WEB: ({ body, toolTurns, toolText, reply, stats }) => {
    stats.toolsAtWeb = (body.tools ?? []).map((t) => t?.function?.name).filter(Boolean);
    if (toolTurns.length === 0) {
      const fetchTool = toolOrFail(body, ['fetch__fetch', 'fetch']);
      return reply.tools(WEB_URLS.map((url) => ({ name: fetchTool, args: { url } })));
    }
    if (toolTurns.length === WEB_URLS.length) {
      stats.webToolText = toolText;
      return writeToolCall(body, reply, path.join(stats.cwd, 'notes.md'), '# Notes\n\nS16_32 findings.\n');
    }
    reply.text('S16_32_WEB_DONE pages read, notes.md written.');
  },
  S16_32_HOOK_BLOCK: ({ body, toolTurns, toolText, reply, stats }) => {
    if (toolTurns.length === 0) {
      return reply.tool(toolOrFail(body, ['shell', 'developer__shell']), { command: 'echo S16_32_BLOCKED_CMD' });
    }
    stats.blockToolText = toolText;
    reply.text('S16_32_HOOK_BLOCK_DONE');
  },
  S16_32_CMD: ({ body, userText, toolTurns, toolText, reply, stats, messages }) => {
    stats.cmdUserText = userText;
    if (toolTurns.length === 0) return reply.tool(toolOrFail(body, ['load_skill', 'skills__load_skill']), { name: 'skein-plan' });
    stats.cmdToolText = toolText;
    stats.cmdMessages = JSON.stringify(messages);
    reply.text('S16_32_CMD_DONE plan loaded.');
  },
  S16_32_AGENT: ({ userText, reply, stats }) => {
    stats.agentUserText = userText;
    reply.text('S16_32_AGENT_DONE');
  },
  S16_32_COLORS: ({ body, toolTurns, reply }) => {
    if (toolTurns.length === 0) {
      return reply.tools([
        delegateCall(body, 'S16_32_SUB_RED Create the file red.html containing <h1>Red</h1>.'),
        delegateCall(body, 'S16_32_SUB_BLUE Create the file blue.html containing <h1>Blue</h1>.'),
      ]);
    }
    reply.text('S16_32_COLORS_STARTED');
  },
  // S20-G: the frame is shown only for tools that drive the desktop, so the long call is a launch
  // that waits for a window that never appears (rundll32 without arguments exits at once, shows nothing).
  S16_32_FRAME: ({ body, toolTurns, reply }) => {
    if (toolTurns.length === 0) {
      return reply.tool(toolOrFail(body, ['computer-use__launch_app']), {
        command: 'rundll32.exe',
        wait_title: 'SKEIN_S16_32_NEVER_APPEARS',
        timeout_s: 60,
      });
    }
    reply.text('S16_32_FRAME_FINISHED');
  },
};

const mainText = (page) => page.locator('main').innerText();

async function waitForText(page, text, timeoutMs = 30000) {
  await poll(async () => (await mainText(page)).includes(text), { timeoutMs, label: `text "${text}"` });
}

async function stubShell(electronApp) {
  await electronApp.evaluate(({ shell }) => {
    globalThis.__s1632 = { opened: [], shown: [] };
    shell.openExternal = async (url) => {
      globalThis.__s1632.opened.push(url);
    };
    shell.showItemInFolder = (p) => {
      globalThis.__s1632.shown.push(p);
    };
  });
}

/** The right dock renders from 1400 px; the test display is 1536 px wide, so widen the main window. */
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
  await sleep(200);
  await poll(async () => (await page.evaluate(() => window.innerWidth)) >= 1400, { timeoutMs: 5000, label: 'window at least 1400 px wide' });
}

const shellCalls = (electronApp) => electronApp.evaluate(() => globalThis.__s1632);

async function typeSlash(page, query) {
  const ta = page.locator('[data-testid="composer-drop-zone"] textarea');
  await ta.click();
  await ta.fill('');
  await ta.pressSequentially(`/${query}`);
  await page.locator('[data-testid="slash-menu"]').waitFor({ state: 'visible', timeout: 5000 });
}

// ---------------------------------------------------------------------------
// A + B + C + D: recap, skills & MCP, web reading, sources, artifact
// ---------------------------------------------------------------------------
async function scenarioRecapWeb(ctx) {
  const { mainPage, electronApp, mock } = ctx;
  log('Scenario recap/web-reading: recap, used MCP, pages by domain, artifact');
  await startNewMockTask(mainPage);
  await sendPromptFromComposer(mainPage, 'S16_32_WEB read the hooks docs and write notes');
  await waitTurnIdle(mainPage, 60000);
  await waitForText(mainPage, 'S16_32_WEB_DONE');

  const recap = mainPage.locator('[data-testid="right-dock-recap"]');
  await poll(async () => (await recap.count()) === 1 && (await recap.innerText()).includes('S16_32 recap'), { timeoutMs: 20000, label: 'recap from the model' }).catch(async (err) => {
    const sessions = await mainPage.evaluate(() => window.qoder.sessions.list());
    const recaps = await mainPage.evaluate(async (ids) => Promise.all(ids.map((id) => window.qoder.recap.get(id))), sessions.map((x) => x.sessionId));
    log('recap debug: requests', mock.stats.recapRequests, 'dock recap count', await recap.count(), 'stored', JSON.stringify(recaps));
    log('dock text', (await mainPage.locator('body').innerText()).slice(-1500));
    throw err;
  });
  assert.equal(await recap.getAttribute('data-recap-source'), 'model');
  const recapTime = await mainPage.locator('[data-testid="right-dock-recap-time"]').innerText();
  assert.match(recapTime, /\d{1,2}:\d{2}/, `recap shows a local time, got "${recapTime}"`);
  const lines = await mainPage.locator('[data-testid="right-dock-recap-line"]').count();
  assert.ok(lines >= 2 && lines <= 4, `recap has 2-4 lines, got ${lines}`);
  assert.ok(mock.stats.recapRequests >= 1, 'recap was requested from the active model');

  const used = await mainPage
    .locator('[data-testid="right-dock-used-item"]')
    .evaluateAll((els) => els.map((e) => `${e.getAttribute('data-kind')}:${e.getAttribute('data-name')}:${e.getAttribute('data-count')}`));
  log('used in task', used.join(' '));
  assert.ok(used.some((u) => u.startsWith('mcp:fetch:3')), 'fetch MCP used 3 times');
  assert.ok(used.some((u) => u.startsWith('mcp:developer:')), 'developer extension used (write)');

  const domains = await mainPage.locator('[data-testid="right-dock-web-domain"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-domain')));
  assert.deepEqual([...domains].sort(), ['api.skein-e2e.invalid', 'docs.skein-e2e.invalid']);
  const pages = mainPage.locator('[data-testid="right-dock-web-page"]');
  assert.equal(await pages.count(), 3, 'three distinct pages');
  await shot(mainPage, 'S16-32-01-recap.png');
  ctx.shots.push('S16-32-01-recap.png');
  await pages.first().click();
  await poll(async () => (await shellCalls(electronApp)).opened.length === 1, { timeoutMs: 5000, label: 'openExternal called' });
  const opened = (await shellCalls(electronApp)).opened[0];
  assert.ok(WEB_URLS.includes(opened), `opened a task page, got ${opened}`);
  await mainPage.locator('[data-testid="right-dock-web-reading"]').scrollIntoViewIfNeeded();
  await shot(mainPage, 'S16-32-02-web-reading.png');
  ctx.shots.push('S16-32-02-web-reading.png');

  const artifact = mainPage.locator('[data-testid="right-dock-artifact-item"]', { hasText: 'notes.md' });
  await artifact.waitFor({ state: 'visible', timeout: 5000 });
  // S20-C: a click previews the artifact; Show in folder lives in its context menu.
  await artifact.click();
  await poll(async () => (await mainPage.locator('[data-testid="preview-name"]').textContent().catch(() => '')) === 'notes.md', { timeoutMs: 8000, label: 'preview of notes.md' });
  await mainPage.keyboard.press('Escape');
  await artifact.click({ button: 'right' });
  await mainPage.locator('[data-testid="file-menu-reveal"]').click();
  await poll(async () => (await shellCalls(electronApp)).shown.some((p) => p.endsWith('notes.md')), { timeoutMs: 5000, label: 'showItemInFolder(notes.md)' });
  log('Scenario recap/web-reading PASS');
}

// ---------------------------------------------------------------------------
// E: real Goose plugin hooks
// ---------------------------------------------------------------------------
async function scenarioHooks(ctx) {
  const { mainPage } = ctx;
  log('Scenario hooks: per-turn hook runs, PreToolUse block rule, Test button, invalid plugin status');
  const snap = await mainPage.evaluate(() => window.qoder.hooks.snapshot());
  assert.equal(snap.available, true, `hooks available: ${snap.unavailableReason ?? ''}`);
  assert.ok(snap.plugins.some((p) => p.name === 'skein-hooks' && p.enabled), 'skein-hooks plugin installed');

  await startNewMockTask(mainPage);
  await sendPromptFromComposer(mainPage, 'S16_32_HOOK_BLOCK run a forbidden command');
  await waitTurnIdle(mainPage, 45000);
  await waitForText(mainPage, 'S16_32_HOOK_BLOCK_DONE');
  // Without a rule the command runs; the turn records the full event chain.
  const firstHooks = mainPage.locator('[data-testid="turn-hooks"]').last();
  await firstHooks.waitFor({ state: 'visible', timeout: 15000 });
  await firstHooks.locator('[data-testid="turn-hooks-toggle"]').click();
  const events = await firstHooks.locator('[data-testid="turn-hook-run"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-event')));
  log('hook events of the turn', [...new Set(events)].join(' '));
  for (const ev of ['UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop']) assert.ok(events.includes(ev), `hook event ${ev} recorded`);
  assert.doesNotMatch(ctx.mock.stats.blockToolText ?? '', /S16_32 rule blocks/, 'no block without a rule');
  await firstHooks.scrollIntoViewIfNeeded();
  await shot(mainPage, 'S16-32-03-turn-hooks.png');
  ctx.shots.push('S16-32-03-turn-hooks.png');

  await mainPage.evaluate(() =>
    window.qoder.hooks.saveRules([{ id: 'e2e-block', enabled: true, toolPattern: 'shell', inputPattern: 'S16_32_BLOCKED', reason: 'S16_32 rule blocks this command' }]),
  );
  await sendPromptFromComposer(mainPage, 'S16_32_HOOK_BLOCK run it again');
  await waitTurnIdle(mainPage, 45000);
  await poll(async () => (await mainText(mainPage)).split('S16_32_HOOK_BLOCK_DONE').length === 3, { timeoutMs: 20000, label: 'second block turn done' });
  assert.match(ctx.mock.stats.blockToolText ?? '', /S16_32 rule blocks this command/, `shell call denied by the hook, tool text: ${ctx.mock.stats.blockToolText}`);
  const lastHooks = mainPage.locator('[data-testid="turn-hooks"]').last();
  await poll(async () => (await lastHooks.getAttribute('data-count')) !== null, { timeoutMs: 10000, label: 'hooks of the blocked turn' });
  await lastHooks.locator('[data-testid="turn-hooks-toggle"]').click();
  await poll(async () => (await lastHooks.locator('[data-testid="turn-hook-run"][data-status="blocked"]').count()) >= 1, {
    timeoutMs: 10000,
    label: 'blocked hook run shown',
  });
  await mainPage.evaluate(() => window.qoder.hooks.saveRules([]));

  await mainPage.locator('.left-rail button[title="Extensions"]').click();
  await mainPage.locator('[data-testid="extensions-tab-hooks"]').click();
  await mainPage.locator('[data-testid="hooks-overview"]').waitFor({ state: 'visible', timeout: 5000 });
  assert.ok((await mainPage.locator('[data-testid="hooks-recent-run"]').count()) > 0, 'recent runs listed');
  await shot(mainPage, 'S16-32-04-extensions-hooks.png');
  ctx.shots.push('S16-32-04-extensions-hooks.png');
  await mainPage.locator('[data-testid="hooks-open-settings"]').click();
  await mainPage.locator('[data-testid="hooks-test-btn"]').click();
  const result = mainPage.locator('[data-testid="hooks-test-result"]');
  await result.waitFor({ state: 'visible', timeout: 15000 });
  assert.equal(await result.getAttribute('data-ok'), 'true', `test hook ran: ${await result.innerText()}`);
  await shot(mainPage, 'S16-32-05-settings-hooks.png');
  ctx.shots.push('S16-32-05-settings-hooks.png');

  const broken = path.join(ctx.tmpRoot, 'broken-ws');
  const pluginDir = path.join(broken, '.agents', 'plugins', 'broken-hooks');
  fs.mkdirSync(path.join(pluginDir, '.plugin'), { recursive: true });
  fs.mkdirSync(path.join(pluginDir, 'hooks'), { recursive: true });
  fs.writeFileSync(path.join(pluginDir, '.plugin', 'plugin.json'), '{"name":"broken-hooks","version":"1.0.0"}');
  fs.writeFileSync(path.join(pluginDir, 'hooks', 'hooks.json'), '{ not json');
  const brokenSnap = await mainPage.evaluate((cwd) => window.qoder.hooks.snapshot(cwd), broken);
  const bp = brokenSnap.plugins.find((p) => p.name === 'broken-hooks');
  assert.ok(bp && bp.status === 'invalid' && /not valid JSON/.test(bp.statusDetail ?? ''), `invalid plugin reported clearly: ${JSON.stringify(bp)}`);
  await backToApp(mainPage);
  log('Scenario hooks PASS');
}

// ---------------------------------------------------------------------------
// F: "/" palette — filter, keyboard, chips; a command really runs load_skill
// ---------------------------------------------------------------------------
async function scenarioSlashMenu(ctx) {
  const { mainPage, mock } = ctx;
  log('Scenario slash-menu: palette, agent chip, command chip runs load_skill');
  await startNewMockTask(mainPage);
  await typeSlash(mainPage, '');
  const items = mainPage.locator('[data-testid="slash-item"]');
  await poll(async () => (await items.count()) > 20, { timeoutMs: 5000, label: 'palette filled' });
  const cats = await items.evaluateAll((els) => els.map((e) => `${e.getAttribute('data-category')}:${e.getAttribute('data-name')}`));
  const commands = cats.filter((c) => c.startsWith('commands:')).map((c) => c.split(':')[1]);
  for (const c of ['plan', 'build', 'test', 'review', 'commit', 'pr', 'ship', 'deploy', 'debug', 'audit', 'checkpoint', 'handoff', 'docs', 'security-scan', 'deps']) {
    assert.ok(commands.includes(c), `command /${c} listed`);
  }
  assert.ok(!commands.includes('compact'), 'no /compact on the new-task screen (no task to compact)');
  assert.ok(cats.some((c) => c.startsWith('skills:')), 'skills listed');
  assert.ok(cats.includes('agents:researcher'), 'researcher agent listed');
  const skillNames = new Set((await mainPage.evaluate(() => window.qoder.knowledge.listSkills())).filter((s) => s.enabled).map((s) => s.slug));
  for (const c of cats) {
    const [cat, name] = c.split(':');
    if (cat === 'commands' || cat === 'skills') assert.ok(skillNames.has(name), `/${name} is backed by an enabled skill`);
  }
  await shot(mainPage, 'S16-32-06-slash-menu.png');
  ctx.shots.push('S16-32-06-slash-menu.png');

  await mainPage.locator('[data-testid="composer-drop-zone"] textarea').pressSequentially('research');
  await poll(async () => (await items.count()) >= 1 && (await items.first().getAttribute('data-name')) === 'researcher', { timeoutMs: 3000, label: 'filtered to researcher' });
  await mainPage.keyboard.press('Enter');
  const chips = mainPage.locator('[data-testid="composer-slash-chip"]');
  await poll(async () => (await chips.count()) === 1, { timeoutMs: 3000, label: 'agent chip' });
  assert.equal(await chips.first().getAttribute('data-name'), 'researcher');
  assert.equal(await mainPage.locator('[data-testid="slash-menu"]').count(), 0, 'palette closed after pick');

  await typeSlash(mainPage, 'pla');
  await mainPage.keyboard.press('Escape');
  assert.equal(await mainPage.locator('[data-testid="slash-menu"]').count(), 0, 'Esc closes the palette');
  await typeSlash(mainPage, 'pla');
  await mainPage.keyboard.press('ArrowDown');
  await mainPage.keyboard.press('ArrowUp');
  assert.equal(await items.first().getAttribute('aria-selected'), 'true', 'keyboard selection wraps back to the first item');
  await mainPage.keyboard.press('Enter');
  await poll(async () => (await chips.count()) === 2, { timeoutMs: 3000, label: 'command chip' });
  await mainPage.locator('[data-testid="composer-slash-chip"][data-name="researcher"] [data-testid="composer-slash-chip-remove"]').click();
  await poll(async () => (await chips.count()) === 1, { timeoutMs: 3000, label: 'agent chip removed' });
  assert.equal(await chips.first().getAttribute('data-name'), 'plan');

  await sendPromptFromComposer(mainPage, 'S16_32_CMD plan a login page');
  await waitTurnIdle(mainPage, 45000);
  await waitForText(mainPage, 'S16_32_CMD_DONE');
  assert.match(mock.stats.cmdUserText, /Command \/plan: load the `skein-plan` skill with load_skill/, 'prompt asks for load_skill');
  if (process.env.S16_32_DUMP) fs.writeFileSync(path.join(TMP_ROOT, 'cmd-messages.json'), mock.stats.cmdMessages ?? '');
  assert.match(mock.stats.cmdToolText ?? '', /Restate the goal/, `load_skill returned the real /plan SKILL.md, got: ${(mock.stats.cmdToolText ?? '').slice(0, 300)}`);

  await typeSlash(mainPage, 'research');
  await mainPage.keyboard.press('Enter');
  await sendPromptFromComposer(mainPage, 'S16_32_AGENT survey the auth options');
  await waitTurnIdle(mainPage, 30000);
  assert.match(mock.stats.agentUserText, /delegate tool/, 'agent chip turns into a delegate instruction');
  assert.match(mock.stats.agentUserText, /research subagent/, 'built-in researcher persona passed');
  log('Scenario slash-menu PASS');
}

// ---------------------------------------------------------------------------
// G + H: manual /compact, context popover, /clear
// ---------------------------------------------------------------------------
const compactNotices = async (page) => (await mainText(page)).split('manual /compact').length - 1;

async function scenarioCompact(ctx) {
  const { mainPage } = ctx;
  log('Scenario compact: /compact from the palette, session continues');
  await mainPage.locator('[data-testid="composer-plus-compact"]').count().then((n) => assert.equal(n, 0, 'plus menu closed'));
  await typeSlash(mainPage, 'compact');
  assert.equal(await mainPage.locator('[data-testid="slash-item"]').first().getAttribute('data-name'), 'compact');
  await mainPage.keyboard.press('Enter');
  await poll(async () => (await compactNotices(mainPage)) === 1, { timeoutMs: 45000, label: 'manual /compact notice' });
  await waitTurnIdle(mainPage, 30000);
  await sendPromptFromComposer(mainPage, 'S16_32_AFTER_COMPACT still here?');
  await waitTurnIdle(mainPage, 30000);
  await waitForText(mainPage, 'S16_3_MOCK_OK');
  log('Scenario compact PASS');
}

async function scenarioContextPopover(ctx) {
  const { mainPage } = ctx;
  log('Scenario context-popover: breakdown, Esc, Compress');
  const meter = mainPage.locator('[data-testid="context-meter"]');
  const pop = mainPage.locator('[data-testid="context-popover"]');
  await meter.click();
  await pop.waitFor({ state: 'visible', timeout: 5000 });
  const rows = await pop.locator('[data-testid="context-popover-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-row')));
  assert.deepEqual(rows, ['systemPrompt', 'systemTools', 'skills', 'messages', 'other']);
  const popText = await pop.innerText();
  assert.match(popText, /Context window/);
  assert.match(popText, /Skills \(\d+\)/);
  assert.match(popText, /estimated where the engine does not expose token counts/);
  assert.match(await pop.locator('[data-testid="context-popover-percent"]').innerText(), /^\d+%$/);
  const messagesBefore = await pop.locator('[data-testid="context-popover-row"][data-row="messages"]').innerText();
  await shot(mainPage, 'S16-32-08-context-popover.png');
  ctx.shots.push('S16-32-08-context-popover.png');
  await mainPage.keyboard.press('Escape');
  await poll(async () => (await pop.count()) === 0, { timeoutMs: 3000, label: 'popover closed by Esc' });

  await sendPromptFromComposer(mainPage, `S16_32_GROW ${'more context '.repeat(200)}`);
  await waitTurnIdle(mainPage, 30000);
  await meter.click();
  await pop.waitFor({ state: 'visible', timeout: 5000 });
  const messagesAfter = await pop.locator('[data-testid="context-popover-row"][data-row="messages"]').innerText();
  log('messages row before/after:', messagesBefore.replace(/\s+/g, ' '), '|', messagesAfter.replace(/\s+/g, ' '));
  assert.notEqual(messagesAfter, messagesBefore, 'numbers update after a turn');

  const before = await compactNotices(mainPage);
  await pop.locator('[data-testid="context-popover-compress"]').click();
  await poll(async () => (await compactNotices(mainPage)) > before, { timeoutMs: 45000, label: 'manual /compact notice from Compress' });
  await poll(async () => (await pop.count()) === 0, { timeoutMs: 10000, label: 'popover closed after Compress' });
  await waitTurnIdle(mainPage, 30000);
  log('Scenario context-popover PASS');
}

async function scenarioClear(ctx) {
  const { mainPage, mock } = ctx;
  log('Scenario clear: new session, same workspace, old one kept');
  const before = await mainPage.evaluate(() => window.qoder.sessions.list());
  const oldIds = new Set(before.map((s) => s.sessionId));
  assert.ok((await mainText(mainPage)).includes('S16_32_CMD_DONE'), 'old task transcript visible before /clear');
  await typeSlash(mainPage, 'clear');
  await mainPage.keyboard.press('Enter');
  await poll(async () => (await mainPage.locator('body').innerText()).includes('Conversation cleared — previous session saved'), {
    timeoutMs: 15000,
    intervalMs: 100,
    label: 'clear toast',
  });
  const sidebarIds = () => mainPage.locator('[data-testid^="sidebar-task-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid').slice('sidebar-task-'.length)));
  const newId = await poll(async () => (await sidebarIds()).find((id) => !oldIds.has(id)), { timeoutMs: 15000, label: 'new session in the sidebar' });
  const old = before.find((x) => x.sessionId !== newId && x.title.startsWith('S16_32_CMD'));
  assert.ok(old, `old session kept: ${JSON.stringify(before.map((x) => x.title))}`);
  await poll(async () => !(await mainText(mainPage)).includes('S16_32_CMD_DONE'), { timeoutMs: 5000, label: 'empty chat after /clear' });
  await shot(mainPage, 'S16-32-07-clear.png');
  ctx.shots.push('S16-32-07-clear.png');
  await sendPromptFromComposer(mainPage, 'S16_32_AFTER_CLEAR hello');
  await waitTurnIdle(mainPage, 30000);
  const userTexts = mock.stats.lastMessages.filter((m) => m.role === 'user').map((m) => contentToText(m.content)).join('\n');
  assert.ok(!userTexts.includes('S16_32_CMD'), 'the new session does not carry the old conversation');
  const created = (await mainPage.evaluate(() => window.qoder.sessions.list())).find((x) => x.sessionId === newId);
  assert.ok(created, 'new Goose session listed once it has a message');
  assert.equal(path.resolve(created.cwd), path.resolve(old.cwd), 'same workspace cwd');
  assert.equal(created.modelId, old.modelId, 'same model');
  assert.equal(created.title, old.title, 'same task title');
  assert.ok((await sidebarIds()).includes(old.sessionId), 'old session still in the sidebar history');
  await mainPage.locator(`[data-testid="sidebar-task-${old.sessionId}"]`).click();
  await waitForText(mainPage, 'S16_32_CMD_DONE', 20000);
  log('Scenario clear PASS');
}

// ---------------------------------------------------------------------------
// I: distinct, stable subagent colors
// ---------------------------------------------------------------------------
async function subagentColors(page) {
  return page.locator('[data-testid="subagent-card"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-subagent-color')));
}

async function scenarioSubagentColors(ctx) {
  const { mainPage } = ctx;
  log('Scenario subagent-colors: two delegates get different identity colors');
  await startNewMockTask(mainPage);
  await sendPromptFromComposer(mainPage, 'S16_32_COLORS make two pages via subagents');
  await poll(async () => (await mainPage.locator('[data-testid="subagent-card"]').count()) === 2, { timeoutMs: 30000, label: '2 subagent cards' });
  await poll(
    async () => (await mainPage.locator('[data-testid="subagent-card"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-status')))).every((s) => s === 'completed'),
    { timeoutMs: 45000, label: 'subagents completed' },
  );
  await waitTurnIdle(mainPage, 30000);
  const colors = await subagentColors(mainPage);
  assert.equal(colors.length, 2);
  assert.ok(colors.every((c) => /^#[0-9A-F]{6}$/i.test(c)), `hex colors, got ${colors}`);
  assert.notEqual(colors[0], colors[1], 'two subagents differ in color');
  const dock = await mainPage.locator('[data-testid="right-dock-subagent"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-subagent-color')));
  assert.deepEqual([...dock].sort(), [...colors].sort(), 'right dock rows use the same identity colors');
  ctx.subagentTaskColors = colors;
  await mainPage.locator('[data-testid="subagent-card"]').first().scrollIntoViewIfNeeded();
  await shot(mainPage, 'S16-32-09-subagent-colors.png');
  ctx.shots.push('S16-32-09-subagent-colors.png');
  log('Scenario subagent-colors PASS', colors.join(' '));
}

async function verifyColorsAfterRestart(ctx, page) {
  const list = await page.evaluate(() => window.qoder.sessions.list());
  const s = list.find((x) => x.title.includes('S16_32_COLORS'));
  assert.ok(s, 'colors task kept');
  await page.locator(`[data-testid="sidebar-task-${s.sessionId}"]`).click();
  await poll(async () => (await page.locator('[data-testid="subagent-card"]').count()) === 2, { timeoutMs: 20000, label: 'cards after restart' });
  assert.deepEqual(await subagentColors(page), ctx.subagentTaskColors, 'same colors after restart');
  log('Phase B: subagent colors stable after restart');
}

// ---------------------------------------------------------------------------
// J: diffuse mint edge, click-through, Esc
// ---------------------------------------------------------------------------
async function frameState(electronApp) {
  return electronApp.evaluate(({ BrowserWindow, screen }) => {
    const frames = BrowserWindow.getAllWindows()
      .filter((w) => !w.isDestroyed() && w.getTitle() === 'Skein screen frame')
      .map((w) => ({
        visible: w.isVisible(),
        bounds: w.getBounds(),
        hwnd: Number(w.getNativeWindowHandle().readBigUInt64LE(0)),
      }));
    return { displays: screen.getAllDisplays().map((d) => ({ id: d.id, bounds: d.bounds })), frames };
  });
}

/** Alpha profile of the frame's own rendering (left edge, mid-height): independent of what is behind it. */
async function frameAlphaProfile(electronApp) {
  return electronApp.evaluate(async ({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.getTitle() === 'Skein screen frame' && x.isVisible());
    const img = await w.webContents.capturePage();
    const { width, height } = img.getSize();
    const scale = width / w.getBounds().width;
    const bmp = img.toBitmap();
    const y = Math.floor(height / 2);
    const xs = [0, 1, 3, 8, 16, 24, 32, 40, 48, 56, 70, 100];
    return xs.map((x) => {
      const px = Math.round(x * scale);
      const i = (y * width + px) * 4;
      return { x, b: bmp[i], g: bmp[i + 1], r: bmp[i + 2], a: bmp[i + 3] };
    });
  });
}

function windowStyles(hwnds) {
  const out = powershell(
    "Add-Type -Name W -Namespace Skein -MemberDefinition '" +
      '[DllImport("user32.dll")] public static extern long GetWindowLongPtr(IntPtr h, int i); ' +
      '[DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(System.Drawing.Point p); ' +
      '[DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint f); ' +
      "[DllImport(\"user32.dll\")] public static extern bool GetWindowRect(IntPtr h, out RECT r); public struct RECT { public int L, T, R, B; }' -ReferencedAssemblies System.Drawing; " +
      `foreach ($h in @(${hwnds.join(',')})) { $p = [IntPtr]$h; $ex = [Skein.W]::GetWindowLongPtr($p, -20); $r = New-Object Skein.W+RECT; [void][Skein.W]::GetWindowRect($p, [ref]$r); ` +
      '$pt = New-Object System.Drawing.Point(($r.L + 20), [int](($r.T + $r.B) / 2)); $hit = [Skein.W]::GetAncestor([Skein.W]::WindowFromPoint($pt), 2); ' +
      "'{0}|{1}|{2}' -f $h, $ex, $hit }",
  );
  return out
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => {
      const [hwnd, ex, hit] = l.split('|').map(Number);
      return { hwnd, ex, hit };
    });
}

function captureEdgeShot(file) {
  // Real screen grab of the primary screen's left edge band, enlarged 2x (nearest neighbour) so the falloff is visible.
  powershell(
    "Add-Type -Name Dpi -Namespace Skein3 -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool SetProcessDPIAware();'; " +
      '[Skein3.Dpi]::SetProcessDPIAware() | Out-Null; Add-Type -AssemblyName System.Windows.Forms, System.Drawing; ' +
      '$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $w = 480; $h = 360; ' +
      '$src = New-Object System.Drawing.Bitmap $w, $h; $g = [System.Drawing.Graphics]::FromImage($src); ' +
      '$g.CopyFromScreen($b.X, $b.Y, 0, 0, (New-Object System.Drawing.Size($w, $h))); $g.Dispose(); ' +
      '$out = New-Object System.Drawing.Bitmap ($w * 2), ($h * 2); $o = [System.Drawing.Graphics]::FromImage($out); ' +
      '$o.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor; $o.DrawImage($src, 0, 0, ($w * 2), ($h * 2)); $o.Dispose(); ' +
      `$out.Save('${file.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png); $src.Dispose(); $out.Dispose()`,
  );
  assert.ok(fs.existsSync(file), `${file} must exist`);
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

async function scenarioDiffuseFrame(ctx) {
  const { mainPage, electronApp } = ctx;
  log('Scenario diffuse-frame: soft mint glow fading inward, click-through, Esc');
  if (desktopIsLocked()) {
    log('Scenario diffuse-frame SKIPPED: the Windows desktop is locked; real screen capture of the mint frame and SendKeys Esc need an unlocked desktop.');
    return;
  }
  await startNewMockTask(mainPage);
  await sendPromptFromComposer(mainPage, 'S16_32_FRAME wait for a window');
  const shown = await poll(
    async () => {
      const st = await frameState(electronApp);
      return st.frames.filter((f) => f.visible).length === st.displays.length ? st : null;
    },
    { timeoutMs: 30000, label: 'frame visible on every display' },
  );
  for (const s of windowStyles(shown.frames.map((f) => f.hwnd))) {
    assert.ok((s.ex & 0x20) !== 0, `WS_EX_TRANSPARENT on ${s.hwnd}`);
    assert.notEqual(s.hit, s.hwnd, 'hit-test inside the glow passes through');
  }
  await sleep(600);
  const profile = await frameAlphaProfile(electronApp);
  log('frame profile', profile.map((p) => `${p.x}:a${p.a}/g${p.g}`).join(' '));
  const a = Object.fromEntries(profile.map((p) => [p.x, p.a]));
  assert.ok(a[0] <= Math.round(255 * 0.51), `visible edge pixel opacity <= 0.5 (hairline over glow), got ${a[0]}`);
  assert.ok(a[1] < 255 * 0.5, `no solid line: alpha next to the hairline is ${a[1]}`);
  for (const [x1, x2] of [[1, 8], [8, 16], [16, 32], [32, 48]]) {
    assert.ok(a[x1] >= a[x2], `alpha falls off inward: a(${x1})=${a[x1]} >= a(${x2})=${a[x2]}`);
  }
  assert.ok(a[1] > a[32], 'glow is a gradient, not flat');
  assert.ok(a[16] > 0, 'glow still present 16px in');
  assert.ok(a[70] <= 2 && a[100] <= 1, `glow gone past ~56px: a(70)=${a[70]} a(100)=${a[100]}`);
  const tint = profile.find((p) => p.x === 3);
  assert.ok(tint.g >= tint.r && tint.g >= tint.b, `glow is mint: ${JSON.stringify(tint)}`);
  captureEdgeShot(path.join(SHOTS_DIR, 'S16-32-10-diffuse-frame.png'));
  ctx.shots.push('S16-32-10-diffuse-frame.png');

  powershell("Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('{ESC}')");
  await poll(async () => (await frameState(electronApp)).frames.every((f) => !f.visible), { timeoutMs: 10000, label: 'frames hidden after Esc' });
  await waitTurnIdle(mainPage, 20000);
  log('Scenario diffuse-frame PASS');
}

const SCENARIOS = [
  { id: 'recap', run: scenarioRecapWeb },
  { id: 'hooks', run: scenarioHooks },
  { id: 'slash-menu', run: scenarioSlashMenu },
  { id: 'compact', run: scenarioCompact },
  { id: 'context-popover', run: scenarioContextPopover },
  { id: 'clear', run: scenarioClear },
  { id: 'subagent-colors', run: scenarioSubagentColors, verifyAfterRestart: verifyColorsAfterRestart },
  { id: 'diffuse-frame', run: scenarioDiffuseFrame },
];

async function main() {
  const shortcutHygiene = startShortcutHygiene('S16-32-E2E');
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
  const mock = await startMockOpenAiServer(MOCK_HANDLERS);
  Object.assign(mock.stats, { cwd: defaultCwd });
  const ctx = { mock, defaultCwd, shots: [], tmpRoot: TMP_ROOT, gooseRoot: GOOSE_ROOT, baselinePids };
  const selected = SCENARIOS.filter((s) => want(s.id));
  assert.ok(selected.length > 0, `No scenarios match S16_32_ONLY=${ONLY.join(',')}`);

  try {
    log(`=== Phase A: ${selected.map((s) => s.id).join(', ')} ===`);
    const instA = await launchQoderApp({ QODER_E2E_MOCK_URL: mock.baseUrl });
    try {
      ctx.mainPage = instA.mainPage;
      ctx.electronApp = instA.electronApp;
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

    if (selected.some((s) => s.verifyAfterRestart)) {
      log('=== Phase B: restart persistence ===');
      const instB = await launchQoderApp({ QODER_E2E_MOCK_URL: mock.baseUrl });
      try {
        await widenMainWindow(instB.electronApp, instB.mainPage);
        for (const s of selected) if (s.verifyAfterRestart) await s.verifyAfterRestart(ctx, instB.mainPage);
        allErrors.push(...instB.errors);
      } finally {
        await closeAndVerifyCleanExit(instB.electronApp, baselinePids, 'Instance B');
      }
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
  const configYaml = path.join(GOOSE_ROOT, 'config', 'config.yaml');
  assert.equal(hasUtf8Bom(configYaml), false, 'config.yaml must NOT have UTF-8 BOM');
  for (const f of [
    ...walkFiles(path.join(GOOSE_ROOT, 'data', 'hooks')),
    ...walkFiles(path.join(GOOSE_ROOT, '.agents', 'plugins')),
    ...walkFiles(path.join(GOOSE_ROOT, 'qoder-ui')).filter((x) => x.endsWith('recaps.json')),
  ]) {
    assert.equal(hasUtf8Bom(f), false, `${path.relative(GOOSE_ROOT, f)} must NOT have UTF-8 BOM`);
  }
  assert.deepEqual(snapshotUserGooseDirs(), userGooseBefore, 'User AppData/config Goose directories must remain untouched');
  assert.deepEqual(snapshotDir(userAgentsDir), userAgentsBefore, '~/.agents must remain untouched');
  if (fs.existsSync(QODER_VIBE_APP_DIR)) {
    const after = execFileSync('git', ['-C', QODER_VIBE_APP_DIR, 'status', '--porcelain'], { encoding: 'utf8' });
    assert.equal(after, qoderVibeBefore, 'qoder-vibe-app must remain untouched');
  }

  if (!process.env.S16_32_KEEP_TMP) fs.rmSync(path.join(REPO_ROOT, '.tmp-e2e-s16-32'), { recursive: true, force: true });
  shortcutHygiene.check();
  log(`ALL ${selected.length} SCENARIOS${selected.some((s) => s.verifyAfterRestart) ? ' + PHASE B' : ''} + HYGIENE PASSED (0 errors, clean exit).`);
  for (const f of ctx.shots) log('shot:', f);
}

main().catch((err) => {
  console.error('[S16-3.2-E2E] FAILED:', err);
  process.exitCode = 1;
});
