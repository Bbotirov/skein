import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, renderHook } from '@testing-library/react';
import { DEFAULT_SHORTCUTS } from '../settings/VoiceAndAttentionPanels';
import { isEditableTarget, useGlobalShortcuts } from '../hooks/useGlobalShortcuts';
import { hasOpenModalLayer, ModalShell } from '../components/ui/Modal';
import { useAppStore } from '../store/appStore';
import { useSettingsStore } from '../store/settingsStore';
import { DEFAULT_SETTINGS } from '../../shared/settings';

const DESKTOP_DIR = path.resolve(__dirname, '..', '..', '..');

afterEach(() => {
  cleanup();
  useAppStore.setState({ openModal: 'none', activeView: 'new-task' });
});

describe('C2 keyboard shortcuts', () => {
  it('defines unique ids and non-conflicting default combos', () => {
    const ids = new Set<string>();
    const combos = new Set<string>();
    for (const s of DEFAULT_SHORTCUTS) {
      expect(ids.has(s.id)).toBe(false);
      ids.add(s.id);
      const norm = s.defaultCombo.toLowerCase();
      expect(combos.has(norm)).toBe(false);
      combos.add(norm);
    }
    expect(ids.has('input.focus')).toBe(true);
    expect(ids.has('tools.preview')).toBe(true);
    expect(ids.has('task.stop')).toBe(true);
    expect(ids.has('task.compact')).toBe(true);
    expect(ids.has('help.shortcuts')).toBe(true);
  });
});

describe('S28 W4 shortcuts and paste-and-match-style', () => {
  it('registers the additive edit:pasteAndMatchStyle IPC channel and preload method', () => {
    const ipc = fs.readFileSync(path.join(DESKTOP_DIR, 'src', 'shared', 'ipc.ts'), 'utf8');
    const preload = fs.readFileSync(path.join(DESKTOP_DIR, 'src', 'preload.ts'), 'utf8');
    const main = fs.readFileSync(path.join(DESKTOP_DIR, 'src', 'main.ts'), 'utf8');
    expect(ipc).toContain("EDIT_PASTE_MATCH_STYLE: 'edit:pasteAndMatchStyle'");
    expect(ipc).toMatch(/interface EditApi \{[\s\S]*pasteAndMatchStyle/);
    expect(preload).toMatch(/pasteAndMatchStyle:\s*\(\)\s*=>\s*ipcRenderer\.send\(IPC_CHANNELS\.EDIT_PASTE_MATCH_STYLE\)/);
    expect(main).toContain("ipcMain.on('edit:pasteAndMatchStyle', (e) => e.sender.pasteAndMatchStyle())");
  });

  it('does not intercept Ctrl+Shift+V inside editable fields', () => {
    const input = document.createElement('input');
    const textarea = document.createElement('textarea');
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    const plain = document.createElement('div');
    document.body.append(input, textarea, editable, plain);
    expect(isEditableTarget(input)).toBe(true);
    expect(isEditableTarget(textarea)).toBe(true);
    expect(isEditableTarget(editable)).toBe(true);
    expect(isEditableTarget(plain)).toBe(false);

    useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
    renderHook(() => useGlobalShortcuts());
    const inside = new KeyboardEvent('keydown', { key: 'V', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true });
    textarea.dispatchEvent(inside);
    expect(inside.defaultPrevented).toBe(false);
    cleanup();
    input.remove();
    textarea.remove();
    editable.remove();
    plain.remove();
  });

  it('pauses global shortcuts behind a modal except Esc and the explicit exceptions', () => {
    const close = vi.fn().mockResolvedValue(undefined);
    (window as unknown as { qoder: unknown }).qoder = { window: { close } };
    renderHook(() => useGlobalShortcuts());
    const AnyModal = ModalShell as unknown as React.ComponentType<Record<string, unknown>>;
    const view = render(
      React.createElement(AnyModal, { open: true, onClose: () => undefined, label: 'Test modal' }, React.createElement('button', null, 'ok')),
    );
    expect(hasOpenModalLayer()).toBe(true);
    const ctrlN = new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true, cancelable: true });
    window.dispatchEvent(ctrlN);
    expect(ctrlN.defaultPrevented).toBe(false);
    const ctrlW = new KeyboardEvent('keydown', { key: 'w', ctrlKey: true, bubbles: true, cancelable: true });
    window.dispatchEvent(ctrlW);
    expect(ctrlW.defaultPrevented).toBe(true);
    expect(close).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(hasOpenModalLayer()).toBe(false);
  });
});
