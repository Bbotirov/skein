// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { SpareSession } from '../spareSession';

describe('SpareSession serialized replacement and readiness', () => {
  it('does not start a new session/new before previous spare removal completes', async () => {
    const order: string[] = [];
    let releaseCreate1!: (id: string) => void;
    let releaseRemove1!: () => void;
    const create1Promise = new Promise<string>((r) => { releaseCreate1 = r; });
    const remove1Promise = new Promise<void>((r) => { releaseRemove1 = r; });

    const spare = new SpareSession();
    const p = {
      create: async () => { order.push('create1-start'); await create1Promise; order.push('create1-done'); return 's1'; },
      remove: async (id: string) => { order.push(`remove-${id}-start`); await remove1Promise; order.push(`remove-${id}-done`); },
    };
    spare.prepare('a', p);
    expect(order).toContain('create1-start');

    const p2 = {
      create: async () => { order.push('create2-start'); return 's2'; },
      remove: async () => { order.push('remove2'); },
    };
    spare.prepare('b', p2);

    releaseCreate1('s1');
    await new Promise((r) => setTimeout(r, 20));
    // Even after create1 resolves, create2 must not start until remove('s1') finishes
    expect(order).not.toContain('create2-start');
    expect(order).toContain('remove-s1-start');

    releaseRemove1();
    const taken = await spare.take('b');
    expect(taken).toBe('s2');
    const iRemoveDone = order.indexOf('remove-s1-done');
    const iCreate2 = order.indexOf('create2-start');
    expect(iRemoveDone).toBeGreaterThanOrEqual(0);
    expect(iCreate2).toBeGreaterThan(iRemoveDone);
  });

  it('whenReady resolves only once underlying spare session/new promise settles', async () => {
    const proto = SpareSession.prototype as unknown as { whenReady?: (key: string) => Promise<void> };
    expect(typeof proto.whenReady).toBe('function');
    const spare = new SpareSession() as SpareSession & { whenReady: (key: string) => Promise<void> };
    let resolveIt!: (id: string) => void;
    const p = { create: () => new Promise<string>((r) => { resolveIt = r; }), remove: async () => undefined };
    spare.prepare('k', p);
    let readyFired = false;
    const w = spare.whenReady('k').then(() => { readyFired = true; });
    await new Promise((r) => setTimeout(r, 20));
    expect(readyFired).toBe(false);
    resolveIt('sid-ready');
    await w;
    expect(readyFired).toBe(true);
    // Mismatched key returns immediately resolved
    await expect(spare.whenReady('other')).resolves.toBeUndefined();
  });
});
