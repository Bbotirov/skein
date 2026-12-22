// Archives and databases: what is inside, without unpacking to disk.
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { openZip, readZipEntry, unpackedSize } from './office.mjs';

const run = promisify(execFile);
const MAX_LISTED = 2000;
const SAMPLE_ROWS = 5;
const MAX_CELL_CHARS = 200;

export async function listZip(buffer) {
  const zip = await openZip(buffer);
  const files = Object.values(zip.files).filter((entry) => !entry.dir);
  const lines = files.slice(0, MAX_LISTED).map((entry) => `${entry.name}\t${unpackedSize(entry)} bytes`);
  if (files.length > MAX_LISTED) lines.push(`… ${files.length - MAX_LISTED} more`);
  return { count: files.length, text: lines.join('\n') };
}

export async function extractZipEntry(buffer, name) {
  const zip = await openZip(buffer);
  const wanted = name.replace(/\\/g, '/');
  const entry = zip.file(wanted) ?? Object.values(zip.files).find((e) => !e.dir && e.name.toLowerCase() === wanted.toLowerCase());
  if (!entry) throw new Error(`No "${name}" in the archive: read it without \`entry\` to list the files`);
  return readZipEntry(entry, 'nodebuffer');
}

/** 7z, rar, tar.* and cab through the bsdtar that ships with Windows 10+ and macOS. */
export async function listWithTar(filePath) {
  const windowsTar = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  const { stdout } = await run(process.platform === 'win32' ? windowsTar : 'tar', ['-tf', filePath], {
    maxBuffer: 32 * 1024 * 1024,
    timeout: 60_000,
    windowsHide: true,
  });
  const files = stdout.split(/\r?\n/).filter((line) => line && !line.endsWith('/'));
  const lines = files.slice(0, MAX_LISTED);
  if (files.length > MAX_LISTED) lines.push(`… ${files.length - MAX_LISTED} more`);
  return { count: files.length, text: lines.join('\n') };
}

const quoted = (name) => `"${name.replace(/"/g, '""')}"`;

function cellText(value) {
  if (value === null) return 'NULL';
  if (value instanceof Uint8Array) return `<${value.length} bytes>`;
  const text = String(value).replace(/\s+/g, ' ');
  return text.length > MAX_CELL_CHARS ? `${text.slice(0, MAX_CELL_CHARS)}…` : text;
}

export async function describeSqlite(filePath) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(filePath, { readOnly: true });
  try {
    const tables = db.prepare("SELECT name, sql FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
    const parts = tables.map(({ name, sql }) => {
      try {
        const { n } = db.prepare(`SELECT count(*) AS n FROM ${quoted(name)}`).get();
        const rows = db.prepare(`SELECT * FROM ${quoted(name)} LIMIT ${SAMPLE_ROWS}`).all();
        const sample = rows.map((row) => Object.values(row).map(cellText).join('\t'));
        const columns = rows.length > 0 ? `${Object.keys(rows[0]).join('\t')}\n` : '';
        return `## ${name} (${n} rows)\n${sql ?? ''}\n${columns}${sample.join('\n')}`;
      } catch (err) {
        return `## ${name}\n${sql ?? ''}\n(cannot be read: ${err instanceof Error ? err.message : String(err)})`;
      }
    });
    return { count: tables.length, text: parts.join('\n\n') };
  } finally {
    db.close();
  }
}
