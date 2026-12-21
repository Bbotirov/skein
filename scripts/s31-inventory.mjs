#!/usr/bin/env node
/**
 * S31 guard: proves that the redesign lost no function.
 *
 *   node scripts/s31-inventory.mjs --before   record the contracts as they were (run once, on the old UI)
 *   node scripts/s31-inventory.mjs            compare with the current code and write FUNCTION-INVENTORY.md
 *
 * A control may move freely. A control that disappears must be listed in RENAMED, otherwise the run fails.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REPO = path.resolve(import.meta.dirname, '..');
const RENDERER = path.join(REPO, 'ui', 'desktop', 'src', 'renderer');
const DOCS = path.join(REPO, 'docs', 'S31-REDESIGN');
const BEFORE = path.join(DOCS, 'inventory-before.json');
const REPORT = path.join(DOCS, 'FUNCTION-INVENTORY.md');

/** Old data-testid → new data-testid, for controls that got a new name on purpose. */
const RENAMED = {};

const rel = (file) => path.relative(RENDERER, file).replace(/\\/g, '/');
const listFiles = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listFiles(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\./.test(entry.name) ? [full] : [];
  });

function readContracts() {
  const file = path.join(os.tmpdir(), `s31-contracts-${process.pid}.json`);
  try {
    execFileSync(process.execPath, [path.join(REPO, 'scripts', 's28-parity-check.mjs'), '--snapshot', file]);
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } finally {
    fs.rmSync(file, { force: true });
  }
}

function unionMembers(source, typeName) {
  const body = source.match(new RegExp(`export type ${typeName} =([\\s\\S]*?);`))?.[1] ?? '';
  return [...body.matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

function snapshot() {
  const contracts = readContracts();
  const sources = listFiles(RENDERER).map((file) => ({ file: rel(file), text: fs.readFileSync(file, 'utf8') }));
  const whereIs = (needle) => sources.filter((s) => s.text.includes(needle)).map((s) => s.file).sort();
  const store = fs.readFileSync(path.join(RENDERER, 'store', 'appStore.ts'), 'utf8');
  const templates = [
    ...new Set(sources.flatMap((s) => [...s.text.matchAll(/data-testid=\{`([^`]+)`\}/g)].map((m) => m[1]))),
  ].sort();
  return {
    head: contracts.head,
    controls: Object.fromEntries(Object.keys(contracts.testids.literalCounts).sort().map((id) => [id, whereIs(id)])),
    // Only the fixed prefix identifies a templated control: the expression inside may be renamed freely.
    families: Object.fromEntries(
      [...new Set(templates.map((t) => t.split('${')[0]).filter(Boolean))].map((p) => [p, whereIs(`\`${p}\${`)]),
    ),
    shortcuts: contracts.shortcuts.map((s) => ({ id: s.id, label: s.label, combo: s.defaultCombo })),
    api: Object.keys(contracts.windowQoder.names).sort(),
    ipc: contracts.ipcChannels.map((c) => c.channel).sort(),
    en: contracts.i18n.enKeys,
    ru: contracts.i18n.ruKeys,
    themes: contracts.themes,
    screens: unionMembers(store, 'MainView'),
    settingsPages: unionMembers(store, 'SettingsPageId'),
    modals: unionMembers(store, 'ModalId'),
    extensionTabs: unionMembers(store, 'ExtensionsTab'),
  };
}

function e2eUsage() {
  const dir = path.join(REPO, 'scripts');
  const suites = fs
    .readdirSync(dir)
    .filter((f) => /^e2e-.*\.mjs$/.test(f))
    .map((f) => ({ name: f.replace(/^e2e-|\.mjs$/g, ''), text: fs.readFileSync(path.join(dir, f), 'utf8') }));
  const unitTests = [];
  const collect = (d) =>
    fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
      const full = path.join(d, e.name);
      if (e.isDirectory()) collect(full);
      else if (/\.test\.tsx?$/.test(e.name)) unitTests.push(fs.readFileSync(full, 'utf8'));
    });
  collect(RENDERER);
  return (needle) => {
    const hits = suites.filter((s) => s.text.includes(needle)).map((s) => s.name);
    if (unitTests.some((t) => t.includes(needle))) hits.push('vitest');
    return hits.length ? hits.join(', ') : 'код + parity';
  };
}

