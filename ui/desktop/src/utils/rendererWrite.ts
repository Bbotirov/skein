// S25 L-P1: the legacy preload `writeFile` / `ensureDirectory` channels write only small text files under the
// user's home folder. Anything else (device or network paths, executables, links that lead elsewhere, big blobs)
// is refused before it touches the disk.
import fs from 'node:fs';
import path from 'node:path';

export const RENDERER_WRITE_MAX_BYTES = 1024 * 1024;
const TEXT_EXTENSIONS = new Set(['.md', '.txt', '.json', '.jsonl', '.yaml', '.yml', '.toml', '.csv', '.log', '.goosehints', '']);

function isInside(root: string, target: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function realOrSelf(p: string): string {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return p;
  }
}

/** Nearest existing ancestor, resolved through links, plus the part that does not exist yet. */
function realDestination(p: string): string {
  let existing = p;
  const rest: string[] = [];
  while (!fs.existsSync(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) break;
    rest.unshift(path.basename(existing));
    existing = parent;
  }
  return path.join(realOrSelf(existing), ...rest);
}

export function checkRendererPath(rawPath: unknown, home: string, kind: 'file' | 'dir'): string {
  if (typeof rawPath !== 'string' || !rawPath.trim()) throw new Error('path must be a non-empty string');
  const p = rawPath.trim();
  if (p.includes('\0')) throw new Error('path contains a NUL byte');
  if (/^\\\\/.test(p) || /^\/\//.test(p)) throw new Error('network and device paths are not written');
  if (!path.isAbsolute(p)) throw new Error('path must be absolute');
  const abs = path.resolve(p);
  const real = realDestination(abs);
  const homeReal = realOrSelf(home);
  if (!(isInside(homeReal, real) && isInside(home, abs))) throw new Error('only files under the home folder are written');
  if (kind === 'file') {
    const ext = path.extname(abs).toLowerCase();
    if (!TEXT_EXTENSIONS.has(ext)) throw new Error(`file type ${ext} is not written from the window`);
    try {
      if (fs.lstatSync(abs).isSymbolicLink()) throw new Error('links are not overwritten');
    } catch (err) {
      if (err instanceof Error && err.message === 'links are not overwritten') throw err;
    }
  }
  return abs;
}

export function checkRendererWrite(rawPath: unknown, content: unknown, home: string): { file: string; content: string } {
  if (typeof content !== 'string') throw new Error('content must be text');
  if (Buffer.byteLength(content, 'utf8') > RENDERER_WRITE_MAX_BYTES) throw new Error(`content is larger than ${RENDERER_WRITE_MAX_BYTES} bytes`);
  return { file: checkRendererPath(rawPath, home, 'file'), content };
}
