/** Settings → Archived (S18-C): which tasks the page lists, and what "Delete all" removes. */

export interface ArchivableTask {
  id: string;
  title: string;
  archived: boolean;
  updatedAt: string;
  cwd?: string;
}

export function archivedTasks<T extends ArchivableTask>(tasks: readonly T[], query = ''): T[] {
  const q = query.trim().toLowerCase();
  return tasks
    .filter((t) => t.archived)
    .filter((t) => !q || t.title.toLowerCase().includes(q) || (t.cwd ?? '').toLowerCase().includes(q))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function activeTasks<T extends ArchivableTask>(tasks: readonly T[]): T[] {
  return tasks.filter((t) => !t.archived);
}

/** Ids "Delete all" removes: archived only, never an active task even if the list is stale. */
export function archivedIdsToDelete(tasks: readonly ArchivableTask[]): string[] {
  return tasks.filter((t) => t.archived).map((t) => t.id);
}

/** Message search hits of archived tasks stay out of search (they appear only on the Archived page). */
export function withoutArchivedHits<H extends { sessionId: string }>(hits: readonly H[], isArchived: (sessionId: string) => boolean): H[] {
  return hits.filter((h) => !isArchived(h.sessionId));
}
