import { z } from 'zod';
import { MAX_CONTEXT_WINDOW, MIN_CONTEXT_WINDOW, normalizeContextWindow } from './models';

export const ThemeNameSchema = z.enum(['graphite', 'forest', 'mint', 'bee', 'parchment']);
export type ThemeName = z.infer<typeof ThemeNameSchema>;

export const ThemeModeSchema = z.enum(['dark', 'light']);
export type ThemeMode = z.infer<typeof ThemeModeSchema>;

export type ThemeId = `${ThemeName}-${ThemeMode}`;

export const LanguageSchema = z.enum(['en', 'ru', 'zh', 'zh-HK', 'ko-KR']);
export type AppLanguage = z.infer<typeof LanguageSchema>;

export const GOOSE_THINKING_EFFORTS = ['off', 'low', 'medium', 'high', 'max'] as const;
export type ThinkingEffort = (typeof GOOSE_THINKING_EFFORTS)[number];

export function normalizeThinkingEffort(value: unknown): ThinkingEffort {
  if (
    value === 'off' ||
    value === 'low' ||
    value === 'medium' ||
    value === 'high' ||
    value === 'max'
  ) {
    return value;
  }
  if (value === 'maximum') return 'high';
  if (value === 'extraHigh') return 'max';
  return 'medium';
}

export const ThinkingEffortSchema = z.preprocess(
  normalizeThinkingEffort,
  z.enum(GOOSE_THINKING_EFFORTS),
);

export const ProviderProtocolSchema = z.enum(['openai', 'openai-responses', 'anthropic']);
export type ProviderProtocol = z.infer<typeof ProviderProtocolSchema>;

export const ProviderAuthTypeSchema = z.enum(['bearer', 'api-key', 'none']);
export type ProviderAuthType = z.infer<typeof ProviderAuthTypeSchema>;

export const AgentEngineTypeSchema = z.enum(['builtin', 'goose', 'opencode']);
export type AgentEngineType = z.infer<typeof AgentEngineTypeSchema>;

export const ModelProviderConfigSchema = z
  .object({
    id: z.string(),
    presetId: z.string().optional(),
    label: z.string().optional(),
    type: z.enum(['preset', 'openai-compatible', 'anthropic-compatible']).default('openai-compatible'),
    protocol: ProviderProtocolSchema.default('openai'),
    authType: ProviderAuthTypeSchema.default('bearer'),
    baseUrl: z.string(),
    apiKeyRef: z.string().default(''),
    tokenPlan: z.boolean().optional(),
    models: z.array(z.string()).default([]),
    enabled: z.boolean().default(true),
  })
  .passthrough();

export type ModelProviderConfig = z.infer<typeof ModelProviderConfigSchema>;

export const CustomModelConfigSchema = z
  .object({
    id: z.string(),
    label: z.string(),
    providerId: z.string(),
    model: z.string(),
    // S20-I: 8k…2M; older or broken values migrate to 128k instead of failing the whole settings file.
    contextWindow: z.preprocess((v) => normalizeContextWindow(v), z.number().int().min(MIN_CONTEXT_WINDOW).max(MAX_CONTEXT_WINDOW)),
    maxContextWindow: z
      .preprocess((v) => (v === undefined || v === null ? undefined : normalizeContextWindow(v)), z.number().int().positive().optional()),
    capabilities: z.array(z.enum(['tools', 'vision', 'streaming', 'thinking'])).default(['tools', 'streaming']),
    inputPricePer1M: z.number().nonnegative().optional(),
    outputPricePer1M: z.number().nonnegative().optional(),
  })
  .passthrough();

export type CustomModelConfig = z.infer<typeof CustomModelConfigSchema>;

export const ModelOverrideSchema = z
  .object({
    thinking: z.boolean().default(true),
    thinkingEffort: z
      .preprocess(
        (v) => (v === null || v === undefined ? null : normalizeThinkingEffort(v)),
        z.enum(GOOSE_THINKING_EFFORTS).nullable(),
      )
      .default('medium'),
    visible: z.boolean().default(true),
    contextWindow: z.number().int().positive().default(200000),
  })
  .passthrough();

