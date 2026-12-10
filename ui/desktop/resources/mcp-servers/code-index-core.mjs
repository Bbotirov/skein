// Local code index: SQLite FTS5 (BM25) over workspace text files, incremental by mtime/size.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const MAX_FILE_BYTES = 1024 * 1024;

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'out',
  'build',
  '.next',
  '.vite',
  '.turbo',
  '.cache',
  'coverage',
  'target',
  '__pycache__',
  '.venv',
  'venv',
  '.idea',
  '.gradle',
]);

const BINARY_EXT = new Set(
  (
    'png jpg jpeg gif webp bmp ico icns tif tiff psd svgz mp3 mp4 m4a wav ogg flac mov avi mkv webm ' +
    'zip gz tgz bz2 xz 7z rar tar jar war exe dll so dylib bin obj o a lib pdb class pyc wasm ' +
    'pdf doc docx xls xlsx ppt pptx odt woff woff2 ttf otf eot sqlite db db3 lock'
  ).split(' '),
);

export function indexDbPath(dataDir, root) {
  const key = crypto.createHash('sha1').update(path.resolve(root).toLowerCase()).digest('hex').slice(0, 16);
  return path.join(dataDir, 'code-index', `${key}.sqlite`);
}

export function openIndex(dataDir, root) {
  const dbPath = indexDbPath(dataDir, root);
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY, mtime INTEGER NOT NULL, size INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE VIRTUAL TABLE IF NOT EXISTS docs USING fts5(path, body, tokenize = "unicode61 tokenchars '_'");
  `);
  return { db, dbPath, root: path.resolve(root) };
}

function isIgnoredDir(name) {
  return IGNORED_DIRS.has(name) || name.startsWith('.tmp');
}

function looksBinary(buf) {
  const n = Math.min(buf.length, 8192);
  for (let i = 0; i < n; i += 1) if (buf[i] === 0) return true;
  return false;
}

function* walk(root) {
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (ent.isSymbolicLink()) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (!isIgnoredDir(ent.name)) stack.push(full);
      } else if (ent.isFile()) {
        yield full;
      }
    }
  }
}

export function indexWorkspace(index, { full = false } = {}) {
  const started = Date.now();
  const { db, root } = index;
  if (full) db.exec('DELETE FROM files; DELETE FROM docs;');
  const known = new Map(db.prepare('SELECT path, mtime, size FROM files').all().map((r) => [r.path, r]));
  const seen = new Set();
  const upsertFile = db.prepare('INSERT OR REPLACE INTO files (path, mtime, size) VALUES (?, ?, ?)');
  const delDoc = db.prepare('DELETE FROM docs WHERE path = ?');
  const insDoc = db.prepare('INSERT INTO docs (path, body) VALUES (?, ?)');
  const delFile = db.prepare('DELETE FROM files WHERE path = ?');
  let added = 0;
  let updated = 0;
  let skipped = 0;

  db.exec('BEGIN');
  try {
    for (const abs of walk(root)) {
      const rel = path.relative(root, abs).replace(/\\/g, '/');
      const ext = path.extname(abs).slice(1).toLowerCase();
      let st;
      try {
        st = fs.statSync(abs);
      } catch {
        continue;
      }
      if (BINARY_EXT.has(ext) || st.size > MAX_FILE_BYTES) {
        skipped += 1;
        continue;
      }
      seen.add(rel);
      const mtime = Math.round(st.mtimeMs);
      const prev = known.get(rel);
      if (prev && prev.mtime === mtime && prev.size === st.size) continue;
      let buf;
      try {
        buf = fs.readFileSync(abs);
      } catch {
        continue;
      }
      if (looksBinary(buf)) {
        seen.delete(rel);
        skipped += 1;
        continue;
      }
      delDoc.run(rel);
      insDoc.run(rel, buf.toString('utf8'));
      upsertFile.run(rel, mtime, st.size);
      if (prev) updated += 1;
      else added += 1;
    }
    let removed = 0;
    for (const rel of known.keys()) {
      if (!seen.has(rel)) {
        delDoc.run(rel);
        delFile.run(rel);
        removed += 1;
      }
    }
    db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run('lastIndexedAt', new Date().toISOString());
    db.exec('COMMIT');
    return { added, updated, removed, skipped, total: seen.size, durationMs: Date.now() - started };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function buildFtsQuery(query) {
  const tokens = String(query)
    .split(/[^\p{L}\p{N}_*]+/u)
    .map((t) => t.trim())
    .filter(Boolean);
  return tokens
    .map((t) => {
      const prefix = t.endsWith('*');
      const word = t.replace(/\*+$/, '');
      return word ? `"${word.replace(/"/g, '""')}"${prefix ? '*' : ''}` : '';
    })
    .filter(Boolean)
    .join(' ');
}

