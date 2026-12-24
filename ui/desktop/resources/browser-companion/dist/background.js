// S23: Skein Browser Connector service worker.
// Native host → local Skein instances → one authenticated WebSocket → side panel.
import {
  SCOPE_STORAGE_KEY,
  SCOPE_SETTING_KEY,
  SCOPE_GROUP_COLOR,
  applyGroupChange,
  addTabToScope,
  badgeColorForStatus,
  badgeForStatus,
  clearScope,
  emptyScope,
  forgetWindowGroup,
  groupForWindow,
  isForbiddenTabUrl,
  isTabInScope,
  pruneScope,
  recordWindowGroup,
  removeTabFromScope,
  sanitizeScope,
  scopeOriginOf,
  scopeTabIds,
  titleForStatus,
} from './tabScopeCore.mjs';
import {
  PAIRED_AT_KEY,
  RELAY_TOKEN_KEY,
  clearPairingStorageValues,
  legacyTokenKeys,
  migratedStorageValues,
  offlineConnectionState,
  pairTarget,
  selectNativeClient,
  pairStorageValues,
  selectStoredToken,
} from './pairingCore.mjs';
import {
  AGENT_ACTIVE_PROFILE_KEY,
  AGENT_CONFIG_KEY,
  AGENT_PROFILES_KEY,
  agentProfileConfig,
  listProviderModels,
  normalizeAgentConfig,
  normalizeAgentProfiles,
  redactSecret,
  runAgentLoop,
  testProviderConnection,
  upsertAgentProfile,
  validateAgentConfig,
} from './agentCore.mjs';
import { browserOrigin, isExtensionPageSender } from './safetyCore.mjs';
import { executeStandaloneTool, resolveSitePermission } from './standalonePolicy.mjs';
import { createTurnRecorder } from './turnRecorder.mjs';
import { changesPage, createPageReporter, findOpenedTab, runAndSettle, settlePage, waitReady } from './pageState.mjs';
import {
  DEFAULT_TARGET_KEY,
  TARGET_STATE_KEY,
  actionNotes,
  bindTarget,
  createTargetState,
  createWorkingTab,
  detachTarget,
  forgetRemovedTargetTab,
  getTarget,
  isNewTabUrl,
  resolveTargetTabId,
  sanitizeTargetState,
  updateTargetDocument,
  userIsWatching,
} from './workingTab.mjs';
import { CompanionError, ERROR_CODES, classifyError, makeError } from './errorsCore.mjs';
import { createConfirmTokenStore, evaluateCommandPolicy } from './policyEngine.mjs';
import { createCdpManager } from './cdp.mjs';
import { createRefRegistry, diffSnapshots, normalizeAxNodes, normalizeFrameTree } from './snapshot.mjs';
import {
  LOG_MAX_ENTRIES,
  PERSISTED_PLAN_KEY,
  TASK_STATE_KEY,
  appendActionLog,
  cancelTask,
  commitCheckpoint,
  createAlarmGuard,
  createTaskState,
  evaluateRecovery,
  markInFlight,
  sanitizePlanForLocalStorage,
} from './taskState.mjs';
import { createDiagnosticsStore } from './diagnostics.mjs';
import {
  buildAnnotationOverlay,
  capCaptureClip,
  computeCropClip,
  normalizeScreenshotOptions,
} from './screenshot.mjs';
import { createOffscreenGuard, sanitizeFilename, validateUploadSpec } from './localFiles.mjs';

const NATIVE_HOST = 'com.skein.connector';
const PROTOCOL_VERSION = 2;
globalThis.__skeinSwBootId = `boot-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
const STANDALONE_SITES_KEY = 'skeinStandaloneSites';
const ALLOW_ALL_SITES_KEY = 'skeinAllowAllSites';
const AGENT_CURSOR_KEY = 'skeinAgentCursor';
const PAGE_SCRIPTS = ['agentCursor.js', 'pageInput.js', 'content.js'];
const STANDALONE_LOG_KEY = 'skeinStandaloneLog';
const STANDALONE_LOG_MAX = LOG_MAX_ENTRIES;
const keepaliveAlarmGuard = createAlarmGuard();

const browserType = (() => {
  const ua = navigator.userAgent || '';
  if (/Edg\//.test(ua)) return 'edge';
  if (/Chrome\//.test(ua)) return 'chrome';
  return 'chromium';
})();

const state = {
  nativeConnected: false,
  clients: [],
  client: null,
  ws: null,
  connection: 'idle',
  appInfo: null,
  models: [],
  sites: [],
  actionLog: [],
  lastError: '',
  reconnectTimer: null,
  reconnectDelay: 1000,
  port: null,
  panelPorts: new Set(),
  pendingConfirm: new Map(),
  pendingPermission: new Map(),
  manualPort: 0,
  actionEpoch: 0,
  scope: emptyScope(),
  scopeLoaded: null,
  scopeGrouping: true,
  fullAccess: false,
  allowAllSites: false,
  agentCursor: true,
  cursorAt: new Map(),
  workingTab: createWorkingTab(),
  targetState: createTargetState(),
  targetStateLoaded: null,
  confirmTokens: createConfirmTokenStore(),
  pendingWaitForUser: new Map(),
  cdp: null,
  lastSnapshots: new Map(),
  diagnostics: createDiagnosticsStore(),
  taskState: null,
  lastRecoveryDecision: null,
  scopeStatus: 'idle',
  scopeActiveRequests: new Set(),
  scopeReentrance: new Set(),
  scopeReentranceTimers: new Map(),
  pendingTimers: new Map(),
  hasToken: false,
  pairedAt: 0,
  pairingRevoked: false,
  standaloneSites: {},
  standaloneLog: [],
  agentConfig: null,
  agentProfiles: [],
  activeAgentProfileId: '',
  agentTurns: new Map(),
};

function storageGet(keys) {
  return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
}
function storageSet(values) {
  return new Promise((resolve) => chrome.storage.local.set(values, resolve));
}
function sessionGet(keys) {
  return new Promise((resolve) => chrome.storage.session.get(keys, (data) => resolve(data || {})));
}
function sessionSet(values) {
  return new Promise((resolve) => chrome.storage.session.set(values, () => resolve()));
}
function randomId(prefix) {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return `${prefix}-${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

async function browserClientId() {
  const data = await storageGet(['skeinClientId']);
  if (data.skeinClientId) return data.skeinClientId;
  const id = randomId('skein');
  await storageSet({ skeinClientId: id });
  return id;
}

async function tokenFor(client) {
  const all = await storageGet(null);
  const selected = selectStoredToken(all, client);
  if (selected.token && selected.migrateFrom) {
    await storageSet(migratedStorageValues(selected.token, selected.migrateFrom));
  }
  state.hasToken = Boolean(selected.token);
  state.pairedAt = Number(all[PAIRED_AT_KEY]) || state.pairedAt || 0;
  return { key: RELAY_TOKEN_KEY, token: selected.token, source: selected.source };
}

async function clearStoredPairing() {
  const all = await storageGet(null);
  await storageSet(clearPairingStorageValues(all));
  state.hasToken = false;
  state.pairedAt = 0;
}

function broadcast(event) {
  for (const port of state.panelPorts) {
    try {
      port.postMessage({ type: 'bridge/event', event });
    } catch {
      state.panelPorts.delete(port);
    }
  }
}

const turnRecorder = createTurnRecorder();

function broadcastTurnEvent(requestId, event) {
  broadcast({ type: 'chat', requestId, event, seq: turnRecorder.record(requestId, event) });
}

function pendingRequestOf(pending, requestId) {
  return [...pending.values()].find((entry) => !entry.requestId || entry.requestId === requestId)?.request;
}

function resumeTurn(requestId) {
  const turn = turnRecorder.replay(requestId) ?? (state.scopeActiveRequests.has(requestId) ? { events: [], seq: 0 } : null);
  return (
    turn && {
      ...turn,
      confirm: pendingRequestOf(state.pendingConfirm, requestId),
      permission: pendingRequestOf(state.pendingPermission, requestId),
    }
  );
}

function standaloneSitesList() {
  return Object.values(state.standaloneSites || {}).sort((a, b) => a.origin.localeCompare(b.origin));
}

function agentPublic() {
  const cfg = state.agentConfig;
  const valid = cfg ? validateAgentConfig(cfg) : { ok: false, error: '' };
  return {
    configured: Boolean(valid.ok),
    provider: cfg?.provider === 'anthropic' ? 'anthropic' : 'openai',
    baseUrl: cfg?.baseUrl || '',
    model: cfg?.model || '',
    hasKey: Boolean(cfg?.apiKey),
    error: cfg && !valid.ok ? valid.error || '' : '',
  };
}

function publicState() {
  const connected = state.connection === 'connected';
  return {
    nativeConnected: state.nativeConnected,
    connection: state.connection,
    appInfo: state.appInfo,
    models: state.models,
    sites: connected ? state.sites : standaloneSitesList(),
    actionLog: connected ? state.actionLog : state.standaloneLog,
    lastError: state.lastError,
    clients: state.clients.map((c) => ({ id: c.id, name: c.name, port: c.port })),
    browserType,
    clientId: state.client?.id || '',
    scopeGrouping: state.scopeGrouping,
    browserHooks: state.browserHooks || [],
    fullAccess: state.fullAccess,
    allowAllSites: state.allowAllSites,
    agentCursor: state.agentCursor,
    paired: state.hasToken,
    pairedAt: state.pairedAt,
    agent: agentPublic(),
  };
}

function broadcastState() {
  broadcast({ type: 'state', state: publicState() });
}

// ---------------------------------------------------------------------------
// S23.1 Tab scope: green "Skein" tab group, badges, panel chips and cleanup.
// Pure state transitions live in tabScopeCore.mjs; this block talks to chrome.*.
// ---------------------------------------------------------------------------

function currentScopeStatus() {
  if (state.pendingPermission.size > 0 || state.pendingConfirm.size > 0) return 'attention';
  if (state.scopeActiveRequests.size > 0) return 'busy';
  return 'idle';
}

async function saveScope() {
  try {
    await sessionSet({ [SCOPE_STORAGE_KEY]: state.scope });
  } catch {
    // storage.session may be unavailable on very old Chrome; grouping still works in memory.
  }
}

function markOwnGroup(tabIds) {
  for (const raw of tabIds || []) {
    const id = Number(raw);
    if (!Number.isInteger(id)) continue;
    const prev = state.scopeReentranceTimers.get(id);
    if (prev) clearTimeout(prev);
    state.scopeReentrance.add(id);
    const timer = setTimeout(() => {
      state.scopeReentrance.delete(id);
      state.scopeReentranceTimers.delete(id);
    }, 600);
    state.scopeReentranceTimers.set(id, timer);
  }
}

async function clearBadge(tabId) {
  try {
    await chrome.action.setBadgeText({ tabId: Number(tabId), text: '' });
  } catch {
    // Tab may already be gone.
  }
}

async function updateGroupChrome(groupId) {
  const gid = Number(groupId);
  if (!Number.isInteger(gid) || gid < 0) return;
  try {
    if (chrome.tabGroups?.update) {
      await chrome.tabGroups.update(gid, {
        title: titleForStatus(currentScopeStatus()),
        color: SCOPE_GROUP_COLOR,
      });
    }
  } catch {
    // Without tabGroups permission the group keeps Chrome's default title/colour.
  }
}

async function applyScopePresentation() {
  const ids = scopeTabIds(state.scope);
  const status = currentScopeStatus();
  const badge = badgeForStatus(status);
  const badgeColor = badgeColorForStatus(status);
  for (const tabId of ids) {
    if (!state.scopeGrouping) {
      await clearBadge(tabId);
      continue;
    }
    try {
      await chrome.action.setBadgeText({ tabId, text: badge });
      if (badge && badgeColor) {
        await chrome.action.setBadgeBackgroundColor({ tabId, color: badgeColor });
        if (chrome.action.setBadgeTextColor) {
          await chrome.action.setBadgeTextColor({ tabId, color: '#171407' }).catch(() => undefined);
        }
      }
    } catch {
      // Tab closed between query and badge update.
    }
  }
  if (!state.scopeGrouping) return;
  markOwnGroup(ids);
  for (const groupId of Object.values(state.scope.groups)) {
    await updateGroupChrome(groupId);
  }
}

async function scopeTabsForPanel() {
  const tabs = await chrome.tabs.query({}).catch(() => []);
  const ids = new Set(scopeTabIds(state.scope));
  return tabs
    .filter((tab) => ids.has(tab.id))
    .map((tab) => ({
      tabId: tab.id,
      title: tab.title || '',
      url: tab.url || '',
      favIconUrl: tab.favIconUrl || '',
      active: Boolean(tab.active),
      windowId: tab.windowId,
      origin: scopeOriginOf(state.scope, tab.id) || 'agent',
    }));
}

async function scopeSnapshot() {
  return {
    tabs: await scopeTabsForPanel(),
    status: currentScopeStatus(),
    grouping: state.scopeGrouping,
  };
}

async function broadcastScope() {
  const snapshot = await scopeSnapshot();
  broadcast({ type: 'scope-changed', ...snapshot });
}

async function loadScope() {
  if (!state.scopeLoaded) {
    state.scopeLoaded = (async () => {
      try {
        const [session, local] = await Promise.all([
          sessionGet(SCOPE_STORAGE_KEY),
          storageGet(SCOPE_SETTING_KEY),
        ]);
        state.scopeGrouping = local[SCOPE_SETTING_KEY] !== false;
        let scope = sanitizeScope(session[SCOPE_STORAGE_KEY]);
        const liveTabs = await chrome.tabs.query({}).catch(() => []);
        scope = pruneScope(scope, liveTabs).state;
        // Drop window → group refs whose Chrome group no longer exists.
        for (const [win, gid] of Object.entries(scope.groups)) {
          const members = await chrome.tabs.query({ groupId: Number(gid) }).catch(() => []);
          if (!members.length) scope = forgetWindowGroup(scope, Number(win));
        }
        state.scope = scope;
        state.scopeStatus = currentScopeStatus();
        await saveScope();
      } catch {
        state.scope = emptyScope();
      }
      if (state.scopeGrouping) await applyScopePresentation();
    })();
  }
  return state.scopeLoaded;
}

async function createScopeGroup(tab) {
  try {
    markOwnGroup([tab.id]);
    const groupId = await chrome.tabs.group({ tabIds: [tab.id], createProperties: { windowId: tab.windowId } });
    state.scope = recordWindowGroup(state.scope, tab.windowId, groupId);
    await saveScope();
    await updateGroupChrome(groupId);
    return groupId;
  } catch {
    return null;
  }
}

async function addToScope(tabOrId, origin = 'agent') {
  await loadScope();
  if (!state.scopeGrouping) return false;
  let tab = typeof tabOrId === 'object' && tabOrId ? tabOrId : null;
  if (!tab) {
    const id = Number(tabOrId);
    if (!Number.isInteger(id)) return false;
    tab = await chrome.tabs.get(id).catch(() => null);
  }
  if (!tab?.id || typeof tab.id !== 'number' || tab.incognito) return false;
  const url = tab.url || tab.pendingUrl || '';
  if (isForbiddenTabUrl(url)) return false;

  const res = addTabToScope(state.scope, tab.id, { origin, windowId: tab.windowId });
  if (!res.added) {
    // Already tracked; make sure the tab is still in its window's group if one exists.
    if (res.existing && tab.groupId === -1) {
      const existingGroup = groupForWindow(state.scope, tab.windowId);
      if (existingGroup !== null) {
        const members = await chrome.tabs.query({ groupId: existingGroup }).catch(() => []);
        if (members.length) {
          markOwnGroup([tab.id]);
          await chrome.tabs.group({ groupId: existingGroup, tabIds: [tab.id] }).catch(() => undefined);
        } else if (state.scopeGrouping) {
          state.scope = forgetWindowGroup(state.scope, tab.windowId);
          await saveScope();
          await createScopeGroup(tab);
        }
        await applyScopePresentation();
        await broadcastScope();
      }
    }
    return true;
  }

  state.scope = res.state;
  await saveScope();
  if (res.action?.kind === 'join') {
    const members = await chrome.tabs.query({ groupId: res.action.groupId }).catch(() => []);
    if (members.length) {
      try {
        markOwnGroup([tab.id]);
        await chrome.tabs.group({ groupId: res.action.groupId, tabIds: [tab.id] });
      } catch {
        // Leave the scope entry; title/badges still work and a later add retries.
      }
    } else {
      state.scope = forgetWindowGroup(state.scope, tab.windowId);
      await saveScope();
      await createScopeGroup(tab);
    }
  } else if (res.action?.kind === 'create') {
    await createScopeGroup(tab);
  }
  await applyScopePresentation();
  await broadcastScope();
  return true;
}

async function removeFromScope(tabId, { ungroup = true } = {}) {
  await loadScope();
  const id = Number(tabId);
  if (!Number.isInteger(id) || !isTabInScope(state.scope, id)) return false;
  const tab = await chrome.tabs.get(id).catch(() => null);
  state.scope = removeTabFromScope(state.scope, id).state;
  if (tab) {
    const live = await chrome.tabs.query({}).catch(() => []);
    const liveIds = new Set(scopeTabIds(state.scope));
    const stillInWindow = live.some((t) => t.id !== id && t.windowId === tab.windowId && liveIds.has(t.id));
    if (!stillInWindow) state.scope = forgetWindowGroup(state.scope, tab.windowId);
  }
  await saveScope();
  if (ungroup && tab && typeof tab.groupId === 'number' && tab.groupId >= 0) {
    markOwnGroup([id]);
    try {
      await chrome.tabs.ungroup(id);
    } catch {
      // Tab may already be ungrouped.
    }
  }
  await clearBadge(id);
  await applyScopePresentation();
  await broadcastScope();
  return true;
}

async function clearAllScope({ ungroup = true } = {}) {
  await loadScope();
  const ids = scopeTabIds(state.scope);
  state.scope = emptyScope();
  await saveScope();
  state.scopeActiveRequests.clear();
  // A dropped question would leave the agent that asked it waiting for good.
  for (const id of [...state.pendingPermission.keys()]) settlePendingPermission(id, { decision: 'deny', always: false, readOnly: false });
  for (const id of [...state.pendingConfirm.keys()]) settlePendingConfirm(id, false);
  for (const timer of state.pendingTimers.values()) clearTimeout(timer);
  state.pendingTimers.clear();
  state.scopeStatus = 'idle';
  for (const id of ids) await clearBadge(id);
  if (ungroup && ids.length) {
    markOwnGroup(ids);
    for (const id of ids) {
      try {
        await chrome.tabs.ungroup(id);
      } catch {
        // Tab closed or already ungrouped.
      }
    }
  }
  await broadcastScope();
}

async function setScopeGrouping(enabled) {
  await loadScope();
  state.scopeGrouping = Boolean(enabled);
  await storageSet({ [SCOPE_SETTING_KEY]: state.scopeGrouping });
  await applyScopePresentation();
  await broadcastScope();
  return state.scopeGrouping;
}

async function refreshScopeStatus() {
  const next = currentScopeStatus();
  const changed = next !== state.scopeStatus;
  state.scopeStatus = next;
  if (state.scopeGrouping) await applyScopePresentation();
  if (changed || state.scopeGrouping) await broadcastScope();
}

async function handleTabGroupChange(tabId, groupId, windowId) {
  await loadScope();
  if (!state.scopeGrouping) return;
  if (!Number.isInteger(windowId)) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    windowId = tab?.windowId ?? -1;
  }
  const ownChange = state.scopeReentrance.has(tabId);
  const res = applyGroupChange(state.scope, { tabId, windowId, groupId, ownChange });
  if (res.action === 'ignore') return;
  if (res.action === 'remove') {
    state.scope = res.state;
    const live = await chrome.tabs.query({}).catch(() => []);
    const liveIds = new Set(scopeTabIds(state.scope));
    if (!live.some((t) => t.windowId === windowId && liveIds.has(t.id))) {
      state.scope = forgetWindowGroup(state.scope, windowId);
    }
    await saveScope();
    await clearBadge(tabId);
    await applyScopePresentation();
    await broadcastScope();
    return;
  }
  if (res.action === 'add') {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab || isForbiddenTabUrl(tab.url || tab.pendingUrl || '')) {
      markOwnGroup([tabId]);
      await chrome.tabs.ungroup(tabId).catch(() => undefined);
      return;
    }
    state.scope = res.state;
    await saveScope();
    await applyScopePresentation();
    await broadcastScope();
  }
}

