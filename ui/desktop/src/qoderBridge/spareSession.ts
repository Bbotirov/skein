export interface SpareSessionPort {
  create: () => Promise<string>;
  remove: (sessionId: string) => Promise<void>;
}

interface Spare {
  key: string;
  sessionId: Promise<string>;
  createdId: string | null;
  port: SpareSessionPort;
  expiry: ReturnType<typeof setTimeout>;
}

const IDLE_MS = 10 * 60_000;

function safeCreate(port: SpareSessionPort): Promise<string> {
  try {
    return Promise.resolve(port.create());
  } catch (err) {
    return Promise.reject(err);
  }
}

/**
 * One session started ahead of the first message, while the user is still typing it. Replacement is
 * serialized: the previous spare's `session/delete` finishes before the next `session/new` starts,
 * so Goose never runs overlapping create/delete transactions or MCP spawns.
 */
export class SpareSession {
  private spare: Spare | null = null;

  constructor(private readonly idleMs: number = IDLE_MS) {}

  public prepare(key: string, port: SpareSessionPort): void {
    if (this.spare?.key === key) return;
    const prev = this.spare;
    if (!prev) {
      const sessionId = safeCreate(port);
      this.installSpare(key, port, sessionId);
      return;
    }
    clearTimeout(prev.expiry);
    this.spare = null;
    const sessionId = prev.sessionId
      .then(
        (id) => id,
        () => null,
      )
      .then(async (id) => {
        if (id !== null && id !== undefined) {
          try { await prev.port.remove(id); } catch { /* stale spare removal failure must not block replacement */ }
        }
        return safeCreate(port);
      });
    this.installSpare(key, port, sessionId);
  }

  private installSpare(key: string, port: SpareSessionPort, sessionId: Promise<string>): Spare {
    const expiry = setTimeout(() => { void this.discardEntry(spare); }, this.idleMs);
    expiry.unref?.();
    const spare: Spare = { key, sessionId, createdId: null, port, expiry };
    this.spare = spare;
    sessionId.then(
      (id) => { spare.createdId = id; },
      () => {
        if (this.spare === spare) this.forget();
      },
    );
    return spare;
  }

  /** Resolves once the spare for `key` has finished `session/new` (or immediately when key differs/absent). */
  public whenReady(key: string): Promise<void> {
    const spare = this.spare;
    if (!spare || spare.key !== key) return Promise.resolve();
    return spare.sessionId.then(() => undefined, () => undefined);
  }

  /** True while the session is only a spare: no task of the user runs in it yet. */
  public owns(sessionId: string): boolean {
    return this.spare?.createdId === sessionId;
  }

  /** The prepared session for this setup, or null when there is none and the caller must create one. */
  public async take(key: string): Promise<string | null> {
    const spare = this.spare;
    if (!spare) return null;
    if (spare.key !== key) {
      await this.discard();
      return null;
    }
    this.forget();
    return spare.sessionId.catch(() => null);
  }

  /** Drops the spare and deletes its session from the engine. */
  public async discard(): Promise<void> {
    const spare = this.spare;
    if (!spare) return;
    this.forget();
    await spare.sessionId.then((id) => spare.port.remove(id)).catch(() => undefined);
  }

  private async discardEntry(target: Spare): Promise<void> {
    if (this.spare !== target) return;
    this.forget();
    await target.sessionId.then((id) => target.port.remove(id)).catch(() => undefined);
  }

  /** Drops the spare without calling the engine that owned it (it restarted or is gone). */
  public forget(): void {
    if (this.spare) clearTimeout(this.spare.expiry);
    this.spare = null;
  }
}
