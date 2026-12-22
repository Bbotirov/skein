/**
 * S20 A/B/C. File kinds for the Preview panel, file actions and attach-by-path.
 * Pure functions: used by the main process (grants, protocol, Open confirmation) and the renderer.
 */

export type PreviewKind = 'image' | 'video' | 'audio' | 'pdf' | 'markdown' | 'code' | 'text' | 'html' | 'docx' | 'xlsx' | 'csv' | 'pptx' | 'other';

/** What the renderer gets for a file it may preview: a URL on the preview scheme, never a file:// path. */
export interface PreviewGrant {
  grantId: string;
  url: string;
  name: string;
  path: string;
  /** Path inside the task folder, when it is there. */
  relativePath: string | null;
  size: number;
  mtimeMs: number;
  kind: PreviewKind;
  mime: string;
  language?: string;
  /** False: too big for the panel, offer Open instead. */
  fitsInline: boolean;
  needsOpenConfirmation: boolean;
}

export type FileActionKind =
  | 'open'
  | 'reveal'
  | 'copyPath'
  | 'copyRelativePath'
  /** S20-J: native save dialog, then a copy of the file. */
  | 'saveAs'
  /** S20-J: the system "Open with" chooser. */
  | 'openWith'
  /** S20-J: the file itself on the clipboard, ready to paste into a chat, mail or folder. */
  | 'share'
  /** S20-J: text content of a text/code/markdown file on the clipboard. */
  | 'copyContent';

export interface FileActionResult {
  ok: boolean;
  /** open: the user declined the confirmation. */
  cancelled?: boolean;
  /** copy*: the copied text; saveAs: the saved copy's path. */
  text?: string;
  error?: string;
}

export interface SaveAnnotatedRequest {
  sessionId: string;
  sourcePath: string;
  pngBase64: string;
}

export interface SaveAnnotatedResult {
  ok: boolean;
  path?: string;
  name?: string;
  size?: number;
  grant?: PreviewGrant;
  error?: string;
}

export interface PreviewFreshnessResult {
  fresh: boolean;
  status: number;
  mtimeMs?: number;
  size?: number;
  reason?: string;
}

export interface FileClass {
  kind: PreviewKind;
  mime: string;
  /** Opening it with the system default runs code or changes the system: ask first. */
  risky: boolean;
  /** Lowercase extension with the dot, '' when none. */
  ext: string;
  /** Language id for the code highlighter. */
  language?: string;
}

/** Files bigger than this go to the agent as a path (B), not as content. */
export const ATTACH_BY_PATH_THRESHOLD_BYTES = 20 * 1024 * 1024;
/** Above this the panel offers the external app instead of rendering (C). */
export const PREVIEW_INLINE_LIMIT_BYTES = 200 * 1024 * 1024;
/** Video and audio stream with range requests, so their limit is separate. */
export const PREVIEW_STREAM_LIMIT_BYTES = 4 * 1024 * 1024 * 1024;
/** Markdown / code / text bodies rendered in the panel. */
export const PREVIEW_TEXT_LIMIT_BYTES = 2 * 1024 * 1024;
/** Office documents (DOCX / XLSX / CSV / PPTX) rendered in the panel. */
export const PREVIEW_OFFICE_LIMIT_BYTES = 25 * 1024 * 1024;
/** How long a preview grant lives without being renewed. */
export const PREVIEW_GRANT_TTL_MS = 6 * 60 * 60 * 1000;
export const PREVIEW_MAX_TABS = 5;
export const PREVIEW_SCHEME = 'skein-preview';

const IMAGE: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
};
const VIDEO: Record<string, string> = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.ogv': 'video/ogg', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska' };
const AUDIO: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.opus': 'audio/ogg',
};
const CODE: Record<string, string> = {
  '.ts': 'typescript',
  '.tsx': 'tsx',
  '.js': 'javascript',
  '.jsx': 'jsx',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.json': 'json',
  '.jsonc': 'json',
  '.py': 'python',
  '.rs': 'rust',
  '.go': 'go',
  '.java': 'java',
  '.kt': 'kotlin',
  '.cs': 'csharp',
  '.c': 'c',
  '.h': 'c',
  '.cpp': 'cpp',
  '.hpp': 'cpp',
  '.css': 'css',
  '.scss': 'scss',
  '.yml': 'yaml',
  '.yaml': 'yaml',
  '.toml': 'toml',
  '.xml': 'xml',
  '.sql': 'sql',
  '.sh': 'bash',
  '.bash': 'bash',
  '.ps1': 'powershell',
  '.psm1': 'powershell',
  '.bat': 'bat',
  '.cmd': 'bat',
  '.rb': 'ruby',
  '.php': 'php',
  '.swift': 'swift',
  '.lua': 'lua',
  '.vue': 'vue',
  '.svelte': 'svelte',
  '.dockerfile': 'docker',
  '.ini': 'ini',
};
const TEXT = new Set(['.txt', '.log', '.env.example', '.gitignore', '.editorconfig', '.cfg', '.conf']);

