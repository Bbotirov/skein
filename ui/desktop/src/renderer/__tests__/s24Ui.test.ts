import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { en } from '../i18n/en';
import { ru } from '../i18n/ru';
import { s24En, s24Ru } from '../i18n/s24';
import { s24iEn, s24iRu } from '../i18n/s24i';
import { s25En, s25Ru } from '../i18n/s25';
import { s22bEn, s22bRu } from '../i18n/s22b';

const PLURAL = /_(zero|one|two|few|many|other)$/;

function keys(obj: unknown, prefix = ''): string[] {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) return [prefix];
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));
}
const base = (list: string[]) => new Set(list.map((k) => k.replace(PLURAL, '')));

describe('S24 i18n parity', () => {
  for (const [name, a, b] of [
    ['main', en, ru],
    ['s24', s24En, s24Ru],
    ['s24i', s24iEn, s24iRu],
    ['s25', s25En, s25Ru],
    ['s22b', s22bEn, s22bRu],
  ] as const) {
    it(`${name}: every EN key has a RU key and back (plural forms folded)`, () => {
      const ea = base(keys(a));
      const rb = base(keys(b));
      expect([...ea].filter((k) => !rb.has(k))).toEqual([]);
      expect([...rb].filter((k) => !ea.has(k))).toEqual([]);
    });
  }

  it('Russian plurals that need them have _one/_few/_many', () => {
    const rk = [...keys(s24Ru), ...keys(s25Ru).map((k) => `s25.${k}`)];
    for (const k of rk.filter((x) => x.endsWith('_one'))) {
      const stem = k.slice(0, -4);
      expect(rk, stem).toContain(`${stem}_few`);
      expect(rk, stem).toContain(`${stem}_many`);
    }
  });

  it('the files from the UI audit have no hard-coded English labels left', () => {
    const files = [
      'settings/TaskRuntimeSettingsPanel.tsx',
      'settings/CodingAndDevicesPanels.tsx',
      'settings/VoiceAndAttentionPanels.tsx',
      'components/modals/CheckpointsModal.tsx',
      'components/ApprovalBanner.tsx',
      'settings/PermissionsSettingsPanel.tsx',
      'components/transcript/ToolGroup.tsx',
      'components/transcript/TranscriptView.tsx',
    ];
    const prop = /\b(title|desc|label|aria-label|placeholder)="([^"]*[A-Za-z]{3,}[^"]*)"/;
    const text = />\s*([A-Z][a-z]+(?: [A-Za-z]+){1,})\s*</;
    const offenders: string[] = [];
    for (const f of files) {
      const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8').split('\n');
      src.forEach((line, i) => {
        if (line.includes('Promise<') || line.trim().startsWith('//') || line.trim().startsWith('*')) return;
        const m = prop.exec(line) ?? text.exec(line);
        if (m && !/qoder\/|^Esc$/.test(m[2] ?? m[1])) offenders.push(`${f}:${i + 1}: ${m[0]}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});

function lum(hex: string): number {
  const h = hex.replace('#', '');
  const ch = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
function contrast(a: string, b: string): number {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

describe('S24 contrast tokens (AA)', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'styles', 'tokens.css'), 'utf8');
  const themes = [...css.matchAll(/html\[data-theme='([a-z]+-(?:dark|light))'\][^{]*\{([\s\S]*?)\n\}/g)];
  it('finds all 10 theme blocks', () => {
    expect(themes.map((m) => m[1]).sort()).toEqual(
      ['bee-dark', 'bee-light', 'forest-dark', 'forest-light', 'graphite-dark', 'graphite-light', 'mint-dark', 'mint-light', 'parchment-dark', 'parchment-light'].sort(),
    );
  });
  for (const m of themes) {
    it(`${m[1]}: text tokens ≥ 4.5:1 on every surface; on-accent ≥ 4.5:1`, () => {
      const v = Object.fromEntries([...m[2].matchAll(/--([a-z-]+):\s*(#[0-9a-fA-F]{6})/g)].map((x) => [x[1], x[2]]));
      for (const fg of ['text-primary', 'text-secondary', 'text-muted', 'text-faint']) {
        for (const bg of ['bg-app', 'bg-panel', 'bg-raised', 'bg-elevated']) {
          expect(contrast(v[fg], v[bg]), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
        }
      }
      expect(contrast(v['on-accent'], v.accent)).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('the drop overlay uses tokens, not a hard-coded dark fill', () => {
    const g = fs.readFileSync(path.join(__dirname, '..', 'styles', 'global.css'), 'utf8');
    const block = /\.qv-drop-overlay \{([\s\S]*?)\}/.exec(g)?.[1] ?? '';
    expect(block).toContain('var(--drop-overlay-bg)');
    expect(block).not.toMatch(/rgba\(|#[0-9a-f]{3,6}/i);
  });

  it('background task colors match the Qoder palette (dark)', () => {
    expect(css).toMatch(/--task-run: #d2d973/);
    expect(css).toMatch(/--task-queue: #e2e89a/);
    expect(css).toMatch(/--task-attention: #fcbb76/);
    expect(css).toMatch(/--task-attention-ring: #d8f7d3/);
  });
});

describe('S24 no window.confirm', () => {
  it('renderer code uses ConfirmDialog instead', () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name !== '__tests__') walk(p);
        } else if (/\.tsx?$/.test(e.name) && /window\.confirm\(/.test(fs.readFileSync(p, 'utf8').replace(/\/\*\*[\s\S]*?\*\//g, ''))) {
          offenders.push(p);
        }
      }
    };
    walk(path.join(__dirname, '..'));
    expect(offenders).toEqual([]);
  });
});
