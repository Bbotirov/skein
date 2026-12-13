import { describe, expect, it } from 'vitest';
import { fmtDay, fmtDuration, fmtInt, fmtUsd } from '../utils/numberFormat';

const nb = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');

describe('S25 number locale', () => {
  it('formats in the UI language', () => {
    expect(fmtInt(1234567, 'en')).toBe('1,234,567');
    expect(nb(fmtInt(1234567, 'ru'))).toBe('1 234 567');
    expect(fmtUsd(0.5, 'en')).toBe('$0.50');
    expect(nb(fmtUsd(0.5, 'ru'))).toMatch(/^0,50 \$$/);
    expect(fmtUsd(0.0012, 'en')).toBe('$0.0012');
    expect(fmtUsd(null, 'en')).toBe('—');
  });
  it('durations and days', () => {
    expect(fmtDuration(42_000, 'en')).toBe('42s');
    expect(fmtDuration(125_000, 'en')).toBe('2m 5s');
    expect(fmtDuration(3_720_000, 'en')).toBe('1h 2m');
    expect(nb(fmtDuration(42_000, 'ru'))).toMatch(/^42 ?с$/);
    expect(fmtDay('2026-12-13', 'en')).toBe('Dec 13');
    expect(fmtDay('2026-12-13', 'ru')).toMatch(/^13 дек/);
  });
});
