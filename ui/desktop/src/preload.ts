import Electron, { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { RecipeDto } from '@aaif/goose-acp-client';
import type { AcpConnectionInfo } from './gooseServeLeaseRegistry';
import type { GooseApp } from './types/apps';

type Recipe = RecipeDto & {
  scheduledJobId?: string;
  isScheduledExecution?: boolean;
};
import type { StartRecipePayload } from './types/recipeDeepLink';
import type { Settings, SettingKey } from './utils/settings';
import { defaultSettings } from './utils/settings';
import type { OpenExternalUrlResult } from './utils/urlSecurity';
import { IPC_CHANNELS, type DeepLinkPayload, type EngineStatusDto, type QoderApi } from './shared/ipc';
import type { AutomationsSnapshot } from './shared/automations';
import type { BrowserEvent, BrowserStateSnapshot } from './shared/inAppBrowser';
import type { TaskGoal } from './shared/goal';
import type { TaskRecap } from './shared/recap';
import type { StreamEvent } from './shared/chat';
import type { TerminalDataEvent, TerminalExitEvent } from './shared/workspaceTools';
import type { ComputerUseBannerState } from './shared/computerUse';
import type { RecordingContinuePayload, RecordingUiState } from './shared/recordReplay';
import type { RepoWikiSnapshot } from './shared/repoWiki';
import type { McpServerStatus } from './shared/mcp';
import type { DesktopPetState, PetPointerSample } from './shared/pet';
import type { AppSettings, ModelOverride } from './shared/settings';
import type {
  ApprovalDecision,
  ApprovalRequest,
  AskUserRequest,
  AskUserResponse,
  BackgroundProcessInfo,
  TodoItem,
} from './shared/tools';

// Mapping from settings keys to their old localStorage keys for lazy migration
const localStorageKeyMap: Partial<Record<SettingKey, string>> = {
  theme: 'theme',
  useSystemTheme: 'use_system_theme',
  responseStyle: 'response_style',
  showPricing: 'show_pricing',
  seenAnnouncementIds: 'seenAnnouncementIds',
};

// Parse localStorage value based on the setting key
function parseLocalStorageValue<K extends SettingKey>(
  key: K,
  rawValue: string
): Settings[K] | null {
  try {
    switch (key) {
      case 'theme':
        return (rawValue === 'dark' || rawValue === 'light' ? rawValue : null) as Settings[K];
      case 'useSystemTheme':
        return (rawValue === 'true') as unknown as Settings[K];
      case 'responseStyle':
        return rawValue as Settings[K];
      case 'showPricing':
        return (rawValue === 'true') as unknown as Settings[K];
      case 'seenAnnouncementIds':
        return JSON.parse(rawValue) as Settings[K];
      default:
        return null;
    }
  } catch {
    return null;
  }
}

interface NotificationData {
  title: string;
  body: string;
}

interface MessageBoxOptions {
  type?: 'none' | 'info' | 'error' | 'question' | 'warning';
  buttons?: string[];
  defaultId?: number;
  title?: string;
  message: string;
  detail?: string;
}

interface MessageBoxResponse {
  response: number;
  checkboxChecked?: boolean;
}

interface SaveDialogOptions {
  title?: string;
  defaultPath?: string;
  buttonLabel?: string;
  filters?: Array<{ name: string; extensions: string[] }>;
  message?: string;
  nameFieldLabel?: string;
  showsTagField?: boolean;
}

interface SaveDialogResponse {
  canceled: boolean;
  filePath?: string;
}

interface FileResponse {
  file: string;
  filePath: string;
  error: string | null;
  found: boolean;
}

const config = JSON.parse(process.argv.find((arg) => arg.startsWith('{')) || '{}');

interface UpdaterEvent {
  event: string;
  data?: unknown;
}

export interface CreateChatWindowOptions {
  query?: string;
  dir?: string;
  version?: string;
  resumeSessionId?: string;
  viewType?: string;
  recipeId?: string;
}

// Define the API types in a single place
type ElectronAPI = {
  platform: string;
  arch: string;
  reactReady: () => void;
  getConfig: () => Record<string, unknown>;
  hideWindow: () => void;
  directoryChooser: () => Promise<Electron.OpenDialogReturnValue>;
  createChatWindow: (options?: CreateChatWindowOptions) => void;
  logInfo: (txt: string) => void;
  showNotification: (data: NotificationData) => void;
  showMessageBox: (options: MessageBoxOptions) => Promise<MessageBoxResponse>;
  showSaveDialog: (options: SaveDialogOptions) => Promise<SaveDialogResponse>;
  reloadApp: () => void;
  checkForOllama: () => Promise<boolean>;
  selectFileOrDirectory: (defaultPath?: string) => Promise<string | null>;
  selectImportSessionFile: () => Promise<{
    filePath: string;
    contents: string;
    error?: string;
  } | null>;
  getBinaryPath: (binaryName: string) => Promise<string>;
  selectRecipeFile: () => Promise<FileResponse | null>;
  readGoosehints: () => Promise<FileResponse>;
  writeGoosehints: (content: string) => Promise<boolean>;
  writeFile: (directory: string, content: string) => Promise<boolean>;
  ensureDirectory: (dirPath: string) => Promise<boolean>;
  listFiles: (dirPath: string, extension?: string) => Promise<string[]>;
  getAllowedExtensions: () => Promise<string[] | null>;
  getPathForFile: (file: File) => string;
  setMenuBarIcon: (show: boolean) => Promise<boolean>;
  getMenuBarIconState: () => Promise<boolean>;
  setDockIcon: (show: boolean) => Promise<boolean>;
  getDockIconState: () => Promise<boolean>;
  getSetting: <K extends SettingKey>(key: K) => Promise<Settings[K]>;
  setSetting: <K extends SettingKey>(key: K, value: Settings[K]) => Promise<void>;
  getSecretKey: () => Promise<string | null>;
  getAcpUrl: () => Promise<string | null>;
  getAcpConnectionInfo: () => Promise<AcpConnectionInfo | null>;
  setWakelock: (enable: boolean) => Promise<boolean>;
  getWakelockState: () => Promise<boolean>;
  setSpellcheck: (enable: boolean) => Promise<boolean>;
  getSpellcheckState: () => Promise<boolean>;
  openNotificationsSettings: () => Promise<boolean>;
  isAnyWindowFocused: () => Promise<boolean>;
  getIsFullScreen: () => Promise<boolean>;
  onMouseBackButtonClicked: (callback: () => void) => void;
  offMouseBackButtonClicked: (callback: () => void) => void;
  on: (
    channel: string,
    callback: (event: Electron.IpcRendererEvent, ...args: unknown[]) => void
  ) => void;
  off: (
    channel: string,
    callback: (event: Electron.IpcRendererEvent, ...args: unknown[]) => void
  ) => void;
  emit: (channel: string, ...args: unknown[]) => void;
  broadcastThemeChange: (themeData: {
    mode: string;
    useSystemTheme: boolean;
    theme: string;
    tokensUpdated?: boolean;
  }) => void;
  openExternal: (url: string) => Promise<OpenExternalUrlResult>;
  // Update-related functions
  getVersion: () => string;
  checkForUpdates: () => Promise<{ updateInfo: unknown; error: string | null }>;
  downloadUpdate: () => Promise<{ success: boolean; error: string | null }>;
  installUpdate: () => Promise<{ success: boolean; error: string | null }>;
  restartApp: () => void;
  onUpdaterEvent: (callback: (event: UpdaterEvent) => void) => void;
  getUpdateState: () => Promise<{ updateAvailable: boolean; latestVersion?: string } | null>;
  isUsingGitHubFallback: () => Promise<boolean>;
  getAutoDownloadDisabled: () => Promise<boolean>;
  // Recipe warning functions
  onStartRecipe: (callback: (payload: StartRecipePayload) => void) => () => void;
  closeWindow: () => void;
  hasAcceptedRecipeBefore: (recipe: Recipe) => Promise<boolean>;
  recordRecipeHash: (recipe: Recipe) => Promise<boolean>;
  openDirectoryInExplorer: (directoryPath: string) => Promise<boolean>;
  launchApp: (app: GooseApp) => Promise<void>;
  refreshApp: (app: GooseApp) => Promise<void>;
  closeApp: (appName: string) => Promise<void>;
  addRecentDir: (dir: string) => Promise<boolean>;
  listRecentDirs: () => Promise<string[]>;
  listGitWorktreeDirs: (dir: string) => Promise<string[]>;
  getGitBranchInfo: (dir: string) => Promise<{ branch: string } | null>;
  listGitBranches: (dir: string) => Promise<string[]>;
  switchGitBranch: (dir: string, branch: string) => Promise<{ success: boolean; error?: string }>;
};

type AppConfigAPI = {
  get: (key: string) => unknown;
  getAll: () => Record<string, unknown>;
};

const electronAPI: ElectronAPI = {
  platform: process.platform,
  arch: process.arch,
  reactReady: () => ipcRenderer.send('react-ready'),
  getConfig: () => {
    if (!config || Object.keys(config).length === 0) {
      console.warn(
        'No config provided by main process. This may indicate an initialization issue.'
      );
    }
    return config;
  },
  hideWindow: () => ipcRenderer.send('hide-window'),
  directoryChooser: () => ipcRenderer.invoke('directory-chooser'),
  createChatWindow: (options?: CreateChatWindowOptions) =>
    ipcRenderer.send('create-chat-window', options || {}),
  logInfo: (txt: string) => ipcRenderer.send('logInfo', txt),
  showNotification: (data: NotificationData) => ipcRenderer.send('notify', data),
  showMessageBox: (options: MessageBoxOptions) => ipcRenderer.invoke('show-message-box', options),
  showSaveDialog: (options: SaveDialogOptions) => ipcRenderer.invoke('show-save-dialog', options),
  reloadApp: () => ipcRenderer.send('reload-app'),
  checkForOllama: () => ipcRenderer.invoke('check-ollama'),

  selectFileOrDirectory: (defaultPath?: string) =>
    ipcRenderer.invoke('select-file-or-directory', defaultPath),
  selectImportSessionFile: () => ipcRenderer.invoke('select-import-session-file'),
  getBinaryPath: (binaryName: string) => ipcRenderer.invoke('get-binary-path', binaryName),
  selectRecipeFile: () => ipcRenderer.invoke('select-recipe-file'),
  readGoosehints: () => ipcRenderer.invoke('read-goosehints'),
  writeGoosehints: (content: string) => ipcRenderer.invoke('write-goosehints', content),
  writeFile: (filePath: string, content: string) =>
    ipcRenderer.invoke('write-file', filePath, content),
  ensureDirectory: (dirPath: string) => ipcRenderer.invoke('ensure-directory', dirPath),
  listFiles: (dirPath: string, extension?: string) =>
    ipcRenderer.invoke('list-files', dirPath, extension),
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  getAllowedExtensions: () => ipcRenderer.invoke('get-allowed-extensions'),
  setMenuBarIcon: (show: boolean) => ipcRenderer.invoke('set-menu-bar-icon', show),
  getMenuBarIconState: () => ipcRenderer.invoke('get-menu-bar-icon-state'),
  setDockIcon: (show: boolean) => ipcRenderer.invoke('set-dock-icon', show),
  getDockIconState: () => ipcRenderer.invoke('get-dock-icon-state'),
  getSetting: async <K extends SettingKey>(key: K): Promise<Settings[K]> => {
    try {
      // Check for localStorage value first (lazy migration)
      const localStorageKey = localStorageKeyMap[key];
      if (localStorageKey) {
        const rawValue = localStorage.getItem(localStorageKey);
        if (rawValue !== null) {
          const parsed = parseLocalStorageValue(key, rawValue);
          if (parsed !== null) {
            return parsed;
          }
        }
      }
      return await ipcRenderer.invoke('get-setting', key);
    } catch (error) {
      console.error(`Failed to get setting '${key}', using default`, error);
      return defaultSettings[key];
    }
  },
  setSetting: async <K extends SettingKey>(key: K, value: Settings[K]): Promise<void> => {
    // Clear any localStorage version when writing
    const localStorageKey = localStorageKeyMap[key];
    if (localStorageKey) {
      localStorage.removeItem(localStorageKey);
    }
    return ipcRenderer.invoke('set-setting', key, value);
  },
  getSecretKey: () => ipcRenderer.invoke('get-secret-key'),
  getAcpUrl: () => ipcRenderer.invoke('get-acp-url'),
  getAcpConnectionInfo: () => ipcRenderer.invoke('get-acp-connection-info'),
  setWakelock: (enable: boolean) => ipcRenderer.invoke('set-wakelock', enable),
  getWakelockState: () => ipcRenderer.invoke('get-wakelock-state'),
  setSpellcheck: (enable: boolean) => ipcRenderer.invoke('set-spellcheck', enable),
  getSpellcheckState: () => ipcRenderer.invoke('get-spellcheck-state'),
  openNotificationsSettings: () => ipcRenderer.invoke('open-notifications-settings'),
  isAnyWindowFocused: () => ipcRenderer.invoke('is-any-window-focused'),
  getIsFullScreen: () => ipcRenderer.invoke('get-is-fullscreen'),
  onMouseBackButtonClicked: (callback: () => void) => {
    // Wrapper that ignores the event parameter.
    const wrappedCallback = (_event: Electron.IpcRendererEvent) => callback();
    ipcRenderer.on('mouse-back-button-clicked', wrappedCallback);
    return wrappedCallback;
  },
  offMouseBackButtonClicked: (callback: () => void) => {
    ipcRenderer.removeListener('mouse-back-button-clicked', callback);
  },
  on: (
    channel: string,
    callback: (event: Electron.IpcRendererEvent, ...args: unknown[]) => void
  ) => {
    ipcRenderer.on(channel, callback);
  },
  off: (
    channel: string,
    callback: (event: Electron.IpcRendererEvent, ...args: unknown[]) => void
  ) => {
    ipcRenderer.off(channel, callback);
  },
  emit: (channel: string, ...args: unknown[]) => {
    ipcRenderer.emit(channel, ...args);
  },
  broadcastThemeChange: (themeData: {
    mode: string;
    useSystemTheme: boolean;
    theme: string;
    tokensUpdated?: boolean;
  }) => {
    ipcRenderer.send('broadcast-theme-change', themeData);
  },
  openExternal: (url: string): Promise<OpenExternalUrlResult> => {
    return ipcRenderer.invoke('open-external', url);
  },
  getVersion: (): string => {
    return config.GOOSE_VERSION || ipcRenderer.sendSync('get-app-version') || '';
  },
  checkForUpdates: (): Promise<{ updateInfo: unknown; error: string | null }> => {
    return ipcRenderer.invoke('check-for-updates');
  },
  downloadUpdate: (): Promise<{ success: boolean; error: string | null }> => {
    return ipcRenderer.invoke('download-update');
  },
  installUpdate: (): Promise<{ success: boolean; error: string | null }> => {
    return ipcRenderer.invoke('install-update');
  },
  restartApp: (): void => {
    ipcRenderer.send('restart-app');
  },
  onUpdaterEvent: (callback: (event: UpdaterEvent) => void): void => {
    ipcRenderer.on('updater-event', (_event, data) => callback(data));
  },
  getUpdateState: (): Promise<{ updateAvailable: boolean; latestVersion?: string } | null> => {
    return ipcRenderer.invoke('get-update-state');
  },
  isUsingGitHubFallback: (): Promise<boolean> => {
    return ipcRenderer.invoke('is-using-github-fallback');
  },
  getAutoDownloadDisabled: (): Promise<boolean> => {
    return ipcRenderer.invoke('get-auto-download-disabled');
  },
  onStartRecipe: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: StartRecipePayload) => {
      callback(payload);
    };
    ipcRenderer.on('start-recipe', listener);
    return () => {
      ipcRenderer.off('start-recipe', listener);
    };
  },
  closeWindow: () => ipcRenderer.send('close-window'),
  hasAcceptedRecipeBefore: (recipe: Recipe) =>
    ipcRenderer.invoke('has-accepted-recipe-before', recipe),
  recordRecipeHash: (recipe: Recipe) => ipcRenderer.invoke('record-recipe-hash', recipe),
  openDirectoryInExplorer: (directoryPath: string) =>
    ipcRenderer.invoke('open-directory-in-explorer', directoryPath),
  launchApp: (app: GooseApp) => ipcRenderer.invoke('launch-app', app),
  refreshApp: (app: GooseApp) => ipcRenderer.invoke('refresh-app', app),
  closeApp: (appName: string) => ipcRenderer.invoke('close-app', appName),
  addRecentDir: (dir: string) => ipcRenderer.invoke('add-recent-dir', dir),
  listRecentDirs: () => ipcRenderer.invoke('list-recent-dirs'),
  listGitWorktreeDirs: (dir: string) => ipcRenderer.invoke('list-git-worktree-dirs', dir),
  getGitBranchInfo: (dir: string) => ipcRenderer.invoke('get-git-branch-info', dir),
  listGitBranches: (dir: string) => ipcRenderer.invoke('list-git-branches', dir),
  switchGitBranch: (dir: string, branch: string) =>
    ipcRenderer.invoke('switch-git-branch', dir, branch),
};

