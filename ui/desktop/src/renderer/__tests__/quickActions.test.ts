import { describe, expect, it } from 'vitest';
import {
  computeRadialPosition,
  getQuickActionsForContext,
  isEditableOrSelectionTarget,
} from '../../shared/quickActions';

describe('quickActions registry & radial positioning', () => {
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

  it('clamps radial position inside viewport boundaries', () => {
    const topLeft = computeRadialPosition(5, 5, 1440, 900, 128);
    expect(topLeft.cx).toBeGreaterThanOrEqual(152);
    expect(topLeft.cy).toBeGreaterThanOrEqual(152);

    const bottomRight = computeRadialPosition(1438, 898, 1440, 900, 128);
    expect(bottomRight.cx).toBeLessThanOrEqual(1440 - 152);
    expect(bottomRight.cy).toBeLessThanOrEqual(900 - 152);
  });

  it('does not intercept native menu on inputs, textareas, or active text selection', () => {
    expect(isEditableOrSelectionTarget({ tagName: 'TEXTAREA' }, '')).toBe(true);
    expect(isEditableOrSelectionTarget({ tagName: 'INPUT' }, '')).toBe(true);
    expect(isEditableOrSelectionTarget({ tagName: 'DIV', isContentEditable: true }, '')).toBe(true);
    expect(isEditableOrSelectionTarget({ tagName: 'DIV' }, 'selected snippet')).toBe(true);
    expect(isEditableOrSelectionTarget({ tagName: 'DIV' }, '   ')).toBe(false);
  });
});
