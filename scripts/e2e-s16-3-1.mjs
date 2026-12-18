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
import { clickAndConfirm } from './lib/confirm.mjs';

const require = createRequire(import.meta.url);
const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DESKTOP_DIR = path.join(REPO_ROOT, 'ui', 'desktop');
const SHOTS_DIR = path.join(REPO_ROOT, 'docs', 'shots');
const TMP_ROOT = path.join(REPO_ROOT, '.tmp-e2e-s16-31', `run-${Date.now()}`);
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
        const markers = [...new Set(JSON.stringify(messages).match(/S16_3_[A-Z_]+/g) ?? [])];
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


const ONLY = (process.env.S16_31_ONLY || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const want = (id) => ONLY.length === 0 || ONLY.includes(id);

function log(...args) {
  console.log('[S16-3.1-E2E]', ...args);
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

const SLEEP_MARKER = 'S16_31_SUB_SLEEP_MARKER';
const SLEEP_COMMAND = `node -e "setTimeout(() => {}, 90000)" ${SLEEP_MARKER}`;

function findSleepPids() {
  return powershell(
    `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*${SLEEP_MARKER}*' } | ForEach-Object { $_.ProcessId }`,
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

const SUB_FILES = {
  S16_31_SUB_HELLO: ['hello.html', '<h1>Hello</h1>'],
  S16_31_SUB_GOODBYE: ['goodbye.html', '<h1>Goodbye</h1>'],
};

/** A delegate's own LLM calls: first user message is "Subagent ID: <id>\n\n<instructions>". */
function handleSubagentCall({ body, messages, reply, stats }, first) {
  const marker = /S16_31_SUB_[A-Z]+/.exec(first)?.[0] ?? 'none';
  const step = messages.filter((m) => m.role === 'tool').length;
  const toolNames = (body.tools ?? []).map((t) => t?.function?.name).filter(Boolean);
  stats.subagentCalls.push({ marker, step, at: Date.now(), hasFinal: toolNames.includes('final_output') });
  const later = (fn) => setTimeout(fn, stats.subDelayMs);
  const finish = (summary) => {
    if (toolNames.includes('final_output')) return later(() => reply.tool('final_output', { summary }));
    return reply.text(JSON.stringify({ summary }));
  };
  if (SUB_FILES[marker]) {
    const [file, content] = SUB_FILES[marker];
    if (step === 0) return later(() => writeToolCall(body, reply, path.join(stats.cwd, file), content));
    if (step === 1) return finish(`Created ${file}`);
    return reply.text(JSON.stringify({ summary: `Created ${file}` }));
  }
  if (marker === 'S16_31_SUB_LONG') {
    if (step === 0) {
      const spec = pickToolSpec(body.tools, ['shell', 'developer__shell']);
      return later(() => reply.tool(spec?.name ?? 'shell', { command: SLEEP_COMMAND }));
    }
    if (step === 1) return finish('Long task finished');
    return reply.text(JSON.stringify({ summary: 'Long task finished' }));
  }
  return reply.text(JSON.stringify({ summary: 'unknown subagent task' }));
}

function delegateCall(body, instructions) {
  const spec = pickToolSpec(body.tools, ['delegate', 'summon__delegate']);
  return { name: spec?.name ?? 'delegate', args: { instructions } };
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
      const scenario = [...users].reverse().find((u) => /S16_31_[A-Z]+/.test(u)) ?? '';
      ctx.stats.verdicts.push(last);
      const tag = /S16_31_(DELEGATE|LONG|APPROVE)/.exec(scenario)?.[1] ?? 'UNKNOWN';
      ctx.reply.text(`S16_31_${tag}_DONE both subagents reported.`);
      return true;
    }
    return false;
  },
  S16_31_DELEGATE: ({ body, toolTurns, reply, stats }) => {
    if (toolTurns.length === 0) {
      stats.parentTools = (body.tools ?? []).map((t) => t?.function?.name).filter(Boolean);
      return reply.tools([
        delegateCall(body, 'S16_31_SUB_HELLO Create the file hello.html containing <h1>Hello</h1>.'),
        delegateCall(body, 'S16_31_SUB_GOODBYE Create the file goodbye.html containing <h1>Goodbye</h1>.'),
      ]);
    }
    reply.text('S16_31_DELEGATE_DONE');
  },
  S16_31_LONG: ({ body, toolTurns, reply }) => {
    if (toolTurns.length === 0) {
      return reply.tools([delegateCall(body, 'S16_31_SUB_LONG Run a long shell command and report.')]);
    }
    reply.text('S16_31_LONG_DONE');
  },
  S16_31_APPROVE: ({ body, toolTurns, toolText, reply, stats }) => {
    if (toolTurns.length === 0) {
      return reply.tools([delegateCall(body, 'S16_31_SUB_HELLO Create hello.html again.')]);
    }
    stats.approveToolText = toolText;
    reply.text('S16_31_APPROVE_DONE');
  },
  S16_31_FRAME: ({ body, toolTurns, reply }) => {
    if (toolTurns.length === 0) {
      // S20-G: frames show only while the desktop is driven: a launch that waits for a window
      // that never appears (rundll32 without arguments exits at once and shows nothing).
      return reply.tool(pickToolSpec(body.tools, ['computer-use__launch_app']).name, {
        command: 'rundll32.exe',
        wait_title: 'SKEIN_S16_31_NEVER_APPEARS',
        timeout_s: 60,
      });
    }
    reply.text('S16_31_FRAME_FINISHED');
  },
};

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

async function setPermissionMode(page, label) {
  await page.locator('[data-testid="composer-permission-btn"]').click();
  await page.locator('.menu-popup button.menu-item', { hasText: label }).first().click();
}

const cards = (page) => page.locator('[data-testid="subagent-card"]');

async function cardStatuses(page) {
  return page.locator('[data-testid="subagent-card"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-status')));
}

