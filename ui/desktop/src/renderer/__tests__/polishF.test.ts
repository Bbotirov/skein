import { describe, it, expect, beforeEach } from 'vitest';
import { useAppStore } from '../store/appStore';

describe('appStore Polish F (NotificationCenter + persistent RightDock width)', () => {
  beforeEach(() => {
    localStorage.clear();
    useAppStore.getState().clearNotifications();
    useAppStore.getState().setRightDockWidth(320);
  });

  it('tracks toastHistory and unreadNotifications lifecycle', () => {
    const store = useAppStore.getState();
    store.pushToast('Hello S26', 'info');
    store.pushToast('Done S26', 'success');

    const afterPush = useAppStore.getState();
    expect(afterPush.toastHistory.length).toBeGreaterThanOrEqual(2);
    expect(afterPush.unreadNotifications).toBe(2);

    afterPush.markNotificationsRead();
    expect(useAppStore.getState().unreadNotifications).toBe(0);

    useAppStore.getState().clearNotifications();
    expect(useAppStore.getState().toastHistory).toEqual([]);
  });

  it('clamps and persists rightDockWidth in localStorage', () => {
    useAppStore.getState().setRightDockWidth(900);
    expect(useAppStore.getState().rightDockWidth).toBe(560);
    expect(localStorage.getItem('skein.rightDockWidth')).toBe('560');

    useAppStore.getState().setRightDockWidth(120);
    expect(useAppStore.getState().rightDockWidth).toBe(260);
    expect(localStorage.getItem('skein.rightDockWidth')).toBe('260');

    useAppStore.getState().setRightDockWidth(380);
    expect(useAppStore.getState().rightDockWidth).toBe(380);
  });
});
