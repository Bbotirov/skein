// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  formatDocument,
  parsePageRange,
  readDocument,
} from '../../../resources/mcp-servers/docs-reader/docs-reader-core.mjs';
import { buildDocx, buildPdf, buildPptx, buildXlsx, buildZip, writeFixture } from './docFixtures.mjs';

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

  it('rejects binary, media, missing and truncates long text', async () => {
    writeFixture(dir, 'a.bin', Buffer.from([0, 1, 2, 3, 0, 255, 254, 0]));
    writeFixture(dir, 'a.mp3', 'x');
    await expect(readDocument(path.join(dir, 'a.bin'))).rejects.toThrow(/binary file/);
    await expect(readDocument(path.join(dir, 'a.mp3'))).rejects.toThrow(/audio or video/);
    await expect(readDocument(path.join(dir, 'missing.pdf'))).rejects.toThrow(/File not found/);
    const long = writeFixture(dir, 'long.docx', await buildDocx('word '.repeat(600)));
    const res = await readDocument(long, { maxChars: 1000 });
    expect(res.truncated).toBe(true);
    expect(res.text.length).toBe(1000);
    expect(formatDocument(res)).toContain('truncated to 1000');
  }, 30000);
});

describe('docs-reader formats', () => {
  const read = (name: string, data: string | Buffer, options = {}) => readDocument(writeFixture(dir, name, data), options);

  it('reads spreadsheets by sheet', async () => {
    const data = buildXlsx({ Sales: [['Город', 'Сумма'], ['Ташкент', 1250.5]], Costs: [['rent', 300]] });
    const all = await read('book.xlsx', data);
    expect(all.parts).toEqual({ kind: 'sheet', titles: ['Sales', 'Costs'] });
    expect(all.text).toContain('Ташкент\t1250.5');
    expect(all.text).toContain('rent\t300');
    const one = await read('book.xlsx', data, { sheet: 'costs' });
    expect(one.text).not.toContain('Ташкент');
    await expect(read('book.xlsx', data, { sheet: 'Nope' })).rejects.toThrow(/Sheets: Sales, Costs/);
  }, 30000);

  it('reads slides and picks them by number', async () => {
    const data = await buildPptx(['First slide', 'Second &amp; last']);
    expect((await read('deck.pptx', data)).text).toContain('First slide');
    const second = await read('deck.pptx', data, { pages: '2' });
    expect(second.text).toContain('Second & last');
    expect(second.text).not.toContain('First');
  }, 30000);

  it('reads OpenDocument, RTF, HTML, mail and notebooks', async () => {
    const odt = await buildZip({
      mimetype: 'application/vnd.oasis.opendocument.text',
      'content.xml': '<office:document-content><office:body><office:text><text:p>Hello ODT</text:p></office:text></office:body></office:document-content>',
    });
    expect((await read('a.odt', odt)).text).toBe('Hello ODT');
    expect((await read('a.rtf', "{\\rtf1\\ansi\\ansicpg1251{\\fonttbl{\\f0 Arial;}}\\f0 \\'cf\\'f0\\'e8\\'e2\\'e5\\'f2\\par \\u1084?\\u1080?\\u1088?}")).text).toBe('Привет\nмир');
    const html = await read('a.html', '<html><head><script>bad()</script></head><body><h1>Title</h1><p>A &lt; B</p></body></html>');
    expect(html.text).toContain('A < B');
    expect(html.text).not.toContain('bad()');
    const mail = await read(
      'a.eml',
      ['From: a@example.com', 'Subject: =?UTF-8?B?0J/RgNC40LLQtdGC?=', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', Buffer.from('Тело письма').toString('base64')].join('\r\n'),
    );
    expect(mail.text).toContain('Привет');
    expect(mail.text).toContain('Тело письма');
    const notebook = await read('a.ipynb', JSON.stringify({ cells: [{ cell_type: 'code', source: ['print(1)'], outputs: [{ output_type: 'stream', text: ['1'] }] }] }));
    expect(notebook.text).toContain('print(1)');
  }, 30000);

  it('detects the encoding of old Russian text files', async () => {
    const cp1251 = Buffer.from([...'Привет, это старый файл'].map((c) => (c >= 'А' && c <= 'я' ? c.charCodeAt(0) - 0x410 + 0xc0 : c.charCodeAt(0))));
    const doc = await read('old.txt', cp1251);
    expect(doc.text).toBe('Привет, это старый файл');
    expect(doc.notes.join()).toContain('windows-1251');
    expect((await read('utf16.txt', Buffer.from('\ufeffwide', 'utf16le'))).text).toBe('wide');
  });

  it('lists an archive and reads one file from it', async () => {
    const data = await buildZip({ 'docs/note.txt': 'inside the zip', 'inner.xlsx': buildXlsx({ S: [['cell']] }) });
    const list = await read('pack.zip', data);
    expect(list.text).toContain('docs/note.txt');
    expect((await read('pack.zip', data, { entry: 'docs/note.txt' })).text).toBe('inside the zip');
    expect((await read('pack.zip', data, { entry: 'inner.xlsx' })).text).toContain('cell');
    await expect(read('pack.zip', data, { entry: 'nope' })).rejects.toThrow();
  }, 30000);

  it('describes a SQLite database without changing it', async () => {
    const { DatabaseSync } = await import('node:sqlite');
    const file = path.join(dir, 'data.db');
    const db = new DatabaseSync(file);
    db.exec("CREATE TABLE people(name TEXT); INSERT INTO people VALUES ('Анна')");
    db.close();
    const before = fs.readFileSync(file);
    const doc = await readDocument(file);
    expect(doc.text).toContain('people');
    expect(doc.text).toContain('Анна');
    expect(fs.readFileSync(file).equals(before)).toBe(true);
  });

  it('pages, continues and searches long documents', async () => {
    const pdf = buildPdf('page one alpha', 'page two beta', 'page three alpha');
    const two = await read('long.pdf', pdf, { pages: '2' });
    expect(two).toMatchObject({ pages: 3 });
    expect(two.text).toBe('--- Page 2 ---\npage two beta');
    const found = await read('long.pdf', pdf, { query: 'ALPHA' });
    expect(found.text).toContain('[page 1]');
    expect(found.text).toContain('[page 3]');
    expect(found.text).not.toContain('beta');

    const text = Array.from({ length: 500 }, (_, i) => `line ${i}`).join('\n');
    const first = await read('long.txt', text, { maxChars: 1000 });
    const next = await read('long.txt', text, { maxChars: 100000, offset: 1000 });
    expect(first.text + next.text).toBe(text);
    expect(formatDocument(first)).toContain('Continue with offset=1000');
  }, 30000);

  it('understands page ranges', () => {
    expect(parsePageRange('1,4-6', 10)).toEqual([0, 3, 4, 5]);
    expect(parsePageRange('9-', 10)).toEqual([8, 9]);
    expect(() => parsePageRange('20', 10)).toThrow(/has 10/);
    expect(() => parsePageRange('x', 10)).toThrow(/Cannot understand/);
  });

  it.runIf(process.platform === 'win32')('recognizes the text of a picture', async () => {
    const doc = await readDocument(path.join(__dirname, 'fixtures', 'ocr-sample.png'));
    expect(doc.text).toContain('INVOICE 4821');
    expect(doc.notes.join()).toContain('OCR');
  }, 60000);
});
