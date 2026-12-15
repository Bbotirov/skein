/**
 * S22b Block F: Pure types, CSV parser, Office HTML sanitizer + AST converter,
 * and PPTX slide XML outline extractor.
 */

export const OFFICE_MAX_ROWS = 500;
export const OFFICE_MAX_COLS = 100;
export const OFFICE_MAX_SHEETS = 50;

export interface DocxPreviewData {
  kind: 'docx';
  html: string;
  wordCount: number;
  warnings: string[];
}

export interface SheetData {
  name: string;
  rows: string[][];
  totalRows: number;
  totalCols: number;
  truncated: boolean;
}

export interface XlsxPreviewData {
  kind: 'xlsx';
  sheets: SheetData[];
}

export interface CsvPreviewData {
  kind: 'csv';
  delimiter: string;
  rows: string[][];
  totalRows: number;
  totalCols: number;
  truncated: boolean;
  rawText: string;
}

export interface PptxSlideOutline {
  index: number;
  title: string;
  body: string[];
  notes?: string;
}

export interface PptxPreviewData {
  kind: 'pptx';
  slides: PptxSlideOutline[];
}

export type OfficePreviewData =
  | DocxPreviewData
  | XlsxPreviewData
  | CsvPreviewData
  | PptxPreviewData;

export interface OfficePreviewResult {
  ok: boolean;
  data?: OfficePreviewData;
  tooLarge?: boolean;
  error?: string;
}

export function detectCsvDelimiter(sample: string, ext?: string): string {
  if (ext === '.tsv') return '\t';
  const lines = sample.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, 5);
  const candidates = [',', ';', '\t'];
  let best = ',';
  let bestScore = -1;
  for (const delim of candidates) {
    let score = 0;
    for (const line of lines) {
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') inQuotes = !inQuotes;
        else if (!inQuotes && ch === delim) score += 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }
  return bestScore > 0 ? best : ',';
}

/**
 * RFC 4180 compliant CSV/TSV parser supporting quoted fields, escaped quotes (""),
 * embedded newlines, and row/column caps.
 */
export function parseCsv(
  rawText: string,
  opts: { ext?: string; maxRows?: number; maxCols?: number } = {},
): CsvPreviewData {
  const clean = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;
  const maxRows = opts.maxRows ?? OFFICE_MAX_ROWS;
  const maxCols = opts.maxCols ?? OFFICE_MAX_COLS;
  const delimiter = detectCsvDelimiter(clean.slice(0, 8192), opts.ext);

  const allRows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i += 1;
      row.push(field);
      allRows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      allRows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    allRows.push(row);
  }

  // Drop trailing single empty row caused by trailing newline.
  while (allRows.length > 0 && allRows[allRows.length - 1].length === 1 && allRows[allRows.length - 1][0] === '') {
    allRows.pop();
  }

  const totalRows = allRows.length;
  let totalCols = 0;
  for (const r of allRows) {
    if (r.length > totalCols) totalCols = r.length;
  }

  const truncated = totalRows > maxRows || totalCols > maxCols;
  const cappedRows = allRows.slice(0, maxRows).map((r) => {
    const sliced = r.slice(0, maxCols);
    while (sliced.length < Math.min(totalCols, maxCols)) sliced.push('');
    return sliced;
  });

  return {
    kind: 'csv',
    delimiter,
    rows: cappedRows,
    totalRows,
    totalCols,
    truncated,
    rawText: clean.slice(0, 200_000),
  };
}

/**
 * Strips dangerous elements, event handlers, and unsafe URLs from mammoth-generated HTML.
 */
export function sanitizeOfficeHtml(html: string): string {
  let out = html;
  // Remove active / dangerous tags with their contents
  out = out.replace(/<(script|style|iframe|object|embed|svg|math|form|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  // Remove self-closing dangerous tags
  out = out.replace(/<(script|iframe|object|embed|link|meta|base|input|button|textarea|select)\b[^>]*\/?>/gi, '');
  // Remove inline event handlers (on*)
  out = out.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // Neutralize javascript:/vbscript:/data:text/html URLs in href/src
  out = out.replace(
    /\s+(href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (_m, attr: string, dq?: string, sq?: string, uq?: string) => {
      const val = (dq ?? sq ?? uq ?? '').trim();
      const lower = val.toLowerCase();
      if (
        lower.startsWith('javascript:') ||
        lower.startsWith('vbscript:') ||
        (lower.startsWith('data:') && !/^data:image\/(png|jpe?g|gif|webp|bmp);base64,/i.test(lower))
      ) {
        return '';
      }
      const escaped = val.replace(/"/g, '&quot;');
      return ` ${attr.toLowerCase()}="${escaped}"`;
    },
  );
  return out;
}

export type OfficeHtmlNode =
  | { kind: 'text'; text: string }
  | { kind: 'element'; tag: string; attrs: Record<string, string>; children: OfficeHtmlNode[] };

const ALLOWED_TAGS = new Set([
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'br', 'hr', 'strong', 'b', 'em', 'i', 'u', 's', 'sub', 'sup', 'code', 'pre', 'blockquote',
  'ul', 'ol', 'li',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'a', 'img', 'div', 'span',
]);

const VOID_TAGS = new Set(['br', 'hr', 'img']);

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, '\u00a0')
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) => {
      const code = parseInt(h, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    });
}

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([a-zA-Z0-9_-]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(raw))) {
    const key = m[1].toLowerCase();
    if (key === 'href' || key === 'src' || key === 'alt' || key === 'colspan' || key === 'rowspan') {
      attrs[key] = decodeHtmlEntities(m[2] ?? m[3] ?? m[4] ?? '');
    }
  }
  return attrs;
}

