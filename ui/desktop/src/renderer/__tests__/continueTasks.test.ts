import { describe, expect, it } from 'vitest';
import { pickContinueTasks } from '../components/continueTasks';
import type { SidebarTaskVisualState } from '../components/sidebarTaskState';

interface Row {
  id: string;
  updatedAt: string;
  archived: boolean;
  sideTask?: boolean;
  state: SidebarTaskVisualState;
}

const row = (
  id: string,
  hour: number,
  state: SidebarTaskVisualState = 'idle',
  extra: Partial<Row> = {}
): Row => ({
  id,
  updatedAt: new Date(Date.UTC(2026, 11, 22, hour)).toISOString(),
  archived: false,
  state,
  ...extra,
});
const pick = (rows: Row[], limit = 5) =>
  pickContinueTasks(rows, (r) => r.state, limit).map((r) => r.id);

describe('pickContinueTasks', () => {
  it('puts tasks blocked on the person above newer ones', () => {
    expect(
      pick([
        row('idle', 9),
        row('unread', 5, 'unread'),
        row('running', 4, 'running'),
        row('error', 3, 'error'),
        row('approval', 1, 'approval'),
        row('question', 2, 'question'),
      ])
    ).toEqual(['question', 'approval', 'error', 'running', 'unread']);
  });

  it('orders equal states by last activity and survives a broken date', () => {
    expect(pick([{ ...row('broken', 1), updatedAt: '' }, row('old', 1), row('new', 2)])).toEqual([
      'new',
      'old',
      'broken',
    ]);
  });

  it('leaves out archived and side tasks', () => {
    expect(
      pick([
        row('a', 1, 'approval', { archived: true }),
        row('s', 1, 'running', { sideTask: true }),
        row('ok', 1),
      ])
    ).toEqual(['ok']);
  });
});
