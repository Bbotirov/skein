import { describe, expect, it } from 'vitest';
import { branchCutIndex, branchTitle, buildBranchImport, isTurnStart, type GooseConversationMessage } from '../../shared/branch';

const u = (text: string): GooseConversationMessage => ({ role: 'user', content: [{ type: 'text', text }], metadata: { userVisible: true, agentVisible: true } });
const ctx = (): GooseConversationMessage => ({ role: 'user', content: [{ type: 'text', text: '<turn-context>' }], metadata: { userVisible: false, turnContext: true } });
const a = (text: string): GooseConversationMessage => ({ role: 'assistant', content: [{ type: 'text', text }], metadata: { userVisible: true } });
const toolReq = (): GooseConversationMessage => ({ role: 'assistant', content: [{ type: 'toolRequest' }] });
const toolRes = (): GooseConversationMessage => ({ role: 'user', content: [{ type: 'toolResponse' }], metadata: { userVisible: true } });

// three turns, the second with a tool call
const conv = [u('one'), ctx(), a('r1'), u('two'), ctx(), toolReq(), toolRes(), a('r2'), u('three'), ctx(), a('r3')];
const roles = ['user', 'assistant', 'user', 'assistant', 'user', 'assistant'] as const;

describe('branch from a message (S18-D)', () => {
  it('recognizes typed prompts, not tool results or turn context', () => {
    expect(conv.map(isTurnStart)).toEqual([true, false, false, true, false, false, false, false, true, false, false]);
  });

  it('assistant selected: keep everything up to the next prompt', () => {
    expect(branchCutIndex(conv, roles, 1)).toBe(3);
    expect(branchCutIndex(conv, roles, 3)).toBe(8);
    expect(branchCutIndex(conv, roles, 5)).toBe(conv.length);
  });

  it('user selected: keep that prompt and its context, not the reply', () => {
    expect(branchCutIndex(conv, roles, 0)).toBe(2);
    expect(branchCutIndex(conv, roles, 2)).toBe(5);
  });

  it('rejects an index outside the transcript', () => {
    expect(() => branchCutIndex(conv, roles, 9)).toThrow(/No message/);
  });

  it('title and import payload; parent stays untouched', () => {
    const d = new Date(2026, 11, 11, 9, 5);
    expect(branchTitle('Fix parser', d)).toBe('Branch: Fix parser · 2026-12-11 09:05');
    expect(branchTitle('Branch: Fix parser · 2026-12-10 08:00', d)).toBe('Branch: Fix parser · 2026-12-11 09:05');
    const exported = { id: 'p1', name: 'Fix parser', conversation: conv, message_count: conv.length };
    const out = buildBranchImport(exported, 3, 'B');
    expect((out.conversation as unknown[]).length).toBe(3);
    expect(out.name).toBe('B');
    expect(exported.conversation.length).toBe(11);
  });
});
