export type QuickActionTargetKind = 'workspace' | 'file' | 'task';

export type QuickActionId =
  | 'preview-file'
  | 'copy-path'
  | 'show-in-folder'
  | 'add-file-to-chat'
  | 'ask-agent-file'
  | 'new-task'
  | 'terminal'
  | 'workspace-files'
  | 'preview-pick'
  | 'subagents'
  | 'models'
  | 'skills'
  | 'memory'
  | 'settings'
  | 'compact';

export type QuickActionIconName =
  | 'eye'
  | 'copy'
  | 'folder'
  | 'filePlus'
  | 'sparkles'
  | 'plus'
  | 'terminal'
  | 'folderTree'
  | 'bot'
  | 'cpu'
  | 'brain'
  | 'settings'
  | 'minimize';

export interface QuickActionContext {
  kind: QuickActionTargetKind;
  filePath?: string;
  cwd?: string;
  taskId?: string | null;
  taskBusy?: boolean;
}

export interface QuickActionDefinition {
  id: QuickActionId;
  labelKey: string;
  icon: QuickActionIconName;
  shortcut?: string;
  enabled: (ctx: QuickActionContext) => boolean;
}

export const QUICK_ACTIONS: readonly QuickActionDefinition[] = [
  {
    id: 'preview-file',
    labelKey: 's26.radial.actions.previewFile',
    icon: 'eye',
    enabled: (ctx) => ctx.kind === 'file' && Boolean(ctx.filePath),
  },
  {
    id: 'copy-path',
    labelKey: 's26.radial.actions.copyPath',
    icon: 'copy',
    enabled: (ctx) => ctx.kind === 'file' && Boolean(ctx.filePath),
  },
  {
    id: 'show-in-folder',
    labelKey: 's26.radial.actions.showInFolder',
    icon: 'folder',
    enabled: (ctx) => ctx.kind === 'file' && Boolean(ctx.filePath),
  },
  {
    id: 'add-file-to-chat',
    labelKey: 's26.radial.actions.addToChat',
    icon: 'filePlus',
    enabled: (ctx) => ctx.kind === 'file' && Boolean(ctx.filePath),
  },
  {
    id: 'ask-agent-file',
    labelKey: 's26.radial.actions.askAgent',
    icon: 'sparkles',
    enabled: (ctx) => ctx.kind === 'file' && Boolean(ctx.filePath),
  },
  {
    id: 'new-task',
    labelKey: 's26.radial.actions.newTask',
    icon: 'plus',
    shortcut: 'Ctrl+N',
    enabled: () => true,
  },
  {
    id: 'terminal',
    labelKey: 's26.radial.actions.terminal',
    icon: 'terminal',
    shortcut: 'Ctrl+`',
    enabled: () => true,
  },
  {
    id: 'workspace-files',
    labelKey: 's26.radial.actions.workspaceFiles',
    icon: 'folderTree',
    enabled: (ctx) => ctx.kind !== 'file',
  },
  {
    id: 'preview-pick',
    labelKey: 's26.radial.actions.preview',
    icon: 'eye',
    shortcut: 'Ctrl+Shift+V',
    enabled: (ctx) => ctx.kind !== 'file',
  },
  {
    id: 'subagents',
    labelKey: 's26.radial.actions.subagents',
    icon: 'bot',
    enabled: (ctx) => ctx.kind !== 'file',
  },
  {
    id: 'models',
    labelKey: 's26.radial.actions.models',
    icon: 'cpu',
    enabled: (ctx) => ctx.kind !== 'file',
  },
  {
    id: 'skills',
    labelKey: 's26.radial.actions.skills',
    icon: 'sparkles',
    enabled: (ctx) => ctx.kind !== 'file',
  },
  {
    id: 'memory',
    labelKey: 's26.radial.actions.memory',
    icon: 'brain',
    enabled: (ctx) => ctx.kind !== 'file',
  },
  {
    id: 'settings',
    labelKey: 's26.radial.actions.settings',
    icon: 'settings',
    shortcut: 'Ctrl+,',
    enabled: () => true,
  },
  {
    id: 'compact',
    labelKey: 's26.radial.actions.compact',
    icon: 'minimize',
    shortcut: 'Ctrl+Shift+K',
    enabled: (ctx) => ctx.kind !== 'file' && Boolean(ctx.taskId) && !ctx.taskBusy,
  },
];

export function getQuickActionsForContext(ctx: QuickActionContext): QuickActionDefinition[] {
  return QUICK_ACTIONS.filter((a) => a.enabled(ctx)).slice(0, 10);
}

export function computeRadialPosition(
  clientX: number,
  clientY: number,
  viewportWidth: number,
  viewportHeight: number,
  radius = 128,
): { cx: number; cy: number } {
  const margin = radius + 24;
  const minX = Math.min(margin, Math.max(24, viewportWidth / 2));
  const maxX = Math.max(minX, viewportWidth - minX);
  const minY = Math.min(margin, Math.max(24, viewportHeight / 2));
  const maxY = Math.max(minY, viewportHeight - minY);
  return {
    cx: Math.round(Math.max(minX, Math.min(maxX, clientX))),
    cy: Math.round(Math.max(minY, Math.min(maxY, clientY))),
  };
}

export function isEditableOrSelectionTarget(
  target: { tagName?: string; isContentEditable?: boolean; closest?: (sel: string) => unknown } | null,
  selectionText?: string,
): boolean {
  if (selectionText && selectionText.trim().length > 0) return true;
  if (!target) return false;
  const tag = (target.tagName ?? '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  if (typeof target.closest === 'function') {
    if (target.closest('input, textarea, select, [contenteditable="true"], [data-native-context="true"]')) {
      return true;
    }
  }
  return false;
}
