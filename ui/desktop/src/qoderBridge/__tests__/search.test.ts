import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  byteToCharIndex,
  dedupeHits,
  extractMessageText,
  findRanges,
  isUserVisible,
  makeSnippet,
  parseRipgrepJson,
  splitHighlight,
} from '../../shared/search';
import { markdownToPlainText, messageMarkdown, retrySourceIndex } from '../../shared/messageText';
import { builtinSearch, findRipgrep, searchFiles, searchMessages } from '../searchHost';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-search-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('highlight helpers', () => {
  it('finds case-insensitive ranges, including Cyrillic', () => {
    expect(findRanges('Foo foo FOO', 'foo')).toHaveLength(3);
    expect(findRanges('Привет, ПРИВЕТ', 'привет')).toEqual([{ start: 0, end: 6 }, { start: 8, end: 14 }]);
    expect(findRanges('abc', '')).toEqual([]);
  });

  it('splits text into marked parts', () => {
    expect(splitHighlight('a needle b', [{ start: 2, end: 8 }])).toEqual([
      { text: 'a ', mark: false },
      { text: 'needle', mark: true },
      { text: ' b', mark: false },
    ]);
  });

  it('snippet keeps the match with shifted ranges', () => {
    const long = `${'x'.repeat(200)} NEEDLE ${'y'.repeat(200)}`;
    const { snippet, ranges } = makeSnippet(long, 'needle', 10);
    expect(snippet.startsWith('…')).toBe(true);
    expect(snippet.slice(ranges[0].start, ranges[0].end)).toBe('NEEDLE');
  });
});

describe('ripgrep parsing', () => {
  it('maps byte offsets to UTF-16 and paths to cwd-relative', () => {
    expect(byteToCharIndex('привет x', 13)).toBe(7);
    const line = 'const s = "привет NEEDLE";';
    const start = Buffer.byteLength(line.slice(0, line.indexOf('NEEDLE')));
    const out = [
      JSON.stringify({ type: 'begin', data: { path: { text: './src/a.ts' } } }),
      JSON.stringify({ type: 'match', data: { path: { text: './src/a.ts' }, lines: { text: `${line}\n` }, line_number: 3, submatches: [{ start, end: start + 6 }] } }),
      JSON.stringify({ type: 'match', data: { path: { text: 'C:\\w\\src\\b.ts' }, lines: { text: 'needle\r\n' }, line_number: 1, submatches: [{ start: 0, end: 6 }] } }),
      'not json',
    ].join('\n');
    const hits = parseRipgrepJson(out, 'C:\\w');
    expect(hits.map((h) => `${h.path}:${h.line}`)).toEqual(['src/a.ts:3', 'src/b.ts:1']);
    expect(hits[0].text.slice(hits[0].ranges[0].start, hits[0].ranges[0].end)).toBe('NEEDLE');
    expect(hits[1].text).toBe('needle');
  });

  it('dedupes by id', () => {
    expect(dedupeHits([{ id: 'a' }, { id: 'b' }, { id: 'a' }])).toHaveLength(2);
  });
});

