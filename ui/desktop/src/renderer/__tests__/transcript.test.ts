import { describe, expect, it } from 'vitest';
import { marked } from 'marked';
import { reduceStreamEventOnMessages, useSessionStore } from '../store/sessionStore';
import { normalizeLanguage } from '../components/transcript/shikiSingleton';
import type { TranscriptMessage } from '../../shared/chat';

describe('Transcript stream reducer & 500+ message scalability', () => {
  it('accumulates thinking, tool_group failures, and text deltas cleanly', () => {
    let msgs: TranscriptMessage[] = [];
    msgs = reduceStreamEventOnMessages(msgs, {
      type: 'run_start',
      sessionId: 's1',
      runId: 'r1',
      messageId: 'm1',
    });
    msgs = reduceStreamEventOnMessages(msgs, {
      type: 'thinking_start',
      sessionId: 's1',
      runId: 'r1',
      messageId: 'm1',
      phrase: 'Analyzing…',
    });
    msgs = reduceStreamEventOnMessages(msgs, {
      type: 'tool_start',
      sessionId: 's1',
      runId: 'r1',
      messageId: 'm1',
      groupId: 'g1',
      tool: { id: 't1', name: 'Bash', summary: 'npm test', status: 'running' },
    });
    msgs = reduceStreamEventOnMessages(msgs, {
      type: 'tool_end',
      sessionId: 's1',
      runId: 'r1',
      messageId: 'm1',
      groupId: 'g1',
      toolId: 't1',
      status: 'failed',
      error: 'exit 1',
    });
    msgs = reduceStreamEventOnMessages(msgs, {
      type: 'text_delta',
      sessionId: 's1',
      runId: 'r1',
      messageId: 'm1',
      delta: 'Done with ',
    });
    msgs = reduceStreamEventOnMessages(msgs, {
      type: 'text_delta',
      sessionId: 's1',
      runId: 'r1',
      messageId: 'm1',
      delta: '`1` error.',
    });
    msgs = reduceStreamEventOnMessages(msgs, {
      type: 'done',
      sessionId: 's1',
      runId: 'r1',
      messageId: 'm1',
      usage: { inputTokens: 1000, outputTokens: 200 },
    });

    expect(msgs).toHaveLength(1);
    expect(msgs[0].status).toBe('done');
    expect(msgs[0].blocks).toHaveLength(3);
    const tg = msgs[0].blocks[1];
    expect(tg.type).toBe('tool_group');
    if (tg.type === 'tool_group') {
      expect(tg.tools[0].status).toBe('failed');
    }
    const txt = msgs[0].blocks[2];
    expect(txt.type).toBe('text');
    if (txt.type === 'text') {
      expect(txt.text).toBe('Done with `1` error.');
    }
  });

  it('handles 550 transcript messages in store cleanly', async () => {
    const store = useSessionStore.getState();
    const task = await store.createTask('Large transcript benchmark', { skipSend: true });
    const bulk: TranscriptMessage[] = Array.from({ length: 550 }).map((_, i) => ({
      id: `bulk-${i}`,
      role: i % 2 === 0 ? 'user' : 'assistant',
      timestamp: '2026-12-08T00:00:00.000Z',
      blocks: [{ type: 'text', text: `Message #${i} with \`code\` and $x_${i}$` }],
    }));

    store.seedMessagesForTest(task.id, bulk);
    const updated = useSessionStore.getState().tasks.find((t) => t.id === task.id);
    expect(updated?.messages).toHaveLength(550);
  });

  it('normalizes Shiki code fence aliases', () => {
    expect(normalizeLanguage('ts')).toBe('typescript');
    expect(normalizeLanguage('sh')).toBe('bash');
    expect(normalizeLanguage('ps1')).toBe('powershell');
    expect(normalizeLanguage('unknown-lang')).toBe('text');
  });

  it('tokenizes inline math with underscores before emphasis', () => {
    marked.use({
      extensions: [
        {
          name: 'inlineMath',
          level: 'inline',
          start(src: string) {
            const idx = src.indexOf('$');
            return idx === -1 ? undefined : idx;
          },
          tokenizer(src: string) {
            const match = /^\$(?!\$)([^\n$]+?)\$/.exec(src);
            if (!match) return undefined;
            return { type: 'inlineMath', raw: match[0], text: match[1].trim() };
          },
        },
      ],
    });
    const tokens = marked.lexer('Formula: $U = \\frac{a_1}{b_2}$ ok');
    const para = tokens[0];
    expect(para.type).toBe('paragraph');
    if (para.type === 'paragraph') {
      expect(para.tokens?.some((t) => t.type === 'inlineMath')).toBe(true);
    }
  });

  it('S24: a reply that streams after a renderer reload (run_start missed) opens its own message', () => {
    const history: TranscriptMessage[] = [{ id: 'u1', role: 'user', timestamp: '2026-12-13T00:00:00Z', blocks: [{ type: 'text', text: 'hi' }] } as TranscriptMessage];
    expect(reduceStreamEventOnMessages(history, { type: 'usage', sessionId: 's1', runId: 'r1', messageId: 'm9', usage: { inputTokens: 1, outputTokens: 1 } as never })).toBe(history);
    let msgs = reduceStreamEventOnMessages(history, { type: 'text_delta', sessionId: 's1', runId: 'r1', messageId: 'm9', delta: 'after reload' });
    msgs = reduceStreamEventOnMessages(msgs, { type: 'text_delta', sessionId: 's1', runId: 'r1', messageId: 'm9', delta: ' done' });
    expect(msgs).toHaveLength(2);
    expect(msgs[1].id).toBe('m9');
    expect(JSON.stringify(msgs[1].blocks)).toContain('after reload done');
  });
});
