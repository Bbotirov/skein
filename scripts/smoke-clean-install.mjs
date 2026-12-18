// S27: clean-environment install smoke on a throwaway local Windows standard user.
// Requires an elevated shell (to create/delete the temp user and profile). The user, its profile,
// Public staging folder, installed app and temporary registry entries are ALWAYS cleaned up.
//
// Covers: silent per-user install into a path with spaces + Cyrillic, MotW/Defender scan,
// offline first run with minimal PATH (no node/git/pnpm), bundled components, browser companion
// dist/ID/crx/native host/extension policy from the install dir, upgrade over the install with data
// preserved, silent uninstall without leftovers, portable zip from two folders (one with
// spaces/Cyrillic), dev-path/secret hygiene, and cleanup verification.
//
// Usage: node scripts/smoke-clean-install.mjs [--setup <setup.exe>] [--portable <zip>] [--keep]
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const REPO = path.resolve(import.meta.dirname, '..');
const DESKTOP = path.join(REPO, 'ui', 'desktop');
const require = createRequire(path.join(DESKTOP, 'package.json'));
const { chromium } = require('playwright');
const pkg = JSON.parse(fs.readFileSync(path.join(DESKTOP, 'package.json'), 'utf8'));
const args = process.argv.slice(2);
const argValue = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const SETUP = path.resolve(argValue('--setup', path.join(DESKTOP, 'out', 'release', `${pkg.productName}-${pkg.version}-win32-x64-setup.exe`)));
const PORTABLE_ZIP = path.resolve(argValue('--portable', path.join(DESKTOP, 'out', 'release', `${pkg.productName}-${pkg.version}-win32-x64-portable.zip`)));
const KEEP = args.includes('--keep');
const SHOTS = path.join(REPO, 'docs', 'shots');
const REPORT_DIR = path.join(os.tmpdir(), 's27');
const REPORT = path.join(REPORT_DIR, 'smoke-clean-install.json');
const EXTENSION_ID = 'gogomfoklfffplkilfddhncghhlgmcln';
const TAG = crypto.randomBytes(3).toString('hex');
const USER = `sktst${TAG}`;
const PASS = `Sk${crypto.randomBytes(5).toString('hex')}!9aA`;
const USER_HOME = path.join('C:\\Users', USER);
const STAGE = path.join('C:\\Users', 'Public', `S27-${TAG}`);
const OUT = path.join(STAGE, 'out');
const DOWNLOADS = path.join(STAGE, 'downloads');
const INSTALL_DIR = path.join(USER_HOME, 'Загрузки', 'Skein Test', 'App');
const USER_DATA = path.join(USER_HOME, 'AppData', 'Roaming', 'Skein');
const PORTABLE_ONE = path.join(STAGE, 'portable-one');
const PORTABLE_TWO = path.join(STAGE, 'Portable Два Тест');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('[CLEAN-INSTALL]', ...a);
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

