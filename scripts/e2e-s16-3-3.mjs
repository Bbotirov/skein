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
const TMP_ROOT = path.join(REPO_ROOT, '.tmp-e2e-s16-33', `run-${Date.now()}`);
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
          const marker = /S16_33_[A-Z_]+/.exec(asked)?.[0] ?? 'task';
          const recapText = marker === 'S16_33_WEB' ? '- S16_33 recap: fetched the docs pages\n- Wrote notes.md with the findings' : `- S16_33 recap of ${marker}\n- Turn finished, see the transcript`;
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
        const markers = [...new Set(JSON.stringify(messages).match(/S16_33_[A-Z_]+/g) ?? [])];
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
    { timeoutMs: 20000, intervalMs: 200, label: `0 lingering goose.exe after ${label}` },
  );
}



const ONLY = (process.env.S16_33_ONLY || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const want = (id) => ONLY.length === 0 || ONLY.includes(id);

function log(...args) {
  console.log('[S16-3.3-E2E]', ...args);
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

function toolOrNull(body, name) {
  return (body.tools ?? []).map((t) => t?.function?.name).find((n) => n === name) ?? null;
}

function writeToolCall(body, reply, file, content) {
  const spec = pickToolSpec(body.tools, ['write', 'developer__write']);
  const pathKey = spec?.props.includes('file_path') ? 'file_path' : 'path';
  const contentKey = spec?.props.includes('file_text') ? 'file_text' : 'content';
  reply.tool(spec?.name ?? 'write', { [pathKey]: file, [contentKey]: content });
}

const PLUGIN_ID = 'notes-echo';
const TEMPLATE_DIR = path.join(DESKTOP_DIR, 'resources', 'plugin-template');

/** Files the mock agent writes, in order, after the user confirms the plugin design. */
function pluginWritePlan(dataDir) {
  const pdir = path.join(dataDir, 'plugins', PLUGIN_ID);
  const manifest = JSON.parse(fs.readFileSync(path.join(TEMPLATE_DIR, 'plugin.json'), 'utf8'));
  Object.assign(manifest, {
    name: PLUGIN_ID,
    description: 'Notes echo: checks the plugin MCP path and opens a small notes panel.',
    skills: ['notes-helper'],
    entrypoints: [
      { kind: 'global', label: 'Open notes panel', action: 'open-ui' },
      { kind: 'chat', label: 'Echo a note', action: 'prompt', prompt: 'Echo this note through notes-echo: S16_33_NOTE' },
    ],
    commands: [{ name: 'note-check', prompt: 'Call the notes-echo echo tool with NOTE_CHECK.' }],
  });
  const skill = fs
    .readFileSync(path.join(TEMPLATE_DIR, 'skills', 'echo-helper', 'SKILL.md'), 'utf8')
    .replace(/name: echo-helper/, 'name: notes-helper')
    .replace(/\n# [^\n]*/, '\n# Notes helper S16_33_SKILL_BODY');
  return [
    [path.join(pdir, 'plugin.json'), `${JSON.stringify(manifest, null, 2)}\n`],
    [path.join(pdir, 'skills', 'notes-helper', 'SKILL.md'), skill],
    [path.join(pdir, 'mcp', 'server.mjs'), fs.readFileSync(path.join(TEMPLATE_DIR, 'mcp', 'server.mjs'), 'utf8')],
    [path.join(pdir, 'ui', 'index.html'), fs.readFileSync(path.join(TEMPLATE_DIR, 'ui', 'index.html'), 'utf8')],
    [
      path.join(dataDir, 'plugins', 'installed_plugins.json'),
      `${JSON.stringify({ version: 1, plugins: { [PLUGIN_ID]: { path: pdir, source: 'created' } } }, null, 2)}\n`,
    ],
    [path.join(dataDir, 'settings.json'), `${JSON.stringify({ enabledPlugins: { [PLUGIN_ID]: true } }, null, 2)}\n`],
  ];
}

const MOCK_HANDLERS = {
  __route({ body, userText, toolTurns, toolText, stats, reply }) {
    const names = (body.tools ?? []).map((t) => t?.function?.name).filter(Boolean);
    if (userText.includes('S16_33_CONFIRM')) {
      const plan = pluginWritePlan(stats.dataDir);
      if (toolTurns.length < plan.length) {
        const [file, content] = plan[toolTurns.length];
        writeToolCall(body, reply, file, content);
        return true;
      }
      stats.writeResults = toolText;
      reply.text('Created the notes-echo plugin, registered and enabled it. S16_33_CREATED');
      return true;
    }
    if (userText.includes('create a local Skein plugin')) {
      stats.createPromptSeen = userText;
      reply.text('Who will use the plugin, which workflows and UI do you need, and which Skills, commands and Connectors? Reply to confirm the design.');
      return true;
    }
    for (const marker of ['S16_33_ECHO_OFF', 'S16_33_ECHO']) {
      if (!userText.includes(marker)) continue;
      stats.toolsByMarker[marker] = names;
      const tool = toolOrNull(body, `plugin-${PLUGIN_ID}__echo`);
      if (toolTurns.length === 0 && tool) {
        reply.tool(tool, { text: 'S16_33_PING' });
        return true;
      }
      stats.echoResult[marker] = toolText;
      reply.text(tool ? `echo said ${toolText}` : 'NO_PLUGIN_TOOL');
      return true;
    }
    if (userText.includes('S16_33_SKILL')) {
      const tool = pickToolSpec(body.tools, ['load_skill', 'skills__load_skill', 'load']);
      stats.skillTool = tool?.name ?? null;
      if (toolTurns.length === 0 && tool) {
        reply.tool(tool.name, { name: `${PLUGIN_ID}-notes-helper` });
        return true;
      }
      stats.skillResult = toolText;
      reply.text('skill loaded');
      return true;
    }
    return false;
  },
};

async function stubShell(electronApp) {
  await electronApp.evaluate(({ shell }) => {
    const fsMod = process.mainModule.require('node:fs');
    globalThis.__s1633 = { opened: [], shown: [], trashed: [] };
    shell.openExternal = async (url) => {
      globalThis.__s1633.opened.push(url);
    };
    shell.openPath = async (p) => {
      globalThis.__s1633.opened.push(p);
      return '';
    };
    shell.showItemInFolder = (p) => {
      globalThis.__s1633.shown.push(p);
    };
    shell.trashItem = async (p) => {
      globalThis.__s1633.trashed.push(p);
      fsMod.rmSync(p, { recursive: true, force: true });
    };
  });
}

const shellCalls = (electronApp) => electronApp.evaluate(() => globalThis.__s1633);

async function widenMainWindow(electronApp, page) {
  await electronApp.evaluate(({ BrowserWindow, screen }) => {
    const area = screen.getPrimaryDisplay().workArea;
    const w = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.isVisible() && x.getBounds().width > 600);
    w?.setBounds({ x: area.x, y: area.y, width: Math.min(area.width, 1520), height: Math.min(area.height, 860) });
  });
  await sleep(300);
}

function seedWorkspace(dir) {
  const files = {
    'src/app.ts': 'export const answer: number = 42;\nexport function greet(name: string) {\n  return `hi ${name}`;\n}\n',
    'src/util/math-helpers.ts': 'export const add = (a: number, b: number) => a + b;\n',
    'README.md': '# Fixture workspace\n',
    'node_modules/hidden/index.js': 'module.exports = 1;\n',
    'dist/bundle.js': 'console.log(1);\n',
    'tool.exe': 'MZ',
  };
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  fs.writeFileSync(
    path.join(dir, 'pixel.png'),
    Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR4nGNk+M/wn4GBgYGJAQoAAAHtAQLvUhD5AAAAAElFTkSuQmCC', 'base64'),
  );
  fs.mkdirSync(path.join(dir, 'term-sub'), { recursive: true });
}

const activeTaskId = async (page) =>
  (await page.locator('[data-testid^="sidebar-task-"][data-active="true"]').first().getAttribute('data-testid'))?.slice('sidebar-task-'.length);

// A: top buttons and Tools popover
async function scenarioTools(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario tools: Files / Terminal / More tools buttons and the popover');
  await startNewMockTask(page);
  for (const id of ['titlebar-files-btn', 'titlebar-terminal-btn', 'titlebar-more-tools-btn']) {
    await page.locator(`[data-testid="${id}"]`).waitFor({ state: 'visible', timeout: 5000 });
  }
  const more = page.locator('[data-testid="titlebar-more-tools-btn"]');
  const pop = page.locator('[data-testid="tools-popover"]');
  await more.click();
  await pop.waitFor({ state: 'visible', timeout: 3000 });
  const cards = await pop.locator('.tools-card').allInnerTexts();
  assert.equal(cards.length, 4, `4 cards, got ${JSON.stringify(cards)}`);
  assert.match(cards[0], /Open workspace files[\s\S]*Ctrl[\s\S]*Alt[\s\S]*E/);
  assert.match(cards[1], /Open terminal[\s\S]*Ctrl[\s\S]*Shift[\s\S]*J/);
  assert.match(cards[2], /Open built-in browser[\s\S]*Ctrl[\s\S]*T/);
  assert.match(cards[3], /More tools/);
  assert.equal(await pop.getByText('No apps are available').count(), 0, 'no "No apps" placeholder');
  await page.keyboard.press('Escape');
  await pop.waitFor({ state: 'hidden', timeout: 3000 });
  await more.click();
  await pop.waitFor({ state: 'visible', timeout: 3000 });
  await page.mouse.click(700, 500);
  await pop.waitFor({ state: 'hidden', timeout: 3000 });

  await more.click();
  await page.locator('[data-testid="tools-card-more"]').click();
  await page.locator('[data-testid="tools-create-plugin"]').waitFor({ state: 'visible', timeout: 3000 });
  await shot(page, 'S16-33-01-tools-popover.png');
  ctx.shots.push('S16-33-01-tools-popover.png');

  await page.locator('[data-testid="tools-card-files"]').click();
  await page.locator('[data-testid="workspace-files-panel"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="files-close"]').click();
  await page.locator('[data-testid="workspace-files-panel"]').waitFor({ state: 'hidden', timeout: 3000 });

  await page.locator('[data-testid="titlebar-files-btn"]').click();
  await page.locator('[data-testid="workspace-files-panel"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="titlebar-files-btn"]').click();
  await page.locator('[data-testid="workspace-files-panel"]').waitFor({ state: 'hidden', timeout: 3000 });

  await more.click();
  await page.locator('[data-testid="tools-card-terminal"]').click();
  await page.locator('[data-testid="terminal-xterm"]').first().waitFor({ state: 'visible', timeout: 15000 });
  await page.locator('[data-testid="terminal-close"]').click();
  await page.locator('[data-testid="terminal-panel"]').waitFor({ state: 'detached', timeout: 5000 });
  await page.locator('[data-testid="titlebar-terminal-btn"]').click();
  await page.locator('[data-testid="terminal-xterm"]').first().waitFor({ state: 'visible', timeout: 15000 });
  await page.locator('[data-testid="terminal-close"]').click();
  await page.locator('[data-testid="terminal-panel"]').waitFor({ state: 'detached', timeout: 5000 });
  log('Scenario tools PASS');
}

// B: Workspace files sidebar
async function scenarioFiles(ctx) {
  const { mainPage: page, electronApp } = ctx;
  log('Scenario files: tree of the task folder, search, preview, actions, per-task state');
  await startNewMockTask(page);
  await sendPromptFromComposer(page, 'S16_33_FILES_TASK hello');
  await waitTurnIdle(page);
  const taskId = await poll(() => activeTaskId(page), { timeoutMs: 10000, label: 'active task id' });
  const panel = page.locator('[data-testid="workspace-files-panel"]');
  await page.keyboard.press('Control+Alt+E');
  await panel.waitFor({ state: 'visible', timeout: 5000 });
  const rows = panel.locator('[data-testid="files-row"]');
  await poll(async () => (await rows.count()) >= 4, { timeoutMs: 8000, label: 'top level rows' });
  const top = await rows.evaluateAll((els) => els.map((e) => `${e.dataset.kind}:${e.dataset.rel}`));
  assert.deepEqual(top.slice(0, 2), ['dir:src', 'dir:term-sub'], `folders first: ${top}`);
  for (const hidden of ['node_modules', 'dist', 'tool.exe']) assert.ok(!top.some((r) => r.endsWith(`:${hidden}`)), `${hidden} hidden`);
  assert.ok(top.includes('file:README.md') && top.includes('file:pixel.png'), `files listed: ${top}`);

  await panel.locator('[data-testid="files-row"][data-rel="src"]').click();
  await panel.locator('[data-testid="files-row"][data-rel="src/util"]').waitFor({ state: 'visible', timeout: 3000 });
  await panel.locator('[data-testid="files-search"]').fill('math');
  await panel.locator('[data-testid="files-row"][data-rel="src/util/math-helpers.ts"]').waitFor({ state: 'visible', timeout: 5000 });
  await panel.locator('[data-testid="files-search"]').fill('');
  await panel.locator('[data-testid="files-row"][data-rel="src/app.ts"]').click();
  const preview = page.locator('[data-testid="files-preview"]');
  await preview.waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await preview.getAttribute('data-kind'), 'text');
  await preview.locator('.shiki').waitFor({ state: 'visible', timeout: 10000 });
  assert.match(await preview.innerText(), /export const answer/);
  await shot(page, 'S16-33-02-workspace-files.png');
  ctx.shots.push('S16-33-02-workspace-files.png');

  await page.locator('[data-testid="files-copy-path"]').click();
  const copied = await poll(async () => {
    const t = await electronApp.evaluate(({ clipboard }) => clipboard.readText());
    return t.endsWith('app.ts') ? t : null;
  }, { timeoutMs: 3000, label: 'path copied' });
  assert.equal(path.resolve(copied), path.join(ctx.defaultCwd, 'src', 'app.ts'));
  await page.locator('[data-testid="files-reveal"]').click();
  await page.locator('[data-testid="files-open-default"]').click();
  await poll(async () => {
    const calls = await shellCalls(electronApp);
    return calls.shown.some((p) => p.endsWith('app.ts')) && calls.opened.some((p) => p.endsWith('app.ts'));
  }, { timeoutMs: 3000, label: 'reveal + open default called' });

  await panel.locator('[data-testid="files-row"][data-rel="pixel.png"]').click();
  await poll(async () => (await preview.getAttribute('data-kind')) === 'image', { timeoutMs: 3000, label: 'image preview' });
  assert.ok((await preview.locator('img').getAttribute('src')).startsWith('data:image/png;base64,'));

  // Per-task memory: another screen has its own state, the task brings its panel back.
  await page.locator('aside button', { hasText: 'New Task' }).filter({ has: page.locator('.sidebar-nav-label') }).click();
  await panel.waitFor({ state: 'hidden', timeout: 3000 });
  await page.locator(`[data-testid="sidebar-task-${taskId}"]`).click();
  await panel.waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="files-close"]').click();
  await panel.waitFor({ state: 'hidden', timeout: 3000 });
  log('Scenario files PASS');
}

