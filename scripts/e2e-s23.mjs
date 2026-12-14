// S23 E2E: Browser Companion side panel (mock bridge) + Skein Settings → Computer use screenshots.
// Usage: node scripts/e2e-s23.mjs [--ui-only]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const REPO = path.resolve(import.meta.dirname, '..');
const DESKTOP = path.join(REPO, 'ui', 'desktop');
const SHOTS = path.join(REPO, 'docs', 'shots');
const DIST = path.join(DESKTOP, 'resources', 'browser-companion', 'dist');
const { chromium, _electron: electron } = require(path.join(REPO, 'ui', 'node_modules', '@playwright', 'test'));

const log = (...args) => console.log('[S23-E2E]', ...args);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ONLY_UI = process.argv.includes('--ui-only');

async function poll(fn, { timeoutMs = 20000, intervalMs = 100, label = 'condition' } = {}) {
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

function buildExtension() {
  execFileSync(process.execPath, [path.join(REPO, 'scripts', 'build-browser-companion.mjs')], { stdio: 'inherit' });
}

async function shot(page, name) {
  const file = path.join(SHOTS, name);
  await page.screenshot({ path: file });
  assert.ok(fs.existsSync(file), `${name} screenshot should exist`);
  log('shot', name);
}

async function runSidepanel() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--allow-file-access-from-files'] });
  const context = await browser.newContext({
    viewport: { width: 400, height: 840 },
    deviceScaleFactor: 2,
    colorScheme: 'light',
    locale: 'en-US',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  const url = pathToFileURL(path.join(DIST, 'sidepanel.html')).href + '?e2e=1';
  await page.goto(url);
  await page.locator('[data-testid="connector-status"][data-state="connected"]').waitFor({ timeout: 5000 });
  assert.match(await page.locator('[data-testid="connector-status"]').innerText(), /Skein: connected/i);
  assert.equal(await page.locator('#contextTitle').innerText(), 'Example Domain');
  assert.equal(await page.locator('[data-testid="model-select"] option').count(), 2);

  // S23-01: chat answer about the current page.
  await page.locator('[data-testid="composer"]').fill('What is on this page?');
  await page.locator('[data-testid="send"]').click();
  await poll(async () => /Example Domain/.test(await page.locator('[data-testid="msg-assistant"]').last().innerText()), { label: 'assistant answer' });
  await poll(async () => !(await page.locator('[data-testid="stop"]').isVisible()), { label: 'reply finished' });
  await shot(page, 'S23-01-panel-page.png');

  // S23-02: open tabs context.
  await page.locator('[data-testid="open-tabs"]').click();
  await page.locator('[data-testid="tabs-list"] [data-testid="tab-row"]').first().waitFor({ timeout: 5000 });
  assert.equal(await page.locator('[data-testid="tabs-list"] [data-testid="tab-row"]').count(), 3);
  await shot(page, 'S23-02-tab-context.png');
  await page.locator('[data-close="tabs"]').click();

  // S23-03: Ask about selection.
  assert.ok(await page.locator('[data-testid="selection-chip"]').isVisible());
  await page.locator('[data-testid="ask-selection"]').click();
  assert.match(await page.locator('[data-testid="composer"]').inputValue(), /Explain this selection/);
  await shot(page, 'S23-03-ask-selection.png');
  await page.locator('[data-testid="composer"]').fill('');

  // S23-04: web search with sources.
  await page.locator('[data-testid="composer"]').fill('search news about this topic');
  await page.locator('[data-testid="send"]').click();
  await poll(async () => (await page.locator('[data-testid="source-chip"]').count()) >= 2, { label: 'sources chips' });
  await poll(async () => !(await page.locator('[data-testid="stop"]').isVisible()), { label: 'search reply finished' });
  await shot(page, 'S23-04-web-search-sources.png');

  // S23-05: clicking a source opens the result tab.
  await page.locator('[data-testid="source-chip"]').first().click();
  await poll(async () => /example\.com\/result/.test(await page.locator('#contextMeta').innerText()), { label: 'result opened' });
  await shot(page, 'S23-05-open-result.png');

  // S23-06: dangerous action confirmation.
  await page.locator('[data-testid="new-chat"]').click();
  await page.evaluate(() => {
    window.__skein.showConfirm({
      id: 'confirm-demo',
      kind: 'dangerous-action',
      title: 'Submit this form?',
      description: 'The page will send the form and its contents, possibly including personal data.\nClick Submit order',
      confirmLabel: 'Allow once',
      cancelLabel: 'Cancel',
      origin: 'https://shop.example.com',
      expiresAt: Date.now() + 60000,
    });
  });
  await page.locator('[data-testid="confirm-allow"]').waitFor({ timeout: 3000 });
  await shot(page, 'S23-06-action-confirm.png');
  await page.locator('[data-testid="confirm-cancel"]').click();
  assert.ok(!(await page.locator('[data-testid="modal-root"]').evaluate((el) => el.classList.contains('open'))));

  // S23-07: site allowlist + permission dialog.
  await page.locator('[data-testid="open-settings"]').click();
  await page.locator('[data-testid="sites-list"] [data-testid="site-row"]').first().waitFor({ timeout: 3000 });
  assert.equal(await page.locator('[data-testid="sites-list"] [data-testid="site-row"]').count(), 2);
  await page.locator('[data-testid="sites-list"]').scrollIntoViewIfNeeded();
  await shot(page, 'S23-07-site-allowlist.png');
  await page.locator('[data-close="settings"]').click();
  await page.evaluate(() => {
    window.__skein.showPermission({
      id: 'perm-demo',
      origin: 'https://news.example.org',
      title: 'Allow Skein on https://news.example.org?',
      description: 'Skein will read and act on this page (click, type, scroll). You can allow once, always, or deny.',
      allowLabel: 'Allow once',
      allowAlwaysLabel: 'Always allow',
      denyLabel: 'Deny',
      readOnlyLabel: 'Read only',
      expiresAt: Date.now() + 60000,
    });
  });
  await page.locator('[data-testid="permission-always"]').waitFor({ timeout: 3000 });
  await shot(page, 'S23-07b-site-permission.png');
  await page.locator('[data-testid="permission-deny"]').click();

  // S23-08: Action Log.
  await page.locator('[data-testid="open-log"]').click();
  await page.locator('[data-testid="log-entry"]').first().waitFor({ timeout: 3000 });
  assert.equal(await page.locator('[data-testid="log-entry"]').count(), 2);
  await shot(page, 'S23-08-action-log.png');
  await page.locator('[data-close="log"]').click();

  // S23-10: Stop aborts the stream and leaves a stopped answer.
  await page.locator('[data-testid="new-chat"]').click();
  await page.locator('[data-testid="composer"]').fill('What is on this page?');
  await page.locator('[data-testid="send"]').click();
  await page.locator('[data-testid="stop"]').waitFor({ state: 'visible', timeout: 3000 });
  await sleep(40);
  await page.locator('[data-testid="stop"]').click();
  await poll(async () => /Stopped/.test(await page.locator('[data-testid="msg-assistant"]').last().innerText()), { label: 'stopped message' });
  await sleep(300);
  const stoppedText = await page.locator('[data-testid="msg-assistant"]').last().innerText();
  assert.match(stoppedText, /Stopped/);
  await shot(page, 'S23-10-stop.png');

  // RU locale smoke + mobile-ish width smoke.
  await page.locator('[data-testid="open-settings"]').click();
  await page.locator('[data-testid="language"]').selectOption('ru');
  await page.locator('[data-close="settings"]').click();
  assert.match(await page.locator('[data-testid="connector-status"]').innerText(), /Skein: подключено/);
  assert.match(await page.locator('[data-testid="composer"]').getAttribute('placeholder'), /Спросите/);
  await page.locator('[data-testid="open-settings"]').click();
  await page.locator('[data-testid="language"]').selectOption('en');

  // Dark theme follows prefers-color-scheme.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.locator('[data-close="settings"]').click();
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  assert.notEqual(bg, 'rgb(247, 248, 251)');
  await page.emulateMedia({ colorScheme: 'light' });

  assert.deepEqual(errors, [], `no console/page errors: ${errors.join('; ')}`);
  await browser.close();
  log('side panel scenarios PASS (12 checks, 9 screenshots)');
}

async function runContentScript() {
  const html = `<!doctype html><html><head><title>Skein test page</title></head><body>
    <main><h1>Skein test page</h1>
    <p id="para">This paragraph is for selection tests. Select me please.</p>
    <a id="more" href="/more">More info</a>
    <form id="form"><label for="name">Name</label><input id="name" name="name" />
    <label for="pass">Password</label><input id="pass" type="password" />
    <label for="choice">Choice</label><select id="choice"><option value="a">Alpha</option><option value="b">Beta</option></select>
    <button id="submit" type="submit">Submit order</button></form>
    <div id="clicked"></div>
    <div style="height:2000px"></div></main>
    <script>document.getElementById('more').addEventListener('click', (e) => { e.preventDefault(); document.getElementById('clicked').textContent = 'more-clicked'; });
    document.getElementById('form').addEventListener('submit', (e) => { e.preventDefault(); document.getElementById('clicked').textContent = 'submitted:' + document.getElementById('name').value; });</script>
  </body></html>`;
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--allow-file-access-from-files'] });
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  await page.addInitScript(() => {
    window.chrome = { runtime: { onMessage: { addListener: (fn) => { window.__skeinListener = fn; } } } };
  });
  try {
    await page.goto(`http://127.0.0.1:${port}/page`);
    await page.addScriptTag({ path: path.join(DIST, 'content.js') });
    await page.waitForFunction(() => typeof window.__skeinListener === 'function');
    const send = (type, params = {}) =>
      page.evaluate(
        ([t, p]) =>
          new Promise((resolve) => {
            window.__skeinListener({ type: t, params: p }, null, resolve);
          }),
        [type, params],
      );
    const ctx = await send('page/context');
    assert.equal(ctx.ok, true);
    assert.equal(ctx.title, 'Skein test page');
    assert.match(ctx.text, /Skein test page/);
    assert.match(ctx.markdown, /# Skein test page/);
    assert.ok(ctx.links.some((l) => l.text === 'More info' && /\/more$/.test(l.url)));
    assert.equal(ctx.selection, '');

    // Selection survives into context.
    await page.evaluate(() => {
      const range = document.createRange();
      range.selectNodeContents(document.getElementById('para'));
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    });
    const withSel = await send('page/context');
    assert.match(withSel.selection, /Select me please/);

    const snap = await send('page/snapshot');
    assert.equal(snap.ok, true);
    const submitLine = snap.refs.split('\n').find((l) => l.includes('Submit order'));
    assert.ok(submitLine && /^\[e\d+\] button/.test(submitLine), `snapshot lists the submit button: ${snap.refs}`);
    assert.ok(snap.refs.split('\n').some((l) => l.includes('password field, value hidden')));

    const more = await send('page/inspect', { text: 'More info' });
    assert.equal(more.ok, true);
    assert.equal(more.label, 'More info');
    assert.equal(more.formSubmit, false);
    const submit = await send('page/inspect', { selector: '#submit' });
    assert.equal(submit.formSubmit, true);
    const pass = await send('page/inspect', { selector: '#pass' });
    assert.equal(pass.passwordField, true);
    assert.equal('value' in pass, false, 'password value is never sent');

    const clicked = await send('page/click', { text: 'More info' });
    assert.equal(clicked.ok, true);
    assert.equal(await page.locator('#clicked').innerText(), 'more-clicked');

    const typed = await send('page/type', { selector: '#name', text: 'Skein' });
    assert.equal(typed.ok, true);
    assert.equal(await page.locator('#name').inputValue(), 'Skein');
    const typedPass = await send('page/type', { selector: '#pass', text: 'hunter2' });
    assert.equal(typedPass.ok, true);
    assert.equal(await page.locator('#pass').inputValue(), 'hunter2');
    assert.equal(JSON.stringify(typedPass).includes('hunter2'), false, 'typed password is not echoed back');

    const selected = await send('page/select', { selector: '#choice', value: 'b' });
    assert.equal(selected.ok, true);
    assert.equal(await page.locator('#choice').inputValue(), 'b');

    const scrolled = await send('page/scroll', { deltaY: 800 });
    assert.equal(scrolled.ok, true);
    assert.ok((await page.evaluate(() => window.scrollY)) > 0);

    const missing = await send('page/click', { selector: '#does-not-exist' });
    assert.equal(missing.ok, false);
    assert.match(missing.error, /not found/i);
    log('content script scenarios PASS (refs, context, selection, inspect, click, type, select, scroll, guards)');
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

async function runSettings() {
  const tmp = path.join(REPO, '.tmp-e2e-s23', `run-${Date.now()}`);
  const gooseRoot = path.join(tmp, 'goose-root');
  const userData = path.join(tmp, 'user-data');
  fs.mkdirSync(tmp, { recursive: true });
  const gooseBinary = process.env.GOOSE_BINARY?.trim() || path.join(os.homedir(), '.local', 'bin', 'goose.exe');
  const electronExecutable = require(path.join(REPO, 'ui', 'node_modules', 'electron'));
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.QODER_E2E_MOCK_URL;
  delete env.QODER_E2E_MCP_SERVERS;
  delete env.QODER_E2E_FAULTS;
  Object.assign(env, {
    GOOSE_PATH_ROOT: gooseRoot,
    GOOSE_DISABLE_KEYRING: '1',
    QODER_USER_DATA_DIR: userData,
    GOOSE_BINARY: gooseBinary,
    QODER_E2E: '1',
    SKEIN_E2E_SAFE_DEFAULTS: '1',
    QODER_SHOTS_DIR: SHOTS,
  });
  const app = await electron.launch({
    executablePath: electronExecutable,
    args: [DESKTOP, `--user-data-dir=${userData}`],
    env,
    timeout: 45000,
  });
  const errors = [];
  const page = await poll(
    async () => {
      for (const w of app.windows()) {
        const u = w.url();
        if (u && !u.startsWith('devtools://') && !u.includes('surface=')) return w;
      }
      return null;
    },
    { timeoutMs: 30000, label: 'main window' },
  );
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  await page.waitForLoadState('domcontentloaded');
  await page.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 30000 });

  // Open Settings → Computer use.
  await page.keyboard.press('Escape').catch(() => undefined);
  await page.locator('button[aria-label="Profile & Settings"]').click();
  await page.locator('.menu-popup button', { hasText: 'Settings' }).click();
  await page.locator('[data-testid="settings-nav-computerUse"]').click();
  await page.locator('[data-testid="connector-settings-section"]').waitFor({ state: 'visible', timeout: 10000 });

  // Enable the bridge (no native host install here: HKCU is only touched by the explicit install button / manual smoke).
  await page.locator('[data-testid="connector-enabled-toggle"]').click();
  await poll(async () => (await page.locator('[data-testid="connector-status"]').getAttribute('data-running')) === 'true', { timeoutMs: 15000, label: 'bridge running' });
  assert.ok((await page.locator('[data-testid="connector-bridge-status"]').innerText()).includes('127.0.0.1:'));
  await page.locator('[data-testid="connector-generate-code"]').click();
  await poll(async () => /^\d{6}$/.test(await page.locator('[data-testid="connector-pairing-code"]').getAttribute('data-code')), { label: 'pairing code' });
  const code = await page.locator('[data-testid="connector-pairing-code"]').getAttribute('data-code');
  assert.match(code, /^\d{6}$/);
  await shot(page, 'S23-09-pairing-settings.png');

  // Native host registration round-trip in HKCU (Chrome + Edge), then restore the original state.
  const regKey = 'HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.skein.connector';
  const regHas = () => {
    try {
      execFileSync('reg.exe', ['query', regKey, '/ve'], { stdio: 'ignore', windowsHide: true });
      return true;
    } catch {
      return false;
    }
  };
  const hadHostBefore = regHas();
  try {
    await page.locator('[data-testid="connector-install-host"]').click();
    await poll(async () => (await page.locator('[data-testid="connector-status"]').getAttribute('data-installed')) === 'true', { timeoutMs: 15000, label: 'native host installed' });
    assert.equal(regHas(), true, 'Chrome native messaging registry key is present after Install');
    const installedStatus = await page.evaluate(() => window.qoder.browserConnector.getStatus());
    assert.ok(installedStatus.nativeHost.manifestPath && fs.existsSync(installedStatus.nativeHost.manifestPath), 'host manifest written under the Skein data folder');
    assert.deepEqual(JSON.parse(fs.readFileSync(installedStatus.nativeHost.manifestPath, 'utf8')).allowed_origins, ['chrome-extension://lldoiaahbkbnbpnmiomjcnjknnhnicgj/']);
    await page.locator('[data-testid="connector-main-card"]').scrollIntoViewIfNeeded();
    await shot(page, 'S23-09b-native-host-installed.png');
  } finally {
    await page.locator('[data-testid="connector-remove-host"]').click().catch(() => undefined);
    await poll(async () => (await page.locator('[data-testid="connector-status"]').getAttribute('data-installed')) === 'false', { timeoutMs: 15000, label: 'native host removed' });
    assert.equal(regHas(), false, 'registry key removed by Remove native host');
    if (hadHostBefore) await page.locator('[data-testid="connector-install-host"]').click().catch(() => undefined);
  }

  // Site permissions and Action Log render from real IPC state; seed via the same public API the panel uses.
  const status = await page.evaluate(async () => {
    await window.qoder.browserConnector.setSite('https://example.com', 'allow', false);
    await window.qoder.browserConnector.setSite('https://news.ycombinator.com', 'allow', true);
    return window.qoder.browserConnector.getStatus();
  });
  assert.equal(status.sitePermissions.length, 2);
  assert.equal(status.running, true);
  await page.locator('[data-testid="connector-sites"]').scrollIntoViewIfNeeded();
  await shot(page, 'S23-11-settings-sites.png');
  await page.locator('[data-testid="connector-action-log"]').scrollIntoViewIfNeeded();
  await shot(page, 'S23-12-settings-connector.png');

  // Revoke rotates the token and clears instances/code.
  await page.locator('[data-testid="connector-revoke"]').click();
  await page.locator('[data-testid="confirm-ok"]').click();
  await poll(async () => (await page.locator('[data-testid="connector-pairing-code"]').getAttribute('data-code')) === '', { label: 'revoked code cleared' });

  // Toggle off stops the bridge.
  await page.locator('[data-testid="connector-enabled-toggle"]').click();
  await poll(async () => (await page.locator('[data-testid="connector-status"]').getAttribute('data-running')) === 'false', { timeoutMs: 10000, label: 'bridge stopped' });

  // Bridge token persisted in the temp profile only; no key material printed.
  assert.deepEqual(errors, [], `no console/page errors in settings: ${errors.join('; ')}`);
  await app.close().catch(() => undefined);
  log('settings connector scenarios PASS');
}

buildExtension();
await runSidepanel();
await runContentScript();
if (!ONLY_UI) {
  try {
    await runSettings();
  } catch (err) {
    log('settings capture failed:', err.message);
    throw err;
  }
}
log('ALL PASS');