export type ModelOverride = z.infer<typeof ModelOverrideSchema>;

export const HookEntrySchema = z
  .object({
    hooks: z
      .array(
        z
          .object({
            type: z.literal('command').default('command'),
            command: z.string(),
            shell: z.enum(['powershell', 'cmd', 'bash', 'pwsh']).default('powershell'),
            timeout: z.number().int().positive().default(10),
            enabled: z.boolean().default(true),
          })
          .passthrough(),
      )
      .default([]),
  })
  .passthrough();

export type HookShell = 'powershell' | 'cmd' | 'bash' | 'pwsh';

export type HookEventName =
  | 'SessionStart'
  | 'SessionEnd'
  | 'UserPromptSubmit'
  | 'PreToolUse'
  | 'PostToolUse'
  | 'PostToolUseFailure'
  | 'PermissionRequest'
  | 'Stop'
  | 'StopFailure';

export const FEED_SECTIONS = [
  'recap',
  'taskGoal',
  'plan',
  'subagents',
  'backgroundProcesses',
  'sideChats',
  'skillsAndMcp',
  'artifacts',
  'browsedPages',
  'sources',
  'knowledge',
  'quickNotes',
  'memoryUpdates',
  'presentation',
] as const;

export type FeedSectionKey = (typeof FEED_SECTIONS)[number];

/** Feed sections the Right Dock actually renders; the rest stay in the schema for old settings files. */
export const DOCK_FEED_SECTIONS: readonly FeedSectionKey[] = [
  'recap',
  'taskGoal',
  'plan',
  'subagents',
  'backgroundProcesses',
  'skillsAndMcp',
  'artifacts',
  'browsedPages',
  'sources',
  'quickNotes',
];

const defaultFeedVisibility = (): Record<FeedSectionKey, { visibility: 'visible' | 'hidden' }> => ({
  recap: { visibility: 'visible' },
  taskGoal: { visibility: 'visible' },
  plan: { visibility: 'visible' },
  subagents: { visibility: 'visible' },
  backgroundProcesses: { visibility: 'visible' },
  sideChats: { visibility: 'visible' },
  skillsAndMcp: { visibility: 'visible' },
  artifacts: { visibility: 'visible' },
  browsedPages: { visibility: 'visible' },
  sources: { visibility: 'visible' },
  knowledge: { visibility: 'visible' },
  quickNotes: { visibility: 'visible' },
  memoryUpdates: { visibility: 'visible' },
  presentation: { visibility: 'visible' },
});

