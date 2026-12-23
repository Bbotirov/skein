// S23.2: policy layer for standalone connector_* tools (no chrome.* calls here — all I/O is injected).
// Mirrors Skein's server runTool: site permission (read/act, read-only), sensitive-action confirmations and action log.

import { ERROR_CODES, classifyError, makeError } from './errorsCore.mjs';
import { isStandaloneTool } from './agentTools.mjs';
import { isNewTabUrl } from './workingTab.mjs';
import {
  CONFIRM_KIND_BY_REASON,
  SENSITIVE_CONFIRM_LABELS,
  activationKeyLabels,
  browserOrigin,
  classifyBrowserAction,
  describeBrowserAction,
  inspectedTarget,
  isForbiddenBrowserUrl,
  shortToolName,
  toolNeedsAct,
  toolNeedsSite,
} from './safetyCore.mjs';

function defaultNewId(prefix) {
  const rand =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().slice(0, 12)
      : Math.random().toString(16).slice(2, 14);
  return `${prefix}-${rand}`;
}

const FORBIDDEN_MESSAGE = 'Skein cannot read or control chrome://, edge://, file:// or Web Store pages';

function actionLogLabel(short, action) {
  if (short === 'read_tab') return 'Read page';
  if (short === 'snapshot') return null; // snapshot logs its mode separately
  if (short === 'screenshot') return 'Screenshot visible area';
  if (short === 'scroll') return 'Scroll page';
  if (short === 'extract') return 'Extract page data';
  if (short === 'console') return 'Read console';
  if (short === 'network') return 'Inspect network';
  if (short === 'back' || short === 'forward' || short === 'reload') return short;
  return describeBrowserAction(action);
}

/**
 * Answer a site permission without asking, or null when the user has to be asked.
 * An explicit rule for the site always wins over "Allow all sites", as it does on the Skein server.
 */
export function resolveSitePermission({ allowAllSites, existing, mode }) {
  if (existing?.decision === 'deny') return { decision: 'deny', always: false, readOnly: false };
  if (existing) return { decision: 'allow', always: false, readOnly: mode === 'act' && Boolean(existing.readOnly) };
  if (allowAllSites) return { decision: 'allow', always: false, readOnly: false };
  return null;
}

/**
 * Executes one connector_* tool call for the standalone agent.
 * @param {{ name: string, args?: Record<string, unknown>, deps: {
 *   invoke: (method: string, params: Record<string, unknown>) => Promise<{ ok: boolean, text?: string, error?: string, data?: any }>,
 *   getActiveTab?: () => Promise<{ id?: number, title?: string, url?: string } | null>,
 *   getTab?: (tabId: number) => Promise<{ id?: number, title?: string, url?: string } | null>,
 *   requestPermission?: (request: Record<string, unknown>, meta: { origin: string, mode: 'read' | 'act' }) => Promise<{ decision: 'allow' | 'deny', always?: boolean, readOnly?: boolean }>,
 *   requestConfirm?: (request: Record<string, unknown>, meta: { origin: string, tool: string, action: Record<string, unknown> }) => Promise<boolean>,
 *   logAction?: (entry: { action: string, detail: string, outcome: 'ok' | 'denied' | 'error', tabTitle: string, tabUrl: string }) => void,
 *   now?: () => number,
 *   newId?: (prefix: string) => string,
 * } }} input
 */
