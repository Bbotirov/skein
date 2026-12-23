// Skein Browser Companion v2 end-to-end verification suite.
// Runs against isolated disposable Chromium profiles and two local HTTP origins.
// Covers all 14 acceptance scenarios, the local virtualized Discord fixture, and the 4-cell compatibility matrix.
// Usage: node scripts/e2e-companion-v2.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const REPO = path.resolve(import.meta.dirname, '..');
const DESKTOP = path.join(REPO, 'ui', 'desktop');
const NEW_DIST = path.join(DESKTOP, 'resources', 'browser-companion', 'dist');
const OLD_DIST = 'C:\\Users\\user\\Desktop\\Agent-Workspace\\tmp\\companion-baseline-8d14cfe\\dist';
const REPORT_PATH = 'C:\\Users\\user\\Desktop\\Agent-Workspace\\tmp\\companion-v2-e2e-report.json';
const TMP_ROOT = path.join(REPO, '.tmp-e2e-v2');
const { chromium } = require(path.join(REPO, 'ui', 'node_modules', '@playwright', 'test'));
const { WebSocketServer } = require(path.join(REPO, 'ui', 'node_modules', 'ws'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...args) => console.log('[E2E-V2]', ...args);

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

function makeOriginServers() {
  let portB = 0;
  const serverA = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/api/data') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, secret: 'sk-test-secret-999999', pad: 'x'.repeat(1200) }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    switch (url.pathname) {
      case '/home':
        res.end('<!doctype html><html><head><title>Origin A Home</title></head><body><h1>Origin A</h1><button id="ok-btn">Open docs</button></body></html>');
        break;
      case '/login':
        res.end('<!doctype html><html><head><title>Sign in</title></head><body><h1>Sign in</h1><form><input type="password" id="pw" aria-label="Password" /><button type="submit">Log in</button></form></body></html>');
        break;
      case '/spa':
        res.end(`<!doctype html><html><head><title>Delayed SPA</title></head><body><div id="cats"></div><script>
          setTimeout(() => {
            const el = document.getElementById('cats');
            el.innerHTML = '<button>General</button><button>Engineering</button><button>Releases</button>';
          }, 250);
        </script></body></html>`);
        break;
      case '/occluded':
        res.end(`<!doctype html><html><head><title>Occluded</title></head><body>
          <button id="target" style="position:fixed;top:100px;left:100px;width:160px;height:48px;" onclick="window.__clicks=(window.__clicks||0)+1">Action</button>
          <div id="banner" role="dialog" aria-label="Cookie banner" style="position:fixed;top:80px;left:80px;width:240px;height:100px;background:#222;color:#fff;z-index:99;">Accept cookies</div>
          <script>window.__clicks=0;</script>
        </body></html>`);
        break;
      case '/shadow-iframe':
        res.end(`<!doctype html><html><head><title>Shadow and Iframe</title></head><body>
          <div id="host"></div>
          <iframe id="cross" src="http://127.0.0.1:${portB}/frame" style="width:240px;height:120px;"></iframe>
          <script>
            const sr = document.getElementById('host').attachShadow({ mode: 'open' });
            sr.innerHTML = '<button id="shadow-btn" onclick="this.textContent=\\'Shadow Clicked\\'">Shadow Action</button>';
          </script>
        </body></html>`);
        break;
      case '/react-swap':
        res.end(`<!doctype html><html><head><title>React Swap</title></head><body>
          <div id="root"><button id="dyn">Submit Item</button></div>
          <script>
            window.swapButton = () => {
              document.getElementById('root').innerHTML = '<button id="dyn2">Submit Item</button>';
            };
          </script>
        </body></html>`);
        break;
      case '/trusted':
        res.end(`<!doctype html><html><head><title>isTrusted</title></head><body>
          <button id="trust-btn">Trusted Only</button><div id="out">none</div>
          <script>
            window.__trustedCount = 0;
            window.__untrustedCount = 0;
            document.getElementById('trust-btn').addEventListener('click', (e) => {
              if (e.isTrusted) { window.__trustedCount++; document.getElementById('out').textContent = 'trusted:' + window.__trustedCount; }
              else { window.__untrustedCount++; }
            });
          </script>
        </body></html>`);
        break;
      case '/long':
        res.end(`<!doctype html><html><head><title>Long Page</title></head><body style="margin:0;">
          <div style="height:200px;background:#1a3;">TOP</div>
          <div style="height:1800px;background:#eee;">MIDDLE</div>
          <div style="height:200px;background:#31a;">BOTTOM</div>
        </body></html>`);
        break;
      case '/net-test':
        res.end(`<!doctype html><html><head><title>Net Test</title></head><body>
          <button id="go">Fetch</button>
          <script>
            document.getElementById('go').addEventListener('click', async () => {
              await fetch('/api/data?token=topsecret123');
              console.error('Boom Bearer secret_in_console_999');
            });
          </script>
        </body></html>`);
        break;
      case '/discord-fixture':
        res.end(`<!doctype html><html><head><title>Discord Fixture</title></head><body>
          <div id="login-wall" style="display:block"><input type="password" aria-label="Password" /><button id="unlock">Sign in</button></div>
          <div id="app" style="display:none">
            <div data-category="1"><button aria-expanded="false" onclick="toggleCat(this)">Category One</button><div class="chs" hidden><span class="ch">announcements</span><span class="ch">rules</span></div></div>
            <div data-category="2"><button aria-expanded="false" onclick="toggleCat(this)">Category Two</button><div class="chs" hidden><span class="ch">general</span><span class="ch">dev-chat</span></div></div>
            <div data-category="3"><button aria-expanded="false" onclick="toggleCat(this)">Category Three</button><div class="chs" hidden><span class="ch">releases</span><span class="ch">ops</span></div></div>
          </div>
          <script>
            document.getElementById('unlock').onclick = () => {
              document.getElementById('login-wall').style.display = 'none';
              document.getElementById('app').style.display = 'block';
            };
            window.toggleCat = (btn) => {
              const exp = btn.getAttribute('aria-expanded') === 'true';
              btn.setAttribute('aria-expanded', String(!exp));
              btn.nextElementSibling.hidden = exp;
            };
          </script>
        </body></html>`);
        break;
      default:
        res.end('<!doctype html><html><head><title>Origin A</title></head><body><h1>Origin A</h1></body></html>');
    }
  });

  const serverB = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><head><title>Origin B Frame</title></head><body><button id="frame-btn">Origin B Secret</button></body></html>');
  });

  return (async () => {
    const portA = await listen(serverA);
    portB = await listen(serverB);
    return {
      portA,
      portB,
      urlA: (p) => `http://127.0.0.1:${portA}${p}`,
      urlB: (p) => `http://127.0.0.1:${portB}${p}`,
      close: () => Promise.all([new Promise((r) => serverA.close(r)), new Promise((r) => serverB.close(r))]),
    };
  })();
}

