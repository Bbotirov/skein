// S23.2: pure browser-safety rules for the standalone in-Chrome agent.
// Ported from ui/desktop/src/shared/browserConnector.ts so the extension classifies actions the same way
// as Skein's loopback server (site permissions, sensitive URLs, confirm dialogs).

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

export const SENSITIVE_CONFIRM_LABELS = {
  'form-submit': {
    title: 'Submit this form?',
    description: 'The page will send the form and its contents, possibly including personal data.',
  },
  'sensitive-navigation': {
    title: 'Open a sensitive page?',
    description: 'This address looks like a login, payment or banking page. Continue only if you trust it.',
  },
  'password-field': {
    title: 'Type into a password field?',
    description: 'Your password is not read or stored by Skein, but the page will receive the typed text.',
  },
  clipboard: {
    title: 'Write to the clipboard?',
    description: 'The page will replace the current clipboard contents.',
  },
  history: {
    title: 'Read browser history?',
    description: 'Skein will ask the extension for matching history entries.',
  },
};

export const CONFIRM_KIND_BY_REASON = {
  'form-submit': 'dangerous-action',
  'sensitive-navigation': 'sensitive-navigation',
  'password-field': 'password-field',
  clipboard: 'clipboard',
  history: 'history',
};

// Tools that mutate the page and therefore need "allow act" (not read-only) on the site.
export const ACT_TOOLS = [
  'navigate',
  'click',
  'type',
  'select',
  'scroll',
  'back',
  'forward',
  'reload',
  'hover',
  'double_click',
  'right_click',
  'drag',
  'press_key',
  'scroll_to',
  'search_site',
];

// Tools that never touch page content and therefore need no site permission.
export const SITELESS_TOOLS = ['list_tabs', 'web_search'];

export function shortToolName(tool) {
  return String(tool || '').replace(/^connector_/, '');
}

export function toolNeedsAct(tool) {
  return ACT_TOOLS.includes(shortToolName(tool));
}

export function toolNeedsSite(tool) {
  return !SITELESS_TOOLS.includes(shortToolName(tool));
}

/** Origin without a trailing slash; empty for unparsable or non-web URLs. */
export function browserOrigin(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return `${url.protocol}//${url.host}`;
  } catch {
    return '';
  }
}

/** Pages the connector must never read or drive. */
export function isForbiddenBrowserUrl(rawUrl) {
  let url;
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
export function isSensitiveBrowserUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (SENSITIVE_HOSTS.some((re) => re.test(url.hostname))) return true;
    return SENSITIVE_PATH.test(url.pathname + url.search);
  } catch {
    return false;
  }
}

/** Enter and Space press the focused control, with or without modifiers ("Ctrl+Enter"). */
export function isActivationKey(rawKey) {
  const key = String(rawKey ?? '').split('+').map((part) => part.trim().toLowerCase()).filter(Boolean).at(-1);
  return key === 'enter' || key === 'space';
}

/** Confirm dialog texts for a key that presses the focused control. */
export function activationKeyLabels(rawKey) {
  const key = String(rawKey ?? '').trim();
  const shown = key.toLowerCase() === 'enter' ? 'Enter' : key;
  return {
    title: `Press ${shown} on this page?`,
    description: `Pressing ${shown} can submit a form or trigger the focused control.\nPress ${shown}`,
  };
}

/**
 * Pins an action to the element that was just inspected, so the page cannot swap it in between.
 * `confirmed` also requires the label the user agreed to.
 */
export function inspectedTarget(inspected, confirmed) {
  if (!inspected?.stableRef || typeof inspected.ref !== 'string') return {};
  return { ref: inspected.ref, ...(confirmed && typeof inspected.label === 'string' ? { expectLabel: inspected.label } : {}) };
}

/**
 * Whether an action mutates the page and needs a dialog even after the site is allowed.
 * A click on a submit/payment-like control is dangerous; typing into a password field is always confirmed.
 */
export function classifyBrowserAction(action) {
  if (
    action.kind === 'read' ||
    action.kind === 'screenshot' ||
    action.kind === 'extract' ||
    action.kind === 'console' ||
    action.kind === 'network' ||
    action.kind === 'wait_for'
  ) {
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
export function describeBrowserAction(action) {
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

// Content scripts share the extension id with the panel, so only the sender's page address tells them apart.
export function isExtensionPageSender(sender, extensionBaseUrl) {
  return Boolean(extensionBaseUrl) && typeof sender?.url === 'string' && sender.url.startsWith(extensionBaseUrl);
}
