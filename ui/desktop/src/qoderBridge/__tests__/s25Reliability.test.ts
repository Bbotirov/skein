import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { RunReplayLog, isCoveredByReplay } from '../../shared/runReplay';
import { createDeltaCoalescer } from '../../shared/deltaCoalescer';
import type { StreamEvent } from '../../shared/chat';
import { rebuildRunningTurn } from '../../renderer/store/sessionStore';
import { CheckpointsHost } from '../checkpointsHost';
import { writeUtf8NoBomAtomic } from '../providerConfig';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-s25-rel-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const base = { sessionId: 's1', runId: 'r1', messageId: 'm1' } as const;

describe('run replay (renderer reload resync)', () => {
  it('stamps seq, merges consecutive deltas and keeps tool events', () => {
    const log = new RunReplayLog('s1', 'r1', 'm1');
    log.record({ type: 'run_start', ...base });
    log.record({ type: 'text_delta', ...base, delta: 'Hel' });
    const last = log.record({ type: 'text_delta', ...base, delta: 'lo' });
    expect(last.seq).toBe(3);
    log.record({ type: 'tool_start', ...base, groupId: 'g', tool: { id: 't1', name: 'shell', status: 'running' } as never });
    const snap = log.snapshot();
    expect(snap.lastSeq).toBe(4);
    expect(snap.events.map((e) => e.type)).toEqual(['run_start', 'text_delta', 'tool_start']);
    expect((snap.events[1] as { delta: string }).delta).toBe('Hello');
    expect(snap.events[1].seq).toBe(3);
  });

  it('drops live events already in the replay and keeps newer ones', () => {
    const log = new RunReplayLog('s1', 'r1', 'm1');
    const a = log.record({ type: 'text_delta', ...base, delta: 'a' });
    const snap = log.snapshot();
    const b = log.record({ type: 'text_delta', ...base, delta: 'b' });
    expect(isCoveredByReplay(a, [snap])).toBe(true);
    expect(isCoveredByReplay(b, [snap])).toBe(false);
    expect(isCoveredByReplay({ type: 'session_title', sessionId: 's1', title: 'x' }, [snap])).toBe(false);
  });

  it('a coalesced delta carries the newest seq', () => {
    const out: StreamEvent[] = [];
    let fire: () => void = () => undefined;
    const c = createDeltaCoalescer((ev) => out.push(ev), (fn) => {
      fire = fn;
      return () => undefined;
    });
    const log = new RunReplayLog('s1', 'r1', 'm1');
    c.push(log.record({ type: 'text_delta', ...base, delta: 'a' }));
    c.push(log.record({ type: 'text_delta', ...base, delta: 'b' }));
    fire();
    expect(out).toHaveLength(1);
    expect((out[0] as { seq?: number; delta: string })).toMatchObject({ delta: 'ab', seq: 2 });
  });

  it('rebuilds the running turn instead of goose replay copies after the last user message', () => {
    const log = new RunReplayLog('s1', 'r1', 'm1');
    log.record({ type: 'run_start', ...base });
    log.record({ type: 'text_delta', ...base, delta: 'live answer' });
    const messages = [
      { id: 'u0', role: 'user', timestamp: '', blocks: [{ type: 'text', text: 'old' }] },
      { id: 'a0', role: 'assistant', timestamp: '', blocks: [{ type: 'text', text: 'old answer' }] },
      { id: 'u1', role: 'user', timestamp: '', blocks: [{ type: 'text', text: 'now' }] },
      { id: 'goose-partial', role: 'assistant', timestamp: '', blocks: [{ type: 'text', text: 'live' }] },
    ] as never;
    const next = rebuildRunningTurn(messages, log.snapshot());
    expect(next.map((m) => m.id)).toEqual(['u0', 'a0', 'u1', 'm1']);
    expect(JSON.stringify(next[3].blocks)).toContain('live answer');
  });
});

describe('atomic writes', () => {
  it('writes through a temp file and leaves no temp behind', () => {
    const f = path.join(tmp, 'meta', 'session-meta.json');
    writeUtf8NoBomAtomic(f, '\ufeff{"a":1}\n');
    writeUtf8NoBomAtomic(f, '{"a":2}\n');
    expect(fs.readFileSync(f, 'utf8')).toBe('{"a":2}\n');
    expect(fs.readdirSync(path.dirname(f))).toEqual(['session-meta.json']);
  });
});

describe('checkpoints without git', () => {
  it('reports git as unavailable instead of failing silently', async () => {
    const host = new CheckpointsHost({ dataDir: tmp, gitBinary: path.join(tmp, 'no-such-git.exe') });
    const st = await host.gitStatus();
    expect(st.available).toBe(false);
    expect(st.error).toBeTruthy();
  });

  it('reports the version when git exists', async () => {
    const host = new CheckpointsHost({ dataDir: tmp });
    const st = await host.gitStatus();
    if (st.available) expect(st.version).toMatch(/git version/);
  });
});
