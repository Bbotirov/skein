/**
 * S25 K-P1: supervisor of the local `goose serve` backend.
 *
 * Watches one managed backend at a time. An unexpected exit, or a backend that stops answering
 * `GET /status` for several probes in a row, is restarted with a backoff; after too many restarts
 * in a short window the supervisor gives up and reports `down` (the UI says so instead of hanging).
 */
import type { Logger } from './gooseServe';

export type EngineSupervisorState = 'running' | 'restarting' | 'down';

export interface SupervisedBackend {
  readonly acpUrl: string;
  hasExited: () => boolean;
  cleanup: () => Promise<void>;
  /** Registers a callback for the process exit; called at most once per backend. */
  onExit: (cb: () => void) => void;
}

export interface EngineSupervisorSnapshot {
  state: EngineSupervisorState;
  restarts: number;
  lastError: string | null;
  lastRestartAt: number | null;
}

export interface EngineSupervisorOptions<B extends SupervisedBackend> {
  start: () => Promise<B>;
  probe: (acpUrl: string) => Promise<boolean>;
  /** The new backend is up; the caller swaps the lease and reconnects. */
  onRestarted: (next: B, previous: B) => void | Promise<void>;
  onStateChange?: (snapshot: EngineSupervisorSnapshot) => void;
  /** True while the app is quitting or the backend was released on purpose. */
  isStopping: (backend: B) => boolean;
  logger: Logger;
  backoffMs?: number[];
  maxRestarts?: number;
  restartWindowMs?: number;
  healthIntervalMs?: number;
  healthFailuresBeforeRestart?: number;
  now?: () => number;
}

export const DEFAULT_BACKOFF_MS = [500, 2000, 5000];
export const DEFAULT_MAX_RESTARTS = 4;
export const DEFAULT_RESTART_WINDOW_MS = 5 * 60_000;
export const DEFAULT_HEALTH_INTERVAL_MS = 15_000;
export const DEFAULT_HEALTH_FAILURES = 3;

/** ws://127.0.0.1:PORT/acp → http://127.0.0.1:PORT/status */
export function statusUrlFromAcpUrl(acpUrl: string): string {
  const u = new URL(acpUrl);
  u.protocol = u.protocol === 'wss:' ? 'https:' : u.protocol === 'ws:' ? 'http:' : u.protocol;
  u.pathname = '/status';
  u.search = '';
  u.hash = '';
  return u.toString();
}

export class EngineSupervisor<B extends SupervisedBackend> {
  private current: B | null = null;
  private state: EngineSupervisorState = 'running';
  private restartTimes: number[] = [];
  private restarts = 0;
  private lastError: string | null = null;
  private lastRestartAt: number | null = null;
  private healthTimer: ReturnType<typeof setInterval> | null = null;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private consecutiveFailures = 0;
  private probing = false;
  private restarting = false;
  private disposed = false;

  constructor(private readonly opts: EngineSupervisorOptions<B>) {}

  snapshot(): EngineSupervisorSnapshot {
    return { state: this.state, restarts: this.restarts, lastError: this.lastError, lastRestartAt: this.lastRestartAt };
  }

  watch(backend: B): void {
    this.current = backend;
    this.consecutiveFailures = 0;
    backend.onExit(() => this.handleExit(backend));
    if (backend.hasExited()) {
      this.handleExit(backend);
      return;
    }
    this.startHealthTimer();
  }

  /** Manual restart (Settings → Engine "Restart"): same path as a crash, without the give-up budget. */
  async restartNow(reason = 'manual restart'): Promise<void> {
    const backend = this.current;
    if (!backend || this.restarting) return;
    this.lastError = reason;
    await this.restart(backend, true);
  }

  dispose(): void {
    this.disposed = true;
    this.stopHealthTimer();
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
  }

  private now(): number {
    return (this.opts.now ?? Date.now)();
  }

  private setState(state: EngineSupervisorState): void {
    this.state = state;
    this.opts.onStateChange?.(this.snapshot());
  }

