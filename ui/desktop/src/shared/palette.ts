/** Global command palette model (S16-4 block E). Pure: no React, no window. */

export type PaletteGroup = 'commands' | 'tasks' | 'skills' | 'agents';

export interface PaletteItem {
  id: string;
  group: PaletteGroup;
  label: string;
  hint?: string;
  keywords?: string[];
  shortcut?: string;
  /** Set when the item cannot run right now; shown instead of running. */
  disabledReason?: string;
}

function scoreItem(item: PaletteItem, q: string): number {
  const label = item.label.toLowerCase();
  if (label === q) return 0;
  if (label.startsWith(q)) return 1;
  if (label.split(/[\s:/·-]+/).some((w) => w.startsWith(q))) return 2;
  if (label.includes(q)) return 3;
  if ((item.keywords ?? []).some((k) => k.toLowerCase().includes(q))) return 4;
  if (item.hint?.toLowerCase().includes(q)) return 5;
  return -1;
}

const GROUP_ORDER: PaletteGroup[] = ['commands', 'tasks', 'skills', 'agents'];

/** Ranks items for a query; an empty query keeps commands first and caps the long groups. */
export function filterPalette(items: PaletteItem[], query: string, emptyLimitPerGroup = 6): PaletteItem[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return GROUP_ORDER.flatMap((g) => {
      const inGroup = items.filter((i) => i.group === g);
      return g === 'commands' ? inGroup : inGroup.slice(0, emptyLimitPerGroup);
    });
  }
  return items
    .map((item, idx) => ({ item, idx, score: scoreItem(item, q) }))
    .filter((x) => x.score >= 0)
    .sort((a, b) => a.score - b.score || GROUP_ORDER.indexOf(a.item.group) - GROUP_ORDER.indexOf(b.item.group) || a.idx - b.idx)
    .map((x) => x.item)
    .slice(0, 60);
}

/** Next selectable index when moving with the arrow keys (wraps around). */
export function moveSelection(count: number, current: number, delta: 1 | -1): number {
  if (count <= 0) return 0;
  return (current + delta + count) % count;
}
