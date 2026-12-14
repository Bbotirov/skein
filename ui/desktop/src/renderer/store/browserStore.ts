import { create } from 'zustand';
import type { BrowserAgentAction, BrowserStateSnapshot, BrowserTabDto } from '../../shared/inAppBrowser';
import { useAppStore } from './appStore';

interface BrowserState extends BrowserStateSnapshot {
  initialized: boolean;
  floatingOpen: boolean;
  returnTo: HTMLElement | null;
  lastScreenshot: { path: string; name: string; url: string } | null;
  init: () => Promise<void>;
  applySnapshot: (snap: BrowserStateSnapshot) => void;
  openPanel: (url?: string) => Promise<{ ok: boolean; error?: string }>;
  closePanel: () => Promise<void>;
  togglePanel: () => Promise<void>;
  navigate: (url: string, tabId?: string) => Promise<{ ok: boolean; error?: string }>;
  back: (tabId?: string) => Promise<void>;
  forward: (tabId?: string) => Promise<void>;
  reload: (tabId?: string) => Promise<void>;
  newTab: (url?: string) => Promise<{ ok: boolean; error?: string }>;
  switchTab: (tabId: string) => Promise<void>;
  closeTab: (tabId: string) => Promise<void>;
  closeOtherTabs: (tabId: string) => Promise<void>;
  clearData: () => Promise<void>;
  setFloatingOpen: (open: boolean) => void;
  setLastScreenshot: (shot: { path: string; name: string; url: string } | null) => void;
}

const INITIAL_SNAPSHOT: BrowserStateSnapshot = {
  open: false,
  tabs: [],
  activeTabId: null,
  agentBusy: false,
  lastAction: null,
  takeoverActive: false,
  allowAgent: true,
  useForLinks: true,
  allowDownloads: false,
};

function rememberFocus(currentOpen: boolean, currentReturnTo: HTMLElement | null): HTMLElement | null {
  if (currentOpen) return currentReturnTo;
  return typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
}

export const useBrowserStore = create<BrowserState>((set, get) => ({
  ...INITIAL_SNAPSHOT,
  initialized: false,
  floatingOpen: false,
  returnTo: null,
  lastScreenshot: null,

  init: async () => {
    if (!window.qoder?.browser) return;
    try {
      const snap = await window.qoder.browser.getState();
      get().applySnapshot(snap);
      set({ initialized: true });
    } catch {
      set({ initialized: true });
    }
  },

  applySnapshot: (snap) => {
    const prevOpen = get().open;
    const prevActionAt = get().lastAction?.at ?? 0;
    const nextActionAt = snap.lastAction?.at ?? 0;
    const returnTo = snap.open ? rememberFocus(prevOpen, get().returnTo) : null;
    set({
      open: snap.open,
      tabs: snap.tabs,
      activeTabId: snap.activeTabId,
      agentBusy: snap.agentBusy,
      lastAction: snap.lastAction,
      takeoverActive: snap.takeoverActive,
      allowAgent: snap.allowAgent,
      useForLinks: snap.useForLinks,
      allowDownloads: snap.allowDownloads,
      floatingOpen: snap.open ? (prevOpen ? get().floatingOpen : true) : false,
      returnTo,
    });
    if (snap.open && (!prevOpen || snap.agentBusy || nextActionAt > prevActionAt)) {
      const app = useAppStore.getState();
      app.setActiveDockSurface('browser');
      app.setRightDockOpen(true);
    }
  },

  openPanel: async (url) => {
    if (!window.qoder?.browser) return { ok: false, error: 'Browser unavailable' };
    const returnTo = rememberFocus(get().open, get().returnTo);
    useAppStore.getState().setActiveDockSurface('browser');
    useAppStore.getState().setRightDockOpen(true);
    set({ returnTo, floatingOpen: true });
    const res = await window.qoder.browser.open(url);
    get().applySnapshot(res.snapshot);
    return { ok: res.ok, ...(res.error ? { error: res.error } : {}) };
  },

  closePanel: async () => {
    const returnTo = get().returnTo;
    if (window.qoder?.browser) {
      const snap = await window.qoder.browser.close();
      get().applySnapshot(snap);
    } else {
      set({ open: false, floatingOpen: false, returnTo: null });
    }
    if (returnTo && typeof document !== 'undefined' && document.contains(returnTo)) {
      returnTo.focus({ preventScroll: true });
      returnTo.scrollIntoView({ block: 'nearest' });
    }
  },

  togglePanel: async () => {
    const state = get();
    const app = useAppStore.getState();
    if (state.open && app.activeDockSurface === 'browser') {
      await state.closePanel();
    } else {
      await state.openPanel();
    }
  },

  navigate: async (url, tabId) => {
    if (!window.qoder?.browser) return { ok: false, error: 'Browser unavailable' };
    useAppStore.getState().setActiveDockSurface('browser');
    useAppStore.getState().setRightDockOpen(true);
    const res = await window.qoder.browser.navigate(url, tabId);
    get().applySnapshot(res.snapshot);
    return { ok: res.ok, ...(res.error ? { error: res.error } : {}) };
  },

  back: async (tabId) => {
    if (!window.qoder?.browser) return;
    get().applySnapshot(await window.qoder.browser.back(tabId));
  },

  forward: async (tabId) => {
    if (!window.qoder?.browser) return;
    get().applySnapshot(await window.qoder.browser.forward(tabId));
  },

  reload: async (tabId) => {
    if (!window.qoder?.browser) return;
    get().applySnapshot(await window.qoder.browser.reload(tabId));
  },

  newTab: async (url) => {
    if (!window.qoder?.browser) return { ok: false, error: 'Browser unavailable' };
    useAppStore.getState().setActiveDockSurface('browser');
    useAppStore.getState().setRightDockOpen(true);
    const res = await window.qoder.browser.newTab(url);
    get().applySnapshot(res.snapshot);
    return { ok: res.ok, ...(res.error ? { error: res.error } : {}) };
  },

  switchTab: async (tabId) => {
    if (!window.qoder?.browser) return;
    useAppStore.getState().setActiveDockSurface('browser');
    get().applySnapshot(await window.qoder.browser.switchTab(tabId));
  },

  closeTab: async (tabId) => {
    if (!window.qoder?.browser) return;
    const returnTo = get().returnTo;
    const snap = await window.qoder.browser.closeTab(tabId);
    get().applySnapshot(snap);
    if (!snap.open && returnTo && typeof document !== 'undefined' && document.contains(returnTo)) {
      returnTo.focus({ preventScroll: true });
    }
  },

  closeOtherTabs: async (tabId) => {
    if (!window.qoder?.browser) return;
    get().applySnapshot(await window.qoder.browser.closeOtherTabs(tabId));
  },

  clearData: async () => {
    if (!window.qoder?.browser) return;
    get().applySnapshot(await window.qoder.browser.clearData());
  },

  setFloatingOpen: (open) => {
    set({ floatingOpen: open });
    if (open) useAppStore.getState().setActiveDockSurface('browser');
  },

  setLastScreenshot: (shot) => set({ lastScreenshot: shot }),
}));

export function activeBrowserTab(state: { tabs: BrowserTabDto[]; activeTabId: string | null }): BrowserTabDto | null {
  if (state.tabs.length === 0) return null;
  return state.tabs.find((t) => t.id === state.activeTabId) ?? state.tabs[state.tabs.length - 1];
}

export type { BrowserAgentAction, BrowserTabDto };
