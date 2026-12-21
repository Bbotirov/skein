import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, restoreSettings } from '../settings';

describe('restoreSettings', () => {
  it('drops only the invalid field and keeps the rest of the profile', () => {
    const { settings, droppedPaths } = restoreSettings({
      appearance: { theme: 'theme-from-another-version', language: 'ru' },
    });
    expect(droppedPaths).toEqual(['appearance.theme']);
    expect(settings.appearance.theme).toBe(DEFAULT_SETTINGS.appearance.theme);
    expect(settings.appearance.language).toBe('ru');
  });

  it('resets a section that is not an object', () => {
    const { settings, droppedPaths } = restoreSettings({ general: 'broken', appearance: { language: 'ru' } });
    expect(droppedPaths).toEqual(['general']);
    expect(settings.general).toEqual(DEFAULT_SETTINGS.general);
    expect(settings.appearance.language).toBe('ru');
  });

  it('keeps the previous default look for profiles that never chose a theme', () => {
    expect(restoreSettings({ appearance: { language: 'ru' } }).settings.appearance.theme).toBe('bee');
    expect(DEFAULT_SETTINGS.appearance.theme).toBe('graphite');
  });

  it('rejects a file that is not a settings object', () => {
    expect(() => restoreSettings([])).toThrow();
  });
});
