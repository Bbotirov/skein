import { describe, expect, it } from 'vitest';
import {
  BY_PATH_MANIFEST_HEADER,
  splitByPathManifest,
  ATTACH_BY_PATH_THRESHOLD_BYTES,
  byPathManifestLine,
  classifyFile,
  extractAbsolutePaths,
  filePathsOfToolInput,
  isPreviewable,
  needsOpenConfirmation,
  previewFitsInline,
  PREVIEW_INLINE_LIMIT_BYTES,
  relativeInside,
  shouldAttachByPath,
} from '../filePreview';

describe('shared/filePreview classification', () => {
  it.each([
    ['shot.PNG', 'image'],
    ['clip.webm', 'video'],
    ['voice.mp3', 'audio'],
    ['spec.pdf', 'pdf'],
    ['README.md', 'markdown'],
    ['page.html', 'html'],
    ['main.ts', 'code'],
    ['notes.txt', 'text'],
    ['report.docx', 'docx'],
    ['sheet.xlsx', 'xlsx'],
    ['data.csv', 'csv'],
    ['deck.pptx', 'pptx'],
    ['macro.docm', 'other'],
    ['setup.exe', 'other'],
    ['archive.zip', 'other'],
    ['Makefile', 'other'],
  ])('%s → %s', (name, kind) => {
    expect(classifyFile(name).kind).toBe(kind);
  });

  it('gives code a highlighter language', () => {
    expect(classifyFile('a/b/main.ts').language).toBe('typescript');
    expect(classifyFile('x.py').language).toBe('python');
  });

  it('asks before opening executables, scripts and unknown types', () => {
    for (const n of ['setup.exe', 'run.bat', 'run.cmd', 'tool.ps1', 'pkg.msi', 'blob.xyz', 'noext', 'macro.docm', 'macro.xlsm']) expect(needsOpenConfirmation(n), n).toBe(true);
    for (const n of ['shot.png', 'spec.pdf', 'notes.txt', 'deck.pptx', 'report.docx', 'book.xlsx', 'data.csv']) expect(needsOpenConfirmation(n), n).toBe(false);
  });

  it('previewable unless the type is unknown', () => {
    expect(isPreviewable('a.png')).toBe(true);
    expect(isPreviewable('a.docx')).toBe(true);
    expect(isPreviewable('a.xlsx')).toBe(true);
    expect(isPreviewable('a.csv')).toBe(true);
    expect(isPreviewable('a.pptx')).toBe(true);
    expect(isPreviewable('a.exe')).toBe(false);
  });

  it('size limits: 200 MiB for documents, a separate one for streamed media', () => {
    expect(previewFitsInline('image', PREVIEW_INLINE_LIMIT_BYTES)).toBe(true);
    expect(previewFitsInline('image', PREVIEW_INLINE_LIMIT_BYTES + 1)).toBe(false);
    expect(previewFitsInline('video', PREVIEW_INLINE_LIMIT_BYTES + 1)).toBe(true);
  });
});

describe('shared/filePreview attach by path (B)', () => {
  it('threshold is 20 MiB', () => {
    expect(ATTACH_BY_PATH_THRESHOLD_BYTES).toBe(20 * 1024 * 1024);
    const at = { name: 'big.txt', path: 'C:\\w\\big.txt' };
    expect(shouldAttachByPath({ ...at, size: ATTACH_BY_PATH_THRESHOLD_BYTES })).toBe(false);
    expect(shouldAttachByPath({ ...at, size: ATTACH_BY_PATH_THRESHOLD_BYTES + 1 })).toBe(true);
  });

  it('binary and unsupported types go by path, readable ones as content', () => {
    const p = 'C:\\w\\f';
    expect(shouldAttachByPath({ name: 'a.zip', path: p, size: 10 })).toBe(true);
    expect(shouldAttachByPath({ name: 'a.mp4', path: p, size: 10 })).toBe(true);
    expect(shouldAttachByPath({ name: 'a.png', path: p, size: 10 })).toBe(false);
    expect(shouldAttachByPath({ name: 'a.pdf', path: p, size: 10 })).toBe(false);
    expect(shouldAttachByPath({ name: 'a.ts', path: p, size: 10 })).toBe(false);
    expect(shouldAttachByPath({ name: 'LICENSE', path: p, size: 10, mimeType: 'text/plain' })).toBe(false);
  });

  it('Alt forces by path; a file without a path can never go by path', () => {
    expect(shouldAttachByPath({ name: 'a.png', path: 'C:\\w\\a.png', size: 1 }, true)).toBe(true);
    expect(shouldAttachByPath({ name: 'a.zip', size: 10 }, true)).toBe(false);
  });

  it('manifest line carries path, size, mtime and type', () => {
    const line = byPathManifestLine({ name: 'clip.webm', path: 'C:\\w\\clip.webm', size: 2048, mtimeMs: Date.UTC(2026, 0, 2) });
    expect(line).toBe('- C:\\w\\clip.webm · 2048 bytes · modified 2026-01-02T00:00:00.000Z · type video/webm');
  });
});

describe('shared/filePreview paths', () => {
  it('relative path only inside the task folder, case-insensitive on Windows', () => {
    expect(relativeInside('C:\\Work\\proj', 'c:\\work\\proj\\src\\a.ts')).toBe('src/a.ts');
    expect(relativeInside('C:\\Work\\proj', 'C:\\Work\\project2\\a.ts')).toBeNull();
    expect(relativeInside('C:\\Work\\proj', 'C:\\Work\\proj')).toBeNull();
    expect(relativeInside(undefined, 'C:\\a')).toBeNull();
  });

  it('finds absolute paths in text and whole-string paths with spaces in tool input', () => {
    expect(extractAbsolutePaths('Saved to C:\\out\\shot.png. Done')).toEqual(['C:\\out\\shot.png']);
    expect(extractAbsolutePaths('see /tmp/a.txt', true)).toEqual(['/tmp/a.txt']);
    expect(extractAbsolutePaths('see /tmp/a.txt')).toEqual([]);
    expect(filePathsOfToolInput({ path: 'C:\\My Docs\\report final.pdf', opts: { list: ['/srv/x.log', 'relative/y.txt'] }, n: 3 })).toEqual([
      'C:\\My Docs\\report final.pdf',
      '/srv/x.log',
    ]);
    expect(filePathsOfToolInput({ text: 'C:\\a\nC:\\b' })).toEqual([]);
  });
});

describe('splitByPathManifest', () => {
  it('round-trips manifest lines back into files and strips the section', () => {
    const line1 = byPathManifestLine({ path: 'C:\\w\\big data.bin', name: 'big data.bin', size: 22020096, mtimeMs: Date.parse('2026-12-12T16:53:06.466Z') });
    const line2 = byPathManifestLine({ path: 'C:\\w\\media\\shot.png', name: 'shot.png', size: 665 });
    const text = `use the big file\n\n${BY_PATH_MANIFEST_HEADER}\n${line1}\n${line2}`;
    const out = splitByPathManifest(text);
    expect(out.text).toBe('use the big file');
    expect(out.files).toEqual([
      { path: 'C:\\w\\big data.bin', name: 'big data.bin', size: 22020096, mtimeMs: Date.parse('2026-12-12T16:53:06.466Z'), mimeType: 'application/octet-stream' },
      { path: 'C:\\w\\media\\shot.png', name: 'shot.png', size: 665, mimeType: 'image/png' },
    ]);
  });

  it('leaves text without a manifest untouched', () => {
    expect(splitByPathManifest('hello')).toEqual({ text: 'hello', files: [] });
  });
});
