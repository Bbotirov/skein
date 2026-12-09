import type { TodoItem } from '../shared/tools';

function normalizeTodoStatus(raw: unknown): TodoItem['status'] {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (s === 'completed' || s === 'done' || s === 'finished' || s === 'complete') {
    return 'completed';
  }
  if (
    s === 'in_progress' ||
    s === 'in-progress' ||
    s === 'active' ||
    s === 'running' ||
    s === 'working' ||
    s === 'doing'
  ) {
    return 'in_progress';
  }
  return 'pending';
}

function mapArrayToTodoItems(arr: unknown[]): TodoItem[] {
  const out: TodoItem[] = [];
  for (let i = 0; i < arr.length; i += 1) {
    const raw = arr[i];
    if (typeof raw === 'string') {
      const content = raw.trim();
      if (content) {
        out.push({ id: `todo-${out.length + 1}`, content, status: 'pending' });
      }
      continue;
    }
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const rawText = obj.content ?? obj.title ?? obj.text ?? obj.task ?? obj.description;
    const content = typeof rawText === 'string' ? rawText.trim() : '';
    if (!content) continue;
    const rawId = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
    out.push({
      id: rawId || `todo-${out.length + 1}`,
      content,
      status: normalizeTodoStatus(obj.status),
    });
  }
  return out;
}

export function parseTodoItemsFromText(text: string): TodoItem[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        return mapArrayToTodoItems(parsed);
      }
      if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        if (Array.isArray(obj.todos)) return mapArrayToTodoItems(obj.todos);
        if (Array.isArray(obj.items)) return mapArrayToTodoItems(obj.items);
        if (Array.isArray(obj.entries)) return mapArrayToTodoItems(obj.entries);
      }
    } catch {
      // Fall through to markdown checklist parsing
    }
  }

  const lines = text.split(/\r?\n/);
  const items: TodoItem[] = [];
  // Matches "- [ ] item", "* [x] item", "1. [~] item", "  - [/] item", "[x] item"
  const checkboxRe = /^\s*(?:[-*+]|\d+[.)])?\s*\[([^\]]*)\]\s+(.+?)\s*$/;
  for (const line of lines) {
    const match = checkboxRe.exec(line);
    if (!match) continue;
    const marker = match[1].trim().toLowerCase();
    const content = match[2].trim();
    if (!content) continue;

    let status: TodoItem['status'] = 'pending';
    if (marker === 'x' || marker === '✓' || marker === '✔' || marker === 'done') {
      status = 'completed';
    } else if (
      marker === '~' ||
      marker === '-' ||
      marker === '/' ||
      marker === '>' ||
      marker === '*' ||
      marker === 'in_progress'
    ) {
      status = 'in_progress';
    }

    items.push({
      id: `todo-${items.length + 1}`,
      content,
      status,
    });
  }

  return items;
}

export function parseTodoItemsFromAcpPlan(entriesOrPlan: unknown): TodoItem[] {
  if (!entriesOrPlan) return [];
  if (Array.isArray(entriesOrPlan)) {
    return mapArrayToTodoItems(entriesOrPlan);
  }
  if (typeof entriesOrPlan === 'object') {
    const obj = entriesOrPlan as Record<string, unknown>;
    if (obj.type === 'markdown' && typeof obj.content === 'string') {
      return parseTodoItemsFromText(obj.content);
    }
    if (Array.isArray(obj.entries)) {
      return mapArrayToTodoItems(obj.entries);
    }
    if (typeof obj.content === 'string') {
      return parseTodoItemsFromText(obj.content);
    }
  }
  return [];
}

export function isTodoWriteToolName(toolName: string): boolean {
  const lower = toolName.trim().toLowerCase();
  if (!lower) return false;
  return (
    lower === 'todo__todo_write' ||
    lower === 'todo_write' ||
    lower === 'todowrite' ||
    lower.endsWith('__todo_write') ||
    lower.endsWith('__todowrite')
  );
}

export function extractTodoUpdateFromToolCall(toolName: string, input: unknown): TodoItem[] | null {
  if (!isTodoWriteToolName(toolName)) return null;
  if (typeof input === 'string') {
    return parseTodoItemsFromText(input);
  }
  if (!input || typeof input !== 'object') return null;

  const obj = input as Record<string, unknown>;
  if (Array.isArray(obj.todos)) {
    return mapArrayToTodoItems(obj.todos);
  }
  if (Array.isArray(obj.items)) {
    return mapArrayToTodoItems(obj.items);
  }
  if (Array.isArray(obj.entries)) {
    return mapArrayToTodoItems(obj.entries);
  }
  if (typeof obj.content === 'string') {
    return parseTodoItemsFromText(obj.content);
  }
  if (typeof obj.markdown === 'string') {
    return parseTodoItemsFromText(obj.markdown);
  }
  return null;
}

export function extractTodoUpdateFromSessionUpdate(
  update: Record<string, unknown>,
): { clear?: boolean; todos: TodoItem[] } | null {
  const kind = typeof update.sessionUpdate === 'string' ? update.sessionUpdate : '';

  if (kind === 'plan') {
    const todos = parseTodoItemsFromAcpPlan(update.entries ?? update);
    return { todos };
  }

  if (kind === 'plan_update') {
    const todos = parseTodoItemsFromAcpPlan(update.plan ?? update.entries ?? update);
    return { todos };
  }

  if (kind === 'plan_removed') {
    return { clear: true, todos: [] };
  }

  if (kind === 'tool_call' || kind === 'tool_call_update') {
    const meta = update._meta as Record<string, unknown> | undefined;
    const gooseMeta = meta?.goose as Record<string, unknown> | undefined;
    const toolMeta = gooseMeta?.toolCall as Record<string, unknown> | undefined;
    const metaToolName = typeof toolMeta?.toolName === 'string' ? toolMeta.toolName : '';
    const title = typeof update.title === 'string' ? update.title : '';
    const fallbackName = title.split(/[·:(\s]/)[0]?.trim() || '';
    const candidateName = metaToolName || fallbackName;
    if (!isTodoWriteToolName(candidateName)) return null;

    const rawInput = update.rawInput ?? update.input ?? update.arguments;
    const extracted = extractTodoUpdateFromToolCall(candidateName, rawInput);
    if (extracted !== null) {
      return { todos: extracted };
    }
  }

  return null;
}

export function extractLatestTodosFromReplay(updates: Record<string, unknown>[]): TodoItem[] | null {
  let latest: TodoItem[] | null = null;
  for (const update of updates) {
    const parsed = extractTodoUpdateFromSessionUpdate(update);
    if (parsed) {
      latest = parsed.todos;
    }
  }
  return latest;
}
