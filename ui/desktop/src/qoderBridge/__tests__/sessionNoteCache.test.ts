// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { SessionNoteCache } from '../sessionNoteCache';

describe('SessionNoteCache', () => {
  it('skips identical non-empty notes and sends clearing empty note exactly once', () => {
    const c = new SessionNoteCache();
    expect(c.shouldSend('s1', 'wiki', 'note A')).toBe(true);
    expect(c.shouldSend('s1', 'wiki', 'note A')).toBe(false);
    expect(c.shouldSend('s1', 'wiki', 'note B')).toBe(true);
    expect(c.shouldSend('s1', 'wiki', 'note B')).toBe(false);

    // Clear once (note removed), then subsequent empty calls are skipped
    expect(c.shouldSend('s1', 'wiki', '')).toBe(true);
    expect(c.shouldSend('s1', 'wiki', '')).toBe(false);

    // Different kinds and sessions tracked independently
    expect(c.shouldSend('s1', 'goal', '')).toBe(false);
    expect(c.shouldSend('s1', 'goal', 'g1')).toBe(true);
    expect(c.shouldSend('s2', 'goal', 'g1')).toBe(true);
    expect(c.shouldSend('s1', 'git', '')).toBe(false);
    expect(c.shouldSend('s1', 'git', 'diff note')).toBe(true);

    c.clearSession('s1');
    expect(c.shouldSend('s1', 'wiki', 'note B')).toBe(true);
    expect(c.shouldSend('s2', 'goal', 'g1')).toBe(false);
  });
});
