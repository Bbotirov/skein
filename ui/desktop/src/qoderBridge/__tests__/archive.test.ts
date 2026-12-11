import { describe, expect, it } from 'vitest';
import { activeTasks, archivedIdsToDelete, archivedTasks, withoutArchivedHits } from '../../shared/archive';

const tasks = [
  { id: 'a', title: 'Fix parser', archived: true, updatedAt: '2026-12-10T10:00:00Z', cwd: 'C:\\proj' },
  { id: 'b', title: 'Write docs', archived: true, updatedAt: '2026-12-11T10:00:00Z' },
  { id: 'c', title: 'Active work', archived: false, updatedAt: '2026-12-11T11:00:00Z' },
];

describe('archive (S18-C)', () => {
  it('lists archived tasks newest first and filters by title or folder', () => {
    expect(archivedTasks(tasks).map((t) => t.id)).toEqual(['b', 'a']);
    expect(archivedTasks(tasks, 'PARSER').map((t) => t.id)).toEqual(['a']);
    expect(archivedTasks(tasks, 'proj').map((t) => t.id)).toEqual(['a']);
    expect(archivedTasks(tasks, 'nothing')).toEqual([]);
  });

  it('unarchive returns a task to the active list', () => {
    const restored = tasks.map((t) => (t.id === 'a' ? { ...t, archived: false } : t));
    expect(activeTasks(restored).map((t) => t.id)).toEqual(['a', 'c']);
    expect(archivedTasks(restored).map((t) => t.id)).toEqual(['b']);
  });

  it('Delete all removes archived ids only', () => {
    expect(archivedIdsToDelete(tasks)).toEqual(['a', 'b']);
    expect(archivedIdsToDelete(tasks.filter((t) => !t.archived))).toEqual([]);
  });

  it('search hits of archived tasks are hidden', () => {
    const hits = [{ sessionId: 'a' }, { sessionId: 'c' }];
    expect(withoutArchivedHits(hits, (id) => id === 'a')).toEqual([{ sessionId: 'c' }]);
  });
});
