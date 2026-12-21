import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_SETTINGS,
  mergeSettingsPatch,
  restoreSettings,
  type AppSettings,
  type CustomModelConfig,
  type ModelProviderConfig,
  type ThinkingEffort,
} from '../shared/settings';
import type { WorkspaceRecordDto } from '../shared/ipc';
import { legacyE2eDefaults, OPT_IN_SESSION_MCP } from '../shared/safeDefaults';
import {
  E2E_MOCK_MODEL,
  QODER_E2E_MODEL_ID,
  QODER_E2E_PROVIDER_ID,
  writeUtf8NoBomAtomic,
} from './providerConfig';

export interface SessionUiMeta {
  workspaceId: string | null;
  cwd?: string;
  title?: string;
  pinned: boolean;
  unread: boolean;
  archived: boolean;
  isSideTask?: boolean;
  parentSessionId?: string | null;
  systemPrompt?: string;
  allowedTools?: string[];
  draft?: string;
  modelId: string;
  reasoningEffort: ThinkingEffort;
  contextWindow: number;
  contextPercent: number;
  approvedPlan?: string;
  /** Set on the new session /clear creates: goose does not list sessions without messages. */
  clearedFrom?: string;
  createdAt?: string;
  /** S18-D: created by "branch from here"; parentSessionId is the source task. */
  isBranch?: boolean;
  /** S18-E: what the agent may read outside the task folder. */
  fileAccess?: 'workspace' | 'all';
  /** S18-J: folders attached read-only to this task (agent may read, never write). */
  readOnlyRoots?: string[];
  /** S18-I: "Agent: X" / "Team: X" chosen on the New Task home. */
  agentLabel?: string;
  /** S24-K: the task's permission preset, kept across restarts. */
  permissionMode?: 'askEveryTime' | 'autoApprove' | 'fullAccess';
  /** S22a-A: managed git worktree of the task. */
  worktreeId?: string;
  worktreeName?: string;
  worktreeBranch?: string;
  worktreeRepoPath?: string;
  /** S22a-C: a side task tab of parentSessionId (forks also set isSideTask, but not this flag). */
  sideTask?: boolean;
  sideClosed?: boolean;
  /** Short label of the inherited context (parent title + recap [+ selected message]). */
  sideContext?: string;
}

export class QoderUiStore {
  private readonly uiDir: string;
  private readonly settingsPath: string;
  private readonly workspacesPath: string;
  private readonly sessionMetaPath: string;
  private readonly inMemorySecrets = new Map<string, string>();
  private settings: AppSettings;
  private workspaces: WorkspaceRecordDto[];
  private sessionMeta: Record<string, SessionUiMeta>;

  constructor(uiDir: string) {
    this.uiDir = path.resolve(uiDir);
    fs.mkdirSync(this.uiDir, { recursive: true });
    this.settingsPath = path.join(this.uiDir, 'ui-settings.json');
    this.workspacesPath = path.join(this.uiDir, 'workspaces.json');
    this.sessionMetaPath = path.join(this.uiDir, 'session-meta.json');

    this.settings = this.loadSettings();
    // S16–S20 suites were written for "Full access" by default (see shared/safeDefaults.ts).
    if (legacyE2eDefaults() && !this.settingsFileHas('permissions')) {
      this.settings = mergeSettingsPatch(this.settings, { permissions: { defaultPreset: 'fullAccess' } });
    }
    this.workspaces = this.loadWorkspaces();
    this.sessionMeta = this.loadSessionMeta();
    this.syncBuiltInEnvProviders();
  }

  private settingsFileHas(key: string): boolean {
    try {
      const raw = JSON.parse(fs.readFileSync(this.settingsPath, 'utf8')) as Record<string, unknown>;
      return Boolean(raw && typeof raw === 'object' && key in raw);
    } catch {
      return false;
    }
  }

  public getUiDir(): string {
    return this.uiDir;
  }

  public setInMemorySecret(key: string, value: string): void {
    if (value.trim()) {
      this.inMemorySecrets.set(key, value.trim());
    }
  }

  public getInMemorySecret(key: string): string | undefined {
    return this.inMemorySecrets.get(key);
  }

  public clearInMemorySecret(key: string): void {
    this.inMemorySecrets.delete(key);
  }

