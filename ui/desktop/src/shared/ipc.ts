import type { GlobalSearchRequest, GlobalSearchResult } from './search';
import type { AgentEngineType, AppSettings, ModelOverride, ThinkingEffort } from './settings';
import type {
  AutomationCreateInput,
  AutomationRecord,
  AutomationsSnapshot,
  AutomationUpdateInput,
} from './automations';
import type { CheckpointRecord, CheckpointRestoreResult, TurnChanges, TurnFileDiff } from './checkpoints';
import type { UsageFilter, UsagePrice, UsageReport } from './usage';
import type { SendChatRequest, StreamEvent } from './chat';
import type { WorkspaceAction } from './actions';
import type { IncomingAttachmentCandidate } from './dnd';
import type { ShareDoc, ShareFormat, SharePreview, ShareSaveRequest, ShareSaveResult } from './shareExport';
import type { LocalSubagentProfile, LocalSubagentProfileInput, SubagentActivity } from './subagents';
import type { FileActionKind, FileActionResult, PreviewGrant } from './filePreview';
import type { TaskRecap } from './recap';
import type { BrowserConnectorStatus } from './browserConnector';
import type { GoalInput, TaskGoal } from './goal';
import type { HookBlockRule, HookRunRecord, HooksSnapshot, HookTurn } from './hooks';
import type {
  ModelConnectRequest,
  ModelDescriptor,
  SafeProviderView,
  SaveModelInput,
  ValidationResult,
} from './models';
import type { SearchHit, SessionDetail, SessionStateFile, SessionSummary } from './session';
import type {
  ApprovalDecision,
  ApprovalRequest,
  PermissionAuditEntryDto,
  AskUserRequest,
  AskUserResponse,
  BackgroundProcessInfo,
  TodoItem,
} from './tools';
import type {
  CreateSkillInput,
  MemoryEntry,
  MemoryScope,
  RuleDoc,
  SaveMemoryInput,
  SkillDescriptor,
} from './knowledge';
import type { AddMcpServerInput, McpServerStatus } from './mcp';
import type { DesktopPetState, PetActionPayload, PetCatalogEntry, PetPhase, PetPointerSample, PetSheetPayload, PetdexImportResult } from './pet';
import type { RecordingContinuePayload, RecordingUiState } from './recordReplay';
import type {
  RepoWikiSnapshot,
  WikiCardRecord,
  WikiGenerationOptions,
  WikiGenerationState,
  WikiPageDetails,
  WikiPageMetaRecord,
  WikiRepoDetails,
  WikiRepoSummary,
  WikiSearchHitView,
  WikiSettingsPatch,
} from './repoWiki';
import type {
  AppShotPayload,
  ComputerAppInfo,
  ComputerUseBannerState,
  ComputerUseRuntimeStatus,
} from './computerUse';
import type { PathInspectionResult, WorkspacePathValidationResult } from './dnd';
import type {
  TerminalCreateRequest,
  TerminalDataEvent,
  TerminalExitEvent,
  TerminalInfo,
  WorkspaceListResult,
  WorkspacePreview,
  WorkspaceSearchResult,
} from './workspaceTools';
import type { PluginsSnapshot } from './plugins';
import type { WebSearchProvider, WebSearchStatus, WebSearchTestResult } from './webSearch';
import type { BrowserBounds, BrowserEvent, BrowserStateSnapshot } from './inAppBrowser';
import type {
  WorktreeCreateInput,
  WorktreeCreateResult,
  WorktreeDeleteInput,
  WorktreeDeleteResult,
  WorktreeEligibility,
  WorktreeRecord,
  WorktreeSnapshot,
} from './worktrees';

