import type { CompanionErrorCode } from './errorsCore.mjs';

export interface StandaloneToolResult {
  ok: boolean;
  text?: string;
  error?: string;
  code?: CompanionErrorCode;
  hint?: string;
  retryable?: boolean;
  data?: any;
}

export interface StandalonePolicyDeps {
  invoke: (method: string, params: Record<string, unknown>) => Promise<StandaloneToolResult>;
  getActiveTab?: () => Promise<{ id?: number; title?: string; url?: string } | null>;
  getTab?: (tabId: number) => Promise<{ id?: number; title?: string; url?: string } | null>;
  requestPermission?: (
    request: Record<string, unknown>,
    meta: { origin: string; mode: 'read' | 'act' },
  ) => Promise<{ decision: 'allow' | 'deny'; always?: boolean; readOnly?: boolean }>;
  requestConfirm?: (
    request: Record<string, unknown>,
    meta: { origin: string; tool: string; action: Record<string, unknown> },
  ) => Promise<boolean>;
  logAction?: (entry: { action: string; detail: string; outcome: 'ok' | 'denied' | 'error'; tabTitle: string; tabUrl: string }) => void;
  now?: () => number;
  newId?: (prefix: string) => string;
}

export declare function executeStandaloneTool(input: {
  name: string;
  args?: Record<string, unknown>;
  deps: StandalonePolicyDeps;
}): Promise<StandaloneToolResult>;

export declare function resolveSitePermission(input: {
  allowAllSites: boolean;
  existing?: { decision: 'allow' | 'deny'; readOnly?: boolean };
  mode: 'read' | 'act';
}): { decision: 'allow' | 'deny'; always: false; readOnly: boolean } | null;
