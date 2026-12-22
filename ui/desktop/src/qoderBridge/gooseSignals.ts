import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Provider retry policy. Goose (oi_kit_provider_types::retry) executes it; Skein mirrors it
 * to describe and surface retries. Verified against goose 1.62 with the S16-3 mock:
 * 429/5xx → attempts at ~1s/2s/4s, at most 3 retries, no retry once the stream has started.
 */
export const RETRY_POLICY = {
  maxRetries: 3,
  baseDelayMs: 1000,
  multiplier: 2,
} as const;

export type RetryFailure =
  | { kind: 'http'; status: number }
  | { kind: 'timeout' }
  | { kind: 'network' }
  | { kind: 'other' };

export function retryDelayMs(retryNumber: number): number {
  return RETRY_POLICY.baseDelayMs * RETRY_POLICY.multiplier ** Math.max(0, retryNumber - 1);
}

export function isRetryableFailure(failure: RetryFailure): boolean {
  if (failure.kind === 'timeout' || failure.kind === 'network') return true;
  if (failure.kind === 'http') return failure.status === 429 || (failure.status >= 500 && failure.status <= 599);
  return false;
}

export function shouldRetry(input: {
  failure: RetryFailure;
  retriesSoFar: number;
  firstTokenReceived: boolean;
}): boolean {
  if (input.firstTokenReceived) return false;
  if (input.retriesSoFar >= RETRY_POLICY.maxRetries) return false;
  return isRetryableFailure(input.failure);
}

export interface GooseRetrySignal {
  sessionId: string;
  attempt: number;
  max: number;
  reason: string;
}

export interface GooseBackoffSignal {
  sessionId: string;
  delayMs: number;
}

interface GooseLogLine {
  target?: string;
  fields?: { message?: string };
  span?: Record<string, unknown>;
  spans?: Array<Record<string, unknown>>;
}

function sessionIdOf(line: GooseLogLine): string | null {
  const candidates = [line.span, ...(line.spans ?? [])];
  for (const span of candidates) {
    const id = span?.['session.id'] ?? span?.['gen_ai.conversation.id'];
    if (typeof id === 'string' && id) return id;
  }
  return null;
}

export function describeRetryReason(raw: string): string {
  if (/RateLimit|429/i.test(raw)) return 'rate limit (429)';
  const status = /\b(5\d\d)\b/.exec(raw)?.[1];
  if (status) return `server error ${status}`;
  if (/timed? ?out|timeout/i.test(raw)) return 'timeout';
  if (/connect|network|dns|reset/i.test(raw)) return 'network error';
  return raw.slice(0, 80);
}

function parseJsonLine(text: string): GooseLogLine | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    return JSON.parse(trimmed) as GooseLogLine;
  } catch {
    return null;
  }
}

export function parseGooseRetryLine(text: string, singleActiveSession?: string): GooseRetrySignal | null {
  const line = parseJsonLine(text);
  const message = line?.fields?.message;
  if (!line || typeof message !== 'string') return null;
  const m = /retrying \((\d+)\/(\d+)\):\s*(.*)$/s.exec(message);
  if (!m) return null;
  const sessionId = sessionIdOf(line) ?? (line.target === 'oi_kit_provider_types::retry' ? singleActiveSession : undefined);
  if (!sessionId) return null;
  return { sessionId, attempt: Number(m[1]), max: Number(m[2]), reason: describeRetryReason(m[3]) };
}

export function parseGooseBackoffLine(text: string, singleActiveSession?: string): GooseBackoffSignal | null {
  const line = parseJsonLine(text);
  const message = line?.fields?.message;
  if (!line || typeof message !== 'string') return null;
  const m = /Backing off for ([\d.]+)(ms|s) before retry/.exec(message);
  if (!m) return null;
  const sessionId = sessionIdOf(line) ?? (line.target === 'oi_kit_provider_types::retry' ? singleActiveSession : undefined);
  if (!sessionId) return null;
  const value = Number(m[1]);
  return { sessionId, delayMs: Math.round(m[2] === 's' ? value * 1000 : value) };
}

/** Incrementally reads JSON lines appended to the newest goose log under <gooseRoot>/state/logs. */
export class GooseLogTail {
  private file: string | null = null;
  private offset = 0;
  private carry = '';
  private lastScan = 0;

  constructor(private readonly logsDir: string) {}

  private newestLog(): string | null {
    let best: { file: string; mtime: number } | null = null;
    const stack = [this.logsDir];
    while (stack.length) {
      const dir = stack.pop()!;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const ent of entries) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) stack.push(full);
        else if (ent.name.endsWith('.log')) {
          const mtime = fs.statSync(full).mtimeMs;
          if (!best || mtime > best.mtime) best = { file: full, mtime };
        }
      }
    }
    return best?.file ?? null;
  }

  /** Skips whatever is already in the current log so that only new lines are reported. */
  public prime(): void {
    this.file = this.newestLog();
    this.offset = this.file && fs.existsSync(this.file) ? fs.statSync(this.file).size : 0;
    this.carry = '';
    this.lastScan = Date.now();
  }

  public readNewLines(): string[] {
    const now = Date.now();
    if (!this.file || now - this.lastScan > 3000) {
      const newest = this.newestLog();
      this.lastScan = now;
      if (newest && newest !== this.file) {
        this.file = newest;
        this.offset = 0;
        this.carry = '';
      }
    }
    if (!this.file) return [];
    let size: number;
    try {
      size = fs.statSync(this.file).size;
    } catch {
      return [];
    }
    if (size < this.offset) this.offset = 0;
    if (size === this.offset) return [];
    const fd = fs.openSync(this.file, 'r');
    try {
      const buf = Buffer.alloc(size - this.offset);
      fs.readSync(fd, buf, 0, buf.length, this.offset);
      this.offset = size;
      const text = this.carry + buf.toString('utf8');
      const parts = text.split(/\r?\n/);
      this.carry = parts.pop() ?? '';
      return parts.filter(Boolean);
    } finally {
      fs.closeSync(fd);
    }
  }
}

export interface CompactionCount {
  total: number;
  manual: number;
}

/** Counts compaction requests goose recorded for a session (read-only access to sessions.db). */
export function countGooseCompactions(sessionsDb: string, sessionId: string): CompactionCount | null {
  if (!fs.existsSync(sessionsDb)) return null;
  const db = new DatabaseSync(sessionsDb, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout = 2000');
    const row = db
      .prepare(
        `SELECT
           SUM(CASE WHEN metadata_json LIKE '%"compaction":{"request":true%' THEN 1 ELSE 0 END) AS total,
           SUM(CASE WHEN metadata_json LIKE '%"compaction":{"request":true,"manual":true%' THEN 1 ELSE 0 END) AS manual
         FROM messages WHERE session_id = ?`,
      )
      .get(sessionId) as { total: number | null; manual: number | null } | undefined;
    return { total: Number(row?.total ?? 0), manual: Number(row?.manual ?? 0) };
  } finally {
    db.close();
  }
}
