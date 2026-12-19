import fs from 'node:fs';
import path from 'node:path';
import React, { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Modal, hasOpenModalLayer } from '../components/ui/Modal';
import { Toggle, ToggleLabelContext } from '../components/Toggle';
import { onTabListKeyDown } from '../components/ui/tabList';
import '../i18n';

const h = React.createElement;
const RENDERER_DIR = path.resolve(__dirname, '..');
const DESKTOP_DIR = path.resolve(__dirname, '..', '..', '..');
const readRenderer = (rel: string) => fs.readFileSync(path.join(RENDERER_DIR, rel), 'utf8');
const GLOBAL_CSS = readRenderer('styles/global.css');
const TOKENS_CSS = readRenderer('styles/tokens.css');
const INDEX_HTML = readRenderer('index.html');

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

function ModalHarness({ onClose }: { onClose: () => void }) {
  const [open, setOpen] = useState(false);
  const openerRef = useRef<HTMLButtonElement>(null);
  return h(
    'div',
    null,
    h('button', { ref: openerRef, type: 'button', id: 'a11y-opener', onClick: () => setOpen(true) }, 'Open dialog'),
    h(
      Modal as unknown as React.ComponentType<Record<string, unknown>>,
      {
        open,
        onClose: () => {
          onClose();
          setOpen(false);
        },
        label: 'A11y dialog',
        title: 'A11y dialog',
        testId: 's28-a11y-modal',
      },
      h('button', { type: 'button' }, 'First'),
      h('button', { type: 'button' }, 'Last'),
    ),
  );
}

describe('S28 W25 Modal / Sheet base semantics', () => {
  it('Modal is role=dialog aria-modal, labelled by its title, makes #root inert, traps Tab and returns focus on Esc', async () => {
    const root = document.createElement('div');
    root.id = 'root';
    document.body.appendChild(root);
    const onClose = vi.fn();
    render(h(ModalHarness, { onClose }));
    const opener = screen.getByText('Open dialog');
    opener.focus();
    fireEvent.click(opener);
    const dialog = await screen.findByTestId('s28-a11y-modal');
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const labelledBy = dialog.getAttribute('aria-labelledby');
    expect(labelledBy).toBeTruthy();
    expect(document.getElementById(labelledBy as string)?.textContent).toBe('A11y dialog');
    expect(hasOpenModalLayer()).toBe(true);
    expect(root.hasAttribute('inert')).toBe(true);
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    for (let i = 0; i < 6; i += 1) fireEvent.keyDown(document.activeElement ?? document, { key: 'Tab' });
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document.activeElement ?? document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('s28-a11y-modal')).toBeNull());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(root.hasAttribute('inert')).toBe(false);
    expect(hasOpenModalLayer()).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it('Sheet uses the shared modal layer (role=dialog, aria-modal, inert root, Esc close, return focus)', () => {
    const modal = readRenderer('components/ui/Modal.tsx');
    const sheet = readRenderer('components/ui/Sheet.tsx');
    expect(modal).toContain("role=\"dialog\"");
    expect(modal).toContain('aria-modal="true"');
    expect(modal).toContain("root.setAttribute('inert', '')");
    expect(modal).toContain("if (e.key === 'Escape')");
    expect(modal).toContain('opener.focus()');
    expect(sheet).toContain('ModalShell');
    expect(sheet).toContain('initialFocusRef');
  });
});

function ToggleHarness({ onToggle }: { onToggle: (v: boolean) => void }) {
  const [on, setOn] = useState(false);
  return h(
    ToggleLabelContext.Provider,
    { value: 'toggle-row-title' },
    h('span', { id: 'toggle-row-title' }, 'Enable feature'),
    h(Toggle, {
      checked: on,
      testId: 's28-a11y-toggle',
      onChange: (next: boolean) => {
        setOn(next);
        onToggle(next);
      },
    }),
  );
}

