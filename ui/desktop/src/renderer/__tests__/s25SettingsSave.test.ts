import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, mergeSettingsPatch, type AppSettings } from '../../shared/settings';

let disk: AppSettings;
const update = vi.fn(async (patch: Record<string, unknown>) => {
  disk = mergeSettingsPatch(disk, patch);
  return disk;
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  disk = DEFAULT_SETTINGS;
  update.mockClear();
  (window as unknown as { qoder: unknown }).qoder = {
    settings: { get: async () => disk, update, reset: async () => DEFAULT_SETTINGS, onChanged: () => () => undefined },
  };
});
afterEach(() => vi.useRealTimers());

describe('S25 settings save debounce', () => {
  it('shows edits at once and writes one merged patch 300 ms after the last edit', async () => {
    const { useSettingsStore, SETTINGS_SAVE_DEBOUNCE_MS } = await import('../store/settingsStore');
    const st = useSettingsStore.getState();
    void st.update({ git: { branchPrefix: 'a/' } });
    void st.update({ git: { branchPrefix: 'ab/' } });
    const last = st.update({ appearance: { terminalTheme: 'light' } });
    expect(useSettingsStore.getState().settings.git.branchPrefix).toBe('ab/');
    expect(useSettingsStore.getState().saveStatus).toBe('pending');
    await vi.advanceTimersByTimeAsync(SETTINGS_SAVE_DEBOUNCE_MS - 50);
    expect(update).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60);
    const saved = await last;
    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0][0]).toEqual({ git: { branchPrefix: 'ab/' }, appearance: { terminalTheme: 'light' } });
    expect(saved.appearance.terminalTheme).toBe('light');
    expect(useSettingsStore.getState().saveStatus).toBe('saved');
  });

  it('an invalid value never leaves the window and shows an error; flush writes at once', async () => {
    const { useSettingsStore } = await import('../store/settingsStore');
    const st = useSettingsStore.getState();
    await st.update({ taskRuntime: { taskMonitor: { mode: 'docked' } } });
    expect(useSettingsStore.getState().saveStatus).toBe('error');
    expect(update).not.toHaveBeenCalled();
    void st.update({ git: { branchPrefix: 'now/' } });
    await st.flush();
    expect(update).toHaveBeenCalledTimes(1);
    expect(disk.git.branchPrefix).toBe('now/');
  });

  it('a failed write shows the error and goes back to what is on disk', async () => {
    const { useSettingsStore } = await import('../store/settingsStore');
    update.mockImplementationOnce(async () => {
      throw new Error("Error invoking remote method 'settings:update': Error: disk full");
    });
    const st = useSettingsStore.getState();
    const p = st.update({ git: { branchPrefix: 'lost/' } });
    await vi.advanceTimersByTimeAsync(400);
    await p;
    const after = useSettingsStore.getState();
    expect(after.saveStatus).toBe('error');
    expect(after.saveError).toBe('disk full');
    expect(after.settings.git.branchPrefix).toBe(DEFAULT_SETTINGS.git.branchPrefix);
  });
});
