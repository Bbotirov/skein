export interface DeferredRenameOptions {
  delayMs?: number;
  onError?: (err: unknown) => void;
}

interface PendingRename {
  title: string;
  fn: (sessionId: string, title: string) => Promise<void>;
  timer: ReturnType<typeof setTimeout> | null;
  inFlight: Promise<void> | null;
}

/**
 * Keeps Goose session-title updates off the new-chat critical path: title writes are coalesced per
 * session, run after a short delay or on explicit flush, and a manual rename cancels pending ones.
 */
export class DeferredSessionRenamer {
  private readonly delayMs: number;
  private readonly onError?: (err: unknown) => void;
  private readonly pending = new Map<string, PendingRename>();
  private readonly inFlight = new Map<string, Promise<void>>();
  private disposed = false;

  constructor(opts: DeferredRenameOptions = {}) {
    this.delayMs = Math.max(0, opts.delayMs ?? 1500);
    this.onError = opts.onError;
  }

  public schedule(
    sessionId: string,
    title: string,
    fn: (sessionId: string, title: string) => Promise<void>,
  ): void {
    if (this.disposed) return;
    const prev = this.pending.get(sessionId);
    if (prev?.timer) clearTimeout(prev.timer);
    const entry: PendingRename = {
      title,
      fn,
      timer: null,
      inFlight: prev?.inFlight ?? null,
    };
    entry.timer = setTimeout(() => {
      entry.timer = null;
      void this.runEntry(sessionId, entry);
    }, this.delayMs);
    entry.timer.unref?.();
    this.pending.set(sessionId, entry);
  }

  public cancel(sessionId: string): void {
    const entry = this.pending.get(sessionId);
    if (entry?.timer) clearTimeout(entry.timer);
    this.pending.delete(sessionId);
  }

  private runEntry(sessionId: string, entry: PendingRename): Promise<void> {
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    const run = async (): Promise<void> => {
      try {
        await entry.fn(sessionId, entry.title);
      } catch (err) {
        try { this.onError?.(err); } catch { /* error callback must never break renaming queue */ }
      }
    };
    const prior = this.inFlight.get(sessionId) ?? entry.inFlight ?? Promise.resolve();
    const chained = prior.then(run, run);
    this.inFlight.set(sessionId, chained);
    void chained.then(() => {
      if (this.inFlight.get(sessionId) === chained) this.inFlight.delete(sessionId);
    });
    entry.inFlight = chained;
    if (this.pending.get(sessionId) === entry) this.pending.delete(sessionId);
    return chained;
  }

  /** Resolves once any already-started rename for sessionId has finished (pending timer not included). */
  public whenIdle(sessionId: string): Promise<void> {
    const cur = this.inFlight.get(sessionId);
    return cur ? cur.then(() => undefined, () => undefined) : Promise.resolve();
  }

  /** Runs the pending rename for one session immediately (e.g. once the prompt is already dispatched). */
  public runNow(sessionId: string): Promise<void> {
    const entry = this.pending.get(sessionId);
    if (!entry) return this.whenIdle(sessionId);
    return this.runEntry(sessionId, entry);
  }

  public async flush(): Promise<void> {
    const jobs: Promise<void>[] = [];
    for (const [sid, entry] of [...this.pending.entries()]) {
      jobs.push(this.runEntry(sid, entry));
    }
    await Promise.all(jobs);
    await Promise.all([...this.inFlight.values()]);
  }

  public dispose(): void {
    this.disposed = true;
    for (const entry of this.pending.values()) {
      if (entry.timer) clearTimeout(entry.timer);
    }
    this.pending.clear();
  }
}
