/** Copy helpers for transcript messages (S16-4 block F). */

/** Markdown as the model wrote it; tool cards, thinking and notices are not part of the copy. */
export function messageMarkdown(blocks: Array<{ type: string; text?: string }>): string {
  return blocks
    .filter((b) => b.type === 'text' && typeof b.text === 'string' && b.text.trim())
    .map((b) => (b.text as string).trim())
    .join('\n\n');
}

/** Readable plain text: markup removed, code and list structure kept. */
export function markdownToPlainText(md: string): string {
  const out: string[] = [];
  let inFence = false;
  for (const raw of md.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(raw)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      out.push(raw);
      continue;
    }
    let line = raw
      .replace(/^\s{0,3}#{1,6}\s+/, '')
      .replace(/^\s{0,3}>\s?/, '')
      .replace(/^(\s*)[-*+]\s+\[( |x|X)\]\s+/, '$1- ')
      .replace(/^(\s*)[*+]\s+/, '$1- ')
      .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '$1')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/(\*\*|__)(.+?)\1/g, '$2')
      .replace(/(^|[^\w*])\*([^*\n]+)\*(?=[^\w*]|$)/g, '$1$2')
      .replace(/(^|[^\w_])_([^_\n]+)_(?=[^\w_]|$)/g, '$1$2')
      .replace(/~~(.+?)~~/g, '$1');
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) line = '';
    if (/^[\s|:-]+$/.test(line) && line.includes('|') && line.includes('---')) continue;
    if (line.trim().startsWith('|')) line = line.trim().replace(/^\|\s*|\s*\|$/g, '').replace(/\s*\|\s*/g, '\t');
    out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** The user message a Retry of `messages[index]` re-sends: the closest user message before it. */
export function retrySourceIndex(messages: Array<{ role: string }>, index: number): number {
  for (let i = index - 1; i >= 0; i--) if (messages[i].role === 'user') return i;
  return -1;
}