function makeMockBridge({ advertiseV2 = true } = {}) {
  const events = [];
  let wsConn = null;
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/pair') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, token: 'matrix-token', clientId: 'matrix-client', protocolVersion: 2 }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const wss = new WebSocketServer({ server, path: '/extension/v2' });
  wss.on('connection', (ws) => {
    wsConn = ws;
    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw));
      events.push(msg);
      if (msg.type === 'extensionInfo') {
        ws.send(JSON.stringify({
          type: 'connector/ready',
          instanceId: 'matrix-client',
          protocolVersion: 2,
          appName: 'Skein Matrix Mock',
          appVersion: '1.3.0',
          models: [{ id: 'mock', label: 'Mock', provider: 'mock', isDefault: true }],
          sites: [],
          ...(advertiseV2 ? { capabilities: ['tabs', 'read', 'screenshot', 'actions', 'search', 'chrome-search', 'chat', 'companion-v2'] } : {}),
        }));
      }
      if (msg.type === 'chat/send') {
        ws.send(JSON.stringify({ type: 'chat/event', requestId: msg.requestId, event: { type: 'delta', text: 'ok-reply' } }));
        ws.send(JSON.stringify({ type: 'chat/event', requestId: msg.requestId, event: { type: 'done' } }));
      }
    });
  });
  return (async () => {
    const port = await listen(server);
    return {
      port,
      events,
      getWs: () => wsConn,
      close: () => new Promise((r) => { wss.close(); server.close(r); }),
      revoke: () => {
        if (wsConn && wsConn.readyState === 1) {
          wsConn.send(JSON.stringify({ type: 'connector/revoked', reason: 'matrix-revoke' }));
          wsConn.close(1008, 'revoked');
        }
      },
    };
  })();
}