export const IPC_CHANNELS = {
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_MAXIMIZE_TOGGLE: 'window:maximize-toggle',
  WINDOW_CLOSE: 'window:close',
  WINDOW_IS_MAXIMIZED: 'window:is-maximized',
  WINDOW_STATE_CHANGED: 'window:state-changed',
  WINDOW_SET_ZOOM: 'window:set-zoom',
  WINDOW_TOGGLE_FULLSCREEN: 'window:toggle-fullscreen',
  WINDOW_RELOAD: 'window:reload',
  WINDOW_FORCE_RELOAD: 'window:force-reload',

  SETTINGS_GET: 'settings:get',
  SETTINGS_UPDATE: 'settings:update',
  SETTINGS_RESET: 'settings:reset',
  SETTINGS_CHANGED: 'settings:changed',
  SETTINGS_NETWORK_DIAGNOSTICS: 'settings:networkDiagnostics',
  SETTINGS_PROXY_STATUS: 'settings:proxy-status',
  SETTINGS_WORKSPACE_SCAN: 'settings:workspaceScan',

  WORKSPACE_PICK_FOLDER: 'workspace:pick-folder',
  WORKSPACE_VALIDATE_PATH: 'workspace:validate-path',
  WORKSPACES_LIST: 'workspaces:list',
  WORKSPACES_ADD: 'workspaces:add',
  WORKSPACES_REMOVE: 'workspaces:remove',
  WORKSPACES_UPDATE: 'workspaces:update',

  DND_INSPECT_PATHS: 'dnd:inspect-paths',
  DND_START_FILE_DRAG: 'dnd:start-file-drag',

  CHAT_SEND: 'chat-session:send',
  CHAT_STOP: 'chat-session:stop',
  CHAT_STREAM_EVENT: 'chat-session:stream-event',

  SESSIONS_LIST: 'sessions:list',
  SESSIONS_CREATE: 'sessions:create',
  SESSIONS_PREPARE: 'sessions:prepare',
  SESSIONS_LOAD: 'sessions:load',
  SESSIONS_FORK: 'sessions:fork',
  SESSIONS_BRANCH: 'sessions:branch',
  SESSIONS_SET_FILE_ACCESS: 'sessions:set-file-access',
  ACTIONS_LIST: 'actions:list',
  ATTACH_PICK: 'attach:pick',
  ATTACH_FROM_PATHS: 'attach:from-paths',
  ACTIONS_SAVE: 'actions:save',
  SESSIONS_FILE_ACCESS_ACK: 'sessions:file-access-ack',
  SESSIONS_SEND: 'sessions:send',
  SESSIONS_STOP: 'sessions:stop',
  SESSIONS_RENAME: 'sessions:rename',
  SESSIONS_PIN: 'sessions:pin',
  SESSIONS_UNREAD: 'sessions:unread',
  SESSIONS_ARCHIVE: 'sessions:archive',
  SESSIONS_DELETE: 'sessions:delete',
  SESSIONS_CLEAR_ARCHIVED: 'sessions:clear-archived',
  SESSIONS_SAVE_DRAFT: 'sessions:save-draft',
  SESSIONS_UPDATE_RUNTIME: 'sessions:update-runtime',
  SESSIONS_EXPORT: 'sessions:export',
  SESSIONS_SHARE_PREVIEW: 'sessions:share-preview',
  SESSIONS_SHARE_SAVE: 'sessions:share-save',
  SESSIONS_SHARE_DEFAULT_DIR: 'sessions:share-default-dir',
  SESSIONS_SEARCH: 'sessions:search',
  GLOBAL_SEARCH: 'search:global',
  MEDIA_FETCH_IMAGE: 'media:fetch-image',
  MEDIA_READ_GENERATED: 'media:read-generated',
  MEDIA_REVEAL_GENERATED: 'media:reveal-generated',
  SESSIONS_DAILY_COUNTS: 'sessions:daily-counts',

  PREVIEW_GRANT: 'preview:grant',
  PREVIEW_REVOKE: 'preview:revoke',
  PREVIEW_PICK: 'preview:pick',
  PREVIEW_SAVE_ANNOTATED: 'preview:save-annotated',
  PREVIEW_CHECK_FRESH: 'preview:check-fresh',
  PREVIEW_PARSE_OFFICE: 'preview:parse-office',
  FILE_ACTION: 'files:action',
  ARTIFACTS_ADD: 'artifacts:add',

  MODELS_LIST: 'models:list',
  MODELS_CONNECT: 'models:connect',
  MODELS_VALIDATE_PROVIDER: 'models:validate-provider',
  MODELS_SAVE: 'models:save',
  MODELS_DELETE_PROVIDER: 'models:delete-provider',
  MODELS_SAVE_OVERRIDES: 'models:save-overrides',
  MODELS_SET_CONTEXT_WINDOWS: 'models:set-context-windows',
  MODELS_SET_CAPABILITIES: 'models:set-capabilities',

  APPROVAL_REQUEST: 'tools:approval-request',
  APPROVAL_RESPOND: 'tools:approval-respond',
  APPROVAL_PENDING: 'tools:approval-pending',
  PERMISSIONS_SET_TOOL_POLICIES: 'permissions:set-tool-policies',
  PERMISSIONS_AUDIT_LIST: 'permissions:audit-list',
  PERMISSIONS_AUDIT_CLEAR: 'permissions:audit-clear',
  ASK_USER_REQUEST: 'tools:ask-user-request',
  ASK_USER_RESPOND: 'tools:ask-user-respond',
  PROCESSES_LIST: 'processes:list',
  PROCESSES_KILL: 'processes:kill',
  PROCESSES_UPDATE: 'processes:update',
  TODOS_UPDATE: 'todos:update',
  SUBAGENTS_ACTIVITY: 'subagents:activity',
  SUBAGENTS_STOP: 'subagents:stop',
  SUBAGENTS_LIST_LOCAL: 'subagents:list-local',
  SUBAGENTS_SAVE_LOCAL: 'subagents:save-local',
  SUBAGENTS_DELETE_LOCAL: 'subagents:delete-local',
  SUBAGENTS_OPEN_WINDOW: 'subagents:open-window',
  SUBAGENTS_FOCUS_PARENT: 'subagents:focus-parent',
  SUBAGENTS_JUMP_PARENT: 'subagents:jump-parent',
  RECAP_GET: 'recap:get',
  RECAP_UPDATED: 'recap:updated',
  GOAL_GET: 'goal:get',
  GOAL_SET: 'goal:set',
  GOAL_CLEAR: 'goal:clear',
  GOAL_UPDATED: 'goal:updated',
  ATTENTION_SET_BADGE: 'attention:set-badge',
  HOOKS_SNAPSHOT: 'hooks:snapshot',
  HOOKS_TURNS: 'hooks:turns',
  HOOKS_SET_ENABLED: 'hooks:set-enabled',
  HOOKS_SAVE_RULES: 'hooks:save-rules',
  HOOKS_TEST: 'hooks:test',
  HOOKS_CHANGED: 'hooks:changed',

  MEMORY_LIST: 'knowledge:memory-list',
  MEMORY_GET: 'knowledge:memory-get',
  MEMORY_SAVE: 'knowledge:memory-save',
  MEMORY_DELETE: 'knowledge:memory-delete',
  MEMORY_SEARCH: 'knowledge:memory-search',
  RULES_LOAD: 'knowledge:rules-load',
  RULES_SAVE_GLOBAL: 'knowledge:rules-save-global',
  RULES_SAVE_PROJECT: 'knowledge:rules-save-project',
  SKILLS_LIST: 'knowledge:skills-list',
  SKILLS_GET: 'knowledge:skills-get',
  SKILLS_CREATE: 'knowledge:skills-create',
  SKILLS_UPDATE: 'knowledge:skills-update',
  SKILLS_SET_ENABLED: 'knowledge:skills-set-enabled',
  SKILLS_IMPORT_FOLDER: 'knowledge:skills-import-folder',
  SKILLS_OPEN_DIR: 'knowledge:skills-open-dir',

  MCP_LIST: 'mcp:list',
  MCP_ADD_SERVER: 'mcp:add-server',
  MCP_REMOVE_SERVER: 'mcp:remove-server',
  MCP_SET_ENABLED: 'mcp:set-enabled',
  MCP_SET_TRUSTED: 'mcp:set-trusted',
  MCP_RESTART: 'mcp:restart',
  MCP_CALL_TOOL: 'mcp:call-tool',
  MCP_SET_OAUTH_TOKEN: 'mcp:set-oauth-token',
  MCP_CLEAR_OAUTH_TOKEN: 'mcp:clear-oauth-token',
  MCP_OAUTH_AUTHORIZE: 'mcp:oauth-authorize',
  MCP_OAUTH_CLEAR: 'mcp:oauth-clear',
  MCP_OAUTH_REFRESH: 'mcp:oauth-refresh',
  MCP_STATUS_CHANGED: 'mcp:status-changed',
  MCP_CHECK: 'mcp:check',
  MCP_UPDATE_SERVER: 'mcp:update-server',

  PET_GET_STATE: 'desktop-pet:state-get',
  PET_SET_ENABLED: 'desktop-pet:set-enabled',
  PET_SET_SIZE: 'desktop-pet:set-size-percent',
  PET_SET_ACTIVE: 'desktop-pet:set-active-pet',
  PET_CATALOG: 'desktop-pet:catalog',
  PET_ACTION: 'desktop-pet:action',
  PET_SET_CLICKABLE: 'desktop-pet:set-clickable',
  PET_WINDOW_INFO: 'desktop-pet:window-info',
  PET_STATE_CHANGED: 'desktop-pet:state',
  PET_POINTER_SAMPLE: 'desktop-pet:pointer-sample',
  PET_SIMULATE_ACTIVITY: 'companion-activity:set-demo',
  PET_CAPTURE_SHOTS: 'desktop-pet:capture-shots',
  PET_SHEET: 'desktop-pet:sheet',
  PETDEX_LIST: 'petdex:list',
  PETDEX_IMPORT_FOLDER: 'petdex:import-folder',
  PETDEX_IMPORT_ZIP: 'petdex:import-zip',
  PETDEX_REMOVE: 'petdex:remove',

  COMPUTER_USE_STATUS: 'computer-use:status',
  COMPUTER_USE_PING: 'computer-use:ping',
  COMPUTER_USE_LIST_APPS: 'computer-use:list-apps',
  COMPUTER_USE_CAPTURE_APPSHOT: 'computer-use:capture-appshot',
  COMPUTER_USE_APPSHOT_CAPTURED: 'computer-use:appshot-captured',
  COMPUTER_USE_BANNER_STATE: 'computer-use:banner-state',
  COMPUTER_USE_CANCEL_ACTIVE: 'computer-use:cancel-active',
  COMPUTER_USE_BANNER_CHANGED: 'computer-use:banner-changed',

  RECORD_REPLAY_STATE: 'record-replay:state',
  RECORD_REPLAY_STOP_KEEP: 'record-replay:stop-keep',
  RECORD_REPLAY_DISCARD: 'record-replay:discard',
  RECORD_REPLAY_CHANGED: 'record-replay:changed',
  RECORD_REPLAY_CONTINUE: 'record-replay:continue',

  REPO_WIKI_STATE: 'repo-wiki:state',
  REPO_WIKI_CHANGED: 'repo-wiki:changed',
  REPO_WIKI_REPO: 'repo-wiki:repo',
  REPO_WIKI_PAGE: 'repo-wiki:page',
  REPO_WIKI_GENERATE: 'repo-wiki:generate',
  REPO_WIKI_PAUSE: 'repo-wiki:pause',
  REPO_WIKI_RESUME: 'repo-wiki:resume',
  REPO_WIKI_CANCEL: 'repo-wiki:cancel',
  REPO_WIKI_PIN_REPO: 'repo-wiki:pin-repo',
  REPO_WIKI_PIN_PAGE: 'repo-wiki:pin-page',
  REPO_WIKI_PIN_CARD: 'repo-wiki:pin-card',
  REPO_WIKI_DELETE_CARD: 'repo-wiki:delete-card',
  REPO_WIKI_REGEN_CARD: 'repo-wiki:regenerate-card',
  REPO_WIKI_DELETE_PAGE: 'repo-wiki:delete-page',
  REPO_WIKI_SET_AUTO_UPDATE: 'repo-wiki:set-auto-update',
  REPO_WIKI_SET_REPO_OPTIONS: 'repo-wiki:set-repo-options',
  REPO_WIKI_SET_SETTINGS: 'repo-wiki:set-settings',
  REPO_WIKI_SEARCH: 'repo-wiki:search',
  REPO_WIKI_EXPORT_PAGE: 'repo-wiki:export-page',
  REPO_WIKI_CHECK_AUTO_UPDATE: 'repo-wiki:check-auto-update',

  WORKTREES_SNAPSHOT: 'worktrees:snapshot',
  WORKTREES_CHECK: 'worktrees:check',
  WORKTREES_CREATE: 'worktrees:create',
  WORKTREES_DELETE: 'worktrees:delete',
  WORKTREES_RESTORE: 'worktrees:restore',
  WORKTREES_REVEAL: 'worktrees:reveal',

  AUTOMATIONS_LIST: 'automations:list',
  AUTOMATIONS_CREATE: 'automations:create',
  AUTOMATIONS_UPDATE: 'automations:update',
  AUTOMATIONS_DELETE: 'automations:delete',
  AUTOMATIONS_RUN_NOW: 'automations:runNow',
  AUTOMATIONS_SET_KEEP_AWAKE: 'automations:setKeepAwake',
  AUTOMATIONS_CHANGED: 'automations:changed',
  AUTOMATIONS_CANCEL: 'automations:cancel',
  SESSIONS_CHANGED: 'sessions:changed',
  SIDE_TASKS_CREATE: 'side-tasks:create',
  SIDE_TASKS_CLOSE: 'side-tasks:close',
  SIDE_TASKS_REOPEN: 'side-tasks:reopen',
  SIDE_TASKS_CLEANUP: 'side-tasks:cleanup',
  CHECKPOINTS_LIST: 'checkpoints:list',
  USAGE_REPORT: 'usage:report',
  USAGE_SET_PRICE: 'usage:setPrice',
  USAGE_CHANGED: 'usage:changed',
  CHECKPOINTS_CREATE: 'checkpoints:create',
  CHECKPOINTS_RESTORE: 'checkpoints:restore',
  CHECKPOINTS_STATUS: 'checkpoints:status',
  CHECKPOINTS_TURN_CHANGES: 'checkpoints:turn-changes',
  CHECKPOINTS_FILE_DIFF: 'checkpoints:file-diff',
  CHECKPOINTS_REJECT_FILE: 'checkpoints:reject-file',
  CHECKPOINTS_REJECT_ALL: 'checkpoints:reject-all',


  ENGINE_STATUS: 'engine:status',
  ENGINE_RESTART: 'engine:restart',
  WEB_SEARCH_STATUS: 'web-search:status',
  WEB_SEARCH_SET_PROVIDER: 'web-search:set-provider',
  WEB_SEARCH_SET_KEY: 'web-search:set-key',
  WEB_SEARCH_TEST: 'web-search:test',
  CHAT_ACTIVE_RUNS: 'chat:active-runs',
  ENGINE_STATE_CHANGED: 'engine:state-changed',

  FILES_ROOT: 'files:root',
  FILES_LIST: 'files:list',
  FILES_SEARCH: 'files:search',
  FILES_PREVIEW: 'files:preview',
  FILES_OPEN_DEFAULT: 'files:open-default',
  FILES_REVEAL: 'files:reveal',
  FILES_COPY_PATH: 'files:copy-path',

  TERMINAL_CREATE: 'terminal:create',
  TERMINAL_WRITE: 'terminal:write',
  TERMINAL_RESIZE: 'terminal:resize',
  TERMINAL_KILL: 'terminal:kill',
  TERMINAL_LIST: 'terminal:list',
  TERMINAL_SCROLLBACK: 'terminal:scrollback',
  TERMINAL_DATA: 'terminal:data',
  TERMINAL_EXIT: 'terminal:exit',

  PLUGINS_SNAPSHOT: 'plugins:snapshot',
  PLUGINS_SET_ENABLED: 'plugins:set-enabled',
  PLUGINS_REGISTER: 'plugins:register',
  PLUGINS_REMOVE: 'plugins:remove',
  PLUGINS_OPEN_DIR: 'plugins:open-dir',
  PLUGINS_OPEN_UI: 'plugins:open-ui',
  PLUGINS_CREATE_CONTEXT: 'plugins:create-context',
  PLUGINS_CHANGED: 'plugins:changed',

  MCP_APP_READ_PLUGIN_UI: 'mcp-app:read-plugin-ui',
  MCP_APP_CALL_PLUGIN_TOOL: 'mcp-app:call-plugin-tool',
  MCP_APP_READ_ARTIFACT: 'mcp-app:read-artifact',
  MCP_APP_SAVE_ARTIFACT_STATE: 'mcp-app:save-artifact-state',
  MCP_APP_CALL_ARTIFACT_TOOL: 'mcp-app:call-artifact-tool',

  SITES_LIST: 'sites:list',
  SITES_CREATE: 'sites:create',

  BROWSER_GET_STATE: 'browser:get-state',
  BROWSER_OPEN: 'browser:open',
  BROWSER_CLOSE: 'browser:close',
  BROWSER_NAVIGATE: 'browser:navigate',
  BROWSER_BACK: 'browser:back',
  BROWSER_FORWARD: 'browser:forward',
  BROWSER_RELOAD: 'browser:reload',
  BROWSER_NEW_TAB: 'browser:new-tab',
  BROWSER_SWITCH_TAB: 'browser:switch-tab',
  BROWSER_CLOSE_TAB: 'browser:close-tab',
  BROWSER_CLOSE_OTHER_TABS: 'browser:close-other-tabs',
  BROWSER_SET_BOUNDS: 'browser:set-bounds',
  BROWSER_CLEAR_DATA: 'browser:clear-data',
  BROWSER_STATE_CHANGED: 'browser:state-changed',
  BROWSER_EVENT: 'browser:event',

  BROWSER_CONNECTOR_STATUS: 'browser-connector:status',
  BROWSER_CONNECTOR_SET_ENABLED: 'browser-connector:set-enabled',
  BROWSER_CONNECTOR_INSTALL_HOST: 'browser-connector:install-host',
  BROWSER_CONNECTOR_REMOVE_HOST: 'browser-connector:remove-host',
  BROWSER_CONNECTOR_INSTALL_EXTENSION: 'browser-connector:install-extension',
  BROWSER_CONNECTOR_UNINSTALL_EXTENSION: 'browser-connector:uninstall-extension',
  BROWSER_CONNECTOR_GENERATE_CODE: 'browser-connector:generate-code',
  BROWSER_CONNECTOR_REVOKE: 'browser-connector:revoke',
  BROWSER_CONNECTOR_SET_ACTIVE: 'browser-connector:set-active',
  BROWSER_CONNECTOR_SET_SITE: 'browser-connector:set-site',
  BROWSER_CONNECTOR_REMOVE_SITE: 'browser-connector:remove-site',
  BROWSER_CONNECTOR_CLEAR_LOG: 'browser-connector:clear-log',
  BROWSER_CONNECTOR_OPEN_EXTENSIONS: 'browser-connector:open-extensions',
  BROWSER_CONNECTOR_CHANGED: 'browser-connector:changed',

  APP_GET_INFO: 'app:get-info',
  APP_OPEN_DATA_DIR: 'app:open-data-dir',
  EDIT_PASTE_MATCH_STYLE: 'edit:pasteAndMatchStyle',
  APP_OPEN_EXTERNAL: 'app:open-external',
  APP_SHOW_IN_FOLDER: 'app:show-in-folder',
  APP_GET_LAUNCH_CONTEXT: 'app:get-launch-context',
  APP_CAPTURE_PAGE: 'app:capture-page',
  APP_CAPTURE_DONE: 'app:capture-done',
  APP_RENDERER_LOG: 'app:renderer-log',
  APP_DEEP_LINK: 'app:deep-link',
  APP_FOCUS_COMPOSER: 'app:focus-composer',
} as const;

