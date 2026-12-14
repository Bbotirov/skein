import { isVideoFile, shouldAttachByPath } from './filePreview';
import type { MessageAttachment } from './chat';

export { isVideoFile };

export const MAX_ATTACHMENTS = 10;
export const MAX_ATTACHMENT_SIZE_BYTES = 20 * 1024 * 1024;
export const MAX_TOTAL_ATTACHMENTS_BYTES = 50 * 1024 * 1024;
export const MAX_INLINE_IMAGE_DATA_URL_BYTES = 5 * 1024 * 1024;
export const MAX_INLINE_TEXT_CONTEXT_BYTES = 32 * 1024;

export const DND_MIME_ATTACHMENT_ID = 'application/x-qoder-attachment-id';
export const DND_MIME_WORKSPACE_PATH = 'application/x-qoder-workspace-path';
export const DND_MIME_ARTIFACT_PATH = 'application/x-qoder-artifact-path';

export interface PathInspectionResult {
  path: string;
  resolvedPath: string;
  name: string;
  exists: boolean;
  isFile: boolean;
  isDirectory: boolean;
  size: number;
  mtimeMs?: number;
}

export interface WorkspacePathValidationResult {
  ok: boolean;
  resolvedPath?: string;
  name?: string;
  reason?: 'empty' | 'not_found' | 'not_directory' | 'not_readable';
  message?: string;
}

export interface IncomingAttachmentCandidate {
  id?: string;
  name: string;
  kind?: 'file' | 'image' | 'video' | 'folder';
  path?: string;
  size?: number;
  mimeType?: string;
  isDirectory?: boolean;
  previewUrl?: string;
  contextText?: string;
  fileCount?: number;
  truncated?: boolean;
  /** S20-B: the agent gets the local path (manifest), not the content. */
  byPath?: boolean;
  mtimeMs?: number;
}

export interface MergeAttachmentLimits {
  maxCount?: number;
  maxFileSizeBytes?: number;
  maxTotalBytes?: number;
}

export interface MergeAttachmentsResult {
  next: MessageAttachment[];
  added: MessageAttachment[];
  skippedDuplicates: string[];
  skippedOversize: string[];
  skippedCountLimit: string[];
  skippedTotalSize: string[];
  skippedFolders: string[];
}

const IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.bmp',
  '.svg',
  '.avif',
]);

const TEXT_CONTEXT_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.yml',
  '.yaml',
  '.csv',
  '.py',
  '.css',
  '.html',
  '.xml',
  '.log',
  '.sh',
  '.ps1',
]);

