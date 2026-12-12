import { describe, expect, it } from 'vitest';
import { mergeAttachmentsWithLimits } from '../dnd';

describe('shared/dnd attach by path (S20-B)', () => {
  it('a file over 20 MiB is attached by path: not oversize, not counted in the total, no content', () => {
    const r = mergeAttachmentsWithLimits([], [
      { name: 'video.mp4', path: 'C:\\w\\video.mp4', size: 300 * 1024 * 1024, mtimeMs: 5 },
      { name: 'big.txt', path: 'C:\\w\\big.txt', size: 21 * 1024 * 1024, contextText: 'x' },
    ]);
    expect(r.skippedOversize).toEqual([]);
    expect(r.skippedTotalSize).toEqual([]);
    expect(r.added.map((a) => [a.name, a.byPath, a.contextText])).toEqual([
      ['video.mp4', true, undefined],
      ['big.txt', true, undefined],
    ]);
    expect(r.added[0].mtimeMs).toBe(5);
  });

  it('small readable files stay content; Alt forces by path', () => {
    const r = mergeAttachmentsWithLimits([], [
      { name: 'a.ts', path: 'C:\\w\\a.ts', size: 10, contextText: 'code' },
      { name: 'b.png', path: 'C:\\w\\b.png', size: 10, byPath: true },
    ]);
    expect(r.added[0]).toMatchObject({ name: 'a.ts', contextText: 'code' });
    expect(r.added[0].byPath).toBeUndefined();
    expect(r.added[1].byPath).toBe(true);
  });
});