export const SettingsSchema = z
  .object({
    schemaVersion: z.number().int().default(1),
    profile: z
      .object({
        displayName: z.string().default(''),
        avatarId: z.string().default('qoduck-01'),
      })
      .passthrough()
      .default({ displayName: '', avatarId: 'qoduck-01' }),
    general: z
      .object({
        notifications: z
          .object({
            turnCompletion: z.enum(['always', 'onlyWhenUnfocused', 'never']).default('onlyWhenUnfocused'),
            permissionRequest: z.boolean().default(true),
            waitingForAnswer: z.boolean().default(true),
            automationResult: z.boolean().default(true),
            goalLimit: z.boolean().default(true),
          })
          .passthrough()
          .default({
            turnCompletion: 'onlyWhenUnfocused',
            permissionRequest: true,
            waitingForAnswer: true,
            automationResult: true,
            goalLimit: true,
          }),
        privacy: z
          .object({
            dataSharing: z.enum(['off', 'local']).default('off'),
          })
          .passthrough()
          .default({ dataSharing: 'off' }),
        localData: z
          .object({
            dataLocation: z.string().default(''),
          })
          .passthrough()
          .default({ dataLocation: '' }),
        newTaskFileLocation: z.string().default(''),
        tray: z
          .object({
            onWindowClose: z.enum(['quit', 'minimizeToTray']).default('quit'),
          })
          .passthrough()
          .default({ onWindowClose: 'quit' }),
        vimMode: z.boolean().default(false),
      })
      .passthrough()
      .default({
        notifications: {
          turnCompletion: 'onlyWhenUnfocused',
          permissionRequest: true,
          waitingForAnswer: true,
          automationResult: true,
          goalLimit: true,
        },
        privacy: { dataSharing: 'off' },
        localData: { dataLocation: '' },
        newTaskFileLocation: '',
        tray: { onWindowClose: 'quit' },
        vimMode: false,
      }),
    appearance: z
      .object({
        themeMode: ThemeModeSchema.default('dark'),
        theme: ThemeNameSchema.default('graphite'),
        terminalTheme: z.enum(['follow', 'dark', 'light']).default('follow'),
        language: LanguageSchema.default('en'),
        fontStyle: z.enum(['sans', 'serif', 'mono']).default('sans'),
        textSize: z.enum(['small', 'medium', 'large']).default('medium'),
        contentWidth: z.enum(['standard', 'wide', 'fluid']).default('standard'),
        fileIcons: z.enum(['qoder', 'seti']).default('qoder'),
      })
      .passthrough()
      .default({
        themeMode: 'dark',
        theme: 'graphite',
        terminalTheme: 'follow',
        language: 'en',
        fontStyle: 'sans',
        textSize: 'medium',
        contentWidth: 'standard',
        fileIcons: 'qoder',
      }),
    myAttention: z
      .object({
        enabled: z.boolean().default(true),
        inAppNotifications: z.boolean().default(true),
        showBadge: z.boolean().default(true),
        myTasks: z.boolean().default(true),
        myNotifications: z.boolean().default(true),
      })
      .passthrough()
      .default({
        enabled: true,
        inAppNotifications: true,
        showBadge: true,
        myTasks: true,
        myNotifications: true,
      }),
    shortcuts: z.record(z.string(), z.string()).default({}),
    media: z
      .object({
        imageSearch: z
          .object({ provider: z.enum(['auto', 'duckduckgo', 'brave', 'serpapi']).default('auto') })
          .passthrough()
          .default({ provider: 'auto' }),
        imageGen: z
          .object({
            provider: z.enum(['auto', 'openai', 'nvidia', 'a1111', 'comfyui', 'none']).default('auto'),
            baseUrl: z.string().default(''),
            model: z.string().default(''),
          })
          .passthrough()
          .default({ provider: 'auto', baseUrl: '', model: '' }),
        /** S25: web-search extension. Keys live in the vault (BRAVE_API_KEY / TAVILY_API_KEY), never here. */
        webSearch: z
          .object({ provider: z.enum(['auto', 'duckduckgo', 'brave', 'tavily']).default('auto') })
          .passthrough()
          .default({ provider: 'auto' }),
      })
      .passthrough()
      .default({ imageSearch: { provider: 'auto' }, imageGen: { provider: 'auto', baseUrl: '', model: '' }, webSearch: { provider: 'auto' } }),
    taskRuntime: z
      .object({
        inputWhileRunning: z.enum(['queue', 'interrupt', 'block']).default('queue'),
        slashCommandDisplay: z.enum(['recentAndCategories', 'flat', 'categoriesOnly']).default('recentAndCategories'),
        silentSkipQuestions: z
          .object({
            enabled: z.boolean().default(true),
            timeoutSec: z.number().int().default(150),
          })
          .passthrough()
          .default({ enabled: true, timeoutSec: 150 }),
        promptSuggestions: z.boolean().default(true),
        defaultArtifactLocation: z.enum(['rightSidebar', 'inline', 'modal']).default('rightSidebar'),
        conversationDisplay: z
          .object({
            compactTools: z.boolean().default(true),
            showTimestamps: z.boolean().default(false),
            showTokenUsage: z.boolean().default(true),
          })
          .passthrough()
          .default({ compactTools: true, showTimestamps: false, showTokenUsage: true }),
        thinkingStatus: z
          .object({
            animation: z.enum(['matrix', 'pulse', 'dots', 'none']).default('matrix'),
          })
          .passthrough()
          .default({ animation: 'matrix' }),
        goalDrivenExecutionLimit: z.number().int().min(1).max(100).default(20),
        homeScreenGame: z.enum(['random', 'off']).default('random'),
        skillEvolutionSuggestions: z.boolean().default(true),
        /** S25-K: goose extension timeout (seconds) instead of the fixed 300; new tasks pick it up. */
        toolTimeoutSec: z.number().int().min(30).max(86400).default(300),
        taskMonitor: z
          .object({
            mode: z.enum(['fix', 'floating', 'off']).default('fix'),
            defaultVisibility: z.enum(['visible', 'hidden']).default('visible'),
          })
          .passthrough()
          .default({ mode: 'fix', defaultVisibility: 'visible' }),
        feed: z
          .record(
            z.string(),
            z
              .object({
                visibility: z.enum(['visible', 'hidden']).default('visible'),
              })
              .passthrough(),
          )
          .default(defaultFeedVisibility()),
      })
      .passthrough()
      .default({
        inputWhileRunning: 'queue',
        slashCommandDisplay: 'recentAndCategories',
        silentSkipQuestions: { enabled: true, timeoutSec: 150 },
        promptSuggestions: true,
        defaultArtifactLocation: 'rightSidebar',
        conversationDisplay: { compactTools: true, showTimestamps: false, showTokenUsage: true },
        thinkingStatus: { animation: 'matrix' },
        goalDrivenExecutionLimit: 20,
        homeScreenGame: 'random',
        skillEvolutionSuggestions: true,
        toolTimeoutSec: 300,
        taskMonitor: { mode: 'fix', defaultVisibility: 'visible' },
        feed: defaultFeedVisibility(),
      }),
    model: z
      .object({
        defaultModelId: z.string().default(''),
        defaultReasoningEffort: ThinkingEffortSchema.default('medium'),
        providers: z.array(ModelProviderConfigSchema).default([]),
        customModels: z.array(CustomModelConfigSchema).default([]),
        overrides: z.record(z.string(), ModelOverrideSchema).default({}),
        effortValues: z
          .array(ThinkingEffortSchema)
          .default(['off', 'low', 'medium', 'high', 'max']),
        contextWindowMarks: z.array(z.number().int()).default([200000, 400000, 1000000]),
      })
      .passthrough()
      .default({
        defaultModelId: '',
        defaultReasoningEffort: 'medium',
        providers: [],
        customModels: [],
        overrides: {},
        effortValues: ['off', 'low', 'medium', 'high', 'max'],
        contextWindowMarks: [200000, 400000, 1000000],
      }),
    permissions: z
      .object({
        /** Preset new tasks start with (S24: Ask by default). */
        defaultPreset: z.enum(['askEveryTime', 'autoApprove', 'fullAccess']).default('askEveryTime'),
        /** Per-tool policy by bare tool name: allow / ask / deny; missing = the preset decides. */
        toolPolicies: z.record(z.string(), z.enum(['allow', 'ask', 'deny'])).default({}),
        /** Unanswered approvals are rejected after this many seconds (0 = never). */
        approvalTimeoutSec: z.number().int().min(0).max(86400).default(600),
        /** Audit log entries kept (oldest dropped). */
        auditLimit: z.number().int().min(50).max(5000).default(500),
      })
      .passthrough()
      .default({ defaultPreset: 'askEveryTime', toolPolicies: {}, approvalTimeoutSec: 600, auditLimit: 500 }),
    autoMemoryEnabled: z.boolean().default(true),
    autoMemoryUserScopeEnabled: z.boolean().default(true),
    dream: z
      .object({
        enabled: z.boolean().default(true),
      })
      .passthrough()
      .default({ enabled: true }),
    memory: z
      .object({
        sharing: z.object({ enabled: z.boolean().default(false) }).passthrough().default({ enabled: false }),
        backup: z.object({ enabled: z.boolean().default(false) }).passthrough().default({ enabled: false }),
      })
      .passthrough()
      .default({ sharing: { enabled: false }, backup: { enabled: false } }),
    computerUse: z
      .object({
        enabled: z.boolean().default(false),
        browser: z
          .object({
            connectorEnabled: z.boolean().default(false),
          })
          .passthrough()
          .default({ connectorEnabled: false }),
        appshot: z
          .object({
            enabled: z.boolean().default(true),
            shortcut: z.enum(['shiftShift', 'ctrlCtrl', 'altAlt', 'off']).default('shiftShift'),
          })
          .passthrough()
          .default({ enabled: true, shortcut: 'shiftShift' }),
      })
      .passthrough()
      .default({
        enabled: false,
        browser: { connectorEnabled: false },
        appshot: { enabled: true, shortcut: 'shiftShift' },
      }),
    inAppBrowser: z
      .object({
        allowAgent: z.boolean().default(true),
        useForTerminalLinks: z.boolean().default(true),
        allowDownloads: z.boolean().default(false),
      })
      .passthrough()
      .default({ allowAgent: true, useForTerminalLinks: true, allowDownloads: false }),
    browserConnector: z
      .object({
        enabled: z.boolean().default(false),
      })
      .passthrough()
      .default({ enabled: false }),
    mcp: z
      .object({
        /** S22c-I: where the MCP OAuth authorization page opens. */
        oauthBrowser: z.enum(['inApp', 'system']).default('inApp'),
      })
      .passthrough()
      .default({ oauthBrowser: 'inApp' }),
    repoWiki: z
      .object({
        /** S22c-M2: mix relevant Repo Wiki knowledge cards into new tasks as cited sources. */
        useCardsAsSources: z.boolean().default(true),
      })
      .passthrough()
      .default({ useCardsAsSources: true }),
    network: z
      .object({
        proxy: z
          .object({
            mode: z.enum(['system', 'manual', 'off']).default('system'),
            url: z.string().default(''),
          })
          .passthrough()
          .default({ mode: 'system', url: '' }),
      })
      .passthrough()
      .default({ proxy: { mode: 'system', url: '' } }),
    desktopPet: z
      .object({
        enabled: z.boolean().default(true),
        // S25/S22c-J: Qoduck (builtin) or an installed Petdex package id (`petdex:<slug>`); unknown legacy ids fall back to Qoduck.
        appearance: z
          .string()
          .catch('qoduck')
          .default('qoduck')
          .transform((v) => (v === 'qoduck' || v.startsWith('petdex:') ? v : 'qoduck')),
        sizePercent: z.number().int().min(50).max(150).catch(100).default(100),
        activityWidth: z.number().int().min(280).max(480).catch(380).default(380),
        dynamicIsland: z.boolean().default(false),
        showTasks: z.boolean().default(true),
      })
      .passthrough()
      .default({
        enabled: true,
        appearance: 'qoduck',
        sizePercent: 100,
        activityWidth: 380,
        dynamicIsland: false,
        showTasks: true,
      }),
    voice: z
      .object({
        inputEnabled: z.boolean().default(true),
        inputDevice: z.string().default('auto'),
        recognitionPolish: z.boolean().default(true),
        voiceprintRecognition: z.boolean().default(true),
        sendAutomatically: z.boolean().default(false),
        hotwords: z.array(z.string()).default([]),
        records: z.object({ limit: z.number().int().default(50) }).passthrough().default({ limit: 50 }),
        live: z
          .object({
            voice: z.string().default('amy'),
            rate: z.enum(['slow', 'normal', 'fast']).default('normal'),
            voiceprintRecognition: z.boolean().default(true),
            screenContext: z.boolean().default(true),
          })
          .passthrough()
          .default({ voice: 'amy', rate: 'normal', voiceprintRecognition: true, screenContext: true }),
        recordingNotes: z.object({ limitMin: z.number().int().default(5) }).passthrough().default({ limitMin: 5 }),
      })
      .passthrough()
      .default({
        inputEnabled: true,
        inputDevice: 'auto',
        recognitionPolish: true,
        voiceprintRecognition: true,
        sendAutomatically: false,
        hotwords: [],
        records: { limit: 50 },
        live: { voice: 'amy', rate: 'normal', voiceprintRecognition: true, screenContext: true },
        recordingNotes: { limitMin: 5 },
      }),
    hooks: z.record(z.string(), z.array(HookEntrySchema)).default({}),
    agent: z
      .object({
        engine: AgentEngineTypeSchema.default('goose'),
      })
      .passthrough()
      .default({ engine: 'goose' }),
    enabledPlugins: z.record(z.string(), z.boolean()).default({}),
    git: z
      .object({
        branchPrefix: z.string().default(''),
        alwaysForcePush: z.boolean().default(false),
        commitInstructions: z.string().default(''),
      })
      .passthrough()
      .default({ branchPrefix: '', alwaysForcePush: false, commitInstructions: '' }),
    worktrees: z
      .object({
        fetchUpstream: z.boolean().default(true),
        autoDelete: z.boolean().default(false),
        limit: z.number().int().min(1).max(50).default(15),
      })
      .passthrough()
      .default({ fetchUpstream: true, autoDelete: false, limit: 15 }),
    workspaceIndex: z
      .object({
        enabled: z.boolean().default(true),
      })
      .passthrough()
      .default({ enabled: true }),
    security: z
      .object({
        scan: z
          .object({
            staticCheckEnabled: z.boolean().default(true),
            lightweightScanEnabled: z.boolean().default(true),
            deepScanEnabled: z.boolean().default(false),
          })
          .passthrough()
          .default({
            staticCheckEnabled: true,
            lightweightScanEnabled: true,
            deepScanEnabled: false,
          }),
      })
      .passthrough()
      .default({
        scan: {
          staticCheckEnabled: true,
          lightweightScanEnabled: true,
          deepScanEnabled: false,
        },
      }),
    remoteSsh: z
      .object({
        servers: z
          .array(
            z
              .object({
                id: z.string(),
                name: z.string(),
                host: z.string(),
                port: z.number().int().default(22),
                user: z.string(),
                keyPath: z.string().default(''),
              })
              .passthrough(),
          )
          .default([]),
      })
      .passthrough()
      .default({ servers: [] }),
    remoteDevices: z
      .object({
        allowConnections: z.boolean().default(false),
      })
      .passthrough()
      .default({ allowConnections: false }),
    mobile: z
      .object({
        remoteControl: z.boolean().default(false),
      })
      .passthrough()
      .default({ remoteControl: false }),
    archivedTasks: z.array(z.string()).default([]),
    experiments: z
      .object({
        recoverableSideTasks: z.boolean().default(false),
        multiLevelDelegation: z.boolean().default(false),
        quickNote: z.boolean().default(true),
        responseAnnotations: z.boolean().default(true),
        workspaceActions: z.boolean().default(false),
        recordingNote: z.boolean().default(false),
        voiceDiscussion: z.boolean().default(false),
      })
      .passthrough()
      .default({
        recoverableSideTasks: false,
        multiLevelDelegation: false,
        quickNote: true,
        responseAnnotations: true,
        workspaceActions: false,
        recordingNote: false,
        voiceDiscussion: false,
      }),
    agentTeams: z
      .array(
        z
          .object({
            id: z.string(),
            name: z.string(),
            description: z.string().default(''),
            leadRole: z.string().default('Architect'),
            members: z.array(z.string()).default([]),
            status: z.enum(['active', 'archived']).default('active'),
            createdAt: z.string().default(''),
          })
          .passthrough(),
      )
      .default([
        {
          id: 'team-fullstack-delivery',
          name: 'Fullstack Delivery Crew',
          description: 'Coordinates architecture planning, UI implementation, and regression checks.',
          leadRole: 'Lead Architect',
          members: ['Architect', 'Frontend Engineer', 'QA Verifier'],
          status: 'active',
          createdAt: '2026-01-10T09:00:00.000Z',
        },
        {
          id: 'team-security-audit',
          name: 'Code Review & Security Squad',
          description: 'Parallel spec conformance review and static security audit pipeline.',
          leadRole: 'Security Lead',
          members: ['Spec Reviewer', 'Standards Reviewer', 'Security Auditor'],
          status: 'archived',
          createdAt: '2026-01-05T12:00:00.000Z',
        },
      ]),
  })
  .passthrough();

