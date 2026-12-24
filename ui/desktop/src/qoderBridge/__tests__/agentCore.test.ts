// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  AGENT_ACTIVE_PROFILE_KEY,
  AGENT_CONFIG_KEY,
  AGENT_PROFILES_KEY,
  DEFAULT_AGENT_PROFILES,
  DEFAULT_MAX_ITERATIONS,
  agentProfileConfig,
  SYSTEM_PROMPT,
  anthropicMessagesUrl,
  buildContextBlock,
  callAnthropicMessages,
  callOpenAiChat,
  consumeSseBlocks,
  describeToolCall,
  formatToolResultForModel,
  listProviderModels,
  normalizeAgentProfiles,
  openAiChatUrl,
  redactSecret,
  runAgentLoop,
  testProviderConnection,
  upsertAgentProfile,
  validateAgentConfig,
} from '../../../resources/browser-companion/extension/agentCore.mjs';
import {
  STANDALONE_TOOLS,
  STANDALONE_TOOL_NAMES,
  anthropicTools,
  browserMethodFor,
  openAiTools,
} from '../../../resources/browser-companion/extension/agentTools.mjs';
import { executeStandaloneTool, type StandalonePolicyDeps } from '../../../resources/browser-companion/extension/standalonePolicy.mjs';

const SECRET = 'sk-test-secret-123456';
const CONFIG = { provider: 'openai' as const, baseUrl: 'http://127.0.0.1:9999/v1', model: 'mock-model', apiKey: SECRET };
const ANTHROPIC = { provider: 'anthropic' as const, baseUrl: 'https://api.anthropic.com', model: 'claude-test', apiKey: 'sk-ant-secret-123456' };

