// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  createConfirmTokenStore,
  detectSensitiveOperation,
  evaluateCommandPolicy,
  isSecretField,
  redactSensitiveValue,
} from '../../../resources/browser-companion/extension/policyEngine.mjs';

const ORIGIN = 'https://shop.example.test';
const PAGE = `${ORIGIN}/checkout`;

describe('companion policy v2 (Stage 2 unified service-worker policy)', () => {
  it('explicit deny always overrides allowAllSites and fullAccess', () => {
    const res = evaluateCommandPolicy({
      method: 'page/click',
      topUrl: PAGE,
      allowAllSites: true,
      fullAccess: true,
      siteRules: { [ORIGIN]: { decision: 'deny', readOnly: false } },
      actionInfo: { label: 'Details' },
    });
    expect(res.allowed).toBe(false);
    expect(res.error?.code).toBe('NO_HOST_PERMISSION');
  });

  it('checks target frame origin independently of top document origin', () => {
    const res = evaluateCommandPolicy({
      method: 'page/click',
      topUrl: 'https://allowed.example.test/',
      frameUrl: 'https://denied.example.test/widget',
      allowAllSites: false,
      fullAccess: false,
      siteRules: {
        'https://allowed.example.test': { decision: 'allow', readOnly: false },
        'https://denied.example.test': { decision: 'deny', readOnly: false },
      },
      actionInfo: { label: 'Details' },
    });
    expect(res.allowed).toBe(false);
    expect(res.error?.code).toBe('NO_HOST_PERMISSION');
  });

  it('allows routine non-sensitive clicks on allowed sites without confirmation', () => {
    const res = evaluateCommandPolicy({
      method: 'page/click',
      topUrl: 'https://docs.example.test/guide',
      allowAllSites: true,
      fullAccess: true,
      actionInfo: { label: 'Next section', text: 'Next section' },
    });
    expect(res.allowed).toBe(true);
    expect(res.sensitive).toBe(false);
  });

  it.each([
    ['payment click', 'page/click', { label: 'Pay now' }, {}, 'payment'],
    ['transfer click', 'page/click', { label: 'Перевести 100' }, {}, 'transfer'],
    ['delete click', 'page/click', { label: 'Delete account' }, {}, 'delete'],
    ['form submit', 'page/click', { label: 'Save', formSubmit: true }, {}, 'submit'],
    ['Enter key', 'page/press_key', {}, { key: 'Enter' }, 'submit'],
    ['password field', 'page/type', { passwordField: true, type: 'password' }, {}, 'password'],
    ['file upload', 'page/upload', { fileUpload: true }, {}, 'upload'],
  ])('fullAccess v2 STILL requires one-time confirmation for %s', (_label, method, actionInfo, params, expectedOp) => {
    const res = evaluateCommandPolicy({
      method,
      params,
      topUrl: PAGE,
      allowAllSites: true,
      fullAccess: true,
      actionInfo,
    });
    expect(res.allowed).toBe(false);
    expect(res.error?.code).toBe('CONFIRM_REQUIRED');
    expect(res.confirmDetails?.origin).toBe(ORIGIN);
    expect(res.confirmDetails?.operation).toBe(expectedOp);
  });

  it('enforces one-time confirmation token and invalidates on document/params change', () => {
    const store = createConfirmTokenStore({ now: () => 1000 });
    const issued = store.issue({
      tabId: 7,
      documentId: 'doc-1',
      frameId: 0,
      actionKind: 'payment',
      target: 'Pay now',
      paramsHash: 'e1',
      origin: ORIGIN,
    });
    // Context changed (new documentId) -> rejected and invalidated
    const wrongDoc = store.consume(issued.token, {
      tabId: 7,
      documentId: 'doc-2',
      frameId: 0,
      actionKind: 'payment',
      target: 'Pay now',
      paramsHash: 'e1',
    });
    expect(wrongDoc.ok).toBe(false);
    expect(wrongDoc.reason).toBe('context-changed');

    // Re-issue and consume once -> second attempt fails
    const issued2 = store.issue({
      tabId: 7,
      documentId: 'doc-1',
      frameId: 0,
      actionKind: 'payment',
      target: 'Pay now',
      paramsHash: 'e1',
      origin: ORIGIN,
    });
    const first = evaluateCommandPolicy({
      method: 'page/click',
      params: { ref: 'e1' },
      topUrl: PAGE,
      allowAllSites: true,
      fullAccess: true,
      actionInfo: { label: 'Pay now' },
      confirmStore: store,
      confirmToken: issued2.token,
      tabId: 7,
      documentId: 'doc-1',
      frameId: 0,
    });
    expect(first.allowed).toBe(true);
    const replay = evaluateCommandPolicy({
      method: 'page/click',
      params: { ref: 'e1' },
      topUrl: PAGE,
      allowAllSites: true,
      fullAccess: true,
      actionInfo: { label: 'Pay now' },
      confirmStore: store,
      confirmToken: issued2.token,
      tabId: 7,
      documentId: 'doc-1',
      frameId: 0,
    });
    expect(replay.allowed).toBe(false);
    expect(replay.error?.code).toBe('CONFIRM_REQUIRED');
  });

  it('refuses password input during LOGIN_REQUIRED and stops on CAPTCHA_DETECTED', () => {
    const login = evaluateCommandPolicy({
      method: 'page/type',
      topUrl: PAGE,
      allowAllSites: true,
      fullAccess: true,
      actionInfo: { type: 'password', passwordField: true },
      docState: { loginRequired: true },
    });
    expect(login.allowed).toBe(false);
    expect(login.error?.code).toBe('LOGIN_REQUIRED');

    const captcha = evaluateCommandPolicy({
      method: 'page/click',
      topUrl: PAGE,
      allowAllSites: true,
      fullAccess: true,
      actionInfo: { label: 'Next' },
      docState: { captchaDetected: true },
    });
    expect(captcha.allowed).toBe(false);
    expect(captcha.error?.code).toBe('CAPTCHA_DETECTED');
  });

  it('detects secret fields and redacts their values', () => {
    expect(isSecretField({ type: 'password' })).toBe(true);
    expect(isSecretField({ name: 'otp_code' })).toBe(true);
    expect(isSecretField({ label: 'Search' })).toBe(false);
    expect(redactSensitiveValue({ type: 'password' }, 's3cr3t')).toBe('[hidden]');
    expect(redactSensitiveValue({ label: 'City' }, 'Tashkent')).toBe('Tashkent');
    expect(detectSensitiveOperation({ kind: 'page/click', label: 'Submit order' })).toBe('payment');
  });
});
