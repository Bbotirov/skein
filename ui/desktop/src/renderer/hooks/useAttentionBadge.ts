import { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '../store/appStore';
import { attentionCount, badgeLabel, shouldToastInApp } from '../../shared/attention';
import { setMainWindowFocused, useSessionStore } from '../store/sessionStore';
import { useSettingsStore } from '../store/settingsStore';

/** Badge text for the My Attention rail button, or null when hidden or empty. */
export function useAttentionBadge(): { count: number; label: string | null; askUserTaskId: string | null } {
  const tasks = useSessionStore((s) => s.tasks);
  const approvals = useSessionStore((s) => s.pendingApprovals);
  const askUser = useSessionStore((s) => s.pendingAskUser);
  const attention = useSettingsStore((s) => s.settings.myAttention);
  return useMemo(() => {
    const askUserTaskId = askUser?.sessionId ?? null;
    const count = attentionCount(
      tasks.map((t) => ({ id: t.id, unread: t.unread, archived: Boolean(t.archived), status: t.status })),
      Object.keys(approvals),
      askUserTaskId,
      attention.myTasks !== false,
    );
    return { count, label: badgeLabel(count, attention), askUserTaskId };
  }, [tasks, approvals, askUser, attention]);
}

/** Mirrors the badge into the tray tooltip and clears unread for the active task when the window regains focus. */
export function useAttentionSync(): void {
  const { label, count } = useAttentionBadge();
  const { t } = useTranslation();
  const tasks = useSessionStore((s) => s.tasks);
  const seenUnread = useRef<Set<string> | null>(null);
  // S25 J-P1: a background task that just became unread (its turn finished) shows an in-app toast.
  useEffect(() => {
    const unread = new Set(tasks.filter((x) => x.unread && !x.archived).map((x) => x.id));
    const before = seenUnread.current;
    seenUnread.current = unread;
    if (!before) return;
    const { settings } = useSettingsStore.getState();
    const activeId = useSessionStore.getState().activeTaskId;
    for (const id of unread) {
      if (before.has(id)) continue;
      if (!shouldToastInApp(settings.myAttention, id === activeId)) continue;
      const title = tasks.find((x) => x.id === id)?.title || t('s25.attention.untitled');
      useAppStore.getState().pushToast(t('s25.attention.taskFinished', { title }), 'info');
    }
  }, [tasks, t]);
  useEffect(() => {
    void window.qoder?.app?.setAttentionBadge?.(label ? count : 0);
  }, [label, count]);
  useEffect(() => {
    const unsub = window.qoder?.window?.onStateChanged?.((st) => {
      if (typeof st.isFocused !== 'boolean') return;
      setMainWindowFocused(st.isFocused);
      if (!st.isFocused) return;
      const store = useSessionStore.getState();
      const id = store.activeTaskId;
      if (id && store.tasks.find((t) => t.id === id)?.unread) store.toggleUnreadTask(id, false);
    });
    return () => unsub?.();
  }, []);
}
