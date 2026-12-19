// S22a E2E: Worktrees + AppShot + Side tasks (real goose.exe, mock OpenAI provider, isolated profile).
// Usage: node scripts/e2e-s22.mjs [worktrees] [appshot] [sideTasks]   (or S22_ONLY=worktrees,appshot)
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { _electron as electron } from '../ui/node_modules/@playwright/test/index.mjs';
import { startShortcutHygiene } from './lib/shortcut-hygiene.mjs';

const require = createRequire(import.meta.url);
const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DESKTOP_DIR = path.join(REPO_ROOT, 'ui', 'desktop');
const SHOTS_DIR = path.join(REPO_ROOT, 'docs', 'shots');
const TMP_ROOT = path.join(REPO_ROOT, '.tmp-e2e-s22', `run-${Date.now()}`);
const GOOSE_ROOT = path.join(TMP_ROOT, 'goose-root');
const USER_DATA_DIR = path.join(TMP_ROOT, 'user-data');
const GOOSE_BINARY = process.env.GOOSE_BINARY?.trim() || path.join(os.homedir(), '.local', 'bin', 'goose.exe');
let electronExecutable = '';
try {
  electronExecutable = require(path.join(REPO_ROOT, 'ui', 'node_modules', 'electron'));
} catch {
  electronExecutable = path.join(REPO_ROOT, 'ui', 'node_modules', 'electron', 'dist', 'electron.exe');
}

const ONLY = (process.env.S22_ONLY || process.argv.slice(2).join(','))
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const want = (id) => ONLY.length === 0 || ONLY.includes(id);

