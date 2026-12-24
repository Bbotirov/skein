// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { SpareSession } from '../spareSession';

describe('SpareSession review edge cases (non-blocking mismatch, forget invalidation)', () => {
  it('take() on key mismatch resolves null immediately without waiting for slow discard/remove', async () => {
    const spare = new SpareSession();
    let releaseCreate!: (id: string) => void;
    const slowCreate = new Promise<string>((r) => { releaseCreate = r; });
    let removed = false;
    spare.prepare('k1', { create: () => slowCreate, remove: async () => { removed = true; } });

    const t0 = performance.now();
    const taken = await Promise.race([
      spare.take('k2'),
      new Promise<'TIMED_OUT'>((r) => setTimeout(() => r('TIMED_OUT'), 150)),
    ]);
    const elapsed = performance.now() - t0;
    expect(taken).not.toBe('TIMED_OUT');
    expect(taken).toBeNull();
    expect(elapsed).toBeLessThan(150);
    releaseCreate('late-s1');
    void removed;
  });

  it('forget() during pending chained replacement prevents orphan create of superseded spare', async () => {
    const order: string[] = [];
    let releaseCreate1!: (id: string) => void;
    const create1P = new Promise<string>((r) => { releaseCreate1 = r; });
    const spare = new SpareSession();
    const p1 = {
      create: async () => { order.push('create1'); return create1P; },
      remove: async (id: string) => { order.push(`remove-${id}`); },
    };
    const p2 = {
      create: async () => { order.push('create2'); return 's2'; },
      remove: async () => { order.push('remove2'); },
    };
    spare.prepare('a', p1);
    spare.prepare('b', p2);
    spare.forget(); // e.g. engine restarted while replacement chain is pending
    releaseCreate1('s1');
    await new Promise((r) => setTimeout(r, 40));
    expect(order).toContain('create1');
    expect(order).not.toContain('create2'); // no orphan session/new on engine after forget
  });
});
