// S17: personal release of Skein for Windows x64.
// Usage (from the repo root): node scripts/package-skein.mjs [--skip-package]
// Output: ui/desktop/out/release/ — NSIS setup, portable zip, SHA256SUMS.txt.
// No signing: SmartScreen shows "Windows protected your PC" on first run (More info → Run anyway).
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

function run(cmd, args, opts = {}) {
  console.log(`[package] ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { cwd: DESKTOP, stdio: 'inherit', shell: process.platform === 'win32', ...opts });
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

if (!skipPackage) {
  fs.rmSync(PACKAGED, { recursive: true, force: true });
  run('pnpm', ['exec', 'electron-forge', 'package', '--platform', 'win32', '--arch', 'x64']);
}
if (!fs.existsSync(path.join(PACKAGED, `${NAME}.exe`))) throw new Error(`packaged app not found: ${PACKAGED}`);

// Licenses travel with the app: next to Skein.exe and on the installer's license page.
const notice = fs.readFileSync(path.join(REPO, 'NOTICE'), 'utf8');
const mit = fs.readFileSync(path.join(REPO, 'LICENSE-MIT'), 'utf8');
const apache = fs.readFileSync(path.join(REPO, 'LICENSE'), 'utf8');
for (const f of ['NOTICE', 'LICENSE-MIT', 'THIRD_PARTY_NOTICES.md']) fs.copyFileSync(path.join(REPO, f), path.join(PACKAGED, f));
fs.copyFileSync(path.join(REPO, 'LICENSE'), path.join(PACKAGED, 'LICENSE-APACHE-2.0'));
const sep = `\r\n\r\n${'='.repeat(72)}\r\n\r\n`;
fs.writeFileSync(
  path.join(OUT, 'LICENSE-INSTALLER.txt'),
  [notice, `Skein's own code — MIT License\r\n\r\n${mit}`, `goose — Apache License 2.0\r\n\r\n${apache}`].join(sep).replace(/\r?\n/g, '\r\n'),
  'utf8',
);

fs.rmSync(path.join(OUT, 'make', 'nsis'), { recursive: true, force: true });
run('pnpm', ['run', 'make:win32-installer', PACKAGED]);
const setupSrc = path.join(OUT, 'make', 'nsis', 'win32', 'x64', `${NAME}-win32-x64-setup.exe`);
if (!fs.existsSync(setupSrc)) throw new Error(`installer not found: ${setupSrc}`);

fs.rmSync(RELEASE, { recursive: true, force: true });
fs.mkdirSync(RELEASE, { recursive: true });
const setup = path.join(RELEASE, `${NAME}-${VERSION}-win32-x64-setup.exe`);
fs.copyFileSync(setupSrc, setup);
const portable = path.join(RELEASE, `${NAME}-${VERSION}-win32-x64-portable.zip`);
run('7z', ['a', '-tzip', '-mx=7', portable, `${PACKAGED}\\*`], { cwd: OUT });

const lines = [setup, portable].map((f) => `${sha256(f)}  ${path.basename(f)}`);
fs.writeFileSync(path.join(RELEASE, 'SHA256SUMS.txt'), `${lines.join('\n')}\n`, 'utf8');
for (const f of [setup, portable]) console.log(`[package] ${path.basename(f)}  ${(fs.statSync(f).size / 1048576).toFixed(1)} MB`);
console.log(lines.join('\n'));
