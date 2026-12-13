import type { GooseServeExitSignal, GooseServeResult, Logger } from './gooseServe';

export const GOOSE_SERVE_EXITED_USER_MESSAGE =
  "This window's Goose backend stopped. Close this window and open a new chat to start a new backend. If this keeps happening, restart Goose Desktop.";

export interface AcpConnectionInfo {
  readonly acpUrl: string;
  readonly isManagedBackend: boolean;
}

export interface GooseServeLease extends AcpConnectionInfo {
  secretKey: string;
  cleanup: () => Promise<void>;
  windowIds: Set<number>;
  cleanedUp: boolean;
  exited: boolean;
  exitCode: number | null;
  exitSignal: GooseServeExitSignal;
  /** S25-K: goose serve PID (Process manager finds tool shells below it). */
  pid?: number | null;
}

export class GooseServeLeaseRegistry {
  private leasesByWindowId = new Map<number, GooseServeLease>();
  /** S24: cleanups still running; cleanupAll waits for them even after the lease left the map. */
  private pendingCleanups = new Set<Promise<void>>();

  constructor(private readonly logger: Logger) {}

  create(result: GooseServeResult, secretKey: string): GooseServeLease {
    const lease: GooseServeLease = {
      acpUrl: result.acpUrl,
      isManagedBackend: true,
      secretKey,
      cleanup: result.cleanup,
      windowIds: new Set<number>(),
      cleanedUp: false,
      exited: false,
      exitCode: null,
      exitSignal: null,
      pid: result.process?.pid ?? null,
    };

    const markExited = ({
      code,
      signal,
      logUnexpected,
    }: {
      code?: number | null;
      signal?: GooseServeExitSignal;
      logUnexpected: boolean;
    }) => {
      const firstExit = !lease.exited;
      lease.exited = true;
      if (code !== undefined) {
        lease.exitCode = code;
      }
      if (signal !== undefined) {
        lease.exitSignal = signal;
      }

      if (logUnexpected && firstExit && !lease.cleanedUp) {
        this.logger.error('Goose ACP server exited unexpectedly', {
          code: lease.exitCode,
          signal: lease.exitSignal,
          windowIds: [...lease.windowIds],
        });
      }
    };

    result.process.once('exit', (code, signal) => {
      markExited({ code, signal, logUnexpected: true });
    });

    if (result.hasExited()) {
      const exitDetails = result.getExitDetails();
      markExited({ code: exitDetails.code, signal: exitDetails.signal, logUnexpected: false });
    }

    return lease;
  }

  createExternal(
    acpUrl: string,
    secretKey: string,
    cleanup: () => Promise<void> = async () => undefined
  ): GooseServeLease {
    return {
      acpUrl,
      isManagedBackend: false,
      secretKey,
      cleanup,
      windowIds: new Set<number>(),
      cleanedUp: false,
      exited: false,
      exitCode: null,
      exitSignal: null,
    };
  }

  get(windowId: number): GooseServeLease | null {
    return this.leasesByWindowId.get(windowId) ?? null;
  }

  getAcpUrl(windowId: number): string | null {
    return this.getAcpConnectionInfo(windowId)?.acpUrl ?? null;
  }

  getAcpConnectionInfo(windowId: number): AcpConnectionInfo | null {
    const lease = this.get(windowId);
    if (!lease) {
      return null;
    }
    if (lease.exited) {
      throw new Error(GOOSE_SERVE_EXITED_USER_MESSAGE);
    }
    return { acpUrl: lease.acpUrl, isManagedBackend: lease.isManagedBackend };
  }

  getSecretKey(windowId: number): string | null {
    const lease = this.get(windowId);
    if (!lease) {
      return null;
    }
    if (lease.exited) {
      throw new Error(GOOSE_SERVE_EXITED_USER_MESSAGE);
    }
    return lease.secretKey;
  }

  attachWindow(windowId: number, lease: GooseServeLease) {
    lease.windowIds.add(windowId);
    this.leasesByWindowId.set(windowId, lease);
  }

  async releaseWindow(windowId: number) {
    const lease = this.leasesByWindowId.get(windowId);
    this.leasesByWindowId.delete(windowId);

    if (!lease) {
      return;
    }

    lease.windowIds.delete(windowId);
    if (lease.windowIds.size === 0) {
      await this.cleanupLease(lease);
    }
  }

  async cleanupLease(lease: GooseServeLease) {
    if (lease.cleanedUp) {
      return;
    }

    lease.cleanedUp = true;
    for (const windowId of lease.windowIds) {
      this.leasesByWindowId.delete(windowId);
    }
    lease.windowIds.clear();

    const running = (async () => {
      try {
        await lease.cleanup();
      } catch (error) {
        this.logger.error('Failed to cleanup goose serve backend:', error);
      }
    })();
    this.pendingCleanups.add(running);
    try {
      await running;
    } finally {
      this.pendingCleanups.delete(running);
    }
  }

  /**
   * S25 supervisor: the restarted backend takes over every window of the previous lease.
   * The previous lease is marked cleaned up so its late exit is not reported as a crash.
   */
  replaceLease(previous: GooseServeLease, next: GooseServeLease): GooseServeLease {
    previous.cleanedUp = true;
    for (const windowId of previous.windowIds) {
      next.windowIds.add(windowId);
      this.leasesByWindowId.set(windowId, next);
    }
    previous.windowIds.clear();
    return next;
  }

  activeLeaseCount(): number {
    return this.uniqueLeases().length + this.pendingCleanups.size;
  }

  async cleanupAll() {
    await Promise.all([...this.uniqueLeases().map((lease) => this.cleanupLease(lease)), ...this.pendingCleanups]);
  }

  private uniqueLeases(): GooseServeLease[] {
    return [...new Set(this.leasesByWindowId.values())];
  }
}
