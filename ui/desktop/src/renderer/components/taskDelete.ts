import i18n from '../i18n';
import { useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';
import { confirmDialog } from './ui/ConfirmDialog';

const UNDO_MS = 5000;

/** S24-J: delete with a danger confirmation and a 5 s Undo toast; the task is removed for real after the window. */
export async function confirmAndDeleteTask(taskId: string): Promise<boolean> {
  const task = useSessionStore.getState().tasks.find((t) => t.id === taskId);
  if (!task) return false;
  const ok = await confirmDialog({
    title: i18n.t('s24.confirm.deleteTaskTitle'),
    body: i18n.t('s24.confirm.deleteTaskBody', { title: task.title || taskId }),
    confirmLabel: i18n.t('s24.confirm.deleteTaskAction'),
    danger: true,
    testId: 'confirm-delete-task',
  });
  if (!ok) return false;
  const hidden = useSessionStore.getState().hideTask(taskId);
  if (!hidden) return false;
  let undone = false;
  const timer = window.setTimeout(() => {
    if (!undone) void window.qoder?.sessions?.delete(taskId);
  }, UNDO_MS);
  useAppStore.getState().pushToast(i18n.t('s24.confirm.deletedToast'), 'success', {
    durationMs: UNDO_MS,
    action: {
      label: i18n.t('s24.confirm.undo'),
      run: () => {
        undone = true;
        window.clearTimeout(timer);
        useSessionStore.getState().restoreTask(hidden.task, hidden.index);
      },
    },
  });
  return true;
}
