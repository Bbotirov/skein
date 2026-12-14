import { create } from 'zustand';

interface SideTasksStoreState {
  /** Active side task tab per main task; missing/null = Main task tab. */
  activeSideTaskByParent: Record<string, string | null>;
  openSideTask: (parentId: string, sideId: string) => void;
  showMain: (parentId: string) => void;
  closeSideTaskTab: (parentId: string, sideId: string) => void;
  closeAllTabs: (parentId: string, closedIds?: string[]) => void;
  getActiveSideTaskId: (parentId: string | null | undefined) => string | null;
}

export const useSideTasksStore = create<SideTasksStoreState>((set, get) => ({
  activeSideTaskByParent: {},
  openSideTask: (parentId, sideId) =>
    set((s) => ({ activeSideTaskByParent: { ...s.activeSideTaskByParent, [parentId]: sideId } })),
  showMain: (parentId) =>
    set((s) => ({ activeSideTaskByParent: { ...s.activeSideTaskByParent, [parentId]: null } })),
  closeSideTaskTab: (parentId, sideId) =>
    set((s) => ({
      activeSideTaskByParent: {
        ...s.activeSideTaskByParent,
        [parentId]: s.activeSideTaskByParent[parentId] === sideId ? null : (s.activeSideTaskByParent[parentId] ?? null),
      },
    })),
  closeAllTabs: (parentId, closedIds) =>
    set((s) => {
      const current = s.activeSideTaskByParent[parentId] ?? null;
      if (closedIds && current && !closedIds.includes(current)) return s;
      return { activeSideTaskByParent: { ...s.activeSideTaskByParent, [parentId]: null } };
    }),
  getActiveSideTaskId: (parentId) => (parentId ? (get().activeSideTaskByParent[parentId] ?? null) : null),
}));
