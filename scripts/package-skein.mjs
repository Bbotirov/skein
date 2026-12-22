// S17/S27: personal release of Skein for Windows x64.
// Usage (from the repo root): node scripts/package-skein.mjs [--skip-package]
// Output: ui/desktop/out/release/ — NSIS setup, portable zip, README-INSTALL.txt, SHA256SUMS.txt.
//
// Signing: unsigned by default, so SmartScreen shows "Windows protected your PC" on first run
// (More info → Run anyway; README-INSTALL.txt says so). To sign with a local PFX certificate set
// CSC_LINK (or WIN_CSC_LINK) and CSC_KEY_PASSWORD; electron-builder signs setup + uninstaller.
// Azure Artifact Signing is passed on the electron-builder command line by the signing job
// (ui/desktop/scripts/sign-windows-installer.js) when the AZURE_SIGNING_* variables are set.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const REPO = path.resolve(import.meta.dirname, '..');
const DESKTOP = path.join(REPO, 'ui', 'desktop');
const OUT = path.join(DESKTOP, 'out');
const pkg = JSON.parse(fs.readFileSync(path.join(DESKTOP, 'package.json'), 'utf8'));
const NAME = pkg.productName;
const VERSION = pkg.version;
const PACKAGED = path.join(OUT, `${NAME}-win32-x64`);
const RELEASE = path.join(OUT, 'release');
const skipPackage = process.argv.includes('--skip-package');
const EXPECTED_EXTENSION_ID = 'gogomfoklfffplkilfddhncghhlgmcln';
const OLD_EXTENSION_ID = 'lldoiaahbkbnbpnmiomjcnjknnhnicgj';
const DEV_PATH_NEEDLES = ['C:\\Users\\user', 'C:/Users/user', 'skein-runs', 'qoder-goose-shell', 'browser-companion-extension.pem'];
const PRIVATE_KEY_PATTERN = /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/;

