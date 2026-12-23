import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TranscriptMessage } from '../../shared/chat';
import {
  buildShareDoc,
  redactSecrets,
  shareFileName,
  shareToHtml,
  shareToJson,
  shareToMarkdown,
  REDACTED,
} from '../../shared/shareExport';
import { ShareHost, prepareShareDoc } from '../shareHost';

const KEY = 'sk-s18-share-canary-1234567890';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const messages: TranscriptMessage[] = [
  { id: 'u1', role: 'user', timestamp: '2026-12-11T10:00:00.000Z', blocks: [{ type: 'text', text: `Use key ${KEY} and fetch docs <b>` }] },
  {
    id: 'a1',
    role: 'assistant',
    timestamp: '2026-12-11T10:00:05.000Z',
    status: 'done',
    blocks: [
      {
        type: 'tool_group',
        id: 'g1',
        status: 'done',
        startedAt: 0,
        tools: [
          {
            id: 't1',
            name: 'Fetch',
            rawName: 'fetch__fetch',
            summary: 'https://example.com/docs',
            status: 'done',
            input: { url: 'https://example.com/docs', headers: { Authorization: 'Bearer abcdefghijklmnopqrstuvwxyz' } },
            output: 'Docs page body',
            images: [{ url: PNG, label: 'shot' }],
          },
        ],
      },
      { type: 'text', text: 'Here is the answer.\n\nSecond paragraph.' },
    ],
  },
];

const task = { id: 'task-1', title: 'Docs: fetch & summarize', cwd: 'C:\\w', createdAt: '2026-12-11T09:59:00.000Z', updatedAt: '2026-12-11T10:00:05.000Z', messages };
const sources = (m: TranscriptMessage) => (m.role === 'assistant' ? [{ url: 'https://example.com/docs', title: 'Docs', domain: 'example.com' }] : []);

