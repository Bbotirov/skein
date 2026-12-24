import crypto from 'node:crypto';
import { appendPerfTelemetry, turnElapsedMono } from './perfTelemetry';
import {
  DEFAULT_GOOSE_MCP_HOST_CAPABILITIES,
  type AddConfigExtensionRequest_unstable,
  type CustomProviderCreateRequest_unstable,
  type CustomProviderCreateResponse_unstable,
  type CustomProviderDeleteResponse_unstable,
  type CustomProviderUpdateRequest_unstable,
  type CustomProviderUpdateResponse_unstable,
  type ExportSessionResponse_unstable,
  type GetConfigExtensionsResponse_unstable,
  type GetSessionExtensionsResponse_unstable,
  type GetSessionInfoResponse_unstable,
  type GetToolsResponse_unstable,
  type GooseExtension,
  type GooseToolCallResponse_unstable,
  type ListProvidersResponse_unstable,
  type PreferenceValue,
  type ProviderReadinessCheckResponse_unstable,
  type RefreshProviderInventoryResponse_unstable,
  type SetToolPermissionsResponse_unstable,
  type ToolPermissionEntry,
} from '@aaif/goose-acp-client';
import {
  methods,
  PROTOCOL_VERSION,
  type CreateElicitationRequest,
  type CreateElicitationResponse,
  type ForkSessionResponse,
  type ListSessionsResponse,
  type LoadSessionResponse,
  type McpServer,
  type NewSessionResponse,
  type PromptResponse,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionConfigOption,
  type SessionNotification,
  type ContentBlock,
} from '@agentclientprotocol/sdk/unstable';
import { createWebSocketStream } from '@agentclientprotocol/sdk/experimental/ws-client';
import { connectGooseAcpClient, type GooseAcpClient } from '../acp/gooseAcpClient';
import type { ApprovalDecision } from '../shared/tools';
import { extractThinkingEffortOptions, mapUiEffortToGooseValue } from './effortMapping';
import { mapDecisionToOptionId } from './eventTranslator';

export interface AcpHostListeners {
  onSessionUpdate: (sessionId: string, update: Record<string, unknown>) => void;
  onPermissionRequest: (approvalId: string, request: RequestPermissionRequest) => void;
  onElicitationRequest?: (requestId: string, request: CreateElicitationRequest) => void;
  onDisconnected?: () => void;
}

interface PendingPermission {
  approvalId: string;
  sessionId: string;
  request: RequestPermissionRequest;
  resolve: (response: RequestPermissionResponse) => void;
}

interface PendingElicitation {
  requestId: string;
  sessionId?: string;
  request: CreateElicitationRequest;
  resolve: (response: CreateElicitationResponse) => void;
}

export interface LoadedSession {
  response: LoadSessionResponse;
  replayUpdates: Record<string, unknown>[];
}

export class AcpHostClient {
  private acpUrl: string;
  private listeners: AcpHostListeners;
  private client: GooseAcpClient | null = null;
  private connectPromise: Promise<GooseAcpClient> | null = null;
  private replayBuffers = new Map<string, Record<string, unknown>[]>();
  private sessionLoads = new Map<string, Promise<LoadedSession>>();
  private pendingPermissions = new Map<string, PendingPermission>();
  private pendingElicitations = new Map<string, PendingElicitation>();
  private sessionConfigOptions = new Map<string, SessionConfigOption[]>();
  private sessionModes = new Map<string, string>();
  private sessionEfforts = new Map<string, string>();
  private activeSessionIds = new Set<string>();

  constructor(acpUrl: string, listeners: AcpHostListeners) {
    this.acpUrl = acpUrl;
    this.listeners = listeners;
  }

  public updateUrl(nextUrl: string): void {
    if (this.acpUrl !== nextUrl) {
      this.close();
      this.acpUrl = nextUrl;
    }
  }

  public isConnected(): boolean {
    return this.client !== null;
  }

  public async getClient(): Promise<GooseAcpClient> {
    if (this.client) return this.client;
    if (!this.connectPromise) {
      this.connectPromise = this.openConnection().catch((err) => {
        this.connectPromise = null;
        throw err;
      });
    }
    return this.connectPromise;
  }

