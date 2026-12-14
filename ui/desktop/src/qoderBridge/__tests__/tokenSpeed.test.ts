import { describe, it, expect } from 'vitest';
import type { TranscriptMessage } from '../../shared/chat';
import {
  computeTaskTokenMetrics,
  formatTokenCount,
  formatTokPerSec,
} from '../../shared/tokenSpeed';

function assistantMsg(partial: Partial<TranscriptMessage>): TranscriptMessage {
  return {
    id: partial.id ?? 'm1',
    role: 'assistant',
    timestamp: partial.timestamp ?? '2026-12-14T10:00:00.000Z',
    status: partial.status ?? 'done',
    blocks: partial.blocks ?? [{ type: 'text', text: 'ok' }],
    usage: partial.usage,
    metrics: partial.metrics,
  };
}

describe('computeTaskTokenMetrics (S21.1 Item 4)', () => {
  it('returns zeros and null speeds for empty or user-only tasks', () => {
    const empty = computeTaskTokenMetrics([], 10_000);
    expect(empty).toEqual({
      inputTokPerSec: null,
      outputTokPerSec: null,
      totalOutputTokens: 0,
      lastTurnInputTokens: 0,
      lastTurnOutputTokens: 0,
      measuredTurns: 0,
      isStreaming: false,
    });

    const userOnly = computeTaskTokenMetrics(
      [
        {
          id: 'u1',
          role: 'user',
          timestamp: '2026-12-14T10:00:00.000Z',
          blocks: [{ type: 'text', text: 'hello' }],
        },
      ],
      10_000,
    );
    expect(userOnly.totalOutputTokens).toBe(0);
    expect(userOnly.inputTokPerSec).toBeNull();
    expect(userOnly.outputTokPerSec).toBeNull();
  });

  it('computes live input and output tok/s from metrics timestamps during streaming', () => {
    const msg = assistantMsg({
      status: 'streaming',
      usage: { inputTokens: 200, outputTokens: 90 },
      metrics: { startedAt: 1_000, firstTokenAt: 3_000 },
    });
    // prefill: 3000 - 1000 = 2.0s => 100 in tok/s
    // generation at now=6000: 6000 - 3000 = 3.0s => 30 out tok/s
    const live = computeTaskTokenMetrics([msg], 6_000);
    expect(live.isStreaming).toBe(true);
    expect(live.inputTokPerSec).toBeCloseTo(100, 5);
    expect(live.outputTokPerSec).toBeCloseTo(30, 5);
    expect(live.totalOutputTokens).toBe(90);
    expect(live.lastTurnInputTokens).toBe(200);
    expect(live.lastTurnOutputTokens).toBe(90);
    expect(live.measuredTurns).toBe(1);
  });

  it('freezes speeds using finishedAt once turn is done regardless of later wall time', () => {
    const msg = assistantMsg({
      status: 'done',
      usage: { inputTokens: 120, outputTokens: 80 },
      metrics: { startedAt: 1_000, firstTokenAt: 2_500, finishedAt: 4_500 },
    });
    const atDone = computeTaskTokenMetrics([msg], 4_500);
    const later = computeTaskTokenMetrics([msg], 99_999);
    // prefill = 1.5s => 80 in tok/s; generation = 2.0s => 40 out tok/s
    expect(atDone.isStreaming).toBe(false);
    expect(atDone.inputTokPerSec).toBeCloseTo(80, 5);
    expect(atDone.outputTokPerSec).toBeCloseTo(40, 5);
    expect(later).toEqual(atDone);
  });

  it('accumulates output tokens across turns and resets for a new task', () => {
    const turn1 = assistantMsg({
      id: 'a1',
      status: 'done',
      usage: { inputTokens: 100, outputTokens: 64 },
      metrics: { startedAt: 1_000, firstTokenAt: 2_000, finishedAt: 4_000 },
    });
    const turn2 = assistantMsg({
      id: 'a2',
      status: 'done',
      usage: { inputTokens: 250, outputTokens: 36 },
      metrics: { startedAt: 5_000, firstTokenAt: 7_500, finishedAt: 9_500 },
    });

    const multi = computeTaskTokenMetrics([turn1, turn2], 12_000);
    expect(multi.totalOutputTokens).toBe(100);
    expect(multi.measuredTurns).toBe(2);
    expect(multi.lastTurnInputTokens).toBe(250);
    expect(multi.lastTurnOutputTokens).toBe(36);
    // turn2 prefill = 2.5s => 100 tok/s; output = 2.0s => 18 tok/s
    expect(multi.inputTokPerSec).toBeCloseTo(100, 5);
    expect(multi.outputTokPerSec).toBeCloseTo(18, 5);

    const freshTask = computeTaskTokenMetrics([], 12_000);
    expect(freshTask.totalOutputTokens).toBe(0);
    expect(freshTask.measuredTurns).toBe(0);
  });

  it('formats speeds and token counts cleanly without NaN or negative values', () => {
    expect(formatTokenCount(0)).toBe('0');
    expect(formatTokenCount(1234)).toBe('1 234');
    expect(formatTokenCount(-5)).toBe('0');
    expect(formatTokPerSec(null)).toBe('0');
    expect(formatTokPerSec(0)).toBe('0');
    expect(formatTokPerSec(4.26)).toBe('4.3');
    expect(formatTokPerSec(42.4)).toBe('42');
    expect(formatTokPerSec(1234.6)).toBe('1 235');
  });
});
