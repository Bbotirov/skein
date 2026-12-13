import { describe, expect, it } from 'vitest';
import { removeSlashToken, slashTokenAt } from '../components/composer/slashItems';
import { summarizeStatus } from '../components/TitleBarStatusPill';

describe('S25 M-P1 slash token anywhere', () => {
  it('finds the token the caret is in, at the start or after whitespace', () => {
    expect(slashTokenAt('/', 1)).toEqual({ query: '', start: 0, end: 1 });
    expect(slashTokenAt('fix the bug /rev', 16)).toEqual({ query: 'rev', start: 12, end: 16 });
    expect(slashTokenAt('fix /rev now', 6)).toEqual({ query: 'rev', start: 4, end: 8 });
    expect(slashTokenAt('line one\n/pl', 12)?.query).toBe('pl');
  });

  it('ignores slashes inside words, paths and after the token', () => {
    expect(slashTokenAt('and/or', 6)).toBeNull();
    expect(slashTokenAt('see /usr/bin', 12)).toBeNull();
    expect(slashTokenAt('/plan now', 9)).toBeNull();
    expect(slashTokenAt('https://x.dev/a', 15)).toBeNull();
  });

  it('removes the token and keeps the surrounding text', () => {
    const text = 'fix /rev now';
    const token = slashTokenAt(text, 8)!;
    expect(removeSlashToken(text, token)).toEqual({ text: 'fix now', caret: 4 });
    const tail = 'please /plan';
    expect(removeSlashToken(tail, slashTokenAt(tail, tail.length)!)).toEqual({ text: 'please ', caret: 7 });
  });
});

describe('S25 M-P1 titlebar status pill', () => {
  it('counts running, queued and live processes and puts engine health first', () => {
    const tasks = [
      { status: 'running', queuedPrompts: [1, 2] },
      { status: 'waiting', queuedPrompts: [] },
      { status: 'idle', queuedPrompts: [] },
    ];
    const procs = [{ status: 'running' }, { status: 'done' }];
    expect(summarizeStatus(tasks, procs, { supervisor: 'running' })).toEqual({ state: 'busy', running: 2, queued: 2, processes: 1 });
    expect(summarizeStatus(tasks, procs, { supervisor: 'down' }).state).toBe('down');
    expect(summarizeStatus(tasks, procs, { supervisor: 'restarting' }).state).toBe('restarting');
    expect(summarizeStatus([{ status: 'idle', queuedPrompts: [] }], [], null).state).toBe('idle');
  });
});

import { filterTasksByWorkspace, TASK_FILTER_ALL, TASK_FILTER_NONE } from '../components/sidebarTaskFilter';

describe('S25 M-P1 sidebar task filter', () => {
  const ws = [
    { id: 'w1', path: 'C:\\proj\\a' },
    { id: 'w2', path: 'C:\\proj\\b' },
  ];
  const tasks = [
    { id: 't1', workspaceId: 'w1', cwd: 'C:\\proj\\a' },
    { id: 't2', workspaceId: null, cwd: 'C:/proj/b/' },
    { id: 't3', workspaceId: null, cwd: 'C:\\elsewhere' },
    { id: 't4', workspaceId: 'gone', cwd: '' },
  ];
  it('filters by id, falls back to the working folder, and lists orphans under No workspace', () => {
    expect(filterTasksByWorkspace(tasks, TASK_FILTER_ALL, ws)).toHaveLength(4);
    expect(filterTasksByWorkspace(tasks, 'w1', ws).map((t) => t.id)).toEqual(['t1']);
    expect(filterTasksByWorkspace(tasks, 'w2', ws).map((t) => t.id)).toEqual(['t2']);
    expect(filterTasksByWorkspace(tasks, TASK_FILTER_NONE, ws).map((t) => t.id)).toEqual(['t3', 't4']);
  });
});