const log = (...args) => console.log('[S22-E2E]', ...args);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hygiene = startShortcutHygiene('S22-E2E');

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 'S22 E2E',
  GIT_AUTHOR_EMAIL: 's22@skein.local',
  GIT_COMMITTER_NAME: 'S22 E2E',
  GIT_COMMITTER_EMAIL: 's22@skein.local',
};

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
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}${lastErr ? `: ${lastErr.message}` : ''}`);
}

function snapshotDir(dir) {
  if (!fs.existsSync(dir)) return { dir, exists: false, files: [] };
  const files = [];
  const walk = (cur) => {
    for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) walk(full);
      else {
        const st = fs.statSync(full);
        files.push({ rel: path.relative(dir, full).replace(/\\/g, '/'), size: st.size, mtimeMs: Math.round(st.mtimeMs) });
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
    const out = execFileSync('tasklist', ['/FI', 'IMAGENAME eq goose.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true });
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

function git(cwd, args) {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: GIT_ENV, windowsHide: true }).trim();
}

function contentToText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((p) => (p && typeof p === 'object' && typeof p.text === 'string' ? p.text : JSON.stringify(p))).join('\n');
  }
  return JSON.stringify(content ?? '');
}

function estimateUsage(messages) {
  const convo = (messages ?? []).filter((m) => m.role !== 'system');
  const prompt = Math.max(45, Math.round(JSON.stringify(convo).length / 4));
  return { prompt_tokens: prompt, completion_tokens: 20, total_tokens: prompt + 20 };
}

function startMockOpenAiServer(handlers) {
  const stats = { chatHits: 0, requests: [] };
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
    req.on('data', (c) => {
      raw += c.toString('utf8');
    });
    req.on('end', () => {
      let body = {};
      try {
        body = JSON.parse(raw || '{}');
      } catch {
        body = {};
      }
      if (body.stream === false) {
        const msgs = Array.isArray(body.messages) ? body.messages : [];
        const lastUser = [...msgs].reverse().find((m) => m.role === 'user');
        const uText = contentToText(lastUser?.content);
        let content = 'S22 Mock';
        if (uText.includes('User goal:') && uText.includes('Assistant answer:')) {
          const goal = /User goal: ([^\n]*)/.exec(uText)?.[1] ?? '';
          const answer = /Assistant answer: ([^\n]*)/.exec(uText)?.[1] ?? '';
          content = `Goal: ${goal.slice(0, 110)}\nResult: ${answer.slice(0, 110)}`;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          id: 'chatcmpl-nonstream',
          object: 'chat.completion',
          choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 },
        }));
        return;
      }
      const messages = Array.isArray(body.messages) ? body.messages : [];
      const systemText = messages.filter((m) => m.role === 'system').map((m) => contentToText(m.content)).join('\n');
      const userMessages = messages.filter((m) => m.role === 'user');
      const userText = contentToText(userMessages[userMessages.length - 1]?.content);
      stats.requests.push({ systemText, userText, messageCount: messages.length });
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' });
      const reply = {
        text(text, delayMs = 0) {
          const send = () => {
            res.write(`data: ${JSON.stringify({
              id: `cmpl-done-${++callCounter}`,
              object: 'chat.completion.chunk',
              model: 'e2e-mock-model',
              created: 1796000000,
              choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: 'stop' }],
            })}\n\n`);
            res.write(`data: ${JSON.stringify({
              id: `cmpl-usage-${callCounter}`,
              object: 'chat.completion.chunk',
              model: 'e2e-mock-model',
              created: 1796000000,
              choices: [],
              usage: estimateUsage(messages),
            })}\n\n`);
            res.write('data: [DONE]\n\n');
            res.end();
          };
          if (delayMs > 0) setTimeout(send, delayMs);
          else send();
        },
      };
      // Recap requests: answer with the goal + result lines so the stored recap is meaningful.
      if (userText.includes('User goal:') && userText.includes('Assistant answer:')) {
        const goal = /User goal: ([^\n]*)/.exec(userText)?.[1] ?? '';
        const answer = /Assistant answer: ([^\n]*)/.exec(userText)?.[1] ?? '';
        reply.text(`Goal: ${goal.slice(0, 110)}\nResult: ${answer.slice(0, 110)}`, 200);
        return;
      }
      for (const [marker, handler] of Object.entries(handlers)) {
        if (userText.includes(marker)) {
          handler({ body, userText, systemText, messages, stats, reply });
          return;
        }
      }
      reply.text('S22_MOCK_OK');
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

async function launchApp(extraEnv = {}) {
  const errors = [];
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.QODER_E2E_MOCK_URL;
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
  const attachWatchers = (page) => {
    page.on('pageerror', (err) => errors.push(`pageerror(${page.url()}): ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error(${page.url()}): ${msg.text()}`);
    });
  };
  for (const w of electronApp.windows()) attachWatchers(w);
  electronApp.on('window', attachWatchers);
  const mainPage = await poll(
    async () => electronApp.windows().find((w) => w.url() && !w.url().startsWith('devtools://') && !w.url().includes('surface=')),
    { timeoutMs: 30000, label: 'main Electron window' },
  );
  await mainPage.waitForLoadState('domcontentloaded');
  mainPage.setDefaultTimeout(15000);
  await mainPage.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 30000 });
  await poll(async () => (await mainPage.evaluate(() => window.qoder.engine.getStatus())).running === true, {
    timeoutMs: 30000,
    label: 'Goose ACP running',
  });
  return { electronApp, page: mainPage, errors };
}

async function closeAndVerifyCleanExit(electronApp, baselinePids, label) {
  await electronApp.close().catch(() => undefined);
  await poll(() => getNewGoosePids(baselinePids).length === 0, {
    timeoutMs: 12000,
    intervalMs: 200,
    label: `0 lingering goose.exe after ${label}`,
  });
}

async function setWindowSize(electronApp, width, height) {
  let lastDiag = null;
  for (let attempt = 0; attempt < 15; attempt += 1) {
    const res = await electronApp.evaluate(
      async ({ BrowserWindow, screen }, { w, h, useContentSize }) => {
        const area = screen.getPrimaryDisplay().workArea;
        const wins = BrowserWindow.getAllWindows().map((x) => ({
          destroyed: x.isDestroyed(),
          visible: !x.isDestroyed() && x.isVisible(),
          title: !x.isDestroyed() ? x.getTitle() : '',
          url: !x.isDestroyed() ? x.webContents.getURL() : '',
          bounds: !x.isDestroyed() ? x.getBounds() : null,
        }));
        const win =
          BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.isVisible() && x.getTitle() === 'Skein' && !x.webContents.getURL().includes('surface=')) ??
          BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.isVisible() && !x.webContents.getURL().includes('surface='));
        if (!win) return { ok: false, reason: 'no-win', wins };
        if (win.isFullScreen()) win.setFullScreen(false);
        if (win.isMaximized()) win.unmaximize();
        win.setMinimumSize(560, 560);
        const targetW = Math.min(area.width, w);
        const targetH = Math.min(area.height, h);
        if (useContentSize) win.setContentSize(targetW, targetH);
        else win.setBounds({ x: area.x, y: area.y, width: targetW, height: targetH });
        const b = win.getBounds();
        const iw = await win.webContents.executeJavaScript('window.innerWidth').catch(() => b.width);
        const ok = Math.abs(b.width - targetW) <= 16 && Math.abs(iw - targetW) <= 16;
        return { ok, targetW, targetH, b, iw, wins };
      },
      { w: width, h: height, useContentSize: attempt >= 5 },
    );
    lastDiag = res;
    if (res.ok) {
      await sleep(180);
      return;
    }
    await sleep(150);
  }
  throw new Error(`setWindowSize(${width}, ${height}) failed: ${JSON.stringify(lastDiag)}`);
}

async function dismissToasts(page) {
  const closes = page.locator('[data-testid="toast-close"]');
  const n = await closes.count().catch(() => 0);
  for (let i = 0; i < n; i += 1) await closes.first().click({ timeout: 1000 }).catch(() => undefined);
}

async function shot(page, name) {
  await dismissToasts(page);
  await sleep(300);
  const file = await page.evaluate((n) => window.qoder.app.capturePage(n), name);
  assert.ok(fs.existsSync(file), `${name} screenshot should exist`);
  log('shot', name);
  return file;
}

async function setSettings(page, patch) {
  await page.evaluate((p) => window.qoder.settings.update(p), patch);
}

async function sendPrompt(page, text) {
  const ta = page.locator('[data-testid="composer-drop-zone"] textarea');
  await ta.waitFor({ state: 'visible', timeout: 10000 });
  await ta.fill(text);
  await page.locator('[data-testid="composer-drop-zone"] button:is([aria-label="Send"], [aria-label="Send message"])').click();
}

async function waitTurnIdle(page, timeoutMs = 45000) {
  await poll(
    async () => {
      const stopCount = await page.locator('[data-testid="composer-drop-zone"] button[aria-label="Stop"]').count();
      const approvalCount = await page.locator('[data-testid="approval-allow-once"]').count();
      const askUserCount = await page.locator('[data-testid="ask-user-modal"]').count();
      return stopCount === 0 && approvalCount === 0 && askUserCount === 0;
    },
    { timeoutMs, intervalMs: 150, label: 'turn idle' },
  );
}

async function openSettingsPage(page, pageId) {
  await page.keyboard.press('Escape').catch(() => undefined);
  const nav = page.locator(`[data-testid="settings-nav-${pageId}"]`);
  if (!(await nav.isVisible().catch(() => false))) {
    await page.locator('button[aria-label="Profile & Settings"]').click();
    await page.locator('.menu-popup button', { hasText: 'Settings' }).click();
  }
  await page.locator(`[data-testid="settings-nav-${pageId}"]`).click();
}

async function goNewTask(page) {
  const newTask = page.locator('aside button', { hasText: 'New Task' }).filter({ has: page.locator('.sidebar-nav-label') }).first();
  if (!(await newTask.isVisible().catch(() => false))) {
    const back = page.locator('aside button', { hasText: 'Back to app' }).first();
    if (await back.isVisible().catch(() => false)) await back.click();
  }
  await page.locator('aside button', { hasText: 'New Task' }).filter({ has: page.locator('.sidebar-nav-label') }).first().click();
  await page.locator('[data-testid="new-task-drop-zone"]').waitFor({ state: 'visible', timeout: 8000 });
}

// ---------------------------------------------------------------------------
// Block A: Worktrees
// ---------------------------------------------------------------------------
function createWorktreeFixtures() {
  const dir = path.join(TMP_ROOT, 'worktrees');
  fs.mkdirSync(dir, { recursive: true });
  const remote = path.join(dir, 'remote.git');
  fs.mkdirSync(remote);
  git(remote, ['init', '--quiet', '--bare', '-b', 'main']);
  const repo = path.join(dir, 'repo');
  fs.mkdirSync(repo);
  git(repo, ['init', '--quiet', '-b', 'main']);
  git(repo, ['config', 'user.name', 'S22 E2E']);
  git(repo, ['config', 'user.email', 's22@skein.local']);
  git(repo, ['config', 'commit.gpgsign', 'false']);
  fs.writeFileSync(path.join(repo, 'README.md'), '# S22 worktree source\n');
  git(repo, ['add', '-A']);
  git(repo, ['commit', '--quiet', '-m', 'init']);
  git(repo, ['remote', 'add', 'origin', remote]);
  git(repo, ['push', '--quiet', '-u', 'origin', 'main']);
  const other = path.join(dir, 'other-clone');
  execFileSync('git', ['clone', '--quiet', remote, other], { encoding: 'utf8', env: GIT_ENV, windowsHide: true });
  git(other, ['config', 'user.name', 'Other']);
  git(other, ['config', 'user.email', 'other@skein.local']);
  fs.writeFileSync(path.join(other, 'remote-only.txt'), 'from remote main\n');
  git(other, ['add', '-A']);
  git(other, ['commit', '--quiet', '-m', 'remote change']);
  git(other, ['push', '--quiet', 'origin', 'main']);
  const remoteTip = git(other, ['rev-parse', 'HEAD']);
  const nonGit = path.join(dir, 'plain-folder');
  fs.mkdirSync(nonGit);
  fs.writeFileSync(path.join(nonGit, 'note.txt'), 'not a repo\n');
  const emptyGit = path.join(dir, 'empty-repo');
  fs.mkdirSync(emptyGit);
  git(emptyGit, ['init', '--quiet', '-b', 'main']);
  return { dir, remote, repo, nonGit, emptyGit, remoteTip, sourceHead: git(repo, ['rev-parse', 'HEAD']) };
}

async function scenarioWorktrees(mock) {
  log('Scenario A: Worktrees — create from task, source untouched, dirty backup + restore, limit cleanup, non-git disabled');
  const fx = createWorktreeFixtures();
  const { electronApp, page, errors } = await launchApp({ QODER_E2E_MOCK_URL: mock.baseUrl });
  try {
    await setWindowSize(electronApp, 1440, 860);
    await setSettings(page, { appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } });
    await sleep(200);

    const appInfo = await page.evaluate(() => window.qoder.app.getInfo());
    // With GOOSE_PATH_ROOT the bridge's dataDir is <gooseRoot>/data (getInfo reports gooseRoot).
    const dataDir = path.join(appInfo.dataDir, 'data');
    const manifestPath = path.join(dataDir, 'worktrees.json');

    // Workspace = local git repo with remote.
    const ws = await page.evaluate((r) => window.__skeinTest.addWorkspace({ name: 's22-repo', path: r, icon: 'FolderKanban', color: '#73CD94', indexed: true }), fx.repo);
    assert.ok(ws && ws.id, 'workspace added');
    await goNewTask(page);

    // Worktree mode is enabled only for eligible repos.
    const wtBtn = page.locator('[data-testid="composer-task-mode-worktree"]');
    await wtBtn.waitFor({ state: 'visible', timeout: 8000 });
    await poll(async () => !(await wtBtn.isDisabled()), { label: 'worktree mode enabled for git repo' });
    assert.equal(await page.locator('[data-testid="composer-worktree-note"]').count(), 0, 'no worktree note in Local mode');
    await wtBtn.click();
    await poll(async () => (await wtBtn.getAttribute('aria-pressed')) === 'true', { label: 'worktree mode selected' });
    assert.equal(
      (await page.locator('[data-testid="composer-worktree-note"]').innerText()).replace(/\s+/g, ' ').trim().split('Optional')[0].trim(),
      'Files and terminals currently use the source workspace. The new worktree is created after you send.',
    );
    assert.equal((await page.evaluate(() => window.qoder.worktrees.snapshot())).worktrees.length, 0, 'worktree is not created before send');

    // Failure while creating keeps the draft (simulate: repo stops being a git repository between select and send).
    await page.locator('[data-testid="composer-worktree-name"]').fill('broken');
    await page.locator('[data-testid="composer-drop-zone"] textarea').fill('S22_WT_FAILED_DRAFT');
    fs.renameSync(path.join(fx.repo, '.git'), path.join(fx.repo, '.git-off'));
    await page.locator('[data-testid="composer-drop-zone"] button:is([aria-label="Send"], [aria-label="Send message"])').click();
    await poll(async () => (await page.locator('[data-testid="toast-item"][data-tone="error"]').count()) > 0, { timeoutMs: 15000, label: 'worktree error toast' });
    const errorToast = await page.locator('[data-testid="toast-item"][data-tone="error"]').last().innerText();
    assert.match(errorToast, /git|Worktree/i);
    assert.equal(await page.locator('[data-testid="composer-drop-zone"] textarea').inputValue(), 'S22_WT_FAILED_DRAFT', 'draft is kept after failed creation');
    assert.equal((await page.evaluate(() => window.__skeinTest.getTasks())).length, 0, 'no task was created on failure');
    assert.equal((await page.evaluate(() => window.qoder.worktrees.snapshot())).worktrees.length, 0, 'no worktree was left behind');
    fs.renameSync(path.join(fx.repo, '.git-off'), path.join(fx.repo, '.git'));

    // Real creation on send.
    await page.locator('[data-testid="composer-worktree-name"]').fill('demo');
    await page.locator('[data-testid="composer-drop-zone"] textarea').fill('S22_WORKTREE_TASK_ONE');
    await page.locator('[data-testid="composer-drop-zone"] button:is([aria-label="Send"], [aria-label="Send message"])').click();
    await page.locator('[data-testid="task-worktree-chip"]').waitFor({ state: 'visible', timeout: 20000 });
    await poll(async () => (await page.locator('main').innerText()).includes('S22_WORKTREE_REPLY_ONE'), { timeoutMs: 60000, label: 'mock reply for worktree task' });
    await waitTurnIdle(page);
    const taskA = await page.evaluate(() => window.__skeinTest.getActiveTaskId());
    let snap = await page.evaluate(() => window.qoder.worktrees.snapshot());
    assert.equal(snap.worktrees.length, 1, 'one managed worktree');
    const recA = snap.worktrees[0];
    assert.match(recA.id, /^[a-z0-9]{6}$/);
    assert.equal(recA.branch, 'skein/demo');
    assert.equal(recA.name, 'demo');
    assert.equal(recA.path, path.join(dataDir, 'worktrees', `repo-${recA.id}`));
    assert.equal(recA.taskId, taskA);
    assert.equal(recA.status, 'active');
    assert.ok(fs.existsSync(manifestPath), 'manifest worktrees.json exists');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    assert.equal(manifest.worktrees[0].repoPath, fx.repo);
    assert.ok(fs.existsSync(recA.path), 'worktree folder exists');
    // Fetch upstream before create: new branch starts from the fresh remote tip, not the stale local HEAD.
    assert.equal(fs.readFileSync(path.join(recA.path, 'remote-only.txt'), 'utf8'), 'from remote main\n');
    assert.equal(git(recA.path, ['rev-parse', 'HEAD']), fx.remoteTip);
    // Source workspace is untouched.
    assert.equal(git(fx.repo, ['status', '--porcelain']), '');
    assert.equal(git(fx.repo, ['rev-parse', 'HEAD']), fx.sourceHead);
    assert.equal(fs.existsSync(path.join(fx.repo, 'remote-only.txt')), false);

    // The task's cwd, files, terminal and session all use the worktree folder.
    const loaded = await page.evaluate((id) => window.qoder.sessions.load(id), taskA);
    assert.equal(path.resolve(loaded.cwd), path.resolve(recA.path));
    assert.equal(loaded.worktreeBranch, 'skein/demo');
    const files = await page.evaluate((cwd) => window.qoder.files.list(cwd, ''), recA.path);
    assert.ok(files.entries.some((e) => e.name === 'remote-only.txt'));
    const term = await page.evaluate((cwd) => window.qoder.terminal.create({ cwd, cols: 80, rows: 24 }), recA.path);
    assert.equal(path.resolve(term.cwd).toLowerCase(), path.resolve(recA.path).toLowerCase());
    await page.evaluate((id) => window.qoder.terminal.kill(id), term.id);
    const cps = await page.evaluate((id) => window.qoder.checkpoints.list(id), taskA);
    assert.ok(cps.length >= 1, 'automatic checkpoint exists for the worktree task');
    assert.ok(cps.some((cp) => cp.files.includes('remote-only.txt')), `checkpoint reads worktree files: ${cps.map((c) => c.files.join('|')).join(' ; ')}`);
    // No Local/Worktree selector for an existing task: its mode cannot change.
    assert.equal(await page.locator('[data-testid="composer-task-mode"]').count(), 0, 'existing task keeps its mode');
    // Header + sidebar show the worktree badge and path.
    const headerTitle = await page.locator('[data-testid="task-worktree-chip"]').getAttribute('title');
    assert.ok(headerTitle.includes('skein/demo') && headerTitle.includes(recA.path), `header chip title: ${headerTitle}`);
    const headerChipText = await page.locator('[data-testid="task-worktree-chip"]').innerText();
    assert.match(headerChipText, /Worktree/i);
    assert.ok(headerChipText.includes(path.basename(recA.path)), `header chip shows worktree folder: ${headerChipText}`);
    assert.ok(await page.locator('[data-testid="sidebar-task-worktree"]').count() >= 1, 'sidebar worktree icon');
    const sidebarPath = await page.locator('[data-testid="sidebar-task-worktree-path"]').first().innerText();
    assert.ok(sidebarPath.includes('skein/demo') && sidebarPath.includes(recA.path), `sidebar path: ${sidebarPath}`);
    await shot(page, 'S22-01-worktree-task.png');

    // Second task, no name: random 6-character ID becomes name and branch.
    await goNewTask(page);
    await poll(async () => !(await wtBtn.isDisabled()), { label: 'worktree mode enabled again' });
    await wtBtn.click();
    await page.locator('[data-testid="composer-drop-zone"] textarea').fill('S22_WORKTREE_TASK_TWO');
    await page.locator('[data-testid="composer-drop-zone"] button:is([aria-label="Send"], [aria-label="Send message"])').click();
    await poll(async () => (await page.locator('main').innerText()).includes('S22_WORKTREE_REPLY_TWO'), { timeoutMs: 60000, label: 'second worktree task reply' });
    await waitTurnIdle(page);
    const taskB = await page.evaluate(() => window.__skeinTest.getActiveTaskId());
    snap = await page.evaluate(() => window.qoder.worktrees.snapshot());
    const recB = snap.worktrees.find((r) => r.taskId === taskB);
    assert.ok(recB, 'second worktree record');
    assert.match(recB.id, /^[a-z0-9]{6}$/);
    assert.equal(recB.name, recB.id, 'empty name → random 6-char id');
    assert.equal(recB.branch, `skein/${recB.id}`);
    assert.notEqual(recB.id, recA.id);

    // Name conflict → suffix (-2) via the manager.
    const conflict = await page.evaluate((r) => window.qoder.worktrees.create({ repoPath: r, name: 'demo' }), fx.repo);
    assert.equal(conflict.record.branch, 'skein/demo-2', 'conflicting name gets a suffix');
    const cleanRemove = await page.evaluate((id) => window.qoder.worktrees.remove({ id, backup: false }), conflict.record.id);
    assert.equal(cleanRemove.backedUp, false);
    assert.equal(fs.existsSync(conflict.record.path), false);
    assert.equal((await page.evaluate(() => window.qoder.worktrees.snapshot())).worktrees.some((r) => r.id === conflict.record.id), false, 'clean delete leaves no backup record');

    // Unmanaged paths are never deleted from the UI/IPC boundary.
    const refused = await page.evaluate((p) => window.qoder.worktrees.remove({ path: p }).then(() => 'deleted', (e) => String(e.message || e)), fx.nonGit);
    assert.match(refused, /WORKTREE_NOT_MANAGED/);
    assert.ok(fs.existsSync(path.join(fx.nonGit, 'note.txt')));

    // Dirty delete with backup → Restore from Settings → Worktrees.
    fs.writeFileSync(path.join(recB.path, 'wip-notes.txt'), 'uncommitted worktree notes\n');
    fs.writeFileSync(path.join(recB.path, 'README.md'), '# dirty worktree\n');
    await openSettingsPage(page, 'worktrees');
    await page.locator('[data-testid="settings-page-worktrees"]').waitFor({ state: 'visible', timeout: 8000 });
    await poll(async () => (await page.locator(`[data-testid="worktree-row-${recA.id}"]`).count()) === 1, { label: 'managed worktree list' });
    assert.equal((await page.locator(`[data-testid="worktree-row-${recB.id}"]`).getAttribute('data-status')), 'active');
    const revealOk = await page.evaluate((id) => window.qoder.worktrees.reveal(id), recA.id);
    assert.equal(revealOk, true, 'reveal resolves a managed folder');
    assert.equal(await page.evaluate(() => window.qoder.worktrees.reveal('../../outside')), false, 'reveal refuses unmanaged ids');

    await page.locator(`[data-testid="worktrees-delete-${recB.id}"]`).click();
    await page.locator('[data-testid="worktree-delete-dialog"]').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('[data-testid="confirm-ok"]').click({ timeout: 60000 });
    await page.locator('[data-testid="worktree-dirty-dialog"]').waitFor({ state: 'visible', timeout: 8000 });
    const dirtyText = await page.locator('[data-testid="worktree-dirty-dialog"]').innerText();
    assert.match(dirtyText, /Back up and delete/i);
    assert.match(dirtyText, /refs\/skein\/backup\//);
    await page.locator('[data-testid="confirm-ok"]').click({ timeout: 60000 });
    await poll(async () => (await page.locator(`[data-testid="worktree-row-${recB.id}"]`).getAttribute('data-status')) === 'removed', { timeoutMs: 30000, label: 'backup row shown' });
    snap = await page.evaluate(() => window.qoder.worktrees.snapshot());
    const removedB = snap.worktrees.find((r) => r.id === recB.id);
    assert.equal(removedB.status, 'removed');
    assert.equal(removedB.backupRef, `refs/skein/backup/${recB.id}`);
    assert.ok(removedB.patchPath && fs.existsSync(removedB.patchPath), 'patch file written under dataDir');
    assert.match(fs.readFileSync(removedB.patchPath, 'utf8'), /uncommitted worktree notes/);
    assert.equal(git(fx.repo, ['rev-parse', '--verify', removedB.backupRef]).length, 40, 'backup ref exists in the repository');
    // The worktree content and branch are gone; a process may still hold the now-empty folder as cwd on Windows.
    assert.equal(fs.existsSync(path.join(recB.path, 'README.md')), false, 'worktree files removed');
    assert.equal(fs.existsSync(path.join(recB.path, 'wip-notes.txt')), false, 'worktree files removed');
    assert.equal(git(fx.repo, ['branch', '--list', `skein/${recB.id}`]), '', 'worktree branch removed');
    assert.equal(git(fx.repo, ['worktree', 'list', '--porcelain']).includes(recB.path.replace(/\\/g, '/')), false, 'worktree unregistered from git');
    // Linked task archived.
    await poll(async () => (await page.evaluate(() => window.__skeinTest.getTasks())).find((x) => x.id === taskB)?.archived === true, { label: 'linked task archived in renderer' });
    const listAfter = await page.evaluate(() => window.qoder.sessions.list());
    assert.equal(listAfter.find((s) => s.sessionId === taskB)?.archived, true, 'linked task archived in goose/meta');
    assert.equal(await page.locator(`[data-testid="sidebar-task-${taskB}"]`).count(), 0, 'archived task left the sidebar');

    // S22-02: Settings → Worktrees with an active worktree and a backup.
    await shot(page, 'S22-02-settings-worktrees.png');

    // Restore brings the uncommitted files back.
    await page.locator(`[data-testid="worktrees-restore-${recB.id}"]`).click();
    await poll(async () => (await page.locator(`[data-testid="worktree-row-${recB.id}"]`).getAttribute('data-status')) === 'active', { timeoutMs: 15000, label: 'worktree restored' });
    assert.ok(fs.existsSync(recB.path), 'restored folder exists');
    assert.equal(fs.readFileSync(path.join(recB.path, 'wip-notes.txt'), 'utf8'), 'uncommitted worktree notes\n');
    assert.equal(fs.readFileSync(path.join(recB.path, 'README.md'), 'utf8'), '# dirty worktree\n');
    assert.equal(git(recB.path, ['rev-parse', '--abbrev-ref', 'HEAD']), `skein/${recB.id}`);
    // Light + RU + 1180px variant of the settings page.
    await setSettings(page, { appearance: { theme: 'parchment', themeMode: 'light', language: 'ru' } });
    await setWindowSize(electronApp, 1180, 800);
    await sleep(300);
    assert.ok((await page.locator('[data-testid="settings-page-worktrees"]').innerText()).includes('Управляемые worktree'));
    await shot(page, 'S22-02b-settings-worktrees-light-ru.png');
    await setSettings(page, { appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } });
    await setWindowSize(electronApp, 1440, 860);

    // Limit cleanup: over-limit repositories drop the oldest worktrees with backups, never ones with active tasks.
    await page.evaluate(() => window.qoder.settings.update({ worktrees: { limit: 2 } }));
    const la = await page.evaluate((r) => window.qoder.worktrees.create({ repoPath: r, name: 'limit-a' }), fx.repo);
    const lb = await page.evaluate((r) => window.qoder.worktrees.create({ repoPath: r, name: 'limit-b' }), fx.repo);
    const lc = await page.evaluate((r) => window.qoder.worktrees.create({ repoPath: r, name: 'limit-c' }), fx.repo);
    snap = await page.evaluate(() => window.qoder.worktrees.snapshot());
    const activeNow = snap.worktrees.filter((r) => r.status === 'active');
    assert.ok(activeNow.length <= 2, `active worktrees stay within limit 2 (got ${activeNow.length})`);
    assert.ok(activeNow.some((r) => r.id === recA.id), 'worktree with an active task is never auto-removed');
    assert.ok(activeNow.some((r) => r.id === lc.record.id), 'newest worktree stays');
    assert.equal(activeNow.some((r) => r.id === la.record.id), false, 'oldest idle worktree was cleaned up');
    const removedAuto = snap.worktrees.filter((r) => r.status === 'removed');
    assert.ok(removedAuto.length >= 2, 'auto-cleaned worktrees keep backup records');
    assert.ok(removedAuto.every((r) => r.backupRef && r.patchPath && fs.existsSync(r.patchPath)), 'auto-cleanup always keeps a backup');
    const restoredAuto = await page.evaluate((id) => window.qoder.worktrees.restore(id), la.record.id);
    assert.equal(restoredAuto.status, 'active');
    assert.ok(fs.existsSync(la.record.path), 'auto-cleaned worktree restored from backup');
    void lb;

    // Non-git and no-commit workspaces: Worktree is disabled with an honest reason.
    const plainWs = await page.evaluate((p) => window.__skeinTest.addWorkspace({ name: 'plain', path: p, icon: 'FolderKanban', color: '#999999', indexed: false }), fx.nonGit);
    await goNewTask(page);
    await poll(async () => (await page.locator('[data-testid="composer-task-mode-worktree"]').isDisabled()), { label: 'worktree disabled for non-git' });
    const plainReason = await page.locator('[data-testid="composer-worktree-reason"]').innerText();
    assert.match(plainReason, /git/i);
    const plainCheck = await page.evaluate((p) => window.qoder.worktrees.check(p), fx.nonGit);
    assert.equal(plainCheck.eligible, false);
    assert.equal(plainCheck.reason, 'notGit');
    const emptyCheck = await page.evaluate((p) => window.qoder.worktrees.check(p), fx.emptyGit);
    assert.equal(emptyCheck.reason, 'noCommits');
    await page.evaluate((p) => window.__skeinTest.addWorkspace({ name: 'empty', path: p, icon: 'FolderKanban', color: '#999999', indexed: false }), fx.emptyGit);
    await poll(async () => /commit/i.test(await page.locator('[data-testid="composer-worktree-reason"]').innerText().catch(() => '')), { label: 'no-commit reason shown' });
    assert.ok(await page.locator('[data-testid="composer-task-mode-worktree"]').isDisabled(), 'worktree disabled for empty repo');
    void plainWs;

    // The task created in a worktree survived and shows its badge again when opened.
    await page.evaluate((id) => window.__skeinTest.setActiveTaskId(id), taskA);
    await page.locator('[data-testid="task-worktree-chip"]').waitFor({ state: 'visible', timeout: 8000 });
    assert.equal(await page.locator('[data-testid="composer-task-mode"]').count(), 0);

    assert.deepEqual(errors, [], `no console/page errors: ${errors.join('; ')}`);
    log('worktrees scenario PASS');
  } finally {
    await electronApp.close().catch(() => undefined);
  }
}

// ---------------------------------------------------------------------------
// Block B: AppShot
// ---------------------------------------------------------------------------
function spawnTargetWindow(title) {
  const script = `
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
if (-not ('SkeinFg' -as [type])) {
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class SkeinFg {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
}
"@
}
$f = New-Object System.Windows.Forms.Form
$f.Text = '${title.replace(/'/g, "''")}'
$f.StartPosition = 'Manual'
$f.Location = New-Object System.Drawing.Point(90, 90)
$f.Size = New-Object System.Drawing.Size(520, 360)
$f.BackColor = [System.Drawing.Color]::FromArgb(30, 82, 140)
$f.TopMost = $true
$l = New-Object System.Windows.Forms.Label
$l.Text = 'Skein AppShot target window'
$l.ForeColor = [System.Drawing.Color]::White
$l.Font = New-Object System.Drawing.Font('Segoe UI', 16)
$l.Dock = 'Fill'
$l.TextAlign = 'MiddleCenter'
$f.Controls.Add($l)
$f.Add_Shown({
  [SkeinFg]::ShowWindow($f.Handle, 9) | Out-Null
  $fg = [SkeinFg]::GetForegroundWindow()
  $fgPid = 0
  $fgThread = [SkeinFg]::GetWindowThreadProcessId($fg, [ref]$fgPid)
  [SkeinFg]::AttachThreadInput([SkeinFg]::GetCurrentThreadId(), $fgThread, $true) | Out-Null
  [SkeinFg]::SetForegroundWindow($f.Handle) | Out-Null
  [SkeinFg]::AttachThreadInput([SkeinFg]::GetCurrentThreadId(), $fgThread, $false) | Out-Null
})
[System.Windows.Forms.Application]::Run($f)
`;
  return spawn('powershell.exe', ['-NoProfile', '-STA', '-WindowStyle', 'Hidden', '-Command', script], {
    windowsHide: true,
    stdio: 'ignore',
  });
}

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    else child.kill('SIGKILL');
  } catch {
    try {
      child.kill();
    } catch {
      // already gone
    }
  }
}

function readPngSize(file) {
  const buf = fs.readFileSync(file);
  assert.ok(buf.length > 24, 'png is not empty');
  assert.equal(buf[0], 0x89);
  assert.equal(buf.toString('ascii', 1, 4), 'PNG');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length };
}

async function bridgePost(url, token, body) {
  const res = await fetch(`${url}/appshot-trigger`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Skein-Token': token ?? '' },
    body: JSON.stringify(body ?? { modifier: 'shiftShift' }),
  });
  return { status: res.status, text: await res.text() };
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

async function scenarioAppshot(mock) {
  log('Scenario B: AppShot — loopback trigger, capture chip, "+" menu, settings, restart persistence, Test, Off');
  if (desktopIsLocked()) {
    log('Scenario B SKIPPED: the Windows desktop is locked; AppShot screen capture needs an unlocked desktop (S22-03/S22-03b were captured on an unlocked run).');
    return;
  }
  const targetTitle = 'Skein AppShot Target';
  let targetWin = null;
  const baseline = getGoosePids();
  try {
  // --- Launch 1: trigger via loopback bridge + "+ Add AppShot" + shortcut setting
  {
    const { electronApp, page, errors } = await launchApp({ QODER_E2E_MOCK_URL: mock.baseUrl });
    try {
      await setWindowSize(electronApp, 1440, 860);
      await setSettings(page, { appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } });
      await goNewTask(page);
      const appInfo = await page.evaluate(() => window.qoder.app.getInfo());
      const dataDir = path.join(appInfo.dataDir, 'data');

      const status = await page.evaluate(() => window.qoder.computerUse.getStatus());
      assert.equal(status.appshotEnabled, true, 'AppShot is on by default');
      assert.equal(status.appshotShortcut, 'shiftShift', 'default shortcut is Shift+Shift');
      assert.equal(status.appshotHelperAvailable, true, 'PowerShell helper runtime is available on this machine');
      assert.equal(status.appshotHookRunning, false, 'E2E does not start a real keyboard hook');
      assert.ok(status.appshotBridge && status.appshotBridge.url.startsWith('http://127.0.0.1:'), 'loopback endpoint is exposed to E2E');
      assert.match(status.appshotReason, /Test mode/i);

      targetWin = spawnTargetWindow(targetTitle);
      await sleep(2200);

      // Wrong token / wrong path: refused, nothing attached.
      assert.equal((await bridgePost(status.appshotBridge.url, 'wrong-token')).status, 403);
      const getRes = await fetch(`${status.appshotBridge.url}/appshot-trigger`, { headers: { 'X-Skein-Token': status.appshotBridge.token } });
      assert.equal(getRes.status, 405);

      // Trigger through the loopback bridge (same request the keyboard helper makes).
      const trig = await bridgePost(status.appshotBridge.url, status.appshotBridge.token, { modifier: 'shiftShift' });
      assert.equal(trig.status, 200);
      const chip = page.locator('[data-testid="composer-attachment-chip"][data-appshot="true"]').first();
      await chip.waitFor({ state: 'visible', timeout: 25000 });
      const name = await chip.locator('[data-testid="composer-attachment-name"]').innerText();
      assert.equal(name, `AppShot · ${targetTitle}`, 'composer chip shows AppShot · window title');
      assert.equal(await chip.locator('[data-testid="composer-attachment-by-path"]').count(), 0, 'AppShot is an inline image attachment, not a by-path file');
      const pngPath = await chip.getAttribute('title');
      assert.ok(pngPath && pngPath.startsWith(path.join(dataDir, 'appshots')), `AppShot PNG lives in dataDir: ${pngPath}`);
      assert.ok(fs.existsSync(pngPath), 'AppShot PNG exists');
      const png = readPngSize(pngPath);
      // Form is 520x360 DIP at 125% (650x450 physical) inside a 1920x1080 screen: the crop is the window, not the screen.
      assert.ok(png.width >= 520 && png.width <= 760, `crop width matches the window (${png.width})`);
      assert.ok(png.height >= 360 && png.height <= 560, `crop height matches the window (${png.height})`);
      assert.ok(png.width < 1800 && png.height < 1000, 'crop is not the full screen');
      assert.ok(await chip.locator('img.qv-att-thumb-img').count() === 1, 'image thumbnail is rendered');
      const thumbSrc = await chip.locator('img.qv-att-thumb-img').getAttribute('src');
      assert.match(thumbSrc, /^data:image\/png;base64,/);
      await shot(page, 'S22-03-appshot-chip.png');

      // "+" menu → Add AppShot does the same capture by click.
      await page.locator('[data-testid="composer-plus-btn"]').click();
      await page.locator('[data-testid="composer-plus-appshot"]').waitFor({ state: 'visible', timeout: 4000 });
      assert.equal((await page.locator('[data-testid="composer-plus-appshot"]').innerText()).trim(), 'Add AppShot');
      await page.locator('[data-testid="composer-plus-appshot"]').click();
      await poll(async () => (await page.locator('[data-testid="composer-attachment-chip"][data-appshot="true"]').count()) === 2, { timeoutMs: 25000, label: 'second AppShot from + menu' });
      const names = await page.locator('[data-testid="composer-attachment-chip"][data-appshot="true"] [data-testid="composer-attachment-name"]').allInnerTexts();
      assert.ok(names.every((n) => n.startsWith('AppShot · ')));

      // Settings → Computer use → AppShot: selector, honest status, Test button.
      await openSettingsPage(page, 'computerUse');
      await page.locator('[data-testid="appshot-settings-section"]').waitFor({ state: 'visible', timeout: 8000 });
      assert.equal(await page.locator('[data-testid="appshot-shortcut-select"]').inputValue(), 'shiftShift');
      await poll(async () => (await page.locator('[data-testid="appshot-status"]').getAttribute('data-available')) === 'true', { label: 'AppShot status available' });
      assert.equal(await page.locator('[data-testid="appshot-status"]').getAttribute('data-enabled'), 'true');
      assert.equal(await page.locator('[data-testid="appshot-status"]').getAttribute('data-shortcut'), 'shiftShift');
      assert.match(await page.locator('[data-testid="appshot-status"]').innerText(), /Ready/i);
      assert.equal(await page.locator('[data-testid="appshot-test-btn"]').isDisabled(), false, 'Test is enabled when the runtime is available');
      await shot(page, 'S22-03b-settings-appshot.png');

      // Change the shortcut to Ctrl+Ctrl; it must survive a restart.
      await page.locator('[data-testid="appshot-shortcut-select"]').selectOption('ctrlCtrl');
      await poll(async () => (await page.evaluate(() => window.qoder.settings.get())).computerUse.appshot.shortcut === 'ctrlCtrl', { label: 'ctrlCtrl saved' });
      await poll(async () => (await page.locator('[data-testid="appshot-status"]').getAttribute('data-shortcut')) === 'ctrlCtrl', { label: 'listener switched to ctrlCtrl' });
      // Persisted settings file on disk (no secrets in it).
      const uiSettings = JSON.parse(fs.readFileSync(path.join(dataDir, '..', 'qoder-ui', 'ui-settings.json'), 'utf8'));
      assert.equal(uiSettings.computerUse.appshot.shortcut, 'ctrlCtrl');
      assert.deepEqual(errors, [], `no console/page errors (launch 1): ${errors.join('; ')}`);
    } finally {
      await closeAndVerifyCleanExit(electronApp, baseline, 'appshot launch 1');
    }
  }
  assert.equal(getNewGoosePids(baseline).length, 0, 'no goose processes left after launch 1');

  // --- Launch 2: setting survived restart; Test puts a shot into a new task; Off disables the listener
  {
    const { electronApp, page, errors } = await launchApp({ QODER_E2E_MOCK_URL: mock.baseUrl });
    try {
      await setWindowSize(electronApp, 1440, 860);
      await openSettingsPage(page, 'computerUse');
      await page.locator('[data-testid="appshot-settings-section"]').waitFor({ state: 'visible', timeout: 8000 });
      await poll(async () => (await page.locator('[data-testid="appshot-shortcut-select"]').inputValue()) === 'ctrlCtrl', { label: 'ctrlCtrl survived restart' });
      await poll(async () => (await page.locator('[data-testid="appshot-status"]').getAttribute('data-shortcut')) === 'ctrlCtrl', { label: 'listener restored ctrlCtrl' });

      // Test: captures the foreground window and puts it into a new task composer.
      await page.locator('[data-testid="appshot-test-btn"]').click();
      await page.locator('[data-testid="new-task-drop-zone"]').waitFor({ state: 'visible', timeout: 15000 });
      const chip = page.locator('[data-testid="composer-attachment-chip"][data-appshot="true"]').first();
      await chip.waitFor({ state: 'visible', timeout: 25000 });
      assert.equal(await chip.locator('[data-testid="composer-attachment-name"]').innerText(), `AppShot · ${targetTitle}`);
      assert.equal(await page.evaluate(() => window.__skeinTest.getActiveTaskId()), null, 'Test opens a fresh new task');

      // Off: listener stops, endpoint is gone.
      await openSettingsPage(page, 'computerUse');
      await page.locator('[data-testid="appshot-shortcut-select"]').selectOption('off');
      await poll(async () => (await page.evaluate(() => window.qoder.settings.get())).computerUse.appshot.shortcut === 'off', { label: 'off saved' });
      await poll(async () => {
        const s = await page.evaluate(() => window.qoder.computerUse.getStatus());
        return s.appshotShortcut === 'off' && s.appshotEnabled === false && !s.appshotBridge;
      }, { label: 'listener off' });
      assert.equal(await page.locator('[data-testid="appshot-status"]').getAttribute('data-enabled'), 'false');
      assert.match(await page.locator('[data-testid="appshot-status"]').innerText(), /Off|Выкл/i);
      assert.deepEqual(errors, [], `no console/page errors (launch 2): ${errors.join('; ')}`);
    } finally {
      await closeAndVerifyCleanExit(electronApp, baseline, 'appshot launch 2');
    }
  }

  // --- Launch 3: Off survived restart; restore default Shift+Shift
  {
    const { electronApp, page, errors } = await launchApp({ QODER_E2E_MOCK_URL: mock.baseUrl });
    try {
      await openSettingsPage(page, 'computerUse');
      await page.locator('[data-testid="appshot-settings-section"]').waitFor({ state: 'visible', timeout: 8000 });
      await poll(async () => (await page.locator('[data-testid="appshot-shortcut-select"]').inputValue()) === 'off', { label: 'off survived restart' });
      const offStatus = await page.evaluate(() => window.qoder.computerUse.getStatus());
      assert.equal(offStatus.appshotEnabled, false);
      assert.equal(offStatus.appshotShortcut, 'off');
      await page.locator('[data-testid="appshot-shortcut-select"]').selectOption('shiftShift');
      await poll(async () => (await page.locator('[data-testid="appshot-status"]').getAttribute('data-shortcut')) === 'shiftShift', { label: 'restored shiftShift' });
      assert.deepEqual(errors, [], `no console/page errors (launch 3): ${errors.join('; ')}`);
    } finally {
      await closeAndVerifyCleanExit(electronApp, baseline, 'appshot launch 3');
    }
  }
  } finally {
    killTree(targetWin);
  }
  log('appshot scenario PASS');
}

// ---------------------------------------------------------------------------
// Block C: Side tasks
// ---------------------------------------------------------------------------
async function storeTasks(page) {
  return page.evaluate(() => window.__skeinTest.getTasks());
}

async function taskById(page, id) {
  return (await storeTasks(page)).find((t) => t.id === id) ?? null;
}

async function activeSideTabId(page) {
  return page.evaluate(() => {
    const el = document.querySelector('[data-testid="side-task-tabs"] [role="tab"][aria-selected="true"]');
    const id = el?.getAttribute('data-testid') || '';
    return id.startsWith('side-tab-') && id !== 'side-tab-main' ? id.slice('side-tab-'.length) : null;
  });
}

async function goBackToTask(page, taskId) {
  const back = page.locator('aside button', { hasText: 'Back to app' }).first();
  if (await back.isVisible().catch(() => false)) await back.click();
  const row = page.locator(`[data-testid="sidebar-task-${taskId}"]`);
  await row.waitFor({ state: 'visible', timeout: 10000 });
  await row.click();
  await page.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 10000 });
}

async function sessionText(page, id) {
  const detail = await page.evaluate((sid) => window.qoder.sessions.load(sid), id);
  return JSON.stringify(detail?.messages ?? []);
}

async function sendInComposer(page, text) {
  const ta = page.locator('[data-testid="composer-drop-zone"] textarea');
  await ta.fill(text);
  await page.locator('[data-testid="composer-drop-zone"] button:is([aria-label="Send"], [aria-label="Send message"])').click();
}

async function scenarioSideTasks(mock) {
  log('Scenario C: Side tasks — tabs, parallel streaming, inherited context, feed, Ask in Side task, close, limit 5, recoverable restart, expiry, clamped permissions');
  const baseline = getGoosePids();
  const metaPath = path.join(GOOSE_ROOT, 'qoder-ui', 'session-meta.json');
  const recapsPath = path.join(GOOSE_ROOT, 'qoder-ui', 'recaps.json');
  const state = { parentId: '', side1: '', recoverableSide: '', openSideId: '', firstLaunchErrors: [] };

  // --- Launch 1: create parent, side task tabs, parallel turn, permissions, Ask in side, limit, recoverable close
  {
    const { electronApp, page, errors } = await launchApp({ QODER_E2E_MOCK_URL: mock.baseUrl });
    try {
      await setWindowSize(electronApp, 1440, 860);
      await setSettings(page, { appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } });
      await goNewTask(page);
      await sendInComposer(page, 'S22_SIDE_PARENT');
      await poll(async () => (await page.locator('main').innerText()).includes('S22_PARENT_REPLY_ONE'), { timeoutMs: 60000, label: 'parent reply' });
      await waitTurnIdle(page);
      const parentId = await page.evaluate(() => window.__skeinTest.getActiveTaskId());
      state.parentId = parentId;
      assert.ok(parentId, 'parent task created');
      // Parent recap exists before the side task inherits it.
      await poll(async () => fs.existsSync(recapsPath) && fs.readFileSync(recapsPath, 'utf8').includes(parentId), { timeoutMs: 15000, label: 'parent recap stored' });

      // Parent permission preset: Ask every time (and file access stays workspace).
      await page.locator('[data-testid="composer-permission-btn"]').click();
      await page.locator('[data-testid="composer-permission-askEveryTime"]').click();
      await poll(async () => (await taskById(page, parentId))?.permissionMode === 'askEveryTime', { label: 'parent preset askEveryTime' });

      // Open Side task from the "+" menu.
      await page.locator('[data-testid="composer-plus-btn"]').click();
      const openSideItem = page.locator('[data-testid="composer-plus-open-side-task"]');
      await openSideItem.waitFor({ state: 'visible', timeout: 4000 });
      assert.equal(await openSideItem.isDisabled(), false, 'Open Side task is enabled in a task');
      await openSideItem.click();
      await page.locator('[data-testid="side-task-tabs"]').waitFor({ state: 'visible', timeout: 15000 });
      const side1 = await poll(async () => (await storeTasks(page)).find((t) => t.sideTask), { timeoutMs: 15000, label: 'side task created' });
      state.side1 = side1.id;
      assert.equal(await activeSideTabId(page), side1.id, 'new side task tab is selected');
      assert.equal(await page.locator('[data-testid="side-tab-main"]').innerText(), 'Main task');
      assert.equal(await page.locator(`[data-testid="side-tab-${side1.id}"]`).getAttribute('aria-selected'), 'true');
      assert.ok(await page.locator('[data-testid="task-side-chip"]').isVisible(), 'task header marks the side task view');
      // Same cwd/workspace/permission preset/file access as the parent, never wider.
      const parentTask = await taskById(page, parentId);
      assert.equal(side1.parentSessionId, parentId);
      assert.equal(side1.cwd, parentTask.cwd);
      assert.equal(side1.permissionMode, 'askEveryTime');
      assert.equal(side1.fileAccess, 'workspace');
      assert.match(side1.sideContext || '', /recap/i);
      assert.equal(await page.locator('[data-testid="composer-permission-btn"]').count(), 0, 'permission menu is locked in a side task');
      assert.equal(await page.locator('[data-testid="composer-permission-locked"]').getAttribute('data-mode'), 'askEveryTime');
      // The bridge clamps file access widening for side tasks.
      const widen = await page.evaluate((sid) => window.qoder.sessions.setFileAccess(sid, 'all', true), side1.id);
      assert.equal(widen, 'workspace', 'side task cannot widen file access');
      const sideDetail = await page.evaluate((sid) => window.qoder.sessions.load(sid), side1.id);
      assert.equal(sideDetail.cwd, parentTask.cwd);
      assert.equal(sideDetail.fileAccess, 'workspace');
      assert.equal(sideDetail.permissionMode, 'askEveryTime');

      // Slow question in the side task; while it streams, the main task answers its own question in parallel.
      await sendInComposer(page, 'S22_SIDE_SLOW_Q');
      await poll(async () => (await taskById(page, side1.id))?.status === 'running', { timeoutMs: 10000, label: 'side task streaming' });
      assert.ok(await page.locator('[data-testid="side-tab-running"]').isVisible(), 'side tab shows running indicator');
      await page.locator('[data-testid="side-tab-main"]').click();
      await poll(async () => (await activeSideTabId(page)) === null, { label: 'main tab active' });
      assert.equal(await page.locator('[data-testid="composer-permission-btn"]').count(), 1, 'main task keeps its own permission control');
      assert.equal(await taskById(page, parentId).then((t) => t.status), 'idle', 'main task is idle while the side task streams');
      await sendInComposer(page, 'S22_PARENT_QUESTION_TWO');
      await poll(async () => (await page.locator('main').innerText()).includes('S22_PARENT_REPLY_TWO'), { timeoutMs: 60000, label: 'parent second reply' });
      await waitTurnIdle(page);
      await poll(async () => {
        const t = await taskById(page, side1.id);
        return t && t.status === 'idle' && t.messages >= 2;
      }, { timeoutMs: 60000, label: 'side task finished independently' });
      const mainAfter = await taskById(page, parentId);
      assert.equal(mainAfter.status, 'idle');
      assert.equal(mainAfter.messages, 4, 'main task transcript unchanged by the side task');
      const mainText = await sessionText(page, parentId);
      assert.ok(mainText.includes('S22_PARENT_REPLY_ONE') && mainText.includes('S22_PARENT_REPLY_TWO'));
      assert.equal(mainText.includes('S22_SIDE_REPLY_SLOW'), false, 'side task reply never leaks into the main task');
      const side1Text = await sessionText(page, side1.id);
      assert.ok(side1Text.includes('S22_SIDE_SLOW_Q') && side1Text.includes('S22_SIDE_REPLY_SLOW'));
      assert.equal(side1Text.includes('S22_PARENT_REPLY_ONE'), false, 'main task history is not copied into the side task');
      assert.equal(side1Text.includes('S22_PARENT_REPLY_TWO'), false, 'main task history is not copied into the side task');

      // Inherited context reached the model: parent title + recap, not the full history.
      const sideReq = mock.stats.requests.find((r) => r.userText.includes('S22_SIDE_SLOW_Q'));
      assert.ok(sideReq, 'mock saw the side task request');
      assert.match(sideReq.systemText, /Parent task: S22_SIDE_PARENT/);
      assert.match(sideReq.systemText, /Parent recap:/);
      assert.match(sideReq.systemText, /S22_PARENT_REPLY_ONE/);
      assert.equal(sideReq.systemText.includes('S22_PARENT_REPLY_TWO'), false);
      assert.ok(sideReq.messageCount <= 4, `side task starts with its own conversation (messages ${sideReq.messageCount})`);
      const mainSecondReq = mock.stats.requests.find((r) => r.userText.includes('S22_PARENT_QUESTION_TWO'));
      assert.ok(mainSecondReq && !mainSecondReq.systemText.includes('side task'), 'main task session is unaffected');
      assert.equal(JSON.stringify(mainSecondReq).includes('S22_SIDE_REPLY_SLOW'), false);

      // Side tab transcript + Task feed section + screenshot.
      await page.locator(`[data-testid="side-tab-${side1.id}"]`).click();
      await poll(async () => (await activeSideTabId(page)) === side1.id, { label: 'switched back to side tab' });
      await poll(async () => (await page.locator('main').innerText()).includes('S22_SIDE_REPLY_SLOW'), { timeoutMs: 15000, label: 'side transcript rendered' });
      await page.locator('[data-testid="right-dock-side-tasks"]').waitFor({ state: 'visible', timeout: 8000 });
      assert.equal(await page.locator('[data-testid="right-dock-side-tasks"]').getAttribute('data-count'), '1');
      assert.ok((await page.locator('[data-testid="right-dock-side-tasks"]').innerText()).includes('Side tasks · 1'));
      assert.equal(await page.locator(`[data-testid="dock-side-task-${side1.id}"]`).getAttribute('data-active'), 'true');
      assert.equal(await page.locator('[data-testid="side-tasks-cleanup-expired"]').isDisabled(), true, 'nothing expired yet');
      await shot(page, 'S22-04-side-task-tab.png');

      // Bridge clamp: even a direct request for Full access on the side session runs with the parent's preset.
      const raw = await page.evaluate(
        ({ sid, model }) => window.qoder.sessions.send({ sessionId: sid, prompt: 'S22_SIDE_PERM_PROBE', modelId: model, effort: 'medium', permissionMode: 'fullAccess', cwd: '' }),
        { sid: side1.id, model: 'e2e-mock-model' },
      );
      assert.ok(raw && raw.runId, 'direct send accepted');
      await poll(async () => mock.stats.requests.some((r) => r.userText.includes('S22_SIDE_PERM_PROBE')), { timeoutMs: 30000, label: 'perm probe request' });
      await poll(async () => (await page.evaluate(() => window.qoder.chat.activeRuns())).every((r) => r.sessionId !== side1.id), { timeoutMs: 30000, label: 'perm probe finished' });
      const clampedMeta = await page.evaluate((sid) => window.qoder.sessions.load(sid), side1.id);
      assert.equal(clampedMeta.permissionMode, 'askEveryTime', 'bridge clamps a wider requested preset to the parent preset');
      assert.equal(clampedMeta.fileAccess, 'workspace');

      // Ask in Side task from a message context menu (selected message becomes inherited context).
      await page.locator('[data-testid="side-tab-main"]').click();
      await poll(async () => (await activeSideTabId(page)) === null, { label: 'main tab active for Ask in Side task' });
      const lastAssistant = page.locator('[data-testid="transcript-message"][data-role="assistant"]').last();
      await lastAssistant.waitFor({ state: 'visible', timeout: 10000 });
      await lastAssistant.click({ button: 'right' });
      await page.locator('[data-testid="message-context-menu"]').waitFor({ state: 'visible', timeout: 5000 });
      assert.equal((await page.locator('[data-testid="message-context-side-task"]').innerText()).trim(), 'Ask in Side task');
      await page.locator('[data-testid="message-context-side-task"]').click();
      await poll(async () => (await activeSideTabId(page)) !== null && (await activeSideTabId(page)) !== side1.id, { timeoutMs: 15000, label: 'ask-in-side tab opened' });
      const side2Id = await activeSideTabId(page);
      const side2 = await taskById(page, side2Id);
      assert.equal(side2.parentSessionId, parentId);
      assert.match(side2.sideContext || '', /selected message/i);
      await sendInComposer(page, 'S22_SIDE_ASK_Q');
      await poll(async () => (await page.locator('main').innerText()).includes('S22_SIDE_ASK_OK'), { timeoutMs: 45000, label: 'ask-in-side reply' });
      await poll(async () => (await taskById(page, side2Id))?.status === 'idle', { label: 'ask-in-side idle' });
      const askReq = mock.stats.requests.find((r) => r.userText.includes('S22_SIDE_ASK_Q'));
      assert.ok(askReq, 'mock saw the Ask-in-side request');
      assert.match(askReq.systemText, /Selected message from the parent task:/);
      assert.match(askReq.systemText, /S22_PARENT_REPLY_TWO/, 'selected message travels as inherited context');
      assert.match(askReq.systemText, /Parent task: S22_SIDE_PARENT/);
      assert.equal(askReq.systemText.includes('S22_SIDE_REPLY_SLOW'), false, 'other side task text is not inherited');
      assert.equal(await page.locator('[data-testid="right-dock-side-tasks"]').getAttribute('data-count'), '2');

      // Close side tab: confirmation; cancel keeps it, confirm deletes a temporary side task.
      await page.locator(`[data-testid="side-tab-close-${side2Id}"]`).click();
      await page.locator('[data-testid="side-task-close-dialog"]').waitFor({ state: 'visible', timeout: 5000 });
      const closeText = await page.locator('[data-testid="side-task-close-dialog"]').innerText();
      assert.match(closeText, /temporary|deletes/i);
      await page.locator('[data-testid="confirm-cancel"]').click();
      assert.equal(await page.locator(`[data-testid="side-tab-${side2Id}"]`).count(), 1, 'cancel keeps the side task tab');
      await page.locator(`[data-testid="side-tab-close-${side2Id}"]`).click();
      await page.locator('[data-testid="side-task-close-dialog"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="confirm-ok"]').click();
      await poll(async () => (await taskById(page, side2Id)) === null, { timeoutMs: 15000, label: 'temporary side task deleted' });
      assert.equal(await page.locator(`[data-testid="side-tab-${side2Id}"]`).count(), 0);
      await poll(async () => (await activeSideTabId(page)) === null, { label: 'closing the active side tab returns to Main task' });
      assert.equal(await page.locator('[data-testid="side-tab-main"]').getAttribute('aria-selected'), 'true');
      const afterCloseList = await page.evaluate(() => window.qoder.sessions.list());
      assert.equal(afterCloseList.some((s) => s.sessionId === side2Id), false, 'temporary side task removed from goose/meta');
      await poll(async () => (await page.locator('[data-testid="right-dock-side-tasks"]').getAttribute('data-count')) === '1', { label: 'feed count back to 1' });

      // Limit 5: add via the "+" tab button until the limit, then the button and the bridge refuse a 6th.
      for (let n = 1; n < 5; n += 1) {
        const before = (await storeTasks(page)).filter((t) => t.sideTask).length;
        await page.locator('[data-testid="side-tab-add"]').click();
        await poll(async () => (await storeTasks(page)).filter((t) => t.sideTask).length === before + 1, { timeoutMs: 15000, label: `side task ${before + 1} created` });
      }
      assert.equal((await storeTasks(page)).filter((t) => t.sideTask).length, 5);
      await poll(async () => (await page.locator('[data-testid="side-tab-add"]').isDisabled()), { label: 'add button disabled at limit' });
      assert.match(await page.locator('[data-testid="side-tab-add"]').getAttribute('title'), /5/);
      const limitErr = await page.evaluate((pid) => window.qoder.sideTasks.create({ parentSessionId: pid }).then(() => 'created', (e) => String(e.message || e)), parentId);
      assert.match(limitErr, /SIDE_TASK_LIMIT/);
      assert.equal(await page.locator('[data-testid="right-dock-side-tasks"]').getAttribute('data-count'), '5');
      // Close the newest temporary tab → slot frees up.
      const newestSide = await activeSideTabId(page);
      await page.locator(`[data-testid="side-tab-close-${newestSide}"]`).click();
      await page.locator('[data-testid="side-task-close-dialog"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="confirm-ok"]').click();
      await poll(async () => (await storeTasks(page)).filter((t) => t.sideTask).length === 4, { timeoutMs: 15000, label: 'one temporary side task deleted' });

      // Settings → Task runtime → Recoverable side tasks.
      await openSettingsPage(page, 'taskRuntime');
      const recToggle = page.locator('[data-testid="taskRuntime-recoverableSideTasks"]');
      await recToggle.waitFor({ state: 'visible', timeout: 8000 });
      const runtimeText = await page.locator('[data-testid="settings-page-taskRuntime"]').innerText();
      assert.ok(runtimeText.includes('Recoverable side tasks'));
      assert.match(runtimeText, /24 h/);
      await recToggle.click();
      await poll(async () => (await page.evaluate(() => window.qoder.settings.get())).experiments.recoverableSideTasks === true, { label: 'recoverable setting saved' });
      await goBackToTask(page, parentId);
      const mainTab = page.locator('[data-testid="side-tab-main"]');
      if (await mainTab.isVisible().catch(() => false)) await mainTab.click();

      // Create a recoverable side task, send a turn, close its tab (kept), reopen from Task monitor, close again for restart.
      const beforeRecoverable = (await storeTasks(page)).filter((t) => t.sideTask).length;
      await page.locator('[data-testid="side-tab-add"]').click();
      await poll(async () => (await storeTasks(page)).filter((t) => t.sideTask).length === beforeRecoverable + 1, { timeoutMs: 15000, label: 'recoverable side task created' });
      const recoverableId = await activeSideTabId(page);
      state.recoverableSide = recoverableId;
      await sendInComposer(page, 'S22_SIDE_RECOVER_Q');
      await poll(async () => (await page.locator('main').innerText()).includes('S22_SIDE_RECOVER_OK'), { timeoutMs: 45000, label: 'recoverable side reply' });
      await poll(async () => (await taskById(page, recoverableId))?.status === 'idle', { label: 'recoverable side idle' });
      await page.locator(`[data-testid="side-tab-close-${recoverableId}"]`).click();
      await page.locator('[data-testid="side-task-close-dialog"]').waitFor({ state: 'visible', timeout: 5000 });
      const recCloseText = await page.locator('[data-testid="side-task-close-dialog"]').innerText();
      assert.match(recCloseText, /recoverable|Task monitor/i);
      await page.locator('[data-testid="confirm-ok"]').click();
      await poll(async () => (await taskById(page, recoverableId))?.sideClosed === true, { timeoutMs: 15000, label: 'recoverable side task closed (kept)' });
      assert.equal(await page.locator(`[data-testid="side-tab-${recoverableId}"]`).count(), 0, 'closed tab removed from tab bar');
      await poll(async () => (await page.locator(`[data-testid="dock-side-task-${recoverableId}"]`).getAttribute('data-closed')) === 'true', { label: 'feed shows closed recoverable side task' });
      assert.equal(await page.locator('[data-testid="right-dock-side-tasks"]').getAttribute('data-count'), '5', 'closed recoverable side task stays in the feed');
      await page.locator(`[data-testid="dock-side-task-reopen-${recoverableId}"]`).click();
      await poll(async () => (await activeSideTabId(page)) === recoverableId, { timeoutMs: 15000, label: 'reopened from Task monitor' });
      await poll(async () => (await taskById(page, recoverableId))?.sideClosed === false, { label: 'reopen clears closed flag' });
      await poll(async () => (await page.locator('main').innerText()).includes('S22_SIDE_RECOVER_OK'), { timeoutMs: 15000, label: 'reopened transcript shown' });
      await page.locator(`[data-testid="side-tab-close-${recoverableId}"]`).click();
      await page.locator('[data-testid="side-task-close-dialog"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="confirm-ok"]').click();
      await poll(async () => (await taskById(page, recoverableId))?.sideClosed === true, { timeoutMs: 15000, label: 'recoverable side task closed again' });
      // Remember an open side task with a transcript to check after restart.
      const openSides = (await storeTasks(page)).filter((t) => t.sideTask && !t.sideClosed);
      state.openSideId = state.side1;
      assert.equal(openSides.length, 4);
      // Leave the app on the main tab.
      const mainTab2 = page.locator('[data-testid="side-tab-main"]');
      if (await mainTab2.isVisible().catch(() => false)) await mainTab2.click();
      state.firstLaunchErrors = errors;
      assert.deepEqual(errors, [], `no console/page errors (side tasks launch 1): ${errors.join('; ')}`);
    } finally {
      await closeAndVerifyCleanExit(electronApp, baseline, 'side tasks launch 1');
    }
  }

  // --- Launch 2: recoverable side tasks survive the restart and come back from Task monitor
  {
    const { electronApp, page, errors } = await launchApp({ QODER_E2E_MOCK_URL: mock.baseUrl });
    try {
      await setWindowSize(electronApp, 1440, 860);
      await page.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 20000 });
      assert.equal((await page.evaluate(() => window.qoder.settings.get())).experiments.recoverableSideTasks, true, 'recoverable setting survived restart');
      // Hydration (session list) finishes after the UI mounts, so wait for the restored active task instead of sampling once.
      await poll(async () => (await page.evaluate(() => window.__skeinTest.getActiveTaskId())) === state.parentId, { timeoutMs: 15000, label: 'main task is the default view after restart' });
      await poll(async () => (await storeTasks(page)).filter((t) => t.sideTask && !t.sideClosed).length === 4, { timeoutMs: 20000, label: 'open side tasks restored after restart' });
      await page.locator('[data-testid="side-task-tabs"]').waitFor({ state: 'visible', timeout: 10000 });
      const closedRow = page.locator(`[data-testid="dock-side-task-${state.recoverableSide}"]`);
      await closedRow.waitFor({ state: 'visible', timeout: 10000 });
      assert.equal(await closedRow.getAttribute('data-closed'), 'true');
      assert.equal(await closedRow.getAttribute('data-expired'), 'false');
      assert.equal(await page.locator('[data-testid="right-dock-side-tasks"]').getAttribute('data-count'), '5');
      assert.equal(await page.locator(`[data-testid="side-tab-${state.recoverableSide}"]`).count(), 0, 'closed recoverable side task is not an open tab');
      // Reopen from Task monitor: transcript is still there.
      await page.locator(`[data-testid="dock-side-task-reopen-${state.recoverableSide}"]`).click();
      await poll(async () => (await activeSideTabId(page)) === state.recoverableSide, { timeoutMs: 15000, label: 'recoverable side reopened after restart' });
      await poll(async () => (await page.locator('main').innerText()).includes('S22_SIDE_RECOVER_OK'), { timeoutMs: 20000, label: 'recovered transcript after restart' });
      // An open side tab keeps its own transcript across restart too.
      const openTab = page.locator(`[data-testid="side-tab-${state.openSideId}"]`);
      await openTab.waitFor({ state: 'visible', timeout: 10000 });
      await openTab.click();
      await poll(async () => (await activeSideTabId(page)) === state.openSideId, { label: 'switched to open side tab after restart' });
      await poll(async () => (await page.locator('main').innerText()).includes('S22_SIDE_REPLY_SLOW'), { timeoutMs: 20000, label: 'open side transcript after restart' });
      // Main task is still intact and selected via the sidebar.
      const mainRow = page.locator(`[data-testid="sidebar-task-${state.parentId}"]`);
      assert.equal(await mainRow.count(), 1, 'main task remains in the sidebar; side tasks do not appear there');
      await page.locator('[data-testid="side-tab-main"]').click();
      await poll(async () => (await page.locator('main').innerText()).includes('S22_PARENT_REPLY_TWO'), { timeoutMs: 15000, label: 'main transcript intact after restart' });
      assert.deepEqual(errors, [], `no console/page errors (side tasks launch 2): ${errors.join('; ')}`);
    } finally {
      await closeAndVerifyCleanExit(electronApp, baseline, 'side tasks launch 2');
    }
  }

  // --- Expiry: backdate one side task to 25 h ago, restart, Task monitor marks it expired and cleans it up
  {
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    assert.ok(meta[state.recoverableSide], 'meta of the recoverable side task exists');
    meta[state.recoverableSide].createdAt = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    fs.writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');

    const { electronApp, page, errors } = await launchApp({ QODER_E2E_MOCK_URL: mock.baseUrl });
    try {
      await setWindowSize(electronApp, 1440, 860);
      await page.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 20000 });
      await poll(async () => (await taskById(page, state.recoverableSide)) !== null, { timeoutMs: 20000, label: 'side task listed after restart' });
      const row = page.locator(`[data-testid="dock-side-task-${state.recoverableSide}"]`);
      await row.waitFor({ state: 'visible', timeout: 10000 });
      await poll(async () => (await row.getAttribute('data-expired')) === 'true', { timeoutMs: 10000, label: 'expired badge on side task' });
      assert.equal(await page.locator(`[data-testid="dock-side-task-open-${state.recoverableSide}"]`).isDisabled(), true, 'expired side task cannot be opened');
      await poll(async () => (await page.locator(`[data-testid="side-tab-${state.recoverableSide}"]`).count()) > 0, { label: 'expired side tab visible after restart' });
      assert.equal(await page.locator(`[data-testid="side-tab-${state.recoverableSide}"]`).isDisabled(), true, 'expired side tab cannot be opened');
      assert.ok(await page.locator('[data-testid="side-tab-expired"]').isVisible(), 'expired tab badge');
      assert.ok((await row.innerText()).includes('Expired'));
      const reopenErr = await page.evaluate((sid) => window.qoder.sideTasks.reopen(sid).then(() => 'reopened', (e) => String(e.message || e)), state.recoverableSide);
      assert.match(reopenErr, /SIDE_TASK_EXPIRED/);
      assert.equal(await page.locator('[data-testid="side-tasks-cleanup-expired"]').isDisabled(), false, 'Clean up expired is enabled');
      // Expired side task frees a limit slot.
      assert.equal((await storeTasks(page)).filter((t) => t.sideTask).length, 5);
      await page.locator('[data-testid="side-tasks-cleanup-expired"]').click();
      await page.locator('[data-testid="side-task-cleanup-dialog"]').waitFor({ state: 'visible', timeout: 5000 });
      const cleanupText = await page.locator('[data-testid="side-task-cleanup-dialog"]').innerText();
      assert.match(cleanupText, /1 expired side task/);
      await page.locator('[data-testid="confirm-ok"]').click();
      await poll(async () => (await taskById(page, state.recoverableSide)) === null, { timeoutMs: 15000, label: 'expired side task cleaned up' });
      assert.equal(await page.locator('[data-testid="side-tasks-cleanup-expired"]').isDisabled(), true);
      assert.equal(await page.locator('[data-testid="right-dock-side-tasks"]').getAttribute('data-count'), '4');
      const listAfterCleanup = await page.evaluate(() => window.qoder.sessions.list());
      assert.equal(listAfterCleanup.some((s) => s.sessionId === state.recoverableSide), false, 'expired side task deleted in goose/meta');
      // Close all (recoverable on): remaining side tasks are marked closed and stay in Task monitor.
      await page.locator('[data-testid="side-tasks-close-all"]').click();
      await page.locator('[data-testid="side-task-close-all-dialog"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="confirm-ok"]').click();
      await poll(async () => (await storeTasks(page)).filter((t) => t.sideTask && t.sideClosed).length === 4, { timeoutMs: 15000, label: 'close all marks recoverable side tasks closed' });
      assert.equal(await page.locator('[data-testid="side-task-tabs"]').count(), 0, 'no open side tabs after Close all');
      assert.equal(await page.locator('[data-testid="side-tasks-close-all"]').isDisabled(), false, 'closed recoverable side tasks still count in the feed');
      assert.deepEqual(errors, [], `no console/page errors (side tasks launch 3): ${errors.join('; ')}`);
    } finally {
      await closeAndVerifyCleanExit(electronApp, baseline, 'side tasks launch 3');
    }
  }
  log('side tasks scenario PASS');
}

const mockHandlers = {
  S22_WORKTREE_TASK_ONE: ({ reply }) => reply.text('S22_WORKTREE_REPLY_ONE'),
  S22_WORKTREE_TASK_TWO: ({ reply }) => reply.text('S22_WORKTREE_REPLY_TWO'),
  S22_SIDE_PARENT: ({ reply }) => reply.text('S22_PARENT_REPLY_ONE'),
  S22_PARENT_QUESTION_TWO: ({ reply }) => reply.text('S22_PARENT_REPLY_TWO'),
  S22_SIDE_SLOW_Q: ({ reply }) => reply.text('S22_SIDE_REPLY_SLOW', 1800),
  S22_SIDE_ASK_Q: ({ reply }) => reply.text('S22_SIDE_ASK_OK'),
  S22_SIDE_PERM_PROBE: ({ reply }) => reply.text('S22_SIDE_PERM_OK'),
  S22_SIDE_RECOVER_Q: ({ reply }) => reply.text('S22_SIDE_RECOVER_OK'),
};

const baselinePids = getGoosePids();
const gooseDirsBefore = snapshotUserGooseDirs();
const mock = await startMockOpenAiServer(mockHandlers);
let failed = false;
try {
  if (want('worktrees')) await scenarioWorktrees(mock);
  if (want('appshot')) await scenarioAppshot(mock);
  if (want('sideTasks')) await scenarioSideTasks(mock);
  log('ALL SELECTED SCENARIOS PASS');
} catch (err) {
  failed = true;
  console.error('[S22-E2E] FAILED:', err && err.stack ? err.stack : err);
  throw err;
} finally {
  mock.server.closeAllConnections?.();
  await new Promise((r) => mock.server.close(() => r()));
  if (!failed) {
    await poll(() => getNewGoosePids(baselinePids).length === 0, {
      timeoutMs: 12000,
      intervalMs: 250,
      label: '0 lingering goose.exe after S22a scenarios',
    });
    log('processes: 0 lingering goose.exe');
    const line = hygiene.check();
    log(line);
    const after = snapshotUserGooseDirs();
    assert.deepEqual(after, gooseDirsBefore, 'user goose directories are untouched');
    log('hygiene: user goose directories untouched');
  }
}
