import { formatDuration, type PetPhase, type PetTaskCard } from '../shared/pet';

export { formatDuration };

/** How long the pet plays review (magnifier) after the last turn finished, then idle. */
export const REVIEW_MS = 4000;
/** How long the failed pose stays after a failed turn. */
export const FAILED_MS = 6000;
/** Finished cards stay this long next to the pet. */
export const DONE_CARD_MS = 90_000;
export const MAX_CARDS = 4;
export const THINKING_LINES = 7;
const THINKING_CHARS = 900;

/** Keeps the last lines of a streaming reasoning text (what fits in the card). */
export function tailThinking(text: string): string {
  const trimmed = text.length > THINKING_CHARS * 2 ? text.slice(-THINKING_CHARS * 2) : text;
  const lines = trimmed.replace(/\r/g, '').split('\n').filter((l, i, a) => l.trim() || i === a.length - 1);
  const tail = lines.slice(-THINKING_LINES).join('\n');
  return tail.length > THINKING_CHARS ? `…${tail.slice(-THINKING_CHARS)}` : tail;
}

/**
 * S25: the pet's activity model. One card per task that ran recently; the pet's phase follows
 * the cards (waiting > running > review/failed for a moment after the end > idle).
 */
export class PetActivityModel {
  private cards: PetTaskCard[] = [];
  private transient: { phase: 'review' | 'failed'; until: number } | null = null;

  constructor(private readonly now: () => number = Date.now) {}

  private card(sessionId: string): PetTaskCard | undefined {
    return this.cards.find((c) => c.sessionId === sessionId);
  }

  public runStart(sessionId: string, title: string): void {
    const t = this.now();
    const fresh: PetTaskCard = { sessionId, title: title || 'Skein', status: 'running', detail: 'Running · Thinking', label: '', thinking: '', startedAt: t };
    this.cards = [fresh, ...this.cards.filter((c) => c.sessionId !== sessionId)];
    this.transient = null;
    this.trim();
  }

  public toolStart(sessionId: string, title: string, label: string): void {
    let c = this.card(sessionId);
    if (!c || c.endedAt) {
      this.runStart(sessionId, title);
      c = this.card(sessionId)!;
    }
    if (title) c.title = title;
    c.status = 'running';
    c.label = label || 'Tool call';
    c.detail = `Running · ${c.label}`;
  }

  public thinking(sessionId: string, delta: string): boolean {
    const c = this.card(sessionId);
    if (!c || (c.status !== 'running' && c.status !== 'waiting') || !delta) return false;
    c.thinking = tailThinking(c.thinking + delta);
    if (c.status === 'running') {
      c.label = '';
      c.detail = 'Running · Thinking';
    }
    return true;
  }

  public approval(sessionId: string, waiting: boolean): void {
    const c = this.card(sessionId);
    if (!c) return;
    if (waiting) {
      c.status = 'waiting';
      c.detail = 'Waiting for approval';
    } else if (c.status === 'waiting') {
      c.status = 'running';
      c.detail = `Running · ${c.label || 'Tool call'}`;
    }
  }

  public runEnd(sessionId: string, outcome: 'done' | 'failed' | 'stopped'): void {
    const c = this.card(sessionId);
    const t = this.now();
    if (c) {
      if (c.endedAt) return;
      c.status = outcome;
      c.endedAt = t;
      c.thinking = '';
      c.label = '';
      const word = outcome === 'failed' ? 'Failed' : outcome === 'stopped' ? 'Stopped' : 'Done';
      c.detail = `${word} · ${formatDuration(t - c.startedAt)}`;
    }
    if (!c) return;
    if (outcome === 'stopped') return;
    if (!this.cards.some((x) => x.status === 'running' || x.status === 'waiting')) {
      this.transient = { phase: outcome === 'failed' ? 'failed' : 'review', until: t + (outcome === 'failed' ? FAILED_MS : REVIEW_MS) };
    }
  }

  /** Drops expired cards / review pose. Returns true when something changed. */
  public tick(): boolean {
    const t = this.now();
    let changed = false;
    if (this.transient && t >= this.transient.until) {
      this.transient = null;
      changed = true;
    }
    const before = this.cards.length;
    this.cards = this.cards.filter((c) => !c.endedAt || t - c.endedAt < DONE_CARD_MS);
    return changed || before !== this.cards.length;
  }

  private trim(): void {
    while (this.cards.length > MAX_CARDS) {
      const idx = [...this.cards].reverse().findIndex((c) => Boolean(c.endedAt));
      if (idx < 0) break;
      this.cards.splice(this.cards.length - 1 - idx, 1);
    }
  }

  public phase(): PetPhase {
    if (this.cards.some((c) => c.status === 'waiting')) return 'waiting';
    if (this.cards.some((c) => c.status === 'running')) return 'running';
    if (this.transient && this.now() < this.transient.until) return this.transient.phase;
    return 'idle';
  }

  public nextDeadline(): number | null {
    const times: number[] = [];
    if (this.transient) times.push(this.transient.until);
    for (const c of this.cards) if (c.endedAt) times.push(c.endedAt + DONE_CARD_MS);
    return times.length ? Math.min(...times) : null;
  }

  public tasks(): PetTaskCard[] {
    return this.cards.map((c) => ({ ...c }));
  }

  /** The card the single-line companion strip shows: newest running/waiting, else the newest. */
  public primary(): PetTaskCard | undefined {
    return this.cards.find((c) => c.status === 'running' || c.status === 'waiting') ?? this.cards[0];
  }

  public hasActive(): boolean {
    return this.cards.some((c) => c.status === 'running' || c.status === 'waiting');
  }

  /** Drops finished cards and transient review/failed poses while keeping active running/waiting cards. */
  public clearFinished(): void {
    this.cards = this.cards.filter((c) => !c.endedAt);
    this.transient = null;
  }
}
