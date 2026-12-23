// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  createOffscreenGuard,
  sanitizeFilename,
  validateUploadSpec,
} from '../../../resources/browser-companion/extension/localFiles.mjs';

describe('localFiles.mjs (Stage 6 offscreen, save_text, upload validation)', () => {
  it('blocks path traversal, absolute paths, and reserved Windows names', () => {
    expect(sanitizeFilename('channels.txt')).toEqual({ ok: true, filename: 'channels.txt' });
    expect(sanitizeFilename('dir/channels.txt')).toEqual({ ok: true, filename: 'dir/channels.txt' });
    expect(sanitizeFilename('../escape.txt').ok).toBe(false);
    expect(sanitizeFilename('C:\\Windows\\system32\\evil.txt').ok).toBe(false);
    expect(sanitizeFilename('/etc/passwd').ok).toBe(false);
    expect(sanitizeFilename('CON.txt').ok).toBe(false);
  });

  it('validates upload size, path, and MIME type', () => {
    expect(validateUploadSpec({ filePath: 'C:/tmp/a.txt', mimeType: 'text/plain', sizeBytes: 120, allowedTypes: ['text/*'] })).toEqual({ ok: true });
    expect(validateUploadSpec({ filePath: '', sizeBytes: 10 })).toEqual({ ok: false, reason: 'missing-file-path' });
    expect(validateUploadSpec({ filePath: 'a.bin', sizeBytes: 100, maxBytes: 50 })).toEqual({ ok: false, reason: 'file-too-large' });
    expect(validateUploadSpec({ filePath: 'a.exe', mimeType: 'application/octet-stream', sizeBytes: 10, allowedTypes: ['image/*'] })).toEqual({ ok: false, reason: 'disallowed-mime-type' });
  });

  it('ensures offscreen document singleton even under concurrent calls', async () => {
    let created = 0;
    let exists = false;
    const guard = createOffscreenGuard({
      hasDocument: vi.fn(async () => exists),
      createDocument: vi.fn(async () => {
        await new Promise((r) => setTimeout(r, 20));
        created += 1;
        exists = true;
      }),
    });
    await Promise.all([guard.ensure(), guard.ensure(), guard.ensure()]);
    expect(created).toBe(1);
    const again = await guard.ensure();
    expect(again.created).toBe(false);
  });
});
