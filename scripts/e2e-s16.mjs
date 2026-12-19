import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from '../ui/node_modules/@playwright/test/index.mjs';
import { addModelViaUi } from './lib/add-model.mjs';
import { startShortcutHygiene } from './lib/shortcut-hygiene.mjs';

const require = createRequire(import.meta.url);
const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DESKTOP_DIR = path.join(REPO_ROOT, 'ui', 'desktop');
const SHOTS_DIR = path.join(REPO_ROOT, 'docs', 'shots');
const TMP_ROOT = path.join(REPO_ROOT, '.tmp-e2e-s16', `run-${Date.now()}`);
const GOOSE_ROOT = path.join(TMP_ROOT, 'goose-root');
const USER_DATA_DIR = path.join(TMP_ROOT, 'user-data');
const GOOSE_BINARY = process.env.GOOSE_BINARY?.trim() || path.join(os.homedir(), '.local', 'bin', 'goose.exe');
const QODER_VIBE_APP_DIR = path.join(path.dirname(REPO_ROOT), 'qoder-vibe-app');

let electronExecutable = '';
try {
  electronExecutable = require(path.join(REPO_ROOT, 'ui', 'node_modules', 'electron'));
} catch {
  electronExecutable = path.join(REPO_ROOT, 'ui', 'node_modules', 'electron', 'dist', 'electron.exe');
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
  for (const ent of fs.readdirSync(curDirOrArg(dir), { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

function curDirOrArg(d) {
  return d;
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

function startMockOpenAiServer() {
  const stats = {
    modelsHits: 0,
    chatHits: 0,
    abortObserved: false,
    toolNamesSeen: [],
  };
  let callCounter = 0;

  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '').split('?')[0];

    if (req.method === 'GET' && urlPath === '/v1/models') {
      stats.modelsHits += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'e2e-mock-model' }] }));
      return;
    }

    if (req.method === 'POST' && urlPath === '/v1/chat/completions') {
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
              choices: [
                { index: 0, message: { role: 'assistant', content: 'S16 Task' }, finish_reason: 'stop' },
              ],
            }),
          );
          return;
        }

        const messages = Array.isArray(body.messages) ? body.messages : [];
        const lastUserIdx = messages.map((m) => m.role).lastIndexOf('user');
        const turnToolMessages =
          lastUserIdx >= 0 ? messages.slice(lastUserIdx + 1).filter((m) => m.role === 'tool') : [];
        const userMessages = messages.filter((m) => m.role === 'user');
        const lastUserRaw = userMessages[userMessages.length - 1]?.content;
        const userText =
          typeof lastUserRaw === 'string' ? lastUserRaw : JSON.stringify(lastUserRaw ?? '');

        if (Array.isArray(body.tools)) {
          for (const t of body.tools) {
            const name = t?.function?.name ?? t?.name;
            if (typeof name === 'string' && !stats.toolNamesSeen.includes(name)) {
              stats.toolNamesSeen.push(name);
            }
          }
        }

        if (userText.includes('S16_ABORT_TEST')) {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
          });
          let idx = 0;
          let closed = false;
          const sendChunk = () => {
            if (closed || res.writableEnded) return;
            idx += 1;
            if (idx > 60) {
              clearInterval(timer);
              res.write('data: [DONE]\n\n');
              res.end();
              return;
            }
            res.write(
              `data: ${JSON.stringify({
                id: 'cmpl-abort',
                object: 'chat.completion.chunk',
                choices: [{ index: 0, delta: { content: `S16_ABORT_CHUNK_${idx} ` } }],
              })}\n\n`,
            );
          };
          const timer = setInterval(sendChunk, 150);
          sendChunk();
          res.on('close', () => {
            if (!closed) {
              closed = true;
              clearInterval(timer);
              if (!res.writableFinished && idx < 60) {
                stats.abortObserved = true;
              }
            }
          });
          return;
        }

        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
        });

        const sendToolCall = (name, argsObj, callIdPrefix) => {
          callCounter += 1;
          res.write(
            `data: ${JSON.stringify({
              id: `cmpl-${callCounter}`,
              object: 'chat.completion.chunk',
              choices: [
                {
                  index: 0,
                  delta: {
                    role: 'assistant',
                    tool_calls: [
                      {
                        index: 0,
                        id: `${callIdPrefix}_${callCounter}`,
                        type: 'function',
                        function: {
                          name,
                          arguments: JSON.stringify(argsObj),
                        },
                      },
                    ],
                  },
                  finish_reason: 'tool_calls',
                },
              ],
            })}\n\n`,
          );
          res.write('data: [DONE]\n\n');
          res.end();
        };

        const sendTextDone = (text) => {
          res.write(
            `data: ${JSON.stringify({
              id: `cmpl-done-${++callCounter}`,
              object: 'chat.completion.chunk',
              choices: [
                {
                  index: 0,
                  delta: { role: 'assistant', content: text },
                  finish_reason: 'stop',
                },
              ],
              usage: { prompt_tokens: 40, completion_tokens: 18, total_tokens: 58 },
            })}\n\n`,
          );
          res.write('data: [DONE]\n\n');
          res.end();
        };

        if (userText.includes('S16_WRITE_TEST')) {
          if (turnToolMessages.length === 0) {
            const writeSpec = pickToolSpec(body.tools, ['write', 'developer__write']);
            const pathKey = writeSpec?.props.includes('file_path') ? 'file_path' : 'path';
            const contentKey = writeSpec?.props.includes('file_text') ? 'file_text' : 'content';
            sendToolCall(
              writeSpec?.name ?? 'developer__write',
              { [pathKey]: 's16-write-ok.txt', [contentKey]: 'S16_GOOSE_WRITE_VERIFIED' },
              'call_write',
            );
            return;
          }
          sendTextDone('S16_WRITE_DONE');
          return;
        }

        if (userText.includes('S16_SHELL_DENY_TEST')) {
          if (turnToolMessages.length === 0) {
            const shellSpec = pickToolSpec(body.tools, ['shell', 'developer__shell']);
            sendToolCall(
              shellSpec?.name ?? 'developer__shell',
              {
                command:
                  'node -e "require(\'fs\').writeFileSync(\'s16-shell-denied.txt\', \'MUST_NOT_EXIST\')"',
              },
              'call_shell',
            );
            return;
          }
          sendTextDone('S16_SHELL_DENIED_ACKNOWLEDGED');
          return;
        }

        if (userText.includes('S16_COMPUTER_USE_TEST')) {
          if (turnToolMessages.length === 0) {
            const cuSpec = pickToolSpec(body.tools, [
              'computer-use__click_at',
              'computer_use__click_at',
              'click_at',
            ]);
            if (!cuSpec) {
              sendTextDone('MISSING_COMPUTER_USE_TOOL_IN_SCHEMA');
              return;
            }
            sendToolCall(cuSpec.name, { reason: 'S16 computer-use indicator' }, 'call_cu');
            return;
          }
          sendTextDone('S16_COMPUTER_USE_DONE');
          return;
        }

        if (userText.includes('S16_FOLLOWUP_TEST')) {
          sendTextDone('S16_FOLLOWUP_CONFIRMED');
          return;
        }

        sendTextDone('S16_MOCK_OK');
      });
      return;
    }

    res.writeHead(404);
    res.end();
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}/v1`,
        stats,
      });
    });
  });
}

async function launchQoderApp(extraEnv = {}) {
  const errors = [];
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.QODER_E2E_MOCK_URL;
  delete env.QODER_E2E_MCP_SERVERS;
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

async function setComposerPermissionMode(page, label) {
  const dropZone = page.locator('[data-testid="composer-drop-zone"]');
  const permBtn = dropZone
    .locator('button')
    .filter({ hasText: /Full access|Auto approve|Ask every time/ })
    .first();
  await permBtn.waitFor({ state: 'visible', timeout: 10000 });
  const curText = (await permBtn.innerText()).trim();
  if (curText.includes(label)) return;
  await permBtn.click();
  const item = page.locator('.menu-popup button.menu-item').filter({ hasText: label }).first();
  await item.waitFor({ state: 'visible', timeout: 5000 });
  await item.click();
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
      return stopCount === 0 && approvalCount === 0;
    },
    { timeoutMs, intervalMs: 150, label: 'turn idle (no Stop button / ApprovalBanner)' },
  );
}

async function closeAndVerifyCleanExit(electronApp, baselinePids, label) {
  await electronApp.close();
  await poll(
    () => getNewGoosePids(baselinePids).length === 0,
    { timeoutMs: 20000, intervalMs: 200, label: `0 lingering goose.exe after ${label}` },
  );
}

async function main() {
  const shortcutHygiene = startShortcutHygiene('S16-E2E');
  assert.ok(fs.existsSync(GOOSE_BINARY), `goose.exe not found at ${GOOSE_BINARY}`);
  assert.ok(
    Boolean(process.env.NVIDIA_API_KEY && process.env.NVIDIA_API_KEY.trim().length > 0),
    'NVIDIA_API_KEY env var must be set for live NVIDIA NIM test',
  );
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

  let liveProviderId = null;
  console.log('[S16-E2E] === Instance A: boot + live NVIDIA NIM streaming ===');
  const instA = await launchQoderApp();
  try {
    const { mainPage, errors } = instA;

    // 1. Boot verification + About modal check
    const engineStatus = await mainPage.evaluate(() => window.qoder.engine.getStatus());
    assert.equal(engineStatus.configuredEngine, 'goose');
    assert.equal(engineStatus.runningEngine, 'goose');
    assert.equal(engineStatus.running, true);

    const appInfo = await mainPage.evaluate(() => window.qoder.app.getInfo());
    assert.match(appInfo.version, /Goose v1\.62\.0/i);
    assert.match(appInfo.version, /Apache-2\.0/i);

    await mainPage.locator('.menubar-btn', { hasText: 'Help' }).click();
    await mainPage.locator('.menu-item', { hasText: 'About Skein' }).click();
    const aboutCard = mainPage.locator('.modal-card');
    await aboutCard.waitFor({ state: 'visible', timeout: 5000 });
    const aboutText = await aboutCard.innerText();
    assert.match(aboutText, /Goose Desktop v1\.62\.0/);
    assert.match(aboutText, /Apache-2\.0/);
    await aboutCard.locator('button', { hasText: 'Close' }).click();
    await aboutCard.waitFor({ state: 'hidden', timeout: 5000 });

    await sleep(300);
    const shot1 = await mainPage.evaluate(() => window.qoder.app.capturePage('S16-01-qoder-ui-home.png'));
    assert.ok(fs.existsSync(shot1), 'S16-01 screenshot should exist');
    console.log('[S16-E2E] Scenario 1 (boot) PASS ->', shot1);

    // 2. Live NVIDIA NIM stream through a model added like a user would (S17-H: no built-in models)
    assert.equal(
      await mainPage.locator('[data-testid="composer-model-btn"]').count(),
      0,
      'a clean install must not show any model before one is added',
    );
    const added = await addModelViaUi(mainPage, {
      baseUrl: process.env.SKEIN_LIVE_BASE_URL || 'https://integrate.api.nvidia.com/v1',
      apiKey: process.env.NVIDIA_API_KEY.trim(),
    });
    liveProviderId = added.providerId;
    console.log(`[S16-E2E] live model added: ${added.modelId} (${added.models.length} listed)`);
    await mainPage.locator('[data-testid="composer-model-btn"]').waitFor({ state: 'visible', timeout: 5000 });

    await sendPromptFromComposer(
      mainPage,
      'Reply with exact token S16_NVIDIA_STREAM_OK and nothing else.',
    );

    await poll(
      async () => {
        const bodyText = await mainPage.locator('.main-surface').innerText();
        return bodyText.includes('S16_NVIDIA_STREAM_OK');
      },
      { timeoutMs: 60000, intervalMs: 200, label: 'live NVIDIA NIM token S16_NVIDIA_STREAM_OK' },
    );
    await waitTurnIdle(mainPage, 60000);
    await sleep(350);
    const shot2 = await mainPage.evaluate(() => window.qoder.app.capturePage('S16-02-nvidia-stream.png'));
    assert.ok(fs.existsSync(shot2), 'S16-02 screenshot should exist');
    console.log('[S16-E2E] Scenario 2 (stream-nvidia) PASS ->', shot2);

    allErrors.push(...errors);
  } finally {
    await closeAndVerifyCleanExit(instA.electronApp, baselinePids, 'Instance A');
  }

  console.log('[S16-E2E] === Instance B: tool/approval/abort + computer-use banner ===');
  const mockOpenAi = await startMockOpenAiServer();
  const mcpServerScript = path.join(REPO_ROOT, 'scripts', 'mock-computer-use-mcp.mjs').replace(/\\/g, '/');
  const mcpServersEnv = JSON.stringify([
    {
      name: 'computer-use',
      command: process.execPath,
      args: [mcpServerScript],
      env: { MOCK_COMPUTER_USE_DELAY_MS: '12000' },
    },
  ]);

  const instB = await launchQoderApp({
    QODER_E2E_MOCK_URL: mockOpenAi.baseUrl,
    QODER_E2E_MCP_SERVERS: mcpServersEnv,
  });

  try {
    try {
      const { electronApp, mainPage, errors } = instB;

    // Start fresh task & set Ask every time + select e2e-mock-model
    await mainPage.locator('aside button', { hasText: 'New Task' }).filter({ has: mainPage.locator('.sidebar-nav-label') }).click();
    await mainPage.locator('[data-testid="new-task-drop-zone"]').waitFor({ state: 'visible', timeout: 5000 });
    await mainPage.locator('[data-testid="composer-model-btn"]').click();
    await mainPage
      .locator('.menu-popup button.menu-item')
      .filter({ hasText: 'e2e-mock-model' })
      .first()
      .click();
    await setComposerPermissionMode(mainPage, 'Ask every time');

    // 3a. Write tool + ApprovalBanner + Allow once
    await sendPromptFromComposer(mainPage, 'S16_WRITE_TEST');
    const allowOnceBtn = mainPage.locator('[data-testid="approval-allow-once"]');
    await allowOnceBtn.waitFor({ state: 'visible', timeout: 25000 });
    await sleep(250);
    const shot3 = await mainPage.evaluate(() => window.qoder.app.capturePage('S16-03-approval-banner.png'));
    assert.ok(fs.existsSync(shot3), 'S16-03 screenshot should exist');

    await allowOnceBtn.click();
    await poll(
      async () => {
        const text = await mainPage.locator('.main-surface').innerText();
        return text.includes('S16_WRITE_DONE');
      },
      { timeoutMs: 25000, label: 'S16_WRITE_DONE after Allow once' },
    );
    await waitTurnIdle(mainPage, 25000);

    const writtenFile = path.join(defaultCwd, 's16-write-ok.txt');
    assert.ok(fs.existsSync(writtenFile), `Expected ${writtenFile} to be written`);
    assert.equal(fs.readFileSync(writtenFile, 'utf8').trim(), 'S16_GOOSE_WRITE_VERIFIED');

    // 3b. Shell tool + ApprovalBanner + Deny
    await sendPromptFromComposer(mainPage, 'S16_SHELL_DENY_TEST');
    const denyBtn = mainPage.locator('[data-testid="approval-deny"]');
    await denyBtn.waitFor({ state: 'visible', timeout: 25000 });
    await denyBtn.click();
    await waitTurnIdle(mainPage, 25000);
    const deniedFile = path.join(defaultCwd, 's16-shell-denied.txt');
    assert.ok(!fs.existsSync(deniedFile), `${deniedFile} must NOT exist after Deny`);

    // 3c. Slow stream + Abort
    await sendPromptFromComposer(mainPage, 'S16_ABORT_TEST');
    const stopBtn = mainPage.locator('[data-testid="composer-drop-zone"] button[aria-label="Stop"]');
    await stopBtn.waitFor({ state: 'visible', timeout: 15000 });
    await poll(
      async () => (await mainPage.locator('.main-surface').innerText()).includes('S16_ABORT_CHUNK_'),
      { timeoutMs: 15000, label: 'slow SSE chunk arrival before abort' },
    );
    await stopBtn.click();
    await waitTurnIdle(mainPage, 15000);
    // The UI goes idle on Stop at once; goose drops the provider stream a moment later.
    await poll(async () => mockOpenAi.stats.abortObserved, { timeoutMs: 5000, label: 'mock observes stream abort' }).catch(() => {});
    assert.ok(mockOpenAi.stats.abortObserved, 'Mock server must observe stream abort');
    await sleep(250);
    const shot4 = await mainPage.evaluate(() => window.qoder.app.capturePage('S16-04-tools-done.png'));
    assert.ok(fs.existsSync(shot4), 'S16-04 screenshot should exist');
    console.log('[S16-E2E] Scenario 3 (tool-approval-abort) PASS ->', shot3, shot4);

    // 4. Computer-use banner (§4a) + Companion Activity strip + Esc cancel
    const initialMcp = await mainPage.evaluate(() => window.qoder.mcp.list());
    assert.ok(
      initialMcp.some((m) => m.name === 'computercontroller'),
      'computercontroller extension should be exposed in mcp.list()',
    );
    const enabledList = await mainPage.evaluate(() =>
      window.qoder.mcp.setEnabled('computercontroller', true),
    );
    assert.ok(enabledList.find((m) => m.name === 'computercontroller')?.enabled === true);
    const disabledList = await mainPage.evaluate(() =>
      window.qoder.mcp.setEnabled('computercontroller', false),
    );
    assert.ok(disabledList.find((m) => m.name === 'computercontroller')?.enabled === false);

    // New task in fullAccess so computer-use MCP tool starts executing immediately
    await mainPage.evaluate(() =>
      window.qoder.settings.update({ desktopPet: { enabled: true, showTasks: true } }),
    );
    const petPage = await poll(
      async () => electronApp.windows().find((w) => w.url().includes('surface=pet')) ?? null,
      { timeoutMs: 15000, label: 'pet BrowserWindow' },
    );
    await petPage.waitForLoadState('domcontentloaded');

    await mainPage.locator('aside button', { hasText: 'New Task' }).filter({ has: mainPage.locator('.sidebar-nav-label') }).click();
    await mainPage.locator('[data-testid="composer-model-btn"]').click();
    await mainPage
      .locator('.menu-popup button.menu-item')
      .filter({ hasText: 'e2e-mock-model' })
      .first()
      .click();
    await setComposerPermissionMode(mainPage, 'Full access');

    const cuStartTs = Date.now();
    await sendPromptFromComposer(mainPage, 'S16_COMPUTER_USE_TEST');

    await poll(
      async () => {
        const st = await mainPage.evaluate(() => window.qoder.computerUse.getBannerState());
        return st.active === true;
      },
      { timeoutMs: 25000, intervalMs: 100, label: 'computerUse banner state active === true' },
    );

    const bannerPage = await poll(
      async () => electronApp.windows().find((w) => w.url().includes('surface=computer-use-banner')) ?? null,
      { timeoutMs: 10000, label: 'computer-use-banner BrowserWindow' },
    );
    assert.equal(
      electronApp.windows().filter((w) => w.url().includes('surface=companion')).length,
      0,
      'Companion bottom bar window must be completely removed',
    );

    await bannerPage.locator('[data-testid="computer-use-banner"]').waitFor({ state: 'visible', timeout: 5000 });
    const bannerText = await bannerPage.locator('[data-testid="computer-use-banner"]').innerText();
    assert.match(bannerText, /Skein is using your computer · Esc to cancel/);

    await petPage.locator('[data-testid="pet-card"]').first().waitFor({ state: 'visible', timeout: 8000 });
    const petCardDetail = await petPage.locator('[data-testid="pet-card-detail"]').first().innerText();
    assert.match(petCardDetail, /Running ·/);

    // Check top-center screen bounds of banner window
    const bannerBounds = await electronApp.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find((w) =>
        w.webContents.getURL().includes('surface=computer-use-banner'),
      );
      return win ? { bounds: win.getBounds(), alwaysOnTop: win.isAlwaysOnTop(), visible: win.isVisible() } : null;
    });
    assert.ok(bannerBounds && bannerBounds.alwaysOnTop && bannerBounds.visible, 'Banner window must be visible and alwaysOnTop');

    await sleep(250);
    const { petShot } = await mainPage.evaluate(() => window.qoder.pet.captureShots());
    assert.ok(petShot && fs.existsSync(petShot), 'S16-05-computer-use-banner.png should exist');
    const companionShot = path.join(SHOTS_DIR, 'S16-06-companion-activity.png');
    await petPage.screenshot({ path: companionShot, omitBackground: true });
    assert.ok(fs.existsSync(companionShot), 'S16-06-companion-activity.png should exist');

    // Focus banner window & cancel with Escape!
    await bannerPage.bringToFront();
    await bannerPage.keyboard.press('Escape');

    await poll(
      async () => {
        const st = await mainPage.evaluate(() => window.qoder.computerUse.getBannerState());
        return st.active === false;
      },
      { timeoutMs: 10000, intervalMs: 100, label: 'computerUse banner state inactive after Esc' },
    );
    await waitTurnIdle(mainPage, 10000);
    const cancelElapsedMs = Date.now() - cuStartTs;
    assert.ok(
      cancelElapsedMs < 11000,
      `Expected Esc cancel before 12s MCP delay, elapsed=${cancelElapsedMs}ms`,
    );
    console.log(`[S16-E2E] Scenario 4 (computer-use-banner + Esc in ${cancelElapsedMs}ms) PASS ->`, petShot, companionShot);

    allErrors.push(...errors);
    } finally {
      await closeAndVerifyCleanExit(instB.electronApp, baselinePids, 'Instance B');
    }

    console.log('[S16-E2E] === Instance C: restart persistence & session/load ===');
    const instC = await launchQoderApp({
      QODER_E2E_MOCK_URL: mockOpenAi.baseUrl,
    });

    try {
      const { mainPage, errors } = instC;
      const listed = await mainPage.evaluate(() => window.qoder.sessions.list());
      assert.ok(listed.length >= 2, `Expected >= 2 persisted sessions after restart, got ${listed.length}`);

      const sidebarRows = mainPage.locator('aside .task-row');
      await sidebarRows.first().waitFor({ state: 'visible', timeout: 10000 });
      const rowCount = await sidebarRows.count();
      assert.ok(rowCount >= 2, `Expected Sidebar to display >= 2 task rows, got ${rowCount}`);

      // Click the session that had S16_WRITE_DONE
      const writeSession = listed.find((s) => (s.title || '').includes('S16_WRITE_TEST')) ?? listed[listed.length - 1];
      const targetRow = mainPage
        .locator('aside .task-row')
        .filter({ hasText: writeSession.title.slice(0, 12) })
        .first();
      await targetRow.click();

      await poll(
        async () => {
          const body = await mainPage.locator('.main-surface').innerText();
          return body.includes('S16_WRITE_DONE') || body.includes('S16_NVIDIA_STREAM_OK');
        },
        { timeoutMs: 15000, label: 'restored transcript after clicking persisted session in Sidebar' },
      );

      await sendPromptFromComposer(mainPage, 'S16_FOLLOWUP_TEST');
      await poll(
        async () => {
          const body = await mainPage.locator('.main-surface').innerText();
          return body.includes('S16_FOLLOWUP_CONFIRMED');
        },
        { timeoutMs: 20000, label: 'follow-up response in restored session' },
      );
      await waitTurnIdle(mainPage, 15000);
      await sleep(300);

      const shot7 = await mainPage.evaluate(() => window.qoder.app.capturePage('S16-07-restart-sessions.png'));
      assert.ok(fs.existsSync(shot7), 'S16-07 screenshot should exist');
      console.log('[S16-E2E] Scenario 5 (restart) PASS ->', shot7);

      allErrors.push(...errors);
    } finally {
      await closeAndVerifyCleanExit(instC.electronApp, baselinePids, 'Instance C');
    }
  } finally {
    mockOpenAi.server.closeAllConnections?.();
    await new Promise((resolve) => mockOpenAi.server.close(() => resolve()));
  }

  // Final hygiene checks
  assert.equal(allErrors.length, 0, `Unexpected console/page errors:\n${allErrors.join('\n')}`);
  assert.equal(getNewGoosePids(baselinePids).length, 0, 'No lingering goose.exe processes allowed');

  assert.ok(liveProviderId, 'live model must have been saved');
  const providerFiles = fs
    .readdirSync(path.join(GOOSE_ROOT, 'config', 'custom_providers'))
    .map((f) => path.join(GOOSE_ROOT, 'config', 'custom_providers', f));
  const liveJson = providerFiles.find((f) => JSON.parse(fs.readFileSync(f, 'utf8')).base_path?.includes(`/p/${liveProviderId}/`));
  const configYaml = path.join(GOOSE_ROOT, 'config', 'config.yaml');
  assert.ok(liveJson, 'the added model must have a goose provider file pointing at the Skein proxy');
  const liveCfg = JSON.parse(fs.readFileSync(liveJson, 'utf8'));
  assert.match(liveCfg.base_url, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(liveCfg.api_key_env, '');
  assert.ok(fs.existsSync(configYaml), 'config.yaml must exist');
  assert.equal(hasUtf8Bom(liveJson), false, 'provider file must NOT have UTF-8 BOM');
  assert.equal(hasUtf8Bom(configYaml), false, 'config.yaml must NOT have UTF-8 BOM');

  const apiKeyVal = process.env.NVIDIA_API_KEY.trim();
  for (const file of walkFiles(TMP_ROOT)) {
    const content = fs.readFileSync(file, 'utf8');
    assert.ok(!content.includes(apiKeyVal), `Secret NVIDIA_API_KEY leaked in ${file}`);
  }

  const userGooseAfter = snapshotUserGooseDirs();
  assert.deepEqual(userGooseAfter, userGooseBefore, 'User AppData/config Goose directories must remain untouched');

  if (fs.existsSync(QODER_VIBE_APP_DIR)) {
    const qoderVibeAfter = execFileSync('git', ['-C', QODER_VIBE_APP_DIR, 'status', '--porcelain'], {
      encoding: 'utf8',
    });
    assert.equal(qoderVibeAfter, qoderVibeBefore, 'qoder-vibe-app must remain untouched');
  }

  fs.rmSync(path.join(REPO_ROOT, '.tmp-e2e-s16'), { recursive: true, force: true });
  shortcutHygiene.check();
  console.log('[S16-E2E] ALL 5 SCENARIOS AND HYGIENE CHECKS PASSED (0 errors, clean exit).');
}

main().catch((err) => {
  console.error('[S16-E2E] FAILED:', err);
  process.exitCode = 1;
});