/**
 * Parses sanitized Office HTML into a safe node tree for React rendering without dangerouslySetInnerHTML.
 */
export function parseOfficeHtmlToNodes(safeHtml: string): OfficeHtmlNode[] {
  const root: OfficeHtmlNode[] = [];
  const stack: Array<{ tag: string; children: OfficeHtmlNode[] }> = [{ tag: 'root', children: root }];
  const tokenRe = /<(\/)?([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g;
  let m: RegExpExecArray | null;

  while ((m = tokenRe.exec(safeHtml))) {
    if (m[4] !== undefined) {
      const txt = decodeHtmlEntities(m[4]);
      if (txt) stack[stack.length - 1].children.push({ kind: 'text', text: txt });
      continue;
    }
    const closing = Boolean(m[1]);
    const tag = m[2].toLowerCase();
    const rawAttrs = m[3] ?? '';
    const selfClosing = VOID_TAGS.has(tag) || rawAttrs.trim().endsWith('/');

    if (!ALLOWED_TAGS.has(tag)) continue;

    if (closing) {
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    const node: Extract<OfficeHtmlNode, { kind: 'element' }> = {
      kind: 'element',
      tag,
      attrs: parseAttrs(rawAttrs),
      children: [],
    };
    stack[stack.length - 1].children.push(node);
    if (!selfClosing) {
      stack.push({ tag, children: node.children });
    }
  }
  return root;
}

export function sortSlidePaths(paths: readonly string[]): string[] {
  const slideNum = (p: string): number => {
    const m = /slide(\d+)\.xml$/i.exec(p);
    return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
  };
  return [...paths]
    .filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
    .sort((a, b) => slideNum(a) - slideNum(b));
}

function extractParagraphsFromXml(xml: string): string[] {
  const out: string[] = [];
  const pRe = /<a:p\b[^>]*>([\s\S]*?)<\/a:p>/gi;
  let pm: RegExpExecArray | null;
  while ((pm = pRe.exec(xml))) {
    const pBody = pm[1];
    const tRe = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>/gi;
    let tm: RegExpExecArray | null;
    const chunks: string[] = [];
    while ((tm = tRe.exec(pBody))) {
      chunks.push(decodeHtmlEntities(tm[1]));
    }
    const line = chunks.join('').replace(/\s+/g, ' ').trim();
    if (line) out.push(line);
  }
  return out;
}

/**
 * Extracts title, body bullet lines, and optional speaker notes from PPTX slide XML + notes XML.
 */
export function extractPptxSlideOutline(slideXml: string, notesXml: string | undefined, index: number): PptxSlideOutline {
  let title = '';
  const body: string[] = [];

  const spRe = /<p:sp\b[^>]*>([\s\S]*?)<\/p:sp>/gi;
  let sm: RegExpExecArray | null;
  while ((sm = spRe.exec(slideXml))) {
    const shapeXml = sm[1];
    const lines = extractParagraphsFromXml(shapeXml);
    if (lines.length === 0) continue;
    const isTitlePlaceholder = /<p:ph\b[^>]*type\s*=\s*["'](?:title|ctrTitle)["']/i.test(shapeXml);
    if (isTitlePlaceholder && !title) {
      title = lines[0];
      if (lines.length > 1) body.push(...lines.slice(1));
    } else {
      body.push(...lines);
    }
  }

  // Fallback for shapes outside <p:sp> (e.g. tables) or slides without title placeholder.
  if (!title && body.length === 0) {
    const allLines = extractParagraphsFromXml(slideXml);
    if (allLines.length > 0) {
      title = allLines[0];
      body.push(...allLines.slice(1));
    }
  } else if (!title && body.length > 0) {
    title = body.shift()!;
  }

  let notes: string | undefined;
  if (notesXml) {
    const noteLines: string[] = [];
    const noteSpRe = /<p:sp\b[^>]*>([\s\S]*?)<\/p:sp>/gi;
    let nsm: RegExpExecArray | null;
    while ((nsm = noteSpRe.exec(notesXml))) {
      const shapeXml = nsm[1];
      // Skip slide number placeholder inside notes
      if (/<p:ph\b[^>]*type\s*=\s*["']sldNum["']/i.test(shapeXml)) continue;
      noteLines.push(...extractParagraphsFromXml(shapeXml));
    }
    const joined = noteLines.join('\n').trim();
    if (joined) notes = joined;
  }

  return {
    index,
    title: title || `Slide ${index}`,
    body,
    ...(notes ? { notes } : {}),
  };
}