  private async openConnection(): Promise<GooseAcpClient> {
    const stream = createWebSocketStream(this.acpUrl, { protocols: [] });
    const client = connectGooseAcpClient(stream, {
      requestPermission: async (request) => this.handlePermissionRequest(request),
      sessionUpdate: async (notification) => this.handleSessionNotification(notification),
      createElicitation: async (request) => this.handleElicitationRequest(request),
      unstable_sessionRecipeRequestParams: async () => ({ values: {} }),
      unstable_sessionUpdate: async () => undefined,
      unstable_providerDeviceCode: async () => undefined,
    });

    await client.connection.agent.request(methods.agent.initialize, {
      protocolVersion: PROTOCOL_VERSION,
      clientCapabilities: {
        elicitation: { form: {} },
        _meta: {
          goose: {
            mcpHostCapabilities: DEFAULT_GOOSE_MCP_HOST_CAPABILITIES,
            customNotifications: true,
            recipeParameterRequests: false,
          },
        },
      },
      clientInfo: {
        name: 'skein',
        version: '1.62.0',
      },
    });

    this.client = client;
    // S25 supervisor: a dropped socket (goose serve crashed or restarted) clears the client, so the
    // next request reconnects instead of writing into a dead connection forever.
    void client.connection.closed.then(() => {
      if (this.client !== client) return;
      this.dropConnection();
      this.listeners.onDisconnected?.();
    });
    return client;
  }

  /** Forgets the connection and everything bound to it; pending approvals are cancelled. */
  private dropConnection(): void {
    this.activeSessionIds.clear();
    this.sessionConfigOptions.clear();
    for (const pending of this.pendingPermissions.values()) {
      pending.resolve({ outcome: { outcome: 'cancelled' } });
    }
    this.pendingPermissions.clear();
    for (const pending of this.pendingElicitations.values()) {
      pending.resolve({ action: 'cancel' });
    }
    this.pendingElicitations.clear();
    this.replayBuffers.clear();
    this.sessionLoads.clear();
    this.client = null;
    this.connectPromise = null;
  }

  /** True when this connection has loaded or created the session (a fresh backend has none). */
  public isSessionLoaded(sessionId: string): boolean {
    return this.activeSessionIds.has(sessionId);
  }

  private async handleSessionNotification(notification: SessionNotification): Promise<void> {
    const sessionId = String(notification.sessionId);
    const update = notification.update as unknown as Record<string, unknown>;
    if (update.sessionUpdate === 'config_option_update' && Array.isArray(update.configOptions)) {
      this.sessionConfigOptions.set(sessionId, update.configOptions as SessionConfigOption[]);
      this.seedSessionMode(sessionId, update.configOptions);
    }
    const buffer = this.replayBuffers.get(sessionId);
    if (buffer) {
      buffer.push(update);
      return;
    }
    this.listeners.onSessionUpdate(sessionId, update);
  }

  public getSessionConfigOptions(sessionId: string): SessionConfigOption[] | undefined {
    return this.sessionConfigOptions.get(sessionId);
  }

  private handlePermissionRequest(
    request: RequestPermissionRequest,
  ): Promise<RequestPermissionResponse> {
    const sessionId = String(request.sessionId);
    const approvalId = `${request.toolCall.toolCallId}::${crypto.randomUUID()}`;
    return new Promise<RequestPermissionResponse>((resolve) => {
      this.pendingPermissions.set(approvalId, {
        approvalId,
        sessionId,
        request,
        resolve,
      });
      this.listeners.onPermissionRequest(approvalId, request);
    });
  }

  public respondPermission(approvalId: string, decision: ApprovalDecision): boolean {
    const pending = this.pendingPermissions.get(approvalId);
    if (!pending) return false;
    this.pendingPermissions.delete(approvalId);
    const optionId = mapDecisionToOptionId(decision, pending.request.options);
    if (!optionId) {
      pending.resolve({ outcome: { outcome: 'cancelled' } });
      return true;
    }
    pending.resolve({
      outcome: {
        outcome: 'selected',
        optionId,
      },
    });
    return true;
  }

  public hasPendingPermission(approvalId: string): boolean {
    return this.pendingPermissions.has(approvalId);
  }

