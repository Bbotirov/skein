#!/usr/bin/env node
/**
 * S28 visual shots (temp profile only; never touches user data dirs).
 *
 * Usage:
 *   node scripts/s28-visual-shots.mjs --set before   # docs/shots/S28-before-{home,chat,settings}-{bee-dark,bee-light}.png
 *   node scripts/s28-visual-shots.mjs --set proto    # docs/shots/S28-proto-{home,chat,settings}-{bee-dark,bee-light}.png
 *   node scripts/s28-visual-shots.mjs --set themes   # docs/shots/S28-theme-<theme>.png (Settings -> Appearance, 8 themes)
 *
 * Options: --only home,chat,settings  --keep-temp
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { _electron as electron } from '../ui/node_modules/@playwright/test/index.mjs';

const require = createRequire(import.meta.url);
const REPO = path.resolve(import.meta.dirname, '..');
const DESKTOP_DIR = path.join(REPO, 'ui', 'desktop');
const SHOTS_DIR = path.join(REPO, 'docs', 'shots');
const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-s28-shots-'));
const GOOSE_ROOT = path.join(TMP_ROOT, 'goose-root');
const USER_DATA_DIR = path.join(TMP_ROOT, 'user-data');
const GOOSE_BINARY = process.env.GOOSE_BINARY?.trim() || path.join(os.homedir(), '.local', 'bin', 'goose.exe');

const argv = process.argv.slice(2);
const getArg = (name, fallback = '') => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const SET = getArg('--set', 'before');
const ONLY = getArg('--only', '').split(',').map((s) => s.trim()).filter(Boolean);
const KEEP_TEMP = argv.includes('--keep-temp');
const want = (name) => ONLY.length === 0 || ONLY.includes(name);

const WIDTH = 1445;
const HEIGHT = 768;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let electronExecutable = '';
try {
  electronExecutable = require(path.join(REPO, 'ui', 'node_modules', 'electron'));
} catch {
  electronExecutable = path.join(REPO, 'ui', 'node_modules', 'electron', 'dist', 'electron.exe');
}

function log(...args) {
  console.log('[s28-shots]', ...args);
}

async function poll(fn, { timeoutMs = 30000, intervalMs = 150, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (err) {
      lastErr = err;
    }
    await sleep(intervalMs);
  }
  throw new Error('Timed out after ' + timeoutMs + 'ms waiting for ' + label + (lastErr ? ': ' + lastErr.message : ''));
}

function pngSize(file) {
  const buf = fs.readFileSync(file);
  assert.equal(buf.readUInt32BE(0), 0x89504e47, 'PNG signature');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

async function setWindowSize(electronApp, width, height) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const res = await electronApp.evaluate(
      ({ BrowserWindow }, { w, h }) => {
        const win =
          BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.isVisible() && x.getTitle() === 'Skein') ??
          BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.isVisible());
        if (!win) return { ok: false, reason: 'no-win' };
        if (win.isFullScreen()) win.setFullScreen(false);
        if (win.isMaximized()) win.unmaximize();
        win.setMinimumSize(560, 560);
        win.setContentSize(w, h);
        const b = win.getBounds();
        return { ok: true, bounds: b };
      },
      { w: width, h: height },
    );
    if (!res.ok) {
      await sleep(150);
      continue;
    }
    await sleep(120);
    const inner = await new Promise((resolve) => {
      const p = electronApp
        .windows()
        .find((x) => x.url() && !x.url().startsWith('devtools://') && !x.url().includes('surface='));
      if (!p) return resolve({ w: 0, h: 0 });
      p.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight })).then(resolve).catch(() => resolve({ w: 0, h: 0 }));
    });
    if (inner.w === width && inner.h === height) return;
  }
  throw new Error('Could not size main window to ' + width + 'x' + height);
}

function startMockModelServer() {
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
    let raw = '';
    req.on('data', (c) => { raw += c.toString('utf8'); });
    req.on('end', () => {
      let body = {};
      try { body = JSON.parse(raw || '{}'); } catch { body = {}; }
      const stream = body.stream !== false;
      if (!stream) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          id: 'chatcmpl-s28', object: 'chat.completion',
          choices: [{ index: 0, message: { role: 'assistant', content: 'S28 mock reply' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 },
        }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' });
      const chunks = ['I reviewed ', 'the workspace ', 'and updated ', 'the task list.'];
      let i = 0;
      const tick = () => {
        if (i < chunks.length) {
          res.write('data: ' + JSON.stringify({
            id: 'chatcmpl-s28', object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000,
            choices: [{ index: 0, delta: i === 0 ? { role: 'assistant', content: chunks[i] } : { content: chunks[i] }, finish_reason: null }],
          }) + '\n\n');
          i += 1;
          setTimeout(tick, 120);
          return;
        }
        res.write('data: ' + JSON.stringify({
          id: 'chatcmpl-s28', object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000,
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
        }) + '\n\n');
        res.write('data: [DONE]\n\n');
        res.end();
      };
      setTimeout(tick, 80);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: 'http://127.0.0.1:' + addr.port + '/v1' });
    });
  });
}

async function launchApp(mockUrl) {
  fs.mkdirSync(GOOSE_ROOT, { recursive: true });
  fs.mkdirSync(USER_DATA_DIR, { recursive: true });
  const errors = [];
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.QODER_E2E_MOCK_URL;
  Object.assign(env, {
    GOOSE_PATH_ROOT: GOOSE_ROOT,
    GOOSE_DISABLE_KEYRING: '1',
    QODER_USER_DATA_DIR: USER_DATA_DIR,
    GOOSE_BINARY,
    QODER_E2E: '1',
    QODER_SHOTS_DIR: path.join(TMP_ROOT, 'shots'),
    ...(mockUrl ? { QODER_E2E_MOCK_URL: mockUrl } : {}),
  });
  const app = await electron.launch({
    executablePath: electronExecutable,
    args: ['--force-device-scale-factor=1', DESKTOP_DIR, '--user-data-dir=' + USER_DATA_DIR],
    env,
    timeout: 45000,
  });
  try {
  const attach = (page) => {
    page.on('pageerror', (err) => errors.push('pageerror: ' + err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push('console.error: ' + msg.text());
    });
  };
  for (const w of app.windows()) attach(w);
  app.on('window', attach);
  const page = await poll(
    async () => app.windows().find((w) => w.url() && !w.url().startsWith('devtools://') && !w.url().includes('surface=')),
    { timeoutMs: 30000, label: 'main window' },
  );
  await page.waitForLoadState('domcontentloaded');
  page.setDefaultTimeout(15000);
  await page.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 30000 });
  await poll(async () => (await page.evaluate(() => window.qoder.engine.getStatus())).running === true, {
    timeoutMs: 30000,
    label: 'engine running',
  });
  await setWindowSize(app, WIDTH, HEIGHT);
  return { app, page, errors };
  } catch (err) {
    await app.close().catch(() => undefined);
    throw err;
  }
}

async function setTheme(page, palette, mode) {
  await page.evaluate(
    ({ p, m }) => window.qoder.settings.update({ appearance: { theme: p, themeMode: m, language: 'en' } }),
    { p: palette, m: mode },
  );
  const theme = palette + '-' + mode;
  await poll(async () => (await page.evaluate(() => document.documentElement.getAttribute('data-theme'))) === theme, {
    timeoutMs: 5000,
    label: 'theme ' + theme,
  });
  await page.evaluate(() => document.fonts?.ready);
  await sleep(250);
}

async function addDemoWorkspace(page) {
  const demoDir = path.join(TMP_ROOT, 'demo-project');
  fs.mkdirSync(path.join(demoDir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(demoDir, 'README.md'), '# skein-app\n\nDemo workspace for S28 visual shots.\n');
  fs.writeFileSync(path.join(demoDir, 'src', 'session.ts'), 'export const groupTasks = (tasks: Task[]) => tasks;\n');
  await page.evaluate(async (dir) => {
    const wsList = await window.qoder.workspace.list();
    if (!wsList.some((w) => w.name === 'skein-app')) {
      await window.__skeinTest.addWorkspace({ name: 'skein-app', path: dir, icon: 'FolderKanban', color: '#73CD94', indexed: true });
    }
  }, demoDir);
  await sleep(300);
}

async function openHome(page) {
  await page.locator('aside button', { hasText: 'New Task' }).filter({ has: page.locator('.sidebar-nav-label') }).first().click().catch(async () => {
    await page.locator('.left-rail-new').click();
  });
  await page.locator('[data-testid="new-task-drop-zone"]').waitFor({ state: 'visible', timeout: 6000 });
  await sleep(300);
}

async function selectMockModel(page) {
  const btn = page.locator('[data-testid="composer-model-btn"]').first();
  if ((await btn.innerText()).includes('e2e-mock-model')) return;
  await btn.click();
  const item = page.locator('.menu-popup button.menu-item', { hasText: 'e2e-mock-model' }).first();
  await item.waitFor({ state: 'visible', timeout: 5000 });
  await item.click();
  await poll(async () => (await btn.innerText()).includes('e2e-mock-model'), { timeoutMs: 5000, label: 'mock model selected' });
  await page.keyboard.press('Escape').catch(() => undefined);
  await sleep(150);
}

async function sendDemoPrompt(page, text) {
  const ta = page.locator('[data-testid="composer-drop-zone"] textarea').first();
  await ta.waitFor({ state: 'visible', timeout: 5000 });
  await ta.fill(text);
  const send = page.locator('[data-testid="composer-drop-zone"] button.composer-send-btn').first();
  await send.waitFor({ state: 'visible', timeout: 5000 });
  await send.click();
  await page.locator('[data-testid="chat-drop-zone"]').waitFor({ state: 'visible', timeout: 10000 });
  await poll(async () => (await page.locator('[data-testid="transcript-message"]').count()) >= 2, {
    timeoutMs: 20000,
    label: 'mock reply in transcript',
  });
  await poll(async () => (await page.locator('[data-testid="composer-stop"]').count()) === 0, {
    timeoutMs: 20000,
    label: 'turn finished',
  });
  await sleep(400);
}

async function seedCuratedChat(page, sessionId) {
  await page.evaluate((id) => {
    const now = Date.now();
    const msgs = [
      {
        id: 's28-seed-u1',
        role: 'user',
        blocks: [{ type: 'text', text: 'Refactor the session sidebar: group active tasks first and keep the running state visible without adding noise.' }],
        timestamp: new Date(now - 90000).toISOString(),
        status: 'done',
      },
      {
        id: 's28-seed-a1',
        role: 'assistant',
        blocks: [
          {
            type: 'text',
            text: 'I reviewed the task list and the status indicators.\n\n1. Active and waiting tasks move into a compact **Active** group.\n2. The running indicator uses a single dot matrix next to the title.\n3. Hover actions stay reachable with the keyboard.',
          },
        ],
        timestamp: new Date(now - 60000).toISOString(),
        status: 'done',
      },
    ];
    window.__skeinTest.seedMessages(id, msgs);
  }, sessionId);
}

function buildDemoDailyCounts() {
  const counts = {};
  const today = new Date();
  const start = new Date(today);
  start.setDate(today.getDate() - 52 * 7 + 1);
  for (let w = 0; w < 52; w += 1) {
    for (let d = 0; d < 7; d += 1) {
      const cur = new Date(start);
      cur.setDate(start.getDate() + w * 7 + d);
      if (cur.getTime() > today.getTime()) continue;
      const key = cur.toISOString().slice(0, 10);
      const v = (((w * 7 + d + 11) * 2654435761) >>> 0) % 100;
      if (v < 42) counts[key] = v < 8 ? 4 : v < 18 ? 3 : v < 30 ? 2 : 1;
    }
  }
  return counts;
}

async function seedProtoHomeState(page) {
  const counts = buildDemoDailyCounts();
  await page.evaluate((c) => {
    window.__skeinTest.seedQuietShell();
    window.__skeinTest.seedDailyCounts(c);
  }, counts);
  await sleep(250);
}

async function seedProtoChat(page, sessionId) {
  await sleep(350);
  await page.evaluate((sid) => window.__skeinTest.seedVisualReference(sid), sessionId);
  await page.locator('[data-testid="s28-attention-slot"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="approval-banner"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="plan-card"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="chat-todo-panel"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="changes-panel"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="background-tasks-pill"]').waitFor({ state: 'visible', timeout: 5000 });
  await sleep(300);
  await scrollTranscriptToBottom(page);
  await sleep(400);
}

async function scrollTranscriptToBottom(page) {
  await page.evaluate(() => {
    const msg = document.querySelector('[data-testid="transcript-message"]');
    let el = msg ? msg.parentElement : null;
    while (el) {
      const cs = getComputedStyle(el);
      if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight) {
        el.scrollTop = el.scrollHeight;
        break;
      }
      el = el.parentElement;
    }
  });
  await sleep(200);
}

async function ensureChat(page) {
  const tasks = await page.evaluate(() => window.__skeinTest.getTasks().filter((t) => !t.sideTask));
  if (tasks.length === 0) {
    await openHome(page);
    await selectMockModel(page);
    await sendDemoPrompt(page, 'Review the session sidebar changes and keep the transcript calm.');
    const id = await page.evaluate(() => window.__skeinTest.getActiveTaskId());
    if (SET === 'proto') await seedProtoChat(page, id);
    else await seedCuratedChat(page, id);
    await sleep(500);
    return;
  }
  const row = page.locator('[data-testid^="sidebar-task-"]:not([data-testid="sidebar-task-filter"])').first();
  await row.click();
  await page.locator('[data-testid="chat-drop-zone"]').waitFor({ state: 'visible', timeout: 6000 });
  const id = ((await row.getAttribute('data-testid')) || '').replace(/^sidebar-task-/, '');
  if (SET === 'proto') {
    await seedProtoChat(page, id);
  } else {
    if ((await page.locator('[data-testid="transcript-message"]').count()) === 0) {
      await seedCuratedChat(page, id);
    }
    await page.locator('[data-testid="transcript-message"]').first().waitFor({ state: 'visible', timeout: 6000 });
    await sleep(400);
  }
}

async function openAppearance(page) {
  if ((await page.locator('[data-testid="settings-nav-appearance"]').count()) === 0) {
    await page.keyboard.press('Control+,');
  }
  await page.locator('[data-testid="settings-nav-appearance"]').waitFor({ state: 'visible', timeout: 6000 });
  await page.locator('[data-testid="settings-nav-appearance"]').click();
  await page.locator('[data-testid="settings-nav-appearance"][data-active="true"]').waitFor({ state: 'visible', timeout: 5000 });
  await sleep(350);
}

async function capture(page, file, expected = { w: WIDTH, h: HEIGHT }) {
  await page.evaluate(() => document.fonts?.ready);
  await sleep(200);
  const inner = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
  assert.deepEqual(inner, expected, 'viewport must be ' + expected.w + 'x' + expected.h);
  await page.screenshot({ path: file, type: 'png' });
  const size = pngSize(file);
  assert.deepEqual(size, { width: expected.w, height: expected.h }, 'PNG must be ' + expected.w + 'x' + expected.h + ': ' + file);
  log('saved', path.relative(REPO, file).replace(/\\/g, '/'), size.width + 'x' + size.height);
}

function noOverflow(page, label) {
  return page.evaluate(() => ({
    doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    body: document.body.scrollWidth - document.documentElement.clientWidth,
  })).then((m) => {
    assert.ok(m.doc <= 2, label + ': horizontal overflow (doc +' + m.doc + 'px)');
    assert.ok(m.body <= 2, label + ': horizontal overflow (body +' + m.body + 'px)');
  });
}

async function openRepoScreen(page) {
  await page.evaluate(() => window.__skeinTest?.openModal?.('none'));
  await page.locator('[data-testid="left-rail-repo-wiki"]').click();
  await page.locator('[data-testid="repo-wiki-view"]').waitFor({ state: 'visible', timeout: 8000 });
  await sleep(300);
}

async function openRailScreen(page, testId, selector) {
  await page.evaluate(() => window.__skeinTest?.openModal?.('none'));
  const target = testId ? page.locator('[data-testid="' + testId + '"]') : page.locator(selector).first();
  await target.click();
  await sleep(450);
}

async function ensureChatViaShortcut(page) {
  await page.evaluate(() => window.__skeinTest?.openModal?.('none'));
  const tasks = await page.evaluate(() => window.__skeinTest.getTasks().filter((t) => !t.sideTask && !t.archived));
  if (tasks.length === 0) {
    await ensureChat(page);
    return;
  }
  if (await page.locator('[data-testid="chat-drop-zone"]').isVisible().catch(() => false)) return;
  await page.keyboard.press('Control+l');
  await page.locator('[data-testid="chat-drop-zone"]').waitFor({ state: 'visible', timeout: 8000 });
  await sleep(300);
}

async function openChatForAdapt(page) {
  await page.evaluate(() => window.__skeinTest?.openModal?.('none'));
  const tasks = await page.evaluate(() => window.__skeinTest.getTasks().filter((t) => !t.sideTask && !t.archived));
  if (tasks.length === 0) {
    await ensureChat(page);
    return;
  }
  await page.evaluate((id) => window.__skeinTest.setActiveTaskId(id), tasks[0].id);
  await page.locator('[data-testid="chat-drop-zone"]').waitFor({ state: 'visible', timeout: 8000 });
  await sleep(350);
}

async function openSettingsForAdapt(page) {
  await page.evaluate(() => window.__skeinTest?.openModal?.('none'));
  await page.keyboard.press('Control+,');
  await page.locator('.settings-page-root').waitFor({ state: 'visible', timeout: 8000 });
  const toggle = page.locator('[data-testid="settings-mobile-nav-toggle"]:visible').first();
  if ((await toggle.count()) > 0) {
    await toggle.click();
    await sleep(450);
  }
  const nav = page.locator('[data-testid="settings-nav-appearance"]:visible').first();
  if ((await nav.count()) > 0) {
    await nav.click();
    await sleep(400);
  }
}

async function main() {
  assert.ok(fs.existsSync(GOOSE_BINARY), 'goose.exe not found: ' + GOOSE_BINARY);
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  const mock = await startMockModelServer();
  const { app, page, errors } = await launchApp(mock.baseUrl);
  try {
    await addDemoWorkspace(page);
    await page.evaluate(() => window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }));
    await poll(async () => (await page.evaluate(() => document.documentElement.getAttribute('data-theme'))) === 'bee-dark', {
      timeoutMs: 5000,
      label: 'initial bee-dark',
    });

    if (SET === 'before' || SET === 'proto') {
      if (SET === 'proto') {
        await ensureChat(page);
      }
      const prefix = SET === 'before' ? 'S28-before' : 'S28-proto';
      const variants = SET === 'before'
        ? [
            ['bee', 'dark'],
            ['bee', 'light'],
          ]
        : [
            ['bee', 'dark'],
            ['bee', 'light'],
          ];
      for (const [palette, mode] of variants) {
        const suffix = palette + '-' + mode;
        await setTheme(page, palette, mode);
        if (want('home')) {
          if (SET === 'proto') await seedProtoHomeState(page);
          await openHome(page);
          if (SET === 'proto') await seedProtoHomeState(page);
          await capture(page, path.join(SHOTS_DIR, prefix + '-home-' + suffix + '.png'));
        }
        if (want('chat')) {
          await ensureChat(page);
          await capture(page, path.join(SHOTS_DIR, prefix + '-chat-' + suffix + '.png'));
        }
        if (want('settings')) {
          if (SET === 'proto') await page.evaluate(() => window.__skeinTest.seedQuietShell());
          await openAppearance(page);
          await capture(page, path.join(SHOTS_DIR, prefix + '-settings-' + suffix + '.png'));
        }
      }
    } else if (SET === 'smoke8') {
      await seedProtoHomeState(page);
      const themes = [
        ['bee', 'dark'], ['bee', 'light'],
        ['forest', 'dark'], ['forest', 'light'],
        ['mint', 'dark'], ['mint', 'light'],
        ['parchment', 'dark'], ['parchment', 'light'],
      ];
      for (const [palette, mode] of themes) {
        await setTheme(page, palette, mode);
        await seedProtoHomeState(page);
        await openHome(page);
        const homeOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
        assert.equal(homeOverflow, false, 'Home overflow at ' + palette + '-' + mode);
        assert.equal(await page.locator('[data-testid="newtask-activity-toggle"]').getAttribute('aria-expanded'), 'true');
        await ensureChat(page);
        const chatOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
        assert.equal(chatOverflow, false, 'Chat overflow at ' + palette + '-' + mode);
        assert.equal(await page.locator('[data-testid="s28-attention-slot"]').count(), 1);
        await page.evaluate(() => window.__skeinTest.seedQuietShell());
        await openAppearance(page);
        const selectedCard = page.locator('[data-testid="theme-card-' + palette + '"]');
        assert.equal(await selectedCard.getAttribute('aria-pressed'), 'true', 'Selected theme card ' + palette);
        assert.equal(await page.locator('[data-testid="theme-mode-toggle"]').count(), 1);
        const settingsOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
        assert.equal(settingsOverflow, false, 'Settings overflow at ' + palette + '-' + mode);
        await openRepoScreen(page);
        await noOverflow(page, 'Wiki ' + palette + '-' + mode);
        assert.equal(await page.locator('[data-testid="repo-wiki-view"]').count(), 1);
        await openRailScreen(page, 'left-rail-my-attention');
        await noOverflow(page, 'Attention ' + palette + '-' + mode);
        await openRailScreen(page, 'left-rail-extensions');
        await noOverflow(page, 'Extensions ' + palette + '-' + mode);
        await openRailScreen(page, null, '.left-rail button[title="Automations"]');
        await noOverflow(page, 'Automations ' + palette + '-' + mode);
        log('smoke8 ok', palette + '-' + mode);
      }
    } else if (SET === 'final') {
      const themes = [
        ['bee', 'dark'], ['bee', 'light'],
        ['forest', 'dark'], ['forest', 'light'],
        ['mint', 'dark'], ['mint', 'light'],
        ['parchment', 'dark'], ['parchment', 'light'],
      ];
      const keyScreens = [
        ['home', async () => { await openHome(page); await seedProtoHomeState(page); }],
        ['chat', async () => { await ensureChat(page); }],
        ['settings', async () => { await page.evaluate(() => window.__skeinTest.seedQuietShell()); await openAppearance(page); }],
        ['wiki', async () => { await openRepoScreen(page); }],
      ];
      for (const [palette, mode] of themes) {
        await setTheme(page, palette, mode);
        for (const [id, open] of keyScreens) {
          if (!want(id)) continue;
          await open();
          await noOverflow(page, id + ' ' + palette + '-' + mode);
          await capture(page, path.join(SHOTS_DIR, 'S28-after-' + id + '-' + palette + '-' + mode + '.png'));
        }
      }
      if (want('extras')) {
        const extras = [
          ['automations', async () => { await seedProtoHomeState(page); await openRailScreen(page, null, '.left-rail button[title="Automations"]'); }],
          ['attention', async () => { await seedProtoHomeState(page); await openRailScreen(page, 'left-rail-my-attention'); }],
          ['extensions', async () => { await seedProtoHomeState(page); await openRailScreen(page, 'left-rail-extensions'); }],
          ['palette', async () => { await seedProtoHomeState(page); await page.evaluate(() => window.__skeinTest?.openModal?.('commandPalette')); await sleep(350); }],
          ['global-search', async () => { await seedProtoHomeState(page); await page.evaluate(() => window.__skeinTest?.openModal?.('globalSearch')); await sleep(350); }],
          ['models', async () => { await seedProtoHomeState(page); await page.evaluate(() => window.__skeinTest?.openModal?.('manageModels')); await sleep(350); }],
          ['shortcuts', async () => { await seedProtoHomeState(page); await page.evaluate(() => window.__skeinTest?.openModal?.('shortcutsHelp')); await sleep(350); }],
        ];
        for (const [palette, mode] of [['bee', 'dark'], ['bee', 'light']]) {
          await setTheme(page, palette, mode);
          for (const [id, open] of extras) {
            await page.evaluate(() => window.__skeinTest?.openModal?.('none'));
            await open();
            await noOverflow(page, id + ' ' + palette + '-' + mode);
            await capture(page, path.join(SHOTS_DIR, 'S28-after-' + id + '-' + palette + '-' + mode + '.png'));
            await page.evaluate(() => window.__skeinTest?.openModal?.('none'));
            await sleep(200);
          }
        }
      }
      if (want('ru')) {
        await page.evaluate(() => window.__skeinTest?.openModal?.('none'));
        await setTheme(page, 'bee', 'dark');
        await ensureChat(page);
        await page.evaluate(() => window.x = 0).catch(() => undefined);
        await page.evaluate(() => window.qoder.settings.update({ appearance: { language: 'ru' } }));
        await poll(async () => (await page.evaluate(() => document.documentElement.lang)) === 'ru', { timeoutMs: 5000, label: 'language ru' });
        await sleep(300);
        await openHome(page);
        await seedProtoHomeState(page);
        await capture(page, path.join(SHOTS_DIR, 'S28-after-home-ru-bee-dark.png'));
        await ensureChat(page);
        await capture(page, path.join(SHOTS_DIR, 'S28-after-chat-ru-bee-dark.png'));
        await page.evaluate(() => window.__skeinTest.seedQuietShell());
        await openAppearance(page);
        await capture(page, path.join(SHOTS_DIR, 'S28-after-settings-ru-bee-dark.png'));
        await openRepoScreen(page);
        await capture(page, path.join(SHOTS_DIR, 'S28-after-wiki-ru-bee-dark.png'));
        await openRailScreen(page, 'left-rail-my-attention');
        await capture(page, path.join(SHOTS_DIR, 'S28-after-attention-ru-bee-dark.png'));
        await openRailScreen(page, 'left-rail-extensions');
        await capture(page, path.join(SHOTS_DIR, 'S28-after-extensions-ru-bee-dark.png'));
        await page.evaluate(() => window.qoder.settings.update({ appearance: { language: 'en' } }));
        await poll(async () => (await page.evaluate(() => document.documentElement.lang)) === 'en', { timeoutMs: 5000, label: 'language en' });
      }
    } else if (SET === 'adapt') {
      const sizes = [[1180, 720], [960, 700], [640, 700], [560, 560]];
      await page.evaluate(() => window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }));
      await sleep(300);
      await ensureChat(page);
      for (const [w, h] of sizes) {
        await setWindowSize(app, w, h);
        await sleep(250);
        const expected = { w, h };
        const screens = [
          ['home', async () => { await page.evaluate(() => window.__skeinTest?.openModal?.('none')); await page.locator('.left-rail-new').click(); await page.locator('[data-testid="new-task-drop-zone"]').waitFor({ state: 'visible', timeout: 8000 }); await seedProtoHomeState(page); await sleep(300); }],
          ['chat', async () => { await openChatForAdapt(page); }],
          ['settings', async () => { await page.evaluate(() => window.__skeinTest.seedQuietShell()); await openSettingsForAdapt(page); }],
          ['wiki', async () => { await openRepoScreen(page); }],
          ['attention', async () => { await openRailScreen(page, 'left-rail-my-attention'); }],
          ['extensions', async () => { await openRailScreen(page, 'left-rail-extensions'); }],
          ['automations', async () => { await openRailScreen(page, null, '.left-rail button[title="Automations"]'); }],
        ];
        for (const [id, open] of screens) {
          await open();
          await sleep(200);
          await noOverflow(page, id + ' at ' + w + 'x' + h);
          const focusable = await page.evaluate(() => document.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), [tabindex="0"]').length);
          assert.ok(focusable > 0, id + ' at ' + w + 'x' + h + ': no focusable controls');
          if (['home', 'chat', 'settings', 'wiki'].includes(id)) {
            await capture(page, path.join(SHOTS_DIR, 'S28-adapt-' + w + 'x' + h + '-' + id + '.png'), expected);
          } else {
            await capture(page, path.join(SHOTS_DIR, 'S28-adapt-' + w + 'x' + h + '-' + id + '.png'), expected);
          }
        }
        // keyboard focus smoke: Tab must land inside the document and show a visible focus ring when supported
        await page.locator('body').click({ position: { x: 4, y: 4 } }).catch(() => undefined);
        await page.keyboard.press('Tab');
        const active = await page.evaluate(() => {
          const el = document.activeElement;
          return el && el !== document.body ? el.tagName : null;
        });
        assert.ok(active, 'Tab focus at ' + w + 'x' + h);
      }
    } else if (SET === 'themes') {
      const themes = [
        ['bee', 'dark'], ['bee', 'light'],
        ['forest', 'dark'], ['forest', 'light'],
        ['mint', 'dark'], ['mint', 'light'],
        ['parchment', 'dark'], ['parchment', 'light'],
      ];
      for (const [palette, mode] of themes) {
        await setTheme(page, palette, mode);
        await openAppearance(page);
        await capture(page, path.join(SHOTS_DIR, 'S28-theme-' + palette + '-' + mode + '.png'));
      }
    } else {
      throw new Error('Unknown --set: ' + SET);
    }
    if (errors.length > 0) {
      throw new Error('Console/page errors during shots:\n' + errors.join('\n'));
    }
  } finally {
    await app.close().catch(() => undefined);
    mock.server.close();
    await sleep(800);
    if (!KEEP_TEMP) {
      for (let i = 0; i < 8; i += 1) {
        try {
          fs.rmSync(TMP_ROOT, { recursive: true, force: true });
          break;
        } catch {
          await sleep(300);
        }
      }
    } else {
      log('temp kept:', TMP_ROOT);
    }
  }
  log('done', SET);
}

main().catch(async (err) => {
  console.error('[s28-shots] FAILED:', err);
  await sleep(1500);
  if (!KEEP_TEMP) {
    for (let i = 0; i < 8; i += 1) {
      try {
        fs.rmSync(TMP_ROOT, { recursive: true, force: true });
        break;
      } catch {
        await sleep(300);
      }
    }
  }
  process.exitCode = 1;
});
