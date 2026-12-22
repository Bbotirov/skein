// S23.2: policy layer for standalone connector_* tools (no chrome.* calls here — all I/O is injected).
// Mirrors Skein's server runTool: site permission (read/act, read-only), sensitive-action confirmations and action log.

import { isStandaloneTool } from './agentTools.mjs';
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

const ACTIVE_TAB_ONLY_TOOLS = new Set(['screenshot', 'back', 'forward', 'reload']);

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
      if (!url) return { ok: false, error: 'url is required' };
      if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'Only http(s) URLs can be opened' };
      if (isForbiddenBrowserUrl(url)) return { ok: false, error: FORBIDDEN_MESSAGE };
      targetUrl = url;
      origin = browserOrigin(url);
      if (!origin) return { ok: false, error: 'This URL is blocked' };
    } else {
      const wanted = ACTIVE_TAB_ONLY_TOOLS.has(short) ? NaN : Number(a.tabId);
      const tabId = Number.isInteger(wanted) && wanted > 0 ? wanted : active?.id;
      if (!tabId) return { ok: false, error: 'No active tab' };
      try {
        targetTab = deps.getTab ? await deps.getTab(tabId) : null;
      } catch {
        targetTab = null;
      }
      if (!targetTab && active && active.id === tabId) targetTab = active;
      if (!targetTab) return { ok: false, error: 'Tab was not found' };
      targetUrl = String(targetTab.url || '');
      if (isForbiddenBrowserUrl(targetUrl)) return { ok: false, error: FORBIDDEN_MESSAGE };
      origin = browserOrigin(targetUrl);
      if (!origin) return { ok: false, error: 'This page cannot be controlled' };
      // Pin the tab that is being checked: the user may switch tabs while a dialog is open.
      a.tabId = tabId;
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
        return { ok: false, error: 'Action cancelled by the user' };
      }
      if (mode === 'act' && decision.readOnly) {
        return { ok: false, error: `${origin} is allowed for reading only` };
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
      if (!(await askConfirm(action, classification))) return { ok: false, error: 'Action cancelled by the user' };
      const res = await invoke('tabs/open', { url, newTab: Boolean(a.newTab), active: a.active !== false, tabId: active?.id });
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
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
