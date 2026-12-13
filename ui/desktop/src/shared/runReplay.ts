/**
 * S25 reliability: the stream events of a running turn, kept in the bridge so a reloaded renderer
 * can rebuild the turn (status, early text and thinking deltas, tool cards) before live events.
 */
import type { StreamEvent } from './chat';

export type SeqStreamEvent = StreamEvent & { seq?: number };

export interface ActiveRunReplay {
  sessionId: string;
  runId: string;
  messageId: string;
  lastSeq: number;
  events: SeqStreamEvent[];
}

const MAX_EVENTS = 4000;
const MAX_DELTA_CHARS = 2_000_000;

export class RunReplayLog {
  private events: SeqStreamEvent[] = [];
  private seq = 0;
  private chars = 0;

  constructor(
    readonly sessionId: string,
    readonly runId: string,
    readonly messageId: string,
  ) {}

  /** Stamps the event with the next sequence number and records it (consecutive deltas merge). */
  record(ev: StreamEvent): SeqStreamEvent {
    this.seq += 1;
    const stamped: SeqStreamEvent = { ...ev, seq: this.seq };
    const last = this.events[this.events.length - 1];
    if (
      last &&
      (ev.type === 'text_delta' || ev.type === 'thinking_delta') &&
      last.type === ev.type &&
      last.messageId === ev.messageId
    ) {
      this.chars += ev.delta.length;
      if (this.chars <= MAX_DELTA_CHARS) {
        this.events[this.events.length - 1] = { ...last, delta: last.delta + ev.delta, seq: this.seq } as SeqStreamEvent;
      }
      return stamped;
    }
    if (ev.type === 'text_delta' || ev.type === 'thinking_delta') this.chars += ev.delta.length;
    if (this.events.length < MAX_EVENTS) this.events.push(stamped);
    else this.events[this.events.length - 1] = stamped;
    return stamped;
  }

  snapshot(): ActiveRunReplay {
    return { sessionId: this.sessionId, runId: this.runId, messageId: this.messageId, lastSeq: this.seq, events: [...this.events] };
  }
}

/** Renderer side: drops live events already contained in a replay (same run, seq ≤ lastSeq). */
export function isCoveredByReplay(ev: SeqStreamEvent, replays: readonly ActiveRunReplay[]): boolean {
  if (typeof ev.seq !== 'number' || !('runId' in ev)) return false;
  const r = replays.find((x) => x.runId === (ev as { runId: string }).runId);
  return Boolean(r && ev.seq <= r.lastSeq);
}
