// Spreadsheets, presentations, OpenDocument, e-books and the old binary Office formats.
import { Buffer } from 'node:buffer';
import { createRequire } from 'node:module';
import path from 'node:path';
import { decodeEntities, htmlToText } from './text.mjs';

const require = createRequire(import.meta.url);

export const MAX_UNPACKED_BYTES = 200 * 1024 * 1024;

export async function openZip(buffer) {
  const JSZip = require('jszip');
  return JSZip.loadAsync(buffer, {
    // Archives made by Windows Explorer in a Russian locale store names in cp866 without the UTF-8 flag.
    decodeFileName: (bytes) => {
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch {
        return new TextDecoder('ibm866').decode(bytes);
      }
    },
  });
}

export function unpackedSize(entry) {
  return entry._data?.uncompressedSize ?? 0;
}

export async function readZipEntry(entry, type) {
  if (unpackedSize(entry) > MAX_UNPACKED_BYTES) {
    throw new Error(`"${entry.name}" unpacks to more than ${MAX_UNPACKED_BYTES / (1024 * 1024)} MB`);
  }
  return entry.async(type);
}

/** Every sheet as tab-separated rows: `[{ name, text }]`. */
export function readSpreadsheet(buffer) {
  const XLSX = require('xlsx');
  const book = XLSX.read(buffer, { type: 'buffer', cellDates: true, dense: true });
  return book.SheetNames.map((name) => ({
    name,
    text: XLSX.utils
      .sheet_to_csv(book.Sheets[name], { FS: '\t', blankrows: false, dateNF: 'yyyy-mm-dd' })
      .replace(/\t+$/gm, ''),
  }));
}

function relationshipTargets(xml, typeSuffix) {
  const targets = new Map();
  for (const [tag] of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]+)"/.exec(tag)?.[1];
    const type = /\bType="([^"]+)"/.exec(tag)?.[1] ?? '';
    const target = /\bTarget="([^"]+)"/.exec(tag)?.[1];
    if (id && target && type.endsWith(typeSuffix)) targets.set(id, target);
  }
  return targets;
}

const drawingText = (xml) =>
  xml
    .split(/<\/a:p>/)
    .map((paragraph) =>
      [...paragraph.matchAll(/<a:t(?:\s[^>]*)?>([^<]*)<\/a:t>|<a:br\b[^>]*\/?>|<\/a:tc>/g)]
        .map((m) => (m[0].startsWith('<a:t>') || m[0].startsWith('<a:t ') ? decodeEntities(m[1]) : ' '))
        .join(''),
    )
    .map((line) => line.trimEnd())
    .filter(Boolean)
    .join('\n');

