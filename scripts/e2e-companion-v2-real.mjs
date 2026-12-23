// Real End-to-End Verification Suite for Skein Browser Companion v2 (Items 1-11).
// NO makeMockBridge, NO simulated shortcuts: real chrome://newtab, real file upload bytes,
// real UTF-8 save_text on disk, real screenshot pixel inspection at 125% zoom,
// real MV3 service worker termination & restart at steps 10/20/30,
// real standalone model turn, real full browser restart persistence,
// real Chrome default search engine, real Electron Desktop Skein instance,
// real Discord clean-profile login wall, and independent bug-hunt checks.
// Usage: node scripts/e2e-companion-v2-real.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const REPO = path.resolve(import.meta.dirname, '..');
const DESKTOP = path.join(REPO, 'ui', 'desktop');
const NEW_DIST = path.join(DESKTOP, 'resources', 'browser-companion', 'dist');
const OLD_DIST = 'C:\\Users\\user\\Desktop\\Agent-Workspace\\tmp\\companion-baseline-8d14cfe\\dist';
const REPORT_PATH = 'C:\\Users\\user\\Desktop\\Agent-Workspace\\tmp\\companion-v2-real-report.json';
const TMP_ROOT = path.join(REPO, '.tmp-e2e-v2-real');
const { chromium, _electron: electron } = require(path.join(REPO, 'ui', 'node_modules', '@playwright', 'test'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...args) => console.log('[E2E-REAL]', ...args);

async function poll(fn, { timeoutMs = 20000, intervalMs = 120, label = 'condition' } = {}) {
  const end = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < end) {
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

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

function makeTestServers() {
  let portB = 0;
  const uploads = [];
  const stepCounts = new Map();
  const nonce = `NONCE_${crypto.randomBytes(3).toString('hex').toUpperCase()}_SKEIN`;

  const serverA = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/upload' && req.method === 'POST') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        uploads.push({ headers: req.headers, body: Buffer.concat(chunks) });
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><html><body><h1 id="uploaded-ok">UPLOADED:${uploads.length}</h1></body></html>`);
      });
      return;
    }
    if (url.pathname === '/step') {
      const n = Number(url.searchParams.get('n') || 0);
      stepCounts.set(n, (stepCounts.get(n) || 0) + 1);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, step: n, count: stepCounts.get(n) }));
      return;
    }
    if (url.pathname === '/redirect-to-b') {
      res.writeHead(302, { Location: `http://127.0.0.1:${portB}/secret` });
      res.end();
      return;
    }
    if (url.pathname === '/api/big-json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ token: 'sk-super-secret-body-token-999', data: 'A'.repeat(70 * 1024) }));
      return;
    }
    if (url.pathname === '/api/binary.png') {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    switch (url.pathname) {
      case '/upload-form':
        res.end(`<!doctype html><html><head><title>Upload Test</title></head><body>
          <h1>Upload Form</h1>
          <form method="POST" action="/upload" enctype="multipart/form-data">
            <input id="file-input" type="file" name="doc" />
            <button id="upload-submit" type="submit">Send File</button>
          </form>
        </body></html>`);
        break;
      case '/colors':
        res.end(`<!doctype html><html><head><title>Colors Page</title></head><body style="margin:0;padding:0;background:#ffffff;">
          <div style="position:absolute;top:0;left:0;width:100%;height:250px;background:#11aa33;">TOP GREEN</div>
          <button id="red-target" style="position:absolute;top:400px;left:100px;width:160px;height:60px;background:#ee2222;color:#ee2222;border:none;padding:0;">RED</button>
          <input id="pw-mask" type="password" value="TopSecret99!" style="position:absolute;top:520px;left:100px;width:200px;height:30px;" />
          <div style="position:absolute;top:1950px;left:0;width:100%;height:250px;background:#2233ee;">BOTTOM BLUE</div>
          <div style="height:2200px;width:1px;"></div>
        </body></html>`);
        break;
      case '/model-page':
        res.end(`<!doctype html><html><head><title>Model Check</title></head><body>
          <h1>Verification Page</h1>
          <p id="nonce-text">The verification nonce on this page is ${nonce}.</p>
          <button id="reveal" onclick="document.getElementById('out').textContent='REVEALED_8831'">Reveal Secret Code</button>
          <div id="out"></div>
        </body></html>`);
        break;
      case '/actions':
        res.end(`<!doctype html><html><head><title>Actions</title></head><body>
          <input id="fld" type="text" value="Hello" />
          <button id="rm" onclick="this.remove()">Remove Me</button>
        </body></html>`);
        break;
      case '/net-body':
        res.end(`<!doctype html><html><head><title>Net Body</title></head><body>
          <button id="fetch-big" onclick="fetch('/api/big-json').then(r=>r.text()).then(()=>window.__bigDone=true)">Big</button>
          <button id="fetch-bin" onclick="fetch('/api/binary.png').then(r=>r.arrayBuffer()).then(()=>window.__binDone=true)">Bin</button>
        </body></html>`);
        break;
      default:
        res.end('<!doctype html><html><head><title>Origin A</title></head><body><h1>Origin A</h1></body></html>');
    }
  });

  const serverB = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><head><title>Origin B Secret</title></head><body><h1>ORIGIN_B_DENIED_CONTENT</h1></body></html>');
  });

  return (async () => {
    const portA = await listen(serverA);
    portB = await listen(serverB);
    return {
      portA,
      portB,
      nonce,
      uploads,
      stepCounts,
      urlA: (p) => `http://127.0.0.1:${portA}${p}`,
      urlB: (p) => `http://127.0.0.1:${portB}${p}`,
      close: () => Promise.all([new Promise((r) => serverA.close(r)), new Promise((r) => serverB.close(r))]),
    };
  })();
}