export interface AppInfo {
  name: string;
  version: string;
  electronVersion: string;
  chromeVersion: string;
  nodeVersion: string;
  platform: string;
  dataDir: string;
}

export interface LaunchContext {
  captureStage: string | null;
  sessionId: string | null;
}

export interface WindowControlApi {
  minimize: () => Promise<void>;
  toggleMaximize: () => Promise<boolean>;
  close: () => Promise<void>;
  isMaximized: () => Promise<boolean>;
  setZoom: (mode: 'reset' | 'in' | 'out') => Promise<number>;
  toggleFullscreen: () => Promise<boolean>;
  reload: () => Promise<void>;
  forceReload: () => Promise<void>;
  onStateChanged: (cb: (state: { isMaximized: boolean; isFullScreen: boolean; isFocused?: boolean }) => void) => () => void;
}

export interface NetworkCheckItem {
  id: string;
  label: string;
  target: string;
  ok: boolean;
  statusCode?: number;
  latencyMs: number;
  message: string;
}

export interface WorkspaceScanResult {
  workspacePath: string;
  indexedFiles: number;
  totalBytes: number;
  worktrees: Array<{ path: string; branch: string; head: string; isBare?: boolean }>;
  securityFindings: Array<{
    file: string;
    line: number;
    rule: string;
    severity: 'low' | 'medium' | 'high';
    preview: string;
  }>;
  gitBranch: string;
  gitDirtyCount: number;
  scannedAt: string;
}

