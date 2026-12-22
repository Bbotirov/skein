import { describe, expect, it } from 'vitest';
import type { SidebarTaskVisualState } from '../components/sidebarTaskState';
import type { TaskItem } from '../store/sessionStore';
import { countFinishedToday, sortByUrgency } from '../views/attentionList';

const now = new Date(2026, 11, 22, 15, 0);
const at = (day: number, hour: number) => new Date(2026, 11, day, hour).toISOString();
const task = (id: string, updatedAt: string) => ({ id, updatedAt }) as TaskItem;
const states: Record<string, SidebarTaskVisualState> = {
  asked: 'question',
  approve: 'approval',
  fresh: 'unread',
  older: 'unread',
  done: 'idle',
  busy: 'running',
};
const stateOf = (t: TaskItem) => states[t.id];

describe('attention list', () => {
  it('puts what waits for the human first, then the newest', () => {
    const tasks = [task('older', at(22, 8)), task('fresh', at(22, 12)), task('approve', at(20, 9)), task('asked', at(19, 9))];
    expect(sortByUrgency(tasks, stateOf).map((t) => t.id)).toEqual(['asked', 'approve', 'fresh', 'older']);
  });

  it('counts only tasks that finished today', () => {
    const tasks = [task('done', at(22, 9)), task('fresh', at(22, 10)), task('older', at(21, 10)), task('busy', at(22, 11)), task('asked', at(22, 11))];
    expect(countFinishedToday(tasks, stateOf, now)).toBe(2);
  });
});
