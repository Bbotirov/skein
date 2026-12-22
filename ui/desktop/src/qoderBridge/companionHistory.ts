export interface CompanionHistoryItem {
  role: 'user' | 'assistant';
  content: string;
}

const MAX_ITEMS = 20;
const MAX_ITEM_CHARS = 4_000;
const MAX_TOTAL_CHARS = 24_000;

/** The side panel is a separate process, so its history is checked field by field. */
export function parseCompanionHistory(value: unknown): CompanionHistoryItem[] {
  if (!Array.isArray(value)) return [];
  const items: CompanionHistoryItem[] = [];
  let chars = 0;
  for (const raw of value.slice(-MAX_ITEMS).reverse() as unknown[]) {
    if (!raw || typeof raw !== 'object') continue;
    const { role, content } = raw as { role?: unknown; content?: unknown };
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string' || !content.trim()) continue;
    const text = content.trim().slice(0, MAX_ITEM_CHARS);
    chars += text.length;
    if (chars > MAX_TOTAL_CHARS) break;
    items.unshift({ role, content: text });
  }
  return items;
}

/**
 * A chat can outlive its engine session (app restart, or a chat started without the app), so the
 * first message of the replacement session carries what was said before.
 */
export function withEarlierConversation(prompt: string, history: readonly CompanionHistoryItem[]): string {
  if (!history.length) return prompt;
  const lines = history.map((item) => `${item.role === 'user' ? 'User' : 'You'}: ${item.content}`);
  return ['[Earlier in this conversation]', ...lines, '', prompt].join('\n');
}
