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
  await sleep(220);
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

  // Panel v2: bee-dark empty state + scope chips from the mock bridge.
  assert.ok(await page.locator('[data-testid="scope-tabs"]').isVisible());
  assert.equal(await page.locator('[data-testid="scope-tab-chip"]').count(), 2);
  assert.equal(await page.locator('[data-testid="scope-tab-chip"][data-tab-id="1"]').getAttribute('data-active'), 'true');
  assert.equal(await page.locator('[data-testid="scope-tab-chip"][data-tab-id="2"]').getAttribute('data-active'), 'false');
  await shot(page, 'S23-13-panel-v2-empty.png');

  // S23-01: chat answer about the current page (serif answer + tool rows + user bubble).
  await page.locator('[data-testid="composer"]').fill('What is on this page?');
  await page.locator('[data-testid="send"]').click();
  await poll(async () => /Example Domain/.test(await page.locator('[data-testid="msg-assistant"]').last().innerText()), { label: 'assistant answer' });
  await poll(async () => !(await page.locator('[data-testid="stop"]').isVisible()), { label: 'reply finished' });
  assert.ok((await page.locator('[data-testid="tool-pill"]').count()) >= 2, 'tool steps render as mono rows');
  await shot(page, 'S23-01-panel-page.png');
  await shot(page, 'S23-13-panel-v2-chat.png');

  // S23-02: open tabs context.
  await page.locator('[data-testid="open-tabs"]').click();
  await page.locator('[data-testid="tabs-list"] [data-testid="tab-row"]').first().waitFor({ timeout: 5000 });
  assert.equal(await page.locator('[data-testid="tabs-list"] [data-testid="tab-row"]').count(), 3);
  assert.equal(await page.locator('[data-testid="tabs-list"] [data-testid="tab-scope-add"]').count(), 1, 'MDN tab is outside the group and offers Group');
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

  // S23-05: clicking a source opens the result tab (and joins the scope).
  await page.locator('[data-testid="source-chip"]').first().click();
  await poll(async () => /example\.com\/result/.test(await page.locator('#contextMeta').innerText()), { label: 'result opened' });
  await shot(page, 'S23-05-open-result.png');
  await poll(async () => (await page.locator('[data-testid="scope-tab-chip"]').count()) === 3, { label: 'opened source joins scope chips' });

  // B2: scope chips activate tabs, × ungroups, tabs sheet Group adds back, ＋ opens the tabs sheet.
  await page.locator('[data-testid="scope-tab-chip"][data-tab-id="2"]').click();
  await poll(async () => (await page.locator('#contextTitle').innerText()) === 'Hacker News', { label: 'chip activates Hacker News' });
  assert.equal(await page.locator('[data-testid="scope-tab-chip"][data-tab-id="2"]').getAttribute('data-active'), 'true');
  assert.equal(await page.locator('[data-testid="scope-tab-chip"][data-tab-id="9"]').getAttribute('data-active'), 'false');
  const chip2 = page.locator('[data-testid="scope-tab-chip"][data-tab-id="2"]');
  await chip2.hover();
  await chip2.locator('[data-scope-remove]').click();
  await poll(async () => (await page.locator('[data-testid="scope-tab-chip"]').count()) === 2, { label: 'scope × removes chip' });
  assert.equal(await page.locator('[data-testid="scope-tab-chip"][data-tab-id="2"]').count(), 0);
  await page.locator('[data-testid="scope-add-tab"]').click();
  await page.locator('#tabsSheet.open').waitFor({ timeout: 3000 });
  await page.locator('[data-open-tab="1"]').click();
  await poll(async () => (await page.locator('#contextTitle').innerText()) === 'Example Domain', { label: 'tabs sheet opens Example Domain' });
  await page.locator('[data-testid="open-tabs"]').click();
  await page.locator('[data-testid="tabs-list"] [data-testid="tab-row"]').first().waitFor({ timeout: 3000 });
  const row2 = page.locator('[data-testid="tabs-list"] [data-testid="tab-row"][data-tab-id="2"]');
  await row2.locator('[data-testid="tab-scope-add"]').click();
  await poll(async () => (await page.locator('[data-testid="scope-tab-chip"]').count()) === 3, { label: 'tabs sheet Group adds chip back' });
  await page.locator('[data-close="tabs"]').click();
  assert.ok(await page.locator('[data-testid="selection-chip"]').isVisible(), 'Example Domain selection restored');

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

  // S23-07: settings sheet top + scope toggle + site allowlist + permission dialog.
  await page.locator('[data-testid="open-settings"]').click();
  await page.locator('#settingsSheet.open').waitFor({ timeout: 3000 });
  await shot(page, 'S23-13-panel-v2-settings.png');
  assert.equal(await page.locator('[data-testid="scope-group-toggle"]').isChecked(), true, 'Group tabs toggle defaults ON');
  await page.locator('[data-testid="scope-group-toggle"]').click();
  await poll(async () => (await page.evaluate(() => window.__skein.state.scopeGrouping)) === false, { label: 'toggle off stored' });
  await page.locator('[data-testid="scope-group-toggle"]').click();
  await poll(async () => (await page.evaluate(() => window.__skein.state.scopeGrouping)) === true, { label: 'toggle on stored' });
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
  await shot(page, 'S23-13-panel-v2-modal.png');
  await page.locator('[data-testid="permission-deny"]').click();

  // S23-08: Action Log.
  await page.locator('[data-testid="open-log"]').click();
  await page.locator('[data-testid="log-entry"]').first().waitFor({ timeout: 3000 });
  assert.equal(await page.locator('[data-testid="log-entry"]').count(), 2);
  await shot(page, 'S23-08-action-log.png');
  await shot(page, 'S23-13-panel-v2-log.png');
  await page.locator('[data-close="log"]').click();

  // G4: Auto mode task card (running step with Stop, then Done) and back to Ask.
  await page.locator('[data-testid="new-chat"]').click();
  await page.locator('[data-testid="mode-toggle"]').click();
  assert.equal(await page.locator('[data-testid="mode-toggle"]').getAttribute('data-mode'), 'auto');
  assert.equal((await page.locator('#modeLabel').innerText()).trim(), 'Auto');
  await page.locator('[data-testid="composer"]').fill('What is on this page?');
  await page.locator('[data-testid="send"]').click();
  await page.locator('[data-testid="task-card"]:not(.hidden)').waitFor({ timeout: 3000 });
  await poll(async () => (await page.locator('[data-testid="task-card"]').getAttribute('data-state')) === 'running', { label: 'task card running' });
  await poll(async () => /Running · (?!connector_)\S/.test(await page.locator('#taskCardMeta').innerText()), { label: 'task card frame shows tool step' });
  assert.ok(await page.locator('[data-testid="task-card-stop"]').isVisible(), 'task card has Stop while running');
  await shot(page, 'S23-13-panel-v2-auto.png');
  await poll(async () => !(await page.locator('[data-testid="stop"]').isVisible()), { label: 'auto reply finished' });
  await poll(async () => (await page.locator('[data-testid="task-card"]').getAttribute('data-state')) === 'done', { label: 'task card done' });
  assert.match(await page.locator('#taskCardMeta').innerText(), /Done/);
  await page.locator('[data-testid="mode-toggle"]').click();
  assert.equal(await page.locator('[data-testid="mode-toggle"]').getAttribute('data-mode'), 'ask');
  assert.ok(await page.locator('[data-testid="task-card"]').evaluate((el) => el.classList.contains('hidden')));

  // G6: local chat history sheet (list, switch, delete).
  await page.locator('[data-testid="open-chats"]').click();
  await page.locator('#chatsSheet.open').waitFor({ timeout: 3000 });
  await poll(async () => (await page.locator('[data-testid="chat-row"]').count()) >= 2, { label: 'chat history rows' });
  const chatCountBefore = await page.locator('[data-testid="chat-row"]').count();
  await shot(page, 'S23-13-panel-v2-history.png');
  await page.locator('[data-testid="chat-row"]').last().locator('.chat-delete').click();
  await poll(async () => (await page.locator('[data-testid="chat-row"]').count()) === chatCountBefore - 1, { label: 'chat delete' });
  await page.locator('[data-testid="chat-row"]').first().locator('.chat-open').click();
  await poll(async () => !(await page.locator('#chatsSheet').evaluate((el) => el.classList.contains('open'))), { label: 'chat switch closes sheet' });
  assert.ok((await page.locator('[data-testid="msg-user"]').count()) >= 1, 'switched chat shows messages');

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

  // RU locale smoke + screenshot (empty state in Russian).
  await page.locator('[data-testid="new-chat"]').click();
  await page.locator('[data-testid="open-settings"]').click();
  await page.locator('[data-testid="language"]').selectOption('ru');
  await page.locator('[data-close="settings"]').click();
  assert.match(await page.locator('[data-testid="connector-status"]').innerText(), /Skein: подключено/);
  assert.match(await page.locator('[data-testid="composer"]').getAttribute('placeholder'), /Спросите/);
  assert.match(await page.locator('.empty-title').innerText(), /Что сделаем/);
  await shot(page, 'S23-13-panel-v2-ru.png');

  // Disconnected onboarding + settings pairing fields (EN), then restore connected.
  await page.locator('[data-testid="open-settings"]').click();
  await page.locator('[data-testid="language"]').selectOption('en');
  await page.locator('[data-close="settings"]').click();
  await page.evaluate(() => {
    window.__skein.transport.scopeMap.clear();
    window.__skein.transport.emitScope();
    const s = window.__skein.transport.publicState();
    s.connection = 'pairing';
    window.__skein.applyState(s);
  });
  await page.locator('[data-testid="onboarding-connect"]').waitFor({ state: 'visible', timeout: 3000 });
  assert.ok(await page.locator('[data-testid="onboarding-connect"] button').isVisible());
  assert.ok(!(await page.locator('#suggestions').isVisible()), 'suggestions hide while unpaired');
  await shot(page, 'S23-13-panel-v2-onboarding.png');
  await page.locator('[data-testid="onboarding-connect"] button').click();
  await page.locator('#settingsSheet.open').waitFor({ timeout: 3000 });
  assert.equal(await page.locator('[data-testid="pair-code"]').count(), 1);
  assert.equal(await page.locator('[data-testid="pair-port"]').count(), 1);
  await shot(page, 'S23-13-panel-v2-pairing.png');
  await page.locator('[data-close="settings"]').click();
  await page.evaluate(() => {
    const s = window.__skein.transport.publicState();
    s.connection = 'connected';
    window.__skein.applyState(s);
    window.__skein.transport.scopeMap.set(1, { origin: 'agent' });
    window.__skein.transport.scopeMap.set(2, { origin: 'user' });
    window.__skein.transport.emitScope();
  });
  await page.locator('[data-testid="connector-status"][data-state="connected"]').waitFor({ timeout: 3000 });

  // Width 360px smoke: nothing overflows horizontally, header/context/composer stay inside.
  await page.setViewportSize({ width: 360, height: 800 });
  await sleep(120);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no horizontal overflow at 360px');
  const headerOverlap = await page.evaluate(() => {
    const brand = document.querySelector('.brand').getBoundingClientRect();
    const status = document.getElementById('statusPill').getBoundingClientRect();
    const actions = [...document.querySelectorAll('.topbar > .icon-btn')].map((el) => el.getBoundingClientRect());
    return { statusLeft: status.left, brandRight: brand.right, actionsLeft: Math.min(...actions.map((r) => r.left)), viewport: window.innerWidth };
  });
  assert.ok(headerOverlap.statusLeft >= headerOverlap.brandRight - 1, 'status does not overlap brand at 360px');
  assert.ok(headerOverlap.actionsLeft <= headerOverlap.viewport, 'header actions stay inside viewport at 360px');
  await shot(page, 'S23-13-panel-v2-360.png');
  await page.setViewportSize({ width: 400, height: 840 });

  // Panel stays bee-dark under prefers-color-scheme light and dark.
  for (const scheme of ['dark', 'light']) {
    await page.emulateMedia({ colorScheme: scheme });
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    assert.notEqual(bg, 'rgb(247, 248, 251)');
    assert.equal(bg, 'rgb(16, 17, 14)', `panel stays bee-dark under ${scheme}`);
  }

  assert.deepEqual(errors, [], `no console/page errors: ${errors.join('; ')}`);
  await browser.close();
  log('side panel scenarios PASS (v2, 12 checks, 21 screenshots)');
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
    <div id="hoverbox" tabindex="0" style="width:90px;height:24px">Hover me</div>
    <div id="draggable" draggable="true" style="width:90px;height:24px">Drag me</div>
    <div id="dropzone" style="width:130px;height:30px;border:1px solid #333">Drop here</div>
    <div id="wait-target" style="display:none">Later text</div>
    <table id="data-table"><tr><th>Name</th><th>Role</th></tr><tr><td>Ada</td><td>Engineer</td></tr></table>
    <p id="api-result"></p>
    <div id="clicked"></div>
    <div style="height:2000px"></div></main>
    <script>window.__events = { hover: 0, dblclick: 0, contextmenu: 0, drop: 0, keydown: [] };
    document.getElementById('more').addEventListener('click', (e) => { e.preventDefault(); document.getElementById('clicked').textContent = 'more-clicked'; });
    document.getElementById('form').addEventListener('submit', (e) => { e.preventDefault(); document.getElementById('clicked').textContent = 'submitted:' + document.getElementById('name').value; });
    const hb = document.getElementById('hoverbox');
    hb.addEventListener('mouseover', () => { window.__events.hover += 1; });
    hb.addEventListener('dblclick', () => { window.__events.dblclick += 1; });
    hb.addEventListener('contextmenu', (e) => { e.preventDefault(); window.__events.contextmenu += 1; });
    const dz = document.getElementById('dropzone');
    dz.addEventListener('dragover', (e) => { e.preventDefault(); });
    dz.addEventListener('drop', (e) => { e.preventDefault(); window.__events.drop += 1; });
    document.addEventListener('keydown', (e) => { window.__events.keydown.push(e.key); });</script>
  </body></html>`;
  const server = http.createServer((req, res) => {
    if ((req.url || '').startsWith('/api/ping')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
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
    for (const script of ['agentCursor.js', 'pageInput.js', 'content.js']) await page.addScriptTag({ path: path.join(DIST, script) });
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

    // S23.1 extended actions: hover, double_click, right_click, drag, press_key, scroll_to, wait_for.
    const hover = await send('page/hover', { selector: '#hoverbox' });
    assert.equal(hover.ok, true);
    assert.ok((await page.evaluate(() => window.__events.hover)) >= 1, 'hover fires mouseover');
    const dbl = await send('page/double_click', { selector: '#hoverbox' });
    assert.equal(dbl.ok, true);
    assert.ok((await page.evaluate(() => window.__events.dblclick)) >= 1, 'double_click fires dblclick');
    const rclick = await send('page/right_click', { selector: '#hoverbox' });
    assert.equal(rclick.ok, true);
    assert.equal(rclick.contextMenu, true);
    assert.ok((await page.evaluate(() => window.__events.contextmenu)) >= 1, 'right_click fires contextmenu');
    const drag = await send('page/drag', { selector: '#draggable', toSelector: '#dropzone' });
    assert.equal(drag.ok, true, drag.error || 'drag ok');
    assert.ok((await page.evaluate(() => window.__events.drop)) >= 1, 'drag fires drop on target');
    const ctrlA = await send('page/press_key', { key: 'Ctrl+A', selector: '#name' });
    assert.equal(ctrlA.ok, true, ctrlA.error || 'Ctrl+A ok');
    assert.equal(ctrlA.defaultAction, 'select-all');
    assert.equal(
      await page.evaluate(() => {
        const el = document.getElementById('name');
        return el.selectionStart === 0 && el.selectionEnd === el.value.length && el.value.length > 0;
      }),
      true,
      'Ctrl+A selects the input text',
    );
    await send('page/click', { selector: '#name' });
    const enterNoForm = await send('page/press_key', { key: 'Enter', selector: '#name' });
    assert.equal(enterNoForm.ok, true);
    const tabKey = await send('page/press_key', { key: 'Tab' });
    assert.equal(tabKey.ok, true);
    assert.equal(tabKey.key, 'Tab');
    assert.ok((await page.evaluate(() => window.__events.keydown)).includes('Tab'), 'keydown reaches the page');
    const scrollTo = await send('page/scroll_to', { selector: '#submit' });
    assert.equal(scrollTo.ok, true);
    assert.match(scrollTo.scrolledTo.label, /Submit order/);
    const waitHidden = await send('page/wait_for', { selector: '#wait-target', state: 'hidden', timeoutMs: 1000 });
    assert.equal(waitHidden.ok, true, waitHidden.error || 'wait hidden');
    await page.evaluate(() => { document.getElementById('wait-target').style.display = 'block'; });
    const waitVisible = await send('page/wait_for', { selector: '#wait-target', state: 'visible', timeoutMs: 2000 });
    assert.equal(waitVisible.ok, true, waitVisible.error || 'wait visible');
    const waitTimeout = await send('page/wait_for', { selector: '#never-there', state: 'visible', timeoutMs: 250 });
    assert.equal(waitTimeout.ok, false);
    assert.match(waitTimeout.error, /timed out/i);

    // S23.1 snapshot modes + extract.
    const snapFull = await send('page/snapshot', { mode: 'full' });
    assert.equal(snapFull.ok, true);
    assert.equal(snapFull.mode, 'full');
    const snapCompact = await send('page/snapshot', {});
    assert.equal(snapCompact.mode, 'compact');
    assert.ok(snapCompact.refs.split('\n').some((l) => l.includes('Submit order') && l.includes('(submit-like)')));
    const extracted = await send('page/extract', {});
    assert.equal(extracted.ok, true, extracted.error || 'extract ok');
    assert.ok(extracted.links.some((l) => l.text === 'More info'));
    assert.ok(extracted.tables.length >= 1 && extracted.tables[0].rows[1].includes('Ada'));
    const passField = extracted.fields.find((f) => f.id === 'pass');
    assert.ok(passField && passField.password === true && passField.value === '' && passField.valueLength === 7, 'password value is never extracted');
    assert.equal(JSON.stringify(extracted.fields).includes('hunter2'), false);
    assert.ok(extracted.fields.some((f) => f.id === 'name' && f.value === 'Skein'));
    assert.match(extracted.text_summary, /Links \(/);
    const formExtract = await send('page/extract', { selector: '#form' });
    assert.equal(formExtract.ok, true);
    assert.ok(formExtract.fields.length >= 3);
    const missingExtract = await send('page/extract', { selector: '#no-such-node' });
    assert.equal(missingExtract.ok, false);

    // S23.1 read-only console + network observer (MAIN-world script, no debugger permission).
    await page.addScriptTag({ path: path.join(DIST, 'observer.js') });
    assert.equal(await page.evaluate(() => window.__skeinPageObserver), true);
    await page.evaluate(() => {
      console.log('observer hello', 42);
      console.warn('observer warn');
    });
    await page.evaluate(async () => {
      const res = await fetch('/api/ping');
      document.getElementById('api-result').textContent = await res.text();
    });
    await poll(async () => {
      const c = await send('page/console', {});
      return c.ok && c.entries.some((e) => /observer hello 42/.test(e.text));
    }, { label: 'console captured' });
    const warnOnly = await send('page/console', { level: 'warn', limit: 10 });
    assert.equal(warnOnly.ok, true);
    assert.ok(warnOnly.entries.length >= 1 && warnOnly.entries.every((e) => e.level === 'warn'));
    assert.match(warnOnly.text, /observer warn/);
    await poll(async () => {
      const n = await send('page/network', {});
      return n.ok && n.entries.some((e) => /\/api\/ping$/.test(e.url) && e.status === 200 && e.method === 'GET' && e.type === 'fetch');
    }, { label: 'network captured' });
    const net = await send('page/network', { type: 'fetch', limit: 10 });
    assert.equal(net.ok, true);
    assert.ok(net.entries.every((e) => e.type === 'fetch'));
    assert.match(net.text, /GET 200 fetch .*\/api\/ping/);
    log('content script scenarios PASS (refs, context, selection, inspect, click, type, select, scroll, guards, extended actions, extract, console, network)');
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
  const regKeyEdge = 'HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\com.skein.connector';
  const regValue = (key) => {
    try {
      const out = execFileSync('reg.exe', ['query', key, '/ve'], { encoding: 'utf8', windowsHide: true });
      const m = out.match(/REG_SZ\s+(.+)\r?$/m);
      return m ? m[1].trim() : null;
    } catch {
      return null;
    }
  };
  const regHas = () => regValue(regKey) !== null;
  // S29: exact backup/restore of the pre-test HKCU values (a temp install path must never survive the test).
  const restoreReg = (key, value) => {
    if (value === null) {
      execFileSync('reg.exe', ['delete', key, '/f'], { stdio: 'ignore', windowsHide: true });
    } else {
      execFileSync('reg.exe', ['add', key, '/ve', '/t', 'REG_SZ', '/d', value, '/f'], { stdio: 'ignore', windowsHide: true });
    }
  };
  const chromeBefore = regValue(regKey);
  const edgeBefore = regValue(regKeyEdge);
  try {
    await page.locator('[data-testid="connector-install-host"]').click();
    await poll(async () => (await page.locator('[data-testid="connector-status"]').getAttribute('data-installed')) === 'true', { timeoutMs: 15000, label: 'native host installed' });
    assert.equal(regHas(), true, 'Chrome native messaging registry key is present after Install');
    const installedStatus = await page.evaluate(() => window.qoder.browserConnector.getStatus());
    assert.ok(installedStatus.nativeHost.manifestPath && fs.existsSync(installedStatus.nativeHost.manifestPath), 'host manifest written under the Skein data folder');
    assert.deepEqual(JSON.parse(fs.readFileSync(installedStatus.nativeHost.manifestPath, 'utf8')).allowed_origins, ['chrome-extension://gogomfoklfffplkilfddhncghhlgmcln/']);
    const hostManifest = JSON.parse(fs.readFileSync(installedStatus.nativeHost.manifestPath, 'utf8'));
    assert.ok(/skein-native-host\.cmd$/i.test(hostManifest.path) && fs.existsSync(hostManifest.path), 'S29-F020: manifest.path must point at the .cmd wrapper Chrome launches');
    await page.locator('[data-testid="connector-main-card"]').scrollIntoViewIfNeeded();
    await shot(page, 'S23-09b-native-host-installed.png');
  } finally {
    await page.locator('[data-testid="connector-remove-host"]').click().catch(() => undefined);
    await poll(async () => (await page.locator('[data-testid="connector-status"]').getAttribute('data-installed')) === 'false', { timeoutMs: 15000, label: 'native host removed' });
    assert.equal(regHas(), false, 'registry key removed by Remove native host');
    try {
      restoreReg(regKey, chromeBefore);
      restoreReg(regKeyEdge, edgeBefore);
    } catch {
      // restore best-effort; values are verified below
    }
    assert.equal(regValue(regKey), chromeBefore, 'Chrome native host registry value restored exactly');
    assert.equal(regValue(regKeyEdge), edgeBefore, 'Edge native host registry value restored exactly');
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
