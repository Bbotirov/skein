// S19-F: "clean profile" check of the installed build, in place of a clean Windows VM (none on this machine).
//
// %APPDATA%\Skein is moved aside (renamed, same volume) and restored at the end, also on failure or Ctrl+C.
// The installed app then starts with no data, GOOSE_PATH_ROOT empty and no dev shortcuts:
// first run → home screen → Add model dialog → empty states (tasks, models, archived, plugins, hooks journal)
// → a task through a local mock model added via Add model → model deleted → quit → uninstall.
//
// Usage: node scripts/clean-profile-check.mjs [--setup <setup.exe>]
// Refuses to run when Skein is running or already installed (it would not touch a real install).
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { createRequire } from 'node:module';
import { addModelViaUi, openSettingsModels } from './lib/add-model.mjs';
import { SHORTCUT_DIRS, snapshotShortcuts, startShortcutHygiene } from './lib/shortcut-hygiene.mjs';
import { clickAndConfirm } from './lib/confirm.mjs';

const REPO = path.resolve(import.meta.dirname, '..');
const DESKTOP = path.join(REPO, 'ui', 'desktop');
const require = createRequire(path.join(DESKTOP, 'package.json'));
const { chromium } = require('playwright');
const pkg = JSON.parse(fs.readFileSync(path.join(DESKTOP, 'package.json'), 'utf8'));
const args = process.argv.slice(2);
const setupArg = args.indexOf('--setup');
const SETUP = path.resolve(setupArg >= 0 ? args[setupArg + 1] : path.join(DESKTOP, 'out', 'release', `${pkg.productName}-${pkg.version}-win32-x64-setup.exe`));
const INSTALL_DIR = path.join(process.env.LOCALAPPDATA, 'Programs', 'Skein');
const EXE = path.join(INSTALL_DIR, 'Skein.exe');
const USER_DATA = path.join(process.env.APPDATA, 'Skein');
const ASIDE = path.join(process.env.APPDATA, 'Skein.s19-clean-profile-aside');
const SHOTS = path.join(REPO, 'docs', 'shots');
/** Test value for the local mock endpoint only; it must not stay in the vault after the run. */
const MOCK_KEY = 'sk-s19-clean-profile-mock-key';

const log = (...a) => console.log('[CLEAN-PROFILE]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function poll(fn, { timeoutMs = 30000, intervalMs = 200, label = 'condition' } = {}) {
  const end = Date.now() + timeoutMs;
  let last;
  while (Date.now() < end) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (err) {
      last = err;
    }
    await sleep(intervalMs);
  }
  throw new Error(`timeout waiting for ${label}${last ? `: ${last.message}` : ''}`);
}

function ps(command) {
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `${command}; exit 0`], { encoding: 'utf8', windowsHide: true }).trim();
}

const skeinPids = () =>
  ps(`Get-CimInstance Win32_Process -Filter "Name='Skein.exe' or Name='goose.exe'" | ForEach-Object { $_.ProcessId }`)
    .split(/\r?\n/)
    .filter(Boolean);

async function freePort() {
  const srv = net.createServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  await new Promise((r) => srv.close(r));
  return port;
}

function startMock() {
  const stats = { chat: 0 };
  const server = http.createServer((req, res) => {
    const url = (req.url || '').split('?')[0];
    if (req.method === 'GET' && url === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 's19-clean-mock' }] }));
      return;
    }
    if (req.method !== 'POST' || url !== '/v1/chat/completions') {
      res.writeHead(404).end();
      return;
    }
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      stats.chat += 1;
      if (body.stream === false) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: 'x', object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: 'Clean profile task' }, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const chunk = (o) => res.write(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', model: 's19-clean-mock', created: 1796000000, ...o })}\n\n`);
      chunk({ choices: [{ index: 0, delta: { role: 'assistant', content: 'S19_CLEAN_OK the task ran on a clean profile.' }, finish_reason: 'stop' }] });
      chunk({ choices: [], usage: { prompt_tokens: 40, completion_tokens: 9, total_tokens: 49 } });
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, stats, baseUrl: `http://127.0.0.1:${server.address().port}/v1` })));
}

/** rel path -> size, for the before/after comparison of the user's own data. */
function fileList(root) {
  const out = new Map();
  const walk = (d) => {
    for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else out.set(path.relative(root, full), fs.statSync(full).size);
    }
  };
  walk(root);
  return out;
}

function nsisUninstallerRunning() {
  return ps(`Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(Un_[A-Z]|Uninstall Skein)\.exe$' } | ForEach-Object { $_.ProcessId }`).length > 0;
}

