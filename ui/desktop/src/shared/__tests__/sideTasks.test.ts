import { describe, expect, it } from 'vitest';
import {
  SIDE_TASK_MAX,
  SIDE_TASK_SELECTED_MESSAGE_MAX,
  SIDE_TASK_TTL_MS,
  buildSideTaskContext,
  canCreateSideTask,
  clampFileAccessToParent,
  clampPresetToParent,
  countOpenableSideTasks,
  isSideTaskExpired,
  resolveActiveSideTask,
  sideTaskErrorCode,
  sideTaskExpiresAt,
  sideTaskInheritance,
  sideTaskRemainingMs,
  sideTaskTitleFrom,
  sideTasksOfParent,
  type SideTaskLike,
} from '../sideTasks';
import { useSideTasksStore } from '../../renderer/store/sideTasksStore';

const NOW = Date.parse('2026-12-15T12:00:00.000Z');
const hoursAgo = (h: number) => new Date(NOW - h * 60 * 60 * 1000).toISOString();

describe('S22a side tasks: TTL, limit and inherited context', () => {
  it('expires 24 hours after creation (boundary exact)', () => {
    expect(SIDE_TASK_TTL_MS).toBe(24 * 60 * 60 * 1000);
    expect(sideTaskExpiresAt(hoursAgo(1))).toBe(Date.parse(hoursAgo(1)) + SIDE_TASK_TTL_MS);
    expect(isSideTaskExpired(hoursAgo(23.99), NOW)).toBe(false);
    expect(isSideTaskExpired(hoursAgo(24), NOW)).toBe(true);
    expect(isSideTaskExpired(hoursAgo(30), NOW)).toBe(true);
    expect(isSideTaskExpired(hoursAgo(-1), NOW)).toBe(false);
    // Missing / broken timestamps never make a side task vanish by accident.
    expect(isSideTaskExpired(undefined, NOW)).toBe(false);
    expect(isSideTaskExpired('not-a-date', NOW)).toBe(false);
    expect(sideTaskRemainingMs(hoursAgo(23), NOW)).toBe(60 * 60 * 1000);
    expect(sideTaskRemainingMs(hoursAgo(25), NOW)).toBe(0);
  });

  it('limits a parent to 5 non-expired side tasks, counting closed recoverable ones', () => {
    expect(SIDE_TASK_MAX).toBe(5);
    const four = [hoursAgo(1), hoursAgo(2), hoursAgo(3), hoursAgo(4)].map((createdAt) => ({ createdAt }));
    expect(countOpenableSideTasks(four, NOW)).toBe(4);
    expect(canCreateSideTask(four, NOW)).toBe(true);
    const five = [...four, { createdAt: hoursAgo(5) }];
    expect(canCreateSideTask(five, NOW)).toBe(false);
    // Expired side tasks free a slot without waiting for cleanup.
    const withExpired = [{ createdAt: hoursAgo(25) }, ...four];
    expect(countOpenableSideTasks(withExpired, NOW)).toBe(4);
    expect(canCreateSideTask(withExpired, NOW)).toBe(true);
  });

  it('groups side tasks by parent, keeps creation order and resolves the active tab', () => {
    const tasks: Array<SideTaskLike & { title: string; isSideTask?: boolean }> = [
      { id: 'main-1', title: 'Main', createdAt: hoursAgo(10) },
      { id: 'side-b', title: 'B', sideTask: true, isSideTask: true, parentSessionId: 'main-1', createdAt: hoursAgo(2) },
      { id: 'side-a', title: 'A', sideTask: true, isSideTask: true, parentSessionId: 'main-1', createdAt: hoursAgo(3) },
      { id: 'side-c', title: 'C', sideTask: true, isSideTask: true, parentSessionId: 'main-1', createdAt: hoursAgo(1), sideClosed: true },
      { id: 'side-x', title: 'X', sideTask: true, isSideTask: true, parentSessionId: 'main-2', createdAt: hoursAgo(1) },
      { id: 'side-old', title: 'Old', sideTask: true, isSideTask: true, parentSessionId: 'main-1', createdAt: hoursAgo(25) },
      { id: 'fork-1', title: 'Fork (isSideTask without sideTask flag)', isSideTask: true, parentSessionId: 'main-1', createdAt: hoursAgo(1) },
    ];
    const sides = sideTasksOfParent(tasks, 'main-1');
    expect(sides.map((t) => t.id)).toEqual(['side-old', 'side-a', 'side-b', 'side-c']);
    expect(sideTasksOfParent(tasks, null)).toEqual([]);

    const openSide = sides.filter((t) => t.id !== 'side-old');
    expect(resolveActiveSideTask(openSide, 'side-a', NOW)?.id).toBe('side-a');
    expect(resolveActiveSideTask(openSide, 'side-b', NOW)?.id).toBe('side-b');
    // Closed recoverable tab falls back to the main task.
    expect(resolveActiveSideTask(openSide, 'side-c', NOW)).toBeNull();
    // Missing id or no selection → main task.
    expect(resolveActiveSideTask(openSide, 'nope', NOW)).toBeNull();
    expect(resolveActiveSideTask(openSide, null, NOW)).toBeNull();
    // Expired side task can never become the active tab.
    expect(resolveActiveSideTask(sides, 'side-old', NOW)).toBeNull();
  });

  it('builds inherited context from the parent title + recap (+ selected message), never the full history', () => {
    const ctx = buildSideTaskContext({
      parentTitle: 'Refactor billing module',
      recapLines: ['Goal: split invoice code', 'Changed 2 files: invoice.ts, tax.ts', 'Result: tests pass'],
      selectedMessage: 'Why is tax rounded twice in invoice.ts?',
    });
    expect(ctx).toContain('Parent task: Refactor billing module');
    expect(ctx).toContain('- Goal: split invoice code');
    expect(ctx).toContain('- Changed 2 files: invoice.ts, tax.ts');
    expect(ctx).toContain('Selected message from the parent task:');
    expect(ctx).toContain('Why is tax rounded twice in invoice.ts?');
    expect(ctx).toContain('full history is intentionally not copied');

    const plain = buildSideTaskContext({ parentTitle: 'Task A', recapLines: [] });
    expect(plain).toContain('Parent recap: (no recap yet)');
    expect(plain).not.toContain('Selected message from the parent task');

    const long = buildSideTaskContext({
      parentTitle: 'T',
      recapLines: ['1', '2', '3', '4', '5', '6'],
      selectedMessage: 'x'.repeat(SIDE_TASK_SELECTED_MESSAGE_MAX + 500),
    });
    expect(long).not.toContain('- 6');
    expect(long.length).toBeLessThan(SIDE_TASK_SELECTED_MESSAGE_MAX + 1000);
    expect(long).toContain('…');

    expect(sideTaskTitleFrom('Refactor billing module')).toBe('Side: Refactor billing module');
    expect(sideTaskTitleFrom('Refactor billing module', '# Why is tax rounded twice?\nmore')).toBe('Side: Why is tax rounded twice?');
    expect(sideTaskTitleFrom('', '')).toBe('Side: Side task');
  });

  it('never widens permissions or file access beyond the parent', () => {
    expect(clampPresetToParent('askEveryTime', 'askEveryTime')).toBe('askEveryTime');
    expect(clampPresetToParent('autoApprove', 'autoApprove')).toBe('autoApprove');
    expect(clampPresetToParent('fullAccess', 'askEveryTime')).toBe('askEveryTime');
    expect(clampPresetToParent('fullAccess', 'autoApprove')).toBe('autoApprove');
    expect(clampPresetToParent('autoApprove', 'askEveryTime')).toBe('askEveryTime');
    expect(clampPresetToParent('autoApprove', undefined, 'askEveryTime')).toBe('askEveryTime');
    expect(clampPresetToParent('askEveryTime', 'fullAccess')).toBe('askEveryTime');

    expect(clampFileAccessToParent('all', 'workspace')).toBe('workspace');
    expect(clampFileAccessToParent('all', undefined)).toBe('workspace');
    expect(clampFileAccessToParent('all', 'all')).toBe('all');
    expect(clampFileAccessToParent('workspace', 'all')).toBe('workspace');
    expect(clampFileAccessToParent(undefined, 'all')).toBe('workspace');

    expect(
      sideTaskInheritance(
        {
          title: 'P',
          cwd: 'C:/repo',
          workspaceId: 'ws1',
          modelId: 'm1',
          reasoningEffort: 'high',
          permissionMode: 'askEveryTime',
          fileAccess: 'workspace',
          readOnlyRoots: ['C:/docs'],
          agentLabel: 'Agent: X',
        },
        'fullAccess',
      ),
    ).toMatchObject({
      cwd: 'C:/repo',
      workspaceId: 'ws1',
      modelId: 'm1',
      reasoningEffort: 'high',
      permissionMode: 'askEveryTime',
      fileAccess: 'workspace',
      readOnlyRoots: ['C:/docs'],
      agentLabel: 'Agent: X',
    });
    // Parent without an explicit preset falls back to the default preset.
    expect(sideTaskInheritance({ cwd: 'C:/repo' }, 'autoApprove').permissionMode).toBe('autoApprove');
  });

  it('parses side task error codes from bridge messages', () => {
    expect(sideTaskErrorCode('SIDE_TASK_LIMIT: up to 5')).toBe('SIDE_TASK_LIMIT');
    expect(sideTaskErrorCode("Error invoking remote method 'side-tasks:create': Error: SIDE_TASK_EXPIRED: gone")).toBe('SIDE_TASK_EXPIRED');
    expect(sideTaskErrorCode('something else')).toBeNull();
  });
});

