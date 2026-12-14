import { create } from 'zustand';
import { BROWSER_BLANK_URL, type BrowserAgentAction, type BrowserStateSnapshot, type BrowserTabDto } from '../../shared/inAppBrowser';
import { useAppStore } from './appStore';

export interface BrowserHistoryEntry {
  url: string;
  title: string;
  visitedAt: number;
}

export interface BrowserDownloadEntry {
  id: string;
  filename: string;
  url: string;
  path?: string;
  status: 'blocked' | 'saved';
  at: number;
}

const HISTORY_STORAGE_KEY = 'skein.browserHistory';
const MAX_HISTORY_ENTRIES = 100;
const MAX_DOWNLOAD_ENTRIES = 30;

function loadHistory(): BrowserHistoryEntry[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is BrowserHistoryEntry =>
          Boolean(x) &&
          typeof x === 'object' &&
          typeof (x as BrowserHistoryEntry).url === 'string' &&
          /^https?:\/\//i.test((x as BrowserHistoryEntry).url),
      )
      .slice(0, MAX_HISTORY_ENTRIES);
  } catch {
    return [];
  }
}

function saveHistory(items: BrowserHistoryEntry[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(items.slice(0, MAX_HISTORY_ENTRIES)));
    }
  } catch {
    // ignore storage errors
  }
}

function recordHistoryItems(existing: BrowserHistoryEntry[], tabs: BrowserTabDto[]): BrowserHistoryEntry[] {
  let next = existing;
  let changed = false;
  const now = Date.now();
  for (const tab of tabs) {
    if (!tab.url || tab.url === BROWSER_BLANK_URL || !/^https?:\/\//i.test(tab.url) || tab.error) continue;
    const title = (tab.title || tab.url).trim();
    const prevIdx = next.findIndex((h) => h.url === tab.url);
    if (prevIdx === 0 && next[0].title === title) continue;
    if (!changed) {
      next = [...next];
      changed = true;
    }
    if (prevIdx >= 0) next.splice(prevIdx, 1);
    next.unshift({ url: tab.url, title, visitedAt: now });
  }
  if (!changed) return existing;
  const trimmed = next.slice(0, MAX_HISTORY_ENTRIES);
  saveHistory(trimmed);
  return trimmed;
}

interface BrowserState extends BrowserStateSnapshot {
  initialized: boolean;
  floatingOpen: boolean;
  expanded: boolean;
  returnTo: HTMLElement | null;
  lastScreenshot: { path: string; name: string; url: string } | null;
  history: BrowserHistoryEntry[];
  downloads: BrowserDownloadEntry[];
  init: () => Promise<void>;
  applySnapshot: (snap: BrowserStateSnapshot) => void;
  openPanel: (url?: string) => Promise<{ ok: boolean; error?: string }>;
  closePanel: () => Promise<void>;
  togglePanel: () => Promise<void>;
  toggleExpanded: () => void;
  navigate: (url: string, tabId?: string) => Promise<{ ok: boolean; error?: string }>;
  back: (tabId?: string) => Promise<void>;
  forward: (tabId?: string) => Promise<void>;
  reload: (tabId?: string) => Promise<void>;
  newTab: (url?: string) => Promise<{ ok: boolean; error?: string }>;
  switchTab: (tabId: string) => Promise<void>;
  closeTab: (tabId: string) => Promise<void>;
  closeOtherTabs: (tabId: string) => Promise<void>;
  clearData: () => Promise<void>;
  recordDownload: (entry: Omit<BrowserDownloadEntry, 'id' | 'at'>) => void;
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
  expanded: false,
  returnTo: null,
  lastScreenshot: null,
  history: loadHistory(),
  downloads: [],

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
    const nextHistory = recordHistoryItems(get().history, snap.tabs);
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
      history: nextHistory,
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

  toggleExpanded: () => set((s) => ({ expanded: !s.expanded })),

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
    saveHistory([]);
    set({ history: [], downloads: [] });
    if (!window.qoder?.browser) return;
    get().applySnapshot(await window.qoder.browser.clearData());
  },

  recordDownload: (entry) =>
    set((s) => ({
      downloads: [
        { ...entry, id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, at: Date.now() },
        ...s.downloads,
      ].slice(0, MAX_DOWNLOAD_ENTRIES),
    })),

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
