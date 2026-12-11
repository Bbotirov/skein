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

/** HH:MM in local time; empty for a missing or invalid timestamp. */
export function formatMessageTime(iso: string | undefined): string {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const compactCount = (n: number): string => (n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

/** "1.2k in · 85 out" from the provider-reported usage of a turn; empty when nothing was reported. */
export function formatTurnTokens(usage: { inputTokens: number; outputTokens: number } | undefined): string {
  if (!usage || (usage.inputTokens <= 0 && usage.outputTokens <= 0)) return '';
  return `${compactCount(usage.inputTokens)} in · ${compactCount(usage.outputTokens)} out`;
}