  public cancelPermissionsForSession(sessionId: string): void {
    for (const [id, pending] of this.pendingPermissions.entries()) {
      if (pending.sessionId === sessionId) {
        this.pendingPermissions.delete(id);
        pending.resolve({ outcome: { outcome: 'cancelled' } });
      }
    }
    for (const [id, pending] of this.pendingElicitations.entries()) {
      if (pending.sessionId === sessionId) {
        this.pendingElicitations.delete(id);
        pending.resolve({ action: 'cancel' });
      }
    }
  }

  private handleElicitationRequest(
    request: CreateElicitationRequest,
  ): Promise<CreateElicitationResponse> {
    if (!this.listeners.onElicitationRequest) {
      return Promise.resolve({ action: 'cancel' });
    }
    const requestId = `elicitation-${crypto.randomUUID()}`;
    const rawSessionId = (request as Record<string, unknown>).sessionId;
    const sessionId = typeof rawSessionId === 'string' ? rawSessionId : undefined;
    return new Promise<CreateElicitationResponse>((resolve) => {
      this.pendingElicitations.set(requestId, {
        requestId,
        sessionId,
        request,
        resolve,
      });
      this.listeners.onElicitationRequest?.(requestId, request);
    });
  }

  public respondElicitation(requestId: string, response: CreateElicitationResponse): boolean {
    const pending = this.pendingElicitations.get(requestId);
    if (!pending) return false;
    this.pendingElicitations.delete(requestId);
    pending.resolve(response);
    return true;
  }

  public async listSessions(): Promise<ListSessionsResponse> {
    const client = await this.getClient();
    return client.connection.agent.request(methods.agent.session.list, {
      _meta: {
        types: ['user', 'scheduled', 'acp'],
      },
    });
  }

  public getKnownSessionIds(): string[] {
    return Array.from(this.activeSessionIds);
  }

  public async newSession(
    cwd: string,
    mcpServers: McpServer[] = [],
  ): Promise<NewSessionResponse> {
    const client = await this.getClient();
    const res = await client.connection.agent.request(methods.agent.session.new, {
      cwd,
      mcpServers,
      _meta: { client: 'goose-desktop' },
    });
    const sid = String(res.sessionId);
    this.activeSessionIds.add(sid);
    if (Array.isArray(res.configOptions)) {
      this.sessionConfigOptions.set(sid, res.configOptions);
      this.seedSessionMode(sid, res.configOptions);
    }
    return res;
  }

  /**
   * Loads of one session that overlap (the startup restore and a click or a prompt on the same task) share
   * one request: replayed updates carry no request id, so a second load would take the first one's history.
   */
  public loadSession(sessionId: string, cwd: string, mcpServers: McpServer[] = []): Promise<LoadedSession> {
    const running = this.sessionLoads.get(sessionId);
    if (running) return running;
    const load = this.requestSessionLoad(sessionId, cwd, mcpServers).finally(() => {
      if (this.sessionLoads.get(sessionId) === load) this.sessionLoads.delete(sessionId);
    });
    this.sessionLoads.set(sessionId, load);
    return load;
  }

  private async requestSessionLoad(sessionId: string, cwd: string, mcpServers: McpServer[]): Promise<LoadedSession> {
    const client = await this.getClient();
    const buffer: Record<string, unknown>[] = [];
    this.sessionConfigOptions.delete(sessionId);
    this.replayBuffers.set(sessionId, buffer);
    try {
      const response = await client.connection.agent.request(methods.agent.session.load, {
        sessionId,
        cwd,
        mcpServers,
      });
      this.activeSessionIds.add(sessionId);
      if (Array.isArray(response.configOptions)) {
        this.sessionConfigOptions.set(sessionId, response.configOptions);
        this.seedSessionMode(sessionId, response.configOptions);
      }
      return { response, replayUpdates: buffer };
    } finally {
      if (this.replayBuffers.get(sessionId) === buffer) this.replayBuffers.delete(sessionId);
    }
  }

  public async forkSession(
    sessionId: string,
    cwd: string,
    mcpServers: McpServer[] = [],
  ): Promise<ForkSessionResponse> {
    const client = await this.getClient();
    const res = await client.connection.agent.request(methods.agent.session.fork, {
      sessionId,
      cwd,
      mcpServers,
    });
    const sid = String(res.sessionId);
    this.activeSessionIds.add(sid);
    if (Array.isArray(res.configOptions)) {
      this.sessionConfigOptions.set(sid, res.configOptions);
      this.seedSessionMode(sid, res.configOptions);
    }
    return res;
  }

