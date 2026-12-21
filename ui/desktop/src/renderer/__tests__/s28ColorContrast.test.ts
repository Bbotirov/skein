import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const TOKENS = fs.readFileSync(path.join(__dirname, '..', 'styles', 'tokens.css'), 'utf8');
const GLOBAL = fs.readFileSync(path.join(__dirname, '..', 'styles', 'global.css'), 'utf8');

const THEMES = [
  'bee-dark',
  'bee-light',
  'forest-dark',
  'forest-light',
  'graphite-dark',
  'graphite-light',
  'mint-dark',
  'mint-light',
  'parchment-dark',
  'parchment-light',
];

function themeVars(css: string): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  const re = /html\[data-theme='([a-z]+-(?:dark|light))'\][^{]*\{([\s\S]*?)\n\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(css))) {
    const vars: Record<string, string> = {};
    const vr = /--([a-z0-9-]+):\s*([^;]+);/g;
    let v: RegExpExecArray | null;
    while ((v = vr.exec(m[2]))) vars[v[1]] = v[2].trim();
    out[m[1]] = vars;
  }
  return out;
}

const varsByTheme = themeVars(TOKENS);

function resolve(theme: string, token: string, depth = 0): string {
  if (depth > 8) throw new Error('var loop for ' + token + ' in ' + theme);
  const raw = varsByTheme[theme]?.[token];
  if (!raw) throw new Error('missing --' + token + ' in ' + theme);
  const ref = /^var\(--([a-z0-9-]+)\)$/.exec(raw);
  if (ref) return resolve(theme, ref[1], depth + 1);
  return raw;
}

function lum(hex: string): number {
  const h = hex.replace('#', '').trim();
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const ch = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
  const lin = ch.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrast(a: string, b: string): number {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

describe('S28 color tokens and contrast (10 themes, WCAG AA + 1.4.11)', () => {
  it('defines all 10 themes and the additive tokens', () => {
    expect(Object.keys(varsByTheme).sort()).toEqual([...THEMES].sort());
    for (const theme of THEMES) {
      for (const token of [
        'accent-text',
        'focus-ring-color',
        'on-danger',
        'danger-hover',
        'danger-text',
        'border-control',
      ]) {
        expect(varsByTheme[theme][token], theme + ' --' + token).toBeTruthy();
      }
      expect(resolve(theme, 'focus-ring-color')).toBe(resolve(theme, 'accent-text'));
    }
    for (const token of [
      'space-7',
      'space-8',
      'text-base',
      'text-2xl',
      'radius-xs',
      'rail-w',
      'sidebar-w',
      'dock-w',
      'z-popover',
      'z-drawer',
      'hit-min',
    ]) {
      expect(TOKENS).toContain('--' + token + ':');
    }
    expect(TOKENS).toContain('--z-popover: 250;');
    expect(TOKENS).toContain('--z-drawer: 300;');
  });

  for (const theme of THEMES) {
    it(theme + ': text on surfaces, semantic pairs, focus ring and control borders', () => {
      const get = (token: string) => resolve(theme, token);
      const surfaces = ['bg-app', 'bg-panel', 'bg-container', 'bg-raised', 'bg-elevated'];
      for (const fg of ['text-primary', 'text-secondary']) {
        for (const bg of surfaces) {
          expect(contrast(get(fg), get(bg)), fg + ' on ' + bg).toBeGreaterThanOrEqual(4.5);
        }
      }
      for (const bg of surfaces) {
        expect(contrast(get('text-muted'), get(bg)), 'text-muted on ' + bg).toBeGreaterThanOrEqual(4.5);
      }
      for (const bg of ['bg-app', 'bg-panel']) {
        expect(contrast(get('text-faint'), get(bg)), 'text-faint on ' + bg).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(get('accent-text'), get('bg-app')), 'accent-text on bg-app').toBeGreaterThanOrEqual(4.5);
      expect(contrast(get('on-accent'), get('accent')), 'on-accent on accent').toBeGreaterThanOrEqual(4.5);
      expect(contrast(get('on-danger'), get('danger')), 'on-danger on danger').toBeGreaterThanOrEqual(4.5);
      expect(contrast(get('on-danger'), get('danger-hover')), 'on-danger on danger-hover').toBeGreaterThanOrEqual(4.5);
      expect(contrast(get('ok'), get('ok-dim')), 'ok on ok-dim').toBeGreaterThanOrEqual(4.5);
      expect(contrast(get('info'), get('info-dim')), 'info on info-dim').toBeGreaterThanOrEqual(4.5);
      expect(contrast(get('warn'), get('warn-dim')), 'warn on warn-dim').toBeGreaterThanOrEqual(4.5);
      expect(contrast(get('danger-text'), get('danger-dim')), 'danger-text on danger-dim').toBeGreaterThanOrEqual(4.5);
      for (const bg of ['bg-app', 'bg-panel', 'bg-container', 'bg-raised', 'bg-elevated']) {
        expect(contrast(get('focus-ring-color'), get(bg)), 'focus ring on ' + bg).toBeGreaterThanOrEqual(3);
        expect(contrast(get('border-control'), get(bg)), 'border-control on ' + bg).toBeGreaterThanOrEqual(3.1);
      }
    });
  }

  it('focus ring no longer changes border-radius; danger/accent buttons use semantic text tokens', () => {
    expect(GLOBAL).not.toMatch(/:where\(button[^)]*\):focus-visible\s*\{[^}]*border-radius/);
    expect(GLOBAL).toContain('.qv-btn-danger { background: var(--danger); color: var(--on-danger);');
    expect(GLOBAL).toContain('.qv-btn-danger:hover:not(:disabled) { background: var(--danger-hover);');
    expect(GLOBAL).not.toMatch(/#14140f/i);
    expect(GLOBAL).not.toMatch(/(?<![-a-zA-Z])color:\s*var\(--accent\)/);
    expect(GLOBAL).toMatch(/\.qv-btn-accent,\s*\n\.qv-btn-primary\s*\{\s*\n\s*background: var\(--accent\);/);
    expect(GLOBAL).toMatch(/\.record-btn-keep \{ background: var\(--accent\); color: var\(--on-accent\);/);
    expect(GLOBAL).toMatch(/\.rw-btn-accent, \.qv-btn\.rw-btn-accent \{ background: var\(--accent\); color: var\(--on-accent\);/);
  });

  it('uses the z-index scale for popovers and drawers', () => {
    expect(GLOBAL).toMatch(/\.menu-popup \{[\s\S]*?z-index: var\(--z-popover\);/);
    expect(GLOBAL).toMatch(/\.modal-backdrop \{[\s\S]*?z-index: var\(--z-modal\);/);
    expect(GLOBAL).toMatch(/\.sidebar-drawer-backdrop \{[\s\S]*?z-index: var\(--z-drawer\);/);
    expect(GLOBAL).toMatch(/\.settings-nav-backdrop \{[\s\S]*?z-index: var\(--z-drawer\);/);
    expect(GLOBAL).toMatch(/\.lb-backdrop \{[\s\S]*?z-index: var\(--z-modal\);/);
  });
});
