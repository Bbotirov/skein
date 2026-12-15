export type McpTransportType = 'stdio' | 'http' | 'sse' | 'in-process';

export type McpAuthMode = 'none' | 'apiKey' | 'oauth';

export interface McpOAuthConfig {
  enabled: boolean;
  authUrl?: string;
  tokenUrl?: string;
  registerUrl?: string;
  clientId?: string;
  scopes?: string[];
}

/** Renderer input for OAuth; the client secret travels once to the vault and is never returned. */
export interface McpOAuthInput {
  enabled?: boolean;
  authUrl?: string;
  tokenUrl?: string;
  registerUrl?: string;
  clientId?: string;
  clientSecret?: string;
  scopes?: string[];
}

export interface McpOAuthStatus {
  configured: boolean;
  authorized: boolean;
  hasRefreshToken: boolean;
  expiresAt?: string | null;
  expired?: boolean;
  authorizing?: boolean;
  authMode: McpAuthMode;
  clientId?: string;
  scopes?: string[];
  lastError?: string;
}

export interface McpServerConfig {
  name: string;
  type: McpTransportType;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  url?: string;
  headers?: Record<string, string>;
  disabled?: boolean;
  trusted?: boolean;
  oauth?: McpOAuthConfig;
  scope?: 'global' | 'project' | 'builtin';
}

export interface AddMcpServerInput {
  name: string;
  type: 'stdio' | 'http' | 'sse';
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  trusted?: boolean;
  oauthToken?: string;
  authMode?: McpAuthMode;
  oauth?: McpOAuthInput;
}

export interface McpToolInfo {
  name: string;
  fullName: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpResourceInfo {
  uri: string;
  name: string;
  description?: string;
  mimeType?: string;
}

export interface McpPromptInfo {
  name: string;
  description?: string;
}

/** A real check: an MCP handshake run on demand, or tools seen live in the active session. */
export interface McpHealth {
  ok: boolean;
  source: 'probe' | 'session';
  checkedAt: string;
  latencyMs?: number;
  toolCount?: number;
  serverName?: string;
  error?: string;
}

/** What the edit form needs; secret values never leave the main process. */
export interface McpEditableConfig {
  command?: string;
  args?: string[];
  env?: Array<{ name: string; value?: string; secret: boolean }>;
  url?: string;
  headers?: Array<{ name: string; value: string }>;
  authMode?: McpAuthMode;
  oauth?: McpOAuthConfig;
}

export interface McpServerStatus {
  name: string;
  type: McpTransportType;
  scope: 'global' | 'project' | 'builtin';
  enabled: boolean;
  trusted: boolean;
  state: 'connected' | 'connecting' | 'disconnected' | 'disabled' | 'error';
  error?: string;
  tools: McpToolInfo[];
  resources: McpResourceInfo[];
  prompts: McpPromptInfo[];
  hasOAuthToken: boolean;
  authMode?: McpAuthMode;
  oauth?: McpOAuthStatus;
  logs: string[];
  health?: McpHealth;
  config?: McpEditableConfig;
}
