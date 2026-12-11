import fs from 'node:fs';
import path from 'node:path';
import type {
  WorkspaceFileEntry,
  WorkspaceListResult,
  WorkspacePreview,
  WorkspaceSearchResult,
} from '../shared/workspaceTools';

export const IGNORED_DIR_NAMES = new Set([
  '.git',
  'node_modules',
  'out',
  'dist',
  '.vite',
  '.next',
  '.turbo',
  '.cache',
  '__pycache__',
  '.venv',
  'target',
]);

export const BINARY_EXTENSIONS = new Set([
  '.exe', '.dll', '.so', '.dylib', '.bin', '.obj', '.o', '.a', '.lib', '.pdb', '.node', '.class', '.jar',
  '.zip', '.7z', '.rar', '.gz', '.tgz', '.bz2', '.xz', '.tar', '.iso', '.dmg', '.msi',
  '.mp3', '.wav', '.ogg', '.flac', '.m4a', '.mp4', '.mkv', '.mov', '.avi', '.webm',
  '.pdf', '.docx', '.xlsx', '.pptx', '.doc', '.xls', '.ppt',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.db', '.sqlite', '.sqlite3', '.db3', '.wasm', '.pyc',
]);

export const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
};

const LANGUAGE_BY_EXT: Record<string, string> = {
  '.ts': 'typescript', '.tsx': 'tsx', '.js': 'javascript', '.jsx': 'jsx', '.mjs': 'javascript', '.cjs': 'javascript',
  '.json': 'json', '.md': 'markdown', '.css': 'css', '.scss': 'scss', '.html': 'html', '.htm': 'html',
  '.py': 'python', '.rs': 'rust', '.go': 'go', '.java': 'java', '.kt': 'kotlin', '.cs': 'csharp',
  '.c': 'c', '.h': 'c', '.cpp': 'cpp', '.hpp': 'cpp', '.rb': 'ruby', '.php': 'php', '.sh': 'bash',
  '.ps1': 'powershell', '.bat': 'bat', '.cmd': 'bat', '.yml': 'yaml', '.yaml': 'yaml', '.toml': 'toml',
  '.xml': 'xml', '.sql': 'sql', '.prisma': 'prisma', '.vue': 'vue', '.svelte': 'svelte', '.txt': 'text',
};

export const MAX_TEXT_PREVIEW_BYTES = 512 * 1024;
export const MAX_IMAGE_PREVIEW_BYTES = 8 * 1024 * 1024;
const SEARCH_LIMIT = 200;
const SEARCH_VISIT_LIMIT = 20000;

export function isIgnoredName(name: string, isDir: boolean): boolean {
  if (isDir) return IGNORED_DIR_NAMES.has(name);
  return BINARY_EXTENSIONS.has(path.extname(name).toLowerCase());
}

export function languageForFile(name: string): string {
  const base = name.toLowerCase();
  if (base === 'dockerfile') return 'dockerfile';
  if (base === 'makefile' || base === 'justfile') return 'makefile';
  return LANGUAGE_BY_EXT[path.extname(base)] ?? 'text';
}

/** Resolves `rel` inside `root`; throws when the result escapes the root (`..`, absolute paths, drive letters). */
export function resolveInside(root: string, rel: string): string {
  const normRoot = path.resolve(root);
  const target = path.resolve(normRoot, rel || '.');
  const relBack = path.relative(normRoot, target);
  if (relBack.startsWith('..') || path.isAbsolute(relBack)) {
    throw new Error(`Path escapes the workspace: ${rel}`);
  }
  return target;
}

function toRel(root: string, abs: string): string {
  return path.relative(path.resolve(root), abs).split(path.sep).join('/');
}

export function sortEntries(entries: WorkspaceFileEntry[]): WorkspaceFileEntry[] {
  return [...entries].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
  });
}