// C: built-in terminal
async function terminalText(page) {
  return page.evaluate(() => {
    const el = [...document.querySelectorAll('[data-testid="terminal-xterm"]')].find((x) => x.style.display !== 'none');
    return [...(el?.querySelectorAll('.xterm-rows > div') ?? [])].map((r) => r.textContent.replace(/ /g, ' ')).join('\n');
  });
}

async function scenarioTerminal(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario terminal: real PTY, echo, cd, history, tabs, minimize, close kills the tree');
  await page.keyboard.press('Control+Shift+J');
  const panel = page.locator('[data-testid="terminal-panel"]');
  await panel.waitFor({ state: 'visible', timeout: 5000 });
  const xterm = page.locator('[data-testid="terminal-xterm"]').first();
  await xterm.waitFor({ state: 'visible', timeout: 15000 });
  const [info] = await poll(async () => {
    const l = await page.evaluate(() => window.qoder.terminal.list());
    return l.length ? l : null;
  }, { timeoutMs: 10000, label: 'terminal listed' });
  assert.ok(info.pty === true, `node-pty terminal, got ${JSON.stringify(info)}`);
  assert.equal(path.resolve(info.cwd), path.resolve(ctx.defaultCwd), 'terminal starts in the task folder');
  await poll(async () => /PS .*>/.test(await terminalText(page)), { timeoutMs: 30000, label: 'PowerShell prompt' });
  await xterm.click();
  await page.keyboard.type('echo SKEIN_TERM_OK');
  await page.keyboard.press('Enter');
  await poll(async () => /^SKEIN_TERM_OK\s*$/m.test(await terminalText(page)), { timeoutMs: 15000, label: 'echo output' });
  await page.keyboard.type('cd term-sub; "CWD=$((Get-Location).Path)"');
  await page.keyboard.press('Enter');
  const want = `CWD=${path.join(ctx.defaultCwd, 'term-sub')}`;
  await poll(async () => (await terminalText(page)).replace(/\s*\n\s*/g, '').includes(want), { timeoutMs: 15000, label: 'cd works' });
  await page.keyboard.press('ArrowUp');
  const lastLine = async () => (await terminalText(page)).split('\n').map((l) => l.trimEnd()).filter(Boolean).slice(-3).join('');
  // Narrower terminals wrap right after "; " and trimEnd drops the trailing space at the wrap boundary.
  await poll(async () => /term-sub> cd term-sub;\s*"CWD=\$\(\(Get-Location\)\.Path\)"$/.test(await lastLine()), { timeoutMs: 5000, label: 'history recall with Up' }).catch(async (e) => {
    throw new Error(`${e.message}; last line: ${JSON.stringify(await lastLine())}`);
  });
  await page.keyboard.press('Escape');
  await shot(page, 'S16-33-03-terminal.png');
  ctx.shots.push('S16-33-03-terminal.png');

  await page.locator('[data-testid="terminal-new"]').click();
  await poll(async () => (await page.locator('[data-testid="terminal-tab"]').count()) === 2, { timeoutMs: 8000, label: 'second tab' });
  await page.locator('[data-testid="terminal-minimize"]').click();
  assert.equal(await panel.getAttribute('data-state'), 'minimized');
  await page.keyboard.press('Control+Shift+J');
  await poll(async () => (await panel.getAttribute('data-state')) === 'open', { timeoutMs: 3000, label: 'reopen with shortcut' });

  const live = await page.evaluate(() => window.qoder.terminal.list());
  assert.equal(live.length, 2);
  const pids = live.map((t) => t.pid);
  const kids = pids.flatMap((p) => childPids(p));
  ctx.terminalPids.push(...pids, ...kids);
  await page.locator('[data-testid="terminal-close"]').click();
  await panel.waitFor({ state: 'detached', timeout: 5000 });
  await poll(() => pids.every((p) => !pidAlive(p)) && kids.every((p) => !pidAlive(p)), { timeoutMs: 15000, label: 'terminal process trees killed' }).catch((e) => {
    const survivors = [...pids, ...kids].map((p) => powershell(`Get-CimInstance Win32_Process -Filter "ProcessId=${p}" | ForEach-Object { "$($_.ProcessId) parent=$($_.ParentProcessId) $($_.Name) $($_.CommandLine)" }`)).filter(Boolean);
    throw new Error(`${e.message}; shells ${pids.join(',')}; alive: ${JSON.stringify(survivors)}`);
  });
  assert.deepEqual(await page.evaluate(() => window.qoder.terminal.list()), []);
  log('Scenario terminal PASS', `pids ${pids.join(',')} + ${kids.length} children gone`);
}