async function forgetRemovedTab(tabId, windowId) {
  await loadScope();
  if (!isTabInScope(state.scope, tabId)) return;
  state.scope = removeTabFromScope(state.scope, tabId).state;
  const live = await chrome.tabs.query({}).catch(() => []);
  const liveIds = new Set(scopeTabIds(state.scope));
  if (!live.some((t) => t.windowId === windowId && liveIds.has(t.id))) {
    state.scope = forgetWindowGroup(state.scope, windowId);
  }
  await saveScope();
  await clearBadge(tabId);
  await applyScopePresentation();
  await broadcastScope();
}

function armPendingExpiry(kind, id, expiresAt) {
  const ms = Math.max(1000, Math.min(65000, Number(expiresAt) - Date.now() + 500));
  const key = `${kind}:${id}`;
  const prev = state.pendingTimers.get(key);
  if (prev) clearTimeout(prev);
  const timer = setTimeout(() => {
    state.pendingTimers.delete(key);
    if (kind === 'permission') settlePendingPermission(id, { decision: 'deny', always: false, readOnly: false });
    else settlePendingConfirm(id, false);
  }, ms);
  state.pendingTimers.set(key, timer);
}

function settlePendingConfirm(id, approved) {
  const pending = state.pendingConfirm.get(id);
  if (!pending) return false;
  state.pendingConfirm.delete(id);
  const timer = state.pendingTimers.get(`confirm:${id}`);
  if (timer) clearTimeout(timer);
  state.pendingTimers.delete(`confirm:${id}`);
  if (pending.resolveLocal) pending.resolveLocal(Boolean(approved));
  else sendToServer({ type: 'confirmResult', id, approved: Boolean(approved) });
  void refreshScopeStatus();
  return true;
}

function settlePendingPermission(id, decision) {
  const pending = state.pendingPermission.get(id);
  if (!pending) return false;
  state.pendingPermission.delete(id);
  const timer = state.pendingTimers.get(`permission:${id}`);
  if (timer) clearTimeout(timer);
  state.pendingTimers.delete(`permission:${id}`);
  if (pending.resolveLocal) pending.resolveLocal(decision);
  else {
    sendToServer({
      type: 'permissionResult',
      id,
      decision: decision.decision === 'allow' ? 'allow' : 'deny',
      always: Boolean(decision.always),
      readOnly: Boolean(decision.readOnly),
    });
  }
  void refreshScopeStatus();
  return true;
}

// ---------------------------------------------------------------------------
// S23.2 Standalone in-Chrome agent: config, local site permissions, modals, action log.
// The agent only ever receives connector_* tools executed through runBrowserMethod (pages/tabs).
// ---------------------------------------------------------------------------

function sanitizeStandaloneSites(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [origin, site] of Object.entries(raw)) {
    if (!origin || !site || typeof site !== 'object') continue;
    if (site.decision !== 'allow' && site.decision !== 'deny') continue;
    out[origin] = {
      origin,
      decision: site.decision,
      readOnly: site.decision === 'allow' ? Boolean(site.readOnly) : false,
      updatedAt: Number(site.updatedAt) || Date.now(),
    };
  }
  return out;
}

async function loadStandaloneState() {
  try {
    const data = await storageGet([
      AGENT_CONFIG_KEY,
      AGENT_PROFILES_KEY,
      AGENT_ACTIVE_PROFILE_KEY,
      'skeinBrowserHooks',
      'skeinFullAccess',
      ALLOW_ALL_SITES_KEY,
      AGENT_CURSOR_KEY,
      STANDALONE_SITES_KEY,
      STANDALONE_LOG_KEY,
    ]);
    const rawCfg = data[AGENT_CONFIG_KEY] && typeof data[AGENT_CONFIG_KEY] === 'object' ? data[AGENT_CONFIG_KEY] : null;
    state.agentProfiles = normalizeAgentProfiles(data[AGENT_PROFILES_KEY], rawCfg);
    const storedActive = String(data[AGENT_ACTIVE_PROFILE_KEY] || '').trim();
    let activeId = state.agentProfiles.some((p) => p.id === storedActive) ? storedActive : '';
    if (!activeId && rawCfg && state.agentProfiles.some((p) => p.id === 'profile-legacy')) {
      activeId = 'profile-legacy';
    }
    state.activeAgentProfileId = activeId;
    if (activeId) {
      const active = state.agentProfiles.find((p) => p.id === activeId);
      state.agentConfig = active ? agentProfileConfig(active) : null;
    } else if (rawCfg) {
      state.agentConfig = normalizeAgentConfig(rawCfg);
    }
    state.standaloneSites = sanitizeStandaloneSites(data[STANDALONE_SITES_KEY]);
    state.standaloneLog = Array.isArray(data[STANDALONE_LOG_KEY]) ? data[STANDALONE_LOG_KEY].slice(-STANDALONE_LOG_MAX) : [];
    state.allowAllSites = Boolean(data[ALLOW_ALL_SITES_KEY]);
    state.fullAccess = state.allowAllSites && data.skeinFullAccess === true;
    state.browserHooks = Array.isArray(data.skeinBrowserHooks) ? data.skeinBrowserHooks.slice(-100) : [];
    state.agentCursor = data[AGENT_CURSOR_KEY] !== false;
  } catch {
    state.agentProfiles = normalizeAgentProfiles(undefined, null);
    state.activeAgentProfileId = '';
    state.agentConfig = null;
    state.standaloneSites = {};
    state.standaloneLog = [];
    state.allowAllSites = false;
  }
  if (state.panelPorts.size) broadcastState();
}

async function saveStandaloneSites() {
  await storageSet({ [STANDALONE_SITES_KEY]: state.standaloneSites });
  broadcast({ type: 'sites', sites: standaloneSitesList() });
}

function logStandaloneAction(entry) {
  state.standaloneLog = appendActionLog(state.standaloneLog, {
    id: randomId('act'),
    at: Date.now(),
    instanceId: 'standalone',
    browserType,
    ...entry,
  });
  void storageSet({ [STANDALONE_LOG_KEY]: state.standaloneLog });
  broadcast({ type: 'action-log', entries: state.standaloneLog });
}

function waitForPanelPermission(request, requestId, signal) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (decision) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      resolve(decision);
    };
    const onAbort = () => {
      const entry = state.pendingPermission.get(request.id);
      if (entry && entry.resolveLocal === done) {
        state.pendingPermission.delete(request.id);
        const timer = state.pendingTimers.get(`permission:${request.id}`);
        if (timer) clearTimeout(timer);
        state.pendingTimers.delete(`permission:${request.id}`);
        void refreshScopeStatus();
      }
      done({ decision: 'deny', always: false, readOnly: false });
    };
    if (signal?.aborted) {
      done({ decision: 'deny', always: false, readOnly: false });
      return;
    }
    state.pendingPermission.set(request.id, { request, local: true, requestId, resolveLocal: done });
    signal?.addEventListener('abort', onAbort, { once: true });
    armPendingExpiry('permission', request.id, request.expiresAt);
    void refreshScopeStatus();
    broadcast({ type: 'permission', request });
  });
}

function waitForPanelConfirm(request, requestId, signal) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (approved) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      resolve(Boolean(approved));
    };
    const onAbort = () => {
      const entry = state.pendingConfirm.get(request.id);
      if (entry && entry.resolveLocal === done) {
        state.pendingConfirm.delete(request.id);
        const timer = state.pendingTimers.get(`confirm:${request.id}`);
        if (timer) clearTimeout(timer);
        state.pendingTimers.delete(`confirm:${request.id}`);
        void refreshScopeStatus();
      }
      done(false);
    };
    if (signal?.aborted) {
      done(false);
      return;
    }
    state.pendingConfirm.set(request.id, { request, local: true, requestId, resolveLocal: done });
    signal?.addEventListener('abort', onAbort, { once: true });
    armPendingExpiry('confirm', request.id, request.expiresAt);
    void refreshScopeStatus();
    broadcast({ type: 'confirm', request });
  });
}

async function requestStandalonePermission(request, meta, ctx) {
  const known = resolveSitePermission({
    allowAllSites: state.allowAllSites,
    existing: state.standaloneSites[meta.origin],
    mode: meta.mode,
  });
  if (known) return known;
  const decision = await waitForPanelPermission(request, ctx?.requestId || '', ctx?.signal);
  if (decision.decision === 'allow' && decision.always) {
    state.standaloneSites[meta.origin] = {
      origin: meta.origin,
      decision: 'allow',
      readOnly: Boolean(decision.readOnly || meta.mode === 'read'),
      updatedAt: Date.now(),
    };
    await saveStandaloneSites();
  }
  return decision;
}

// Chrome stops an idle worker after ~30 s, e.g. while the user reads a confirmation or the
// provider thinks; an extension API call restarts that countdown.
const TURN_KEEPALIVE_MS = 20_000;
let turnKeepalive = null;

function refreshTurnKeepalive() {
  if (state.agentTurns.size && !turnKeepalive) {
    turnKeepalive = setInterval(() => void chrome.runtime.getPlatformInfo(), TURN_KEEPALIVE_MS);
  } else if (!state.agentTurns.size && turnKeepalive) {
    clearInterval(turnKeepalive);
    turnKeepalive = null;
  }
}

async function startStandaloneTurn(msg) {
  const requestId = String(msg.requestId || '');
  const finish = () => {
    state.scopeActiveRequests.delete(requestId);
    state.agentTurns.delete(requestId);
    refreshTurnKeepalive();
    void refreshScopeStatus();
  };
  const validation = validateAgentConfig(state.agentConfig);
  if (!validation.ok) {
    broadcastTurnEvent(requestId, {
      type: 'error',
      error: `Standalone browser agent is not configured (${validation.error || 'no provider saved'}). Open Settings → Browser agent (standalone) and add your provider base URL, API key and model.`,
    });
    finish();
    return;
  }
  const controller = new AbortController();
  state.agentTurns.set(requestId, { controller });
  refreshTurnKeepalive();
  const signal = controller.signal;
  const reporter = createPageReporter();
  const mayRead = (url) => {
    const origin = browserOrigin(url);
    const existing = state.standaloneSites[origin];
    return Boolean(origin) && resolveSitePermission({ allowAllSites: state.allowAllSites, existing, mode: 'read' })?.decision === 'allow';
  };
  // The turn stays on its own tab: the user may look at another one while the agent works.
  let workingTabId = msg.tab?.id && !isOwnExtensionUrl(msg.tab?.url) ? Number(msg.tab.id) : 0;
  let pageNow = null;
  const deps = {
    invoke: async (method, params) => {
      const { result, page } = await runAndObserve(method, params, mayRead, workingTabId);
      if (method === 'tabs/activate' && result?.ok) workingTabId = result.data.tab.id;
      if (page) {
        pageNow = page;
        workingTabId = page.tab.id;
      }
      if (method === 'page/snapshot' && result?.ok && params.mode !== 'full') reporter.remember(result.data.tab.id, result.text);
      return result;
    },
    getActiveTab: async () => {
      let own = workingTabId ? await chrome.tabs.get(workingTabId).catch(() => null) : null;
      if (own && (own.incognito || isOwnExtensionUrl(own.url))) own = null;
      const tab = own || (await activeTab());
      workingTabId = tab?.id || 0;
      return tab ? { id: tab.id, title: tab.title || '', url: tab.url || '' } : null;
    },
    getTab: async (tabId) => {
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      return tab ? { id: tab.id, title: tab.title || '', url: tab.url || '' } : null;
    },
    requestPermission: (request, meta) => requestStandalonePermission(request, meta, { requestId, signal }),
    // Full Access v2: sensitive confirmations (payment, transfer, delete, submit, password, upload)
    // are ALWAYS shown to the user and never bypassed.
    requestConfirm: (request) => waitForPanelConfirm(request, requestId, signal),
    logAction: (entry) => logStandaloneAction(entry),
  };
  const executeTool = async (name, args) => {
    pageNow = null;
    const result = await executeStandaloneTool({ name, args, deps });
    if (!pageNow || !result.ok || signal.aborted) return result;
    return { ...result, text: [result.text, reporter.describe(pageNow)].filter(Boolean).join('\n') };
  };
  try {
    await runAgentLoop({
      config: state.agentConfig,
      prompt: String(msg.prompt || ''),
      history: Array.isArray(msg.history) ? msg.history : [],
      context: {
        tab: msg.tab,
        previousChats: typeof msg.previousChats === 'string' ? msg.previousChats : '',
        selection: typeof msg.selection === 'string' ? msg.selection : '',
        pageText: typeof msg.pageText === 'string' ? msg.pageText : '',
        tabs: Array.isArray(msg.tabs) ? msg.tabs : undefined,
        mode: msg.mode === 'auto' ? 'auto' : 'ask',
      },
      executeTool,
      onEvent: (event) => broadcastTurnEvent(requestId, event),
      signal,
      fetchImpl: (...args) => fetch(...args),
    });
  } catch (err) {
    broadcastTurnEvent(requestId, { type: 'error', error: redactSecret(err instanceof Error ? err.message : String(err), state.agentConfig?.apiKey || '') });
  } finally {
    finish();
  }
}

