import { create } from 'zustand';
import type { HomeSelection } from '../../shared/agents';

/** Below this window width the right dock collapses to icons and opens as a drawer. */
export const RIGHT_DOCK_MIN_WIDTH = 1400;
/** Below this the shell uses its narrowest layout (`data-viewport="snap"`). */
export const SNAP_WIDTH = 780;

export type MainView =
  | 'new-task'
  | 'chat'
  | 'automations'
  | 'my-attention'
  | 'extensions'
  | 'repo-wiki'
  | 'settings';

export type SettingsPageId =
  | 'profile'
  | 'general'
  | 'myAttention'
  | 'keyboardShortcuts'
  | 'appearance'
  | 'desktopPet'
  | 'taskRuntime'
  | 'models'
  | 'memory'
  | 'computerUse'
  | 'builtInBrowser'
  | 'permissions'
  | 'network'
  | 'usage'
  | 'extensionManagement'
  | 'agent'
  | 'hooks'
  | 'git'
  | 'worktrees'
  | 'workspaceIndex'
  | 'codeSecurity'
  | 'archived';

export type ModalId =
  | 'none'
  | 'globalSearch'
  | 'commandPalette'
  | 'shortcutsHelp'
  | 'newWorkspace'
  | 'createAutomation'
  | 'manageModels'
  | 'addModel'
  | 'quickNotes'
  | 'sites'
  | 'about';

export type ExtensionsTab = 'skills' | 'connectors' | 'hooks' | 'plugins' | 'agents';

const FILES_PANEL_KEY = 'skein.filesPanelByTask';
/** Key for the files panel state when no task is open (new-task screen). */
export const FILES_PANEL_NO_TASK = '__no-task__';

