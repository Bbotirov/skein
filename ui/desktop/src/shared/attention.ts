/** Attention notifications and badge (S16-4 block D). */

export type AttentionReason = 'turn' | 'approval' | 'ask_user' | 'automation' | 'goal';

export interface AttentionSettings {
  general: {
    notifications: {
      turnCompletion: 'always' | 'onlyWhenUnfocused' | 'never';
      permissionRequest: boolean;
      waitingForAnswer: boolean;
      automationResult?: boolean;
      goalLimit?: boolean;
    };
  };
  myAttention: {
    enabled: boolean;
    showBadge: boolean;
    myNotifications: boolean;
    inAppNotifications: boolean;
    /** S25 J-P1: unread / waiting tasks count toward My Attention; off → only approvals and questions do. */
    myTasks?: boolean;
  };
}

/**
 * OS notification for a reason? My Attention (enabled + notifications stream) is the master switch;
 * each reason has its own toggle. Only turn completion has the "only when unfocused" mode; the other
 * reasons notify when the window is not focused (the in-app UI already shows them otherwise).
 */
export function shouldNotify(reason: AttentionReason, s: AttentionSettings, windowFocused: boolean): boolean {
  if (!s.myAttention.enabled || !s.myAttention.myNotifications) return false;
  const n = s.general.notifications;
  switch (reason) {
    case 'turn':
      return n.turnCompletion === 'always' || (n.turnCompletion === 'onlyWhenUnfocused' && !windowFocused);
    case 'approval':
      return n.permissionRequest && !windowFocused;
    case 'ask_user':
      return n.waitingForAnswer && !windowFocused;
    case 'automation':
      return n.automationResult !== false && !windowFocused;
    case 'goal':
      return n.goalLimit !== false && !windowFocused;
    default:
      return false;
  }
}

export interface BadgeTask {
  id: string;
  unread: boolean;
  archived: boolean;
  status: string;
}

/** Tasks that wait for the user: unread results, pending approvals or questions. */
export function attentionCount(tasks: BadgeTask[], pendingApprovalTaskIds: string[], askUserTaskId: string | null, includeTasks = true): number {
  const ids = new Set<string>();
  for (const t of includeTasks ? tasks : []) {
    if (t.archived) continue;
    if (t.unread || t.status === 'waiting') ids.add(t.id);
  }
  for (const id of pendingApprovalTaskIds) ids.add(id);
  if (askUserTaskId) ids.add(askUserTaskId);
  return ids.size;
}

export function badgeLabel(count: number, s: AttentionSettings['myAttention']): string | null {
  if (!s.enabled || !s.showBadge || count <= 0) return null;
  return count > 99 ? '99+' : String(count);
}

/** S25 J-P1: in-app toast when a task other than the open one finishes (My Attention → In-app notifications). */
export function shouldToastInApp(s: AttentionSettings['myAttention'], taskIsActive: boolean): boolean {
  return s.enabled && s.inAppNotifications && !taskIsActive;
}

export type TrayAction = 'toggle' | 'new-task' | 'quit';

export const TRAY_MENU: Array<{ id: TrayAction; label: string }> = [
  { id: 'toggle', label: 'Show/Hide' },
  { id: 'new-task', label: 'New Task' },
  { id: 'quit', label: 'Quit' },
];
