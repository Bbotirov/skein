// Pure rules of the side panel's chats: what is stored, what is restored and what the model is told about earlier turns.

export const MAX_CHATS = 30;
const MAX_STORED_MESSAGES = 60;

/** What the model gets as the earlier conversation. */
export function requestHistory(messages) {
  return messages.filter((m) => m.text?.trim()).map((m) => ({ role: m.role, content: m.text }));
}

export function storedMessages(messages) {
  return (messages || [])
    .filter((m) => m.role === 'user' || (m.role === 'assistant' && (m.text || m.error || m.stopped)))
    .slice(-MAX_STORED_MESSAGES)
    .map(storedMessage);
}

function storedMessage(m) {
  return {
    role: m.role,
    text: m.text,
    sources: Array.isArray(m.sources) ? m.sources : [],
    ...(m.stopped ? { stopped: true } : {}),
    ...(typeof m.error === 'string' && m.error ? { error: m.error } : {}),
  };
}

export function restoredMessages(messages) {
  return messages.map((m) => ({
    ...m,
    tools: [],
    images: [],
    status: m.error ? 'error' : m.stopped ? 'aborted' : 'done',
  }));
}

export function newestChats(chats) {
  return [...chats].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CHATS);
}

/** Chats read from storage, which may hold anything an older version wrote. */
export function parseChats(value, now = Date.now()) {
  if (!Array.isArray(value)) return [];
  const chats = value
    .filter((chat) => chat && typeof chat.id === 'string' && Array.isArray(chat.messages))
    .map((chat) => ({
      id: chat.id,
      title: String(chat.title || ''),
      messages: storedMessages(chat.messages.filter((m) => m && typeof m.text === 'string')),
      updatedAt: Number(chat.updatedAt) || now,
    }))
    .filter((chat) => chat.messages.length);
  return newestChats(chats);
}