export interface SettingsApi {
  get: () => Promise<AppSettings>;
  update: (patch: Record<string, unknown>) => Promise<AppSettings>;
  reset: () => Promise<AppSettings>;
  onChanged: (cb: (settings: AppSettings) => void) => () => void;
  runNetworkDiagnostics: () => Promise<NetworkCheckItem[]>;
  /** Applies the proxy setting now and says whether the engine still runs with the previous one. */
  proxyStatus: () => Promise<ProxyStatusDto>;
  scanWorkspace: (workspacePath: string) => Promise<WorkspaceScanResult>;
}

export interface WorkspaceRecordDto {
  id: string;
  name: string;
  path: string;
  icon: string;
  color: string;
  indexed: boolean;
}

export interface WorkspaceApi {
  pickFolder: () => Promise<string | null>;
  validatePath: (folderPath: string) => Promise<WorkspacePathValidationResult>;
  list: () => Promise<WorkspaceRecordDto[]>;
  add: (ws: Omit<WorkspaceRecordDto, 'id'>) => Promise<WorkspaceRecordDto>;
  remove: (id: string) => Promise<boolean>;
  update: (id: string, patch: Partial<Pick<WorkspaceRecordDto, 'name' | 'color' | 'icon'>>) => Promise<WorkspaceRecordDto>;
}

export interface DndApi {
  getPathForFile: (file: unknown) => string;
  inspectPaths: (paths: string[]) => Promise<PathInspectionResult[]>;
  startFileDrag: (filePath: string) => void;
}

export interface SessionsApi {
  list: () => Promise<SessionSummary[]>;
  /** Starts the engine session of the task being typed, so that sending does not wait for it. */
  prepare: (cwd: string) => Promise<void>;
  create: (input: {
    title?: string;
    workspaceId?: string | null;
    cwd?: string;
    modelId: string;
    reasoningEffort: ThinkingEffort;
    contextWindow: number;
    isSideTask?: boolean;
    parentSessionId?: string | null;
    systemPrompt?: string;
    allowedTools?: string[];
    clearedFrom?: string;
    agentLabel?: string;
    /** S22a-A: create the task inside a new git worktree of this cwd. */
    worktree?: { enabled?: boolean; name?: string };
  }) => Promise<SessionSummary>;
  load: (sessionId: string) => Promise<SessionDetail | null>;
  fork: (sessionId: string) => Promise<SessionDetail | null>;
  /** New task with the history up to transcript message `uiIndex` (inclusive); the source is unchanged. */
  branch: (sessionId: string, uiIndex: number, uiRoles: Array<'user' | 'assistant'>) => Promise<SessionDetail>;
  /** S18-E: per-task file access; `acknowledge` records that the one-time risk note was accepted. */
  setFileAccess: (sessionId: string, mode: 'workspace' | 'all', acknowledge?: boolean) => Promise<'workspace' | 'all'>;
  fileAccessAcknowledged: () => Promise<boolean>;
  send: (req: SendChatRequest) => Promise<{ runId: string; messageId: string }>;
  stop: (sessionId: string) => Promise<boolean>;
  rename: (sessionId: string, title: string) => Promise<SessionStateFile | null>;
  pin: (sessionId: string, pinned: boolean) => Promise<SessionStateFile | null>;
  setUnread: (sessionId: string, unread: boolean) => Promise<SessionStateFile | null>;
  archive: (sessionId: string, archived: boolean) => Promise<SessionStateFile | null>;
  delete: (sessionId: string) => Promise<boolean>;
  clearArchived: () => Promise<number>;
  saveDraft: (sessionId: string, draft: string) => Promise<SessionStateFile | null>;
  updateRuntime: (
    sessionId: string,
    patch: { modelId?: string; reasoningEffort?: ThinkingEffort; contextWindow?: number; permissionMode?: 'askEveryTime' | 'autoApprove' | 'fullAccess' },
  ) => Promise<SessionStateFile | null>;
  exportHistory: (sessionId: string, format?: 'json' | 'markdown') => Promise<{ saved: boolean; path: string | null }>;
  sharePreview: (doc: ShareDoc, format: ShareFormat, includeImages: boolean) => Promise<SharePreview>;
  shareSave: (req: ShareSaveRequest) => Promise<ShareSaveResult>;
  shareDefaultDir: () => Promise<string>;
  search: (query: string) => Promise<SearchHit[]>;
  globalSearch: (req: GlobalSearchRequest) => Promise<GlobalSearchResult>;
  dailyCounts: () => Promise<Record<string, number>>;
  /** S25: a task was created by the app itself (an automation run); the sidebar reloads. */
  onChanged: (cb: (ev: { sessionId: string }) => void) => () => void;
}

