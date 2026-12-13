export interface AtFileMatch {
  start: number;
  end: number;
  query: string;
}

/** Extracts an active `@file` query before the caret when preceded by start-of-string or whitespace. */
export function extractAtFileQuery(text: string, caret: number): AtFileMatch | null {
  const safeCaret = Math.max(0, Math.min(text.length, caret));
  const before = text.slice(0, safeCaret);
  const atIdx = before.lastIndexOf('@');
  if (atIdx < 0) return null;
  if (atIdx > 0 && !/\s/.test(before[atIdx - 1])) return null;
  const query = before.slice(atIdx + 1);
  if (/\s/.test(query)) return null;
  return { start: atIdx, end: safeCaret, query };
}

/** Replaces the `@query` token with `@relPath ` and returns updated text + caret position. */
export function insertAtFileSelection(
  text: string,
  start: number,
  end: number,
  relPath: string,
): { nextText: string; nextCaret: number } {
  const inserted = `@${relPath} `;
  const nextText = `${text.slice(0, start)}${inserted}${text.slice(end)}`;
  return { nextText, nextCaret: start + inserted.length };
}