// D: Create plugin flow
async function scenarioCreatePlugin(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario create-plugin: new chat with the command in the composer, workspace = plugins');
  await startNewMockTask(page);
  await sendPromptFromComposer(page, 'S16_33_OLD_TASK keep me');
  await waitTurnIdle(page);
  const oldId = await poll(() => activeTaskId(page), { timeoutMs: 10000, label: 'old task id' });
  const previousIds = await poll(async () => {
    const ids = (await page.evaluate(() => window.qoder.sessions.list())).map((s) => s.sessionId);
    return ids.includes(oldId) ? ids : null;
  }, { timeoutMs: 15000, label: 'old task listed' });
  await page.locator('[data-testid="titlebar-more-tools-btn"]').click();
  await page.locator('[data-testid="tools-card-more"]').click();
  await page.locator('[data-testid="tools-create-plugin"]').click();
  const ta = page.locator('[data-testid="composer-drop-zone"] textarea');
  await poll(async () => (await ta.inputValue().catch(() => '')).includes('create a local Skein plugin'), { timeoutMs: 15000, label: 'prefilled command' });
  const text = await ta.inputValue();
  const pluginsDir = path.join(ctx.dataDir, 'plugins');
  assert.ok(text.startsWith('Help me create a local Skein plugin with an interactive UI (MCP App), with global or in-chat entrypoints'), text);
  assert.ok(text.includes(`create it under ${pluginsDir} according to the Skein plugin specification`), text);
  assert.ok(text.includes(path.join(pluginsDir, 'installed_plugins.json')) && text.includes(path.join(ctx.dataDir, 'settings.json')), text);
  await poll(async () => (await page.evaluate(() => document.activeElement?.tagName)) === 'TEXTAREA', { timeoutMs: 3000, label: 'focus in the composer' });
  assert.equal(ctx.mock.stats.createPromptSeen, undefined, 'command is not sent automatically');
  const newId = await poll(async () => {
    const id = await activeTaskId(page);
    return id && id !== oldId ? id : null;
  }, { timeoutMs: 10000, label: 'new task is open' });
  assert.ok(await page.locator(`[data-testid="sidebar-task-${oldId}"]`).isVisible(), 'old task still in the sidebar');
  await shot(page, 'S16-33-04-create-plugin-chat.png');
  ctx.shots.push('S16-33-04-create-plugin-chat.png');

  await page.locator('[data-testid="composer-drop-zone"] button:is([aria-label="Send"], [aria-label="Send message"])').click();
  await waitTurnIdle(page);
  assert.ok(ctx.mock.stats.createPromptSeen, 'the command reached the model after Send');
  const after = await poll(async () => {
    const l = await page.evaluate(() => window.qoder.sessions.list());
    return l.some((x) => x.sessionId === newId) ? l : null;
  }, { timeoutMs: 15000, label: 'new task listed' });
  const created = after.find((x) => x.sessionId === newId);
  assert.equal(path.resolve(created.cwd), path.resolve(pluginsDir), `new task workspace = plugins dir, got ${created.cwd}`);
  for (const id of previousIds) assert.ok(after.some((x) => x.sessionId === id), 'old task still there');
  ctx.pluginTaskId = created.sessionId;
  log('Scenario create-plugin PASS');
}