export interface ChatApi {
  send: (req: SendChatRequest) => Promise<{ runId: string; messageId: string }>;
  stop: (sessionId: string) => Promise<boolean>;
  /** S25: turns still running in the bridge, with their events so far (renderer reload resync). */
  activeRuns: () => Promise<import('./runReplay').ActiveRunReplay[]>;
  onStreamEvent: (cb: (event: StreamEvent) => void) => () => void;
}

export interface ModelsApi {
  list: () => Promise<{ providers: SafeProviderView[]; models: ModelDescriptor[] }>;
  connect: (req: ModelConnectRequest) => Promise<ValidationResult>;
  validateProvider: (providerId: string) => Promise<ValidationResult>;
  save: (input: SaveModelInput) => Promise<SafeProviderView>;
  deleteProvider: (providerId: string) => Promise<boolean>;
  saveOverrides: (overrides: Record<string, ModelOverride>) => Promise<Record<string, ModelOverride>>;
  /** S20-I: model id → tokens (8k…2M); rewrites goose's custom provider files. */
  setContextWindows: (windows: Record<string, number>) => Promise<Record<string, number>>;
  setCapabilities: (patch: Record<string, { thinking?: boolean; vision?: boolean }>) => Promise<Record<string, string[]>>;
}

export interface ToolsApi {
  onApprovalRequest: (cb: (req: ApprovalRequest) => void) => () => void;
  respondApproval: (approvalId: string, decision: ApprovalDecision) => Promise<boolean>;
  /** Approvals still waiting in the bridge (re-shown after a renderer reload). */
  pendingApprovals: () => Promise<ApprovalRequest[]>;
  auditList: () => Promise<PermissionAuditEntryDto[]>;
  auditClear: () => Promise<boolean>;
  setToolPolicies: (policies: Record<string, 'allow' | 'ask' | 'deny'>) => Promise<Record<string, 'allow' | 'ask' | 'deny'>>;
  onAskUserRequest: (cb: (req: AskUserRequest) => void) => () => void;
  respondAskUser: (requestId: string, response: AskUserResponse) => Promise<boolean>;
}

export interface ProcessesApi {
  list: () => Promise<BackgroundProcessInfo[]>;
  kill: (processId: string) => Promise<boolean>;
  onUpdate: (cb: (processes: BackgroundProcessInfo[]) => void) => () => void;
}

export interface RecapApi {
  get: (sessionId: string) => Promise<TaskRecap | null>;
  onUpdated: (cb: (recap: TaskRecap) => void) => () => void;
}

export interface GoalApi {
  get: (sessionId: string) => Promise<TaskGoal | null>;
  set: (sessionId: string, input: GoalInput) => Promise<TaskGoal>;
  clear: (sessionId: string) => Promise<boolean>;
  onUpdated: (cb: (ev: { sessionId: string; goal: TaskGoal | null }) => void) => () => void;
}

export interface HooksApi {
  snapshot: (cwd?: string) => Promise<HooksSnapshot>;
  turns: (sessionId: string) => Promise<HookTurn[]>;
  setEnabled: (name: string, enabled: boolean) => Promise<boolean>;
  saveRules: (rules: HookBlockRule[]) => Promise<HookBlockRule[]>;
  test: () => Promise<{ ok: true; record: HookRunRecord } | { ok: false; error: string }>;
  onChanged: (cb: (payload: { sessionId?: string }) => void) => () => void;
}

export interface SubagentsApi {
  getActivity: (parentSessionId: string, subagentSessionId: string) => Promise<SubagentActivity>;
  /** Goose has no per-delegate cancel: this sends session/cancel for the parent turn. */
  stop: (parentSessionId: string) => Promise<boolean>;
  listLocal: (cwd?: string) => Promise<LocalSubagentProfile[]>;
  saveLocal: (input: LocalSubagentProfileInput, cwd?: string) => Promise<LocalSubagentProfile>;
  deleteLocal: (file: string, cwd?: string) => Promise<boolean>;
  openWindow: (parentSessionId: string, subagentSessionId: string, title?: string) => Promise<{ ok: boolean; reused: boolean }>;
  focusParent: (parentSessionId: string) => Promise<boolean>;
  onJumpParent: (cb: (payload: { parentSessionId: string }) => void) => () => void;
}

export interface TodosApi {
  onUpdate: (cb: (payload: { sessionId: string; todos: TodoItem[] }) => void) => () => void;
}

export interface KnowledgeApi {
  listMemories: (scope?: MemoryScope, cwd?: string) => Promise<MemoryEntry[]>;
  getMemory: (slug: string, scope: MemoryScope, cwd?: string) => Promise<MemoryEntry | null>;
  saveMemory: (input: SaveMemoryInput) => Promise<MemoryEntry>;
  deleteMemory: (slug: string, scope: MemoryScope, cwd?: string) => Promise<boolean>;
  searchMemories: (query: string, cwd?: string) => Promise<MemoryEntry[]>;
  loadRules: (cwd?: string) => Promise<RuleDoc[]>;
  saveGlobalRules: (content: string) => Promise<RuleDoc>;
  saveProjectRules: (cwd: string, content: string) => Promise<RuleDoc>;
  listSkills: (cwd?: string) => Promise<SkillDescriptor[]>;
  getSkill: (nameOrSlug: string, cwd?: string) => Promise<SkillDescriptor | null>;
  createSkill: (input: CreateSkillInput) => Promise<SkillDescriptor>;
  updateSkill: (input: import('./knowledge').UpdateSkillInput) => Promise<SkillDescriptor>;
  setSkillEnabled: (slug: string, enabled: boolean, cwd?: string) => Promise<SkillDescriptor[]>;
  importSkillsFolder: (
    folderPath?: string,
    cwd?: string,
  ) => Promise<{ imported: number; skills: SkillDescriptor[] }>;
  openSkillsDir: () => Promise<void>;
}