  public async getSessionInfo(sessionId: string): Promise<GetSessionInfoResponse_unstable> {
    const client = await this.getClient();
    return client.goose.sessionInfo_unstable({ sessionId });
  }

  public async deleteSession(sessionId: string): Promise<void> {
    this.cancelPermissionsForSession(sessionId);
    this.sessionConfigOptions.delete(sessionId);
    this.sessionModes.delete(sessionId);
    this.sessionEfforts.delete(sessionId);
    this.activeSessionIds.delete(sessionId);
    const client = await this.getClient();
    await client.connection.agent.request(methods.agent.session.delete, { sessionId });
  }

  public async renameSession(sessionId: string, title: string): Promise<void> {
    const client = await this.getClient();
    await client.goose.sessionRename_unstable({ sessionId, title });
  }

  public async setSessionSystemPrompt(
    sessionId: string,
    text: string,
    mode: 'append' | 'set' = 'append',
    key = 'skein_rules',
  ): Promise<void> {
    const client = await this.getClient();
    await client.goose.sessionSystemPromptSet_unstable({
      sessionId,
      mode,
      key,
      text,
    });
  }

  public async setArchived(sessionId: string, archived: boolean): Promise<void> {
    const client = await this.getClient();
    if (archived) {
      await client.goose.sessionArchive_unstable({ sessionId });
    } else {
      await client.goose.sessionUnarchive_unstable({ sessionId });
    }
  }

  public async exportSession(
    sessionId: string,
    format: 'json' | 'markdown',
  ): Promise<ExportSessionResponse_unstable> {
    const client = await this.getClient();
    return client.goose.sessionExport_unstable({ sessionId, format });
  }

  public async importSession(input: string): Promise<{ sessionId: string; messageCount: number }> {
    const client = await this.getClient();
    const res = await client.goose.sessionImport_unstable({ input });
    return { sessionId: String(res.sessionId), messageCount: res.messageCount };
  }

  private seedSessionMode(sessionId: string, configOptions: unknown): void {
    if (!Array.isArray(configOptions)) return;
    for (const opt of configOptions) {
      if (!opt || typeof opt !== 'object') continue;
      const rec = opt as { id?: unknown; type?: unknown; currentValue?: unknown };
      if ((rec.id === 'mode' || rec.type === 'mode') && typeof rec.currentValue === 'string') {
        const v = rec.currentValue;
        if (v === 'auto' || v === 'approve' || v === 'smart_approve') {
          this.sessionModes.set(sessionId, v);
          return;
        }
      }
    }
  }

  public async setSessionMode(
    sessionId: string,
    modeId: 'auto' | 'approve' | 'smart_approve',
  ): Promise<void> {
    if (this.sessionModes.get(sessionId) === modeId) return;
    const client = await this.getClient();
    await client.connection.agent.request(methods.agent.session.setMode, {
      sessionId,
      modeId,
    });
    this.sessionModes.set(sessionId, modeId);
  }