export function listWorkspaceDir(root: string, rel = ''): WorkspaceListResult {
  const dir = resolveInside(root, rel);
  const entries: WorkspaceFileEntry[] = [];
  let ignored = 0;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const isDir = ent.isDirectory();
    if (!isDir && !ent.isFile()) continue;
    if (isIgnoredName(ent.name, isDir)) {
      ignored += 1;
      continue;
    }
    const abs = path.join(dir, ent.name);
    let size = 0;
    if (!isDir) {
      try {
        size = fs.statSync(abs).size;
      } catch {
        continue;
      }
    }
    entries.push({ name: ent.name, rel: toRel(root, abs), kind: isDir ? 'dir' : 'file', size });
  }
  return { root: path.resolve(root), rel: toRel(root, dir), entries: sortEntries(entries), ignored };
}

export function searchWorkspaceFiles(root: string, query: string): WorkspaceSearchResult {
  const q = query.trim().toLowerCase();
  const hits: WorkspaceFileEntry[] = [];
  let truncated = false;
  if (!q) return { root: path.resolve(root), query, hits, truncated };
  const stack = [path.resolve(root)];
  let visited = 0;
  while (stack.length > 0) {
    const dir = stack.pop()!;
    let ents: fs.Dirent[];
    try {
      ents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of ents) {
      visited += 1;
      if (visited > SEARCH_VISIT_LIMIT) {
        truncated = true;
        break;
      }
      const isDir = ent.isDirectory();
      if (!isDir && !ent.isFile()) continue;
      if (isIgnoredName(ent.name, isDir)) continue;
      const abs = path.join(dir, ent.name);
      if (ent.name.toLowerCase().includes(q)) {
        let size = 0;
        if (!isDir) {
          try {
            size = fs.statSync(abs).size;
          } catch {
            // listed but unreadable: keep size 0
          }
        }
        hits.push({ name: ent.name, rel: toRel(root, abs), kind: isDir ? 'dir' : 'file', size });
        if (hits.length >= SEARCH_LIMIT) {
          truncated = true;
          break;
        }
      }
      if (isDir) stack.push(abs);
    }
    if (truncated) break;
  }
  return { root: path.resolve(root), query, hits: sortEntries(hits), truncated };
}

function looksBinary(buf: Buffer): boolean {
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i += 1) {
    if (buf[i] === 0) return true;
  }
  return false;
}

export function previewWorkspaceFile(root: string, rel: string): WorkspacePreview {
  let abs: string;
  try {
    abs = resolveInside(root, rel);
  } catch (err) {
    return { kind: 'error', rel, message: err instanceof Error ? err.message : String(err) };
  }
  let size: number;
  try {
    const st = fs.statSync(abs);
    if (!st.isFile()) return { kind: 'error', rel, message: 'Not a file' };
    size = st.size;
  } catch (err) {
    return { kind: 'error', rel, message: err instanceof Error ? err.message : String(err) };
  }
  const ext = path.extname(abs).toLowerCase();
  const mime = IMAGE_MIME[ext];
  if (mime) {
    if (size > MAX_IMAGE_PREVIEW_BYTES) return { kind: 'binary', rel, absPath: abs, size };
    const data = fs.readFileSync(abs);
    return { kind: 'image', rel, absPath: abs, size, dataUrl: `data:${mime};base64,${data.toString('base64')}` };
  }
  if (BINARY_EXTENSIONS.has(ext)) return { kind: 'binary', rel, absPath: abs, size };
  const fd = fs.openSync(abs, 'r');
  try {
    const len = Math.min(size, MAX_TEXT_PREVIEW_BYTES);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, 0);
    if (looksBinary(buf)) return { kind: 'binary', rel, absPath: abs, size };
    let content = buf.toString('utf8');
    if (content.charCodeAt(0) === 0xfeff) content = content.slice(1);
    return {
      kind: 'text',
      rel,
      absPath: abs,
      size,
      language: languageForFile(path.basename(abs)),
      content,
      truncated: size > MAX_TEXT_PREVIEW_BYTES,
    };
  } finally {
    fs.closeSync(fd);
  }
}
