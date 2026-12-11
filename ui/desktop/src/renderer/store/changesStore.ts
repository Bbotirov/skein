import { create } from 'zustand';
import type { TurnChanges, TurnFileDiff } from '../../shared/checkpoints';

interface TaskReview {
  changes: TurnChanges | null;
  reviewed: string[];
  open: boolean;
  selected: string | null;
  diff: TurnFileDiff | null;
  busy: boolean;
  error: string | null;
}

interface ChangesState {
  byTask: Record<string, TaskReview>;
  refresh: (taskId: string, opts?: { newTurn?: boolean }) => Promise<void>;
  setOpen: (taskId: string, open: boolean) => void;
  select: (taskId: string, file: string) => Promise<void>;
  accept: (taskId: string, file: string) => void;
  acceptAll: (taskId: string) => void;
  reject: (taskId: string, file: string) => Promise<void>;
  rejectAll: (taskId: string) => Promise<void>;
}

const EMPTY: TaskReview = { changes: null, reviewed: [], open: false, selected: null, diff: null, busy: false, error: null };

function errText(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

export const useChangesStore = create<ChangesState>((set, get) => {
  const patch = (taskId: string, p: Partial<TaskReview>) =>
    set((s) => ({ byTask: { ...s.byTask, [taskId]: { ...(s.byTask[taskId] ?? EMPTY), ...p } } }));

  return {
    byTask: {},
    refresh: async (taskId, opts) => {
      if (typeof window === 'undefined' || !window.qoder?.checkpoints?.turnChanges) return;
      try {
        const changes = await window.qoder.checkpoints.turnChanges(taskId);
        const prev = get().byTask[taskId] ?? EMPTY;
        const paths = new Set(changes.files.map((f) => f.path));
        const selected = prev.selected && paths.has(prev.selected) ? prev.selected : null;
        patch(taskId, {
          changes,
          reviewed: opts?.newTurn ? [] : prev.reviewed.filter((p) => paths.has(p)),
          selected,
          diff: selected ? prev.diff : null,
          error: null,
        });
        if (selected && !opts?.newTurn) await get().select(taskId, selected);
        else if (selected) patch(taskId, { selected: null, diff: null });
      } catch (err) {
        patch(taskId, { error: errText(err) });
      }
    },
    setOpen: (taskId, open) => patch(taskId, { open }),
    select: async (taskId, file) => {
      patch(taskId, { selected: file, diff: null, error: null });
      try {
        const diff = await window.qoder.checkpoints.fileDiff(taskId, file);
        if (get().byTask[taskId]?.selected === file) patch(taskId, { diff });
      } catch (err) {
        patch(taskId, { error: errText(err) });
      }
    },
    accept: (taskId, file) => {
      const prev = get().byTask[taskId] ?? EMPTY;
      if (!prev.reviewed.includes(file)) patch(taskId, { reviewed: [...prev.reviewed, file] });
    },
    acceptAll: (taskId) => {
      const prev = get().byTask[taskId] ?? EMPTY;
      patch(taskId, { reviewed: prev.changes?.files.map((f) => f.path) ?? [] });
    },
    reject: async (taskId, file) => {
      patch(taskId, { busy: true, error: null });
      try {
        await window.qoder.checkpoints.rejectFile(taskId, file);
      } catch (err) {
        patch(taskId, { error: errText(err) });
      } finally {
        patch(taskId, { busy: false });
        await get().refresh(taskId);
      }
    },
    rejectAll: async (taskId) => {
      const prev = get().byTask[taskId] ?? EMPTY;
      const pending = (prev.changes?.files ?? []).map((f) => f.path).filter((p) => !prev.reviewed.includes(p));
      if (pending.length === 0) return;
      patch(taskId, { busy: true, error: null });
      try {
        await window.qoder.checkpoints.rejectAll(taskId, pending);
      } catch (err) {
        patch(taskId, { error: errText(err) });
      } finally {
        patch(taskId, { busy: false });
        await get().refresh(taskId);
      }
    },
  };
});

export const EMPTY_REVIEW = EMPTY;
