import { create } from 'zustand';
import i18n from '../i18n';
import { DEFAULT_SETTINGS, type AppSettings } from '../../shared/settings';

interface SettingsState {
  settings: AppSettings;
  loaded: boolean;
  init: () => Promise<() => void>;
  update: (patch: Record<string, unknown>) => Promise<AppSettings>;
  reset: () => Promise<AppSettings>;
}

function applyAppearanceToDom(settings: AppSettings): void {
  const { theme, themeMode, fontStyle, textSize, contentWidth, language } = settings.appearance;
  document.documentElement.setAttribute('data-theme', `${theme}-${themeMode}`);
  document.documentElement.setAttribute('data-font', fontStyle);
  document.documentElement.setAttribute('data-text-size', textSize);
  document.documentElement.setAttribute('data-content-width', contentWidth);
  if (i18n.language !== language) {
    void i18n.changeLanguage(language);
  }
  // S24-J: screen readers and spellcheck follow the UI language.
  document.documentElement.lang = language;
}

export const useSettingsStore = create<SettingsState>((set) => ({
  settings: DEFAULT_SETTINGS,
  loaded: false,

  init: async () => {
    const initial = await window.qoder.settings.get();
    applyAppearanceToDom(initial);
    set({ settings: initial, loaded: true });

    const unsub = window.qoder.settings.onChanged((next) => {
      applyAppearanceToDom(next);
      set({ settings: next, loaded: true });
    });
    return unsub;
  },

  update: async (patch) => {
    const next = await window.qoder.settings.update(patch);
    applyAppearanceToDom(next);
    set({ settings: next });
    return next;
  },

  reset: async () => {
    const fresh = await window.qoder.settings.reset();
    applyAppearanceToDom(fresh);
    set({ settings: fresh });
    return fresh;
  },
}));
