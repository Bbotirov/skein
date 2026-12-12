import { create } from 'zustand';
import type { GoalInput, GoalLoopEvent, TaskGoal } from '../../shared/goal';

const GOAL_CONTINUE_DELAY_MS = 700;
const pendingContinue = new Map<string, ReturnType<typeof setTimeout>>();

interface GoalStoreState {
  goals: Record<string, TaskGoal | null>;
  editorTaskId: string | null;
  openEditor: (taskId: string | null) => void;
  load: (taskId: string) => Promise<void>;
  save: (taskId: string, input: GoalInput) => Promise<TaskGoal>;
  clear: (taskId: string) => Promise<void>;
  applyUpdate: (sessionId: string, goal: TaskGoal | null) => void;
  /** S24-K: the goal loop's last state per task. */
  loop: Record<string, GoalLoopEvent>;
  applyLoop: (sessionId: string, ev: GoalLoopEvent) => void;
  scheduleContinue: (sessionId: string, run: () => void) => void;
  /** Cancels a pending automatic turn; the running one is stopped by the caller. */
  stopLoop: (sessionId: string) => void;
}

export const useGoalStore = create<GoalStoreState>((set) => ({
  goals: {},
  editorTaskId: null,
  openEditor: (taskId) => set({ editorTaskId: taskId }),
  load: async (taskId) => {
    if (typeof window === 'undefined' || !window.qoder?.goal) return;
    const goal = await window.qoder.goal.get(taskId);
    set((s) => ({ goals: { ...s.goals, [taskId]: goal } }));
  },
  save: async (taskId, input) => {
    const goal = await window.qoder.goal.set(taskId, input);
    set((s) => ({ goals: { ...s.goals, [taskId]: goal } }));
    return goal;
  },
  clear: async (taskId) => {
    await window.qoder.goal.clear(taskId);
    set((s) => ({ goals: { ...s.goals, [taskId]: null } }));
  },
  applyUpdate: (sessionId, goal) => set((s) => ({ goals: { ...s.goals, [sessionId]: goal } })),
  loop: {},
  applyLoop: (sessionId, ev) => set((s) => ({ loop: { ...s.loop, [sessionId]: ev } })),
  scheduleContinue: (sessionId, run) => {
    const prev = pendingContinue.get(sessionId);
    if (prev) clearTimeout(prev);
    pendingContinue.set(
      sessionId,
      setTimeout(() => {
        pendingContinue.delete(sessionId);
        run();
      }, GOAL_CONTINUE_DELAY_MS),
    );
  },
  stopLoop: (sessionId) => {
    const prev = pendingContinue.get(sessionId);
    if (prev) clearTimeout(prev);
    pendingContinue.delete(sessionId);
    set((s) => {
      const cur = s.loop[sessionId];
      if (!cur || cur.state !== 'continue') return {};
      return { loop: { ...s.loop, [sessionId]: { ...cur, state: 'stopped' } } };
    });
  },
}));

export function useGoalLoop(taskId: string | null | undefined): GoalLoopEvent | null {
  return useGoalStore((s) => (taskId ? (s.loop[taskId] ?? null) : null));
}

export function useTaskGoal(taskId: string | null | undefined): TaskGoal | null {
  return useGoalStore((s) => (taskId ? (s.goals[taskId] ?? null) : null));
}