if (process.argv.includes('--before')) {
  if (fs.existsSync(BEFORE)) throw new Error(`${BEFORE} already exists: the "before" state is recorded once`);
  fs.mkdirSync(DOCS, { recursive: true });
  fs.writeFileSync(BEFORE, `${JSON.stringify(snapshot())}\n`);
  console.log('[s31-inventory] recorded', path.relative(REPO, BEFORE));
  process.exit(0);
}

const before = JSON.parse(fs.readFileSync(BEFORE, 'utf8'));
const after = snapshot();
const checkedBy = e2eUsage();
const lost = [];
const place = (files) => (files?.length ? files.join('<br>') : '—');

function controlRows(oldMap, newMap, suffix) {
  return Object.keys(oldMap).map((id) => {
    const target = RENAMED[id] ?? id;
    if (!newMap[target]?.length) lost.push(`control ${id}`);
    const name = target === id ? `\`${id}${suffix}\`` : `\`${id}${suffix}\` → \`${target}${suffix}\``;
    return `| ${name} | ${place(oldMap[id])} | ${place(newMap[target])} | ${checkedBy(target)} |`;
  });
}

function compareList(kind, oldList, newList) {
  const current = new Set(newList);
  const missing = oldList.filter((x) => !current.has(x));
  missing.forEach((x) => lost.push(`${kind} ${x}`));
  const added = newList.filter((x) => !oldList.includes(x));
  return `| ${kind} | ${oldList.length} | ${newList.length} | ${missing.length} | ${added.length} |`;
}

const totals = [
  compareList('Экраны', before.screens, after.screens),
  compareList('Страницы настроек', before.settingsPages, after.settingsPages),
  compareList('Окна', before.modals, after.modals),
  compareList('Вкладки расширений', before.extensionTabs, after.extensionTabs),
  compareList('Шорткаты', before.shortcuts.map((s) => `${s.id} (${s.combo})`), after.shortcuts.map((s) => `${s.id} (${s.combo})`)),
  compareList('Методы window.qoder', before.api, after.api),
  compareList('Каналы IPC', before.ipc, after.ipc),
  compareList('Строки EN', before.en, after.en),
  compareList('Строки RU', before.ru, after.ru),
  compareList('Темы', before.themes, after.themes),
];
const head = '| Функция (контрол) | Где была | Где теперь | Как проверяется |\n|---|---|---|---|';
const controls = controlRows(before.controls, after.controls, '');
const families = controlRows(before.families, after.families, '<…>');
const addedControls = Object.keys(after.controls).filter((id) => !(id in before.controls));

fs.writeFileSync(
  REPORT,
  [
    '# Инвентарь функций: до и после',
    '',
    `До: \`${before.head}\`. Файл собран \`scripts/s31-inventory.mjs\`; руками не править.`,
    '«код + parity» значит: контрол есть в коде, но отдельного E2E или юнита на него нет.',
    '',
    '| Раздел | До | После | Потеряно | Добавлено |',
    '|---|---|---|---|---|',
    ...totals,
    `| Контролы | ${controls.length} | ${Object.keys(after.controls).length} | ${lost.filter((l) => l.startsWith('control')).length} | ${addedControls.length} |`,
    '',
    '## Экраны, страницы, окна',
    '',
    `Экраны: ${after.screens.join(', ')}.`,
    '',
    `Настройки: ${after.settingsPages.join(', ')}.`,
    '',
    `Окна: ${after.modals.join(', ')}.`,
    '',
    '## Шорткаты',
    '',
    ...after.shortcuts.map((s) => `- \`${s.combo}\` — ${s.label} (\`${s.id}\`)`),
    '',
    '## Контролы',
    '',
    head,
    ...controls,
    '',
    '## Семейства контролов (имя с переменной частью)',
    '',
    head,
    ...families,
    '',
    '## Новые контролы',
    '',
    ...(addedControls.length ? addedControls.map((id) => `- \`${id}\` — ${place(after.controls[id])}`) : ['Пока нет.']),
    '',
  ].join('\n'),
);
console.log(totals.join('\n'));
if (lost.length) {
  console.error(`[s31-inventory] FAIL: lost ${lost.length}\n - ${lost.slice(0, 60).join('\n - ')}`);
  process.exit(1);
}
console.log(`[s31-inventory] PASS: ${controls.length} controls and ${families.length} families kept, ${addedControls.length} added`);
