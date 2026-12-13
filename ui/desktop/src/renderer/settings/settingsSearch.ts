import indexJson from './settingsSearchIndex.json';

export type SettingsSearchIndex = Record<string, { i18n: string[]; keys: string[] }>;
export const SETTINGS_SEARCH_INDEX = indexJson as SettingsSearchIndex;

export interface SettingsSearchHit {
  page: string;
  /** What the row says (translated label or description), or the setting key itself. */
  text: string;
  kind: 'label' | 'key';
  /** The i18n key or setting key that matched. */
  key: string;
}

export interface SettingsSearchResult {
  pages: Set<string>;
  hits: SettingsSearchHit[];
}

const clean = (s: string) => s.replace(/\{\{[^}]*\}\}/g, '').replace(/\s+/g, ' ').trim();

/**
 * S25-J: settings search over the page name, every label/description a page renders and the setting keys it edits
 * (e.g. "terminalTheme" or "appearance.terminalTheme"). Every query word must appear.
 */
export function searchSettings(
  query: string,
  translate: (key: string) => string,
  pageLabel: (page: string) => string,
  index: SettingsSearchIndex = SETTINGS_SEARCH_INDEX,
  limit = 30,
): SettingsSearchResult {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const pages = new Set<string>();
  const hits: SettingsSearchHit[] = [];
  if (words.length === 0) return { pages, hits };
  const matches = (s: string) => {
    const h = s.toLowerCase();
    return words.every((w) => h.includes(w));
  };
  const seen = new Set<string>();
  for (const [page, entry] of Object.entries(index)) {
    if (matches(pageLabel(page)) || matches(page)) pages.add(page);
    for (const key of entry.i18n) {
      const raw = translate(key);
      if (!raw || raw === key) continue;
      const text = clean(raw);
      if (!text || !(matches(text) || matches(key))) continue;
      pages.add(page);
      const id = `${page}\u0000${text}`;
      if (seen.has(id)) continue;
      seen.add(id);
      hits.push({ page, text, kind: 'label', key });
    }
    for (const key of entry.keys) {
      if (!matches(key)) continue;
      pages.add(page);
      hits.push({ page, text: key, kind: 'key', key });
    }
  }
  // Short labels first: a title beats a paragraph that mentions the word.
  hits.sort((a, b) => (a.kind === b.kind ? a.text.length - b.text.length : a.kind === 'label' ? -1 : 1));
  return { pages, hits: hits.slice(0, limit) };
}

/** After the page renders: scroll the row that shows `text` into view and flash it. */
export function revealSettingText(text: string, root: ParentNode = document): boolean {
  const container = root.querySelector('.settings-page-root');
  if (!container) return false;
  const needle = text.toLowerCase();
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let node: Node | null = walker.nextNode();
  while (node) {
    if ((node.textContent ?? '').toLowerCase().includes(needle.slice(0, 60))) {
      const el = node.parentElement?.closest<HTMLElement>('[data-setting-row]') ?? node.parentElement;
      if (el) {
        el.scrollIntoView({ block: 'center' });
        el.classList.add('settings-search-flash');
        window.setTimeout(() => el.classList.remove('settings-search-flash'), 1600);
        return true;
      }
    }
    node = walker.nextNode();
  }
  return false;
}