export async function readPptx(buffer) {
  const zip = await openZip(buffer);
  const read = async (name) => {
    const entry = zip.file(name);
    return entry ? readZipEntry(entry, 'string') : '';
  };
  const presentation = await read('ppt/presentation.xml');
  const slideTargets = relationshipTargets(await read('ppt/_rels/presentation.xml.rels'), '/slide');
  const order = [...presentation.matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)].map((m) => slideTargets.get(m[1])).filter(Boolean);
  const slides = [];
  for (const target of order) {
    const file = path.posix.join('ppt', target.replace(/^\/ppt\//, ''));
    const rels = await read(`${path.posix.dirname(file)}/_rels/${path.posix.basename(file)}.rels`);
    const [notesTarget] = relationshipTargets(rels, '/notesSlide').values();
    const notesXml = notesTarget ? await read(path.posix.join(path.posix.dirname(file), notesTarget)) : '';
    // The notes page repeats the slide number as a field; only typed text matters.
    const notes = drawingText(notesXml.replace(/<a:fld\b[\s\S]*?<\/a:fld>/g, ''));
    slides.push(`${drawingText(await read(file))}${notes ? `\n[Notes] ${notes}` : ''}`);
  }
  return slides;
}

export async function readOpenDocument(buffer) {
  const zip = await openZip(buffer);
  const entry = zip.file('content.xml');
  if (!entry) throw new Error('content.xml is missing: not an OpenDocument file');
  const xml = await readZipEntry(entry, 'string');
  const toText = (part) =>
    decodeEntities(
      part
        .replace(/<office:(automatic-styles|scripts|font-face-decls)\b[\s\S]*?<\/office:\1>/g, '')
        .replace(/<text:tab\s*\/>/g, '\t')
        .replace(/<text:line-break\s*\/>/g, '\n')
        .replace(/<text:s(?:\s+text:c="(\d+)")?\s*\/>/g, (_, n) => ' '.repeat(Number(n ?? 1)))
        .replace(/<\/table:table-cell>/g, '\t')
        .replace(/<\/(text:p|text:h|table:table-row)>/g, '\n')
        .replace(/<[^>]+>/g, ''),
    );
  const slides = xml.split(/<draw:page\b[^>]*>/).slice(1);
  return slides.length > 0 ? slides.map(toText) : [toText(xml)];
}

export async function readEpub(buffer) {
  const zip = await openZip(buffer);
  const container = await zip.file('META-INF/container.xml')?.async('string');
  const opfPath = /full-path="([^"]+)"/.exec(container ?? '')?.[1];
  const opfEntry = opfPath ? zip.file(opfPath) : null;
  if (!opfEntry) throw new Error('The e-book has no package file');
  const opf = await readZipEntry(opfEntry, 'string');
  const hrefById = new Map(
    [...opf.matchAll(/<(?:opf:)?item\b[^>]*>/g)].map(([tag]) => [/\bid="([^"]+)"/.exec(tag)?.[1], /\bhref="([^"]+)"/.exec(tag)?.[1]]),
  );
  const chapters = [];
  for (const [, id] of opf.matchAll(/<(?:opf:)?itemref\b[^>]*\bidref="([^"]+)"/g)) {
    const href = hrefById.get(id);
    const entry = href ? zip.file(path.posix.join(path.posix.dirname(opfPath), decodeURIComponent(href))) : null;
    if (entry) chapters.push(htmlToText(await readZipEntry(entry, 'string')).trim());
  }
  return chapters.filter(Boolean);
}

export async function readLegacyWord(buffer) {
  const WordExtractor = require('word-extractor');
  const doc = await new WordExtractor().extract(buffer);
  return [doc.getBody(), doc.getFootnotes(), doc.getEndnotes()].filter((part) => part?.trim()).join('\n\n');
}

function compoundFile(buffer) {
  return require('xlsx').CFB.read(buffer, { type: 'buffer' });
}

function compoundStream(file, name) {
  const index = file.FullPaths.findIndex((full) => full.endsWith(`/${name}`));
  return index >= 0 ? Buffer.from(file.FileIndex[index].content) : null;
}

const PPT_TEXT_CHARS = 4000;
const PPT_TEXT_BYTES = 4008;
const PPT_CONTAINER_VERSION = 0xf;

export function readLegacyPowerPoint(buffer) {
  const stream = compoundStream(compoundFile(buffer), 'PowerPoint Document');
  if (!stream) throw new Error('Not a PowerPoint file');
  const lines = [];
  let at = 0;
  while (at + 8 <= stream.length) {
    const version = stream.readUInt16LE(at) & 0xf;
    const type = stream.readUInt16LE(at + 2);
    const length = stream.readUInt32LE(at + 4);
    at += 8;
    if (version === PPT_CONTAINER_VERSION) continue;
    const body = stream.subarray(at, at + length);
    if (type === PPT_TEXT_CHARS) lines.push(body.toString('utf16le'));
    else if (type === PPT_TEXT_BYTES) lines.push(body.toString('latin1'));
    at += length;
  }
  return lines.map((line) => line.replace(/[\r\v]/g, '\n').trim()).filter(Boolean).join('\n\n');
}

export function readOutlookMessage(buffer) {
  const file = compoundFile(buffer);
  const property = (id) =>
    compoundStream(file, `__substg1.0_${id}001F`)?.toString('utf16le') ??
    compoundStream(file, `__substg1.0_${id}001E`)?.toString('latin1') ??
    '';
  const head = [
    ['From', property('0C1A')],
    ['To', property('0E04')],
    ['Subject', property('0037')],
  ].filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`);
  return `${head.join('\n')}\n\n${property('1000')}`;
}