export interface McpApi {
  list: (cwd?: string) => Promise<McpServerStatus[]>;
  addServer: (input: AddMcpServerInput) => Promise<McpServerStatus[]>;
  removeServer: (name: string) => Promise<McpServerStatus[]>;
  setEnabled: (name: string, enabled: boolean) => Promise<McpServerStatus[]>;
  setTrusted: (name: string, trusted: boolean) => Promise<McpServerStatus[]>;
  restart: (name: string) => Promise<McpServerStatus[]>;
  callTool: (fullToolName: string, args?: Record<string, unknown>) => Promise<{ ok: boolean; output: string; error?: string }>;
  setOAuthToken: (name: string, token: string) => Promise<McpServerStatus[]>;
  clearOAuthToken: (name: string) => Promise<McpServerStatus[]>;
  /** S22c-I: DCR + PKCE flow; the token lands in the vault when the loopback callback completes. */
  authorizeOAuth: (name: string) => Promise<{ ok: boolean; pending?: boolean }>;
  clearOAuth: (name: string) => Promise<McpServerStatus[]>;
  refreshOAuth: (name: string) => Promise<McpServerStatus[]>;
  onStatusChanged: (cb: (servers: McpServerStatus[]) => void) => () => void;
  /** Runs a real MCP handshake against the server and stores the result as its health. */
  check: (name: string) => Promise<McpServerStatus[]>;
  /** Replaces a configured server; blank secret values keep what the vault holds. */
  updateServer: (originalName: string, input: AddMcpServerInput) => Promise<McpServerStatus[]>;
}

export interface PetApi {
  getState: () => Promise<DesktopPetState>;
  setEnabled: (enabled: boolean) => Promise<DesktopPetState>;
  setSize: (sizePercent: number) => Promise<DesktopPetState>;
  setActivePet: (petId: string) => Promise<DesktopPetState>;
  catalog: () => Promise<PetCatalogEntry[]>;
  action: (payload: PetActionPayload) => Promise<void>;
  setClickable: (clickable: boolean) => Promise<void>;
  onStateChanged: (cb: (state: DesktopPetState) => void) => () => void;
  onPointerSample: (cb: (sample: PetPointerSample) => void) => () => void;
  setDemoActivity: (demo: { phase: PetPhase; title: string; detail: string; activityOpen?: boolean }) => Promise<DesktopPetState>;
  captureShots: (opts?: { petOnly?: boolean }) => Promise<{ petShot: string; companionShot: string; petWindowShot?: string; petWindowError?: string }>;
  windowInfo: () => Promise<{ open: boolean; bounds: { x: number; y: number; width: number; height: number } | null }>;
  /** S22c-J: spritesheet of an installed Petdex pet as a data URL (null for unknown ids). */
  sheet: (petId: string) => Promise<PetSheetPayload | null>;
  importPetdexFolder: (folderPath?: string) => Promise<PetdexImportResult>;
  importPetdexZip: (zipPath?: string) => Promise<PetdexImportResult>;
  removePetdex: (idOrSlug: string) => Promise<PetdexImportResult>;
}

export interface ComputerUseApi {
  getStatus: () => Promise<ComputerUseRuntimeStatus>;
  /** Real check: MCP handshake with the computer-use server plus UI Automation availability. */
  ping: () => Promise<{ ok: boolean; version: string; dpiAware: boolean; toolCount?: number; latencyMs?: number }>;
  listApps: (includeAll?: boolean) => Promise<ComputerAppInfo[]>;
  captureAppShot: (opts?: { allowSelf?: boolean; emitEvent?: boolean }) => Promise<AppShotPayload>;
  /** S22a-B: a shortcut/loopback trigger captured a window; the attachment goes into the composer. */
  onAppShotCaptured: (cb: (payload: AppShotPayload) => void) => () => void;
  getBannerState: () => Promise<ComputerUseBannerState>;
  cancelActive: () => Promise<boolean>;
  onBannerStateChanged: (cb: (state: ComputerUseBannerState) => void) => () => void;
}

export interface ArtifactAddResult {
  ok: boolean;
  canceled?: boolean;
  path?: string;
  name?: string;
  size?: number;
  error?: string;
}

export interface ArtifactsApi {
  /** S22c-M: pick an existing file (open dialog) and add it to the task artifacts without calling the agent. */
  add: (sessionId: string, filePath?: string) => Promise<ArtifactAddResult>;
}

export interface RepoWikiApi {
  state: () => Promise<RepoWikiSnapshot>;
  onChanged: (cb: (snapshot: RepoWikiSnapshot) => void) => () => void;
  repo: (slug: string) => Promise<WikiRepoDetails>;
  page: (slug: string, pageId: string) => Promise<WikiPageDetails | null>;
  generate: (slug: string, opts?: WikiGenerationOptions) => Promise<WikiGenerationState | null>;
  pause: (slug: string) => Promise<WikiGenerationState | null>;
  resume: (slug: string) => Promise<WikiGenerationState | null>;
  cancel: (slug: string) => Promise<WikiGenerationState | null>;
  pinRepo: (slug: string) => Promise<WikiRepoSummary>;
  pinPage: (slug: string, pageId: string) => Promise<WikiPageMetaRecord[]>;
  pinCard: (slug: string, cardId: string) => Promise<WikiCardRecord[]>;
  deleteCard: (slug: string, cardId: string) => Promise<WikiCardRecord[]>;
  regenerateCard: (slug: string, cardId: string) => Promise<WikiCardRecord[]>;
  deletePage: (slug: string, pageId: string) => Promise<WikiPageMetaRecord[]>;
  setAutoUpdate: (slug: string, enabled: boolean) => Promise<WikiRepoSummary>;
  setRepoOptions: (slug: string, patch: { language?: 'auto' | 'en' | 'ru'; modelId?: string }) => Promise<WikiRepoSummary>;
  setSettings: (patch: WikiSettingsPatch) => Promise<RepoWikiSnapshot>;
  search: (query: string, slug?: string, limit?: number) => Promise<WikiSearchHitView[]>;
  exportPage: (slug: string, pageId: string) => Promise<string>;
  checkAutoUpdates: () => Promise<Array<{ slug: string; updated: boolean; reason?: string }>>;
}

export interface RecordReplayApi {
  getState: () => Promise<RecordingUiState>;
  stopAndKeep: () => Promise<RecordingUiState>;
  discard: () => Promise<RecordingUiState>;
  onChanged: (cb: (state: RecordingUiState) => void) => () => void;
  onContinue: (cb: (payload: RecordingContinuePayload) => void) => () => void;
}

export interface DeepLinkPayload {
  kind: 'new-task' | 'settings' | 'session' | 'automations';
  prompt?: string;
  settingsTab?: string;
  sessionId?: string;
  rawUrl: string;
}

export interface AutomationsApi {
  list: () => Promise<AutomationsSnapshot>;
  create: (input: AutomationCreateInput) => Promise<AutomationRecord>;
  update: (id: string, patch: AutomationUpdateInput) => Promise<AutomationRecord | null>;
  delete: (id: string) => Promise<boolean>;
  runNow: (id: string) => Promise<{ ok: boolean; sessionId?: string; error?: string }>;
  /** S25: cancels a running automation (its turn gets session/cancel). */
  cancel: (id: string) => Promise<boolean>;
  setKeepAwake: (enabled: boolean) => Promise<AutomationsSnapshot>;
  onChanged: (cb: (snapshot: AutomationsSnapshot) => void) => () => void;
}