  private startHealthTimer(): void {
    this.stopHealthTimer();
    const interval = this.opts.healthIntervalMs ?? DEFAULT_HEALTH_INTERVAL_MS;
    if (interval <= 0) return;
    this.healthTimer = setInterval(() => void this.healthTick(), interval);
    this.healthTimer.unref?.();
  }

  private stopHealthTimer(): void {
    if (this.healthTimer) clearInterval(this.healthTimer);
    this.healthTimer = null;
  }

  /** One health probe; exported for tests through `probeOnce`. */
  async probeOnce(): Promise<void> {
    await this.healthTick();
  }

  private async healthTick(): Promise<void> {
    const backend = this.current;
    if (!backend || this.probing || this.restarting || this.disposed) return;
    if (this.opts.isStopping(backend) || backend.hasExited()) return;
    this.probing = true;
    let ok: boolean;
    try {
      ok = await this.opts.probe(backend.acpUrl);
    } catch {
      ok = false;
    } finally {
      this.probing = false;
    }
    if (this.current !== backend) return;
    if (ok) {
      this.consecutiveFailures = 0;
      return;
    }
    this.consecutiveFailures += 1;
    const limit = this.opts.healthFailuresBeforeRestart ?? DEFAULT_HEALTH_FAILURES;
    this.opts.logger.error(`goose serve health probe failed (${this.consecutiveFailures}/${limit})`);
    if (this.consecutiveFailures >= limit) {
      this.lastError = `goose serve stopped answering /status (${limit} probes)`;
      void this.restart(backend, false);
    }
  }

  private handleExit(backend: B): void {
    if (this.disposed || this.current !== backend || this.restarting) return;
    if (this.opts.isStopping(backend)) return;
    this.stopHealthTimer();
    this.lastError = 'goose serve exited unexpectedly';
    this.opts.logger.error('goose serve exited unexpectedly; the supervisor restarts it');
    void this.restart(backend, false);
  }

  private budgetLeft(): boolean {
    const windowMs = this.opts.restartWindowMs ?? DEFAULT_RESTART_WINDOW_MS;
    const t = this.now();
    this.restartTimes = this.restartTimes.filter((at) => t - at < windowMs);
    return this.restartTimes.length < (this.opts.maxRestarts ?? DEFAULT_MAX_RESTARTS);
  }

  private async restart(previous: B, manual: boolean): Promise<void> {
    if (this.restarting || this.disposed) return;
    this.restarting = true;
    this.stopHealthTimer();
    this.setState('restarting');
    try {
      // a hung process is killed before the new one binds sessions.db
      await previous.cleanup().catch(() => undefined);
      const backoff = this.opts.backoffMs ?? DEFAULT_BACKOFF_MS;
      let attempt = 0;
      for (;;) {
        if (this.disposed || this.opts.isStopping(previous)) return;
        if (!manual && !this.budgetLeft()) {
          this.lastError = `${this.lastError ?? 'goose serve failed'}; restart limit reached`;
          this.opts.logger.error('goose serve restart budget exhausted; engine is down');
          this.setState('down');
          return;
        }
        const delay = manual && attempt === 0 ? 0 : backoff[Math.min(attempt, backoff.length - 1)] ?? 0;
        if (delay > 0) await new Promise<void>((resolve) => {
          this.restartTimer = setTimeout(resolve, delay);
        });
        this.restartTimer = null;
        if (this.disposed || this.opts.isStopping(previous)) return;
        this.restartTimes.push(this.now());
        attempt += 1;
        try {
          const next = await this.opts.start();
          this.restarts += 1;
          this.lastRestartAt = this.now();
          this.current = next;
          await this.opts.onRestarted(next, previous);
          this.restarting = false;
          this.setState('running');
          this.watch(next);
          return;
        } catch (err) {
          this.lastError = err instanceof Error ? err.message : String(err);
          this.opts.logger.error('goose serve restart attempt failed', err);
        }
      }
    } finally {
      this.restarting = false;
    }
  }
}
