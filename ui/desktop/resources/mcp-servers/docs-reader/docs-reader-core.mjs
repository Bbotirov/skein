// Text from almost any local file. Works offline: no reader here touches the network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { describeSqlite, extractZipEntry, listWithTar, listZip } from './formats/archive.mjs';
import { MAX_OCR_PAGES, recognize } from './formats/ocr.mjs';
import {
  readEpub,
  readLegacyPowerPoint,
  readLegacyWord,
  readOpenDocument,
  readOutlookMessage,
  readPptx,
  readSpreadsheet,
} from './formats/office.mjs';
import { readPdf } from './formats/pdf.mjs';
import { decodeText, htmlToText, mailToText, notebookToText, rtfToText } from './formats/text.mjs';

const require = createRequire(import.meta.url);

export const MAX_DOCUMENT_BYTES = 100 * 1024 * 1024;
export const DEFAULT_MAX_CHARS = 60000;
const MAX_CHARS_LIMIT = 500000;
const CACHED_DOCUMENTS = 3;
const MAX_CACHED_CHARS = 20_000_000;
const MAX_MATCHES = 30;
const MATCH_CONTEXT_CHARS = 200;

const KIND_BY_EXTENSION = {
  pdf: 'pdf',
  docx: 'docx', docm: 'docx', dotx: 'docx', dotm: 'docx',
  doc: 'doc', dot: 'doc',
  xlsx: 'sheet', xlsm: 'sheet', xlsb: 'sheet', xltx: 'sheet', xltm: 'sheet', xls: 'sheet', xlt: 'sheet', ods: 'sheet', fods: 'sheet',
  pptx: 'pptx', pptm: 'pptx', ppsx: 'pptx', ppsm: 'pptx', potx: 'pptx',
  ppt: 'ppt', pps: 'ppt',
  odt: 'opendocument', ott: 'opendocument', odp: 'opendocument', odg: 'opendocument',
  epub: 'epub', fb2: 'fb2',
  rtf: 'rtf', ipynb: 'notebook',
  html: 'html', htm: 'html', xhtml: 'html',
  eml: 'mail', mht: 'mail', mhtml: 'mail', msg: 'msg',
  zip: 'zip', jar: 'zip', apk: 'zip', vsix: 'zip', nupkg: 'zip', whl: 'zip', cbz: 'zip',
  '7z': 'archive', rar: 'archive', tar: 'archive', gz: 'archive', tgz: 'archive', bz2: 'archive', xz: 'archive', zst: 'archive', cab: 'archive', iso: 'archive',
  sqlite: 'sqlite', sqlite3: 'sqlite', db: 'sqlite', db3: 'sqlite',
  png: 'image', jpg: 'image', jpeg: 'image', bmp: 'image', gif: 'image', tif: 'image', tiff: 'image', webp: 'image', heic: 'image', heif: 'image', avif: 'image',
};
const MEDIA_EXTENSIONS = new Set(['mp3', 'wav', 'flac', 'ogg', 'oga', 'opus', 'm4a', 'aac', 'wma', 'mp4', 'mkv', 'mov', 'avi', 'webm', 'wmv', 'm4v', 'mpg', 'mpeg', '3gp']);
const COMPOUND_KINDS = new Set(['doc', 'ppt', 'msg']);

const startsWith = (buffer, bytes) => bytes.every((byte, i) => buffer[i] === byte);

function kindByContent(buffer) {
  if (startsWith(buffer, [0x25, 0x50, 0x44, 0x46])) return 'pdf';
  if (startsWith(buffer, [0x50, 0x4b, 0x03, 0x04])) return 'zip';
  if (startsWith(buffer, [0xd0, 0xcf, 0x11, 0xe0])) return 'compound';
  if (buffer.subarray(0, 15).toString('latin1') === 'SQLite format 3') return 'sqlite';
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47]) || startsWith(buffer, [0xff, 0xd8, 0xff])) return 'image';
  if (buffer.subarray(0, 5).toString('latin1') === '{\\rtf') return 'rtf';
  if (/^\s*(<!doctype html|<html)/i.test(buffer.subarray(0, 256).toString('latin1'))) return 'html';
  return 'text';
}

/** The extension names the format; the first bytes settle files saved under the wrong one. */
function detectKind(ext, buffer) {
  const named = KIND_BY_EXTENSION[ext];
  const actual = kindByContent(buffer);
  if (!named) return actual;
  if (COMPOUND_KINDS.has(named) && actual !== 'compound') return named === 'doc' && actual === 'zip' ? 'docx' : actual;
  if (named === 'sqlite' && actual !== 'sqlite') return actual;
  return named;
}

