import { describe, expect, it } from 'vitest';
import {
  filterPalette,
  loadPaletteRecents,
  moveSelection,
  recordPaletteRecent,
  type PaletteItem,
} from '../../shared/palette';

const items: PaletteItem[] = [
  { id: 'cmd:new-task', group: 'commands', label: 'New Task', keywords: ['create'] },
  { id: 'cmd:terminal', group: 'commands', label: 'Toggle terminal', keywords: ['shell'] },
  { id: 'cmd:compact', group: 'commands', label: 'Compact context', keywords: ['/compact'], disabledReason: 'Open a task first' },
  ...Array.from({ length: 10 }, (_, i): PaletteItem => ({ id: `task:${i}`, group: 'tasks', label: `Open task: report ${i}` })),
  { id: 'file:src/app.ts', group: 'files', label: 'Open file: src/app.ts', hint: 'src/app.ts' },
  { id: 'setting:permissions', group: 'settings', label: 'Settings: Permissions', hint: 'permissions' },
  { id: 'model:gpt-4o', group: 'models', label: 'Use model: gpt-4o', hint: 'openai' },
  { id: 'mcp:fetch', group: 'mcp', label: 'MCP: fetch', hint: 'connected' },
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

  it('supports files, settings, models, mcp, recent group, and fuzzy subsequence matching', () => {
    expect(filterPalette(items, 'app.ts').map((i) => i.id)).toContain('file:src/app.ts');
    expect(filterPalette(items, 'permissions').map((i) => i.id)).toContain('setting:permissions');
    expect(filterPalette(items, 'gpt-4o').map((i) => i.id)).toContain('model:gpt-4o');
    expect(filterPalette(items, 'fetch').map((i) => i.id)).toContain('mcp:fetch');
    // fuzzy: "nwtsk" -> "New Task"
    expect(filterPalette(items, 'nwtsk').map((i) => i.id)).toContain('cmd:new-task');

    const withRecent: PaletteItem[] = [
      { id: 'recent:file:src/app.ts', group: 'recent', label: 'Open file: src/app.ts' },
      ...items,
    ];
    const emptyRes = filterPalette(withRecent, '', 2);
    expect(emptyRes[0].group).toBe('recent');
  });

  it('records recents up to 5 items with deduplication', () => {
    if (typeof localStorage !== 'undefined') localStorage.clear();
    recordPaletteRecent('cmd:a');
    recordPaletteRecent('recent:cmd:b');
    recordPaletteRecent('cmd:c');
    recordPaletteRecent('cmd:d');
    recordPaletteRecent('cmd:e');
    recordPaletteRecent('cmd:f');
    recordPaletteRecent('cmd:b');
    expect(loadPaletteRecents()).toEqual(['cmd:b', 'cmd:f', 'cmd:e', 'cmd:d', 'cmd:c']);
  });

  it('arrow navigation wraps', () => {
    expect(moveSelection(3, 2, 1)).toBe(0);
    expect(moveSelection(3, 0, -1)).toBe(2);
    expect(moveSelection(0, 0, 1)).toBe(0);
  });
});
