#!/usr/bin/env node
// S25-J: inline status colors → theme tokens, so all 8 themes (and light mode) recolor them.
// `node scripts/codemod-color-tokens.mjs` rewrites in place; `--check` only lists what is left (exit 1 if any).
// Brand/provider swatches, theme previews and the xterm palette keep their literal colors (ALLOW).
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', 'src', 'renderer');
export const COLOR_TOKENS = {
  '#73cd94': 'var(--ok)',
  '#f87171': 'var(--danger-soft)',
  '#fca5a5': 'var(--danger-soft)',
  '#e6ce6a': 'var(--accent)',
};
/** Files whose literal colors are data (theme swatches, provider brands, terminal palette, pet art), not UI state. */
export const ALLOW = new Set([
  'settings/SettingsPages.tsx',
  'components/TerminalPanel.tsx',
  'components/Composer.tsx',
  'components/modals/ManageModelsModal.tsx',
  'components/composer/ContextPopover.tsx',
  'pet/CompanionActivitySurface.tsx',
  'App.tsx',
]);
const PROP = /\b(color|background|backgroundColor|borderColor|fill|stroke)(\s*:\s*)(['"])(#[0-9a-fA-F]{6})\3/g;
const TERNARY = /([?:]\s*)(['"])(#[0-9a-fA-F]{6})\2/g;

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== '__tests__') walk(p, out);
    } else if (e.name.endsWith('.tsx')) out.push(p);
  }
  return out;
}

export function rewrite(src) {
  let n = 0;
  const swap = (hex) => COLOR_TOKENS[hex.toLowerCase()];
  let out = src.replace(PROP, (m, prop, sep, q, hex) => {
    const tok = swap(hex);
    if (!tok) return m;
    n += 1;
    return `${prop}${sep}${q}${tok}${q}`;
  });
  out = out.replace(TERNARY, (m, lead, q, hex) => {
    const tok = swap(hex);
    if (!tok) return m;
    n += 1;
    return `${lead}${q}${tok}${q}`;
  });
  return { out, n };
}

export function scan() {
  const left = [];
  for (const file of walk(ROOT)) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    if (ALLOW.has(rel)) continue;
    const { n } = rewrite(fs.readFileSync(file, 'utf8'));
    if (n > 0) left.push({ file: rel, count: n });
  }
  return left;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  if (process.argv.includes('--check')) {
    const left = scan();
    for (const l of left) console.log(`${l.file}: ${l.count}`);
    process.exit(left.length ? 1 : 0);
  }
  let total = 0;
  for (const file of walk(ROOT)) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    if (ALLOW.has(rel)) continue;
    const src = fs.readFileSync(file, 'utf8');
    const { out, n } = rewrite(src);
    if (n > 0) {
      fs.writeFileSync(file, out);
      total += n;
      console.log(`${rel}: ${n}`);
    }
  }
  console.log(`[color-tokens] ${total} replacements`);
}