// E: plugin host
async function openPluginsTab(page) {
  await page.locator('.left-rail button[title="Extensions"]').click();
  await page.locator('[data-testid="extensions-tab-plugins"]').click();
  await page.locator('[data-testid="plugins-panel"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="plugins-refresh"]').click();
}

async function runMarkerTask(page, prompt, done) {
  await page.locator('.left-rail .left-rail-new').click();
  await startNewMockTask(page);
  await sendPromptFromComposer(page, prompt);
  await poll(done, { timeoutMs: 90000, label: `mock finished ${prompt}` }).catch(async (e) => {
    const text = await page.locator('main').innerText().catch(() => '');
    throw new Error(`${e.message}\n--- page ---\n${text.slice(-1500)}`);
  });
  await waitTurnIdle(page, 60000);
}

async function scenarioPluginHost(ctx) {
  const { mainPage: page, electronApp, mock } = ctx;
  log('Scenario plugin-host: agent creates the plugin, it lists, activates skill + MCP, toggles, UI, validation');
  assert.ok(ctx.pluginTaskId, 'create-plugin must run first');
  await sendPromptFromComposer(page, 'S16_33_CONFIRM: users are me, one echo tool, a notes panel. Go ahead.');
  await waitTurnIdle(page, 90000);
  const pdir = path.join(ctx.dataDir, 'plugins', PLUGIN_ID);
  assert.ok(fs.existsSync(path.join(pdir, 'plugin.json')), `agent wrote plugin.json; tool results: ${String(mock.stats.writeResults).slice(0, 400)}`);
  const reg = JSON.parse(fs.readFileSync(path.join(ctx.dataDir, 'plugins', 'installed_plugins.json'), 'utf8'));
  assert.ok(reg.plugins[PLUGIN_ID], 'registered by the agent');

  await openPluginsTab(page);
  const row = page.locator(`[data-testid="plugin-row-${PLUGIN_ID}"]`);
  await row.waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await row.getAttribute('data-valid'), 'true', await row.innerText());
  assert.equal(await row.getAttribute('data-enabled'), 'true');
  // S25 L-P1: files written by the agent enable nothing by themselves; the user approves in a dialog that lists what runs.
  await page.locator(`[data-testid="plugin-needs-approval-${PLUGIN_ID}"]`).waitFor({ state: 'visible', timeout: 5000 });
  const preApproval = await page.evaluate(() => window.qoder.plugins.snapshot());
  assert.equal(preApproval.plugins.find((p) => p.id === 'notes-echo')?.needsApproval, true, 'agent-enabled plugin waits for approval');
  await page.locator(`[data-testid="plugin-approve-${PLUGIN_ID}"]`).click();
  const approveDialog = page.locator(`[data-testid="plugin-approve-dialog-${PLUGIN_ID}"]`);
  await approveDialog.waitFor({ state: 'visible', timeout: 5000 });
  assert.match(await approveDialog.innerText(), /Starts an MCP server: node/, 'the dialog names the MCP command');
  await page.locator('[data-testid="confirm-ok"]').click();
  await page.locator(`[data-testid="plugin-needs-approval-${PLUGIN_ID}"]`).waitFor({ state: 'detached', timeout: 5000 });
  await poll(async () => /^1\s*\/\s*1$/.test((await page.locator('[data-testid="plugins-counter"]').innerText()).trim()), { timeoutMs: 5000, label: 'the tab counts the approved plugin' });
  await shot(page, 'S16-33-05-plugins-list.png');
  ctx.shots.push('S16-33-05-plugins-list.png');

  await runMarkerTask(page, 'S16_33_ECHO call the plugin tool', () => mock.stats.echoResult.S16_33_ECHO !== undefined);
  assert.ok(mock.stats.toolsByMarker.S16_33_ECHO.includes(`plugin-${PLUGIN_ID}__echo`), `plugin MCP tool offered: ${mock.stats.toolsByMarker.S16_33_ECHO}`);
  assert.match(mock.stats.echoResult.S16_33_ECHO, /PLUGIN_ECHO:S16_33_PING/, 'plugin MCP tool answered');
  const syncedSkill = path.join(ctx.gooseRoot, 'config', 'skills', `${PLUGIN_ID}-notes-helper`, 'SKILL.md');
  assert.ok(fs.existsSync(syncedSkill), 'plugin skill synced into the isolated Goose skills dir');

  await runMarkerTask(page, 'S16_33_SKILL load the plugin skill', () => mock.stats.skillResult !== undefined);
  log('skill tool:', mock.stats.skillTool, 'result:', String(mock.stats.skillResult).slice(0, 160));
  assert.match(String(mock.stats.skillResult), /S16_33_SKILL_BODY/, 'Goose loaded the plugin skill');

  await openPluginsTab(page);
  await page.locator(`[data-testid="plugin-toggle-${PLUGIN_ID}"]`).click();
  await poll(async () => (await row.getAttribute('data-enabled')) === 'false', { timeoutMs: 5000, label: 'plugin off' });
  await poll(() => !fs.existsSync(syncedSkill), { timeoutMs: 5000, label: 'skill removed when off' });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(ctx.dataDir, 'settings.json'), 'utf8')).enabledPlugins, {});
  await runMarkerTask(page, 'S16_33_ECHO_OFF call the plugin tool', () => mock.stats.echoResult.S16_33_ECHO_OFF !== undefined);
  assert.ok(!mock.stats.toolsByMarker.S16_33_ECHO_OFF.includes(`plugin-${PLUGIN_ID}__echo`), 'tool gone when off');

  await openPluginsTab(page);
  await page.locator(`[data-testid="plugin-toggle-${PLUGIN_ID}"]`).click();
  await page.locator(`[data-testid="plugin-approve-dialog-${PLUGIN_ID}"]`).waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="confirm-ok"]').click();
  await poll(async () => (await row.getAttribute('data-enabled')) === 'true', { timeoutMs: 5000, label: 'plugin on again' });

  const uiWinPromise = electronApp.waitForEvent('window', { timeout: 10000 });
  await page.locator(`[data-testid="plugin-open-ui-${PLUGIN_ID}"]`).click();
  const uiWin = await uiWinPromise;
  await uiWin.waitForLoadState('domcontentloaded');
  assert.ok(uiWin.url().startsWith('file:') && uiWin.url().endsWith('/ui/index.html'), uiWin.url());
  assert.equal(await uiWin.evaluate(() => typeof window.require), 'undefined', 'no Node in the plugin UI');
  assert.equal(await uiWin.evaluate(() => typeof window.qoder), 'undefined', 'no Skein bridge in the plugin UI');
  await uiWin.locator('button').first().click();
  await poll(async () => /PLUGIN_UI_ECHO:/.test(await uiWin.locator('[data-testid="plugin-ui-output"]').innerText()), { timeoutMs: 3000, label: 'plugin UI works' });
  await uiWin.screenshot({ path: path.join(SHOTS_DIR, 'S16-33-06-plugin-ui.png') });
  ctx.shots.push('S16-33-06-plugin-ui.png');
  await uiWin.close();

  await page.locator('[data-testid="titlebar-more-tools-btn"]').click();
  await page.locator('[data-testid="tools-card-more"]').click();
  const winP = electronApp.waitForEvent('window', { timeout: 10000 });
  await page.locator(`[data-testid="tools-plugin-${PLUGIN_ID}"]`).click();
  const w2 = await winP;
  await w2.waitForLoadState('domcontentloaded');
  await w2.close();

  const bad = path.join(ctx.dataDir, 'plugins', 'bad-plugin');
  fs.mkdirSync(bad, { recursive: true });
  fs.writeFileSync(path.join(bad, 'plugin.json'), JSON.stringify({ name: 'wrong-name', version: 'x', mcp: { command: 'node', env: { API_KEY: 'k' } } }));
  await page.locator('[data-testid="plugins-refresh"]').click();
  const issues = page.locator('[data-testid="plugin-issues-bad-plugin"]');
  await issues.waitFor({ state: 'visible', timeout: 5000 });
  const issuesText = await issues.innerText();
  assert.match(issuesText, /bad-plugin/);
  assert.match(issuesText, /environment or the vault/);
  assert.ok(await page.locator('[data-testid="plugin-register-bad-plugin"]').isVisible(), 'unregistered plugin offers Register');
  await shot(page, 'S16-33-07-plugin-validation.png');
  ctx.shots.push('S16-33-07-plugin-validation.png');

  await page.locator('[data-testid="plugin-remove-bad-plugin"]').click();
  await page.locator('[data-testid="plugin-remove-yes-bad-plugin"]').click();
  await page.locator('[data-testid="plugin-row-bad-plugin"]').waitFor({ state: 'detached', timeout: 5000 });
  assert.equal(fs.existsSync(bad), false, 'deleted plugin folder');
  log('Scenario plugin-host PASS');
}

