import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { UsageStore } from '../usageStore';

describe('qoderBridge/usageStore', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });
  const mk = () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-usage-'));
    dirs.push(d);
    return d;
  };
  const base = {
    sessionTitle: 'Task',
    durationMs: 1000,
    status: 'done' as const,
    source: 'chat' as const,
  };

  it('aggregates by day/session/model, filters, prices only when set and persists atomically without BOM', () => {
    const dataDir = mk();
    const now = new Date(2026, 11, 10, 12, 0, 0);
    const store = new UsageStore(dataDir, () => now);
    store.record({ ...base, sessionId: 's1', provider: 'p', model: 'm1', inputTokens: 1000, outputTokens: 200, at: new Date(2026, 11, 10, 9).toISOString() });
    store.record({ ...base, sessionId: 's1', provider: 'p', model: 'm1', inputTokens: 500, outputTokens: 100, at: new Date(2026, 11, 9, 9).toISOString() });
    store.record({ ...base, sessionId: 's2', sessionTitle: 'Other', provider: 'q', model: 'm2', inputTokens: 10, outputTokens: 5, at: new Date(2026, 10, 1, 9).toISOString() });

    const all = store.report();
    expect(all.totals).toMatchObject({ turns: 3, inputTokens: 1510, outputTokens: 305, durationMs: 3000, costUsd: null, pricedTurns: 0 });
    expect(all.byDay.map((r) => r.key)).toEqual(['2026-12-10', '2026-12-09', '2026-11-01']);
    expect(all.bySession[0]).toMatchObject({ key: 's1', turns: 2, inputTokens: 1500 });
    expect(all.byModel.map((r) => r.key)).toEqual(['p/m1', 'q/m2']);
    expect(all.byModel.every((r) => r.costUsd === null)).toBe(true);

    expect(store.report({ range: 'today' }).totals.turns).toBe(1);
    expect(store.report({ range: '7d' }).totals.turns).toBe(2);
    expect(store.report({ model: 'q/m2' }).totals.inputTokens).toBe(10);

    store.setPrice('p/m1', { inputPerMTok: 3, outputPerMTok: 15 });
    const priced = store.report();
    expect(priced.totals.pricedTurns).toBe(2);
    expect(priced.totals.costUsd).toBeCloseTo((1500 * 3 + 300 * 15) / 1e6, 10);
    expect(priced.byModel.find((r) => r.key === 'q/m2')?.costUsd).toBeNull();
    expect(() => store.setPrice('p/m1', { inputPerMTok: -1, outputPerMTok: 1 })).toThrow();

    const raw = fs.readFileSync(path.join(dataDir, 'usage', 'usage.json'));
    expect(raw[0]).not.toBe(0xef);
    expect(fs.readdirSync(path.join(dataDir, 'usage'))).toEqual(['usage.json']);

    const reloaded = new UsageStore(dataDir, () => now);
    expect(reloaded.report().totals.turns).toBe(3);
    expect(reloaded.report().prices['p/m1']).toEqual({ inputPerMTok: 3, outputPerMTok: 15 });
    reloaded.setPrice('p/m1', null);
    expect(new UsageStore(dataDir, () => now).report().totals.costUsd).toBeNull();
  });
});
