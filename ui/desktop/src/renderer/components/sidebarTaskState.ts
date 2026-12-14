import type { TranscriptMessage } from '../../shared/chat';
import type { TaskItem } from '../store/sessionStore';

export type SidebarTaskVisualState = 'question' | 'approval' | 'running' | 'error' | 'unread' | 'idle';

function hasPendingApproval(
  pendingApprovalIds: ReadonlySet<string> | Record<string, unknown>,
  taskId: string,
): boolean {
  if (pendingApprovalIds instanceof Set) {
    return pendingApprovalIds.has(taskId);
  }
  return Boolean((pendingApprovalIds as Record<string, unknown>)[taskId]);
}

function hasTrailingAssistantError(messages: readonly TranscriptMessage[] | undefined): boolean {
  if (!messages || messages.length === 0) return false;
  const last = messages[messages.length - 1];
  return last.role === 'assistant' && (last.status === 'error' || Boolean(last.errorMessage));
}

export function resolveSidebarTaskState(
  task: Pick<TaskItem, 'id' | 'status' | 'unread' | 'messages'>,
  opts: {
    pendingApprovalIds: ReadonlySet<string> | Record<string, unknown>;
    askUserTaskId: string | null;
  },
): SidebarTaskVisualState {
  if (opts.askUserTaskId === task.id) return 'question';
  if (hasPendingApproval(opts.pendingApprovalIds, task.id) || task.status === 'waiting') return 'approval';
  if (task.status === 'running') return 'running';
  if (task.status === 'failed' || hasTrailingAssistantError(task.messages)) return 'error';
  if (task.unread) return 'unread';
  return 'idle';
}