export async function executeStandaloneTool({ name, args = {}, deps = {} }) {
  const now = typeof deps.now === 'function' ? deps.now : () => Date.now();
  const newId = typeof deps.newId === 'function' ? deps.newId : defaultNewId;
  const invoke = deps.invoke;
  if (!isStandaloneTool(name)) return { ok: false, error: `Unknown or unsupported tool: ${name}. Only connector_* browser tools are available.` };
  if (typeof invoke !== 'function') return { ok: false, error: 'Browser tool executor is not available' };
  const short = shortToolName(name);
  const a = args && typeof args === 'object' && !Array.isArray(args) ? { ...args } : {};

  const logAction = (action, origin, outcome, tab) => {
    try {
      deps.logAction?.({
        action: String(action || 'Browser action').slice(0, 120),
        detail: origin || '',
        outcome,
        tabTitle: tab?.title || '',
        tabUrl: tab?.url || '',
      });
    } catch {
      // action log must never break a tool
    }
  };

  try {
    if (short === 'search_site' && a.web === true) {
      const query = String(a.query || '').trim();
      if (!query) return { ok: false, error: 'query is required' };
      return await invoke('tabs/search', { query });
    }
    if (short === 'list_tabs') return await invoke('tabs/list', {});
    if (short === 'attach') {
      const targetId = Number(a.tabId);
      if (!Number.isInteger(targetId) || targetId <= 0) {
        return makeError({ code: ERROR_CODES.DETACHED, error: 'tabId is required to attach', retryable: false });
      }
      return await invoke('tabs/attach', { tabId: targetId });
    }
    if (short === 'detach') {
      return await invoke('tabs/detach', { tabId: a.tabId });
    }

    let active = null;
    try {
      active = deps.getActiveTab ? await deps.getActiveTab() : null;
    } catch {
      active = null;
    }

    let targetTab = null;
    let targetUrl = '';
    let origin = '';
    if (short === 'navigate') {
      const url = String(a.url ?? '').trim();
      if (!url) return makeError({ code: ERROR_CODES.SCHEME_NOT_ALLOWED, error: 'url is required', retryable: false });
      let parsedUrl;
      try {
        parsedUrl = new URL(url);
      } catch {
        return makeError({ code: ERROR_CODES.SCHEME_NOT_ALLOWED, error: 'Only http(s) URLs can be opened', retryable: false });
      }
      if (parsedUrl.protocol === 'chrome:' || parsedUrl.protocol === 'edge:' || parsedUrl.protocol === 'file:' || parsedUrl.protocol === 'about:') {
        return makeError({ code: ERROR_CODES.PROTECTED_PAGE, error: FORBIDDEN_MESSAGE, retryable: false });
      }
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        return makeError({ code: ERROR_CODES.SCHEME_NOT_ALLOWED, error: 'Only http(s) URLs can be opened', retryable: false });
      }
      if (isForbiddenBrowserUrl(url)) {
        return makeError({ code: ERROR_CODES.PROTECTED_PAGE, error: FORBIDDEN_MESSAGE, retryable: false });
      }
      targetUrl = url;
      origin = browserOrigin(url);
      if (!origin) return makeError({ code: ERROR_CODES.PROTECTED_PAGE, error: 'This URL is blocked', retryable: false });
    } else {
      const hasExplicitTabId = a.tabId !== undefined && a.tabId !== null && a.tabId !== '';
      const wanted = hasExplicitTabId ? Number(a.tabId) : NaN;
      if (hasExplicitTabId) {
        if (!Number.isInteger(wanted) || wanted <= 0) {
          return makeError({ code: ERROR_CODES.DETACHED, error: 'Tab was not found', retryable: false });
        }
        try {
          targetTab = deps.getTab ? await deps.getTab(wanted) : null;
        } catch {
          targetTab = null;
        }
        if (!targetTab) {
          return makeError({ code: ERROR_CODES.DETACHED, error: 'Tab was closed or detached', retryable: false });
        }
        a.tabId = wanted;
      } else {
        const tabId = active?.id;
        if (!tabId) return makeError({ code: ERROR_CODES.DETACHED, error: 'No active tab', retryable: false });
        try {
          targetTab = deps.getTab ? await deps.getTab(tabId) : null;
        } catch {
          targetTab = null;
        }
        if (!targetTab && active && active.id === tabId) targetTab = active;
        if (!targetTab) return makeError({ code: ERROR_CODES.DETACHED, error: 'Tab was not found', retryable: false });
        // Pin the tab that is being checked: the user may switch tabs while a dialog is open.
        a.tabId = tabId;
      }
      targetUrl = String(targetTab.url || '');
      if (isForbiddenBrowserUrl(targetUrl)) {
        return makeError({ code: ERROR_CODES.PROTECTED_PAGE, error: FORBIDDEN_MESSAGE, retryable: false });
      }
      origin = browserOrigin(targetUrl);
      if (!origin) return makeError({ code: ERROR_CODES.PROTECTED_PAGE, error: 'This page cannot be controlled', retryable: false });
    }

    const needsAct = toolNeedsAct(short);
    if (toolNeedsSite(short)) {
      const mode = needsAct ? 'act' : 'read';
      const request = {
        id: newId('perm'),
        origin,
        title: `Allow Skein on ${origin}?`,
        description:
          mode === 'read'
            ? 'Skein will read this page and its visible text. You can allow once, always, or allow read-only.'
            : 'Skein will read and act on this page (click, type, scroll). You can allow once, always, or deny.',
        allowLabel: 'Allow once',
        allowAlwaysLabel: 'Always allow',
        denyLabel: 'Deny',
        readOnlyLabel: 'Read only',
        expiresAt: now() + 60000,
      };
      let decision = null;
      try {
        decision = deps.requestPermission ? await deps.requestPermission(request, { origin, mode }) : { decision: 'deny' };
      } catch {
        decision = { decision: 'deny' };
      }
      if (!decision || decision.decision !== 'allow') {
        logAction('Permission denied', origin, 'denied', targetTab);
        return makeError({ code: ERROR_CODES.NO_HOST_PERMISSION, error: 'Action cancelled by the user', retryable: false });
      }
      if (mode === 'act' && decision.readOnly) {
        return makeError({ code: ERROR_CODES.NO_HOST_PERMISSION, error: `${origin} is allowed for reading only`, retryable: false });
      }
    }

    const selector = typeof a.selector === 'string' ? a.selector : undefined;
    const ref = typeof a.ref === 'string' ? a.ref : undefined;
    const text = typeof a.text === 'string' ? a.text : undefined;

    const askConfirm = async (action, classification, override) => {
      if (!classification.needsConfirmation) return true;
      const reason = classification.reason ?? 'form-submit';
      const labels = override || SENSITIVE_CONFIRM_LABELS[reason] || SENSITIVE_CONFIRM_LABELS['form-submit'];
      const kind = override ? 'dangerous-action' : CONFIRM_KIND_BY_REASON[reason] || 'dangerous-action';
      const request = {
        id: newId('confirm'),
        kind,
        title: labels.title,
        description: `${labels.description}\n${describeBrowserAction(action)}`,
        confirmLabel: 'Allow once',
        cancelLabel: 'Cancel',
        origin,
        expiresAt: now() + 60000,
      };
      let approved = false;
      try {
        approved = deps.requestConfirm ? Boolean(await deps.requestConfirm(request, { origin, tool: short, action })) : false;
      } catch {
        approved = false;
      }
      if (!approved) logAction(describeBrowserAction(action), origin, 'denied', targetTab);
      return approved;
    };

    const finish = (res, action, tab = targetTab) => {
      const result = res && typeof res === 'object' ? res : { ok: false, error: 'Browser action failed' };
      logAction(action, origin, result.ok ? 'ok' : 'error', tab);
      return result;
    };

    if (short === 'click' || short === 'type' || short === 'select') {
      const inspect = await invoke('page/inspect', {
        selector,
        ref,
        text: short === 'click' ? a.text : a.label,
        tabId: a.tabId,
      });
      if (!inspect?.ok) return inspect || { ok: false, error: 'Page inspect failed' };
      const d = inspect.data && typeof inspect.data === 'object' ? inspect.data : {};
      const action = {
        kind: short,
        url: targetUrl,
        label: typeof d.label === 'string' ? d.label : undefined,
        selector,
        elementText: typeof d.text === 'string' ? d.text : undefined,
        formSubmit: Boolean(d.formSubmit || a.submit),
        passwordField: Boolean(d.passwordField),
      };
      const classification = classifyBrowserAction(action);
      if (!(await askConfirm(action, classification))) return { ok: false, error: 'Action cancelled by the user' };
      const res = await invoke(`page/${short}`, {
        selector,
        ref,
        text: a.text,
        value: a.value,
        submit: Boolean(a.submit),
        tabId: a.tabId,
        ...inspectedTarget(d, classification.needsConfirmation),
      });
      return finish(res, describeBrowserAction(action));
    }

    if (short === 'snapshot') {
      const mode = a.mode === 'full' ? 'full' : 'compact';
      const res = await invoke('page/snapshot', { tabId: a.tabId, mode });
      return finish(res, `Accessibility snapshot (${mode})`);
    }

    if (short === 'read_tab') {
      const res = await invoke('tab/context', { tabId: a.tabId, includeText: true });
      return finish(res, 'Read page');
    }

    if (short === 'screenshot') {
      const res = await invoke('tab/screenshot', { tabId: a.tabId });
      return finish(res, 'Screenshot visible area');
    }

    if (short === 'scroll') {
      const action = { kind: 'scroll', url: targetUrl };
      const res = await invoke('page/scroll', { deltaY: a.deltaY, deltaX: a.deltaX, tabId: a.tabId });
      return finish(res, describeBrowserAction(action));
    }

    if (short === 'console' || short === 'network' || short === 'extract') {
      const action = { kind: short, url: targetUrl };
      const res = await invoke(`page/${short}`, {
        limit: a.limit,
        level: a.level,
        type: a.type,
        selector: a.selector,
        ref: a.ref,
        tabId: a.tabId,
      });
      return finish(res, actionLogLabel(short, action));
    }

    if (short === 'hover') {
      const res = await invoke('page/hover', { selector, ref, text: a.text, tabId: a.tabId });
      const hovered = res?.data && typeof res.data === 'object' ? res.data.hovered : undefined;
      const action = { kind: 'hover', url: targetUrl, selector, label: hovered?.label || text, elementText: text };
      return finish(res, describeBrowserAction(action));
    }

    if (short === 'double_click' || short === 'right_click') {
      const inspect = await invoke('page/inspect', { selector, ref, text: a.text, tabId: a.tabId });
      if (!inspect?.ok) return inspect || { ok: false, error: 'Page inspect failed' };
      const d = inspect.data && typeof inspect.data === 'object' ? inspect.data : {};
      const action = {
        kind: short,
        url: targetUrl,
        label: typeof d.label === 'string' ? d.label : undefined,
        selector,
        elementText: typeof d.text === 'string' ? d.text : undefined,
        formSubmit: Boolean(d.formSubmit),
        passwordField: Boolean(d.passwordField),
      };
      const classification = classifyBrowserAction(action);
      if (!(await askConfirm(action, classification))) return { ok: false, error: 'Action cancelled by the user' };
      const res = await invoke(`page/${short}`, {
        selector,
        ref,
        text: a.text,
        tabId: a.tabId,
        ...inspectedTarget(d, classification.needsConfirmation),
      });
      return finish(res, describeBrowserAction(action));
    }

    if (short === 'drag') {
      const action = { kind: 'drag', url: targetUrl, selector, elementText: text };
      let inspected = null;
      if (selector || ref || text) {
        const inspect = await invoke('page/inspect', { selector, ref, text, tabId: a.tabId });
        if (inspect?.ok) {
          const d = inspect.data && typeof inspect.data === 'object' ? inspect.data : {};
          inspected = d;
          action.label = typeof d.label === 'string' ? d.label : undefined;
          action.elementText = typeof d.text === 'string' ? d.text : text;
          action.formSubmit = Boolean(d.formSubmit);
          action.passwordField = Boolean(d.passwordField);
        }
      }
      const classification = classifyBrowserAction(action);
      if (!(await askConfirm(action, classification))) return { ok: false, error: 'Action cancelled by the user' };
      const res = await invoke('page/drag', {
        selector,
        ref,
        text,
        fromX: a.fromX,
        fromY: a.fromY,
        toSelector: a.toSelector,
        toRef: a.toRef,
        toText: a.toText,
        toX: a.toX,
        toY: a.toY,
        tabId: a.tabId,
        ...inspectedTarget(inspected, classification.needsConfirmation),
      });
      return finish(res, describeBrowserAction(action));
    }

    if (short === 'search_site') {
      const query = String(a.query ?? '').trim();
      if (!query) return { ok: false, error: 'query is required' };
      const res = await invoke('page/search_site', { query, tabId: a.tabId });
      return finish(res, 'Search on site');
    }

    if (short === 'press_key') {
      const key = String(a.key ?? '').trim();
      if (!key) return { ok: false, error: 'key is required' };
      const modifiers = Array.isArray(a.modifiers) ? a.modifiers.map(String) : [];
      const action = { kind: 'press_key', url: targetUrl, key, selector };
      const classification = classifyBrowserAction(action);
      const override = classification.needsConfirmation ? activationKeyLabels(key) : undefined;
      if (!(await askConfirm(action, classification, override))) return { ok: false, error: 'Action cancelled by the user' };
      const res = await invoke('page/press_key', {
        key,
        modifiers,
        selector,
        ref,
        text: a.text,
        tabId: a.tabId,
        ...(classification.needsConfirmation ? { expectOrigin: origin } : {}),
      });
      return finish(res, describeBrowserAction(action));
    }

    if (short === 'scroll_to') {
      const action = { kind: 'scroll_to', url: targetUrl, selector, elementText: text };
      const res = await invoke('page/scroll_to', { selector, ref, text: a.text, block: a.block, tabId: a.tabId });
      return finish(res, describeBrowserAction(action));
    }

    if (short === 'wait_for') {
      if (!selector && !ref && !text) return { ok: false, error: 'selector, ref or text is required' };
      const state = a.state === 'hidden' ? 'hidden' : 'visible';
      const action = { kind: 'wait_for', url: targetUrl, selector, label: text };
      const res = await invoke('page/wait_for', {
        selector,
        ref,
        text: a.text,
        state,
        timeoutMs: a.timeoutMs,
        tabId: a.tabId,
      });
      return finish(res, describeBrowserAction(action));
    }

    if (short === 'navigate') {
      const url = String(a.url ?? '').trim();
      const action = { kind: 'navigate', url };
      const classification = classifyBrowserAction(action);
      if (!(await askConfirm(action, classification))) {
        return makeError({ code: ERROR_CODES.CONFIRM_REQUIRED, error: 'Action cancelled by the user', retryable: false });
      }
      const openInNewTab = Boolean(a.newTab) || !active?.id || isNewTabUrl(active?.url || '');
      const openParams = {
        url,
        newTab: openInNewTab,
        active: a.active !== false,
        ...(a.waitUntil ? { waitUntil: a.waitUntil } : {}),
      };
      if (!openInNewTab && active?.id && !isForbiddenBrowserUrl(active.url || '')) {
        openParams.tabId = active.id;
      }
      const res = await invoke('tabs/open', openParams);
      return finish(res, describeBrowserAction(action), res?.data?.tab || targetTab);
    }

    if (short === 'back' || short === 'forward' || short === 'reload') {
      const res = await invoke(`tabs/${short}`, { tabId: a.tabId });
      return finish(res, short);
    }

    if (short === 'switch_tab') {
      return await invoke('tabs/activate', { tabId: a.tabId });
    }

    if (short === 'close_tab') {
      return await invoke('tabs/close', { tabId: a.tabId });
    }

    return { ok: false, error: `Unsupported browser tool: ${name}` };
  } catch (err) {
    return classifyError(err);
  }
}
