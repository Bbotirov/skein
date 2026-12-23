// S23: Chrome Browser Connector + Browser Companion protocol shared by main and the renderer.
// The extension is a separate bundle: resources/browser-companion/extension.

export const BROWSER_CONNECTOR_PROTOCOL_VERSION = 2;
export const BROWSER_CONNECTOR_EXTENSION_ID = 'gogomfoklfffplkilfddhncghhlgmcln';
export const BROWSER_CONNECTOR_EXTENSION_NAME = 'Skein Browser Connector';
export const BROWSER_CONNECTOR_HOST_NAME = 'com.skein.connector';
export const BROWSER_CONNECTOR_MAX_LOG = 1000;
export const BROWSER_CONNECTOR_PAIR_TTL_MS = 5 * 60 * 1000;
export const BROWSER_CONNECTOR_CONFIRM_TTL_MS = 60 * 1000;

export type BrowserType = 'chrome' | 'edge' | 'chromium' | 'unknown';

export interface BrowserConnectorInstance {
  id: string;
  browserType: BrowserType;
  extensionVersion: string;
  displayName: string;
  clientId: string;
  connectedAt: number;
  lastSeenAt: number;
  active: boolean;
}

export interface BrowserConnectorNativeHostStatus {
  installed: boolean;
  manifestPath: string | null;
  hostScriptPath: string | null;
  chromeRegistered: boolean;
  edgeRegistered: boolean;
  extensionId: string;
  extensionPath: string;
  error?: string;
}

export interface BrowserConnectorPairingCode {
  code: string;
  expiresAt: number;
}

export type BrowserSiteDecision = 'allow' | 'deny';

export interface BrowserSitePermission {
  origin: string;
  decision: BrowserSiteDecision;
  readOnly: boolean;
  updatedAt: number;
}

export interface BrowserActionLogEntry {
  id: string;
  at: number;
  instanceId: string;
  browserType: BrowserType;
  tabTitle: string;
  tabUrl: string;
  action: string;
  detail: string;
  outcome: 'ok' | 'denied' | 'error';
}

export interface BrowserConnectorModel {
  id: string;
  label: string;
  provider: string;
  isDefault: boolean;
}

export interface BrowserConnectorExtensionInstallStatus {
  installed: boolean;
  chromePolicy: boolean;
  edgePolicy: boolean;
  policyValue: string | null;
  updatePort: number | null;
  updateUrl: string | null;
  extensionId: string;
  crxAvailable: boolean;
  crxPath: string;
  extensionVersion: string;
  error?: string;
}

export interface BrowserConnectorStatus {
  enabled: boolean;
  running: boolean;
  port: number | null;
  extensionId: string;
  protocolVersion: number;
  instances: BrowserConnectorInstance[];
  activeInstanceId: string | null;
  pairingCode: BrowserConnectorPairingCode | null;
  nativeHost: BrowserConnectorNativeHostStatus;
  extensionInstall: BrowserConnectorExtensionInstallStatus;
  sitePermissions: BrowserSitePermission[];
  actionLog: BrowserActionLogEntry[];
  error?: string;
}

export interface BrowserConnectorPairResult {
  ok: boolean;
  token?: string;
  instanceId?: string;
  error?: string;
}

export interface BrowserConfirmRequest {
  id: string;
  kind:
    | 'action'
    | 'dangerous-action'
    | 'form-submit'
    | 'sensitive-navigation'
    | 'password-field'
    | 'clipboard-write'
    | 'history-read'
    | 'file-upload'
    | 'custom-script';
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
  origin: string;
  expiresAt: number;
}

export interface BrowserPermissionRequest {
  id: string;
  origin: string;
  title: string;
  description: string;
  allowLabel: string;
  allowAlwaysLabel: string;
  denyLabel: string;
  readOnlyLabel: string;
  expiresAt: number;
}

export interface BrowserToolResult {
  ok: boolean;
  text?: string;
  error?: string;
  code?: string;
  hint?: string;
  retryable?: boolean;
  data?: unknown;
}

