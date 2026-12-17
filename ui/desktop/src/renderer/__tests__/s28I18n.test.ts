import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { s28En, s28Ru } from '../i18n/s28';
import { en } from '../i18n/en';
import { ru } from '../i18n/ru';
import { s24En, s24Ru } from '../i18n/s24';
import { s24iEn, s24iRu } from '../i18n/s24i';
import { s25En, s25Ru } from '../i18n/s25';
import { s23En, s23Ru } from '../i18n/s23';
import { s22aEn, s22aRu } from '../i18n/s22a';
import { s22bEn, s22bRu } from '../i18n/s22b';
import { s22cEn, s22cRu } from '../i18n/s22c';
import { s22dEn, s22dRu } from '../i18n/s22d';

function flatten(obj: unknown, prefix = '', out: Record<string, unknown> = {}): Record<string, unknown> {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) {
    out[prefix] = obj;
    return out;
  }
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    flatten(v, prefix ? prefix + '.' + k : k, out);
  }
  return out;
}

function merge(base: unknown, namespaces: Array<[string, unknown]>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...flatten(base) };
  for (const [ns, obj] of namespaces) {
    for (const [k, v] of Object.entries(flatten(obj))) out[ns + '.' + k] = v;
  }
  return out;
}

const mergedEn = merge(en, [
  ['s24', s24En],
  ['s24i', s24iEn],
  ['s25', s25En],
  ['s23', s23En],
  ['s22a', s22aEn],
  ['s22b', s22bEn],
  ['s22c', s22cEn],
  ['s22d', s22dEn],
  ['s28', s28En],
]);
const mergedRu = merge(ru, [
  ['s24', s24Ru],
  ['s24i', s24iRu],
  ['s25', s25Ru],
  ['s23', s23Ru],
  ['s22a', s22aRu],
  ['s22b', s22bRu],
  ['s22c', s22cRu],
  ['s22d', s22dRu],
  ['s28', s28Ru],
]);

describe('S28 i18n scaffold (R-05)', () => {
  it('registers the s28 namespace in i18n/index.ts', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'i18n', 'index.ts'), 'utf8');
    expect(src).toMatch(/from '\.\/s28'/);
    expect(src).toContain('s28: s28En');
    expect(src).toContain('s28: s28Ru');
  });

  it('s28 EN and RU have the same flattened keys with non-empty strings', () => {
    const enFlat = flatten(s28En);
    const ruFlat = flatten(s28Ru);
    expect(Object.keys(enFlat).sort()).toEqual(Object.keys(ruFlat).sort());
    for (const [key, value] of Object.entries(enFlat)) {
      expect(typeof value, 'EN ' + key).toBe('string');
      expect(String(value).trim().length, 'EN ' + key).toBeGreaterThan(0);
    }
    for (const [key, value] of Object.entries(ruFlat)) {
      expect(typeof value, 'RU ' + key).toBe('string');
      expect(String(value).trim().length, 'RU ' + key).toBeGreaterThan(0);
    }
  });

  it('never removes existing EN/RU keys from the W0 baseline', () => {
    const baselinePath = path.resolve(__dirname, '../../../../..', 'docs', 'S28-UI-BASELINE.json');
    const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8')) as {
      i18n: { enCount: number; ruCount: number; enKeys: string[]; ruKeys: string[] };
    };
    const enKeys = new Set(Object.keys(mergedEn));
    const ruKeys = new Set(Object.keys(mergedRu));
    expect(baseline.i18n.enKeys.filter((k) => !enKeys.has(k))).toEqual([]);
    expect(baseline.i18n.ruKeys.filter((k) => !ruKeys.has(k))).toEqual([]);
    expect(enKeys.size).toBeGreaterThanOrEqual(baseline.i18n.enCount);
    expect(ruKeys.size).toBeGreaterThanOrEqual(baseline.i18n.ruCount);
  });
});