/** Running these (or letting Windows run them) executes code or changes the system. */
const RISKY = new Set([
  '.exe', '.bat', '.cmd', '.com', '.ps1', '.psm1', '.psd1', '.msi', '.msp', '.msix', '.appx', '.appxbundle',
  '.scr', '.pif', '.vbs', '.vbe', '.js', '.jse', '.wsf', '.wsh', '.hta', '.cpl', '.msc', '.jar', '.reg',
  '.lnk', '.url', '.inf', '.sys', '.dll', '.ocx', '.application', '.gadget', '.sh', '.py', '.pyw', '.mjs', '.cjs',
  '.iso', '.img', '.vhd', '.vhdx', '.library-ms', '.settingcontent-ms', '.diagcab', '.xll', '.xlam', '.docm', '.xlsm', '.pptm',
]);

/** Plain documents the default app only displays. */
const SAFE_DOCUMENTS = new Set(['.pdf', '.docx', '.xlsx', '.pptx', '.doc', '.xls', '.ppt', '.odt', '.ods', '.odp', '.rtf', '.epub']);

export function extOf(name: string): string {
  const base = name.replace(/\\/g, '/').split('/').pop() ?? name;
  const idx = base.lastIndexOf('.');
  return idx > 0 ? base.slice(idx).toLowerCase() : '';
}

