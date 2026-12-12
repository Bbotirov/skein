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
  const left = added.filter((f) => !removed.includes(f));
  return { added, removed, left };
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
  });
  return {
    check() {
      done = true;
      const r = restoreShortcuts(before, dirs);
      if (r.left.length) throw new Error(`New Start Menu / taskbar shortcuts after the run: ${r.left.join(', ')}`);
      const line = `shortcut hygiene: ${before.size} shortcuts before, ${r.added.length} new (${r.removed.length} dev Electron.lnk removed), 0 left`;
      console.log(`[${label}] ${line}`);
      return line;
    },
  };
}
