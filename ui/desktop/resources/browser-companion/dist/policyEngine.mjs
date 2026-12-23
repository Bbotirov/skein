// Unified service-worker action policy engine for Skein Browser Companion v2.
// Enforces identical decisions across standalone mode, connected Desktop mode, DOM clicks,
// Enter key presses, and CDP trusted input. Pure module (no chrome.* dependencies).

import { ERROR_CODES, makeError } from './errorsCore.mjs';
import {
  browserOrigin,
  isActivationKey,
  isForbiddenBrowserUrl,
  isSensitiveBrowserUrl,
} from './safetyCore.mjs';

const PAYMENT_RE = /(pay|buy|purchase|order|checkout|billing|оплат|купить|покупк)/i;
const TRANSFER_RE = /(transfer|withdraw|wire|перевод|перевести|вывод)/i;
const DELETE_RE = /(delete|remove|erase|destroy|удал|очистить навсегда)/i;
const SUBMIT_RE = /(submit|send|confirm|post|publish|отправ|подтверд)/i;
const SECRET_FIELD_RE = /pass|secret|token|cvv|cvc|card|iban|otp|one-time|2fa|mfa|pin\b/i;

const MUTATING_METHODS = new Set([
  'tabs/open',
  'tabs/back',
  'tabs/forward',
  'tabs/reload',
  'page/click',
  'page/double_click',
  'page/right_click',
  'page/type',
  'page/select',
  'page/drag',
  'page/press_key',
  'page/search_site',
  'page/upload',
  'file/upload',
]);

/**
 * Classifies a concrete operation kind that ALWAYS requires explicit one-time confirmation
 * under v2 policy — even when Full Access / Allow All Sites is enabled.
 */
export function detectSensitiveOperation(action = {}) {
  const kind = String(action.kind || action.method || '').toLowerCase();
  if (kind === 'page/upload' || kind === 'file/upload' || kind === 'upload' || action.fileUpload) {
    return 'upload';
  }
  if (action.passwordField || kind === 'password') {
    return 'password';
  }
  if (kind === 'tabs/open' || kind === 'navigate') {
    return action.url && isSensitiveBrowserUrl(action.url) ? 'sensitive-navigation' : null;
  }
  if (kind === 'page/press_key' || kind === 'press_key') {
    return isActivationKey(action.key) ? 'submit' : null;
  }
  const text = `${action.label || ''} ${action.elementText || ''} ${action.selector || ''}`.trim();
  if (PAYMENT_RE.test(text)) return 'payment';
  if (TRANSFER_RE.test(text)) return 'transfer';
  if (DELETE_RE.test(text)) return 'delete';
  if (action.formSubmit || SUBMIT_RE.test(text)) return 'submit';
  return null;
}

export function isSecretField(field = {}) {
  if (!field || typeof field !== 'object') return false;
  if (String(field.type || '').toLowerCase() === 'password') return true;
  if (field.passwordField) return true;
  const about = [field.name, field.id, field.autocomplete, field.label, field.placeholder].filter(Boolean).join(' ');
  return SECRET_FIELD_RE.test(about);
}

/**
 * Masks sensitive input values so secrets never reach the model, logs, or storage.
 */
export function redactSensitiveValue(field, value) {
  if (isSecretField(field)) return '[hidden]';
  return String(value ?? '');
}

/**
 * Deterministic fingerprint for binding a one-time confirmation token to exact action parameters.
 */
export function buildActionFingerprint({ tabId, documentId = '', frameId = 0, actionKind = '', target = '', paramsHash = '' } = {}) {
  return JSON.stringify([
    Number(tabId) || 0,
    String(documentId || ''),
    Number(frameId) || 0,
    String(actionKind || ''),
    String(target || ''),
    String(paramsHash || ''),
  ]);
}

function defaultTokenId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `cfm-${globalThis.crypto.randomUUID()}`;
  }
  return `cfm-${Date.now()}-${Math.random().toString(16).slice(2, 12)}`;
}

/**
 * One-time confirmation token store. Tokens are single-use and invalidated if
 * documentId, frameId, target, params, or origin change before execution.
 */
