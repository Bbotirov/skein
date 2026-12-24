// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  buildHistoryMessages,
  runAgentLoop,
  type AgentChatEvent,
} from '../../../resources/browser-companion/extension/agentCore.mjs';

const CONFIG = { provider: 'openai' as const, baseUrl: 'http://127.0.0.1:9999/v1', model: 'mock-model', apiKey: 'sk-test-secret-123456' };
const ANTHROPIC = { provider: 'anthropic' as const, baseUrl: 'https://api.anthropic.com', model: 'claude-test', apiKey: 'sk-ant-secret-123456' };
const NO_WAIT = [1, 1];

interface RequestBody {
  messages: Array<{ role: string; content?: unknown; reasoning_content?: string }>;
  cache_control?: unknown;
}

function chunk(delta: Record<string, unknown>, finishReason?: string): string {
  return `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finishReason ?? null }] })}\n\n`;
}

function toolCall(name: string, args: string, id = 'call_1', index = 0) {
  return { index, id, type: 'function', function: { name, arguments: args } };
}

function sse(...parts: string[]): Response {
  return new Response(parts.join(''), { headers: { 'Content-Type': 'text/event-stream' } });
}

function answer(text: string): Response {
  return sse(chunk({ content: text }, 'stop'), 'data: [DONE]\n\n');
}

function providerFailure(status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ error: { message: 'busy' } }), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

function setup(responses: Array<() => Response>) {
  const bodies: RequestBody[] = [];
  const events: AgentChatEvent[] = [];
  const queue = [...responses];
  const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)) as RequestBody);
    const next = queue.shift();
    if (!next) throw new Error('Unexpected fetch call');
    return next();
  });
  const run = (extra: Partial<Parameters<typeof runAgentLoop>[0]> = {}) =>
    runAgentLoop({
      config: CONFIG,
      prompt: 'hello',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      onEvent: (event) => events.push(event),
      retryDelaysMs: NO_WAIT,
      ...extra,
    });
  return { bodies, events, fetchImpl, run };
}

const types = (events: AgentChatEvent[]) => events.map((event) => event.type);

describe('conversation memory', () => {
  it('sends earlier turns between the system prompt and the new message', async () => {
    const { bodies, run } = setup([() => answer('ok')]);
    await run({ history: [{ role: 'user', content: 'My name is Ann' }, { role: 'assistant', content: 'Hi Ann' }] });
    expect(bodies[0].messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(bodies[0].messages[1].content).toBe('My name is Ann');
    expect(String(bodies[0].messages[3].content)).toMatch(/\[User\]\nhello$/);
  });

  it('keeps strict alternation when a turn was stopped or the list starts with an answer', () => {
    expect(
      buildHistoryMessages([
        { role: 'assistant', content: 'orphan' },
        { role: 'user', content: 'one' },
        { role: 'user', content: 'two' },
        { role: 'system', content: 'ignored' },
        { role: 'assistant', content: 'answer' },
      ]),
    ).toEqual([
      { role: 'user', content: 'one' },
      { role: 'assistant', content: '(stopped before answering)' },
      { role: 'user', content: 'two' },
      { role: 'assistant', content: 'answer' },
    ]);
  });

  it('keeps more than six short turns in the current chat', () => {
    const history = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: String(i) }));
    expect(buildHistoryMessages(history)).toEqual(history);
  });

  it('drops the oldest turns once the limits are reached', () => {
    const long = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `${i} ${'x'.repeat(5000)}` }));
    const kept = buildHistoryMessages(long);
    expect(kept[0].role).toBe('user');
    expect(kept[kept.length - 1].content.startsWith('29 ')).toBe(true);
    expect(kept.reduce((sum, m) => sum + m.content.length, 0)).toBeLessThanOrEqual(24000);
  });
});