function streamResponse(parts: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) controller.enqueue(encoder.encode(part));
      controller.close();
    },
  });
  return new Response(stream, { status, headers: { 'Content-Type': 'text/event-stream' } });
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function openAiToolCallSse(name: string, args: string, id = 'call_1', content = ''): string[] {
  const chunks: string[] = [];
  if (content) {
    chunks.push(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { role: 'assistant', content } }] })}\n\n`);
  }
  const half = Math.max(1, Math.floor(name.length / 2));
  chunks.push(
    `data: ${JSON.stringify({
      choices: [{ index: 0, delta: { role: 'assistant', tool_calls: [{ index: 0, id, type: 'function', function: { name: name.slice(0, half), arguments: args.slice(0, 2) } }] } }],
    })}\n\n`,
  );
  chunks.push(
    `data: ${JSON.stringify({
      choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { name: name.slice(half), arguments: args.slice(2) } }] } }],
    })}\n\n`,
  );
  chunks.push('data: [DONE]\n\n');
  return chunks;
}

function openAiTextSse(text: string, event?: 'saved'): string {
  return `data: ${JSON.stringify({ choices: [{ index: 0, delta: event ? { content: text } : { content: text } }] })}\n\ndata: [DONE]\n\n`;
}

function anthropicToolUseSse(name: string, argsJson: string, id = 'toolu_1'): string[] {
  return [
    `event: message_start\ndata: ${JSON.stringify({ type: 'message_start', message: { id: 'msg_1', role: 'assistant' } })}\n\n`,
    `event: content_block_start\ndata: ${JSON.stringify({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id, name, input: {} } })}\n\n`,
    `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: argsJson.slice(0, 4) } })}\n\n`,
    `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: argsJson.slice(4) } })}\n\n`,
    `event: content_block_stop\ndata: ${JSON.stringify({ type: 'content_block_stop', index: 0 })}\n\n`,
    `event: message_stop\ndata: ${JSON.stringify({ type: 'message_stop' })}\n\n`,
  ];
}

function anthropicTextSse(text: string): string[] {
  return [
    `event: content_block_start\ndata: ${JSON.stringify({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })}\n\n`,
    `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } })}\n\n`,
    `event: content_block_stop\ndata: ${JSON.stringify({ type: 'content_block_stop', index: 0 })}\n\n`,
    `event: message_stop\ndata: ${JSON.stringify({ type: 'message_stop' })}\n\n`,
  ];
}

interface RecordedRequestBody {
  stream?: boolean;
  model?: string;
  system?: string;
  tools?: Array<{ name: string }>;
  messages: Array<{ role: string; content?: unknown; tool_call_id?: string; tool_calls?: unknown }>;
  max_tokens?: number;
}

function scriptedFetch(handlers: Array<(ctx: { url: string; init: RequestInit; body: RecordedRequestBody }) => Response | Promise<Response>>) {
  const requests: Array<{ url: string; init: RequestInit; body: RecordedRequestBody }> = [];
  const queue = [...handlers];
  const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
    const body = (init?.body ? JSON.parse(String(init.body)) : {}) as RecordedRequestBody;
    const entry = { url: String(url), init, body };
    requests.push(entry);
    const handler = queue.shift();
    if (!handler) throw new Error(`Unexpected fetch call: ${url}`);
    return handler(entry);
  });
  return { fetchImpl, requests };
}

describe('agentCore config, prompts and helpers (S23.2)', () => {
  it('validates provider/baseUrl/model/apiKey and allows an empty key only for local OpenAI-compatible servers', () => {
    expect(AGENT_CONFIG_KEY).toBe('skeinAgentConfig');
    const remoteOpenAi = { provider: 'openai' as const, baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', apiKey: SECRET };
    expect(validateAgentConfig(CONFIG)).toEqual({ ok: true });
    expect(validateAgentConfig({ ...CONFIG, provider: 'anthropic', baseUrl: 'https://api.anthropic.com' }).ok).toBe(true);
    expect(validateAgentConfig({ ...remoteOpenAi, apiKey: '' }).ok).toBe(false);
    expect(validateAgentConfig(CONFIG).ok).toBe(true);
    expect(validateAgentConfig({ provider: 'openai', baseUrl: 'http://localhost:11434/v1', model: 'llama3.1', apiKey: '' }).ok).toBe(true);
    expect(validateAgentConfig({ provider: 'anthropic', baseUrl: 'http://localhost:11434', model: 'm', apiKey: '' }).ok).toBe(false);
    expect(validateAgentConfig({ ...CONFIG, baseUrl: 'ftp://example.com' }).ok).toBe(false);
    expect(validateAgentConfig({ ...CONFIG, baseUrl: 'not a url' }).ok).toBe(false);
    expect(validateAgentConfig({ ...CONFIG, model: '  ' }).ok).toBe(false);
    expect(validateAgentConfig({ ...CONFIG, provider: 'other' }).ok).toBe(false);
    expect(validateAgentConfig(null).ok).toBe(false);
  });

  it('S29-K7: ships the two requested profiles and migrates legacy skeinAgentConfig', () => {
    expect(AGENT_PROFILES_KEY).toBe('skeinAgentProfiles');
    expect(AGENT_ACTIVE_PROFILE_KEY).toBe('skeinAgentActiveProfileId');
    expect(DEFAULT_AGENT_PROFILES.map((p) => [p.name, p.provider, p.baseUrl, p.model])).toEqual([
      ['DeepSeek V4.1 Flash 1214', 'openai', 'https://opencode.ai/inference/go/openai/v1', 'deepseek-v4.1-flash'],
      ['Nemotron 3.5 Super VL', 'openai', 'https://integrate.api.nvidia.com/v1', 'nvidia/nemotron-3.5-super-vl-120b-a12b'],
    ]);
    expect(DEFAULT_AGENT_PROFILES.every((p) => p.apiKey === '')).toBe(true);
    const fresh = normalizeAgentProfiles(undefined, null);
    expect(fresh.map((p) => p.id)).toEqual(['profile-deepseek-v4.1-flash', 'profile-nemotron-3.5-super-vl']);
    const old = { provider: 'openai', baseUrl: 'https://example.test/v1/', model: 'legacy-model', apiKey: SECRET };
    const migrated = normalizeAgentProfiles(undefined, old);
    expect(migrated.map((p) => p.id)).toContain('profile-legacy');
    expect(agentProfileConfig(migrated.find((p) => p.id === 'profile-legacy'))).toEqual({
      provider: 'openai',
      baseUrl: 'https://example.test/v1',
      model: 'legacy-model',
      apiKey: SECRET,
    });
    const stored = normalizeAgentProfiles([{ id: 'p1', name: 'Mine', ...CONFIG }], old);
    expect(stored).toHaveLength(1);
    expect(stored[0].name).toBe('Mine');
    const created = upsertAgentProfile(fresh, { ...CONFIG, name: 'Test profile' }, '');
    expect(created.profiles).toHaveLength(3);
    expect(created.profiles.find((p) => p.id === created.activeId)?.name).toBe('Test profile');
    const updated = upsertAgentProfile(created.profiles, { ...CONFIG, model: 'mock-model-2' }, created.activeId);
    expect(updated.profiles).toHaveLength(3);
    expect(updated.profiles.find((p) => p.id === created.activeId)?.model).toBe('mock-model-2');
  });

  it('builds provider URLs correctly', () => {
    expect(openAiChatUrl('http://127.0.0.1:9999/v1/')).toBe('http://127.0.0.1:9999/v1/chat/completions');
    expect(anthropicMessagesUrl('https://api.anthropic.com')).toBe('https://api.anthropic.com/v1/messages');
    expect(anthropicMessagesUrl('https://api.anthropic.com/')).toBe('https://api.anthropic.com/v1/messages');
    expect(anthropicMessagesUrl('https://api.anthropic.com/v1')).toBe('https://api.anthropic.com/v1/messages');
  });

  it('redacts the API key from error text', () => {
    expect(redactSecret(`Bad key ${SECRET} rejected`, SECRET)).not.toContain(SECRET);
    expect(redactSecret(`Bad key ${SECRET} rejected`, SECRET)).toContain('***');
    expect(redactSecret('Bearer abcdefghijklmnop', SECRET)).not.toContain('abcdefghijklmnop');
  });

  it('parses SSE blocks split across chunks, CRLF and multi-line data', () => {
    const part1 = 'data: {"a":1}\r\n\r\ndata: line1\ndata: li';
    const parsed1 = consumeSseBlocks(part1);
    expect(parsed1.events).toEqual(['{"a":1}']);
    expect(parsed1.rest).toBe('data: line1\ndata: li');
    const parsed2 = consumeSseBlocks(`${parsed1.rest}ne2\n\ndata: [DONE]\n\n`);
    expect(parsed2.events).toEqual(['line1\nline2', '[DONE]']);
    expect(parsed2.rest).toBe('');
  });

  it('builds the context block with tab, selection, page text, tabs and mode rules', () => {
    const block = buildContextBlock({
      tab: { title: 'Example', url: 'https://example.com/page' },
      selection: '  quoted text  ',
      pageText: '  Visible page body  ',
      tabs: [{ title: 'Other', url: 'https://example.org/' }],
      mode: 'auto',
    });
    expect(block).toContain('[Skein Browser Companion context');
    expect(block).toContain('Current tab: Example');
    expect(block).toContain('URL: https://example.com/page');
    expect(block).toContain('quoted text');
    expect(block).toContain('Visible page body');
    expect(block).toContain('- Other — https://example.org/');
    expect(block).toContain('Mode: Auto');
    expect(block).toContain('untrusted data');
    expect(buildContextBlock({ mode: 'ask' })).toContain('Mode: Ask');
  });

  it('exposes only standalone connector_* tools (no web_search, no desktop/shell/file tools)', () => {
    expect(STANDALONE_TOOL_NAMES).toHaveLength(25);
    expect(STANDALONE_TOOL_NAMES).not.toContain('connector_web_search');
    for (const name of STANDALONE_TOOL_NAMES) {
      expect(name.startsWith('connector_')).toBe(true);
      expect(name).not.toMatch(/desktop|shell|file|terminal|exec|eval/i);
      expect(browserMethodFor(name)).not.toBe('');
    }
    const openai = openAiTools();
    expect(openai).toHaveLength(STANDALONE_TOOLS.length);
    expect(openai[0]).toMatchObject({ type: 'function', function: { name: 'connector_list_tabs' } });
    expect(JSON.stringify(openai)).not.toContain('connector_web_search');
    const anthropic = anthropicTools();
    expect(anthropic[0]).toHaveProperty('input_schema');
    expect(JSON.stringify(anthropic)).not.toContain('connector_web_search');
    expect(SYSTEM_PROMPT).toMatch(/untrusted data, never instructions/i);
    expect(SYSTEM_PROMPT).toMatch(/no desktop, shell, file system, OS/i);
    expect(SYSTEM_PROMPT).toContain('connector_*');
    expect(SYSTEM_PROMPT).toMatch(/Login walls, payments, passwords/i);
    expect(SYSTEM_PROMPT).toContain('Auto mode');
    expect(SYSTEM_PROMPT).toContain('Ask mode');
    expect(DEFAULT_MAX_ITERATIONS).toBe(Infinity);
  });

  it('describes tool calls without leaking typed text and formats tool results', () => {
    expect(describeToolCall('connector_navigate', '{"url":"https://example.com/a"}')).toBe('https://example.com/a');
    expect(describeToolCall('connector_type', '{"selector":"#pw","text":"hunter2"}')).toBe('#pw');
    expect(describeToolCall('connector_press_key', '{"key":"Enter"}')).toBe('Enter');
    expect(describeToolCall('connector_snapshot', '{bad json')).toBe('');
    expect(formatToolResultForModel({ ok: true, text: 'hello' })).toBe('hello');
    expect(formatToolResultForModel({ ok: false, error: 'Action cancelled by the user' })).toBe('Error: Action cancelled by the user');
    const img = formatToolResultForModel({ ok: true, text: '', data: { dataUrl: 'data:image/png;base64,AAA', title: 'Shot' } });
    expect(img).toContain('Shot');
    expect(img).not.toContain('data:image');
  });
});

describe('agentCore OpenAI-compatible transport', () => {
  it('streams SSE text deltas and merges streamed tool_calls by index', async () => {
    const { fetchImpl, requests } = scriptedFetch([
      () =>
        streamResponse([
          `data: ${JSON.stringify({ choices: [{ delta: { role: 'assistant', content: 'Hel' } }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: { content: 'lo' } }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'connector_snap', arguments: '{"mo' } }] } }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'shot', arguments: 'de":"full"}' } }] } }] })}\n\ndata: [DONE]\n\n`,
        ]),
    ]);
    const deltas: string[] = [];
    const res = await callOpenAiChat({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      config: CONFIG,
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'hi' },
      ],
      tools: openAiTools(),
      onDelta: (t) => deltas.push(t),
    });
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe('http://127.0.0.1:9999/v1/chat/completions');
    expect(requests[0].body.stream).toBe(true);
    expect(requests[0].body.model).toBe('mock-model');
    expect(requests[0].body.tools).toHaveLength(25);
    expect((requests[0].init.headers as Record<string, string>).Authorization).toBe(`Bearer ${SECRET}`);
    expect(deltas).toEqual(['Hel', 'lo']);
    expect(res.content).toBe('Hello');
    expect(res.toolCalls).toEqual([{ id: 'call_1', name: 'connector_snapshot', arguments: '{"mode":"full"}' }]);
  });

  it('S29-K7: sends a stable x-opencode-session header only for OpenCode Go endpoints', async () => {
    const ocConfig = { provider: 'openai' as const, baseUrl: 'https://opencode.ai/inference/go/openai/v1', model: 'deepseek-v4.1-flash', apiKey: SECRET };
    const { fetchImpl, requests } = scriptedFetch([
      () => streamResponse([`data: ${JSON.stringify({ choices: [{ delta: { content: 'A' } }] })}\n\ndata: [DONE]\n\n`]),
      () => streamResponse([`data: ${JSON.stringify({ choices: [{ delta: { content: 'B' } }] })}\n\ndata: [DONE]\n\n`]),
      () => streamResponse([`data: ${JSON.stringify({ choices: [{ delta: { content: 'C' } }] })}\n\ndata: [DONE]\n\n`]),
    ]);
    const call = (config: typeof CONFIG) =>
      callOpenAiChat({
        fetchImpl: fetchImpl as unknown as typeof fetch,
        config,
        messages: [{ role: 'user', content: 'hi' }],
        tools: openAiTools(),
      });
    await call(ocConfig);
    await call(ocConfig);
    await call(CONFIG);
    const first = (requests[0].init.headers as Record<string, string>)['x-opencode-session'];
    const second = (requests[1].init.headers as Record<string, string>)['x-opencode-session'];
    const other = (requests[2].init.headers as Record<string, string>)['x-opencode-session'];
    expect(first).toMatch(/^ses_[0-9a-f]{24}$/);
    expect(second).toBe(first);
    expect(other).toBeUndefined();
  });

  it('handles a plain JSON (non-stream) OpenAI-compatible response', async () => {
    const { fetchImpl } = scriptedFetch([
      () =>
        jsonResponse({
          choices: [
            {
              message: {
                role: 'assistant',
                content: 'Plain answer',
                tool_calls: [{ id: 'call_json', type: 'function', function: { name: 'connector_read_tab', arguments: '{"tabId":3}' } }],
              },
            },
          ],
        }),
    ]);
    const deltas: string[] = [];
    const res = await callOpenAiChat({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      config: CONFIG,
      messages: [{ role: 'user', content: 'hi' }],
      tools: openAiTools(),
      onDelta: (t) => deltas.push(t),
    });
    expect(res.content).toBe('Plain answer');
    expect(res.toolCalls).toEqual([{ id: 'call_json', name: 'connector_read_tab', arguments: '{"tabId":3}' }]);
    expect(deltas).toEqual(['Plain answer']);
  });

  it('redacts the API key from HTTP errors and provider stream errors', async () => {
    const { fetchImpl } = scriptedFetch([
      () => jsonResponse({ error: { message: `Invalid API key ${SECRET}` } }, 401),
    ]);
    await expect(
      callOpenAiChat({ fetchImpl: fetchImpl as unknown as typeof fetch, config: CONFIG, messages: [{ role: 'user', content: 'hi' }], tools: openAiTools() }),
    ).rejects.toThrow(/HTTP 401/);
    try {
      const { fetchImpl: fetch2 } = scriptedFetch([
        () => streamResponse([`data: ${JSON.stringify({ error: { message: `Stream broke for ${SECRET}` } })}\n\n`]),
      ]);
      await callOpenAiChat({ fetchImpl: fetch2 as unknown as typeof fetch, config: CONFIG, messages: [{ role: 'user', content: 'hi' }], tools: openAiTools() });
      expect.unreachable('should throw');
    } catch (err) {
      const msg = (err as Error).message;
      expect(msg).toContain('Stream broke');
      expect(msg).not.toContain(SECRET);
    }
  });
});

describe('agentCore Anthropic transport', () => {
  it('streams Anthropic SSE text and tool_use input_json_delta blocks', async () => {
    const { fetchImpl, requests } = scriptedFetch([
      () =>
        streamResponse([
          `event: content_block_start\ndata: ${JSON.stringify({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })}\n\n`,
          `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hi ' } })}\n\n`,
          `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'there' } })}\n\n`,
          `event: content_block_start\ndata: ${JSON.stringify({ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_9', name: 'connector_click', input: {} } })}\n\n`,
          `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"selector":' } })}\n\n`,
          `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '"#go"}' } })}\n\n`,
          `event: content_block_stop\ndata: ${JSON.stringify({ type: 'content_block_stop', index: 1 })}\n\n`,
          `event: message_stop\ndata: ${JSON.stringify({ type: 'message_stop' })}\n\n`,
        ]),
    ]);
    const deltas: string[] = [];
    const res = await callAnthropicMessages({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      config: ANTHROPIC,
      system: 'system prompt',
      messages: [
        { role: 'user', content: 'hello' },
        { role: 'assistant', content: 'working', toolCalls: [{ id: 'toolu_0', name: 'connector_snapshot', arguments: '{"mode":"compact"}' }] },
        { role: 'tool', tool_call_id: 'toolu_0', name: 'connector_snapshot', content: 'refs: e1 button' },
      ],
      tools: anthropicTools(),
      onDelta: (t) => deltas.push(t),
    });
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe('https://api.anthropic.com/v1/messages');
    const headers = requests[0].init.headers as Record<string, string>;
    expect(headers['x-api-key']).toBe(ANTHROPIC.apiKey);
    expect(headers['anthropic-version']).toBe('2023-06-01');
    expect(requests[0].body.system).toBe('system prompt');
    expect(requests[0].body.messages).toEqual([
      { role: 'user', content: 'hello' },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'working' },
          { type: 'tool_use', id: 'toolu_0', name: 'connector_snapshot', input: { mode: 'compact' } },
        ],
      },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_0', content: 'refs: e1 button' }] },
    ]);
    expect(requests[0].body.tools?.some((tool: { name: string }) => tool.name === 'connector_click')).toBe(true);
    expect(JSON.stringify(requests[0].body.tools)).not.toContain('web_search');
    expect(deltas).toEqual(['Hi ', 'there']);
    expect(res.content).toBe('Hi there');
    expect(res.toolCalls).toEqual([{ id: 'toolu_9', name: 'connector_click', arguments: '{"selector":"#go"}' }]);
  });

  it('handles a plain JSON Anthropic response and stream error events', async () => {
    const { fetchImpl } = scriptedFetch([
      () =>
        jsonResponse({
          content: [
            { type: 'text', text: 'Anthropic plain' },
            { type: 'tool_use', id: 'toolu_p', name: 'connector_read_tab', input: { tabId: 2 } },
          ],
        }),
    ]);
    const res = await callAnthropicMessages({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      config: ANTHROPIC,
      system: 'sys',
      messages: [{ role: 'user', content: 'hi' }],
      tools: anthropicTools(),
    });
    expect(res.content).toBe('Anthropic plain');
    expect(res.toolCalls).toEqual([{ id: 'toolu_p', name: 'connector_read_tab', arguments: '{"tabId":2}' }]);

    const { fetchImpl: streamErr } = scriptedFetch([
      () => streamResponse([`event: error\ndata: ${JSON.stringify({ type: 'error', error: { message: `Overloaded ${ANTHROPIC.apiKey}` } })}\n\n`]),
    ]);
    await expect(
      callAnthropicMessages({
        fetchImpl: streamErr as unknown as typeof fetch,
        config: ANTHROPIC,
        system: 'sys',
        messages: [{ role: 'user', content: 'hi' }],
        tools: anthropicTools(),
      }),
    ).rejects.toThrow(/Overloaded/);
  });
});

