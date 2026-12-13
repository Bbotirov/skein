import { describe, expect, it } from 'vitest';
import type { TranscriptMessage } from '../../shared/chat';
import {
  computeSessionBudgetUsage,
  evaluateSessionBudget,
  hasActiveBudgetLimits,
} from '../../shared/sessionBudget';

function makeMsg(
  role: 'user' | 'assistant',
  opts?: { isSidechain?: boolean; inputTokens?: number; outputTokens?: number },
): TranscriptMessage {
  return {
    id: `${role}-${Math.random()}`,
    role,
    timestamp: '2026-12-13T12:00:00.000Z',
    blocks: [{ type: 'text', text: 'msg' }],
    isSidechain: opts?.isSidechain,
    usage:
      opts?.inputTokens !== undefined || opts?.outputTokens !== undefined
        ? { inputTokens: opts.inputTokens ?? 0, outputTokens: opts.outputTokens ?? 0 }
        : undefined,
  };
}

describe('sessionBudget', () => {
  it('computes turns, elapsed minutes, and token totals ignoring sidechain turns', () => {
    const messages = [
      makeMsg('user'),
      makeMsg('assistant', { inputTokens: 120, outputTokens: 80 }),
      makeMsg('user', { isSidechain: true }),
      makeMsg('user'),
      makeMsg('assistant', { inputTokens: 200, outputTokens: 100 }),
    ];
    const start = 1_000_000;
    const now = start + 5 * 60_000;
    const usage = computeSessionBudgetUsage(messages, start, now);
    expect(usage.turns).toBe(2);
    expect(usage.elapsedMinutes).toBe(5);
    expect(usage.totalTokens).toBe(500);
  });

  it('reports ok below 80%, warn at >= 80%, and exceeded at >= 100%', () => {
    const cfg = { maxTurns: 5, maxMinutes: 10, maxTokens: 1000, mode: 'hard' as const };
    expect(hasActiveBudgetLimits(cfg)).toBe(true);
    expect(hasActiveBudgetLimits({ mode: 'soft' })).toBe(false);

    const ok = evaluateSessionBudget(cfg, { turns: 2, elapsedMinutes: 3, totalTokens: 400 });
    expect(ok.level).toBe('ok');
    expect(ok.breachedFields).toEqual([]);

    const warn = evaluateSessionBudget(cfg, { turns: 4, elapsedMinutes: 3, totalTokens: 400 });
    expect(warn.level).toBe('warn');
    expect(warn.maxRatio).toBeCloseTo(0.8);

    const exceeded = evaluateSessionBudget(cfg, { turns: 4, elapsedMinutes: 11, totalTokens: 1200 });
    expect(exceeded.level).toBe('exceeded');
    expect(exceeded.breachedFields).toEqual(['minutes', 'tokens']);
  });
});