describe('retries', () => {
  it('recovers from temporary provider failures', async () => {
    const { events, run } = setup([() => providerFailure(503), () => providerFailure(429), () => answer('done')]);
    expect(await run()).toEqual({ ok: true, text: 'done' });
    expect(types(events)).toEqual(['accepted', 'started', 'retry', 'retry', 'delta', 'done']);
  });

  it('does not repeat a rejected key or a wait that is too long', async () => {
    const rejected = setup([() => providerFailure(401)]);
    expect((await rejected.run()).ok).toBe(false);
    expect(rejected.fetchImpl).toHaveBeenCalledTimes(1);
    const limited = setup([() => providerFailure(429, { 'Retry-After': '3600' })]);
    expect((await limited.run()).error).toMatch(/429/);
    expect(limited.fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('stops during the pause between attempts', async () => {
    const controller = new AbortController();
    const { fetchImpl, run } = setup([() => providerFailure(503)]);
    const turn = run({ signal: controller.signal, retryDelaysMs: [60000] });
    setTimeout(() => controller.abort(), 20);
    expect(await turn).toEqual({ ok: false, aborted: true });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('unfinished answers are never reported as done', () => {
  it('reports a connection that ended in the middle of the text', async () => {
    const { events, fetchImpl, run } = setup([() => sse(chunk({ content: 'The price is' }))]);
    expect((await run()).error).toMatch(/ended before the answer finished/);
    expect(types(events)).not.toContain('done');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('does not run a tool call from a broken stream, and repeats the request', async () => {
    const executeTool = vi.fn();
    const { run } = setup([() => sse(chunk({ tool_calls: [toolCall('connector_snapshot', '{}')] })), () => answer('fine')]);
    expect(await run({ executeTool })).toEqual({ ok: true, text: 'fine' });
    expect(executeTool).not.toHaveBeenCalled();
  });

  it('reports an answer cut by the length limit and an answer that stays empty', async () => {
    const cut = setup([() => sse(chunk({ content: 'Part' }, 'length'), 'data: [DONE]\n\n')]);
    expect((await cut.run()).error).toMatch(/cut off/);
    const empty = setup([() => answer(''), () => answer(''), () => answer('')]);
    expect((await empty.run()).error).toMatch(/empty answer/);
    expect(empty.fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('refuses only the last call when the output limit cut a list of calls', async () => {
    const executeTool = vi.fn(async () => ({ ok: true, text: 'fine' }));
    const { bodies, run } = setup([
      () =>
        sse(
          chunk({ tool_calls: [toolCall('connector_snapshot', '{}', 'a', 0), toolCall('connector_click', '{}', 'b', 1)] }, 'length'),
          'data: [DONE]\n\n',
        ),
      () => answer('ok'),
    ]);
    await run({ executeTool });
    expect(executeTool).toHaveBeenCalledTimes(1);
    expect(String(bodies[1].messages[bodies[1].messages.length - 1].content)).toMatch(/cut off/);
  });
});

describe('long and thinking turns', () => {
  it('measures silence rather than total time', async () => {
    const slow = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          async start(controller) {
            for (let i = 0; i < 6; i += 1) {
              await new Promise((resolve) => setTimeout(resolve, 60));
              controller.enqueue(new TextEncoder().encode(chunk({ content: 'x' }, i === 5 ? 'stop' : undefined)));
            }
            controller.close();
          },
        }),
        { headers: { 'Content-Type': 'text/event-stream' } },
      );
    const { run } = setup([slow]);
    expect(await run({ timeoutMs: 250 })).toEqual({ ok: true, text: 'xxxxxx' });
  });

  it('returns the model its own reasoning together with the tool result', async () => {
    const { bodies, events, run } = setup([
      () => sse(chunk({ reasoning_content: 'look ' }), chunk({ reasoning_content: 'first' }), chunk({ tool_calls: [toolCall('connector_snapshot', '{}')] }, 'tool_calls')),
      () => answer('ok'),
    ]);
    await run({ executeTool: async () => ({ ok: true, text: 'page' }) });
    expect(bodies[1].messages[2].reasoning_content).toBe('look first');
    expect(types(events).filter((type) => type === 'thinking')).toHaveLength(1);
  });

  it('shortens old page dumps only after the budget is exceeded', async () => {
    const steps = 6;
    const { bodies, run } = setup([
      ...Array.from({ length: steps }, (_, i) => () => sse(chunk({ tool_calls: [toolCall('connector_snapshot', '{}', `c${i}`)] }, 'tool_calls'))),
      () => answer('ok'),
    ]);
    // Distinct pages of equal size exercise compaction without triggering loop recovery.
    let page = 0;
    await run({ executeTool: async () => ({ ok: true, text: String(++page).padEnd(40000, 'p') }) });
    const sizes = (body: RequestBody) => body.messages.filter((m) => m.role === 'tool').map((m) => String(m.content).length);
    expect(sizes(bodies[4])).toEqual([40000, 40000, 40000, 40000]);
    const after = sizes(bodies[5]);
    expect(after.slice(-3)).toEqual([40000, 40000, 40000]);
    expect(after.slice(0, 2).every((size) => size < 1500)).toBe(true);
  });

  it('asks for prompt caching only at the Anthropic API itself', async () => {
    const reply = () =>
      new Response(JSON.stringify({ content: [{ type: 'text', text: 'hi' }], stop_reason: 'end_turn' }), { headers: { 'Content-Type': 'application/json' } });
    const direct = setup([reply]);
    await direct.run({ config: ANTHROPIC });
    expect(direct.bodies[0].cache_control).toEqual({ type: 'ephemeral' });
    const proxy = setup([reply]);
    await proxy.run({ config: { ...ANTHROPIC, baseUrl: 'https://proxy.example.com' } });
    expect(proxy.bodies[0].cache_control).toBeUndefined();
  });
});
