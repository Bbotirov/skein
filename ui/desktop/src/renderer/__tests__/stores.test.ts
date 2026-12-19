import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '../store/appStore';
import { messagesAddedSince, useSessionStore } from '../store/sessionStore';
import { canAdoptFallbackModel } from '../store/modelSelection';
import { shouldFloatDockSurface } from '../components/RightDock';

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

  it('/clear opens a new session with the same workspace, model and effort and keeps the old one', async () => {
    const session = useSessionStore.getState();
    const original = await session.createTask('Keep me', { cwd: 'C:/work/demo', skipSend: true, effort: 'high' });
    useSessionStore.setState((s) => ({ tasks: s.tasks.map((t) => (t.id === original.id ? { ...t, status: 'running' } : t)) }));
    await expect(useSessionStore.getState().clearTask(original.id)).rejects.toThrow('Stop the current turn first');
    await expect(useSessionStore.getState().compactTask(original.id)).resolves.toBeUndefined();
    useSessionStore.setState((s) => ({ tasks: s.tasks.map((t) => (t.id === original.id ? { ...t, status: 'idle' } : t)) }));

    const cleared = await useSessionStore.getState().clearTask(original.id);
    expect(cleared.id).not.toBe(original.id);
    expect(cleared.cwd).toBe('C:/work/demo');
    expect(cleared.modelId).toBe(original.modelId);
    expect(cleared.effort).toBe('high');
    expect(cleared.title).toBe(original.title);
    expect(cleared.messages).toEqual([]);
    const ids = useSessionStore.getState().tasks.map((t) => t.id);
    expect(ids).toContain(original.id);
    expect(useSessionStore.getState().activeTaskId).toBe(cleared.id);
  });

  it('S29-K2: never persists the fallback model before settings and session hydration finish', () => {
    expect(canAdoptFallbackModel('model-b', false, true)).toBe(false);
    expect(canAdoptFallbackModel('model-b', true, false)).toBe(false);
    expect(canAdoptFallbackModel(null, true, true)).toBe(false);
    expect(canAdoptFallbackModel('model-b', true, true)).toBe(true);
  });

  it('S29-K3: non-chat dock stays inline at audit width instead of covering Home controls', () => {
    expect(shouldFloatDockSurface(true, 1228)).toBe(false);
    expect(shouldFloatDockSurface(true, 779)).toBe(true);
    expect(shouldFloatDockSurface(false, 1228)).toBe(true);
    expect(shouldFloatDockSurface(false, 1440)).toBe(false);
  });

  it('S29-K1: opening New Task drops the previous task effort list', () => {
    useSessionStore.setState({ activeTaskId: 'task-1', activeAvailableEfforts: ['off'] });
    useSessionStore.getState().setActiveTaskId(null);
    expect(useSessionStore.getState().activeTaskId).toBeNull();
    expect(useSessionStore.getState().activeAvailableEfforts).toBeUndefined();
  });
});

describe('messagesAddedSince (replay racing a new turn)', () => {
  const msg = (id: string) => ({ id, role: 'user' as const, timestamp: '', blocks: [] });
  it('returns messages appended after the snapshot', () => {
    const before = [msg('a'), msg('b')];
    expect(messagesAddedSince(before, [...before, msg('u1'), msg('r1')]).map((m) => m.id)).toEqual(['u1', 'r1']);
  });
  it('returns nothing when the list did not grow', () => {
    const before = [msg('a')];
    expect(messagesAddedSince(before, before)).toEqual([]);
    expect(messagesAddedSince(before, [msg('a')])).toEqual([]);
  });
  it('skips ids already in the snapshot', () => {
    expect(messagesAddedSince([msg('a')], [msg('x'), msg('a')]).map((m) => m.id)).toEqual([]);
  });
});