async function poll(fn, { timeoutMs = 30000, intervalMs = 250, label = 'condition' } = {}) {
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

function ps(script, opts = {}) {
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${script}`], {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 32 * 1024 * 1024,
    ...opts,
  }).trim();
}

function psTry(script, opts = {}) {
  try {
    return { ok: true, out: ps(script, opts) };
  } catch (err) {
    return { ok: false, out: `${err.stdout || ''}${err.stderr || ''}${err.message || ''}` };
  }
}

function readJson(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  return JSON.parse(text);
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function walk(dir) {
  return fs.existsSync(dir)
    ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]))
    : [];
}

async function freePort() {
  const srv = net.createServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  await new Promise((r) => srv.close(r));
  return port;
}

function runAsScript(name, body, { timeoutMs = 180000, allowFail = false, wait = true } = {}) {
  const file = path.join(STAGE, `${name}.ps1`);
  fs.writeFileSync(
    file,
    `\uFEFF$ErrorActionPreference = 'Stop'\n[Console]::OutputEncoding = [Text.Encoding]::UTF8\n$Stage = ${q(STAGE)}\n$outDir = Join-Path $Stage 'out'\n${body}\n`,
    'utf8',
  );
  const argString = `-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "${file}"`;
  const outer = `[Console]::OutputEncoding=[Text.Encoding]::UTF8;
$sec = ConvertTo-SecureString ${q(PASS)} -AsPlainText -Force;
$cred = New-Object System.Management.Automation.PSCredential(${q(USER)}, $sec);
$p = Start-Process -FilePath 'powershell.exe' -ArgumentList ${q(argString)} -Credential $cred -LoadUserProfile -WorkingDirectory 'C:\\Windows\\System32' -WindowStyle Hidden -PassThru${wait ? ' -Wait' : ''};
${wait ? 'exit $p.ExitCode' : 'exit 0'}`;
  // Log to files instead of pipes: a launched Electron app inherits stdio handles and would keep
  // a pipe open, making spawnSync wait until its timeout.
  const logFile = path.join(OUT, `${name}.outer.log`);
  const fd = fs.openSync(logFile, 'w');
  let r;
  try {
    r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', outer], {
      windowsHide: true,
      timeout: timeoutMs,
      stdio: ['ignore', fd, fd],
    });
  } finally {
    fs.closeSync(fd);
  }
  let output = '';
  try {
    output = fs.readFileSync(logFile, 'utf8');
  } catch {
    output = '';
  }
  if (r.status !== 0 && !allowFail) throw new Error(`runAsScript(${name}) failed (${r.status}): ${output}`);
  return { status: r.status ?? -1, stdout: output, stderr: '' };
}

function testUserProcesses() {
  const out = ps(
    `Get-CimInstance Win32_Process -Filter "Name='Skein.exe' or Name='goose.exe'" | ForEach-Object { $exe = if ($_.ExecutablePath) { $_.ExecutablePath } else { '' }; '{0}|{1}|{2}' -f $_.ProcessId, $_.Name, $exe }`,
  );
  return out
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [pid, name, exe] = line.split('|');
      return { pid: Number(pid), name, exe };
    });
}

function userOwnedAppProcesses() {
  return testUserProcesses().filter((p) => p.exe.toLowerCase().includes(USER.toLowerCase()) || p.exe.toLowerCase().includes(PORTABLE_ONE.toLowerCase()) || p.exe.toLowerCase().includes(PORTABLE_TWO.toLowerCase()));
}

async function connectApp(port, { label = 'main window' } = {}) {
  log(`connecting CDP on 127.0.0.1:${port} (${label})`);
  const browser = await poll(() => chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null), { timeoutMs: 45000, intervalMs: 150, label: 'CDP endpoint' });
  log('CDP connected, waiting for the main window page');
  const page = await poll(
    async () => browser.contexts().flatMap((c) => c.pages()).find((p) => /\/index\.html/.test(p.url()) && !/surface=/.test(p.url())),
    { timeoutMs: 45000, intervalMs: 150, label },
  );
  log(`page found: ${page.url().slice(0, 80)}...; waiting for composer`);
  await page.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 45000 });
  log('composer visible, waiting for goose engine running');
  await poll(async () => (await page.evaluate(() => window.qoder.engine.getStatus())).running, { timeoutMs: 45000, intervalMs: 100, label: 'goose running' });
  log('engine running');
  return { browser, page };
}

async function closeApp(inst) {
  await inst.page.locator('.titlebar .window-controls button[aria-label="Close"], .titlebar .window-controls button[aria-label="Close window"]').click().catch(() => undefined);
  await poll(() => userOwnedAppProcesses().length === 0, { timeoutMs: 25000, intervalMs: 300, label: 'test-user Skein/goose processes gone after Close' });
  await inst.browser.close().catch(() => undefined);
}

function addMotw(file) {
  const qf = file.replace(/'/g, "''");
  ps(`Set-Content -LiteralPath '${qf}' -Stream Zone.Identifier -Value ("[ZoneTransfer]" + [Environment]::NewLine + "ZoneId=3") -Encoding ASCII; (Get-Content -LiteralPath '${qf}' -Stream Zone.Identifier -Raw).Trim()`);
}

function readMotw(file) {
  const qf = file.replace(/'/g, "''");
  return ps(`((Get-Content -LiteralPath '${qf}' -Stream Zone.Identifier -Raw) -replace '\\r','').Trim()`);
}

function scanSecretsAndDevPaths(dir, label) {
  const SKIP_SCAN = /\.(exe|dll|node|pak|bin|dat|png|ico|woff2?|ttf|otf|webp|zip|crx|wasm|jpg|jpeg|gif|mp3|mp4|icns)$/i;
  const exact = process.env.NVIDIA_API_KEY ? Buffer.from(process.env.NVIDIA_API_KEY.trim()) : null;
  const devNeedles = ['C:\\Users\\user', 'C:/Users/user', 'skein-runs', 'qoder-goose-shell', 'browser-companion-extension.pem'];
  const secretPatterns = [/oc_sk_[A-Za-z0-9_-]{16,}/, /sk-[A-Za-z0-9]{20,}/, /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/];
  const files = walk(dir);
  const devHits = [];
  const secretHits = [];
  for (const file of files) {
    if (SKIP_SCAN.test(file)) continue;
    const size = fs.statSync(file).size;
    if (size > 128 * 1024 * 1024) continue;
    const buf = fs.readFileSync(file);
    const text = buf.toString('latin1');
    if (exact && buf.includes(exact)) secretHits.push(`${path.relative(dir, file)}: exact API key`);
    for (const re of secretPatterns) {
      const m = text.match(re);
      if (m) secretHits.push(`${path.relative(dir, file)}: ${m[0].slice(0, 12)}...`);
    }
    for (const needle of devNeedles) {
      if (text.includes(needle)) devHits.push(`${path.relative(dir, file)}: ${needle}`);
    }
  }
  return { label, files: files.length, devHits, secretHits };
}

function makeInstallScript(outName, installDir) {
  return `
$setup = Join-Path $Stage 'downloads\\${pkg.productName}-${pkg.version}-win32-x64-setup.exe'
$dir = ${q(installDir)}
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $setup
$psi.Arguments = "/S /D=$dir"
$psi.UseShellExecute = $false
$psi.WorkingDirectory = 'C:\\Windows\\System32'
$p = [System.Diagnostics.Process]::Start($psi)
$p.WaitForExit()
[ordered]@{ exitCode = $p.ExitCode; dir = $dir } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $outDir ${q(outName)}) -Encoding UTF8
`;
}

function makeUninstallScript(outName, installDir) {
  return `
$dir = ${q(installDir)}
$uninst = Get-ChildItem -LiteralPath $dir -Filter 'Uninstall *.exe' -ErrorAction Stop | Select-Object -First 1
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $uninst.FullName
$psi.Arguments = '/S'
$psi.UseShellExecute = $false
$psi.WorkingDirectory = 'C:\\Windows\\System32'
$p = [System.Diagnostics.Process]::Start($psi)
$p.WaitForExit()
[ordered]@{ exitCode = $p.ExitCode; uninstaller = $uninst.FullName } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $outDir ${q(outName)}) -Encoding UTF8
`;
}

function makeLaunchScript(outName, exe, workDir, port) {
  return `
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = ${q(exe)}
$psi.Arguments = '--host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1" --proxy-server=http://127.0.0.1:9 --proxy-bypass-list=127.0.0.1;localhost'
$psi.UseShellExecute = $false
$psi.WorkingDirectory = ${q(workDir)}
$envs = $psi.EnvironmentVariables
$envs['PATH'] = 'C:\\Windows\\System32;C:\\Windows;C:\\Windows\\System32\\WindowsPowerShell\\v1.0;C:\\Windows\\System32\\Wbem'
$envs['ComSpec'] = 'C:\\Windows\\System32\\cmd.exe'
$envs['ENABLE_PLAYWRIGHT'] = '1'
$envs['PLAYWRIGHT_DEBUG_PORT'] = ${q(String(port))}
$envs['GOOSE_PATH_ROOT'] = ''
$envs['QODER_USER_DATA_DIR'] = ''
$envs['HTTP_PROXY'] = 'http://127.0.0.1:9'
$envs['HTTPS_PROXY'] = 'http://127.0.0.1:9'
$envs['ALL_PROXY'] = 'http://127.0.0.1:9'
$envs['NO_PROXY'] = 'localhost,127.0.0.1'
$p = [System.Diagnostics.Process]::Start($psi)
[ordered]@{ pid = $p.Id; started = (Get-Date).ToString('o') } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $outDir ${q(outName)}) -Encoding UTF8
`;
}

function makeStateScript(outName) {
  return `
