// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  ACT_TOOLS,
  SENSITIVE_CONFIRM_LABELS,
  browserOrigin,
  classifyBrowserAction,
  describeBrowserAction,
  isExtensionPageSender,
  isForbiddenBrowserUrl,
  isSensitiveBrowserUrl,
  shortToolName,
  toolNeedsAct,
  toolNeedsSite,
} from '../../../resources/browser-companion/extension/safetyCore.mjs';

describe('safetyCore (S23.2, ported from shared/browserConnector)', () => {
  it('normalizes web origins and rejects non-web schemes', () => {
    expect(browserOrigin('https://example.com/path?q=1')).toBe('https://example.com');
    expect(browserOrigin('http://localhost:3000/a')).toBe('http://localhost:3000');
    expect(browserOrigin('chrome://extensions')).toBe('');
    expect(browserOrigin('not a url')).toBe('');
  });

  it('blocks internal, file and Web Store pages', () => {
    expect(isForbiddenBrowserUrl('chrome://extensions')).toBe(true);
    expect(isForbiddenBrowserUrl('edge://settings')).toBe(true);
    expect(isForbiddenBrowserUrl('file:///C:/secret.txt')).toBe(true);
    expect(isForbiddenBrowserUrl('https://chromewebstore.google.com/detail/x')).toBe(true);
    expect(isForbiddenBrowserUrl('https://chrome.google.com/webstore/category')).toBe(true);
    expect(isForbiddenBrowserUrl('https://microsoftedge.microsoft.com/addons')).toBe(true);
    expect(isForbiddenBrowserUrl('about:blank')).toBe(true);
    expect(isForbiddenBrowserUrl('javascript:alert(1)')).toBe(true);
    expect(isForbiddenBrowserUrl('https://example.com')).toBe(false);
    expect(isForbiddenBrowserUrl('http://localhost:4173/app')).toBe(false);
  });

  it('flags payment, banking and credential pages as sensitive', () => {
    expect(isSensitiveBrowserUrl('https://www.paypal.com/checkout')).toBe(true);
    expect(isSensitiveBrowserUrl('https://bank.example.org/account')).toBe(true);
    expect(isSensitiveBrowserUrl('https://example.com/login')).toBe(true);
    expect(isSensitiveBrowserUrl('https://example.com/checkout?step=2')).toBe(true);
    expect(isSensitiveBrowserUrl('https://example.com/sign-in')).toBe(true);
    expect(isSensitiveBrowserUrl('https://example.com/about')).toBe(false);
    expect(isSensitiveBrowserUrl('https://not-a-url')).toBe(false);
  });

  it('classifies read vs mutating and dangerous actions', () => {
    expect(classifyBrowserAction({ kind: 'read' })).toEqual({ mutating: false, needsConfirmation: false, reason: null });
    expect(classifyBrowserAction({ kind: 'screenshot' }).mutating).toBe(false);
    expect(classifyBrowserAction({ kind: 'wait_for' }).needsConfirmation).toBe(false);
    expect(classifyBrowserAction({ kind: 'scroll' })).toEqual({ mutating: true, needsConfirmation: false, reason: null });
    expect(classifyBrowserAction({ kind: 'click', label: 'More information' }).needsConfirmation).toBe(false);
    expect(classifyBrowserAction({ kind: 'click', label: 'Submit order' })).toMatchObject({ needsConfirmation: true, reason: 'form-submit' });
    expect(classifyBrowserAction({ kind: 'click', formSubmit: true })).toMatchObject({ needsConfirmation: true, reason: 'form-submit' });
    expect(classifyBrowserAction({ kind: 'click', label: 'Pay now' }).needsConfirmation).toBe(true);
    expect(classifyBrowserAction({ kind: 'click', label: 'Sign in' }).needsConfirmation).toBe(true);
    expect(classifyBrowserAction({ kind: 'click', label: 'Delete account' }).needsConfirmation).toBe(true);
    expect(classifyBrowserAction({ kind: 'type', passwordField: true })).toMatchObject({ needsConfirmation: true, reason: 'password-field' });
    expect(classifyBrowserAction({ kind: 'type', label: 'Email' }).needsConfirmation).toBe(false);
    expect(classifyBrowserAction({ kind: 'press_key', key: 'Enter' })).toMatchObject({ needsConfirmation: true, reason: 'form-submit' });
    expect(classifyBrowserAction({ kind: 'press_key', key: 'Escape' }).needsConfirmation).toBe(false);
    expect(classifyBrowserAction({ kind: 'navigate', url: 'https://example.com' }).needsConfirmation).toBe(false);
    expect(classifyBrowserAction({ kind: 'navigate', url: 'https://example.com/login' })).toMatchObject({
      needsConfirmation: true,
      reason: 'sensitive-navigation',
    });
    expect(classifyBrowserAction({ kind: 'clipboard' })).toMatchObject({ needsConfirmation: true, reason: 'clipboard' });
    expect(classifyBrowserAction({ kind: 'history' })).toMatchObject({ needsConfirmation: true, reason: 'history' });
  });

  it('describes actions without leaking typed text', () => {
    expect(describeBrowserAction({ kind: 'type', label: 'Email', elementText: 'secret@example.com' })).toBe('Type into Email');
    expect(describeBrowserAction({ kind: 'click', elementText: 'Submit' })).toBe('Click Submit');
    expect(describeBrowserAction({ kind: 'navigate', url: 'https://example.com' })).toBe('Open https://example.com');
    expect(describeBrowserAction({ kind: 'read' })).toBe('Read page');
    expect(describeBrowserAction({ kind: 'press_key', key: 'Enter' })).toBe('Press Enter');
  });

  it('maps connector tools to read/act/siteless policy', () => {
    expect(ACT_TOOLS).toContain('click');
    expect(ACT_TOOLS).toContain('navigate');
    expect(ACT_TOOLS).not.toContain('snapshot');
    expect(shortToolName('connector_click')).toBe('click');
    expect(toolNeedsAct('connector_click')).toBe(true);
    expect(toolNeedsAct('connector_type')).toBe(true);
    expect(toolNeedsAct('connector_snapshot')).toBe(false);
    expect(toolNeedsAct('connector_read_tab')).toBe(false);
    expect(toolNeedsSite('connector_list_tabs')).toBe(false);
    expect(toolNeedsSite('connector_snapshot')).toBe(true);
    expect(toolNeedsSite('connector_click')).toBe(true);
    expect(SENSITIVE_CONFIRM_LABELS['form-submit'].title).toBe('Submit this form?');
    expect(SENSITIVE_CONFIRM_LABELS['password-field'].title).toMatch(/password/i);
  });

  it('trusts messages from the extension pages only', () => {
    const base = 'chrome-extension://gogomfoklfffplkilfddhncghhlgmcln/';
    expect(isExtensionPageSender({ url: `${base}sidepanel.html` }, base)).toBe(true);
    expect(isExtensionPageSender({ url: 'https://example.com/' }, base)).toBe(false);
    expect(isExtensionPageSender({ url: `https://example.com/?${base}` }, base)).toBe(false);
    expect(isExtensionPageSender({}, base)).toBe(false);
    expect(isExtensionPageSender(undefined, base)).toBe(false);
    expect(isExtensionPageSender({ url: `${base}sidepanel.html` }, '')).toBe(false);
  });
});
