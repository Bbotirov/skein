// S17-H E2E `models-add`: a clean install has no models; Add model (Base URL + API key) pulls /models,
// the model chats through the Skein key proxy, survives a restart, and Delete removes it with its key.
// A mock OpenAI-compatible server accepts only a random per-run test key. Nothing is read from the user's env.
// Usage: node scripts/e2e-s17-models.mjs   (after `node scripts/build-all.mjs` in ui/desktop)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from '../ui/node_modules/@playwright/test/index.mjs';
import { addModelViaUi, openSettingsModels } from './lib/add-model.mjs';
import { startShortcutHygiene } from './lib/shortcut-hygiene.mjs';
import { clickAndConfirm } from './lib/confirm.mjs';

const require = createRequire(import.meta.url);
const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DESKTOP_DIR = path.join(REPO_ROOT, 'ui', 'desktop');
const SHOTS_DIR = path.join(REPO_ROOT, 'docs', 'shots');
const TMP_ROOT = path.join(REPO_ROOT, '.tmp-e2e-s17-models', `run-${Date.now()}`);
const GOOSE_ROOT = path.join(TMP_ROOT, 'goose-root');
const USER_DATA_DIR = path.join(TMP_ROOT, 'user-data');
const GOOSE_BINARY = process.env.GOOSE_BINARY?.trim() || path.join(os.homedir(), '.local', 'bin', 'goose.exe');

const TEST_KEY = `sk-skein-e2e-${crypto.randomBytes(16).toString('hex')}`;
const REPLY = 'MODELS_ADD_OK';

let electronExecutable = '';
try {
  electronExecutable = require(path.join(REPO_ROOT, 'ui', 'node_modules', 'electron'));
} catch {
  electronExecutable = path.join(REPO_ROOT, 'ui', 'node_modules', 'electron', 'dist', 'electron.exe');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
        files.push({ rel: path.relative(dir, full), size: st.size, mtimeMs: Math.round(st.mtimeMs) });
      }
    }
  };
  walk(dir);
  return { dir, exists: true, files: files.sort((a, b) => a.rel.localeCompare(b.rel)) };
}
const snapshotUserGooseDirs = () => [
  snapshotDir(path.join(process.env.APPDATA ?? '', 'Block', 'goose')),
  snapshotDir(path.join(os.homedir(), '.config', 'goose')),
];
function getGoosePids() {
  try {
    const out = execFileSync('tasklist', ['/FI', 'IMAGENAME eq goose.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true });
    return new Set([...out.matchAll(/^"goose\.exe","(\d+)"/gim)].map((m) => Number(m[1])));
  } catch {
    return new Set();
  }
}
const walkFiles = (dir) =>
  !fs.existsSync(dir)
    ? []
    : fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walkFiles(path.join(dir, e.name)) : [path.join(dir, e.name)]));

// Mock endpoint: /v1 lists two models, /nolist/v1 has no /models (manual Model ID path).
const seen = { authed: 0, unauthed: 0, chats: [], models: 0 };
const server = http.createServer((req, res) => {
  const authed = req.headers.authorization === `Bearer ${TEST_KEY}`;
  if (!authed) {
    seen.unauthed += 1;
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end('{"error":{"message":"invalid api key"}}');
    return;
  }
  seen.authed += 1;
  const url = req.url ?? '';
  if (req.method === 'GET' && url === '/v1/models') {
    seen.models += 1;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ object: 'list', data: [{ id: 'demo-chat-small' }, { id: 'demo-chat-large' }] }));
    return;
  }
  if (req.method === 'GET') {
    res.writeHead(404).end();
    return;
  }
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const body = JSON.parse(raw || '{}');
    seen.chats.push({ url, model: body.model, reasoningEffort: typeof body.reasoning_effort === 'string' ? body.reasoning_effort : null });
    if (body.stream === false) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: 'Demo task' }, finish_reason: 'stop' }] }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const chunk = (delta, finish = null) =>
      res.write(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', model: body.model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
    chunk({ role: 'assistant', content: `${REPLY} via ${body.model}` });
    chunk({}, 'stop');
    res.write(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', choices: [], usage: { prompt_tokens: 20, completion_tokens: 4, total_tokens: 24 } })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
});

