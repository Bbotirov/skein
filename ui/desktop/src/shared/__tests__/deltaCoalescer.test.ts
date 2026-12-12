import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StreamEvent } from '../chat';
import { createDeltaCoalescer, MAIN_DELTA_WINDOW_MS } from '../deltaCoalescer';

const delta = (delta: string, messageId = 'm1', sessionId = 's1', type: 'text_delta' | 'thinking_delta' = 'text_delta'): StreamEvent =>
  ({ type, sessionId, runId: 'r1', messageId, delta }) as StreamEvent;
const toolStart = (sessionId = 's1') => ({ type: 'tool_start', sessionId, runId: 'r1', messageId: 'm1', groupId: 'g', tool: { id: 't', name: 'x' } }) as unknown as StreamEvent;

function timerCoalescer() {
  const out: StreamEvent[] = [];
  const c = createDeltaCoalescer(
    (e) => out.push(e),
    (fn) => {
      const id = setTimeout(fn, MAIN_DELTA_WINDOW_MS);
      return () => clearTimeout(id);
    },
  );
  return { c, out };
}

afterEach(() => vi.useRealTimers());

describe('shared/deltaCoalescer', () => {
  it('joins deltas inside the window into one event', () => {
    vi.useFakeTimers();
    const { c, out } = timerCoalescer();
    c.push(delta('Hel'));
    c.push(delta('lo'));
    expect(out).toEqual([]);
    vi.advanceTimersByTime(MAIN_DELTA_WINDOW_MS);
    expect(out).toHaveLength(1);
    expect((out[0] as { delta: string }).delta).toBe('Hello');
  });

  it('flushes before a tool event so the order is kept', () => {
    vi.useFakeTimers();
    const { c, out } = timerCoalescer();
    c.push(delta('before '));
    c.push(toolStart());
    c.push(delta('after'));
    vi.advanceTimersByTime(MAIN_DELTA_WINDOW_MS);
    expect(out.map((e) => e.type)).toEqual(['text_delta', 'tool_start', 'text_delta']);
    expect((out[0] as { delta: string }).delta).toBe('before ');
  });

  it('does not join text with thinking or another message, keeps sessions apart', () => {
    vi.useFakeTimers();
    const { c, out } = timerCoalescer();
    c.push(delta('a', 'm1', 's1', 'thinking_delta'));
    c.push(delta('b', 'm1', 's1', 'text_delta'));
    c.push(delta('x', 'm9', 's2'));
    c.push(toolStart('s2'));
    vi.advanceTimersByTime(MAIN_DELTA_WINDOW_MS);
    expect(out.map((e) => `${e.type}:${(e as { delta?: string }).delta ?? ''}`)).toEqual(['thinking_delta:a', 'text_delta:x', 'tool_start:', 'text_delta:b']);
  });

  it('2000 deltas streamed every 2 ms reach the renderer as ≥10× fewer IPC messages, text intact', () => {
    vi.useFakeTimers();
    const { c, out } = timerCoalescer();
    let expected = '';
    for (let i = 0; i < 2000; i++) {
      const d = `t${i} `;
      expected += d;
      c.push(delta(d));
      vi.advanceTimersByTime(2);
    }
    c.flushAll();
    const s = c.stats();
    expect(s.deltasReceived).toBe(2000);
    expect(s.deltasReceived / s.deltasEmitted).toBeGreaterThanOrEqual(10);
    expect(out.map((e) => (e as { delta: string }).delta).join('')).toBe(expected);
  });
});