export interface BrowserPageContext {
  title: string;
  url: string;
  origin: string;
  selection: string;
  text: string;
  markdown: string;
  links: Array<{ text: string; url: string }>;
}

export interface BrowserTabInfo {
  id: number;
  title: string;
  url: string;
  active: boolean;
  isProtected?: boolean;
}

export interface BrowserOpenTabRequest {
  url: string;
  newTab?: boolean;
  active?: boolean;
}

const WEB_STORE_HOSTS = new Set(['chromewebstore.google.com', 'chrome.google.com', 'microsoftedge.microsoft.com']);
const SENSITIVE_HOSTS = [
  /(^|\.)paypal\.com$/i,
  /(^|\.)stripe\.com$/i,
  /(^|\.)wise\.com$/i,
  /(^|\.)bank/i,
  /(^|\.)chase\.com$/i,
  /(^|\.)wellsfargo\.com$/i,
  /(^|\.)citibank\.com$/i,
  /(^|\.)hsbc\.com$/i,
  /(^|\.)binance\.com$/i,
  /(^|\.)coinbase\.com$/i,
];
const SENSITIVE_PATH = /\/(login|signin|sign-in|checkout|payment|billing|password|reset|verify|2fa|mfa|oauth)(\/|$|\?)/i;

/** Origin without a trailing slash; empty for unparsable or non-web URLs. */
export function browserOrigin(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return `${url.protocol}//${url.host}`;
  } catch {
    return '';
  }
}

/** Pages the connector must never read or drive. */
export function isForbiddenBrowserUrl(rawUrl: string): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return true;
  }
  if (url.protocol === 'file:' || url.protocol === 'chrome:' || url.protocol === 'edge:' || url.protocol === 'about:') {
    return true;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return true;
  if (WEB_STORE_HOSTS.has(url.hostname.toLowerCase())) return true;
  return false;
}

/** Payments, banking and credential pages get an explicit confirmation before a click/type. */
export function isSensitiveBrowserUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (SENSITIVE_HOSTS.some((re) => re.test(url.hostname))) return true;
    return SENSITIVE_PATH.test(url.pathname + url.search);
  } catch {
    return false;
  }
}

export interface BrowserActionDescriptor {
  kind:
    | 'click'
    | 'type'
    | 'select'
    | 'navigate'
    | 'scroll'
    | 'read'
    | 'screenshot'
    | 'clipboard'
    | 'history'
    | 'hover'
    | 'double_click'
    | 'right_click'
    | 'drag'
    | 'press_key'
    | 'scroll_to'
    | 'wait_for'
    | 'extract'
    | 'console'
    | 'network';
  url?: string;
  label?: string;
  selector?: string;
  elementText?: string;
  formSubmit?: boolean;
  passwordField?: boolean;
  key?: string;
}

/** Enter and Space press the focused control, with or without modifiers ("Ctrl+Enter"). */
export function isActivationKey(rawKey: unknown): boolean {
  const key = String(rawKey ?? '').split('+').map((part) => part.trim().toLowerCase()).filter(Boolean).at(-1);
  return key === 'enter' || key === 'space';
}

/** Confirm dialog texts for a key that presses the focused control. */
export function activationKeyLabels(rawKey: unknown): { title: string; description: string } {
  const key = String(rawKey ?? '').trim();
  const shown = key.toLowerCase() === 'enter' ? 'Enter' : key;
  return {
    title: `Press ${shown} on this page?`,
    description: `Pressing ${shown} can submit a form or trigger the focused control.\nPress ${shown}`,
  };
}

/**
 * Pins an action to the element that was just inspected, so the page cannot swap it in between.
 * `confirmed` also requires the label the user agreed to. Older extensions renumber refs
 * and do not send `stableRef`; for them the original selector, ref or text is used.
 */
export function inspectedTarget(
  inspected: Record<string, unknown> | null | undefined,
  confirmed: boolean,
): { ref?: string; expectLabel?: string } {
  if (!inspected?.stableRef || typeof inspected.ref !== 'string') return {};
  return { ref: inspected.ref, ...(confirmed && typeof inspected.label === 'string' ? { expectLabel: inspected.label } : {}) };
}