function loadFilesPanelState(): Record<string, boolean> {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(FILES_PANEL_KEY) : null;
    const parsed = raw ? (JSON.parse(raw) as unknown) : {};
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function saveFilesPanelState(state: Record<string, boolean>): void {
  try {
    localStorage.setItem(FILES_PANEL_KEY, JSON.stringify(state));
  } catch {
    // storage unavailable (tests); state stays in memory
  }
}

export interface HistoryEntry {
  view: MainView;
  settingsTab?: SettingsPageId;
  taskId?: string | null;
}

export interface ToastItem {
  id: string;
  message: string;
  tone?: 'info' | 'success' | 'error';
  /** S24-F: one action button (Undo, Retry, Open…). */
  action?: { label: string; run: () => void };
  /** Error details, shown on demand. */
  detail?: string;
  durationMs?: number;
  createdAt?: string;
}

export interface ToastOptions {
  action?: ToastItem['action'];
  detail?: string;
  durationMs?: number;
}

interface AppState {
  activeView: MainView;
  settingsTab: SettingsPageId;
  extensionsTab: ExtensionsTab;
  history: HistoryEntry[];
  historyIndex: number;
  leftSidebarCollapsed: boolean;
  leftSidebarWidth: number;
  narrowSidebarDrawerOpen: boolean;
  setNarrowSidebarDrawerOpen: (open: boolean) => void;
  rightDockOpen: boolean;
  rightDockExpandedProcessId: string | null;
  activeDockSurface: 'preview' | 'browser';
  setActiveDockSurface: (surface: 'preview' | 'browser') => void;
  /** Under RIGHT_DOCK_MIN_WIDTH the dock opens as a drawer over the chat. */
  rightDockDrawerOpen: boolean;
  setRightDockDrawerOpen: (open: boolean) => void;
  layoutWideSplit: boolean;
  openModal: ModalId;
  /** Saved model the Add model dialog edits; null adds a new one. */
  editingModelProviderId: string | null;
  /** S25: automation the Create automation dialog edits; null creates a new one. */
  editingAutomationId: string | null;
  checkpointsTaskId: string | null;
  windowWidth: number;
  toasts: ToastItem[];
  /** Workspace files panel open state, per task id. */
  filesPanelByTask: Record<string, boolean>;
  terminalPanel: 'closed' | 'open' | 'minimized';
  terminalHeight: number;
  /** S18-I: agent or team picked in the New Task home selector; null = plain Skein. */
  homeSelection: HomeSelection | null;
  setHomeSelection: (sel: HomeSelection | null) => void;
  /** S28 R-06: last screen/task shown before Settings (Back to app returns there, fallback new-task). */
  lastActiveView: Exclude<MainView, 'settings'>;
  lastActiveTaskId: string | null;

  navigate: (
    view: MainView,
    opts?: {
      settingsTab?: SettingsPageId;
      taskId?: string | null;
      extensionsTab?: ExtensionsTab;
    },
  ) => void;
  setSettingsTab: (tab: SettingsPageId) => void;
  setExtensionsTab: (tab: ExtensionsTab) => void;
  isFilesPanelOpen: (taskKey: string) => boolean;
  setFilesPanelOpen: (taskKey: string, open: boolean) => void;
  toggleFilesPanel: (taskKey: string) => void;
  setTerminalPanel: (state: 'closed' | 'open' | 'minimized') => void;
  toggleTerminalPanel: () => void;
  setTerminalHeight: (height: number) => void;
  goBack: () => HistoryEntry | null;
  goForward: () => HistoryEntry | null;
  toggleLeftSidebar: () => void;
  setLeftSidebarWidth: (width: number) => void;
  rightDockWidth: number;
  setRightDockWidth: (width: number) => void;
  /** Browser and file preview, when docked. */
  sidePanelWidth: number;
  setSidePanelWidth: (width: number) => void;
  toggleRightDock: () => void;
  setRightDockOpen: (open: boolean) => void;
  setRightDockExpandedProcessId: (id: string | null) => void;
  toggleLayoutWideSplit: () => void;
  setOpenModal: (modal: ModalId) => void;
  openModelEditor: (providerId: string | null) => void;
  openAutomationEditor: (automationId: string | null) => void;
  setCheckpointsTaskId: (taskId: string | null) => void;
  setWindowWidth: (width: number) => void;
  pushToast: (message: string, tone?: ToastItem['tone'], opts?: ToastOptions) => string;
  /** S24-F: notification center (last 50 toasts, this run only). */
  toastHistory: ToastItem[];
  unreadNotifications: number;
  markNotificationsRead: () => void;
  clearNotifications: () => void;
  clearToastHistory: () => void;
  dismissToast: (id: string) => void;
  bootSlow: boolean;
  setBootSlow: (slow: boolean) => void;
}

const DOCK_WIDTH_KEY = 'skein.rightDockWidth';
const clampTo = (min: number, max: number) => (w: number): number => Math.max(min, Math.min(max, Math.round(w)));
const clampDockWidth = clampTo(260, 560);
const SIDEBAR_WIDTH_KEY = 'skein.leftSidebarWidth';
const clampSidebarWidth = clampTo(190, 360);
const SIDE_PANEL_WIDTH_KEY = 'skein.sidePanelWidth';
export const SIDE_PANEL_WIDTH = { min: 360, max: 900 } as const;
const clampSidePanelWidth = clampTo(SIDE_PANEL_WIDTH.min, SIDE_PANEL_WIDTH.max);
const TERMINAL_HEIGHT_KEY = 'skein.terminalHeight';
const clampTerminalHeight = clampTo(120, 720);

function loadSize(key: string, clamp: (n: number) => number, fallback: number): number {
  try {
    const raw = Number(localStorage.getItem(key));
    if (Number.isFinite(raw) && raw > 0) return clamp(raw);
  } catch {
    // storage unavailable
  }
  return fallback;
}

function saveSize(key: string, value: number): number {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // storage unavailable
  }
  return value;
}

