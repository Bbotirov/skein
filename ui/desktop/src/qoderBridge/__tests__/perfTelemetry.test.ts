import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SsePerfObserver, appendPerfTelemetry, markTurnStart, recordStreamTelemetry } from '../perfTelemetry';

describe('SsePerfObserver', () => {
  it('distinguishes reasoning tokens from visible text and captures usage/model', () => {
    const events: Array<{ name: string; data?: Record<string, unknown> }> = [];
    const obs = new SsePerfObserver((name, data) => events.push({ name, data }));

    obs.push('data: {"id":"c1","model":"deepseek-v4.1-flash","choices":[{"index":0,"delta":{"role":"assistant","content":""}}]}\n\n');
    obs.push('data: {"id":"c1","model":"deepseek-v4.1-flash","choices":[{"index":0,"delta":{"reasoning_content":"thinking about it"}}]}\n\n');
    expect(events.map((e) => e.name)).not.toContain('firstText');
    expect(events.map((e) => e.name)).toContain('firstReasoning');
    expect(events.map((e) => e.name)).toContain('firstSse');

    // Split visible text delta across chunk boundaries
    const line = 'data: {"id":"c1","model":"deepseek-v4.1-flash","choices":[{"index":0,"delta":{"content":"Привет"}}]}\n\n';
    obs.push(line.slice(0, 37));
    expect(events.map((e) => e.name)).not.toContain('firstText');
    obs.push(line.slice(37));
    expect(events.filter((e) => e.name === 'firstText')).toHaveLength(1);

    obs.push('data: {"id":"c1","model":"deepseek-v4.1-flash","choices":[{"index":0,"delta":{"content":""}}],"usage":{"prompt_tokens":1200,"completion_tokens":45,"prompt_tokens_details":{"cached_tokens":1024},"completion_tokens_details":{"reasoning_tokens":12}}}\n\n');
    obs.push('data: [DONE]\n\n');
    obs.finish();

    const usage = events.find((e) => e.name === 'usage')?.data;
    expect(usage).toMatchObject({ inputTokens: 1200, outputTokens: 45, cachedTokens: 1024, reasoningTokens: 12 });
    expect(events.find((e) => e.name === 'model')?.data).toEqual({ model: 'deepseek-v4.1-flash' });
    expect(events.filter((e) => e.name === 'done')).toHaveLength(1);
  });

  it('supports OpenAI Responses style reasoning field and ignores empty choices', () => {
    const names: string[] = [];
    const obs = new SsePerfObserver((name) => names.push(name));
    obs.push('data: {"id":"r1","model":"m","choices":[]}\n\n');
    obs.push('data: {"id":"r1","model":"m","choices":[{"index":0,"delta":{"reasoning":"step"}}]}\n\n');
    obs.push('data: {"id":"r1","model":"m","choices":[{"index":0,"delta":{"content":""}}]}\n\n');
    obs.push('data: {"id":"r1","model":"m","choices":[{"index":0,"delta":{"content":"ok"}}]}\n\n');
    obs.finish();
    expect(names.indexOf('firstReasoning')).toBeLessThan(names.indexOf('firstText'));
    expect(names).toContain('done');
  });
});

describe('appendPerfTelemetry', () => {
  const dir = path.join(process.cwd(), 'node_modules', '.cache', 'perf-telemetry-test');
  afterEach(() => {
    delete process.env.SKEIN_PERF_TELEMETRY_FILE;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('recordStreamTelemetry never counts thinking_delta as visible text and cleans state on done', () => {
    const file = path.join(dir, 'stream.jsonl');
    process.env.SKEIN_PERF_TELEMETRY_FILE = file;
    markTurnStart('sessA');
    recordStreamTelemetry({ type: 'run_start', sessionId: 'sessA' } as never);
    recordStreamTelemetry({ type: 'thinking_delta', sessionId: 'sessA', delta: 'thinking...' } as never);
    recordStreamTelemetry({ type: 'text_delta', sessionId: 'sessA', delta: '   ' } as never);
    recordStreamTelemetry({ type: 'text_delta', sessionId: 'sessA', delta: 'Ответ' } as never);
    recordStreamTelemetry({ type: 'text_delta', sessionId: 'sessA', delta: ' второй' } as never);
    recordStreamTelemetry({ type: 'done', sessionId: 'sessA' } as never);
    recordStreamTelemetry({ type: 'text_delta', sessionId: 'sessA', delta: 'после done' } as never);

    const lines = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const stages = lines.filter((l) => l.kind === 'stream_ipc');
    expect(stages.map((s) => s.event)).toEqual([
      'run_start_sent',
      'first_thinking_delta',
      'first_text_delta',
      'turn_done',
    ]);
    expect(stages[2].turnElapsedMs).toBeGreaterThanOrEqual(0);
    // State cleaned after done: next text_delta without new turn start is ignored
    expect(lines.filter((l) => l.event === 'first_text_delta')).toHaveLength(1);
  });

  it('is a no-op when env is unset and writes JSONL with timestamps when set', () => {
    const file = path.join(dir, 'trace.jsonl');
    appendPerfTelemetry({ kind: 'noop_test' });
    expect(fs.existsSync(file)).toBe(false);

    process.env.SKEIN_PERF_TELEMETRY_FILE = file;
    appendPerfTelemetry({ kind: 'test_event', sessionId: 's1' });
    const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0]);
    expect(parsed.kind).toBe('test_event');
    expect(parsed.sessionId).toBe('s1');
    expect(typeof parsed.tsMono).toBe('number');
    expect(typeof parsed.tsEpoch).toBe('number');
  });
});
