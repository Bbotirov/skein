import { useEffect, useMemo } from 'react';
import { attentionCount, badgeLabel } from '../../shared/attention';
import { setMainWindowFocused, useSessionStore } from '../store/sessionStore';
import { useSettingsStore } from '../store/settingsStore';

/** Badge text for the My Attention rail button, or null when hidden or empty. */
export function useAttentionBadge(): { count: number; label: string | null } {
  const tasks = useSessionStore((s) => s.tasks);
  const approvals = useSessionStore((s) => s.pendingApprovals);
  const askUser = useSessionStore((s) => s.pendingAskUser);
  const attention = useSettingsStore((s) => s.settings.myAttention);
  return useMemo(() => {
    const count = attentionCount(
      tasks.map((t) => ({ id: t.id, unread: t.unread, archived: Boolean(t.archived), status: t.status })),
      Object.keys(approvals),
      askUser?.sessionId ?? null,
    );
    return { count, label: badgeLabel(count, attention) };
  }, [tasks, approvals, askUser, attention]);
}

/** Mirrors the badge into the tray tooltip and clears unread for the active task when the window regains focus. */
export function useAttentionSync(): void {
  const { label, count } = useAttentionBadge();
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
