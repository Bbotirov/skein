/**
 * S20-H. Joins consecutive text/thinking deltas of one message into one event.
 * Any other event of the session flushes the pending delta first, so tool events keep their order.
 * Main uses a 40 ms window (fewer IPC messages); the renderer uses one animation frame.
 */
import type { StreamEvent } from './chat';

type DeltaEvent = Extract<StreamEvent, { type: 'text_delta' | 'thinking_delta' }>;

export interface CoalescerStats {
  received: number;
  emitted: number;
  deltasReceived: number;
  deltasEmitted: number;
}

export interface DeltaCoalescer {
  push: (ev: StreamEvent) => void;
  /** Emits everything pending now (before a turn ends, on shutdown). */
  flushAll: () => void;
  stats: () => CoalescerStats;
}

export const MAIN_DELTA_WINDOW_MS = 40;

function isDelta(ev: StreamEvent): ev is DeltaEvent {
  return ev.type === 'text_delta' || ev.type === 'thinking_delta';
}

function sameStream(a: DeltaEvent, b: DeltaEvent): boolean {
  return a.type === b.type && a.runId === b.runId && a.messageId === b.messageId;
}

/** `schedule(fn)` runs fn later (setTimeout / requestAnimationFrame) and returns a cancel function. */
export function createDeltaCoalescer(
  emit: (ev: StreamEvent) => void,
  schedule: (fn: () => void) => () => void,
  opts?: { leadingEdge?: boolean },
): DeltaCoalescer {
  const leadingEdge = Boolean(opts?.leadingEdge);
  const pending = new Map<string, { ev: DeltaEvent; cancel: () => void }>();
  const usedLeading = new Set<string>();
  const st: CoalescerStats = { received: 0, emitted: 0, deltasReceived: 0, deltasEmitted: 0 };

  const out = (ev: StreamEvent) => {
    st.emitted += 1;
    if (isDelta(ev)) st.deltasEmitted += 1;
    emit(ev);
  };

  const flush = (sessionId: string) => {
    const p = pending.get(sessionId);
    if (!p) return;
    pending.delete(sessionId);
    p.cancel();
    out(p.ev);
  };

  const streamKeyOf = (sid: string, ev: DeltaEvent) =>
    `${sid}\u0000${ev.type}\u0000${ev.runId}\u0000${ev.messageId}`;

  return {
    push(ev) {
      st.received += 1;
      const sid = (ev as { sessionId?: string }).sessionId ?? '';
      if (!isDelta(ev)) {
        flush(sid);
        if (leadingEdge && (ev.type === 'run_start' || ev.type === 'done' || ev.type === 'aborted' || ev.type === 'error')) {
          for (const key of [...usedLeading]) if (key.startsWith(`${sid}\u0000`)) usedLeading.delete(key);
        }
        out(ev);
        return;
      }
      st.deltasReceived += 1;
      const p = pending.get(sid);
      if (p && sameStream(p.ev, ev)) {
        // S25: a merged delta carries the newest replay seq, so a reloaded renderer can drop it exactly
        p.ev = { ...p.ev, delta: p.ev.delta + ev.delta, ...('seq' in ev ? { seq: (ev as { seq?: number }).seq } : {}) };
        return;
      }
      if (leadingEdge) {
        const key = streamKeyOf(sid, ev);
        if (!usedLeading.has(key) && !p) {
          usedLeading.add(key);
          if (usedLeading.size > 4000) {
            const first = usedLeading.keys().next().value;
            if (first) usedLeading.delete(first);
          }
          out({ ...ev });
          return;
        }
      }
      flush(sid);
      const entry: { ev: DeltaEvent; cancel: () => void } = { ev: { ...ev }, cancel: () => undefined };
      pending.set(sid, entry);
      entry.cancel = schedule(() => {
        if (pending.get(sid) === entry) {
          pending.delete(sid);
          out(entry.ev);
        }
      });
    },
    flushAll() {
      for (const sid of [...pending.keys()]) flush(sid);
    },
    stats: () => ({ ...st }),
  };
}
