import { describe, expect, it } from 'vitest';
import { shortenTitle } from '../shortTitle';

describe('shortenTitle', () => {
  it('keeps a short title unchanged and uses only the first line', () => {
    expect(shortenTitle('  Fix the login form \nand the rest')).toBe('Fix the login form');
    expect(shortenTitle('')).toBe('');
  });

  it('keeps a title that is exactly at the limit', () => {
    expect(shortenTitle('a'.repeat(48))).toBe('a'.repeat(48));
  });

  it('cuts between words and marks the cut', () => {
    const title = shortenTitle('Посмотри проект и подскажи, какие файлы стоит удалить перед релизом');
    expect(title).toBe('Посмотри проект и подскажи, какие файлы стоит…');
    expect(title.length).toBeLessThanOrEqual(48);
  });

  it('cuts inside one very long word', () => {
    expect(shortenTitle('x'.repeat(60))).toBe(`${'x'.repeat(47)}…`);
  });

  it('does not split an emoji', () => {
    expect(shortenTitle('🙂'.repeat(10), 5)).toBe(`${'🙂'.repeat(4)}…`);
  });
});
