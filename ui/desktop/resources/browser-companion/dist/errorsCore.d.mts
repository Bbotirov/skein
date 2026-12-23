export type CompanionErrorCode =
  | 'PROTECTED_PAGE'
  | 'SCHEME_NOT_ALLOWED'
  | 'NO_HOST_PERMISSION'
  | 'ELEMENT_NOT_FOUND'
  | 'ELEMENT_STALE'
  | 'ELEMENT_OCCLUDED'
  | 'NOT_INTERACTIVE'
  | 'TIMEOUT'
  | 'DETACHED'
  | 'LOGIN_REQUIRED'
  | 'CAPTCHA_DETECTED'
  | 'CONFIRM_REQUIRED';

export interface CompanionErrorResult {
  ok: false;
  code: CompanionErrorCode;
  hint: string;
  retryable: boolean;
  error: string;
  text: string;
  data?: unknown;
}

export declare const ERROR_CODES: Readonly<Record<CompanionErrorCode, CompanionErrorCode>>;

export declare class CompanionError extends Error {
  code: CompanionErrorCode;
  hint: string;
  retryable: boolean;
  data?: unknown;
  constructor(
    code: CompanionErrorCode,
    message: string,
    options?: { hint?: string; retryable?: boolean; data?: unknown },
  );
  toResult(): CompanionErrorResult;
}

export declare function makeError(input?: {
  code?: CompanionErrorCode | string;
  hint?: string;
  retryable?: boolean;
  text?: string;
  error?: string;
  data?: unknown;
}): CompanionErrorResult;

export declare function isTypedError(value: unknown): value is CompanionErrorResult;

export declare function classifyError(
  err: unknown,
  fallbackCode?: CompanionErrorCode,
): CompanionErrorResult;

export declare function canAutoRetry(
  result: { ok?: boolean; retryable?: boolean } | null | undefined,
  options?: { attempts?: number; sideEffect?: boolean },
): boolean;
