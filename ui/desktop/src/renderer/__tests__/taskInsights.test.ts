import { describe, expect, it } from 'vitest';
import type { ToolCallItem, TranscriptMessage } from '../../shared/chat';
import {
  collectArtifacts,
  collectFileSources,
  collectToolUsage,
  collectWebPages,
  extractUrlsFromText,
  groupPagesByDomain,
  normalizeUrl,
  resolveTaskPath,
} from '../components/dock/taskInsights';

const tool = (over: Partial<ToolCallItem>): ToolCallItem => ({ id: Math.random().toString(36), name: 'x', summary: '', status: 'done', ...over });
const turn = (tools: ToolCallItem[], ts = '2026-12-10T10:00:00Z'): TranscriptMessage =>
  ({ id: `a-${Math.random()}`, role: 'assistant', timestamp: ts, blocks: [{ type: 'tool_group', id: 'g', status: 'done', startedAt: Date.parse(ts), tools }] }) as TranscriptMessage;

describe('task insights', () => {
  it('Skills & MCP: counts extension calls and loaded skills with last use', () => {
    const msgs = [
      turn([
        tool({ name: 'Bash', extension: 'developer', startedAt: 10 }),
        tool({ name: 'search', rawName: 'web-search__search', startedAt: 20 }),
        tool({ name: 'UseSkill', rawName: 'load_skill', input: { name: 'pdf' }, startedAt: 30 }),
      ]),
      turn([tool({ name: 'Write', startedAt: 40 }), tool({ name: 'navigate', rawName: 'playwright__browser_navigate', startedAt: 50 })]),
    ];
    const usage = collectToolUsage(msgs);
    expect(usage.map((u) => `${u.kind}:${u.name}:${u.count}`)).toEqual(['mcp:playwright:1', 'mcp:developer:2', 'skill:pdf:1', 'mcp:web-search:1']);
    expect(usage.find((u) => u.name === 'developer')?.lastUsedAt).toBe(40);
  });

  it('URL normalization rejects non-http, localhost and strips hash/trailing slash and punctuation', () => {
    expect(normalizeUrl('https://Example.com/a/#x')).toBe('https://example.com/a');
    expect(normalizeUrl('https://example.com/a).')).toBe('https://example.com/a');
    expect(normalizeUrl('file:///C:/x')).toBeNull();
    expect(normalizeUrl('http://localhost:3000/x')).toBeNull();
    expect(extractUrlsFromText('[Docs](https://docs.rs/x) and https://a.io/p')).toEqual([
      { url: 'https://docs.rs/x', title: 'Docs' },
      { url: 'https://a.io/p' },
    ]);
  });

  it('Web reading: only web tools, deduped, grouped by domain, capped', () => {
    const msgs = [
      turn([
        tool({ name: 'fetch', rawName: 'fetch__fetch', input: { url: 'https://www.example.com/page#top' }, startedAt: 1 }),
        tool({ name: 'search', rawName: 'web-search__search', output: 'Title: Rust\nhttps://www.rust-lang.org/learn\nhttps://example.com/page', startedAt: 2 }),
        tool({ name: 'Bash', extension: 'developer', input: { command: 'curl https://ignored.dev' }, startedAt: 3 }),
      ]),
    ];
    const pages = collectWebPages(msgs);
    expect(pages.map((p) => p.url).sort()).toEqual(['https://www.example.com/page', 'https://www.rust-lang.org/learn']);
    expect(pages.find((p) => p.domain === 'rust-lang.org')?.title).toBe('Rust');
    expect(groupPagesByDomain(pages).map((g) => g.domain).sort()).toEqual(['example.com', 'rust-lang.org']);
    const many = turn(Array.from({ length: 70 }, (_, i) => tool({ name: 'fetch', rawName: 'fetch__fetch', input: { url: `https://s${i}.io/` }, startedAt: i })));
    expect(collectWebPages([many])).toHaveLength(50);
  });

  it('Artifact: written/edited files only (not failed), resolved against cwd, newest first', () => {
    const msgs = [
      turn([
        tool({ name: 'Write', input: { path: 'a.txt' }, startedAt: 1 }),
        tool({ name: 'Edit', input: { path: 'C:\\w\\b.txt' }, startedAt: 5 }),
        tool({ name: 'Write', input: { path: 'bad.txt' }, status: 'failed', startedAt: 6 }),
        tool({ name: 'Write', input: { path: './a.txt' }, startedAt: 9 }),
        tool({ name: 'Bash', input: { command: 'echo' }, startedAt: 10 }),
      ]),
    ];
    expect(collectArtifacts(msgs, 'C:\\w').map((f) => f.path)).toEqual(['C:\\w\\a.txt', 'C:\\w\\b.txt']);
    expect(resolveTaskPath('x/y.txt', 'C:\\w')).toBe('C:\\w\\x\\y.txt');
  });

  it('Source: files read by tools and user attachments', () => {
    const user = { id: 'u', role: 'user', timestamp: '2026-12-10T09:00:00Z', blocks: [], attachments: [{ id: '1', name: 'spec.md', kind: 'file', path: 'C:\\d\\spec.md' }] } as TranscriptMessage;
    const msgs = [user, turn([tool({ name: 'analyze', input: { path: 'src/main.ts' }, startedAt: Date.parse('2026-12-10T10:00:00Z') })])];
    const files = collectFileSources(msgs, 'C:\\w');
    expect(files.map((f) => [f.name, f.origin])).toEqual([
      ['main.ts', 'read'],
      ['spec.md', 'attached'],
    ]);
  });
});
