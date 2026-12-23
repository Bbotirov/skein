// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  LOG_MAX_ENTRIES,
  appendActionLog,
  cancelTask,
  commitCheckpoint,
  createAlarmGuard,
  createTaskState,
  evaluateRecovery,
  markInFlight,
  sanitizePlanForLocalStorage,
} from '../../../resources/browser-companion/extension/taskState.mjs';

describe('taskState.mjs (Stage 7 SW recovery, alarm guard & 1000-entry log)', () => {
  it('simulates 40 steps with worker restarts and never replays uncertain side-effecting inFlight', () => {
    let task = createTaskState({
      taskId: 't40',
      target: { tabId: 12, frameId: 0, documentId: 'doc-1', origin: 'https://app.test' },
      next: ['step-1', 'step-2'],
    });

    for (let step = 1; step <= 40; step += 1) {
      task = markInFlight(task, { stepId: step, actionKind: step === 20 ? 'submit' : 'read', sideEffect: step === 20 });
      if (step === 10 || step === 30) {
        // Worker stops after a safe checkpointed step -> resume cleanly
        task = commitCheckpoint(task, { stepId: step, summary: `ok-${step}` });
        const rec = evaluateRecovery(task, { tabExists: true, sameOrigin: true, hasPermission: true });
        expect(rec).toMatchObject({ action: 'resume', stepId: step });
        continue;
      }
      if (step === 20) {
        // Worker stops mid-flight on a side-effecting submit -> MUST pause, never replay!
        const rec = evaluateRecovery(task, { tabExists: true, sameOrigin: true, hasPermission: true });
        expect(rec).toMatchObject({ action: 'pause', code: 'CONFIRM_REQUIRED', reason: 'uncertain-side-effect', stepId: 20 });
      }
      task = commitCheckpoint(task, { stepId: step, summary: `ok-${step}` });
    }
    expect(task.done).toHaveLength(40);
    expect(new Set(task.done).size).toBe(40);
  });

  it('never resumes a cancelled task and guards against duplicate alarm wakeups', () => {
    const task = cancelTask(markInFlight(createTaskState({ target: { tabId: 1, origin: 'https://a.test' } }), { stepId: 1, actionKind: 'click' }));
    expect(evaluateRecovery(task, { tabExists: true, sameOrigin: true, hasPermission: true })).toEqual({ action: 'ignore', reason: 'cancelled' });
    expect(sanitizePlanForLocalStorage(task)).toBeNull();

    const guard = createAlarmGuard();
    expect(guard.tryAcquire()).toBe(true);
    expect(guard.tryAcquire()).toBe(false);
    guard.release();
    expect(guard.tryAcquire()).toBe(true);
  });

  it('rotates action log at 1000 entries and strips secret query params', () => {
    let entries: Array<Record<string, unknown>> = [];
    for (let i = 0; i < 1010; i += 1) {
      entries = appendActionLog(entries, {
        action: 'click',
        tabId: 5,
        tabUrl: `https://a.test/page?token=secret${i}&ok=1#frag`,
        outcome: 'ok',
        durationMs: 12,
      });
    }
    expect(entries.length).toBe(LOG_MAX_ENTRIES);
    expect(entries[0].tabUrl).not.toContain('secret');
    expect(entries[0].tabUrl).not.toContain('#frag');
  });
});
