// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { afterAll, describe, expect, it } from 'vitest';
import { createPresentation } from '../../../resources/mcp-servers/ppt/ppt-core.mjs';
import { buildDocx, writeFixture } from './docFixtures.mjs';
import { loadVendoredJSZip, parseOfficeFile } from '../officePreview';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-office-'));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe('qoderBridge/officePreview', () => {
  it('reuses the vendored JSZip from mcp-servers', () => {
    const JSZip = loadVendoredJSZip();
    expect(typeof JSZip.loadAsync).toBe('function');
  });

  it('parses DOCX to sanitized HTML with word count', async () => {
    const docxPath = writeFixture(root, 'memo.docx', await buildDocx('Hello Office Preview'));
    const res = await parseOfficeFile(docxPath);
    expect(res.ok).toBe(true);
    expect(res.data?.kind).toBe('docx');
    if (res.data?.kind === 'docx') {
      expect(res.data.html).toContain('Hello Office Preview');
      expect(res.data.wordCount).toBe(3);
    }
  });

  it('parses multi-sheet XLSX workbooks via SheetJS', async () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Item', 'Qty'], ['Apples', 4]]), 'Summary');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Region', 'Rev'], ['EU', 900]]), 'Details');
    const xlsxPath = path.join(root, 'report.xlsx');
    fs.writeFileSync(xlsxPath, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));

    const res = await parseOfficeFile(xlsxPath);
    expect(res.ok).toBe(true);
    expect(res.data?.kind).toBe('xlsx');
    if (res.data?.kind === 'xlsx') {
      expect(res.data.sheets.map((s) => s.name)).toEqual(['Summary', 'Details']);
      expect(res.data.sheets[0].rows).toEqual([['Item', 'Qty'], ['Apples', '4']]);
      expect(res.data.sheets[1].rows).toEqual([['Region', 'Rev'], ['EU', '900']]);
    }
  });

  it('parses CSV files', async () => {
    const csvPath = writeFixture(root, 'metrics.csv', 'metric,value\nlatency,42\n');
    const res = await parseOfficeFile(csvPath);
    expect(res.ok).toBe(true);
    expect(res.data?.kind).toBe('csv');
    if (res.data?.kind === 'csv') {
      expect(res.data.rows).toEqual([['metric', 'value'], ['latency', '42']]);
    }
  });

  it('parses PPTX outline (titles, bullets, speaker notes) using vendored JSZip', async () => {
    const created = await createPresentation(
      {
        title: 'Launch Deck',
        subtitle: 'S22b',
        file_name: 'launch-deck',
        slides: [
          { title: 'Agenda', bullets: ['Canvas', 'MCP Apps'], notes: 'Mention outline mode.' },
          { title: 'Summary', bullets: ['All local'] },
        ],
      },
      { baseDir: root },
    );

    const res = await parseOfficeFile(created.file);
    expect(res.ok).toBe(true);
    expect(res.data?.kind).toBe('pptx');
    if (res.data?.kind === 'pptx') {
      expect(res.data.slides.length).toBe(3);
      expect(res.data.slides[0].title).toContain('Launch Deck');
      expect(res.data.slides[1].title).toBe('Agenda');
      expect(res.data.slides[1].body).toEqual(expect.arrayContaining(['Canvas', 'MCP Apps']));
      expect(res.data.slides[1].notes).toBe('Mention outline mode.');
    }
  });

  it('returns an error on corrupt Office files instead of throwing', async () => {
    const corrupt = writeFixture(root, 'broken.docx', Buffer.from('not-a-zip'));
    const res = await parseOfficeFile(corrupt);
    expect(res.ok).toBe(false);
    expect(res.error).toBeTruthy();
  });
});
