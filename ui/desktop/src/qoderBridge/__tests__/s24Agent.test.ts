import { describe, expect, it } from 'vitest';
import { capabilitiesFrom, parseModelCapabilities } from '../../shared/modelEndpoint';
import { effectiveEffort } from '../effortMapping';
import {
  createGoal,
  decideGoalLoop,
  goalSystemNote,
  GOAL_AUTO_TURNS_CEILING,
  GOAL_DONE_MARKER,
  parseGoalsFile,
  serializeGoals,
  updateGoal,
  validateGoalInput,
} from '../../shared/goal';
import { DEFAULT_SETTINGS, mergeSettingsPatch } from '../../shared/settings';

describe('S24-K model capabilities probe', () => {
  it('reads OpenRouter-style architecture and supported_parameters', () => {
    const body = {
      data: [
        { id: 'a/vision-thinker', architecture: { input_modalities: ['text', 'image'] }, supported_parameters: ['tools', 'reasoning'] },
        { id: 'b/text-only', architecture: { input_modalities: ['text'] }, supported_parameters: ['tools'] },
        { id: 'c/no-info' },
      ],
    };
    const caps = parseModelCapabilities(body);
    expect(caps['a/vision-thinker']).toEqual({ thinking: true, vision: true });
    expect(caps['b/text-only']).toEqual({ thinking: false, vision: false });
    expect(caps['c/no-info']).toBeUndefined();
  });

  it('reads LiteLLM-style flags and capability lists', () => {
    const caps = parseModelCapabilities({
      data: [
        { id: 'x', supports_vision: true, supports_reasoning: false },
        { id: 'models/y', capabilities: ['vision', 'thinking'] },
        { id: 'z', capabilities: { reasoning: true, vision: false } },
      ],
    });
    expect(caps.x).toEqual({ thinking: false, vision: true });
    expect(caps.y).toEqual({ thinking: true, vision: true });
    expect(caps.z).toEqual({ thinking: true, vision: false });
  });

  it('returns nothing for garbage', () => {
    expect(parseModelCapabilities(null)).toEqual({});
    expect(parseModelCapabilities({ data: 'nope' })).toEqual({});
  });

  it('capabilitiesFrom toggles thinking/vision and keeps the rest', () => {
    expect(capabilitiesFrom(['tools', 'streaming'], { thinking: true })).toEqual(['tools', 'streaming', 'thinking']);
    expect(capabilitiesFrom(['tools', 'streaming', 'thinking', 'vision'], { thinking: false })).toEqual(['tools', 'streaming', 'vision']);
    expect(capabilitiesFrom(['tools', 'vision'], {})).toEqual(['tools', 'vision']);
  });
});

describe('S24-K effort reaches goose', () => {
  const withModel = (caps: Array<'tools' | 'vision' | 'streaming' | 'thinking'>, override?: Record<string, unknown>) =>
    mergeSettingsPatch(DEFAULT_SETTINGS, {
      model: {
        customModels: [{ id: 'p::m', label: 'm', providerId: 'p', model: 'm', contextWindow: 128000, capabilities: caps }],
        overrides: override ? { 'p::m': override } : {},
      },
    });

  it('a model without reasoning runs with effort off', () => {
    expect(effectiveEffort('p::m', 'high', withModel(['tools']))).toBe('off');
  });

  it('Thinking switched off in Manage Models forces off', () => {
    expect(effectiveEffort('p::m', 'high', withModel(['tools', 'thinking'], { thinking: false, thinkingEffort: null, visible: true, contextWindow: 128000 }))).toBe('off');
  });

  it('the composer value wins, then the saved effort', () => {
    const s = withModel(['tools', 'thinking'], { thinking: true, thinkingEffort: 'low', visible: true, contextWindow: 128000 });
    expect(effectiveEffort('p::m', 'high', s)).toBe('high');
    expect(effectiveEffort('p::m', undefined, s)).toBe('low');
  });

  it('unknown models keep the requested value', () => {
    expect(effectiveEffort('other', 'medium', withModel(['tools']))).toBe('medium');
    expect(effectiveEffort(undefined, 'medium', withModel(['tools']))).toBe('medium');
  });
});

describe('S24-K goal loop', () => {
  const goal = (auto: boolean) => createGoal('s1', { text: 'ship it', limit: { kind: 'turns', value: 5 }, autoContinue: auto });
  const turn = (text: string, autoTurns = 0, outcome: 'done' | 'aborted' | 'error' = 'done') => ({ text, outcome, autoTurns, maxAuto: 3 });

  it('does nothing without autoContinue', () => {
    expect(decideGoalLoop(goal(false), turn('working'))).toBeNull();
    expect(decideGoalLoop(null, turn('working'))).toBeNull();
  });

  it('continues until the done or blocked marker', () => {
    expect(decideGoalLoop(goal(true), turn('step 1 finished'))).toBe('continue');
    expect(decideGoalLoop(goal(true), turn(`all set\n${GOAL_DONE_MARKER}`))).toBe('done');
    expect(decideGoalLoop(goal(true), turn('need a key [Goal: Blocked]'))).toBe('blocked');
  });

  it('stops at the automatic-turn cap and never past the ceiling', () => {
    expect(decideGoalLoop(goal(true), turn('more', 3))).toBe('max');
    expect(decideGoalLoop(goal(true), { text: 'x', outcome: 'done', autoTurns: GOAL_AUTO_TURNS_CEILING, maxAuto: 10_000 })).toBe('max');
  });

  it('stops on the goal limit, abort and error', () => {
    const reached = { ...goal(true), turnsUsed: 5, status: 'limit_reached' as const };
    expect(decideGoalLoop(reached, turn('x'))).toBe('limit');
    expect(decideGoalLoop(goal(true), turn('x', 0, 'aborted'))).toBe('stopped');
    expect(decideGoalLoop(goal(true), turn('x', 0, 'error'))).toBe('error');
  });

  it('autoContinue survives validation, edit and the goals file', () => {
    const v = validateGoalInput({ text: ' t ', autoContinue: true });
    expect(v.ok && v.value.autoContinue).toBe(true);
    const g = goal(true);
    expect(goalSystemNote(g)).toContain(GOAL_DONE_MARKER);
    expect(updateGoal(g, { text: 't' }).autoContinue).toBeUndefined();
    const back = parseGoalsFile(serializeGoals({ s1: g }));
    expect(back.s1?.autoContinue).toBe(true);
  });
});
