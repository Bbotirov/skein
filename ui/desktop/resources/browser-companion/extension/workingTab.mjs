/**
 * The tab the desktop agent works in. It stays the target of calls without a tab id while the user
 * looks at another tab, and is dropped once the agent goes quiet, so a later request starts from
 * the tab in front again.
 */
export const WORKING_TAB_TTL_MS = 90000;
export const TARGET_STATE_KEY = 'skein.targetState';
export const DEFAULT_TARGET_KEY = 'default';

export function createWorkingTab({ ttlMs = WORKING_TAB_TTL_MS, now = () => Date.now() } = {}) {
  let tabId = 0;
  let usedAt = 0;
  return {
    current() {
      if (!tabId) return 0;
      if (now() - usedAt > ttlMs) {
        tabId = 0;
        return 0;
      }
      usedAt = now();
      return tabId;
    },
    use(id) {
      tabId = Number(id) || 0;
      usedAt = now();
    },
    forget(id) {
      if (id === undefined || Number(id) === tabId) tabId = 0;
    },
  };
}

/** The user follows the agent while its tab is in front; only then may it change what is in front. */
export function userIsWatching(workingTabId, frontTabId) {
  return !workingTabId || workingTabId === frontTabId;
}

/** What an action's outcome leaves out of a bare "ok", said in words for the model. */
export function actionNotes({ coveredBy, moved } = {}) {
  const notes = [];
  if (coveredBy) notes.push(`"${coveredBy}" lies over that element; the action went to the element underneath.`);
  if (moved === false) notes.push('Nothing moved: it is already at that end or cannot scroll.');
  return notes;
}

/** True for browser new-tab placeholders where navigation should succeed without reading the source page. */
export function isNewTabUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  return /^(chrome|edge|brave):\/\/newtab\/?$/i.test(rawUrl.trim()) || rawUrl.trim().toLowerCase() === 'about:newtab';
}

/** Pure session-backed target binding per task/window key. */
export function createTargetState() {
  return {};
}

export function sanitizeTargetEntry(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const targetTabId = Number(raw.targetTabId);
  if (!Number.isInteger(targetTabId) || targetTabId <= 0) return null;
  return {
    targetTabId,
    windowId: Number.isInteger(Number(raw.windowId)) ? Number(raw.windowId) : null,
    frameId: Number.isInteger(Number(raw.frameId)) && Number(raw.frameId) >= 0 ? Number(raw.frameId) : 0,
    documentId: typeof raw.documentId === 'string' ? raw.documentId : '',
    snapshotVersion: Number.isInteger(Number(raw.snapshotVersion)) && Number(raw.snapshotVersion) >= 0 ? Number(raw.snapshotVersion) : 0,
    pendingPlan: raw.pendingPlan && typeof raw.pendingPlan === 'object' ? raw.pendingPlan : null,
    origin: typeof raw.origin === 'string' ? raw.origin : '',
    attachedAt: Number(raw.attachedAt) || Date.now(),
  };
}

export function sanitizeTargetState(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    const clean = sanitizeTargetEntry(value);
    if (clean) out[String(key)] = clean;
  }
  return out;
}

export function getTarget(state, taskKey = DEFAULT_TARGET_KEY) {
  if (!state || typeof state !== 'object') return null;
  return state[String(taskKey || DEFAULT_TARGET_KEY)] || null;
}

export function bindTarget(state, taskKey = DEFAULT_TARGET_KEY, patch = {}) {
  const next = { ...(state && typeof state === 'object' ? state : {}) };
  const key = String(taskKey || DEFAULT_TARGET_KEY);
  const existing = next[key] || null;
  const targetTabId = Number(patch.targetTabId ?? existing?.targetTabId);
  if (!Number.isInteger(targetTabId) || targetTabId <= 0) {
    delete next[key];
    return next;
  }
  const sameTab = existing && existing.targetTabId === targetTabId;
  next[key] = sanitizeTargetEntry({
    targetTabId,
    windowId: patch.windowId !== undefined ? patch.windowId : sameTab ? existing.windowId : null,
    frameId: patch.frameId !== undefined ? patch.frameId : sameTab ? existing.frameId : 0,
    documentId: patch.documentId !== undefined ? patch.documentId : sameTab ? existing.documentId : '',
    snapshotVersion: patch.snapshotVersion !== undefined ? patch.snapshotVersion : sameTab ? existing.snapshotVersion : 0,
    pendingPlan: patch.pendingPlan !== undefined ? patch.pendingPlan : sameTab ? existing.pendingPlan : null,
    origin: patch.origin !== undefined ? patch.origin : sameTab ? existing.origin : '',
    attachedAt: patch.attachedAt !== undefined ? patch.attachedAt : Date.now(),
  });
  return next;
}

export function updateTargetDocument(state, taskKey = DEFAULT_TARGET_KEY, patch = {}) {
  const key = String(taskKey || DEFAULT_TARGET_KEY);
  const existing = getTarget(state, key);
  if (!existing) return state && typeof state === 'object' ? { ...state } : {};
  const nextDoc = patch.documentId !== undefined ? String(patch.documentId || '') : existing.documentId;
  const docChanged = Boolean(patch.documentId !== undefined && nextDoc !== existing.documentId);
  return bindTarget(state, key, {
    targetTabId: existing.targetTabId,
    frameId: patch.frameId !== undefined ? patch.frameId : docChanged ? 0 : existing.frameId,
    documentId: nextDoc,
    snapshotVersion: patch.snapshotVersion !== undefined ? patch.snapshotVersion : docChanged ? 0 : existing.snapshotVersion,
    origin: patch.origin !== undefined ? patch.origin : existing.origin,
    pendingPlan: patch.pendingPlan !== undefined ? patch.pendingPlan : existing.pendingPlan,
  });
}

export function detachTarget(state, taskKey = DEFAULT_TARGET_KEY) {
  const next = { ...(state && typeof state === 'object' ? state : {}) };
  delete next[String(taskKey || DEFAULT_TARGET_KEY)];
  return next;
}

export function forgetRemovedTargetTab(state, tabId) {
  const id = Number(tabId);
  const next = { ...(state && typeof state === 'object' ? state : {}) };
  for (const [key, entry] of Object.entries(next)) {
    if (entry && entry.targetTabId === id) delete next[key];
  }
  return next;
}

/**
 * Target tab resolution order:
 * 1) Explicit tabId (source='explicit')
 * 2) Bound targetTabId for this task/window (source='bound')
 * 3) Active tab only when unbound and fallback is allowed (source='active')
 */
export function resolveTargetTabId({ explicitTabId, boundTabId, activeTabId, allowActiveFallback = true } = {}) {
  const exp = Number(explicitTabId);
  if (explicitTabId !== undefined && explicitTabId !== null && explicitTabId !== '' && Number.isInteger(exp) && exp > 0) {
    return { tabId: exp, source: 'explicit' };
  }
  const bound = Number(boundTabId);
  if (Number.isInteger(bound) && bound > 0) {
    return { tabId: bound, source: 'bound' };
  }
  if (allowActiveFallback) {
    const active = Number(activeTabId);
    if (Number.isInteger(active) && active > 0) {
      return { tabId: active, source: 'active' };
    }
  }
  return { tabId: 0, source: 'none' };
}