export type AppSettings = z.infer<typeof SettingsSchema>;

/** Profiles written before graphite became the default keep the look they had. */
const THEME_BEFORE_GRAPHITE = 'bee';

export const DEFAULT_SETTINGS: AppSettings = SettingsSchema.parse({});

export function mergeSettingsPatch(current: AppSettings, patch: Record<string, unknown>): AppSettings {
  const merged = deepMerge(current as Record<string, unknown>, patch);
  return SettingsSchema.parse(merged);
}

/** Reads a stored profile: invalid fields fall back to defaults, everything else is kept. */
export function restoreSettings(raw: unknown): { settings: AppSettings; droppedPaths: string[] } {
  if (!isPlainObject(raw)) throw new Error('Stored settings are not an object');
  const stored = structuredClone(raw);
  const storedAppearance = isPlainObject(stored.appearance) ? stored.appearance : {};
  stored.appearance = { theme: THEME_BEFORE_GRAPHITE, ...storedAppearance };
  const droppedPaths: string[] = [];
  for (;;) {
    const merged = deepMerge(DEFAULT_SETTINGS as Record<string, unknown>, stored);
    const result = SettingsSchema.safeParse(merged);
    if (result.success) return { settings: result.data, droppedPaths };
    const paths = result.error.issues.map((issue) => issue.path);
    const dropped = paths.filter((path) => dropPath(stored, path));
    if (dropped.length === 0) throw result.error;
    droppedPaths.push(...dropped.map((path) => path.join('.')));
  }
}

