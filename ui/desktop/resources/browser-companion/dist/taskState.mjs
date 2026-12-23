// Service-worker recovery state (inFlight/checkpoint protocol), alarm deduplication,
// opt-in sanitized restart plan, and 1000-entry byte-rotated redacted action log.

import { sanitizeUrl } from './diagnostics.mjs';

export const TASK_STATE_KEY = 'skein.taskState';
export const PERSISTED_PLAN_KEY = 'skein.persistedPlan';
export const LOG_MAX_ENTRIES = 1000;
export const LOG_MAX_BYTES = 512 * 1024;

function byteLen(str) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(String(str || '')).byteLength;
  return String(str || '').length;
}

export function createTaskState({ taskId = '', target = null, taskNotes = '', next = [] } = {}) {
  return {
    taskId: String(taskId || `task-${Date.now()}`),
    stepId: 0,
    status: 'idle',
    taskNotes: String(taskNotes || '').slice(0, 1000),
    done: [],
    next: Array.isArray(next) ? next.map((s) => String(s || '').slice(0, 200)).slice(0, 100) : [],
    target: target
      ? {
          tabId: Number(target.tabId) || 0,
          frameId: Number(target.frameId) || 0,
          documentId: String(target.documentId || ''),
          origin: String(target.origin || ''),
        }
      : null,
    inFlight: null,
    checkpoint: null,
    cancelled: false,
    updatedAt: Date.now(),
  };
}

/**
 * Records an action as in-flight BEFORE dispatching it so a worker restart knows
 * whether a side effect may already have occurred.
 */
export function markInFlight(task, { stepId, actionKind, sideEffect = false, target = '' } = {}) {
  const step = Number(stepId) || (task?.stepId || 0) + 1;
  return {
    ...task,
    stepId: step,
    status: 'running',
    inFlight: {
      stepId: step,
      actionKind: String(actionKind || ''),
      sideEffect: Boolean(sideEffect),
      target: String(target || '').slice(0, 120),
      startedAt: Date.now(),
    },
    updatedAt: Date.now(),
  };
}

/**
 * Records a verified checkpoint AFTER the action outcome is confirmed.
 */
export function commitCheckpoint(task, { stepId, summary = '' } = {}) {
  const step = Number(stepId) || task?.stepId || 0;
  const done = Array.isArray(task?.done) ? [...task.done] : [];
  if (!done.includes(step)) done.push(step);
  return {
    ...task,
    stepId: step,
    status: 'running',
    done,
    inFlight: null,
    checkpoint: {
      stepId: step,
      summary: String(summary || '').slice(0, 200),
      at: Date.now(),
    },
    updatedAt: Date.now(),
  };
}

export function cancelTask(task) {
  return {
    ...task,
    status: 'cancelled',
    inFlight: null,
    cancelled: true,
    updatedAt: Date.now(),
  };
}

/**
 * Decides what a restarted service worker should do with saved task state.
 * Never resumes cancelled tasks and NEVER replays uncertain side-effecting inFlight actions.
 */
export function evaluateRecovery(task, { tabExists = false, sameOrigin = false, hasPermission = false } = {}) {
  if (!task || typeof task !== 'object') return { action: 'ignore', reason: 'no-task' };
  if (task.cancelled || task.status === 'cancelled') return { action: 'ignore', reason: 'cancelled' };
  if (task.status === 'done' || task.status === 'idle') return { action: 'ignore', reason: task.status };
  if (!tabExists) return { action: 'pause', code: 'DETACHED', reason: 'target-tab-closed' };
  if (!sameOrigin || !hasPermission) return { action: 'pause', code: 'NO_HOST_PERMISSION', reason: 'origin-or-permission-changed' };
  if (task.inFlight && task.inFlight.sideEffect) {
    return {
      action: 'pause',
      code: 'CONFIRM_REQUIRED',
      reason: 'uncertain-side-effect',
      stepId: task.inFlight.stepId,
    };
  }
  return {
    action: 'resume',
    stepId: task.checkpoint?.stepId ?? task.stepId ?? 0,
    retrySafeInFlight: Boolean(task.inFlight && !task.inFlight.sideEffect),
  };
}

/**
 * Produces a secret-free plan snapshot safe for opt-in chrome.storage.local persistence
 * across full browser restarts (requires explicit user confirmation before resuming).
 */
export function sanitizePlanForLocalStorage(task) {
  if (!task || task.cancelled) return null;
  return {
    taskId: String(task.taskId || ''),
    stepId: Number(task.stepId) || 0,
    done: Array.isArray(task.done) ? task.done.slice(-200) : [],
    next: Array.isArray(task.next) ? task.next.map((s) => String(s || '').slice(0, 160)).slice(0, 100) : [],
    origin: String(task.target?.origin || ''),
    requiresUserConfirm: true,
    savedAt: Date.now(),
  };
}

/**
 * Prevents duplicate chrome.alarms wakeups from launching a second concurrent runner.
 */
export function createAlarmGuard() {
  let running = false;
  return {
    tryAcquire() {
      if (running) return false;
      running = true;
      return true;
    },
    release() {
      running = false;
    },
    isRunning() {
      return running;
    },
  };
}

/**
 * Appends a redacted action-log entry with both count (1000) and byte-size (512 KiB) rotation.
 * Strips form values, query text, clipboard content, secrets, and private URL query/hash strings.
 */
export function appendActionLog(existingEntries = [], rawEntry = {}, { maxEntries = LOG_MAX_ENTRIES, maxBytes = LOG_MAX_BYTES } = {}) {
  const safe = {
    id: String(rawEntry.id || `act-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`),
    at: Number(rawEntry.at) || Date.now(),
    instanceId: String(rawEntry.instanceId || 'standalone'),
    browserType: String(rawEntry.browserType || 'chrome'),
    action: String(rawEntry.action || rawEntry.actionType || 'Browser action').slice(0, 120),
    actionType: String(rawEntry.actionType || rawEntry.action || 'action').slice(0, 60),
    tabId: Number.isInteger(Number(rawEntry.tabId)) ? Number(rawEntry.tabId) : 0,
    tabTitle: String(rawEntry.tabTitle || '').slice(0, 120),
    tabUrl: sanitizeUrl(rawEntry.tabUrl || ''),
    detail: sanitizeUrl(String(rawEntry.detail || '').slice(0, 160)),
    target: String(rawEntry.target || '').slice(0, 80),
    outcome: rawEntry.outcome === 'ok' || rawEntry.outcome === 'denied' || rawEntry.outcome === 'error' ? rawEntry.outcome : 'ok',
    outcomeCode: String(rawEntry.outcomeCode || (rawEntry.outcome === 'ok' ? 'OK' : '')).slice(0, 40),
    durationMs: typeof rawEntry.durationMs === 'number' ? Math.max(0, Math.round(rawEntry.durationMs)) : 0,
  };
  const next = [...(Array.isArray(existingEntries) ? existingEntries : []), safe];
  while (next.length > maxEntries) next.shift();
  while (next.length > 1 && byteLen(JSON.stringify(next)) > maxBytes) next.shift();
  return next;
}
