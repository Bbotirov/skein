import { describe, expect, it } from 'vitest';
import type { ToolCallItem } from '../../shared/chat';
import type { SubagentActivity } from '../../shared/subagents';
import {
  formatSubagentTranscriptMarkdown,
  nextPhaseAfterFetch,
  resolveSubagentView,
  shouldKeepPolling,
  SUBAGENT_LIVE_WINDOW_MS,
  SUBAGENT_MAX_FAILURES,
  subagentDurationSec,
  useSubagentStore,
  type SubagentEntry,
} from '../store/subagentStore';
import { computeActivityWindow, subagentTaskTitle } from '../components/transcript/SubagentCard';
import { collectSubagentTools, splitToolsForSubagents } from '../components/transcript/subagentGrouping';

const activity = (over: Partial<SubagentActivity> = {}): SubagentActivity => ({
  parentSessionId: 'p',
  subagentSessionId: 's1',
  status: 'running',
  statusSource: 'running',
  toolCallCount: 0,
  items: [],
  fetchedAt: 0,
  ...over,
});
const entry = (over: Partial<SubagentEntry> = {}): SubagentEntry => ({
  parentSessionId: 'p',
  subagentSessionId: 's1',
  phase: 'loading',
  failures: 0,
  trackedAt: 0,
  ...over,
});
const delegate = (over: Partial<ToolCallItem> = {}): ToolCallItem => ({
  id: 'call_1',
  name: 'RunSubagent',
  summary: 'Create hello.html',
  status: 'done',
  subagent: { instructions: 'Create hello.html\nwith <h1>Hello</h1>', subagentSessionId: 's1' },
  ...over,
});

describe('subagent feed phases', () => {
  it('loading → live → idle, polling only while needed', () => {
    const live = nextPhaseAfterFetch(entry(), { ok: true, activity: activity() }, 1000);
    expect(live.phase).toBe('live');
    expect(shouldKeepPolling(live.phase)).toBe(true);
    const idle = nextPhaseAfterFetch(entry(live), { ok: true, activity: activity({ status: 'completed' }) }, 2000);
    expect(idle.phase).toBe('idle');
    expect(shouldKeepPolling(idle.phase)).toBe(false);
  });

  it('reconnects on errors and gives up as unavailable', () => {
    let e = entry({ activity: activity(), phase: 'live' });
    const first = nextPhaseAfterFetch(e, { ok: false }, 0);
    expect(first.phase).toBe('reconnecting');
    for (let i = 0; i < SUBAGENT_MAX_FAILURES; i += 1) e = { ...e, ...nextPhaseAfterFetch(e, { ok: false }, 0) };
    expect(e.phase).toBe('unavailable');
    expect(e.activity).toBeDefined();
  });

  it('turns live updates off after the delegate time budget', () => {
    const r = nextPhaseAfterFetch(entry(), { ok: true, activity: activity() }, SUBAGENT_LIVE_WINDOW_MS + 1);
    expect(r.phase).toBe('liveOff');
    expect(shouldKeepPolling('liveOff')).toBe(false);
  });
});

describe('subagent card view', () => {
  it('derives status before goose assigned a subagent session', () => {
    expect(resolveSubagentView(delegate({ status: 'running', subagent: {} }), undefined).status).toBe('running');
    expect(resolveSubagentView(delegate({ status: 'failed', error: 'denied', subagent: {} }), undefined)).toMatchObject({
      status: 'failed',
      error: 'denied',
    });
    expect(resolveSubagentView(delegate({ status: 'aborted', subagent: {} }), undefined).status).toBe('interrupted');
  });

  it('uses the polled activity once available', () => {
    const view = resolveSubagentView(delegate(), entry({ phase: 'idle', activity: activity({ status: 'interrupted' }) }));
    expect(view).toMatchObject({ status: 'interrupted', phase: 'idle' });
  });

  it('computes running/completed durations', () => {
    expect(subagentDurationSec(activity({ startedAt: 1000 }), 7400)).toBe(6);
    expect(subagentDurationSec(activity({ status: 'completed', startedAt: 1000, endedAt: 16000 }), 99999)).toBe(15);
  });

  it('pages activity: follow tail, earlier freezes the window, later walks forward', () => {
    expect(computeActivityWindow(20, { start: null, end: null })).toEqual({ start: 12, end: 20, hasEarlier: true, hasLater: false });
    expect(computeActivityWindow(25, { start: 4, end: 20 })).toEqual({ start: 4, end: 20, hasEarlier: true, hasLater: true });
    expect(computeActivityWindow(3, { start: null, end: null })).toEqual({ start: 0, end: 3, hasEarlier: false, hasLater: false });
  });

  it('titles the card by the first instruction line', () => {
    expect(subagentTaskTitle(delegate())).toBe('Create hello.html');
  });
});

describe('Task runtime → Subagents toggle', () => {
  const tools = [delegate(), { id: 'w', name: 'Write', summary: 'a.txt', status: 'done' } as ToolCallItem];
  it('visible: delegates become cards, other tools stay rows', () => {
    const r = splitToolsForSubagents(tools, true);
    expect(r.subagentTools.map((t) => t.id)).toEqual(['call_1']);
    expect(r.otherTools.map((t) => t.id)).toEqual(['w']);
  });
  it('hidden: everything stays a plain tool row', () => {
    expect(splitToolsForSubagents(tools, false)).toEqual({ subagentTools: [], otherTools: tools });
  });
  it('collects all delegates of a task for the dock section', () => {
    const list = collectSubagentTools([
      { id: 'a', role: 'assistant', timestamp: '', blocks: [{ type: 'tool_group', id: 'g', status: 'done', startedAt: 5, tools }] },
    ]);
    expect(list).toEqual([{ tool: tools[0], startedAt: 5 }]);
  });

  it('formats subagent transcript as markdown and records local dismiss', () => {
    const e = entry({
      phase: 'idle',
      activity: activity({
        status: 'completed',
        model: 'nvidia/x',
        finalOutput: 'Done!',
        items: [{ id: '1', kind: 'tool', toolName: 'Write', toolStatus: 'done', summary: 'hello.html' }],
      }),
    });
    const md = formatSubagentTranscriptMarkdown(e, delegate());
    expect(md).toContain('# Ad-hoc subagent');
    expect(md).toContain('Status: completed');
    expect(md).toContain('**Write** (done): hello.html');
    expect(md).toContain('Done!');

    useSubagentStore.getState().dismiss('s1');
    expect(useSubagentStore.getState().dismissedIds.s1).toBe(true);
  });
});