export function createConfirmTokenStore({ now = () => Date.now(), makeId = defaultTokenId } = {}) {
  const tokens = new Map();

  function prune() {
    const t = now();
    for (const [id, entry] of tokens) {
      if (entry.used || entry.expiresAt <= t) tokens.delete(id);
    }
  }

  return {
    issue({ tabId, documentId = '', frameId = 0, actionKind, target = '', paramsHash = '', origin = '', ttlMs = 60_000 } = {}) {
      prune();
      const token = makeId();
      const entry = {
        token,
        tabId: Number(tabId) || 0,
        documentId: String(documentId || ''),
        frameId: Number(frameId) || 0,
        actionKind: String(actionKind || ''),
        target: String(target || ''),
        paramsHash: String(paramsHash || ''),
        origin: String(origin || ''),
        fingerprint: buildActionFingerprint({ tabId, documentId, frameId, actionKind, target, paramsHash }),
        expiresAt: now() + Math.max(1000, Number(ttlMs) || 60_000),
        used: false,
      };
      tokens.set(token, entry);
      return {
        token,
        origin: entry.origin,
        operation: entry.actionKind,
        target: entry.target,
        expiresAt: entry.expiresAt,
      };
    },

    consume(token, current = {}) {
      prune();
      const id = String(token || '');
      const entry = tokens.get(id);
      if (!entry) return { ok: false, reason: 'missing-or-expired' };
      if (entry.used) return { ok: false, reason: 'already-used' };
      if (entry.expiresAt <= now()) {
        tokens.delete(id);
        return { ok: false, reason: 'expired' };
      }
      const fp = buildActionFingerprint(current);
      if (entry.fingerprint !== fp) {
        // Document, frame, target or params changed after approval: invalidate token immediately.
        tokens.delete(id);
        return { ok: false, reason: 'context-changed' };
      }
      entry.used = true;
      tokens.delete(id);
      return { ok: true };
    },

    invalidateForTab(tabId) {
      const id = Number(tabId);
      for (const [key, entry] of tokens) {
        if (entry.tabId === id) tokens.delete(key);
      }
    },

    size() {
      prune();
      return tokens.size;
    },
  };
}

function lookupSiteRule(siteRules, origin) {
  if (!siteRules || !origin) return null;
  if (typeof siteRules.get === 'function') return siteRules.get(origin) || null;
  return siteRules[origin] || null;
}

function checkOriginPermission({ origin, allowAllSites, siteRules, mutating }) {
  if (!origin) {
    return makeError({
      code: ERROR_CODES.PROTECTED_PAGE,
      error: 'This page cannot be controlled',
      retryable: false,
    });
  }
  const rule = lookupSiteRule(siteRules, origin);
  // Explicit deny always overrides Allow All Sites and Full Access.
  if (rule?.decision === 'deny') {
    return makeError({
      code: ERROR_CODES.NO_HOST_PERMISSION,
      error: `Access to ${origin} is explicitly denied`,
      retryable: false,
    });
  }
  if (rule?.decision === 'allow') {
    if (mutating && rule.readOnly) {
      return makeError({
        code: ERROR_CODES.NO_HOST_PERMISSION,
        error: `${origin} is allowed for reading only`,
        retryable: false,
      });
    }
    return null;
  }
  if (allowAllSites) return null;
  return makeError({
    code: ERROR_CODES.NO_HOST_PERMISSION,
    error: `Host permission is required for ${origin}`,
    retryable: false,
  });
}

/**
 * Single policy evaluation entry point for service worker commands.
 * Must be called BEFORE execution and RE-CALLED after waits or document changes.
 *
 * Returns `{ allowed: true, operation, sensitive: false }` or
 * `{ allowed: false, error: CompanionErrorResult, confirmDetails?: { origin, operation, target } }`.
 */
