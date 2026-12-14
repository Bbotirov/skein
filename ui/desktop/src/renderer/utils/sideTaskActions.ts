import i18n from '../i18n';
import { sideTaskErrorCode } from '../../shared/sideTasks';
import { confirmDialog } from '../components/ui/ConfirmDialog';
import { useAppStore } from '../store/appStore';
import { useSessionStore, type TaskItem } from '../store/sessionStore';
import { useSettingsStore } from '../store/settingsStore';
import { useSideTasksStore } from '../store/sideTasksStore';
import { cleanBridgeError } from './worktreeMessages';

/** The main task a task belongs to (a side task resolves to its parent). */
export function rootTaskId(task: Pick<TaskItem, 'id' | 'sideTask' | 'parentSessionId'> | null | undefined): string | null {
  if (!task) return null;
  if (task.sideTask && task.parentSessionId) return task.parentSessionId;
  return task.id;
}

export function sideTaskErrorMessage(err: unknown): string {
  const message = cleanBridgeError(err);
  const code = sideTaskErrorCode(message);
  if (code === 'SIDE_TASK_LIMIT') return i18n.t('s22a.sideTasks.limitReached');
  if (code === 'SIDE_TASK_EXPIRED') return i18n.t('s22a.sideTasks.reopenExpired');
  return message || i18n.t('s22a.sideTasks.actionFailed');
}

/** Open Side task / Ask in Side task: creates the side session and switches to its tab. */
export async function createSideTask(
  parentId: string | null | undefined,
  opts: { selectedMessage?: string } = {},
): Promise<string | null> {
  const app = useAppStore.getState();
  if (!parentId) {
    app.pushToast(i18n.t('s22a.sideTasks.needsTask'), 'info');
    return null;
  }
  const parent = useSessionStore.getState().tasks.find((t) => t.id === parentId);
  const rootId = rootTaskId(parent) ?? parentId;
  try {
    const summary = await window.qoder.sideTasks.create({ parentSessionId: rootId, selectedMessage: opts.selectedMessage });
    const item = useSessionStore.getState().addSideTask(summary);
    useSideTasksStore.getState().openSideTask(rootId, item.id);
    app.navigate('chat', { taskId: rootId });
    app.pushToast(i18n.t('s22a.sideTasks.createdToast', { title: item.title }), 'success');
    setTimeout(() => document.querySelector<HTMLTextAreaElement>('[data-testid="composer-drop-zone"] textarea')?.focus(), 160);
    return item.id;
  } catch (err) {
    app.pushToast(sideTaskErrorMessage(err), 'error');
    return null;
  }
}

export async function reopenSideTask(parentId: string, side: TaskItem): Promise<boolean> {
  try {
    await window.qoder.sideTasks.reopen(side.id);
    useSessionStore.getState().markSideTaskClosed(side.id, false);
    useSideTasksStore.getState().openSideTask(parentId, side.id);
    useAppStore.getState().navigate('chat', { taskId: parentId });
    setTimeout(() => document.querySelector<HTMLTextAreaElement>('[data-testid="composer-drop-zone"] textarea')?.focus(), 160);
    return true;
  } catch (err) {
    useAppStore.getState().pushToast(sideTaskErrorMessage(err), 'error');
    return false;
  }
}

export async function closeSideTaskTab(parentId: string, side: TaskItem): Promise<void> {
  const recoverable = useSettingsStore.getState().settings.experiments.recoverableSideTasks;
  const ok = await confirmDialog({
    title: i18n.t('s22a.sideTasks.closeTitle', { title: side.title }),
    body: i18n.t(recoverable ? 's22a.sideTasks.closeBodyRecoverable' : 's22a.sideTasks.closeBodyTemporary'),
    confirmLabel: i18n.t(recoverable ? 's22a.sideTasks.closeConfirmRecoverable' : 's22a.sideTasks.closeConfirmDelete'),
    danger: !recoverable,
    testId: 'side-task-close-dialog',
  });
  if (!ok) return;
  try {
    const res = await window.qoder.sideTasks.close(side.id);
    if (res.deleted) {
      useSessionStore.getState().removeTaskLocal(side.id);
      useAppStore.getState().pushToast(i18n.t('s22a.sideTasks.deletedToast'), 'success');
    } else {
      useSessionStore.getState().markSideTaskClosed(side.id, true);
      useAppStore.getState().pushToast(i18n.t('s22a.sideTasks.closedToast'), 'success');
    }
    useSideTasksStore.getState().closeSideTaskTab(parentId, side.id);
  } catch (err) {
    useAppStore.getState().pushToast(sideTaskErrorMessage(err), 'error');
  }
}

export async function closeAllSideTasks(parentId: string, sideTasks: TaskItem[]): Promise<void> {
  if (sideTasks.length === 0) return;
  const recoverable = useSettingsStore.getState().settings.experiments.recoverableSideTasks;
  const ok = await confirmDialog({
    title: i18n.t('s22a.sideTasks.closeAllTitle'),
    body: i18n.t(recoverable ? 's22a.sideTasks.closeAllBodyRecoverable' : 's22a.sideTasks.closeAllBodyTemporary', { count: sideTasks.length }),
    confirmLabel: i18n.t('s22a.sideTasks.closeAllConfirm'),
    danger: !recoverable,
    testId: 'side-task-close-all-dialog',
  });
  if (!ok) return;
  try {
    const res = await window.qoder.sideTasks.cleanup({ parentSessionId: parentId, scope: 'all' });
    const store = useSessionStore.getState();
    for (const id of res.deleted) store.removeTaskLocal(id);
    for (const id of res.closed) store.markSideTaskClosed(id, true);
    useSideTasksStore.getState().closeAllTabs(parentId, [...res.deleted, ...res.closed]);
    useAppStore.getState().pushToast(i18n.t('s22a.sideTasks.closeAllDone', { count: res.deleted.length + res.closed.length }), 'success');
  } catch (err) {
    useAppStore.getState().pushToast(sideTaskErrorMessage(err), 'error');
  }
}

export async function cleanupExpiredSideTasks(parentId: string, expired: TaskItem[]): Promise<void> {
  if (expired.length === 0) return;
  const ok = await confirmDialog({
    title: i18n.t('s22a.sideTasks.cleanupConfirmTitle'),
    body: i18n.t('s22a.sideTasks.cleanupConfirmBody', { count: expired.length }),
    confirmLabel: i18n.t('s22a.sideTasks.cleanupConfirm'),
    danger: true,
    testId: 'side-task-cleanup-dialog',
  });
  if (!ok) return;
  try {
    const res = await window.qoder.sideTasks.cleanup({ parentSessionId: parentId, scope: 'expired' });
    const store = useSessionStore.getState();
    for (const id of res.deleted) store.removeTaskLocal(id);
    useSideTasksStore.getState().closeAllTabs(parentId, res.deleted);
    useAppStore.getState().pushToast(i18n.t('s22a.sideTasks.cleanupDone', { count: res.deleted.length }), 'success');
  } catch (err) {
    useAppStore.getState().pushToast(sideTaskErrorMessage(err), 'error');
  }
}