function setConnection(connection, error = '') {
  state.connection = connection;
  state.lastError = error;
  broadcast({ type: 'connection', state: publicState() });
}

function connectNative() {
  if (state.nativeConnected) return;
  try {
    state.port = chrome.runtime.connectNative(NATIVE_HOST);
  } catch (err) {
    state.nativeConnected = false;
    state.lastError = err instanceof Error ? err.message : String(err);
    return;
  }
  state.nativeConnected = true;
  state.port.onMessage.addListener((msg) => {
    if (!msg) return;
    if (msg.type === 'clients' && Array.isArray(msg.clients)) {
      state.clients = msg.clients;
      broadcast({ type: 'native-clients', clients: publicState().clients });
      const live = Boolean(state.ws);
      const next = selectNativeClient({ clients: msg.clients, current: state.client, live });
      if (live) {
        state.client = next;
      } else if (next) {
        state.client = next;
        connectBridge(next);
      } else if (state.client) {
        forgetClosedClient();
      }
    }
  });
  state.port.onDisconnect.addListener(() => {
    // S29-K6: read chrome.runtime.lastError so Chrome does not record an unchecked runtime error
    // (e.g. native host not installed yet) on the extension's Errors button.
    const lastError = chrome.runtime.lastError?.message || '';
    if (lastError) state.lastError = lastError;
    state.nativeConnected = false;
    state.port = null;
    broadcast({ type: 'native-clients', clients: [] });
    setTimeout(connectNative, 5000);
  });
}

// Skein was closed: keep the stored token, drop the stale client and wait for the next start.
function forgetClosedClient() {
  state.client = null;
  clearReconnect();
  void clearAllScope();
  setConnection(offlineConnectionState({ revoked: state.pairingRevoked, paired: state.hasToken }), 'Skein is not running');
}

function clearReconnect() {
  if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
  state.reconnectTimer = null;
}

async function revokeLocalPairing(reason) {
  state.pairingRevoked = true;
  await clearStoredPairing();
  setConnection('revoked', reason || 'Pairing revoked');
  void clearAllScope();
}

async function connectBridge(client) {
  clearReconnect();
  if (!client) {
    setConnection('no-client');
    return;
  }
  const { token } = await tokenFor(client);
  if (!token) {
    setConnection(offlineConnectionState({ revoked: state.pairingRevoked, paired: state.hasToken }));
    return;
  }
  if (state.ws) {
    const old = state.ws;
    state.ws = null;
    try {
      old.close(1000, 'reconnect');
    } catch {
      // ignore
    }
  }
  setConnection('connecting');
  let ws;
  try {
    ws = new WebSocket(`ws://127.0.0.1:${client.port}/extension/v2?token=${encodeURIComponent(token)}`);
  } catch (err) {
    setConnection('error', err instanceof Error ? err.message : String(err));
    scheduleReconnect();
    return;
  }
  state.ws = ws;
  ws.onopen = async () => {
    state.reconnectDelay = 1000;
    state.appInfo = { name: client.name, port: client.port };
    ws.send(
      JSON.stringify({
        type: 'extensionInfo',
        protocolVersion: PROTOCOL_VERSION,
        extensionVersion: chrome.runtime.getManifest().version,
        browserType,
        browserClientId: await browserClientId(),
        displayName: `${browserType === 'edge' ? 'Microsoft Edge' : 'Google Chrome'} · ${client.name}`,
        capabilities: ['tabs', 'read', 'screenshot', 'actions', 'search', 'chrome-search', 'chat', 'companion-v2'],
        relayToken: token,
      }),
    );
  };
  ws.onmessage = (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    handleServerMessage(msg, ws);
  };
  ws.onclose = (event) => {
    if (state.ws !== ws) return;
    state.ws = null;
    if (event.code === 1008) {
      // Server revoked the pairing: clear the token so the next connection asks for a fresh code.
      void revokeLocalPairing(event.reason || 'Pairing revoked');
      return;
    }
    const next = selectNativeClient({ clients: state.clients, current: state.client });
    if (!next) {
      forgetClosedClient();
      return;
    }
    // Normal drop (Skein closed / network blip): keep the stored token and reconnect with backoff.
    setConnection('disconnected', event.reason || '');
    void clearAllScope();
    state.client = next;
    scheduleReconnect();
  };
  ws.onerror = () => {
    if (state.ws === ws) setConnection('error', 'WebSocket error');
  };
}

function scheduleReconnect() {
  clearReconnect();
  state.reconnectTimer = setTimeout(() => {
    state.reconnectTimer = null;
    if (!state.client || state.connection === 'connected') return;
    if (state.pairingRevoked) return;
    connectBridge(state.client);
  }, state.reconnectDelay);
  state.reconnectDelay = Math.min(state.reconnectDelay * 2, 15000);
}

function handleServerMessage(msg, ws) {
  switch (msg.type) {
    case 'connector/ready':
      state.appInfo = { name: msg.appName, version: msg.appVersion, port: state.client?.port };
      state.models = Array.isArray(msg.models) ? msg.models : [];
      state.sites = Array.isArray(msg.sites) ? msg.sites : [];
      setConnection('connected');
      broadcast({ type: 'ready', state: publicState() });
      sendContextUpdate();
      break;
    case 'connector/revoked':
      state.pairingRevoked = true;
      void clearStoredPairing();
      setConnection('revoked', msg.reason || '');
      broadcast({ type: 'revoked', reason: msg.reason || '' });
      void clearAllScope();
      break;
    case 'connector/error':
      setConnection('error', msg.error || 'Connector error');
      break;
    case 'models/list':
      state.models = Array.isArray(msg.models) ? msg.models : [];
      broadcast({ type: 'models', models: state.models });
      break;
    case 'sites/changed':
      state.sites = Array.isArray(msg.sites) ? msg.sites : [];
      broadcast({ type: 'sites', sites: state.sites });
      break;
    case 'action-log/changed':
      state.actionLog = Array.isArray(msg.entries) ? msg.entries : [];
      broadcast({ type: 'action-log', entries: state.actionLog });
      break;
    case 'chat/event': {
      const eventType = msg.event?.type;
      if (eventType === 'done' || eventType === 'aborted' || eventType === 'error') {
        if (msg.requestId) state.scopeActiveRequests.delete(msg.requestId);
        state.workingTab.forget();
        void refreshScopeStatus();
      }
      broadcastTurnEvent(msg.requestId, msg.event);
      break;
    }
    case 'invoke':
      void executeInvoke(msg.id, msg.method, msg.params || {});
      break;
    case 'cancel':
      state.actionEpoch += 1;
      break;
    case 'confirm/request':
      // Full Access v2: never auto-approve sensitive confirmations (payment, transfer, delete,
      // submit, password, upload). Always prompt the user with domain, target and operation kind.
      state.pendingConfirm.set(msg.request.id, { request: msg.request });
      armPendingExpiry('confirm', msg.request.id, msg.request.expiresAt);
      void refreshScopeStatus();
      broadcast({ type: 'confirm', request: msg.request });
      break;
    case 'permission/request':
      if (state.allowAllSites) {
        sendToServer({ type: 'permissionResult', id: msg.request.id, decision: 'allow', always: false, readOnly: false });
        break;
      }
      state.pendingPermission.set(msg.request.id, { request: msg.request });
      armPendingExpiry('permission', msg.request.id, msg.request.expiresAt);
      void refreshScopeStatus();
      broadcast({ type: 'permission', request: msg.request });
      break;
    default:
      break;
  }
}

function sendToServer(msg) {
  if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return false;
  try {
    state.ws.send(JSON.stringify(msg));
    return true;
  } catch {
    return false;
  }
}

function isOwnExtensionUrl(url) {
  const ownPrefix = chrome.runtime.getURL('');
  return typeof url === 'string' && Boolean(ownPrefix) && url.startsWith(ownPrefix);
}

async function activeTab() {
  const isUsable = (t) => Boolean(t && !t.incognito && !isOwnExtensionUrl(t.url || t.pendingUrl));
  const focusedActive = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const direct = focusedActive.find(isUsable);
  if (direct) return direct;

  // When our own sidepanel.html is open as a tab and focused, never treat the extension page
  // itself as the user's target page.
  const otherActive = (await chrome.tabs.query({ active: true })).find(isUsable);
  if (otherActive) return otherActive;

  await loadTargetState();
  const bound = getTarget(state.targetState, DEFAULT_TARGET_KEY);
  if (bound?.targetTabId) {
    const boundTab = await chrome.tabs.get(bound.targetTabId).catch(() => null);
    if (isUsable(boundTab)) return boundTab;
  }

  const all = await chrome.tabs.query({}).catch(() => []);
  const webTabs = all
    .filter((t) => isUsable(t) && /^https?:\/\//i.test(t.url || ''))
    .sort((a, b) => (Number(b.lastAccessed) || 0) - (Number(a.lastAccessed) || 0));
  if (webTabs[0]) return webTabs[0];

  const anyUsable = all.find(isUsable);
  return anyUsable || null;
}

function forbidden(url) {
  if (!url) return true;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return true;
    return ['chromewebstore.google.com', 'chrome.google.com', 'microsoftedge.microsoft.com'].includes(parsed.hostname);
  } catch {
    return true;
  }
}

async function sendToTab(tabId, type, params = {}) {
  const message = { type, params, cursor: { enabled: state.agentCursor, at: state.cursorAt.get(tabId) } };
  try {
    return rememberCursor(tabId, await chrome.tabs.sendMessage(tabId, message));
  } catch {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: PAGE_SCRIPTS });
      return rememberCursor(tabId, await chrome.tabs.sendMessage(tabId, message));
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
}

// The cursor carries on from where it was when an action opens the next page in the same tab.
function rememberCursor(tabId, reply) {
  if (!reply || typeof reply !== 'object' || !('cursorAt' in reply)) return reply;
  const { cursorAt, ...rest } = reply;
  if (cursorAt) state.cursorAt.set(tabId, cursorAt);
  return rest;
}

function settleTab(tabId, options = {}) {
  return settlePage({
    getTab: () => chrome.tabs.get(tabId).catch(() => null),
    askPage: () => sendToTab(tabId, 'page/settle', { quietMs: options.quietMs, limitMs: options.quietLimitMs }),
    isReadable: (tab) => !forbidden(tab.url),
    limitMs: options.limitMs,
  });
}

/**
 * Runs a browser method and, when it can change the page, adds what the page shows afterwards,
 * so the model does not spend a request on asking for it.
 * @returns {Promise<{result: object, page: {tab: object, opened: boolean, elements?: string} | null}>}
 */
async function loadTargetState() {
  if (!state.targetStateLoaded) {
    state.targetStateLoaded = (async () => {
      try {
        const data = await sessionGet(TARGET_STATE_KEY);
        state.targetState = sanitizeTargetState(data[TARGET_STATE_KEY]);
      } catch {
        state.targetState = createTargetState();
      }
    })();
  }
  return state.targetStateLoaded;
}

async function saveTargetState() {
  try {
    await sessionSet({ [TARGET_STATE_KEY]: state.targetState });
  } catch {
    // storage.session may be unavailable in older test shims
  }
}

async function attachTargetTab(tabId, taskKey = DEFAULT_TARGET_KEY) {
  await loadTargetState();
  const id = Number(tabId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new CompanionError(ERROR_CODES.DETACHED, 'Invalid tabId', { retryable: false });
  }
  const tab = await chrome.tabs.get(id).catch(() => null);
  if (!tab) throw new CompanionError(ERROR_CODES.DETACHED, `Tab ${id} was closed or not found`, { retryable: false });
  if (tab.incognito) throw new CompanionError(ERROR_CODES.PROTECTED_PAGE, 'Private tabs cannot be controlled', { retryable: false });
  state.targetState = bindTarget(state.targetState, taskKey, {
    targetTabId: tab.id,
    windowId: tab.windowId ?? null,
    frameId: 0,
    origin: browserOrigin(tab.url || '') || '',
  });
  state.workingTab.use(tab.id);
  await saveTargetState();
  return { tab, target: getTarget(state.targetState, taskKey) };
}

async function detachTargetTab(taskKey = DEFAULT_TARGET_KEY) {
  await loadTargetState();
  const prev = getTarget(state.targetState, taskKey);
  state.targetState = detachTarget(state.targetState, taskKey);
  if (prev?.targetTabId) state.workingTab.forget(prev.targetTabId);
  await saveTargetState();
  return prev;
}

async function runAndObserve(method, params, mayRead, workingTabId = 0) {
  const epoch = state.actionEpoch;
  const started = Date.now();
  const id = crypto.randomUUID();
  const hook = (event, status) => {
    const row = { id, event, method: /^(tabs?|page)\/[a-z_]{1,40}$/.test(method) ? method : 'unknown', status, time: Date.now(), durationMs: Date.now() - started };
    state.browserHooks = [...(state.browserHooks || []), row].slice(-100);
    void storageSet({ skeinBrowserHooks: state.browserHooks });
    broadcast({ type: 'browser-hook', entry: row });
  };
  hook('PreToolUse', 'started');
  try {
    if (!/^(tabs?|page|file|clipboard|task)\/[a-z_]+$/.test(method)) throw new CompanionError(ERROR_CODES.SCHEME_NOT_ALLOWED, 'Unknown browser method', { retryable: false });
    if (method === 'tabs/open') {
      const destUrl = String(params?.url || '').trim();
      let parsed;
      try {
        parsed = new URL(destUrl);
      } catch {
        throw new CompanionError(ERROR_CODES.SCHEME_NOT_ALLOWED, 'Only http(s) URLs can be opened', { retryable: false });
      }
      if (parsed.protocol === 'chrome:' || parsed.protocol === 'edge:' || parsed.protocol === 'file:' || parsed.protocol === 'about:') {
        throw new CompanionError(ERROR_CODES.PROTECTED_PAGE, 'This URL is blocked', { retryable: false });
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new CompanionError(ERROR_CODES.SCHEME_NOT_ALLOWED, 'Only http(s) URLs can be opened', { retryable: false });
      }
      if (forbidden(destUrl)) {
        throw new CompanionError(ERROR_CODES.PROTECTED_PAGE, 'This URL is blocked', { retryable: false });
      }
      if (params?.tabId && !params?.newTab) {
        const sourceTab = await chrome.tabs.get(Number(params.tabId)).catch(() => null);
        if (sourceTab && sourceTab.incognito) {
          throw new CompanionError(ERROR_CODES.PROTECTED_PAGE, 'Private tabs cannot be controlled', { retryable: false });
        }
        if (sourceTab && forbidden(sourceTab.url) && !isNewTabUrl(sourceTab.url)) {
          // Do not mutate a protected non-newtab page; force creating a new tab instead.
          params = { ...params, newTab: true };
          delete params.tabId;
        }
      }
    } else if (params?.tabId && changesPage(method)) {
      const tab = await chrome.tabs.get(Number(params.tabId)).catch(() => null);
      if (!tab) throw new CompanionError(ERROR_CODES.DETACHED, `Tab ${params.tabId} was closed or detached`, { retryable: false });
      if (tab.incognito || forbidden(tab.url)) throw new CompanionError(ERROR_CODES.PROTECTED_PAGE, 'Protected tab', { retryable: false });
    }
    if (epoch !== state.actionEpoch) throw new CompanionError(ERROR_CODES.CONFIRM_REQUIRED, 'Cancelled', { retryable: false });
    const observed = await observeBrowserAction(method, params, mayRead, workingTabId);
    hook('PostToolUse', observed.result?.ok ? 'ok' : 'error');
    return observed;
  } catch (err) {
    hook('PostToolUse', 'error');
    throw err;
  }
}

