import { describe, expect, it, vi } from 'vitest';
import { ToolTimeoutWatchdog } from '../toolTimeoutWatchdog';

function makeHarness(timeoutSec = 30, pendingApproval = () => false) {
  let nowMs = 0;
  const timers: Array<{ due: number; ms: number; fn: () => void; cleared: boolean }> = [];
  const setTimer = (fn: () => void, ms: number) => {
    const t = { due: nowMs + ms, ms, fn, cleared: false };
    timers.push(t);
    return t;
  };
  const clearTimer = (handle: unknown) => {
    const t = timers.find((x) => x === handle);
    if (t) t.cleared = true;
  };
  const advance = (ms: number) => {
    const target = nowMs + ms;
    for (;;) {
      const next = timers.filter((t) => !t.cleared && t.due <= target).sort((a, b) => a.due - b.due)[0];
      if (!next) break;
      nowMs = next.due;
      next.cleared = true;
      next.fn();
    }
    nowMs = target;
  };
  const onTimeout = vi.fn();
  const wd = new ToolTimeoutWatchdog({
    getTimeoutSec: () => timeoutSec,
    hasPendingApproval: pendingApproval,
    onTimeout,
    setTimer,
    clearTimer,
  });
  return { wd, timers, onTimeout, advance, now: () => nowMs };
}

describe('ToolTimeoutWatchdog', () => {
  it('aborts a tool at the exact toolTimeoutSec deadline exactly once', () => {
    const h = makeHarness(30);
    h.wd.toolStarted('s1', 't1', 'Bash');
    h.advance(29999);
    expect(h.onTimeout).not.toHaveBeenCalled();
    h.advance(1);
    expect(h.onTimeout).toHaveBeenCalledTimes(1);
    expect(h.onTimeout).toHaveBeenCalledWith('s1', 't1', 'Bash');
    h.advance(60000);
    expect(h.onTimeout).toHaveBeenCalledTimes(1);
  });

  it('does not abort when the tool finishes before the deadline', () => {
    const h = makeHarness(30);
    h.wd.toolStarted('s1', 't1', 'Bash');
    h.advance(10000);
    h.wd.toolEnded('s1', 't1');
    h.advance(60000);
    expect(h.onTimeout).not.toHaveBeenCalled();
  });

  it('pauses budget during pending approval and gives full remaining active budget after approval clears', () => {
    let pending = true;
    const h = makeHarness(30, () => pending);
    h.wd.toolStarted('s1', 't1', 'Bash');
    h.advance(31000);
    expect(h.onTimeout).not.toHaveBeenCalled();
    pending = false;
    h.advance(1500);
    expect(h.onTimeout).not.toHaveBeenCalled();
    const activeRearmed = h.timers.filter((t) => !t.cleared);
    expect(activeRearmed.length).toBe(1);
    expect(activeRearmed[0].ms).toBe(30000);
    const msToDue = activeRearmed[0].due - h.now();
    h.advance(msToDue - 1);
    expect(h.onTimeout).not.toHaveBeenCalled();
    h.advance(1);
    expect(h.onTimeout).toHaveBeenCalledTimes(1);
  });

  it('clears all session and approval-recheck timers on sessionEnded and dispose', () => {
    const h = makeHarness(30, () => true);
    h.wd.toolStarted('s1', 't1', 'Bash');
    h.advance(30000);
    expect(h.timers.some((t) => !t.cleared)).toBe(true);
    h.wd.sessionEnded('s1');
    h.advance(60000);
    expect(h.onTimeout).not.toHaveBeenCalled();
    expect(h.timers.filter((t) => !t.cleared).length).toBe(0);

    h.wd.toolStarted('s1', 't3', 'Bash');
    h.wd.dispose();
    h.advance(60000);
    expect(h.onTimeout).not.toHaveBeenCalled();
    expect(h.timers.filter((t) => !t.cleared).length).toBe(0);
  });

  it('aborts the session only once when several parallel tools time out together', () => {
    const h = makeHarness(30);
    h.wd.toolStarted('s1', 't1', 'Bash');
    h.wd.toolStarted('s1', 't2', 'Bash');
    h.advance(30000);
    expect(h.onTimeout).toHaveBeenCalledTimes(1);
  });
});
