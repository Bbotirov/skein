import type { TaskItem } from '../store/sessionStore';
import type { SidebarTaskVisualState } from './sidebarTaskState';

export type TaskGroupId =
  'waiting' | 'running' | 'pinned' | 'today' | 'yesterday' | 'week' | 'earlier';

export const TASK_GROUP_ORDER: readonly TaskGroupId[] = [
  'waiting',
  'running',
  'pinned',
  'today',
  'yesterday',
  'week',
  'earlier',
];

export interface TaskGroup<T> {
  id: TaskGroupId;
  tasks: T[];
}

type GroupableTask = Pick<TaskItem, 'pinned' | 'updatedAt'>;

function calendarDaysBetween(date: Date, now: Date): number {
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((day(now) - day(date)) / 86_400_000);
}

function groupByAge(updatedAt: string, now: Date): TaskGroupId {
  const date = new Date(updatedAt);
  if (Number.isNaN(date.getTime())) return 'earlier';
  const days = calendarDaysBetween(date, now);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return days < 7 ? 'week' : 'earlier';
}

/** Whatever waits for the person comes first; every task lands in exactly one group. */
export function groupTasks<T extends GroupableTask>(
  tasks: readonly T[],
  stateOf: (task: T) => SidebarTaskVisualState,
  now: Date
): TaskGroup<T>[] {
  const buckets = new Map<TaskGroupId, T[]>(TASK_GROUP_ORDER.map((id) => [id, []]));
  for (const task of tasks) {
    const state = stateOf(task);
    let id: TaskGroupId;
    if (state === 'question' || state === 'approval') id = 'waiting';
    else if (state === 'running') id = 'running';
    else if (task.pinned) id = 'pinned';
    else id = groupByAge(task.updatedAt, now);
    buckets.get(id)?.push(task);
  }
  return TASK_GROUP_ORDER.map((id) => ({ id, tasks: buckets.get(id) ?? [] })).filter(
    (g) => g.tasks.length > 0
  );
}

/** The name people know a task's folder by; empty when the path only says "here". */
export function taskFolderName(cwd: string, workspaceName?: string): string {
  if (workspaceName) return workspaceName;
  const last = cwd.split(/[\\/]/).filter(Boolean).at(-1) ?? '';
  return last === '.' || last === '..' ? '' : last;
}

/** What a running task is doing right now: its live tool, otherwise its thinking phrase. */
export function liveStep(task: Pick<TaskItem, 'messages'>): string | null {
  const last = task.messages.at(-1);
  if (last?.role !== 'assistant') return null;
  for (const block of [...last.blocks].reverse()) {
    if (block.type === 'tool_group') {
      const tool = block.tools.filter((item) => item.status === 'running').at(-1);
      if (tool) return tool.summary || tool.name;
    }
    if (block.type === 'thinking' && block.active && block.phrase) return block.phrase;
  }
  return null;
}

/** Clock time for today, "yesterday" (clock time under a heading that already says so), then weekday, then date. */
export function formatTaskTime(
  updatedAt: string,
  now: Date,
  locale: string,
  underYesterdayHeading = false
): string {
  const date = new Date(updatedAt);
  if (Number.isNaN(date.getTime())) return '';
  const days = calendarDaysBetween(date, now);
  if (days === 1 && !underYesterdayHeading)
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-1, 'day');
  if (days <= 1)
    return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date);
  if (days < 7) return new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(date);
  const sameYear = date.getFullYear() === now.getFullYear();
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(date);
}
