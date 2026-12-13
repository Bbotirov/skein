import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ALLOWED_SHARE_EXTS = new Set(['.md', '.html', '.json', '.txt', '.pdf']);

/** Returns true if the path contains null bytes or targets a UNC/network share (`\\host\share` or `//host/share`). */
export function isUncPath(raw: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  if (raw.includes('\0')) return true;
  const trimmed = raw.trim();
  return /^(\\\\|\/\/)/.test(trimmed);
}

function normalizeCmp(p: string): string {
  const norm = path.normalize(p);
  return process.platform === 'win32' ? norm.toLowerCase() : norm;
}

function isInsideDir(candidate: string, parentDir: string): boolean {
  const c = normalizeCmp(path.resolve(candidate));
  const p = normalizeCmp(path.resolve(parentDir));
  return c === p || c.startsWith(p.endsWith(path.sep) ? p : p + path.sep);
}

/** Blocks access to SSH/GPG/AWS credential folders and external system Goose configs outside Skein. */
export function isBlockedSensitivePath(targetPath: string): boolean {
  if (!targetPath || isUncPath(targetPath)) return true;
  let resolved = path.resolve(targetPath);
  try {
    if (fs.existsSync(resolved)) {
      resolved = fs.realpathSync(resolved);
    }
  } catch {
    // Keep lexical resolution when path cannot be stat'd
  }

  const home = os.homedir();
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const blockedRoots = [
    path.join(home, '.ssh'),
    path.join(home, '.gnupg'),
    path.join(home, '.aws'),
    path.join(appData, 'Block', 'goose'),
    path.join(home, '.config', 'goose'),
  ];

  return blockedRoots.some((root) => isInsideDir(resolved, root));
}

/** Validates and resolves screenshot destination paths within `shotsDir` or `dataDir`. */
export function guardShotPath(filename: string, shotsDir: string, dataDir: string): string {
  if (typeof filename !== 'string' || !filename.trim() || isUncPath(filename)) {
    throw new Error('Invalid or UNC screenshot path rejected');
  }
  const trimmed = filename.trim();
  if (path.isAbsolute(trimmed)) {
    const resolved = path.resolve(trimmed);
    if (isBlockedSensitivePath(resolved)) {
      throw new Error('Sensitive screenshot destination rejected');
    }
    if (!resolved.toLowerCase().endsWith('.png')) {
      throw new Error('Screenshot path must use .png extension');
    }
    if (!isInsideDir(resolved, shotsDir) && !isInsideDir(resolved, dataDir)) {
      throw new Error(`Absolute screenshot path outside allowed directories: ${resolved}`);
    }
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    return resolved;
  }

  const safeBase = path.basename(trimmed);
  if (!safeBase || safeBase === '.' || safeBase === '..' || trimmed.includes('/') || trimmed.includes('\\')) {
    throw new Error(`Invalid relative screenshot filename: ${filename}`);
  }
  const targetName = safeBase.toLowerCase().endsWith('.png') ? safeBase : `${safeBase}.png`;
  fs.mkdirSync(shotsDir, { recursive: true });
  return path.join(shotsDir, targetName);
}

/** Validates a file/folder path before revealing it in the OS file manager. Returns normalized real path or null. */
export function guardRevealPath(filePath: unknown): string | null {
  if (typeof filePath !== 'string' || !filePath.trim()) return null;
  const trimmed = filePath.trim();
  if (isUncPath(trimmed) || !path.isAbsolute(trimmed)) return null;
  if (isBlockedSensitivePath(trimmed)) return null;
  try {
    if (!fs.existsSync(trimmed)) return null;
    const real = fs.realpathSync(trimmed);
    if (isBlockedSensitivePath(real)) return null;
    return path.normalize(real);
  } catch {
    return null;
  }
}

/** Validates destination directory and filename for session export (`SHARE_SAVE`). */
export function guardShareSavePath(dir: string, filename: string): string {
  if (!dir || typeof dir !== 'string' || isUncPath(dir) || !path.isAbsolute(dir.trim())) {
    throw new Error(`Invalid share export folder: ${String(dir)}`);
  }
  const safeDir = path.resolve(dir.trim());
  if (isBlockedSensitivePath(safeDir)) {
    throw new Error('Blocked sensitive folder for share export');
  }
  const safeBase = path.basename(String(filename ?? '').trim());
  if (!safeBase || safeBase === '.' || safeBase === '..' || isUncPath(safeBase)) {
    throw new Error(`Invalid export filename: ${String(filename)}`);
  }
  const ext = path.extname(safeBase).toLowerCase();
  if (!ALLOWED_SHARE_EXTS.has(ext)) {
    throw new Error(`Unsupported export extension: ${ext}`);
  }
  return path.join(safeDir, safeBase);
}

/** Validates and caps a batch of paths passed via drag/drop or `ATTACH_FROM_PATHS`. */
export function guardAttachPaths(paths: unknown, maxCount = 50): string[] {
  if (!Array.isArray(paths)) throw new Error('Expected a list of paths');
  const out: string[] = [];
  for (const raw of paths.slice(0, maxCount)) {
    const str = String(raw ?? '').trim();
    if (!str || isUncPath(str) || !path.isAbsolute(str)) {
      throw new Error(`Not a valid local absolute path: ${String(raw)}`);
    }
    const abs = path.resolve(str);
    if (isBlockedSensitivePath(abs)) {
      throw new Error(`Access to sensitive path blocked: ${abs}`);
    }
    out.push(abs);
  }
  return out;
}
