import { describe, expect, it } from 'vitest';
import { lookupModelPricing } from '../../shared/models';
import { estimateSessionCostUsd } from '../../shared/sessionBudget';
import { extractAtFileQuery, insertAtFileSelection } from '../../shared/atFile';
import { pluralRuEn } from '../../shared/plural';

describe('K-P2 features (pricing catalog, @file picker, pluralization)', () => {
  it('looks up built-in USD pricing by bare or compound model ID', () => {
    const mini = lookupModelPricing('openai::gpt-4o-mini');
    expect(mini).toEqual({ inputPer1M: 0.15, outputPer1M: 0.6 });

    const deepseek = lookupModelPricing('opencode-go::deepseek-v4.1-flash');
    expect(deepseek).toEqual({ inputPer1M: 0.27, outputPer1M: 1.1 });

    expect(lookupModelPricing('local-custom-unknown')).toBeNull();
  });

  it('estimates cumulative session USD cost with custom overrides and catalog fallback', () => {
    const cost = estimateSessionCostUsd(
      [
        {
          id: 'm1',
          role: 'assistant',
          timestamp: '2026-01-01T00:00:00.000Z',
          status: 'done',
          blocks: [],
          usage: { inputTokens: 1_000_000, outputTokens: 500_000 },
          metrics: { startedAt: 1, modelId: 'openai::gpt-4o-mini', retryCount: 0 },
        },
      ],
      [],
    );
    expect(cost).toBeCloseTo(0.45, 4);
  });

  it('extracts and replaces @file queries safely without matching emails', () => {
    expect(extractAtFileQuery('Check @app', 10)).toEqual({ start: 6, end: 10, query: 'app' });
    expect(extractAtFileQuery('@', 1)).toEqual({ start: 0, end: 1, query: '' });
    expect(extractAtFileQuery('user@example.com', 16)).toBeNull();
    expect(extractAtFileQuery('Check @app more', 15)).toBeNull();

    const applied = insertAtFileSelection('Read @READ', 5, 10, 'README.md');
    expect(applied.nextText).toBe('Read @README.md ');
    expect(applied.nextCaret).toBe(16);
  });

  it('selects RU and EN plural forms correctly', () => {
    const ruForms = { one: 'файл', few: 'файла', many: 'файлов' };
    expect(pluralRuEn(1, 'ru', ruForms)).toBe('файл');
    expect(pluralRuEn(3, 'ru', ruForms)).toBe('файла');
    expect(pluralRuEn(11, 'ru', ruForms)).toBe('файлов');
    expect(pluralRuEn(21, 'ru', ruForms)).toBe('файл');

    const enForms = { one: 'file', other: 'files' };
    expect(pluralRuEn(1, 'en', enForms)).toBe('file');
    expect(pluralRuEn(2, 'en', enForms)).toBe('files');
  });
});
