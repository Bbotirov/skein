import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, renderHook } from '@testing-library/react';
import { DEFAULT_SHORTCUTS } from '../settings/VoiceAndAttentionPanels';
import { useGlobalShortcuts } from '../hooks/useGlobalShortcuts';
import { ModalShell, hasOpenModalLayer } from '../components/ui/Modal';
import { useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';
import { useSettingsStore } from '../store/settingsStore';
import { DEFAULT_SETTINGS } from '../../shared/settings';

const RENDERER = path.join(__dirname, '..');
const DESKTOP = path.resolve(RENDERER, '..', '..');

function read(rel: string): string {
  return fs.readFileSync(path.join(RENDERER, rel), 'utf8');
}

afterEach(() => {
  cleanup();
  useAppStore.setState({ openModal: 'none', activeView: 'new-task' });
});

describe('S28 W25 shortcuts parity', () => {
  it('keeps all 23 DEFAULT_SHORTCUTS ids and combos unchanged', () => {
    const expected: Array<[string, string]> = [
      ['input.send', 'Enter'],
      ['input.focus', 'Ctrl+L'],
      ['nav.palette', 'Ctrl+K'],
      ['nav.settings', 'Ctrl+,'],
      ['nav.back', 'Ctrl+['],
      ['nav.forward', 'Ctrl+]'],
      ['nav.cycleView', 'Ctrl+Tab'],
      ['nav.sidebar', 'Ctrl+B'],
      ['nav.rightDock', 'Ctrl+Alt+B'],
      ['tools.files', 'Ctrl+Alt+E'],
      ['tools.terminal', 'Ctrl+Shift+J'],
      ['tools.preview', 'Ctrl+Shift+V'],
      ['tools.browser', 'Ctrl+T'],
      ['task.new', 'Ctrl+N'],
      ['task.switchModel', 'Ctrl+/'],
      ['task.search', 'Ctrl+Shift+F'],
      ['task.planMode', 'Shift+Tab'],
      ['task.stop', 'Ctrl+Shift+X'],
      ['task.compact', 'Ctrl+Shift+K'],
      ['system.quickNote', 'Ctrl+9'],
      ['system.appshot', 'Shift+Shift'],
      ['system.close', 'Ctrl+W'],
      ['help.shortcuts', '?'],
    ];
    expect(DEFAULT_SHORTCUTS.map((s) => [s.id, s.defaultCombo])).toEqual(expected);
  });

  it('pauses every non-exception shortcut behind a Modal/Sheet layer', () => {
    const close = vi.fn().mockResolvedValue(undefined);
    const toggleFullscreen = vi.fn().mockResolvedValue(undefined);
    const stopTask = vi.fn();
    const navigate = vi.fn();
    const setOpenModal = vi.fn();
    (window as unknown as { qoder: unknown }).qoder = { window: { close, toggleFullscreen } };
    useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
    useAppStore.setState({ openModal: 'none', activeView: 'chat', navigate, setOpenModal });
    useSessionStore.setState({
      activeTaskId: 't-busy',
      tasks: [{ id: 't-busy', title: 'Busy task', status: 'running' }] as unknown as ReturnType<typeof useSessionStore.getState>['tasks'],
      stopTask,
    });
    renderHook(() => useGlobalShortcuts());
    const AnyModal = ModalShell as unknown as React.ComponentType<Record<string, unknown>>;
    const view = render(
      React.createElement(AnyModal, { open: true, onClose: () => undefined, label: 'Test modal' }, React.createElement('button', null, 'ok')),
    );
    expect(hasOpenModalLayer()).toBe(true);

    const press = (init: KeyboardEventInit): KeyboardEvent => {
      const ev = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
      window.dispatchEvent(ev);
      return ev;
    };

    press({ key: 'Tab', ctrlKey: true });
    expect(navigate).not.toHaveBeenCalled();
    const ctrlN = press({ key: 'n', ctrlKey: true });
    expect(ctrlN.defaultPrevented).toBe(false);
    const ctrlComma = press({ key: ',', ctrlKey: true });
    expect(ctrlComma.defaultPrevented).toBe(false);
    const ctrlK = press({ key: 'k', ctrlKey: true });
    expect(ctrlK.defaultPrevented).toBe(false);
    expect(setOpenModal).not.toHaveBeenCalled();

    const stop = press({ key: 'X', ctrlKey: true, shiftKey: true });
    expect(stop.defaultPrevented).toBe(true);
    expect(stopTask).toHaveBeenCalledWith('t-busy');
    const closeEv = press({ key: 'w', ctrlKey: true });
    expect(closeEv.defaultPrevented).toBe(true);
    expect(close).toHaveBeenCalledTimes(1);
    const f11 = press({ key: 'F11' });
    expect(f11.defaultPrevented).toBe(true);
    expect(toggleFullscreen).toHaveBeenCalledTimes(1);

    view.unmount();
    expect(hasOpenModalLayer()).toBe(false);
  });

  it('Shift+Shift AppShot stays a main-process exception rather than a renderer keydown branch', () => {
    const source = read('hooks/useGlobalShortcuts.ts');
    expect(source).not.toMatch(/Shift\+Shift|system\.appshot/);
    const appshot = fs.readFileSync(path.join(DESKTOP, 'src', 'qoderBridge', 'appshotHost.ts'), 'utf8');
    expect(appshot).toContain("shiftShift: 'Shift+Shift'");
  });

  it('sources document modal guard, Esc plan-stop and editable Ctrl+Shift+V guard order', () => {
    const source = read('hooks/useGlobalShortcuts.ts');
    const guard = source.indexOf('if (hasOpenModalLayer())');
    const cycle = source.indexOf("matches('nav.cycleView', 'Ctrl+Tab')");
    const stop = source.indexOf("matches('task.stop', 'Ctrl+Shift+X')", guard);
    const close = source.indexOf("matches('system.close', 'Ctrl+W')", guard);
    const f11 = source.indexOf("e.key === 'F11'", guard);
    expect(guard).toBeGreaterThan(-1);
    expect(stop).toBeGreaterThan(guard);
    expect(close).toBeGreaterThan(guard);
    expect(f11).toBeGreaterThan(guard);
    expect(cycle).toBeGreaterThan(guard);
    expect(source).toMatch(/if \(e\.key === 'Escape' && !e\.defaultPrevented && store\.openModal === 'none'/);
    expect(source).toMatch(/if \(matches\('tools\.preview', 'Ctrl\+Shift\+V'\)\) \{\s*if \(isEditableTarget\(e\.target\)\) return;/);
  });

  it('Shift+F10/ContextMenu opens the focused element own menu before RadialQuickMenu', () => {
    const radial = read('components/RadialQuickMenu.tsx');
    const ctx = radial.indexOf('const onContextMenu = (e: MouseEvent) => {');
    expect(ctx).toBeGreaterThan(-1);
    expect(radial.slice(ctx, ctx + 120)).toContain('if (e.defaultPrevented || openModal !== \'none\') return;');
    const key = radial.indexOf("if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))");
    expect(key).toBeGreaterThan(-1);
    expect(radial.slice(key, key + 140)).toContain('if (e.defaultPrevented) return;');

    const sidebar = read('components/Sidebar.tsx');
    const handlers = sidebar.match(/e\.key === 'ContextMenu' \|\| \(e\.shiftKey && e\.key === 'F10'\)/g) || [];
    expect(handlers.length).toBeGreaterThanOrEqual(2);
    for (const m of sidebar.matchAll(/e\.preventDefault\(\);\s*\n\s*const rect = e\.currentTarget\.getBoundingClientRect\(\);/g)) void m;
    expect(sidebar).toMatch(/'ContextMenu' \|\| \(e\.shiftKey && e\.key === 'F10'\)\) \{\s*e\.preventDefault\(\);/);

    const previewStore = read('store/previewStore.ts');
    expect(previewStore).toMatch(/onContextMenu: \(e: React\.MouseEvent\) => \{\s*e\.preventDefault\(\);\s*e\.stopPropagation\(\);/);
    expect(previewStore).toMatch(/if \(e\.key === 'ContextMenu' \|\| \(e\.key === 'F10' && e\.shiftKey\)\) \{\s*e\.preventDefault\(\);\s*e\.stopPropagation\(\);/);
  });
});
