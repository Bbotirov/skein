import { describe, expect, it, vi } from 'vitest';
import { ToolTimeoutWatchdog } from '../toolTimeoutWatchdog';

function makeHarness(timeoutSec = 30, pendingApproval = () => false) {
  const timers: Array<{ fn: () => void; ms: number; cleared: boolean }> = [];
  const setTimer = (fn: () => void, ms: number) => {
    const t = { fn, ms, cleared: false };
    timers.push(t);
    return t;
  };
  const clearTimer = (handle: unknown) => {
    const t = timers.find((x) => x === handle);
    if (t) t.cleared = true;
  };
  const onTimeout = vi.fn();
  const wd = new ToolTimeoutWatchdog({
    getTimeoutSec: () => timeoutSec,
    hasPendingApproval: pendingApproval,
    onTimeout,
    setTimer,
    clearTimer,
  });
  const runActive = () => {
    const pending = timers.filter((t) => !t.cleared);
    for (const t of pending) {
      t.cleared = true;
      t.fn();
    }
  };
  return { wd, timers, onTimeout, runActive };
}

describe('ToolTimeoutWatchdog', () => {
  it('aborts a tool that runs past toolTimeoutSec exactly once', () => {
    const h = makeHarness(30);
    h.wd.toolStarted('s1', 't1', 'Bash');
    expect(h.timers[0].ms).toBe(30000);
    h.runActive();
    expect(h.onTimeout).toHaveBeenCalledTimes(1);
    expect(h.onTimeout).toHaveBeenCalledWith('s1', 't1', 'Bash');
    h.runActive();
    expect(h.onTimeout).toHaveBeenCalledTimes(1);
  });

  it('does not abort when the tool finishes before the deadline', () => {
    const h = makeHarness(30);
    h.wd.toolStarted('s1', 't1', 'Bash');
    h.wd.toolEnded('s1', 't1');
    h.runActive();
    expect(h.onTimeout).not.toHaveBeenCalled();
  });

  it('does not count pending user approval time and fires after approval clears if still running', () => {
    let pending = true;
    const h = makeHarness(30, () => pending);
    h.wd.toolStarted('s1', 't1', 'Bash');
    h.runActive();
    expect(h.onTimeout).not.toHaveBeenCalled();
    pending = false;
    h.runActive();
    expect(h.onTimeout).toHaveBeenCalledTimes(1);
  });

  it('clears all session timers on sessionEnded and dispose', () => {
    const h = makeHarness(30);
    h.wd.toolStarted('s1', 't1', 'Bash');
    h.wd.toolStarted('s1', 't2', 'Bash');
    h.wd.sessionEnded('s1');
    h.runActive();
    expect(h.onTimeout).not.toHaveBeenCalled();

    h.wd.toolStarted('s1', 't3', 'Bash');
    h.wd.dispose();
    h.runActive();
    expect(h.onTimeout).not.toHaveBeenCalled();
  });
});
