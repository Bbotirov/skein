import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { hasTextContent } from '../shared/fileMenu';
import { buildAnnotatedFileName } from '../shared/canvasAnnotations';
import {
  PREVIEW_GRANT_TTL_MS,
  PREVIEW_SCHEME,
  PREVIEW_TEXT_LIMIT_BYTES,
  classifyFile,
  needsOpenConfirmation,
  extractAbsolutePaths,
  filePathsOfToolInput,
  previewFitsInline,
  relativeInside,
  type FileActionKind,
  type FileActionResult,
  type PreviewFreshnessResult,
  type PreviewGrant,
  type PreviewKind,
  type SaveAnnotatedResult,
} from '../shared/filePreview';

export type { FileActionKind, FileActionResult, PreviewGrant };

interface GrantRecord {
  sessionId: string;
  path: string;
  dev: number;
  ino: number;
  size: number;
  mtimeMs: number;
  expiresAt: number;
  mime: string;
  kind: PreviewKind;
}

export interface PreviewHostDeps {
  /** Task folder and attached read-only roots of a session (S18 file access). */
  sessionRoots: (sessionId: string) => { cwd?: string; readOnlyRoots: string[]; mode?: 'workspace' | 'all' };
  confirmOpen: (file: string) => Promise<boolean>;
  openPath: (file: string) => Promise<string>;
  showItemInFolder: (file: string) => void;
  writeClipboard: (text: string) => void;
  /** S20-J: native save dialog; null when cancelled. */
  saveDialog: (defaultName: string) => Promise<string | null>;
  /** S20-J: the system "Open with" chooser; '' or an error. */
  openWith: (file: string) => Promise<string>;
  /** S20-J: the file on the clipboard as a file; '' or an error. */
  shareFile: (file: string) => Promise<string>;
  now?: () => number;
}

/** Files the user picked or dropped into the composer, before a task exists. */
export const COMPOSER_SCOPE = '__composer__';

function normKey(p: string): string {
  const r = path.resolve(p);
  return process.platform === 'win32' ? r.toLowerCase() : r;
}

