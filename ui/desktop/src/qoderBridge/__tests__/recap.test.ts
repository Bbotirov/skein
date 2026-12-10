import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildHeuristicRecap,
  parseRecapResponse,
  RecapStore,
  requestModelRecap,
  resolveRecapTarget,
} from '../recapHost';

const input = {
  userGoal: 'Create hello.html with a heading',
  assistantText: 'Created hello.html with <h1>Hello</h1>. Nothing else changed.',
  changedFiles: ['C:/w/hello.html'],
  tools: ['Write', 'Bash', 'Bash'],
  status: 'done' as const,
};

describe('recap', () => {
  it('heuristic: goal, changed files, tools and result in 2-4 lines', () => {
    const lines = buildHeuristicRecap(input);
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines.length).toBeLessThanOrEqual(4);
    expect(lines[0]).toContain('Create hello.html');
    expect(lines.join('\n')).toContain('hello.html');
    expect(lines.join('\n')).toContain('Bash ×2');
    expect(buildHeuristicRecap({ ...input, status: 'error' }).join('\n')).toContain('error');
  });

  it('parser strips bullets, numbering, markdown and think blocks; caps at 4 lines', () => {
    const raw = '<think>hidden</think>\nRecap:\n- **Created** hello.html\n2) Tests pass\n* Next: deploy\n# Done\nextra line';
    expect(parseRecapResponse(raw)).toEqual(['Created hello.html', 'Tests pass', 'Next: deploy', 'Done']);
    expect(parseRecapResponse('   ')).toEqual([]);
  });

  it('resolves the active custom provider endpoint and refuses when an auth key is missing', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'recap-'));
    const dir = path.join(root, 'config', 'custom_providers');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'p1.json'), JSON.stringify({ engine: 'openai', base_url: 'http://127.0.0.1:9/', base_path: 'v1/chat/completions', api_key_env: '', requires_auth: false }));
    fs.writeFileSync(path.join(dir, 'p2.json'), JSON.stringify({ engine: 'openai', base_url: 'https://x', api_key_env: 'RECAP_TEST_KEY', requires_auth: true }));
    expect(resolveRecapTarget(root, 'p1', 'm')).toEqual({ engine: 'openai', url: 'http://127.0.0.1:9/v1/chat/completions', model: 'm' });
    expect(resolveRecapTarget(root, 'p2', 'm', {})).toBeNull();
    expect(resolveRecapTarget(root, 'p2', 'm', { RECAP_TEST_KEY: 'k' })?.apiKey).toBe('k');
    expect(resolveRecapTarget(root, 'missing', 'm')).toBeNull();
    expect(resolveRecapTarget(undefined, 'p1', 'm')).toBeNull();
  });

  it('model request parses an OpenAI answer and throws on HTTP errors', async () => {
    const ok = (async () => new Response(JSON.stringify({ choices: [{ message: { content: '- Did A\n- Next B' } }] }), { status: 200 })) as unknown as typeof fetch;
    await expect(requestModelRecap({ engine: 'openai', url: 'http://x', model: 'm' }, input, 1000, ok)).resolves.toEqual(['Did A', 'Next B']);
    const bad = (async () => new Response('no', { status: 500 })) as unknown as typeof fetch;
    await expect(requestModelRecap({ engine: 'openai', url: 'http://x', model: 'm' }, input, 1000, bad)).rejects.toThrow('HTTP 500');
  });

  it('store persists per session without a BOM', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recap-store-'));
    const store = new RecapStore(dir);
    store.set({ sessionId: 's1', updatedAt: '2026-12-10T10:00:00Z', lines: ['a', 'b'], source: 'heuristic' });
    const again = new RecapStore(dir);
    expect(again.get('s1')?.lines).toEqual(['a', 'b']);
    expect(fs.readFileSync(path.join(dir, 'recaps.json'))[0]).not.toBe(0xef);
    again.delete('s1');
    expect(new RecapStore(dir).get('s1')).toBeNull();
  });
});