export interface UsageApi {
  report: (filter?: UsageFilter) => Promise<UsageReport>;
  setPrice: (modelKey: string, price: UsagePrice | null) => Promise<UsageReport>;
  onChanged: (cb: () => void) => () => void;
}

export interface CheckpointsApi {
  list: (sessionId: string) => Promise<CheckpointRecord[]>;
  /** S25: whether git is available (checkpoints use a shadow git repository). */
  status: () => Promise<{ available: boolean; version?: string; error?: string }>;
  create: (sessionId: string) => Promise<CheckpointRecord | null>;
  restore: (sessionId: string, checkpointId: string) => Promise<CheckpointRestoreResult>;
  turnChanges: (sessionId: string) => Promise<TurnChanges>;
  fileDiff: (sessionId: string, path: string) => Promise<TurnFileDiff>;
  rejectFile: (sessionId: string, path: string) => Promise<{ path: string; action: 'restored' | 'removed' }>;
  rejectAll: (sessionId: string, paths: string[]) => Promise<Array<{ path: string; action: 'restored' | 'removed' }>>;
}

/** Settings → Network → Proxy as applied: Electron now, the engine at its next start. */
export interface ProxyStatusDto {
  mode: 'system' | 'manual' | 'off';
  /** What the app's own requests use: 'system', 'direct' or the proxy rules. */
  electron: string;
  error?: string;
  engineRestartNeeded: boolean;
}

export interface EngineStatusDto {
  configuredEngine: AgentEngineType;
  runningEngine: AgentEngineType | null;
  running: boolean;
  gooseAvailable: boolean;
  gooseBinaryPath: string | null;
  opencodeAvailable: boolean;
  dataRoot: string;
  lastError?: string;
  /** S25 supervisor: running | restarting | down; external backends are not supervised. */
  supervisor?: 'running' | 'restarting' | 'down' | 'external';
  restarts?: number;
  canRestart?: boolean;
  /** Set once after a restart: the task that was loaded into the new backend. */
  reloadedSessionId?: string | null;
}

export interface FilesApi {
  /** The folder the tree shows for a task cwd (empty cwd → Skein's default working folder). */
  root: (cwd?: string | null) => Promise<string>;
  list: (cwd: string | null | undefined, rel?: string) => Promise<WorkspaceListResult>;
  search: (cwd: string | null | undefined, query: string) => Promise<WorkspaceSearchResult>;
  preview: (cwd: string | null | undefined, rel: string) => Promise<WorkspacePreview>;
  openDefault: (cwd: string | null | undefined, rel: string) => Promise<{ ok: boolean; error?: string }>;
  reveal: (cwd: string | null | undefined, rel: string) => Promise<boolean>;
  copyPath: (cwd: string | null | undefined, rel: string) => Promise<string>;
}

export interface TerminalApi {
  create: (req: TerminalCreateRequest) => Promise<TerminalInfo>;
  write: (id: string, data: string) => Promise<boolean>;
  resize: (id: string, cols: number, rows: number) => Promise<boolean>;
  kill: (id: string) => Promise<boolean>;
  list: () => Promise<TerminalInfo[]>;
  scrollback: (id: string) => Promise<{ text: string; seq: number }>;
  onData: (cb: (ev: TerminalDataEvent) => void) => () => void;
  onExit: (cb: (ev: TerminalExitEvent) => void) => () => void;
}

export interface PluginCreateContext {
  dataDir: string;
  pluginsDir: string;
  prompt: string;
  systemPrompt: string;
}

export interface PluginsApi {
  snapshot: () => Promise<PluginsSnapshot>;
  setEnabled: (id: string, enabled: boolean) => Promise<PluginsSnapshot>;
  register: (id: string) => Promise<PluginsSnapshot>;
  remove: (id: string) => Promise<PluginsSnapshot>;
  openDir: (id?: string) => Promise<void>;
  openUi: (id: string) => Promise<{ ok: boolean; error?: string }>;
  createContext: () => Promise<PluginCreateContext>;
  onChanged: (cb: () => void) => () => void;
}

export interface WebSearchApi {
  status: () => Promise<WebSearchStatus>;
  setProvider: (provider: WebSearchProvider) => Promise<WebSearchStatus>;
  /** Stores the key in the vault (null removes it); the key never comes back to the renderer. */
  setKey: (provider: 'brave' | 'tavily', key: string | null) => Promise<WebSearchStatus>;
  test: (query: string) => Promise<WebSearchTestResult>;
}

export interface EngineApi {
  getStatus: () => Promise<EngineStatusDto>;
  restart: () => Promise<EngineStatusDto>;
  onStateChanged: (cb: (status: EngineStatusDto) => void) => () => void;
}

export interface AppApi {
  getInfo: () => Promise<AppInfo>;
  openDataDir: () => Promise<void>;
  openExternal: (url: string, opts?: { forceExternal?: boolean; preferInApp?: boolean }) => Promise<void>;
  /** Reveals an existing local file in Explorer; false when the path is not an existing absolute file. */
  showInFolder: (filePath: string) => Promise<boolean>;
  getLaunchContext: () => Promise<LaunchContext>;
  capturePage: (filename: string) => Promise<string>;
  /** Set only for E2E runs (QODER_E2E=1): the renderer exposes test hooks. */
  isE2E?: boolean;
  signalCaptureDone: (ok: boolean, error?: string) => Promise<void>;
  logRenderer: (level: 'info' | 'warn' | 'error', message: string) => Promise<void>;
  onDeepLink: (cb: (payload: DeepLinkPayload) => void) => () => void;
  /** Global "focus window" shortcut: bring the window forward and put the caret in the composer. */
  onFocusComposer: (cb: () => void) => () => void;
  setAttentionBadge: (count: number) => Promise<void>;
}

export interface MediaApi {
  /** Remote image through the main-process proxy, as a data URL (http(s), image types only, size-capped). */
  fetchImage: (url: string) => Promise<string>;
  /** A file from <dataDir>/generated as a data URL. */
  readGenerated: (file: string) => Promise<string>;
  revealGenerated: (file: string) => Promise<boolean>;
}

/** S18-G: one-click workspace Actions. */
export interface ActionsApi {
  list: (workspace: string) => Promise<WorkspaceAction[]>;
  save: (workspace: string, actions: WorkspaceAction[]) => Promise<WorkspaceAction[]>;
}

/** S18-J: "+" menu Add file / Add folder. Folders come back as read-only `folder` attachments with a manifest. */
export interface AttachApi {
  pick: (kind: 'file' | 'folder') => Promise<IncomingAttachmentCandidate[]>;
  fromPaths: (paths: string[], kind: 'file' | 'folder') => Promise<IncomingAttachmentCandidate[]>;
}

