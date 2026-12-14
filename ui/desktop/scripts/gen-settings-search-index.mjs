#!/usr/bin/env node
// S25-J: builds src/renderer/settings/settingsSearchIndex.json — for every settings page, the i18n keys of the
// labels/descriptions it renders and the setting keys it edits, so the settings search can match label, description
// and key. Run after changing a settings page: `node scripts/gen-settings-search-index.mjs` (s25SettingsSearch.test.ts
// fails when the file is stale).
import fs from 'node:fs';
import path from 'node:path';

const DESKTOP = path.resolve(import.meta.dirname, '..');
const SRC = path.join(DESKTOP, 'src', 'renderer');
const OUT = path.join(SRC, 'settings', 'settingsSearchIndex.json');

/** A page's own code: an inline `if (page === 'x')` block in SettingsPages.tsx, or the panel component it returns. */
const PANEL_FILES = [
  'settings/ArchivedSettingsPanel.tsx',
  'settings/BrowserConnectorSettingsSection.tsx',
  'settings/BuiltInBrowserSettingsPanel.tsx',
  'settings/CodingAndDevicesPanels.tsx',
  'settings/ComputerUseSettingsPanel.tsx',
  'settings/DesktopPetSettingsPanel.tsx',
  'settings/KnowledgeSettingsPanels.tsx',
  'settings/NetworkAndExtensionsPanels.tsx',
  'settings/PermissionsSettingsPanel.tsx',
  'settings/TaskRuntimeSettingsPanel.tsx',
  'settings/UsageSettingsPanel.tsx',
  'settings/VoiceAndAttentionPanels.tsx',
  'settings/WebSearchSettingsSection.tsx',
  'components/HooksPanels.tsx',
  'components/McpConnectorsPanel.tsx',
];

/** Components rendered inside another panel: their text belongs to the parent's page. */
const NESTED = {
  NetworkSettingsPanel: ['WebSearchSettingsSection'],
  ExtensionManagementPanel: ['McpConnectorsPanel'],
  ComputerUseSettingsPanel: ['BrowserConnectorSettingsSection'],
};

const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8');

function componentBodies(src) {
  const out = {};
  const re = /^export (?:const|function) ([A-Z]\w*)/gm;
  const starts = [...src.matchAll(re)].map((m) => ({ name: m[1], at: m.index }));
  starts.forEach((s, i) => {
    out[s.name] = src.slice(s.at, i + 1 < starts.length ? starts[i + 1].at : src.length);
  });
  return out;
}

function harvest(code) {
  const i18nKeys = new Set();
  for (const m of code.matchAll(/\bt\(\s*'([a-zA-Z0-9_.]+)'/g)) {
    const key = m[1];
    if (!key.includes('.') || /^(common|s24\.confirm|nav)\./.test(key)) continue;
    i18nKeys.add(key);
  }
  const settingKeys = new Set();
  for (const m of code.matchAll(/(?<![\w.'"])settings\.(\w+)\.(\w+)/g)) settingKeys.add(`${m[1]}.${m[2]}`);
  for (const m of code.matchAll(/\bupdate\(\{\s*(\w+):\s*\{\s*(\w+)/g)) settingKeys.add(`${m[1]}.${m[2]}`);
  // `const g = settings.general;` … `g.notifications` → general.notifications
  for (const alias of code.matchAll(/const (\w+) = settings\.(\w+);/g)) {
    for (const m of code.matchAll(new RegExp(`(?<![\\w.])${alias[1]}\\.(\\w+)`, 'g'))) settingKeys.add(`${alias[2]}.${m[1]}`);
  }
  return { i18nKeys, settingKeys };
}

export function buildIndex() {
  const components = {};
  for (const rel of PANEL_FILES) Object.assign(components, componentBodies(read(rel)));
  const pagesSrc = read('settings/SettingsPages.tsx');
  const pages = {};
  const blockRe = /if \(page === '(\w+)'\) \{/g;
  const blocks = [...pagesSrc.matchAll(blockRe)].map((m) => ({ page: m[1], at: m.index }));
  blocks.forEach((b, i) => {
    const code = pagesSrc.slice(b.at, i + 1 < blocks.length ? blocks[i + 1].at : pagesSrc.length);
    const parts = [code];
    const panel = /return <([A-Z]\w*)/.exec(code)?.[1];
    if (panel && code.length < 600) {
      parts.push(components[panel] ?? '');
      for (const child of NESTED[panel] ?? []) parts.push(components[child] ?? '');
    }
    const { i18nKeys, settingKeys } = harvest(parts.join('\n'));
    pages[b.page] = { i18n: [...i18nKeys].sort(), keys: [...settingKeys].filter((k) => !k.startsWith('pages.')).sort() };
  });
  return Object.fromEntries(Object.entries(pages).sort(([a], [b]) => a.localeCompare(b)));
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const index = buildIndex();
  fs.writeFileSync(OUT, `${JSON.stringify(index, null, 2)}\n`);
  const n = Object.values(index).reduce((a, p) => a + p.i18n.length + p.keys.length, 0);
  console.log(`[settings-index] ${Object.keys(index).length} pages, ${n} entries → ${path.relative(DESKTOP, OUT)}`);
}
