// Pure rules of the side panel's chats: what is stored, what is restored and what the model is told about earlier turns.

export const MAX_CHATS = 30;
const MAX_STORED_MESSAGES = 60;

/** What the model gets as the earlier conversation. */
function actionSummary(m) {
  if (m.role !== 'assistant' || !Array.isArray(m.tools)) return [];
  return m.tools.filter((t) => /^connector_[a-z_]{1,48}$/.test(t?.name) && ['end', 'error'].includes(t.status))
    .slice(-12).map(({ name, status }) => ({ name, status }));
}

export function requestHistory(messages) {
  return messages.slice(-MAX_STORED_MESSAGES).map((m) => {
    const actions = actionSummary(m).map((t) => t.name + (t.status === 'error' ? ' failed' : ' completed'));
    const note = actions.length ? '[Past browser actions: ' + actions.join(', ') + ']' : '';
    return { role: m.role, content: [note, m.text].filter(Boolean).join('\n') };
  }).filter((m) => m.content.trim());
}

// Only the explicit cross-chat option sends these excerpts. No pages, tool arguments or attachments.
export function previousChats(chats, currentId) {
  const excerpts = newestChats(chats).filter((chat) => chat.id !== currentId).slice(0, 3)
    .map((chat) => requestHistory(chat.messages).slice(-6)
      .map(({ role, content }) => ({ role, content: content.slice(0, 300) })))
    .filter((messages) => messages.length);
  return excerpts.length ? JSON.stringify(excerpts) : '';
}

export function storedMessages(messages) {
  return (messages || [])
    .filter((m) => m.role === 'user' || (m.role === 'assistant' && (m.text || m.error || m.stopped || actionSummary(m).length)))
    .slice(-MAX_STORED_MESSAGES)
    .map(storedMessage);
}

function storedMessage(m) {
  return {
    role: m.role,
    text: m.text || '',
    tools: actionSummary(m),
    sources: Array.isArray(m.sources) ? m.sources : [],
    ...(m.stopped ? { stopped: true } : {}),
    ...(typeof m.error === 'string' && m.error ? { error: m.error } : {}),
  };
}

export function restoredMessages(messages) {
  return messages.map((m) => ({
    ...m,
    tools: actionSummary(m),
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
