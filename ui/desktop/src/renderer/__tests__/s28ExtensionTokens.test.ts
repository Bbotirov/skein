import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const EXT_DIR = path.resolve(__dirname, '../../../resources/browser-companion/extension');
const SIDEPANEL_CSS = fs.readFileSync(path.join(EXT_DIR, 'sidepanel.css'), 'utf8');
const SIDEPANEL_HTML = fs.readFileSync(path.join(EXT_DIR, 'sidepanel.html'), 'utf8');
const SIDEPANEL_JS = fs.readFileSync(path.join(EXT_DIR, 'sidepanel.js'), 'utf8');
const BOOT_JS = fs.readFileSync(path.join(EXT_DIR, 'i18n-boot.js'), 'utf8');
const TOKENS_CSS = fs.readFileSync(path.join(__dirname, '..', 'styles', 'tokens.css'), 'utf8');

function blockVars(css: string, selector: RegExp): Record<string, string> {
  const match = selector.exec(css);
  if (!match) throw new Error('CSS block not found: ' + selector);
  const vars: Record<string, string> = {};
  const re = /--([a-z0-9-]+):\s*([^;]+);/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(match[1]))) vars['--' + m[1]] = m[2].trim();
  return vars;
}

const panelVars = blockVars(SIDEPANEL_CSS, /:root\s*\{([\s\S]*?)\n\}/);
const beeDarkVars = blockVars(TOKENS_CSS, /html\[data-theme='bee-dark'\],\s*:root:not\(\[data-theme\]\)\s*\{([\s\S]*?)\n\}/);

// Ten key panel colours stay in sync with the desktop bee-dark palette (B-4).
const SYNCED_TOKENS: Array<[string, string, string]> = [
  ['--bg', '--bg-app', 'panel/background'],
  ['--surface-0', '--bg-panel', 'surface 0'],
  ['--surface-1', '--bg-container', 'surface 1'],
  ['--surface-2', '--bg-raised', 'surface 2'],
  ['--surface-3', '--bg-elevated', 'surface 3'],
  ['--accent', '--accent', 'accent'],
  ['--ok', '--ok', 'ok'],
  ['--danger', '--danger', 'danger'],
  ['--text', '--text-primary', 'primary text'],
  ['--text-2', '--text-secondary', 'secondary text'],
];

describe('S28 extension sidepanel tokens (B-4)', () => {
  it('has the token-sync anchor comment in sidepanel.css', () => {
    expect(SIDEPANEL_CSS).toMatch(/sync with ui\/desktop\/src\/renderer\/styles\/tokens\.css bee-dark/);
  });

  it('keeps the 10 key hex colours identical to tokens.css bee-dark', () => {
    expect(SYNCED_TOKENS).toHaveLength(10);
    for (const [panelVar, tokenVar, label] of SYNCED_TOKENS) {
      const panelValue = panelVars[panelVar];
      const tokenValue = beeDarkVars[tokenVar];
      expect(panelValue, 'sidepanel ' + label).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(tokenValue, 'tokens.css ' + label).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(panelValue.toLowerCase(), label).toBe(tokenValue.toLowerCase());
    }
  });

  it('wires dialog semantics, focus trap, backdrop and safe initial focus', () => {
    const sheets: Array<[string, string]> = [
      ['settingsSheet', 'settingsTitle'],
      ['tabsSheet', 'tabsTitle'],
      ['logSheet', 'logTitle'],
      ['chatsSheet', 'chatsTitle'],
    ];
    for (const [id, titleId] of sheets) {
      const tag = new RegExp('<section id="' + id + '"[^>]*>').exec(SIDEPANEL_HTML)?.[0] ?? '';
      expect(tag, id).toContain('role="dialog"');
      expect(tag, id).toContain('aria-modal="true"');
      expect(tag, id).toContain('aria-labelledby="' + titleId + '"');
    }
    expect(SIDEPANEL_HTML).toContain('id="sheetBackdrop"');
    expect(SIDEPANEL_HTML).toContain('src="i18n-boot.js"');
    expect(BOOT_JS).toContain("classList.add('i18n-pending')");
    expect(SIDEPANEL_JS).toContain("classList.remove('i18n-pending')");
    expect(SIDEPANEL_JS).toContain("document.title = t('docTitle')");
    expect(SIDEPANEL_JS).toContain('function trapTab');
    expect(SIDEPANEL_JS).toContain("$('sheetBackdrop').addEventListener('click', closeSheets)");
    expect(SIDEPANEL_JS).toContain("modal.setAttribute('aria-labelledby', 'confirm-title')");
    expect(SIDEPANEL_JS).toContain("modal.setAttribute('aria-labelledby', 'permission-title')");
    expect(SIDEPANEL_JS).toContain("querySelector('[data-testid=\"permission-deny\"]')");
    expect(SIDEPANEL_JS).toContain("querySelector('[data-testid=\"confirm-cancel\"]')");
    expect(SIDEPANEL_JS).toContain("state === 'error' ? 'assertive' : 'polite'");
  });

  it('keeps interactive hit targets at least 24px and uses tokenized sheet styles', () => {
    expect(SIDEPANEL_CSS).toMatch(/\.scope-remove \{[\s\S]*?width: 24px;[\s\S]*?height: 24px;/);
    expect(SIDEPANEL_CSS).toMatch(/\.selection-clear \{[\s\S]*?width: 24px;[\s\S]*?height: 24px;/);
    expect(SIDEPANEL_CSS).toMatch(/\.icon-btn\.compact \{ width: 28px; height: 28px; \}/);
    expect(SIDEPANEL_CSS).toMatch(/\.scope-chip \{[\s\S]*?height: 28px;/);
    expect(SIDEPANEL_CSS).toMatch(/\.task-card-stop \{[\s\S]*?width: 28px;[\s\S]*?height: 28px;/);
    expect(SIDEPANEL_CSS).toMatch(/\.sheet-title \{[^}]*font-size: 15px; font-weight: 600;/);
    expect(SIDEPANEL_CSS).toContain('background: var(--scrim);');
  });
});