function getLowerExt(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

export function isImageFile(name: string, mimeType?: string): boolean {
  if (mimeType && mimeType.toLowerCase().startsWith('image/')) {
    return true;
  }
  return IMAGE_EXTENSIONS.has(getLowerExt(name));
}

export function isTextContextFile(name: string, mimeType?: string): boolean {
  const mime = mimeType?.toLowerCase() ?? '';
  if (mime.startsWith('text/') || mime === 'application/json') {
    return true;
  }
  return TEXT_CONTEXT_EXTENSIONS.has(getLowerExt(name));
}

export function normalizePathForCompare(p: string): string {
  const trimmed = p.trim().replace(/\\/g, '/');
  if (!trimmed) return '';
  if (trimmed === '/' || /^[A-Za-z]:\/$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  return trimmed.replace(/\/+$/, '').toLowerCase();
}

export function getAttachmentDedupKey(item: { name: string; path?: string; size?: number }): string {
  const sizePart = typeof item.size === 'number' && Number.isFinite(item.size) ? item.size : -1;
  if (item.path?.trim()) {
    return `path:${normalizePathForCompare(item.path)}::${sizePart}`;
  }
  return `name:${item.name.trim().toLowerCase()}::${sizePart}`;
}

export function mergeAttachmentsWithLimits(
  existing: MessageAttachment[],
  incoming: IncomingAttachmentCandidate[],
  limits: MergeAttachmentLimits = {},
): MergeAttachmentsResult {
  const maxCount = limits.maxCount ?? MAX_ATTACHMENTS;
  const maxFileSizeBytes = limits.maxFileSizeBytes ?? MAX_ATTACHMENT_SIZE_BYTES;
  const maxTotalBytes = limits.maxTotalBytes ?? MAX_TOTAL_ATTACHMENTS_BYTES;

  const next: MessageAttachment[] = [...existing];
  const added: MessageAttachment[] = [];
  const skippedDuplicates: string[] = [];
  const skippedOversize: string[] = [];
  const skippedCountLimit: string[] = [];
  const skippedTotalSize: string[] = [];
  const skippedFolders: string[] = [];

  const seen = new Set<string>(existing.map((item) => getAttachmentDedupKey(item)));
  let totalBytes = existing.reduce((sum, item) => sum + (item.byPath ? 0 : (item.size ?? 0)), 0);

  for (let idx = 0; idx < incoming.length; idx++) {
    const cand = incoming[idx];
    const cleanName = cand.name?.trim() || 'file';

    if (cand.isDirectory) {
      skippedFolders.push(cleanName);
      continue;
    }

    const dedupKey = getAttachmentDedupKey({ name: cleanName, path: cand.path, size: cand.size });
    if (seen.has(dedupKey)) {
      skippedDuplicates.push(cleanName);
      continue;
    }

    if (cand.kind === 'folder') {
      // Read-only folder (S18-J): only its manifest travels with the prompt, so size limits do not apply.
      if (next.length >= maxCount) {
        skippedCountLimit.push(cleanName);
        continue;
      }
      const folder: MessageAttachment = {
        id: cand.id?.trim() || `folder-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        name: cleanName,
        kind: 'folder',
        ...(cand.path?.trim() ? { path: cand.path.trim() } : {}),
        ...(cand.contextText ? { contextText: cand.contextText } : {}),
        ...(typeof cand.fileCount === 'number' ? { fileCount: cand.fileCount } : {}),
        ...(cand.truncated ? { truncated: true } : {}),
      };
      seen.add(dedupKey);
      next.push(folder);
      added.push(folder);
      continue;
    }

    const fileSize = typeof cand.size === 'number' && Number.isFinite(cand.size) ? Math.max(0, cand.size) : undefined;
    // S20-B: big, binary or Alt-added files travel as a local path; their size does not count.
    // S22a-B: image attachments use their real MIME kind even when the display name has no extension ("AppShot · title").
    const classifyName =
      cand.kind === 'image' && !/\.[a-z0-9]+$/i.test(cleanName) ? `${cleanName}.png` : cleanName;
    const byPath = shouldAttachByPath({ name: classifyName, size: fileSize, path: cand.path, mimeType: cand.mimeType }, Boolean(cand.byPath));
    if (!byPath && fileSize !== undefined && fileSize > maxFileSizeBytes) {
      skippedOversize.push(cleanName);
      continue;
    }

    if (next.length >= maxCount) {
      skippedCountLimit.push(cleanName);
      continue;
    }

    if (!byPath && fileSize !== undefined && totalBytes + fileSize > maxTotalBytes) {
      skippedTotalSize.push(cleanName);
      continue;
    }

    const attachment: MessageAttachment = {
      id:
        cand.id?.trim() ||
        `att-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      name: cleanName,
      kind: cand.kind ?? (isImageFile(cleanName, cand.mimeType) ? 'image' : isVideoFile(cleanName, cand.mimeType) ? 'video' : 'file'),
      ...(cand.path?.trim() ? { path: cand.path.trim() } : {}),
      ...(fileSize !== undefined ? { size: fileSize } : {}),
      ...(cand.mimeType?.trim() ? { mimeType: cand.mimeType.trim() } : {}),
      ...(cand.previewUrl ? { previewUrl: cand.previewUrl } : {}),
      ...(cand.contextText && !byPath ? { contextText: cand.contextText } : {}),
      ...(byPath ? { byPath: true } : {}),
      ...(typeof cand.mtimeMs === 'number' ? { mtimeMs: cand.mtimeMs } : {}),
    };

    seen.add(dedupKey);
    if (!byPath) totalBytes += fileSize ?? 0;
    next.push(attachment);
    added.push(attachment);
  }

  return {
    next,
    added,
    skippedDuplicates,
    skippedOversize,
    skippedCountLimit,
    skippedTotalSize,
    skippedFolders,
  };
}

export function reorderAttachments<T extends { id: string }>(
  list: T[],
  fromIndex: number,
  toIndex: number,
): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= list.length ||
    toIndex >= list.length ||
    fromIndex === toIndex
  ) {
    return list;
  }
  const next = [...list];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function reorderAttachmentsById<T extends { id: string }>(
  list: T[],
  sourceId: string,
  targetId: string,
): T[] {
  if (!sourceId || !targetId || sourceId === targetId) return list;
  const fromIndex = list.findIndex((item) => item.id === sourceId);
  const toIndex = list.findIndex((item) => item.id === targetId);
  return reorderAttachments(list, fromIndex, toIndex);
}

export function formatFileSize(bytes?: number): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function parseFileUri(uri: string): string | null {
  const trimmed = uri.trim();
  if (!trimmed || !/^file:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'file:') return null;
    const decodedPath = decodeURIComponent(parsed.pathname);
    if (parsed.host && parsed.host.toLowerCase() !== 'localhost') {
      return `\\\\${parsed.host}${decodedPath.replace(/\//g, '\\')}`;
    }
    if (/^\/[A-Za-z]:\//.test(decodedPath)) {
      return decodedPath.slice(1).replace(/\//g, '\\');
    }
    return decodedPath;
  } catch {
    return null;
  }
}

export function extractDroppedPaths(
  input: { files?: ArrayLike<unknown>; getData?: (type: string) => string },
  getPathForFile?: (f: unknown) => string,
): string[] {
  const rawCandidates: string[] = [];

  if (input.files) {
    for (let i = 0; i < input.files.length; i++) {
      const f = input.files[i];
      let resolved = '';
      if (getPathForFile) {
        try {
          resolved = getPathForFile(f) || '';
        } catch {
          resolved = '';
        }
      }
      if (!resolved && f && typeof f === 'object' && 'path' in f) {
        const legacy = (f as { path?: unknown }).path;
        if (typeof legacy === 'string') resolved = legacy;
      }
      if (resolved.trim()) rawCandidates.push(resolved.trim());
    }
  }

  const pushLines = (text: string, mode: 'raw' | 'uri' | 'plain') => {
    for (const line of text.split(/\r?\n/)) {
      const clean = line.trim();
      if (!clean || clean.startsWith('#')) continue;
      if (mode === 'uri') {
        const fromUri = parseFileUri(clean);
        if (fromUri) rawCandidates.push(fromUri);
      } else if (mode === 'plain') {
        if (/^file:\/\//i.test(clean)) {
          const fromUri = parseFileUri(clean);
          if (fromUri) rawCandidates.push(fromUri);
        } else if (/^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(clean)) {
          rawCandidates.push(clean);
        }
      } else {
        rawCandidates.push(clean);
      }
    }
  };

  if (input.getData) {
    try {
      const wsData = input.getData(DND_MIME_WORKSPACE_PATH);
      if (wsData) pushLines(wsData, 'raw');
    } catch {
      // Ignore unavailable mime type
    }
    try {
      const uriList = input.getData('text/uri-list');
      if (uriList) pushLines(uriList, 'uri');
    } catch {
      // Ignore unavailable mime type
    }
    try {
      const plain = input.getData('text/plain');
      if (plain) pushLines(plain, 'plain');
    } catch {
      // Ignore unavailable mime type
    }
  }

  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const cand of rawCandidates) {
    const norm = normalizePathForCompare(cand);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    deduped.push(cand);
  }
  return deduped;
}

export function hasExternalFileTransfer(types?: ArrayLike<string> | null): boolean {
  if (!types) return false;
  const list = Array.from(types);
  return list.includes('Files') && !list.includes(DND_MIME_ATTACHMENT_ID);
}

export function hasWorkspaceDropTransfer(types?: ArrayLike<string> | null): boolean {
  if (!types) return false;
  const list = Array.from(types);
  if (list.includes(DND_MIME_ATTACHMENT_ID)) return false;
  return (
    list.includes('Files') ||
    list.includes(DND_MIME_WORKSPACE_PATH) ||
    list.includes('text/uri-list')
  );
}

export function summarizeAttachmentSkips(res: MergeAttachmentsResult): string | null {
  const parts: string[] = [];
  if (res.skippedDuplicates.length > 0) {
    parts.push(`Skipped duplicate(s): ${res.skippedDuplicates.join(', ')}`);
  }
  if (res.skippedOversize.length > 0) {
    parts.push(
      `Skipped oversize (> ${Math.round(MAX_ATTACHMENT_SIZE_BYTES / (1024 * 1024))} MB): ${res.skippedOversize.join(', ')}`,
    );
  }
  if (res.skippedCountLimit.length > 0) {
    parts.push(`Attachment limit (${MAX_ATTACHMENTS}) reached: ${res.skippedCountLimit.join(', ')}`);
  }
  if (res.skippedTotalSize.length > 0) {
    parts.push(
      `Total attachment limit (${Math.round(MAX_TOTAL_ATTACHMENTS_BYTES / (1024 * 1024))} MB) exceeded: ${res.skippedTotalSize.join(', ')}`,
    );
  }
  if (res.skippedFolders.length > 0) {
    parts.push(`Folders cannot be attached directly (drop into Workspaces): ${res.skippedFolders.join(', ')}`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}
