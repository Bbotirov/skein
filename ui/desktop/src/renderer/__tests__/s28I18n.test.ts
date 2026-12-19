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

const RENDERER_DIR = path.join(__dirname, '..');

function walkSourceFiles(dir: string, exts: string[], out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      walkSourceFiles(full, exts, out);
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

function valueOf(map: Record<string, unknown>, key: string): string {
  const value = map[key];
  expect(typeof value, key).toBe('string');
  return String(value);
}

// Explicit whitelist of identical EN/RU values: brands, product and technical terms,
// units, keyboard tokens, native language names and the File/Edit/View/Help menu (R-02).
const SAME_VALUE_WHITELIST = [
  'app.name',
  'menu.file',
  'menu.edit',
  'menu.view',
  'menu.help',
  'nav.repoWiki',
  'palette.openMcp',
  'composer.tokenMetrics.outUnit',
  'home.beyondCoding',
  'home.roleDefault',
  'settings.pages.git',
  'settings.appearance.themes.forest',
  'settings.appearance.themes.mint',
  'settings.appearance.themes.bee',
  'settings.appearance.themes.parchment',
  'settings.models.baseUrl',
  'settings.models.modelId',
  'settings.models.colThinking',
  'mcpUi.urlPlaceholder',
  'extensionsUi.slashBadge',
  's26.sites.preview',
  's26.radial.actions.previewFile',
  's26.radial.actions.preview',
  's26.diagnostics.ttfb',
  's26.dryRun.toggleBtn',
  's26.terminal.profiles.powershell',
  's26.terminal.profiles.cmd',
  's26.terminal.profiles.bash',
  's26.p2.diffBtn',
  's21_2.lightbox.counter',
  'common.beta',
  'common.newBadge',
  'common.localBadge',
  's25.models.protocolOpenai',
  's25.models.protocolResponses',
  's25.models.protocolAnthropic',
  's23.connector.sectionTitle',
  's23.connector.outcomeOk',
  's22a.worktrees.modeWorktree',
  's22a.worktrees.headerChip',
  's22a.worktrees.headerChipTitle',
  's22a.worktrees.sidebarHint',
  's22a.worktrees.sidebarPath',
  's22a.appshot.sectionTitle',
  's22a.appshot.shortcut_shiftShift',
  's22a.appshot.shortcut_ctrlCtrl',
  's22a.appshot.shortcut_altAlt',
  's22b.mcpApp.openApp',
  's22c.record.statusTitle',
  's22c.oauth.authOAuth',
  's22c.oauth.clientId',
  's22c.oauth.clientSecret',
  's22c.oauth.scopes',
  's22d.petdex.version',
  's22d.wiki.navTitle',
  's22d.wiki.heroName',
  's22d.wiki.wikiTab',
  's22d.wiki.english',
  's28.newTask.duckAlt',
  's28.modals.aboutRuntime',
];

// Literal attribute values allowed by the R-05/§5.5 whitelist: brand names and technical examples.
const LITERAL_ATTR_WHITELIST = new Set([
  '',
  'Qoduck',
  'https://api.example.com/v1',
  '0 9 * * 1-5',
  'npm test',
  'qoder/',
  'http://127.0.0.1:7890',
  'https://api.openai.com/v1',
]);

const REQUIRED_S28_KEYS = [
  'common.retry',
  'common.errorTitle',
  'common.errorAction',
  'common.errorSave',
  'common.errorHint',
  'common.dismiss',
  'common.collapseAll',
  'common.expandAll',
  'nav.attentionCount',
  'sidebar.emptyTitle',
  'sidebar.emptyHint',
  'sidebar.newTask',
  'sidebar.resize',
  'sidebar.taskMenu',
  'newTask.activityTitle',
  'newTask.activitySummary',
  'newTask.activityToggle',
  'chat.emptyTitle',
  'chat.emptyHint',
  'chat.emptyCta',
  'composer.addMenuTitle',
  'composer.modeMenuTitle',
  'composer.contextMenuTitle',
  'composer.workspacePicker',
  'composer.noWorkspace',
  'composer.sendAria',
  'composer.permissionAria',
  'composer.effortAria',
  'composer.modelAria',
  'composer.metricsDetails',
  'dock.overview',
  'dock.resize',
  'dock.emptySources',
  'dock.closeLogs',
  'status.ready',
  'status.diagnostics',
  'settings.searchLabel',
  'settings.noResults',
  'changes.none',
  'wiki.copyPage',
  'wiki.cardPin',
  'shortcuts.title',
  'attention.open',
  'attention.searchPlaceholder',
  'attention.refreshed',
  'context.scrollBottom',
  'toast.exportedSession',
  'toast.tone.info',
  'toast.tone.success',
  'toast.tone.error',
  'plugin.openUiError',
  'boot.loading',
  'boot.slow',
  'menu.exportSession',
  'menu.checkpoints',
  'a11y.floatingHelp',
  'a11y.appMenu',
  'a11y.minimize',
  'a11y.maximize',
  'a11y.restore',
  'a11y.closeWindow',
  'extension.loadingModels',
  'extension.initializing',
];

const SHORTCUT_IDS = [
  'input.send',
  'input.focus',
  'nav.palette',
  'nav.settings',
  'nav.back',
  'nav.forward',
  'nav.cycleView',
  'nav.sidebar',
  'nav.rightDock',
  'tools.files',
  'tools.terminal',
  'tools.preview',
  'tools.browser',
  'task.new',
  'task.switchModel',
  'task.search',
  'task.planMode',
  'task.stop',
  'task.compact',
  'system.quickNote',
  'system.appshot',
  'system.close',
  'help.shortcuts',
];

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

describe('S28 i18n sweep (W24)', () => {
  it('completes EN/RU keys and keeps 44 RU-only plural forms', () => {
    const enKeys = Object.keys(mergedEn);
    const ruKeys = Object.keys(mergedRu);
    expect(enKeys.filter((k) => !(k in mergedRu))).toEqual([]);
    const ruOnly = ruKeys.filter((k) => !(k in mergedEn));
    expect(ruOnly).toHaveLength(44);
    for (const key of ruOnly) expect(key, key).toMatch(/_(few|many)$/);
    for (const [key, value] of Object.entries(mergedEn)) {
      if (typeof value === 'string') expect(value.trim().length, 'EN ' + key).toBeGreaterThan(0);
      else expect(Array.isArray(value) && value.length > 0, 'EN ' + key).toBe(true);
    }
    for (const [key, value] of Object.entries(mergedRu)) {
      if (typeof value === 'string') expect(value.trim().length, 'RU ' + key).toBeGreaterThan(0);
      else expect(Array.isArray(value) && value.length > 0, 'RU ' + key).toBe(true);
    }
  });

  it('keeps plural groups complete in EN (_one/_other) and RU (_one/_few/_many/_other)', () => {
    const enKeys = new Set(Object.keys(mergedEn));
    const ruKeys = new Set(Object.keys(mergedRu));
    const bases = new Set<string>();
    for (const key of enKeys) {
      const m = /^(.*)_one$/.exec(key);
      if (m) bases.add(m[1]);
    }
    expect(bases.size).toBeGreaterThanOrEqual(22);
    for (const base of bases) {
      expect(enKeys.has(base + '_one'), 'EN ' + base + '_one').toBe(true);
      expect(enKeys.has(base + '_other'), 'EN ' + base + '_other').toBe(true);
      expect(ruKeys.has(base + '_one'), 'RU ' + base + '_one').toBe(true);
      expect(ruKeys.has(base + '_few'), 'RU ' + base + '_few').toBe(true);
      expect(ruKeys.has(base + '_many'), 'RU ' + base + '_many').toBe(true);
      expect(ruKeys.has(base + '_other'), 'RU ' + base + '_other').toBe(true);
    }
  });

  it('applies the §4.8 value renames and keeps menu items untouched', () => {
    expect(valueOf(mergedEn, 'nav.myAttention')).toBe('Needs attention');
    expect(valueOf(mergedRu, 'nav.myAttention')).toBe('Требует внимания');
    expect(valueOf(mergedEn, 'settings.pages.myAttention')).toBe('Needs attention');
    expect(valueOf(mergedRu, 'settings.pages.myAttention')).toBe('Требует внимания');
    expect(valueOf(mergedRu, 'composer.askEveryTime')).toBe('Спрашивать каждый раз');
    expect(valueOf(mergedRu, 'composer.localExecution')).toBe('Локально');
    expect(valueOf(mergedRu, 'composer.effortOff')).toBe('Выкл');
    expect(valueOf(mergedRu, 'composer.effortLow')).toBe('Низкий');
    expect(valueOf(mergedRu, 'composer.effortMedium')).toBe('Средний');
    expect(valueOf(mergedRu, 'composer.effortHigh')).toBe('Высокий');
    expect(valueOf(mergedRu, 'composer.effortMax')).toBe('Макс.');
    expect(valueOf(mergedRu, 'settings.pages.computerUse')).toBe('Управление компьютером');
    expect(valueOf(mergedRu, 'settings.pages.worktrees')).toBe('Рабочие деревья');
    expect(valueOf(mergedEn, 's22a.sideTasks.mainTab')).toBe('Main task');
    expect(valueOf(mergedRu, 's22a.sideTasks.mainTab')).toBe('Основная задача');
    expect(valueOf(mergedRu, 's22a.sideTasks.sideTab')).toBe('Побочная задача');
    expect(valueOf(mergedRu, 's22a.sideTasks.sideView')).toBe('Побочная задача');
    expect(valueOf(mergedRu, 's22a.sideTasks.askInSide')).toBe('Спросить в побочной задаче');
    expect(valueOf(mergedRu, 's22a.sideTasks.openSide')).toBe('Открыть побочную задачу');
    expect(valueOf(mergedRu, 's22a.sideTasks.dockTitle')).toBe('Побочные задачи');
    expect(valueOf(mergedRu, 's22a.sideTasks.settingsSection')).toBe('Побочные задачи');
    expect(valueOf(mergedEn, 's22a.appshot.addMenu')).toBe('Add AppShot');
    expect(valueOf(mergedRu, 's22a.appshot.addMenu')).toBe('Сделать AppShot');
    expect(valueOf(mergedRu, 's22d.skillEvolution.settingLabel')).toBe('Подсказки развития навыков');
    expect(valueOf(mergedEn, 'taskHeader.statusOnline')).toBe('Ready');
    expect(valueOf(mergedRu, 'taskHeader.statusOnline')).toBe('Готов');
    expect(valueOf(mergedEn, 'settings.groups.account')).toBe('Core');
    expect(valueOf(mergedRu, 'settings.groups.account')).toBe('Основное');
    expect(valueOf(mergedEn, 'settings.groups.extensions')).toBe('AI & extensions');
    expect(valueOf(mergedRu, 'settings.groups.extensions')).toBe('ИИ и расширения');
    expect(valueOf(mergedEn, 'settings.groups.management')).toBe('Tools');
    expect(valueOf(mergedRu, 'settings.groups.management')).toBe('Инструменты');
    expect(valueOf(mergedEn, 'settings.groups.coding')).toBe('Code & Git');
    expect(valueOf(mergedRu, 'settings.groups.coding')).toBe('Код и Git');
    expect(valueOf(mergedEn, 'settings.groups.other')).toBe('Data');
    expect(valueOf(mergedRu, 'settings.groups.other')).toBe('Данные');
    for (const key of ['menu.file', 'menu.edit', 'menu.view', 'menu.help']) {
      expect(valueOf(mergedEn, key)).toBe(valueOf(mergedRu, key));
      expect(valueOf(mergedEn, key)).toMatch(/^(File|Edit|View|Help)$/);
    }
  });

  it('allows identical EN/RU values only inside the explicit whitelist', () => {
    const identical = Object.keys(mergedEn)
      .filter((key) => typeof mergedEn[key] === 'string' && mergedEn[key] === mergedRu[key])
      .sort();
    const allowed = new Set(SAME_VALUE_WHITELIST);
    expect(identical.filter((key) => !allowed.has(key))).toEqual([]);
    expect(SAME_VALUE_WHITELIST.filter((key) => !(key in mergedEn))).toEqual([]);
  });

  it('defines all §4.8 s28 keys and all 23 shortcut labels with non-empty values', () => {
    for (const key of REQUIRED_S28_KEYS) {
      const full = 's28.' + key;
      expect(valueOf(mergedEn, full).trim().length, 'EN ' + full).toBeGreaterThan(0);
      expect(valueOf(mergedRu, full).trim().length, 'RU ' + full).toBeGreaterThan(0);
    }
    for (const id of SHORTCUT_IDS) {
      const full = 's28.shortcuts.labels.' + id;
      expect(valueOf(mergedEn, full).trim().length, 'EN ' + full).toBeGreaterThan(0);
      expect(valueOf(mergedRu, full).trim().length, 'RU ' + full).toBeGreaterThan(0);
    }
    const labelsEn = (s28En as { shortcuts: { labels: Record<string, string> } }).shortcuts.labels;
    const labelsRu = (s28Ru as { shortcuts: { labels: Record<string, string> } }).shortcuts.labels;
    expect(Object.keys(labelsEn).sort()).toEqual([...SHORTCUT_IDS].sort());
    expect(Object.keys(labelsRu).sort()).toEqual([...SHORTCUT_IDS].sort());
    const defaultsSrc = fs.readFileSync(path.join(RENDERER_DIR, 'settings', 'VoiceAndAttentionPanels.tsx'), 'utf8');
    for (const id of SHORTCUT_IDS) {
      const escaped = id.replace(/\./g, '\\.');
      const m = new RegExp("\\{ id: '" + escaped + "', category: '[^']+', label: '([^']+)'").exec(defaultsSrc);
      expect(m, 'default shortcut label ' + id).toBeTruthy();
      expect(labelsEn[id], 'EN label ' + id).toBe(m?.[1]);
    }
  });

  it('has no raw literal aria-label/title/placeholder/alt outside the technical whitelist', () => {
    const files = walkSourceFiles(RENDERER_DIR, ['.tsx']);
    expect(files.length).toBeGreaterThan(80);
    const re = /\b(aria-label|title|placeholder|alt)=(?:"([^"]*)"|'([^']*)'|\{\s*(?:"([^"]*)"|'([^']*)')\s*\})/g;
    const violations: string[] = [];
    let found = 0;
    for (const file of files) {
      const rel = path.relative(RENDERER_DIR, file).replace(/\\/g, '/');
      const src = fs.readFileSync(file, 'utf8');
      const lines = src.split(/\r?\n/);
      lines.forEach((line, idx) => {
        let m: RegExpExecArray | null;
        re.lastIndex = 0;
        while ((m = re.exec(line))) {
          const value = m[2] ?? m[3] ?? m[4] ?? m[5] ?? '';
          found += 1;
          if (!LITERAL_ATTR_WHITELIST.has(value)) {
            violations.push(rel + ':' + (idx + 1) + ' ' + m[1] + '=' + JSON.stringify(value));
          }
        }
      });
    }
    expect(found).toBeGreaterThan(0);
    expect(violations).toEqual([]);
  });

  it('resolves every static t() key used in renderer sources in both EN and RU', () => {
    const files = walkSourceFiles(RENDERER_DIR, ['.ts', '.tsx']).filter((file) => !file.replace(/\\/g, '/').includes('/i18n/'));
    const re = /\bt\(\s*(['"])([^'"\n]+)\1\s*(?:[,)])/g;
    const missing: string[] = [];
    const resolves = (map: Record<string, unknown>, key: string) =>
      key in map || (key + '_one') in map || (key + '_other') in map;
    for (const file of files) {
      const rel = path.relative(RENDERER_DIR, file).replace(/\\/g, '/');
      const src = fs.readFileSync(file, 'utf8');
      const lines = src.split(/\r?\n/);
      lines.forEach((line, idx) => {
        let m: RegExpExecArray | null;
        re.lastIndex = 0;
        while ((m = re.exec(line))) {
          const key = m[2];
          if (!resolves(mergedEn, key) || !resolves(mergedRu, key)) {
            missing.push(rel + ':' + (idx + 1) + ' ' + key);
          }
        }
      });
    }
    expect(missing).toEqual([]);
  });
});
