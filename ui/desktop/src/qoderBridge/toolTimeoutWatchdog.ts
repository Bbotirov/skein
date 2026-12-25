export interface ToolTimeoutWatchdogDeps {
  getTimeoutSec: () => number;
  hasPendingApproval?: (sessionId: string) => boolean;
  onTimeout: (sessionId: string, toolId: string, toolName: string) => void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

interface ToolTimerEntry {
  sessionId: string;
  toolId: string;
  toolName: string;
  handle: unknown;
}

const APPROVAL_RECHECK_MS = 1000;
const DEFAULT_TIMEOUT_SEC = 300;

export class ToolTimeoutWatchdog {
  private readonly entries = new Map<string, ToolTimerEntry>();

  constructor(private readonly deps: ToolTimeoutWatchdogDeps) {}

  toolStarted(sessionId: string, toolId: string, toolName: string): void {
    const key = this.keyOf(sessionId, toolId);
    this.removeEntry(key);
    const raw = Number(this.deps.getTimeoutSec());
    const sec = Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_TIMEOUT_SEC;
    const entry: ToolTimerEntry = { sessionId, toolId, toolName, handle: null };
    this.entries.set(key, entry);
    this.arm(key, entry, sec * 1000);
  }

  toolEnded(sessionId: string, toolId: string): void {
    this.removeEntry(this.keyOf(sessionId, toolId));
  }

  sessionEnded(sessionId: string): void {
    const prefix = `${sessionId}\u0000`;
    for (const key of [...this.entries.keys()]) {
      if (key.startsWith(prefix)) this.removeEntry(key);
    }
  }

  dispose(): void {
    for (const key of [...this.entries.keys()]) this.removeEntry(key);
  }

  private arm(key: string, entry: ToolTimerEntry, ms: number): void {
    const setTimer = this.deps.setTimer ?? ((fn: () => void, delay: number) => setTimeout(fn, delay));
    const handle = setTimer(() => this.fire(key), ms);
    if (handle && typeof handle === 'object' && 'unref' in handle) {
      (handle as { unref?: () => void }).unref?.();
    }
    const current = this.entries.get(key);
    if (current === entry) entry.handle = handle;
    else this.clearTimer(handle);
  }

  private fire(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    entry.handle = null;
    if (this.deps.hasPendingApproval?.(entry.sessionId)) {
      this.arm(key, entry, APPROVAL_RECHECK_MS);
      return;
    }
    this.entries.delete(key);
    this.deps.onTimeout(entry.sessionId, entry.toolId, entry.toolName);
  }

  private removeEntry(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.entries.delete(key);
    if (entry.handle !== null) this.clearTimer(entry.handle);
  }

  private clearTimer(handle: unknown): void {
    const clearTimer = this.deps.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
    clearTimer(handle);
  }

  private keyOf(sessionId: string, toolId: string): string {
    return `${sessionId}\u0000${toolId}`;
  }
}