/** S20-A/C: Preview panel grants and file actions; paths must be shown in the task. */
export interface PreviewApi {
  grant: (sessionId: string, filePath: string) => Promise<PreviewGrant>;
  revoke: (grantId: string) => Promise<void>;
  /** S25-J: a file dialog (starting in the task folder); the chosen file counts as one the user listed. */
  pick: (sessionId: string, defaultDir?: string) => Promise<string | null>;
  fileAction: (sessionId: string, filePath: string, action: FileActionKind) => Promise<FileActionResult>;
  saveAnnotated: (
    sessionId: string,
    sourcePath: string,
    pngBase64: string,
  ) => Promise<import('./filePreview').SaveAnnotatedResult>;
  checkFresh: (grantId: string) => Promise<import('./filePreview').PreviewFreshnessResult>;
  parseOffice: (sessionId: string, filePath: string) => Promise<import('./officePreview').OfficePreviewResult>;
}

export interface SitesApi {
  list: (cwd?: string, sessionId?: string) => Promise<import('./sites').LocalSiteDescriptor[]>;
  create: (cwd: string | undefined, name: string, sessionId?: string) => Promise<import('./sites').LocalSiteDescriptor>;
}

export interface BrowserApi {
  getState: () => Promise<BrowserStateSnapshot>;
  open: (url?: string) => Promise<{ ok: boolean; error?: string; snapshot: BrowserStateSnapshot }>;
  close: () => Promise<BrowserStateSnapshot>;
  navigate: (url: string, tabId?: string) => Promise<{ ok: boolean; error?: string; snapshot: BrowserStateSnapshot }>;
  back: (tabId?: string) => Promise<BrowserStateSnapshot>;
  forward: (tabId?: string) => Promise<BrowserStateSnapshot>;
  reload: (tabId?: string) => Promise<BrowserStateSnapshot>;
  newTab: (url?: string) => Promise<{ ok: boolean; error?: string; tabId?: string; snapshot: BrowserStateSnapshot }>;
  switchTab: (tabId: string) => Promise<BrowserStateSnapshot>;
  closeTab: (tabId: string) => Promise<BrowserStateSnapshot>;
  closeOtherTabs: (tabId: string) => Promise<BrowserStateSnapshot>;
  setBounds: (bounds: BrowserBounds | null, visible: boolean) => Promise<void>;
  clearData: () => Promise<BrowserStateSnapshot>;
  onStateChanged: (cb: (snapshot: BrowserStateSnapshot) => void) => () => void;
  onEvent: (cb: (event: BrowserEvent) => void) => () => void;
}

export interface SideTasksApi {
  /** S22a-C: a new side task tab with its own Goose session in the parent's cwd and permissions. */
  create: (input: { parentSessionId: string; selectedMessage?: string }) => Promise<SessionSummary>;
  /** Temporary: deletes the session; recoverable: keeps it closed until reopened or expired. */
  close: (sessionId: string) => Promise<{ deleted: boolean }>;
  reopen: (sessionId: string) => Promise<SessionStateFile | null>;
  cleanup: (input: { parentSessionId?: string; scope: 'expired' | 'all' }) => Promise<{ deleted: string[]; closed: string[] }>;
}

export interface WorktreeDeleteResponse extends WorktreeDeleteResult {
  archivedTaskId: string | null;
}

export interface WorktreesApi {
  snapshot: () => Promise<WorktreeSnapshot>;
  check: (repoPath: string) => Promise<WorktreeEligibility>;
  create: (input: WorktreeCreateInput) => Promise<WorktreeCreateResult>;
  remove: (input: WorktreeDeleteInput) => Promise<WorktreeDeleteResponse>;
  restore: (id: string) => Promise<WorktreeRecord>;
  reveal: (id: string) => Promise<boolean>;
}

export interface BrowserConnectorApi {
  getStatus: () => Promise<BrowserConnectorStatus>;
  setEnabled: (enabled: boolean) => Promise<BrowserConnectorStatus>;
  installHost: () => Promise<BrowserConnectorStatus>;
  removeHost: () => Promise<BrowserConnectorStatus>;
  installExtension: () => Promise<BrowserConnectorStatus>;
  uninstallExtension: () => Promise<BrowserConnectorStatus>;
  generateCode: () => Promise<BrowserConnectorStatus>;
  revoke: () => Promise<BrowserConnectorStatus>;
  setActive: (instanceId: string) => Promise<BrowserConnectorStatus>;
  setSite: (origin: string, decision: 'allow' | 'deny', readOnly?: boolean) => Promise<BrowserConnectorStatus>;
  removeSite: (origin: string) => Promise<BrowserConnectorStatus>;
  clearLog: () => Promise<BrowserConnectorStatus>;
  openExtensionsPage: (browser?: 'chrome' | 'edge') => Promise<{ ok: boolean; error?: string }>;
  onChanged: (cb: (status: BrowserConnectorStatus) => void) => () => void;
}

export interface McpAppApi {
  readPluginUi: (
    pluginId: string,
    resourceId?: string,
  ) => Promise<{
    ok: boolean;
    html?: string;
    title?: string;
    allowedTools?: string[];
    resources?: Array<{ id: string; title?: string }>;
    error?: string;
  }>;
  callPluginTool: (
    pluginId: string,
    toolName: string,
    args?: Record<string, unknown>,
    timeoutMs?: number,
  ) => Promise<{ ok: boolean; result?: unknown; code?: string; error?: string }>;
  readArtifact: (
    sessionId: string,
    htmlPath: string,
  ) => Promise<{
    ok: boolean;
    id?: string;
    title?: string;
    html?: string;
    state?: unknown;
    allowedTools?: string[];
    error?: string;
  }>;
  saveArtifactState: (
    sessionId: string,
    htmlPath: string,
    state: unknown,
  ) => Promise<{ ok: boolean; state?: unknown; code?: string; error?: string }>;
  callArtifactTool: (
    sessionId: string,
    htmlPath: string,
    toolName: string,
    args?: Record<string, unknown>,
  ) => Promise<{ ok: boolean; result?: unknown; code?: string; error?: string }>;
}

export interface EditApi {
  pasteAndMatchStyle: () => void;
}

export interface QoderApi {
  media: MediaApi;
  edit: EditApi;
  window: WindowControlApi;
  settings: SettingsApi;
  workspace: WorkspaceApi;
  chat: ChatApi;
  models: ModelsApi;
  sessions: SessionsApi;
  tools: ToolsApi;
  processes: ProcessesApi;
  todos: TodosApi;
  subagents: SubagentsApi;
  recap: RecapApi;
  goal: GoalApi;
  hooks: HooksApi;
  knowledge: KnowledgeApi;
  mcp: McpApi;
  pet: PetApi;
  computerUse: ComputerUseApi;
  artifacts: ArtifactsApi;
  repoWiki: RepoWikiApi;
  recordReplay: RecordReplayApi;
  automations: AutomationsApi;
  checkpoints: CheckpointsApi;
  usage: UsageApi;
  engine: EngineApi;
  webSearch: WebSearchApi;
  files: FilesApi;
  terminal: TerminalApi;
  actions: ActionsApi;
  attach: AttachApi;
  plugins: PluginsApi;
  mcpApp: McpAppApi;
  dnd: DndApi;
  app: AppApi;
  preview: PreviewApi;
  sites: SitesApi;
  browser: BrowserApi;
  browserConnector: BrowserConnectorApi;
  worktrees: WorktreesApi;
  sideTasks: SideTasksApi;
}
