import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import {
  GooseLogTail,
  RETRY_POLICY,
  countGooseCompactions,
  describeRetryReason,
  parseGooseBackoffLine,
  parseGooseRetryLine,
  retryDelayMs,
  shouldRetry,
} from '../gooseSignals';

// Lines captured from goose 1.62 logs during the S16-3 retry probe (trimmed spans).
const RETRY_LINE =
  '{"timestamp":"2026-12-10T09:03:47.327607Z","level":"WARN","fields":{"message":"Request failed, retrying (1/3): RateLimitExceeded { details: \\"mock fault 429\\", retry_delay: None }"},"target":"oi_kit_provider_types::retry","span":{"session.id":"20261210_1","name":"stream_response_from_provider"}}';
const BACKOFF_LINE =
  '{"timestamp":"2026-12-10T09:03:47.328112Z","level":"INFO","fields":{"message":"Backing off for 1.158s before retry"},"target":"oi_kit_provider_types::retry","span":{"session.id":"20261210_1","name":"stream_response_from_provider"}}';
const SERVER_LINE =
  '{"fields":{"message":"Request failed, retrying (3/3): ServerError(\\"Server error (503 Service Unavailable) at http://127.0.0.1:1/v1/chat/completions\\")"},"target":"oi_kit_provider_types::retry","spans":[{"session.id":"20261210_2"}]}';

describe('retry policy (before first token only, 1s/2s/4s, max 3)', () => {
  it('uses exponential backoff 1s, 2s, 4s', () => {
    expect([1, 2, 3].map(retryDelayMs)).toEqual([1000, 2000, 4000]);
    expect(RETRY_POLICY.maxRetries).toBe(3);
  });

  it('retries 429/5xx/timeouts/network errors until 3 retries and never after the first token', () => {
    expect(shouldRetry({ failure: { kind: 'http', status: 429 }, retriesSoFar: 0, firstTokenReceived: false })).toBe(true);
    expect(shouldRetry({ failure: { kind: 'http', status: 503 }, retriesSoFar: 2, firstTokenReceived: false })).toBe(true);
    expect(shouldRetry({ failure: { kind: 'timeout' }, retriesSoFar: 1, firstTokenReceived: false })).toBe(true);
    expect(shouldRetry({ failure: { kind: 'http', status: 503 }, retriesSoFar: 3, firstTokenReceived: false })).toBe(false);
    expect(shouldRetry({ failure: { kind: 'http', status: 429 }, retriesSoFar: 0, firstTokenReceived: true })).toBe(false);
    expect(shouldRetry({ failure: { kind: 'http', status: 400 }, retriesSoFar: 0, firstTokenReceived: false })).toBe(false);
    expect(shouldRetry({ failure: { kind: 'http', status: 401 }, retriesSoFar: 0, firstTokenReceived: false })).toBe(false);
  });
});

describe('goose log signals', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });

  it('routes a provider retry without tracing spans only to an unambiguous session', () => {
    const fields = { message: 'Request failed, retrying (2/3): RateLimit' };
    const line = JSON.stringify({ fields, target: 'oi_kit_provider_types::retry' });
    expect(parseGooseRetryLine(line)).toBeNull();
    expect(parseGooseRetryLine(line, 'one')).toMatchObject({ sessionId: 'one', attempt: 2 });
    expect(parseGooseRetryLine(JSON.stringify({ fields }), 'one')).toBeNull();
    expect(parseGooseRetryLine(RETRY_LINE, 'one')?.sessionId).toBe('20261210_1');
  });

  it('parses retry and backoff lines with session ids', () => {
    expect(parseGooseRetryLine(RETRY_LINE)).toEqual({
      sessionId: '20261210_1',
      attempt: 1,
      max: 3,
      reason: 'rate limit (429)',
    });
    expect(parseGooseRetryLine(SERVER_LINE)).toMatchObject({ sessionId: '20261210_2', attempt: 3, reason: 'server error 503' });
    expect(parseGooseBackoffLine(BACKOFF_LINE)).toEqual({ sessionId: '20261210_1', delayMs: 1158 });
    expect(parseGooseRetryLine(BACKOFF_LINE)).toBeNull();
    expect(parseGooseRetryLine('not json')).toBeNull();
    expect(describeRetryReason('operation timed out')).toBe('timeout');
  });

  it('tails only lines appended after prime(), across partial writes', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-log-'));
    dirs.push(root);
    const day = path.join(root, 'cli', '2026-12-10');
    fs.mkdirSync(day, { recursive: true });
    const file = path.join(day, 'a.log');
    fs.writeFileSync(file, `${RETRY_LINE}\n`);
    const tail = new GooseLogTail(root);
    tail.prime();
    expect(tail.readNewLines()).toEqual([]);
    fs.appendFileSync(file, BACKOFF_LINE.slice(0, 40));
    expect(tail.readNewLines()).toEqual([]);
    fs.appendFileSync(file, `${BACKOFF_LINE.slice(40)}\n${SERVER_LINE}\n`);
    expect(tail.readNewLines()).toEqual([BACKOFF_LINE, SERVER_LINE]);
  });

  it('counts auto and manual compactions recorded in goose sessions.db', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-sdb-'));
    dirs.push(root);
    const dbPath = path.join(root, 'sessions.db');
    const db = new DatabaseSync(dbPath);
    db.exec('CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id TEXT, metadata_json TEXT)');
    const ins = db.prepare('INSERT INTO messages (session_id, metadata_json) VALUES (?, ?)');
    ins.run('s1', '{"userVisible":true,"agentVisible":true}');
    ins.run('s1', '{"userVisible":false,"agentVisible":false,"hideResponse":true,"operations":{"compaction":{"request":true,"manual":false}}}');
    ins.run('s1', '{"userVisible":false,"agentVisible":false,"compactionSummary":true}');
    ins.run('s1', '{"userVisible":false,"agentVisible":false,"operations":{"compaction":{"request":true,"manual":true}}}');
    ins.run('s2', '{"operations":{"compaction":{"request":true,"manual":false}}}');
    db.close();
    expect(countGooseCompactions(dbPath, 's1')).toEqual({ total: 2, manual: 1 });
    expect(countGooseCompactions(dbPath, 'missing')).toEqual({ total: 0, manual: 0 });
    expect(countGooseCompactions(path.join(root, 'nope.db'), 's1')).toBeNull();
  });
});
