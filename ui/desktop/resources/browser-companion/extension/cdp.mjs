// Lazy per-tab Chrome DevTools Protocol manager extracted from nativeInput.
// Enforces: single session per tabId, serialized command queue, owner tracking,
// foreign-debugger safety, strict named command allowlist, and clean lifecycle teardown.

import { CompanionError, ERROR_CODES, makeError } from './errorsCore.mjs';

export const ALLOWED_CDP_COMMANDS = Object.freeze(
  new Set([
    'Accessibility.getFullAXTree',
    'Page.getFrameTree',
    'Page.captureScreenshot',
    'Page.getLayoutMetrics',
    'DOM.getDocument',
    'DOM.querySelector',
    'DOM.getNodeForLocation',
    'DOM.setFileInputFiles',
    'DOM.describeNode',
    'Input.dispatchMouseEvent',
    'Input.dispatchKeyEvent',
    'Input.insertText',
    'Network.enable',
    'Network.disable',
    'Network.getResponseBody',
    'Runtime.enable',
    'Runtime.disable',
    'Log.enable',
    'Log.disable',
  ]),
);

export function isAllowedCdpCommand(method) {
  return ALLOWED_CDP_COMMANDS.has(String(method || ''));
}

function isForeignDebuggerError(err) {
  const msg = String(err instanceof Error ? err.message : err || '').toLowerCase();
  return /another debugger|already attached|cannot attach|not allowed|devtools/.test(msg);
}

/**
 * Creates a CDP session manager with injected chrome.debugger / chrome.tabs APIs
 * so it can be unit-tested cleanly in Node without a browser.
 */
export function createCdpManager({
  debuggerApi = globalThis.chrome?.debugger,
  tabsApi = globalThis.chrome?.tabs,
  protocolVersion = '1.3',
  onSessionDetached = null,
} = {}) {
  /** @type {Map<number, { owner: string, refs: number, queue: Promise<unknown>, attached: boolean, persistent: boolean }>} */
  const sessions = new Map();

  function cleanupSession(tabId, reason = 'detached') {
    const id = Number(tabId);
    const entry = sessions.get(id);
    if (!entry) return;
    entry.attached = false;
    entry.refs = 0;
    sessions.delete(id);
    try {
      onSessionDetached?.(id, reason);
    } catch {
      // listener errors must not break teardown
    }
  }

  const detachListener = (source, reason) => {
    const tabId = Number(source?.tabId);
    if (Number.isInteger(tabId)) cleanupSession(tabId, reason || 'onDetach');
  };

  const removedListener = (tabId) => {
    cleanupSession(tabId, 'tab-removed');
  };

  if (debuggerApi?.onDetach?.addListener) {
    debuggerApi.onDetach.addListener(detachListener);
  }
  if (tabsApi?.onRemoved?.addListener) {
    tabsApi.onRemoved.addListener(removedListener);
  }

  async function ensureAttached(tabId, owner = 'default') {
    const id = Number(tabId);
    if (!Number.isInteger(id) || id <= 0) {
      throw new CompanionError(ERROR_CODES.DETACHED, 'Invalid tabId for CDP session', { retryable: false });
    }
    if (!debuggerApi?.attach || !debuggerApi?.sendCommand) {
      throw new CompanionError(ERROR_CODES.DETACHED, 'chrome.debugger API is unavailable', { retryable: false });
    }
    let entry = sessions.get(id);
    if (entry?.attached) {
      entry.refs += 1;
      return entry;
    }
    try {
      await debuggerApi.attach({ tabId: id }, protocolVersion);
    } catch (err) {
      if (isForeignDebuggerError(err)) {
        throw new CompanionError(ERROR_CODES.DETACHED, 'Another debugger or DevTools is attached to this tab', {
          hint: 'Close DevTools for this tab before retrying trusted CDP input.',
          retryable: false,
        });
      }
      throw new CompanionError(ERROR_CODES.DETACHED, err instanceof Error ? err.message : String(err), { retryable: false });
    }
    entry = { owner: String(owner || 'default'), refs: 1, queue: Promise.resolve(), attached: true, persistent: false };
    sessions.set(id, entry);
    return entry;
  }

  async function release(tabId, { force = false } = {}) {
    const id = Number(tabId);
    const entry = sessions.get(id);
    if (!entry) return;
    entry.refs = Math.max(0, entry.refs - 1);
    if (entry.refs > 0 && !force) return;
    if (entry.persistent && !force) return;
    sessions.delete(id);
    entry.attached = false;
    try {
      await debuggerApi?.detach?.({ tabId: id });
    } catch {
      // Tab may already be closed or detached
    }
    try {
      onSessionDetached?.(id, 'released');
    } catch {
      // ignore
    }
  }

  async function send(tabId, method, params = {}) {
    if (!isAllowedCdpCommand(method)) {
      throw new CompanionError(ERROR_CODES.PROTECTED_PAGE, `Disallowed CDP command: ${String(method)}`, {
        hint: 'Only allowlisted named CDP commands are permitted.',
        retryable: false,
      });
    }
    const id = Number(tabId);
    const entry = sessions.get(id);
    if (!entry?.attached) {
      throw new CompanionError(ERROR_CODES.DETACHED, `No active CDP session for tab ${id}`, { retryable: false });
    }
    return debuggerApi.sendCommand({ tabId: id }, method, params);
  }

  /**
   * Runs a callback with exclusive serialized access to a tab's single lazy CDP session.
   * Releases automatically unless `keepAlive` is explicitly true (e.g. per-tab network capture).
   */
  async function withSession(tabId, fn, { owner = 'default', keepAlive = false } = {}) {
    const id = Number(tabId);
    const prev = sessions.get(id)?.queue || Promise.resolve();
    let releaseQueue;
    const gate = new Promise((resolve) => {
      releaseQueue = resolve;
    });
    const current = sessions.get(id);
    if (current) current.queue = prev.then(() => gate, () => gate);
    await prev.catch(() => undefined);

    let entry = null;
    try {
      entry = await ensureAttached(id, owner);
      if (keepAlive) entry.persistent = true;
      const runSend = (method, params = {}) => send(id, method, params);
      return await fn({ send: runSend, tabId: id, owner: entry.owner });
    } finally {
      if (entry) await release(id, { force: false });
      releaseQueue?.();
    }
  }

  async function handleNavigation(tabId, { forceDetach = false } = {}) {
    const id = Number(tabId);
    if (forceDetach) await release(id, { force: true });
  }

  function status(tabId) {
    const entry = sessions.get(Number(tabId));
    return entry
      ? { attached: entry.attached, owner: entry.owner, refs: entry.refs, persistent: entry.persistent }
      : { attached: false, owner: '', refs: 0, persistent: false };
  }

  function dispose() {
    if (debuggerApi?.onDetach?.removeListener) {
      debuggerApi.onDetach.removeListener(detachListener);
    }
    if (tabsApi?.onRemoved?.removeListener) {
      tabsApi.onRemoved.removeListener(removedListener);
    }
    for (const id of [...sessions.keys()]) {
      void release(id, { force: true });
    }
  }

  return {
    withSession,
    send,
    release,
    handleNavigation,
    status,
    dispose,
    toErrorResult(err) {
      if (err instanceof CompanionError) return err.toResult();
      return makeError({ code: ERROR_CODES.DETACHED, error: err instanceof Error ? err.message : String(err), retryable: false });
    },
  };
}