function dropPath(root: Record<string, unknown>, path: readonly PropertyKey[]): boolean {
  let parent: unknown = root;
  for (const [depth, key] of path.entries()) {
    if (Array.isArray(parent)) {
      const index = Number(key);
      if (!(index in parent)) return false;
      if (depth === path.length - 1) {
        parent.splice(index, 1);
        return true;
      }
      parent = parent[index];
    } else if (isPlainObject(parent)) {
      const name = String(key);
      if (!Object.hasOwn(parent, name)) return dropNearest(root, path.slice(0, depth));
      if (depth === path.length - 1) {
        delete parent[name];
        return true;
      }
      parent = parent[name];
    } else {
      return dropNearest(root, path.slice(0, depth));
    }
  }
  return false;
}

/** A required field missing inside a stored entry cannot be deleted, so the entry itself goes. */
function dropNearest(root: Record<string, unknown>, path: readonly PropertyKey[]): boolean {
  return path.length > 0 && dropPath(root, path);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function deepMerge(target: Record<string, unknown>, source: Record<string, unknown>): Record<string, unknown> {
  const output: Record<string, unknown> = { ...target };
  for (const [key, value] of Object.entries(source)) {
    if (isPlainObject(value) && isPlainObject(output[key])) {
      output[key] = deepMerge(output[key], value);
    } else if (value !== undefined) {
      output[key] = value;
    }
  }
  return output;
}
