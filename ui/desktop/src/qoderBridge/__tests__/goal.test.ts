import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyTurnToGoal,
  createGoal,
  formatGoalProgress,
  goalSystemNote,
  parseGoalsFile,
  serializeGoals,
  updateGoal,
  validateGoalInput,
} from '../../shared/goal';
import { GoalStore } from '../goalStore';

describe('task goal', () => {
  it('validates input', () => {
    expect(validateGoalInput({ text: '  ' }).ok).toBe(false);
    expect(validateGoalInput({ text: 'x', limit: { kind: 'turns', value: 0 } }).ok).toBe(false);
    expect(validateGoalInput({ text: 'x', limit: { kind: 'turns', value: 1.5 } }).ok).toBe(false);
    expect(validateGoalInput({ text: 'x'.repeat(2001) }).ok).toBe(false);
    const ok = validateGoalInput({ text: ' ship it ', limit: { kind: 'tokens', value: 500 } });
    expect(ok.ok && ok.value.text).toBe('ship it');
  });

  it('stops at the turn limit', () => {
    let g = createGoal('s1', { text: 'fix tests', limit: { kind: 'turns', value: 2 } });
    let r = applyTurnToGoal(g, { inputTokens: 10, outputTokens: 5 });
    expect(r.reachedNow).toBe(false);
    expect(r.goal.status).toBe('active');
    r = applyTurnToGoal(r.goal, { inputTokens: 10, outputTokens: 5 });
    expect(r.reachedNow).toBe(true);
    expect(r.goal.status).toBe('limit_reached');
    expect(formatGoalProgress(r.goal)).toBe('2/2 turns');
    g = r.goal;
    r = applyTurnToGoal(g, { inputTokens: 1, outputTokens: 1 });
    expect(r.reachedNow).toBe(false);
  });

  it('counts tokens from usage and stops at the token limit', () => {
    const g = createGoal('s1', { text: 'refactor', limit: { kind: 'tokens', value: 100 } });
    const r1 = applyTurnToGoal(g, { inputTokens: 60, outputTokens: 10 });
    expect(r1.goal.tokensUsed).toBe(70);
    expect(r1.goal.status).toBe('active');
    const r2 = applyTurnToGoal(r1.goal, { inputTokens: 25, outputTokens: 5 });
    expect(r2.reachedNow).toBe(true);
    expect(formatGoalProgress(r2.goal)).toBe('100/100 tokens');
  });

  it('re-opens when the limit is raised and keeps progress on edit', () => {
    const reached = applyTurnToGoal(createGoal('s1', { text: 'a', limit: { kind: 'turns', value: 1 } }), { inputTokens: 1, outputTokens: 1 }).goal;
    expect(reached.status).toBe('limit_reached');
    const raised = updateGoal(reached, { text: 'a', limit: { kind: 'turns', value: 3 } });
    expect(raised.status).toBe('active');
    expect(raised.turnsUsed).toBe(1);
    const unlimited = updateGoal(reached, { text: 'b' });
    expect(unlimited.limit).toBeUndefined();
    expect(formatGoalProgress(unlimited)).toBe('1 turn');
  });

  it('injects the goal into the context', () => {
    const g = createGoal('s1', { text: 'Make CI green', limit: { kind: 'turns', value: 5 } });
    const note = goalSystemNote(g);
    expect(note).toContain('Make CI green');
    expect(note).toContain('0/5 turns');
    expect(goalSystemNote(createGoal('s2', { text: 'x' }))).not.toContain('Budget');
  });

  it('serializes and parses, dropping broken entries', () => {
    const g = applyTurnToGoal(createGoal('s1', { text: 'a', limit: { kind: 'turns', value: 1 } }), { inputTokens: 3, outputTokens: 4 }).goal;
    const raw = serializeGoals({ s1: g, bad: { ...g, text: '' } });
    const back = parseGoalsFile(raw);
    expect(Object.keys(back)).toEqual(['s1']);
    expect(back.s1.status).toBe('limit_reached');
    expect(back.s1.tokensUsed).toBe(7);
    expect(parseGoalsFile('not json')).toEqual({});
  });

  it('persists goals across store instances without BOM', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-goal-'));
    const a = new GoalStore(dir);
    a.set('s1', { text: 'goal one', limit: { kind: 'turns', value: 2 } });
    a.recordTurn('s1', { inputTokens: 5, outputTokens: 5 });
    const b = new GoalStore(dir);
    expect(b.get('s1')?.turnsUsed).toBe(1);
    expect(fs.readFileSync(path.join(dir, 'goals.json'))[0]).not.toBe(0xef);
    expect(() => b.set('s1', { text: '' })).toThrow(/empty/);
    expect(b.clear('s1')).toBe(true);
    expect(new GoalStore(dir).get('s1')).toBeNull();
    expect(b.recordTurn('nope', { inputTokens: 1, outputTokens: 1 })).toBeNull();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