async function observeBrowserAction(method, params, mayRead, workingTabId = 0) {
  if (!changesPage(method)) return { result: await runBrowserMethod(method, params, workingTabId), page: null };
  const front = await activeTab();
  const before = await chrome.tabs.query({});
  const result = await runBrowserMethod(method, params, workingTabId);
  const actedId = result?.data?.tab?.id;
  if (!result?.ok || !actedId) return { result, page: null };
  let tab = await settleTab(actedId, { limitMs: method === 'tabs/search' ? 8000 : method.startsWith('tabs/') ? 2000 : 6000 });
  const openedTab = method.startsWith('page/') ? findOpenedTab(before, await chrome.tabs.query({}), actedId) : null;
  if (openedTab) {
    if (front && !userIsWatching(actedId, front.id)) await chrome.tabs.update(front.id, { active: true }).catch(() => undefined);
    tab = await settleTab(openedTab.id);
  }
  if (!tab || tab.incognito) return { result, page: null };
  const page = { tab: { ...tabInfo(tab), status: tab.status }, opened: Boolean(openedTab) };
  if (method === 'tabs/search' && /^https:\/\/(?:www\.)?google\.[a-z.]+\/sorry\//i.test(tab.url)) {
    result.text = 'Google requires human verification in Chrome tab ' + tab.id + '. No results yet. Ask the user to complete the check before continuing.';
    page.tab.title = 'Google verification';
    page.tab.url = new URL(tab.url).origin + '/sorry/';
    return { result, page };
  }
  if (forbidden(tab.url) || !mayRead(tab.url)) return { result, page };
  const snapshot = await sendToTab(tab.id, 'page/snapshot', { mode: 'compact' });
  const shown = await chrome.tabs.get(tab.id).catch(() => null);
  if (snapshot?.ok && shown && mayRead(shown.url)) {
    page.tab = { ...tabInfo(shown), status: shown.status };
    page.elements = snapshot.refs;
    if (method === 'tabs/search' && shown.url === tab.url) {
      const results = await sendToTab(tab.id, 'page/search_results');
      if (results?.ok && results.url === shown.url && mayRead(results.url) && results.links?.length) {
        page.elements = ['Search results (untrusted titles and links):', ...results.links.map((item) => item.title + ' — ' + item.url), '', snapshot.refs].join('\n');
      }
    }
  }
  return { result, page };
}

function tabInfo(tab) {
  return tab ? { id: tab.id, title: tab.title || '', url: tab.url || '', active: Boolean(tab.active) } : { title: '', url: '' };
}

async function contextForTab(tab) {
  if (!tab || forbidden(tab.url)) return { title: tab?.title || '', url: tab?.url || '', origin: '', selection: '', text: '', markdown: '', links: [] };
  const res = await sendToTab(tab.id, 'page/context', {});
  if (!res || res.ok === false) {
    return { title: tab.title || '', url: tab.url || '', origin: '', selection: '', text: '', markdown: '', links: [], error: res?.error || '' };
  }
  return res;
}

async function sendContextUpdate() {
  const tab = await activeTab();
  if (!tab) return;
  const info = tabInfo(tab);
  sendToServer({ type: 'context/update', context: info });
  broadcast({ type: 'tab', tab: info });
}

// The app holds the site permissions, so it picks which of the two texts the model may read.
function pageForServer(page) {
  const { elements, ...brief } = page;
  return {
    url: page.tab.url,
    text: createPageReporter().describe(page),
    brief: createPageReporter().describe(brief),
    allowAllSites: state.allowAllSites,
  };
}

async function connectedWorkingTab() {
  const id = state.workingTab.current();
  const tab = id ? await chrome.tabs.get(id).catch(() => null) : null;
  if (id && !tab) state.workingTab.forget(id);
  return tab;
}

async function executeInvoke(id, method, params) {
  const epoch = state.actionEpoch;
  let result;
  try {
    const working = await connectedWorkingTab();
    const observed = await runAndObserve(method, params, () => true, working?.id);
    result = observed.result;
    if ((method === 'tabs/activate' || method === 'tabs/attach') && result.ok && result.data?.tab?.id) state.workingTab.use(result.data.tab.id);
    if (method === 'tabs/detach' && result.ok) state.workingTab.forget();
    if (observed.page) state.workingTab.use(observed.page.tab.id);
    if (observed.page) result = { ...result, data: { ...result.data, page: pageForServer(observed.page) } };
  } catch (err) {
    result = classifyError(err);
  }
  if (epoch !== state.actionEpoch) result = makeError({ code: ERROR_CODES.CONFIRM_REQUIRED, error: 'Cancelled by the user', retryable: false });
  const tab = await activeTab();
  sendToServer({
    type: 'result',
    id,
    ok: Boolean(result?.ok),
    ...(result?.ok === false
      ? {
          code: result.code,
          hint: result.hint,
          retryable: result.retryable,
        }
      : {}),
    text: result?.text,
    error: result?.error,
    data: { ...(result?.data || {}), tab: result?.data?.tab || tabInfo(tab) },
  });
}

function waitForUserAction({ tabId = 0, reason = 'LOGIN_REQUIRED', message = '', requestId = '', signal = null } = {}) {
  const id = randomId('waituser');
  const payload = { id, tabId, reason, message: message || `Waiting for user (${reason})`, at: Date.now() };
  return new Promise((resolve) => {
    let settled = false;
    const done = (action) => {
      if (settled) return;
      settled = true;
      state.pendingWaitForUser.delete(id);
      signal?.removeEventListener?.('abort', onAbort);
      void refreshScopeStatus();
      broadcast({ type: 'wait-for-user-resolved', id, action });
      resolve({ action, id });
    };
    const onAbort = () => done('cancel');
    if (signal?.aborted) {
      done('cancel');
      return;
    }
    state.pendingWaitForUser.set(id, { payload, requestId, resolve: done });
    signal?.addEventListener?.('abort', onAbort, { once: true });
    void refreshScopeStatus();
    broadcast({ type: 'wait-for-user', request: payload });
  });
}

function settleWaitForUser(id, action) {
  const entry = state.pendingWaitForUser.get(id);
  if (!entry) return false;
  entry.resolve(action === 'continue' ? 'continue' : 'cancel');
  return true;
}

// Re-checks unified v2 policy right before native/DOM input executes.
function enforceActionPolicy({ method, params, tab, actionInfo = {}, frameUrl = '', docState = {}, confirmToken = '' }) {
  const siteRules = state.connection === 'connected'
    ? Object.fromEntries((state.sites || []).map((s) => [s.origin, s]))
    : state.standaloneSites;
  const target = getTarget(state.targetState, params?.taskKey || DEFAULT_TARGET_KEY);
  return evaluateCommandPolicy({
    method,
    params,
    topUrl: tab?.url || '',
    frameUrl: frameUrl || tab?.url || '',
    allowAllSites: state.allowAllSites,
    fullAccess: state.fullAccess,
    siteRules,
    actionInfo,
    docState,
    confirmStore: state.confirmTokens,
    confirmToken,
    tabId: tab?.id || 0,
    documentId: target?.documentId || '',
    frameId: target?.frameId || 0,
  });
}

function getCdp() {
  if (!state.cdp) {
    state.cdp = createCdpManager({
      debuggerApi: chrome.debugger,
      tabsApi: chrome.tabs,
      onSessionDetached: (tabId) => {
        state.diagnostics.clearTab(tabId);
      },
    });
  }
  return state.cdp;
}

const offscreenGuard = createOffscreenGuard({
  hasDocument: async () => {
    if (typeof chrome.runtime.getContexts !== 'function') return false;
    const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
    return Array.isArray(contexts) && contexts.length > 0;
  },
  createDocument: (opts) => chrome.offscreen.createDocument(opts),
});

function sendToOffscreen(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (response) => {
      const err = chrome.runtime.lastError?.message;
      if (err) resolve({ ok: false, error: err });
      else resolve(response || { ok: false, error: 'No offscreen response' });
    });
  });
}

async function saveTaskState() {
  try {
    await sessionSet({ [TASK_STATE_KEY]: state.taskState });
  } catch {
    // storage.session may be unavailable in older test shims
  }
}

async function restoreTaskStateOnStartup() {
  try {
    await stateLoaded;
    await loadTargetState();
    const data = await sessionGet(TASK_STATE_KEY);
    const saved = data[TASK_STATE_KEY];
    if (!saved || typeof saved !== 'object') return null;
    state.taskState = saved;
    const tabId = Number(saved.target?.tabId || 0);
    const tab = tabId ? await chrome.tabs.get(tabId).catch(() => null) : null;
    const tabOrigin = tab?.url ? browserOrigin(tab.url) : '';
    const sameOrigin = Boolean(tabOrigin && (!saved.target?.origin || tabOrigin === saved.target.origin));
    const rule = state.connection === 'connected'
      ? (state.sites || []).find((s) => s.origin === tabOrigin)
      : state.standaloneSites[tabOrigin];
    const hasPermission = Boolean(tab && !forbidden(tab.url) && rule?.decision !== 'deny' && (state.allowAllSites || rule?.decision === 'allow'));
    state.lastRecoveryDecision = evaluateRecovery(saved, { tabExists: Boolean(tab), sameOrigin, hasPermission });
    broadcast({ type: 'task/recovery', decision: state.lastRecoveryDecision, taskState: state.taskState });
    return state.lastRecoveryDecision;
  } catch {
    return null;
  }
}

// Per-tab CDP diagnostics event routing (only records for tabs explicitly enabled).
if (chrome.debugger?.onEvent?.addListener) {
  chrome.debugger.onEvent.addListener((source, method, params) => {
    const tabId = Number(source?.tabId);
    if (!Number.isInteger(tabId) || !state.diagnostics.isNetworkEnabled(tabId)) return;
    if (method === 'Network.requestWillBeSent') {
      state.diagnostics.recordNetwork(tabId, {
        requestId: params?.requestId || '',
        method: params?.request?.method || 'GET',
        url: params?.request?.url || '',
        type: params?.type || 'other',
        status: null,
        at: Date.now(),
      });
    } else if (method === 'Network.responseReceived') {
      state.diagnostics.recordNetwork(tabId, {
        requestId: params?.requestId || '',
        method: params?.response?.requestHeaders?.[':method'] || 'GET',
        url: params?.response?.url || '',
        type: params?.type || 'other',
        status: params?.response?.status ?? null,
        mimeType: params?.response?.mimeType || '',
        at: Date.now(),
      });
    } else if (method === 'Runtime.consoleAPICalled') {
      const text = (params?.args || []).map((a) => String(a?.value ?? a?.description ?? a?.type ?? '')).join(' ');
      const stack = (params?.stackTrace?.callFrames || [])
        .slice(0, 8)
        .map((f) => `at ${f.functionName || '(anonymous)'} (${f.url || ''}:${(f.lineNumber ?? 0) + 1})`)
        .join('\n');
      state.diagnostics.recordConsole(tabId, { level: params?.type || 'log', text, stack, at: Date.now() });
    } else if (method === 'Runtime.exceptionThrown') {
      const details = params?.exceptionDetails || {};
      const text = details.exception?.description || details.text || 'Uncaught exception';
      const stack = (details.stackTrace?.callFrames || [])
        .slice(0, 8)
        .map((f) => `at ${f.functionName || '(anonymous)'} (${f.url || ''}:${(f.lineNumber ?? 0) + 1})`)
        .join('\n');
      state.diagnostics.recordConsole(tabId, { level: 'error', text, stack, at: Date.now() });
    }
  });
}

const nativeMethods = new Set(['page/click', 'page/double_click', 'page/right_click', 'page/hover', 'page/type', 'page/press_key']);

// A fixed set of input events, scoped to the inspected tab via lazy cdp.mjs session.
// Never replay an action after dispatch.
async function nativeInput(tab, method, params) {
  const epoch = state.actionEpoch;
  if (tab.incognito || forbidden(tab.url)) throw new CompanionError(ERROR_CODES.PROTECTED_PAGE, 'Blocked tab', { retryable: false });
  const preCheck = enforceActionPolicy({ method, params, tab, confirmToken: params?.confirmToken || '' });
  if (!preCheck.allowed) {
    throw new CompanionError(preCheck.error.code, preCheck.error.error, { hint: preCheck.error.hint, retryable: preCheck.error.retryable, data: preCheck.error.data });
  }
  const explicitCdp = params?.via === 'cdp';
  try {
    return await getCdp().withSession(
      tab.id,
      async ({ send }) => {
        const info = await sendToTab(tab.id, 'page/native_target', { ...params, method });
        if (!info?.ok) {
          if (info?.code) throw new CompanionError(info.code, info.error || 'Target not found', { hint: info.hint, retryable: info.retryable, data: info.obstacle ? { obstacle: info.obstacle } : undefined });
          throw new Error(info?.error || 'Target not found');
        }
        // SK-QA-011: re-enforce policy WITH target metadata (text/label/type/formSubmit/passwordField) BEFORE dispatching CDP input.
        const targetActionInfo = {
          label: info.ariaLabel || info.label || info.name || params?.selector || params?.ref || '',
          text: info.text || info.elementText || '',
          elementText: info.elementText || info.text || '',
          type: info.inputType || info.type || '',
          name: info.name || '',
          autocomplete: info.autocomplete || '',
          formSubmit: Boolean(info.formSubmit || info.submit || info.inputType === 'submit'),
          passwordField: Boolean(info.passwordField || String(info.inputType || info.type || '').toLowerCase() === 'password'),
          fileUpload: Boolean(info.fileUpload || String(info.inputType || info.type || '').toLowerCase() === 'file'),
        };
        const targetCheck = enforceActionPolicy({
          method,
          params: { ...params, frameUrl: info.frameUrl || params?.frameUrl },
          tab,
          actionInfo: targetActionInfo,
          confirmToken: params?.confirmToken || '',
        });
        if (!targetCheck.allowed) {
          throw new CompanionError(targetCheck.error.code, targetCheck.error.error, {
            hint: targetCheck.error.hint,
            retryable: targetCheck.error.retryable,
            data: targetCheck.error.data,
          });
        }
        const current = await chrome.tabs.get(tab.id);
        if (info.url !== tab.url || current.url !== tab.url || current.pendingUrl || (!explicitCdp && !state.fullAccess) || epoch !== state.actionEpoch) {
          throw new Error('Tab or permissions changed before input');
        }
        const key = async ({ key, code, keyCode, altKey, ctrlKey, metaKey, shiftKey }) => {
          const modifiers = (altKey ? 1 : 0) | (ctrlKey ? 2 : 0) | (metaKey ? 4 : 0) | (shiftKey ? 8 : 0);
          const common = { key, code, windowsVirtualKeyCode: keyCode, modifiers };
          const text = ctrlKey || metaKey || altKey ? '' : key === 'Enter' ? '\r' : key.length === 1 ? key : '';
          await send('Input.dispatchKeyEvent', { ...common, type: text ? 'keyDown' : 'rawKeyDown', text });
          await send('Input.dispatchKeyEvent', { ...common, type: 'keyUp' });
        };
        if (method === 'page/press_key') await key(info);
        else if (method === 'page/type') {
          await send('Input.insertText', { text: String(params.text ?? '') });
          if (params.submit && (await chrome.tabs.get(tab.id)).url === tab.url && (explicitCdp || state.fullAccess) && epoch === state.actionEpoch) {
            await key({ key: 'Enter', code: 'Enter', keyCode: 13 });
          }
        } else {
          const button = method === 'page/right_click' ? 'right' : 'left';
          const mouse = (type, extra) => send('Input.dispatchMouseEvent', { type, ...info.point, ...extra });
          await mouse('mouseMoved', {});
          const count = method === 'page/hover' ? 0 : method === 'page/double_click' ? 2 : 1;
          for (let clickCount = 1; clickCount <= count; clickCount++) {
            await mouse('mousePressed', { button, clickCount });
            await mouse('mouseReleased', { button, clickCount });
          }
        }
        return { ok: true, nativeInput: true };
      },
      { owner: 'nativeInput' },
    );
  } catch (err) {
    if (err instanceof CompanionError && err.code === ERROR_CODES.DETACHED) {
      if (explicitCdp) throw err;
      return null; // DevTools or another debugger owns the tab. No event has been sent.
    }
    throw err;
  }
}

