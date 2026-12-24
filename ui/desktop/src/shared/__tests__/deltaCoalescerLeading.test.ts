// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StreamEvent } from '../chat';
import { createDeltaCoalescer, MAIN_DELTA_WINDOW_MS } from '../deltaCoalescer';

const delta = (d: string, messageId = 'm1', sessionId = 's1', type: 'text_delta' | 'thinking_delta' = 'text_delta'): StreamEvent =>
  ({ type, sessionId, runId: 'r1', messageId, delta: d }) as StreamEvent;
const toolStart = (sessionId = 's1'): StreamEvent =>
  ({ type: 'tool_start', sessionId, runId: 'r1', messageId: 'm1', groupId: 'g', tool: { id: 't', name: 'x' } }) as unknown as StreamEvent;

type CoalescerFn = (
  emit: (ev: StreamEvent) => void,
  schedule: (fn: () => void) => () => void,
  opts?: { leadingEdge?: boolean },
) => ReturnType<typeof createDeltaCoalescer>;

function timerCoalescer(out: StreamEvent[]) {
  const factory = createDeltaCoalescer as unknown as CoalescerFn;
  return factory(
    (e) => out.push(e),
    (fn) => {
      const id = setTimeout(fn, MAIN_DELTA_WINDOW_MS);
      return () => clearTimeout(id);
    },
    { leadingEdge: true },
  );
}

afterEach(() => vi.useRealTimers());

describe('deltaCoalescer leading-edge mode (main process TTFT)', () => {
  it('emits the very first text delta immediately without waiting for the 40 ms window', () => {
    vi.useFakeTimers();
    const out: StreamEvent[] = [];
    const c = timerCoalescer(out);
    c.push(delta('Hel'));
    expect(out).toHaveLength(1);
    expect((out[0] as { delta: string }).delta).toBe('Hel');
    c.push(delta('lo'));
    c.push(delta('!'));
    expect(out).toHaveLength(1);
    vi.advanceTimersByTime(MAIN_DELTA_WINDOW_MS);
    expect(out.map((e) => (e as { delta: string }).delta).join('')).toBe('Hello!');
  });

  it('flushes buffered tail before non-delta events and preserves order', () => {
    vi.useFakeTimers();
    const out: StreamEvent[] = [];
    const c = timerCoalescer(out);
    c.push(delta('a'));
    c.push(delta('b'));
    c.push(toolStart());
    c.push(delta('c'));
    expect(out.map((e) => e.type)).toEqual(['text_delta', 'text_delta', 'tool_start']);
    vi.advanceTimersByTime(MAIN_DELTA_WINDOW_MS);
    expect(out.filter((e) => e.type === 'text_delta').map((e) => (e as { delta: string }).delta)).toEqual(['a', 'b', 'c']);
  });

  it('treats thinking and text as separate leading streams and does not cross sessions', () => {
    vi.useFakeTimers();
    const out: StreamEvent[] = [];
    const c = timerCoalescer(out);
    c.push(delta('think', 'm1', 's1', 'thinking_delta'));
    c.push(delta('vis', 'm1', 's1', 'text_delta'));
    c.push(delta('other', 'm9', 's2'));
    expect(out.map((e) => `${e.type}:${(e as { delta: string }).delta}`)).toEqual([
      'thinking_delta:think',
      'text_delta:vis',
      'text_delta:other',
    ]);
  });

  it('still batches 2000 high-frequency deltas with text intact and coherent stats', () => {
    vi.useFakeTimers();
    const out: StreamEvent[] = [];
    const c = timerCoalescer(out);
    let expected = '';
    for (let i = 0; i < 2000; i++) {
      expected += `t${i} `;
      c.push(delta(`t${i} `));
      vi.advanceTimersByTime(2);
    }
    c.flushAll();
    const s = c.stats();
    expect(s.deltasReceived).toBe(2000);
    expect(s.deltasReceived / s.deltasEmitted).toBeGreaterThanOrEqual(10);
    expect(out.map((e) => (e as { delta: string }).delta).join('')).toBe(expected);
  });
});
