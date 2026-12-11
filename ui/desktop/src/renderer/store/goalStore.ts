import { create } from 'zustand';
import type { GoalInput, TaskGoal } from '../../shared/goal';

interface GoalStoreState {
  goals: Record<string, TaskGoal | null>;
  editorTaskId: string | null;
  openEditor: (taskId: string | null) => void;
  load: (taskId: string) => Promise<void>;
  save: (taskId: string, input: GoalInput) => Promise<TaskGoal>;
  clear: (taskId: string) => Promise<void>;
  applyUpdate: (sessionId: string, goal: TaskGoal | null) => void;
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
}));

export function useTaskGoal(taskId: string | null | undefined): TaskGoal | null {
  return useGoalStore((s) => (taskId ? (s.goals[taskId] ?? null) : null));
}
