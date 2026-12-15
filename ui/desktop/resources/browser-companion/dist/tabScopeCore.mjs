// S23.1: pure tab-scope state and helpers for the Skein Browser Companion tab group.
// The service worker owns chrome.tabs/tabGroups calls; this module has no chrome.* dependencies
// so it can be unit-tested in Node/Vitest and imported by the MV3 module service worker.

export const SCOPE_STORAGE_KEY = 'skein.scope';
export const SCOPE_SETTING_KEY = 'skein.scopeGrouping';
export const SCOPE_GROUP_TITLE = 'Skein';
export const SCOPE_GROUP_COLOR = 'green';

export const SCOPE_STATUS = Object.freeze({
  IDLE: 'idle',
  BUSY: 'busy',
  ATTENTION: 'attention',
});

const TITLES = Object.freeze({
  idle: 'Skein',
  busy: '● Skein',
  attention: '! Skein',
});

const BADGES = Object.freeze({
  idle: '',
  busy: '●',
  attention: '!',
});

const BADGE_COLORS = Object.freeze({
  idle: null,
  busy: '#73cd94',
  attention: '#deaf43',
});

const WEB_STORE_HOSTS = new Set([
  'chromewebstore.google.com',
  'chrome.google.com',
  'microsoftedge.microsoft.com',
]);

/** Only ordinary http(s) pages outside browser internals and extension stores can join the group. */
export function isForbiddenTabUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return true;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return true;
    return WEB_STORE_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return true;
  }
}

export function emptyScope() {
  return { tabs: {}, groups: {} };
}

function cloneScope(state) {
  const tabs = {};
  for (const [id, entry] of Object.entries(state?.tabs && typeof state.tabs === 'object' ? state.tabs : {})) {
    const tabId = Number(id);
    if (!Number.isInteger(tabId) || tabId <= 0) continue;
    if (!entry || typeof entry !== 'object') continue;
    tabs[tabId] = {
      origin: entry.origin === 'user' ? 'user' : 'agent',
      ...(typeof entry.clientId === 'string' && entry.clientId ? { clientId: entry.clientId } : {}),
    };
  }
  const groups = {};
  for (const [win, gid] of Object.entries(state?.groups && typeof state.groups === 'object' ? state.groups : {})) {
    const windowId = Number(win);
    const groupId = Number(gid);
    if (Number.isInteger(windowId) && windowId >= 0 && Number.isInteger(groupId) && groupId >= 0) {
      groups[windowId] = groupId;
    }
  }
  return { tabs, groups };
}

/** Loads only well-formed tabs (positive integer ids, agent/user origin) and window → group ids. */
export function sanitizeScope(raw) {
  if (!raw || typeof raw !== 'object') return emptyScope();
  const tabs = {};
  const rawTabs = raw.tabs && typeof raw.tabs === 'object' && !Array.isArray(raw.tabs) ? raw.tabs : {};
  for (const [key, value] of Object.entries(rawTabs)) {
    if (!/^\d+$/.test(String(key))) continue;
    const tabId = Number(key);
    if (!Number.isSafeInteger(tabId) || tabId <= 0) continue;
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const origin = value.origin === 'user' ? 'user' : 'agent';
    tabs[tabId] = {
      origin,
      ...(typeof value.clientId === 'string' && value.clientId ? { clientId: value.clientId } : {}),
    };
  }
  const groups = {};
  const rawGroups = raw.groups && typeof raw.groups === 'object' && !Array.isArray(raw.groups) ? raw.groups : {};
  for (const [key, value] of Object.entries(rawGroups)) {
    if (!/^\d+$/.test(String(key))) continue;
    const windowId = Number(key);
    const groupId = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
    if (!Number.isSafeInteger(windowId) || windowId < 0) continue;
    if (!Number.isSafeInteger(groupId) || groupId < 0) continue;
    groups[windowId] = groupId;
  }
  return { tabs, groups };
}

