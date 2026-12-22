import type { SidebarTaskVisualState } from '../components/sidebarTaskState';
import type { TaskItem } from '../store/sessionStore';

type StateOf = (task: TaskItem) => SidebarTaskVisualState;

const URGENCY: Record<SidebarTaskVisualState, number> = {
  question: 0,
  approval: 1,
  error: 2,
  unread: 3,
  running: 4,
  idle: 5,
};

export function sortByUrgency(tasks: readonly TaskItem[], stateOf: StateOf): TaskItem[] {
  return [...tasks].sort(
    (a, b) => URGENCY[stateOf(a)] - URGENCY[stateOf(b)] || b.updatedAt.localeCompare(a.updatedAt),
  );
}

export function countFinishedToday(tasks: readonly TaskItem[], stateOf: StateOf, now: Date): number {
  return tasks.filter((task) => {
    const state = stateOf(task);
    return (state === 'idle' || state === 'unread') && new Date(task.updatedAt).toDateString() === now.toDateString();
  }).length;
}
