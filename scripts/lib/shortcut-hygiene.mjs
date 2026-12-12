// Shortcut hygiene for E2E runs (S19-C).
//
// Why: a dev run of Electron that shows a Windows notification makes Electron create
// `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Electron.lnk` (AUMID com.bbotirov.skein.dev,
// target ui\node_modules\electron\dist\electron.exe). Windows later activates that shortcut when
// a notification is clicked or shown, and an empty Electron window opens next to Skein
// (incident 2026-12-12). A dev shortcut must never be left on the user's machine.
//
// Use: `const hygiene = startShortcutHygiene('S18-E2E')` before the first launch, then
// `hygiene.check()` on success (throws if a new shortcut survives, returns the report line).
// A new Electron.lnk is also removed on any exit, failed runs included.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const APPDATA = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');

export const SHORTCUT_DIRS = [
  path.join(APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
  path.join(APPDATA, 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar'),
  path.join(APPDATA, 'Microsoft', 'Internet Explorer', 'Quick Launch'),
];

const DEV_SHORTCUT = /^electron\.lnk$/i;
const REPO = path.resolve(import.meta.dirname, '..', '..').toLowerCase();

/** Target of a .lnk (via WScript.Shell); '' when it cannot be read. */
export function shortcutTarget(file) {
  try {
    const q = file.replace(/'/g, "''");
    return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(New-Object -ComObject WScript.Shell).CreateShortcut('${q}').TargetPath`], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15000,
    }).trim();
  } catch {
    return '';
  }
}

/** A shortcut a run of this repo can create: dev Electron, an installed Skein, or anything pointing into the repo. */
export function isOurs(file, target = shortcutTarget(file)) {
  const t = target.toLowerCase();
  if (DEV_SHORTCUT.test(path.basename(file)) || /^skein\.lnk$/i.test(path.basename(file))) return true;
  if (!t) return false;
  return t.startsWith(REPO) || /[\\/](electron|skein|goose)\.exe$/.test(t);
}

function listShortcuts(dir, depth = 0, out = new Map()) {
  if (depth > 4 || !fs.existsSync(dir)) return out;
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) listShortcuts(full, depth + 1, out);
    else if (/\.lnk$/i.test(ent.name)) out.set(full.toLowerCase(), full);
  }
  return out;
}

export function snapshotShortcuts(dirs = SHORTCUT_DIRS) {
  const all = new Map();
  for (const d of dirs) for (const [k, v] of listShortcuts(d)) all.set(k, v);
  return all;
}

/** Removes dev Electron shortcuts that were not there before; returns what was added, removed and left. */
export function restoreShortcuts(before, dirs = SHORTCUT_DIRS) {
  const added = [];
  const removed = [];
  for (const [k, full] of snapshotShortcuts(dirs)) {
    if (before.has(k)) continue;
    added.push(full);
    if (DEV_SHORTCUT.test(path.basename(full))) {
      try {
        fs.rmSync(full, { force: true });
        removed.push(full);
      } catch {
        // reported as left below
      }
    }
  }
  // Shortcuts other programs created meanwhile (an installer, an update) are reported, not blamed on the run.
  const rest = added.filter((f) => !removed.includes(f));
  const foreign = rest.filter((f) => !isOurs(f));
  const left = rest.filter((f) => !foreign.includes(f));
  return { added, removed, left, foreign };
}

export function startShortcutHygiene(label, dirs = SHORTCUT_DIRS) {
  if (process.platform !== 'win32') return { check: () => `${label} shortcut hygiene: skipped (not Windows)` };
  const before = snapshotShortcuts(dirs);
  let done = false;
  process.on('exit', () => {
    if (done) return;
    const r = restoreShortcuts(before, dirs);
    if (r.removed.length) console.log(`[${label}] shortcut hygiene: removed ${r.removed.join(', ')}`);
    if (r.left.length) console.log(`[${label}] shortcut hygiene: NEW SHORTCUTS LEFT ${r.left.join(', ')}`);
    if (r.foreign.length) console.log(`[${label}] shortcut hygiene: not from this run (other programs): ${r.foreign.join(', ')}`);
  });
  return {
    check() {
      done = true;
      const r = restoreShortcuts(before, dirs);
      if (r.left.length) throw new Error(`New Start Menu / taskbar shortcuts after the run: ${r.left.join(', ')}`);
      const foreign = r.foreign.length ? `; ${r.foreign.length} from other programs, not this run: ${r.foreign.map((f) => path.basename(f)).join(', ')}` : '';
      const line = `shortcut hygiene: ${before.size} shortcuts before, ${r.added.length} new (${r.removed.length} dev Electron.lnk removed), 0 left${foreign}`;
      console.log(`[${label}] ${line}`);
      return line;
    },
  };
}
