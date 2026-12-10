import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '../store/appStore';
import { isTaskBusy, useSessionStore } from '../store/sessionStore';

export interface TaskContextActions {
  /** A turn is running: both actions are disabled with the "stop first" hint. */
  busy: boolean;
  compact: () => Promise<boolean>;
  clear: () => Promise<boolean>;
}

/** Manual `/compact` and `/clear` for one task, shared by the task menu, composer and context popover. */
export function useTaskContextActions(taskId: string | null | undefined): TaskContextActions {
  const { t } = useTranslation();
  const task = useSessionStore((s) => s.tasks.find((x) => x.id === taskId) ?? null);
  const compactTask = useSessionStore((s) => s.compactTask);
  const clearTask = useSessionStore((s) => s.clearTask);
  const pushToast = useAppStore((s) => s.pushToast);
  const navigate = useAppStore((s) => s.navigate);
  const busy = task ? isTaskBusy(task) : true;

  const fail = useCallback(
    (err: unknown) => {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
      return false;
    },
    [pushToast],
  );

  const compact = useCallback(async () => {
    if (!task) return false;
    if (isTaskBusy(task)) return fail(new Error(t('taskActions.stopFirst')));
    pushToast(t('taskActions.compacting'));
    try {
      await compactTask(task.id);
      return true;
    } catch (err) {
      return fail(err);
    }
  }, [task, compactTask, pushToast, fail, t]);

  const clear = useCallback(async () => {
    if (!task) return false;
    if (isTaskBusy(task)) return fail(new Error(t('taskActions.stopFirst')));
    try {
      const created = await clearTask(task.id);
      navigate('chat', { taskId: created.id });
      pushToast(t('taskActions.cleared'), 'success');
      return true;
    } catch (err) {
      return fail(err);
    }
  }, [task, clearTask, navigate, pushToast, fail, t]);

  return { busy, compact, clear };
}