function run(cmd, args, opts = {}) {
  console.log(`[package] ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { cwd: DESKTOP, stdio: 'inherit', shell: process.platform === 'win32', ...opts });
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function walk(dir) {
  return fs.existsSync(dir)
    ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]))
    : [];
}

function extensionIdFromDer(der) {
  const digest = crypto.createHash('sha256').update(der).digest().subarray(0, 16);
  let id = '';
  for (const byte of digest) {
    id += String.fromCharCode(97 + (byte >> 4));
    id += String.fromCharCode(97 + (byte & 0x0f));
  }
  return id;
}

function readVarint(buf, offset) {
  let result = 0;
  let shift = 0;
  let pos = offset;
  for (;;) {
    if (pos >= buf.length) throw new Error('Truncated protobuf varint');
    const byte = buf[pos];
    pos += 1;
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) break;
    shift += 7;
  }
  return { value: result, next: pos };
}

function parseProtobuf(buf) {
  const fields = [];
  let pos = 0;
  while (pos < buf.length) {
    const tag = readVarint(buf, pos);
    pos = tag.next;
    const fieldNumber = tag.value >> 3;
    const wireType = tag.value & 7;
    if (wireType === 2) {
      const len = readVarint(buf, pos);
      pos = len.next;
      fields.push({ field: fieldNumber, bytes: buf.subarray(pos, pos + len.value) });
      pos += len.value;
    } else if (wireType === 0) {
      const v = readVarint(buf, pos);
      pos = v.next;
      fields.push({ field: fieldNumber, varint: v.value });
    } else {
      throw new Error(`Unsupported protobuf wire type ${wireType}`);
    }
  }
  return fields;
}

function validateCrx(crx, expectedId, expectedKeyDer) {
  if (crx.subarray(0, 4).toString('ascii') !== 'Cr24') throw new Error('skein.crx: magic is not Cr24');
  const version = crx.readUInt32LE(4);
  if (version !== 3) throw new Error(`skein.crx: expected CRX3, got version ${version}`);
  const headerSize = crx.readUInt32LE(8);
  const header = crx.subarray(12, 12 + headerSize);
  const fields = parseProtobuf(header);
  const signedHeader = fields.find((f) => f.field === 10000 && f.bytes);
  if (!signedHeader) throw new Error('skein.crx: CRX3 header has no signed_header_data');
  const signedId = parseProtobuf(signedHeader.bytes).find((f) => f.field === 1 && f.bytes)?.bytes;
  if (!signedId) throw new Error('skein.crx: signed_header_data has no crx_id');
  const signedHex = Buffer.from(signedId).toString('hex');
  const digest = crypto.createHash('sha256').update(expectedKeyDer).digest().subarray(0, 16).toString('hex');
  if (signedHex !== digest) throw new Error(`skein.crx: crx_id mismatch: ${signedHex} != ${digest}`);
  const proof = fields
    .filter((f) => f.field === 2 && f.bytes)
    .map((f) => {
      const sub = parseProtobuf(f.bytes);
      return {
        publicKey: sub.find((x) => x.field === 1 && x.bytes)?.bytes,
        signature: sub.find((x) => x.field === 2 && x.bytes)?.bytes,
      };
    })
    .find((p) => p.publicKey && p.publicKey.equals(expectedKeyDer));
  if (!proof || !proof.signature) throw new Error('skein.crx: no RSA proof matching manifest.key');
  if (extensionIdFromDer(expectedKeyDer) !== expectedId) throw new Error('skein.crx: extension id mismatch');
}

function pruneTestFiles(dir) {
  const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/i;
  const TEST_DIR = /^(test|tests|__tests__)$/i;
  let removed = 0;
  const visit = (d, inNodeModules) => {
    if (!fs.existsSync(d)) return;
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) {
        if (inNodeModules && TEST_DIR.test(entry.name)) {
          fs.rmSync(full, { recursive: true, force: true });
          removed += 1;
        } else {
          visit(full, inNodeModules || entry.name === 'node_modules');
        }
      } else if (TEST_FILE.test(entry.name)) {
        fs.rmSync(full, { force: true });
        removed += 1;
      }
    }
  };
  visit(dir, false);
  return removed;
}

function scanPackagedTree(dir) {
  const SKIP_EXT = /\.(exe|dll|node|png|ico|woff2?|ttf|otf|webp|zip|crx|wasm|jpg|jpeg|gif|mp3|mp4|icns)$/i;
  const hits = [];
  const secretFiles = [];
  let checked = 0;
  for (const file of walk(dir)) {
    const rel = path.relative(dir, file);
    if (/\.(pem|key|pfx|p12|jks|keystore)$/i.test(file) || /(^|[\\/])\.env(\.|$)/i.test(file)) secretFiles.push(rel);
    if (SKIP_EXT.test(file)) continue;
    const size = fs.statSync(file).size;
    if (size > 150 * 1024 * 1024) continue;
    const buf = fs.readFileSync(file);
    checked += 1;
    for (const needle of DEV_PATH_NEEDLES) {
      if (buf.includes(Buffer.from(needle))) hits.push(`${rel}: ${needle}`);
    }
    if (PRIVATE_KEY_PATTERN.test(buf.toString('latin1'))) hits.push(`${rel}: private key block`);
  }
  return { checked, hits, secretFiles };
}

function exeMetadata(file) {
  const q = file.replace(/'/g, "''");
  const ps = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; $v=(Get-Item -LiteralPath '${q}').VersionInfo; $icon=$false; try { Add-Type -AssemblyName System.Drawing -ErrorAction Stop; $icon = [System.Drawing.Icon]::ExtractAssociatedIcon('${q}') -ne $null } catch {}; [pscustomobject]@{ ProductName=$v.ProductName; FileVersion=$v.FileVersion; ProductVersion=$v.ProductVersion; CompanyName=$v.CompanyName; LegalCopyright=$v.LegalCopyright; FileDescription=$v.FileDescription; OriginalFilename=$v.OriginalFilename; Icon=$icon } | ConvertTo-Json -Compress`;
  const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
    encoding: 'utf8',
    windowsHide: true,
  }).trim();
  return JSON.parse(out.split(/\r?\n/).pop());
}

