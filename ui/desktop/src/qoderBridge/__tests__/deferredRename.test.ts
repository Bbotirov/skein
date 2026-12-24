// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeferredSessionRenamer } from '../deferredRename';

afterEach(() => {
  vi.useRealTimers();
});

describe('DeferredSessionRenamer', () => {
  it('does not run on the critical path synchronously and coalesces to latest title per session', async () => {
    vi.useFakeTimers();
    const calls: Array<[string, string]> = [];
    const r = new DeferredSessionRenamer({ delayMs: 1500 });
    const fn = vi.fn(async (sid: string, title: string) => { calls.push([sid, title]); });
    r.schedule('s1', 'First', fn);
    r.schedule('s1', 'Second', fn);
    r.schedule('s1', 'Third', fn);
    expect(fn).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1500);
    await r.flush();
    expect(calls).toEqual([['s1', 'Third']]);
    r.dispose();
  });

  it('cancel(sessionId) prevents a stale auto-rename from overwriting a manual rename', async () => {
    vi.useFakeTimers();
    const fn = vi.fn(async (_sid: string, _title: string) => undefined);
    const r = new DeferredSessionRenamer({ delayMs: 1000 });
    r.schedule('s1', 'Auto', fn);
    r.schedule('s2', 'Other', fn);
    r.cancel('s1');
    await vi.advanceTimersByTimeAsync(1000);
    await r.flush();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn.mock.calls[0][0]).toBe('s2');
    r.dispose();
  });

  it('flush() runs pending renames immediately and swallows/logs failures without rejecting', async () => {
    vi.useFakeTimers();
    const errors: unknown[] = [];
    const r = new DeferredSessionRenamer({ delayMs: 5000, onError: (e) => errors.push(e) });
    const ok = vi.fn(async () => undefined);
    r.schedule('bad', 'x', async () => { throw new Error('goose down'); });
    r.schedule('good', 'y', ok);
    await expect(r.flush()).resolves.toBeUndefined();
    expect(ok).toHaveBeenCalledTimes(1);
    expect(errors).toHaveLength(1);
    // Timer should not fire them again
    await vi.advanceTimersByTimeAsync(10000);
    expect(ok).toHaveBeenCalledTimes(1);
    r.dispose();
  });
});
