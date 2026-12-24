// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { DeferredSessionRenamer } from '../deferredRename';

describe('DeferredSessionRenamer in-flight serialization and whenIdle', () => {
  it('tracks in-flight renames after timer fires so whenIdle waits and sequential runs do not overlap', async () => {
    const proto = DeferredSessionRenamer.prototype as unknown as { whenIdle?: (s: string) => Promise<void> };
    expect(typeof proto.whenIdle).toBe('function');

    const order: string[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((r) => { releaseFirst = r; });
    const r = new DeferredSessionRenamer({ delayMs: 10 });
    r.schedule('s1', 'Auto1', async () => { order.push('start-Auto1'); await firstGate; order.push('end-Auto1'); });
    await new Promise((res) => setTimeout(res, 40)); // timer fired; Auto1 now in-flight

    r.schedule('s1', 'Auto2', async () => { order.push('start-Auto2'); });
    await new Promise((res) => setTimeout(res, 30)); // second timer also fired
    expect(order).toEqual(['start-Auto1']); // Auto2 waits for Auto1 to finish

    const idle = (r as unknown as { whenIdle: (s: string) => Promise<void> }).whenIdle('s1');
    let idleResolved = false;
    void idle.then(() => { idleResolved = true; });
    await new Promise((res) => setTimeout(res, 20));
    expect(idleResolved).toBe(false);

    releaseFirst();
    await idle;
    expect(order).toEqual(['start-Auto1', 'end-Auto1', 'start-Auto2']);
    r.dispose();
  });
});
