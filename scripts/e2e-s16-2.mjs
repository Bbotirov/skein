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
const TMP_ROOT = path.join(REPO_ROOT, '.tmp-e2e-s16-2', `run-${Date.now()}`);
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

function startMockOpenAiServer() {
  const stats = {
    modelsHits: 0,
    chatHits: 0,
    toolNamesSeen: [],
    lastSystemPromptText: '',
    toolResultsByTag: new Map(),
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
                { index: 0, message: { role: 'assistant', content: 'S16-2 Task' }, finish_reason: 'stop' },
              ],
            }),
          );
          return;
        }

        const messages = Array.isArray(body.messages) ? body.messages : [];
        const systemText = messages
          .filter((m) => m.role === 'system' || m.role === 'developer')
          .map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? '')))
          .join('\n');
        stats.lastSystemPromptText = systemText;

        const lastUserIdx = messages.map((m) => m.role).lastIndexOf('user');
        const turnToolMessages =
          lastUserIdx >= 0 ? messages.slice(lastUserIdx + 1).filter((m) => m.role === 'tool') : [];
        const userMessages = messages.filter((m) => m.role === 'user');
        const lastUserRaw = userMessages[userMessages.length - 1]?.content;
        const userText =
          typeof lastUserRaw === 'string' ? lastUserRaw : JSON.stringify(lastUserRaw ?? '');
        const lastToolText = turnToolMessages
          .map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? '')))
          .join('\n');

        if (Array.isArray(body.tools)) {
          for (const t of body.tools) {
            const name = t?.function?.name ?? t?.name;
            if (typeof name === 'string' && !stats.toolNamesSeen.includes(name)) {
              stats.toolNamesSeen.push(name);
            }
          }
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
              usage: { prompt_tokens: 45, completion_tokens: 20, total_tokens: 65 },
            })}\n\n`,
          );
          res.write('data: [DONE]\n\n');
          res.end();
        };

        if (userText.includes('S16_2_PARENT_MSG')) {
          sendTextDone('S16_2_PARENT_ACK');
          return;
        }
        if (userText.includes('S16_2_FORK_ONLY')) {
          sendTextDone('S16_2_FORK_ONLY_ACK');
          return;
        }

        if (userText.includes('S16_2_MCP_ECHO_TEST')) {
          if (turnToolMessages.length === 0) {
            const echoSpec = pickToolSpec(body.tools, ['echo__echo', 'echo']);
            if (!echoSpec) {
              sendTextDone(`MISSING_ECHO_TOOL:seen=${stats.toolNamesSeen.join(',')}`);
              return;
            }
            sendToolCall(echoSpec.name, { text: 'S16-2-PING' }, 'call_echo');
            return;
          }
          stats.toolResultsByTag.set('echo', lastToolText);
          sendTextDone(
            lastToolText.includes('ECHO_OK:S16-2-PING')
              ? 'ECHO_ROUNDTRIP_OK:S16-2-PING'
              : `ECHO_BAD:${lastToolText}`,
          );
          return;
        }

        if (userText.includes('S16_2_SKILL_LOAD_TEST')) {
          if (turnToolMessages.length === 0) {
            const loadSpec = pickToolSpec(body.tools, [
              'summon__load',
              'load_skill',
              'skills__load_skill',
              'developer__load_skill',
              'load',
            ]);
            if (!loadSpec) {
              sendTextDone(`MISSING_LOAD_SKILL_TOOL:seen=${stats.toolNamesSeen.join(',')}`);
              return;
            }
            const nameKey = loadSpec.props.includes('name')
              ? 'name'
              : loadSpec.props.includes('skill')
                ? 'skill'
                : loadSpec.props[0] || 'name';
            sendToolCall(loadSpec.name, { [nameKey]: 'demo-e2e-skill' }, 'call_skill');
            return;
          }
          stats.toolResultsByTag.set('skill', lastToolText);
          sendTextDone(
            lastToolText.includes('DEMO_SKILL_MARKER_777')
              ? 'SKILL_LOADED_VERIFIED'
              : `SKILL_LOAD_UNEXPECTED:${lastToolText.slice(0, 120)}`,
          );
          return;
        }

        if (userText.includes('S16_2_MEMORY_REMEMBER_TEST')) {
          if (turnToolMessages.length === 0) {
            const memSpec = pickToolSpec(body.tools, ['memory__remember_memory', 'remember_memory']);
            if (!memSpec) {
              sendTextDone(`MISSING_MEMORY_TOOL:seen=${stats.toolNamesSeen.join(',')}`);
              return;
            }
            sendToolCall(
              memSpec.name,
              {
                category: 'project_facts',
                data: 'E2E_MEMORY_FACT_404',
                is_global: false,
                tags: ['e2e', 's16-2'],
              },
              'call_mem',
            );
            return;
          }
          stats.toolResultsByTag.set('memory', lastToolText);
          sendTextDone('MEMORY_REMEMBERED_OK');
          return;
        }

        if (userText.includes('S16_2_TODO_TEST')) {
          if (turnToolMessages.length === 0) {
            const todoSpec = pickToolSpec(body.tools, ['todo__todo_write', 'todo_write', 'TodoWrite']);
            if (!todoSpec) {
              sendTextDone(`MISSING_TODO_TOOL:seen=${stats.toolNamesSeen.join(',')}`);
              return;
            }
            sendToolCall(
              todoSpec.name,
              {
                content: '- [x] Setup environment\n- [~] Implement handler\n- [ ] Verify suite',
              },
              'call_todo',
            );
            return;
          }
          stats.toolResultsByTag.set('todo', lastToolText);
          sendTextDone('TODO_PANEL_UPDATED');
          return;
        }

        if (userText.includes('S16_2_ASK_USER_TEST')) {
          if (turnToolMessages.length === 0) {
            const askSpec = pickToolSpec(body.tools, ['ask_user__ask_user', 'ask_user']);
            if (!askSpec) {
              sendTextDone(`MISSING_ASK_USER_TOOL:seen=${stats.toolNamesSeen.join(',')}`);
              return;
            }
            sendToolCall(
              askSpec.name,
              {
                header: 'Deploy target',
                question: 'Select target environment for S16-2 check?',
                options: [
                  { label: 'Option Alpha', description: 'Staging sandbox' },
                  { label: 'Option Beta', description: 'Isolated canary' },
                ],
                multiSelect: false,
                allowCustom: true,
              },
              'call_ask',
            );
            return;
          }
          stats.toolResultsByTag.set('ask_user', lastToolText);
          sendTextDone(
            lastToolText.includes('Option Beta')
              ? 'ASK_USER_CONFIRMED:Option Beta'
              : `ASK_USER_UNEXPECTED:${lastToolText}`,
          );
          return;
        }

        if (userText.includes('S16_2_RULES_CHECK')) {
          const fullContext = `${systemText}\n${userText}`;
          const hasGlobal = fullContext.includes('SKEIN_GLOBAL_RULE_99');
          const hasProj = fullContext.includes('SKEIN_PROJ_RULE_42');
          if (hasGlobal && hasProj) {
            sendTextDone('RULES_VERIFIED_BOTH');
          } else {
            sendTextDone(`RULES_MISSING:global=${hasGlobal},proj=${hasProj}`);
          }
          return;
        }

        sendTextDone('S16_2_MOCK_OK');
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

async function startNewMockTask(page) {
  await startNewMockTaskSteady(page, { log: (...a) => console.log('[menu]', ...a) });
}

async function sendPromptFromComposer(page, text) {
  const ta = page.locator('[data-testid="composer-drop-zone"] textarea');
  await ta.waitFor({ state: 'visible', timeout: 10000 });
  await ta.fill(text);
  const sendBtn = page.locator('[data-testid="composer-drop-zone"] button:is([aria-label="Send"], [aria-label="Send message"])');
  await sendBtn.waitFor({ state: 'visible', timeout: 5000 });
  // The composer keeps a draft per task: if the active task changes between fill and click, the typed
  // text stays with the previous task and Send is disabled. Fail with that reason instead of a click timeout.
  await poll(
    async () => {
      const value = await ta.inputValue().catch(() => '');
      if (value !== text) throw new Error(`composer text changed after fill (now ${JSON.stringify(value)}): the active task switched under the test`);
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
  await electronApp.close();
  await poll(
    () => getNewGoosePids(baselinePids).length === 0,
    { timeoutMs: 10000, intervalMs: 200, label: `0 lingering goose.exe after ${label}` },
  );
}

async function main() {
  const shortcutHygiene = startShortcutHygiene('S16-2-E2E');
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
  const mockOpenAi = await startMockOpenAiServer();

  // Prepare temporary folder with custom skill for Scenario 4 (import)
  const importSkillsTmp = path.join(TMP_ROOT, 'import-skills-src');
  const demoSkillDir = path.join(importSkillsTmp, 'demo-e2e-skill');
  fs.mkdirSync(demoSkillDir, { recursive: true });
  fs.writeFileSync(
    path.join(demoSkillDir, 'SKILL.md'),
    [
      '---',
      'name: demo-e2e-skill',
      'description: E2E verification skill for Goose load_skill testing',
      '---',
      '',
      '# Demo E2E Skill',
      '',
      'Always include verification marker DEMO_SKILL_MARKER_777 when loaded.',
      '',
    ].join('\n'),
    'utf8',
  );

  // Set fake API key env var only for secret-leak check if configured, never log/persist
  const echoMcpScript = path.join(REPO_ROOT, 'scripts', 'mock-echo-mcp.mjs').replace(/\\/g, '/');

  try {
    console.log('[S16-2-E2E] === Phase A: Scenarios 1-8 ===');
    const instA = await launchQoderApp({
      QODER_E2E_MOCK_URL: mockOpenAi.baseUrl,
    });

    try {
      const { mainPage, errors } = instA;

      // Force English language for deterministic selector text
      await mainPage.evaluate(() =>
        window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }),
      );
      await sleep(150);

      // ------------------------------------------------------------------
      // 1. Session Fork + Rename + Delete + Switch without losing history
      // ------------------------------------------------------------------
      console.log('[S16-2-E2E] Scenario 1: session-fork-rename-delete');
      await startNewMockTask(mainPage);
      await sendPromptFromComposer(mainPage, 'S16_2_PARENT_MSG');
      await poll(
        async () => (await mainPage.locator('.main-surface').innerText()).includes('S16_2_PARENT_ACK'),
        { timeoutMs: 25000, label: 'parent turn reply' },
      );
      await waitTurnIdle(mainPage, 25000);

      // Find parent session id
      const sessionsBeforeFork = await mainPage.evaluate(() => window.qoder.sessions.list());
      const parentSess = sessionsBeforeFork[0];
      assert.ok(parentSess, 'Parent session must exist');
      const parentId = parentSess.sessionId;

      // Rename via TaskHeader context menu
      await mainPage.locator('button[aria-label="Task actions"]').click();
      await mainPage.locator('[data-testid="task-context-rename"]').click();
      const renameInput = mainPage.locator('input.qv-input').first();
      await renameInput.waitFor({ state: 'visible', timeout: 5000 });
      await renameInput.fill('Parent Renamed');
      await renameInput.press('Enter');
      await sleep(250);

      // Fork via TaskHeader button
      await clickHeaderAction(mainPage, 'task-fork-btn');
      await poll(
        async () => {
          const list = await mainPage.evaluate(() => window.qoder.sessions.list());
          return list.length >= sessionsBeforeFork.length + 1 && list.find((s) => s.title.includes('Fork:')) ? list : null;
        },
        { timeoutMs: 15000, label: 'forked session in list' },
      );

      // The fork becomes the active task only after session/fork returns; the parent shows the same history,
      // so wait for the fork row to be active before typing (S17 flake: text went to the parent's draft).
      const forkRow = await poll(
        async () => {
          const list = await mainPage.evaluate(() => window.qoder.sessions.list());
          const fork = list.find((s) => s.title.includes('Fork:'));
          if (!fork) return null;
          const active = await mainPage.locator(`[data-testid="sidebar-task-${fork.sessionId}"]`).getAttribute('data-active');
          return active === 'true' ? fork : null;
        },
        { timeoutMs: 15000, label: 'forked task is the active task' },
      );
      assert.ok(forkRow, 'fork row must be active');

      // Verify forked session retains prior messages in transcript
      await poll(
        async () => {
          const txt = await mainPage.locator('.main-surface').innerText();
          return txt.includes('S16_2_PARENT_MSG') && txt.includes('S16_2_PARENT_ACK');
        },
        { timeoutMs: 15000, label: 'forked transcript keeps parent history' },
      );

      // Send fork-only turn
      await sendPromptFromComposer(mainPage, 'S16_2_FORK_ONLY');
      await poll(
        async () => (await mainPage.locator('.main-surface').innerText()).includes('S16_2_FORK_ONLY_ACK'),
        { timeoutMs: 25000, label: 'fork-only reply' },
      );
      await waitTurnIdle(mainPage, 25000);

      const sessionsAfterFork = await mainPage.evaluate(() => window.qoder.sessions.list());
      const forkedSess = sessionsAfterFork.find((s) => s.title.includes('Fork:')) ?? sessionsAfterFork[0];
      assert.notEqual(forkedSess.sessionId, parentId);

      // Screenshot showing both parent & forked task in sidebar + isolated fork transcript
      const shot1 = await mainPage.evaluate(() => window.qoder.app.capturePage('S16-2-01-session-fork.png'));
      assert.ok(fs.existsSync(shot1), 'S16-2-01 screenshot should exist');

      // Switch to parent -> parent must keep S16_2_PARENT_ACK and NOT contain S16_2_FORK_ONLY
      await mainPage.locator(`[data-testid="sidebar-task-${parentId}"]`).click();
      await poll(
        async () => (await mainPage.locator('.main-surface').innerText()).includes('S16_2_PARENT_ACK'),
        { timeoutMs: 15000, label: 'switch back to parent session' },
      );
      const parentSurfaceText = await mainPage.locator('.main-surface').innerText();
      assert.ok(!parentSurfaceText.includes('S16_2_FORK_ONLY_ACK'), 'Parent must not contain fork-only message');

      // Switch to fork and delete it permanently via context menu
      await mainPage.locator(`[data-testid="sidebar-task-${forkedSess.sessionId}"]`).click();
      // Wait until the fork is the active task, so the header menu acts on it and not on the parent.
      await poll(
        async () => (await mainPage.locator('.main-surface').innerText()).includes('S16_2_FORK_ONLY_ACK'),
        { timeoutMs: 15000, label: 'switch to fork session' },
      );
      await mainPage.locator('button[aria-label="Task actions"]').click();
      await mainPage.locator('[data-testid="task-context-delete"]').click();
      // S24-J: deletion asks first (danger dialog), then waits out a 5 s Undo window.
      await mainPage.locator('[data-testid="confirm-ok"]').click();
      await poll(
        async () => (await mainPage.locator(`[data-testid="sidebar-task-${forkedSess.sessionId}"]`).count()) === 0,
        { timeoutMs: 10000, label: 'forked session deleted from sidebar' },
      );
      console.log('[S16-2-E2E] Scenario 1 PASS ->', shot1);

      // ------------------------------------------------------------------
      // 2. Effort 1:1 (off/low/medium/high/max + unavailable) & Settings / No Voice/Cloud/QBot
      // ------------------------------------------------------------------
      console.log('[S16-2-E2E] Scenario 2: effort-and-settings');
      await startNewMockTask(mainPage);
      const effortBtn = mainPage.locator('[data-testid="composer-effort-btn"]');
      await effortBtn.waitFor({ state: 'visible', timeout: 5000 });
      await effortBtn.click();
      const effortMenu = mainPage.locator('[data-testid="composer-effort-menu"]');
      await effortMenu.waitFor({ state: 'visible', timeout: 5000 });
      const effortMenuText = (await effortMenu.innerText()).toLowerCase();
      assert.ok(!effortMenuText.includes('maximum'), 'maximum must NOT appear in effort UI');
      assert.ok(!effortMenuText.includes('extrahigh') && !effortMenuText.includes('extra high'), 'extraHigh must NOT appear in effort UI');
      for (const eff of ['off', 'low', 'medium', 'high', 'max']) {
        const optCount = await mainPage.locator(`[data-testid="composer-effort-option-${eff}"]`).count();
        assert.equal(optCount, 1, `Expected 1:1 effort option ${eff}`);
      }
      await mainPage.locator('[data-testid="composer-effort-option-high"]').click();

      // Disable thinking override on active model -> verify effort-unavailable pill appears
      await mainPage.evaluate(async () => {
        await window.qoder.models.saveOverrides({
          'e2e-mock::e2e-mock-model': {
            thinking: false,
            thinkingEffort: null,
            visible: true,
            contextWindow: 128000,
          },
        });
      });
      await mainPage.locator('[data-testid="effort-unavailable"]').waitFor({ state: 'visible', timeout: 5000 });

      // Restore thinking override
      await mainPage.evaluate(async () => {
        await window.qoder.models.saveOverrides({
          'e2e-mock::e2e-mock-model': {
            thinking: true,
            thinkingEffort: 'medium',
            visible: true,
            contextWindow: 128000,
          },
        });
      });
      await effortBtn.waitFor({ state: 'visible', timeout: 5000 });

      // Open Settings -> verify Voice/Cloud/QBot/Devices removed from sidebar & settings
      const railText = await mainPage.locator('.left-rail').innerText().catch(() => '');
      const railTitles = await mainPage.locator('.left-rail button').evaluateAll((els) =>
        els.map((e) => e.getAttribute('title') || e.getAttribute('aria-label') || '').join('|'),
      );
      // Repo Wiki is a real feature since S22c-e (M2); QBot, Knowledge Base and Sites stay excluded.
      assert.ok(!/qbot|knowledge base|sites/i.test(`${railText}|${railTitles}`), `Unexpected excluded rail items: ${railTitles}`);

      await mainPage.locator('button[aria-label="Profile & Settings"]').click();
      await mainPage.locator('.menu-popup button', { hasText: 'Settings' }).click();
      const settingsSidebarText = await mainPage.locator('aside').first().innerText();
      for (const banned of ['Voice', 'Cloud', 'QBot', 'Data import', 'Agent team', 'Experiments', 'Mobile']) {
        assert.ok(!settingsSidebarText.includes(banned), `Banned settings item "${banned}" must not appear`);
      }

      // Open Models settings page and capture screenshot
      await mainPage.locator('aside button', { hasText: 'Models' }).click();
      await sleep(250);
      const shot2 = await mainPage.evaluate(() => window.qoder.app.capturePage('S16-2-02-effort-settings.png'));
      assert.ok(fs.existsSync(shot2), 'S16-2-02 screenshot should exist');
      await mainPage.locator('aside button', { hasText: 'Back to app' }).click();
      console.log('[S16-2-E2E] Scenario 2 PASS ->', shot2);

      // ------------------------------------------------------------------
      // 3. MCP Manager: default 4 MCPs + add mock echo + Goose tool call + remove
      // ------------------------------------------------------------------
      console.log('[S16-2-E2E] Scenario 3: mcp-echo-via-goose');
      await mainPage.locator('.left-rail button[title="Extensions"]').click();
      await mainPage.locator('[data-testid="extensions-tab-connectors"]').click();
      await mainPage.locator('button[data-testid="connectors-add-btn"]').waitFor({ state: 'visible', timeout: 10000 });

      const defaultMcps = await mainPage.evaluate(() => window.qoder.mcp.list());
      for (const expected of ['web-search', 'fetch', 'playwright', 'context7', 'memory', 'todo']) {
        assert.ok(
          defaultMcps.some((m) => m.name === expected),
          `Expected default MCP/extension "${expected}" in mcp.list()`,
        );
      }

      // Add mock echo MCP via Extensions -> Connectors UI
      await mainPage.locator('[data-testid="connectors-add-btn"]').click();
      await mainPage.locator('input[placeholder*="Server name"]').fill('echo');
      await mainPage.locator('input[placeholder*="Command"]').fill('node');
      await mainPage.locator('input[placeholder*="Arguments"]').fill(echoMcpScript);
      await mainPage.locator('button[type="submit"]', { hasText: 'Save & Connect' }).click();

      await poll(
        async () => {
          const list = await mainPage.evaluate(() => window.qoder.mcp.list());
          const srv = list.find((s) => s.name === 'echo');
          return srv && srv.enabled && srv.state === 'connected';
        },
        { timeoutMs: 20000, label: 'echo MCP connected' },
      );

      // Start fresh session so Goose binds new MCP extension, invoke echo__echo via Goose
      await mainPage.locator('.left-rail button[title="Home"]').click();
      await startNewMockTask(mainPage);
      await sendPromptFromComposer(mainPage, 'S16_2_MCP_ECHO_TEST');
      await poll(
        async () => (await mainPage.locator('.main-surface').innerText()).includes('ECHO_ROUNDTRIP_OK:S16-2-PING'),
        { timeoutMs: 30000, label: 'Goose echo MCP roundtrip' },
      );
      await waitTurnIdle(mainPage, 30000);
      assert.ok(
        (mockOpenAi.stats.toolResultsByTag.get('echo') || '').includes('ECHO_OK:S16-2-PING'),
        'Mock LLM must receive ECHO_OK:S16-2-PING from Goose',
      );

      // Re-open Connectors tab, verify echo card + tools, take screenshot, then remove echo
      await mainPage.locator('.left-rail button[title="Extensions"]').click();
      await mainPage.locator('[data-testid="extensions-tab-connectors"]').click();
      await mainPage.locator('button[title="Remove echo"]').waitFor({ state: 'visible', timeout: 10000 });
      await sleep(250);
      const shot3 = await mainPage.evaluate(() => window.qoder.app.capturePage('S16-2-03-mcp-manager.png'));
      assert.ok(fs.existsSync(shot3), 'S16-2-03 screenshot should exist');

      // S17: removing a server asks for confirmation; accept it like a user would.
      await clickAndConfirm(mainPage, mainPage.locator('button[title="Remove echo"]'));
      await poll(
        async () => (await mainPage.locator('button[title="Remove echo"]').count()) === 0,
        { timeoutMs: 10000, label: 'echo MCP removed' },
      );
      console.log('[S16-2-E2E] Scenario 3 PASS ->', shot3);

      // ------------------------------------------------------------------
      // 4. Skills Host: curated §7.3 pack, search/toggle/import, Goose load_skill
      // ------------------------------------------------------------------
      console.log('[S16-2-E2E] Scenario 4: skills-load');
      await mainPage.locator('[data-testid="extensions-tab-skills"]').click();
      await mainPage.locator('[data-testid="skills-search-input"]').waitFor({ state: 'visible', timeout: 10000 });

      const listedSkills = await mainPage.evaluate(() => window.qoder.knowledge.listSkills());
      assert.ok(listedSkills.length >= 30, `Expected curated starter skills, got ${listedSkills.length}`);
      for (const presentSlug of ['systematic-debugging', 'frontend-design', 'prisma-patterns']) {
        assert.ok(listedSkills.some((s) => s.slug === presentSlug), `Missing curated skill ${presentSlug}`);
      }
      for (const excludedSlug of ['gflow', 'dan-koe', 'subtitle-studio', 'zach-d-films', 'low-poly']) {
        assert.ok(!listedSkills.some((s) => s.slug === excludedSlug), `Excluded skill ${excludedSlug} must NOT be shipped`);
      }

      // Toggle off and back on, then search + import custom skill folder
      await mainPage.evaluate(() => window.qoder.knowledge.setSkillEnabled('systematic-debugging', false));
      const imported = await mainPage.evaluate(
        (dir) => window.qoder.knowledge.importSkillsFolder(dir),
        importSkillsTmp,
      );
      assert.equal(imported.imported, 1, 'Expected 1 imported skill');
      await mainPage.evaluate(() => window.qoder.knowledge.setSkillEnabled('systematic-debugging', true));

      await mainPage.locator('[data-testid="extensions-tab-connectors"]').click();
      await mainPage.locator('[data-testid="extensions-tab-skills"]').click();
      await mainPage.locator('[data-testid="skills-search-input"]').fill('demo-e2e-skill');
      await mainPage.locator('[data-testid="skill-card-demo-e2e-skill"]').waitFor({ state: 'visible', timeout: 5000 });
      await mainPage.locator('[data-testid="skill-card-demo-e2e-skill"] button').first().click();
      await mainPage.locator('[data-testid="skill-preview-card"]').waitFor({ state: 'visible', timeout: 5000 });
      await sleep(200);
      const shot4 = await mainPage.evaluate(() => window.qoder.app.capturePage('S16-2-04-skills-ui.png'));
      assert.ok(fs.existsSync(shot4), 'S16-2-04 screenshot should exist');
      await mainPage.locator('[data-testid="skills-search-input"]').fill('');

      // Run Goose prompt invoking load_skill / summon__load on demo-e2e-skill
      await mainPage.locator('.left-rail button[title="Home"]').click();
      await startNewMockTask(mainPage);
      await sendPromptFromComposer(mainPage, 'S16_2_SKILL_LOAD_TEST');
      await poll(
        async () => (await mainPage.locator('.main-surface').innerText()).includes('SKILL_LOADED_VERIFIED'),
        { timeoutMs: 30000, label: 'Goose load_skill verification' },
      );
      await waitTurnIdle(mainPage, 30000);
      console.log('[S16-2-E2E] Scenario 4 PASS ->', shot4);

      // ------------------------------------------------------------------
      // 5. Memory: UI CRUD (Global + Project) + Goose remember_memory(is_global: false)
      // ------------------------------------------------------------------
      console.log('[S16-2-E2E] Scenario 5: memory-persist (part 1)');
      await mainPage.locator('button[aria-label="Profile & Settings"]').click();
      await mainPage.locator('.menu-popup button', { hasText: 'Settings' }).click();
      await mainPage.locator('aside button', { hasText: 'Memory' }).click();
      await mainPage.locator('[data-testid="memory-new-btn"]').waitFor({ state: 'visible', timeout: 5000 });

      // Create Global memory via UI
      await mainPage.locator('[data-testid="memory-new-btn"]').click();
      await mainPage.locator('[data-testid="memory-form-scope"]').selectOption('global');
      await mainPage.locator('[data-testid="memory-form-title"]').fill('global-rule-note');
      await mainPage.locator('[data-testid="memory-form-summary"]').fill('Global summary');
      await mainPage.locator('[data-testid="memory-form-content"]').fill('Initial global memory text');
      await mainPage.locator('[data-testid="memory-form-save"]').click();
      const globalMemItem = mainPage.locator('[data-testid^="memory-item-"]', {
        hasText: 'global-rule-note',
      });
      await globalMemItem.waitFor({ state: 'visible', timeout: 5000 });

      // Edit Global memory via UI
      await globalMemItem.locator('[data-testid^="memory-edit-"]').click();
      await mainPage.locator('[data-testid="memory-form-content"]').fill('Updated global memory text');
      await mainPage.locator('[data-testid="memory-form-save"]').click();
      await poll(
        async () => {
          const all = await mainPage.evaluate(() => window.qoder.knowledge.listMemories());
          const entry = all.find((m) => m.scope === 'global' && m.title === 'global-rule-note');
          return Boolean(entry?.content.includes('Updated global memory text'));
        },
        { timeoutMs: 5000, label: 'edited global memory persisted' },
      );

      // Create temporary Project memory & delete it via UI
      await mainPage.locator('[data-testid="memory-new-btn"]').click();
      await mainPage.locator('[data-testid="memory-form-scope"]').selectOption('project');
      await mainPage.locator('[data-testid="memory-form-title"]').fill('temp-delete-me');
      await mainPage.locator('[data-testid="memory-form-content"]').fill('Temporary project note');
      await mainPage.locator('[data-testid="memory-form-save"]').click();
      const tempProjItem = mainPage.locator('[data-testid^="memory-item-"]', {
        hasText: 'temp-delete-me',
      });
      await tempProjItem.waitFor({ state: 'visible', timeout: 5000 });
      await clickAndConfirm(mainPage, tempProjItem.locator('[data-testid^="memory-delete-"]'));
      await poll(
        async () => (await tempProjItem.count()) === 0,
        { timeoutMs: 5000, label: 'deleted project memory' },
      );

      // Ask Goose to remember a project-scoped memory (CRITICAL: is_global: false on Windows!)
      await mainPage.locator('aside button', { hasText: 'Back to app' }).click();
      await startNewMockTask(mainPage);
      await sendPromptFromComposer(mainPage, 'S16_2_MEMORY_REMEMBER_TEST');
      await poll(
        async () => (await mainPage.locator('.main-surface').innerText()).includes('MEMORY_REMEMBERED_OK'),
        { timeoutMs: 30000, label: 'Goose remember_memory response' },
      );
      await waitTurnIdle(mainPage, 30000);

      // Verify project memory shows up in Memory UI and capture screenshot
      await mainPage.locator('button[aria-label="Profile & Settings"]').click();
      await mainPage.locator('.menu-popup button', { hasText: 'Settings' }).click();
      await mainPage.locator('aside button', { hasText: 'Memory' }).click();
      await poll(
        async () => {
          const all = await mainPage.evaluate(() => window.qoder.knowledge.listMemories());
          return (
            all.some((m) => m.scope === 'global' && m.content.includes('Updated global memory text')) &&
            all.some((m) => m.scope === 'project' && m.content.includes('E2E_MEMORY_FACT_404'))
          );
        },
        { timeoutMs: 10000, label: 'both UI global memory and Goose project memory listed' },
      );
      await sleep(250);
      const shot5 = await mainPage.evaluate(() => window.qoder.app.capturePage('S16-2-05-memory-ui.png'));
      assert.ok(fs.existsSync(shot5), 'S16-2-05 screenshot should exist');
      await mainPage.locator('aside button', { hasText: 'Back to app' }).click();

      // ------------------------------------------------------------------
      // 6. Todo Panel: Goose todo__todo_write renders ChatView plan panel
      // ------------------------------------------------------------------
      console.log('[S16-2-E2E] Scenario 6: todo-panel');
      await startNewMockTask(mainPage);
      await sendPromptFromComposer(mainPage, 'S16_2_TODO_TEST');
      await mainPage.locator('[data-testid="chat-todo-panel"]').waitFor({ state: 'visible', timeout: 25000 });
      await poll(
        async () => {
          const prog = await mainPage.locator('[data-testid="chat-todo-progress"]').innerText();
          return prog.trim() === '1 / 3';
        },
        { timeoutMs: 10000, label: 'chat-todo-progress 1 / 3' },
      );
      assert.equal(await mainPage.locator('[data-testid="todo-item-0"]').getAttribute('data-status'), 'completed');
      assert.equal(await mainPage.locator('[data-testid="todo-item-1"]').getAttribute('data-status'), 'in_progress');
      assert.equal(await mainPage.locator('[data-testid="todo-item-2"]').getAttribute('data-status'), 'pending');
      await waitTurnIdle(mainPage, 25000);
      await sleep(200);
      const shot6 = await mainPage.evaluate(() => window.qoder.app.capturePage('S16-2-06-todo-panel.png'));
      assert.ok(fs.existsSync(shot6), 'S16-2-06 screenshot should exist');
      console.log('[S16-2-E2E] Scenario 6 PASS ->', shot6);

      // ------------------------------------------------------------------
      // 7. ask_user MCP -> AskUserModal -> option selected -> Goose resumes
      // ------------------------------------------------------------------
      console.log('[S16-2-E2E] Scenario 7: ask-user-modal');
      await startNewMockTask(mainPage);
      await sendPromptFromComposer(mainPage, 'S16_2_ASK_USER_TEST');
      await mainPage.locator('[data-testid="ask-user-modal"]').waitFor({ state: 'visible', timeout: 25000 });
      await sleep(250);
      const shot7 = await mainPage.evaluate(() => window.qoder.app.capturePage('S16-2-07-ask-user-modal.png'));
      assert.ok(fs.existsSync(shot7), 'S16-2-07 screenshot should exist');

      await mainPage.locator('[data-testid="ask-user-option-1"]').click();
      await mainPage.locator('[data-testid="ask-user-submit"]').click();
      await mainPage.locator('[data-testid="ask-user-modal"]').waitFor({ state: 'hidden', timeout: 10000 });
      await poll(
        async () => (await mainPage.locator('.main-surface').innerText()).includes('ASK_USER_CONFIRMED:Option Beta'),
        { timeoutMs: 25000, label: 'ASK_USER_CONFIRMED:Option Beta after submit' },
      );
      await waitTurnIdle(mainPage, 25000);
      console.log('[S16-2-E2E] Scenario 7 PASS ->', shot7);

      // ------------------------------------------------------------------
      // 8. AGENTS.md & Global Skein Rules -> injected into Goose system prompt
      // ------------------------------------------------------------------
      console.log('[S16-2-E2E] Scenario 8: agents-md-rules');
      fs.writeFileSync(
        path.join(defaultCwd, 'AGENTS.md'),
        '# Project Guidelines\nAlways acknowledge marker SKEIN_PROJ_RULE_42.\n',
        'utf8',
      );
      await mainPage.locator('button[aria-label="Profile & Settings"]').click();
      await mainPage.locator('.menu-popup button', { hasText: 'Settings' }).click();
      await mainPage.locator('aside button', { hasText: 'Memory' }).click();
      await mainPage.locator('[data-testid="rules-global-textarea"]').waitFor({ state: 'visible', timeout: 5000 });
      await mainPage.locator('[data-testid="rules-global-textarea"]').fill('Always follow SKEIN_GLOBAL_RULE_99.');
      await mainPage.locator('[data-testid="rules-save-btn"]').click();
      await sleep(250);
      await mainPage.locator('aside button', { hasText: 'Back to app' }).click();

      await startNewMockTask(mainPage);
      await sendPromptFromComposer(mainPage, 'S16_2_RULES_CHECK');
      await poll(
        async () => (await mainPage.locator('.main-surface').innerText()).includes('RULES_VERIFIED_BOTH'),
        { timeoutMs: 25000, label: 'RULES_VERIFIED_BOTH in mock LLM system prompt' },
      );
      await waitTurnIdle(mainPage, 25000);
      await sleep(250);
      const shot8 = await mainPage.evaluate(() => window.qoder.app.capturePage('S16-2-08-agents-md-rules.png'));
      assert.ok(fs.existsSync(shot8), 'S16-2-08 screenshot should exist');
      console.log('[S16-2-E2E] Scenario 8 PASS ->', shot8);

      allErrors.push(...errors);
    } finally {
      await closeAndVerifyCleanExit(instA.electronApp, baselinePids, 'Instance A');
    }

    // ------------------------------------------------------------------
    // Phase B: Restart Electron & confirm Memory & Rules persistence
    // ------------------------------------------------------------------
    console.log('[S16-2-E2E] === Phase B: Restart persistence check ===');
    const instB = await launchQoderApp({
      QODER_E2E_MOCK_URL: mockOpenAi.baseUrl,
    });
    try {
      const { mainPage, errors } = instB;
      const persistedMems = await mainPage.evaluate(() => window.qoder.knowledge.listMemories());
      assert.ok(
        persistedMems.some((m) => m.scope === 'global' && m.content.includes('Updated global memory text')),
        'Edited global memory must persist after restart',
      );
      assert.ok(
        persistedMems.some((m) => m.scope === 'project' && m.content.includes('E2E_MEMORY_FACT_404')),
        'Goose project memory must persist after restart',
      );
      const persistedRules = await mainPage.evaluate(() => window.qoder.knowledge.loadRules());
      assert.ok(
        persistedRules.some((r) => r.source === 'global' && r.content.includes('SKEIN_GLOBAL_RULE_99')),
        'Global AGENTS.md rules must persist after restart',
      );
      assert.ok(
        persistedRules.some((r) => r.source === 'project' && r.content.includes('SKEIN_PROJ_RULE_42')),
        'Project AGENTS.md rules must load after restart',
      );
      console.log('[S16-2-E2E] Scenario 5 & 8 persistence after restart PASS');
      allErrors.push(...errors);
    } finally {
      await closeAndVerifyCleanExit(instB.electronApp, baselinePids, 'Instance B');
    }
  } finally {
    mockOpenAi.server.closeAllConnections?.();
    await new Promise((resolve) => mockOpenAi.server.close(() => resolve()));
  }

  // Final hygiene checks
  assert.equal(allErrors.length, 0, `Unexpected console/page errors:\n${allErrors.join('\n')}`);
  assert.equal(getNewGoosePids(baselinePids).length, 0, 'No lingering goose.exe processes allowed');

  const configYaml = path.join(GOOSE_ROOT, 'config', 'config.yaml');
  const rulesFile = path.join(GOOSE_ROOT, 'data', 'rules', 'AGENTS.md');
  assert.ok(fs.existsSync(configYaml), 'config.yaml must exist');
  assert.ok(fs.existsSync(rulesFile), 'rules/AGENTS.md must exist');
  assert.equal(hasUtf8Bom(configYaml), false, 'config.yaml must NOT have UTF-8 BOM');
  assert.equal(hasUtf8Bom(rulesFile), false, 'rules/AGENTS.md must NOT have UTF-8 BOM');
  for (const file of walkFiles(path.join(GOOSE_ROOT, 'config', 'memory'))) {
    assert.equal(hasUtf8Bom(file), false, `Memory file ${file} must NOT have UTF-8 BOM`);
  }
  for (const file of walkFiles(path.join(defaultCwd, '.goose', 'memory'))) {
    assert.equal(hasUtf8Bom(file), false, `Project memory file ${file} must NOT have UTF-8 BOM`);
  }

  const userGooseAfter = snapshotUserGooseDirs();
  assert.deepEqual(userGooseAfter, userGooseBefore, 'User AppData/config Goose directories must remain untouched');

  if (fs.existsSync(QODER_VIBE_APP_DIR)) {
    const qoderVibeAfter = execFileSync('git', ['-C', QODER_VIBE_APP_DIR, 'status', '--porcelain'], {
      encoding: 'utf8',
    });
    assert.equal(qoderVibeAfter, qoderVibeBefore, 'qoder-vibe-app must remain untouched');
  }

  fs.rmSync(path.join(REPO_ROOT, '.tmp-e2e-s16-2'), { recursive: true, force: true });
  shortcutHygiene.check();
  console.log('[S16-2-E2E] ALL 8 SCENARIOS AND HYGIENE CHECKS PASSED (0 errors, clean exit).');
}

main().catch((err) => {
  console.error('[S16-2-E2E] FAILED:', err);
  process.exitCode = 1;
});