function assertExeMetadata(file, label) {
  const meta = exeMetadata(file);
  if (meta.ProductName !== NAME) throw new Error(`${label}: ProductName is ${JSON.stringify(meta.ProductName)}`);
  if (!String(meta.FileVersion || '').startsWith(VERSION)) throw new Error(`${label}: FileVersion is ${JSON.stringify(meta.FileVersion)}`);
  if (meta.CompanyName !== 'Bbotirov') throw new Error(`${label}: CompanyName/Publisher is ${JSON.stringify(meta.CompanyName)}`);
  if (!String(meta.LegalCopyright || '').includes('Bbotirov')) throw new Error(`${label}: LegalCopyright is ${JSON.stringify(meta.LegalCopyright)}`);
  if (!meta.Icon) throw new Error(`${label}: no associated icon`);
  return meta;
}

function installReadme(releaseHashes) {
  const lines = [
    `${NAME} ${VERSION} — Windows x64: установка, первый запуск и проверка файла / install, first run and file verification`,
    `${'='.repeat(88)}`,
    '',
    'RU — Установка и предупреждение SmartScreen',
    '------------------------------------------------------------',
    'Установщик и portable-архив собраны без платного сертификата подписи кода.',
    'При первом запуске скачанного setup.exe Windows может показать синее окно',
    '«Система Windows защитила ваш компьютер» (Microsoft Defender SmartScreen).',
    'Это ожидаемо для неподписанной сборки:',
    '  1. Нажмите «Подробнее» (More info).',
    '  2. Нажмите «Выполнить всё равно» (Run anyway).',
    '',
    'Проверьте SHA256 перед запуском (PowerShell):',
    `  Get-FileHash .\\${NAME}-${VERSION}-win32-x64-setup.exe -Algorithm SHA256`,
    `  Get-FileHash .\\${NAME}-${VERSION}-win32-x64-portable.zip -Algorithm SHA256`,
    'Сверьте полученные строки с SHA256SUMS.txt рядом с установщиком/архивом.',
    'Для portable-архива SHA256SUMS.txt лежит рядом с zip в папке релиза;',
    'внутри самого архива его нет (хеш архива считается по уже упакованному zip).',
    '',
    'Установка (права администратора не нужны, установка для текущего пользователя):',
    '  • обычная: запустите setup.exe, выберите папку (по умолчанию',
    '    %LOCALAPPDATA%\\Programs\\Skein), примите лицензию, нажмите Install;',
    '  • тихая: setup.exe /S  или  setup.exe /S /D=C:\\Users\\Name\\Загрузки\\Skein Test\\App',
    '    (ключ /D= должен быть последним аргументом и без кавычек);',
    '  • удаление: Параметры → Приложения → Skein → Удалить или',
    '    "Uninstall Skein.exe" /S в папке установки.',
    '  • обновление: просто запустите новый setup.exe — установка обновится поверх,',
    '    данные пользователя в %APPDATA%\\Skein сохранятся.',
    '  • при удалении данные пользователя (%APPDATA%\\Skein) не удаляются.',
    '',
    'Portable:',
    '  • распакуйте zip в любую папку (можно с пробелами и кириллицей) и запустите Skein.exe;',
    '  • установка не требуется; portable и установленная версия используют общие данные',
    '    %APPDATA%\\Skein (это сделано намеренно, чтобы настройки и история были одни).',
    '',
    'Первый запуск и офлайн:',
    '  • интернет нужен только для моделей/поиска; окно Skein открывается без сети;',
    '  • goose.exe, rg.exe, MCP-серверы, стартовые скиллы, плагин-шаблон, расширение браузера',
    '    (dist + skein.crx) и native-messaging host уже внутри пакета; node/git/pnpm не нужны;',
    '  • расширение браузера: Settings → Browser Connector / Computer use →',
    '    Install native host и Install extension in Chrome (ID ' + EXPECTED_EXTENSION_ID + ').',
    '    На неуправляемом Chrome 159 политика self-hosted помечается [BLOCKED] — это',
    '    ограничение Chrome; рабочий путь — Chrome Web Store unlisted (см. docs/S23.2-REPORT.md).',
    '',
    'EN — Install and SmartScreen warning',
    '------------------------------------------------------------',
    'Setup and portable zip are built without a paid code-signing certificate.',
    'On first launch Windows may show the blue "Windows protected your PC" SmartScreen dialog.',
    'This is expected for an unsigned build:',
    '  1. Click "More info".',
    '  2. Click "Run anyway".',
    '',
    'Verify SHA256 before running (PowerShell):',
    `  Get-FileHash .\\${NAME}-${VERSION}-win32-x64-setup.exe -Algorithm SHA256`,
    `  Get-FileHash .\\${NAME}-${VERSION}-win32-x64-portable.zip -Algorithm SHA256`,
    'Compare with SHA256SUMS.txt next to setup/zip. The setup is per-user (no admin rights):',
    'run setup.exe, accept the license, or use "setup.exe /S" (optionally with "/D=last-arg-dir").',
    'Uninstall from Apps & features or "Uninstall Skein.exe" /S; user data in %APPDATA%\\Skein is kept.',
    'Upgrade: run the new setup.exe over the old install; user data stays.',
    'Portable: extract the zip anywhere (spaces/Cyrillic are fine) and run Skein.exe; it shares',
    '%APPDATA%\\Skein with the installed app by design. First run works offline.',
    '',
  ];
  if (releaseHashes) {
    lines.push('SHA256 этой сборки / this release:', ...releaseHashes.map((h) => `  ${h}`), '');
  }
  return lines.join('\r\n');
}

