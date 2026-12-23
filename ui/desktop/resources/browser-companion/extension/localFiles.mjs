// Pure helpers for local file saving (save_text), upload validation, and singleton offscreen guard.

const RESERVED_WIN_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;
export const DEFAULT_MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

/**
 * Validates and normalizes a relative filename for chrome.downloads.
 * Blocks path traversal (".."), absolute paths, drive letters, and reserved Windows names.
 */
export function sanitizeFilename(rawName, fallback = 'export.txt') {
  const input = String(rawName ?? '').trim();
  if (!input) return { ok: true, filename: fallback };
  if (/^[a-zA-Z]:/.test(input) || input.startsWith('/') || input.startsWith('\\')) {
    return { ok: false, reason: 'absolute-path-not-allowed' };
  }
  const normalized = input.replace(/\\/g, '/');
  const parts = normalized.split('/').filter(Boolean);
  if (!parts.length) return { ok: false, reason: 'empty-filename' };
  for (const part of parts) {
    if (part === '.' || part === '..') return { ok: false, reason: 'path-traversal-not-allowed' };
    if (/[\x00-\x1f<>:"|?*]/.test(part)) return { ok: false, reason: 'invalid-characters' };
    if (RESERVED_WIN_NAMES.test(part)) return { ok: false, reason: 'reserved-windows-name' };
  }
  return { ok: true, filename: parts.join('/') };
}

/**
 * Validates a user-selected file before passing it to confirmed DOM.setFileInputFiles.
 */
export function validateUploadSpec({
  filePath = '',
  mimeType = '',
  sizeBytes = 0,
  maxBytes = DEFAULT_MAX_UPLOAD_BYTES,
  allowedTypes = [],
} = {}) {
  const pathStr = String(filePath || '').trim();
  if (!pathStr) return { ok: false, reason: 'missing-file-path' };
  const size = Number(sizeBytes);
  if (!Number.isFinite(size) || size < 0) return { ok: false, reason: 'invalid-file-size' };
  if (size > maxBytes) return { ok: false, reason: 'file-too-large' };
  if (Array.isArray(allowedTypes) && allowedTypes.length > 0 && mimeType) {
    const ok = allowedTypes.some((pattern) => {
      const p = String(pattern || '').trim().toLowerCase();
      const m = String(mimeType).trim().toLowerCase();
      if (!p) return false;
      if (p.endsWith('/*')) return m.startsWith(p.slice(0, -1));
      return m === p;
    });
    if (!ok) return { ok: false, reason: 'disallowed-mime-type' };
  }
  return { ok: true };
}

/**
 * Singleton lock ensuring two offscreen documents are never created concurrently.
 */
export function createOffscreenGuard({
  createDocument,
  hasDocument,
  url = 'offscreen.html',
  reasons = ['BLOBS', 'CLIPBOARD'],
  justification = 'Create UTF-8 Blobs for user-initiated save_text and perform explicit clipboard reads.',
} = {}) {
  let inflight = null;

  return {
    async ensure() {
      if (inflight) return inflight;
      inflight = (async () => {
        if (hasDocument && (await hasDocument())) return { created: false };
        await createDocument({ url, reasons, justification });
        return { created: true };
      })().finally(() => {
        inflight = null;
      });
      return inflight;
    },
  };
}
