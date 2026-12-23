export interface AgentConfig {
  provider?: 'openai' | 'anthropic';
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  reasoningEffort?: string;
}

export interface AgentToolResult {
  ok: boolean;
  text?: string;
  error?: string;
  data?: Record<string, any>;
}

export interface AgentChatEvent {
  type: string;
  [key: string]: any;
}

export interface AgentLoopResult {
  ok: boolean;
  text?: string;
  error?: string;
  aborted?: boolean;
}

export interface ProviderCallInput {
  config: AgentConfig;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface ProviderOptions {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface AgentProfile extends Required<AgentConfig> {
  id: string;
  name: string;
}

export declare const AGENT_CONFIG_KEY: string;
export declare const AGENT_PROFILES_KEY: string;
export declare const AGENT_ACTIVE_PROFILE_KEY: string;
export declare const DEFAULT_AGENT_PROFILES: ReadonlyArray<Readonly<AgentProfile>>;
export declare const DEFAULT_MAX_ITERATIONS: number;
export declare const DEFAULT_TIMEOUT_MS: number;
export declare const DEFAULT_MAX_TOKENS: number;
export declare const SYSTEM_PROMPT: string;
export declare class AgentError extends Error {
  aborted: boolean;
  constructor(message: string, options?: { aborted?: boolean });
}
export declare function isAbortLike(err: unknown, signal?: AbortSignal): boolean;
export declare function isOpenCodeGoBaseUrl(baseUrl: string): boolean;
export declare function isLocalBaseUrl(baseUrl: string): boolean;
export declare function normalizeAgentConfig(config: unknown): Required<AgentConfig>;
export declare function validateAgentConfig(config: unknown): { ok: boolean; error?: string };
export declare function normalizeAgentProfile(input: unknown, fallbackId?: string): AgentProfile;
export declare function agentProfileConfig(profile: unknown): Required<AgentConfig>;
export declare function normalizeAgentProfiles(rawProfiles: unknown, legacyConfig: unknown): AgentProfile[];
export declare function upsertAgentProfile(
  profiles: unknown,
  draft: AgentConfig & { name?: string },
  activeId?: string,
): { profiles: AgentProfile[]; activeId: string; profile: AgentProfile };
export declare function sanitizeErrorMessage(message: unknown, apiKey?: unknown): string;
export declare function redactSecret(text: unknown, secret?: unknown): string;
export declare function openAiChatUrl(baseUrl: string): string;
export declare function openAiModelsUrl(baseUrl: string): string;
export declare function anthropicMessagesUrl(baseUrl: string): string;
export declare function buildContextBlock(context?: Record<string, unknown>): string;
export declare function consumeSseBlocks(buffer: string): { events: string[]; rest: string };
export declare function formatToolResultForModel(result: AgentToolResult | unknown): string;
export declare function describeToolCall(name: string, argsJson: string): string;
export declare function callOpenAiChat(input: {
  fetchImpl: typeof fetch;
  config: AgentConfig;
  messages: unknown[];
  tools?: unknown[];
  signal?: AbortSignal;
  timeoutMs?: number;
  onDelta?: (text: string) => void;
}): Promise<{ content: string; toolCalls: Array<{ id: string; name: string; arguments: string }> }>;
export declare function callAnthropicMessages(input: {
  fetchImpl: typeof fetch;
  config: AgentConfig;
  system?: string;
  messages: unknown[];
  tools?: unknown[];
  signal?: AbortSignal;
  timeoutMs?: number;
  maxTokens?: number;
  onDelta?: (text: string) => void;
}): Promise<{ content: string; toolCalls: Array<{ id: string; name: string; arguments: string }> }>;
export interface AgentHistoryItem {
  role: string;
  content: string;
}
export declare function buildHistoryMessages(history: AgentHistoryItem[] | undefined): Array<{ role: 'user' | 'assistant'; content: string }>;
export declare function runAgentLoop(options: {
  config: AgentConfig;
  prompt: string;
  context?: Record<string, unknown>;
  history?: AgentHistoryItem[];
  fetchImpl?: typeof fetch;
  executeTool?: (name: string, args: Record<string, unknown>, ctx: { signal?: AbortSignal }) => Promise<AgentToolResult> | AgentToolResult;
  onEvent?: (event: AgentChatEvent) => void;
  signal?: AbortSignal;
  maxIterations?: number;
  timeoutMs?: number;
  maxTokens?: number;
  retryDelaysMs?: readonly number[];
}): Promise<AgentLoopResult>;
export declare function testProviderConnection(
  config: AgentConfig | ProviderCallInput,
  opts?: ProviderOptions,
): Promise<{ ok: boolean; error?: string; models?: string[] }>;
export declare function listProviderModels(
  config: (AgentConfig & { provider?: string }) | ProviderCallInput,
  opts?: ProviderOptions,
): Promise<{ ok: boolean; error?: string; models?: string[] }>;