if (!skipPackage) {
  // S25: ripgrep for the grep/glob MCP is copied from the local install into src/bin (never downloaded).
  execFileSync(process.execPath, [path.join(REPO, 'scripts', 'stage-ripgrep.mjs')], { stdio: 'inherit' });
  fs.rmSync(PACKAGED, { recursive: true, force: true });
  run('pnpm', ['exec', 'electron-forge', 'package', '--platform', 'win32', '--arch', 'x64']);
}
if (!fs.existsSync(path.join(PACKAGED, `${NAME}.exe`))) throw new Error(`packaged app not found: ${PACKAGED}`);

const RES = path.join(PACKAGED, 'resources');

// What must (not) be inside the package: no test files from extraResource or bundled node_modules, runtime pieces present.
const prunedTests = pruneTestFiles(RES);
const sourceMaps = walk(path.join(RES, 'mcp-servers')).filter((f) => /[\\/]node_modules[\\/].*\.map$/i.test(f));
for (const f of sourceMaps) fs.rmSync(f);
const testFiles = walk(RES).filter(
  (f) => /\.(test|spec)\.[cm]?[jt]sx?$/i.test(f) || (/[\\/]node_modules[\\/]/.test(f) && /[\\/](test|tests|__tests__)[\\/]/i.test(f)),
);
if (testFiles.length) throw new Error(`test files in the package: ${testFiles.slice(0, 10).join(', ')}`);
for (const rel of [
  'bin/goose.exe',
  'bin/rg.exe',
  'bin/ripgrep-LICENSE.txt',
  'mcp-servers/mcp-host.mjs',
  'mcp-servers/grep-mcp.mjs',
  'mcp-servers/docs-reader/formats/ocr.ps1',
  'mcp-servers/docs-reader/node_modules/word-extractor',
  'mcp-servers/docs-reader/node_modules/xlsx',
  'mcp-servers/ppt/ppt-mcp.mjs',
  'mcp-servers/ppt/node_modules/pptxgenjs',
  'mcp-servers/ui/ui-mcp.mjs',
  'mcp-servers/browser/browser-mcp.mjs',
  'mcp-servers/browser-connector/browser-connector-mcp.mjs',
  'mcp-servers/record-mcp.mjs',
  'mcp-servers/wiki-mcp.mjs',
  'mcp-servers/wiki-core.mjs',
  'mcp-servers/computer-use-core.mjs',
  'starter-skills',
  'starter-skills/browser/skein-browser/SKILL.md',
  'starter-skills/browser/skein-browser-connector/SKILL.md',
  'starter-skills/wiki/skein-wiki/SKILL.md',
  'browser-companion/dist/manifest.json',
  'browser-companion/dist/sidepanel.html',
  'browser-companion/dist/background.js',
  'browser-companion/skein.crx',
  'native-messaging-host/host.mjs',
  'plugin-template',
]) {
  if (!fs.existsSync(path.join(RES, rel))) throw new Error(`missing from the package: resources/${rel}`);
}
const ptyNode = walk(path.join(RES, 'app.asar.unpacked', 'node_modules', 'node-pty')).filter((f) => f.endsWith('.node'));
if (ptyNode.length === 0) throw new Error('node-pty native module not found in app.asar.unpacked');
console.log(`[package] contents check: no test files in resources (${prunedTests} pruned, ${sourceMaps.length} source maps dropped); goose, rg, MCP servers, starter-skills, plugin-template present; node-pty (${ptyNode.length} .node)`);