function isInsideDir(root: string, target: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function contentSecurityPolicy(kind: PreviewKind): string | null {
  // The PDF viewer is a plugin, which a `sandbox` policy would block; everything else is inert.
  if (kind === 'pdf') return null;
  if (kind === 'html') return "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; sandbox";
  return "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox";
}

/**
 * S20-C/A. Local files for the Preview panel and the file actions. A file is reachable only when the
 * task shows it (attachment, tool call, artifact, message text) or it lies in the task folder or an
 * attached folder. A grant is bound to the file's identity (dev/ino/size/mtime), checked on every read.
 */
export class PreviewHost {
  private readonly grants = new Map<string, GrantRecord>();
  private readonly visible = new Map<string, Set<string>>();
  /** S25 L-P1: files the user put into the task (attachments, prompt, picker); they open in any file-access mode. */
  private readonly userVisible = new Map<string, Set<string>>();

  constructor(private readonly deps: PreviewHostDeps) {}

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  /** Files the task shows: attachments, tool inputs/outputs, artifacts. */
  registerVisible(sessionId: string, paths: Iterable<string>, origin: 'agent' | 'user' = 'agent'): void {
    if (!sessionId) return;
    const map = origin === 'user' ? this.userVisible : this.visible;
    let set = map.get(sessionId);
    for (const p of paths) {
      if (!p || !path.isAbsolute(p)) continue;
      if (!set) {
        set = new Set();
        map.set(sessionId, set);
      }
      set.add(normKey(p));
    }
  }

  registerVisibleText(sessionId: string, text: string, origin: 'agent' | 'user' = 'agent'): void {
    this.registerVisible(sessionId, extractAbsolutePaths(text, process.platform !== 'win32'), origin);
  }

  /** Paths in structured data (tool arguments, stored messages): whole string values, spaces included, and paths inside text. */
  registerVisibleValue(sessionId: string, value: unknown): void {
    this.registerVisible(sessionId, filePathsOfToolInput(value, 2000));
    this.registerVisibleText(sessionId, JSON.stringify(value ?? null));
  }

  forgetSession(sessionId: string): void {
    this.visible.delete(sessionId);
    this.userVisible.delete(sessionId);
    for (const [id, g] of this.grants) if (g.sessionId === sessionId) this.grants.delete(id);
  }

  /** Resolves a path the renderer asked for, or throws when the task does not show it. */
  resolveAllowed(sessionId: string, rawPath: string): string {
    const raw = String(rawPath ?? '').trim();
    if (!raw || !path.isAbsolute(raw)) throw new Error('Only absolute file paths can be opened');
    if (/^\\\\[?.]\\/.test(raw) || raw.startsWith('\\\\')) throw new Error('Network and device paths are not opened from the chat');
    const abs = path.resolve(raw);
    let real = abs;
    try {
      real = fs.realpathSync.native(abs);
    } catch {
      throw new Error(`File not found: ${abs}`);
    }
    const { cwd, readOnlyRoots, mode } = this.deps.sessionRoots(sessionId);
    // S25 L-P1: a folder root admits a file only when both the asked path and its real path lie inside it,
    // so a link inside the task folder cannot reach outside. A listed file must be listed by either name.
    const inRoot = (root: string): boolean => isInsideDir(root, abs) && isInsideDir(root, real);
    const listed = (set: Set<string> | undefined): boolean => Boolean(set && (set.has(normKey(abs)) || set.has(normKey(real))));
    const inRoots = Boolean(cwd && inRoot(cwd)) || readOnlyRoots.some(inRoot);
    const allowed =
      inRoots ||
      listed(this.visible.get(COMPOSER_SCOPE)) ||
      listed(this.userVisible.get(COMPOSER_SCOPE)) ||
      listed(this.userVisible.get(sessionId)) ||
      // In "workspace" file access the agent cannot read outside the task folder, so paths it merely mentions
      // outside it are not opened either; with "all" they are.
      (mode !== 'workspace' && listed(this.visible.get(sessionId)));
    if (!allowed) throw new Error('This file is not part of the task, so it is not opened from here');
    return real;
  }

  grant(sessionId: string, rawPath: string): PreviewGrant {
    const file = this.resolveAllowed(sessionId, rawPath);
    const st = fs.statSync(file);
    if (!st.isFile()) throw new Error(`${file} is not a file`);
    const name = path.basename(file);
    const cls = classifyFile(name);
    const grantId = crypto.randomUUID();
    this.pruneExpired();
    this.grants.set(grantId, {
      sessionId,
      path: file,
      dev: st.dev,
      ino: st.ino,
      size: st.size,
      mtimeMs: st.mtimeMs,
      expiresAt: this.now() + PREVIEW_GRANT_TTL_MS,
      mime: cls.mime,
      kind: cls.kind,
    });
    const cwd = this.deps.sessionRoots(sessionId).cwd;
    return {
      grantId,
      url: `${PREVIEW_SCHEME}://file/${grantId}/${encodeURIComponent(name)}`,
      name,
      path: file,
      relativePath: relativeInside(cwd, file),
      size: st.size,
      mtimeMs: st.mtimeMs,
      kind: cls.kind,
      mime: cls.mime,
      ...(cls.language ? { language: cls.language } : {}),
      fitsInline: previewFitsInline(cls.kind, st.size),
      needsOpenConfirmation: needsOpenConfirmation(name),
    };
  }

  revoke(grantId: string): void {
    this.grants.delete(grantId);
  }

  private pruneExpired(): void {
    const now = this.now();
    for (const [id, g] of this.grants) if (g.expiresAt <= now) this.grants.delete(id);
  }

  /** Grant check for one read: unknown, expired or a file that changed since the grant → refused. */
  checkGrant(grantId: string): { ok: true; record: GrantRecord } | { ok: false; status: number; reason: string } {
    const record = this.grants.get(grantId);
    if (!record) return { ok: false, status: 404, reason: 'Unknown preview' };
    if (record.expiresAt <= this.now()) {
      this.grants.delete(grantId);
      return { ok: false, status: 410, reason: 'Preview expired' };
    }
    let st: fs.Stats;
    try {
      st = fs.statSync(record.path);
    } catch {
      return { ok: false, status: 404, reason: 'File is gone' };
    }
    if (st.dev !== record.dev || st.ino !== record.ino || st.size !== record.size || st.mtimeMs !== record.mtimeMs) {
      return { ok: false, status: 409, reason: 'File changed since it was opened' };
    }
    return { ok: true, record };
  }

  /** S22b-D: check whether the underlying file still matches the opened grant. */
  checkFresh(grantId: string): PreviewFreshnessResult {
    const check = this.checkGrant(grantId);
    if (check.ok) {
      return {
        fresh: true,
        status: 200,
        mtimeMs: check.record.mtimeMs,
        size: check.record.size,
      };
    }
    const record = this.grants.get(grantId);
    if (record && check.status === 409) {
      try {
        const st = fs.statSync(record.path);
        return { fresh: false, status: 409, mtimeMs: st.mtimeMs, size: st.size, reason: check.reason };
      } catch {
        // fall through
      }
    }
    return { fresh: false, status: check.status, reason: check.reason };
  }

  /** S22b-D: save an annotated PNG copy in the task folder without modifying the original. */
  async saveAnnotatedImage(sessionId: string, sourcePath: string, pngBase64: string): Promise<SaveAnnotatedResult> {
    let sourceReal: string;
    try {
      sourceReal = this.resolveAllowed(sessionId, sourcePath);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    const raw = String(pngBase64 ?? '').trim().replace(/^data:image\/png;base64,/i, '');
    if (!raw) return { ok: false, error: 'Empty image payload' };
    const buf = Buffer.from(raw, 'base64');
    const maxBytes = 30 * 1024 * 1024;
    if (buf.length < 8 || buf.length > maxBytes) {
      return { ok: false, error: `Invalid PNG size (${buf.length} bytes)` };
    }
    const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (!buf.subarray(0, 8).equals(pngMagic)) {
      return { ok: false, error: 'Image data must be a valid PNG' };
    }

    const { cwd } = this.deps.sessionRoots(sessionId);
    const targetDir = cwd && fs.existsSync(cwd) ? path.resolve(cwd) : path.dirname(sourceReal);
    await fs.promises.mkdir(targetDir, { recursive: true });

    const baseName = path.basename(sourceReal);
    let outPath = '';
    for (let idx = 1; idx <= 9999; idx++) {
      const candidate = path.join(targetDir, buildAnnotatedFileName(baseName, idx === 1 ? undefined : idx));
      if (normKey(candidate) === normKey(sourceReal)) continue;
      if (!fs.existsSync(candidate)) {
        outPath = candidate;
        break;
      }
    }
    if (!outPath) {
      return { ok: false, error: 'Could not allocate an annotated filename' };
    }

    const tmpPath = `${outPath}.${crypto.randomUUID().slice(0, 8)}.tmp`;
    try {
      await fs.promises.writeFile(tmpPath, buf);
      await fs.promises.rename(tmpPath, outPath);
    } catch (err) {
      await fs.promises.unlink(tmpPath).catch(() => undefined);
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }

    this.registerVisible(sessionId, [outPath], 'user');
    const grant = this.grant(sessionId, outPath);
    return {
      ok: true,
      path: grant.path,
      name: grant.name,
      size: grant.size,
      grant,
    };
  }

  /** `skein-preview://file/<grant>/<name>` with Range support (video/audio seek). */
  async handleRequest(request: Request): Promise<Response> {
    let url: URL;
    try {
      url = new URL(request.url);
    } catch {
      return new Response('Bad request', { status: 400 });
    }
    // The panel reads text files with fetch(); the grant id in the URL is the credential.
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Range', 'Access-Control-Expose-Headers': 'Content-Range, Content-Length' };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET, HEAD' } });
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
    const [, grantId] = url.pathname.split('/');
    if (url.hostname !== 'file' || !grantId) return new Response('Not found', { status: 404 });
    const check = this.checkGrant(grantId);
    if (!check.ok) return new Response(check.reason, { status: check.status, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...cors } });
    const { record } = check;
    const headers: Record<string, string> = {
      ...cors,
      'Content-Type': record.mime,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    };
    const csp = contentSecurityPolicy(record.kind);
    if (csp) headers['Content-Security-Policy'] = csp;

    const size = record.size;
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '');
    let start = 0;
    let end = size - 1;
    let status = 200;
    if (range && size > 0) {
      if (range[1] === '' && range[2] !== '') {
        start = Math.max(0, size - Number(range[2]));
      } else {
        start = Number(range[1] || 0);
        if (range[2] !== '') end = Math.min(size - 1, Number(range[2]));
      }
      if (start > end || start >= size) {
        return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
      }
      status = 206;
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    }
    headers['Content-Length'] = String(size === 0 ? 0 : end - start + 1);
    if (request.method === 'HEAD' || size === 0) return new Response(null, { status, headers });
    const stream = fs.createReadStream(record.path, { start, end });
    return new Response(Readable.toWeb(stream) as unknown as ReadableStream, { status, headers });
  }

  async fileAction(sessionId: string, rawPath: string, action: FileActionKind): Promise<FileActionResult> {
    let file: string;
    try {
      file = this.resolveAllowed(sessionId, rawPath);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    switch (action) {
      case 'open': {
        if (needsOpenConfirmation(path.basename(file)) && !(await this.deps.confirmOpen(file))) {
          return { ok: false, cancelled: true };
        }
        const error = await this.deps.openPath(file);
        return error ? { ok: false, error } : { ok: true };
      }
      case 'reveal':
        this.deps.showItemInFolder(file);
        return { ok: true };
      case 'copyPath':
        this.deps.writeClipboard(file);
        return { ok: true, text: file };
      case 'copyRelativePath': {
        const rel = relativeInside(this.deps.sessionRoots(sessionId).cwd, file);
        if (!rel) return { ok: false, error: 'The file is outside the task folder' };
        this.deps.writeClipboard(rel);
        return { ok: true, text: rel };
      }
      case 'saveAs': {
        const dest = await this.deps.saveDialog(path.basename(file));
        if (!dest) return { ok: false, cancelled: true };
        if (normKey(dest) === normKey(file)) return { ok: true, text: file };
        await fs.promises.copyFile(file, dest);
        return { ok: true, text: dest };
      }
      case 'openWith': {
        const error = await this.deps.openWith(file);
        return error ? { ok: false, error } : { ok: true };
      }
      case 'share': {
        const error = await this.deps.shareFile(file);
        return error ? { ok: false, error } : { ok: true, text: file };
      }
      case 'copyContent': {
        if (!hasTextContent(path.basename(file))) return { ok: false, error: 'Only text files can be copied as text' };
        const st = await fs.promises.stat(file);
        if (st.size > PREVIEW_TEXT_LIMIT_BYTES) return { ok: false, error: 'The file is too large to copy as text' };
        const text = await fs.promises.readFile(file, 'utf8');
        this.deps.writeClipboard(text);
        return { ok: true, text: `${text.length} chars` };
      }
      default:
        return { ok: false, error: `Unknown file action ${String(action)}` };
    }
  }
}
