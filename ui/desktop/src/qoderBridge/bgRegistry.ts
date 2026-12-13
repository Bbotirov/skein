import fs from 'node:fs';
import path from 'node:path';
import type { BackgroundProcessInfo } from '../shared/tools';
import { killProcessTree } from './processTree';

const LOG_TAIL = 20000;

export interface BgRecord {
  id: string;
  pid: number | null;
  command: string;
  cwd: string;
  status: 'running' | 'done' | 'failed' | 'cancelled';
  exitCode: number | null;
  startedAt: string;
  endedAt?: string;
  log: string;
  /** Written by Skein once the bg_start tool result names this id. */
  sessionId?: string;
}

function tailFile(file: string, max = LOG_TAIL): string {
  try {
    const st = fs.statSync(file);
    const len = Math.min(st.size, max);
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, st.size - len);
    fs.closeSync(fd);
    const text = buf.toString('utf8');
    return st.size > max ? `…${text}` : text;
  } catch {
    return '';
  }
}

/** Ids named in a bg_start result ("Started bg-… (pid …)"). */
export function bgIdsInToolOutput(output: string | undefined): string[] {
  return [...(output ?? '').matchAll(/\bStarted (bg-[a-z0-9]+-[a-f0-9]{6})\b/g)].map((m) => m[1]);
}

/**
 * S25-K: the registry bg-process-mcp writes (one JSON + one log per process). Skein shows the
 * records in the Process manager and kills their trees; a record is tied to a task by the
 * bg_start tool result.
 */
export class BgRegistry {
  constructor(public readonly dir: string) {}

  public records(): BgRecord[] {
    let names: string[] = [];
    try {
      names = fs.readdirSync(this.dir).filter((f) => f.endsWith('.json'));
    } catch {
      return [];
    }
    const out: BgRecord[] = [];
    for (const f of names) {
      try {
        out.push(JSON.parse(fs.readFileSync(path.join(this.dir, f), 'utf8')) as BgRecord);
      } catch {
        // a record mid-write; next poll
      }
    }
    return out;
  }

  private write(rec: BgRecord): void {
    const file = path.join(this.dir, `${rec.id}.json`);
    const tmp = `${file}.skein.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(rec, null, 2), 'utf8');
    try {
      fs.renameSync(tmp, file);
    } catch {
      fs.writeFileSync(file, JSON.stringify(rec, null, 2), 'utf8');
      fs.rmSync(tmp, { force: true });
    }
  }

  public adopt(id: string, sessionId: string): void {
    const rec = this.records().find((r) => r.id === id);
    if (!rec || rec.sessionId === sessionId) return;
    this.write({ ...rec, sessionId });
  }

  public snapshot(): BackgroundProcessInfo[] {
    return this.records().map((r) => ({
      id: `bg:${r.id}`,
      sessionId: r.sessionId ?? '',
      toolCallId: r.id,
      toolName: 'bg_start',
      command: r.command,
      cwd: r.cwd,
      pid: r.pid,
      status: r.status,
      exitCode: r.exitCode,
      output: tailFile(r.log),
      startedAt: r.startedAt,
      ...(r.endedAt ? { endedAt: r.endedAt, durationMs: Math.max(0, Date.parse(r.endedAt) - Date.parse(r.startedAt)) } : {}),
      kind: 'background' as const,
    }));
  }

  public hasRunning(): boolean {
    return this.records().some((r) => r.status === 'running');
  }

  public kill(id: string): boolean {
    const rec = this.records().find((r) => r.id === id);
    if (!rec || rec.status !== 'running') return false;
    this.write({ ...rec, status: 'cancelled', endedAt: new Date().toISOString() });
    if (rec.pid) killProcessTree(rec.pid);
    return true;
  }

  public killAllRunning(): number {
    let n = 0;
    for (const r of this.records()) if (r.status === 'running' && this.kill(r.id)) n += 1;
    return n;
  }

  /** Drops finished records (and logs) beyond the newest `keep`. */
  public prune(keep = 30): void {
    const finished = this.records()
      .filter((r) => r.status !== 'running')
      .sort((a, b) => (b.endedAt ?? b.startedAt).localeCompare(a.endedAt ?? a.startedAt));
    for (const r of finished.slice(keep)) {
      fs.rmSync(path.join(this.dir, `${r.id}.json`), { force: true });
      fs.rmSync(r.log, { force: true });
    }
  }
}