$desktop = [Environment]::GetFolderPath('Desktop')
$commonDesktop = [Environment]::GetFolderPath('CommonDesktopDirectory')
$programs = [Environment]::GetFolderPath('Programs')
$commonPrograms = [Environment]::GetFolderPath('CommonPrograms')
$shortcutDirs = @($desktop, $commonDesktop, $programs, $commonPrograms) | Where-Object { $_ -and (Test-Path $_) }
$shortcuts = @(foreach ($d in $shortcutDirs) { Get-ChildItem -LiteralPath $d -Recurse -Filter 'Skein.lnk' -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName } })
$uninstall = @(Get-ChildItem 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall' -ErrorAction SilentlyContinue | ForEach-Object { Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue } | Where-Object { $_.DisplayName -eq 'Skein' } | ForEach-Object { [ordered]@{ DisplayName=$_.DisplayName; DisplayVersion=$_.DisplayVersion; Publisher=$_.Publisher; UninstallString=$_.UninstallString; InstallLocation=$_.InstallLocation; DisplayIcon=$_.DisplayIcon } })
$keys = [ordered]@{
  appKey = Test-Path 'HKCU:\\Software\\com.bbotirov.skein'
  uninstallKey = Test-Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\com.bbotirov.skein'
  protocolGoose = Test-Path 'HKCU:\\Software\\Classes\\goose'
  chromeHost = Test-Path 'HKCU:\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.skein.connector'
  edgeHost = Test-Path 'HKCU:\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\com.skein.connector'
  chromePolicy = Test-Path 'HKCU:\\Software\\Policies\\Google\\Chrome\\ExtensionInstallForcelist'
  edgePolicy = Test-Path 'HKCU:\\Software\\Policies\\Microsoft\\Edge\\ExtensionInstallForcelist'
}
$runKey = Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -ErrorAction SilentlyContinue
$run = @(if ($runKey) { $runKey.PSObject.Properties | Where-Object { $_.Name -match 'skein|goose' } | ForEach-Object { $_.Name } })
$dataDir = Join-Path $env:APPDATA 'Skein'
$marker = Join-Path $dataDir 's27-upgrade-marker.txt'
$state = [ordered]@{
  user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
  admin = (New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  appdata = $env:APPDATA
  localappdata = $env:LOCALAPPDATA
  userprofile = $env:USERPROFILE
  shortcuts = $shortcuts
  uninstall = $uninstall
  keys = $keys
  run = $run
  dataDirExists = Test-Path $dataDir
  marker = if (Test-Path -LiteralPath $marker) { [System.IO.File]::ReadAllText($marker) } else { $null }
  settingsExists = (Test-Path (Join-Path $dataDir 'goose-root\\qoder-ui\\ui-settings.json')) -or (Test-Path (Join-Path $dataDir 'settings.json'))
  installDirExists = Test-Path ${q(INSTALL_DIR)}
  installExeExists = Test-Path (Join-Path ${q(INSTALL_DIR)} 'Skein.exe')
  defaultInstallExists = Test-Path (Join-Path $env:LOCALAPPDATA 'Programs\\Skein\\Skein.exe')
}
$state | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $outDir ${q(outName)}) -Encoding UTF8
`;
}

function assertInstalledTree(dir, label) {
  const must = [
    'Skein.exe',
    'README-INSTALL.txt',
    'NOTICE',
    'LICENSE-MIT',
    'LICENSE-APACHE-2.0',
    'THIRD_PARTY_NOTICES.md',
    'resources/app.asar',
    'resources/app.asar.unpacked/node_modules/node-pty/package.json',
    'resources/bin/goose.exe',
    'resources/bin/rg.exe',
    'resources/mcp-servers/grep-mcp.mjs',
    'resources/mcp-servers/ppt/ppt-mcp.mjs',
    'resources/mcp-servers/ui/ui-mcp.mjs',
    'resources/mcp-servers/browser/browser-mcp.mjs',
    'resources/mcp-servers/browser-connector/browser-connector-mcp.mjs',
    'resources/mcp-servers/record-mcp.mjs',
    'resources/mcp-servers/wiki-mcp.mjs',
    'resources/mcp-servers/computer-use-core.mjs',
    'resources/starter-skills/browser/skein-browser/SKILL.md',
    'resources/starter-skills/browser/skein-browser-connector/SKILL.md',
    'resources/starter-skills/wiki/skein-wiki/SKILL.md',
    'resources/plugin-template/plugin.json',
    'resources/browser-companion/dist/manifest.json',
    'resources/browser-companion/dist/sidepanel.html',
    'resources/browser-companion/dist/background.js',
    'resources/browser-companion/skein.crx',
    'resources/native-messaging-host/host.mjs',
  ];
  for (const rel of must) assert.ok(fs.existsSync(path.join(dir, rel)), `${label}: missing ${rel}`);
  const manifest = readJson(path.join(dir, 'resources/browser-companion/dist/manifest.json'));
  const der = Buffer.from(String(manifest.key || ''), 'base64');
  const digest = crypto.createHash('sha256').update(der).digest().subarray(0, 16);
  let id = '';
  for (const byte of digest) id += String.fromCharCode(97 + (byte >> 4)) + String.fromCharCode(97 + (byte & 0x0f));
  assert.equal(id, EXTENSION_ID, `${label}: extension manifest id`);
  const crx = fs.readFileSync(path.join(dir, 'resources/browser-companion/skein.crx'));
  assert.equal(crx.subarray(0, 4).toString('ascii'), 'Cr24');
  assert.equal(crx.readUInt32LE(4), 3);
  assert.equal(crx.readUInt32LE(8) > 0, true);
  assert.ok(fs.readFileSync(path.join(dir, 'resources/app.asar')).includes(Buffer.from(EXTENSION_ID)), `${label}: main bundle has extension id`);
  const scan = scanSecretsAndDevPaths(dir, label);
  assert.deepEqual(scan.secretHits, [], `${label}: secrets found: ${scan.secretHits.join('; ')}`);
  assert.deepEqual(scan.devHits, [], `${label}: dev paths found: ${scan.devHits.join('; ')}`);
  return { filesChecked: must.length, extensionId: id, crxBytes: crx.length, scannedFiles: scan.files };
}

function defenderScan(file) {
  const mp = 'C:\\Program Files\\Windows Defender\\MpCmdRun.exe';
  if (!fs.existsSync(mp)) return { available: false };
  const statusInfo = psTry(
    `Get-MpComputerStatus -ErrorAction SilentlyContinue | Select-Object AMServiceEnabled,AntivirusEnabled,RealTimeProtectionEnabled,AntivirusSignatureVersion | ConvertTo-Json -Compress`,
  ).out;
  const r = spawnSync(mp, ['-Scan', '-ScanType', '3', '-File', file, '-DisableRemediation'], { encoding: 'latin1', windowsHide: true, timeout: 240000 });
  const output = `${r.stdout || ''}${r.stderr || ''}`;
  const disabled = /Product\/Feature disabled|0x80004005/i.test(output);
  const noThreats = disabled ? null : /no threats|found no|угроз не|не обнаружено/i.test(output) || r.status === 0;
  return {
    available: true,
    status: r.status,
    disabled,
    noThreats,
    statusInfo,
    outputTail: output.split(/\r?\n/).filter(Boolean).slice(-4).join(' | ').slice(0, 500),
  };
}

async function main() {
  const report = { user: USER, setup: path.basename(SETUP), setupBytes: fs.statSync(SETUP).size, portable: path.basename(PORTABLE_ZIP), steps: {}, cleanup: {} };
  assert.ok(fs.existsSync(SETUP), `setup not found: ${SETUP}`);
  assert.ok(fs.existsSync(PORTABLE_ZIP), `portable zip not found: ${PORTABLE_ZIP}`);
  assert.equal(psTry('net session').ok, true, 'run this script from an elevated shell (admin)');
  assert.equal(psTry(`@(Get-LocalUser -Name ${q(USER)} -ErrorAction SilentlyContinue).Count`).out, '0', 'temp user must not exist before the test');
  const userDataScanBefore = null;

  let userCreated = false;
  let mainError = null;
  try {
    // 0. Staging folder readable/writable by the test user; MotW on downloads; Defender scan.
    fs.rmSync(STAGE, { recursive: true, force: true });
    fs.mkdirSync(OUT, { recursive: true });
    fs.mkdirSync(DOWNLOADS, { recursive: true });
    execFileSync('icacls.exe', [STAGE, '/grant', '*S-1-5-32-545:(OI)(CI)M', '/Q'], { windowsHide: true });
    const stagedSetup = path.join(DOWNLOADS, path.basename(SETUP));
    const stagedZip = path.join(DOWNLOADS, path.basename(PORTABLE_ZIP));
    fs.copyFileSync(SETUP, stagedSetup);
    fs.copyFileSync(PORTABLE_ZIP, stagedZip);
    addMotw(stagedSetup);
    addMotw(stagedZip);
    const motwSetup = readMotw(stagedSetup);
    const motwZip = readMotw(stagedZip);
    assert.match(motwSetup, /ZoneId=3/);
    assert.match(motwZip, /ZoneId=3/);
    report.steps.motw = { setup: motwSetup.replace(/\r?\n/g, ' '), portable: motwZip.replace(/\r?\n/g, ' ') };
    log('MotW (ZoneId=3) set on staged setup + portable zip');

    const defender = defenderScan(stagedSetup);
    report.steps.defender = defender;
    assert.equal(defender.available, true, 'MpCmdRun.exe is available');
    if (defender.status !== 0) {
      assert.equal(defender.disabled, true, `Defender scan failed unexpectedly (status ${defender.status}): ${defender.outputTail}`);
      report.steps.defender.limitation = 'Windows Defender is disabled on this machine (WinDefend stopped, AntivirusEnabled=false); MpCmdRun reports Product/Feature disabled (0x80004005). Documented limitation; scan on a machine with Defender enabled.';
      log(`Defender scan unavailable: product disabled (${defender.outputTail})`);
    } else {
      assert.equal(defender.noThreats, true, `Defender scan reported threats: ${defender.outputTail}`);
      log(`Defender scan: status=0 noThreats=true (${defender.outputTail})`);
    }

    // 1. Create throwaway standard local user and its profile.
    ps(`
$sec = ConvertTo-SecureString ${q(PASS)} -AsPlainText -Force
New-LocalUser -Name ${q(USER)} -Password $sec -FullName 'Skein Test' -Description 'S27 temporary test user' -PasswordNeverExpires -ErrorAction Stop | Out-Null
`);
    userCreated = true;
    runAsScript('whoami', makeStateScript('whoami.json'));
    const who = readJson(path.join(OUT, 'whoami.json'));
    assert.equal(who.user.toLowerCase(), `${os.hostname().toLowerCase()}\\${USER.toLowerCase()}`, 'process runs as the temp user');
    assert.equal(who.admin, false, 'temp user is a standard (non-admin) user');
    assert.equal(who.appdata.toLowerCase(), path.join(USER_HOME, 'AppData', 'Roaming').toLowerCase());
    assert.equal(who.localappdata.toLowerCase(), path.join(USER_HOME, 'AppData', 'Local').toLowerCase());
    report.steps.cleanUser = { user: who.user, admin: who.admin, appdata: who.appdata, localappdata: who.localappdata };
    log(`temp standard user ready: ${who.user} (admin=${who.admin}, appdata=${who.appdata})`);

    // 2. Silent per-user install into a path with spaces and Cyrillic from the MotW setup.
    runAsScript('install-custom', makeInstallScript('install-custom.json', INSTALL_DIR));
    const installRes = readJson(path.join(OUT, 'install-custom.json'));
    assert.equal(installRes.exitCode, 0, `silent install exit code ${installRes.exitCode}`);
    await poll(() => fs.existsSync(path.join(INSTALL_DIR, 'Skein.exe')), { timeoutMs: 120000, label: 'Skein.exe in custom Cyrillic path' });
    const treeBuilt = assertInstalledTree(INSTALL_DIR, 'installed(custom)');
    report.steps.install = { dir: INSTALL_DIR, pathHasSpacesAndCyrillic: true, fromMotW: true, ...treeBuilt };
    runAsScript('state-installed', makeStateScript('state-installed.json'));
    const stateInstalled = readJson(path.join(OUT, 'state-installed.json'));
    assert.equal(stateInstalled.installExeExists, true, 'installed exe exists for the test user');
    assert.equal(stateInstalled.defaultInstallExists, false, 'custom /D path did not also install to the default path');
    assert.equal(stateInstalled.uninstall.length, 1, 'one Apps & features entry after install');
    assert.equal(stateInstalled.uninstall[0].DisplayName, 'Skein');
    assert.equal(stateInstalled.uninstall[0].DisplayVersion, pkg.version);
    assert.equal(stateInstalled.uninstall[0].Publisher, 'Bbotirov');
    assert.equal(stateInstalled.shortcuts.length, 2, `expected Desktop + Start Menu shortcuts, got ${JSON.stringify(stateInstalled.shortcuts)}`);
    assert.equal(stateInstalled.keys.chromeHost || stateInstalled.keys.edgeHost, false, 'no native host registry before install host');
    report.steps.install.shortcuts = stateInstalled.shortcuts;
    report.steps.install.appsEntry = stateInstalled.uninstall[0].DisplayVersion + ' · ' + stateInstalled.uninstall[0].Publisher;
    log(`silent install to "${INSTALL_DIR}" ok: shortcuts=${stateInstalled.shortcuts.length}, apps entry=${report.steps.install.appsEntry}`);

    // 3. Offline first run with minimal PATH as the test user.
    const port1 = await freePort();
    runAsScript('launch-installed', makeLaunchScript('launch-installed.json', path.join(INSTALL_DIR, 'Skein.exe'), INSTALL_DIR, port1), { wait: false });
    await poll(() => fs.existsSync(path.join(OUT, 'launch-installed.json')), { timeoutMs: 30000, label: 'launch script wrote pid' });
    const inst = await connectApp(port1, { label: 'installed app first run' });
    const pageErrors = [];
    const consoleErrors = [];
    inst.page.on('pageerror', (err) => pageErrors.push(err.message));
    inst.page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    const status = await inst.page.evaluate(() => window.qoder.engine.getStatus());
    assert.ok(String(status.dataRoot).toLowerCase().startsWith(USER_DATA.toLowerCase()), `data root under the test user's AppData (got ${status.dataRoot})`);
    const before = await inst.page.evaluate(() => window.qoder.models.list());
    assert.equal(before.providers.length, 0, 'fresh user has no models');
    assert.ok(await inst.page.locator('[data-testid="composer-add-model"]').isVisible(), 'composer offers Add model on a fresh install');
    const about = await inst.page.evaluate(() => window.qoder.app.getInfo());
    assert.equal(about.name, 'Skein');
    assert.ok(String(about.version).startsWith(pkg.version), `app version starts with ${pkg.version} (got ${about.version})`);
    await inst.page.screenshot({ path: path.join(SHOTS, 'S27-clean-first-run.png') });

    const mcpList = await inst.page.evaluate(() => window.qoder.mcp.list());
    for (const name of ['browser', 'ui', 'record', 'wiki']) assert.ok(mcpList.some((m) => m.name === name), `${name} MCP registered`);
    const skillList = await inst.page.evaluate(() => window.qoder.knowledge.listSkills());
    for (const slug of ['skein-browser', 'skein-browser-connector', 'skein-wiki']) assert.ok(skillList.some((s) => s.slug === slug), `${slug} starter skill installed`);
    await inst.page.locator('[data-testid="titlebar-browser-btn"]').click();
    await inst.page.locator('[data-testid="browser-panel"]').waitFor({ state: 'visible', timeout: 8000 });
    await inst.page.locator('[data-testid="browser-close"]').click();
    await inst.page.locator('[data-testid="browser-panel"]').waitFor({ state: 'hidden', timeout: 8000 });

    await inst.page.locator('[data-testid="titlebar-terminal-btn"]').click();
    const term = await poll(async () => (await inst.page.evaluate(() => window.qoder.terminal.list()))[0], { timeoutMs: 20000, label: 'terminal listed' });
    assert.equal(term.pty, true, 'terminal runs on a real ConPTY');
    assert.equal(await inst.page.locator('.terminal-limited').count(), 0, 'no limited terminal badge');
    await inst.page.locator('.xterm-helper-textarea').first().focus();
    await inst.page.keyboard.type('echo ("SKEIN_PTY_" + 6*7)\r');
    await poll(async () => (await inst.page.evaluate((id) => window.qoder.terminal.scrollback(id), term.id)).text.includes('SKEIN_PTY_42'), { timeoutMs: 20000, label: 'terminal echo' });
    log('bundled MCP/starter skills/browser panel/ConPTY ok on offline first run');

    // Browser connector from the install dir: Settings → Computer use, native host, extension policy.
    await inst.page.locator('button[aria-label="Profile & Settings"]').click();
    await inst.page.locator('.menu-popup button', { hasText: 'Settings' }).click();
    await inst.page.locator('[data-testid="settings-nav-computerUse"]').click();
    await inst.page.locator('[data-testid="connector-settings-section"]').waitFor({ state: 'visible', timeout: 15000 });
    const bcBefore = await inst.page.evaluate(() => window.qoder.browserConnector.getStatus());
    assert.equal(bcBefore.extensionId, EXTENSION_ID);
    assert.equal(bcBefore.extensionInstall.crxAvailable, true);
    assert.ok(bcBefore.extensionInstall.crxPath.toLowerCase().startsWith(INSTALL_DIR.toLowerCase()), 'crx served from the custom install dir');
    assert.ok(bcBefore.nativeHost.hostScriptPath.toLowerCase().startsWith(INSTALL_DIR.toLowerCase()), 'native host script from the custom install dir');
    assert.ok(bcBefore.nativeHost.extensionPath.toLowerCase().startsWith(INSTALL_DIR.toLowerCase()), 'extension dist from the custom install dir');

    await inst.page.locator('[data-testid="connector-enabled-toggle"]').click();
    await poll(async () => (await inst.page.locator('[data-testid="connector-status"]').getAttribute('data-running')) === 'true', { timeoutMs: 15000, label: 'bridge running' });
    await inst.page.locator('[data-testid="connector-generate-code"]').click();
    await poll(async () => /^\d{6}$/.test(await inst.page.locator('[data-testid="connector-pairing-code"]').getAttribute('data-code')), { timeoutMs: 10000, label: 'pairing code' });

    await inst.page.locator('[data-testid="connector-install-host"]').click();
    await poll(async () => (await inst.page.locator('[data-testid="connector-status"]').getAttribute('data-installed')) === 'true', { timeoutMs: 15000, label: 'native host installed' });
    const hostStatus = await inst.page.evaluate(() => window.qoder.browserConnector.getStatus());
    assert.equal(hostStatus.nativeHost.installed, true);
    assert.equal(hostStatus.nativeHost.chromeRegistered, true);
    assert.equal(hostStatus.nativeHost.edgeRegistered, true);
    assert.ok(hostStatus.nativeHost.manifestPath.toLowerCase().startsWith(USER_DATA.toLowerCase()), 'native host manifest under the test user AppData');
    const hostManifest = readJson(hostStatus.nativeHost.manifestPath);
    assert.equal(hostManifest.name, 'com.skein.connector');
    assert.deepEqual(hostManifest.allowed_origins, [`chrome-extension://${EXTENSION_ID}/`]);
    const wrapper = fs.readFileSync(path.join(path.dirname(hostStatus.nativeHost.manifestPath), 'skein-native-host.cmd'), 'utf8');
    assert.ok(wrapper.includes(path.join(INSTALL_DIR, 'Skein.exe')), 'native host wrapper points at the installed Skein.exe');

    await inst.page.locator('[data-testid="connector-install-extension"]').click();
    await poll(
      async () => {
        const s = await inst.page.evaluate(() => window.qoder.browserConnector.getStatus());
        return s.extensionInstall.installed || Boolean(s.extensionInstall.error);
      },
      { timeoutMs: 25000, intervalMs: 500, label: 'extension install answered' },
    );
    const extStatus = await inst.page.evaluate(() => window.qoder.browserConnector.getStatus());
    // A standard Windows user cannot write HKCU\\Software\\Policies (ACL-protected): the button must
    // fail gracefully with a clear admin-rights hint, leave no policy values, and the CRX endpoint must work.
    assert.equal(extStatus.extensionInstall.installed, false, 'standard user is expected to be blocked from HKCU policy keys');
    assert.equal(extStatus.extensionInstall.chromePolicy, false);
    assert.equal(extStatus.extensionInstall.edgePolicy, false);
    assert.match(String(extStatus.extensionInstall.error || ''), /ExtensionInstallForcelist|administrator/i, `clear admin-rights error shown (got ${extStatus.extensionInstall.error})`);
    assert.match(String(extStatus.extensionInstall.updateUrl), /^http:\/\/127\.0\.0\.1:\d+\/extension\/update\.xml$/, 'loopback update endpoint still starts');
    assert.equal(extStatus.extensionInstall.extensionId, EXTENSION_ID);
    const updateXml = await (await fetch(extStatus.extensionInstall.updateUrl)).text();
    assert.ok(updateXml.includes(EXTENSION_ID), 'update.xml carries the new extension id');
    const updatePort = new URL(extStatus.extensionInstall.updateUrl).port;
    const crxOverHttp = Buffer.from(await (await fetch(`http://127.0.0.1:${updatePort}/extension/skein.crx`)).arrayBuffer());
    assert.ok(crxOverHttp.equals(fs.readFileSync(path.join(INSTALL_DIR, 'resources/browser-companion/skein.crx'))), 'loopback endpoint serves the installed skein.crx');
    await inst.page.locator('[data-testid="connector-extension-install-card"]').scrollIntoViewIfNeeded();
    await inst.page.screenshot({ path: path.join(SHOTS, 'S27-clean-settings.png') });
    await inst.page.locator('[data-testid="connector-remove-host"]').click();
    await poll(async () => (await inst.page.locator('[data-testid="connector-status"]').getAttribute('data-installed')) === 'false', { timeoutMs: 15000, label: 'native host removed' });
    report.steps.firstRun = {
      offlineEmulation: 'HTTP(S)_PROXY=127.0.0.1:9 + Chromium host-resolver MAP * ~NOTFOUND, EXCLUDE localhost',
      minimalPath: 'C:\\Windows\\System32;C:\\Windows;C:\\Windows\\System32\\WindowsPowerShell\\v1.0;C:\\Windows\\System32\\Wbem (no node/git/pnpm/goose)',
      dataRoot: status.dataRoot,
      providersOnFreshStart: before.providers.length,
      mcp: ['browser', 'ui', 'record', 'wiki'],
      starterSkills: ['skein-browser', 'skein-browser-connector', 'skein-wiki'],
      browserPanel: true,
      conpty: true,
      browserCompanion: {
        extensionId: EXTENSION_ID,
        crxFromInstallDir: true,
        nativeHostWrapperPointsToInstall: true,
        manifestOrigins: hostManifest.allowed_origins,
        pairingCode: true,
        extensionPolicy: {
          installed: false,
          standardUserPolicyBlocked: true,
          cleanError: extStatus.extensionInstall.error,
          noPolicyValuesWritten: true,
        },
        updateXmlServed: true,
        crxServedMatchesInstalled: true,
        hostCleanedUp: true,
      },
      pageErrors,
      consoleErrorsCount: consoleErrors.length,
    };
    assert.deepEqual(pageErrors, [], `uncaught page errors: ${pageErrors.join('; ')}`);
    await closeApp(inst);
    runAsScript('state-firstrun', makeStateScript('state-firstrun.json'));
    const stateFirstRun = readJson(path.join(OUT, 'state-firstrun.json'));
    assert.equal(stateFirstRun.keys.chromePolicy || stateFirstRun.keys.edgePolicy, false, 'no policy keys left after the standard-user attempt');
    assert.equal(stateFirstRun.keys.chromeHost || stateFirstRun.keys.edgeHost, false, 'native host registry keys removed after the check');
    log('offline first run + Settings/Browser Connector (native host, pairing, extension endpoint, policy admin-rights error) ok; app closed');

    // 4. Data hygiene: no dev paths / secrets in the test user's AppData; logs clean.
    const userDataScan = scanSecretsAndDevPaths(USER_DATA, 'userDataAfterFirstRun');
    assert.equal(userDataScan.devHits.length, 0, `dev paths in user data: ${userDataScan.devHits.join('; ')}`);
    assert.equal(userDataScan.secretHits.length, 0, `secrets in user data: ${userDataScan.secretHits.join('; ')}`);
    const logsDir = path.join(USER_DATA, 'logs');
    const logFiles = walk(logsDir);
    for (const lf of logFiles) {
      const t = fs.readFileSync(lf, 'utf8');
      assert.ok(!/qoder-goose-shell|C:\\Users\\user|skein-runs/.test(t), `repo/dev path in log ${path.basename(lf)}`);
    }
    report.steps.hygiene = { userDataScanned: userDataScan.files, logFiles: logFiles.length, devHits: 0, secretHits: 0 };

    // 5. Upgrade over the existing install at the spaces/Cyrillic path: data/settings kept, no duplicates.
    const markerFile = path.join(USER_DATA, 's27-upgrade-marker.txt');
    const markerValue = `s27-clean-upgrade-${Date.now()}`;
    log(`upgrade: writing marker ${markerFile}`);
    fs.writeFileSync(markerFile, markerValue, 'utf8');
    const settingsFile = path.join(USER_DATA, 'goose-root', 'qoder-ui', 'ui-settings.json');
    assert.ok(fs.existsSync(settingsFile), `ui-settings.json must exist after first run (${settingsFile})`);
    const settingsHash = sha256File(settingsFile);
    log(`upgrade: settingsFile ${settingsFile} size=${fs.statSync(settingsFile).size}`);
    log('upgrade: running installer over existing install');
    runAsScript('install-upgrade', makeInstallScript('install-upgrade.json', INSTALL_DIR));
    log('upgrade: installer returned');
    const upgradeRes = readJson(path.join(OUT, 'install-upgrade.json'));
    assert.equal(upgradeRes.exitCode, 0, `upgrade installer exit code ${upgradeRes.exitCode}`);
    await poll(() => fs.existsSync(path.join(INSTALL_DIR, 'Skein.exe')), { timeoutMs: 120000, label: 'Skein.exe after upgrade' });
    assert.equal(fs.readFileSync(markerFile, 'utf8'), markerValue, 'upgrade preserved user data marker');
    assert.equal(sha256File(settingsFile), settingsHash, 'upgrade preserved ui-settings.json');
    runAsScript('state-upgraded', makeStateScript('state-upgraded.json'));
    const stateUpgraded = readJson(path.join(OUT, 'state-upgraded.json'));
    assert.equal(stateUpgraded.uninstall.length, 1, 'upgrade leaves one Apps & features entry');
    assert.equal(stateUpgraded.shortcuts.length, stateInstalled.shortcuts.length, 'upgrade did not duplicate shortcuts');
    assert.equal(stateUpgraded.marker, markerValue, 'upgrade kept marker seen by the test user');
    report.steps.upgrade = { exitCode: upgradeRes.exitCode, markerPreserved: true, settingsPreserved: true, uninstallEntries: stateUpgraded.uninstall.length, shortcuts: stateUpgraded.shortcuts.length };
    log(`upgrade over custom-path install ok: data/settings preserved, shortcuts=${stateUpgraded.shortcuts.length}, 1 apps entry`);

    // 6. Silent uninstall: files, shortcuts, Apps & features and registry cleaned; user data stays.
    runAsScript('uninstall', makeUninstallScript('uninstall.json', INSTALL_DIR));
    const uninstallRes = readJson(path.join(OUT, 'uninstall.json'));
    assert.equal(uninstallRes.exitCode, 0, `silent uninstall exit code ${uninstallRes.exitCode}`);
    await poll(() => !fs.existsSync(path.join(INSTALL_DIR, 'Skein.exe')), { timeoutMs: 120000, label: 'Skein.exe removed' });
    await poll(() => !fs.existsSync(INSTALL_DIR) || fs.readdirSync(INSTALL_DIR).length === 0, { timeoutMs: 30000, intervalMs: 500, label: 'install dir removed' });
    runAsScript('state-uninstalled', makeStateScript('state-uninstalled.json'));
    const stateUninstalled = readJson(path.join(OUT, 'state-uninstalled.json'));
    assert.equal(stateUninstalled.uninstall.length, 0, 'Apps & features entry removed');
    assert.equal(stateUninstalled.shortcuts.length, 0, `shortcuts removed (left: ${JSON.stringify(stateUninstalled.shortcuts)})`);
    assert.equal(stateUninstalled.installDirExists, false, 'install dir removed');
    assert.equal(stateUninstalled.defaultInstallExists, false, 'default install dir not left behind');
    assert.equal(stateUninstalled.dataDirExists, true, 'user data kept after uninstall');
    assert.equal(stateUninstalled.settingsExists, true, 'settings kept after uninstall');
    assert.equal(stateUninstalled.marker, markerValue, 'marker kept after uninstall');
    assert.equal(stateUninstalled.keys.chromeHost || stateUninstalled.keys.edgeHost, false, 'native host registry keys removed');
    assert.equal(stateUninstalled.keys.chromePolicy || stateUninstalled.keys.edgePolicy, false, 'extension policies removed');
    assert.equal(stateUninstalled.keys.protocolGoose, false, 'goose protocol key not left behind');
    assert.equal(stateUninstalled.keys.appKey, false, 'app install registry key removed');
    assert.equal(stateUninstalled.keys.uninstallKey, false, 'uninstall registry key removed');
    assert.deepEqual(stateUninstalled.run, [], 'no autostart entries');
    assert.equal(userOwnedAppProcesses().length, 0, 'no app processes left after uninstall');
    report.steps.uninstall = {
      exitCode: uninstallRes.exitCode,
      installDirRemoved: true,
      shortcutsRemoved: true,
      appsEntryRemoved: true,
      registryClean: true,
      autostartClean: true,
      userDataKept: true,
      settingsKept: true,
    };
    log('silent uninstall clean: no dir/shortcuts/apps entry/registry/autostart leftovers; user data kept');

    // 7. Portable from two folders (one with spaces + Cyrillic), sharing %APPDATA%\Skein by design.
    for (const [idx, dir] of [PORTABLE_ONE, PORTABLE_TWO].entries()) {
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      execFileSync('7z', ['x', '-y', `-o${dir}`, stagedZip], { stdio: 'ignore', windowsHide: true });
      const exe = path.join(dir, 'Skein.exe');
      assert.ok(fs.existsSync(exe), `portable ${idx + 1} extracted Skein.exe`);
      assert.ok(fs.existsSync(path.join(dir, 'README-INSTALL.txt')), `portable ${idx + 1} contains README-INSTALL.txt`);
      execFileSync('icacls.exe', [dir, '/grant', '*S-1-5-32-545:(OI)(CI)M', '/T', '/Q'], { windowsHide: true });
      const port = await freePort();
      runAsScript(`launch-portable-${idx + 1}`, makeLaunchScript(`launch-portable-${idx + 1}.json`, exe, dir, port), { wait: false });
      await poll(() => fs.existsSync(path.join(OUT, `launch-portable-${idx + 1}.json`)), { timeoutMs: 30000, label: `portable ${idx + 1} launch script wrote pid` });
      const pinst = await connectApp(port, { label: `portable ${idx + 1} main window` });
      const pstatus = await pinst.page.evaluate(() => window.qoder.engine.getStatus());
      assert.ok(String(pstatus.dataRoot).toLowerCase().startsWith(USER_DATA.toLowerCase()), `portable ${idx + 1} uses the shared %APPDATA%\\Skein data root`);
      assert.equal(fs.readFileSync(markerFile, 'utf8'), markerValue, `portable ${idx + 1} sees the same user data`);
      const pabout = await pinst.page.evaluate(() => window.qoder.app.getInfo());
      assert.equal(pabout.name, 'Skein');
      if (idx === 0) await pinst.page.screenshot({ path: path.join(SHOTS, 'S27-clean-portable.png') });
      await closeApp(pinst);
      runAsScript(`state-portable-${idx + 1}`, makeStateScript(`state-portable-${idx + 1}.json`));
      const pstate = readJson(path.join(OUT, `state-portable-${idx + 1}.json`));
      assert.equal(pstate.uninstall.length, 0, `portable ${idx + 1} did not create an apps entry`);
      assert.equal(pstate.shortcuts.length, 0, `portable ${idx + 1} did not create shortcuts`);
      log(`portable ${idx + 1} launched from "${dir}" (shared data root, no install/shortcuts) ok`);
    }
    report.steps.portable = {
      folders: [PORTABLE_ONE, PORTABLE_TWO],
      folderWithSpacesAndCyrillic: PORTABLE_TWO,
      launched: 2,
      sharedDataRoot: USER_DATA,
      dataConflictNote: 'portable and installed builds share %APPDATA%\\Skein by design (same settings/history); marker/settings preserved',
      noInstallEntry: true,
      noShortcuts: true,
    };

    report.smartScreen = {
      unsigned: true,
      expected: 'Windows may show "Windows protected your PC" on first launch; README-INSTALL.txt documents More info → Run anyway and SHA256 verification',
      motwTested: true,
      defenderStatus: defender.status,
    };
  } catch (err) {
    mainError = err;
    report.mainError = String(err?.stack || err);
    log('ERROR STACK:', err?.stack || err);
  } finally {
    if (!KEEP) {
      try {
        if (fs.existsSync(path.join(INSTALL_DIR, 'Skein.exe'))) {
          const uninst = fs.readdirSync(INSTALL_DIR).find((f) => /^Uninstall .*\.exe$/i.test(f));
          if (uninst) spawnSync(path.join(INSTALL_DIR, uninst), ['/S'], { windowsHide: true, timeout: 120000 });
          await sleep(1500);
        }
      } catch (err) {
        report.cleanup.uninstallError = String(err.message || err);
      }
      psTry(
        `Get-CimInstance Win32_Process | Where-Object { $_.Name -in @('Skein.exe','goose.exe','powershell.exe') -and (($_.ExecutablePath -like ${q(`*${USER}*`)}) -or ($_.CommandLine -like ${q(`*${USER}*`)}) -or ($_.CommandLine -like ${q(`*${STAGE}*`)})) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; exit 0`,
      );
      psTry(`taskkill.exe /F /FI "USERNAME eq ${USER}"`);
      await sleep(1000);
      for (let attempt = 0; attempt < 8; attempt++) {
        const countNow = psTry(`@(Get-LocalUser -Name ${q(USER)} -ErrorAction SilentlyContinue).Count`);
        if (countNow.ok && countNow.out === '0') break;
        const del = psTry(`try { Remove-LocalUser -Name ${q(USER)} -ErrorAction Stop; Write-Output OK } catch { Write-Output ('ERR ' + $_.Exception.Message) }`);
        report.cleanup.removeUserAttempt = (del.out || '').slice(-300);
        await sleep(1000);
      }
      psTry(`Get-CimInstance Win32_UserProfile -ErrorAction SilentlyContinue | Where-Object { $_.LocalPath -eq ${q(USER_HOME)} } | ForEach-Object { Remove-CimInstance -InputObject $_ -ErrorAction SilentlyContinue }; exit 0`);
      for (let i = 0; i < 20 && fs.existsSync(USER_HOME); i++) await sleep(500);
      try {
        fs.rmSync(USER_HOME, { recursive: true, force: true });
      } catch (err) {
        report.cleanup.removeProfileError = String(err.message || err);
      }
      try {
        fs.rmSync(STAGE, { recursive: true, force: true });
      } catch (err) {
        report.cleanup.removeStageError = String(err.message || err);
      }
      const userStill = psTry(`@(Get-LocalUser -Name ${q(USER)} -ErrorAction SilentlyContinue).Count`);
      report.cleanup.userDeleted = userStill.ok && userStill.out === '0';
      report.cleanup.profileRemoved = !fs.existsSync(USER_HOME);
      report.cleanup.stageRemoved = !fs.existsSync(STAGE);
      report.cleanup.installDirRemoved = !fs.existsSync(INSTALL_DIR);
      log(`cleanup: userDeleted=${report.cleanup.userDeleted} profileRemoved=${report.cleanup.profileRemoved} stageRemoved=${report.cleanup.stageRemoved}`);
    } else {
      report.cleanup = { kept: true, user: USER, stage: STAGE };
    }
    fs.mkdirSync(REPORT_DIR, { recursive: true });
    fs.writeFileSync(REPORT, `${JSON.stringify(report, null, 1)}\n`, 'utf8');
    log(`report → ${REPORT}`);
    if (mainError) throw mainError;
    if (!KEEP) {
      assert.equal(report.cleanup.userDeleted, true, `temp user ${USER} must be deleted`);
      assert.equal(report.cleanup.profileRemoved, true, `temp profile ${USER_HOME} must be removed`);
      assert.equal(report.cleanup.stageRemoved, true, `staging ${STAGE} must be removed`);
      log(`cleanup verified: user ${USER} deleted, profile+install+staging removed`);
    }
  }
}

main().catch((err) => {
  console.error('[CLEAN-INSTALL] FAILED:', err);
  process.exitCode = 1;
});
