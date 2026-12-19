// S25: put ripgrep (rg.exe, MIT/Unlicense) into ui/desktop/src/bin so electron-forge bundles it as resources/bin/rg.exe.
// Source: SKEIN_RG_SOURCE, else the rg.exe found on PATH (winget BurntSushi.ripgrep.MSVC, scoop, choco, cargo).
// Nothing is downloaded. The license files sitting next to rg.exe are copied alongside it.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const REPO = path.resolve(import.meta.dirname, '..');
const BIN = path.join(REPO, 'ui', 'desktop', 'src', 'bin');
const exe = process.platform === 'win32' ? 'rg.exe' : 'rg';

function findSource() {
  if (process.env.SKEIN_RG_SOURCE) return process.env.SKEIN_RG_SOURCE;
  try {
    const out = execFileSync(process.platform === 'win32' ? 'where.exe' : 'which', ['rg'], { encoding: 'utf8' });
    const hit = out.split(/\r?\n/).map((s) => s.trim()).find((s) => s && fs.existsSync(s));
    if (!hit) return null;
    // winget puts a symlink/shim in Links; follow it to the real folder that also holds the licenses.
    return fs.realpathSync(hit);
  } catch {
    return null;
  }
}

const src = findSource();
const dest = path.join(BIN, exe);
if (!src) {
  if (fs.existsSync(dest)) {
    console.log(`[rg] no rg on PATH; keeping staged ${dest}`);
    process.exit(0);
  }
  console.error('[rg] ripgrep not found: install it (winget install BurntSushi.ripgrep.MSVC) or set SKEIN_RG_SOURCE');
  process.exit(1);
}
fs.mkdirSync(BIN, { recursive: true });
if (path.resolve(src) !== path.resolve(dest)) {
  fs.rmSync(dest, { force: true });
  fs.copyFileSync(src, dest);
}
const version = execFileSync(dest, ['--version'], { encoding: 'utf8' }).split(/\r?\n/)[0];
const licenseDir = path.dirname(src);
const licenses = ['LICENSE-MIT', 'UNLICENSE', 'COPYING'].filter((f) => fs.existsSync(path.join(licenseDir, f)));
const licensePath = path.join(BIN, 'ripgrep-LICENSE.txt');
const existingLicense = fs.existsSync(licensePath) ? fs.readFileSync(licensePath, 'utf8') : '';
// S29-K8: never overwrite the committed full license text with a stub when the source rg folder has no
// license files (e.g. the staged 15.0.0 shim on PATH found via realpath).
if (licenses.length === 0 && existingLicense.trim()) {
  console.log(`[rg] staged ${version} from ${src} (kept existing ripgrep-LICENSE.txt: no license files next to source)`);
  process.exit(0);
}
const notice = [
  `ripgrep (${version}) — https://github.com/BurntSushi/ripgrep`,
  'Dual-licensed under the MIT license or the Unlicense; bundled unmodified as resources/bin/rg.exe.',
  '',
  ...licenses.flatMap((f) => [`===== ${f} =====`, fs.readFileSync(path.join(licenseDir, f), 'utf8').trim(), '']),
].join('\n');
fs.writeFileSync(licensePath, `${notice}\n`, 'utf8');
console.log(`[rg] staged ${version} from ${src} (+ ${licenses.length ? licenses.join(', ') : 'no license files found'})`);