// Extension: dist manifest key → new ID; skein.crx is CRX3 with the same key; bundled main code knows the ID.
const companionManifest = JSON.parse(fs.readFileSync(path.join(RES, 'browser-companion', 'dist', 'manifest.json'), 'utf8'));
const extensionKeyDer = Buffer.from(String(companionManifest.key || ''), 'base64');
if (!extensionKeyDer.length) throw new Error('browser-companion/dist/manifest.json has no key');
const extensionId = extensionIdFromDer(extensionKeyDer);
if (extensionId !== EXPECTED_EXTENSION_ID) throw new Error(`unexpected extension id: ${extensionId} (expected ${EXPECTED_EXTENSION_ID})`);
const crx = fs.readFileSync(path.join(RES, 'browser-companion', 'skein.crx'));
if (crx.length < 50000) throw new Error(`skein.crx looks truncated: ${crx.length} bytes`);
validateCrx(crx, extensionId, extensionKeyDer);
const asar = fs.readFileSync(path.join(RES, 'app.asar'));
if (!asar.includes(Buffer.from(extensionId))) throw new Error(`app.asar does not contain the extension id ${extensionId}`);
if (asar.includes(Buffer.from(OLD_EXTENSION_ID))) throw new Error(`app.asar still contains the old extension id ${OLD_EXTENSION_ID}`);
console.log(`[package] extension check: id=${extensionId}, version=${companionManifest.version}, skein.crx ${crx.length} B (CRX3), main bundle has id`);

// Dev paths, private keys and certificates must never ship.
const scan = scanPackagedTree(PACKAGED);
if (scan.secretFiles.length) throw new Error(`key/cert files in the package: ${scan.secretFiles.join(', ')}`);
if (scan.hits.length) throw new Error(`dev paths or private keys in the package: ${scan.hits.join('; ')}`);
console.log(`[package] hygiene scan: ${scan.checked} files, 0 dev paths, 0 .pem/.key files, 0 private keys`);

// Metadata of the app executable (the setup is checked after it is built).
const appMeta = assertExeMetadata(path.join(PACKAGED, `${NAME}.exe`), `${NAME}.exe`);
console.log(`[package] ${NAME}.exe metadata: ${appMeta.ProductName} ${appMeta.FileVersion}, publisher ${appMeta.CompanyName}`);

