import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  GOOSE_THINKING_EFFORTS,
  SettingsSchema,
  mergeSettingsPatch,
  normalizeThinkingEffort,
} from '../../shared/settings';
import { EFFORT_LABELS } from '../../shared/models';
import {
  extractThinkingEffortOptions,
  mapUiEffortToGooseValue,
  resolveAllowedEfforts,
} from '../effortMapping';

describe('qoderBridge/effortMapping', () => {
  it('maps every Goose thinking_effort value 1:1 and rejects legacy names in ACP mapping', () => {
    expect(GOOSE_THINKING_EFFORTS).toEqual(['off', 'low', 'medium', 'high', 'max']);
    expect(Object.keys(EFFORT_LABELS)).toEqual(['off', 'low', 'medium', 'high', 'max']);

    for (const effort of GOOSE_THINKING_EFFORTS) {
      expect(mapUiEffortToGooseValue(effort)).toBe(effort);
      expect(mapUiEffortToGooseValue(effort, GOOSE_THINKING_EFFORTS)).toBe(effort);
    }

    expect(mapUiEffortToGooseValue('maximum')).toBeNull();
    expect(mapUiEffortToGooseValue('extraHigh')).toBeNull();
    expect(mapUiEffortToGooseValue('unknown')).toBeNull();
  });

  it('migrates legacy settings values maximum/extraHigh safely', () => {
    expect(normalizeThinkingEffort('maximum')).toBe('high');
    expect(normalizeThinkingEffort('extraHigh')).toBe('max');
    expect(normalizeThinkingEffort('low')).toBe('low');

    const parsed = SettingsSchema.parse({
      model: {
        defaultReasoningEffort: 'extraHigh',
        effortValues: ['medium', 'high', 'maximum', 'extraHigh'],
        overrides: {
          'test-model': { thinking: true, thinkingEffort: 'maximum', visible: true, contextWindow: 128000 },
        },
      },
    });
    expect(parsed.model.defaultReasoningEffort).toBe('max');
    expect(parsed.model.effortValues).toEqual(['medium', 'high', 'high', 'max']);
    expect(parsed.model.overrides['test-model'].thinkingEffort).toBe('high');
    expect(DEFAULT_SETTINGS.model.effortValues).toEqual(['off', 'low', 'medium', 'high', 'max']);

    const merged = mergeSettingsPatch(DEFAULT_SETTINGS, { model: { defaultReasoningEffort: 'low' } });
    expect(merged.model.defaultReasoningEffort).toBe('low');
  });

  it('extracts flat and grouped ACP configOptions for thinking_effort', () => {
    const flat = extractThinkingEffortOptions([
      { id: 'provider', name: 'Provider', type: 'select', currentValue: 'openai', options: [] },
      {
        id: 'thinking_effort',
        name: 'Thinking effort',
        category: 'thought_level',
        type: 'select',
        currentValue: 'high',
        options: [
          { value: 'off', name: 'Off' },
          { value: 'low', name: 'Low' },
          { value: 'medium', name: 'Medium' },
          { value: 'high', name: 'High' },
          { value: 'max', name: 'Max' },
        ],
      },
    ]);

    expect(flat).toEqual({
      supported: true,
      values: ['off', 'low', 'medium', 'high', 'max'],
      current: 'high',
    });

    const grouped = extractThinkingEffortOptions([
      {
        id: 'thinking_effort',
        name: 'Thinking effort',
        type: 'select',
        currentValue: 'medium',
        options: [
          {
            group: 'standard',
            name: 'Standard',
            options: [
              { value: 'low', name: 'Low' },
              { value: 'medium', name: 'Medium' },
              { value: 'non_standard_value', name: 'Ignored' },
            ],
          },
          {
            group: 'extended',
            name: 'Extended',
            options: [{ value: 'high', name: 'High' }],
          },
        ],
      },
    ]);

    expect(grouped).toEqual({
      supported: true,
      values: ['low', 'medium', 'high'],
      current: 'medium',
    });
  });

  it('S29-K1: a thinking model keeps the full effort list when goose masks custom providers to off', () => {
    expect(resolveAllowedEfforts(['off'], true)).toEqual(['off', 'low', 'medium', 'high', 'max']);
    expect(resolveAllowedEfforts(undefined, true)).toEqual(['off', 'low', 'medium', 'high', 'max']);
    expect(resolveAllowedEfforts(null, true)).toEqual(['off', 'low', 'medium', 'high', 'max']);
    expect(resolveAllowedEfforts(['low', 'high'], true)).toEqual(['low', 'high']);
    expect(resolveAllowedEfforts(['off', 'low', 'medium'], true)).toEqual(['off', 'low', 'medium']);
    expect(resolveAllowedEfforts(['off', 'low', 'medium', 'high', 'max'], false)).toEqual([]);
  });

  it('reports unsupported when model does not expose thinking_effort and blocks invalid values', () => {
    const unsupported = extractThinkingEffortOptions([
      { id: 'provider', name: 'Provider', type: 'select', currentValue: 'custom_nvidia_nim', options: [] },
      { id: 'model', name: 'Model', type: 'select', currentValue: 'fast-non-reasoning', options: [] },
    ]);

    expect(unsupported).toEqual({ supported: false, values: [] });
    expect(mapUiEffortToGooseValue('medium', unsupported.values)).toBeNull();
    expect(mapUiEffortToGooseValue('max', ['low', 'medium'])).toBeNull();
    expect(mapUiEffortToGooseValue('low', ['low', 'medium'])).toBe('low');
  });
});