  public async setSessionProviderModel(
    sessionId: string,
    providerId: string,
    modelName: string,
    thinkingEffort?: string,
  ): Promise<SessionConfigOption[] | undefined> {
    const client = await this.getClient();
    let latestOptions: SessionConfigOption[] | undefined = this.sessionConfigOptions.get(sessionId);

    // Changing providers reloads the engine. Reuse only an exact pair confirmed
    // by the current session. Effort is handled separately below.
    const current = (id: string) =>
      latestOptions?.find((entry) => entry.id === id && entry.type === 'select')?.currentValue;
    const telCfg = (kind: string, t0: number, extra: Record<string, unknown> = {}) => {
      if (!process.env.SKEIN_PERF_TELEMETRY_FILE) return;
      appendPerfTelemetry({ kind, sessionId, durationMs: Math.round((performance.now() - t0) * 10) / 10, ...(turnElapsedMono(sessionId) !== null ? { turnElapsedMs: turnElapsedMono(sessionId) } : {}), ...extra });
    };
    if (current('provider') !== providerId || current('model') !== modelName) {
      telCfg('cfg_provider_model_branch', performance.now(), { curP: current('provider'), curM: current('model'), targetP: providerId, targetM: modelName });
      this.sessionConfigOptions.delete(sessionId);
      this.sessionEfforts.delete(sessionId);
      latestOptions = undefined;
      let t0 = performance.now();
      const provRes = await client.connection.agent.request(methods.agent.session.setConfigOption, {
        sessionId,
        configId: 'provider',
        value: providerId,
      });
      telCfg('cfg_set_provider_ms', t0);
      if (Array.isArray(provRes?.configOptions)) {
        latestOptions = provRes.configOptions;
        this.sessionConfigOptions.set(sessionId, latestOptions);
      }

      t0 = performance.now();
      const modelRes = await client.connection.agent.request(methods.agent.session.setConfigOption, {
        sessionId,
        configId: 'model',
        value: modelName,
      });
      telCfg('cfg_set_model_ms', t0);
      if (Array.isArray(modelRes?.configOptions)) {
        latestOptions = modelRes.configOptions;
        this.sessionConfigOptions.set(sessionId, latestOptions);
      }
    }

    if (thinkingEffort) {
      const effortOpt = extractThinkingEffortOptions(latestOptions);
      // S29-K1: goose reports only ['off'] for custom reasoning providers; send the valid 1:1 value anyway.
      const gooseMaskedEffort =
        effortOpt.supported && effortOpt.values.length === 1 && effortOpt.values[0] === 'off';
      const validEffort = mapUiEffortToGooseValue(
        thinkingEffort,
        gooseMaskedEffort ? undefined : effortOpt.supported ? effortOpt.values : latestOptions ? [] : undefined,
      );
      if (validEffort) {
        if (this.sessionEfforts.get(sessionId) !== validEffort) {
          const tEff = performance.now();
          try {
            const effRes = await client.connection.agent.request(methods.agent.session.setConfigOption, {
              sessionId,
              configId: 'thinking_effort',
              value: validEffort,
            });
            this.sessionEfforts.set(sessionId, validEffort);
            if (Array.isArray(effRes?.configOptions)) {
              latestOptions = effRes.configOptions;
              this.sessionConfigOptions.set(sessionId, latestOptions);
            }
            telCfg('cfg_set_effort_ms', tEff, { ok: true });
          } catch {
            // Only Goose-masked custom providers (off-only option) are guaranteed to get wire effort from ModelProxy.
            // Other models must retry on the next turn if setConfigOption failed transiently.
            if (gooseMaskedEffort) this.sessionEfforts.set(sessionId, validEffort);
            telCfg('cfg_set_effort_ms', tEff, { ok: false });
          }
        }
      }
    }
    return latestOptions;
  }

  public async promptSession(
    sessionId: string,
    prompt: ContentBlock[],
  ): Promise<PromptResponse> {
    const client = await this.getClient();
    return client.connection.agent.request(methods.agent.session.prompt, {
      sessionId,
      prompt,
    });
  }

  public async cancelPrompt(sessionId: string): Promise<void> {
    this.cancelPermissionsForSession(sessionId);
    const client = await this.getClient();
    await client.connection.agent.notify(methods.agent.session.cancel, { sessionId });
  }

  public async listProviders(): Promise<ListProvidersResponse_unstable> {
    const client = await this.getClient();
    return client.goose.providersList_unstable({});
  }

  public async createCustomProvider(
    params: CustomProviderCreateRequest_unstable,
  ): Promise<CustomProviderCreateResponse_unstable> {
    const client = await this.getClient();
    return client.goose.providersCustomCreate_unstable(params);
  }

  public async updateCustomProvider(
    params: CustomProviderUpdateRequest_unstable,
  ): Promise<CustomProviderUpdateResponse_unstable> {
    const client = await this.getClient();
    return client.goose.providersCustomUpdate_unstable(params);
  }

  public async deleteCustomProvider(
    providerId: string,
  ): Promise<CustomProviderDeleteResponse_unstable> {
    const client = await this.getClient();
    return client.goose.providersCustomDelete_unstable({ providerId });
  }

  public async checkProviderReadiness(
    providerId: string,
  ): Promise<ProviderReadinessCheckResponse_unstable> {
    const client = await this.getClient();
    return client.goose.providersReadinessCheck_unstable({ providerId });
  }