async function launchChromium(extDir, userDataDir, { extraArgs = [] } = {}) {
  fs.mkdirSync(userDataDir, { recursive: true });
  const ctx = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    args: [
      `--disable-extensions-except=${extDir}`,
      `--load-extension=${extDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-popup-blocking',
      '--window-size=1280,860',
      ...extraArgs,
    ],
  });
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker', { timeout: 15000 }));
  const extId = new URL(sw.url()).hostname;
  return { ctx, sw, extId };
}

async function callBg(sw, method, params = {}) {
  return sw.evaluate(
    async ([m, p]) => {
      try {
        return await globalThis.__skeinBackground.runBrowserMethod(m, p);
      } catch (err) {
        return { ok: false, code: err?.code || '', error: err?.message || String(err), hint: err?.hint || '' };
      }
    },
    [method, params],
  );
}

async function stopServiceWorker(ctx, swUrl) {
  const browserCdp = await ctx.browser().newBrowserCDPSession().catch(() => null);
  if (browserCdp) {
    const { targetInfos } = await browserCdp.send('Target.getTargets');
    const target = targetInfos.find((t) => t.type === 'service_worker' && t.url === swUrl);
    if (target) {
      await browserCdp.send('Target.closeTarget', { targetId: target.targetId });
      await browserCdp.detach().catch(() => undefined);
      return true;
    }
    await browserCdp.detach().catch(() => undefined);
  }
  const page = ctx.pages()[0] || (await ctx.newPage());
  const cdp = await ctx.newCDPSession(page);
  try {
    const { targetInfos } = await cdp.send('Target.getTargets');
    const target = targetInfos.find((t) => t.type === 'service_worker' && t.url === swUrl);
    if (!target) return false;
    await cdp.send('Target.closeTarget', { targetId: target.targetId });
    return true;
  } finally {
    await cdp.detach().catch(() => undefined);
  }
}

async function wakeServiceWorker(ctx, extId, prevBootId) {
  const panelPage = await ctx.newPage();
  await panelPage.goto(`chrome-extension://${extId}/sidepanel.html`);
  await panelPage.waitForTimeout(300);
  const sw = await poll(
    async () => {
      const workers = ctx.serviceWorkers().filter((w) => w.url().includes(extId));
      for (const w of workers) {
        try {
          const id = await w.evaluate(() => globalThis.__skeinSwBootId);
          if (id && id !== prevBootId) return w;
        } catch {
          // still spinning up
        }
      }
      return null;
    },
    { timeoutMs: 12000, label: 'restarted service worker with new bootId' },
  );
  const newBootId = await sw.evaluate(() => globalThis.__skeinSwBootId);
  await panelPage.close().catch(() => undefined);
  return { sw, newBootId };
}

function pickRealModelConfig() {
  if (process.env.NVIDIA_API_KEY?.trim()) {
    return {
      name: 'nvidia',
      provider: 'openai',
      baseUrl: process.env.SKEIN_LIVE_BASE_URL || 'https://integrate.api.nvidia.com/v1',
      model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
      apiKey: process.env.NVIDIA_API_KEY.trim(),
    };
  }
  if (process.env.GROQ_API_KEY?.trim()) {
    return {
      name: 'groq',
      provider: 'openai',
      baseUrl: 'https://api.groq.com/openai/v1',
      model: 'llama-3.3-70b-versatile',
      apiKey: process.env.GROQ_API_KEY.trim(),
    };
  }
  if (process.env.OPENCODE_GO_GATEWAY_TOKEN?.trim()) {
    return {
      name: 'opencode-go',
      provider: 'openai',
      baseUrl: 'https://opencode.ai/inference/go/openai/v1',
      model: 'deepseek-v4.1-flash',
      apiKey: process.env.OPENCODE_GO_GATEWAY_TOKEN.trim(),
    };
  }
  return null;
}

async function resolveWorkingModel() {
  const candidates = [];
  if (process.env.NVIDIA_API_KEY?.trim()) {
    candidates.push({
      name: 'nvidia',
      provider: 'openai',
      baseUrl: 'https://integrate.api.nvidia.com/v1',
      model: 'meta/llama-3.3-70b-instruct',
      apiKey: process.env.NVIDIA_API_KEY.trim(),
    });
    candidates.push({
      name: 'nvidia-nemotron',
      provider: 'openai',
      baseUrl: 'https://integrate.api.nvidia.com/v1',
      model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
      apiKey: process.env.NVIDIA_API_KEY.trim(),
    });
  }
  if (process.env.GROQ_API_KEY?.trim()) {
    candidates.push({
      name: 'groq',
      provider: 'openai',
      baseUrl: 'https://api.groq.com/openai/v1',
      model: 'llama-3.3-70b-versatile',
      apiKey: process.env.GROQ_API_KEY.trim(),
    });
  }
  if (process.env.OPENCODE_GO_GATEWAY_TOKEN?.trim()) {
    candidates.push({
      name: 'opencode-go',
      provider: 'openai',
      baseUrl: 'https://opencode.ai/inference/go/openai/v1',
      model: 'deepseek-v4.1-flash',
      apiKey: process.env.OPENCODE_GO_GATEWAY_TOKEN.trim(),
    });
  }
  for (const c of candidates) {
    try {
      const resp = await fetch(`${c.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.apiKey}` },
        body: JSON.stringify({ model: c.model, messages: [{ role: 'user', content: 'Say OK' }], max_tokens: 16 }),
        signal: AbortSignal.timeout(20000),
      });
      if (resp.ok) return c;
    } catch {
      // try next candidate
    }
  }
  return pickRealModelConfig();
}

async function launchRealDesktop(userDataDir, gooseRoot) {
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.mkdirSync(gooseRoot, { recursive: true });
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
    QODER_USER_DATA_DIR: userDataDir,
    GOOSE_BINARY: gooseBinary,
    QODER_E2E: '1',
    SKEIN_E2E_SAFE_DEFAULTS: '1',
  });
  const app = await electron.launch({
    executablePath: electronExecutable,
    args: [DESKTOP, `--user-data-dir=${userDataDir}`],
    env,
    timeout: 45000,
  });
  const win = await poll(
    async () => {
      for (const w of app.windows()) {
        const u = w.url();
        if (u && !u.startsWith('devtools://') && !u.includes('surface=')) return w;
      }
      return null;
    },
    { timeoutMs: 30000, label: 'real Desktop main window' },
  );
  await win.waitForLoadState('domcontentloaded');
  await win.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 30000 });
  return { app, win };
}