  public getFlag(name: string): boolean {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(this.uiDir, 'ui-flags.json'), 'utf8')) as Record<string, unknown>;
      return raw?.[name] === true;
    } catch {
      return false;
    }
  }

  public setFlag(name: string, value: boolean): void {
    let state: Record<string, unknown>;
    try {
      state = JSON.parse(fs.readFileSync(path.join(this.uiDir, 'ui-flags.json'), 'utf8')) as Record<string, unknown>;
    } catch {
      state = {};
    }
    writeUtf8NoBomAtomic(path.join(this.uiDir, 'ui-flags.json'), `${JSON.stringify({ ...state, [name]: value }, null, 2)}\n`);
  }

  public getSessionMcpEnabled(name: string): boolean {
    const v = this.readSessionMcpState()[name];
    if (v === undefined) return OPT_IN_SESSION_MCP.indexOf(name) < 0 || legacyE2eDefaults();
    return v !== false;
  }

  public hasSessionMcpFlag(name: string): boolean {
    return this.readSessionMcpState()[name] !== undefined;
  }

  public setSessionMcpEnabled(name: string, enabled: boolean): void {
    const state = { ...this.readSessionMcpState(), [name]: enabled };
    writeUtf8NoBomAtomic(path.join(this.uiDir, 'session-mcp.json'), `${JSON.stringify(state, null, 2)}\n`);
  }

  private readSessionMcpState(): Record<string, boolean> {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(this.uiDir, 'session-mcp.json'), 'utf8'));
      return raw && typeof raw === 'object' ? (raw as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  }

  public getSecretEnvMap(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of this.inMemorySecrets.entries()) {
      out[k] = v;
    }
    return out;
  }

  private loadSettings(): AppSettings {
    if (!fs.existsSync(this.settingsPath)) return mergeSettingsPatch(DEFAULT_SETTINGS, {});
    try {
      const text = fs.readFileSync(this.settingsPath, 'utf8').replace(/^\uFEFF/, '');
      const { settings, droppedPaths } = restoreSettings(JSON.parse(text));
      if (droppedPaths.length > 0) {
        this.keepUnreadableSettings();
        console.error('[ui-settings] invalid fields reset to defaults:', droppedPaths.join(', '));
      }
      return settings;
    } catch (error) {
      this.keepUnreadableSettings();
      console.error('[ui-settings] unreadable, starting from defaults:', (error as Error).name);
      return mergeSettingsPatch(DEFAULT_SETTINGS, {});
    }
  }

  /** The next save overwrites the file, so the original has to survive next to it. */
  private keepUnreadableSettings(): void {
    try {
      fs.copyFileSync(this.settingsPath, `${this.settingsPath}.invalid-${Date.now()}`);
    } catch (error) {
      console.error('[ui-settings] could not keep the original file:', (error as Error).name);
    }
  }

  private saveSettings(): void {
    writeUtf8NoBomAtomic(this.settingsPath, `${JSON.stringify(this.settings, null, 2)}\n`);
  }

  private syncBuiltInEnvProviders(): void {
    const providers: ModelProviderConfig[] = [...this.settings.model.providers];
    const customModels: CustomModelConfig[] = [...this.settings.model.customModels];
    let changed = false;

    const upsertProvider = (prov: ModelProviderConfig, modelCfg: CustomModelConfig) => {
      if (!providers.some((p) => p.id === prov.id)) {
        providers.unshift(prov);
        changed = true;
      }
      if (!customModels.some((m) => m.id === modelCfg.id)) {
        customModels.unshift(modelCfg);
        changed = true;
      }
    };

    const mockUrl = process.env.QODER_E2E_MOCK_URL?.trim();
    if (mockUrl) {
      upsertProvider(
        {
          id: QODER_E2E_PROVIDER_ID,
          presetId: 'custom-openai',
          label: 'E2E Mock OpenAI',
          type: 'openai-compatible',
          protocol: 'openai',
          authType: 'none',
          baseUrl: mockUrl,
          apiKeyRef: '',
          models: [E2E_MOCK_MODEL],
          enabled: true,
        },
        {
          id: QODER_E2E_MODEL_ID,
          label: E2E_MOCK_MODEL,
          providerId: QODER_E2E_PROVIDER_ID,
          model: E2E_MOCK_MODEL,
          contextWindow: 128000,
          maxContextWindow: 128000,
          capabilities: ['tools', 'streaming', 'thinking'],
        },
      );
    }

    let defaultModelId = this.settings.model.defaultModelId;
    if (mockUrl) {
      defaultModelId = QODER_E2E_MODEL_ID;
      changed = true;
    } else if (defaultModelId && !defaultModelId.startsWith('goose::') && !customModels.some((m) => m.id === defaultModelId)) {
      // Older builds defaulted to demo ids that no longer exist; fall back to a real model or none.
      defaultModelId = customModels[0]?.id ?? '';
      changed = true;
    }

    if (changed) {
      this.settings = mergeSettingsPatch(this.settings, {
        model: {
          defaultModelId,
          providers,
          customModels,
        },
      });
      this.saveSettings();
    }
  }

  public getSettings(): AppSettings {
    return this.settings;
  }

  public updateSettings(patch: Record<string, unknown>): AppSettings {
    this.settings = mergeSettingsPatch(this.settings, patch);
    this.saveSettings();
    const cu = patch.computerUse as { enabled?: unknown } | undefined;
    if (cu && typeof cu.enabled === 'boolean') this.setSessionMcpEnabled('computer-use', cu.enabled);
    return this.settings;
  }

  /** S24: per-tool policies are replaced whole (a deep merge could never drop a tool). */
  public setToolPolicies(policies: Record<string, 'allow' | 'ask' | 'deny'>): AppSettings {
    const next = { ...this.settings, permissions: { ...this.settings.permissions, toolPolicies: {} } };
    this.settings = mergeSettingsPatch(next, { permissions: { toolPolicies: policies } });
    this.saveSettings();
    return this.settings;
  }

  public resetSettings(): AppSettings {
    this.settings = mergeSettingsPatch(DEFAULT_SETTINGS, {});
    this.syncBuiltInEnvProviders();
    this.saveSettings();
    return this.settings;
  }

  private loadWorkspaces(): WorkspaceRecordDto[] {
    try {
      if (fs.existsSync(this.workspacesPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.workspacesPath, 'utf8'));
        if (Array.isArray(parsed)) return parsed as WorkspaceRecordDto[];
      }
    } catch {
      // Fallback
    }
    return [];
  }

  private saveWorkspaces(): void {
    writeUtf8NoBomAtomic(this.workspacesPath, `${JSON.stringify(this.workspaces, null, 2)}\n`);
  }

  public listWorkspaces(): WorkspaceRecordDto[] {
    return [...this.workspaces];
  }

  public addWorkspace(ws: Omit<WorkspaceRecordDto, 'id'>): WorkspaceRecordDto {
    const existing = this.workspaces.find(
      (x) => path.resolve(x.path).toLowerCase() === path.resolve(ws.path).toLowerCase(),
    );
    if (existing) return existing;
    const item: WorkspaceRecordDto = {
      ...ws,
      id: `ws-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    };
    this.workspaces = [item, ...this.workspaces];
    this.saveWorkspaces();
    return item;
  }

  /** S25-J: rename / recolor / change the icon; the folder itself never changes. */
  public updateWorkspace(id: string, patch: { name?: unknown; color?: unknown; icon?: unknown }): WorkspaceRecordDto {
    const ws = this.workspaces.find((w) => w.id === id);
    if (!ws) throw new Error(`Unknown workspace ${id}`);
    const next = { ...ws };
    if (patch.name !== undefined) {
      const name = String(patch.name).replace(/\s+/g, ' ').trim();
      if (!name || name.length > 80) throw new Error('A workspace name is 1–80 characters');
      next.name = name;
    }
    if (patch.color !== undefined) {
      if (typeof patch.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(patch.color)) throw new Error('Color must be #RRGGBB');
      next.color = patch.color;
    }
    if (patch.icon !== undefined) {
      if (typeof patch.icon !== 'string' || !/^[a-z-]{1,24}$/.test(patch.icon)) throw new Error('Unknown icon');
      next.icon = patch.icon;
    }
    this.workspaces = this.workspaces.map((w) => (w.id === id ? next : w));
    this.saveWorkspaces();
    return next;
  }

  public removeWorkspace(id: string): boolean {
    const next = this.workspaces.filter((w) => w.id !== id);
    if (next.length === this.workspaces.length) return false;
    this.workspaces = next;
    this.saveWorkspaces();
    return true;
  }

  private loadSessionMeta(): Record<string, SessionUiMeta> {
    try {
      if (fs.existsSync(this.sessionMetaPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.sessionMetaPath, 'utf8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, SessionUiMeta>;
        }
      }
    } catch {
      // Fallback
    }
    return {};
  }

  /** Called after every session meta write (S19-A: refreshes the hook file access policies). */
  public onSessionMetaChange: (() => void) | null = null;

  private saveSessionMeta(): void {
    writeUtf8NoBomAtomic(this.sessionMetaPath, `${JSON.stringify(this.sessionMeta, null, 2)}\n`);
    this.onSessionMetaChange?.();
  }

  public getSessionMeta(sessionId: string): SessionUiMeta | undefined {
    return this.sessionMeta[sessionId];
  }

  public upsertSessionMeta(sessionId: string, patch: Partial<SessionUiMeta>): SessionUiMeta {
    const prev: SessionUiMeta = this.sessionMeta[sessionId] ?? {
      workspaceId: null,
      pinned: false,
      unread: false,
      archived: false,
      modelId: this.settings.model.defaultModelId,
      reasoningEffort: this.settings.model.defaultReasoningEffort,
      contextWindow: 200000,
      contextPercent: 0,
    };
    const next: SessionUiMeta = { ...prev, ...patch };
    this.sessionMeta[sessionId] = next;
    this.saveSessionMeta();
    return next;
  }

  public listSessionMetaEntries(): Array<[string, SessionUiMeta]> {
    return Object.entries(this.sessionMeta);
  }

  public deleteSessionMeta(sessionId: string): void {
    if (sessionId in this.sessionMeta) {
      delete this.sessionMeta[sessionId];
      this.saveSessionMeta();
    }
  }
}
