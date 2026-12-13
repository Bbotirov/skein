import { describe, expect, it } from 'vitest';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import i18n from '../i18n';
import { SETTINGS_SEARCH_INDEX, searchSettings } from '../settings/settingsSearch';

const tr = (lng: string) => (key: string) => i18n.getFixedT(lng)(key, { defaultValue: '' }) as string;
const page = (lng: string) => (p: string) => i18n.getFixedT(lng)(`settings.pages.${p}`) as string;

describe('S25 settings search', () => {
  it('the index matches the settings pages (run scripts/gen-settings-search-index.mjs when this fails)', async () => {
    const mod = (await import(pathToFileURL(path.resolve(__dirname, '../../../scripts/gen-settings-search-index.mjs')).href)) as { buildIndex: () => unknown };
    expect(mod.buildIndex()).toEqual(SETTINGS_SEARCH_INDEX);
  });

  it('finds a setting by its label, its description and its key, in English and Russian', () => {
    const byKey = searchSettings('terminalTheme', tr('en'), page('en'));
    expect(byKey.pages.has('appearance')).toBe(true);
    expect(byKey.hits.some((h) => h.kind === 'key' && h.text === 'appearance.terminalTheme')).toBe(true);

    const label = tr('en')('settings.appearance.terminalTheme');
    expect(label).toBeTruthy();
    const byLabel = searchSettings(label.toLowerCase(), tr('en'), page('en'));
    expect(byLabel.hits.some((h) => h.page === 'appearance' && h.kind === 'label')).toBe(true);

    const ru = searchSettings(tr('ru')('settings.appearance.terminalTheme'), tr('ru'), page('ru'));
    expect(ru.pages.has('appearance')).toBe(true);

    const web = searchSettings('brave', tr('en'), page('en'));
    expect(web.pages.has('network')).toBe(true);
  });

  it('every word must match; empty query shows nothing', () => {
    expect(searchSettings('', tr('en'), page('en')).hits).toHaveLength(0);
    expect(searchSettings('zzqx-nothing', tr('en'), page('en')).pages.size).toBe(0);
    const both = searchSettings('git branch', tr('en'), page('en'));
    expect(both.pages.has('git')).toBe(true);
  });
});
