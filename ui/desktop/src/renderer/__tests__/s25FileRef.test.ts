import { describe, expect, it } from 'vitest';
import { parseFileRef, resolveFileRef } from '../../shared/fileRef';

describe('S25 file refs → Preview', () => {
  it('parses path:line and path:line:col', () => {
    expect(parseFileRef('src/a.ts:12')).toEqual({ path: 'src/a.ts', line: 12 });
    expect(parseFileRef('src/a.ts:12:5')).toEqual({ path: 'src/a.ts', line: 12 });
    expect(parseFileRef('docs/README.md')).toEqual({ path: 'docs/README.md' });
    expect(parseFileRef('not a file')).toBeNull();
  });
  it('joins onto the task folder with the right separator', () => {
    expect(resolveFileRef('C:\\work\\proj', 'src/a.ts')).toBe('C:\\work\\proj\\src\\a.ts');
    expect(resolveFileRef('C:\\work\\proj\\', './src/a.ts')).toBe('C:\\work\\proj\\src\\a.ts');
    expect(resolveFileRef('/home/u/proj', 'src/a.ts')).toBe('/home/u/proj/src/a.ts');
    expect(resolveFileRef('C:\\work', 'D:\\x\\y.ts')).toBe('D:\\x\\y.ts');
  });
});
