#!/usr/bin/env node
/**
 * S28 guard: parity snapshot of UI contracts (data-testid, E2E selectors/locators, i18n keys,
 * shortcuts, IPC channels, themes, window.qoder.* API) and style baseline (new hex / fractional px /
 * inline fontSize are rejected).
 *
 * Usage:
 *   node scripts/s28-parity-check.mjs --write-baseline
 *   node scripts/s28-parity-check.mjs
 *   node scripts/s28-parity-check.mjs --json
 *   node scripts/s28-parity-check.mjs --snapshot <file>   (current contracts, baseline untouched)
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const REPO = path.resolve(import.meta.dirname, '..');
const RENDERER = path.join(REPO, 'ui', 'desktop', 'src', 'renderer');
const PRELOAD = path.join(REPO, 'ui', 'desktop', 'src', 'preload.ts');
const IPC_FILE = path.join(REPO, 'ui', 'desktop', 'src', 'shared', 'ipc.ts');
const I18N_DIR = path.join(RENDERER, 'i18n');
const GLOBAL_CSS = path.join(RENDERER, 'styles', 'global.css');
const TOKENS_CSS = path.join(RENDERER, 'styles', 'tokens.css');
const BASELINE_PATH = path.join(REPO, 'docs', 'S28-UI-BASELINE.json');
const SCRIPTS_DIR = path.join(REPO, 'scripts');

const ARGS = new Set(process.argv.slice(2));
const WRITE = ARGS.has('--write-baseline');
const AS_JSON = ARGS.has('--json');
const SNAPSHOT = ARGS.has('--snapshot') ? process.argv[process.argv.indexOf('--snapshot') + 1] : '';
const BT = '\x60';

const sha256 = (text) => crypto.createHash('sha256').update(String(text)).digest('hex');

function walk(dir, filter) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walk(full, filter));
    else if (!filter || filter(full)) out.push(full);
  }
  return out;
}

const rel = (p) => path.relative(REPO, p).replace(/\\/g, '/');
const read = (p) => fs.readFileSync(p, 'utf8');
const lineOf = (src, idx) => src.slice(0, idx).split(/\r?\n/).length;

function countBy(items) {
  const map = {};
  for (const item of items) map[item] = (map[item] ?? 0) + 1;
  return map;
}

function parseQuoted(text) {
  const q = text[0];
  if (q !== "'" && q !== '"' && q !== BT) return null;
  let out = '';
  let esc = false;
  for (let i = 1; i < text.length; i += 1) {
    const c = text[i];
    if (esc) {
      out += c === 'n' ? '\n' : c === 't' ? '\t' : c;
      esc = false;
      continue;
    }
    if (c === '\\') {
      esc = true;
      continue;
    }
    if (c === q) return { value: out, end: i + 1, raw: text.slice(0, i + 1) };
    if (q === BT && c === '$' && text[i + 1] === '{') return null;
    out += c;
  }
  return null;
}

function readBraced(src, openIdx) {
  if (src[openIdx] !== '{') return null;
  let depth = 0;
  let quote = null;
  let esc = false;
  let lineComment = false;
  let blockComment = false;
  for (let i = openIdx; i < src.length; i += 1) {
    const c = src[i];
    const n = src[i + 1];
    if (lineComment) {
      if (c === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (c === '*' && n === '/') {
        blockComment = false;
        i += 1;
      }
      continue;
    }
    if (quote) {
      if (esc) {
        esc = false;
        continue;
      }
      if (c === '\\') {
        esc = true;
        continue;
      }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '/' && n === '/') {
      lineComment = true;
      i += 1;
      continue;
    }
    if (c === '/' && n === '*') {
      blockComment = true;
      i += 1;
      continue;
    }
    if (c === "'" || c === '"' || c === BT) {
      quote = c;
      continue;
    }
    if (c === '{') depth += 1;
    else if (c === '}') {
      depth -= 1;
      if (depth === 0) return { inner: src.slice(openIdx + 1, i), end: i + 1 };
    }
  }
  return null;
}

function componentNameBefore(src, idx) {
  const before = src.slice(0, idx);
  const re = /(?:export\s+)?(?:async\s+)?(?:function|const)\s+([A-Z][A-Za-z0-9_]*)/g;
  let last = null;
  let m;
  while ((m = re.exec(before))) last = m[1];
  return last;
}

function tagTestIdValues(name, allTsx) {
  const values = new Map();
  let omitted = false;
  const tagRe = new RegExp('<' + name + '(?=[\\s>/])', 'g');
  for (const { src } of allTsx) {
    let m;
    tagRe.lastIndex = 0;
    while ((m = tagRe.exec(src))) {
      let i = m.index + m[0].length;
      let depth = 0;
      let quote = null;
      let esc = false;
      let end = -1;
      for (; i < src.length; i += 1) {
        const c = src[i];
        if (quote) {
          if (esc) esc = false;
          else if (c === '\\') esc = true;
          else if (c === quote) quote = null;
          continue;
        }
        if (c === "'" || c === '"' || c === BT) {
          quote = c;
          continue;
        }
        if (c === '{') depth += 1;
        else if (c === '}') depth -= 1;
        else if (c === '>' && depth === 0) {
          end = i;
          break;
        }
      }
      if (end < 0) continue;
      const tag = src.slice(m.index + m[0].length, end);
      const tm = /\btestId\s*=\s*(?:"([^"]*)"|'([^']*)'|(\{[^}]*\}))/.exec(tag);
      if (!tm) {
        omitted = true;
        continue;
      }
      const val = tm[1] ?? tm[2];
      if (val !== undefined) values.set(val, (values.get(val) ?? 0) + 1);
      else {
        let expr = tm[3];
        if (expr.startsWith('{') && expr.endsWith('}')) expr = expr.slice(1, -1).trim();
        if (expr.startsWith(BT)) {
          values.set(expr, (values.get(expr) ?? 0) + 1);
        } else {
          const q = /'([^']*)'|"([^"]*)"/.exec(expr);
          if (q) values.set(q[1] ?? q[2], (values.get(q[1] ?? q[2]) ?? 0) + 1);
          else values.set(expr, (values.get(expr) ?? 0) + 1);
        }
      }
    }
  }
  return { values: [...values.keys()].sort(), omitted };
}

function possibleValues(expr, file, src, idx, allTsx) {
  const trimmed = expr.trim();
  const strings = [];
  const litRe = /'([^'\\]*)'|"([^"\\]*)"/g;
  let m;
  while ((m = litRe.exec(trimmed))) strings.push(m[1] ?? m[2]);
  const isTernary = trimmed.includes('?') && trimmed.includes(':');
  if (isTernary && strings.indexOf('?') < 0) {
    const branchText = trimmed.slice(trimmed.indexOf('?') + 1);
    const [yesPart, noPart] = branchText.split(':');
    const branchStrings = (part) => {
      const out = [];
      const re = /'([^'\\]*)'|"([^"\\]*)"/g;
      let mm;
      while ((mm = re.exec(part ?? ''))) out.push(mm[1] ?? mm[2]);
      return out;
    };
    const out = [...new Set([...branchStrings(yesPart), ...branchStrings(noPart)])];
    if (/\bundefined\b|\bnull\b/.test(trimmed)) out.push('(unset / not rendered)');
    return { values: out, source: 'ternary' };
  }
  if (/^TEST_IDS\[/.test(trimmed)) {
    const block = /const\s+TEST_IDS[^=]*=\s*\{([\s\S]*?)\};/.exec(src);
    if (block) {
      const vals = [];
      const re = /:\s*'([^']+)'|:\s*"([^"]+)"/g;
      let mm;
      while ((mm = re.exec(block[1]))) vals.push(mm[1] ?? mm[2]);
      return { values: [...new Set(vals)].sort(), source: 'TEST_IDS map' };
    }
  }
  if (trimmed === 'id' && file.endsWith('TaskHeader.tsx')) {
    const vals = [];
    const re = /\{\s*id:\s*'([^']+)'/g;
    let mm;
    while ((mm = re.exec(src))) vals.push(mm[1]);
    return { values: [...new Set(vals)].sort(), source: 'items array ids' };
  }
  const comp = componentNameBefore(src, idx);
  if (!comp) return { values: ['<unresolved: ' + trimmed + '>'], source: 'expression' };
  const declIdx = src.search(new RegExp('(?:export\\s+)?(?:function|const)\\s+' + comp + '\\b'));
  const declSlice = declIdx >= 0 ? src.slice(declIdx, idx) : '';
  const def = new RegExp('\\b' + trimmed + '\\s*=\\s*[\'"]([^\'"]+)[\'"]').exec(declSlice.slice(0, Math.min(declSlice.length, 2200)));
  const found = tagTestIdValues(comp, allTsx);
  const values = new Set(found.values);
  if (def) values.add(def[1]);
  if (found.omitted && !def) values.add('(unset / not rendered)');
  return {
    values: [...values].sort(),
    source: 'prop ' + comp + (def ? ' (default ' + def[1] + ')' : '') + (found.omitted ? ' (prop omitted at some callsites)' : ''),
  };
}

function scanTestIds() {
  const tsxFiles = walk(RENDERER, (f) => f.endsWith('.tsx'));
  const allTsx = tsxFiles.map((f) => ({ file: rel(f), src: read(f) }));
  const literalCounts = {};
  const literalFiles = {};
  const templateCounts = {};
  const templatePatterns = {};
  const expressions = [];
  const selectorsInTsx = [];
  let total = 0;
  let literalTotal = 0;
  let templateTotal = 0;
  let expressionTotal = 0;
  let filesWithTestid = 0;

  for (const { file, src } of allTsx) {
    let fileHas = false;
    // DockSection passes these props straight to its elements, so the literals are real test ids.
    const re = /data-testid|\b(?:toggle|empty)TestId(?==")/g;
    let m;
    while ((m = re.exec(src))) {
      total += 1;
      fileHas = true;
      const idx = m.index;
      const line = lineOf(src, idx);
      const tail = src.slice(idx + m[0].length);
      const eq = /^\s*=\s*/.exec(tail);
      if (!eq) {
        const rest = tail.slice(0, 80).replace(/\s+/g, ' ');
        selectorsInTsx.push({ file, line, raw: ('data-testid' + rest).slice(0, 120) });
        continue;
      }
      const vStart = src.length - tail.length + eq[0].length;
      const ch = src[vStart];
      if (ch === '"' || ch === "'") {
        const parsed = parseQuoted(src.slice(vStart));
        if (!parsed) continue;
        literalTotal += 1;
        literalCounts[parsed.value] = (literalCounts[parsed.value] ?? 0) + 1;
        (literalFiles[parsed.value] ??= new Set()).add(file);
        continue;
      }
      if (ch === '{') {
        const braced = readBraced(src, vStart);
        if (!braced) continue;
        const inner = braced.inner.trim();
        if (inner.startsWith(BT)) {
          templateTotal += 1;
          const raw = inner;
          templateCounts[raw] = (templateCounts[raw] ?? 0) + 1;
          const pattern = raw.replace(/\$\{[^}]*\}/g, '*');
          templatePatterns[pattern] = (templatePatterns[pattern] ?? 0) + 1;
        } else if ((inner.startsWith("'") && inner.endsWith("'")) || (inner.startsWith('"') && inner.endsWith('"'))) {
          literalTotal += 1;
          const value = inner.slice(1, -1);
          literalCounts[value] = (literalCounts[value] ?? 0) + 1;
          (literalFiles[value] ??= new Set()).add(file);
        } else {
          expressionTotal += 1;
          const pv = possibleValues(inner, file, src, idx, allTsx);
          expressions.push({
            file,
            line,
            expression: inner.replace(/\s+/g, ' ').trim(),
            component: componentNameBefore(src, idx),
            source: pv.source,
            possibleValues: pv.values,
          });
        }
        continue;
      }
    }
    if (fileHas) filesWithTestid += 1;
  }

  const nonTsxSelectors = [];
  for (const f of [...walk(RENDERER, (x) => x.endsWith('.ts') && !x.endsWith('.d.ts')), GLOBAL_CSS]) {
    const src = read(f);
    const re = /data-testid/g;
    let m;
    while ((m = re.exec(src))) {
      const after = src.slice(m.index, m.index + 140).replace(/\s+/g, ' ');
      nonTsxSelectors.push({ file: rel(f), line: lineOf(src, m.index), raw: after });
    }
  }

  return {
    totalTsxOccurrences: total,
    jsxAttributes: literalTotal + templateTotal + expressionTotal,
    literalTotal,
    literalUnique: Object.keys(literalCounts).length,
    literalCounts,
    literalFiles: Object.fromEntries(Object.entries(literalFiles).map(([k, v]) => [k, [...v].sort()])),
    templateTotal,
    templateUnique: Object.keys(templateCounts).length,
    templateCounts,
    templatePatterns,
    expressionTotal,
    expressions,
    filesWithTestid,
    selectorsInTsx,
    nonTsxSelectors,
  };
}

