import { describe, expect, it } from 'vitest';
import { ToolProcessTracker } from '../processTracker';

describe('qoderBridge/processTracker', () => {
  it('tracks running tool calls with command, duration, status and output', () => {
    let t = Date.parse('2026-12-10T10:00:00Z');
    const snapshots: number[] = [];
    const tracker = new ToolProcessTracker((list) => snapshots.push(list.length), () => t);
    const shell = tracker.start('s1', 'C:/w', {
      toolId: 'call_1',
      name: 'developer__shell',
      input: { command: 'node -e "setTimeout(() => {}, 30000)"' },
    });
    expect(shell).toMatchObject({ id: 's1:call_1', status: 'running', command: 'node -e "setTimeout(() => {}, 30000)"', pid: null });
    tracker.start('s1', 'C:/w', { toolId: 'call_2', name: 'code-index__search_code', input: { query: 'x' } });
    expect(tracker.list()[1].command).toBe('code-index__search_code {"query":"x"}');
    expect(tracker.start('s1', 'C:/w', { toolId: 'call_1', name: 'dup' }).command).toContain('node -e');

    t += 1500;
    tracker.end('s1', 'call_2', 'done', 'src/a.ts:1: hit');
    const searched = tracker.get('s1:call_2')!;
    expect(searched).toMatchObject({ status: 'done', durationMs: 1500, output: 'src/a.ts:1: hit' });
    expect(tracker.list()[0].id).toBe('s1:call_1');

    t += 500;
    expect(tracker.cancelSession('s1')).toBe(1);
    expect(tracker.get('s1:call_1')).toMatchObject({ status: 'cancelled', durationMs: 2000 });
    expect(tracker.get('s1:call_1')!.output).toMatch(/session\/cancel/);
    tracker.end('s1', 'call_1', 'failed', 'late');
    expect(tracker.get('s1:call_1')!.status).toBe('cancelled');
    expect(tracker.cancelSession('s1')).toBe(0);
    expect(snapshots.length).toBe(4);
  });

  it('keeps all running items but only the newest finished ones', () => {
    let t = 0;
    const tracker = new ToolProcessTracker(undefined, () => (t += 1000), 2);
    for (let i = 0; i < 4; i += 1) {
      tracker.start('s', '', { toolId: `c${i}`, name: 'tool', summary: `step ${i}` });
      tracker.end('s', `c${i}`, i === 3 ? 'aborted' : 'done');
    }
    tracker.start('s', '', { toolId: 'live', name: 'tool' });
    const ids = tracker.list().map((p) => p.id);
    expect(ids).toEqual(['s:live', 's:c3', 's:c2']);
    expect(tracker.get('s:c3')!.status).toBe('cancelled');
    expect(tracker.get('s:c2')!.command).toBe('tool: step 2');
  });
});
