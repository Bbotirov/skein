// S17 block D: smoke test of the installed Skein build on this machine.
// install (NSIS /S, per user) → files in place → launch → cold start, idle RAM/CPU →
// live task → terminal (ConPTY) → plugin + hooks → clean exit → uninstall (/S).
//
// The packaged app forbids --inspect (fuse), so the script drives it over CDP:
// ENABLE_PLAYWRIGHT=1 makes main open --remote-debugging-port on 127.0.0.1.
// The live model is added through Add model (Base URL + API key from NVIDIA_API_KEY, never printed)
// and deleted again in the last run, so no key stays in %APPDATA%\Skein after the smoke.
//
// Usage: node scripts/smoke-installed.mjs [--setup <setup.exe>] [--keep-installed] [--runs 3]
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { addModelViaUi, openSettingsModels } from './lib/add-model.mjs';
import { startShortcutHygiene } from './lib/shortcut-hygiene.mjs';
import { clickAndConfirm } from './lib/confirm.mjs';

const REPO = path.resolve(import.meta.dirname, '..');
const DESKTOP = path.join(REPO, 'ui', 'desktop');
const require = createRequire(path.join(DESKTOP, 'package.json'));
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const argValue = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const pkg = JSON.parse(fs.readFileSync(path.join(DESKTOP, 'package.json'), 'utf8'));
const SETUP = path.resolve(argValue('--setup', path.join(DESKTOP, 'out', 'release', `${pkg.productName}-${pkg.version}-win32-x64-setup.exe`)));
const RUNS = Number(argValue('--runs', '3'));
const KEEP = args.includes('--keep-installed');
const INSTALL_DIR = path.join(process.env.LOCALAPPDATA, 'Programs', 'Skein');
const EXE = path.join(INSTALL_DIR, 'Skein.exe');
const USER_DATA = path.join(process.env.APPDATA, 'Skein');
const SHOTS = path.join(REPO, 'docs', 'shots');
const REPORT = path.join(os.tmpdir(), 's17', 'smoke-installed.json');
// A free port picked by the OS: fixed ones can fall into Windows' excluded ranges (Hyper-V/WSL reserve e.g. 9302-9401).
async function freePort() {
  const srv = net.createServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  await new Promise((r) => srv.close(r));
  return port;
}

const log = (...a) => console.log('[SMOKE]', ...a);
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
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `${command}; exit 0`], {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  }).trim();
}

function skeinProcesses() {
  const out = ps(
    `Get-CimInstance Win32_Process -Filter "Name='Skein.exe' or Name='goose.exe'" | ForEach-Object { $p = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue; if ($p) { '{0}|{1}|{2}|{3}|{4}' -f $_.ProcessId, $_.Name, $p.WorkingSet64, [long]$p.TotalProcessorTime.TotalMilliseconds, (($_.CommandLine -replace '\\|',' ') -replace '.*--type=([a-z-]+).*','$1') } }`,
  );
  return out
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [pid, name, ws, cpuMs, rest] = line.split('|');
      // Skein.exe without --type is either the main process or Skein run as Node (ELECTRON_RUN_AS_NODE)
      // for a bundled MCP server or the hook handler; the latter carries a script path.
      const isType = /^[a-z-]+$/.test(rest) && rest.length < 20;
      const type = name === 'goose.exe' ? 'goose' : isType ? rest : /\.(m|c)?js\b/i.test(rest) ? 'node' : 'browser';
      return { pid: Number(pid), name, ws: Number(ws), cpuMs: Number(cpuMs), type };
    });
}

async function idleMetrics() {
  await sleep(10000);
  const a = skeinProcesses();
  const t0 = Date.now();
  await sleep(10000);
  const b = skeinProcesses();
  const secs = (Date.now() - t0) / 1000;
  const cpuOneCore = b.filter((p) => p.name === 'Skein.exe').reduce((s, p) => s + Math.max(0, p.cpuMs - (a.find((x) => x.pid === p.pid)?.cpuMs ?? p.cpuMs)), 0) / 10 / secs;
  const mb = (types) => Math.round(b.filter((p) => p.name === 'Skein.exe' && types.includes(p.type)).reduce((s, p) => s + p.ws, 0) / 1048576);
  return {
    mainMB: mb(['browser']),
    rendererMB: mb(['renderer']),
    mainRendererMB: mb(['browser', 'renderer']),
    allSkeinMB: mb(['browser', 'renderer', 'gpu-process', 'utility']),
    nodeHelpersMB: mb(['node']),
    gooseMB: Math.round(b.filter((p) => p.name === 'goose.exe').reduce((s, p) => s + p.ws, 0) / 1048576),
    cpuPercentOfOneCore: Math.round(cpuOneCore * 10) / 10,
    cpuPercentOfMachine: Math.round((cpuOneCore / os.cpus().length) * 10) / 10,
    processes: b.map((p) => `${p.name}:${p.type}`).join(','),
  };
}

