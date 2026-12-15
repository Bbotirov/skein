import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import {
  PREVIEW_OFFICE_LIMIT_BYTES,
  classifyFile,
  type PreviewKind,
} from '../shared/filePreview';
import {
  OFFICE_MAX_COLS,
  OFFICE_MAX_ROWS,
  OFFICE_MAX_SHEETS,
  extractPptxSlideOutline,
  parseCsv,
  sanitizeOfficeHtml,
  sortSlidePaths,
  type CsvPreviewData,
  type DocxPreviewData,
  type OfficePreviewResult,
  type PptxPreviewData,
  type SheetData,
  type XlsxPreviewData,
} from '../shared/officePreview';
import { resolveResourcePath } from './providerConfig';

interface JSZipFileEntry {
  async(type: 'string'): Promise<string>;
}

interface JSZipArchive {
  files: Record<string, JSZipFileEntry | undefined>;
  file(name: string): JSZipFileEntry | null;
}

interface JSZipConstructor {
  loadAsync(data: Buffer | Uint8Array): Promise<JSZipArchive>;
}

let cachedJSZip: JSZipConstructor | null = null;

export function loadVendoredJSZip(): JSZipConstructor {
  if (cachedJSZip) return cachedJSZip;
  const candidates = [
    resolveResourcePath('mcp-servers', 'docs-reader', 'package.json'),
    resolveResourcePath('mcp-servers', 'ppt', 'package.json'),
  ];
  for (const pkgJson of candidates) {
    if (!fs.existsSync(pkgJson)) continue;
    try {
      const req = createRequire(pkgJson);
      const mod = req('jszip') as JSZipConstructor | { default?: JSZipConstructor };
      const ctor = typeof (mod as JSZipConstructor).loadAsync === 'function'
        ? (mod as JSZipConstructor)
        : (mod as { default?: JSZipConstructor }).default;
      if (ctor && typeof ctor.loadAsync === 'function') {
        cachedJSZip = ctor;
        return ctor;
      }
    } catch {
      // try next vendored location
    }
  }
  throw new Error('Vendored JSZip could not be located in mcp-servers.');
}

function countWords(text: string): number {
  const clean = text.replace(/<[^>]+>/g, ' ').trim();
  if (!clean) return 0;
  return clean.split(/\s+/).filter(Boolean).length;
}

export async function parseDocxBuffer(buf: Buffer): Promise<DocxPreviewData> {
  const res = await mammoth.convertToHtml({ buffer: buf });
  const safeHtml = sanitizeOfficeHtml(res.value || '');
  const warnings = (res.messages ?? [])
    .map((m) => m.message)
    .filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
    .slice(0, 20);
  return {
    kind: 'docx',
    html: safeHtml,
    wordCount: countWords(safeHtml),
    warnings,
  };
}

export function parseXlsxBuffer(buf: Buffer): XlsxPreviewData {
  const wb = XLSX.read(buf, { type: 'buffer', sheetRows: OFFICE_MAX_ROWS + 1 });
  const sheetNames = wb.SheetNames.slice(0, OFFICE_MAX_SHEETS);
  const sheets: SheetData[] = sheetNames.map((name) => {
    const ws = wb.Sheets[name];
    if (!ws) {
      return { name, rows: [], totalRows: 0, totalCols: 0, truncated: false };
    }
    const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
    const refRange = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']) : null;
    const totalRows = refRange ? Math.max(rawRows.length, refRange.e.r + 1) : rawRows.length;
    let totalCols = refRange ? refRange.e.c + 1 : 0;
    for (const r of rawRows) {
      if (Array.isArray(r) && r.length > totalCols) totalCols = r.length;
    }
    const cappedCols = Math.min(totalCols, OFFICE_MAX_COLS);
    const truncated = rawRows.length > OFFICE_MAX_ROWS || totalRows > OFFICE_MAX_ROWS || totalCols > OFFICE_MAX_COLS;
    const rows = rawRows.slice(0, OFFICE_MAX_ROWS).map((r) => {
      const arr = Array.isArray(r) ? r : [];
      const row: string[] = [];
      for (let c = 0; c < cappedCols; c++) {
        const val = arr[c];
        row.push(val === null || val === undefined ? '' : String(val));
      }
      return row;
    });
    return {
      name,
      rows,
      totalRows,
      totalCols,
      truncated,
    };
  });
  return { kind: 'xlsx', sheets };
}

export function parseCsvBuffer(buf: Buffer, ext = '.csv'): CsvPreviewData {
  const text = buf.toString('utf8');
  return parseCsv(text, { ext });
}

function resolveNotesPath(slidePath: string, relsXml: string | undefined, archive: JSZipArchive): string | undefined {
  if (relsXml) {
    const relRe = /<Relationship\b[^>]*Target\s*=\s*["']([^"']*notesSlide[^"']*)["'][^>]*>/i;
    const m = relRe.exec(relsXml);
    if (m) {
      const target = m[1].replace(/\\/g, '/');
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(slidePath), target));
      if (archive.file(resolved)) return resolved;
    }
  }
  const numMatch = /slide(\d+)\.xml$/i.exec(slidePath);
  if (numMatch) {
    const guess = `ppt/notesSlides/notesSlide${numMatch[1]}.xml`;
    if (archive.file(guess)) return guess;
  }
  return undefined;
}

export async function parsePptxBuffer(buf: Buffer): Promise<PptxPreviewData> {
  const JSZip = loadVendoredJSZip();
  const archive = await JSZip.loadAsync(buf);
  const slidePaths = sortSlidePaths(Object.keys(archive.files));
  const slides = [];
  for (let i = 0; i < slidePaths.length; i++) {
    const sp = slidePaths[i];
    const slideEntry = archive.file(sp);
    if (!slideEntry) continue;
    const slideXml = await slideEntry.async('string');

    const base = path.posix.basename(sp);
    const relsPath = `ppt/slides/_rels/${base}.rels`;
    const relsEntry = archive.file(relsPath);
    const relsXml = relsEntry ? await relsEntry.async('string') : undefined;
    const notesPath = resolveNotesPath(sp, relsXml, archive);
    const notesEntry = notesPath ? archive.file(notesPath) : null;
    const notesXml = notesEntry ? await notesEntry.async('string') : undefined;

    slides.push(extractPptxSlideOutline(slideXml, notesXml, i + 1));
  }
  return { kind: 'pptx', slides };
}

export async function parseOfficeFile(filePath: string, explicitKind?: PreviewKind): Promise<OfficePreviewResult> {
  try {
    const st = await fs.promises.stat(filePath);
    if (!st.isFile()) {
      return { ok: false, error: 'Target is not a regular file.' };
    }
    if (st.size > PREVIEW_OFFICE_LIMIT_BYTES) {
      return { ok: false, tooLarge: true, error: `File exceeds preview limit (${st.size} bytes).` };
    }
    const cls = classifyFile(filePath);
    const kind = explicitKind ?? cls.kind;
    const buf = await fs.promises.readFile(filePath);

    switch (kind) {
      case 'docx':
        return { ok: true, data: await parseDocxBuffer(buf) };
      case 'xlsx':
        return { ok: true, data: parseXlsxBuffer(buf) };
      case 'csv':
        return { ok: true, data: parseCsvBuffer(buf, cls.ext) };
      case 'pptx':
        return { ok: true, data: await parsePptxBuffer(buf) };
      default:
        return { ok: false, error: `Unsupported Office preview kind: ${kind}` };
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
