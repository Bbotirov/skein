/** Global command palette model (S16-4 block E, S26 C1). Pure: no React, no window. */

export type PaletteGroup =
  | 'recent'
  | 'commands'
  | 'tasks'
  | 'files'
  | 'settings'
  | 'models'
  | 'mcp'
  | 'skills'
  | 'agents';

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

function isFuzzySubsequence(haystack: string, needle: string): boolean {
  const q = needle.replace(/\s+/g, '');
  if (q.length < 2) return false;
  let qi = 0;
  for (let i = 0; i < haystack.length && qi < q.length; i++) {
    if (haystack[i] === q[qi]) qi += 1;
  }
  return qi === q.length;
}

function scoreItem(item: PaletteItem, q: string): number {
  const label = item.label.toLowerCase();
  if (label === q) return 0;
  if (label.startsWith(q)) return 1;
  if (label.split(/[\s:/·-]+/).some((w) => w.startsWith(q))) return 2;
  if (label.includes(q)) return 3;
  if ((item.keywords ?? []).some((k) => k.toLowerCase().includes(q))) return 4;
  if (item.hint?.toLowerCase().includes(q)) return 5;
  if (isFuzzySubsequence(label, q)) return 6;
  return -1;
}

const GROUP_ORDER: PaletteGroup[] = [
  'recent',
  'commands',
  'tasks',
  'files',
  'settings',
  'models',
  'mcp',
  'skills',
  'agents',
];

/** Ranks items for a query; an empty query keeps recent & commands first and caps the long groups. */
export function filterPalette(items: PaletteItem[], query: string, emptyLimitPerGroup = 6): PaletteItem[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return GROUP_ORDER.flatMap((g) => {
      const inGroup = items.filter((i) => i.group === g);
      return g === 'commands' || g === 'recent' ? inGroup : inGroup.slice(0, emptyLimitPerGroup);
    });
  }
  return items
    .map((item, idx) => ({ item, idx, score: scoreItem(item, q) }))
    .filter((x) => x.score >= 0)
    .sort((a, b) => a.score - b.score || GROUP_ORDER.indexOf(a.item.group) - GROUP_ORDER.indexOf(b.item.group) || a.idx - b.idx)
    .map((x) => x.item)
    .slice(0, 60);
}

const PALETTE_RECENTS_KEY = 'skein.paletteRecents';
const MAX_PALETTE_RECENTS = 5;

export function loadPaletteRecents(): string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(PALETTE_RECENTS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string').slice(0, MAX_PALETTE_RECENTS)
      : [];
  } catch {
    return [];
  }
}

export function recordPaletteRecent(id: string): string[] {
  const cleanId = id.startsWith('recent:') ? id.slice('recent:'.length) : id;
  const next = [cleanId, ...loadPaletteRecents().filter((x) => x !== cleanId)].slice(0, MAX_PALETTE_RECENTS);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PALETTE_RECENTS_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore storage errors in tests
  }
  return next;
}

/** Next selectable index when moving with the arrow keys (wraps around). */
export function moveSelection(count: number, current: number, delta: 1 | -1): number {
  if (count <= 0) return 0;
  return (current + delta + count) % count;
}