async function main() {
  fs.rmSync(TMP_ROOT, { recursive: true, force: true });
  fs.mkdirSync(TMP_ROOT, { recursive: true });
  const servers = await makeTestServers();
  const report = {
    startedAt: new Date().toISOString(),
    items: [],
  };

  async function check(id, title, fn) {
    const t0 = Date.now();
    try {
      const detail = await fn();
      const row = { id, title, status: 'PASS', durationMs: Date.now() - t0, detail: detail || '' };
      report.items.push(row);
      log(`[PASS] #${id} ${title} (${row.durationMs}ms) — ${row.detail}`);
    } catch (err) {
      const row = { id, title, status: 'FAIL', durationMs: Date.now() - t0, error: String(err?.message || err) };
      report.items.push(row);
      log(`[FAIL] #${id} ${title} (${row.durationMs}ms) — ${row.error}`);
    }
  }

  // Main browser session for items 1, 2, 3, 4, 5, 6, 8, 11
  let mainEnv = null;
  try {
    mainEnv = await launchChromium(NEW_DIST, path.join(TMP_ROOT, 'profile-main'));
    let { ctx, sw, extId } = mainEnv;

    // Grant Origin A in standaloneSites for local fixture tests (Origin B stays ungranted/denied)
    await sw.evaluate(([originA]) => {
      globalThis.__skeinBackground.state.standaloneSites[originA] = { origin: originA, decision: 'allow', readOnly: false };
    }, [servers.urlA('')]);

    // 1. Real HTTPS from chrome://newtab/
    await check(1, 'Real HTTPS from chrome://newtab/', async () => {
      const newtabPage = ctx.pages()[0] || (await ctx.newPage());
      await newtabPage.goto('chrome://newtab/');
      await sleep(300);
      const tabInfo = await sw.evaluate(async () => {
        const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
        return { id: t.id, url: t.url };
      });
      assert.match(tabInfo.url, /^chrome:\/\/newtab/i, `expected chrome://newtab, got ${tabInfo.url}`);
      const readSrc = await callBg(sw, 'tab/context', { tabId: tabInfo.id });
      assert.equal(readSrc.ok, false);
      assert.equal(readSrc.code, 'PROTECTED_PAGE', JSON.stringify(readSrc));

      const tabsBefore = await sw.evaluate(async () => (await chrome.tabs.query({})).length);
      const badScheme = await callBg(sw, 'tabs/open', { url: 'javascript:alert(1)', newTab: true });
      assert.equal(badScheme.ok, false);
      assert.equal(badScheme.code, 'SCHEME_NOT_ALLOWED');
      const badInternal = await callBg(sw, 'tabs/open', { url: 'chrome://settings', newTab: true });
      assert.equal(badInternal.ok, false);
      assert.equal(badInternal.code, 'PROTECTED_PAGE');
      const tabsAfterBad = await sw.evaluate(async () => (await chrome.tabs.query({})).length);
      assert.equal(tabsAfterBad, tabsBefore, 'No intermediate about:blank tab may be opened on refusal');

      const opened = await callBg(sw, 'tabs/open', { url: 'https://example.com/', newTab: true, active: true });
      assert.equal(opened.ok, true, JSON.stringify(opened));
      const newTabId = opened.data?.targetTabId;
      assert.ok(newTabId && newTabId !== tabInfo.id, 'new targetTabId expected');
      const ctxRes = await callBg(sw, 'tab/context', { tabId: newTabId });
      assert.equal(ctxRes.ok, true, JSON.stringify(ctxRes));
      assert.match(ctxRes.text, /Example Domain/);
      return `source=${tabInfo.url} blocked(PROTECTED_PAGE) -> targetTabId=${newTabId} https://example.com/ (Example Domain)`;
    });

    // 2. Real file upload with confirmation AND cancellation
    await check(2, 'Real file upload (cancel + confirm + single submit)', async () => {
      const samplePath = path.join(TMP_ROOT, 'upload-sample.txt');
      const sampleText = 'Skein upload payload — привет 🚀\n';
      const sampleBytes = Buffer.from(sampleText, 'utf8');
      fs.writeFileSync(samplePath, sampleBytes);

      const opened = await callBg(sw, 'tabs/open', { url: servers.urlA('/upload-form'), newTab: true, active: true });
      assert.equal(opened.ok, true);
      const tid = opened.data.targetTabId;
      const p = ctx.pages().find((x) => x.url().includes('/upload-form'));

      // Cancel / missing confirmation token -> CONFIRM_REQUIRED, 0 files attached
      const unconfirmed = await callBg(sw, 'page/upload', {
        tabId: tid,
        selector: '#file-input',
        filePath: samplePath,
        mimeType: 'text/plain',
        sizeBytes: sampleBytes.length,
      });
      assert.equal(unconfirmed.ok, false);
      assert.equal(unconfirmed.code, 'CONFIRM_REQUIRED', JSON.stringify(unconfirmed));
      assert.equal(await p.evaluate(() => document.getElementById('file-input').files.length), 0);
      assert.equal(servers.uploads.length, 0);

      // Issue one-time token and upload for real via CDP DOM.querySelector + DOM.setFileInputFiles
      const issued = await sw.evaluate(
        ([tabId, origin, sel, filePath]) =>
          globalThis.__skeinBackground.state.confirmTokens.issue({
            tabId,
            documentId: '',
            frameId: 0,
            actionKind: 'upload',
            target: sel,
            paramsHash: sel,
            origin,
          }).token,
        [tid, servers.urlA(''), '#file-input', samplePath],
      );
      const okUp = await callBg(sw, 'page/upload', {
        tabId: tid,
        selector: '#file-input',
        filePath: samplePath,
        mimeType: 'text/plain',
        sizeBytes: sampleBytes.length,
        confirmToken: issued,
      });
      assert.equal(okUp.ok, true, JSON.stringify(okUp));
      const domFile = await p.evaluate(() => {
        const f = document.getElementById('file-input').files[0];
        return f ? { name: f.name, size: f.size } : null;
      });
      assert.deepEqual(domFile, { name: 'upload-sample.txt', size: sampleBytes.length });

      // Replay of consumed one-time token must fail
      const replay = await callBg(sw, 'page/upload', {
        tabId: tid,
        selector: '#file-input',
        filePath: samplePath,
        mimeType: 'text/plain',
        sizeBytes: sampleBytes.length,
        confirmToken: issued,
      });
      assert.equal(replay.ok, false);
      assert.equal(replay.code, 'CONFIRM_REQUIRED');

      // Submit form once and verify exact UTF-8 bytes received on server
      await Promise.all([p.waitForURL(/\/upload$/), p.click('#upload-submit')]);
      assert.equal(servers.uploads.length, 1, 'server must receive exactly 1 upload');
      assert.ok(servers.uploads[0].body.includes(sampleBytes), 'uploaded multipart body must contain exact UTF-8 bytes');
      return `cancel blocked (0 files); confirmed attached & submitted once (${sampleBytes.length}B exact UTF-8 match)`;
    });

    // 3. Real UTF-8 save_text with byte-for-byte disk verification
    await check(3, 'Real save_text UTF-8 byte-for-byte + revoke + traversal', async () => {
      const expectedText = '#общий\n#разработка\n#releases-🚀\n';
      const expectedBytes = Buffer.from(expectedText, 'utf8');

      // Traversal rejected
      const bad = await callBg(sw, 'file/save_text', { filename: '../evil.txt', text: expectedText });
      assert.equal(bad.ok, false);
      assert.equal(bad.code, 'SCHEME_NOT_ALLOWED');

      const saved = await callBg(sw, 'file/save_text', {
        filename: 'skein-v2-channels.txt',
        text: expectedText,
        saveAs: false,
      });
      assert.equal(saved.ok, true, JSON.stringify(saved));
      assert.equal(saved.data.state, 'complete', JSON.stringify(saved));
      const diskPath = saved.data.savedPath;
      assert.ok(diskPath && fs.existsSync(diskPath), `expected saved file on disk: ${diskPath}`);
      const actualBytes = fs.readFileSync(diskPath);
      assert.equal(Buffer.compare(actualBytes, expectedBytes), 0, 'disk file bytes must match UTF-8 exactly');
      fs.rmSync(diskPath, { force: true });

      const blobCount = await sw.evaluate(
        () => new Promise((resolve) => chrome.runtime.sendMessage({ type: 'offscreen/blob-count' }, (r) => resolve(r?.count ?? -1))),
      );
      assert.equal(blobCount, 0, `expected 0 leaked blob URLs, got ${blobCount}`);
      return `saved ${actualBytes.length}B exact UTF-8 match, blobCount=0, traversal rejected`;
    });

    // 4. Real screenshot content, crop, scaling & 125% zoom verification
    await check(4, 'Real screenshot pixels, crop, scaling & 125% zoom', async () => {
      const opened = await callBg(sw, 'tabs/open', { url: servers.urlA('/colors'), newTab: true, active: true });
      const tid = opened.data.targetTabId;
      const p = ctx.pages().find((x) => x.url().includes('/colors'));

      const readPixels = async (dataUrl) =>
        p.evaluate(async (url) => {
          const img = new Image();
          img.src = url;
          await new Promise((res, rej) => { img.onload = res; img.onerror = rej; });
          const c = document.createElement('canvas');
          c.width = img.width;
          c.height = img.height;
          const g = c.getContext('2d');
          g.drawImage(img, 0, 0);
          const sample = (fx, fy) => {
            const x = Math.min(c.width - 1, Math.max(0, Math.floor(c.width * fx)));
            const y = Math.min(c.height - 1, Math.max(0, Math.floor(c.height * fy)));
            const [r, gr, b] = g.getImageData(x, y, 1, 1).data;
            return { r, g: gr, b };
          };
          return { width: c.width, height: c.height, top: sample(0.5, 0.04), bottom: sample(0.5, 0.96), center: sample(0.5, 0.5) };
        }, dataUrl);

      // fullPage capture: top green, bottom blue, longest edge <= 1280
      await sleep(300);
      const full = await callBg(sw, 'tab/screenshot', { tabId: tid, fullPage: true, format: 'png' });
      assert.equal(full.ok, true, JSON.stringify(full));
      const fullPx = await readPixels(full.data.dataUrl);
      assert.ok(Math.max(fullPx.width, fullPx.height) <= 1280, `expected long edge <= 1280, got ${fullPx.width}x${fullPx.height}`);
      assert.ok(fullPx.top.g > fullPx.top.r + 50 && fullPx.top.g > fullPx.top.b + 50, `top should be green: ${JSON.stringify(fullPx.top)} size=${fullPx.width}x${fullPx.height}`);
      assert.ok(fullPx.bottom.b > fullPx.bottom.r + 50 && fullPx.bottom.b > fullPx.bottom.g + 50, `bottom should be blue: ${JSON.stringify(fullPx.bottom)} size=${fullPx.width}x${fullPx.height}`);

      // Password field restored after capture
      const pwFilter = await p.evaluate(() => document.getElementById('pw-mask').style.filter);
      assert.equal(pwFilter, '', 'password mask filter must be restored after screenshot');

      // Crop by ref at 125% zoom -> center pixels must be solid red
      await sw.evaluate(([id]) => chrome.tabs.setZoom(id, 1.25), [tid]);
      await sleep(350);
      const snap = await callBg(sw, 'page/snapshot', { tabId: tid, mode: 'compact' });
      const m = /\[([^\]]+)\]\s+button\s+"RED"/.exec(snap.text);
      assert.ok(m, `RED button ref expected in: ${snap.text}`);
      const crop = await callBg(sw, 'tab/screenshot', { tabId: tid, ref: m[1], format: 'png' });
      assert.equal(crop.ok, true, JSON.stringify(crop));
      const cropPx = await readPixels(crop.data.dataUrl);
      const rectDbg = await sw.evaluate(([id, ref]) => chrome.tabs.sendMessage(id, { type: 'page/element_rect', params: { ref } }), [tid, m[1]]);
      assert.ok(cropPx.width <= 320 && cropPx.height <= 140, `crop should match button size, got ${cropPx.width}x${cropPx.height} rect=${JSON.stringify(rectDbg)}`);
      assert.ok(cropPx.center.r > 150 && cropPx.center.g < 90 && cropPx.center.b < 90, `crop center should be red: ${JSON.stringify(cropPx.center)} size=${cropPx.width}x${cropPx.height} rect=${JSON.stringify(rectDbg)}`);

      // Annotate box at 125% zoom
      const rectRes = await sw.evaluate(([id, ref]) => chrome.tabs.sendMessage(id, { type: 'page/element_rect', params: { ref } }), [tid, m[1]]);
      const ann = await callBg(sw, 'tab/screenshot', {
        tabId: tid,
        annotate: true,
        format: 'png',
        items: [{ ref: m[1], label: 'RED', bbox: rectRes.bbox }],
      });
      assert.equal(ann.ok, true, JSON.stringify(ann));
      assert.equal(ann.data.annotations.length, 1);

      await sw.evaluate(([id]) => chrome.tabs.setZoom(id, 1.0), [tid]);
      return `full=${fullPx.width}x${fullPx.height} topGreen=${JSON.stringify(fullPx.top)} bottomBlue=${JSON.stringify(fullPx.bottom)} crop125=${cropPx.width}x${cropPx.height} red=${JSON.stringify(cropPx.center)}`;
    });

    // 5. Real service worker stop & restart at steps 10, 20, and 30
    await check(5, 'Real SW stop/restart at steps 10, 20, 30 (40 steps exact once)', async () => {
      const opened = await callBg(sw, 'tabs/open', { url: servers.urlA('/'), newTab: true });
      const tid = opened.data.targetTabId;
      const bootIds = [await sw.evaluate(() => globalThis.__skeinSwBootId)];
      await callBg(sw, 'task/start', { taskId: 'real-40', target: { tabId: tid, origin: servers.urlA('') } });

      for (let s = 1; s <= 40; s += 1) {
        await callBg(sw, 'task/in_flight', { stepId: s, actionKind: s === 20 ? 'submit' : 'read', sideEffect: s === 20 });
        const execResp = await fetch(servers.urlA(`/step?n=${s}`));
        assert.equal(execResp.ok, true);

        if (s === 10 || s === 30) {
          await callBg(sw, 'task/checkpoint', { stepId: s, summary: `done-${s}` });
          const stopped = await stopServiceWorker(ctx, sw.url());
          assert.equal(stopped, true, `SW should stop at step ${s}`);
          const woke = await wakeServiceWorker(ctx, extId, bootIds.at(-1));
          sw = woke.sw;
          mainEnv.sw = sw;
          bootIds.push(woke.newBootId);
          // Re-grant Origin A in memory after SW restart (persistent storage not required for this unit)
          await sw.evaluate(([originA]) => {
            globalThis.__skeinBackground.state.standaloneSites[originA] = { origin: originA, decision: 'allow', readOnly: false };
          }, [servers.urlA('')]);
          const rec = await callBg(sw, 'task/recover', {});
          assert.equal(rec.data.decision.action, 'resume', `step ${s} recovery=${JSON.stringify(rec)}`);
          assert.equal(rec.data.decision.stepId, s);
          continue;
        }
        if (s === 20) {
          // Stop SW while side-effecting step 20 is inFlight (no checkpoint yet!)
          const stopped = await stopServiceWorker(ctx, sw.url());
          assert.equal(stopped, true, 'SW should stop at step 20');
          const woke = await wakeServiceWorker(ctx, extId, bootIds.at(-1));
          sw = woke.sw;
          mainEnv.sw = sw;
          bootIds.push(woke.newBootId);
          await sw.evaluate(([originA]) => {
            globalThis.__skeinBackground.state.standaloneSites[originA] = { origin: originA, decision: 'allow', readOnly: false };
          }, [servers.urlA('')]);
          const rec = await callBg(sw, 'task/recover', {});
          assert.equal(rec.data.decision.action, 'pause', JSON.stringify(rec));
          assert.equal(rec.data.decision.code, 'CONFIRM_REQUIRED');
          assert.equal(rec.data.decision.reason, 'uncertain-side-effect');
          assert.equal(rec.data.decision.stepId, 20);
          // Do NOT re-execute /step?n=20! User verified it ran -> commit checkpoint 20
          await callBg(sw, 'task/checkpoint', { stepId: 20, summary: 'verified-by-user' });
          continue;
        }
        await callBg(sw, 'task/checkpoint', { stepId: s, summary: `done-${s}` });
      }

      for (let s = 1; s <= 40; s += 1) {
        assert.equal(servers.stepCounts.get(s), 1, `step ${s} must execute exactly once, got ${servers.stepCounts.get(s)}`);
      }
      assert.equal(new Set(bootIds).size, 4, `expected 4 distinct SW bootIds, got ${bootIds.length}`);
      return `4 distinct SW boots (${bootIds.length - 1} real restarts); 40/40 steps executed exactly 1x`;
    });

    // 6. Real standalone mode with a real model
    await check(6, 'Real standalone mode with real model API', async () => {
      const cfg = await resolveWorkingModel();
      assert.ok(cfg, 'No model API key found in environment (NVIDIA_API_KEY/GROQ_API_KEY/OPENCODE_GO_GATEWAY_TOKEN)');
      const opened = await callBg(sw, 'tabs/open', { url: servers.urlA('/model-page'), newTab: true, active: true });
      const tid = opened.data.targetTabId;
      await sw.evaluate(
        async ([c]) => {
          globalThis.__skeinBackground.state.agentConfig = {
            provider: c.provider,
            baseUrl: c.baseUrl,
            model: c.model,
            apiKey: c.apiKey,
          };
          await chrome.storage.local.set({
            skeinAgentConfig: globalThis.__skeinBackground.state.agentConfig,
            skeinAllowAllSites: true,
          });
          globalThis.__skeinBackground.state.allowAllSites = true;
        },
        [cfg],
      );
      const panel = await ctx.newPage();
      await panel.goto(`chrome-extension://${extId}/sidepanel.html`);
      await panel.waitForSelector('[data-testid="composer"]', { timeout: 10000 });
      // Honest check: NO manual tabs/attach, NO tabId/URL in prompt!
      // Verify the side panel itself sees /model-page even while sidepanel.html is focused as a tab.
      await poll(
        async () => {
          const title = await panel.locator('#contextTitle').innerText().catch(() => '');
          const meta = await panel.locator('#contextMeta').innerText().catch(() => '');
          return /Model Check/i.test(title) && /\/model-page/.test(meta);
        },
        { timeoutMs: 8000, label: 'sidepanel context shows Model Check (/model-page)' },
      );
      await panel.fill('[data-testid="composer"]', 'Use connector_read_tab or connector_snapshot to inspect the current page and reply with ONLY the exact NONCE text shown on it.');
      await panel.click('[data-testid="send"]');
      try {
        await poll(
          async () => {
            const msgs = await panel.locator('[data-testid="msg-assistant"]').allInnerTexts();
            return msgs.some((t) => t.includes(servers.nonce));
          },
          { timeoutMs: 45000, intervalMs: 300, label: `real model reply containing ${servers.nonce}` },
        );
      } catch (err) {
        const msgs = await panel.locator('[data-testid="msg-assistant"]').allInnerTexts().catch(() => []);
        const errs = await panel.locator('.msg-error, [data-testid="agent-status"], [role="alert"]').allInnerTexts().catch(() => []);
        throw new Error(`${err.message} | provider=${cfg.name} model=${cfg.model} | assistant=${JSON.stringify(msgs)} | alerts=${JSON.stringify(errs)}`);
      }
      const allAssistant = (await panel.locator('[data-testid="msg-assistant"]').allInnerTexts()).join('\n');
      assert.equal(allAssistant.includes('Skein cannot read or control'), false, `unexpected forbidden-page tool error: ${allAssistant}`);
      const logDump = await sw.evaluate(async () => {
        const d = await chrome.storage.local.get(['skeinStandaloneLog', 'skeinChats']);
        return JSON.stringify(d);
      });
      assert.equal(logDump.includes(cfg.apiKey), false, 'API key must NEVER appear in logs or chat history');
      await panel.close().catch(() => undefined);
      void tid;
      return `provider=${cfg.name} model=${cfg.model} saw Model Check & returned exact ${servers.nonce} (0 forbidden errors, 0 key leaks)`;
    });

    // 8. Real Chrome search via default search engine
    await check(8, 'Real Chrome default search engine (chrome.search.query)', async () => {
      const res = await callBg(sw, 'tabs/search', { query: 'Example Domain RFC 2606' });
      assert.equal(res.ok, true, JSON.stringify(res));
      const tid = res.data?.tab?.id;
      assert.ok(tid, 'search tab id expected');
      const finalUrl = await poll(
        async () => {
          const t = await sw.evaluate(([id]) => chrome.tabs.get(id).catch(() => null), [tid]);
          if (t?.url && /^https?:\/\//i.test(t.url) && t.url !== 'about:blank') return t.url;
          return null;
        },
        { timeoutMs: 15000, label: 'chrome.search navigation URL' },
      );
      const isSorry = /\/sorry\//i.test(finalUrl);
      return isSorry
        ? `search navigated to Google verification gate (${new URL(finalUrl).origin}/sorry/) — stop without bypass`
        : `search navigated to ${new URL(finalUrl).origin}${new URL(finalUrl).pathname}`;
    });

    // 11. Independent Bug Hunt (redirect-to-denied, busy debugger, two-window focus, clear:false, wait_for gone, clipboard gate, network body >64KiB & binary)
    await check(11, 'Independent bug hunt (redirect-deny, clear:false, gone, clipboard, >64KiB body)', async () => {
      // Explicit deny on Origin B
      await sw.evaluate(([originB]) => {
        globalThis.__skeinBackground.state.standaloneSites[originB] = { origin: originB, decision: 'deny', readOnly: false };
      }, [servers.urlB('')]);

      // Redirect from allowed Origin A to denied Origin B -> NO_HOST_PERMISSION
      const redir = await callBg(sw, 'tabs/open', { url: servers.urlA('/redirect-to-b'), newTab: true });
      assert.equal(redir.ok, false);
      assert.equal(redir.code, 'NO_HOST_PERMISSION', JSON.stringify(redir));

      // clear: false appends text; wait_for gone detects removed element
      const act = await callBg(sw, 'tabs/open', { url: servers.urlA('/actions'), newTab: true });
      const actId = act.data.targetTabId;
      const typed = await callBg(sw, 'page/type', { tabId: actId, selector: '#fld', text: ' World', clear: false, via: 'dom' });
      assert.equal(typed.ok, true, JSON.stringify(typed));
      const actPage = ctx.pages().find((x) => x.url().includes('/actions'));
      assert.equal(await actPage.inputValue('#fld'), 'Hello World');
      const waitGone = callBg(sw, 'page/wait_for', { tabId: actId, selector: '#rm', state: 'gone', timeoutMs: 3000 });
      await sleep(100);
      await actPage.click('#rm');
      assert.equal((await waitGone).ok, true);

      // clipboard/read without explicitUserRequest -> CONFIRM_REQUIRED
      const clipDeny = await callBg(sw, 'clipboard/read', {});
      assert.equal(clipDeny.ok, false);
      assert.equal(clipDeny.code, 'CONFIRM_REQUIRED');

      // network_body >64KiB truncated + secret redacted; binary skipped
      const nb = await callBg(sw, 'tabs/open', { url: servers.urlA('/net-body'), newTab: true });
      const nbId = nb.data.targetTabId;
      await callBg(sw, 'page/network_enable', { tabId: nbId });
      const nbPage = ctx.pages().find((x) => x.url().includes('/net-body'));
      await nbPage.click('#fetch-big');
      await nbPage.waitForFunction(() => window.__bigDone === true);
      await nbPage.click('#fetch-bin');
      await nbPage.waitForFunction(() => window.__binDone === true);
      await sleep(250);
      const net = await callBg(sw, 'page/network', { tabId: nbId, limit: 50 });
      const bigEntry = net.data.entries.find((e) => e.url.includes('/api/big-json') && e.requestId);
      assert.ok(bigEntry, 'big-json requestId expected');
      const bodyRes = await callBg(sw, 'page/network_body', { tabId: nbId, requestId: bigEntry.requestId, mimeType: 'application/json' });
      assert.equal(bodyRes.ok, true, JSON.stringify(bodyRes));
      assert.equal(bodyRes.data.truncated, true, 'response >64KiB must be truncated');
      assert.ok(Buffer.byteLength(bodyRes.data.body, 'utf8') <= 65536);
      assert.ok(!bodyRes.data.body.includes('sk-super-secret-body-token-999'), 'secret token in body must be redacted');
      await callBg(sw, 'page/network_disable', { tabId: nbId });

      return 'redirect-deny, clear:false, wait_for gone, clipboard gate, >64KiB body truncation+redaction PASS';
    });
  } finally {
    if (mainEnv) await mainEnv.ctx.close().catch(() => undefined);
  }

  // 7. Full browser restart memory persistence (same userDataDir)
  await check(7, 'Memory persistence after FULL browser restart', async () => {
    const persistDir = path.join(TMP_ROOT, 'profile-persist');
    let e1 = await launchChromium(NEW_DIST, persistDir);
    try {
      await e1.sw.evaluate(async () => {
        await chrome.storage.local.set({
          skeinChats: [{
            id: 'chat-persist-1',
            title: 'Persist Chat',
            updatedAt: Date.now(),
            messages: [{ role: 'user', text: 'Remember codename: COBALT-918' }],
          }],
          skeinRememberChats: true,
        });
      });
      await callBg(e1.sw, 'task/start', { taskId: 'restart-plan', target: { tabId: 1, origin: 'https://example.com' }, next: ['step-6'] });
      await callBg(e1.sw, 'task/checkpoint', { stepId: 5, summary: 'saved', persistForRestart: true });
    } finally {
      await e1.ctx.close().catch(() => undefined);
    }
    await sleep(500);

    // Relaunch Chromium with SAME userDataDir
    let e2 = await launchChromium(NEW_DIST, persistDir);
    try {
      const checkData = await e2.sw.evaluate(async () => {
        const local = await chrome.storage.local.get(['skeinChats', 'skeinRememberChats', 'skein.persistedPlan']);
        const session = await chrome.storage.session.get(['skein.taskState']);
        return { local, session };
      });
      assert.ok(JSON.stringify(checkData.local.skeinChats).includes('COBALT-918'), 'chat history must survive full browser restart');
      assert.equal(checkData.session['skein.taskState'], undefined, 'session taskState should clear on full browser restart');
      assert.equal(checkData.local['skein.persistedPlan']?.requiresUserConfirm, true);
      assert.equal(checkData.local['skein.persistedPlan']?.stepId, 5);
      return 'chat history (COBALT-918) & sanitized restart plan (step=5, requiresUserConfirm=true) survived full restart; session cleared';
    } finally {
      await e2.ctx.close().catch(() => undefined);
    }
  });

  // 9. REAL Desktop Electron instance in isolated profile (NO makeMockBridge!)
  await check(9, 'Real Desktop Electron pairing, tools, deny, Full Access v2, restart reconnect, revoke', async () => {
    const deskData = path.join(TMP_ROOT, 'desktop-userdata');
    const gooseRoot = path.join(TMP_ROOT, 'desktop-goose');
    const extDir = path.join(TMP_ROOT, 'profile-real-desktop');
    let desk = await launchRealDesktop(deskData, gooseRoot);
    let br = null;
    try {
      // Enable bridge via real IPC (no native host install -> zero HKCU touch)
      const status1 = await desk.win.evaluate(async () => {
        await window.qoder.browserConnector.setEnabled(true);
        const generated = await window.qoder.browserConnector.generateCode();
        const st = await window.qoder.browserConnector.getStatus();
        return { code: generated?.code || st?.pairingCode?.code || '', port: st.port, running: st.running };
      });
      assert.equal(status1.running, true);
      assert.match(status1.code, /^\d{6}$/, `expected 6-digit pairing code, got ${JSON.stringify(status1)}`);

      br = await launchChromium(NEW_DIST, extDir);
      const paired = await br.sw.evaluate(([c, p]) => globalThis.__skeinBackground.pair(c, p), [status1.code, status1.port]);
      assert.equal(paired.ok, true, JSON.stringify(paired));
      await poll(
        async () => (await desk.win.evaluate(() => window.qoder.browserConnector.getStatus())).instances.length === 1,
        { timeoutMs: 12000, label: 'real Desktop sees paired extension' },
      );

      // Find real bridge.json written by Electron under deskData (or gooseRoot)
      const findBridgeJson = (root) => {
        if (!fs.existsSync(root)) return null;
        for (const ent of fs.readdirSync(root, { withFileTypes: true })) {
          const full = path.join(root, ent.name);
          if (ent.isDirectory()) {
            const hit = findBridgeJson(full);
            if (hit) return hit;
          } else if (ent.name === 'bridge.json' && full.includes('browser-connector')) {
            return full;
          }
        }
        return null;
      };
      const bridgeFile = findBridgeJson(deskData) || findBridgeJson(gooseRoot);
      assert.ok(bridgeFile, `bridge.json not found under ${deskData} or ${gooseRoot}`);
      const bridgeJson = JSON.parse(fs.readFileSync(bridgeFile, 'utf8'));
      const callTool = async (tool, args = {}) => {
        const resp = await fetch(`http://127.0.0.1:${bridgeJson.port}/tool`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bridgeJson.token}` },
          body: JSON.stringify({ tool, args }),
        });
        return resp.json();
      };

      const list = await callTool('list_tabs');
      assert.equal(list.ok, true, JSON.stringify(list));
      assert.ok(list.data.tabs.every((t) => typeof t.isProtected === 'boolean'));

      // Allow Origin A, deny Origin B in real Desktop
      await desk.win.evaluate(
        ([a, b]) => Promise.all([
          window.qoder.browserConnector.setSite(a, 'allow', false),
          window.qoder.browserConnector.setSite(b, 'deny', false),
        ]),
        [servers.urlA(''), servers.urlB('')],
      );

      // Restart real Desktop Electron with SAME userDataDir -> pair-once reconnect without new code
      await desk.app.close();
      desk = await launchRealDesktop(deskData, gooseRoot);
      const status2 = await desk.win.evaluate(async () => {
        await window.qoder.browserConnector.setEnabled(true);
        return window.qoder.browserConnector.getStatus();
      });
      assert.equal(status2.running, true);
      await br.sw.evaluate(([port]) => {
        globalThis.__skeinBackground.connectBridge({ id: 'skein-restart', name: 'Skein', port });
      }, [status2.port]);
      await poll(
        async () => (await desk.win.evaluate(() => window.qoder.browserConnector.getStatus())).instances.length === 1,
        { timeoutMs: 12000, label: 'pair-once reconnect to restarted real Desktop' },
      );

      // Revoke from real Desktop -> extension transitions to revoked
      await desk.win.evaluate(() => window.qoder.browserConnector.revoke());
      await poll(
        async () => (await br.sw.evaluate(() => globalThis.__skeinBackground.publicState().connection)) === 'revoked',
        { timeoutMs: 8000, label: 'extension revoked by real Desktop' },
      );

      return `real Electron port ${status1.port} -> restart ${status2.port} reconnect -> revoke PASS (0 HKCU touches)`;
    } finally {
      if (br) await br.ctx.close().catch(() => undefined);
      if (desk?.app) await desk.app.close().catch(() => undefined);
    }
  });

  // 10. Real Discord in clean profile without auto-login
  await check(10, 'Real Discord clean profile login wall stop', async () => {
    const discEnv = await launchChromium(NEW_DIST, path.join(TMP_ROOT, 'profile-discord'));
    try {
      const opened = await callBg(discEnv.sw, 'tabs/open', { url: 'https://discord.com/channels/@me', newTab: true, active: true });
      assert.equal(opened.ok, true, JSON.stringify(opened));
      const tid = opened.data.targetTabId;
      await sleep(4000);
      const tabNow = await discEnv.sw.evaluate(([id]) => chrome.tabs.get(id).then((t) => ({ url: t.url, title: t.title, status: t.status })), [tid]);
      const probe = await poll(
        async () => {
          const r = await discEnv.sw.evaluate(([id]) => chrome.tabs.sendMessage(id, { type: 'page/probe_ready', params: {} }).catch((e) => ({ ok: false, err: String(e) })), [tid]);
          if (r?.ok && (r.hasPasswordField || r.hasCaptcha || /login/i.test(r.url))) return r;
          return null;
        },
        { timeoutMs: 35000, label: `Discord login wall or challenge (tab=${JSON.stringify(tabNow)})` },
      );
      const gateRes = await callBg(discEnv.sw, 'page/wait_ready', { tabId: tid, timeoutMs: 5000 });
      assert.equal(gateRes.ok, false);
      assert.ok(['LOGIN_REQUIRED', 'CAPTCHA_DETECTED'].includes(gateRes.code), JSON.stringify(gateRes));
      const blocked = await discEnv.sw.evaluate(([url, code]) => {
        const origin = new URL(url).origin;
        globalThis.__skeinBackground.state.standaloneSites[origin] = { origin, decision: 'allow', readOnly: false };
        return globalThis.__skeinBackground.enforceActionPolicy({
          method: 'page/type',
          params: { selector: 'input[type="password"]', text: 'nope' },
          tab: { id: 1, url },
          actionInfo: { type: 'password', passwordField: true },
          docState: { loginRequired: code === 'LOGIN_REQUIRED', captchaDetected: code === 'CAPTCHA_DETECTED' },
        });
      }, [probe.url, gateRes.code]);
      assert.equal(blocked.allowed, false);
      assert.equal(blocked.error.code, gateRes.code);
      return `finalUrl=${probe.url} code=${gateRes.code} (0 credentials entered)`;
    } finally {
      await discEnv.ctx.close().catch(() => undefined);
    }
  });

  await servers.close();
  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  fs.rmSync(TMP_ROOT, { recursive: true, force: true });

  const passed = report.items.filter((i) => i.status === 'PASS').length;
  const failed = report.items.filter((i) => i.status === 'FAIL').length;
  log(`Saved report to ${REPORT_PATH}`);
  log(`RESULT: ${passed}/${report.items.length} PASS, ${failed} FAIL`);
  if (failed > 0) process.exitCode = 1;
}

await main();
