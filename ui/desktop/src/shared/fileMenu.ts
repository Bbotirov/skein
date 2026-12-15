import { classifyFile, isPreviewable, type FileActionKind } from './filePreview';

/**
 * S20-J. The "…" menu of a file card, as data: the renderer draws it, tests check it.
 * Order and grouping follow the Qoder reference: view / keep / open · locate / copy · share.
 */
export type FileMenuItemId =
  | 'preview'
  | 'saveAs'
  | 'addToChat'
  | 'openWith'
  | 'openDefault'
  | 'openChooser'
  | 'reveal'
  | 'copyPath'
  | 'copyRelative'
  | 'share';

export interface FileMenuItem {
  id: FileMenuItemId;
  /** File action the main process runs; absent for renderer-only items (preview, add to chat, submenus). */
  action?: FileActionKind;
  disabledReason?: 'noPreview' | 'outsideFolder' | 'noComposer' | 'notOnThisSystem';
  /** Open asks for confirmation first (executables, scripts, unknown types). */
  confirms?: boolean;
  children?: FileMenuItem[];
}

export interface FileMenuContext {
  name: string;
  /** The file has a path relative to the task folder. */
  hasRelative: boolean;
  /** A composer is on screen to take the file. */
  canAddToChat: boolean;
  /** The system "Open with" chooser exists (Windows). */
  hasOpenWith: boolean;
}

export function fileMenuModel(ctx: FileMenuContext): FileMenuItem[][] {
  const cls = classifyFile(ctx.name);
  const openChildren: FileMenuItem[] = [
    { id: 'openDefault', action: 'open', ...(cls.risky ? { confirms: true } : {}) },
    { id: 'openChooser', action: 'openWith', ...(ctx.hasOpenWith ? {} : { disabledReason: 'notOnThisSystem' as const }) },
  ];
  return [
    [
      { id: 'preview', ...(isPreviewable(ctx.name) ? {} : { disabledReason: 'noPreview' as const }) },
      { id: 'saveAs', action: 'saveAs' },
      { id: 'addToChat', ...(ctx.canAddToChat ? {} : { disabledReason: 'noComposer' as const }) },
      { id: 'openWith', children: openChildren },
    ],
    [
      { id: 'reveal', action: 'reveal' },
      { id: 'copyPath', action: 'copyPath' },
      { id: 'copyRelative', action: 'copyRelativePath', ...(ctx.hasRelative ? {} : { disabledReason: 'outsideFolder' as const }) },
    ],
    [{ id: 'share', action: 'share' }],
  ];
}

/** Text the Preview "Copy content" may put on the clipboard. */
export function hasTextContent(name: string): boolean {
  const k = classifyFile(name).kind;
  return k === 'markdown' || k === 'code' || k === 'text' || k === 'html' || k === 'csv';
}

/** Menu entries in visual order, submenus flattened after their parent: keyboard navigation walks this. */
export function enabledIds(sections: FileMenuItem[][]): FileMenuItemId[] {
  return sections.flat().filter((i) => !i.disabledReason).map((i) => i.id);
}
