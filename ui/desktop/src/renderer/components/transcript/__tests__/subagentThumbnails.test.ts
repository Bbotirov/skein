import { describe, expect, it } from 'vitest';
import { subagentImagePaths } from '../SubagentThumbnails';

describe('subagentImagePaths', () => {
  it('extracts quoted image paths from a shell command without trailing escapes', () => {
    const paths = subagentImagePaths({
      args: { command: 'copy "C:\\w\\media\\sub-source.png" "C:\\w\\sub-shot.png"' },
      result: '',
    });
    expect(paths).toEqual(['C:\\w\\media\\sub-source.png', 'C:\\w\\sub-shot.png']);
  });

  it('ignores non-image paths', () => {
    expect(subagentImagePaths({ args: { path: 'C:\\w\\notes.md' }, result: 'wrote C:\\w\\a.txt' })).toEqual([]);
  });
});