async function launch() {
  const errors = [];
  const output = [];
  const env = { ...process.env };
  for (const k of ['ELECTRON_RUN_AS_NODE', 'QODER_E2E_MOCK_URL', 'QODER_E2E_MCP_SERVERS', 'QODER_E2E_FAULTS', 'GOOSE_PROVIDER', 'GOOSE_MODEL']) delete env[k];
  Object.assign(env, {
    GOOSE_PATH_ROOT: GOOSE_ROOT,
    GOOSE_DISABLE_KEYRING: '1',
    QODER_USER_DATA_DIR: USER_DATA_DIR,
    GOOSE_BINARY,
    QODER_E2E: '1',
    QODER_SHOTS_DIR: SHOTS_DIR,
  });
  const app = await electron.launch({ executablePath: electronExecutable, args: [DESKTOP_DIR, `--user-data-dir=${USER_DATA_DIR}`], env, timeout: 45000 });
  app.process().stdout?.on('data', (d) => output.push(String(d)));
  app.process().stderr?.on('data', (d) => output.push(String(d)));
  const watch = (p) => {
    p.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    p.on('console', (m) => {
      output.push(m.text());
      if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
    });
  };
  app.windows().forEach(watch);
  app.on('window', watch);
  const page = await poll(async () => app.windows().find((w) => w.url() && !w.url().startsWith('devtools://') && !w.url().includes('surface=')), {
    label: 'main window',
  });
  await page.waitForLoadState('domcontentloaded');
  await page.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 30000 });
  await poll(async () => (await page.evaluate(() => window.qoder.engine.getStatus())).running === true, { label: 'goose running' });
  try {
    await poll(async () => !(await page.evaluate(() => Boolean(document.getElementById('qoder-boot-splash')))), { timeoutMs: 30000, label: 'boot splash removed' });
  } catch (err) {
    const diag = await page.evaluate(async () => {
      const t = (name, p) => Promise.race([p.then(() => `${name}: ok`, (e) => `${name}: err ${e}`), new Promise((r) => setTimeout(() => r(`${name}: HANG`), 8000))]);
      return Promise.all([
        t('workspace.list', window.qoder.workspace.list()),
        t('sessions.list', window.qoder.sessions.list()),
        t('dailyCounts', window.qoder.sessions.dailyCounts()),
        t('processes', window.qoder.processes.list()),
        t('settings', window.qoder.settings.get()),
      ]);
    });
    fs.writeFileSync(path.join(TMP_ROOT, 'boot-hang.log'), `${diag.join('\n')}\n---\n${output.join('')}`);
    throw new Error(`${err.message}; IPC: ${diag.join(', ')}`);
  }
  return { app, page, errors, output };
}

async function sendAndExpect(page, prompt, expected) {
  const ta = page.locator('[data-testid="composer-drop-zone"] textarea');
  await ta.fill(prompt);
  const send = page.locator('[data-testid="composer-drop-zone"] button:is([aria-label="Send"], [aria-label="Send message"])');
  await poll(() => send.isEnabled(), { timeoutMs: 5000, label: 'Send enabled' });
  await send.click();
  await poll(async () => (await page.locator('.main-surface').innerText()).includes(expected), { timeoutMs: 90000, label: `reply "${expected}"` });
  await poll(async () => (await page.locator('[data-testid="composer-drop-zone"] button[aria-label="Stop"]').count()) === 0, {
    timeoutMs: 30000,
    label: 'turn idle',
  });
}

async function newTask(page) {
  await page.keyboard.press('Escape').catch(() => undefined);
  const back = page.locator('aside button', { hasText: 'Back to app' });
  if (await back.count()) await back.first().click();
  await page.locator('aside button', { hasText: 'New Task' }).filter({ has: page.locator('.sidebar-nav-label') }).first().click();
  await page.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 5000 });
}

async function close(app, baseline, label) {
  await app.close().catch(() => undefined);
  await poll(() => [...getGoosePids()].every((p) => baseline.has(p)), { timeoutMs: 10000, label: `no goose.exe after ${label}` });
}

const results = [];
const step = (name, detail = '') => {
  results.push({ name, detail });
  console.log(`[S17-MODELS] PASS ${name}${detail ? ` — ${detail}` : ''}`);
};