function resolveDocument(filePath, baseDir) {
  if (typeof filePath !== 'string' || !filePath.trim()) throw new Error('path is required');
  const abs = path.resolve(baseDir || process.cwd(), filePath.trim());
  let stat;
  try {
    stat = fs.statSync(abs);
  } catch {
    throw new Error(`File not found: ${abs}`);
  }
  if (!stat.isFile()) throw new Error(`Not a file: ${abs}`);
  const ext = path.extname(abs).toLowerCase().slice(1);
  if (MEDIA_EXTENSIONS.has(ext)) {
    throw new Error(`"${path.basename(abs)}" is an audio or video file (${stat.size} bytes): there is no text to read in it`);
  }
  const readWhole = !['archive', 'sqlite'].includes(KIND_BY_EXTENSION[ext]);
  if (readWhole && stat.size > MAX_DOCUMENT_BYTES) {
    throw new Error(`File is larger than ${MAX_DOCUMENT_BYTES / (1024 * 1024)} MB: ${abs}`);
  }
  return { abs, ext, size: stat.size, mtimeMs: stat.mtimeMs };
}

function normalizeText(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const whole = (text) => ({ partKind: null, parts: [{ title: '', text: normalizeText(text) }] });
const numbered = (partKind, texts) => ({ partKind, parts: texts.map((text, i) => ({ title: String(i + 1), text: normalizeText(text) })) });
const readAsText = (buffer, name) => {
  const decoded = decodeText(buffer);
  if (!decoded) throw new Error(`"${name}" is a binary file (${buffer.length} bytes) of a type that has no readable text`);
  return decoded;
};

async function extract({ abs, ext, size }) {
  const name = path.basename(abs);
  const named = KIND_BY_EXTENSION[ext];
  if (named === 'archive') {
    const { count, text } = await listWithTar(abs);
    return { kind: ext, notes: [`Archive with ${count} file(s): only their names are listed.`], ...whole(text) };
  }
  const head = Buffer.alloc(Math.min(size, 256));
  const fd = fs.openSync(abs, 'r');
  try {
    fs.readSync(fd, head, 0, head.length, 0);
  } finally {
    fs.closeSync(fd);
  }
  const kind = detectKind(ext, head);
  if (kind === 'sqlite') {
    const { count, text } = await describeSqlite(abs);
    return { kind: 'sqlite', notes: [`Database with ${count} table(s): schema and the first rows of each.`], ...whole(text) };
  }
  if (kind === 'image') {
    const [page] = await recognize(abs);
    return { kind: ext || 'image', notes: [`Picture ${page.width}×${page.height}: the text was recognized (OCR) and may contain mistakes.`], ...whole(page.text) };
  }
  const buffer = fs.readFileSync(abs);
  const type = ext || kind;
  switch (kind) {
    case 'pdf':
      return { kind: 'pdf', notes: [], ...numbered('page', await readPdf(buffer)) };
    case 'docx':
      return { kind: type, notes: [], ...whole((await require('mammoth').extractRawText({ buffer })).value) };
    case 'doc':
      return { kind: type, notes: [], ...whole(await readLegacyWord(buffer)) };
    case 'sheet':
      return { kind: type, notes: [], partKind: 'sheet', parts: readSpreadsheet(buffer).map((s) => ({ title: s.name, text: s.text.trimEnd() })) };
    case 'pptx':
      return { kind: type, notes: [], ...numbered('slide', await readPptx(buffer)) };
    case 'ppt':
      return { kind: type, notes: [], ...whole(readLegacyPowerPoint(buffer)) };
    case 'opendocument': {
      const parts = await readOpenDocument(buffer);
      return { kind: type, notes: [], ...(parts.length > 1 ? numbered('slide', parts) : whole(parts[0])) };
    }
    case 'epub':
      return { kind: type, notes: [], ...numbered('chapter', await readEpub(buffer)) };
    case 'msg':
      return { kind: type, notes: [], ...whole(readOutlookMessage(buffer)) };
    case 'mail':
      return { kind: type, notes: [], ...whole(mailToText(buffer.toString('latin1'))) };
    case 'rtf':
      return { kind: type, notes: [], ...whole(rtfToText(buffer.toString('latin1'))) };
    case 'html':
      return { kind: type, notes: [], ...whole(htmlToText(readAsText(buffer, name).text)) };
    case 'fb2': {
      const source = readAsText(buffer, name).text;
      const encoding = /^<\?xml[^>]*encoding="([^"]+)"/i.exec(source)?.[1];
      const xml = encoding && !/^utf-?8$/i.test(encoding) ? new TextDecoder(encoding).decode(buffer) : source;
      return { kind: type, notes: [], ...whole(htmlToText(xml.replace(/<binary\b[\s\S]*?<\/binary>/g, ''))) };
    }
    case 'notebook':
      return { kind: type, notes: [], ...whole(notebookToText(readAsText(buffer, name).text)) };
    case 'zip': {
      const { count, text } = await listZip(buffer);
      return { kind: type, notes: [`Archive with ${count} file(s). Pass \`entry\` with a name from the list to read one.`], ...whole(text) };
    }
    default: {
      const { text, encoding } = readAsText(buffer, name);
      return {
        kind: ext || 'text',
        notes: encoding === 'utf-8' ? [] : [`Encoding: ${encoding}.`],
        partKind: null,
        parts: [{ title: '', text: text.replace(/\r\n?/g, '\n') }],
      };
    }
  }
}

