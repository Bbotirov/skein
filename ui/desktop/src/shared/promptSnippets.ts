export interface PromptSnippet {
  id: string;
  title: string;
  body: string;
  builtIn?: boolean;
}

export const PROMPT_SNIPPETS_STORAGE_KEY = 'skein.promptSnippets';

export const STARTER_PROMPT_SNIPPETS: PromptSnippet[] = [
  {
    id: 'starter-review',
    title: 'Code review',
    body: 'Review these changes for bugs, edge cases, regressions, and missing tests:\n',
    builtIn: true,
  },
  {
    id: 'starter-explain',
    title: 'Explain module',
    body: 'Explain the architecture, key data flows, and entry points of ',
    builtIn: true,
  },
  {
    id: 'starter-tests',
    title: 'Write unit tests',
    body: 'Write unit tests covering happy path, boundary conditions, and error handling for ',
    builtIn: true,
  },
  {
    id: 'starter-refactor',
    title: 'Clean refactor',
    body: 'Refactor this code to reduce duplication and improve clarity without changing behavior:\n',
    builtIn: true,
  },
];

function getStorage(storage?: Pick<Storage, 'getItem' | 'setItem'>): Pick<Storage, 'getItem' | 'setItem'> | null {
  if (storage) return storage;
  if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
    try {
      return globalThis.localStorage;
    } catch {
      return null;
    }
  }
  return null;
}

function readCustomSnippets(storage?: Pick<Storage, 'getItem' | 'setItem'>): PromptSnippet[] {
  const store = getStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(PROMPT_SNIPPETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: PromptSnippet[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      if (typeof rec.id !== 'string' || typeof rec.title !== 'string' || typeof rec.body !== 'string') continue;
      const title = rec.title.trim();
      const body = rec.body;
      if (!rec.id.trim() || !title || !body.trim()) continue;
      out.push({ id: rec.id, title, body, builtIn: false });
    }
    return out;
  } catch {
    return [];
  }
}

function writeCustomSnippets(items: PromptSnippet[], storage?: Pick<Storage, 'getItem' | 'setItem'>): void {
  const store = getStorage(storage);
  if (!store) return;
  try {
    const serializable = items
      .filter((s) => !s.builtIn)
      .map(({ id, title, body }) => ({ id, title, body }));
    store.setItem(PROMPT_SNIPPETS_STORAGE_KEY, JSON.stringify(serializable));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadPromptSnippets(storage?: Pick<Storage, 'getItem' | 'setItem'>): PromptSnippet[] {
  const custom = readCustomSnippets(storage);
  return [...custom, ...STARTER_PROMPT_SNIPPETS];
}

export function saveCustomSnippet(
  input: { title: string; body: string },
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): PromptSnippet[] {
  const title = input.title.trim();
  const body = input.body;
  if (!title) throw new Error('Snippet title is required');
  if (!body.trim()) throw new Error('Snippet body is required');
  const existing = readCustomSnippets(storage);
  const entry: PromptSnippet = {
    id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    body,
    builtIn: false,
  };
  const next = [entry, ...existing];
  writeCustomSnippets(next, storage);
  return [...next, ...STARTER_PROMPT_SNIPPETS];
}

export function deleteCustomSnippet(
  id: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): PromptSnippet[] {
  const existing = readCustomSnippets(storage);
  const next = existing.filter((item) => item.id !== id);
  writeCustomSnippets(next, storage);
  return [...next, ...STARTER_PROMPT_SNIPPETS];
}

export function filterPromptSnippets(snippets: PromptSnippet[], query: string): PromptSnippet[] {
  const q = query.trim().toLowerCase();
  if (!q) return snippets;
  return snippets.filter(
    (s) => s.title.toLowerCase().includes(q) || s.body.toLowerCase().includes(q),
  );
}
