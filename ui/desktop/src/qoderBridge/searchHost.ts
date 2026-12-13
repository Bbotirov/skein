import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  dedupeHits,
  extractMessageText,
  findRanges,
  isUserVisible,
  makeSnippet,
  parseRipgrepJson,
  type FileSearchHit,
  type MessageSearchHit,
} from '../shared/search';

const SKIP_DIRS = new Set(['.git', 'node_modules', '.venv', 'venv', 'dist', 'out', 'build', '.next', '__pycache__', 'target']);
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_WALK_FILES = 4000;
const RG_TIMEOUT_MS = 8000;

interface SqliteStatement {
  all: (...params: unknown[]) => Array<Record<string, unknown>>;
}
interface SqliteDb {
  prepare: (sql: string) => SqliteStatement;
  close: () => void;
}
type SqliteModule = { DatabaseSync: new (file: string, opts: { readOnly: boolean }) => SqliteDb };

/** Goose keeps sessions in `<data>/sessions/sessions.db`; without GOOSE_PATH_ROOT it uses the per-user default. */
export function gooseSessionsDb(gooseRoot: string | undefined): string {
  const dataDir = gooseRoot
    ? path.join(gooseRoot, 'data')
    : process.platform === 'win32'
      ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Block', 'goose', 'data')
      : path.join(os.homedir(), '.local', 'share', 'goose');
  return path.join(dataDir, 'sessions', 'sessions.db');
}

let cachedRg: string | null | undefined;

export function findRipgrep(): string | null {
  if (cachedRg !== undefined) return cachedRg;
  const explicit = process.env.SKEIN_RG_PATH?.trim();
  if (explicit && fs.existsSync(explicit)) return (cachedRg = explicit);
  const exe = process.platform === 'win32' ? 'rg.exe' : 'rg';
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir.replace(/^"|"$/g, ''), exe);
    if (fs.existsSync(candidate)) return (cachedRg = candidate);
  }
  return (cachedRg = null);
}

function runRipgrep(rg: string, cwd: string, query: string, limit: number): Promise<{ hits: FileSearchHit[]; truncated: boolean }> {
  return new Promise((resolve) => {
    const args = ['--json', '--fixed-strings', '--ignore-case', '--max-count', '5', '--max-filesize', '1M', '--max-columns', '500', '--', query, '.'];
    const child = spawn(rg, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    let truncated = false;
    const finish = () => {
      clearTimeout(timer);
      const hits = parseRipgrepJson(out, cwd);
      resolve({ hits: hits.slice(0, limit), truncated: truncated || hits.length > limit });
    };
    const timer = setTimeout(() => {
      truncated = true;
      child.kill();
    }, RG_TIMEOUT_MS);
    child.stdout.on('data', (chunk: Buffer) => {
      out += chunk.toString('utf8');
      if (out.length > 4 * 1024 * 1024) {
        truncated = true;
        child.kill();
      }
    });
    child.on('error', () => finish());
    child.on('close', () => finish());
  });
}

/**
 * Fallback without ripgrep. S25 reliability: asynchronous (fs.promises), so a large folder never
 * freezes the main process; a 4000-file budget and an 8 s deadline mark the result truncated.
 */
export async function builtinSearch(cwd: string, query: string, limit: number): Promise<{ hits: FileSearchHit[]; truncated: boolean }> {
  const hits: FileSearchHit[] = [];
  let files = 0;
  let truncated = false;
  const deadline = Date.now() + RG_TIMEOUT_MS;
  const full = () => hits.length >= limit || files >= MAX_WALK_FILES || Date.now() > deadline;
  const walk = async (dir: string): Promise<void> => {
    if (full()) return;
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (full()) {
        truncated = true;
        return;
      }
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name) && !e.isSymbolicLink()) await walk(abs);
        continue;
      }
      if (!e.isFile()) continue;
      files += 1;
      let buf: Buffer;
      try {
        if ((await fs.promises.stat(abs)).size > MAX_FILE_BYTES) continue;
        buf = await fs.promises.readFile(abs);
      } catch {
        continue;
      }
      if (buf.includes(0)) continue;
      const rel = path.relative(cwd, abs).replace(/\\/g, '/');
      const lines = buf.toString('utf8').split(/\r?\n/);
      let perFile = 0;
      for (let i = 0; i < lines.length && perFile < 5; i++) {
        const ranges = findRanges(lines[i], query);
        if (ranges.length === 0) continue;
        perFile += 1;
        const text = lines[i].slice(0, 400);
        hits.push({ kind: 'file', id: `${rel}:${i + 1}`, path: rel, line: i + 1, text, ranges: ranges.filter((r) => r.end <= text.length) });
        if (hits.length >= limit) break;
      }
    }
  };
  await walk(cwd);
  return { hits, truncated };
}

