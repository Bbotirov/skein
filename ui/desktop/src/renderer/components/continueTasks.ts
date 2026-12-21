import type { TaskItem } from '../store/sessionStore';
import type { SidebarTaskVisualState } from './sidebarTaskState';

const STATE_RANK: Record<SidebarTaskVisualState, number> = {
  question: 0,
  approval: 0,
  error: 1,
  running: 2,
  unread: 3,
  idle: 4,
};

type ContinuableTask = Pick<TaskItem, 'updatedAt' | 'archived' | 'sideTask'>;

/** Tasks worth returning to: blocked on the person first, then unfinished, then the most recent. */
export function pickContinueTasks<T extends ContinuableTask>(
  tasks: readonly T[],
  stateOf: (task: T) => SidebarTaskVisualState,
  limit: number
): T[] {
  return tasks
    .filter((task) => !task.archived && !task.sideTask)
    .map((task) => ({
      task,
      rank: STATE_RANK[stateOf(task)],
      time: Date.parse(task.updatedAt) || 0,
    }))
    .sort((a, b) => a.rank - b.rank || b.time - a.time)
    .slice(0, limit)
    .map(({ task }) => task);
}
