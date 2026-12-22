export type AutomationScheduleType = 'interval' | 'daily' | 'weekly' | 'hourly' | 'cron' | 'once' | 'folder';
export type AutomationTaskOutput = 'independent' | 'merged';

export interface AutomationRecord {
  id: string;
  name: string;
  prompt: string;
  scheduleType: AutomationScheduleType;
  scheduleLabel: string;
  cronExpr: string;
  intervalMinutes: number;
  runAt: string | null;
  timeOfDay: string;
  weekday: number;
  timezone: string;
  workspaceId: string | null;
  cwd: string;
  modelId: string;
  taskOutput: AutomationTaskOutput;
  executionAuthorized: boolean;
  expiresAt: string | null;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastStatus: 'idle' | 'running' | 'success' | 'error' | 'cancelled';
  lastError?: string;
  /** S25: set while a missed one-off run waits for its catch-up tick. */
  catchUp?: boolean;
  mergedSessionId: string | null;
  runCount: number;
  /** Folder whose files start a `folder` automation. */
  watchPath?: string;
}

export interface AutomationCreateInput {
  name: string;
  prompt: string;
  scheduleType: AutomationScheduleType;
  timeOfDay?: string;
  weekday?: number;
  cronExpr?: string;
  intervalMinutes?: number;
  runAt?: string | null;
  watchPath?: string;
  timezone?: string;
  workspaceId?: string | null;
  cwd?: string;
  modelId?: string;
  taskOutput?: AutomationTaskOutput;
  executionAuthorized?: boolean;
  expiresAt?: string | null;
  enabled?: boolean;
}

export interface AutomationUpdateInput {
  name?: string;
  prompt?: string;
  scheduleType?: AutomationScheduleType;
  timeOfDay?: string;
  weekday?: number;
  cronExpr?: string;
  intervalMinutes?: number;
  runAt?: string | null;
  watchPath?: string;
  timezone?: string;
  workspaceId?: string | null;
  cwd?: string;
  modelId?: string;
  taskOutput?: AutomationTaskOutput;
  executionAuthorized?: boolean;
  expiresAt?: string | null;
  enabled?: boolean;
}

export interface AutomationRunLog {
  id: string;
  automationId: string;
  automationName: string;
  sessionId: string;
  trigger: 'schedule' | 'manual' | 'folder';
  status: 'running' | 'success' | 'error' | 'cancelled';
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  summary?: string;
  error?: string;
  /** S25: a one-off run that was due while the app was closed. */
  catchUp?: boolean;
}

export interface AutomationsSnapshot {
  automations: AutomationRecord[];
  history: AutomationRunLog[];
  keepAwake: boolean;
  keepAwakeActive: boolean;
}

export interface AutomationTemplate {
  id: string;
  name: string;
  description: string;
  scheduleType: AutomationScheduleType;
  timeOfDay: string;
  weekday?: number;
  prompt: string;
}

export const AUTOMATION_TEMPLATES: AutomationTemplate[] = [
  {
    id: 'tpl-daily-digest',
    name: 'Daily Workspace Digest',
    description: 'Summarize git commits, active branches, and open todos every morning.',
    scheduleType: 'daily',
    timeOfDay: '09:00',
    prompt: '#Objective\nSummarize recent repository activity, modified files, and open tasks.\n#Steps\n1. Inspect git status and recent commits.\n2. Highlight top priorities for today.',
  },
  {
    id: 'tpl-weekly-security',
    name: 'Weekly Security & Dependency Check',
    description: 'Audit dependencies, secret hygiene, and test health every Monday morning.',
    scheduleType: 'weekly',
    timeOfDay: '10:00',
    weekday: 1,
    prompt: '#Objective\nRun a weekly local security and dependency check across the workspace.\n#Steps\n1. Check package lockfiles and outdated packages.\n2. Scan for accidentally staged credentials or eval sinks.',
  },
  {
    id: 'tpl-hourly-git',
    name: 'Hourly Git Status Snapshot',
    description: 'Check modified paths and remind about uncommitted work every hour.',
    scheduleType: 'hourly',
    timeOfDay: '00:00',
    prompt: '#Objective\nCheck uncommitted changes in active repository and produce a concise checkpoint note.\n#Steps\n1. Run git status summary.\n2. Report clean vs dirty files.',
  },
  {
    id: 'tpl-nightly-tests',
    name: 'Nightly Build & Test Run',
    description: 'Execute project typecheck and unit test suite overnight.',
    scheduleType: 'daily',
    timeOfDay: '23:00',
    prompt: '#Objective\nVerify typecheck, unit test suite, and build integrity.\n#Steps\n1. Run npm run typecheck.\n2. Run npm run test and report failing specs if any.',
  },
];

export function buildCronExpression(input: {
  scheduleType: AutomationScheduleType;
  timeOfDay?: string;
  weekday?: number;
  cronExpr?: string;
  intervalMinutes?: number;
}): string {
  if (input.scheduleType === 'interval') {
    const n = Math.max(1, Math.min(59, Math.round(input.intervalMinutes ?? 1)));
    return n === 1 ? '* * * * *' : `*/${n} * * * *`;
  }
  if (input.scheduleType === 'cron') {
    return (input.cronExpr || '0 9 * * *').trim() || '0 9 * * *';
  }
  if (input.scheduleType === 'hourly') {
    return '0 * * * *';
  }
  const timeMatch = /^(\d{1,2}):(\d{2})$/.exec((input.timeOfDay || '09:00').trim());
  const hour = timeMatch ? Math.min(23, Math.max(0, Number.parseInt(timeMatch[1], 10))) : 9;
  const minute = timeMatch ? Math.min(59, Math.max(0, Number.parseInt(timeMatch[2], 10))) : 0;

  if (input.scheduleType === 'weekly') {
    const day = Number.isInteger(input.weekday) && input.weekday! >= 0 && input.weekday! <= 6 ? input.weekday! : 1;
    return `${minute} ${hour} * * ${day}`;
  }
  if (input.scheduleType === 'daily') {
    return `${minute} ${hour} * * *`;
  }
  return '';
}