async function launch() {
  const PORT = await freePort();
  const t0 = Date.now();
  const child = spawn(EXE, [], {
    env: { ...process.env, ENABLE_PLAYWRIGHT: '1', PLAYWRIGHT_DEBUG_PORT: String(PORT), GOOSE_PATH_ROOT: '' },
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
  const browser = await poll(() => chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => null), { timeoutMs: 30000, intervalMs: 100, label: 'CDP endpoint' });
  const page = await poll(
    async () => browser.contexts().flatMap((c) => c.pages()).find((p) => /\/index\.html/.test(p.url()) && !/surface=/.test(p.url())),
    { timeoutMs: 30000, intervalMs: 100, label: 'main window page' },
  );
  await page.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 30000 });
  await poll(async () => (await page.evaluate(() => window.qoder.engine.getStatus())).running, { timeoutMs: 30000, intervalMs: 50, label: 'goose running' });
  const coldStartMs = Date.now() - t0;
  return { browser, page, coldStartMs, pid: child.pid };
}

async function quit(inst) {
  // The title-bar Close button is how a user leaves Skein; it must end Skein.exe and goose.exe.
  await inst.page.locator('.titlebar .window-controls button[aria-label="Close"]').click().catch(() => undefined);
  await poll(() => skeinProcesses().length === 0, { timeoutMs: 20000, label: 'Skein.exe and goose.exe gone after Close' });
  await inst.browser.close().catch(() => undefined);
}

async function shot(page, name) {
  fs.mkdirSync(SHOTS, { recursive: true });
  const file = path.join(SHOTS, `${name}.png`);
  await page.screenshot({ path: file });
  return file;
}

