import { describe, expect, it } from 'vitest';
import { formatTaskTime, groupTasks, liveStep, taskFolderName } from '../components/taskGroups';
import type { SidebarTaskVisualState } from '../components/sidebarTaskState';
import type { ContentBlock, TranscriptMessage } from '../../shared/chat';

const now = new Date(2026, 11, 22, 0, 30);
const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).toISOString();

interface Row {
  id: string;
  pinned: boolean;
  updatedAt: string;
  state: SidebarTaskVisualState;
}
const row = (
  id: string,
  updatedAt: string,
  state: SidebarTaskVisualState = 'idle',
  pinned = false
): Row => ({
  id,
  updatedAt,
  state,
  pinned,
});

describe('taskFolderName', () => {
  it('prefers the project name, then the last folder of the path', () => {
    expect(taskFolderName('D:\\work\\shop', 'Shop')).toBe('Shop');
    expect(taskFolderName('D:\\work\\shop\\')).toBe('shop');
    expect(taskFolderName('/home/me/api')).toBe('api');
  });

  it('says nothing for a path that only points at itself', () => {
    expect(taskFolderName('.')).toBe('');
    expect(taskFolderName('')).toBe('');
  });
});

const layout = (rows: Row[]) =>
  groupTasks(rows, (r) => r.state, now).map((g) => [g.id, g.tasks.map((x) => x.id)]);

function assistant(blocks: ContentBlock[]): TranscriptMessage {
  return {
    id: 'm',
    role: 'assistant',
    blocks,
    timestamp: at(22),
    status: 'streaming',
  } as TranscriptMessage;
}

describe('groupTasks', () => {
  it('puts waiting and running tasks first, even when they are old or pinned', () => {
    expect(
      layout([
        row('today', at(22, 0)),
        row('pinnedApproval', at(1), 'approval', true),
        row('running', at(2), 'running'),
        row('pinned', at(3), 'idle', true),
        row('question', at(4), 'question'),
      ])
    ).toEqual([
      ['waiting', ['pinnedApproval', 'question']],
      ['running', ['running']],
      ['pinned', ['pinned']],
      ['today', ['today']],
    ]);
  });

  it('splits by calendar day, not by elapsed hours', () => {
    expect(
      layout([
        row('a', at(21, 23)),
        row('b', at(20, 23)),
        row('c', at(16)),
        row('d', at(15)),
        row('bad', 'nope'),
      ])
    ).toEqual([
      ['yesterday', ['a']],
      ['week', ['b', 'c']],
      ['earlier', ['d', 'bad']],
    ]);
  });

  it('keeps errors and unread replies in their own day', () => {
    expect(layout([row('e', at(22, 0), 'error'), row('u', at(22, 0), 'unread')])).toEqual([
      ['today', ['e', 'u']],
    ]);
  });
});

describe('liveStep', () => {
  const tool = (name: string, status: string, summary = '') => ({
    id: name,
    name,
    status,
    summary,
    startedAt: 0,
  });
  const group = (...tools: unknown[]) =>
    ({
      type: 'tool_group',
      id: 'g',
      status: 'running',
      startedAt: 0,
      tools,
    }) as unknown as ContentBlock;

  it('reports the last running tool', () => {
    const messages = [
      assistant([group(tool('read', 'done'), tool('shell', 'running', 'npm test'))]),
    ];
    expect(liveStep({ messages })).toBe('npm test');
  });

  it('falls back to active thinking and otherwise says nothing', () => {
    const thinking = {
      type: 'thinking',
      phrase: 'Reading the diff',
      text: '',
      active: true,
    } as ContentBlock;
    expect(liveStep({ messages: [assistant([thinking])] })).toBe('Reading the diff');
    expect(liveStep({ messages: [assistant([group(tool('read', 'done'))])] })).toBeNull();
    expect(liveStep({ messages: [] })).toBeNull();
  });
});

describe('formatTaskTime', () => {
  it('shortens with age', () => {
    expect(formatTaskTime(at(21, 14), now, 'ru')).toBe('вчера');
    expect(formatTaskTime(at(21, 14), now, 'ru', true)).toBe('14:00');
    expect(formatTaskTime(at(18), now, 'en')).toBe('Fri');
    expect(formatTaskTime(at(2), now, 'en')).toBe('Dec 2');
    expect(formatTaskTime(new Date(2025, 4, 3).toISOString(), now, 'en')).toBe('May 3, 2025');
    expect(formatTaskTime('nope', now, 'en')).toBe('');
  });
});
