import { create } from 'zustand';
import type { ToolCallItem } from '../../shared/chat';
import type { SubagentActivity, SubagentStatus } from '../../shared/subagents';
import { appendModelHistory } from '../../shared/subagentModel';

/**
 * loading      – first export not received yet ("Loading execution history…")
 * live         – polling while the delegate runs
 * idle         – finished, no more polling
 * reconnecting – last export failed, retrying ("Reconnecting to activity…")
 * liveOff      – polling stopped after the Goose delegate time budget ("Live updates are off")
 * unavailable  – export keeps failing / no subagent session ("Subagent content is unavailable")
 */
export type SubagentFeedPhase = 'loading' | 'live' | 'idle' | 'reconnecting' | 'liveOff' | 'unavailable';

export interface SubagentEntry {
  parentSessionId: string;
  subagentSessionId: string;
  phase: SubagentFeedPhase;
  activity?: SubagentActivity;
  failures: number;
  trackedAt: number;
  /** S20-D: models the subagent session reported across polls, oldest first. */
  modelHistory?: string[];
}

export const SUBAGENT_POLL_MS = 1500;
/** Goose caps a delegate at 5 minutes; keep live updates a bit longer, then stop polling. */
export const SUBAGENT_LIVE_WINDOW_MS = 6.5 * 60 * 1000;
export const SUBAGENT_MAX_FAILURES = 5;

interface SubagentStoreState {
  entries: Record<string, SubagentEntry>;
  track: (parentSessionId: string, subagentSessionId: string) => void;
  refresh: (subagentSessionId: string) => void;
  /** After a user Stop: poll right away so the card turns Interrupted without waiting. */
  pokeParent: (parentSessionId: string) => void;
}

const timers = new Map<string, number>();

export function nextPhaseAfterFetch(
  prev: SubagentEntry,
  result: { ok: true; activity: SubagentActivity } | { ok: false },
  now: number,
): Pick<SubagentEntry, 'phase' | 'failures' | 'activity' | 'modelHistory'> {
  if (result.ok) {
    const running = result.activity.status === 'running';
    const expired = running && now - prev.trackedAt > SUBAGENT_LIVE_WINDOW_MS;
    return {
      activity: result.activity,
      modelHistory: appendModelHistory(prev.modelHistory, result.activity.model),
      failures: 0,
      phase: running ? (expired ? 'liveOff' : 'live') : 'idle',
    };
  }
  const failures = prev.failures + 1;
  return {
    activity: prev.activity,
    modelHistory: prev.modelHistory,
    failures,
    phase: failures >= SUBAGENT_MAX_FAILURES ? 'unavailable' : prev.activity || failures > 1 ? 'reconnecting' : 'loading',
  };
}

export function shouldKeepPolling(phase: SubagentFeedPhase): boolean {
  return phase === 'loading' || phase === 'live' || phase === 'reconnecting';
}

export const useSubagentStore = create<SubagentStoreState>((set, get) => {
  const schedule = (subId: string, delay: number) => {
    const prevTimer = timers.get(subId);
    if (prevTimer) window.clearTimeout(prevTimer);
    timers.set(
      subId,
      window.setTimeout(() => {
        timers.delete(subId);
        void poll(subId);
      }, delay),
    );
  };

  const poll = async (subId: string) => {
    const entry = get().entries[subId];
    if (!entry || !window.qoder?.subagents) return;
    let result: { ok: true; activity: SubagentActivity } | { ok: false };
    try {
      result = { ok: true, activity: await window.qoder.subagents.getActivity(entry.parentSessionId, subId) };
    } catch {
      result = { ok: false };
    }
    const current = get().entries[subId] ?? entry;
    const next = { ...current, ...nextPhaseAfterFetch(current, result, Date.now()) };
    set((s) => ({ entries: { ...s.entries, [subId]: next } }));
    if (shouldKeepPolling(next.phase)) schedule(subId, SUBAGENT_POLL_MS);
  };

  return {
    entries: {},
    track: (parentSessionId, subagentSessionId) => {
      if (get().entries[subagentSessionId]) return;
      set((s) => ({
        entries: {
          ...s.entries,
          [subagentSessionId]: {
            parentSessionId,
            subagentSessionId,
            phase: 'loading',
            failures: 0,
            trackedAt: Date.now(),
          },
        },
      }));
      void poll(subagentSessionId);
    },
    refresh: (subagentSessionId) => {
      const entry = get().entries[subagentSessionId];
      if (!entry) return;
      set((s) => ({
        entries: {
          ...s.entries,
          [subagentSessionId]: { ...entry, trackedAt: Date.now(), failures: 0, phase: entry.activity ? 'live' : 'loading' },
        },
      }));
      void poll(subagentSessionId);
    },
    pokeParent: (parentSessionId) => {
      for (const entry of Object.values(get().entries)) {
        if (entry.parentSessionId === parentSessionId) schedule(entry.subagentSessionId, 300);
      }
    },
  };
});

export interface SubagentView {
  status: SubagentStatus;
  phase: SubagentFeedPhase;
  activity?: SubagentActivity;
  error?: string;
}

/** Card state for one delegate tool call, before and after Goose assigned the subagent session. */
export function resolveSubagentView(tool: ToolCallItem, entry: SubagentEntry | undefined): SubagentView {
  const subId = tool.subagent?.subagentSessionId;
  if (!subId) {
    if (tool.status === 'failed') return { status: 'failed', phase: 'idle', error: tool.error };
    if (tool.status === 'aborted') return { status: 'interrupted', phase: 'idle' };
    if (tool.status === 'done') return { status: 'failed', phase: 'unavailable', error: tool.output };
    return { status: 'running', phase: 'loading' };
  }
  if (!entry?.activity) {
    return { status: entry?.phase === 'unavailable' ? 'failed' : 'running', phase: entry?.phase ?? 'loading' };
  }
  return { status: entry.activity.status, phase: entry.phase, activity: entry.activity, error: entry.activity.error };
}

export function subagentDurationSec(activity: SubagentActivity | undefined, now: number, fallbackStart?: number): number {
  const start = activity?.startedAt ?? fallbackStart ?? now;
  const end = activity?.status === 'running' || !activity ? now : (activity.endedAt ?? now);
  return Math.max(0, Math.round((end - start) / 1000));
}
