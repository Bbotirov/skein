import { describe, expect, it } from 'vitest';
import { filterPalette, moveSelection, type PaletteItem } from '../../shared/palette';

const items: PaletteItem[] = [
  { id: 'cmd:new-task', group: 'commands', label: 'New Task', keywords: ['create'] },
  { id: 'cmd:terminal', group: 'commands', label: 'Toggle terminal', keywords: ['shell'] },
  { id: 'cmd:compact', group: 'commands', label: 'Compact context', keywords: ['/compact'], disabledReason: 'Open a task first' },
  ...Array.from({ length: 10 }, (_, i): PaletteItem => ({ id: `task:${i}`, group: 'tasks', label: `Open task: report ${i}` })),
  { id: 'skill:x', group: 'skills', label: 'Run skill: /terminal-tricks', hint: 'shell helpers' },
  { id: 'agent:planner', group: 'agents', label: 'Ask agent: /planner' },
];

describe('command palette filter', () => {
  it('empty query: all commands first, long groups capped', () => {
    const res = filterPalette(items, '', 3);
    expect(res.slice(0, 3).map((i) => i.group)).toEqual(['commands', 'commands', 'commands']);
    expect(res.filter((i) => i.group === 'tasks')).toHaveLength(3);
    expect(res.at(-1)?.id).toBe('agent:planner');
  });

  it('"term" ranks the terminal command above the skill', () => {
    const res = filterPalette(items, 'term');
    expect(res[0].id).toBe('cmd:terminal');
    expect(res.map((i) => i.id)).toContain('skill:x');
  });

  it('matches keywords and keeps disabled items with their reason', () => {
    const res = filterPalette(items, 'compact');
    expect(res[0].id).toBe('cmd:compact');
    expect(res[0].disabledReason).toBe('Open a task first');
    expect(filterPalette(items, 'shell').map((i) => i.id)).toEqual(['cmd:terminal', 'skill:x']);
  });

  it('task names are searchable and unknown queries return nothing', () => {
    expect(filterPalette(items, 'report 7').map((i) => i.id)).toEqual(['task:7']);
    expect(filterPalette(items, 'zzz')).toEqual([]);
  });

  it('arrow navigation wraps', () => {
    expect(moveSelection(3, 2, 1)).toBe(0);
    expect(moveSelection(3, 0, -1)).toBe(2);
    expect(moveSelection(0, 0, 1)).toBe(0);
  });
});