/** @param {number} workingTabId the agent's own tab, 0 while it has none and the tab in front counts */
async function runBrowserMethod(method, params = {}, workingTabId = 0) {
  await loadTargetState();
  const front = await activeTab();
  const boundEntry = getTarget(state.targetState, DEFAULT_TARGET_KEY);
  const boundTabId = boundEntry?.targetTabId || workingTabId || 0;
  const allowActiveFallback = method === 'tabs/list' || method === 'tabs/open' || method === 'tabs/search' || method === 'tabs/attach' || method === 'tabs/detach';
  const resolved = resolveTargetTabId({
    explicitTabId: params.tabId,
    boundTabId,
    activeTabId: front?.id,
    allowActiveFallback: allowActiveFallback || !boundTabId,
  });
  const tabId = resolved.tabId || 0;
  const tab = tabId ? await chrome.tabs.get(tabId).catch(() => null) : null;
  if ((resolved.source === 'explicit' || resolved.source === 'bound') && !tab && method !== 'tabs/list' && method !== 'tabs/open' && method !== 'tabs/search' && method !== 'tabs/detach') {
    throw new CompanionError(ERROR_CODES.DETACHED, `Tab ${tabId} was closed or detached`, { retryable: false });
  }
  const watching = userIsWatching(boundTabId, front?.id);
  switch (method) {
    case 'tabs/list': {
      const tabs = await chrome.tabs.query({});
      const list = tabs
        .filter((t) => !t.incognito)
        .map((t) => ({
          id: t.id,
          title: t.title || '',
          url: t.url || '',
          active: Boolean(t.active),
          isProtected: forbidden(t.url),
        }));
      const lines = list.map((t) => `${t.active ? '*' : '-'} [${t.id}] ${t.title || 'Untitled'} (${t.url})${t.isProtected ? ' [protected]' : ''}${t.id === boundTabId ? ' ← attached' : ''}`);
      return { ok: true, text: `Tabs (${list.length}):\n${lines.join('\n') || '(none)'}`, data: { tabs: list } };
    }
    case 'tabs/attach': {
      const wanted = Number(params.tabId);
      const { tab: attached, target } = await attachTargetTab(wanted, params.taskKey || DEFAULT_TARGET_KEY);
      return {
        ok: true,
        text: `Attached to tab ${attached.id}: ${attached.title || ''}`,
        data: { tab: { ...tabInfo(attached), isProtected: forbidden(attached.url) }, target },
      };
    }
    case 'tabs/detach': {
      const prev = await detachTargetTab(params.taskKey || DEFAULT_TARGET_KEY);
      if (prev?.targetTabId) {
        state.diagnostics.clearTab(prev.targetTabId);
        await getCdp().release(prev.targetTabId, { force: true }).catch(() => undefined);
      }
      return {
        ok: true,
        text: prev ? `Detached from tab ${prev.targetTabId}` : 'No tab was attached',
        data: { detachedTabId: prev?.targetTabId || null },
      };
    }
    case 'tab/info': {
      const wanted = Number(params.tabId) || tab?.id;
      const target = wanted ? await chrome.tabs.get(wanted).catch(() => null) : tab;
      if (!target) throw new CompanionError(ERROR_CODES.DETACHED, 'Tab was not found', { retryable: false });
      return { ok: true, text: target?.title || '', data: { tab: { ...tabInfo(target), isProtected: forbidden(target.url) } } };
    }
    case 'tabs/search': {
      const text = String(params.query || '').trim();
      if (!text || text.length > 2000) throw new Error('Expected a search query of 1–2000 characters');
      const target = await chrome.tabs.create({ url: 'about:blank', active: watching, ...(front ? { windowId: front.windowId } : {}) });
      try {
        await chrome.search.query({ text, tabId: target.id });
      } catch (error) {
        await chrome.tabs.remove(target.id).catch(() => undefined);
        throw error;
      }
      await addToScope(target.id, 'agent').catch(() => undefined);
      return { ok: true, text: 'Search sent to Chrome. Read results with connector_snapshot on tab ' + target.id, data: { tab: { id: target.id } } };
    }
    case 'tabs/open': {
      const url = String(params.url || '').trim();
      let parsed;
      try {
        parsed = new URL(url);
      } catch {
        throw new CompanionError(ERROR_CODES.SCHEME_NOT_ALLOWED, 'Only http(s) URLs can be opened', { retryable: false });
      }
      if (parsed.protocol === 'chrome:' || parsed.protocol === 'edge:' || parsed.protocol === 'file:' || parsed.protocol === 'about:') {
        throw new CompanionError(ERROR_CODES.PROTECTED_PAGE, 'This URL is blocked', { retryable: false });
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new CompanionError(ERROR_CODES.SCHEME_NOT_ALLOWED, 'Only http(s) URLs can be opened', { retryable: false });
      }
      if (forbidden(url)) throw new CompanionError(ERROR_CODES.PROTECTED_PAGE, 'This URL is blocked', { retryable: false });
      const forceNew = Boolean(params.newTab) || !tabId || (tab && forbidden(tab.url) && !isNewTabUrl(tab.url));
      const windowRef = tab?.windowId ?? front?.windowId;
      const settled = await runAndSettle({
        tabs: chrome.tabs,
        trigger: async () => {
          const opened = forceNew
            ? await chrome.tabs.create({ url, active: params.active !== false && watching, ...(Number.isInteger(windowRef) ? { windowId: windowRef } : {}) })
            : await chrome.tabs.update(tabId, { url });
          return opened.id;
        },
      });
      if (!settled) throw new CompanionError(ERROR_CODES.DETACHED, 'The tab was closed before the page opened', { retryable: false });
      if (settled.url && forbidden(settled.url)) {
        throw new CompanionError(ERROR_CODES.PROTECTED_PAGE, `Navigation redirected to a protected URL: ${settled.url}`, { retryable: false });
      }
      const postOrigin = browserOrigin(settled.url || url);
      const postRule = state.connection === 'connected'
        ? (state.sites || []).find((s) => s.origin === postOrigin)
        : state.standaloneSites[postOrigin];
      if (postRule?.decision === 'deny') {
        throw new CompanionError(ERROR_CODES.NO_HOST_PERMISSION, `Navigation redirected to a denied origin: ${postOrigin}`, { retryable: false });
      }
      state.targetState = bindTarget(state.targetState, params.taskKey || DEFAULT_TARGET_KEY, {
        targetTabId: settled.id,
        windowId: settled.windowId ?? null,
        frameId: 0,
        origin: browserOrigin(settled.url || url) || '',
      });
      state.workingTab.use(settled.id);
      await saveTargetState();
      await addToScope(settled.id, 'agent').catch(() => undefined);
      await sendContextUpdate();
      return {
        ok: true,
        text: `Opened ${settled.url || url}\nTitle: ${settled.title || '(untitled)'}\nTab: ${settled.id}`,
        data: { tab: tabInfo(settled), targetTabId: settled.id },
      };
    }
    case 'tabs/activate': {
      const id = Number(params.tabId);
      const updated = watching ? await chrome.tabs.update(id, { active: true }) : await chrome.tabs.get(id);
      await sendContextUpdate();
      const aside = watching ? '' : ' (kept behind the tab the user is looking at)';
      return { ok: true, text: `Switched to tab ${id}: ${updated?.title || ''}${aside}`, data: { tab: tabInfo(updated) } };
    }
    case 'tabs/close': {
      if (!tabId) throw new CompanionError(ERROR_CODES.DETACHED, 'No active tab', { retryable: false });
      const closing = await chrome.tabs.get(tabId).catch(() => null);
      if (!closing) throw new CompanionError(ERROR_CODES.DETACHED, `Tab ${tabId} was already closed`, { retryable: false });
      await chrome.tabs.remove(tabId);
      return { ok: true, text: `Closed tab ${tabId}`, data: { tab: tabInfo(closing) } };
    }
    case 'tabs/back':
    case 'tabs/forward':
    case 'tabs/reload': {
      if (!tabId) throw new CompanionError(ERROR_CODES.DETACHED, 'No active tab', { retryable: false });
      const move = { 'tabs/back': 'goBack', 'tabs/forward': 'goForward', 'tabs/reload': 'reload' }[method];
      const settled = await runAndSettle({
        tabs: chrome.tabs,
        trigger: async () => {
          await chrome.tabs[move](tabId);
          return tabId;
        },
      });
      if (!settled) throw new CompanionError(ERROR_CODES.DETACHED, 'The tab was closed', { retryable: false });
      const text = { 'tabs/back': 'Went back', 'tabs/forward': 'Went forward', 'tabs/reload': 'Reloaded' }[method];
      return { ok: true, text, data: { tab: tabInfo(settled) } };
    }
    case 'tab/context': {
      if (!tabId) throw new CompanionError(ERROR_CODES.DETACHED, 'No active tab', { retryable: false });
      const target = await chrome.tabs.get(tabId).catch(() => null);
      if (!target) throw new CompanionError(ERROR_CODES.DETACHED, `Tab ${tabId} was closed or detached`, { retryable: false });
      if (target.incognito || forbidden(target.url)) {
        throw new CompanionError(ERROR_CODES.PROTECTED_PAGE, 'This page cannot be read (chrome://, Web Store, file:// or an internal page)', { retryable: false });
      }
      const ctx = await contextForTab(target);
      const text = `Title: ${ctx.title}\nURL: ${ctx.url}\n\n${ctx.markdown || ctx.text}`;
      return { ok: true, text: text.slice(0, 52000), data: ctx };
    }
    case 'tab/screenshot': {
      if (!tab) throw new CompanionError(ERROR_CODES.DETACHED, 'No active tab', { retryable: false });
      const target = await chrome.tabs.get(tabId).catch(() => null);
      if (!target) throw new CompanionError(ERROR_CODES.DETACHED, `Tab ${tabId} was closed or detached`, { retryable: false });
      if (target.incognito || forbidden(target.url)) throw new CompanionError(ERROR_CODES.PROTECTED_PAGE, 'This page cannot be captured', { retryable: false });
      const opts = normalizeScreenshotOptions(params);
      if (opts.fullPage || opts.ref || opts.annotate || opts.format === 'jpeg') {
        await sendToTab(target.id, 'page/mask_secrets', { mask: true }).catch(() => undefined);
        try {
          const rectInfo = opts.ref ? await sendToTab(target.id, 'page/element_rect', { ref: opts.ref }) : null;
          if (opts.ref && !rectInfo?.ok) {
            throw new CompanionError(rectInfo?.code || ERROR_CODES.ELEMENT_NOT_FOUND, rectInfo?.error || 'Crop target not found', { retryable: false });
          }
          const shot = await getCdp().withSession(
            target.id,
            async ({ send }) => {
              const metrics = await send('Page.getLayoutMetrics', {});
              const contentSize = metrics?.cssContentSize || metrics?.contentSize || { width: 1280, height: 800 };
              const viewport = metrics?.cssLayoutViewport || metrics?.layoutViewport || { clientWidth: contentSize.width, clientHeight: contentSize.height };
              let clip = null;
              let capped = false;
              let srcCssWidth = contentSize.width;
              let srcCssHeight = contentSize.height;
              if (opts.ref && rectInfo?.bbox) {
                const tabZoom = await chrome.tabs.getZoom(target.id).catch(() => 1);
                clip = computeCropClip({
                  bbox: rectInfo.bbox,
                  scrollX: rectInfo.scrollX,
                  scrollY: rectInfo.scrollY,
                  zoom: tabZoom,
                });
                srcCssWidth = clip.width;
                srcCssHeight = clip.height;
              } else if (opts.fullPage) {
                const c = capCaptureClip({ width: contentSize.width, height: contentSize.height, dpr: 1 });
                clip = { x: c.x, y: c.y, width: c.width, height: c.height, scale: c.scale };
                capped = c.capped;
                srcCssWidth = c.width;
                srcCssHeight = c.height;
              } else {
                srcCssWidth = viewport.clientWidth || 1280;
                srcCssHeight = viewport.clientHeight || 800;
              }
              if (opts.fullPage) {
                // On a brand-new tab/window, Chromium's compositor occasionally skips painting
                // beyond-viewport tiles on the very first captureScreenshot call. A full-strip
                // warm-up capture + short compositor settle triggers rasterization reliably.
                await send('Page.captureScreenshot', {
                  format: 'png',
                  fromSurface: true,
                  clip: { x: 0, y: Math.max(0, srcCssHeight - 64), width: Math.max(2, Math.min(srcCssWidth, 256)), height: Math.min(64, srcCssHeight), scale: 1 },
                  captureBeyondViewport: true,
                }).catch(() => undefined);
                await new Promise((r) => setTimeout(r, 80));
              }
              const capture = await send('Page.captureScreenshot', {
                format: opts.format,
                fromSurface: true,
                ...(opts.format === 'jpeg' ? { quality: opts.quality } : {}),
                ...(clip ? { clip, captureBeyondViewport: true } : {}),
              });
              // On a brand-new tab/window, Chromium's compositor occasionally returns blank white
              // tiles for regions far beyond the initial viewport before the first paint completes.
              const annotations = opts.annotate && Array.isArray(params.items) ? buildAnnotationOverlay(params.items) : [];
              return { data: capture?.data || '', capped, annotations, contentSize, srcCssWidth, srcCssHeight };
            },
            { owner: 'screenshot' },
          );
          const mime = opts.format === 'jpeg' ? 'image/jpeg' : 'image/png';
          let dataUrl = `data:${mime};base64,${shot.data}`;
          let width = 0;
          let height = 0;
          try {
            await offscreenGuard.ensure();
            const processed = await sendToOffscreen({
              type: 'offscreen/process-screenshot',
              base64: shot.data,
              format: opts.format,
              quality: opts.quality,
              maxLongEdge: opts.maxLongEdge,
              annotations: shot.annotations,
              srcCssWidth: shot.srcCssWidth,
              srcCssHeight: shot.srcCssHeight,
            });
            if (processed?.ok && processed.dataUrl) {
              dataUrl = processed.dataUrl;
              width = processed.width;
              height = processed.height;
            }
          } catch {
            // Fall back to raw CDP image only if offscreen canvas is unavailable.
          }
          return {
            ok: true,
            text: `Screenshot (${opts.format}${opts.fullPage ? ', fullPage' : ''}${opts.ref ? ', crop' : ''}) of ${target.title || target.url}`,
            data: { dataUrl, width, height, format: opts.format, capped: shot.capped, annotations: shot.annotations, title: target.title, url: target.url },
          };
        } finally {
          await sendToTab(target.id, 'page/mask_secrets', { mask: false }).catch(() => undefined);
        }
      }
      const dataUrl = await captureTab(target);
      return {
        ok: true,
        text: `Screenshot of ${target.title || target.url} (${dataUrl.length} bytes base64)`,
        data: { dataUrl, title: target.title, url: target.url },
      };
    }
    case 'page/network_enable': {
      if (!tabId) throw new CompanionError(ERROR_CODES.DETACHED, 'No active tab', { retryable: false });
      const target = await chrome.tabs.get(tabId).catch(() => null);
      if (!target || target.incognito || forbidden(target.url)) throw new CompanionError(ERROR_CODES.PROTECTED_PAGE, 'Protected page', { retryable: false });
      const origin = browserOrigin(target.url || '');
      state.diagnostics.enableNetwork(target.id, origin);
      await getCdp().withSession(
        target.id,
        async ({ send }) => {
          await send('Network.enable', {});
          await send('Runtime.enable', {});
        },
        { owner: 'diagnostics', keepAlive: true },
      );
      return { ok: true, text: `Diagnostics enabled for tab ${target.id}`, data: { tabId: target.id, enabled: true } };
    }
    case 'page/network_disable': {
      if (!tabId) throw new CompanionError(ERROR_CODES.DETACHED, 'No active tab', { retryable: false });
      state.diagnostics.disableNetwork(tabId);
      state.diagnostics.clearTab(tabId);
      await getCdp().release(tabId, { force: true }).catch(() => undefined);
      return { ok: true, text: `Diagnostics disabled for tab ${tabId}`, data: { tabId, enabled: false } };
    }
    case 'page/network_body': {
      if (!tabId) throw new CompanionError(ERROR_CODES.DETACHED, 'No active tab', { retryable: false });
      const target = await chrome.tabs.get(tabId).catch(() => null);
      if (!target || target.incognito || forbidden(target.url)) throw new CompanionError(ERROR_CODES.PROTECTED_PAGE, 'Protected page', { retryable: false });
      const requestId = String(params.requestId || '');
      if (!requestId) return makeError({ code: ERROR_CODES.ELEMENT_NOT_FOUND, error: 'requestId is required', retryable: false });
      const existing = state.diagnostics.getBody(target.id, requestId);
      if (existing.ok) return { ok: true, text: existing.body, data: existing };
      const isLocal = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(target.url || '');
      const allowed = Boolean(isLocal || params.siteAllowedForBody === true);
      if (!allowed) return { ok: false, code: ERROR_CODES.CONFIRM_REQUIRED, hint: 'Body capture requires a localhost test site or explicit consent.', retryable: false, error: 'Consent required for response body' };
      const resBody = await getCdp().withSession(
        target.id,
        async ({ send }) => send('Network.getResponseBody', { requestId }),
        { owner: 'diagnostics' },
      );
      const stored = state.diagnostics.storeBody(target.id, requestId, {
        body: resBody?.body || '',
        mimeType: String(params.mimeType || 'text/plain'),
        isBinary: Boolean(resBody?.base64Encoded),
        siteAllowedForBody: allowed,
      });
      if (!stored.ok) return { ok: false, code: ERROR_CODES.NOT_INTERACTIVE, hint: stored.reason || 'Body unavailable', retryable: false, error: stored.reason || 'Body unavailable' };
      const loaded = state.diagnostics.getBody(target.id, requestId);
      return { ok: true, text: loaded.body, data: loaded };
    }
    case 'file/save_text': {
      const check = sanitizeFilename(params.filename, 'export.txt');
      if (!check.ok) throw new CompanionError(ERROR_CODES.SCHEME_NOT_ALLOWED, `Invalid filename: ${check.reason}`, { retryable: false });
      await offscreenGuard.ensure();
      const blobRes = await sendToOffscreen({
        type: 'offscreen/create-blob',
        id: randomId('blob'),
        text: String(params.text ?? ''),
        mimeType: String(params.mimeType || 'text/plain;charset=utf-8'),
      });
      if (!blobRes?.ok || !blobRes.url) {
        throw new Error(blobRes?.error || 'Could not create UTF-8 Blob in offscreen document');
      }
      try {
        const finalItem = await new Promise((resolve, reject) => {
          let settled = false;
          let targetId = null;
          let timer = null;
          const finish = (item) => {
            if (settled) return;
            settled = true;
            chrome.downloads.onChanged.removeListener(onChange);
            if (timer) clearTimeout(timer);
            resolve(item);
          };
          const onChange = (delta) => {
            if (targetId === null || delta.id !== targetId) return;
            const nextState = delta.state?.current;
            if (nextState === 'complete' || nextState === 'interrupted') {
              chrome.downloads.search({ id: targetId }, (items) =>
                finish(items?.[0] || { id: targetId, state: nextState, error: delta.error?.current || '' }),
              );
            }
          };
          // Register listener BEFORE download() so fast Blob saves never race past completion.
          chrome.downloads.onChanged.addListener(onChange);
          timer = setTimeout(() => {
            if (targetId === null) {
              if (settled) return;
              settled = true;
              chrome.downloads.onChanged.removeListener(onChange);
              reject(new CompanionError(ERROR_CODES.TIMEOUT, 'Download did not start in time', { retryable: false }));
              return;
            }
            chrome.downloads.search({ id: targetId }, (items) => finish(items?.[0] || { id: targetId, state: 'in_progress' }));
          }, 15_000);
          chrome.downloads.download(
            {
              url: blobRes.url,
              filename: check.filename,
              saveAs: params.saveAs === true,
              conflictAction: 'uniquify',
            },
            (id) => {
              const dlErr = chrome.runtime.lastError?.message;
              if (settled) {
                if (!dlErr && typeof id === 'number') chrome.downloads.cancel?.(id);
                return;
              }
              if (dlErr || typeof id !== 'number') {
                settled = true;
                chrome.downloads.onChanged.removeListener(onChange);
                if (timer) clearTimeout(timer);
                reject(new CompanionError(ERROR_CODES.CONFIRM_REQUIRED, dlErr || 'Download was cancelled or failed', { retryable: false }));
                return;
              }
              targetId = id;
              chrome.downloads.search({ id }, (items) => {
                const cur = items?.[0];
                if (cur && (cur.state === 'complete' || cur.state === 'interrupted')) finish(cur);
              });
            },
          );
        });
        if (finalItem?.state === 'interrupted') {
          throw new CompanionError(ERROR_CODES.CONFIRM_REQUIRED, `Save cancelled or interrupted (${finalItem.error || 'USER_CANCELED'})`, { retryable: false });
        }
        return {
          ok: true,
          text: `Saved ${check.filename} (${blobRes.bytes} bytes, state=${finalItem?.state || 'complete'})`,
          data: {
            downloadId: finalItem?.id ?? null,
            filename: check.filename,
            savedPath: finalItem?.filename || '',
            bytes: blobRes.bytes,
            state: finalItem?.state || 'unknown',
          },
        };
      } finally {
        await sendToOffscreen({ type: 'offscreen/revoke-blob', id: blobRes.id, url: blobRes.url }).catch(() => undefined);
      }
    }
    case 'file/download': {
      const url = String(params.url || '').trim();
      if (!/^https?:\/\//i.test(url)) throw new CompanionError(ERROR_CODES.SCHEME_NOT_ALLOWED, 'Only http(s) URLs can be downloaded', { retryable: false });
      if (forbidden(url)) throw new CompanionError(ERROR_CODES.PROTECTED_PAGE, 'This URL is blocked', { retryable: false });
      const dlOrigin = browserOrigin(url);
      const dlRule = state.connection === 'connected'
        ? (state.sites || []).find((s) => s.origin === dlOrigin)
        : state.standaloneSites[dlOrigin];
      if (dlRule?.decision === 'deny') throw new CompanionError(ERROR_CODES.NO_HOST_PERMISSION, `Access to ${dlOrigin} is denied`, { retryable: false });
      const downloadOpts = { url, conflictAction: 'uniquify' };
      if (params.filename) {
        const fn = sanitizeFilename(params.filename);
        if (!fn.ok) throw new CompanionError(ERROR_CODES.SCHEME_NOT_ALLOWED, `Invalid filename: ${fn.reason}`, { retryable: false });
        downloadOpts.filename = fn.filename;
      }
      const downloadId = await chrome.downloads.download(downloadOpts);
      const items = await new Promise((resolve) => chrome.downloads.search({ id: downloadId }, resolve));
      const item = items?.[0];
      return {
        ok: true,
        text: `Download started (id=${downloadId}, state=${item?.state || 'in_progress'})`,
        data: { downloadId, state: item?.state || 'in_progress', filename: item?.filename || '' },
      };
    }
    case 'clipboard/read': {
      if (params.explicitUserRequest !== true) {
        throw new CompanionError(ERROR_CODES.CONFIRM_REQUIRED, 'Clipboard read requires explicit user request', { retryable: false });
      }
      await offscreenGuard.ensure();
      const res = await sendToOffscreen({ type: 'offscreen/read-clipboard', explicitUserRequest: true });
      if (!res?.ok) throw new Error(res?.error || 'Clipboard read failed');
      return { ok: true, text: res.text, data: { length: String(res.text || '').length } };
    }
    case 'page/upload': {
      if (!tabId) throw new CompanionError(ERROR_CODES.DETACHED, 'No active tab', { retryable: false });
      const target = await chrome.tabs.get(tabId).catch(() => null);
      if (!target || target.incognito || forbidden(target.url)) throw new CompanionError(ERROR_CODES.PROTECTED_PAGE, 'Protected page', { retryable: false });
      const validation = validateUploadSpec({
        filePath: params.filePath,
        mimeType: params.mimeType,
        sizeBytes: params.sizeBytes,
        allowedTypes: params.allowedTypes,
      });
      if (!validation.ok) throw new CompanionError(ERROR_CODES.NOT_INTERACTIVE, `Upload rejected: ${validation.reason}`, { retryable: false });
      const selector = String(params.selector || 'input[type="file"]');
      const inspected = await sendToTab(target.id, 'page/inspect', { selector });
      if (!inspected?.ok) {
        throw new CompanionError(inspected?.code || ERROR_CODES.ELEMENT_NOT_FOUND, inspected?.error || `File input not found: ${selector}`, { retryable: false });
      }
      if (inspected.tag !== 'input' || inspected.type !== 'file') {
        throw new CompanionError(ERROR_CODES.NOT_INTERACTIVE, `Target ${selector} is not an <input type="file">`, { retryable: false });
      }
      const policy = enforceActionPolicy({
        method: 'page/upload',
        params,
        tab: target,
        actionInfo: { fileUpload: true, label: `${selector} <- ${String(params.filePath || '')}` },
        confirmToken: params.confirmToken || '',
      });
      if (!policy.allowed) {
        throw new CompanionError(policy.error.code, policy.error.error, { hint: policy.error.hint, retryable: false, data: policy.error.data });
      }
      await getCdp().withSession(
        target.id,
        async ({ send }) => {
          const doc = await send('DOM.getDocument', { depth: 1 });
          if (!doc?.root?.nodeId) throw new CompanionError(ERROR_CODES.ELEMENT_NOT_FOUND, 'Document root not found', { retryable: false });
          // SK-QA-012: always resolve the DOM node from the inspected selector instead of trusting arbitrary caller nodeId/backendNodeId.
          const queried = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector });
          const targetNodeId = Number(queried?.nodeId || 0);
          if (!targetNodeId) {
            throw new CompanionError(ERROR_CODES.ELEMENT_NOT_FOUND, `File input node not found for selector: ${selector}`, { retryable: false });
          }
          await send('DOM.setFileInputFiles', {
            files: [String(params.filePath)],
            nodeId: targetNodeId,
          });
        },
        { owner: 'upload' },
      );
      return { ok: true, text: `Attached file to ${selector}`, data: { uploaded: true, selector } };
    }
    case 'page/wait_ready': {
      if (!tabId) throw new CompanionError(ERROR_CODES.DETACHED, 'No active tab', { retryable: false });
      const target = await chrome.tabs.get(tabId).catch(() => null);
      if (!target || target.incognito || forbidden(target.url)) throw new CompanionError(ERROR_CODES.PROTECTED_PAGE, 'Protected page', { retryable: false });
      const ready = await waitReady({
        probe: () => sendToTab(target.id, 'page/probe_ready', {}).then((r) => (r?.ok ? r : null)).catch(() => null),
        timeoutMs: params.timeoutMs,
      });
      if (!ready.ok) {
        return makeError({ code: ready.code || ERROR_CODES.TIMEOUT, error: ready.error || 'Page not ready', retryable: ready.code === ERROR_CODES.TIMEOUT });
      }
      return { ok: true, text: `Page ready (${ready.waitedMs} ms)`, data: { ...ready, tab: tabInfo(target) } };
    }
    case 'task/start': {
      state.taskState = createTaskState({
        taskId: params.taskId,
        target: params.target || { tabId, origin: tab?.url ? browserOrigin(tab.url) : '' },
        taskNotes: params.taskNotes,
        next: params.next,
      });
      await saveTaskState();
      return { ok: true, text: `Task ${state.taskState.taskId} started`, data: { task: state.taskState } };
    }
    case 'task/in_flight': {
      if (!state.taskState) state.taskState = createTaskState({ target: { tabId, origin: tab?.url ? browserOrigin(tab.url) : '' } });
      state.taskState = markInFlight(state.taskState, params);
      await saveTaskState();
      return { ok: true, text: `Step ${state.taskState.stepId} marked in-flight`, data: { task: state.taskState } };
    }
    case 'task/checkpoint': {
      if (!state.taskState) state.taskState = createTaskState({ target: { tabId, origin: tab?.url ? browserOrigin(tab.url) : '' } });
      state.taskState = commitCheckpoint(state.taskState, params);
      await saveTaskState();
      if (params.persistForRestart === true) {
        await storageSet({ [PERSISTED_PLAN_KEY]: sanitizePlanForLocalStorage(state.taskState) });
      }
      return { ok: true, text: `Checkpoint ${state.taskState.stepId} committed`, data: { task: state.taskState } };
    }
    case 'task/cancel': {
      state.taskState = cancelTask(state.taskState || createTaskState());
      await saveTaskState();
      await storageSet({ [PERSISTED_PLAN_KEY]: null });
      return { ok: true, text: 'Task cancelled', data: { task: state.taskState } };
    }
    case 'task/recover': {
      const decision = await restoreTaskStateOnStartup();
      return { ok: true, text: `Recovery: ${decision?.action || 'ignore'}`, data: { decision, task: state.taskState } };
    }
    case 'task/status': {
      if (!state.taskState) await restoreTaskStateOnStartup();
      return { ok: true, text: state.taskState ? `Task ${state.taskState.taskId}: ${state.taskState.status}` : 'No active task', data: { task: state.taskState, decision: state.lastRecoveryDecision } };
    }
    case 'page/search_site': {
      if (!tabId) throw new Error('No active tab');
      const target = await chrome.tabs.get(tabId);
      if (forbidden(target.url)) throw new Error('This page cannot be controlled');
      await addToScope(target, 'agent').catch(() => undefined);
      const query = String(params.query || '').trim();
      if (!query) throw new Error('query is required');
      const res = await sendToTab(tabId, 'page/search_site', { query, tabId });
      if (!res?.ok) throw new Error(res?.error || 'Search field not found on this page');
      const { ok, ...rest } = res;
      // A single-page site shows nothing until its search request answers, so wait for a longer calm.
      const after = await settleTab(tabId, { quietMs: 700, quietLimitMs: 3000 });
      await sendContextUpdate();
      const fieldLabel = rest.field?.label || rest.field?.selector || 'search field';
      return {
        ok: true,
        text: `Typed "${query}" into the page search field (${fieldLabel}) and submitted it.`,
        data: { ...rest, query, tab: tabInfo(after || target) },
      };
    }
    case 'page/ax_snapshot': {
      if (!tabId) throw new CompanionError(ERROR_CODES.DETACHED, 'No active tab', { retryable: false });
      const target = await chrome.tabs.get(tabId).catch(() => null);
      if (!target) throw new CompanionError(ERROR_CODES.DETACHED, `Tab ${tabId} was closed or detached`, { retryable: false });
      if (target.incognito || forbidden(target.url)) throw new CompanionError(ERROR_CODES.PROTECTED_PAGE, 'Protected page', { retryable: false });
      const snap = await getCdp().withSession(
        target.id,
        async ({ send }) => {
          const [frameTreeRes, axRes] = await Promise.all([
            send('Page.getFrameTree', {}),
            send('Accessibility.getFullAXTree', {}),
          ]);
          const framesInfo = normalizeFrameTree(frameTreeRes, {});
          const prev = state.lastSnapshots.get(target.id) || null;
          const docKey = target.url || '';
          const docGen = prev && prev.url === docKey ? prev.docGen : (prev?.docGen || 0) + 1;
          const snapshotVersion = (prev?.snapshotVersion || 0) + 1;
          const norm = normalizeAxNodes(axRes?.nodes || [], {
            docGen,
            frameKey: '0',
            maxNodes: params.maxNodes,
            includeBbox: Boolean(params.bbox),
          });
          const next = {
            documentId: `${target.id}:${docGen}`,
            docGen,
            url: docKey,
            snapshotVersion,
            ...norm,
            frames: framesInfo.frames,
            inaccessibleFrames: framesInfo.inaccessibleFrames,
          };
          state.lastSnapshots.set(target.id, next);
          if (params.diff) {
            return { ...diffSnapshots(prev, next), frames: next.frames, inaccessibleFrames: next.inaccessibleFrames };
          }
          return next;
        },
        { owner: 'axSnapshot' },
      );
      return {
        ok: true,
        text: `AX snapshot v${snap.snapshotVersion} (${snap.totalCount} nodes${snap.truncated ? ', truncated' : ''})`,
        data: { ...snap, tab: tabInfo(target) },
      };
    }
    case 'page/wait_for_user': {
      const reason = String(params.reason || ERROR_CODES.LOGIN_REQUIRED);
      const message = String(params.message || '');
      const waitRes = await waitForUserAction({ tabId, reason, message, requestId: params.requestId || '' });
      if (waitRes.action !== 'continue') {
        throw new CompanionError(ERROR_CODES.CONFIRM_REQUIRED, 'Cancelled by the user', { retryable: false });
      }
      // Re-verify the target tab and policy after the user resumes.
      const recheckTab = tabId ? await chrome.tabs.get(tabId).catch(() => null) : null;
      if (tabId && !recheckTab) {
        throw new CompanionError(ERROR_CODES.DETACHED, `Tab ${tabId} was closed while waiting for user`, { retryable: false });
      }
      if (recheckTab && (recheckTab.incognito || forbidden(recheckTab.url))) {
        throw new CompanionError(ERROR_CODES.PROTECTED_PAGE, 'Protected page cannot be controlled', { retryable: false });
      }
      if (recheckTab) {
        const recheckOrigin = browserOrigin(recheckTab.url || '');
        const rule = state.connection === 'connected'
          ? (state.sites || []).find((s) => s.origin === recheckOrigin)
          : state.standaloneSites[recheckOrigin];
        if (rule?.decision === 'deny') {
          throw new CompanionError(ERROR_CODES.NO_HOST_PERMISSION, `Access to ${recheckOrigin} is denied`, { retryable: false });
        }
      }
      return { ok: true, text: 'Resumed after user confirmation', data: { resumed: true, tab: tabInfo(recheckTab) } };
    }
    case 'page/inspect':
    case 'page/click':
    case 'page/type':
    case 'page/select':
    case 'page/scroll':
    case 'page/highlight':
    case 'page/snapshot':
    case 'page/hover':
    case 'page/double_click':
    case 'page/right_click':
    case 'page/drag':
    case 'page/press_key':
    case 'page/scroll_to':
    case 'page/wait_for':
    case 'page/extract':
    case 'page/console':
    case 'page/network': {
      if (!tabId) throw new CompanionError(ERROR_CODES.DETACHED, 'No active tab', { retryable: false });
      const target = await chrome.tabs.get(tabId).catch(() => null);
      if (!target) throw new CompanionError(ERROR_CODES.DETACHED, `Tab ${tabId} was closed or detached`, { retryable: false });
      if (forbidden(target.url)) throw new CompanionError(ERROR_CODES.PROTECTED_PAGE, 'This page cannot be controlled', { retryable: false });
      const targetOrigin = browserOrigin(target.url || '');
      const siteRule = state.connection === 'connected'
        ? (state.sites || []).find((s) => s.origin === targetOrigin)
        : state.standaloneSites[targetOrigin];
      const isMutatingPage = ['page/click', 'page/type', 'page/select', 'page/double_click', 'page/right_click', 'page/drag', 'page/press_key', 'page/search_site', 'page/upload'].includes(method);
      if (siteRule?.decision === 'deny') {
        throw new CompanionError(ERROR_CODES.NO_HOST_PERMISSION, `Access to ${targetOrigin} is denied`, { retryable: false });
      }
      if (isMutatingPage && siteRule?.decision === 'allow' && siteRule.readOnly) {
        throw new CompanionError(ERROR_CODES.NO_HOST_PERMISSION, `${targetOrigin} is allowed for reading only`, { retryable: false });
      }
      await addToScope(target, 'agent').catch(() => undefined);
      if (target.incognito) throw new CompanionError(ERROR_CODES.PROTECTED_PAGE, 'Private tabs cannot be controlled', { retryable: false });
      if (method === 'page/network' && state.diagnostics.isNetworkEnabled(target.id)) {
        const net = state.diagnostics.getNetwork(target.id, { type: params.type, limit: params.limit });
        const lines = net.entries.map((e) => `${e.method} ${e.status ?? '?'} ${e.type} ${e.url}`);
        return {
          ok: true,
          text: lines.join('\n') || '(no network entries captured)',
          data: { ...net, count: net.entries.length, tab: tabInfo(target) },
        };
      }
      if (method === 'page/console' && state.diagnostics.isNetworkEnabled(target.id)) {
        const con = state.diagnostics.getConsole(target.id, { level: params.level, limit: params.limit });
        const lines = con.entries.map((e) => `[${e.level}] ${e.text}${e.stack ? `\n${e.stack}` : ''}`);
        return {
          ok: true,
          text: lines.join('\n') || '(no console entries captured)',
          data: { ...con, count: con.entries.length, tab: tabInfo(target) },
        };
      }
      const useCdp = params.via === 'cdp' || (params.via !== 'dom' && state.fullAccess && state.allowAllSites);
      const native = useCdp && nativeMethods.has(method)
        ? await nativeInput(target, method, params) : null;
      const res = native ?? await sendToTab(tabId, method, { ...params, tabId });
      if (!res?.ok) {
        if (res?.code) {
          throw new CompanionError(res.code, res.error || 'Page action failed', {
            hint: res.hint,
            retryable: res.retryable,
            data: res.obstacle ? { obstacle: res.obstacle } : undefined,
          });
        }
        throw new Error(res?.error || 'Page action failed');
      }
      const { ok, ...rest } = res;
      const notes = actionNotes(rest);
      let text;
      if (method === 'page/snapshot') text = rest.refs;
      else if (method === 'page/extract') text = rest.text_summary || rest.text || 'extract ok';
      else if (method === 'page/console' || method === 'page/network') text = rest.text || `${method.replace('page/', '')} ok`;
      else if (method === 'page/wait_for') text = `wait_for ${rest.condition || 'visible'} ok (${rest.waitedMs ?? 0} ms)`;
      else if (typeof rest.text === 'string' && rest.text) text = rest.text;
      else text = `${method.replace('page/', '')} ok`;
      return {
        ok: true,
        text: [text, ...notes].join('\n'),
        data: { ...rest, tab: tabInfo(target) },
      };
    }
    default:
      throw new Error(`Unknown connector method: ${method}`);
  }
}

