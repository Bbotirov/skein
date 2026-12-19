// S23.2 C3 empirical check on branded Chrome 159+ with a throwaway user-data-dir.
// It writes a free numbered HKCU ExtensionInstallForcelist value for Chrome and Edge, serves the loopback
// update.xml/skein.crx endpoint, inspects chrome://policy and the profile, and ALWAYS removes its own
// policy values (and empty keys/parents it created) and the temporary profile.
// On a non-corporate machine Chrome 159 may mark a self-hosted entry [BLOCKED] (only Chrome Web Store
// force-installs allowed); Chrome 160 prefixes the policy value with [BLOCKED] and reports a policy
// error status without the non-corporate warning wording. That empirical outcome is recorded and reported.
// Usage: node scripts/e2e-s23d-policy.mjs
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const REPO = path.resolve(import.meta.dirname, '..');
const RES = path.join(REPO, 'ui', 'desktop', 'resources', 'browser-companion');
const CRX = path.join(RES, 'skein.crx');
const SHOTS = path.join(REPO, 'docs', 'shots');
const EXT_ID = 'gogomfoklfffplkilfddhncghhlgmcln';
const POLICY_KEYS = {
  chrome: 'HKCU\\Software\\Policies\\Google\\Chrome\\ExtensionInstallForcelist',
  edge: 'HKCU\\Software\\Policies\\Microsoft\\Edge\\ExtensionInstallForcelist',
};
const PARENTS = {
  chrome: ['HKCU\\Software\\Policies\\Google\\Chrome'],
  edge: ['HKCU\\Software\\Policies\\Microsoft\\Edge'],
};
const CHROME_EXE = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { chromium } = require(path.join(REPO, 'ui', 'node_modules', '@playwright', 'test'));
const PROFILE = path.join(REPO, '.tmp-e2e-s23d-profile-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('[S23D-POLICY]', ...a);

function reg(args) {
  const r = spawnSync('reg.exe', args, { encoding: 'latin1', windowsHide: true });
  return { status: r.status ?? -1, output: `${r.stdout || ''}${r.stderr || ''}` };
}

function parseEntries(output) {
  const out = [];
  for (const line of String(output || '').split(/\r?\n/)) {
    const m = /^\s+(\S+)\s+REG_(?:EXPAND_)?SZ\s+(.*)$/i.exec(line);
    if (m) out.push({ name: m[1], data: m[2].trim() });
  }
  return out;
}

function queryEntries(key) {
  const r = reg(['query', key]);
  return r.status === 0 ? parseEntries(r.output) : [];
}

function keyExists(key) {
  return reg(['query', key]).status === 0;
}

function keyEmpty(key) {
  const r = reg(['query', key, '/s']);
  if (r.status !== 0) return true;
  const lines = r.output.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines.filter((l) => /^HKEY_/i.test(l)).length <= 1 && !/\sREG_[A-Z_]+\s/.test(r.output);
}

async function shadowText(page) {
  return page.evaluate(() => {
    const parts = [];
    const walk = (root) => {
      for (const el of root.querySelectorAll('*')) if (el.shadowRoot) walk(el.shadowRoot);
      parts.push(root.textContent || '');
    };
    walk(document);
    return parts.join(' ').replace(/\s+/g, ' ');
  });
}

async function main() {
  const manifest = JSON.parse(fs.readFileSync(path.join(RES, 'dist', 'manifest.json'), 'utf8'));
  const version = String(manifest.version || '1.0.0');
  const chromeVersion = spawnSync(CHROME_EXE, ['--version'], { encoding: 'utf8' }).stdout.trim();
  log('Chrome:', chromeVersion, 'extension:', EXT_ID, version);

  const pre = {};
  for (const target of ['chrome', 'edge']) {
    const entries = queryEntries(POLICY_KEYS[target]);
    const own = entries.find((e) => e.data.startsWith(EXT_ID + ';'));
    pre[target] = {
      keyExists: keyExists(POLICY_KEYS[target]),
      parentExists: keyExists(PARENTS[target][0]),
      entries,
      ownValue: own?.data ?? null,
    };
  }
  log('pre-existing registry:', JSON.stringify(Object.fromEntries(Object.entries(pre).map(([k, v]) => [k, { keyExists: v.keyExists, parentExists: v.parentExists, entries: v.entries.length, own: Boolean(v.ownValue) }]))));
  for (const target of ['chrome', 'edge']) {
    if (pre[target].ownValue) throw new Error(`Refusing to run: existing ${EXT_ID} policy value under ${POLICY_KEYS[target]}`);
  }

  // Loopback update endpoint (only bound during this run; deleted with the profile).
  const crxBytes = fs.readFileSync(CRX);
  let port = 0;
  let server = null;
  let context = null;
  const requests = [];
  let policyText = '';

  const makeServer = () => http.createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    requests.push({ method: req.method, path: u.pathname });
    if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
    if (u.pathname === '/extension/update.xml') {
      const xml = `<gupdate xmlns='http://www.google.com/update2/response' protocol='2.0'><app appid='${EXT_ID}'><updatecheck codebase='http://127.0.0.1:${port}/extension/skein.crx' version='${version}' /></app></gupdate>`;
      res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(xml);
      return;
    }
    if (u.pathname === '/extension/skein.crx') {
      res.writeHead(200, { 'Content-Type': 'application/x-chrome-extension', 'Content-Length': crxBytes.length, 'Cache-Control': 'no-store' });
      res.end(crxBytes);
      return;
    }
    res.writeHead(404); res.end('{"ok":false,"error":"Not found"}');
  });

  const result = {
    startedAt: new Date().toISOString(),
    chromeVersion,
    extensionId: EXT_ID,
    extensionVersion: version,
    crxBytes: crxBytes.length,
    preexisting: Object.fromEntries(Object.entries(pre).map(([k, v]) => [k, { keyExists: v.keyExists, parentExists: v.parentExists, entries: v.entries }])),
    writes: {},
    policyPage: {},
    install: {},
    cleanup: {},
  };

  try {
    server = makeServer();
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(47821, '127.0.0.1', resolve);
    }).catch(async () => {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
      });
    });
    port = server.address().port;
    const policyValue = `${EXT_ID};http://127.0.0.1:${port}/extension/update.xml`;
    result.policyValue = policyValue;

    for (const target of ['chrome', 'edge']) {
      const used = new Set(pre[target].entries.map((e) => e.name));
      let n = 1;
      while (used.has(String(n))) n += 1;
      const valueName = String(n);
      const r = reg(['add', POLICY_KEYS[target], '/v', valueName, '/t', 'REG_SZ', '/d', policyValue, '/f']);
      result.writes[target] = { valueName, status: r.status };
      if (r.status !== 0) throw new Error(`reg add failed for ${target}: ${r.output}`);
    }
    log('policy written (numbered values):', JSON.stringify(result.writes));

    context = await chromium.launchPersistentContext(PROFILE, {
      channel: 'chrome',
      headless: false,
      viewport: { width: 1280, height: 860 },
      locale: 'en-US',
      // Playwright adds --disable-extensions by default; policy installs need extensions enabled in real Chrome.
      ignoreDefaultArgs: ['--disable-extensions'],
      args: ['--no-first-run', '--no-default-browser-check', '--disable-sync', '--window-position=60,60'],
    });
    result.chromeLaunched = context.browser()?.version?.() || '';
    result.chromeMajor = Number((/^(\d+)\./.exec(result.chromeLaunched) || [])[1] || 0);
    log('branded Chrome launched:', result.chromeLaunched, '(major ' + result.chromeMajor + ')');

    const policyPage = context.pages()[0] || (await context.newPage());
    await policyPage.goto('chrome://policy', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch((e) => log('goto policy err', e.message));
    await sleep(2500);
    policyText = (await shadowText(policyPage)).trim();
    result.policyPage = {
      hasPolicyName: policyText.includes('ExtensionInstallForcelist'),
      hasExtensionId: policyText.includes(EXT_ID),
      hasPolicyValue: policyText.includes(policyValue),
      blocked: policyText.includes('[BLOCKED]'),
      nonCorporateWarning: /не является корпоративным|not corporate|только расширения из Интернет-магазина Chrome|only extensions from the Chrome Web Store/i.test(policyText),
      snippet: policyText.slice(0, 1600),
    };
    fs.mkdirSync(SHOTS, { recursive: true });
    await policyPage.screenshot({ path: path.join(SHOTS, 'S23.2-chrome-policy.png') }).catch(() => undefined);
    log('chrome://policy:', JSON.stringify({ name: result.policyPage.hasPolicyName, id: result.policyPage.hasExtensionId, value: result.policyPage.hasPolicyValue, blocked: result.policyPage.blocked, nonCorporateWarning: result.policyPage.nonCorporateWarning }));

    const extRoot = path.join(PROFILE, 'Default', 'Extensions', EXT_ID);
    const extPage = await context.newPage();
    await extPage.goto('chrome://extensions', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch((e) => log('goto extensions err', e.message));
    await sleep(2000);
    const extText = await shadowText(extPage);
    let extensionDir = null;
    const end = Date.now() + 15000;
    while (Date.now() < end && !extensionDir) {
      if (fs.existsSync(extRoot)) {
        const dirs = fs.readdirSync(extRoot).filter((d) => fs.existsSync(path.join(extRoot, d, 'manifest.json')));
        if (dirs.length) extensionDir = path.join(extRoot, dirs[0]);
      }
      if (!extensionDir) await sleep(500);
    }
    result.install.extensionDir = extensionDir;
    result.install.extensionsPageHasSkein = /skein/i.test(extText);
    result.install.hasPolicyError = /[BLOCKED]|не является корпоративным|not corporate|Недействительный идентификатор/i.test(policyText + ' ' + extText);
    if (extensionDir) {
      const manifestInstalled = JSON.parse(fs.readFileSync(path.join(extensionDir, 'manifest.json'), 'utf8'));
      result.install.installedVersion = manifestInstalled.version;
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${EXT_ID}/sidepanel.html`, { waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => undefined);
      await sleep(1000);
      result.install.runtimeId = await panel.evaluate(() => globalThis.chrome?.runtime?.id ?? null).catch(() => null);
      await panel.close();
    }
    result.install.serviceWorkers = context.serviceWorkers().map((w) => w.url());
    log('install result:', JSON.stringify({ dir: extensionDir, pageHasSkein: result.install.extensionsPageHasSkein, runtimeId: result.install.runtimeId ?? null, sw: result.install.serviceWorkers.length }));

    const managedInstall = Boolean(extensionDir) && result.install.runtimeId === EXT_ID;
    const blockedProof = result.policyPage.blocked || /\[BLOCKED\]/i.test(policyText);
    const documentedBlock = !extensionDir && result.policyPage.hasPolicyName && result.policyPage.hasExtensionId && blockedProof;
    result.outcome = managedInstall ? 'installed' : documentedBlock ? 'blocked-non-corporate' : 'unexpected';
    log('outcome:', result.outcome);
    if (!managedInstall && !documentedBlock) throw new Error('Unexpected outcome: policy is neither installed nor documented as blocked');
  } finally {
    if (context) await context.close().catch(() => undefined);
    await sleep(1200);
    for (const target of ['chrome', 'edge']) {
      for (const entry of queryEntries(POLICY_KEYS[target])) {
        if (entry.data.startsWith(EXT_ID + ';')) {
          const d = reg(['delete', POLICY_KEYS[target], '/v', entry.name, '/f']);
          result.cleanup[`delete:${target}:${entry.name}`] = d.status;
        }
      }
      if (!pre[target].keyExists && keyEmpty(POLICY_KEYS[target])) result.cleanup[`removeKey:${target}`] = reg(['delete', POLICY_KEYS[target], '/f']).status;
      if (!pre[target].parentExists && keyEmpty(PARENTS[target][0])) result.cleanup[`removeParent:${target}`] = reg(['delete', PARENTS[target][0], '/f']).status;
    }
    if (server) await new Promise((resolve) => server.close(() => resolve()));
    for (let i = 0; i < 12 && fs.existsSync(PROFILE); i += 1) {
      try { fs.rmSync(PROFILE, { recursive: true, force: true, maxRetries: 3, retryDelay: 300 }); } catch { /* retry */ }
      if (fs.existsSync(PROFILE)) await sleep(500);
    }
    result.cleanup.after = {};
    for (const target of ['chrome', 'edge']) {
      result.cleanup.after[target] = {
        keyExists: keyExists(POLICY_KEYS[target]),
        parentExists: keyExists(PARENTS[target][0]),
        ownValue: Boolean(queryEntries(POLICY_KEYS[target]).find((e) => e.data.startsWith(EXT_ID + ';'))),
      };
    }
    result.cleanup.profileRemoved = !fs.existsSync(PROFILE);
    result.finishedAt = new Date().toISOString();
    log('cleanup:', JSON.stringify(result.cleanup));
    fs.writeFileSync(path.join(REPO, '.tmp-e2e-s23d-result.json'), JSON.stringify(result, null, 2), 'utf8');
  }

  const cleanOk = result.cleanup.profileRemoved === true &&
    result.cleanup.after.chrome.keyExists === result.preexisting.chrome.keyExists &&
    result.cleanup.after.edge.keyExists === result.preexisting.edge.keyExists &&
    !result.cleanup.after.chrome.ownValue && !result.cleanup.after.edge.ownValue;
  if (result.outcome === 'installed') {
    if (!(result.chromeMajor >= 159 && cleanOk)) throw new Error('Install check/cleanup failed');
  } else if (result.outcome === 'blocked-non-corporate') {
    if (!(result.chromeMajor >= 159 && cleanOk)) throw new Error('Blocked check/cleanup failed');
  } else {
    throw new Error('No recognised policy outcome');
  }
  log('PASS outcome=' + result.outcome + ' cleanup=' + cleanOk);
}

main().catch((err) => {
  console.error('[S23D-POLICY] FAIL', err);
  process.exit(1);
});
