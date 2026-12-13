import type { BackgroundProcessInfo } from '../shared/tools';

export const MAX_RECENT_PROCESSES = 30;
const MAX_OUTPUT_CHARS = 20000;

export interface TrackedToolStart {
  toolId: string;
  name: string;
  summary?: string;
  input?: Record<string, unknown>;
}

export type TrackedToolEndStatus = 'done' | 'failed' | 'aborted';

function describeCommand(name: string, summary: string | undefined, input?: Record<string, unknown>): string {
  const cmd = input?.command ?? input?.cmd ?? input?.script;
  if (typeof cmd === 'string' && cmd.trim()) return cmd.trim();
  if (summary && summary.trim()) return `${name}: ${summary.trim()}`;
  if (input && Object.keys(input).length > 0) {
    const args = JSON.stringify(input);
    return `${name} ${args.length > 160 ? `${args.slice(0, 157)}…` : args}`;
  }
  return name;
}

/**
 * Tracks agent tool calls (as reported over ACP) as "processes": running ones plus a bounded
 * list of recently finished ones, newest first.
 */
export class ToolProcessTracker {
  private readonly items = new Map<string, BackgroundProcessInfo>();
  /** S25-K: background processes (bg_start), refreshed from their registry. */
  private background: BackgroundProcessInfo[] = [];

  constructor(
    private readonly onChange: (list: BackgroundProcessInfo[]) => void = () => undefined,
    private readonly now: () => number = Date.now,
    private readonly maxRecent = MAX_RECENT_PROCESSES,
  ) {}

  private key(sessionId: string, toolId: string): string {
    return `${sessionId}:${toolId}`;
  }

  public list(): BackgroundProcessInfo[] {
    return [...this.items.values(), ...this.background].sort((a, b) => {
      if ((a.status === 'running') !== (b.status === 'running')) return a.status === 'running' ? -1 : 1;
      return b.startedAt.localeCompare(a.startedAt);
    });
  }

  public get(id: string): BackgroundProcessInfo | undefined {
    return this.items.get(id) ?? this.background.find((p) => p.id === id);
  }

  /** Running tool calls (for PID lookup). */
  public running(): BackgroundProcessInfo[] {
    return [...this.items.values()].filter((p) => p.status === 'running');
  }

  /** Replaces the background list; emits only when something visible changed. */
  public setBackground(list: BackgroundProcessInfo[]): void {
    const sig = (l: BackgroundProcessInfo[]) => JSON.stringify(l.map((p) => [p.id, p.status, p.pid, p.sessionId, p.output.length, p.exitCode]));
    if (sig(list) === sig(this.background)) return;
    this.background = list;
    this.emit();
  }

  public setPid(id: string, pid: number): void {
    const info = this.items.get(id);
    if (!info || info.status !== 'running' || info.pid === pid) return;
    info.pid = pid;
    this.emit();
  }

  /** S25-K: live output of a running tool (full text so far), bounded like the final output. */
  public setLiveOutput(sessionId: string, toolId: string, text: string): void {
    const info = this.items.get(this.key(sessionId, toolId));
    if (!info || info.status !== 'running') return;
    const next = text.length > MAX_OUTPUT_CHARS ? `…${text.slice(-MAX_OUTPUT_CHARS)}` : text;
    if (next === info.output) return;
    info.output = next;
    this.emit();
  }

  /** The command's process tree was killed; the turn goes on with the tool's error. */
  public markKilled(id: string, note: string): void {
    const info = this.items.get(id);
    if (!info || info.status !== 'running') return;
    this.finish(info, 'cancelled', note);
    this.prune();
    this.emit();
  }

  private emit(): void {
    this.onChange(this.list());
  }

  private prune(): void {
    const finished = [...this.items.values()]
      .filter((p) => p.status !== 'running')
      .sort((a, b) => (b.endedAt ?? '').localeCompare(a.endedAt ?? ''));
    for (const old of finished.slice(this.maxRecent)) this.items.delete(old.id);
  }

  public start(sessionId: string, cwd: string, tool: TrackedToolStart): BackgroundProcessInfo {
    const id = this.key(sessionId, tool.toolId);
    const existing = this.items.get(id);
    if (existing) return existing;
    const info: BackgroundProcessInfo = {
      id,
      sessionId,
      toolCallId: tool.toolId,
      toolName: tool.name,
      command: describeCommand(tool.name, tool.summary, tool.input),
      cwd,
      pid: null,
      status: 'running',
      exitCode: null,
      output: '',
      startedAt: new Date(this.now()).toISOString(),
      kind: 'tool',
    };
    this.items.set(id, info);
    this.emit();
    return info;
  }

  public end(sessionId: string, toolId: string, status: TrackedToolEndStatus, output?: string): void {
    const id = this.key(sessionId, toolId);
    const info = this.items.get(id);
    if (!info || info.status !== 'running') return;
    // The final output replaces the live stream (it already contains it).
    if (output) info.output = '';
    this.finish(info, status === 'done' ? 'done' : status === 'aborted' ? 'cancelled' : 'failed', output);
    this.prune();
    this.emit();
  }

  /** Marks every running tool of a session as cancelled (after session/cancel or turn end). */
  public cancelSession(sessionId: string, note = '[Stopped by user — session/cancel sent]'): number {
    let n = 0;
    for (const info of this.items.values()) {
      if (info.sessionId === sessionId && info.status === 'running') {
        this.finish(info, 'cancelled', note);
        n += 1;
      }
    }
    if (n > 0) {
      this.prune();
      this.emit();
    }
    return n;
  }

  private finish(info: BackgroundProcessInfo, status: BackgroundProcessInfo['status'], output?: string): void {
    const ended = this.now();
    info.status = status;
    info.endedAt = new Date(ended).toISOString();
    info.durationMs = Math.max(0, ended - new Date(info.startedAt).getTime());
    if (output) {
      const merged = info.output ? `${info.output}\n${output}` : output;
      info.output = merged.length > MAX_OUTPUT_CHARS ? `…${merged.slice(-MAX_OUTPUT_CHARS)}` : merged;
    }
  }
}