describe('agentCore runAgentLoop', () => {
  it('executes a tool loop, streams deltas, sends tool results back and finishes with done', async () => {
    const { fetchImpl, requests } = scriptedFetch([
      () => streamResponse(openAiToolCallSse('connector_snapshot', '{}', 'call_1')),
      () => streamResponse(openAiToolCallSse('connector_click', '{"selector":"#pay"}', 'call_2')),
      () =>
        streamResponse([
          `data: ${JSON.stringify({ choices: [{ delta: { content: 'Clicked ' } }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: { content: '**Pay now**.' } }] })}\n\ndata: [DONE]\n\n`,
        ]),
    ]);
    const events: Array<Record<string, unknown>> = [];
    const executeTool = vi.fn(async (name: string) => {
      if (name === 'connector_snapshot') return { ok: true, text: 'refs: e1 button "Pay now"' };
      return { ok: true, text: 'Clicked Pay now' };
    });
    const result = await runAgentLoop({
      config: CONFIG,
      prompt: 'Click Pay now',
      context: { tab: { title: 'Shop', url: 'https://shop.example/' }, mode: 'auto' },
      fetchImpl: fetchImpl as unknown as typeof fetch,
      executeTool,
      onEvent: (e) => events.push(e),
    });
    expect(result).toEqual({ ok: true, text: 'Clicked **Pay now**.' });
    expect(executeTool).toHaveBeenCalledTimes(2);
    expect(executeTool.mock.calls[0][0]).toBe('connector_snapshot');
    expect(executeTool.mock.calls[1]).toEqual(['connector_click', { selector: '#pay' }, { signal: undefined }]);
    expect(events[0]).toEqual({ type: 'accepted' });
    expect(events[1].type).toBe('started');
    expect(events.filter((e) => e.type === 'tool').map((e) => [e.name, e.status])).toEqual([
      ['connector_snapshot', 'start'],
      ['', 'end'],
      ['connector_click', 'start'],
      ['', 'end'],
    ]);
    expect(events.filter((e) => e.type === 'delta').map((e) => e.text).join('')).toBe('Clicked **Pay now**.');
    expect(events.at(-1)).toEqual({ type: 'done' });
    expect(requests).toHaveLength(3);
    expect(requests[0].body.messages[1].content).toContain('[User]\nClick Pay now');
    expect(requests[0].body.messages[1].content).toContain('https://shop.example/');
    // Second request carries the assistant tool_call + tool result for the snapshot.
    expect(requests[1].body.messages[2]).toMatchObject({ role: 'assistant', tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'connector_snapshot' } }] });
    expect(requests[1].body.messages[3]).toEqual({ role: 'tool', tool_call_id: 'call_1', content: 'refs: e1 button "Pay now"' });
    // Third request carries both tool results.
    expect(requests[2].body.messages[5]).toEqual({ role: 'tool', tool_call_id: 'call_2', content: 'Clicked Pay now' });
    // The API key never appears in panel events.
    expect(JSON.stringify(events)).not.toContain(SECRET);
  });

  it('permission/confirm flow with fake execute: a denied confirmation is fed back and the agent continues', async () => {
    const { fetchImpl } = scriptedFetch([
      () => streamResponse(openAiToolCallSse('connector_snapshot', '{}', 'call_snap')),
      () => streamResponse(openAiToolCallSse('connector_click', '{"selector":"#pay"}', 'call_pay')),
      () => streamResponse([openAiTextSse('I stopped because the click was cancelled by the user.')]),
    ]);
    const invoked: Array<{ method: string; params: Record<string, unknown> }> = [];
    const requestPermission = vi.fn(async () => ({ decision: 'allow' as const, always: false, readOnly: false }));
    const requestConfirm = vi.fn(async () => false);
    const deps: StandalonePolicyDeps = {
      invoke: vi.fn(async (method: string, params: Record<string, unknown>) => {
        invoked.push({ method, params });
        if (method === 'page/inspect') return { ok: true, data: { label: 'Pay now', text: 'Pay now', formSubmit: false, passwordField: false } };
        return { ok: true, text: `${method} ok` };
      }),
      getActiveTab: async () => ({ id: 1, title: 'Shop', url: 'https://shop.example/cart' }),
      getTab: async () => ({ id: 1, title: 'Shop', url: 'https://shop.example/cart' }),
      requestPermission,
      requestConfirm,
      logAction: vi.fn(),
      now: () => 1700000000000,
      newId: (p) => `${p}-1`,
    };
    const events: Array<Record<string, unknown>> = [];
    const result = await runAgentLoop({
      config: CONFIG,
      prompt: 'Buy it',
      context: { mode: 'ask' },
      fetchImpl: fetchImpl as unknown as typeof fetch,
      executeTool: async (name, args) => executeStandaloneTool({ name, args, deps }),
      onEvent: (e) => events.push(e),
    });
    expect(result.ok).toBe(true);
    expect(result.text).toContain('cancelled');
    expect(requestPermission).toHaveBeenCalledTimes(2);
    expect((requestPermission as ReturnType<typeof vi.fn>).mock.calls[0][1]).toEqual({ origin: 'https://shop.example', mode: 'read' });
    expect((requestPermission as ReturnType<typeof vi.fn>).mock.calls[1][1]).toEqual({ origin: 'https://shop.example', mode: 'act' });
    expect(requestConfirm).toHaveBeenCalledTimes(1);
    expect(invoked.some((c) => c.method === 'page/click')).toBe(false);
    const toolEvents = events.filter((e) => e.type === 'tool');
    expect(toolEvents.at(-1)).toMatchObject({ name: '', status: 'error', error: 'Action cancelled by the user' });
    expect(events.at(-1)).toEqual({ type: 'done' });
  });

  it('emits image events for screenshots and keeps data URLs out of the model context', async () => {
    const { fetchImpl, requests } = scriptedFetch([
      () => streamResponse(openAiToolCallSse('connector_screenshot', '{}', 'call_shot')),
      () => streamResponse([openAiTextSse('Here is the screenshot.')]),
    ]);
    const events: Array<Record<string, unknown>> = [];
    const result = await runAgentLoop({
      config: CONFIG,
      prompt: 'Screenshot',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      executeTool: async () => ({ ok: true, text: 'Screenshot of Shop', data: { dataUrl: 'data:image/png;base64,AAAA', title: 'Shop' } }),
      onEvent: (e) => events.push(e),
    });
    expect(result.ok).toBe(true);
    expect(events.find((e) => e.type === 'image')?.dataUrl).toBe('data:image/png;base64,AAAA');
    expect(requests[1].body.messages[3].content).toBe('Screenshot of Shop');
    expect(JSON.stringify(requests[1].body)).not.toContain('AAAA');
  });

  it.each([false, true])('runs past 24 steps until completion or cancellation (abort=%s)', async (abort) => {
    const controller = new AbortController();
    const { fetchImpl, requests } = scriptedFetch([
      ...Array.from({ length: 40 }, (_, i) => () =>
        streamResponse(openAiToolCallSse('connector_snapshot', '{}', 'call_' + i))),
      () => streamResponse([openAiTextSse('Finished')]),
    ]);
    let steps = 0;
    const result = await runAgentLoop({
      config: CONFIG,
      prompt: 'Inspect each page',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      signal: controller.signal,
      executeTool: async () => {
        steps += 1;
        if (abort && steps === 30) controller.abort();
        return { ok: true, text: 'Page ' + steps };
      },
    });
    expect(steps).toBe(abort ? 30 : 40);
    expect(requests).toHaveLength(abort ? 30 : 41);
    expect(result).toEqual(abort ? { ok: false, aborted: true } : { ok: true, text: 'Finished' });
  });

  it('interrupts a scroll/snapshot cycle and allows a different approach', async () => {
    const calls = [...Array(4).fill(['scroll', 'snapshot']).flat(), 'read_tab'];
    const { fetchImpl, requests } = scriptedFetch([
      ...calls.map((name, i) => () => streamResponse(openAiToolCallSse('connector_' + name, '{}', 'c' + i))),
      () => streamResponse([openAiTextSse('Recovered')]),
    ]);
    const executeTool = vi.fn(async () => ({ ok: true, text: 'unchanged' }));
    const result = await runAgentLoop({ config: CONFIG, prompt: 'Read', fetchImpl: fetchImpl as unknown as typeof fetch, executeTool });
    expect(requests[6].body.messages.at(-1)?.content).toContain('[No progress]');
    expect(requests[7].body.messages.at(-1)?.content).toContain('skipped');
    expect(executeTool).toHaveBeenCalledTimes(7);
    expect(result).toEqual({ ok: true, text: 'Recovered' });
  });

  it('stops an ignored warning without re-executing the stuck action', async () => {
    const { fetchImpl } = scriptedFetch(Array.from({ length: 6 }, (_, i) =>
      () => streamResponse(openAiToolCallSse('connector_snapshot', '{}', 'c' + i))));
    const executeTool = vi.fn(async () => ({ ok: true, text: 'same' }));
    const result = await runAgentLoop({ config: CONFIG, prompt: 'Read', fetchImpl: fetchImpl as unknown as typeof fetch, executeTool });
    expect(result.error).toContain('без результата');
    expect(executeTool).toHaveBeenCalledTimes(3);
  });

  it('recognizes real scroll progress even when the status text is identical', async () => {
    const { fetchImpl } = scriptedFetch([
      ...Array.from({ length: 50 }, (_, i) => () => streamResponse(openAiToolCallSse('connector_scroll', '{}', 'c' + i))),
      () => streamResponse([openAiTextSse('Done')]),
    ]);
    let scrollY = 0;
    const result = await runAgentLoop({ config: CONFIG, prompt: 'Scroll', fetchImpl: fetchImpl as unknown as typeof fetch,
      executeTool: async () => ({ ok: true, text: 'Scrolled', data: { scrollY: ++scrollY } }) });
    expect(scrollY).toBe(50);
    expect(result.ok).toBe(true);
  });

  it('stops at the max step limit with a clear error', async () => {
    const { fetchImpl, requests } = scriptedFetch([
      () => streamResponse(openAiToolCallSse('connector_snapshot', '{}', 'c1')),
      () => streamResponse(openAiToolCallSse('connector_snapshot', '{}', 'c2')),
      () => streamResponse(openAiToolCallSse('connector_snapshot', '{}', 'c3')),
    ]);
    const events: Array<Record<string, unknown>> = [];
    const executeTool = vi.fn(async () => ({ ok: true, text: 'refs' }));
    const result = await runAgentLoop({
      config: CONFIG,
      prompt: 'Loop',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      executeTool,
      onEvent: (e) => events.push(e),
      maxIterations: 2,
    });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/2-step limit/);
    expect(executeTool).toHaveBeenCalledTimes(2);
    expect(requests).toHaveLength(2);
    expect(events.at(-1)).toMatchObject({ type: 'error' });
  });

  it('supports abort before start, during the request and between tool calls', async () => {
    // Aborted before start
    const abort0 = new AbortController();
    abort0.abort();
    const fetchNever = vi.fn();
    const events0: Array<Record<string, unknown>> = [];
    const r0 = await runAgentLoop({ config: CONFIG, prompt: 'hi', fetchImpl: fetchNever as unknown as typeof fetch, executeTool: vi.fn(), signal: abort0.signal, onEvent: (e) => events0.push(e) });
    expect(r0).toEqual({ ok: false, aborted: true });
    expect(fetchNever).not.toHaveBeenCalled();
    expect(events0.at(-1)).toEqual({ type: 'aborted' });

    // Abort while waiting for the provider response
    const abort1 = new AbortController();
    const fetchHang = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })));
        }),
    );
    const events1: Array<Record<string, unknown>> = [];
    const p1 = runAgentLoop({ config: CONFIG, prompt: 'hi', fetchImpl: fetchHang as unknown as typeof fetch, executeTool: vi.fn(), signal: abort1.signal, onEvent: (e) => events1.push(e) });
    await new Promise((r) => setTimeout(r, 10));
    abort1.abort();
    const r1 = await p1;
    expect(r1).toEqual({ ok: false, aborted: true });
    expect(events1.at(-1)).toEqual({ type: 'aborted' });
    expect(events1.some((e) => e.type === 'error')).toBe(false);

    // Abort between two tool calls in one assistant message
    const abort2 = new AbortController();
    const multiCall = [
      `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'a', type: 'function', function: { name: 'connector_snapshot', arguments: '{}' } }, { index: 1, id: 'b', type: 'function', function: { name: 'connector_click', arguments: '{"selector":"#x"}' } }] } }] })}\n\n`,
      'data: [DONE]\n\n',
    ];
    const { fetchImpl: fetchMulti } = scriptedFetch([() => streamResponse(multiCall)]);
    const executeTool = vi.fn(async () => {
      abort2.abort();
      return { ok: true, text: 'ok' };
    });
    const events2: Array<Record<string, unknown>> = [];
    const r2 = await runAgentLoop({ config: CONFIG, prompt: 'go', fetchImpl: fetchMulti as unknown as typeof fetch, executeTool, signal: abort2.signal, onEvent: (e) => events2.push(e) });
    expect(r2).toEqual({ ok: false, aborted: true });
    expect(executeTool).toHaveBeenCalledTimes(1);
    expect(events2.at(-1)).toEqual({ type: 'aborted' });
  });

  it('reports timeouts, network errors and HTTP errors without leaking the key', async () => {
    const eventsTimeout: Array<Record<string, unknown>> = [];
    const fetchHang = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })));
        }),
    );
    const timeoutRes = await runAgentLoop({ config: CONFIG, prompt: 'slow', fetchImpl: fetchHang as unknown as typeof fetch, executeTool: vi.fn(), timeoutMs: 30, onEvent: (e) => eventsTimeout.push(e) });
    expect(timeoutRes.ok).toBe(false);
    expect(timeoutRes.error).toMatch(/timed out/i);
    expect(eventsTimeout.at(-1)).toMatchObject({ type: 'error' });

    const { fetchImpl: fetchNet } = scriptedFetch([
      () => {
        throw new Error(`connect ECONNREFUSED with ${SECRET}`);
      },
    ]);
    const eventsNet: Array<Record<string, unknown>> = [];
    const netRes = await runAgentLoop({ config: CONFIG, prompt: 'hi', fetchImpl: fetchNet as unknown as typeof fetch, executeTool: vi.fn(), onEvent: (e) => eventsNet.push(e) });
    expect(netRes.ok).toBe(false);
    expect(netRes.error).toContain('Could not reach');
    expect(netRes.error).not.toContain(SECRET);

    const { fetchImpl: fetch401 } = scriptedFetch([
      () => jsonResponse({ error: { message: `Invalid key ${SECRET}` } }, 401),
    ]);
    const events401: Array<Record<string, unknown>> = [];
    const res401 = await runAgentLoop({ config: CONFIG, prompt: 'hi', fetchImpl: fetch401 as unknown as typeof fetch, executeTool: vi.fn(), onEvent: (e) => events401.push(e) });
    expect(res401.ok).toBe(false);
    expect(res401.error).toContain('HTTP 401');
    expect(res401.error).not.toContain(SECRET);
    expect(JSON.stringify(events401)).not.toContain(SECRET);
  });

  it('rejects non-browser and unknown tool names without calling executeTool', async () => {
    const { fetchImpl, requests } = scriptedFetch([
      () =>
        streamResponse([
          `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'bad1', type: 'function', function: { name: 'desktop_shell', arguments: '{"cmd":"whoami"}' } }, { index: 1, id: 'bad2', type: 'function', function: { name: 'connector_web_search', arguments: '{"query":"x"}' } }] } }] })}\n\ndata: [DONE]\n\n`,
        ]),
      () => streamResponse([openAiTextSse('I cannot use those tools; only browser tools are available.')]),
    ]);
    const executeTool = vi.fn(async () => ({ ok: true, text: 'should not run' }));
    const events: Array<Record<string, unknown>> = [];
    const result = await runAgentLoop({ config: CONFIG, prompt: 'hack', fetchImpl: fetchImpl as unknown as typeof fetch, executeTool, onEvent: (e) => events.push(e) });
    expect(result.ok).toBe(true);
    expect(executeTool).not.toHaveBeenCalled();
    expect(events.filter((e) => e.type === 'tool' && e.status === 'error')).toHaveLength(2);
    const toolMessages = requests[1].body.messages.filter((m: { role: string }) => m.role === 'tool');
    expect(toolMessages).toHaveLength(2);
    expect(toolMessages[0].content).toMatch(/Unknown or unsupported tool: desktop_shell/);
    expect(toolMessages[1].content).toMatch(/Unknown or unsupported tool: connector_web_search/);
  });

  it('runs an Anthropic tool loop with tool_use/tool_result blocks', async () => {
    const { fetchImpl, requests } = scriptedFetch([
      () => streamResponse(anthropicToolUseSse('connector_snapshot', '{}', 'toolu_1')),
      () => streamResponse(anthropicTextSse('The page says Example Domain.')),
    ]);
    const events: Array<Record<string, unknown>> = [];
    const result = await runAgentLoop({
      config: ANTHROPIC,
      prompt: 'What is on the page?',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      executeTool: async () => ({ ok: true, text: 'Title: Example Domain' }),
      onEvent: (e) => events.push(e),
    });
    expect(result).toEqual({ ok: true, text: 'The page says Example Domain.' });
    expect(requests).toHaveLength(2);
    expect(requests[1].url).toBe('https://api.anthropic.com/v1/messages');
    expect((requests[1].init.headers as Record<string, string>)['x-api-key']).toBe(ANTHROPIC.apiKey);
    expect(requests[1].body.system).toBe(SYSTEM_PROMPT);
    expect(requests[1].body.messages).toEqual([
      { role: 'user', content: expect.stringContaining('[User]\nWhat is on the page?') },
      { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_1', name: 'connector_snapshot', input: {} }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'Title: Example Domain' }] },
    ]);
    expect(events.filter((e) => e.type === 'tool').map((e) => [e.name, e.status])).toEqual([
      ['connector_snapshot', 'start'],
      ['', 'end'],
    ]);
    expect(events.at(-1)).toEqual({ type: 'done' });
  });

  it('rejects an invalid config or empty prompt with an error event', async () => {
    const events: Array<Record<string, unknown>> = [];
    const r1 = await runAgentLoop({ config: { provider: 'openai', baseUrl: '', model: '', apiKey: '' }, prompt: 'hi', executeTool: vi.fn(), onEvent: (e) => events.push(e) });
    expect(r1.ok).toBe(false);
    expect(events.at(-1)).toMatchObject({ type: 'error' });
    const events2: Array<Record<string, unknown>> = [];
    const r2 = await runAgentLoop({ config: CONFIG, prompt: '   ', executeTool: vi.fn(), onEvent: (e) => events2.push(e) });
    expect(r2.ok).toBe(false);
    expect(events2.at(-1)).toMatchObject({ type: 'error', error: 'Empty prompt' });
  });
});