// ---------------------------------------------------------------------------
// Subagents: delegate 2 in parallel, transcript, Stop -> Interrupted, approve mode
// ---------------------------------------------------------------------------
async function scenarioSubagents(ctx) {
  const { mainPage, mock } = ctx;
  log('Scenario subagents: summon delegate x2 -> cards running -> completed, files created');
  const cfg = fs.readFileSync(path.join(ctx.gooseRoot, 'config', 'config.yaml'), 'utf8');
  assert.match(cfg, /\n {2}summon:\n {4}enabled: true\n {4}type: platform\n {4}name: summon/, 'summon listed in isolated config');
  const list = await mainPage.evaluate(() => window.qoder.mcp.list());
  const summon = list.find((s) => s.name === 'summon');
  assert.ok(summon?.enabled, 'Summon shown in Connectors and enabled');

  await startNewMockTask(mainPage);
  await sendPromptFromComposer(mainPage, 'S16_31_DELEGATE create two pages through subagents');
  await poll(async () => (await cards(mainPage).count()) === 2, { timeoutMs: 30000, label: '2 subagent cards' });
  ctx.delegateTaskId = await mainPage.locator('[data-testid^="sidebar-task-"][data-active="true"]').first().getAttribute('data-testid');
  assert.ok(mock.stats.parentTools.includes('delegate'), `parent sees unprefixed delegate: ${mock.stats.parentTools.join(',')}`);
  await poll(
    async () => {
      const st = await cardStatuses(mainPage);
      const ids = await cards(mainPage).evaluateAll((els) => els.map((e) => e.getAttribute('data-subagent-id')));
      return st.every((s) => s === 'running') && ids.every(Boolean) && (await mainPage.locator('[data-testid="subagent-working"]').count()) >= 1;
    },
    { timeoutMs: 20000, intervalMs: 100, label: 'both cards running with subagent ids' },
  );
  await poll(async () => (await cards(mainPage).locator('[data-testid="subagent-item-tool"]').count()) >= 1, {
    timeoutMs: 20000,
    intervalMs: 100,
    label: 'a running step in a subagent transcript',
  });
  const runningText = await cards(mainPage).first().locator('[data-testid="subagent-status-text"]').innerText();
  assert.match(runningText, /^Subagent running for \d+s$/);
  ctx.shots.push(await shot(mainPage, 'S16-31-01-delegate-running.png'));

  await poll(async () => (await cardStatuses(mainPage)).every((s) => s === 'completed'), {
    timeoutMs: 60000,
    label: 'both subagents completed',
  });
  await waitTurnIdle(mainPage, 30000);
  for (const [file, content] of Object.values(SUB_FILES)) {
    assert.equal(fs.readFileSync(path.join(ctx.defaultCwd, file), 'utf8'), content, `${file} created by a subagent`);
  }
  const texts = await cards(mainPage).locator('[data-testid="subagent-status-text"]').allInnerTexts();
  for (const t of texts) assert.match(t, /^Subagent completed in \d+s$/);
  const card0 = cards(mainPage).first();
  assert.equal(await card0.locator('[data-testid="subagent-item-tool"]').count(), 1, 'one tool step in the transcript');
  assert.match(await card0.locator('[data-testid="subagent-item-tool"]').innerText(), /Run Write\s*· .*\.html/);
  assert.equal(await card0.locator('[data-testid="subagent-item-final"]').count(), 1, 'final answer in the transcript');
  assert.match(await card0.locator('[data-testid="subagent-tool-count"]').innerText(), /1 tool call/);
  // S20-D: the model badge says where the model comes from — here it is the parent's (inherited).
  assert.match(await card0.locator('[data-testid="subagent-meta"]').innerText(), /Ad-hoc subagent\s*·\s*e2e-mock-model\s*\(inherited\)/);
  assert.ok((await mainPage.locator('main').innerText()).includes('S16_31_DELEGATE_DONE'), 'parent reported after verdicts');
  const subIds = await cards(mainPage).evaluateAll((els) => els.map((e) => e.getAttribute('data-subagent-id')));
  log('subagent ids', subIds.join(','), 'verdicts', mock.stats.verdicts.length, 'subagent LLM calls', mock.stats.subagentCalls.length);
  const dock = mainPage.locator('[data-testid="right-dock-subagents"]');
  if ((await mainPage.locator('[data-testid="right-dock"]').count()) > 0) {
    assert.equal(await dock.locator('[data-testid="right-dock-subagent"][data-status="completed"]').count(), 2, 'Task feed Subagents lists both');
  }
  ctx.shots.push(await shot(mainPage, 'S16-31-02-delegate-completed.png'));

  // Task runtime toggle: hidden turns cards back into plain tool rows.
  await mainPage.evaluate(() => window.qoder.settings.update({ taskRuntime: { feed: { subagents: { visibility: 'hidden' } } } }));
  await poll(async () => (await cards(mainPage).count()) === 0, { timeoutMs: 5000, label: 'cards hidden by the Subagents toggle' });
  assert.ok((await mainPage.locator('main').innerText()).includes('Ran 2 tools'), 'delegates shown as a plain tool group');
  await mainPage.evaluate(() => window.qoder.settings.update({ taskRuntime: { feed: { subagents: { visibility: 'visible' } } } }));
  await poll(async () => (await cards(mainPage).count()) === 2, { timeoutMs: 5000, label: 'cards back' });

  log('Stop on a long delegate -> Interrupted');
  await sendPromptFromComposer(mainPage, 'S16_31_LONG run a long job in a subagent');
  await poll(async () => (await cards(mainPage).count()) === 3, { timeoutMs: 30000, label: 'third subagent card' });
  const longCard = cards(mainPage).nth(2);
  await poll(async () => findSleepPids().length > 0, { timeoutMs: 30000, label: 'subagent shell command running' });
  await poll(async () => (await longCard.locator('[data-testid="subagent-item-tool"][data-tool-status="running"]').count()) === 1, {
    timeoutMs: 15000,
    label: 'running tool visible in the subagent transcript',
  });
  assert.equal(await longCard.getAttribute('data-status'), 'running');
  const dialogText = await clickAndConfirm(mainPage, longCard.locator('[data-testid="subagent-stop"]'));
  await poll(async () => (await longCard.getAttribute('data-status')) === 'interrupted', {
    timeoutMs: 20000,
    label: 'long subagent interrupted',
  });
  assert.match(dialogText, /session\/cancel/);
  assert.match(await longCard.locator('[data-testid="subagent-status-text"]').innerText(), /^Subagent interrupted after \d+s$/);
  await poll(() => findSleepPids().length === 0, { timeoutMs: 15000, label: 'subagent shell process killed by Stop' });
  await waitTurnIdle(mainPage, 20000);
  assert.ok(!(await mainPage.locator('main').innerText()).includes('S16_31_LONG_DONE'), 'parent did not continue after Stop');
  await longCard.scrollIntoViewIfNeeded();
  ctx.shots.push(await shot(mainPage, 'S16-31-03-transcript-stop.png'));

  log('Ask every time: delegate asks for approval (visible status, not a silent refusal)');
  await setPermissionMode(mainPage, 'Ask every time');
  await sendPromptFromComposer(mainPage, 'S16_31_APPROVE delegate with approvals');
  const deny = mainPage.locator('[data-testid="approval-deny"]');
  await deny.waitFor({ state: 'visible', timeout: 30000 });
  const bannerText = await mainPage.locator('[data-testid="approval-banner"]').innerText();
  assert.match(bannerText, /RunSubagent/i, `approval names the delegate: ${bannerText.slice(0, 200)}`);
  await deny.click();
  await poll(async () => (await cards(mainPage).count()) === 4 && (await cards(mainPage).nth(3).getAttribute('data-status')) === 'failed', {
    timeoutMs: 30000,
    label: 'rejected delegate shown as Failed',
  });
  await waitTurnIdle(mainPage, 30000);
  await setPermissionMode(mainPage, 'Full access');
  log('Scenario subagents PASS');
}

