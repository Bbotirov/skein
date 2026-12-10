// Text extraction for PDF and DOCX files. Local only: pdf-parse and mammoth never touch the network.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
// The package entry point of pdf-parse 1.1.1 runs a self-test when loaded without a parent module;
// the library file does not.
const pdfParse = require('pdf-parse/lib/pdf-parse.js');
const mammoth = require('mammoth');

export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
export const DEFAULT_MAX_CHARS = 60000;
export const SUPPORTED_EXTENSIONS = ['.pdf', '.docx'];

function resolveDocument(filePath, baseDir) {
  if (typeof filePath !== 'string' || !filePath.trim()) throw new Error('path is required');
  const abs = path.resolve(baseDir || process.cwd(), filePath.trim());
  const ext = path.extname(abs).toLowerCase();
  if (!SUPPORTED_EXTENSIONS.includes(ext)) {
    throw new Error(`Unsupported file type "${ext || '(none)'}": only .pdf and .docx are supported`);
  }
  let stat;
  try {
    stat = fs.statSync(abs);
  } catch {
    throw new Error(`File not found: ${abs}`);
  }
  if (!stat.isFile()) throw new Error(`Not a file: ${abs}`);
  if (stat.size > MAX_DOCUMENT_BYTES) {
    throw new Error(`File is larger than ${MAX_DOCUMENT_BYTES / (1024 * 1024)} MB: ${abs}`);
  }
  return { abs, ext, size: stat.size };
}

function normalizeText(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function readDocument(filePath, { baseDir, maxChars = DEFAULT_MAX_CHARS } = {}) {
  const { abs, ext, size } = resolveDocument(filePath, baseDir);
  const buffer = fs.readFileSync(abs);
  let text;
  let pages = null;
  if (ext === '.pdf') {
    // Small files come from Node's shared Buffer pool (byteOffset != 0); pdf.js 1.10 reads the whole
    // underlying ArrayBuffer, so hand it a copy that owns its memory.
    const res = await pdfParse(new Uint8Array(buffer));
    text = res.text;
    pages = res.numpages;
  } else {
    const res = await mammoth.extractRawText({ buffer });
    text = res.value;
  }
  const clean = normalizeText(text);
  const limit = Math.max(1000, Math.min(Number(maxChars) || DEFAULT_MAX_CHARS, 500000));
  const truncated = clean.length > limit;
  return {
    path: abs,
    type: ext.slice(1),
    size,
    pages,
    chars: clean.length,
    truncated,
    text: truncated ? clean.slice(0, limit) : clean,
  };
}

export function formatDocument(doc) {
  const head = [
    `File: ${doc.path}`,
    `Type: ${doc.type.toUpperCase()}${doc.pages ? `, ${doc.pages} page(s)` : ''}, ${doc.chars} characters`,
  ];
  if (doc.truncated) head.push(`Note: text truncated to ${doc.text.length} characters (pass a larger max_chars to read more).`);
  if (!doc.text) head.push('Note: no extractable text (scanned image PDF?).');
  return `${head.join('\n')}\n\n${doc.text}`;
}