function getAppLocale(): unknown {
  try {
    return ipcRenderer.sendSync('get-app-locale') ?? config.GOOSE_LOCALE;
  } catch {
    return config.GOOSE_LOCALE;
  }
}

const appConfigAPI: AppConfigAPI = {
  get: (key: string) => (key === 'GOOSE_LOCALE' ? getAppLocale() : config[key]),
  getAll: () => ({ ...config, GOOSE_LOCALE: getAppLocale() }),
};

function subscribeQoder<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T): void => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const qoderAPI: QoderApi = {
  edit: {
    pasteAndMatchStyle: () => ipcRenderer.send(IPC_CHANNELS.EDIT_PASTE_MATCH_STYLE),
  },
  media: {
    fetchImage: (url) => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_FETCH_IMAGE, url),
    readGenerated: (file) => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_READ_GENERATED, file),
    revealGenerated: (file) => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_REVEAL_GENERATED, file),
  },
  window: {
    minimize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MINIMIZE),
    toggleMaximize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MAXIMIZE_TOGGLE),
    close: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_CLOSE),
    isMaximized: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_IS_MAXIMIZED),
    setZoom: (mode) => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_SET_ZOOM, mode),
    toggleFullscreen: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_TOGGLE_FULLSCREEN),
    reload: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_RELOAD),
    forceReload: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_FORCE_RELOAD),
    onStateChanged: (cb) => subscribeQoder(IPC_CHANNELS.WINDOW_STATE_CHANGED, cb),
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET),
    update: (patch) => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, patch),
    reset: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_RESET),
    onChanged: (cb) => subscribeQoder<AppSettings>(IPC_CHANNELS.SETTINGS_CHANGED, cb),
    runNetworkDiagnostics: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_NETWORK_DIAGNOSTICS),
    proxyStatus: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_PROXY_STATUS),
    scanWorkspace: (workspacePath) =>
      ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_WORKSPACE_SCAN, workspacePath),
  },
  workspace: {
    pickFolder: () => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_PICK_FOLDER),
    validatePath: (folderPath) => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_VALIDATE_PATH, folderPath),
    list: () => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACES_LIST),
    add: (ws) => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACES_ADD, ws),
    remove: (id) => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACES_REMOVE, id),
    update: (id, patch) => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACES_UPDATE, id, patch),
  },
  chat: {
    send: (req) => ipcRenderer.invoke(IPC_CHANNELS.CHAT_SEND, req),
    stop: (sessionId) => ipcRenderer.invoke(IPC_CHANNELS.CHAT_STOP, sessionId),
    activeRuns: () => ipcRenderer.invoke(IPC_CHANNELS.CHAT_ACTIVE_RUNS),
    onStreamEvent: (cb) => subscribeQoder<StreamEvent>(IPC_CHANNELS.CHAT_STREAM_EVENT, cb),
  },
  models: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.MODELS_LIST),
    connect: (req) => ipcRenderer.invoke(IPC_CHANNELS.MODELS_CONNECT, req),
    validateProvider: (providerId) => ipcRenderer.invoke(IPC_CHANNELS.MODELS_VALIDATE_PROVIDER, providerId),
    save: (input) => ipcRenderer.invoke(IPC_CHANNELS.MODELS_SAVE, input),
    deleteProvider: (providerId) => ipcRenderer.invoke(IPC_CHANNELS.MODELS_DELETE_PROVIDER, providerId),
    saveOverrides: (overrides: Record<string, ModelOverride>) =>
      ipcRenderer.invoke(IPC_CHANNELS.MODELS_SAVE_OVERRIDES, overrides),
    setContextWindows: (windows: Record<string, number>) =>
      ipcRenderer.invoke(IPC_CHANNELS.MODELS_SET_CONTEXT_WINDOWS, windows),
    setCapabilities: (patch: Record<string, { thinking?: boolean; vision?: boolean }>) =>
      ipcRenderer.invoke(IPC_CHANNELS.MODELS_SET_CAPABILITIES, patch),
  },
  sessions: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_LIST),
    prepare: (cwd) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_PREPARE, cwd),
    create: (input) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_CREATE, input),
    load: (sessionId) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_LOAD, sessionId),
    fork: (sessionId) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_FORK, sessionId),
    branch: (sessionId, uiIndex, uiRoles) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_BRANCH, sessionId, uiIndex, uiRoles),
    setFileAccess: (sessionId, mode, acknowledge) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_SET_FILE_ACCESS, sessionId, mode, acknowledge),
    fileAccessAcknowledged: () => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_FILE_ACCESS_ACK),
    send: (req) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_SEND, req),
    stop: (sessionId) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_STOP, sessionId),
    rename: (sessionId, title) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_RENAME, sessionId, title),
    pin: (sessionId, pinned) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_PIN, sessionId, pinned),
    setUnread: (sessionId, unread) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_UNREAD, sessionId, unread),
    archive: (sessionId, archived) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_ARCHIVE, sessionId, archived),
    delete: (sessionId) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_DELETE, sessionId),
    clearArchived: () => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_CLEAR_ARCHIVED),
    saveDraft: (sessionId, draft) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_SAVE_DRAFT, sessionId, draft),
    updateRuntime: (sessionId, patch) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_UPDATE_RUNTIME, sessionId, patch),
    exportHistory: (sessionId, format) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_EXPORT, sessionId, format),
    sharePreview: (doc, format, includeImages) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_SHARE_PREVIEW, doc, format, includeImages),
    shareSave: (req) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_SHARE_SAVE, req),
    shareDefaultDir: () => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_SHARE_DEFAULT_DIR),
    search: (query) => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_SEARCH, query),
    globalSearch: (req) => ipcRenderer.invoke(IPC_CHANNELS.GLOBAL_SEARCH, req),
    dailyCounts: () => ipcRenderer.invoke(IPC_CHANNELS.SESSIONS_DAILY_COUNTS),
    onChanged: (cb) => subscribeQoder<{ sessionId: string }>(IPC_CHANNELS.SESSIONS_CHANGED, cb),
  },
  tools: {
    onApprovalRequest: (cb) => subscribeQoder<ApprovalRequest>(IPC_CHANNELS.APPROVAL_REQUEST, cb),
    respondApproval: (approvalId: string, decision: ApprovalDecision) =>
      ipcRenderer.invoke(IPC_CHANNELS.APPROVAL_RESPOND, approvalId, decision),
    pendingApprovals: () => ipcRenderer.invoke(IPC_CHANNELS.APPROVAL_PENDING),
    auditList: () => ipcRenderer.invoke(IPC_CHANNELS.PERMISSIONS_AUDIT_LIST),
    setToolPolicies: (policies: Record<string, 'allow' | 'ask' | 'deny'>) =>
      ipcRenderer.invoke(IPC_CHANNELS.PERMISSIONS_SET_TOOL_POLICIES, policies),
    auditClear: () => ipcRenderer.invoke(IPC_CHANNELS.PERMISSIONS_AUDIT_CLEAR),
    onAskUserRequest: (cb) => subscribeQoder<AskUserRequest>(IPC_CHANNELS.ASK_USER_REQUEST, cb),
    respondAskUser: (requestId: string, response: AskUserResponse) =>
      ipcRenderer.invoke(IPC_CHANNELS.ASK_USER_RESPOND, requestId, response),
  },
  processes: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.PROCESSES_LIST),
    kill: (processId: string) => ipcRenderer.invoke(IPC_CHANNELS.PROCESSES_KILL, processId),
    onUpdate: (cb) => subscribeQoder<BackgroundProcessInfo[]>(IPC_CHANNELS.PROCESSES_UPDATE, cb),
  },
  subagents: {
    getActivity: (parentSessionId: string, subagentSessionId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.SUBAGENTS_ACTIVITY, parentSessionId, subagentSessionId),
    stop: (parentSessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.SUBAGENTS_STOP, parentSessionId),
    listLocal: (cwd?: string) => ipcRenderer.invoke(IPC_CHANNELS.SUBAGENTS_LIST_LOCAL, cwd),
    saveLocal: (input, cwd?: string) => ipcRenderer.invoke(IPC_CHANNELS.SUBAGENTS_SAVE_LOCAL, input, cwd),
    deleteLocal: (file: string, cwd?: string) => ipcRenderer.invoke(IPC_CHANNELS.SUBAGENTS_DELETE_LOCAL, file, cwd),
    openWindow: (parentSessionId, subagentSessionId, title) =>
      ipcRenderer.invoke(IPC_CHANNELS.SUBAGENTS_OPEN_WINDOW, parentSessionId, subagentSessionId, title),
    focusParent: (parentSessionId) =>
      ipcRenderer.invoke(IPC_CHANNELS.SUBAGENTS_FOCUS_PARENT, parentSessionId),
    onJumpParent: (cb) =>
      subscribeQoder<{ parentSessionId: string }>(IPC_CHANNELS.SUBAGENTS_JUMP_PARENT, cb),
  },
  recap: {
    get: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.RECAP_GET, sessionId),
    onUpdated: (cb) => subscribeQoder<TaskRecap>(IPC_CHANNELS.RECAP_UPDATED, cb),
  },
  goal: {
    get: (sessionId) => ipcRenderer.invoke(IPC_CHANNELS.GOAL_GET, sessionId),
    set: (sessionId, input) => ipcRenderer.invoke(IPC_CHANNELS.GOAL_SET, sessionId, input),
    clear: (sessionId) => ipcRenderer.invoke(IPC_CHANNELS.GOAL_CLEAR, sessionId),
    onUpdated: (cb) => subscribeQoder<{ sessionId: string; goal: TaskGoal | null }>(IPC_CHANNELS.GOAL_UPDATED, cb),
  },
  hooks: {
    snapshot: (cwd) => ipcRenderer.invoke(IPC_CHANNELS.HOOKS_SNAPSHOT, cwd),
    turns: (sessionId) => ipcRenderer.invoke(IPC_CHANNELS.HOOKS_TURNS, sessionId),
    setEnabled: (name, enabled) => ipcRenderer.invoke(IPC_CHANNELS.HOOKS_SET_ENABLED, name, enabled),
    saveRules: (rules) => ipcRenderer.invoke(IPC_CHANNELS.HOOKS_SAVE_RULES, rules),
    test: () => ipcRenderer.invoke(IPC_CHANNELS.HOOKS_TEST),
    onChanged: (cb) => subscribeQoder<{ sessionId?: string }>(IPC_CHANNELS.HOOKS_CHANGED, cb),
  },
  todos: {
    onUpdate: (cb) =>
      subscribeQoder<{ sessionId: string; todos: TodoItem[] }>(IPC_CHANNELS.TODOS_UPDATE, cb),
  },
  knowledge: {
    listMemories: (scope, cwd) => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_LIST, scope, cwd),
    getMemory: (slug, scope, cwd) => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_GET, slug, scope, cwd),
    saveMemory: (input) => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_SAVE, input),
    deleteMemory: (slug, scope, cwd) => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_DELETE, slug, scope, cwd),
    searchMemories: (query, cwd) => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_SEARCH, query, cwd),
    loadRules: (cwd) => ipcRenderer.invoke(IPC_CHANNELS.RULES_LOAD, cwd),
    saveGlobalRules: (content) => ipcRenderer.invoke(IPC_CHANNELS.RULES_SAVE_GLOBAL, content),
    saveProjectRules: (cwd, content) => ipcRenderer.invoke(IPC_CHANNELS.RULES_SAVE_PROJECT, cwd, content),
    listSkills: (cwd) => ipcRenderer.invoke(IPC_CHANNELS.SKILLS_LIST, cwd),
    getSkill: (nameOrSlug, cwd) => ipcRenderer.invoke(IPC_CHANNELS.SKILLS_GET, nameOrSlug, cwd),
    createSkill: (input) => ipcRenderer.invoke(IPC_CHANNELS.SKILLS_CREATE, input),
    updateSkill: (input) => ipcRenderer.invoke(IPC_CHANNELS.SKILLS_UPDATE, input),
    setSkillEnabled: (slug, enabled, cwd) =>
      ipcRenderer.invoke(IPC_CHANNELS.SKILLS_SET_ENABLED, slug, enabled, cwd),
    importSkillsFolder: (folderPath, cwd) =>
      ipcRenderer.invoke(IPC_CHANNELS.SKILLS_IMPORT_FOLDER, folderPath, cwd),
    openSkillsDir: () => ipcRenderer.invoke(IPC_CHANNELS.SKILLS_OPEN_DIR),
  },
  mcp: {
    list: (cwd) => ipcRenderer.invoke(IPC_CHANNELS.MCP_LIST, cwd),
    addServer: (input) => ipcRenderer.invoke(IPC_CHANNELS.MCP_ADD_SERVER, input),
    removeServer: (name) => ipcRenderer.invoke(IPC_CHANNELS.MCP_REMOVE_SERVER, name),
    setEnabled: (name, enabled) => ipcRenderer.invoke(IPC_CHANNELS.MCP_SET_ENABLED, name, enabled),
    setTrusted: (name, trusted) => ipcRenderer.invoke(IPC_CHANNELS.MCP_SET_TRUSTED, name, trusted),
    restart: (name) => ipcRenderer.invoke(IPC_CHANNELS.MCP_RESTART, name),
    callTool: (fullToolName, args) => ipcRenderer.invoke(IPC_CHANNELS.MCP_CALL_TOOL, fullToolName, args),
    setOAuthToken: (name, token) => ipcRenderer.invoke(IPC_CHANNELS.MCP_SET_OAUTH_TOKEN, name, token),
    clearOAuthToken: (name) => ipcRenderer.invoke(IPC_CHANNELS.MCP_CLEAR_OAUTH_TOKEN, name),
    authorizeOAuth: (name) => ipcRenderer.invoke(IPC_CHANNELS.MCP_OAUTH_AUTHORIZE, name),
    clearOAuth: (name) => ipcRenderer.invoke(IPC_CHANNELS.MCP_OAUTH_CLEAR, name),
    refreshOAuth: (name) => ipcRenderer.invoke(IPC_CHANNELS.MCP_OAUTH_REFRESH, name),
    onStatusChanged: (cb) => subscribeQoder<McpServerStatus[]>(IPC_CHANNELS.MCP_STATUS_CHANGED, cb),
    check: (name) => ipcRenderer.invoke(IPC_CHANNELS.MCP_CHECK, name),
    updateServer: (originalName, input) => ipcRenderer.invoke(IPC_CHANNELS.MCP_UPDATE_SERVER, originalName, input),
  },
  pet: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.PET_GET_STATE),
    setEnabled: (enabled) => ipcRenderer.invoke(IPC_CHANNELS.PET_SET_ENABLED, enabled),
    setSize: (sizePercent) => ipcRenderer.invoke(IPC_CHANNELS.PET_SET_SIZE, sizePercent),
    setActivePet: (petId) => ipcRenderer.invoke(IPC_CHANNELS.PET_SET_ACTIVE, petId),
    catalog: () => ipcRenderer.invoke(IPC_CHANNELS.PET_CATALOG),
    action: (payload) => ipcRenderer.invoke(IPC_CHANNELS.PET_ACTION, payload),
    setClickable: (clickable) => ipcRenderer.invoke(IPC_CHANNELS.PET_SET_CLICKABLE, clickable),
    onStateChanged: (cb) => subscribeQoder<DesktopPetState>(IPC_CHANNELS.PET_STATE_CHANGED, cb),
    onPointerSample: (cb) => subscribeQoder<PetPointerSample>(IPC_CHANNELS.PET_POINTER_SAMPLE, cb),
    setDemoActivity: (demo) => ipcRenderer.invoke(IPC_CHANNELS.PET_SIMULATE_ACTIVITY, demo),
    captureShots: (opts?: { petOnly?: boolean }) => ipcRenderer.invoke(IPC_CHANNELS.PET_CAPTURE_SHOTS, opts),
    windowInfo: () => ipcRenderer.invoke(IPC_CHANNELS.PET_WINDOW_INFO),
    sheet: (petId) => ipcRenderer.invoke(IPC_CHANNELS.PET_SHEET, petId),
    importPetdexFolder: (folderPath) => ipcRenderer.invoke(IPC_CHANNELS.PETDEX_IMPORT_FOLDER, folderPath),
    importPetdexZip: (zipPath) => ipcRenderer.invoke(IPC_CHANNELS.PETDEX_IMPORT_ZIP, zipPath),
    removePetdex: (idOrSlug) => ipcRenderer.invoke(IPC_CHANNELS.PETDEX_REMOVE, idOrSlug),
  },
  computerUse: {
    getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.COMPUTER_USE_STATUS),
    ping: () => ipcRenderer.invoke(IPC_CHANNELS.COMPUTER_USE_PING),
    listApps: (includeAll?: boolean) => ipcRenderer.invoke(IPC_CHANNELS.COMPUTER_USE_LIST_APPS, includeAll),
    captureAppShot: (opts) => ipcRenderer.invoke(IPC_CHANNELS.COMPUTER_USE_CAPTURE_APPSHOT, opts),
    onAppShotCaptured: (cb) => subscribeQoder<import('./shared/computerUse').AppShotPayload>(IPC_CHANNELS.COMPUTER_USE_APPSHOT_CAPTURED, cb),
    getBannerState: () => ipcRenderer.invoke(IPC_CHANNELS.COMPUTER_USE_BANNER_STATE),
    cancelActive: () => ipcRenderer.invoke(IPC_CHANNELS.COMPUTER_USE_CANCEL_ACTIVE),
    onBannerStateChanged: (cb) =>
      subscribeQoder<ComputerUseBannerState>(IPC_CHANNELS.COMPUTER_USE_BANNER_CHANGED, cb),
  },
  artifacts: {
    add: (sessionId, filePath) => ipcRenderer.invoke(IPC_CHANNELS.ARTIFACTS_ADD, sessionId, filePath),
  },
  repoWiki: {
    state: () => ipcRenderer.invoke(IPC_CHANNELS.REPO_WIKI_STATE),
    onChanged: (cb) => subscribeQoder<RepoWikiSnapshot>(IPC_CHANNELS.REPO_WIKI_CHANGED, cb),
    repo: (slug) => ipcRenderer.invoke(IPC_CHANNELS.REPO_WIKI_REPO, slug),
    page: (slug, pageId) => ipcRenderer.invoke(IPC_CHANNELS.REPO_WIKI_PAGE, slug, pageId),
    generate: (slug, opts) => ipcRenderer.invoke(IPC_CHANNELS.REPO_WIKI_GENERATE, slug, opts),
    pause: (slug) => ipcRenderer.invoke(IPC_CHANNELS.REPO_WIKI_PAUSE, slug),
    resume: (slug) => ipcRenderer.invoke(IPC_CHANNELS.REPO_WIKI_RESUME, slug),
    cancel: (slug) => ipcRenderer.invoke(IPC_CHANNELS.REPO_WIKI_CANCEL, slug),
    pinRepo: (slug) => ipcRenderer.invoke(IPC_CHANNELS.REPO_WIKI_PIN_REPO, slug),
    pinPage: (slug, pageId) => ipcRenderer.invoke(IPC_CHANNELS.REPO_WIKI_PIN_PAGE, slug, pageId),
    pinCard: (slug, cardId) => ipcRenderer.invoke(IPC_CHANNELS.REPO_WIKI_PIN_CARD, slug, cardId),
    deleteCard: (slug, cardId) => ipcRenderer.invoke(IPC_CHANNELS.REPO_WIKI_DELETE_CARD, slug, cardId),
    regenerateCard: (slug, cardId) => ipcRenderer.invoke(IPC_CHANNELS.REPO_WIKI_REGEN_CARD, slug, cardId),
    deletePage: (slug, pageId) => ipcRenderer.invoke(IPC_CHANNELS.REPO_WIKI_DELETE_PAGE, slug, pageId),
    setAutoUpdate: (slug, enabled) => ipcRenderer.invoke(IPC_CHANNELS.REPO_WIKI_SET_AUTO_UPDATE, slug, enabled),
    setRepoOptions: (slug, patch) => ipcRenderer.invoke(IPC_CHANNELS.REPO_WIKI_SET_REPO_OPTIONS, slug, patch),
    setSettings: (patch) => ipcRenderer.invoke(IPC_CHANNELS.REPO_WIKI_SET_SETTINGS, patch),
    search: (query, slug, limit) => ipcRenderer.invoke(IPC_CHANNELS.REPO_WIKI_SEARCH, query, slug, limit),
    exportPage: (slug, pageId) => ipcRenderer.invoke(IPC_CHANNELS.REPO_WIKI_EXPORT_PAGE, slug, pageId),
    checkAutoUpdates: () => ipcRenderer.invoke(IPC_CHANNELS.REPO_WIKI_CHECK_AUTO_UPDATE),
  },
  recordReplay: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.RECORD_REPLAY_STATE),
    stopAndKeep: () => ipcRenderer.invoke(IPC_CHANNELS.RECORD_REPLAY_STOP_KEEP),
    discard: () => ipcRenderer.invoke(IPC_CHANNELS.RECORD_REPLAY_DISCARD),
    onChanged: (cb) => subscribeQoder<RecordingUiState>(IPC_CHANNELS.RECORD_REPLAY_CHANGED, cb),
    onContinue: (cb) => subscribeQoder<RecordingContinuePayload>(IPC_CHANNELS.RECORD_REPLAY_CONTINUE, cb),
  },
  automations: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.AUTOMATIONS_LIST),
    create: (input) => ipcRenderer.invoke(IPC_CHANNELS.AUTOMATIONS_CREATE, input),
    update: (id, patch) => ipcRenderer.invoke(IPC_CHANNELS.AUTOMATIONS_UPDATE, id, patch),
    delete: (id) => ipcRenderer.invoke(IPC_CHANNELS.AUTOMATIONS_DELETE, id),
    runNow: (id) => ipcRenderer.invoke(IPC_CHANNELS.AUTOMATIONS_RUN_NOW, id),
    cancel: (id) => ipcRenderer.invoke(IPC_CHANNELS.AUTOMATIONS_CANCEL, id),
    setKeepAwake: (enabled) => ipcRenderer.invoke(IPC_CHANNELS.AUTOMATIONS_SET_KEEP_AWAKE, enabled),
    onChanged: (cb) => subscribeQoder<AutomationsSnapshot>(IPC_CHANNELS.AUTOMATIONS_CHANGED, cb),
  },
  usage: {
    report: (filter) => ipcRenderer.invoke(IPC_CHANNELS.USAGE_REPORT, filter ?? {}),
    setPrice: (modelKey, price) => ipcRenderer.invoke(IPC_CHANNELS.USAGE_SET_PRICE, modelKey, price),
    onChanged: (cb) => subscribeQoder<null>(IPC_CHANNELS.USAGE_CHANGED, () => cb()),
  },
  checkpoints: {
    list: (sessionId) => ipcRenderer.invoke(IPC_CHANNELS.CHECKPOINTS_LIST, sessionId),
    status: () => ipcRenderer.invoke(IPC_CHANNELS.CHECKPOINTS_STATUS),
    create: (sessionId) => ipcRenderer.invoke(IPC_CHANNELS.CHECKPOINTS_CREATE, sessionId),
    restore: (sessionId, checkpointId) =>
      ipcRenderer.invoke(IPC_CHANNELS.CHECKPOINTS_RESTORE, sessionId, checkpointId),
    turnChanges: (sessionId) => ipcRenderer.invoke(IPC_CHANNELS.CHECKPOINTS_TURN_CHANGES, sessionId),
    fileDiff: (sessionId, file) => ipcRenderer.invoke(IPC_CHANNELS.CHECKPOINTS_FILE_DIFF, sessionId, file),
    rejectFile: (sessionId, file) => ipcRenderer.invoke(IPC_CHANNELS.CHECKPOINTS_REJECT_FILE, sessionId, file),
    rejectAll: (sessionId, files) => ipcRenderer.invoke(IPC_CHANNELS.CHECKPOINTS_REJECT_ALL, sessionId, files),
  },
  engine: {
    getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.ENGINE_STATUS),
    restart: () => ipcRenderer.invoke(IPC_CHANNELS.ENGINE_RESTART),
    onStateChanged: (cb) => subscribeQoder<EngineStatusDto>(IPC_CHANNELS.ENGINE_STATE_CHANGED, cb),
  },
  webSearch: {
    status: () => ipcRenderer.invoke(IPC_CHANNELS.WEB_SEARCH_STATUS),
    setProvider: (provider) => ipcRenderer.invoke(IPC_CHANNELS.WEB_SEARCH_SET_PROVIDER, provider),
    setKey: (provider, key) => ipcRenderer.invoke(IPC_CHANNELS.WEB_SEARCH_SET_KEY, provider, key),
    test: (query) => ipcRenderer.invoke(IPC_CHANNELS.WEB_SEARCH_TEST, query),
  },
  preview: {
    grant: (sessionId, filePath) => ipcRenderer.invoke(IPC_CHANNELS.PREVIEW_GRANT, sessionId, filePath),
    revoke: (grantId) => ipcRenderer.invoke(IPC_CHANNELS.PREVIEW_REVOKE, grantId),
    pick: (sessionId, defaultDir) => ipcRenderer.invoke(IPC_CHANNELS.PREVIEW_PICK, sessionId, defaultDir),
    fileAction: (sessionId, filePath, action) => ipcRenderer.invoke(IPC_CHANNELS.FILE_ACTION, sessionId, filePath, action),
    saveAnnotated: (sessionId, sourcePath, pngBase64) =>
      ipcRenderer.invoke(IPC_CHANNELS.PREVIEW_SAVE_ANNOTATED, sessionId, sourcePath, pngBase64),
    checkFresh: (grantId) => ipcRenderer.invoke(IPC_CHANNELS.PREVIEW_CHECK_FRESH, grantId),
    parseOffice: (sessionId, filePath) => ipcRenderer.invoke(IPC_CHANNELS.PREVIEW_PARSE_OFFICE, sessionId, filePath),
  },
  files: {
    root: (cwd) => ipcRenderer.invoke(IPC_CHANNELS.FILES_ROOT, cwd),
    list: (cwd, rel) => ipcRenderer.invoke(IPC_CHANNELS.FILES_LIST, cwd, rel),
    search: (cwd, query) => ipcRenderer.invoke(IPC_CHANNELS.FILES_SEARCH, cwd, query),
    preview: (cwd, rel) => ipcRenderer.invoke(IPC_CHANNELS.FILES_PREVIEW, cwd, rel),
    openDefault: (cwd, rel) => ipcRenderer.invoke(IPC_CHANNELS.FILES_OPEN_DEFAULT, cwd, rel),
    reveal: (cwd, rel) => ipcRenderer.invoke(IPC_CHANNELS.FILES_REVEAL, cwd, rel),
    copyPath: (cwd, rel) => ipcRenderer.invoke(IPC_CHANNELS.FILES_COPY_PATH, cwd, rel),
  },
  terminal: {
    create: (req) => ipcRenderer.invoke(IPC_CHANNELS.TERMINAL_CREATE, req),
    write: (id, data) => ipcRenderer.invoke(IPC_CHANNELS.TERMINAL_WRITE, id, data),
    resize: (id, cols, rows) => ipcRenderer.invoke(IPC_CHANNELS.TERMINAL_RESIZE, id, cols, rows),
    kill: (id) => ipcRenderer.invoke(IPC_CHANNELS.TERMINAL_KILL, id),
    list: () => ipcRenderer.invoke(IPC_CHANNELS.TERMINAL_LIST),
    scrollback: (id) => ipcRenderer.invoke(IPC_CHANNELS.TERMINAL_SCROLLBACK, id),
    onData: (cb) => subscribeQoder<TerminalDataEvent>(IPC_CHANNELS.TERMINAL_DATA, cb),
    onExit: (cb) => subscribeQoder<TerminalExitEvent>(IPC_CHANNELS.TERMINAL_EXIT, cb),
  },
  attach: {
    pick: (kind) => ipcRenderer.invoke(IPC_CHANNELS.ATTACH_PICK, kind),
    fromPaths: (paths, kind) => ipcRenderer.invoke(IPC_CHANNELS.ATTACH_FROM_PATHS, paths, kind),
  },
  actions: {
    list: (workspace) => ipcRenderer.invoke(IPC_CHANNELS.ACTIONS_LIST, workspace),
    save: (workspace, actions) => ipcRenderer.invoke(IPC_CHANNELS.ACTIONS_SAVE, workspace, actions),
  },
  plugins: {
    snapshot: () => ipcRenderer.invoke(IPC_CHANNELS.PLUGINS_SNAPSHOT),
    setEnabled: (id, enabled) => ipcRenderer.invoke(IPC_CHANNELS.PLUGINS_SET_ENABLED, id, enabled),
    register: (id) => ipcRenderer.invoke(IPC_CHANNELS.PLUGINS_REGISTER, id),
    remove: (id) => ipcRenderer.invoke(IPC_CHANNELS.PLUGINS_REMOVE, id),
    openDir: (id) => ipcRenderer.invoke(IPC_CHANNELS.PLUGINS_OPEN_DIR, id),
    openUi: (id) => ipcRenderer.invoke(IPC_CHANNELS.PLUGINS_OPEN_UI, id),
    createContext: () => ipcRenderer.invoke(IPC_CHANNELS.PLUGINS_CREATE_CONTEXT),
    onChanged: (cb) => subscribeQoder<unknown>(IPC_CHANNELS.PLUGINS_CHANGED, () => cb()),
  },
  mcpApp: {
    readPluginUi: (pluginId, resourceId) => ipcRenderer.invoke(IPC_CHANNELS.MCP_APP_READ_PLUGIN_UI, pluginId, resourceId),
    callPluginTool: (pluginId, toolName, args, timeoutMs) =>
      ipcRenderer.invoke(IPC_CHANNELS.MCP_APP_CALL_PLUGIN_TOOL, pluginId, toolName, args, timeoutMs),
    readArtifact: (sessionId, htmlPath) => ipcRenderer.invoke(IPC_CHANNELS.MCP_APP_READ_ARTIFACT, sessionId, htmlPath),
    saveArtifactState: (sessionId, htmlPath, state) =>
      ipcRenderer.invoke(IPC_CHANNELS.MCP_APP_SAVE_ARTIFACT_STATE, sessionId, htmlPath, state),
    callArtifactTool: (sessionId, htmlPath, toolName, args) =>
      ipcRenderer.invoke(IPC_CHANNELS.MCP_APP_CALL_ARTIFACT_TOOL, sessionId, htmlPath, toolName, args),
  },
  sites: {
    list: (cwd, sessionId) => ipcRenderer.invoke(IPC_CHANNELS.SITES_LIST, cwd, sessionId),
    create: (cwd, name, sessionId) => ipcRenderer.invoke(IPC_CHANNELS.SITES_CREATE, cwd, name, sessionId),
  },
  browser: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_GET_STATE),
    open: (url) => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_OPEN, url),
    close: () => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_CLOSE),
    navigate: (url, tabId) => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_NAVIGATE, url, tabId),
    back: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_BACK, tabId),
    forward: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_FORWARD, tabId),
    reload: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_RELOAD, tabId),
    newTab: (url) => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_NEW_TAB, url),
    switchTab: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_SWITCH_TAB, tabId),
    closeTab: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_CLOSE_TAB, tabId),
    closeOtherTabs: (tabId) => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_CLOSE_OTHER_TABS, tabId),
    setBounds: (bounds, visible) => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_SET_BOUNDS, bounds, visible),
    clearData: () => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_CLEAR_DATA),
    onStateChanged: (cb) => subscribeQoder<BrowserStateSnapshot>(IPC_CHANNELS.BROWSER_STATE_CHANGED, cb),
    onEvent: (cb) => subscribeQoder<BrowserEvent>(IPC_CHANNELS.BROWSER_EVENT, cb),
  },
  browserConnector: {
    getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_CONNECTOR_STATUS),
    setEnabled: (enabled) => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_CONNECTOR_SET_ENABLED, enabled),
    installHost: () => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_CONNECTOR_INSTALL_HOST),
    removeHost: () => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_CONNECTOR_REMOVE_HOST),
    installExtension: () => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_CONNECTOR_INSTALL_EXTENSION),
    uninstallExtension: () => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_CONNECTOR_UNINSTALL_EXTENSION),
    generateCode: () => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_CONNECTOR_GENERATE_CODE),
    revoke: () => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_CONNECTOR_REVOKE),
    setActive: (instanceId) => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_CONNECTOR_SET_ACTIVE, instanceId),
    setSite: (origin, decision, readOnly) => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_CONNECTOR_SET_SITE, origin, decision, readOnly),
    removeSite: (origin) => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_CONNECTOR_REMOVE_SITE, origin),
    clearLog: () => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_CONNECTOR_CLEAR_LOG),
    openExtensionsPage: (browser) => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_CONNECTOR_OPEN_EXTENSIONS, browser),
    onChanged: (cb) => subscribeQoder<import('./shared/browserConnector').BrowserConnectorStatus>(IPC_CHANNELS.BROWSER_CONNECTOR_CHANGED, cb),
  },
  sideTasks: {
    create: (input) => ipcRenderer.invoke(IPC_CHANNELS.SIDE_TASKS_CREATE, input),
    close: (sessionId) => ipcRenderer.invoke(IPC_CHANNELS.SIDE_TASKS_CLOSE, sessionId),
    reopen: (sessionId) => ipcRenderer.invoke(IPC_CHANNELS.SIDE_TASKS_REOPEN, sessionId),
    cleanup: (input) => ipcRenderer.invoke(IPC_CHANNELS.SIDE_TASKS_CLEANUP, input),
  },
  worktrees: {
    snapshot: () => ipcRenderer.invoke(IPC_CHANNELS.WORKTREES_SNAPSHOT),
    check: (repoPath) => ipcRenderer.invoke(IPC_CHANNELS.WORKTREES_CHECK, repoPath),
    create: (input) => ipcRenderer.invoke(IPC_CHANNELS.WORKTREES_CREATE, input),
    remove: (input) => ipcRenderer.invoke(IPC_CHANNELS.WORKTREES_DELETE, input),
    restore: (id) => ipcRenderer.invoke(IPC_CHANNELS.WORKTREES_RESTORE, id),
    reveal: (id) => ipcRenderer.invoke(IPC_CHANNELS.WORKTREES_REVEAL, id),
  },
  dnd: {
    getPathForFile: (file) => {
      try {
        if (file && typeof webUtils?.getPathForFile === 'function') {
          const p = webUtils.getPathForFile(file as File);
          if (p) return p;
        }
      } catch {
        // Synthetic File without disk backing
      }
      const legacy = (file as { path?: unknown } | null)?.path;
      return typeof legacy === 'string' ? legacy : '';
    },
    inspectPaths: (paths) => ipcRenderer.invoke(IPC_CHANNELS.DND_INSPECT_PATHS, paths),
    startFileDrag: (filePath) => {
      ipcRenderer.send(IPC_CHANNELS.DND_START_FILE_DRAG, filePath);
    },
  },
  app: {
    getInfo: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_INFO),
    openDataDir: () => ipcRenderer.invoke(IPC_CHANNELS.APP_OPEN_DATA_DIR),
    openExternal: (url, opts) => ipcRenderer.invoke(IPC_CHANNELS.APP_OPEN_EXTERNAL, url, opts),
    showInFolder: (filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.APP_SHOW_IN_FOLDER, filePath),
    getLaunchContext: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_LAUNCH_CONTEXT),
    capturePage: (filename) => ipcRenderer.invoke(IPC_CHANNELS.APP_CAPTURE_PAGE, filename),
    isE2E: process.env.QODER_E2E === '1',
    signalCaptureDone: (ok, error) => ipcRenderer.invoke(IPC_CHANNELS.APP_CAPTURE_DONE, ok, error),
    logRenderer: (level, message) => ipcRenderer.invoke(IPC_CHANNELS.APP_RENDERER_LOG, level, message),
    onDeepLink: (cb) => subscribeQoder<DeepLinkPayload>(IPC_CHANNELS.APP_DEEP_LINK, cb),
    onFocusComposer: (cb) => subscribeQoder<void>(IPC_CHANNELS.APP_FOCUS_COMPOSER, () => cb()),
    setAttentionBadge: (count) => ipcRenderer.invoke(IPC_CHANNELS.ATTENTION_SET_BADGE, count),
  },
};

// Expose the APIs
contextBridge.exposeInMainWorld('electron', electronAPI);
contextBridge.exposeInMainWorld('appConfig', appConfigAPI);
contextBridge.exposeInMainWorld('qoder', qoderAPI);

// Type declaration for TypeScript
declare global {
  interface Window {
    electron: ElectronAPI;
    appConfig: AppConfigAPI;
    qoder: QoderApi;
  }
}