const cache = new Map();

async function extractCached(file) {
  const key = `${file.abs}|${file.size}|${file.mtimeMs}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const doc = await extract(file);
  if (doc.parts.reduce((sum, part) => sum + part.text.length, 0) <= MAX_CACHED_CHARS) {
    cache.set(key, doc);
    if (cache.size > CACHED_DOCUMENTS) cache.delete(cache.keys().next().value);
  }
  return doc;
}

/** "2", "3-7", "1,4-6", "10-" → zero-based indexes. */
export function parsePageRange(range, total) {
  const wanted = new Set();
  for (const piece of String(range).split(',').map((p) => p.trim()).filter(Boolean)) {
    const m = /^(\d+)(?:\s*[-–]\s*(\d*))?$/.exec(piece);
    if (!m) throw new Error(`Cannot understand pages "${range}": use "3", "3-7" or "1,4-6"`);
    const from = Number(m[1]);
    let to = from;
    if (m[2] !== undefined) to = m[2] ? Number(m[2]) : total;
    for (let n = Math.max(1, from); n <= Math.min(to, total); n += 1) wanted.add(n - 1);
  }
  if (wanted.size === 0) throw new Error(`No pages "${range}": the document has ${total}`);
  return [...wanted].sort((a, b) => a - b);
}

function selectParts(doc, { pages, sheet }) {
  const all = doc.parts.map((_, i) => i);
  if (sheet !== undefined && sheet !== '') {
    if (doc.partKind !== 'sheet') throw new Error('`sheet` works for spreadsheets only');
    const wanted = String(sheet).trim().toLowerCase();
    const byName = doc.parts.findIndex((part) => part.title.toLowerCase() === wanted);
    const index = byName >= 0 ? byName : Number(wanted) - 1;
    if (!doc.parts[index]) throw new Error(`No sheet "${sheet}". Sheets: ${doc.parts.map((part) => part.title).join(', ')}`);
    return [index];
  }
  if (pages !== undefined && pages !== '') {
    if (!doc.partKind) throw new Error('This file has no pages: use `offset` to read further');
    return parsePageRange(pages, doc.parts.length);
  }
  return all;
}

async function recognizeEmptyPages(doc, file, selected) {
  if (doc.kind !== 'pdf') return [];
  const empty = selected.filter((i) => !doc.parts[i].text && !doc.parts[i].recognized);
  if (empty.length === 0) return [];
  const batch = empty.slice(0, MAX_OCR_PAGES);
  const rest = empty.slice(MAX_OCR_PAGES);
  try {
    for (const { page, text } of await recognize(file.abs, batch.map((i) => i + 1))) {
      doc.parts[page - 1] = { ...doc.parts[page - 1], text: normalizeText(text), recognized: true };
    }
  } catch (err) {
    return [`${empty.length} page(s) are scans without text. ${err instanceof Error ? err.message : String(err)}`];
  }
  return rest.length > 0
    ? [`${rest.length} more scanned page(s) were not recognized in this call: ask for them with pages="${rest[0] + 1}-${Math.min(rest[0] + MAX_OCR_PAGES, doc.parts.length)}".`]
    : [];
}

const partHeading = (doc, i) => `--- ${doc.partKind[0].toUpperCase()}${doc.partKind.slice(1)} ${doc.parts[i].title} ---`;

function joinParts(doc, selected) {
  if (doc.parts.length === 1 || !doc.partKind) return selected.map((i) => doc.parts[i].text).join('\n\n');
  // A document whose every page is empty has no text, whatever the headings say.
  if (selected.every((i) => !doc.parts[i].text)) return '';
  return selected.map((i) => `${partHeading(doc, i)}\n${doc.parts[i].text}`).join('\n\n');
}

function findMatches(doc, selected, query) {
  const needle = query.trim().toLowerCase();
  const words = needle.split(/\s+/);
  const matches = [];
  let total = 0;
  for (const i of selected) {
    const { text } = doc.parts[i];
    const lower = text.toLowerCase();
    const where = doc.partKind && doc.parts.length > 1 ? `${doc.partKind} ${doc.parts[i].title}` : '';
    const add = (at, length) => {
      total += 1;
      if (matches.length >= MAX_MATCHES) return;
      const from = Math.max(0, at - MATCH_CONTEXT_CHARS);
      const to = Math.min(text.length, at + length + MATCH_CONTEXT_CHARS);
      const place = where || `offset ${from}`;
      matches.push(`[${place}] ${from > 0 ? '…' : ''}${text.slice(from, to).trim()}${to < text.length ? '…' : ''}`);
    };
    let at = lower.indexOf(needle);
    if (at < 0 && words.length > 1) {
      let lineStart = 0;
      for (const line of lower.split('\n')) {
        if (words.every((word) => line.includes(word))) add(lineStart, line.length);
        lineStart += line.length + 1;
      }
      continue;
    }
    while (at >= 0) {
      add(at, needle.length);
      at = lower.indexOf(needle, at + Math.max(needle.length, MATCH_CONTEXT_CHARS));
    }
  }
  return { total, text: matches.join('\n\n') };
}

async function readEntry(file, options) {
  const buffer = await extractZipEntry(fs.readFileSync(file.abs), options.entry);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-docs-'));
  try {
    const name = path.posix.basename(options.entry.replace(/\\/g, '/')).replace(/[<>:"|?*]/g, '_');
    const inner = path.join(dir, name);
    fs.writeFileSync(inner, buffer);
    const doc = await readDocument(inner, { ...options, entry: undefined });
    return { ...doc, path: `${file.abs} → ${options.entry}` };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export async function readDocument(filePath, options = {}) {
  const { baseDir, maxChars = DEFAULT_MAX_CHARS, offset = 0, pages, sheet, query, entry } = options;
  const file = resolveDocument(filePath, baseDir);
  if (entry) return readEntry(file, options);
  const doc = await extractCached(file);
  const selected = selectParts(doc, { pages, sheet });
  const notes = [...doc.notes, ...(await recognizeEmptyPages(doc, file, selected))];
  if (selected.some((i) => doc.parts[i].recognized)) notes.push('Scanned pages were recognized (OCR): the text may contain mistakes.');
  let body = joinParts(doc, selected);
  if (query?.trim()) {
    const found = findMatches(doc, selected, query);
    notes.push(`Search for "${query.trim()}": ${found.total} place(s)${found.total > MAX_MATCHES ? `, the first ${MAX_MATCHES} are shown` : ''}.`);
    body = found.text;
  }
  const limit = Math.max(1000, Math.min(Number(maxChars) || DEFAULT_MAX_CHARS, MAX_CHARS_LIMIT));
  const start = Math.max(0, Math.floor(Number(offset) || 0));
  if (start > 0 && start >= body.length) throw new Error(`offset ${start} is past the end: the text has ${body.length} characters`);
  const end = Math.min(body.length, start + limit);
  return {
    path: file.abs,
    type: doc.kind,
    size: file.size,
    pages: doc.partKind === 'page' ? doc.parts.length : null,
    parts: doc.partKind ? { kind: doc.partKind, titles: doc.parts.map((part) => part.title) } : null,
    chars: body.length,
    offset: start,
    truncated: end < body.length,
    searched: Boolean(query?.trim()),
    notes,
    text: body.slice(start, end),
  };
}

function describeParts(parts) {
  if (!parts) return '';
  const count = `, ${parts.titles.length} ${parts.kind}(s)`;
  return parts.kind === 'sheet' ? `${count}: ${parts.titles.join(', ')}` : count;
}

export function formatDocument(doc) {
  const head = [`File: ${doc.path}`, `Type: ${doc.type.toUpperCase()}${describeParts(doc.parts)}, ${doc.chars} characters`];
  if (doc.offset > 0) head.push(`Note: starts at character ${doc.offset}.`);
  if (doc.truncated) {
    head.push(`Note: text truncated to ${doc.text.length} characters. Continue with offset=${doc.offset + doc.text.length}, or narrow it with pages, sheet or query.`);
  }
  for (const note of doc.notes) head.push(`Note: ${note}`);
  if (!doc.text && !doc.searched) head.push('Note: no text was found in this file.');
  return `${head.join('\n')}\n\n${doc.text}`;
}
