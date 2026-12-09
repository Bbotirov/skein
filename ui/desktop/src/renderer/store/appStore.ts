import { create } from 'zustand';

export type MainView =
  | 'new-task'
  | 'chat'
  | 'automations'
  | 'qbot'
  | 'my-attention'
  | 'extensions'
  | 'repo-wiki'
  | 'knowledge-base'
  | 'sites'
  | 'settings';

export type SettingsPageId =
  | 'profile'
  | 'general'
  | 'myAttention'
  | 'keyboardShortcuts'
  | 'appearance'
  | 'voice'
  | 'desktopPet'
  | 'dataImport'
  | 'taskRuntime'
  | 'models'
  | 'memory'
  | 'computerUse'
  | 'builtinBrowser'
  | 'network'
  | 'extensionManagement'
  | 'agent'
  | 'agentTeam'
  | 'hooks'
  | 'mobile'
  | 'sshServers'
  | 'remoteDevices'
  | 'cloud'
  | 'git'
  | 'worktrees'
  | 'workspaceIndex'
  | 'codeSecurity'
  | 'archived'
  | 'experiments';

export type ModalId =
  | 'none'
  | 'globalSearch'
  | 'newWorkspace'
  | 'createAutomation'
  | 'manageModels'
  | 'addModel'
  | 'quickNotes'
  | 'about'
  | 'feedback'
  | 'helpShortcuts';

export interface HistoryEntry {
  view: MainView;
  settingsTab?: SettingsPageId;
  taskId?: string | null;
}

export interface ToastItem {
  id: string;
  message: string;
  tone?: 'info' | 'success' | 'error';
}

interface AppState {
  activeView: MainView;
  settingsTab: SettingsPageId;
  extensionsTab: 'skills' | 'connectors';
  history: HistoryEntry[];
  historyIndex: number;
  leftSidebarCollapsed: boolean;
  leftSidebarWidth: number;
  rightDockOpen: boolean;
  rightDockExpandedProcessId: string | null;
  layoutWideSplit: boolean;
  openModal: ModalId;
  pinnedRailItems: Array<'repo-wiki' | 'knowledge-base' | 'sites'>;
  windowWidth: number;
  toasts: ToastItem[];

  navigate: (
    view: MainView,
    opts?: {
      settingsTab?: SettingsPageId;
      taskId?: string | null;
      extensionsTab?: 'skills' | 'connectors';
    },
  ) => void;
  setSettingsTab: (tab: SettingsPageId) => void;
  setExtensionsTab: (tab: 'skills' | 'connectors') => void;
  goBack: () => HistoryEntry | null;
  goForward: () => HistoryEntry | null;
  toggleLeftSidebar: () => void;
  setLeftSidebarWidth: (width: number) => void;
  toggleRightDock: () => void;
  setRightDockOpen: (open: boolean) => void;
  setRightDockExpandedProcessId: (id: string | null) => void;
  toggleLayoutWideSplit: () => void;
  setOpenModal: (modal: ModalId) => void;
  togglePinRailItem: (item: 'repo-wiki' | 'knowledge-base' | 'sites') => void;
  setWindowWidth: (width: number) => void;
  pushToast: (message: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: string) => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  activeView: 'new-task',
  settingsTab: 'general',
  extensionsTab: 'connectors',
  history: [{ view: 'new-task', taskId: null }],
  historyIndex: 0,
  leftSidebarCollapsed: false,
  leftSidebarWidth: 224,
  rightDockOpen: true,
  rightDockExpandedProcessId: null,
  layoutWideSplit: false,
  openModal: 'none',
  pinnedRailItems: ['repo-wiki', 'knowledge-base', 'sites'],
  windowWidth: 1445,
  toasts: [],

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
    set({
      activeView: view,
      settingsTab: nextSettingsTab,
      extensionsTab: nextExtensionsTab,
      history: nextHistory,
      historyIndex: nextHistory.length - 1,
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

  toggleLeftSidebar: () => set((s) => ({ leftSidebarCollapsed: !s.leftSidebarCollapsed })),

  setLeftSidebarWidth: (width) =>
    set({ leftSidebarWidth: Math.max(190, Math.min(360, Math.round(width))) }),

  toggleRightDock: () =>
    set((s) => ({ rightDockOpen: !s.rightDockOpen, rightDockExpandedProcessId: null })),

  setRightDockOpen: (open) => set({ rightDockOpen: open }),

  setRightDockExpandedProcessId: (id) =>
    set({ rightDockExpandedProcessId: id, rightDockOpen: true }),

  toggleLayoutWideSplit: () => set((s) => ({ layoutWideSplit: !s.layoutWideSplit })),

  setOpenModal: (modal) => set({ openModal: modal }),

  togglePinRailItem: (item) =>
    set((s) => ({
      pinnedRailItems: s.pinnedRailItems.includes(item)
        ? s.pinnedRailItems.filter((x) => x !== item)
        : [...s.pinnedRailItems, item],
    })),

  setWindowWidth: (width) => set({ windowWidth: width }),

  pushToast: (message, tone = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts, { id, message, tone }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 3000);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
