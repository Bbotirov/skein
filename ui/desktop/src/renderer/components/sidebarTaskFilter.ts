export const TASK_FILTER_ALL = 'all';
export const TASK_FILTER_NONE = 'none';
const STORAGE_KEY = 'skein.sidebar.taskFilter';

interface FilterableTask {
  workspaceId: string | null;
  cwd: string;
}

interface FilterWorkspace {
  id: string;
  path: string;
}

function samePath(a: string, b: string): boolean {
  const norm = (p: string) =>
    p
      .replace(/[\\/]+$/, '')
      .replace(/\//g, '\\')
      .toLowerCase();
  return Boolean(a) && Boolean(b) && norm(a) === norm(b);
}

/** A task belongs to a workspace by id, or (older tasks without one) by its working folder. */
export function findTaskWorkspace<W extends FilterWorkspace>(
  task: FilterableTask,
  workspaces: W[]
): W | null {
  return (
    workspaces.find((w) => w.id === task.workspaceId) ??
    workspaces.find((w) => samePath(w.path, task.cwd)) ??
    null
  );
}

export function filterTasksByWorkspace<T extends FilterableTask>(
  tasks: T[],
  filter: string,
  workspaces: FilterWorkspace[]
): T[] {
  if (filter === TASK_FILTER_ALL) return tasks;
  const ownerOf = (task: T): string | null => findTaskWorkspace(task, workspaces)?.id ?? null;
  if (filter === TASK_FILTER_NONE) return tasks.filter((task) => ownerOf(task) === null);
  return tasks.filter((task) => ownerOf(task) === filter);
}

export function readTaskFilter(): string {
  try {
    return window.localStorage.getItem(STORAGE_KEY) || TASK_FILTER_ALL;
  } catch {
    return TASK_FILTER_ALL;
  }
}

export function writeTaskFilter(value: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, value);
  } catch {
    // storage unavailable: the filter lasts for this window only
  }
}