async function main() {
  const shortcutHygiene = startShortcutHygiene('S17-MODELS');
  assert.ok(fs.existsSync(GOOSE_BINARY), `goose.exe not found at ${GOOSE_BINARY}`);
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  fs.mkdirSync(GOOSE_ROOT, { recursive: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const listUrl = `http://127.0.0.1:${port}/v1`;
  const noListUrl = `http://127.0.0.1:${port}/nolist/v1`;
  const baseline = getGoosePids();
  const userGooseBefore = snapshotUserGooseDirs();
  const output = [];
  const errors = [];

  let run = await launch();
  try {
    const { page } = run;
    // 1. Clean install: no models, Add model in the composer, Send disabled, empty Settings → Models.
    assert.equal(await page.locator('[data-testid="composer-model-btn"]').count(), 0, 'no model picker on a clean install');
    await page.locator('[data-testid="composer-add-model"]').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('[data-testid="composer-drop-zone"] textarea').fill('hello');
    assert.equal(await page.locator('[data-testid="composer-drop-zone"] button:is([aria-label="Send"], [aria-label="Send message"])').isEnabled(), false, 'Send disabled without a model');
    const list0 = await page.evaluate(() => window.qoder.models.list());
    assert.equal(list0.providers.length, 0);
    assert.equal(list0.models.length, 0);
    await openSettingsModels(page);
    await page.locator('[data-testid="models-empty"]').waitFor({ state: 'visible', timeout: 5000 });
    step('clean-install-empty', 'no models, composer offers Add model, Send disabled');

    // 2. Validation in the dialog: bad URL / missing key keep Connect disabled; a wrong key is rejected by the endpoint.
    await page.locator('[data-testid="settings-add-model"]').click();
    const modal = page.locator('[data-testid="add-model-modal"]');
    await modal.waitFor({ state: 'visible' });
    // S25 K-P1 added the wire-protocol select (OpenAI chat / Responses / Anthropic); a vendor picker is still not wanted.
    assert.equal(await modal.locator('select:not([data-testid="add-model-protocol"]), [role="combobox"]').count(), 0, 'no provider picker in Add model');
    assert.equal(await modal.locator('[data-testid="add-model-protocol"]').count(), 1, 'the protocol select is there');
    await modal.locator('[data-testid="add-model-base-url"]').fill('ftp://example.com');
    await modal.locator('[data-testid="add-model-api-key"]').fill('sk-wrong-key-123456');
    assert.equal(await modal.locator('[data-testid="add-model-connect"]').isEnabled(), false, 'Connect disabled for ftp://');
    await modal.locator('[data-testid="add-model-base-url"]').fill(listUrl);
    await modal.locator('[data-testid="add-model-api-key"]').fill('');
    assert.equal(await modal.locator('[data-testid="add-model-connect"]').isEnabled(), false, 'Connect disabled without a key');
    await modal.locator('[data-testid="add-model-api-key"]').fill('sk-wrong-key-123456');
    await modal.locator('[data-testid="add-model-connect"]').click();
    await poll(async () => /rejected the API key/i.test(await modal.locator('[data-testid="add-model-status"]').innerText()), { label: 'wrong key rejected' });
    assert.equal(await modal.locator('[data-testid="add-model-save"]').isEnabled(), false, 'Save disabled after a failed Connect');
    await page.keyboard.press('Escape');
    await modal.locator('button[aria-label="Cancel"]').click().catch(() => undefined);
    await modal.waitFor({ state: 'hidden', timeout: 5000 });
    step('dialog-validation', 'ftp:// and empty key block Connect; wrong key → HTTP 401 message; Save stays off');

    // 3. Add model: Connect pulls /models, pick one, save; list shows name, host and Model ID, masked key.
    await newTask(page);
    const added = await addModelViaUi(page, { baseUrl: listUrl, apiKey: TEST_KEY, pick: (ids) => ids.find((i) => i === 'demo-chat-small'), thinking: true });
    assert.deepEqual(added.models.sort(), ['demo-chat-large', 'demo-chat-small']);
    assert.ok(added.providerId);
    const list1 = await page.evaluate(() => window.qoder.models.list());
    assert.equal(list1.providers.length, 1);
    const p1 = list1.providers[0];
    assert.equal(p1.host, `127.0.0.1:${port}`);
    assert.deepEqual(p1.models, ['demo-chat-small']);
    assert.equal(p1.keySource, 'vault');
    assert.ok(p1.maskedKey.endsWith(TEST_KEY.slice(-4)) && !p1.maskedKey.includes(TEST_KEY.slice(0, 12)), 'key is masked');
    assert.ok(!JSON.stringify(list1).includes(TEST_KEY), 'models.list never returns the key');
    step('add-model', `Connect listed ${added.models.length} models; saved ${added.modelId}`);

    // 4. Chat through it: requests reach the endpoint with the key added by the proxy.
    await page.locator('[data-testid="composer-model-btn"]').waitFor({ state: 'visible', timeout: 5000 });
    // S29-K1: reasoning effort chosen in the composer reaches the upstream request via the proxy.
    await page.locator('[data-testid="composer-effort-btn"]').click();
    await page.locator('[data-testid="composer-effort-option-high"]').click();
    await sendAndExpect(page, 'Say the check word.', `${REPLY} via demo-chat-small`);
    assert.ok(seen.chats.some((c) => c.model === 'demo-chat-small'), 'chat request reached the endpoint');
    assert.ok(
      seen.chats.some((c) => c.model === 'demo-chat-small' && c.reasoningEffort === 'high'),
      `expected reasoning_effort=high upstream, saw ${JSON.stringify(seen.chats.map((c) => c.reasoningEffort))}`,
    );
    step('chat-through-proxy', `${seen.chats.length} chat request(s), all with the vault key`);

    // 5. Screenshot: Settings → Models with the demo model.
    await openSettingsModels(page);
    await page.locator('[data-testid="models-row"]').first().waitFor({ state: 'visible' });
    await sleep(300);
    const shot = await page.evaluate(() => window.qoder.app.capturePage('S17-09-models-add.png'));
    assert.ok(fs.existsSync(shot));
    step('screenshot', path.relative(REPO_ROOT, shot));
    output.push(...run.output);
    errors.push(...run.errors);
  } finally {
    await close(run.app, baseline, 'run 1');
  }

  // 6. Restart: the key is decrypted from the vault and the proxy listens on a new port.
  const portFile = () => {
    const dir = path.join(GOOSE_ROOT, 'config', 'custom_providers');
    return fs.readdirSync(dir).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))).find((j) => /\/p\/model-/.test(j.base_path ?? ''));
  };
  const before = portFile();
  run = await launch();
  try {
    const { page } = run;
    const after = portFile();
    assert.ok(before && after, 'provider file exists across restarts');
    assert.notEqual(after.base_path, before.base_path, 'run token changes per launch');
    const chatsBefore = seen.chats.length;
    await page.locator('[data-testid="composer-model-btn"]').waitFor({ state: 'visible', timeout: 10000 });
    await sendAndExpect(page, 'Say the check word again.', `${REPLY} via demo-chat-small`);
    assert.ok(seen.chats.length > chatsBefore);
    step('restart-persistence', 'model kept, new proxy token, chat works after restart');

    // 7. Endpoint without /models: the Model ID field appears and a typed id works.
    const manual = await addModelViaUi(page, { baseUrl: noListUrl, apiKey: TEST_KEY, manualModelId: 'demo-manual-id' });
    assert.deepEqual(manual.models, []);
    const list2 = await page.evaluate(() => window.qoder.models.list());
    assert.equal(list2.providers.length, 2);
    step('manual-model-id', 'no /models → Model ID typed by hand, saved');

    // 7b. Edit: the saved key is reused for the same host, never sent to a new host without retyping it.
    await openSettingsModels(page);
    await page.locator('[data-testid="models-row"]').first().locator('[data-testid="models-row-edit"]').click();
    const edit = page.locator('[data-testid="add-model-modal"]');
    await edit.waitFor({ state: 'visible' });
    await poll(async () => (await edit.locator('[data-testid="add-model-base-url"]').inputValue()).startsWith('http://127.0.0.1'), { label: 'edit form filled' });
    assert.equal(await edit.locator('[data-testid="add-model-api-key"]').inputValue(), '', 'edit never shows the saved key');
    const authedBefore = seen.authed;
    await edit.locator('[data-testid="add-model-connect"]').click();
    await edit.locator('[data-testid="add-model-list"]').waitFor({ state: 'visible', timeout: 10000 });
    assert.ok(seen.authed > authedBefore, 'same host: Connect used the saved key');
    const unauthedBefore = seen.unauthed;
    await edit.locator('[data-testid="add-model-base-url"]').fill(`http://localhost:${port}/v1`);
    await edit.locator('[data-testid="add-model-connect"]').click();
    await poll(async () => /new host/i.test(await edit.locator('[data-testid="add-model-status"]').innerText()), { label: 'new host needs the key' });
    assert.equal(seen.unauthed, unauthedBefore, 'nothing was sent to the new host');
    await edit.locator('button[aria-label="Cancel"]').click();
    await edit.waitFor({ state: 'hidden', timeout: 5000 });
    step('edit-key-scope', 'same host reuses the vault key; a new host requires typing the key');

    // 8. Delete both: confirm dialog, rows go, keys leave the vault, goose provider files go.
    await openSettingsModels(page);
    for (let i = 0; i < 2; i++) {
      await clickAndConfirm(page, page.locator('[data-testid="models-row-delete"]').first());
      await poll(async () => (await page.locator('[data-testid="models-row"]').count()) === 1 - i, { label: `row ${i + 1} deleted` });
    }
    await page.locator('[data-testid="models-empty"]').waitFor({ state: 'visible' });
    const list3 = await page.evaluate(() => window.qoder.models.list());
    assert.equal(list3.providers.length, 0);
    const vault = JSON.parse(fs.readFileSync(path.join(GOOSE_ROOT, 'qoder-ui', 'key-vault.json'), 'utf8'));
    assert.deepEqual(Object.keys(vault.entries), [], 'vault is empty after deleting all models');
    const leftovers = fs.readdirSync(path.join(GOOSE_ROOT, 'config', 'custom_providers'));
    assert.deepEqual(leftovers, [], 'goose provider files removed');
    assert.doesNotMatch(fs.readFileSync(path.join(GOOSE_ROOT, 'config', 'config.yaml'), 'utf8'), /GOOSE_PROVIDER/);
    await newTask(page);
    await page.locator('[data-testid="composer-add-model"]').waitFor({ state: 'visible', timeout: 5000 });
    step('delete', 'both models deleted; vault, provider files and default cleared; composer back to Add model');
    output.push(...run.output);
    errors.push(...run.errors);
  } finally {
    await close(run.app, baseline, 'run 2');
    server.close();
  }

  // 9. Hygiene: no plaintext key anywhere on disk or in app/goose output; user goose dirs untouched.
  const leaks = walkFiles(TMP_ROOT).filter((f) => fs.readFileSync(f).includes(TEST_KEY));
  assert.deepEqual(leaks, [], 'test key must not appear in any file');
  assert.ok(!output.join('\n').includes(TEST_KEY), 'test key must not appear in logs');
  assert.ok(!output.join('\n').includes(TEST_KEY.slice(0, 20)), 'no key prefix in logs');
  assert.equal(seen.unauthed, 1, 'only the deliberate wrong-key Connect reached the endpoint without the key');
  assert.deepEqual(snapshotUserGooseDirs(), userGooseBefore, 'user goose dirs untouched');
  const fatal = errors.filter((e) => !/Failed to load resource|favicon/i.test(e));
  assert.deepEqual(fatal, [], `page errors:\n${fatal.join('\n')}`);
  step('hygiene', `0 key occurrences in ${walkFiles(TMP_ROOT).length} files and ${output.length} log lines; user goose dirs unchanged`);

  fs.writeFileSync(path.join(TMP_ROOT, 'result.json'), JSON.stringify({ results, seen: { ...seen, chats: seen.chats.length } }, null, 2));
  shortcutHygiene.check();
  console.log(`[S17-MODELS] ALL ${results.length} STEPS PASSED`);
}

main().catch((err) => {
  console.error('[S17-MODELS] FAIL', err?.stack || err);
  server.close();
  process.exit(1);
});
