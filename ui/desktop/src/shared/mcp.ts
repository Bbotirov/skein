export type McpTransportType = 'stdio' | 'http' | 'sse' | 'in-process';

export interface McpOAuthConfig {
  enabled: boolean;
  authUrl?: string;
  tokenUrl?: string;
  clientId?: string;
  scopes?: string[];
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
  logs: string[];
}