// Licenses travel with the app: next to Skein.exe and on the installer's license page.
const notice = fs.readFileSync(path.join(REPO, 'NOTICE'), 'utf8');
const mit = fs.readFileSync(path.join(REPO, 'LICENSE-MIT'), 'utf8');
const apache = fs.readFileSync(path.join(REPO, 'LICENSE'), 'utf8');
for (const f of ['NOTICE', 'LICENSE-MIT', 'THIRD_PARTY_NOTICES.md']) fs.copyFileSync(path.join(REPO, f), path.join(PACKAGED, f));
fs.copyFileSync(path.join(REPO, 'LICENSE'), path.join(PACKAGED, 'LICENSE-APACHE-2.0'));
fs.writeFileSync(path.join(PACKAGED, 'README-INSTALL.txt'), installReadme(), 'utf8');
const sep = `\r\n\r\n${'='.repeat(72)}\r\n\r\n`;
fs.writeFileSync(
  path.join(OUT, 'LICENSE-INSTALLER.txt'),
  [notice, `Skein's own code — MIT License\r\n\r\n${mit}`, `goose — Apache License 2.0\r\n\r\n${apache}`].join(sep).replace(/\r?\n/g, '\r\n'),
  'utf8',
);

const hasPfx = Boolean(process.env.CSC_LINK || process.env.WIN_CSC_LINK);
const azureVars = ['AZURE_SIGNING_ENDPOINT', 'AZURE_SIGNING_ACCOUNT_NAME', 'AZURE_CERTIFICATE_PROFILE_NAME'];
const hasAzure = azureVars.every((k) => process.env[k]);
console.log(`[package] signing: ${hasPfx ? 'local PFX (CSC_LINK)' : hasAzure ? 'Azure Artifact Signing' : 'unsigned — SmartScreen will warn; see README-INSTALL.txt'}`);
const extraSignArgs = hasAzure ? ['--config.win.signtoolOptions.sign=scripts/sign-windows-installer.js'] : [];

fs.rmSync(path.join(OUT, 'make', 'nsis'), { recursive: true, force: true });
run('pnpm', ['run', 'make:win32-installer', PACKAGED, ...extraSignArgs]);
const setupSrc = path.join(OUT, 'make', 'nsis', 'win32', 'x64', `${NAME}-win32-x64-setup.exe`);
if (!fs.existsSync(setupSrc)) throw new Error(`installer not found: ${setupSrc}`);

fs.rmSync(RELEASE, { recursive: true, force: true });
fs.mkdirSync(RELEASE, { recursive: true });
const setup = path.join(RELEASE, `${NAME}-${VERSION}-win32-x64-setup.exe`);
fs.copyFileSync(setupSrc, setup);
const portable = path.join(RELEASE, `${NAME}-${VERSION}-win32-x64-portable.zip`);
run('7z', ['a', '-tzip', '-mx=7', portable, `${PACKAGED}\\*`], { cwd: OUT });

const lines = [setup, portable].map((f) => `${sha256(f)}  ${path.basename(f)}`);
for (const f of [setup, portable]) console.log(`[package] ${path.basename(f)}  ${(fs.statSync(f).size / 1048576).toFixed(1)} MB`);
console.log(lines.join('\n'));

const setupMeta = assertExeMetadata(setup, path.basename(setup));
console.log(`[package] setup metadata: ${setupMeta.ProductName} ${setupMeta.FileVersion}, publisher ${setupMeta.CompanyName}, icon ok`);
if (process.env.CSC_LINK || process.env.WIN_CSC_LINK) {
  // electron-builder signed the setup and uninstaller with the configured certificate.
  const sig = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; [pscustomobject]@{Status=(Get-AuthenticodeSignature -LiteralPath '${setup.replace(/'/g, "''")}').Status.ToString()} | ConvertTo-Json -Compress`], { encoding: 'utf8' }).trim();
  console.log(`[package] setup signature: ${sig}`);
}
fs.writeFileSync(path.join(RELEASE, 'README-INSTALL.txt'), installReadme(lines), 'utf8');
fs.writeFileSync(path.join(RELEASE, 'SHA256SUMS.txt'), `${lines.join('\n')}\n`, 'utf8');