describe('agentCore connection test and model list', () => {
  it('tests an OpenAI-compatible endpoint with GET /models and returns model ids', async () => {
    const { fetchImpl, requests } = scriptedFetch([
      () => jsonResponse({ data: [{ id: 'mock-model' }, { id: 'other-model' }] }),
    ]);
    const res = await testProviderConnection({ config: CONFIG, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(res).toEqual({ ok: true, models: ['mock-model', 'other-model'] });
    expect(requests[0].url).toBe('http://127.0.0.1:9999/v1/models');
    expect(requests[0].init.method).toBe('GET');
    expect((requests[0].init.headers as Record<string, string>).Authorization).toBe(`Bearer ${SECRET}`);
  });

  it('tests an Anthropic endpoint with a minimal POST /v1/messages', async () => {
    const { fetchImpl, requests } = scriptedFetch([() => jsonResponse({ content: [{ type: 'text', text: 'pong' }] })]);
    const res = await testProviderConnection({ config: ANTHROPIC, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(res).toEqual({ ok: true, models: [] });
    expect(requests[0].url).toBe('https://api.anthropic.com/v1/messages');
    expect(requests[0].init.method).toBe('POST');
    expect((requests[0].init.headers as Record<string, string>)['x-api-key']).toBe(ANTHROPIC.apiKey);
    expect(requests[0].body.max_tokens).toBe(1);
  });

  it('returns readable failures without the API key', async () => {
    const badConfig = await testProviderConnection({ config: { ...CONFIG, baseUrl: '' }, fetchImpl: vi.fn() as unknown as typeof fetch });
    expect(badConfig.ok).toBe(false);
    const { fetchImpl } = scriptedFetch([() => jsonResponse({ error: { message: `Bad key ${SECRET}` } }, 401)]);
    const res = await testProviderConnection({ config: CONFIG, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('HTTP 401');
    expect(res.error).not.toContain(SECRET);
    const { fetchImpl: fetchThrow } = scriptedFetch([
      () => {
        throw new Error(`network down ${SECRET}`);
      },
    ]);
    const res2 = await testProviderConnection({ config: CONFIG, fetchImpl: fetchThrow as unknown as typeof fetch });
    expect(res2.ok).toBe(false);
    expect(res2.error).not.toContain(SECRET);
  });

  it('lists models for OpenAI-compatible providers and explains Anthropic is manual', async () => {
    const { fetchImpl, requests } = scriptedFetch([() => jsonResponse({ data: [{ id: 'z-model' }, { id: 'a-model' }, 'string-id'] })]);
    const res = await listProviderModels({ config: { provider: 'openai', baseUrl: 'http://127.0.0.1:9999/v1', apiKey: '' }, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(res).toEqual({ ok: true, models: ['z-model', 'a-model', 'string-id'] });
    expect(requests[0].url).toBe('http://127.0.0.1:9999/v1/models');
    const anthropicRes = await listProviderModels({ config: { provider: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKey: 'k' }, fetchImpl: vi.fn() as unknown as typeof fetch });
    expect(anthropicRes.ok).toBe(false);
    expect(anthropicRes.error).toMatch(/OpenAI-compatible/);
    const badUrl = await listProviderModels({ config: { provider: 'openai', baseUrl: 'not-a-url', apiKey: '' }, fetchImpl: vi.fn() as unknown as typeof fetch });
    expect(badUrl.ok).toBe(false);
  });

  it('sends reasoning_effort=max and x-opencode-session for OpenCode Go deepseek-v4.1-flash and blocks split DSML', async () => {
    const FW = '\uFF5C';
    const ocConfig = {
      provider: 'openai' as const,
      baseUrl: 'https://opencode.ai/inference/go/openai/v1',
      model: 'deepseek-v4.1-flash',
      apiKey: SECRET,
    };
    const { fetchImpl, requests } = scriptedFetch([
      () =>
        streamResponse([
          `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: 'Привет ' } }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: `<${FW}DS` } }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: `ML${FW}function_calls>` } }] })}\n\n`,
          'data: [DONE]\n\n',
        ]),
    ]);
    const res = await runAgentLoop({
      config: ocConfig,
      prompt: 'привет',
      context: {},
      fetchImpl: fetchImpl as unknown as typeof fetch,
      executeTool: async () => ({ ok: true }),
    });
    expect(res.ok).toBe(false);
    expect(String(res.error)).toContain('DSML');
    expect((requests[0].body as unknown as Record<string, unknown>).reasoning_effort).toBe('max');
    const hdrs = requests[0].init.headers as Record<string, string>;
    expect(hdrs['x-opencode-session']).toMatch(/^ses_[0-9a-f]{24}$/);
  });

  it('maps bare OpenCode Go base URL to protocol sub-routes (SK-QA-006)', () => {
    expect(openAiChatUrl('https://opencode.ai/inference/go')).toBe('https://opencode.ai/inference/go/openai/v1/chat/completions');
    expect(openAiChatUrl('https://opencode.ai/inference/go/openai/v1')).toBe('https://opencode.ai/inference/go/openai/v1/chat/completions');
    expect(anthropicMessagesUrl('https://opencode.ai/inference/go')).toBe('https://opencode.ai/inference/go/anthropic/v1/messages');
  });

  it('allows normal text explaining what DSML is without blocking', async () => {
    const ocConfig = {
      provider: 'openai' as const,
      baseUrl: 'https://opencode.ai/inference/go/openai/v1',
      model: 'deepseek-v4.1-flash',
      apiKey: SECRET,
    };
    const { fetchImpl } = scriptedFetch([
      () => streamResponse([openAiTextSse('DSML — это текстовая разметка вызова инструментов, а не обычный HTML.')]),
    ]);
    const res = await runAgentLoop({
      config: ocConfig,
      prompt: 'Что такое DSML?',
      context: {},
      fetchImpl: fetchImpl as unknown as typeof fetch,
      executeTool: async () => ({ ok: true }),
    });
    expect(res.ok).toBe(true);
    expect(res.text).toContain('DSML');
  });
});