function parseI18n() {
  function extractObject(src, idx) {
    let i = src.indexOf('{', idx);
    let depth = 0;
    let quote = null;
    let esc = false;
    let block = false;
    let line = false;
    for (let j = i; j < src.length; j += 1) {
      const c = src[j];
      const n = src[j + 1];
      if (line) {
        if (c === '\n') line = false;
        continue;
      }
      if (block) {
        if (c === '*' && n === '/') {
          block = false;
          j += 1;
        }
        continue;
      }
      if (quote) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === quote) quote = null;
        continue;
      }
      if (c === '/' && n === '/') {
        line = true;
        j += 1;
        continue;
      }
      if (c === '/' && n === '*') {
        block = true;
        j += 1;
        continue;
      }
      if (c === "'" || c === '"' || c === BT) {
        quote = c;
        continue;
      }
      if (c === '{') depth += 1;
      else if (c === '}') {
        depth -= 1;
        if (depth === 0) return src.slice(i, j + 1);
      }
    }
    throw new Error('unterminated object');
  }
  function flatten(obj, prefix, out) {
    for (const [k, v] of Object.entries(obj)) {
      const key = prefix ? prefix + '.' + k : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out);
      else out[key] = v;
    }
    return out;
  }
  function loadExport(file, exp) {
    const src = read(path.join(I18N_DIR, file));
    const marker = 'export const ' + exp;
    const idx = src.indexOf(marker);
    if (idx < 0) throw new Error('missing ' + exp + ' in ' + file);
    const eq = src.indexOf('=', idx);
    const obj = Function('return (' + extractObject(src, eq) + ')')();
    return flatten(obj, '', {});
  }
  const merge = (baseObj, namespaces) => {
    const out = { ...baseObj };
    for (const [ns, file, exp] of namespaces) {
      for (const [k, v] of Object.entries(loadExport(file, exp))) out[ns + '.' + k] = v;
    }
    return out;
  };
  const namespacesEn = [
    ['s24', 's24.ts', 's24En'],
    ['s24i', 's24i.ts', 's24iEn'],
    ['s25', 's25.ts', 's25En'],
    ['s23', 's23.ts', 's23En'],
    ['s22a', 's22a.ts', 's22aEn'],
    ['s22b', 's22b.ts', 's22bEn'],
    ['s22c', 's22c.ts', 's22cEn'],
    ['s22d', 's22d.ts', 's22dEn'],
  ];
  const namespacesRu = [
    ['s24', 's24.ts', 's24Ru'],
    ['s24i', 's24i.ts', 's24iRu'],
    ['s25', 's25.ts', 's25Ru'],
    ['s23', 's23.ts', 's23Ru'],
    ['s22a', 's22a.ts', 's22aRu'],
    ['s22b', 's22b.ts', 's22bRu'],
    ['s22c', 's22c.ts', 's22cRu'],
    ['s22d', 's22d.ts', 's22dRu'],
  ];
  try {
    const idx = read(path.join(I18N_DIR, 'index.ts'));
    if (/from\s+['"]\.\/s28['"]/.test(idx)) {
      namespacesEn.push(['s28', 's28.ts', 's28En']);
      namespacesRu.push(['s28', 's28.ts', 's28Ru']);
    }
    if (/from\s+['"]\.\/s31['"]/.test(idx)) {
      namespacesEn.push(['s31', 's31.ts', 's31En']);
      namespacesRu.push(['s31', 's31.ts', 's31Ru']);
    }
  } catch {
    // W1 scaffold may not exist yet
  }
  const en = merge(loadExport('en.ts', 'en'), namespacesEn);
  const ru = merge(loadExport('ru.ts', 'ru'), namespacesRu);
  return { en, ru };
}

function scanE2E(i18n) {
  const files = walk(SCRIPTS_DIR, (f) => /e2e-.*\.mjs$/.test(path.basename(f))).sort();
  const attrSelectors = [];
  const textLocators = [];
  const enValuesByKey = new Map(Object.entries(i18n.en).map(([k, v]) => [k, String(v)]));
  const valueIndex = new Map();
  const addValue = (value, key) => {
    if (!value || value.length < 2) return;
    const arr = valueIndex.get(value) ?? [];
    if (!arr.includes(key)) arr.push(key);
    valueIndex.set(value, arr);
  };
  for (const [key, value] of Object.entries(i18n.en)) addValue(String(value), key);
  for (const [key, value] of Object.entries(i18n.ru)) addValue(String(value), key);
  const matchI18n = (text) => {
    if (!text) return { keys: [], enHashes: {} };
    const keys = new Set(valueIndex.get(text) ?? []);
    if (keys.size === 0) {
      for (const [key, value] of Object.entries(i18n.en)) {
        const v = String(value);
        if (v.length >= 4 && (v.includes(text) || text.includes(v))) keys.add(key);
      }
      for (const [key, value] of Object.entries(i18n.ru)) {
        const v = String(value);
        if (v.length >= 4 && (v.includes(text) || text.includes(v))) keys.add(key);
      }
    }
    const list = [...keys].filter((k) => enValuesByKey.has(k)).sort().slice(0, 24);
    const hashes = {};
    for (const k of list) hashes[k] = sha256(enValuesByKey.get(k));
    return { keys: list, enHashes: hashes };
  };

  const quotedAlt = '(?:\\x60(?:[^\\x60\\\\]|\\\\.)*\\x60)';
  const hasTextRe = new RegExp('hasText\\s*:\\s*(\\/[^/\\n]+\\/[a-z]*|\'(?:[^\'\\\\]|\\\\.)*\'|"(?:[^"\\\\]|\\\\.)*"|' + quotedAlt + ')', 'g');
  const getByTextRe = new RegExp('getByText\\(\\s*(\\/[^/\\n]+\\/[a-z]*|\'(?:[^\'\\\\]|\\\\.)*\'|"(?:[^"\\\\]|\\\\.)*"|' + quotedAlt + '|[A-Za-z_$][\\w$]*)', 'g');
  const attrRe = /\[(?!data-testid)(?:role|data-[a-zA-Z0-9_-]+|aria-[a-zA-Z0-9_-]+)(?:[~|^$*]?=[^\]]+)?\]/g;
  const roleRe = /getByRole\(([^\n]*)\)/g;
  const asideRe = new RegExp('locator\\(\\s*([\'"\\x60])(aside[^\'"\\x60]*)\\1', 'g');
  const innerRe = new RegExp('innerText\\(\\)\\)?\\.includes\\(\\s*([\'"\\x60])([^\'"\\x60]*)\\1', 'g');

  for (const f of files) {
    const file = rel(f);
    const src = read(f);
    const lines = src.split(/\r?\n/);
    lines.forEach((line, idx) => {
      const lineNo = idx + 1;
      let m;
      attrRe.lastIndex = 0;
      while ((m = attrRe.exec(line))) attrSelectors.push({ file, line: lineNo, selector: m[0] });
      hasTextRe.lastIndex = 0;
      while ((m = hasTextRe.exec(line))) {
        const raw = m[1];
        const parsed = parseQuoted(raw);
        const text = parsed ? parsed.value : raw;
        const mi = parsed ? matchI18n(text) : { keys: [], enHashes: {} };
        textLocators.push({ file, line: lineNo, kind: 'hasText', raw, text: parsed ? text : null, pattern: !parsed, i18nKeys: mi.keys, enHashes: mi.enHashes });
      }
      getByTextRe.lastIndex = 0;
      while ((m = getByTextRe.exec(line))) {
        const raw = m[1];
        const parsed = parseQuoted(raw);
        const text = parsed ? parsed.value : raw;
        const mi = parsed ? matchI18n(text) : { keys: [], enHashes: {} };
        textLocators.push({ file, line: lineNo, kind: 'getByText', raw, text: parsed ? text : null, dynamic: !parsed, i18nKeys: mi.keys, enHashes: mi.enHashes });
      }
      roleRe.lastIndex = 0;
      while ((m = roleRe.exec(line))) {
        const call = m[1];
        const nameM = new RegExp('name\\s*:\\s*(\\/[^/\\n]+\\/[a-z]*|\'(?:[^\'\\\\]|\\\\.)*\'|"(?:[^"\\\\]|\\\\.)*"|' + quotedAlt + '|[A-Za-z_$][\\w$]*)').exec(call);
        if (!nameM) continue;
        const raw = nameM[1];
        const parsed = parseQuoted(raw);
        const text = parsed ? parsed.value : raw;
        const mi = parsed ? matchI18n(text) : { keys: [], enHashes: {} };
        textLocators.push({ file, line: lineNo, kind: 'getByRoleName', raw, text: parsed ? text : null, dynamic: !parsed, i18nKeys: mi.keys, enHashes: mi.enHashes });
      }
      asideRe.lastIndex = 0;
      while ((m = asideRe.exec(line))) {
        textLocators.push({ file, line: lineNo, kind: 'asideLocator', raw: m[2], text: m[2], i18nKeys: [], enHashes: {} });
      }
      innerRe.lastIndex = 0;
      while ((m = innerRe.exec(line))) {
        const mi = matchI18n(m[2]);
        textLocators.push({ file, line: lineNo, kind: 'innerTextIncludes', raw: m[2], text: m[2], i18nKeys: mi.keys, enHashes: mi.enHashes });
      }
    });
  }
  return { attrSelectors, textLocators };
}