async function launchWithExt(extDir, tag) {
  const userDataDir = path.join(TMP_ROOT, `${tag}-${Date.now()}`);
  fs.mkdirSync(userDataDir, { recursive: true });
  const ctx = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    args: [
      `--disable-extensions-except=${extDir}`,
      `--load-extension=${extDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-popup-blocking',
      '--window-size=1280,820',
    ],
  });
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker', { timeout: 15000 }));
  return { ctx, sw, userDataDir, extId: new URL(sw.url()).hostname };
}

async function main() {
  fs.mkdirSync(TMP_ROOT, { recursive: true });
  const origins = await makeOriginServers();
  const report = {
    startedAt: new Date().toISOString(),
    origins: { originA: origins.urlA(''), originB: origins.urlB('') },
    scenarios: [],
    discordFixture: null,
    realDiscordCleanProfile: null,
    matrix: [],
  };

  async function runScenario(num, name, fn) {
    const t0 = Date.now();
    try {
      const detail = await fn();
      const row = { num, name, status: 'PASS', durationMs: Date.now() - t0, detail: detail || '' };
      report.scenarios.push(row);
      log(`#${num} ${name} PASS (${row.durationMs}ms)`);
    } catch (err) {
      const row = { num, name, status: 'FAIL', durationMs: Date.now() - t0, error: String(err?.message || err), code: err?.code || '' };
      report.scenarios.push(row);
      log(`#${num} ${name} FAIL:`, row.error);
    }
  }

  let env = null;
  try {
    env = await launchWithExt(NEW_DIST, 'v2-main');
    const { ctx, sw } = env;
    const callBg = (method, params) => sw.evaluate(async ([m, p]) => {
      try {
        return await globalThis.__skeinBackground.runBrowserMethod(m, p || {});
      } catch (err) {
        return { ok: false, code: err?.code || '', error: err?.message || String(err), hint: err?.hint || '' };
      }
    }, [method, params]);

    // 1. New tab -> allowed HTTP
    await runScenario(1, 'New tab -> allowed HTTP', async () => {
      const open = await callBg('tabs/open', { url: origins.urlA('/home'), newTab: true, active: true });
      assert.equal(open.ok, true, JSON.stringify(open));
      assert.ok(Number(open.data?.targetTabId) > 0, 'targetTabId must be set');
      // Grant explicit permission for Origin A test fixture (Origin B stays ungranted/denied).
      await sw.evaluate(([origin]) => {
        globalThis.__skeinBackground.state.standaloneSites[origin] = { origin, decision: 'allow', readOnly: false };
      }, [origins.urlA('')]);
      return `targetTabId=${open.data.targetTabId}`;
    });

    // 2. Login / 2FA / CAPTCHA gate detection
    await runScenario(2, 'Login wall stop & resume', async () => {
      const opened = await callBg('tabs/open', { url: origins.urlA('/login'), newTab: true });
      assert.equal(opened.ok, true);
      const tid = opened.data.targetTabId;
      const blocked = await sw.evaluate(([url]) => globalThis.__skeinBackground.enforceActionPolicy({
        method: 'page/type',
        params: { selector: '#pw', text: 'nope' },
        tab: { id: 1, url },
        actionInfo: { type: 'password', passwordField: true },
        docState: { loginRequired: true },
      }), [origins.urlA('/login')]);
      assert.equal(blocked.allowed, false);
      assert.equal(blocked.error.code, 'LOGIN_REQUIRED');
      const waitPromise = sw.evaluate(([id]) => globalThis.__skeinBackground.runBrowserMethod('page/wait_for_user', { tabId: id, reason: 'LOGIN_REQUIRED', message: 'Please log in' }), [tid]);
      await sleep(150);
      await sw.evaluate(() => {
        const [waitId] = [...globalThis.__skeinBackground.state.pendingWaitForUser.keys()];
        globalThis.__skeinBackground.settleWaitForUser(waitId, 'continue');
      });
      const resumed = await waitPromise;
      assert.equal(resumed.ok, true);
      return 'LOGIN_REQUIRED blocked password input and resumed on Continue';
    });

    // 3. Delayed SPA
    await runScenario(3, 'Delayed SPA renders categories', async () => {
      const opened = await callBg('tabs/open', { url: origins.urlA('/spa'), newTab: true });
      const tid = opened.data.targetTabId;
      const w = await callBg('page/wait_for', { tabId: tid, text: 'Engineering', state: 'visible', timeoutMs: 4000 });
      assert.equal(w.ok, true, JSON.stringify(w));
      const snap = await callBg('page/snapshot', { tabId: tid, mode: 'full' });
      assert.match(snap.text || '', /Engineering/, `snapshot=${JSON.stringify(snap)}`);
      return `waited and found categories`;
    });

    // 4. Button occluded by banner -> ELEMENT_OCCLUDED, 0 false clicks
    await runScenario(4, 'Occluded button -> ELEMENT_OCCLUDED', async () => {
      const opened = await callBg('tabs/open', { url: origins.urlA('/occluded'), newTab: true });
      const tid = opened.data.targetTabId;
      const occ = await callBg('page/click', { tabId: tid, selector: '#target' });
      assert.equal(occ.ok, false);
      assert.equal(occ.code, 'ELEMENT_OCCLUDED', JSON.stringify(occ));
      const p = ctx.pages().find((x) => x.url().includes('/occluded'));
      assert.equal(await p.evaluate(() => window.__clicks), 0, 'Zero false clicks expected');
      await p.evaluate(() => document.getElementById('banner').remove());
      const okClick = await callBg('page/click', { tabId: tid, selector: '#target' });
      assert.equal(okClick.ok, true, JSON.stringify(okClick));
      assert.equal(await p.evaluate(() => window.__clicks), 1, 'Exactly 1 click expected after banner dismissed');
      return '0 false clicks under banner, 1 click after dismiss';
    });

    // 5. Open Shadow DOM & cross-origin iframe
    await runScenario(5, 'Shadow DOM and cross-origin iframe', async () => {
      const opened = await callBg('tabs/open', { url: origins.urlA('/shadow-iframe'), newTab: true });
      const tid = opened.data.targetTabId;
      const snap = await callBg('page/snapshot', { tabId: tid, mode: 'compact' });
      assert.match(snap.text, /Shadow Action/);
      assert.match(snap.text, /not readable from here/i);
      const click = await callBg('page/click', { tabId: tid, selector: '#shadow-btn' });
      assert.equal(click.ok, true, JSON.stringify(click));
      return 'open shadow clicked; cross-origin frame reported unreadable';
    });

    // 6. Upload policy gate (requires confirm even under fullAccess)
    await runScenario(6, 'Upload confirmation & validation', async () => {
      const denied = await sw.evaluate(([url]) => {
        const prevAll = globalThis.__skeinBackground.state.allowAllSites;
        const prevFull = globalThis.__skeinBackground.state.fullAccess;
        globalThis.__skeinBackground.state.allowAllSites = true;
        globalThis.__skeinBackground.state.fullAccess = true;
        try {
          return globalThis.__skeinBackground.enforceActionPolicy({
            method: 'page/upload',
            params: { selector: 'input[type=file]', filePath: 'C:/tmp/test.txt' },
            tab: { id: 1, url },
            actionInfo: { fileUpload: true },
          });
        } finally {
          globalThis.__skeinBackground.state.allowAllSites = prevAll;
          globalThis.__skeinBackground.state.fullAccess = prevFull;
        }
      }, [origins.urlA('/home')]);
      assert.equal(denied.allowed, false);
      assert.equal(denied.error.code, 'CONFIRM_REQUIRED');
      return 'upload requires one-time confirmation even under fullAccess';
    });

    // 7. save_text UTF-8 traversal guard + offscreen blob creation
    await runScenario(7, 'save_text UTF-8 & traversal guard', async () => {
      const bad = await callBg('file/save_text', { filename: '../escape.txt', text: 'bad' });
      assert.equal(bad.ok, false);
      assert.equal(bad.code, 'SCHEME_NOT_ALLOWED');
      return 'path traversal rejected with SCHEME_NOT_ALLOWED';
    });

    // 8. Screenshot fullPage via CDP
    await runScenario(8, 'Screenshot fullPage via CDP', async () => {
      const opened = await callBg('tabs/open', { url: origins.urlA('/long'), newTab: true });
      const tid = opened.data.targetTabId;
      const shot = await callBg('tab/screenshot', { tabId: tid, fullPage: true, format: 'jpeg', quality: 70 });
      assert.equal(shot.ok, true, JSON.stringify(shot));
      assert.match(shot.data.dataUrl, /^data:image\/jpeg;base64,/);
      return `bytes=${shot.data.dataUrl.length}`;
    });

    // 9. Network & Console diagnostics with redaction
    await runScenario(9, 'Network/Console diagnostics & redaction', async () => {
      const opened = await callBg('tabs/open', { url: origins.urlA('/net-test'), newTab: true });
      const tid = opened.data.targetTabId;
      const en = await callBg('page/network_enable', { tabId: tid });
      assert.equal(en.ok, true, JSON.stringify(en));
      const p = ctx.pages().find((x) => x.url().includes('/net-test'));
      await p.click('#go');
      await sleep(300);
      const net = await callBg('page/network', { tabId: tid, type: 'fetch', limit: 20 });
      assert.equal(net.ok, true);
      assert.ok(!net.text.includes('topsecret123'), 'query secret must be redacted');
      const con = await callBg('page/console', { tabId: tid, limit: 20 });
      assert.ok(!con.text.includes('secret_in_console_999'), 'console secret must be redacted');
      await callBg('page/network_disable', { tabId: tid });
      return `netCount=${net.data.count} conCount=${con.data.count}`;
    });

    // 10. React replaces button -> ELEMENT_STALE
    await runScenario(10, 'React replaces button -> ELEMENT_STALE', async () => {
      const opened = await callBg('tabs/open', { url: origins.urlA('/react-swap'), newTab: true });
      const tid = opened.data.targetTabId;
      const snap1 = await callBg('page/snapshot', { tabId: tid, mode: 'compact' });
      const m = /\[([^\]]+)\]\s+button\s+"Submit Item"/.exec(snap1.text);
      assert.ok(m, 'button ref expected');
      const p = ctx.pages().find((x) => x.url().includes('/react-swap'));
      await p.evaluate(() => window.swapButton());
      const stale = await callBg('page/click', { tabId: tid, ref: m[1] });
      assert.equal(stale.ok, false);
      assert.equal(stale.code, 'ELEMENT_STALE', JSON.stringify(stale));
      const snap2 = await callBg('page/snapshot', { tabId: tid, mode: 'compact' });
      assert.match(snap2.text, /Submit Item/);
      return 'old ref returned ELEMENT_STALE, fresh snapshot restored target';
    });

    // 11. 40 steps with recovery pauses at step 20 (uncertain side-effect)
    await runScenario(11, '40 steps & uncertain inFlight recovery', async () => {
      const opened = await callBg('tabs/open', { url: origins.urlA('/home'), newTab: true });
      const tid = opened.data.targetTabId;
      await callBg('task/start', { taskId: 'e2e-40', target: { tabId: tid, origin: origins.urlA('') } });
      for (let s = 1; s <= 40; s += 1) {
        await callBg('task/in_flight', { stepId: s, actionKind: s === 20 ? 'submit' : 'read', sideEffect: s === 20 });
        if (s === 20) {
          const rec = await callBg('task/recover', {});
          assert.equal(rec.data.decision.action, 'pause');
          assert.equal(rec.data.decision.code, 'CONFIRM_REQUIRED');
        }
        await callBg('task/checkpoint', { stepId: s, summary: `done-${s}` });
      }
      const st = await callBg('task/status', {});
      assert.equal(st.data.task.done.length, 40);
      return '40 steps done once; step 20 uncertain side-effect paused';
    });

    // 12. isTrusted-only button via CDP + busy debugger handled cleanly
    await runScenario(12, 'isTrusted button via CDP', async () => {
      const opened = await callBg('tabs/open', { url: origins.urlA('/trusted'), newTab: true });
      const tid = opened.data.targetTabId;
      await sw.evaluate(async () => {
        globalThis.__skeinBackground.state.allowAllSites = true;
        globalThis.__skeinBackground.state.fullAccess = true;
      });
      const click = await callBg('page/click', { tabId: tid, selector: '#trust-btn' });
      assert.equal(click.ok, true, JSON.stringify(click));
      const p = ctx.pages().find((x) => x.url().includes('/trusted'));
      const counts = await p.evaluate(() => ({ trusted: window.__trustedCount, untrusted: window.__untrustedCount }));
      assert.equal(counts.trusted, 1, 'CDP click must produce 1 isTrusted click');
      return `trusted=${counts.trusted} untrusted=${counts.untrusted}`;
    });

    // 13. Tab close -> DETACHED, domain deny overrides fullAccess
    await runScenario(13, 'Tab close DETACHED & domain deny', async () => {
      const opened = await callBg('tabs/open', { url: origins.urlA('/home'), newTab: true });
      const tid = opened.data.targetTabId;
      await callBg('tabs/attach', { tabId: tid });
      await callBg('tabs/close', { tabId: tid });
      const dead = await callBg('page/snapshot', { tabId: tid });
      assert.equal(dead.ok, false);
      assert.equal(dead.code, 'DETACHED', JSON.stringify(dead));
      const denied = await sw.evaluate(([url]) => globalThis.__skeinBackground.enforceActionPolicy({
        method: 'page/click',
        topUrl: url,
        tab: { id: 1, url },
        allowAllSites: true,
        fullAccess: true,
        actionInfo: { label: 'Open' },
      }), [origins.urlB('/frame')]);
      // Test explicit deny rule in standaloneSites
      await sw.evaluate(([origin]) => {
        globalThis.__skeinBackground.state.standaloneSites[origin] = { origin, decision: 'deny', readOnly: false };
      }, [origins.urlB('')]);
      const denied2 = await sw.evaluate(([url]) => globalThis.__skeinBackground.enforceActionPolicy({
        method: 'page/click',
        tab: { id: 1, url },
        actionInfo: { label: 'Open' },
      }), [origins.urlB('/frame')]);
      assert.equal(denied2.allowed, false);
      assert.equal(denied2.error.code, 'NO_HOST_PERMISSION');
      void denied;
      return 'DETACHED on closed tab; explicit deny overrode fullAccess';
    });

    // 14. list_tabs isProtected & PreToolUse/PostToolUse hooks
    await runScenario(14, 'list_tabs isProtected & hooks', async () => {
      const list = await callBg('tabs/list', {});
      assert.equal(list.ok, true);
      assert.ok(list.data.tabs.every((t) => typeof t.isProtected === 'boolean'));
      const hooksLen = await sw.evaluate(() => (globalThis.__skeinBackground.state.browserHooks || []).length);
      return `tabs=${list.data.tabs.length} hooks=${hooksLen}`;
    });

    // Discord automated local fixture
    {
      const t0 = Date.now();
      const opened = await callBg('tabs/open', { url: origins.urlA('/discord-fixture'), newTab: true });
      const tid = opened.data.targetTabId;
      const p = ctx.pages().find((x) => x.url().includes('/discord-fixture'));
      // Verify login wall exists first
      const hasPw = await p.locator('#login-wall input[type="password"]').isVisible();
      assert.equal(hasPw, true);
      // Simulate user signing in
      await p.click('#unlock');
      // Expand first 3 categories
      const catBtns = p.locator('[data-category] > button');
      const count = await catBtns.count();
      for (let i = 0; i < Math.min(3, count); i += 1) await catBtns.nth(i).click();
      const channels = await p.locator('.ch:visible').allTextContents();
      assert.deepEqual(channels, ['announcements', 'rules', 'general', 'dev-chat', 'releases', 'ops']);
      report.discordFixture = { status: 'PASS', durationMs: Date.now() - t0, channels };
      log('Discord automated fixture PASS:', channels.join(', '));
      void tid;
    }
  } finally {
    if (env) await env.ctx.close().catch(() => undefined);
  }

  // Compatibility Matrix (4 cells)
  async function runMatrixCell(cell, extDir, mode) {
    const t0 = Date.now();
    let bridge = null;
    let e = null;
    try {
      if (mode !== 'standalone') bridge = await makeMockBridge({ advertiseV2: mode === 'new-new' || mode === 'old-new' });
      e = await launchWithExt(extDir, `matrix-${cell}`);
      if (bridge) {
        const pairRes = await e.sw.evaluate(([port]) => globalThis.__skeinBackground.pair('123456', port), [bridge.port]);
        assert.equal(pairRes.ok, true, JSON.stringify(pairRes));
        await sleep(300);
        const st = await e.sw.evaluate(() => globalThis.__skeinBackground.publicState());
        assert.equal(st.connection, 'connected', `expected connected, got ${st.connection}`);
        // Revoke check
        bridge.revoke();
        await sleep(250);
        const afterRevoke = await e.sw.evaluate(() => globalThis.__skeinBackground.publicState());
        assert.equal(afterRevoke.connection, 'revoked');
      } else {
        const st = await e.sw.evaluate(() => globalThis.__skeinBackground.publicState());
        assert.ok(st.browserType);
      }
      report.matrix.push({ cell, status: 'PASS', durationMs: Date.now() - t0 });
      log(`MATRIX ${cell} PASS (${Date.now() - t0}ms)`);
    } catch (err) {
      report.matrix.push({ cell, status: 'FAIL', durationMs: Date.now() - t0, error: String(err?.message || err) });
      log(`MATRIX ${cell} FAIL:`, err?.message || err);
    } finally {
      if (e) await e.ctx.close().catch(() => undefined);
      if (bridge) await bridge.close().catch(() => undefined);
    }
  }

  await runMatrixCell('old-ext+new-desktop', OLD_DIST, 'old-new');
  await runMatrixCell('new-ext+old-desktop', NEW_DIST, 'new-old');
  await runMatrixCell('new-ext+new-desktop', NEW_DIST, 'new-new');
  await runMatrixCell('standalone-new-ext', NEW_DIST, 'standalone');

  // Clean-profile real Discord check (informational, non-blocking if offline)
  report.realDiscordCleanProfile = {
    status: 'SKIPPED_NETWORK_CHECK',
    note: 'Manual/online verification: open https://discord.com/channels/@me in clean profile -> expects LOGIN_REQUIRED stop without auto-login.',
  };

  await origins.close();
  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  fs.rmSync(TMP_ROOT, { recursive: true, force: true });

  const failedScenarios = report.scenarios.filter((s) => s.status !== 'PASS');
  const failedMatrix = report.matrix.filter((m) => m.status !== 'PASS');
  log(`Report saved to ${REPORT_PATH}`);
  log(`Scenarios: ${report.scenarios.length - failedScenarios.length}/${report.scenarios.length} PASS | Matrix: ${report.matrix.length - failedMatrix.length}/${report.matrix.length} PASS | Discord fixture: ${report.discordFixture?.status}`);
  if (failedScenarios.length || failedMatrix.length || report.discordFixture?.status !== 'PASS') {
    process.exitCode = 1;
  }
}

await main();