describe('share export serializers', () => {
  const doc = buildShareDoc(task, sources, new Date('2026-12-11T12:00:00Z'));

  it('builds a document with roles, tools, images and sources', () => {
    expect(doc.title).toBe('Docs: fetch & summarize');
    expect(doc.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(doc.messages[1].tools[0]).toMatchObject({ name: 'fetch__fetch', status: 'done', output: 'Docs page body' });
    expect(doc.messages[1].images).toHaveLength(1);
    expect(doc.messages[1].sources[0].domain).toBe('example.com');
  });

  it('JSON round-trips', () => {
    const parsed = JSON.parse(shareToJson(doc));
    expect(parsed.messages[1].text).toContain('Here is the answer.');
  });

  it('Markdown has headings, tool details, images and sources', () => {
    const md = shareToMarkdown(doc);
    expect(md).toMatch(/^# Docs: fetch & summarize/);
    expect(md).toContain('## User');
    expect(md).toContain('## Assistant');
    expect(md).toContain('Tool: fetch__fetch');
    expect(md).toContain('![shot](data:image/png;base64,');
    expect(md).toContain('- [Docs](https://example.com/docs) — example.com');
  });

  it('HTML escapes text, has no scripts and keeps data images', () => {
    const html = shareToHtml(doc);
    expect(html).toContain('&lt;b&gt;');
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain('<img src="data:image/png;base64,');
    expect(html).toContain('href="https://example.com/docs"');
  });

  it('file name: skein-<task>-<date>.<ext>', () => {
    const d = new Date(2026, 11, 11);
    expect(shareFileName('Docs: fetch & summarize', 't', 'markdown', d)).toBe('skein-docs-fetch-summarize-2026-12-11.md');
    expect(shareFileName('Отчёт по задаче', 't', 'pdf', d)).toBe('skein-отчёт-по-задаче-2026-12-11.pdf');
    expect(shareFileName('***', 'abc_1', 'json', d)).toBe('skein-abc_1-2026-12-11.json');
  });
});

describe('secret filtering', () => {
  it('removes known values and credential shapes', () => {
    const text = `k=${KEY} nv=nvapi-ABCDEFGHIJKLMNOP gh=ghp_abcdefghijklmnopqrstuvwxyz12 Authorization: Bearer abcdefghijklmnopqrstuv api_key="supersecret99"`;
    const out = redactSecrets(text, ['custom-vault-value-42']);
    expect(out).not.toContain(KEY);
    expect(out).not.toContain('nvapi-ABCDEFGHIJKLMNOP');
    expect(out).not.toContain('ghp_');
    expect(out).not.toContain('abcdefghijklmnopqrstuv');
    expect(out).not.toContain('supersecret99');
    expect(out).toContain(REDACTED);
    expect(redactSecrets('value custom-vault-value-42 end', ['custom-vault-value-42'])).toBe(`value ${REDACTED} end`);
  });

  it('SK-QA-007: redacts internal ModelProxy loopback URL run token', () => {
    const raw =
      'Ran into this error: Server error (500) at http://127.0.0.1:10862/5afa09e1c9e22f22e5308fcab7934bb6409d8a8a6c4ff0b1/p/model-p_test/chat/completions: boom';
    const out = redactSecrets(raw);
    expect(out).not.toContain('5afa09e1c9e22f22e5308fcab7934bb6409d8a8a6c4ff0b1');
    expect(out).toContain(`http://127.0.0.1:10862/${REDACTED}/p/model-p_test/chat/completions`);
    // SK-QA-013: IPv6 loopback and uppercase /P/
    const v6 = 'http://[::1]:10862/5afa09e1c9e22f22e5308fcab7934bb6409d8a8a6c4ff0b1/P/model-p_test/chat/completions';
    expect(redactSecrets(v6)).not.toContain('5afa09e1c9e22f22e5308fcab7934bb6409d8a8a6c4ff0b1');
  });

  it('every serializer output is free of the canary', () => {
    const doc = prepareShareDoc(buildShareDoc(task, sources), true, [KEY]);
    for (const out of [shareToJson(doc), shareToMarkdown(doc), shareToHtml(doc)]) {
      expect(out).not.toContain(KEY);
      expect(out).not.toContain('abcdefghijklmnopqrstuvwxyz');
    }
  });

  it('includeImages=false drops images', () => {
    const doc = prepareShareDoc(buildShareDoc(task, sources), false, []);
    expect(doc.messages[1].images).toEqual([]);
  });
});

describe('ShareHost.save', () => {
  const mk = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-share-'));
    const opened: string[] = [];
    const host = new ShareHost({
      exportsDir: path.join(dir, 'exports'),
      knownSecrets: () => [KEY],
      printToPdf: async (file) => Buffer.concat([Buffer.from('%PDF-1.4\n'), fs.readFileSync(file)]),
      openFolder: async (d) => {
        opened.push(d);
      },
    });
    return { dir, host, opened };
  };
  const doc = buildShareDoc(task, sources);

  it('writes md/json/html/pdf without secrets and opens the folder on request', async () => {
    const { dir, host, opened } = mk();
    for (const format of ['markdown', 'json', 'html', 'pdf'] as const) {
      const res = await host.save({ doc, format, includeImages: true, openFolder: format === 'html', folder: dir });
      expect(res.ok).toBe(true);
      if (!res.ok) continue;
      const body = fs.readFileSync(res.path, 'utf8');
      expect(body).not.toContain(KEY);
      expect(body).toContain('Here is the answer.');
      if (format === 'pdf') expect(body.startsWith('%PDF')).toBe(true);
    }
    expect(opened).toEqual([dir]);
    expect(fs.readdirSync(path.join(dir, 'exports', '.print'))).toEqual([]);
  });

  it('defaults to <dataDir>/exports and reports write errors in plain words', async () => {
    const { dir, host } = mk();
    const ok = await host.save({ doc, format: 'markdown', includeImages: false, openFolder: false });
    expect(ok.ok && path.dirname(ok.path)).toBe(path.join(dir, 'exports'));
    const blocker = path.join(dir, 'a-file');
    fs.writeFileSync(blocker, 'x');
    const bad = await host.save({ doc, format: 'markdown', includeImages: false, openFolder: false, folder: path.join(blocker, 'sub') });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toMatch(/^Could not save skein-.*\.md: /);
    const rel = await host.save({ doc, format: 'markdown', includeImages: false, openFolder: false, folder: 'relative/dir' });
    expect(rel.ok).toBe(false);
  });

  it('preview: html for html/pdf, text otherwise, redacted', () => {
    const { host } = mk();
    expect(host.preview(doc, 'pdf', true).kind).toBe('html');
    const md = host.preview(doc, 'markdown', true);
    expect(md.kind).toBe('text');
    expect(md.content).not.toContain(KEY);
  });
});