async function main() {
  const shortcutHygiene = startShortcutHygiene('SMOKE');
  assert.ok(fs.existsSync(SETUP), `installer not found: ${SETUP}`);
  assert.equal(skeinProcesses().length, 0, 'no Skein.exe / goose.exe may run before the smoke test');
  const report = { setup: path.basename(SETUP), setupBytes: fs.statSync(SETUP).size, freshUserData: !fs.existsSync(USER_DATA), runs: [] };

  // 1. Install silently, per user, no admin.
  const tInstall = Date.now();
  execFileSync(SETUP, ['/S'], { windowsHide: true });
  await poll(() => fs.existsSync(EXE), { timeoutMs: 120000, label: 'Skein.exe installed' });
  report.installMs = Date.now() - tInstall;
  const res = path.join(INSTALL_DIR, 'resources');
  const must = [
    'NOTICE',
    'LICENSE-MIT',
    'LICENSE-APACHE-2.0',
    'THIRD_PARTY_NOTICES.md',
    'resources/app.asar',
    'resources/bin/goose.exe',
    'resources/app.asar.unpacked/node_modules/node-pty/package.json',
    'resources/mcp-servers/web-search-mcp.mjs',
    'resources/mcp-servers/browser/browser-mcp.mjs',
    'resources/mcp-servers/record-mcp.mjs',
    'resources/mcp-servers/wiki-mcp.mjs',
    'resources/mcp-servers/wiki-core.mjs',
    'resources/mcp-servers/computer-use-core.mjs',
    'resources/starter-skills',
    'resources/starter-skills/browser/skein-browser/SKILL.md',
    'resources/starter-skills/wiki/skein-wiki/SKILL.md',
    'resources/plugin-template/plugin.json',
  ];
  for (const rel of must) assert.ok(fs.existsSync(path.join(INSTALL_DIR, rel)), `installed file missing: ${rel}`);
  const ptyNode = fs
    .readdirSync(path.join(res, 'app.asar.unpacked', 'node_modules', 'node-pty', 'prebuilds', 'win32-x64'))
    .filter((f) => f.endsWith('.node'));
  assert.ok(ptyNode.length > 0, 'node-pty win32-x64 prebuild is unpacked');
  report.files = { ok: must.length, nodePtyBinaries: ptyNode };
  const uninstallKey = ps(
    `Get-ChildItem HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall | ForEach-Object { Get-ItemProperty $_.PSPath } | Where-Object { $_.DisplayName -eq 'Skein' } | ForEach-Object { $_.DisplayName + '|' + $_.DisplayVersion + '|' + $_.Publisher + '|' + $_.UninstallString }`,
  );
  assert.ok(uninstallKey.startsWith('Skein|'), 'Apps & features has a Skein entry');
  report.uninstallEntry = uninstallKey.split('|').slice(0, 3).join(' · ');
  log(`installed in ${report.installMs} ms → ${INSTALL_DIR}; ${report.uninstallEntry}`);

  // 2. Cold start + idle metrics, several runs; the full smoke happens in the first one.
  for (let run = 1; run <= RUNS; run++) {
    const inst = await launch();
    const page = inst.page;
    const status = await page.evaluate(() => window.qoder.engine.getStatus());
    const row = { run, coldStartMs: inst.coldStartMs, dataRoot: status.dataRoot };
    assert.ok(String(status.dataRoot).toLowerCase().startsWith(USER_DATA.toLowerCase()), `packaged app keeps its goose data under %APPDATA%\\Skein (got ${status.dataRoot})`);
    row.idle = await idleMetrics();
    log(`run ${run}: cold start ${inst.coldStartMs} ms; idle ${JSON.stringify(row.idle)}`);

    if (run === 1) {
      await shot(page, 'S17-01-rebranding-home');
      const about = await page.evaluate(() => window.qoder.app.getInfo());
      row.appInfo = { name: about.name, version: about.version };
      assert.equal(about.name, 'Skein');
      await page.locator('.menubar-btn', { hasText: 'Help' }).click();
      await page.locator('.menu-item', { hasText: 'About Skein' }).click();
      const aboutCard = page.locator('.modal-card');
      await aboutCard.waitFor({ state: 'visible', timeout: 5000 });
      const aboutText = await aboutCard.innerText();
      for (const re of [/Skein/, /Goose Desktop v1\.62\.0/, /Apache/, /MIT/, /NOTICE/]) assert.match(aboutText, re, `About shows ${re}`);
      await shot(page, 'S17-02-about');
      await aboutCard.locator('button', { hasText: 'Close' }).click();
      await aboutCard.waitFor({ state: 'hidden', timeout: 5000 });

      // Clean install: no built-in models; add one like a user would, then run a live task through it.
      const before = await page.evaluate(() => window.qoder.models.list());
      row.modelsOnFirstStart = before.providers.length;
      if (report.freshUserData) assert.equal(before.providers.length, 0, 'a fresh install ships no models');
      if (before.providers.length === 0) {
        assert.ok(await page.locator('[data-testid="composer-add-model"]').isVisible(), 'composer offers Add model on a clean install');
      }
      assert.ok(process.env.NVIDIA_API_KEY?.trim(), 'NVIDIA_API_KEY must be set for the live task');
      await page.locator('aside button', { hasText: 'New Task' }).click();
      const added = await addModelViaUi(page, {
        baseUrl: process.env.SKEIN_LIVE_BASE_URL || 'https://integrate.api.nvidia.com/v1',
        apiKey: process.env.NVIDIA_API_KEY.trim(),
      });
      row.addedModel = { id: added.modelId, listed: added.models.length };
      log(`model added through Add model: ${added.modelId} (${added.models.length} listed)`);
      // With a model left over from an earlier run Add model opens from Settings; go back to the app.
      const back = page.locator('aside button', { hasText: 'Back to app' });
      if (await back.isVisible().catch(() => false)) await back.click();
      await page.locator('aside button', { hasText: 'New Task' }).click();
      const ta = page.locator('[data-testid="composer-drop-zone"] textarea');
      await ta.fill('Reply with exactly this word and nothing else: SKEINSMOKEOK');
      const tTask = Date.now();
      await page.locator('[data-testid="composer-drop-zone"] button[aria-label="Send"]').click();
      await poll(async () => (await page.locator('.main-surface').getByText('SKEINSMOKEOK').count()) > 1, { timeoutMs: 120000, intervalMs: 300, label: 'live model reply' });
      row.taskReplyMs = Date.now() - tTask;
      const models = await page.evaluate(() => window.qoder.models.list());
      row.taskProvider = models.providers.find((p) => p.models.includes(added.modelId))?.host ?? 'unknown';
      await shot(page, 'S17-04-smoke-installed-task');
      log(`live task answered in ${row.taskReplyMs} ms (provider ${row.taskProvider})`);

      // Terminal: ConPTY through the unpacked node-pty prebuild, not the limited fallback.
      await page.locator('[data-testid="titlebar-terminal-btn"]').click();
      const term = await poll(async () => (await page.evaluate(() => window.qoder.terminal.list()))[0], { timeoutMs: 20000, label: 'terminal listed' });
      assert.ok(term.pty === true, `terminal runs on a real PTY (got ${JSON.stringify(term)})`);
      assert.equal(await page.locator('.terminal-limited').count(), 0, 'no "limited terminal" badge');
      await page.locator('.xterm-helper-textarea').first().focus();
      await page.keyboard.type('echo ("SKEIN_PTY_" + 6*7)\r');
      await poll(async () => (await page.evaluate((id) => window.qoder.terminal.scrollback(id), term.id)).text.includes('SKEIN_PTY_42'), { timeoutMs: 20000, label: 'terminal echo' });
      row.terminal = { pid: term.pid, pty: true, echo: 'SKEIN_PTY_42' };
      await shot(page, 'S17-04b-smoke-installed-terminal');
      log(`terminal pid ${term.pid} on ConPTY, echo ok`);

      // Plugin: install the bundled template like a local plugin, enable it, open its UI; hooks answer through curl.
      const ctx = await page.evaluate(() => window.qoder.plugins.createContext());
      const dst = path.join(ctx.pluginsDir, 'plugin-template');
      fs.cpSync(path.join(res, 'plugin-template'), dst, { recursive: true });
      await page.evaluate(() => window.qoder.plugins.register('plugin-template'));
      await page.evaluate(() => window.qoder.plugins.setEnabled('plugin-template', true));
      const snap = await page.evaluate(() => window.qoder.plugins.snapshot());
      const plug = (snap.plugins ?? snap).find?.((p) => p.id === 'plugin-template');
      assert.ok(plug && plug.enabled && plug.valid, `plugin-template registered, valid and enabled: ${JSON.stringify(plug)}`);
      const pagesBefore = inst.browser.contexts().flatMap((c) => c.pages()).length;
      await page.evaluate(() => window.qoder.plugins.openUi('plugin-template'));
      await poll(() => inst.browser.contexts().flatMap((c) => c.pages()).length > pagesBefore, { timeoutMs: 10000, label: 'plugin UI window' });
      const hookTest = await page.evaluate(() => window.qoder.hooks.test());
      assert.ok(hookTest.ok, `hooks Test answers in the installed build: ${JSON.stringify(hookTest)}`);
      const hooksSnap = await page.evaluate(() => window.qoder.hooks.snapshot());
      row.plugin = { id: plug.id, enabled: plug.enabled, uiWindow: true, hooksTest: 'ok', hookHandler: hooksSnap?.handler ?? hooksSnap?.mode ?? 'n/a' };
      log(`plugin-template enabled, UI window opened, hooks Test ok`);

      // Bundled MCP scripts must come from the install, never from a source checkout (the smoke runs from one).
      const scripts = ps(
        `Get-CimInstance Win32_Process -Filter "Name='Skein.exe'" | Where-Object { $_.CommandLine -match 'mcp-servers' } | ForEach-Object { $_.CommandLine }`,
      ).split(/\r?\n/).filter(Boolean);
      const outside = scripts.filter((c) => !c.toLowerCase().includes(path.join(INSTALL_DIR, 'resources').toLowerCase()));
      assert.ok(scripts.length > 0, 'bundled MCP servers are running');
      assert.deepEqual(outside, [], 'bundled MCP servers run from the install dir');
      row.bundledMcp = { running: scripts.length, fromInstallDir: true };
      log(`bundled MCP servers: ${scripts.length}, all from ${path.join(INSTALL_DIR, 'resources')}`);

      // S21/S22: verify built-in MCP servers (browser, ui, record, wiki) and starter skills are registered.
      const mcpList = await page.evaluate(() => window.qoder.mcp.list());
      for (const name of ['browser', 'ui', 'record', 'wiki']) {
        assert.ok(mcpList.some((m) => m.name === name), `${name} MCP registered in installed build`);
      }
      const skillList = await page.evaluate(() => window.qoder.knowledge.listSkills());
      for (const slug of ['skein-browser', 'skein-browser-connector', 'skein-wiki']) {
        assert.ok(skillList.some((s) => s.slug === slug), `${slug} starter skill installed`);
      }
      await page.locator('[data-testid="titlebar-browser-btn"]').click();
      await page.locator('[data-testid="browser-panel"]').waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('[data-testid="browser-close"]').click();
      await page.locator('[data-testid="browser-panel"]').waitFor({ state: 'hidden', timeout: 5000 });
      row.inAppBrowser = { mcpRegistered: true, starterSkill: true, panelToggle: true };
      log('S21 built-in browser MCP, skein-browser skill, and panel toggle ok');
    }

    if (run === RUNS) {
      // Delete every model (the smoke's own and any left by an interrupted run): their keys must leave the vault.
      await openSettingsModels(page);
      const rows = page.locator('[data-testid="models-row"]');
      const n = await rows.count();
      for (let left = n; left > 0; left--) {
        await clickAndConfirm(page, rows.last().locator('[data-testid="models-row-delete"]'));
        await poll(async () => (await rows.count()) === left - 1, { timeoutMs: 10000, label: 'model row deleted' });
      }
      await page.locator('[data-testid="models-empty"]').waitFor({ state: 'visible', timeout: 5000 });
      const vaultFile = path.join(USER_DATA, 'goose-root', 'qoder-ui', 'key-vault.json');
      const left = fs.existsSync(vaultFile) ? Object.keys(JSON.parse(fs.readFileSync(vaultFile, 'utf8')).entries ?? {}).length : 0;
      row.modelDeleted = { rowsBefore: n, vaultEntriesLeft: left };
      log(`smoke model deleted; vault entries left: ${left}`);
    }

    await quit(inst);
    row.cleanExit = true;
    report.runs.push(row);
  }

  // 3. Uninstall silently; data in %APPDATA%\Skein stays (documented in README).
  if (!KEEP) {
    const uninst = fs.readdirSync(INSTALL_DIR).find((f) => /^Uninstall .*\.exe$/i.test(f));
    assert.ok(uninst, 'uninstaller present');
    execFileSync(path.join(INSTALL_DIR, uninst), ['/S'], { windowsHide: true });
    await poll(() => !fs.existsSync(EXE), { timeoutMs: 120000, label: 'Skein.exe removed' });
    await poll(
      () =>
        ps(
          `Get-ChildItem HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall | ForEach-Object { Get-ItemProperty $_.PSPath } | Where-Object { $_.DisplayName -eq 'Skein' } | Measure-Object | Select-Object -ExpandProperty Count`,
        ) === '0',
      { timeoutMs: 15000, intervalMs: 500, label: 'Apps & features entry removed' },
    );
    report.uninstall = { exeRemoved: true, appsEntryRemoved: true, userDataKept: fs.existsSync(USER_DATA) };
    log('uninstalled');
  }

  const cs = report.runs.map((r) => r.coldStartMs);
  const ram = report.runs.map((r) => r.idle.mainRendererMB);
  const cpu = report.runs.map((r) => r.idle.cpuPercentOfOneCore);
  report.budgets = {
    coldStartMs: { max: Math.max(...cs), budget: 3500, ok: Math.max(...cs) < 3500 },
    idleMainRendererMB: { max: Math.max(...ram), budget: 400, ok: Math.max(...ram) < 400 },
    idleCpuPercent: { max: Math.max(...cpu), budget: 5, ok: Math.max(...cpu) < 5 },
  };
  fs.mkdirSync(path.dirname(REPORT), { recursive: true });
  const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : []);
  const keyBuf = Buffer.from(process.env.NVIDIA_API_KEY.trim());
  const files = walk(USER_DATA);
  const leaks = files.filter((f) => fs.statSync(f).size < 64 * 1024 * 1024 && fs.readFileSync(f).includes(keyBuf));
  report.keyLeakScan = { files: files.length, leaks: leaks.length };
  assert.equal(leaks.length, 0, `API key found in plain text under %APPDATA%\\Skein: ${leaks.map((f) => path.relative(USER_DATA, f)).join(', ')}`);
  fs.writeFileSync(REPORT, `${JSON.stringify(report, null, 1)}\n`, 'utf8');
  log(`budgets ${JSON.stringify(report.budgets)}`);
  shortcutHygiene.check();
  log(`report → ${REPORT}`);
  if (!Object.values(report.budgets).every((b) => b.ok)) process.exitCode = 1;
}

main().catch((err) => {
  console.error('[SMOKE] FAILED:', err);
  process.exitCode = 1;
});