let movedAside = false;
function restoreUserData() {
  if (!movedAside) return;
  // Only the data this run created is removed, and only while the user's own copy is safe aside.
  if (fs.existsSync(ASIDE)) {
    fs.rmSync(USER_DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    fs.renameSync(ASIDE, USER_DATA);
  }
  movedAside = false;
  log(`%APPDATA%\\Skein restored`);
}
process.on('exit', () => {
  try {
    restoreUserData();
  } catch (err) {
    console.error(`[CLEAN-PROFILE] RESTORE FAILED: user data is at ${ASIDE}: ${err.message}`);
  }
});
process.on('SIGINT', () => process.exit(130));

async function main() {
  const shortcutHygiene = startShortcutHygiene('CLEAN-PROFILE');
  assert.ok(fs.existsSync(SETUP), `installer not found: ${SETUP}`);
  assert.equal(skeinPids().length, 0, 'Skein.exe / goose.exe must not run');
  assert.ok(!fs.existsSync(EXE), `Skein is already installed at ${INSTALL_DIR}; this check installs and uninstalls its own copy`);
  assert.ok(!fs.existsSync(ASIDE), `${ASIDE} exists from an interrupted run: move it back to ${USER_DATA} first`);
  const devShortcuts = [...snapshotShortcuts(SHORTCUT_DIRS).values()].filter((f) => /^electron\.lnk$/i.test(path.basename(f)));
  assert.deepEqual(devShortcuts, [], 'no dev Electron.lnk before the run');

  const report = { setup: path.basename(SETUP), steps: [] };
  const step = (name, detail = '') => {
    report.steps.push(`${name}${detail ? `: ${detail}` : ''}`);
    log(`ok ${name}${detail ? ` — ${detail}` : ''}`);
  };

  const hadUserData = fs.existsSync(USER_DATA);
  const userFilesBefore = hadUserData ? fileList(USER_DATA) : new Map();
  if (hadUserData) {
    fs.renameSync(USER_DATA, ASIDE);
    movedAside = true;
    step('user data moved aside', `${USER_DATA} → ${path.basename(ASIDE)}`);
  }
  const mock = await startMock();
  let browser;
  try {
    execFileSync(SETUP, ['/S'], { windowsHide: true });
    await poll(() => fs.existsSync(EXE), { timeoutMs: 120000, label: 'Skein.exe installed' });
    assert.equal(fs.existsSync(path.join(INSTALL_DIR, 'resources', 'bin', 'node-launchers.test.ts')), false, 'no test file in the install (S19-D)');
    step('silent install', INSTALL_DIR);

    const port = await freePort();
    const child = spawn(EXE, [], { env: { ...process.env, ENABLE_PLAYWRIGHT: '1', PLAYWRIGHT_DEBUG_PORT: String(port), GOOSE_PATH_ROOT: '' }, detached: true, stdio: 'ignore' });
    child.unref();
    browser = await poll(() => chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null), { timeoutMs: 30000, intervalMs: 100, label: 'CDP endpoint' });
    const page = await poll(
      async () => browser.contexts().flatMap((c) => c.pages()).find((p) => /\/index\.html/.test(p.url()) && !/surface=/.test(p.url())),
      { timeoutMs: 30000, label: 'main window' },
    );
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 30000 });
    const status = await poll(async () => {
      const s = await page.evaluate(() => window.qoder.engine.getStatus());
      return s.running ? s : null;
    }, { label: 'goose running' });
    assert.ok(String(status.dataRoot).toLowerCase().startsWith(USER_DATA.toLowerCase()), `data root under %APPDATA%\\Skein: ${status.dataRoot}`);
    step('first run', `goose running, data root ${status.dataRoot}`);

    const models = await page.evaluate(() => window.qoder.models.list());
    assert.equal(models.providers.length, 0, 'no models on a clean profile');
    assert.equal(await page.locator('[data-testid^="sidebar-task-"]').count(), 0, 'no tasks in the sidebar');
    assert.ok(await page.locator('[data-testid="composer-add-model"]').isVisible(), 'composer offers Add model');
    await page.screenshot({ path: path.join(SHOTS, 'S19-02-clean-profile-home.png') });
    step('home screen', 'no tasks, no models, composer shows Add model');

    await page.locator('[data-testid="composer-add-model"]').click();
    const modal = page.locator('[data-testid="add-model-modal"]');
    await modal.waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(await modal.locator('[data-testid="add-model-api-key"]').getAttribute('type'), 'password', 'API key field masked');
    await page.screenshot({ path: path.join(SHOTS, 'S19-03-clean-profile-add-model.png') });
    await modal.locator('button.titlebar-icon-btn').first().click();
    await modal.waitFor({ state: 'hidden', timeout: 5000 });
    step('Add model dialog', 'opens from the composer, key field masked, closes');

    await openSettingsModels(page);
    await page.locator('[data-testid="models-empty"]').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('[data-testid="settings-nav-archived"]').click();
    await page.locator('[data-testid="archived-empty"]').waitFor({ state: 'visible', timeout: 5000 });
    await page.screenshot({ path: path.join(SHOTS, 'S19-04-clean-profile-empty-states.png') });
    const plugins = await page.evaluate(() => window.qoder.plugins.snapshot());
    const installed = plugins.plugins.filter((p) => p.registered || p.enabled);
    assert.deepEqual(installed.map((p) => p.id), [], 'no installed or enabled plugins on a clean profile');
    const hooks = await page.evaluate(() => window.qoder.hooks.snapshot());
    assert.equal(hooks.recent.length, 0, 'empty hooks journal');
    await page.locator('aside button', { hasText: 'Back to app' }).click();
    step('empty states', `Models, Archived, hooks journal; plugins: none installed${plugins.plugins.length ? ` (listed, not installed: ${plugins.plugins.map((p) => p.id).join(', ')})` : ''}`);

    await page.locator('aside button', { hasText: 'New Task' }).filter({ has: page.locator('.sidebar-nav-label') }).click();
    const added = await addModelViaUi(page, { baseUrl: mock.baseUrl, apiKey: MOCK_KEY });
    const back = page.locator('aside button', { hasText: 'Back to app' });
    if (await back.isVisible().catch(() => false)) await back.click();
    await page.locator('aside button', { hasText: 'New Task' }).filter({ has: page.locator('.sidebar-nav-label') }).click();
    await page.locator('[data-testid="composer-drop-zone"] textarea').fill('Say S19_CLEAN_OK');
    await page.locator('[data-testid="composer-drop-zone"] button:is([aria-label="Send"], [aria-label="Send message"])').click();
    await poll(async () => (await page.locator('.main-surface').getByText('S19_CLEAN_OK the task ran').count()) > 0, { timeoutMs: 60000, label: 'mock reply' });
    assert.equal(await page.locator('[data-testid^="sidebar-task-"]').count(), 1, 'one task in the sidebar');
    await page.screenshot({ path: path.join(SHOTS, 'S19-05-clean-profile-task.png') });
    step('task through a mock model', `model ${added.modelId} added via Add model; ${mock.stats.chat} mock requests`);

    await openSettingsModels(page);
    await clickAndConfirm(page, page.locator('[data-testid="models-row"]').first().locator('[data-testid="models-row-delete"]'));
    await page.locator('[data-testid="models-empty"]').waitFor({ state: 'visible', timeout: 10000 });
    step('mock model deleted');
    assert.deepEqual(errors, [], `no console errors: ${errors.join('\n')}`);

    await page.locator('.titlebar .window-controls button[aria-label="Close"], .titlebar .window-controls button[aria-label="Close window"]').click().catch(() => undefined);
    await poll(() => skeinPids().length === 0, { timeoutMs: 20000, label: 'Skein.exe and goose.exe gone' });
    await browser.close().catch(() => undefined);
    browser = null;
    step('clean exit');

    const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : []);
    const leaks = walk(USER_DATA).filter((f) => fs.statSync(f).size < 64 * 1024 * 1024 && fs.readFileSync(f).includes(Buffer.from(MOCK_KEY)));
    assert.deepEqual(leaks, [], 'mock key not left in plain text');
    step('no key in plain text', `${walk(USER_DATA).length} files scanned`);
  } finally {
    await browser?.close().catch(() => undefined);
    for (const pid of skeinPids()) {
      try {
        process.kill(Number(pid));
      } catch {
        // already gone
      }
    }
    mock.server.closeAllConnections?.();
    await new Promise((r) => mock.server.close(r));
    if (fs.existsSync(INSTALL_DIR)) {
      const uninst = fs.readdirSync(INSTALL_DIR).find((f) => /^Uninstall .*\.exe$/i.test(f));
      if (uninst) {
        execFileSync(path.join(INSTALL_DIR, uninst), ['/S'], { windowsHide: true });
        await poll(() => !fs.existsSync(EXE), { timeoutMs: 120000, label: 'Skein.exe removed' }).catch(() => undefined);
        // The NSIS uninstaller re-runs itself from %TEMP% (Un_A.exe) and returns at once: wait for it to finish
        // before the user's data goes back.
        await poll(() => !nsisUninstallerRunning(), { timeoutMs: 120000, label: 'uninstaller finished' }).catch(() => undefined);
      }
    }
    await sleep(1500);
    if (hadUserData) restoreUserData();
    else fs.rmSync(USER_DATA, { recursive: true, force: true });
  }
  assert.ok(!fs.existsSync(EXE), 'uninstalled');
  if (hadUserData) {
    const after = fileList(USER_DATA);
    const missing = [...userFilesBefore.keys()].filter((k) => !after.has(k));
    const added = [...after.keys()].filter((k) => !userFilesBefore.has(k));
    const resized = [...userFilesBefore.keys()].filter((k) => after.has(k) && after.get(k) !== userFilesBefore.get(k));
    report.userData = { before: userFilesBefore.size, after: after.size, missing, added, resized };
    log(`user data: ${userFilesBefore.size} files before, ${after.size} after; missing ${missing.length}, added ${added.length}, resized ${resized.length}`);
    for (const k of [...missing, ...added, ...resized].slice(0, 40)) log(`  ${missing.includes(k) ? '-' : added.includes(k) ? '+' : '~'} ${k}`);
    assert.deepEqual(missing, [], 'every file of the user data is back');
    assert.deepEqual(added, [], 'nothing from the run is left in the user data');
  }
  step('uninstalled; user data back in place', hadUserData ? USER_DATA : 'there was none');
  report.shortcutHygiene = shortcutHygiene.check();
  log(`ALL ${report.steps.length} STEPS PASSED`);
}

main().catch((err) => {
  console.error('[CLEAN-PROFILE] FAILED:', err);
  process.exitCode = 1;
});