async function verifySubagentsAfterRestart(ctx, page) {
  const id = ctx.delegateTaskId?.replace('sidebar-task-', '');
  assert.ok(id, 'delegate task id recorded');
  await page.locator(`[data-testid="sidebar-task-${id}"]`).click();
  await poll(async () => (await page.locator('[data-testid="subagent-card"]').count()) >= 2, { timeoutMs: 20000, label: 'cards after restart' });
  await poll(
    async () => {
      const st = await page.locator('[data-testid="subagent-card"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-status')));
      return st.slice(0, 2).every((s) => s === 'completed');
    },
    { timeoutMs: 20000, label: 'replayed subagents completed after restart' },
  );
  log('Phase B: subagent cards restored from session/load replay');
}

// ---------------------------------------------------------------------------
// Green frames on every display during computer control
// ---------------------------------------------------------------------------
async function frameState(electronApp) {
  return electronApp.evaluate(({ BrowserWindow, screen }) => {
    const frames = BrowserWindow.getAllWindows()
      .filter((w) => !w.isDestroyed() && w.getTitle() === 'Skein screen frame')
      .map((w) => ({
        visible: w.isVisible(),
        bounds: w.getBounds(),
        focusable: w.isFocusable(),
        onTop: w.isAlwaysOnTop(),
        hwnd: Number(w.getNativeWindowHandle().readBigUInt64LE(0)),
      }));
    return { displays: screen.getAllDisplays().map((d) => ({ id: d.id, bounds: d.bounds, scale: d.scaleFactor })), frames };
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
      '$pt = New-Object System.Drawing.Point(($r.L + 2), [int](($r.T + $r.B) / 2)); $hit = [Skein.W]::GetAncestor([Skein.W]::WindowFromPoint($pt), 2); ' +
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

function captureFrameShot(file) {
  // Real screen grab of all monitors; only an edge band (where the frame is) and the HUD pill stay.
  const info = powershell(
    "Add-Type -Name Dpi -Namespace Skein2 -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool SetProcessDPIAware();'; " +
      '[Skein2.Dpi]::SetProcessDPIAware() | Out-Null; Add-Type -AssemblyName System.Windows.Forms, System.Drawing; ' +
      '$v = [System.Windows.Forms.SystemInformation]::VirtualScreen; ' +
      '$shot = New-Object System.Drawing.Bitmap $v.Width, $v.Height; $g = [System.Drawing.Graphics]::FromImage($shot); ' +
      '$g.CopyFromScreen($v.Location, [System.Drawing.Point]::Empty, $v.Size); $g.Dispose(); ' +
      '$out = New-Object System.Drawing.Bitmap $v.Width, $v.Height; $o = [System.Drawing.Graphics]::FromImage($out); ' +
      '$o.Clear([System.Drawing.Color]::FromArgb(28, 29, 31)); $band = 40; ' +
      'foreach ($s in [System.Windows.Forms.Screen]::AllScreens) { $b = $s.Bounds; $b.Offset(-$v.X, -$v.Y); ' +
      '$rs = @((New-Object System.Drawing.Rectangle($b.X, $b.Y, $b.Width, $band)), (New-Object System.Drawing.Rectangle($b.X, ($b.Bottom - $band), $b.Width, $band)), ' +
      '(New-Object System.Drawing.Rectangle($b.X, $b.Y, $band, $b.Height)), (New-Object System.Drawing.Rectangle(($b.Right - $band), $b.Y, $band, $b.Height)), ' +
      '(New-Object System.Drawing.Rectangle(($b.X + [int]($b.Width / 2) - 320), $b.Y, 640, 110))); ' +
      'foreach ($r in $rs) { $o.DrawImage($shot, $r, $r, [System.Drawing.GraphicsUnit]::Pixel) } }; $o.Dispose(); ' +
      `$out.Save('${file.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png); ` +
      "$c = $shot.GetPixel(2, [int]($v.Height / 2)); $i = $shot.GetPixel(120, [int]($v.Height / 2)); $shot.Dispose(); $out.Dispose(); '{0},{1},{2}|{3}|{4},{5},{6}' -f $c.R, $c.G, $c.B, [System.Windows.Forms.Screen]::AllScreens.Count, $i.R, $i.G, $i.B",
  );
  assert.ok(fs.existsSync(file), `${file} must exist`);
  return info;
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

async function scenarioFrames(ctx) {
  const { mainPage, electronApp } = ctx;
  log('Scenario frames: mint frame on every display while computer-use runs, Esc hides');
  if (desktopIsLocked()) {
    log('Scenario frames SKIPPED: the Windows desktop is locked; real screen capture of the mint frame and Esc need an unlocked desktop.');
    return;
  }
  const idle = await frameState(electronApp);
  assert.ok(idle.frames.every((f) => !f.visible), 'no visible frame before computer control');
  await startNewMockTask(mainPage);
  await sendPromptFromComposer(mainPage, 'S16_31_FRAME wait for a window');
  const shown = await poll(
    async () => {
      const st = await frameState(electronApp);
      return st.frames.filter((f) => f.visible).length === st.displays.length ? st : null;
    },
    { timeoutMs: 30000, label: 'frame visible on every display' },
  );
  log('displays', JSON.stringify(shown.displays));
  for (const d of shown.displays) {
    const f = shown.frames.find((x) => x.bounds.x === d.bounds.x && x.bounds.y === d.bounds.y);
    assert.ok(f, `frame for display ${d.id}`);
    assert.deepEqual(f.bounds, d.bounds, 'frame covers the whole display');
    assert.equal(f.focusable, false, 'frame is not focusable');
    assert.equal(f.onTop, true, 'frame is always on top');
  }
  const styles = windowStyles(shown.frames.map((f) => f.hwnd));
  for (const s of styles) {
    assert.ok((s.ex & 0x20) !== 0, `WS_EX_TRANSPARENT on ${s.hwnd} (click-through)`);
    assert.ok((s.ex & 0x80000) !== 0, `WS_EX_LAYERED on ${s.hwnd}`);
    assert.ok((s.ex & 0x8000000) !== 0, `WS_EX_NOACTIVATE on ${s.hwnd}`);
    assert.notEqual(s.hit, s.hwnd, 'hit-test at the frame edge passes through to the window below');
  }
  const banner = await mainPage.evaluate(() => window.qoder.computerUse.getBannerState());
  assert.equal(banner.active, true, 'HUD active together with the frames');
  await sleep(700);
  const px = captureFrameShot(path.join(SHOTS_DIR, 'S16-31-04-green-frame.png'));
  ctx.shots.push(path.join(SHOTS_DIR, 'S16-31-04-green-frame.png'));
  log('edge pixel / screens', px);
  // S16-3.2 J: the frame is a diffuse glow now, so the edge is mint-shifted relative to the inside, not solid mint.
  const [r, g, b] = px.split('|')[0].split(',').map(Number);
  const [ir, ig, ib] = px.split('|')[2].split(',').map(Number);
  const tint = (R, G, B) => G - (R + B) / 2;
  assert.ok(tint(r, g, b) > tint(ir, ig, ib) + 8, `edge pixel is mint-tinted vs the inside, got edge ${r},${g},${b} inside ${ir},${ig},${ib}`);

  powershell("Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('{ESC}')");
  await poll(async () => (await frameState(electronApp)).frames.every((f) => !f.visible), {
    timeoutMs: 10000,
    label: 'frames hidden after Esc',
  });
  await poll(async () => (await mainPage.locator('main').innerText()).includes('Generation stopped by user'), {
    timeoutMs: 15000,
    label: 'turn cancelled by Esc',
  });
  await waitTurnIdle(mainPage, 15000);
  // Normal work after the frames: a plain turn still runs and the main window keeps focus.
  await sendPromptFromComposer(mainPage, 'plain turn after frames');
  await waitTurnIdle(mainPage, 30000);
  assert.ok((await frameState(electronApp)).frames.every((f) => !f.visible), 'frames stay hidden for normal work');
  log('Scenario frames PASS');
}

const SCENARIOS = [
  { id: 'subagents', run: scenarioSubagents, verifyAfterRestart: verifySubagentsAfterRestart },
  { id: 'frames', run: scenarioFrames },
];

async function main() {
  const shortcutHygiene = startShortcutHygiene('S16-31-E2E');
  assert.ok(fs.existsSync(GOOSE_BINARY), `goose.exe not found at ${GOOSE_BINARY}`);
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  fs.mkdirSync(GOOSE_ROOT, { recursive: true });
  fs.mkdirSync(USER_DATA_DIR, { recursive: true });

  const baselinePids = getGoosePids();
  const userGooseBefore = snapshotUserGooseDirs();
  const userAgentsDir = path.join(os.homedir(), '.agents', 'agents');
  const userAgentsBefore = snapshotDir(userAgentsDir);
  const qoderVibeBefore = fs.existsSync(QODER_VIBE_APP_DIR)
    ? execFileSync('git', ['-C', QODER_VIBE_APP_DIR, 'status', '--porcelain'], { encoding: 'utf8' })
    : '';
  const allErrors = [];
  const defaultCwd = path.join(GOOSE_ROOT, 'default-cwd');
  const mock = await startMockOpenAiServer(MOCK_HANDLERS);
  Object.assign(mock.stats, { subagentCalls: [], verdicts: [], parentTools: [], cwd: defaultCwd, subDelayMs: 1800 });
  const ctx = { mock, defaultCwd, shots: [], tmpRoot: TMP_ROOT, gooseRoot: GOOSE_ROOT, baselinePids };
  const selected = SCENARIOS.filter((s) => want(s.id));
  assert.ok(selected.length > 0, `No scenarios match S16_31_ONLY=${ONLY.join(',')}`);

  try {
    log(`=== Phase A: ${selected.map((s) => s.id).join(', ')} ===`);
    const instA = await launchQoderApp({ QODER_E2E_MOCK_URL: mock.baseUrl });
    try {
      ctx.mainPage = instA.mainPage;
      ctx.electronApp = instA.electronApp;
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
    assert.deepEqual(findSleepPids(), [], 'no orphan subagent shell process');
  }
  const configYaml = path.join(GOOSE_ROOT, 'config', 'config.yaml');
  assert.equal(hasUtf8Bom(configYaml), false, 'config.yaml must NOT have UTF-8 BOM');
  assert.deepEqual(snapshotUserGooseDirs(), userGooseBefore, 'User AppData/config Goose directories must remain untouched');
  assert.deepEqual(snapshotDir(userAgentsDir), userAgentsBefore, '~/.agents/agents must remain untouched');
  if (fs.existsSync(QODER_VIBE_APP_DIR)) {
    const after = execFileSync('git', ['-C', QODER_VIBE_APP_DIR, 'status', '--porcelain'], { encoding: 'utf8' });
    assert.equal(after, qoderVibeBefore, 'qoder-vibe-app must remain untouched');
  }

  if (!process.env.S16_31_KEEP_TMP) fs.rmSync(path.join(REPO_ROOT, '.tmp-e2e-s16-31'), { recursive: true, force: true });
  shortcutHygiene.check();
  log(`ALL ${selected.length} SCENARIOS${selected.some((s) => s.verifyAfterRestart) ? ' + PHASE B' : ''} + HYGIENE PASSED (0 errors, clean exit).`);
  for (const f of ctx.shots) log('shot:', path.relative(REPO_ROOT, f));
}

main().catch((err) => {
  console.error('[S16-3.1-E2E] FAILED:', err);
  process.exitCode = 1;
});
