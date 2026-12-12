import { describe, expect, it } from 'vitest';
import { appendModelHistory, modelFamily, subagentModelBadge } from '../subagentModel';

describe('shared/subagentModel', () => {
  it.each([
    ['claude-sonnet-4-5', 'claude'],
    ['openrouter/anthropic/claude-3.7', 'claude'],
    ['gpt-4.1-mini', 'gpt'],
    ['o3-mini', 'gpt'],
    ['gemini-2.5-flash', 'gemini'],
    ['deepseek-chat', 'deepseek'],
    ['qwen3-coder', 'qwen'],
    ['glm-4.6', 'glm'],
    ['kimi-k2', 'kimi'],
    ['my-local-model', 'my'],
  ])('%s → %s', (id, family) => {
    expect(modelFamily(id)).toBe(family);
  });

  it('actual model from the session wins over the declared one', () => {
    const b = subagentModelBadge({ actual: 'gemini-2.5-flash', declared: 'gpt-4.1', parentModel: 'claude-sonnet-4-5' });
    expect(b).toMatchObject({ model: 'gemini-2.5-flash', source: 'actual', inherited: false, differsFromParent: true, changed: false });
  });

  it('same model as the parent with nothing requested is inherited, no ≠', () => {
    const b = subagentModelBadge({ actual: 'deepseek-chat', parentModel: 'deepseek-chat' });
    expect(b).toMatchObject({ inherited: true, differsFromParent: false });
  });

  it('same family but another version is not ≠', () => {
    expect(subagentModelBadge({ actual: 'claude-haiku-4-5', parentModel: 'claude-sonnet-4-5' }).differsFromParent).toBe(false);
  });

  it('no data → Model not specified; declared only → declared', () => {
    expect(subagentModelBadge({ parentModel: 'x' })).toMatchObject({ model: null, source: 'unspecified', differsFromParent: false });
    expect(subagentModelBadge({ declared: 'gpt-4.1', parentModel: 'claude-x' })).toMatchObject({ model: 'gpt-4.1', source: 'declared', differsFromParent: true });
  });

  it('↻ when polls reported different models', () => {
    let h = appendModelHistory([], 'gpt-4.1');
    h = appendModelHistory(h, 'gpt-4.1');
    expect(h).toEqual(['gpt-4.1']);
    h = appendModelHistory(h, 'gpt-4.1-mini');
    expect(h).toEqual(['gpt-4.1', 'gpt-4.1-mini']);
    const b = subagentModelBadge({ actual: 'gpt-4.1-mini', history: h, parentModel: 'gpt-4.1' });
    expect(b.changed).toBe(true);
    expect(b.history).toEqual(['gpt-4.1', 'gpt-4.1-mini']);
    expect(subagentModelBadge({ actual: 'gpt-4.1', history: ['gpt-4.1'] }).changed).toBe(false);
  });
});