async function verifyPluginsAfterRestart(ctx, page) {
  await openPluginsTab(page);
  const row = page.locator(`[data-testid="plugin-row-${PLUGIN_ID}"]`);
  await row.waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await row.getAttribute('data-enabled'), 'true', 'registry and enabled state survive a restart');
  assert.equal(await page.locator(`[data-testid="plugin-needs-approval-${PLUGIN_ID}"]`).count(), 0, 'the approval survives a restart (vault)');
  log('Phase B: plugin registry persisted');
}

const SCENARIOS = [
  { id: 'tools', run: scenarioTools },
  { id: 'files', run: scenarioFiles },
  { id: 'terminal', run: scenarioTerminal },
  { id: 'create-plugin', run: scenarioCreatePlugin },
  { id: 'plugin-host', run: scenarioPluginHost, verifyAfterRestart: verifyPluginsAfterRestart },
];

async function main() {
  const shortcutHygiene = startShortcutHygiene('S16-33-E2E');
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
  Object.assign(mock.stats, { cwd: defaultCwd, dataDir, toolsByMarker: {}, echoResult: {} });
  const ctx = { mock, defaultCwd, dataDir, shots: [], gooseRoot: GOOSE_ROOT, terminalPids: [] };
  const selected = SCENARIOS.filter((s) => want(s.id));
  assert.ok(selected.length > 0, `No scenarios match S16_33_ONLY=${ONLY.join(',')}`);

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
  assert.deepEqual(ctx.terminalPids.filter((p) => pidAlive(p)), [], 'No terminal processes left');
  const pluginServers = powershell(
    `Get-CimInstance Win32_Process | Where-Object { $_.Name -ne 'powershell.exe' -and $_.CommandLine -like '*${PLUGIN_ID}*server.mjs*' } | ForEach-Object { $_.ProcessId }`,
  );
  assert.equal(pluginServers, '', 'No plugin MCP server processes left');
  for (const f of [
    path.join(GOOSE_ROOT, 'config', 'config.yaml'),
    ...walkFiles(path.join(GOOSE_ROOT, 'data', 'plugins')).filter((x) => x.endsWith('.json')),
    path.join(GOOSE_ROOT, 'data', 'settings.json'),
  ]) {
    if (fs.existsSync(f)) assert.equal(hasUtf8Bom(f), false, `${path.relative(GOOSE_ROOT, f)} must NOT have UTF-8 BOM`);
  }
  assert.deepEqual(snapshotUserGooseDirs(), userGooseBefore, 'User AppData/config Goose directories must remain untouched');
  assert.deepEqual(snapshotDir(userAgentsDir), userAgentsBefore, '~/.agents must remain untouched');
  if (fs.existsSync(QODER_VIBE_APP_DIR)) {
    const after = execFileSync('git', ['-C', QODER_VIBE_APP_DIR, 'status', '--porcelain'], { encoding: 'utf8' });
    assert.equal(after, qoderVibeBefore, 'qoder-vibe-app must remain untouched');
  }

  if (!process.env.S16_33_KEEP_TMP) fs.rmSync(path.join(REPO_ROOT, '.tmp-e2e-s16-33'), { recursive: true, force: true });
  shortcutHygiene.check();
  log(`ALL ${selected.length} SCENARIOS${selected.some((s) => s.verifyAfterRestart) ? ' + PHASE B' : ''} + HYGIENE PASSED (0 errors, clean exit).`);
  for (const f of ctx.shots) log('shot:', f);
}

main().catch((err) => {
  console.error('[S16-3.3-E2E] FAILED:', err);
  process.exitCode = 1;
});
