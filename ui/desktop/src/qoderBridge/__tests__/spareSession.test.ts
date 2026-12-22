import { afterEach, describe, expect, it, vi } from 'vitest';
import { SpareSession } from '../spareSession';

function port(...ids: string[]) {
  return { create: vi.fn(async () => ids.shift() ?? 'extra'), remove: vi.fn(async () => undefined) };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => vi.useRealTimers());

describe('SpareSession', () => {
  it('starts one session per setup and hands it over once', async () => {
    const spare = new SpareSession();
    const p = port('s1');
    spare.prepare('a', p);
    spare.prepare('a', p);
    expect(p.create).toHaveBeenCalledTimes(1);
    expect(await spare.take('a')).toBe('s1');
    expect(await spare.take('a')).toBeNull();
    expect(p.remove).not.toHaveBeenCalled();
  });

  it('owns the session only until a task takes it', async () => {
    const spare = new SpareSession();
    spare.prepare('a', port('s1'));
    await settle();
    expect(spare.owns('s1')).toBe(true);
    expect(spare.owns('other')).toBe(false);
    await spare.take('a');
    expect(spare.owns('s1')).toBe(false);
  });

  it('lets the send wait for a session that is still starting', async () => {
    const spare = new SpareSession();
    let ready: (id: string) => void = () => undefined;
    spare.prepare('a', { create: () => new Promise((r) => (ready = r)), remove: async () => undefined });
    const taken = spare.take('a');
    ready('late');
    expect(await taken).toBe('late');
  });

  it('never hands over a session started with another setup, and removes it', async () => {
    const spare = new SpareSession();
    const p = port('s1');
    spare.prepare('a', p);
    expect(await spare.take('b')).toBeNull();
    await settle();
    expect(p.remove).toHaveBeenCalledWith('s1');
  });

  it('replaces the spare when the folder changes while typing', async () => {
    const spare = new SpareSession();
    const p = port('s1', 's2');
    spare.prepare('a', p);
    spare.prepare('b', p);
    await settle();
    expect(p.remove).toHaveBeenCalledWith('s1');
    expect(await spare.take('b')).toBe('s2');
  });

  it('falls back to a normal create after a failed start, and can prepare again', async () => {
    const spare = new SpareSession();
    spare.prepare('a', { create: async () => Promise.reject(new Error('down')), remove: async () => undefined });
    expect(await spare.take('a')).toBeNull();
    const p = port('s2');
    spare.prepare('a', p);
    expect(await spare.take('a')).toBe('s2');
  });

  it('removes a draft session nobody sent', async () => {
    vi.useFakeTimers();
    const spare = new SpareSession(1000);
    const p = port('s1');
    spare.prepare('a', p);
    await vi.advanceTimersByTimeAsync(1001);
    expect(p.remove).toHaveBeenCalledWith('s1');
    expect(await spare.take('a')).toBeNull();
  });

  it('does not touch a restarted engine', async () => {
    const spare = new SpareSession();
    const p = port('s1');
    spare.prepare('a', p);
    spare.forget();
    await settle();
    expect(p.remove).not.toHaveBeenCalled();
    expect(await spare.take('a')).toBeNull();
  });
});
