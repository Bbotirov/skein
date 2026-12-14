import { describe, expect, it } from 'vitest';
import { resolveSidebarTaskState } from '../components/sidebarTaskState';
import type { TranscriptMessage } from '../../shared/chat';

function assistantErrorMsg(): TranscriptMessage {
  return {
    id: 'm1',
    role: 'assistant',
    blocks: [],
    timestamp: new Date().toISOString(),
    status: 'error',
    errorMessage: 'Failed',
  };
}

describe('resolveSidebarTaskState (P7)', () => {
  it('resolves all 6 visual states cleanly', () => {
    expect(
      resolveSidebarTaskState(
        { id: 't1', status: 'running', unread: false, messages: [] },
        { pendingApprovalIds: {}, askUserTaskId: 't1' },
      ),
    ).toBe('question');

    expect(
      resolveSidebarTaskState(
        { id: 't2', status: 'running', unread: false, messages: [] },
        { pendingApprovalIds: { t2: { approvalId: 'a1' } }, askUserTaskId: null },
      ),
    ).toBe('approval');

    expect(
      resolveSidebarTaskState(
        { id: 't2b', status: 'waiting', unread: false, messages: [] },
        { pendingApprovalIds: {}, askUserTaskId: null },
      ),
    ).toBe('approval');

    expect(
      resolveSidebarTaskState(
        { id: 't3', status: 'running', unread: true, messages: [] },
        { pendingApprovalIds: {}, askUserTaskId: null },
      ),
    ).toBe('running');

    expect(
      resolveSidebarTaskState(
        { id: 't4', status: 'failed', unread: false, messages: [] },
        { pendingApprovalIds: {}, askUserTaskId: null },
      ),
    ).toBe('error');

    expect(
      resolveSidebarTaskState(
        { id: 't4b', status: 'idle', unread: true, messages: [assistantErrorMsg()] },
        { pendingApprovalIds: {}, askUserTaskId: null },
      ),
    ).toBe('error');

    expect(
      resolveSidebarTaskState(
        { id: 't5', status: 'idle', unread: true, messages: [] },
        { pendingApprovalIds: {}, askUserTaskId: null },
      ),
    ).toBe('unread');

    expect(
      resolveSidebarTaskState(
        { id: 't6', status: 'idle', unread: false, messages: [] },
        { pendingApprovalIds: {}, askUserTaskId: null },
      ),
    ).toBe('idle');
  });

  it('prefers question > approval > running > error > unread > idle', () => {
    const task = {
      id: 't-all',
      status: 'failed' as const,
      unread: true,
      messages: [assistantErrorMsg()],
    };
    expect(
      resolveSidebarTaskState(task, {
        pendingApprovalIds: { 't-all': true },
        askUserTaskId: 't-all',
      }),
    ).toBe('question');
    expect(
      resolveSidebarTaskState(task, {
        pendingApprovalIds: { 't-all': true },
        askUserTaskId: null,
      }),
    ).toBe('approval');
  });
});
