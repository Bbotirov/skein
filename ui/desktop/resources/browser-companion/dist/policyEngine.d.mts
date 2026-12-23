import type { CompanionErrorResult } from './errorsCore.mjs';

export type SensitiveOperation =
  | 'payment'
  | 'transfer'
  | 'delete'
  | 'submit'
  | 'password'
  | 'upload'
  | 'sensitive-navigation';

export interface ConfirmTokenInfo {
  token: string;
  origin: string;
  operation: string;
  target: string;
  expiresAt: number;
}

export interface ConfirmTokenStore {
  issue(input: {
    tabId: number;
    documentId?: string;
    frameId?: number;
    actionKind: string;
    target?: string;
    paramsHash?: string;
    origin?: string;
    ttlMs?: number;
  }): ConfirmTokenInfo;
  consume(
    token: string,
    current: {
      tabId?: number;
      documentId?: string;
      frameId?: number;
      actionKind?: string;
      target?: string;
      paramsHash?: string;
    },
  ): { ok: boolean; reason?: string };
  invalidateForTab(tabId: number): void;
  size(): number;
}

export interface PolicyEvaluationResult {
  allowed: boolean;
  sensitive?: boolean;
  operation?: SensitiveOperation | null;
  confirmDetails?: { origin: string; operation: SensitiveOperation; target: string };
  error?: CompanionErrorResult;
}

export declare function detectSensitiveOperation(action?: Record<string, unknown>): SensitiveOperation | null;
export declare function isSecretField(field?: Record<string, unknown>): boolean;
export declare function redactSensitiveValue(field: Record<string, unknown> | undefined, value: unknown): string;
export declare function buildActionFingerprint(input?: {
  tabId?: number;
  documentId?: string;
  frameId?: number;
  actionKind?: string;
  target?: string;
  paramsHash?: string;
}): string;
export declare function createConfirmTokenStore(options?: {
  now?: () => number;
  makeId?: () => string;
}): ConfirmTokenStore;
export declare function evaluateCommandPolicy(input: {
  method: string;
  params?: Record<string, unknown>;
  topUrl?: string;
  frameUrl?: string;
  allowAllSites?: boolean;
  fullAccess?: boolean;
  siteRules?: Map<string, { decision: 'allow' | 'deny'; readOnly?: boolean }> | Record<string, { decision: 'allow' | 'deny'; readOnly?: boolean }>;
  actionInfo?: Record<string, unknown>;
  docState?: { loginRequired?: boolean; captchaDetected?: boolean };
  confirmStore?: ConfirmTokenStore | null;
  confirmToken?: string;
  tabId?: number;
  documentId?: string;
  frameId?: number;
}): PolicyEvaluationResult;
