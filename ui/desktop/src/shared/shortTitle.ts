const ELLIPSIS = '…';

/** One-line title of at most `max` characters, cut between words when the last word is not too long. */
export function shortenTitle(text: string, max = 48): string {
  const line = (text.trim().split(/\r?\n/)[0] ?? '').trim();
  const chars = Array.from(line);
  if (chars.length <= max) return line;
  const cut = chars.slice(0, max - 1).join('');
  const lastSpace = cut.lastIndexOf(' ');
  const atWord = lastSpace > cut.length * 0.6 ? cut.slice(0, lastSpace) : cut;
  return `${atWord.replace(/[\s.,;:–—-]+$/u, '')}${ELLIPSIS}`;
}