export function classifyFile(name: string): FileClass {
  const ext = extOf(name);
  const risky = RISKY.has(ext);
  if (IMAGE[ext]) return { kind: 'image', mime: IMAGE[ext], risky, ext };
  if (VIDEO[ext]) return { kind: 'video', mime: VIDEO[ext], risky, ext };
  if (AUDIO[ext]) return { kind: 'audio', mime: AUDIO[ext], risky, ext };
  if (ext === '.pdf') return { kind: 'pdf', mime: 'application/pdf', risky, ext };
  if (ext === '.md' || ext === '.markdown' || ext === '.mdx') return { kind: 'markdown', mime: 'text/markdown; charset=utf-8', risky, ext };
  if (ext === '.html' || ext === '.htm') return { kind: 'html', mime: 'text/html; charset=utf-8', risky, ext };
  if (ext === '.docx') return { kind: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', risky, ext };
  if (ext === '.xlsx' || ext === '.xls') return { kind: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', risky, ext };
  if (ext === '.pptx') return { kind: 'pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', risky, ext };
  if (ext === '.csv' || ext === '.tsv') return { kind: 'csv', mime: ext === '.tsv' ? 'text/tab-separated-values; charset=utf-8' : 'text/csv; charset=utf-8', risky, ext };
  if (CODE[ext]) return { kind: 'code', mime: 'text/plain; charset=utf-8', risky, ext, language: CODE[ext] };
  if (TEXT.has(ext)) return { kind: 'text', mime: 'text/plain; charset=utf-8', risky, ext };
  return { kind: 'other', mime: 'application/octet-stream', risky, ext };
}

/** Open with the system app needs a confirmation: executables, scripts and every type we do not know. */
export function needsOpenConfirmation(name: string): boolean {
  const c = classifyFile(name);
  if (c.risky) return true;
  if (c.kind === 'other') return !SAFE_DOCUMENTS.has(c.ext);
  return false;
}

export function isPreviewable(name: string): boolean {
  return classifyFile(name).kind !== 'other';
}

export function isVideoFile(name: string, mimeType?: string): boolean {
  if (mimeType && mimeType.toLowerCase().startsWith('video/')) {
    return true;
  }
  return classifyFile(name).kind === 'video';
}

/** Whether the panel renders the file itself or offers the external app (by size). */
export function previewFitsInline(kind: PreviewKind, size: number): boolean {
  if (kind === 'video' || kind === 'audio') return size <= PREVIEW_STREAM_LIMIT_BYTES;
  if (kind === 'docx' || kind === 'xlsx' || kind === 'pptx' || kind === 'csv') {
    return size <= PREVIEW_OFFICE_LIMIT_BYTES;
  }
  return size <= PREVIEW_INLINE_LIMIT_BYTES;
}

/** Types the agent gets as content: images (inline), PDF/DOCX (docs-reader), text and code. */
const CONTENT_TYPES = new Set(['.pdf', '.docx']);

/**
 * B. A file goes to the agent as a local path (manifest), not as content, when it is bigger than
 * 20 MiB, when the agent cannot take its content (binary, unknown type), or when Alt was held.
 * Path-less files (pasted data) can only go as content.
 */
export function shouldAttachByPath(file: { name: string; size?: number; path?: string; mimeType?: string }, forceByPath = false): boolean {
  if (!file.path?.trim()) return false;
  if (forceByPath) return true;
  if ((file.size ?? 0) > ATTACH_BY_PATH_THRESHOLD_BYTES) return true;
  const c = classifyFile(file.name);
  if (c.kind === 'image' && c.ext !== '.svg' && c.ext !== '.ico') return false;
  if (CONTENT_TYPES.has(c.ext)) return false;
  if (c.kind === 'markdown' || c.kind === 'code' || c.kind === 'text' || c.kind === 'html' || c.kind === 'csv' || c.ext === '.svg') return false;
  if (file.mimeType?.startsWith('text/')) return false;
  return true;
}

/** One line of the by-path manifest the agent reads. */
export function byPathManifestLine(att: { path: string; size?: number; mtimeMs?: number; name: string }): string {
  const c = classifyFile(att.name);
  const parts = [att.path];
  if (typeof att.size === 'number') parts.push(`${att.size} bytes`);
  if (typeof att.mtimeMs === 'number') parts.push(`modified ${new Date(att.mtimeMs).toISOString()}`);
  parts.push(`type ${c.mime.split(';')[0]}`);
  return `- ${parts.join(' · ')}`;
}

export const BY_PATH_MANIFEST_HEADER = 'Local files by path (read-only, not inlined: read what you need with your tools; never write, move or delete them):';

export const BY_PATH_READER_HINT =
  '(documents, spreadsheets, presentations, archives, databases and scans: docs-reader__read_document)';

export interface ManifestFile {
  path: string;
  name: string;
  size?: number;
  mtimeMs?: number;
  mimeType?: string;
}

/**
 * Splits the by-path manifest out of a sent user prompt (as the agent history replays it),
 * so a restored message shows its "by path" chips instead of the raw manifest text.
 */
export function splitByPathManifest(text: string): { text: string; files: ManifestFile[] } {
  const at = text.indexOf(BY_PATH_MANIFEST_HEADER);
  if (at < 0) return { text, files: [] };
  const rest = text.slice(at + BY_PATH_MANIFEST_HEADER.length).replace(/^\r?\n/, '');
  const lines = rest.split(/\r?\n/);
  const files: ManifestFile[] = [];
  let used = 0;
  for (const line of lines) {
    if (!line.startsWith('- ')) break;
    used += 1;
    const [filePath, ...meta] = line.slice(2).split(' · ');
    if (!filePath) continue;
    const file: ManifestFile = { path: filePath, name: filePath.replace(/\\/g, '/').split('/').pop() || filePath };
    for (const m of meta) {
      const size = /^(\d+) bytes$/.exec(m);
      if (size) file.size = Number(size[1]);
      const mod = /^modified (.+)$/.exec(m);
      if (mod && !Number.isNaN(Date.parse(mod[1]))) file.mtimeMs = Date.parse(mod[1]);
      const type = /^type (.+)$/.exec(m);
      if (type) file.mimeType = type[1];
    }
    files.push(file);
  }
  if (lines[used] === BY_PATH_READER_HINT) used += 1;
  const after = lines.slice(used).join('\n');
  return { text: `${text.slice(0, at)}${after}`.trim(), files };
}

/** Path relative to the task folder, or null when the file is outside it. */
export function relativeInside(root: string | undefined | null, file: string): string | null {
  if (!root) return null;
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');
  const r = norm(root);
  const f = norm(file);
  const caseless = /^[A-Za-z]:/.test(r);
  const rc = caseless ? r.toLowerCase() : r;
  const fc = caseless ? f.toLowerCase() : f;
  if (fc === rc || !fc.startsWith(`${rc}/`)) return null;
  return f.slice(r.length + 1);
}

const ABS_WIN_PATH = /[A-Za-z]:[\\/][^\s"'`<>|*?\r\n]*[^\s"'`<>|*?\r\n.,;:)\]}]/g;
const ABS_POSIX_PATH = /(?<![\w/])\/(?:[\w.@-]+\/)*[\w.@-]+\.[A-Za-z0-9]{1,8}\b/g;

/** Absolute file paths written in a text (tool output, a message): the files the user sees in the task. */
export function extractAbsolutePaths(text: string, posix = false): string[] {
  if (!text) return [];
  const found = new Set<string>();
  for (const m of text.matchAll(ABS_WIN_PATH)) found.add(m[0].replace(/\\\\/g, '\\'));
  if (posix) for (const m of text.matchAll(ABS_POSIX_PATH)) found.add(m[0]);
  return [...found];
}

function isAbsoluteFilePath(value: string): boolean {
  if (value.length > 1024 || /[\r\n]/.test(value)) return false;
  return /^[A-Za-z]:[\\/]./.test(value) || /^\/[^/\s].*\.[A-Za-z0-9]{1,8}$/.test(value);
}

/** Absolute paths given as whole string values of a tool call's arguments (spaces allowed). */
export function filePathsOfToolInput(input: unknown, limit = 8): string[] {
  const found = new Set<string>();
  const walk = (v: unknown, depth: number) => {
    if (found.size >= limit || depth > 10) return;
    if (typeof v === 'string') {
      if (isAbsoluteFilePath(v.trim())) found.add(v.trim());
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, depth + 1));
    else if (v && typeof v === 'object') Object.values(v).forEach((x) => walk(x, depth + 1));
  };
  walk(input, 0);
  return [...found];
}
