import { describe, expect, it } from 'vitest';
import {
  getQuickActionsForContext,
  isEditableOrSelectionTarget,
} from '../../shared/quickActions';
import { clampMenuPosition } from '../components/ui/menuPosition';

const menuSize = { width: 240, height: 320 };
const viewport = { width: 1440, height: 900 };

describe('quickActions registry & menu positioning', () => {
  it('returns file-specific actions for file context and workspace actions for empty space', () => {
    const fileActions = getQuickActionsForContext({
      kind: 'file',
      filePath: 'C:/repo/index.ts',
      taskId: 't1',
    });
    expect(fileActions.map((a) => a.id)).toContain('preview-file');
    expect(fileActions.map((a) => a.id)).toContain('copy-path');
    expect(fileActions.map((a) => a.id)).not.toContain('workspace-files');

    const idleTaskActions = getQuickActionsForContext({
      kind: 'task',
      taskId: 't1',
      taskBusy: false,
    });
    expect(idleTaskActions.map((a) => a.id)).toContain('new-task');
    expect(idleTaskActions.map((a) => a.id)).toContain('compact');

    const busyTaskActions = getQuickActionsForContext({
      kind: 'task',
      taskId: 't1',
      taskBusy: true,
    });
    expect(busyTaskActions.map((a) => a.id)).not.toContain('compact');
  });

  it('opens the menu at the pointer when it fits', () => {
    expect(clampMenuPosition({ left: 300, top: 200 }, menuSize, viewport)).toEqual({ left: 300, top: 200 });
  });

  it('keeps the menu inside the viewport at every corner', () => {
    expect(clampMenuPosition({ left: 0, top: 0 }, menuSize, viewport)).toEqual({ left: 8, top: 8 });
    expect(clampMenuPosition({ left: 1438, top: 898 }, menuSize, viewport)).toEqual({
      left: 1440 - 240 - 8,
      top: 900 - 320 - 8,
    });
  });

  it('shows the top of a menu taller than the window', () => {
    expect(clampMenuPosition({ left: 50, top: 100 }, { width: 240, height: 700 }, { width: 560, height: 480 }).top).toBe(8);
  });

  it('does not intercept native menu on inputs, textareas, or active text selection', () => {
    expect(isEditableOrSelectionTarget({ tagName: 'TEXTAREA' }, '')).toBe(true);
    expect(isEditableOrSelectionTarget({ tagName: 'INPUT' }, '')).toBe(true);
    expect(isEditableOrSelectionTarget({ tagName: 'DIV', isContentEditable: true }, '')).toBe(true);
    expect(isEditableOrSelectionTarget({ tagName: 'DIV' }, 'selected snippet')).toBe(true);
    expect(isEditableOrSelectionTarget({ tagName: 'DIV' }, '   ')).toBe(false);
  });
});