/** Drops scoped tabs that no longer exist and group refs for windows left without a scoped tab. */
export function pruneScope(state, liveTabs) {
  const next = cloneScope(state);
  const live = new Map();
  for (const tab of Array.isArray(liveTabs) ? liveTabs : []) {
    if (typeof tab === 'number') live.set(tab, null);
    else if (tab && Number.isInteger(tab.id)) live.set(tab.id, Number.isInteger(tab.windowId) ? tab.windowId : null);
  }
  const removed = [];
  const windowsWithScopedTabs = new Set();
  for (const key of Object.keys(next.tabs)) {
    const tabId = Number(key);
    if (!live.has(tabId)) {
      delete next.tabs[tabId];
      removed.push(tabId);
      continue;
    }
    const windowId = live.get(tabId);
    if (windowId !== null) windowsWithScopedTabs.add(windowId);
  }
  for (const key of Object.keys(next.groups)) {
    const windowId = Number(key);
    if (!windowsWithScopedTabs.has(windowId)) delete next.groups[windowId];
  }
  return { state: next, removed };
}

export function scopeTabIds(state) {
  return Object.keys(cloneScope(state).tabs).map(Number);
}

export function isTabInScope(state, tabId) {
  return Boolean(cloneScope(state).tabs[Number(tabId)]);
}

export function scopeOriginOf(state, tabId) {
  return cloneScope(state).tabs[Number(tabId)]?.origin ?? null;
}

export function groupForWindow(state, windowId) {
  const scope = cloneScope(state);
  const id = scope.groups[Number(windowId)];
  return Number.isInteger(id) ? id : null;
}

export function recordWindowGroup(state, windowId, groupId) {
  const next = cloneScope(state);
  const win = Number(windowId);
  const group = Number(groupId);
  if (Number.isInteger(win) && win >= 0 && Number.isInteger(group) && group >= 0) next.groups[win] = group;
  return next;
}

export function forgetWindowGroup(state, windowId) {
  const next = cloneScope(state);
  delete next.groups[Number(windowId)];
  return next;
}

/**
 * Adds a tab to the scope. The returned action tells the background whether to join the
 * window's existing group or create a new group for it.
 */
export function addTabToScope(state, tabId, { origin = 'agent', windowId, clientId = '' } = {}) {
  const next = cloneScope(state);
  const id = Number(tabId);
  if (!Number.isInteger(id) || id <= 0) return { state: next, added: false, action: null };
  if (next.tabs[id]) return { state: next, added: false, action: null, existing: true };
  next.tabs[id] = {
    origin: origin === 'user' ? 'user' : 'agent',
    ...(typeof clientId === 'string' && clientId ? { clientId } : {}),
  };
  let action = null;
  const win = Number(windowId);
  if (Number.isInteger(win) && win >= 0) {
    const existingGroup = next.groups[win];
    action = Number.isInteger(existingGroup) ? { kind: 'join', groupId: existingGroup, windowId: win } : { kind: 'create', windowId: win };
  }
  return { state: next, added: true, action };
}

export function removeTabFromScope(state, tabId) {
  const next = cloneScope(state);
  const id = Number(tabId);
  if (!Number.isInteger(id) || !next.tabs[id]) return { state: next, removed: false };
  delete next.tabs[id];
  return { state: next, removed: true };
}

export function clearScope(state) {
  const ids = scopeTabIds(state);
  return { state: emptyScope(), tabIds: ids };
}

/**
 * Handles a user dragging a tab in or out of the Skein group. Changes made by the scope itself
 * pass ownChange=true and are ignored (re-entrance guard).
 */
export function applyGroupChange(state, { tabId, windowId, groupId, ownChange = false }) {
  const next = cloneScope(state);
  if (ownChange) return { state: next, action: 'ignore' };
  const id = Number(tabId);
  const win = Number(windowId);
  const group = Number.isInteger(groupId) ? groupId : -1;
  if (!Number.isInteger(id) || id <= 0) return { state: next, action: 'ignore' };
  const skeinGroup = Number.isInteger(win) ? next.groups[win] : undefined;
  if (next.tabs[id]) {
    if (skeinGroup !== undefined && group === skeinGroup) return { state: next, action: 'ignore' };
    delete next.tabs[id];
    return { state: next, action: 'remove' };
  }
  if (skeinGroup !== undefined && group === skeinGroup) {
    next.tabs[id] = { origin: 'user' };
    return { state: next, action: 'add', origin: 'user' };
  }
  return { state: next, action: 'ignore' };
}

export function titleForStatus(status) {
  return TITLES[status] ?? TITLES.idle;
}

export function badgeForStatus(status) {
  return BADGES[status] ?? BADGES.idle;
}

export function badgeColorForStatus(status) {
  return BADGE_COLORS[status] ?? null;
}
