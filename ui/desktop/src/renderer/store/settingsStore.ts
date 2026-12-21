import { create } from 'zustand';
import i18n from '../i18n';
import { DEFAULT_SETTINGS, deepMerge, mergeSettingsPatch, type AppSettings } from '../../shared/settings';

export type SettingsSaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

/** S25-J: edits are applied at once on screen and written to disk 300 ms after the last change. */
export const SETTINGS_SAVE_DEBOUNCE_MS = 300;

interface SettingsState {
  settings: AppSettings;
  loaded: boolean;
  saveStatus: SettingsSaveStatus;
  saveError: string | null;
  init: () => Promise<() => void>;
  update: (patch: Record<string, unknown>) => Promise<AppSettings>;
  /** Write any pending edit now (before leaving, restarting the engine…). */
  flush: () => Promise<void>;
  reset: () => Promise<AppSettings>;
}

let pendingPatch: Record<string, unknown> | null = null;
// Waiters always resolve (with what is on disk after a failure): the error shows as saveStatus, not a rejection.
let pendingWaiters: Array<(s: AppSettings) => void> = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let savedTimer: ReturnType<typeof setTimeout> | null = null;
let inflight: Promise<void> | null = null;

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
  try {
    localStorage.setItem('skein.ui.language', language);
    localStorage.setItem('skein.ui.theme', `${theme}-${themeMode}`);
  } catch {
    // Storage can be unavailable in restricted renderers; boot falls back to navigator.language.
  }
}

export const useSettingsStore = create<SettingsState>((set, get) => {
  const flush = async (): Promise<void> => {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (inflight) await inflight;
    if (!pendingPatch) return;
    const patch = pendingPatch;
    const waiters = pendingWaiters;
    pendingPatch = null;
    pendingWaiters = [];
    set({ saveStatus: 'saving', saveError: null });
    inflight = (async () => {
      try {
        const saved = await window.qoder.settings.update(patch);
        const shown = pendingPatch ? mergeSettingsPatch(saved, pendingPatch) : saved;
        applyAppearanceToDom(shown);
        set({ settings: shown, saveStatus: pendingPatch ? 'pending' : 'saved' });
        if (savedTimer) clearTimeout(savedTimer);
        savedTimer = setTimeout(() => {
          if (get().saveStatus === 'saved') set({ saveStatus: 'idle' });
        }, 1600);
        waiters.forEach((w) => w(saved));
      } catch (err) {
        const message = err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err);
        set({ saveStatus: 'error', saveError: message });
        const server = await window.qoder.settings.get().catch(() => null);
        if (server) {
          applyAppearanceToDom(server);
          set({ settings: server });
        }
        waiters.forEach((w) => w(get().settings));
      } finally {
        inflight = null;
      }
    })();
    await inflight;
    if (pendingPatch && !flushTimer) await flush();
  };

  return {
    settings: DEFAULT_SETTINGS,
    loaded: false,
    saveStatus: 'idle',
    saveError: null,

    init: async () => {
      const initial = await window.qoder.settings.get();
      applyAppearanceToDom(initial);
      set({ settings: initial, loaded: true });

      const unsub = window.qoder.settings.onChanged((next) => {
        // An edit still waiting to be written stays on screen over the saved copy.
        const shown = pendingPatch ? mergeSettingsPatch(next, pendingPatch) : next;
        applyAppearanceToDom(shown);
        set({ settings: shown, loaded: true });
      });
      const onUnload = () => void flush();
      window.addEventListener('beforeunload', onUnload);
      return () => {
        unsub();
        window.removeEventListener('beforeunload', onUnload);
      };
    },

    update: (patch) => {
      let optimistic: AppSettings;
      try {
        optimistic = mergeSettingsPatch(get().settings, patch);
      } catch (err) {
        set({ saveStatus: 'error', saveError: err instanceof Error ? err.message : String(err) });
        return Promise.resolve(get().settings);
      }
      applyAppearanceToDom(optimistic);
      pendingPatch = pendingPatch ? deepMerge(pendingPatch, patch) : { ...patch };
      set({ settings: optimistic, saveStatus: 'pending', saveError: null });
      if (flushTimer) clearTimeout(flushTimer);
      flushTimer = setTimeout(() => {
        flushTimer = null;
        void flush();
      }, SETTINGS_SAVE_DEBOUNCE_MS);
      return new Promise<AppSettings>((resolve) => pendingWaiters.push(resolve));
    },

    flush,

    reset: async () => {
      if (flushTimer) clearTimeout(flushTimer);
      flushTimer = null;
      pendingPatch = null;
      const waiters = pendingWaiters;
      pendingWaiters = [];
      const fresh = await window.qoder.settings.reset();
      waiters.forEach((w) => w(fresh));
      applyAppearanceToDom(fresh);
      set({ settings: fresh, saveStatus: 'saved' });
      return fresh;
    },
  };
});
