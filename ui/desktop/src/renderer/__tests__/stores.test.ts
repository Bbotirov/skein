import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';

describe('appStore & sessionStore', () => {
  beforeEach(() => {
    useAppStore.setState({
      activeView: 'new-task',
      settingsTab: 'general',
      history: [{ view: 'new-task', taskId: null }],
      historyIndex: 0,
      leftSidebarCollapsed: false,
      rightDockOpen: true,
      openModal: 'none',
    });
  });

  it('tracks navigation history for Back and Forward', () => {
    const store = useAppStore.getState();
    store.navigate('automations');
    store.navigate('settings', { settingsTab: 'appearance' });

    expect(useAppStore.getState().activeView).toBe('settings');
    expect(useAppStore.getState().settingsTab).toBe('appearance');

    store.goBack();
    expect(useAppStore.getState().activeView).toBe('automations');

    store.goForward();
    expect(useAppStore.getState().activeView).toBe('settings');
  });

  it('creates, pins, renames, archives, and unarchives tasks', async () => {
    const session = useSessionStore.getState();
    const created = await session.createTask('Inspect layout grid');
    expect(created.title).toContain('Inspect layout grid');

    session.renameTask(created.id, 'Renamed Task');
    session.togglePinTask(created.id);
    let updated = useSessionStore.getState().tasks.find((x) => x.id === created.id);
    expect(updated?.title).toBe('Renamed Task');
    expect(updated?.pinned).toBe(true);

    session.archiveTask(created.id);
    updated = useSessionStore.getState().tasks.find((x) => x.id === created.id);
    expect(updated?.archived).toBe(true);

    session.unarchiveTask(created.id);
    updated = useSessionStore.getState().tasks.find((x) => x.id === created.id);
    expect(updated?.archived).toBe(false);
  });
});