/**
 * S23 Block C-3: whether an action mutates the page and needs a dialog even after the site is allowed.
 * A click on a submit/payment-like control is dangerous; typing into a password field is always confirmed.
 */
export function classifyBrowserAction(action: BrowserActionDescriptor): {
  mutating: boolean;
  needsConfirmation: boolean;
  reason: 'form-submit' | 'sensitive-navigation' | 'password-field' | 'clipboard' | 'history' | null;
} {
  if (action.kind === 'read' || action.kind === 'screenshot' || action.kind === 'extract' || action.kind === 'console' || action.kind === 'network' || action.kind === 'wait_for') {
    return { mutating: false, needsConfirmation: false, reason: null };
  }
  if (action.kind === 'hover') return { mutating: false, needsConfirmation: false, reason: null };
  if (action.kind === 'clipboard') return { mutating: true, needsConfirmation: true, reason: 'clipboard' };
  if (action.kind === 'history') return { mutating: false, needsConfirmation: true, reason: 'history' };
  if (action.kind === 'navigate') {
    return { mutating: true, needsConfirmation: Boolean(action.url && isSensitiveBrowserUrl(action.url)), reason: 'sensitive-navigation' };
  }
  if (action.kind === 'scroll' || action.kind === 'scroll_to') return { mutating: true, needsConfirmation: false, reason: null };
  if (action.kind === 'press_key') {
    const activates = isActivationKey(action.key);
    return { mutating: true, needsConfirmation: activates, reason: activates ? 'form-submit' : null };
  }
  if (action.passwordField) return { mutating: true, needsConfirmation: true, reason: 'password-field' };
  if (action.formSubmit) return { mutating: true, needsConfirmation: true, reason: 'form-submit' };
  const text = `${action.label ?? ''} ${action.elementText ?? ''}`.trim();
  if (/(submit|send|pay|buy|purchase|order|confirm|delete|remove|transfer|withdraw|sign in|log in|login|continue)/i.test(text)) {
    return { mutating: true, needsConfirmation: true, reason: 'form-submit' };
  }
  return { mutating: true, needsConfirmation: false, reason: null };
}

/** One line for the Action Log; never includes typed text or page content. */
export function describeBrowserAction(action: BrowserActionDescriptor): string {
  switch (action.kind) {
    case 'click':
      return `Click ${action.label || action.elementText || action.selector || 'element'}`;
    case 'type':
      return `Type into ${action.label || action.selector || 'field'}`;
    case 'select':
      return `Select in ${action.label || action.selector || 'field'}`;
    case 'navigate':
      return `Open ${action.url ?? ''}`;
    case 'scroll':
      return 'Scroll page';
    case 'read':
      return 'Read page';
    case 'screenshot':
      return 'Screenshot visible area';
    case 'clipboard':
      return 'Write to clipboard';
    case 'history':
      return 'Search browser history';
    case 'hover':
      return `Hover ${action.label || action.selector || action.elementText || 'element'}`;
    case 'double_click':
      return `Double-click ${action.label || action.elementText || action.selector || 'element'}`;
    case 'right_click':
      return `Right-click ${action.label || action.elementText || action.selector || 'element'}`;
    case 'drag':
      return `Drag ${action.label || action.selector || action.elementText || 'element'}`;
    case 'press_key':
      return `Press ${action.key || 'key'}`;
    case 'scroll_to':
      return `Scroll to ${action.label || action.selector || action.elementText || 'element'}`;
    case 'wait_for':
      return `Wait for ${action.label || action.selector || 'condition'}`;
    case 'extract':
      return 'Extract page data';
    case 'console':
      return 'Read console';
    case 'network':
      return 'Inspect network';
    default:
      return 'Browser action';
  }
}

export function isAllowedExtensionOrigin(origin: string | undefined, extensionId = BROWSER_CONNECTOR_EXTENSION_ID): boolean {
  if (!origin) return false;
  return origin === `chrome-extension://${extensionId}` || origin === `chrome-extension://${extensionId}/`;
}

export function pairCodeExpired(expiresAt: number, now = Date.now()): boolean {
  return now >= expiresAt;
}