function scanQoderApi() {
  const src = read(PRELOAD);
  const start = src.indexOf('const qoderAPI');
  const open = src.indexOf('{', start);
  const block = readBraced(src, open).inner;
  const namespaces = [];
  const names = [];
  const lines = block.split(/\r?\n/);
  let current = null;
  for (const line of lines) {
    const ns = /^ {2}([A-Za-z_$][\w$]*)\s*:\s*\{/.exec(line);
    if (ns) {
      current = ns[1];
      namespaces.push(current);
      continue;
    }
    if (/^ {2}\}/.test(line)) {
      current = null;
      continue;
    }
    if (current) {
      const meth = /^ {4}([A-Za-z_$][\w$]*)\s*:/.exec(line);
      if (meth) names.push(current + '.' + meth[1]);
    }
  }
  return { namespaces, methods: names, names: Object.fromEntries(names.map((n) => [n, true])) };
}

function scanShortcuts() {
  const src = read(path.join(RENDERER, 'settings', 'VoiceAndAttentionPanels.tsx'));
  const start = src.indexOf('export const DEFAULT_SHORTCUTS');
  const end = src.indexOf('];', start);
  const block = src.slice(start, end);
  const out = [];
  const re = /\{\s*id:\s*'([^']+)',\s*category:\s*'([^']*)',\s*label:\s*'([^']*)',\s*defaultCombo:\s*'([^']*)',\s*editable:\s*(true|false)\s*\}/g;
  let m;
  while ((m = re.exec(block))) {
    out.push({ id: m[1], category: m[2], label: m[3], defaultCombo: m[4], editable: m[5] === 'true' });
  }
  return out;
}