export async function searchFiles(
  cwd: string | null,
  query: string,
  limit = 100,
): Promise<{ hits: FileSearchHit[]; engine: 'ripgrep' | 'builtin' | 'none'; truncated: boolean }> {
  if (!cwd || !query.trim() || !fs.existsSync(cwd)) return { hits: [], engine: 'none', truncated: false };
  const rg = findRipgrep();
  if (rg) {
    const res = await runRipgrep(rg, cwd, query, limit);
    return { ...res, engine: 'ripgrep' };
  }
  return { ...(await builtinSearch(cwd, query, limit)), engine: 'builtin' };
}

function loadSqlite(): SqliteModule | null {
  try {
    const getBuiltin = (process as unknown as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule;
    return (getBuiltin?.('node:sqlite') as SqliteModule | undefined) ?? null;
  } catch {
    return null;
  }
}

/** Ids from `ids` that exist as user sessions in Goose's store (read-only). */
export function existingGooseSessions(dbFile: string, ids: string[]): Set<string> {
  const found = new Set<string>();
  if (ids.length === 0 || !fs.existsSync(dbFile)) return found;
  const sqlite = loadSqlite();
  if (!sqlite) return found;
  let db: SqliteDb | null = null;
  try {
    db = new sqlite.DatabaseSync(dbFile, { readOnly: true });
    const rows = db
      .prepare(`SELECT id FROM sessions WHERE session_type = 'user' AND id IN (${ids.map(() => '?').join(',')})`)
      .all(...ids);
    for (const row of rows) found.add(String(row.id));
  } catch {
    // An unreadable store means nothing can be confirmed; show nothing extra.
  } finally {
    db?.close();
  }
  return found;
}

/** `parent_session_id` of a Goose sub_agent session (read-only), or null. */
export function gooseParentSession(dbFile: string, sessionId: string): string | null {
  if (!sessionId || !fs.existsSync(dbFile)) return null;
  const sqlite = loadSqlite();
  if (!sqlite) return null;
  let db: SqliteDb | null = null;
  try {
    db = new sqlite.DatabaseSync(dbFile, { readOnly: true });
    const row = db.prepare(`SELECT parent_session_id AS p FROM sessions WHERE id = ? AND session_type = 'sub_agent'`).all(sessionId)[0];
    return row && typeof row.p === 'string' && row.p ? row.p : null;
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

/** Read-only scan of Goose's own message store; newest messages first. */
export function searchMessages(
  dbFile: string,
  query: string,
  sessionId: string | null,
  limit = 60,
): { hits: MessageSearchHit[]; truncated: boolean } {
  const q = query.trim();
  if (!q || !fs.existsSync(dbFile)) return { hits: [], truncated: false };
  const sqlite = loadSqlite();
  if (!sqlite) return { hits: [], truncated: false };
  let db: SqliteDb | null = null;
  try {
    db = new sqlite.DatabaseSync(dbFile, { readOnly: true });
    const asciiSafe = /^[\x20-\x7e]+$/.test(q) && !/["\\%_]/.test(q);
    const where = [`m.role IN ('user','assistant')`, `s.session_type = 'user'`];
    const params: unknown[] = [];
    if (asciiSafe) {
      where.push('m.content_json LIKE ?');
      params.push(`%${q}%`);
    }
    if (sessionId) {
      where.push('m.session_id = ?');
      params.push(sessionId);
    }
    const rows = db
      .prepare(
        `SELECT m.id, m.message_id, m.session_id, m.role, m.content_json, m.metadata_json, m.created_timestamp, s.name AS title
         FROM messages m JOIN sessions s ON s.id = m.session_id
         WHERE ${where.join(' AND ')} ORDER BY m.id DESC LIMIT 5000`,
      )
      .all(...params);
    const hits: MessageSearchHit[] = [];
    for (const row of rows) {
      if (!isUserVisible(row.metadata_json as string | null)) continue;
      const text = extractMessageText(String(row.content_json ?? ''));
      if (!text || findRanges(text, q, 1).length === 0) continue;
      const { snippet, ranges } = makeSnippet(text, q);
      hits.push({
        kind: 'message',
        id: `${row.session_id}:${row.message_id ?? row.id}`,
        sessionId: String(row.session_id),
        sessionTitle: String(row.title || 'Untitled session'),
        role: row.role === 'user' ? 'user' : 'assistant',
        snippet,
        ranges,
        createdAt: Number(row.created_timestamp) || 0,
      });
      if (hits.length > limit) break;
    }
    const unique = dedupeHits(hits);
    return { hits: unique.slice(0, limit), truncated: unique.length > limit };
  } catch (err) {
    console.warn('[search] message search failed:', err instanceof Error ? err.message : err);
    return { hits: [], truncated: false };
  } finally {
    db?.close();
  }
}
