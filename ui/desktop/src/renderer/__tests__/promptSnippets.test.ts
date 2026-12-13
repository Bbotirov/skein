import { describe, expect, it } from 'vitest';
import {
  PROMPT_SNIPPETS_STORAGE_KEY,
  STARTER_PROMPT_SNIPPETS,
  deleteCustomSnippet,
  filterPromptSnippets,
  loadPromptSnippets,
  saveCustomSnippet,
} from '../../shared/promptSnippets';

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('promptSnippets', () => {
  it('returns starter snippets when storage is empty', () => {
    const storage = makeMemoryStorage();
    const list = loadPromptSnippets(storage);
    expect(list.length).toBe(STARTER_PROMPT_SNIPPETS.length);
    expect(list.every((item) => item.builtIn)).toBe(true);
  });

  it('saves custom snippets, persists them, and deletes custom entries cleanly', () => {
    const storage = makeMemoryStorage();
    const afterSave = saveCustomSnippet({ title: 'Release check', body: 'Check changelog and version tag' }, storage);
    expect(afterSave.length).toBe(STARTER_PROMPT_SNIPPETS.length + 1);
    expect(afterSave[0].title).toBe('Release check');
    expect(afterSave[0].builtIn).toBe(false);
    expect(storage.getItem(PROMPT_SNIPPETS_STORAGE_KEY)).toContain('Release check');

    const reloaded = loadPromptSnippets(storage);
    expect(reloaded[0].title).toBe('Release check');

    const afterDelete = deleteCustomSnippet(afterSave[0].id, storage);
    expect(afterDelete.length).toBe(STARTER_PROMPT_SNIPPETS.length);
    expect(afterDelete.some((item) => item.title === 'Release check')).toBe(false);
  });

  it('rejects blank title or blank body and filters by title or body', () => {
    const storage = makeMemoryStorage();
    expect(() => saveCustomSnippet({ title: '   ', body: 'Hello' }, storage)).toThrow();
    expect(() => saveCustomSnippet({ title: 'Valid', body: '   ' }, storage)).toThrow();

    const list = saveCustomSnippet({ title: 'Skein smoke', body: 'Run packaged EXE smoke suite' }, storage);
    expect(filterPromptSnippets(list, 'packaged').map((s) => s.title)).toEqual(['Skein smoke']);
    expect(filterPromptSnippets(list, 'review').some((s) => s.id === 'starter-review')).toBe(true);
  });
});
