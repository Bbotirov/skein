// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  formatDocument,
  readDocument,
} from '../../../resources/mcp-servers/docs-reader/docs-reader-core.mjs';
import { buildDocx, buildPdf, writeFixture } from './docFixtures.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-docs-reader-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('docs-reader MCP core', () => {
  it('extracts text from PDF and DOCX', async () => {
    const pdf = writeFixture(dir, 'report.pdf', buildPdf('SKEIN_PDF_MARKER hello'));
    const docx = writeFixture(dir, 'memo.docx', await buildDocx('SKEIN_DOCX_MARKER memo'));

    const p = await readDocument(pdf);
    expect(p).toMatchObject({ type: 'pdf', pages: 1, truncated: false });
    expect(p.text).toContain('SKEIN_PDF_MARKER hello');
    expect(formatDocument(p)).toMatch(/^File: .*report\.pdf\nType: PDF, 1 page/);

    const d = await readDocument('memo.docx', { baseDir: dir });
    expect(d).toMatchObject({ type: 'docx', pages: null, path: docx });
    expect(d.text).toBe('SKEIN_DOCX_MARKER memo');
  }, 30000);

  it('rejects unsupported, missing and truncates long text', async () => {
    writeFixture(dir, 'a.txt', 'x');
    await expect(readDocument(path.join(dir, 'a.txt'))).rejects.toThrow(/only \.pdf and \.docx/);
    await expect(readDocument(path.join(dir, 'missing.pdf'))).rejects.toThrow(/File not found/);
    const long = writeFixture(dir, 'long.docx', await buildDocx('word '.repeat(600)));
    const res = await readDocument(long, { maxChars: 1000 });
    expect(res.truncated).toBe(true);
    expect(res.text.length).toBe(1000);
    expect(formatDocument(res)).toContain('truncated to 1000');
  }, 30000);
});
