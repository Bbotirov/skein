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

/**
 * One session started ahead of the first message, while the user is still typing it: `session/new` takes
 * over a second inside goose. A spare is used only for the exact setup it was started with (`key`).
 */
export class SpareSession {
  private spare: Spare | null = null;

  constructor(private readonly idleMs: number = IDLE_MS) {}

  public prepare(key: string, port: SpareSessionPort): void {
    if (this.spare?.key === key) return;
    void this.discard();
    const sessionId = port.create();
    const expiry = setTimeout(() => void this.discard(), this.idleMs);
    expiry.unref?.();
    const spare: Spare = { key, sessionId, createdId: null, port, expiry };
    this.spare = spare;
    sessionId.then(
      (id) => {
        spare.createdId = id;
      },
      () => {
        if (this.spare === spare) this.forget();
      },
    );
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
      void this.discard();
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

  /** Drops the spare without calling the engine that owned it (it restarted or is gone). */
  public forget(): void {
    if (this.spare) clearTimeout(this.spare.expiry);
    this.spare = null;
  }
}