describe('S28 W25 Toggle semantics', () => {
  it('Toggle renders role=switch with aria-checked, uses ToggleLabelContext for aria-labelledby and toggles on click', () => {
    const onToggle = vi.fn();
    render(h(ToggleHarness, { onToggle }));
    const sw = screen.getByTestId('s28-a11y-toggle');
    expect(sw.getAttribute('role')).toBe('switch');
    expect(sw.getAttribute('aria-checked')).toBe('false');
    expect(sw.getAttribute('aria-labelledby')).toBe('toggle-row-title');
    expect(sw.getAttribute('aria-label')).toBeNull();
    fireEvent.click(sw);
    expect(sw.getAttribute('aria-checked')).toBe('true');
    expect(onToggle).toHaveBeenCalledWith(true);
  });

  it('SettingRow provides the visible title id to child toggles and rows are not click-to-toggle', () => {
    const primitives = readRenderer('settings/SettingsPrimitives.tsx');
    expect(primitives).toContain('ToggleLabelContext.Provider value={titleId}');
    expect(primitives).not.toMatch(/data-setting-row[^>]*onClick=/);
    const toggle = readRenderer('components/Toggle.tsx');
    expect(toggle).toContain('role="switch"');
    expect(toggle).toContain('aria-checked={checked}');
    expect(toggle).toContain('aria-labelledby={ariaLabel ? undefined : labelledBy}');
  });
});

function TabsHarness() {
  const [active, setActive] = useState('one');
  const ids = ['one', 'two', 'three'];
  return h(
    'div',
    { role: 'tablist', 'aria-label': 'Demo tabs', onKeyDown: onTabListKeyDown },
    ids.map((id) =>
      h(
        'button',
        {
          key: id,
          type: 'button',
          role: 'tab',
          id: `tab-${id}`,
          'aria-selected': active === id,
          'aria-controls': 'demo-panel',
          tabIndex: active === id ? 0 : -1,
          onClick: () => setActive(id),
        },
        id,
      ),
    ),
    h('button', { type: 'button', role: 'tab', disabled: true, tabIndex: -1 }, 'disabled'),
    h('div', { role: 'tabpanel', id: 'demo-panel', 'aria-labelledby': `tab-${active}` }, active),
  );
}