export function searchIndex(index, query, limit = 20) {
  const fts = buildFtsQuery(query);
  if (!fts) return [];
  const rows = index.db
    .prepare('SELECT path, body, bm25(docs) AS score FROM docs WHERE docs MATCH ? ORDER BY score LIMIT ?')
    .all(fts, Math.max(1, Math.min(100, limit)));
  const needles = fts
    .split(' ')
    .map((t) => t.replace(/^"|"\*?$/g, '').replace(/""/g, '"').toLowerCase())
    .filter(Boolean);
  return rows.map((r) => {
    const lines = String(r.body).split(/\r?\n/);
    let lineNo = 1;
    for (let i = 0; i < lines.length; i += 1) {
      const low = lines[i].toLowerCase();
      if (needles.some((n) => low.includes(n))) {
        lineNo = i + 1;
        break;
      }
    }
    const text = (lines[lineNo - 1] ?? '').trim().slice(0, 200);
    return { path: r.path, line: lineNo, score: Number(r.score.toFixed(4)), snippet: text };
  });
}

export function indexStatus(index) {
  const files = index.db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM files').get();
  const last = index.db.prepare("SELECT value FROM meta WHERE key = 'lastIndexedAt'").get();
  return {
    root: index.root,
    dbPath: index.dbPath,
    files: Number(files.n),
    totalBytes: Number(files.bytes),
    lastIndexedAt: last?.value ?? null,
  };
}

const SECRET_RULES = [
  { rule: 'aws-access-key', severity: 'high', re: /AKIA[0-9A-Z]{16}/ },
  { rule: 'private-key', severity: 'high', re: /-----BEGIN (?:RSA |EC |OPENSSH |)PRIVATE KEY-----/ },
  { rule: 'github-token', severity: 'high', re: /gh[pousr]_[A-Za-z0-9]{36,}/ },
  { rule: 'openai-style-key', severity: 'high', re: /\bsk-[A-Za-z0-9_-]{24,}/ },
  { rule: 'nvidia-api-key', severity: 'high', re: /\bnvapi-[A-Za-z0-9_-]{24,}/ },
  { rule: 'generic-secret-assignment', severity: 'medium', re: /(?:api[_-]?key|secret|password|token)\s*[:=]\s*["'][^"'\s]{12,}["']/i },
  { rule: 'eval-sink', severity: 'low', re: /\beval\s*\(/ },
];

export function scanSecrets(index, limit = 200) {
  const findings = [];
  for (const row of index.db.prepare('SELECT path, body FROM docs').iterate()) {
    const lines = String(row.body).split(/\r?\n/);
    for (let i = 0; i < lines.length && findings.length < limit; i += 1) {
      for (const r of SECRET_RULES) {
        if (r.re.test(lines[i])) {
          const masked = lines[i].trim().replace(/([A-Za-z0-9_-]{4})[A-Za-z0-9_-]{8,}/g, '$1••••').slice(0, 160);
          findings.push({ file: row.path, line: i + 1, rule: r.rule, severity: r.severity, preview: masked });
          break;
        }
      }
    }
    if (findings.length >= limit) break;
  }
  return findings;
}
