import { describe, expect, it } from 'vitest';
import type { StreamEvent, TranscriptMessage } from '../../shared/chat';
import { isOpenFence } from '../components/transcript/MarkdownContent';
import { reduceStreamEventOnMessages } from '../store/sessionStore';

describe('S20-H streaming', () => {
  it('detects an unclosed code fence', () => {
    expect(isOpenFence('```ts\nconst a = 1;')).toBe(true);
    expect(isOpenFence('```ts')).toBe(true);
    expect(isOpenFence('```ts\nconst a = 1;\n```')).toBe(false);
    expect(isOpenFence('~~~\nx\n~~~\n')).toBe(false);
    expect(isOpenFence('````md\n```\ninner\n```')).toBe(true);
    expect(isOpenFence('    indented code')).toBe(false);
  });

  it('2000 deltas into a 500-message task: p95 reduce time stays far under a frame', () => {
    let messages: TranscriptMessage[] = Array.from({ length: 500 }, (_, i) => ({
      id: `m${i}`,
      role: i % 2 ? 'assistant' : 'user',
      blocks: [{ type: 'text', text: `message ${i} `.repeat(20) }],
      timestamp: new Date(0).toISOString(),
      status: 'done',
    }));
    const start: StreamEvent = { type: 'run_start', sessionId: 's', runId: 'r', messageId: 'live' } as unknown as StreamEvent;
    messages = reduceStreamEventOnMessages(messages, start);
    const times: number[] = [];
    for (let i = 0; i < 2000; i++) {
      const ev = { type: 'text_delta', sessionId: 's', runId: 'r', messageId: 'live', delta: `tok${i} ` } as StreamEvent;
      const t0 = performance.now();
      messages = reduceStreamEventOnMessages(messages, ev);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const p95 = times[Math.floor(times.length * 0.95)];
    expect(p95).toBeLessThan(50);
    const live = messages.find((m) => m.id === 'live');
    const text = live?.blocks.map((b) => (b.type === 'text' ? b.text : '')).join('') ?? '';
    expect(text.startsWith('tok0 tok1 ')).toBe(true);
    expect(text.endsWith('tok1999 ')).toBe(true);
  });
});