function scanIpcChannels() {
  const src = read(IPC_FILE);
  const start = src.indexOf('export const IPC_CHANNELS');
  const open = src.indexOf('{', start);
  const block = readBraced(src, open).inner;
  const out = [];
  const re = /^\s*([A-Z0-9_]+)\s*:\s*(['"])([^'"]+)\2\s*,?/gm;
  let m;
  while ((m = re.exec(block))) out.push({ name: m[1], channel: m[3] });
  return out;
}

function scanThemes() {
  const src = read(TOKENS_CSS);
  const themes = [];
  const re = /html\[data-theme=['"]([a-z-]+)['"]\]/g;
  let m;
  while ((m = re.exec(src))) if (!themes.includes(m[1])) themes.push(m[1]);
  return themes.filter((t) => /^(bee|forest|mint|parchment)-(dark|light)$/.test(t)).sort();
}

function styleMetrics(src) {
  const hex = (src.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).length;
  const fractionalPx = (src.match(/\b\d+\.\d+px\b/g) ?? []).length;
  return { hex, fractionalPx };
}

function scanStyles() {
  const tsxFiles = walk(RENDERER, (f) => f.endsWith('.tsx')).map(rel).sort();
  const perFile = {};
  const totals = { hex: 0, fractionalPx: 0, inlineFontSize: 0 };
  for (const file of tsxFiles) {
    const src = read(path.join(REPO, file));
    const m = styleMetrics(src);
    const inlineFontSize = (src.match(/\bfontSize\s*:/g) ?? []).length;
    perFile[file] = { ...m, inlineFontSize };
    totals.hex += m.hex;
    totals.fractionalPx += m.fractionalPx;
    totals.inlineFontSize += inlineFontSize;
  }
  const cssFile = 'ui/desktop/src/renderer/styles/global.css';
  const cssSrc = read(GLOBAL_CSS);
  const css = styleMetrics(cssSrc);
  return {
    exempt: ['ui/desktop/src/renderer/styles/tokens.css'],
    tsx: { totals, perFile },
    globalCss: { file: cssFile, ...css },
  };
}

function scanAll() {
  const i18n = parseI18n();
  const testids = scanTestIds();
  const e2e = scanE2E(i18n);
  const qoderApi = scanQoderApi();
  const shortcuts = scanShortcuts();
  const ipcChannels = scanIpcChannels();
  const themes = scanThemes();
  const styles = scanStyles();
  return {
    schema: 1,
    generatedAt: new Date().toISOString(),
    head: gitHead(),
    testids,
    e2eAttributeSelectors: e2e.attrSelectors,
    e2eTextLocators: e2e.textLocators,
    i18n: {
      enCount: Object.keys(i18n.en).length,
      ruCount: Object.keys(i18n.ru).length,
      enFiles: ['en.ts', 'ru.ts', 's22a.ts', 's22b.ts', 's22c.ts', 's22d.ts', 's23.ts', 's24.ts', 's24i.ts', 's25.ts'],
      enKeys: Object.keys(i18n.en).sort(),
      ruKeys: Object.keys(i18n.ru).sort(),
      enValueHashes: Object.fromEntries(Object.entries(i18n.en).map(([k, v]) => [k, sha256(String(v))])),
      ruValueHashes: Object.fromEntries(Object.entries(i18n.ru).map(([k, v]) => [k, sha256(String(v))])),
    },
    windowQoder: qoderApi,
    shortcuts,
    ipcChannels,
    themes,
    styleGate: styles,
  };
}

function gitHead() {
  try {
    const head = read(path.join(REPO, '.git', 'HEAD')).trim();
    if (head.startsWith('ref: ')) {
      const refPath = path.join(REPO, '.git', head.slice(5).trim());
      if (fs.existsSync(refPath)) return read(refPath).trim();
    }
    return head;
  } catch {
    return null;
  }
}

/**
 * E2E text locators rewritten on purpose. The old check may go only while its successor stays in the same file.
 * "Side tasks · 1" → "(1)": every dock heading now shows its count the same way.
 */
const REPLACED_TEXT_LOCATORS = {
  'scripts/e2e-s22.mjs | innerTextIncludes | Side tasks · 1':
    `assert.match(await page.locator('[data-testid="right-dock-side-tasks"]').innerText(), /Side tasks\\s*\\(1\\)/)`,
};

function isReplacedLocator(key, file) {
  const successor = REPLACED_TEXT_LOCATORS[key];
  return successor !== undefined && read(path.join(REPO, file)).includes(successor);
}

function verify(current, baseline) {
  const errors = [];
  const info = {};
  const curTids = current.testids;
  const baseTids = baseline.testids;
  for (const [id, count] of Object.entries(baseTids.literalCounts)) {
    const now = curTids.literalCounts[id] ?? 0;
    if (now < count) errors.push('testid literal "' + id + '" occurrences ' + now + ' < baseline ' + count);
  }
  for (const [pattern, count] of Object.entries(baseTids.templatePatterns)) {
    const now = curTids.templatePatterns[pattern] ?? 0;
    if (now < count) errors.push('testid template pattern "' + pattern + '" occurrences ' + now + ' < baseline ' + count);
  }
  for (const expr of baseTids.expressions) {
    const candidates = curTids.expressions.filter((e) => e.file === expr.file);
    const norm = (s) => s.replace(/\$\{[^}]*\}/g, '*').replace(/\s+/g, ' ').trim();
    const ok = candidates.some((e) => norm(e.expression) === norm(expr.expression));
    if (!ok) errors.push('testid expression missing in ' + expr.file + ':' + expr.line + ' ({' + expr.expression + '})');
  }
  if (curTids.totalTsxOccurrences < baseTids.totalTsxOccurrences) {
    errors.push('data-testid total occurrences ' + curTids.totalTsxOccurrences + ' < baseline ' + baseTids.totalTsxOccurrences);
  }
  const curNonTsx = countBy(curTids.nonTsxSelectors.map((s) => s.file));
  const baseNonTsx = countBy(baseTids.nonTsxSelectors.map((s) => s.file));
  for (const [file, count] of Object.entries(baseNonTsx)) {
    if ((curNonTsx[file] ?? 0) < count) errors.push('non-tsx data-testid selectors in ' + file + ' decreased');
  }
  for (const sel of baseTids.selectorsInTsx) {
    if (sel.raw.startsWith('data-testid^=')) {
      const found = curTids.selectorsInTsx.some((s) => s.file === sel.file && s.raw.startsWith(sel.raw.slice(0, 40)));
      if (!found) errors.push('selector occurrence missing in ' + sel.file + ':' + sel.line);
    }
  }

  const curAttr = countBy(current.e2eAttributeSelectors.map((x) => x.selector));
  const baseAttr = countBy(baseline.e2eAttributeSelectors.map((x) => x.selector));
  for (const [selector, count] of Object.entries(baseAttr)) {
    const now = curAttr[selector] ?? 0;
    if (now < count) errors.push('E2E attribute selector ' + selector + ' occurrences ' + now + ' < baseline ' + count);
  }
  info.e2eAttributeSelectors = { baseline: baseline.e2eAttributeSelectors.length, current: current.e2eAttributeSelectors.length };

  const textKey = (x) => [x.file, x.kind, x.raw].join(' | ');
  const curText = countBy(current.e2eTextLocators.map(textKey));
  const baseText = countBy(baseline.e2eTextLocators.map(textKey));
  for (const [key, count] of Object.entries(baseText)) {
    const now = curText[key] ?? 0;
    if (now < count && !isReplacedLocator(key, key.split(' | ')[0])) errors.push('E2E text/structural locator missing/decreased: ' + key + ' (' + now + ' < ' + count + ')');
  }
  const baseHashes = {};
  for (const loc of baseline.e2eTextLocators) {
    for (const [k, h] of Object.entries(loc.enHashes ?? {})) baseHashes[k] = h;
  }
  const curEn = current.i18n.enValueHashes;
  let checkedHashes = 0;
  for (const [k, h] of Object.entries(baseHashes)) {
    checkedHashes += 1;
    if (!(k in curEn)) errors.push('i18n key used by E2E locator removed: ' + k);
    else if (curEn[k] !== h) errors.push('EN value changed for E2E-located i18n key "' + k + '" without updating the E2E test in the same commit');
  }
  info.e2eTextLocators = {
    baseline: baseline.e2eTextLocators.length,
    current: current.e2eTextLocators.length,
    baselineByKind: countBy(baseline.e2eTextLocators.map((x) => x.kind)),
    currentByKind: countBy(current.e2eTextLocators.map((x) => x.kind)),
  };
  info.e2eEnHashesChecked = checkedHashes;

  for (const key of baseline.i18n.enKeys) {
    if (!(key in curEn)) errors.push('i18n EN key removed: ' + key);
  }
  for (const key of baseline.i18n.ruKeys) {
    if (!(key in current.i18n.ruValueHashes)) errors.push('i18n RU key removed: ' + key);
  }
  if (current.i18n.ruCount < baseline.i18n.ruCount) errors.push('i18n RU count ' + current.i18n.ruCount + ' < baseline ' + baseline.i18n.ruCount);
  if (current.i18n.enCount < baseline.i18n.enCount) errors.push('i18n EN count ' + current.i18n.enCount + ' < baseline ' + baseline.i18n.enCount);
  info.i18n = { enBaseline: baseline.i18n.enCount, enCurrent: current.i18n.enCount, ruBaseline: baseline.i18n.ruCount, ruCurrent: current.i18n.ruCount };

  const curQoder = current.windowQoder.names;
  for (const name of Object.keys(baseline.windowQoder.names)) {
    if (!curQoder[name]) errors.push('window.qoder API method removed: ' + name);
  }
  info.windowQoder = { baseline: Object.keys(baseline.windowQoder.names).length, current: Object.keys(curQoder).length };

  const curShortcuts = new Map(current.shortcuts.map((s) => [s.id, s]));
  for (const s of baseline.shortcuts) {
    const now = curShortcuts.get(s.id);
    if (!now) errors.push('shortcut removed: ' + s.id);
    else if (now.defaultCombo !== s.defaultCombo) errors.push('shortcut ' + s.id + ' defaultCombo changed: ' + now.defaultCombo + ' != ' + s.defaultCombo);
    else if (now.editable !== s.editable) errors.push('shortcut ' + s.id + ' editable flag changed');
  }
  info.shortcuts = { baseline: baseline.shortcuts.length, current: current.shortcuts.length };

  const curIpc = new Set(current.ipcChannels.map((c) => c.name + '=' + c.channel));
  for (const c of baseline.ipcChannels) {
    if (!curIpc.has(c.name + '=' + c.channel)) errors.push('IPC channel removed/renamed: ' + c.name + ' (' + c.channel + ')');
  }
  info.ipcChannels = { baseline: baseline.ipcChannels.length, current: current.ipcChannels.length };

  for (const t of baseline.themes) {
    if (!current.themes.includes(t)) errors.push('theme missing from tokens.css: ' + t);
  }
  info.themes = { baseline: baseline.themes, current: current.themes };

  const baseStyle = baseline.styleGate;
  const curStyle = current.styleGate;
  for (const [file, m] of Object.entries(curStyle.tsx.perFile)) {
    const b = baseStyle.tsx.perFile[file];
    if (!b) {
      if (m.hex > 0) errors.push('style gate: new hex in new TSX file ' + file + ' (' + m.hex + ')');
      if (m.fractionalPx > 0) errors.push('style gate: fractional px in new TSX file ' + file + ' (' + m.fractionalPx + ')');
      if (m.inlineFontSize > 0) errors.push('style gate: inline fontSize in new TSX file ' + file + ' (' + m.inlineFontSize + ')');
      continue;
    }
    if (m.hex > b.hex) errors.push('style gate: new hex in ' + file + ' (' + m.hex + ' > ' + b.hex + ')');
    if (m.fractionalPx > b.fractionalPx) errors.push('style gate: new fractional px in ' + file + ' (' + m.fractionalPx + ' > ' + b.fractionalPx + ')');
    if (m.inlineFontSize > b.inlineFontSize) errors.push('style gate: new inline fontSize in ' + file + ' (' + m.inlineFontSize + ' > ' + b.inlineFontSize + ')');
  }
  for (const key of ['hex', 'fractionalPx']) {
    if (curStyle.globalCss[key] > baseStyle.globalCss[key]) {
      errors.push('style gate: new ' + key + ' in global.css (' + curStyle.globalCss[key] + ' > ' + baseStyle.globalCss[key] + ')');
    }
  }
  info.styleGate = {
    tsxFiles: Object.keys(curStyle.tsx.perFile).length,
    baselineTsxHex: baseStyle.tsx.totals.hex,
    currentTsxHex: curStyle.tsx.totals.hex,
    baselineTsxFractionalPx: baseStyle.tsx.totals.fractionalPx,
    currentTsxFractionalPx: curStyle.tsx.totals.fractionalPx,
    baselineTsxInlineFontSize: baseStyle.tsx.totals.inlineFontSize,
    currentTsxInlineFontSize: curStyle.tsx.totals.inlineFontSize,
    globalCss: { baseline: baseStyle.globalCss, current: curStyle.globalCss },
  };
  return { ok: errors.length === 0, errors, info };
}

function summarize(b) {
  return {
    testids: {
      total: b.testids.totalTsxOccurrences,
      jsxAttributes: b.testids.jsxAttributes,
      literals: b.testids.literalTotal,
      uniqueLiterals: b.testids.literalUnique,
      templates: b.testids.templateTotal,
      expressions: b.testids.expressionTotal,
      filesWithTestid: b.testids.filesWithTestid,
    },
    e2eAttributeSelectors: b.e2eAttributeSelectors.length,
    e2eTextLocators: b.e2eTextLocators.length,
    e2eTextKinds: countBy(b.e2eTextLocators.map((x) => x.kind)),
    i18n: { en: b.i18n.enCount, ru: b.i18n.ruCount },
    windowQoder: Object.keys(b.windowQoder.names).length,
    windowQoderNamespaces: b.windowQoder.namespaces.length,
    shortcuts: b.shortcuts.length,
    ipcChannels: b.ipcChannels.length,
    themes: b.themes,
    styleGate: {
      tsxHex: b.styleGate.tsx.totals.hex,
      tsxFractionalPx: b.styleGate.tsx.totals.fractionalPx,
      tsxInlineFontSize: b.styleGate.tsx.totals.inlineFontSize,
      globalCss: b.styleGate.globalCss,
    },
  };
}

if (SNAPSHOT) {
  fs.writeFileSync(path.resolve(SNAPSHOT), JSON.stringify(scanAll()));
} else if (WRITE) {
  const baseline = scanAll();
  baseline.summary = summarize(baseline);
  fs.writeFileSync(BASELINE_PATH, JSON.stringify(baseline, null, 2) + '\n');
  console.log('[s28-parity] baseline written:', rel(BASELINE_PATH));
  console.log(JSON.stringify(baseline.summary, null, 2));
} else {
  if (!fs.existsSync(BASELINE_PATH)) {
    console.error('[s28-parity] FAIL: baseline missing:', rel(BASELINE_PATH));
    process.exit(1);
  }
  const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
  const current = scanAll();
  const result = verify(current, baseline);
  if (AS_JSON) {
    console.log(JSON.stringify({ ...result, summary: summarize(current) }, null, 2));
  } else {
    console.log('[s28-parity] ' + (result.ok ? 'PASS' : 'FAIL'));
    console.log(JSON.stringify(result.info, null, 2));
    if (result.errors.length > 0) {
      console.log('Errors (' + result.errors.length + '):');
      for (const e of result.errors) console.log(' - ' + e);
    } else {
      const s = summarize(current);
      console.log('No contract regressions: ' + s.testids.total + ' testids, ' +
        result.info.i18n.enCurrent + ' EN / ' + result.info.i18n.ruCurrent + ' RU keys, ' +
        result.info.shortcuts.current + ' shortcuts, ' + result.info.windowQoder.current + ' window.qoder methods, ' +
        result.info.e2eAttributeSelectors.current + ' attr selectors, ' + result.info.e2eTextLocators.current + ' text locators.');
    }
  }
  process.exit(result.ok ? 0 : 1);
}