  public async refreshProviderInventory(
    providerIds?: string[],
  ): Promise<RefreshProviderInventoryResponse_unstable> {
    const client = await this.getClient();
    return client.goose.providersInventoryRefresh_unstable(
      providerIds ? { providerIds } : {},
    );
  }

  public async saveDefaults(providerId: string, modelId?: string): Promise<void> {
    const client = await this.getClient();
    await client.goose.defaultsSave_unstable({
      providerId,
      modelId: modelId ?? null,
    });
  }

  public async savePreferences(values: PreferenceValue[]): Promise<void> {
    const client = await this.getClient();
    await client.goose.preferencesSave_unstable({ values });
  }

  public async listConfigExtensions(): Promise<GetConfigExtensionsResponse_unstable> {
    const client = await this.getClient();
    return client.goose.configExtensionsList_unstable({});
  }

  public async setConfigExtensionEnabled(configKey: string, enabled: boolean): Promise<void> {
    const client = await this.getClient();
    await client.goose.configExtensionsSetEnabled_unstable({ configKey, enabled });
  }

  public async addConfigExtension(
    extension: AddConfigExtensionRequest_unstable['extension'],
    enabled = true,
  ): Promise<void> {
    const client = await this.getClient();
    await client.goose.configExtensionsAdd_unstable({ extension, enabled });
  }

  public async removeConfigExtension(configKey: string): Promise<void> {
    const client = await this.getClient();
    await client.goose.configExtensionsRemove_unstable({ configKey });
  }

  public async listSessionExtensions(
    sessionId: string,
  ): Promise<GetSessionExtensionsResponse_unstable> {
    const client = await this.getClient();
    return client.goose.sessionExtensionsList_unstable({ sessionId });
  }

  public async addSessionExtension(sessionId: string, extension: GooseExtension): Promise<void> {
    const client = await this.getClient();
    await client.goose.sessionExtensionsAdd_unstable({ sessionId, extension });
  }

  public async removeSessionExtension(sessionId: string, extensionKey: string): Promise<void> {
    const client = await this.getClient();
    await client.goose.sessionExtensionsRemove_unstable({ sessionId, extensionKey });
  }

  public async listTools(
    sessionId: string,
    extensionName?: string,
  ): Promise<GetToolsResponse_unstable> {
    const client = await this.getClient();
    return client.goose.toolsList_unstable({
      sessionId,
      ...(extensionName ? { extensionName } : {}),
    });
  }

  public async setToolPermissions(
    toolPermissions: ToolPermissionEntry[],
  ): Promise<SetToolPermissionsResponse_unstable> {
    const client = await this.getClient();
    return client.goose.toolsPermissionsSet_unstable({ toolPermissions });
  }

  public async callTool(
    sessionId: string,
    extensionName: string,
    name: string,
    args?: unknown,
  ): Promise<GooseToolCallResponse_unstable> {
    const client = await this.getClient();
    return client.goose.toolsCall_unstable({
      sessionId,
      extensionName,
      name,
      ...(args !== undefined ? { arguments: args } : {}),
    });
  }

  public async upsertConfig(key: string, value: unknown, isSecret = false): Promise<void> {
    const client = await this.getClient();
    await client.goose.configUpsert_unstable({ key, value, isSecret });
  }

  public async readConfig(key: string, isSecret = false): Promise<unknown> {
    const client = await this.getClient();
    const res = await client.goose.configRead_unstable({ key, isSecret });
    return res.value;
  }

  public async removeConfig(key: string, isSecret = false): Promise<void> {
    const client = await this.getClient();
    await client.goose.configRemove_unstable({ key, isSecret });
  }

  public close(): void {
    this.activeSessionIds.clear();
    this.sessionConfigOptions.clear();
    for (const pending of this.pendingPermissions.values()) {
      pending.resolve({ outcome: { outcome: 'cancelled' } });
    }
    this.pendingPermissions.clear();
    for (const pending of this.pendingElicitations.values()) {
      pending.resolve({ action: 'cancel' });
    }
    this.pendingElicitations.clear();
    this.replayBuffers.clear();
    this.sessionLoads.clear();
    if (this.client) {
      try {
        this.client.connection.close();
      } catch {
        // Ignore close errors
      }
      this.client = null;
    }
    this.connectPromise = null;
  }
}