// Chrome captures only the tab in front, so a tab behind it comes forward for the moment of the picture.
async function captureTab(target) {
  const [shown] = await chrome.tabs.query({ active: true, windowId: target.windowId });
  const behind = shown?.id !== target.id;
  if (behind) {
    await chrome.tabs.update(target.id, { active: true });
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  try {
    const dataUrl = await chrome.tabs.captureVisibleTab(target.windowId, { format: 'png' });
    const after = await chrome.tabs.get(target.id);
    if (!after.active || after.url !== target.url) throw new Error('The tab changed while it was being captured. Try again.');
    return dataUrl;
  } finally {
    if (behind && shown) await chrome.tabs.update(shown.id, { active: true }).catch(() => undefined);
  }
}

async function pair(code, portOverride) {
  const client = pairTarget(state.client, portOverride);
  if (!client) return { ok: false, error: 'Skein is not running or the native host is not installed' };
  const clientId = await browserClientId();
  try {
    const resp = await fetch(`http://127.0.0.1:${client.port}/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code,
        extensionId: chrome.runtime.id,
        extensionVersion: chrome.runtime.getManifest().version,
        browserType,
        browserClientId: clientId,
        displayName: browserType === 'edge' ? 'Microsoft Edge' : 'Google Chrome',
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.ok) return { ok: false, error: data.error || `HTTP ${resp.status}` };
    const all = await storageGet(null);
    const legacyClear = {};
    for (const oldKey of legacyTokenKeys(all)) legacyClear[oldKey] = '';
    await storageSet({ ...pairStorageValues(data.token), ...legacyClear });
    state.hasToken = true;
    state.pairedAt = Date.now();
    state.pairingRevoked = false;
    state.client = client;
    connectBridge(client);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function disconnect() {
  clearReconnect();
  await clearStoredPairing();
  state.pairingRevoked = false;
  const oldWs = state.ws;
  state.ws = null;
  if (oldWs) {
    try {
      oldWs.close(1000, 'Disconnected in the side panel');
    } catch {
      // ignore
    }
  }
  await clearAllScope();
  setConnection('pairing');
  return { ok: true };
}

function openPanel(tab) {
  try {
    chrome.sidePanel.open({ tabId: tab?.id }).catch(() => undefined);
  } catch {
    // sidePanel.open needs a user gesture on older Chrome
  }
}

const PENDING_ASK_KEY = 'skeinPendingAsk';
const PENDING_ASK_TTL_MS = 60000;

const PAGE_MENU = [
  { id: 'skein-ask', kind: 'ask', message: 'menuAskSelection', contexts: ['selection'] },
  { id: 'skein-explain', kind: 'explain', message: 'menuExplainSelection', contexts: ['selection'] },
  { id: 'skein-translate', kind: 'translate', message: 'menuTranslateSelection', contexts: ['selection'] },
  { id: 'skein-summarize', kind: 'summarize', message: 'menuSummarizePage', contexts: ['page'] },
];

function createPageMenu() {
  chrome.contextMenus.removeAll(() => {
    for (const { id, message, contexts } of PAGE_MENU) {
      chrome.contextMenus.create({ id, contexts, title: chrome.i18n.getMessage(message) });
    }
  });
}

async function rememberAsk(ask) {
  await chrome.storage.session.set({ [PENDING_ASK_KEY]: ask });
  broadcast({ type: 'ask' });
}

let askTaken = Promise.resolve(null);

// The opening panel and the 'ask' event can both collect the same ask; one at a time means only one gets it.
function takeAsk() {
  askTaken = askTaken.then(readAndClearAsk, readAndClearAsk);
  return askTaken;
}

async function readAndClearAsk() {
  const { [PENDING_ASK_KEY]: ask } = await chrome.storage.session.get(PENDING_ASK_KEY);
  if (!ask) return null;
  await chrome.storage.session.remove(PENDING_ASK_KEY);
  return Date.now() - ask.at < PENDING_ASK_TTL_MS ? { kind: ask.kind, text: ask.text } : null;
}

function stopTurn(requestId) {
  const turn = state.agentTurns.get(requestId);
  if (turn) {
    turn.controller.abort();
    for (const [id, pending] of [...state.pendingPermission.entries()]) {
      if (pending.resolveLocal && pending.requestId === requestId) {
        settlePendingPermission(id, { decision: 'deny', always: false, readOnly: false });
      }
    }
    for (const [id, pending] of [...state.pendingConfirm.entries()]) {
      if (pending.resolveLocal && pending.requestId === requestId) settlePendingConfirm(id, false);
    }
  }
  sendToServer({ type: 'chat/stop', requestId });
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const item = PAGE_MENU.find(({ id }) => id === info.menuItemId);
  if (!item || !tab) return;
  // Chrome opens the panel only while the click is still being handled, so nothing may be awaited first.
  openPanel(tab);
  rememberAsk({ kind: item.kind, text: info.selectionText || '', at: Date.now() }).catch(() => undefined);
});

chrome.commands.onCommand.addListener((command) => {
  if (command !== 'stop-agent') return;
  const running = new Set([...state.agentTurns.keys(), ...state.scopeActiveRequests]);
  for (const requestId of running) stopTurn(requestId);
  broadcast({ type: 'stop-request' });
});

chrome.runtime.onInstalled.addListener(() => {
  createPageMenu();
  chrome.alarms.create('skein-connector-keepalive', { periodInMinutes: 1 });
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
  connectNative();
});
chrome.runtime.onStartup.addListener(() => connectNative());
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== 'skein-connector-keepalive') return;
  if (!keepaliveAlarmGuard.tryAcquire()) return;
  try {
    if (!state.nativeConnected) connectNative();
    if (state.connection !== 'connected' && state.client) connectBridge(state.client);
    if (state.ws && state.ws.readyState === WebSocket.OPEN) sendToServer({ type: 'ping' });
  } finally {
    keepaliveAlarmGuard.release();
  }
});
chrome.action.onClicked.addListener((tab) => openPanel(tab));

// Content scripts never touch storage, and a compromised page process must not read the model keys kept there.
void chrome.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' })?.catch(() => undefined);

// A restarted worker receives panel messages before storage has been read; answering from the
// empty state would report a configured agent as missing and could overwrite saved profiles.
const stateLoaded = Promise.allSettled([loadStandaloneState(), initPairingState()]);

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'skein-panel') return;
  if (!isExtensionPageSender(port.sender, chrome.runtime.getURL(''))) {
    port.disconnect();
    return;
  }
  state.panelPorts.add(port);
  if (!state.nativeConnected) connectNative();
  if (state.connection !== 'connected' && state.client) connectBridge(state.client);
  void Promise.all([stateLoaded, loadScope()]).then(async () => {
    try {
      port.postMessage({ type: 'bridge/event', event: { type: 'state', state: publicState() } });
      port.postMessage({ type: 'bridge/event', event: { type: 'scope-changed', ...(await scopeSnapshot()) } });
    } catch {
      state.panelPorts.delete(port);
    }
  });
  port.onDisconnect.addListener(() => state.panelPorts.delete(port));
  port.onMessage.addListener(async (msg) => {
    if (!msg || typeof msg.type !== 'string') return;
    await stateLoaded;
    if (msg.type === 'panel/send') {
      if (msg.requestId) {
        state.scopeActiveRequests.add(msg.requestId);
        void refreshScopeStatus();
      }
      await loadTargetState();
      if (!msg.tab?.id || isOwnExtensionUrl(msg.tab?.url)) {
        const realTab = await activeTab();
        if (realTab) {
          msg.tab = tabInfo(realTab);
          if (!msg.pageText && !forbidden(realTab.url)) {
            const ctx = await contextForTab(realTab).catch(() => null);
            if (ctx) msg.pageText = ctx.markdown || ctx.text || '';
          }
        }
      }
      if (msg.tab?.id && !isOwnExtensionUrl(msg.tab?.url)) {
        state.workingTab.use(msg.tab.id);
        state.targetState = bindTarget(state.targetState, DEFAULT_TARGET_KEY, {
          targetTabId: Number(msg.tab.id),
          origin: browserOrigin(msg.tab.url || '') || '',
        });
        void saveTargetState();
        void addToScope(Number(msg.tab.id), 'agent').catch(() => undefined);
      }
      const sent = sendToServer({
        type: 'chat/send',
        requestId: msg.requestId,
        params: {
          prompt: msg.prompt,
          chatId: msg.chatId,
          history: msg.history,
          modelId: msg.modelId,
          tab: msg.tab,
          selection: msg.selection,
          pageText: msg.pageText,
          tabs: msg.tabs,
          mode: msg.mode,
        },
      });
      if (!sent) {
        if (msg.requestId) void startStandaloneTurn(msg);
        else {
          state.scopeActiveRequests.delete(msg.requestId);
          void refreshScopeStatus();
        }
      }
    }
    if (msg.type === 'panel/stop') stopTurn(msg.requestId);
    if (msg.type === 'panel/confirm') {
      settlePendingConfirm(msg.id, Boolean(msg.approved));
    }
    if (msg.type === 'panel/user-continue') {
      settleWaitForUser(msg.id, 'continue');
    }
    if (msg.type === 'panel/user-cancel') {
      settleWaitForUser(msg.id, 'cancel');
    }
    if (msg.type === 'panel/permission') {
      settlePendingPermission(msg.id, {
        decision: msg.decision === 'allow' ? 'allow' : 'deny',
        always: Boolean(msg.always),
        readOnly: Boolean(msg.readOnly),
      });
    }
    if (msg.type === 'panel/refresh') {
      sendContextUpdate();
      port.postMessage({ type: 'bridge/event', event: { type: 'state', state: publicState() } });
      void broadcastScope();
    }
    if (msg.type === 'panel/site-remove') {
      if (state.connection === 'connected') sendToServer({ type: 'site/remove', origin: msg.origin });
      else if (state.standaloneSites[msg.origin]) {
        delete state.standaloneSites[msg.origin];
        void saveStandaloneSites();
        broadcastState();
      }
    }
    if (msg.type === 'panel/clear-log') {
      state.browserHooks = [];
      void storageSet({ skeinBrowserHooks: [] });
      broadcast({ type: 'browser-hooks', entries: [] });
      if (state.connection === 'connected') sendToServer({ type: 'log/clear' });
      else {
        state.standaloneLog = [];
        void storageSet({ [STANDALONE_LOG_KEY]: [] });
        broadcast({ type: 'action-log', entries: [] });
        broadcastState();
      }
    }
  });
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string') return false;
  if (!isExtensionPageSender(sender, chrome.runtime.getURL(''))) return false;
  void stateLoaded.then(() => {
    if (!handlePanelRequest(msg, sendResponse)) sendResponse();
  });
  return true;
});

function handlePanelRequest(msg, sendResponse) {
  if (msg.type === 'panel/refresh-models') {
    sendResponse({ ok: state.connection === 'connected' && sendToServer({ type: 'models/list' }) });
    return false;
  }
  if (msg.type === 'panel/state') {
    if (state.connection === 'connected') sendToServer({ type: 'models/list' });
    sendResponse(publicState());
    return false;
  }
  if (msg.type === 'panel/resume') {
    sendResponse(resumeTurn(msg.requestId));
    return false;
  }
  if (msg.type === 'panel/pair') {
    pair(msg.code, msg.port).then(sendResponse);
    return true;
  }
  if (msg.type === 'panel/disconnect') {
    disconnect().then(sendResponse);
    return true;
  }
  if (msg.type === 'panel/tab-context') {
    (async () => {
      let tab = msg.tabId ? await chrome.tabs.get(msg.tabId).catch(() => null) : await activeTab();
      if (tab && isOwnExtensionUrl(tab.url || tab.pendingUrl)) {
        tab = await activeTab();
        sendResponse({ tab: tabInfo(tab), context: await contextForTab(tab) });
        return;
      }
      if (tab?.incognito || (msg.tabId && tab?.url !== msg.url)) {
        sendResponse({ tab: null, context: null });
        return;
      }
      sendResponse({ tab: tabInfo(tab), context: await contextForTab(tab) });
    })();
    return true;
  }
  if (msg.type === 'panel/tabs') {
    chrome.tabs.query({}).then((tabs) => {
      sendResponse(tabs.filter((t) => !t.incognito && !forbidden(t.url)).map((t) => ({ id: t.id, title: t.title || '', url: t.url || '', active: Boolean(t.active) })));
    }).catch(() => sendResponse([]));
    return true;
  }
  if (msg.type === 'panel/activate-tab') {
    chrome.tabs.update(Number(msg.tabId), { active: true }).then(async () => {
      await sendContextUpdate();
      await broadcastScope();
      sendResponse({ ok: true });
    }).catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
  if (msg.type === 'panel/open-url') {
    runBrowserMethod('tabs/open', { url: msg.url, newTab: true, active: true })
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
  if (msg.type === 'panel/scope') {
    loadScope()
      .then(scopeSnapshot)
      .then(sendResponse)
      .catch((err) => sendResponse({ tabs: [], status: currentScopeStatus(), grouping: state.scopeGrouping, error: String(err) }));
    return true;
  }
  if (msg.type === 'panel/scope-add') {
    (async () => {
      const ok = await addToScope(Number(msg.tabId), 'user').catch(() => false);
      sendResponse({ ok, ...(await scopeSnapshot()) });
    })().catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
  if (msg.type === 'panel/scope-remove') {
    (async () => {
      const ok = await removeFromScope(Number(msg.tabId), { ungroup: true }).catch(() => false);
      sendResponse({ ok, ...(await scopeSnapshot()) });
    })().catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
  if (msg.type === 'panel/set-scope-grouping') {
    (async () => {
      const grouping = await setScopeGrouping(Boolean(msg.enabled));
      sendResponse({ ok: true, grouping, ...(await scopeSnapshot()) });
    })().catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
  if (msg.type === 'panel/allow-all-sites') {
    state.allowAllSites = Boolean(msg.value);
    state.fullAccess = state.allowAllSites && msg.fullAccess === true;
    void storageSet({ [ALLOW_ALL_SITES_KEY]: state.allowAllSites, skeinFullAccess: state.fullAccess });
    broadcast({ type: 'allow-all-sites', value: state.allowAllSites });
    broadcastState();
    sendResponse({ ok: true, value: state.allowAllSites });
    return false;
  }
  if (msg.type === 'panel/agent-cursor') {
    state.agentCursor = Boolean(msg.value);
    void storageSet({ [AGENT_CURSOR_KEY]: state.agentCursor });
    broadcastState();
    sendResponse({ ok: true, value: state.agentCursor });
    return false;
  }
  if (msg.type === 'panel/take-ask') {
    takeAsk().then(
      (ask) => sendResponse({ ok: true, ask }),
      () => sendResponse({ ok: false, ask: null }),
    );
    return true;
  }
  if (msg.type === 'panel/connect-native') {
    if (!state.nativeConnected) connectNative();
    sendResponse({ ok: true });
    return false;
  }
  if (msg.type === 'panel/agent-config-get') {
    const active = state.agentProfiles.find((p) => p.id === state.activeAgentProfileId);
    const cfg = active ? agentProfileConfig(active) : state.agentConfig || {};
    sendResponse({
      provider: cfg.provider === 'anthropic' ? 'anthropic' : 'openai',
      baseUrl: cfg.baseUrl || '',
      model: cfg.model || '',
      apiKey: cfg.apiKey || '',
      hasKey: Boolean(cfg.apiKey),
      configured: agentPublic().configured,
      activeProfileId: state.activeAgentProfileId,
      profileName: active ? active.name : '',
    });
    return false;
  }
  if (msg.type === 'panel/agent-profiles-get') {
    sendResponse({
      ok: true,
      profiles: state.agentProfiles,
      activeProfileId: state.activeAgentProfileId,
      config: state.agentConfig || {},
      agent: agentPublic(),
    });
    return false;
  }
  if (msg.type === 'panel/agent-config-save') {
    (async () => {
      const candidate = {
        provider: msg.provider === 'anthropic' ? 'anthropic' : 'openai',
        baseUrl: String(msg.baseUrl || '').trim(),
        model: String(msg.model || '').trim(),
        apiKey: String(msg.apiKey || '').trim(),
      };
      const valid = validateAgentConfig(candidate);
      if (!valid.ok) {
        sendResponse({ ok: false, error: valid.error });
        return;
      }
      const name = String(msg.name || '').trim();
      // S29-K7: an explicit empty profileId means "+ New profile"; only older callers omit it.
      const targetProfileId =
        msg.profileId !== undefined ? String(msg.profileId || '').trim() : state.activeAgentProfileId;
      const saved = upsertAgentProfile(
        state.agentProfiles.length ? state.agentProfiles : normalizeAgentProfiles(undefined, null),
        { ...candidate, ...(name ? { name } : {}) },
        targetProfileId,
      );
      state.agentProfiles = saved.profiles;
      state.activeAgentProfileId = saved.activeId;
      state.agentConfig = {
        provider: candidate.provider,
        baseUrl: candidate.baseUrl.replace(/\/+$/, ''),
        model: candidate.model,
        apiKey: candidate.apiKey,
      };
      await storageSet({
        [AGENT_PROFILES_KEY]: state.agentProfiles,
        [AGENT_ACTIVE_PROFILE_KEY]: state.activeAgentProfileId,
        [AGENT_CONFIG_KEY]: state.agentConfig,
      });
      broadcastState();
      sendResponse({
        ok: true,
        agent: agentPublic(),
        profiles: state.agentProfiles,
        activeProfileId: state.activeAgentProfileId,
        config: state.agentConfig,
      });
    })().catch((err) => sendResponse({ ok: false, error: redactSecret(String(err), state.agentConfig?.apiKey || '') }));
    return true;
  }
  if (msg.type === 'panel/agent-profile-select') {
    (async () => {
      const id = String(msg.profileId || '').trim();
      const profile = state.agentProfiles.find((p) => p.id === id);
      if (!profile) {
        sendResponse({ ok: false, error: 'Profile not found.' });
        return;
      }
      state.activeAgentProfileId = profile.id;
      state.agentConfig = agentProfileConfig(profile);
      await storageSet({
        [AGENT_PROFILES_KEY]: state.agentProfiles,
        [AGENT_ACTIVE_PROFILE_KEY]: state.activeAgentProfileId,
        [AGENT_CONFIG_KEY]: state.agentConfig,
      });
      broadcastState();
      sendResponse({
        ok: true,
        profiles: state.agentProfiles,
        activeProfileId: state.activeAgentProfileId,
        config: state.agentConfig,
        agent: agentPublic(),
      });
    })().catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
  if (msg.type === 'panel/agent-profile-delete') {
    (async () => {
      const id = String(msg.profileId || '').trim();
      const next = state.agentProfiles.filter((p) => p.id !== id);
      if (next.length === state.agentProfiles.length) {
        sendResponse({ ok: false, error: 'Profile not found.' });
        return;
      }
      state.agentProfiles = next;
      if (state.activeAgentProfileId === id) {
        state.activeAgentProfileId = next[0]?.id || '';
        state.agentConfig = next[0] ? agentProfileConfig(next[0]) : null;
      }
      await storageSet({
        [AGENT_PROFILES_KEY]: state.agentProfiles,
        [AGENT_ACTIVE_PROFILE_KEY]: state.activeAgentProfileId,
        [AGENT_CONFIG_KEY]: state.agentConfig,
      });
      broadcastState();
      sendResponse({
        ok: true,
        profiles: state.agentProfiles,
        activeProfileId: state.activeAgentProfileId,
        config: state.agentConfig || {},
        agent: agentPublic(),
      });
    })().catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
  if (msg.type === 'panel/agent-test') {
    (async () => {
      const stored = state.agentConfig || {};
      const candidate = {
        provider: msg.provider === 'anthropic' ? 'anthropic' : 'openai',
        baseUrl: String(msg.baseUrl || '').trim(),
        model: String(msg.model || '').trim(),
        apiKey: String(msg.apiKey || '').trim() || (stored.apiKey && String(stored.baseUrl || '').replace(/\/+$/, '') === String(msg.baseUrl || '').trim().replace(/\/+$/, '') ? stored.apiKey : ''),
      };
      const valid = validateAgentConfig(candidate);
      if (!valid.ok) {
        sendResponse({ ok: false, error: valid.error });
        return;
      }
      const result = await testProviderConnection(candidate, { fetchImpl: (...args) => fetch(...args) });
      sendResponse(result);
    })().catch((err) => sendResponse({ ok: false, error: redactSecret(String(err), state.agentConfig?.apiKey || '') }));
    return true;
  }
  if (msg.type === 'panel/agent-load-models') {
    (async () => {
      const stored = state.agentConfig || {};
      const candidate = {
        provider: msg.provider === 'anthropic' ? 'anthropic' : 'openai',
        baseUrl: String(msg.baseUrl || '').trim(),
        apiKey: String(msg.apiKey || '').trim() || (stored.apiKey && String(stored.baseUrl || '').replace(/\/+$/, '') === String(msg.baseUrl || '').trim().replace(/\/+$/, '') ? stored.apiKey : ''),
      };
      const result = await listProviderModels(candidate, { fetchImpl: (...args) => fetch(...args) });
      sendResponse(result);
    })().catch((err) => sendResponse({ ok: false, error: redactSecret(String(err), state.agentConfig?.apiKey || '') }));
    return true;
  }
  return false;
}

chrome.tabs.onActivated.addListener(() => {
  void sendContextUpdate();
  void broadcastScope();
});
chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status === 'complete' || info.active) void sendContextUpdate();
  if (info.groupId !== undefined) void handleTabGroupChange(tabId, info.groupId, tab?.windowId);
  if (info.url !== undefined && isForbiddenTabUrl(info.url)) {
    state.diagnostics.clearTab(tabId);
    void removeFromScope(tabId, { ungroup: false });
  } else if (info.url !== undefined || info.title !== undefined || info.favIconUrl !== undefined) {
    if (info.url !== undefined) {
      const newOrigin = browserOrigin(info.url);
      if (newOrigin) state.diagnostics.onOriginChange(tabId, newOrigin);
    }
    void loadScope().then(() => {
      if (isTabInScope(state.scope, tabId)) void broadcastScope();
    });
  }
});
chrome.tabs.onRemoved.addListener((tabId, removeInfo) => {
  state.cursorAt.delete(tabId);
  state.diagnostics.clearTab(tabId);
  state.workingTab.forget(tabId);
  state.confirmTokens.invalidateForTab(tabId);
  state.targetState = forgetRemovedTargetTab(state.targetState, tabId);
  void saveTargetState();
  void forgetRemovedTab(tabId, removeInfo?.windowId ?? -1);
});
chrome.webNavigation.onCommitted.addListener((details) => {
  if (details.frameId === 0) {
    state.confirmTokens.invalidateForTab(details.tabId);
    void sendContextUpdate();
  }
});

async function initPairingState() {
  const all = await storageGet(null);
  const selected = selectStoredToken(all, null);
  if (selected.token) {
    if (selected.migrateFrom) await storageSet(migratedStorageValues(selected.token, selected.migrateFrom));
    state.hasToken = true;
    state.pairedAt = Number(all[PAIRED_AT_KEY]) || 0;
    if (state.connection === 'idle') setConnection('disconnected', 'Skein is not running');
  } else if (state.connection === 'idle') {
    state.hasToken = false;
    setConnection('pairing');
  }
}

// Service-worker internals for extension E2E tests (not reachable from web pages).
globalThis.__skeinBackground = {
  state,
  connectBridge,
  disconnect,
  pair,
  publicState,
  enforceActionPolicy,
  runBrowserMethod,
  waitForUserAction,
  settleWaitForUser,
  restoreTaskStateOnStartup,
  getCdp,
};

void loadScope();
void restoreTaskStateOnStartup();
connectNative();