describe('S22a side task tab store', () => {
  it('tracks the active side tab per parent and falls back cleanly on close', () => {
    const store = useSideTasksStore.getState();
    store.openSideTask('main-1', 'side-a');
    store.openSideTask('main-2', 'side-x');
    expect(useSideTasksStore.getState().getActiveSideTaskId('main-1')).toBe('side-a');
    expect(useSideTasksStore.getState().getActiveSideTaskId('main-2')).toBe('side-x');
    expect(useSideTasksStore.getState().getActiveSideTaskId(null)).toBeNull();

    // Closing a different tab keeps the active one.
    useSideTasksStore.getState().closeSideTaskTab('main-1', 'side-b');
    expect(useSideTasksStore.getState().getActiveSideTaskId('main-1')).toBe('side-a');
    // Closing the active tab returns to Main task.
    useSideTasksStore.getState().closeSideTaskTab('main-1', 'side-a');
    expect(useSideTasksStore.getState().getActiveSideTaskId('main-1')).toBeNull();
    expect(useSideTasksStore.getState().getActiveSideTaskId('main-2')).toBe('side-x');

    // Opening again then Close all only clears tabs that were closed (or all when no ids given).
    useSideTasksStore.getState().openSideTask('main-1', 'side-a');
    useSideTasksStore.getState().closeAllTabs('main-1', ['side-b']);
    expect(useSideTasksStore.getState().getActiveSideTaskId('main-1')).toBe('side-a');
    useSideTasksStore.getState().closeAllTabs('main-1');
    expect(useSideTasksStore.getState().getActiveSideTaskId('main-1')).toBeNull();
    useSideTasksStore.getState().openSideTask('main-1', 'side-a');
    useSideTasksStore.getState().closeAllTabs('main-1', ['side-a', 'side-b']);
    expect(useSideTasksStore.getState().getActiveSideTaskId('main-1')).toBeNull();
    useSideTasksStore.getState().showMain('main-2');
    expect(useSideTasksStore.getState().getActiveSideTaskId('main-2')).toBeNull();
  });
});