describe('S28 W25 tabs keyboard model', () => {
  it('ArrowRight/ArrowLeft wrap, Home/End jump and activation follows focus with roving tabIndex', () => {
    render(h(TabsHarness));
    const one = screen.getByRole('tab', { name: 'one' });
    const two = screen.getByRole('tab', { name: 'two' });
    const three = screen.getByRole('tab', { name: 'three' });
    expect(one.tabIndex).toBe(0);
    expect(two.tabIndex).toBe(-1);
    one.focus();
    fireEvent.keyDown(one, { key: 'ArrowRight' });
    expect(two.getAttribute('aria-selected')).toBe('true');
    expect(two.tabIndex).toBe(0);
    expect(document.activeElement).toBe(two);
    fireEvent.keyDown(two, { key: 'End' });
    expect(three.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(three);
    fireEvent.keyDown(three, { key: 'ArrowRight' });
    expect(one.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(one);
    fireEvent.keyDown(one, { key: 'ArrowLeft' });
    expect(three.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(three, { key: 'Home' });
    expect(one.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe('tab-one');
  });

  it('covers the required tab surfaces with role=tablist/tab, arrow handling and a labelled tabpanel', () => {
    const checks: Array<[string, RegExp[]]> = [
      ['components/dock/BrowserPanel.tsx', [/role="tablist"/, /role="tab"/, /aria-selected=/, /tabIndex=/, /ArrowRight/, /role="tabpanel"/, /aria-labelledby=/]],
      ['components/dock/PreviewPanel.tsx', [/role="tablist"/, /role="tab"/, /aria-selected=/, /tabIndex=/, /ArrowRight/, /role="tabpanel"/, /aria-labelledby=/]],
      ['components/dock/OfficePreview.tsx', [/role="tablist"/, /role="tab"/, /aria-selected=/, /tabIndex=/, /onKeyDown={onTabListKeyDown}/, /role="tabpanel"/, /aria-labelledby=/]],
      ['components/TerminalPanel.tsx', [/role="tablist"/, /role="tab"/, /aria-selected=/, /tabIndex=/, /ArrowRight/, /role="tabpanel"/, /aria-labelledby=/]],
      ['views/RepoWikiView.tsx', [/role="tablist"/, /role="tab"/, /aria-selected=/, /tabIndex=/, /onKeyDown={onTabListKeyDown}/, /role="tabpanel"/, /aria-labelledby=/]],
      ['views/AutomationsView.tsx', [/role="tablist"/, /role="tab"/, /aria-selected=/, /tabIndex=/, /onKeyDown={onTabListKeyDown}/, /role="tabpanel"/, /aria-labelledby=/]],
      ['views/SecondaryViews.tsx', [/role="tablist"/, /role="tab"/, /aria-selected=/, /tabIndex=/, /onKeyDown={onTabListKeyDown}/, /role="tabpanel"/, /aria-labelledby=/]],
      ['components/GlobalSearch.tsx', [/role="tablist"/, /role="tab"/, /aria-selected=/, /tabIndex=/, /role="tabpanel"/, /aria-labelledby=/]],
      ['components/modals/ManageModelsModal.tsx', [/role="tablist"/, /role="tab"/, /onKeyDown={onTabListKeyDown}/, /role="tabpanel"/]],
      ['components/mcpApps/PluginAppModal.tsx', [/role="tablist"/, /role="tab"/, /onKeyDown={onTabListKeyDown}/, /role="tabpanel"/]],
      ['settings/ArchivedSettingsPanel.tsx', [/role="tablist"/, /role="tab"/, /role="tabpanel"/, /aria-labelledby=/]],
    ];
    for (const [file, patterns] of checks) {
      const src = readRenderer(file);
      for (const re of patterns) expect(src, file + ' should match ' + String(re)).toMatch(re);
    }
  });
});

describe('S28 W25 target sizes, focus ring, landmarks, live regions and reduced motion', () => {
  const ruleBody = (selector: string) => {
    const i = GLOBAL_CSS.indexOf(selector + ' {');
    expect(i, selector + ' must exist').toBeGreaterThanOrEqual(0);
    return GLOBAL_CSS.slice(i, GLOBAL_CSS.indexOf('}', i) + 1);
  };

  it('interactive controls are at least 24x24 (CSS and browser companion)', () => {
    const px = (body: string, prop: string) => {
      const m = new RegExp(prop + '\\s*:\\s*(\\d+)px').exec(body);
      return m ? Number(m[1]) : NaN;
    };
    const selectors = [
      '.qv-toggle',
      '.changes-file-actions button',
      '.file-card--chip .file-card-btn',
      '.composer-queue-item button',
      '.task-row-more',
      '.pv-tab-close',
      '.terminal-tab-close',
      '.qv-att-remove',
      '.titlebar-icon-btn',
      '.message-action',
    ];
    for (const sel of selectors) {
      const body = ruleBody(sel);
      const w = px(body, 'width');
      const hgt = px(body, 'height');
      expect(w, sel + ' width').toBeGreaterThanOrEqual(24);
      expect(hgt, sel + ' height').toBeGreaterThanOrEqual(24);
    }
    for (const sel of ['.side-tab-close', '.side-tab-add']) {
      const body = ruleBody(sel);
      expect(px(body, 'width'), sel + ' width').toBeGreaterThanOrEqual(24);
      expect(px(body, 'height'), sel + ' height').toBeGreaterThanOrEqual(24);
    }
    expect(ruleBody('.subagent-action-btn')).toMatch(/min-width: 28px/);
    expect(ruleBody('.status-bar-export-btn')).toMatch(/height: 24px/);
    const sidepanel = fs.readFileSync(
      path.join(DESKTOP_DIR, 'resources', 'browser-companion', 'extension', 'sidepanel.css'),
      'utf8',
    );
    for (const sel of ['.scope-remove', '.selection-clear', '.icon-btn.compact', '.task-card-stop']) {
      const i = sidepanel.indexOf(sel + ' {');
      expect(i, sel + ' in sidepanel.css').toBeGreaterThanOrEqual(0);
      const block = sidepanel.slice(i, sidepanel.indexOf('}', i) + 1);
      const nums = [...block.matchAll(/(?:width|height|min-width|min-height)\s*:\s*(\d+)px/g)].map((m) => Number(m[1]));
      expect(Math.max(...nums), sel + ' target size').toBeGreaterThanOrEqual(24);
    }
  });

  it('focus ring is a 2px accent-text ring without changing border-radius', () => {
    expect(TOKENS_CSS).toContain('--focus-ring-width: 2px;');
    expect(TOKENS_CSS).toContain('--focus-ring: 0 0 0 var(--focus-ring-width) var(--focus-ring-color);');
    expect(GLOBAL_CSS).toMatch(/:where\(button[^{]*\):focus-visible\s*\{[^}]*outline: var\(--focus-ring-width\) solid var\(--focus-ring-color\);[^}]*outline-offset: 2px;/);
    expect(GLOBAL_CSS).not.toMatch(/:where\(button[^)]*\):focus-visible\s*\{[^}]*border-radius/);
    expect(GLOBAL_CSS).toContain(":where(input, textarea, .qv-textarea, .palette-input):focus-visible");
  });

  it('landmarks and live regions are present', () => {
    const sidebar = readRenderer('components/Sidebar.tsx');
    const rightDock = readRenderer('components/RightDock.tsx');
    const statusBar = readRenderer('components/StatusBar.tsx');
    const leftRail = readRenderer('components/LeftRail.tsx');
    const app = readRenderer('App.tsx');
    expect(sidebar).toMatch(/<aside[^>]*aria-label=/);
    expect(rightDock).toMatch(/<aside[^>]*aria-label={t\('s28\.dock\.overview'\)\}/);
    expect(rightDock).toMatch(/aria-label={t\('dock\.backgroundProcesses'\)\}/);
    expect(statusBar).toMatch(/<footer[^>]*data-testid="status-bar"[^>]*aria-label=/);
    expect(leftRail).toMatch(/<nav[^>]*aria-label=/);
    expect(app).toContain('<main className="main-surface">');

    expect(readRenderer('components/ui/Toasts.tsx')).toMatch(/aria-live=\{isError \? 'assertive' : 'polite'\}/);
    expect(readRenderer('components/ui/LoadingState.tsx')).toMatch(/role="status"[^>]*aria-live="polite"/s);
    expect(readRenderer('components/TaskHeader.tsx')).toMatch(/role="status"[^>]*aria-live="polite"/s);
    expect(readRenderer('settings/SettingsLayout.tsx')).toMatch(/role="status"[^>]*aria-live="polite"/s);
    expect(readRenderer('components/Composer.tsx')).toMatch(/data-testid="composer-queue"[^>]*role="status"/);
  });

  it('composer explains a disabled Send button through aria-describedby and a visual hint', () => {
    const composer = readRenderer('components/Composer.tsx');
    expect(composer).toContain("aria-describedby={!isStreaming && !hasModel ? sendHintId : undefined}");
    expect(composer).toContain("title={!isStreaming && !hasModel ? t('composer.noModel') : undefined}");
    expect(composer).toContain("className=\"sr-only\"");
    expect(GLOBAL_CSS).toContain('.sr-only {');
  });

  it('reduced motion stops transitions/animations (0ms, 1 iteration) and freezes indicators and boot splash', () => {
    const reduceIdx = GLOBAL_CSS.lastIndexOf('@media (prefers-reduced-motion: reduce)');
    expect(reduceIdx).toBeGreaterThan(0);
    const block = GLOBAL_CSS.slice(reduceIdx);
    expect(block).toContain('animation-duration: 0ms !important;');
    expect(block).toContain('animation-iteration-count: 1 !important;');
    expect(block).toContain('transition-duration: 0ms !important;');
    expect(block).toContain('transition-delay: 0ms !important;');
    for (const sel of ['.task-dot-cell', '.qv-loading-spin', '.matrix-dot', '.pv-skeleton', '.br-progress-bar', '.rw-spinner', '.qv-pet-spin', '.record-dot', '.qv-skeleton']) {
      expect(block, sel + ' frozen under reduced motion').toContain(sel);
    }
    expect(TOKENS_CSS).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?--transition-fast: 0ms;[\s\S]*?--transition-card: 0ms;[\s\S]*?--motion-fast: 0ms;[\s\S]*?--motion-base: 0ms;[\s\S]*?--motion-slow: 0ms;/);
    expect(GLOBAL_CSS).toContain('animation: pop-in var(--motion-fast) ease-out;');
    expect(GLOBAL_CSS).not.toContain('animation: pop-in 120ms ease-out;');
    expect(INDEX_HTML).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.qoder-boot-spinner\s*\{\s*animation:\s*none;/);
  });

  it('global focus-visible rule covers buttons, links, tabs, switches and inputs across themes', () => {
    for (const role of ["[role='button']", "[role='menuitem']", "[role='option']", "[role='tab']", "[role='switch']", 'summary', 'select']) {
      expect(GLOBAL_CSS).toContain(role);
    }
    expect(GLOBAL_CSS).toContain("a[href]");
    expect(GLOBAL_CSS).toContain(":where(input, textarea, .qv-textarea, .palette-input):focus-visible");
    expect(vi.isMockFunction(vi.fn())).toBe(true);
  });
});
