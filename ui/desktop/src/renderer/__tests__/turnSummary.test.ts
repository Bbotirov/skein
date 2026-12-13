import { describe, expect, it } from 'vitest';
import { computeTurnSummary } from '../components/transcript/TurnSummary';
import { reduceStreamEventOnMessages } from '../store/sessionStore';
import type { TranscriptMessage } from '../../shared/chat';

describe('A1 turn metrics and summary', () => {
  it('captures modelId, firstTokenAt, retryCount, and finishedAt during streaming', () => {
    let msgs: TranscriptMessage[] = [];
    msgs = reduceStreamEventOnMessages(
      msgs,
      { type: 'run_start', sessionId: 's1', runId: 'r1', messageId: 'm1' },
      { modelId: 'nvidia/llama-3' },
    );
    expect(msgs[0].metrics?.modelId).toBe('nvidia/llama-3');
    expect(msgs[0].metrics?.firstTokenAt).toBeUndefined();

    msgs = reduceStreamEventOnMessages(msgs, {
      type: 'notice',
      sessionId: 's1',
      runId: 'r1',
      messageId: 'm1',
      kind: 'retry',
      text: 'Retrying 1/3',
    });
    msgs = reduceStreamEventOnMessages(msgs, {
      type: 'tool_start',
      sessionId: 's1',
      runId: 'r1',
      messageId: 'm1',
      groupId: 'g1',
      tool: { id: 't1', name: 'Read', summary: 'README.md', status: 'running' },
    });
    expect(typeof msgs[0].metrics?.firstTokenAt).toBe('number');

    msgs = reduceStreamEventOnMessages(msgs, {
      type: 'tool_end',
      sessionId: 's1',
      runId: 'r1',
      messageId: 'm1',
      groupId: 'g1',
      toolId: 't1',
      status: 'done',
      durationMs: 42,
    });
    msgs = reduceStreamEventOnMessages(msgs, {
      type: 'done',
      sessionId: 's1',
      runId: 'r1',
      messageId: 'm1',
      usage: { inputTokens: 120, outputTokens: 35 },
    });

    const summary = computeTurnSummary(msgs[0]);
    expect(summary.inputTokens).toBe(120);
    expect(summary.outputTokens).toBe(35);
    expect(summary.toolDurationMs).toBe(42);
    expect(summary.toolCount).toBe(1);
    expect(summary.retryCount).toBe(1);
    expect(summary.ttfbMs).toBeGreaterThanOrEqual(0);
    expect(typeof msgs[0].metrics?.finishedAt).toBe('number');
  });

  it('sums tool durations across multiple tool_group blocks', () => {
    const msg: TranscriptMessage = {
      id: 'm2',
      role: 'assistant',
      timestamp: '2026-12-13T00:00:00.000Z',
      status: 'done',
      blocks: [
        {
          type: 'tool_group',
          id: 'g1',
          status: 'done',
          startedAt: 1000,
          tools: [
            { id: 't1', name: 'Read', summary: 'a', status: 'done', durationMs: 15 },
            { id: 't2', name: 'Bash', summary: 'b', status: 'failed', durationMs: 85 },
          ],
        },
      ],
      metrics: { startedAt: 1000, firstTokenAt: 1250, finishedAt: 2000, retryCount: 0 },
    };
    expect(computeTurnSummary(msg)).toEqual({
      inputTokens: undefined,
      outputTokens: undefined,
      ttfbMs: 250,
      toolDurationMs: 100,
      toolCount: 2,
      retryCount: 0,
    });
  });
});
