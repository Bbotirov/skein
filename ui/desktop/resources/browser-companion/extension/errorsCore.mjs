// Typed error contract for Skein Browser Companion v2.
// Preserves `text` and `error` fields so v1 Desktop clients and callers continue to work unchanged.

export const ERROR_CODES = Object.freeze({
  PROTECTED_PAGE: 'PROTECTED_PAGE',
  SCHEME_NOT_ALLOWED: 'SCHEME_NOT_ALLOWED',
  NO_HOST_PERMISSION: 'NO_HOST_PERMISSION',
  ELEMENT_NOT_FOUND: 'ELEMENT_NOT_FOUND',
  ELEMENT_STALE: 'ELEMENT_STALE',
  ELEMENT_OCCLUDED: 'ELEMENT_OCCLUDED',
  NOT_INTERACTIVE: 'NOT_INTERACTIVE',
  TIMEOUT: 'TIMEOUT',
  DETACHED: 'DETACHED',
  LOGIN_REQUIRED: 'LOGIN_REQUIRED',
  CAPTCHA_DETECTED: 'CAPTCHA_DETECTED',
  CONFIRM_REQUIRED: 'CONFIRM_REQUIRED',
});

const KNOWN_CODES = new Set(Object.values(ERROR_CODES));

const DEFAULT_HINTS = Object.freeze({
  [ERROR_CODES.PROTECTED_PAGE]: 'Navigate to an http(s) web page outside browser internals and Web Store.',
  [ERROR_CODES.SCHEME_NOT_ALLOWED]: 'Only http:// and https:// URLs are allowed.',
  [ERROR_CODES.NO_HOST_PERMISSION]: 'Ask the user to allow this site before retrying.',
  [ERROR_CODES.ELEMENT_NOT_FOUND]: 'Take a fresh snapshot or verify the selector/text.',
  [ERROR_CODES.ELEMENT_STALE]: 'The element or document changed. Take a new snapshot and use the updated ref.',
  [ERROR_CODES.ELEMENT_OCCLUDED]: 'Another element covers the target. Dismiss or close the obstacle first.',
  [ERROR_CODES.NOT_INTERACTIVE]: 'Wait until the element is visible and enabled before interacting.',
  [ERROR_CODES.TIMEOUT]: 'Increase timeout or check whether the page finished loading.',
  [ERROR_CODES.DETACHED]: 'The target tab or debugger was closed/detached. Re-attach to an open tab.',
  [ERROR_CODES.LOGIN_REQUIRED]: 'Stop and ask the user to sign in or complete 2FA, then resume.',
  [ERROR_CODES.CAPTCHA_DETECTED]: 'Stop and ask the user to complete human verification, then resume.',
  [ERROR_CODES.CONFIRM_REQUIRED]: 'Explicit one-time user confirmation is required before executing this action.',
});

const RETRYABLE_BY_DEFAULT = new Set([
  ERROR_CODES.ELEMENT_STALE,
  ERROR_CODES.TIMEOUT,
]);

/**
 * Builds a structured v2 error result while keeping v1 `error` and `text` fields populated.
 */
export function makeError({ code, hint, retryable, text, error, data } = {}) {
  const safeCode = KNOWN_CODES.has(code) ? code : ERROR_CODES.TIMEOUT;
  const message = String(error ?? text ?? safeCode);
  const resolvedHint = typeof hint === 'string' && hint.trim() ? hint.trim() : DEFAULT_HINTS[safeCode] || '';
  const resolvedRetryable = typeof retryable === 'boolean' ? retryable : RETRYABLE_BY_DEFAULT.has(safeCode);
  const out = {
    ok: false,
    code: safeCode,
    hint: resolvedHint,
    retryable: resolvedRetryable,
    error: message,
    text: String(text ?? message),
  };
  if (data !== undefined) out.data = data;
  return out;
}

export class CompanionError extends Error {
  constructor(code, message, { hint, retryable, data } = {}) {
    super(String(message || code));
    this.name = 'CompanionError';
    this.code = KNOWN_CODES.has(code) ? code : ERROR_CODES.TIMEOUT;
    this.hint = typeof hint === 'string' && hint.trim() ? hint.trim() : DEFAULT_HINTS[this.code] || '';
    this.retryable = typeof retryable === 'boolean' ? retryable : RETRYABLE_BY_DEFAULT.has(this.code);
    if (data !== undefined) this.data = data;
  }

  toResult() {
    return makeError({
      code: this.code,
      hint: this.hint,
      retryable: this.retryable,
      error: this.message,
      text: this.message,
      data: this.data,
    });
  }
}

export function isTypedError(value) {
  return Boolean(value && typeof value === 'object' && value.ok === false && KNOWN_CODES.has(value.code));
}

/**
 * Maps an Error, CompanionError, or result object into a typed v2 error payload.
 */
export function classifyError(err, fallbackCode = ERROR_CODES.TIMEOUT) {
  if (err instanceof CompanionError) return err.toResult();
  if (isTypedError(err)) return makeError(err);
  const message = err instanceof Error ? err.message : String(err?.error ?? err?.text ?? err ?? 'Browser error');
  const lower = message.toLowerCase();
  let code = fallbackCode;
  if (KNOWN_CODES.has(err?.code)) {
    code = err.code;
  } else if (/scheme|only http\(s\)/i.test(lower)) {
    code = ERROR_CODES.SCHEME_NOT_ALLOWED;
  } else if (/protected|chrome:\/\/|edge:\/\/|file:\/\/|web store|private tab|incognito|blocked/i.test(lower)) {
    code = ERROR_CODES.PROTECTED_PAGE;
  } else if (/permission|denied|reading only|access to /i.test(lower)) {
    code = ERROR_CODES.NO_HOST_PERMISSION;
  } else if (/no longer on this page|stale|element changed after|frame changed/i.test(lower)) {
    code = ERROR_CODES.ELEMENT_STALE;
  } else if (/occluded|covered by/i.test(lower)) {
    code = ERROR_CODES.ELEMENT_OCCLUDED;
  } else if (/disabled|not interactive|not visible|hidden/i.test(lower)) {
    code = ERROR_CODES.NOT_INTERACTIVE;
  } else if (/not found/i.test(lower) && !/tab was not found/i.test(lower)) {
    code = ERROR_CODES.ELEMENT_NOT_FOUND;
  } else if (/tab was not found|tab was closed|detached|no active tab|no tab/i.test(lower)) {
    code = ERROR_CODES.DETACHED;
  } else if (/timed out|timeout/i.test(lower)) {
    code = ERROR_CODES.TIMEOUT;
  } else if (/login required|sign in required|2fa/i.test(lower)) {
    code = ERROR_CODES.LOGIN_REQUIRED;
  } else if (/captcha|human verification/i.test(lower)) {
    code = ERROR_CODES.CAPTCHA_DETECTED;
  } else if (/confirm required|action cancelled by the user/i.test(lower)) {
    code = ERROR_CODES.CONFIRM_REQUIRED;
  }
  return makeError({
    code,
    error: message,
    text: message,
    hint: typeof err?.hint === 'string' ? err.hint : undefined,
    retryable: typeof err?.retryable === 'boolean' ? err.retryable : undefined,
  });
}

/**
 * Allows at most one automatic recovery attempt, and only for retryable non-side-effecting errors.
 */
export function canAutoRetry(result, { attempts = 0, sideEffect = false } = {}) {
  if (sideEffect) return false;
  if (attempts >= 1) return false;
  if (!result || result.ok !== false) return false;
  return result.retryable === true;
}
