/** Goose 1.62 plugin hook events (Open Plugins `hooks/hooks.json`). Goose does not emit SubagentStart/Stop. */
export const GOOSE_HOOK_EVENTS = [
  'SessionStart',
  'SessionEnd',
  'UserPromptSubmit',
  'PreToolUse',
  'PreToolUseResult',
  'PostToolUse',
  'PostToolUseFailure',
  'BeforeReadFile',
  'AfterFileEdit',
  'BeforeShellExecution',
  'AfterShellExecution',
  'Stop',
] as const;

/**
 * S25 parity: events of the settings hooks editor that Goose really emits. PermissionRequest and StopFailure
 * are in the settings schema but Goose 1.62 never fires them, so the editor does not offer them.
 */
export const USER_HOOK_EVENTS = ['SessionStart', 'SessionEnd', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'Stop'] as const;

export type UserHookEvent = (typeof USER_HOOK_EVENTS)[number];

export const SKEIN_HOOKS_PLUGIN_NAME = 'skein-hooks';

export type GooseHookEvent = (typeof GOOSE_HOOK_EVENTS)[number];

export type HookRunStatus = 'ok' | 'fail' | 'blocked';

/** One hook execution as written to `<dataDir>/hooks/events.jsonl`. */
export interface HookRunRecord {
  id: string;
  ts: string;
  plugin: string;
  hook: string;
  event: string;
  sessionId?: string;
  toolName?: string;
  toolCallId?: string;
  matcher?: string;
  durationMs: number;
  status: HookRunStatus;
  reason?: string;
  /** UserPromptSubmit only: the prompt text, used to attach a turn's runs to its chat message. */
  prompt?: string;
}

export interface HookTurn {
  prompt: string;
  startedAt: string;
  runs: HookRunRecord[];
}

export interface HookPluginInfo {
  name: string;
  dir: string;
  /** skein: our managed logger; data-root: other plugins in the isolated root; workspace: `<cwd>/.agents/plugins` (read-only here). */
  scope: 'skein' | 'data-root' | 'workspace';
  enabled: boolean;
  toggleable: boolean;
  events: string[];
  status: 'ok' | 'invalid' | 'unavailable';
  statusDetail?: string;
  lastRun?: HookRunRecord;
  runCount: number;
}

export interface HookBlockRule {
  id: string;
  enabled: boolean;
  /** Regex on the Goose tool name (e.g. `^shell$`). */
  toolPattern: string;
  /** Regex on the JSON of the tool input. */
  inputPattern: string;
  reason: string;
}

export interface HooksSnapshot {
  available: boolean;
  /** Why hooks cannot run (no isolated data root, no `sh` on PATH, no Node runtime). */
  unavailableReason?: string;
  plugins: HookPluginInfo[];
  rules: HookBlockRule[];
  recent: HookRunRecord[];
  eventsFile: string;
}
