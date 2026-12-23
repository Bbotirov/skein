import { describe, expect, it } from 'vitest';
import {
  containsRawToolMarkup,
  createSseDsmlGuard,
  filterStreamTextChunk,
  responseJsonHasRawToolMarkup,
} from '../dsmlGuard';

const FW = '\uFF5C'; // ｜

function sseChunk(delta: Record<string, unknown>, finishReason: string | null = null, index = 0): string {
  return `data: ${JSON.stringify({
    id: 'chatcmpl-1',
    object: 'chat.completion.chunk',
    choices: [{ index, delta, finish_reason: finishReason }],
  })}\n\n`;
}

function collectContent(sseChunks: string[]): string {
  let out = '';
  for (const chunk of sseChunks) {
    for (const line of chunk.split('\n')) {
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      const obj = JSON.parse(payload) as { choices?: Array<{ delta?: { content?: string } }> };
      const c = obj.choices?.[0]?.delta?.content;
      if (typeof c === 'string') out += c;
    }
  }
  return out;
}

describe('DSML guard', () => {
  it('detects fullwidth DSML, ASCII DSML, and known leaked tool tokens', () => {
    expect(containsRawToolMarkup(`<${FW}DSML${FW}function_calls>`)).toBe(true);
    expect(containsRawToolMarkup(`</${FW}DSML${FW}invoke>`)).toBe(true);
    expect(containsRawToolMarkup('<|DSML|function_calls>')).toBe(true);
    expect(containsRawToolMarkup('</|DSML|function_calls>')).toBe(true);
    expect(containsRawToolMarkup('<|tool_calls_section_begin|>')).toBe(true);
    expect(containsRawToolMarkup('<|tool_call_begin|>')).toBe(true);
    expect(containsRawToolMarkup('<invoke name="developer__shell">')).toBe(true);
  });

  it('allows normal text, HTML, markdown, and math comparisons', () => {
    expect(containsRawToolMarkup('Привет! Чем могу помочь?')).toBe(false);
    expect(containsRawToolMarkup('DSML — это формат текстовой разметки вызовов инструментов.')).toBe(false);
    expect(containsRawToolMarkup('Пример команды: `dir /b` или `Get-ChildItem`.')).toBe(false);
    expect(containsRawToolMarkup('<div>hello</div> and <p>world</p>')).toBe(false);
    expect(containsRawToolMarkup('If a < b && b > c then return true')).toBe(false);
    expect(containsRawToolMarkup('Generic List<string> in TypeScript')).toBe(false);
  });

  it('blocks non-streaming JSON responses with raw DSML in assistant text', () => {
    expect(
      responseJsonHasRawToolMarkup(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content: `Hi <${FW}DSML${FW}function_calls>` } }],
        }),
      ),
    ).toBe(true);
    expect(
      responseJsonHasRawToolMarkup(
        JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                reasoning_content: `<${FW}DSML${FW}function_calls>`,
                content: '120',
              },
            },
          ],
        }),
      ),
    ).toBe(false);
  });

  it('buffers split DSML prefixes across chunk boundaries without delaying normal text', () => {
    const clean = filterStreamTextChunk('', 'Обычный ответ без угловых скобок');
    expect(clean).toEqual({ emit: 'Обычный ответ без угловых скобок', pending: '', blocked: false });

    const s1 = filterStreamTextChunk('', `ok <${FW}DS`);
    expect(s1.blocked).toBe(false);
    expect(s1.emit).toBe('ok ');
    expect(s1.pending).toBe(`<${FW}DS`);

    const s2 = filterStreamTextChunk(s1.pending, `ML${FW}function_calls>`);
    expect(s2.blocked).toBe(true);
    expect(s2.emit).toBe('');
  });

  it('catches split DSML tags in SSE without leaking the tag text', () => {
    const guard = createSseDsmlGuard();
    const r1 = guard.push(sseChunk({ role: 'assistant', content: 'Привет ' }));
    expect(r1.blocked).toBe(false);
    const r2 = guard.push(sseChunk({ content: `<${FW}DS` }));
    expect(r2.blocked).toBe(false);
    const r3 = guard.push(sseChunk({ content: `ML${FW}function_calls><invoke name="developer__shell">` }));
    expect(r3.blocked).toBe(true);
    expect(collectContent([...r1.chunks, ...r2.chunks, ...r3.chunks])).toBe('Привет ');
  });

  it('passes reasoning_content, structured tool_calls, and normal HTML cleanly', () => {
    const guard = createSseDsmlGuard();
    const out: string[] = [];
    const r1 = guard.push(sseChunk({ reasoning_content: `Considering <${FW}DSML${FW}note>` }));
    const r2 = guard.push(
      sseChunk({ tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'developer__shell', arguments: '{}' } }] }, 'tool_calls'),
    );
    const r3 = guard.push(sseChunk({ content: '<div>ok</div> a < b' }));
    const r4 = guard.push('data: [DONE]\n\n');
    const r5 = guard.finish();
    expect([r1, r2, r3, r4, r5].every((r) => !r.blocked)).toBe(true);
    out.push(...r1.chunks, ...r2.chunks, ...r3.chunks, ...r4.chunks, ...r5.chunks);
    expect(out.join('')).toContain('reasoning_content');
    expect(out.join('')).toContain('tool_calls');
    expect(collectContent(out)).toBe('<div>ok</div> a < b');
  });

  it('passes reasoning_content then blocks subsequent DSML in content', () => {
    const guard = createSseDsmlGuard();
    const r1 = guard.push(sseChunk({ reasoning_content: 'thinking...' }));
    expect(r1.blocked).toBe(false);
    expect(r1.chunks.join('')).toContain('thinking...');
    const r2 = guard.push(sseChunk({ content: '<|DS' }));
    expect(r2.blocked).toBe(false);
    const r3 = guard.push(sseChunk({ content: 'ML|invoke name="developer__shell">' }));
    expect(r3.blocked).toBe(true);
    expect(collectContent([...r1.chunks, ...r2.chunks, ...r3.chunks])).toBe('');
  });
});
