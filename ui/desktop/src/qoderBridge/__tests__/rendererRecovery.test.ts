import { EventEmitter } from 'node:events';
import type { WebContents } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createReloadBudget, recoverRenderer } from '../../rendererRecovery';

describe('renderer recovery', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = () => {
    const wc = Object.assign(new EventEmitter(), { isDestroyed: () => false, reload: vi.fn() });
    recoverRenderer(wc as unknown as WebContents, { error: vi.fn() });
    const die = (reason: string) => {
      wc.emit('render-process-gone', {}, { reason, exitCode: 1 });
      vi.advanceTimersByTime(500);
    };
    return { wc, die };
  };

  it('reloads after a crash or out of memory, not after a normal exit', () => {
    const { wc, die } = setup();
    die('clean-exit');
    expect(wc.reload).not.toHaveBeenCalled();
    die('oom');
    die('crashed');
    expect(wc.reload).toHaveBeenCalledTimes(2);
  });

  it('stops when the page keeps crashing and allows it again later', () => {
    let at = 0;
    const may = createReloadBudget(() => at);
    expect([may(), may(), may(), may()]).toEqual([true, true, true, false]);
    at = 61_000;
    expect(may()).toBe(true);
  });
});