describe('Goose message rows', () => {
  it('extracts visible text and hides turn context', () => {
    expect(extractMessageText(JSON.stringify([{ type: 'text', text: 'hi' }, { type: 'toolRequest' }, { type: 'text', text: 'there' }]))).toBe('hi\nthere');
    expect(extractMessageText('broken')).toBe('');
    expect(isUserVisible('{"userVisible":false,"turnContext":true}')).toBe(false);
    expect(isUserVisible(null)).toBe(true);
  });

  it('searches a real sqlite store read-only, newest first, scoped by session', () => {
    const sqlite = (process as unknown as { getBuiltinModule: (id: string) => { DatabaseSync: new (f: string) => { exec: (s: string) => void; prepare: (s: string) => { run: (...a: unknown[]) => void }; close: () => void } } }).getBuiltinModule('node:sqlite');
    const file = path.join(tmp, 'sessions.db');
    const db = new sqlite.DatabaseSync(file);
    db.exec(`CREATE TABLE sessions (id TEXT PRIMARY KEY, name TEXT, session_type TEXT NOT NULL DEFAULT 'user');
      CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, message_id TEXT, session_id TEXT, role TEXT, content_json TEXT, created_timestamp INTEGER, metadata_json TEXT);`);
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run('s1', 'First task', 'user');
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run('s2', 'Second task', 'user');
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run('sub', 'Subagent', 'sub_agent');
    const add = db.prepare('INSERT INTO messages (message_id, session_id, role, content_json, created_timestamp, metadata_json) VALUES (?, ?, ?, ?, ?, ?)');
    const txt = (t: string) => JSON.stringify([{ type: 'text', text: t }]);
    add.run('m1', 's1', 'user', txt('find the Needle please'), 1, '{"userVisible":true}');
    add.run('m2', 's1', 'user', txt('<turn-context>needle</turn-context>'), 2, '{"userVisible":false}');
    add.run('m3', 's2', 'assistant', txt('Here is the needle you wanted'), 3, '{}');
    add.run('m4', 'sub', 'assistant', txt('needle from subagent'), 4, '{}');
    add.run('m5', 's2', 'assistant', txt('Иголка в стоге'), 5, '{}');
    db.close();

    const all = searchMessages(file, 'needle', null);
    expect(all.hits.map((h) => h.id)).toEqual(['s2:m3', 's1:m1']);
    expect(all.hits[1].sessionTitle).toBe('First task');
    expect(all.hits[1].snippet.slice(all.hits[1].ranges[0].start, all.hits[1].ranges[0].end)).toBe('Needle');
    expect(searchMessages(file, 'needle', 's1').hits.map((h) => h.id)).toEqual(['s1:m1']);
    expect(searchMessages(file, 'ИГОЛКА', null).hits.map((h) => h.id)).toEqual(['s2:m5']);
    expect(searchMessages(path.join(tmp, 'missing.db'), 'needle', null).hits).toEqual([]);
  });
});

describe('file search', () => {
  const ws = path.join(tmp, 'ws');
  fs.mkdirSync(path.join(ws, 'src'), { recursive: true });
  fs.mkdirSync(path.join(ws, 'node_modules', 'x'), { recursive: true });
  fs.writeFileSync(path.join(ws, 'src', 'app.ts'), 'line one\nconst NEEDLE_F = 1;\n');
  fs.writeFileSync(path.join(ws, 'node_modules', 'x', 'i.js'), 'needle_f in deps\n');
  fs.writeFileSync(path.join(ws, 'bin.dat'), Buffer.from([0, 1, 2, 110, 101, 101, 100, 108, 101]));

  it('builtin scanner skips node_modules and binaries', async () => {
    const res = await builtinSearch(ws, 'needle_f', 50);
    expect(res.hits.map((h) => `${h.path}:${h.line}`)).toEqual(['src/app.ts:2']);
  });

  it('S25: the builtin scanner is asynchronous (the main process keeps serving)', async () => {
    const pending = builtinSearch(ws, 'needle_f', 50);
    expect(pending).toBeInstanceOf(Promise);
    expect((await pending).hits).toHaveLength(1);
  });

  it('uses ripgrep when available and reports the engine', async () => {
    const res = await searchFiles(ws, 'needle_f', 50);
    expect(res.engine).toBe(findRipgrep() ? 'ripgrep' : 'builtin');
    expect(res.hits.some((h) => h.path === 'src/app.ts' && h.line === 2)).toBe(true);
    expect((await searchFiles(null, 'x')).engine).toBe('none');
  });
});

describe('message copy and retry', () => {
  it('copies markdown and plain text', () => {
    const md = messageMarkdown([{ type: 'text', text: '# Title\n\nSome **bold** and `code` with [link](https://x.y).' }, { type: 'tool_group' }, { type: 'text', text: '- item\n\n```ts\nconst a = 1;\n```' }]);
    expect(md).toContain('# Title');
    const plain = markdownToPlainText(md);
    expect(plain).toBe('Title\n\nSome bold and code with link (https://x.y).\n\n- item\n\nconst a = 1;');
  });

  it('retry source is the previous user message', () => {
    const msgs = [{ role: 'user' }, { role: 'assistant' }, { role: 'user' }, { role: 'assistant' }];
    expect(retrySourceIndex(msgs, 3)).toBe(2);
    expect(retrySourceIndex(msgs, 1)).toBe(0);
    expect(retrySourceIndex(msgs, 0)).toBe(-1);
  });
});