export const useAppStore = create<AppState>((set, get) => ({
  activeView: 'new-task',
  settingsTab: 'general',
  extensionsTab: 'connectors',
  history: [{ view: 'new-task', taskId: null }],
  historyIndex: 0,
  leftSidebarCollapsed: false,
  leftSidebarWidth: loadSize(SIDEBAR_WIDTH_KEY, clampSidebarWidth, 224),
  narrowSidebarDrawerOpen: false,
  setNarrowSidebarDrawerOpen: (open) => set({ narrowSidebarDrawerOpen: open }),
  rightDockWidth: loadSize(DOCK_WIDTH_KEY, clampDockWidth, 320),
  sidePanelWidth: loadSize(SIDE_PANEL_WIDTH_KEY, clampSidePanelWidth, 460),
  rightDockOpen: true,
  rightDockExpandedProcessId: null,
  activeDockSurface: 'preview',
  setActiveDockSurface: (surface) => set({ activeDockSurface: surface }),
  rightDockDrawerOpen: false,
  layoutWideSplit: false,
  openModal: 'none',
  editingModelProviderId: null,
  editingAutomationId: null,
  checkpointsTaskId: null,
  windowWidth: typeof window !== 'undefined' ? window.innerWidth : 1445,
  toasts: [],
  filesPanelByTask: loadFilesPanelState(),
  terminalPanel: 'closed',
  terminalHeight: loadSize(TERMINAL_HEIGHT_KEY, clampTerminalHeight, 260),
  homeSelection: null,
  setHomeSelection: (sel) => set({ homeSelection: sel }),
  lastActiveView: 'new-task',
  lastActiveTaskId: null,

  isFilesPanelOpen: (taskKey) => Boolean(get().filesPanelByTask[taskKey]),
  setFilesPanelOpen: (taskKey, open) => {
    const next = { ...get().filesPanelByTask };
    if (open) next[taskKey] = true;
    else delete next[taskKey];
    saveFilesPanelState(next);
    set({ filesPanelByTask: next });
  },
  toggleFilesPanel: (taskKey) => get().setFilesPanelOpen(taskKey, !get().filesPanelByTask[taskKey]),
  setTerminalPanel: (state) => set({ terminalPanel: state }),
  toggleTerminalPanel: () => set((s) => ({ terminalPanel: s.terminalPanel === 'open' ? 'minimized' : 'open' })),
  setTerminalHeight: (height) => set({ terminalHeight: saveSize(TERMINAL_HEIGHT_KEY, clampTerminalHeight(height)) }),

  navigate: (view, opts) => {
    const state = get();
    const nextSettingsTab = opts?.settingsTab ?? state.settingsTab;
    const nextExtensionsTab = opts?.extensionsTab ?? state.extensionsTab;
    const entry: HistoryEntry = {
      view,
      settingsTab: nextSettingsTab,
      taskId: opts?.taskId ?? null,
    };
    const sliced = state.history.slice(0, state.historyIndex + 1);
    const prev = sliced[sliced.length - 1];
    const isSame =
      prev &&
      prev.view === entry.view &&
      prev.settingsTab === entry.settingsTab &&
      prev.taskId === entry.taskId;
    const nextHistory = isSame ? sliced : [...sliced, entry].slice(-40);
    const lastActive =
      view === 'settings'
        ? {}
        : { lastActiveView: view, lastActiveTaskId: view === 'chat' ? opts?.taskId ?? state.lastActiveTaskId : null };
    set({
      activeView: view,
      settingsTab: nextSettingsTab,
      extensionsTab: nextExtensionsTab,
      history: nextHistory,
      historyIndex: nextHistory.length - 1,
      ...lastActive,
    });
  },

  setSettingsTab: (tab) => {
    get().navigate('settings', { settingsTab: tab });
  },

  setExtensionsTab: (tab) => {
    set({ extensionsTab: tab });
  },

  goBack: () => {
    const { history, historyIndex } = get();
    if (historyIndex <= 0) return null;
    const nextIdx = historyIndex - 1;
    const target = history[nextIdx];
    set({
      activeView: target.view,
      settingsTab: target.settingsTab ?? get().settingsTab,
      historyIndex: nextIdx,
    });
    return target;
  },

  goForward: () => {
    const { history, historyIndex } = get();
    if (historyIndex >= history.length - 1) return null;
    const nextIdx = historyIndex + 1;
    const target = history[nextIdx];
    set({
      activeView: target.view,
      settingsTab: target.settingsTab ?? get().settingsTab,
      historyIndex: nextIdx,
    });
    return target;
  },

  toggleLeftSidebar: () =>
    set((s) =>
      s.windowWidth < 1100
        ? { narrowSidebarDrawerOpen: !s.narrowSidebarDrawerOpen }
        : { leftSidebarCollapsed: !s.leftSidebarCollapsed },
    ),

  setLeftSidebarWidth: (width) =>
    set({ leftSidebarWidth: saveSize(SIDEBAR_WIDTH_KEY, clampSidebarWidth(width)) }),

  setRightDockWidth: (width) => set({ rightDockWidth: saveSize(DOCK_WIDTH_KEY, clampDockWidth(width)) }),
  setSidePanelWidth: (width) => set({ sidePanelWidth: saveSize(SIDE_PANEL_WIDTH_KEY, clampSidePanelWidth(width)) }),

  toggleRightDock: () =>
    set((s) =>
      s.windowWidth < RIGHT_DOCK_MIN_WIDTH
        ? { rightDockOpen: true, rightDockDrawerOpen: !s.rightDockDrawerOpen, rightDockExpandedProcessId: null }
        : { rightDockOpen: !s.rightDockOpen, rightDockExpandedProcessId: null },
    ),

  setRightDockDrawerOpen: (open) => set({ rightDockDrawerOpen: open }),

  setRightDockOpen: (open) => set({ rightDockOpen: open }),

  setRightDockExpandedProcessId: (id) =>
    set({ rightDockExpandedProcessId: id, rightDockOpen: true }),

  toggleLayoutWideSplit: () => set((s) => ({ layoutWideSplit: !s.layoutWideSplit })),

  setOpenModal: (modal) =>
    set(
      modal === 'addModel'
        ? { openModal: modal, editingModelProviderId: null }
        : modal === 'createAutomation'
          ? { openModal: modal, editingAutomationId: null }
          : { openModal: modal },
    ),
  openModelEditor: (providerId) => set({ openModal: 'addModel', editingModelProviderId: providerId }),
  openAutomationEditor: (automationId) => set({ openModal: 'createAutomation', editingAutomationId: automationId }),
  setCheckpointsTaskId: (taskId) => set({ checkpointsTaskId: taskId }),

  setWindowWidth: (width) =>
    set((s) => ({
      windowWidth: width,
      narrowSidebarDrawerOpen: width >= 1100 ? false : s.narrowSidebarDrawerOpen,
    })),

  pushToast: (message, tone = 'info', opts) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const persistent = tone === 'error' && Boolean(opts?.action || opts?.detail);
    const durationMs = opts?.durationMs ?? (persistent ? undefined : tone === 'error' ? 8000 : opts?.action ? 6000 : 4000);
    const item: ToastItem = { id, message, tone, action: opts?.action, detail: opts?.detail, durationMs, createdAt: new Date().toISOString() };
    // Timers live in the Toasts host (pause on hover); the store only keeps the list.
    set((s) => ({
      toasts: [...s.toasts, item].slice(-5),
      toastHistory: [item, ...s.toastHistory].slice(0, 50),
      unreadNotifications: s.unreadNotifications + 1,
    }));
    return id;
  },
  toastHistory: [],
  unreadNotifications: 0,
  markNotificationsRead: () => set({ unreadNotifications: 0 }),
  clearNotifications: () => set({ toastHistory: [], unreadNotifications: 0 }),
  clearToastHistory: () => set({ toastHistory: [], unreadNotifications: 0 }),

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  bootSlow: false,
  setBootSlow: (bootSlow) => set({ bootSlow }),
}));
