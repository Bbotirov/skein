/** "Create a new branch task from here" (S18-D): cut a Goose conversation right after a transcript message. */

export interface GooseConversationMessage {
  role: string;
  content?: Array<{ type?: string } & Record<string, unknown>>;
  metadata?: { userVisible?: boolean; turnContext?: boolean } & Record<string, unknown>;
}

/** A message the user typed: user role, visible, with text and no tool result (tool results are user-role too). */
export function isTurnStart(m: GooseConversationMessage): boolean {
  if (m.role !== 'user') return false;
  if (m.metadata?.userVisible === false || m.metadata?.turnContext) return false;
  const content = Array.isArray(m.content) ? m.content : [];
  if (content.some((c) => c.type === 'toolResponse' || c.type === 'tool_response')) return false;
  return content.some((c) => c.type === 'text' || c.type === 'image');
}

/**
 * Number of Goose messages to keep so the branch ends with transcript message `uiIndex`.
 * The transcript has one user message per turn start and one assistant message per turn.
 * Assistant selected → everything before the next turn start. User selected → that prompt and its
 * hidden turn context, without the reply.
 */
export function branchCutIndex(
  conversation: readonly GooseConversationMessage[],
  uiRoles: ReadonlyArray<'user' | 'assistant'>,
  uiIndex: number,
): number {
  if (uiIndex < 0 || uiIndex >= uiRoles.length) throw new Error(`No message #${uiIndex + 1} in this task`);
  const usersUpTo = uiRoles.slice(0, uiIndex + 1).filter((r) => r === 'user').length;
  const starts: number[] = [];
  conversation.forEach((m, i) => {
    if (isTurnStart(m)) starts.push(i);
  });
  if (uiRoles[uiIndex] === 'assistant') {
    return usersUpTo < starts.length ? starts[usersUpTo] : conversation.length;
  }
  const start = starts[usersUpTo - 1];
  if (start === undefined) throw new Error('The selected message is not in the saved conversation yet');
  let end = start + 1;
  while (end < conversation.length && conversation[end].role === 'user' && !isTurnStart(conversation[end])) end += 1;
  return end;
}

export function branchTitle(sourceTitle: string, now: Date = new Date()): string {
  const base = sourceTitle.replace(/^(Branch: )+/, '').replace(/ · \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/, '').trim() || 'Task';
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  return `Branch: ${base} · ${stamp}`;
}

/** The exported session JSON with the conversation cut; Goose assigns a new id on import. */
export function buildBranchImport(exported: Record<string, unknown>, cut: number, title: string): Record<string, unknown> {
  const conv = exported.conversation;
  const list = Array.isArray(conv) ? conv : [];
  return {
    ...exported,
    name: title,
    user_set_name: true,
    conversation: list.slice(0, cut),
    message_count: cut,
    archived_at: null,
  };
}
