import { describe, expect, it } from 'vitest';
import { collectBackgroundTaskDots } from '../components/BackgroundTasksPill';
import type { TaskItem } from '../store/sessionStore';

function mkTask(over: Partial<TaskItem>): TaskItem {
  return {
    id: 't1',
    title: 'Task',
    workspaceId: null,
    cwd: '',
    modelId: 'm',
    effort: 'medium',
    contextWindow: 128000,
    contextPercent: 0,
    status: 'idle',
    pinned: false,
    archived: false,
    unread: false,
    updatedAt: '',
    messages: [],
    queuedPrompts: [],
    ...over,
  };
}

describe('H8 BackgroundTasksPill dot aggregation', () => {
  it('counts running bg processes, other active/waiting/queued tasks, and running subagents', () => {
    const res = collectBackgroundTaskDots({
      activeTaskId: 'current',
      backgroundProcesses: [
        {
          id: 'bg:1',
          sessionId: 'current',
          toolCallId: 'c1',
          toolName: 'bg_start',
          command: 'npm run dev',
          cwd: '',
          pid: 123,
          status: 'running',
          exitCode: null,
          output: '',
          startedAt: '2026-12-13T00:00:00.000Z',
          kind: 'background',
        },
        {
          id: 'p:2',
          sessionId: 'current',
          toolCallId: 'c2',
          toolName: 'shell',
          command: 'echo ok',
          cwd: '',
          pid: null,
          status: 'done',
          exitCode: 0,
          output: 'ok',
          startedAt: '2026-12-13T00:00:00.000Z',
          kind: 'tool',
        },
      ],
      tasks: [
        mkTask({ id: 'current', status: 'running' }),
        mkTask({ id: 'other-run', status: 'running' }),
        mkTask({ id: 'other-wait', status: 'waiting' }),
        mkTask({ id: 'other-q', status: 'idle', queuedPrompts: [{ prompt: 'next', attachments: [] }] }),
      ],
      subagentEntries: {
        sub1: { parentSessionId: 'current', subagentSessionId: 'sub1', phase: 'live', failures: 0, trackedAt: 1 },
        sub2: {
          parentSessionId: 'current',
          subagentSessionId: 'sub2',
          phase: 'idle',
          failures: 0,
          trackedAt: 1,
          activity: {
            parentSessionId: 'current',
            subagentSessionId: 'sub2',
            status: 'completed',
            statusSource: 'final_output',
            toolCallCount: 0,
            items: [],
            fetchedAt: 2,
          },
        },
      },
    });
    expect(res.count).toBe(5);
    expect(res.dots).toEqual(['run', 'run', 'run', 'attention', 'queue']);
  });

  it('returns 0 when nothing runs in background', () => {
    expect(
      collectBackgroundTaskDots({
        activeTaskId: 'current',
        backgroundProcesses: [],
        tasks: [mkTask({ id: 'current', status: 'running' })],
        subagentEntries: {},
      }),
    ).toEqual({ count: 0, dots: [] });
  });
});