export function evaluateCommandPolicy({
  method,
  params = {},
  topUrl = '',
  frameUrl = '',
  allowAllSites = false,
  fullAccess: _fullAccess = false,
  siteRules = {},
  actionInfo = {},
  docState = {},
  confirmStore = null,
  confirmToken = '',
  tabId = 0,
  documentId = '',
  frameId = 0,
} = {}) {
  const m = String(method || '');
  const mutating = MUTATING_METHODS.has(m);

  // Siteless discovery commands never grant read authority on any page.
  if (m === 'tabs/list' || m === 'tabs/detach' || m === 'tabs/search') {
    return { allowed: true, sensitive: false, operation: null };
  }

  // Destination URL checks for navigation.
  if (m === 'tabs/open') {
    const dest = String(params.url || '').trim();
    let parsed;
    try {
      parsed = new URL(dest);
    } catch {
      return {
        allowed: false,
        error: makeError({ code: ERROR_CODES.SCHEME_NOT_ALLOWED, error: 'Only http(s) URLs can be opened', retryable: false }),
      };
    }
    if (parsed.protocol === 'chrome:' || parsed.protocol === 'edge:' || parsed.protocol === 'file:' || parsed.protocol === 'about:') {
      return {
        allowed: false,
        error: makeError({ code: ERROR_CODES.PROTECTED_PAGE, error: 'This URL is blocked', retryable: false }),
      };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        allowed: false,
        error: makeError({ code: ERROR_CODES.SCHEME_NOT_ALLOWED, error: 'Only http(s) URLs can be opened', retryable: false }),
      };
    }
    if (isForbiddenBrowserUrl(dest)) {
      return {
        allowed: false,
        error: makeError({ code: ERROR_CODES.PROTECTED_PAGE, error: 'This URL is blocked', retryable: false }),
      };
    }
    const destOrigin = browserOrigin(dest);
    const permErr = checkOriginPermission({ origin: destOrigin, allowAllSites, siteRules, mutating: true });
    if (permErr) return { allowed: false, error: permErr };

    const op = detectSensitiveOperation({ kind: 'tabs/open', url: dest });
    if (op) {
      const checkCtx = { tabId, documentId, frameId, actionKind: op, target: dest, paramsHash: destOrigin };
      if (confirmStore && confirmToken && confirmStore.consume(confirmToken, checkCtx).ok) {
        return { allowed: true, sensitive: true, operation: op };
      }
      return {
        allowed: false,
        confirmDetails: { origin: destOrigin, operation: op, target: dest },
        error: makeError({
          code: ERROR_CODES.CONFIRM_REQUIRED,
          error: `Confirmation required to ${op} on ${destOrigin}`,
          hint: 'Show confirmation dialog with domain, target and operation kind before retrying.',
          retryable: false,
          data: { origin: destOrigin, operation: op, target: dest },
        }),
      };
    }
    return { allowed: true, sensitive: false, operation: null };
  }

  // Check top document origin.
  if (isForbiddenBrowserUrl(topUrl)) {
    return {
      allowed: false,
      error: makeError({ code: ERROR_CODES.PROTECTED_PAGE, error: 'Protected page cannot be read or controlled', retryable: false }),
    };
  }
  const topOrigin = browserOrigin(topUrl);
  const topPermErr = checkOriginPermission({ origin: topOrigin, allowAllSites, siteRules, mutating });
  if (topPermErr) return { allowed: false, error: topPermErr };

  // Also check target frame origin if different from top document.
  if (frameUrl && frameUrl !== topUrl) {
    if (isForbiddenBrowserUrl(frameUrl)) {
      return {
        allowed: false,
        error: makeError({ code: ERROR_CODES.PROTECTED_PAGE, error: 'Target frame is protected', retryable: false }),
      };
    }
    const frameOrigin = browserOrigin(frameUrl);
    if (frameOrigin && frameOrigin !== topOrigin) {
      const framePermErr = checkOriginPermission({ origin: frameOrigin, allowAllSites, siteRules, mutating });
      if (framePermErr) return { allowed: false, error: framePermErr };
    }
  }

  // Auth / CAPTCHA gates stop immediately with no bypass.
  if (docState?.captchaDetected) {
    return {
      allowed: false,
      error: makeError({ code: ERROR_CODES.CAPTCHA_DETECTED, error: 'Human verification (CAPTCHA) detected', retryable: false }),
    };
  }
  if (docState?.loginRequired && (actionInfo?.passwordField || m === 'page/type' && isSecretField(actionInfo))) {
    return {
      allowed: false,
      error: makeError({ code: ERROR_CODES.LOGIN_REQUIRED, error: 'Login required: refusing to enter password automatically', retryable: false }),
    };
  }

  // Full Access v2: sensitive operations ALWAYS require one-time confirmation.
  const op = detectSensitiveOperation({
    kind: m,
    url: params.url || topUrl,
    key: params.key,
    label: actionInfo?.label,
    elementText: actionInfo?.text || actionInfo?.elementText,
    selector: params.selector,
    formSubmit: Boolean(actionInfo?.formSubmit || params.submit),
    passwordField: Boolean(actionInfo?.passwordField || isSecretField(actionInfo)),
    fileUpload: Boolean(actionInfo?.fileUpload || m === 'page/upload' || m === 'file/upload'),
  });
  if (op) {
    const isUpload = m === 'page/upload' || m === 'file/upload';
    const filePart = isUpload && params.filePath ? String(params.filePath).replace(/\\/g, '/').toLowerCase() : '';
    const targetLabel = String(
      isUpload && filePart
        ? `${params.selector || params.ref || m} <- ${filePart}`
        : actionInfo?.label || actionInfo?.text || params.selector || params.ref || params.key || m,
    ).slice(0, 120);
    const paramsHash = String(
      isUpload && filePart
        ? `${params.selector || params.ref || ''}|${filePart}`
        : params.key || params.value || params.ref || params.selector || '',
    ).slice(0, 240);
    const checkCtx = { tabId, documentId, frameId, actionKind: op, target: targetLabel, paramsHash };
    if (confirmStore && confirmToken && confirmStore.consume(confirmToken, checkCtx).ok) {
      return { allowed: true, sensitive: true, operation: op };
    }
    return {
      allowed: false,
      confirmDetails: { origin: topOrigin, operation: op, target: targetLabel },
      error: makeError({
        code: ERROR_CODES.CONFIRM_REQUIRED,
        error: `Confirmation required for ${op} on ${topOrigin} (${targetLabel})`,
        hint: 'Ask the user for one-time confirmation showing domain, target and operation kind.',
        retryable: false,
        data: { origin: topOrigin, operation: op, target: targetLabel },
      }),
    };
  }

  return { allowed: true, sensitive: false, operation: null };
}
