import { create } from 'zustand';
import { PREVIEW_MAX_TABS, isPreviewable, type FileActionKind, type PreviewGrant } from '../../shared/filePreview';
import i18n from '../i18n';
import { useAppStore } from './appStore';
import { useSessionStore } from './sessionStore';
import { useSettingsStore } from './settingsStore';

/** S20-C: one open file in the Preview panel. */
export interface PreviewTab {
  grant: PreviewGrant;
  sessionId: string;
  /** S25-J: `file.ts:12` from the transcript — the text view scrolls to this 1-based line. */
  line?: number;
}

/** S20-A: target of the file context menu. */
export interface FileMenuTarget {
  x: number;
  y: number;
  sessionId: string;
  path: string;
  name: string;
  /** x is the menu's right edge (opened from a "…" button). */
  alignRight?: boolean;
  /** Focus goes back here when the menu closes with Esc. */
  returnFocus?: HTMLElement | null;
}

interface PreviewState {
  tabs: PreviewTab[];
  activeGrantId: string | null;
  open: boolean;
  /** Narrow window: the panel floats over the chat from its icon. */
  floatingOpen: boolean;
  error: string | null;
  /** Element focused before the panel opened; Esc goes back there. */
  returnTo: HTMLElement | null;
  fileMenu: FileMenuTarget | null;
  openPreview: (path: string, sessionId?: string, line?: number) => Promise<boolean>;
  /** S25-J: Eye button / palette: choose a file in the OS dialog and preview it. */
  pickAndPreview: (sessionId?: string) => Promise<boolean>;
  activate: (grantId: string) => void;
  closeTab: (grantId: string) => void;
  /** S20-J: overflow "Close others". */
  closeOthers: (grantId: string) => void;
  closePanel: () => void;
  reloadTab: (grantId: string) => Promise<void>;
  setFloatingOpen: (open: boolean) => void;
  openFileMenu: (target: Omit<FileMenuTarget, 'sessionId'> & { sessionId?: string }) => void;
  closeFileMenu: () => void;
}

const COMPOSER_SCOPE = '__composer__';

function currentSessionId(explicit?: string): string {
  return explicit || useSessionStore.getState().activeTaskId || COMPOSER_SCOPE;
}

function cleanError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

function samePath(a: string, b: string): boolean {
  const n = (p: string) => p.replace(/\\/g, '/').toLowerCase();
  return n(a) === n(b);
}

/** S25 parity: taskRuntime.defaultArtifactLocation = 'modal' shows Preview in a window over the app instead of the right dock. */
export function previewIsModal(): boolean {
  return useSettingsStore.getState().settings.taskRuntime.defaultArtifactLocation === 'modal';
}

export const usePreviewStore = create<PreviewState>((set, get) => ({
  tabs: [],
  activeGrantId: null,
  open: false,
  floatingOpen: false,
  error: null,
  returnTo: null,
  fileMenu: null,

  pickAndPreview: async (sessionId) => {
    const sid = currentSessionId(sessionId);
    const cwd = useSessionStore.getState().tasks.find((t) => t.id === sid)?.cwd;
    try {
      const picked = await window.qoder.preview.pick(sid, cwd);
      return picked ? await get().openPreview(picked, sid) : false;
    } catch (err) {
      useAppStore.getState().pushToast(cleanError(err), 'error');
      return false;
    }
  },

  openPreview: async (path, sessionId, line) => {
    const sid = currentSessionId(sessionId);
    const existing = get().tabs.find((t) => samePath(t.grant.path, path));
    const returnTo = get().open ? get().returnTo : (document.activeElement as HTMLElement | null);
    try {
      const grant = await window.qoder.preview.grant(sid, path);
      set((s) => {
        let tabs = existing
          ? s.tabs.map((t) => (t.grant.grantId === existing.grant.grantId ? { grant, sessionId: sid, line } : t))
          : [...s.tabs, { grant, sessionId: sid, line }];
        while (tabs.length > PREVIEW_MAX_TABS) {
          const [dropped, ...rest] = tabs;
          void window.qoder.preview.revoke(dropped.grant.grantId);
          tabs = rest;
        }
        return { tabs, activeGrantId: grant.grantId, open: true, floatingOpen: true, error: null, returnTo };
      });
      if (existing && existing.grant.grantId !== grant.grantId) void window.qoder.preview.revoke(existing.grant.grantId);
      useAppStore.getState().setActiveDockSurface('preview');
      if (!previewIsModal()) useAppStore.getState().setRightDockOpen(true);
      return true;
    } catch (err) {
      useAppStore.getState().pushToast(cleanError(err), 'error');
      return false;
    }
  },

  activate: (grantId) => set({ activeGrantId: grantId }),

  closeTab: (grantId) => {
    void window.qoder.preview.revoke(grantId);
    const tabs = get().tabs.filter((t) => t.grant.grantId !== grantId);
    if (tabs.length === 0) {
      get().closePanel();
      return;
    }
    set((s) => ({
      tabs,
      activeGrantId: s.activeGrantId === grantId ? tabs[tabs.length - 1].grant.grantId : s.activeGrantId,
    }));
  },

  closeOthers: (grantId) => {
    const keep = get().tabs.filter((t) => t.grant.grantId === grantId);
    for (const t of get().tabs) if (t.grant.grantId !== grantId) void window.qoder.preview.revoke(t.grant.grantId);
    if (keep.length > 0) set({ tabs: keep, activeGrantId: grantId });
  },

  closePanel: () => {
    const { tabs, returnTo } = get();
    for (const t of tabs) void window.qoder.preview.revoke(t.grant.grantId);
    set({ tabs: [], activeGrantId: null, open: false, floatingOpen: false, returnTo: null });
    if (returnTo && document.contains(returnTo)) {
      returnTo.focus({ preventScroll: true });
      returnTo.scrollIntoView({ block: 'nearest' });
    }
  },

  reloadTab: async (grantId) => {
    const tab = get().tabs.find((t) => t.grant.grantId === grantId);
    if (!tab) return;
    await get().openPreview(tab.grant.path, tab.sessionId);
  },

  setFloatingOpen: (open) => set({ floatingOpen: open }),

  openFileMenu: (target) => set({ fileMenu: { ...target, sessionId: currentSessionId(target.sessionId) } }),
  closeFileMenu: () => set({ fileMenu: null }),
}));

/** Runs a file action in the main process (it validates the path) and reports the result. */
export async function runFileAction(path: string, action: FileActionKind, sessionId?: string): Promise<boolean> {
  const sid = currentSessionId(sessionId);
  const toast = useAppStore.getState().pushToast;
  try {
    const res = await window.qoder.preview.fileAction(sid, path, action);
    if (res.cancelled) return false;
    if (!res.ok) {
      toast(res.error ?? i18n.t('fileMenu.failed'), 'error');
      return false;
    }
    const done: Partial<Record<FileActionKind, string>> = {
      copyPath: i18n.t('fileMenu.toast.copied', { text: res.text ?? '' }),
      copyRelativePath: i18n.t('fileMenu.toast.copied', { text: res.text ?? '' }),
      copyContent: i18n.t('fileMenu.toast.contentCopied'),
      saveAs: i18n.t('fileMenu.toast.saved', { path: res.text ?? '' }),
      share: i18n.t('fileMenu.toast.shared'),
    };
    if (done[action]) toast(done[action]!, 'success');
    return true;
  } catch (err) {
    toast(cleanError(err), 'error');
    return false;
  }
}

/** The composer is on screen and can take a file. */
export function composerAvailable(): boolean {
  return typeof document !== 'undefined' && Boolean(document.querySelector('[data-testid="composer-drop-zone"] textarea'));
}

/**
 * S20-J "Add to chat": the file goes into the composer as a by-path chip (a link the agent reads
 * with its tools), nothing is sent.
 */
export function addFileToChat(path: string, name?: string): boolean {
  const fileName = name || path.replace(/\\/g, '/').split('/').pop() || path;
  const toast = useAppStore.getState().pushToast;
  const res = useSessionStore.getState().addComposerAttachments([{ name: fileName, path, kind: 'file', byPath: true }]);
  if (res.skippedDuplicates.length > 0) {
    toast(i18n.t('fileMenu.toast.alreadyInChat', { name: fileName }), 'info');
    return false;
  }
  const skipped = [...res.skippedOversize, ...res.skippedCountLimit, ...res.skippedTotalSize];
  if (skipped.length > 0) {
    toast(i18n.t('attachPlus.skipped', { names: skipped.join(', ') }), 'error');
    return false;
  }
  toast(i18n.t('fileMenu.toast.addedToChat', { name: fileName }), 'success');
  document.querySelector<HTMLTextAreaElement>('[data-testid="composer-drop-zone"] textarea')?.focus({ preventScroll: true });
  return true;
}

/**
 * Props for any element that shows a file: right click → file actions, click → Preview when the
 * type is previewable. Use on attachments, artifacts, tool-call paths and workspace files.
 */
export interface FileSurfaceProps {
  'data-file-path'?: string;
  tabIndex?: number;
  onContextMenu?: (e: React.MouseEvent) => void;
  onClick?: (e: React.MouseEvent) => void;
  onKeyDown?: (e: React.KeyboardEvent) => void;
}

export function fileSurfaceProps(path: string | undefined, name?: string, sessionId?: string, opts: { clickToPreview?: boolean } = {}): FileSurfaceProps {
  if (!path) return {};
  const fileName = name || path.replace(/\\/g, '/').split('/').pop() || path;
  const preview = opts.clickToPreview !== false && isPreviewable(fileName);
  const openMenuAt = (x: number, y: number, returnFocus?: HTMLElement | null) =>
    usePreviewStore.getState().openFileMenu({ x, y, path, name: fileName, sessionId, returnFocus });
  return {
    'data-file-path': path,
    // Keyboard: Tab reaches the file, Enter previews it, the menu key or Shift+F10 opens its menu.
    tabIndex: 0,
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      openMenuAt(e.clientX, e.clientY);
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
        e.preventDefault();
        e.stopPropagation();
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        openMenuAt(r.left, r.bottom, e.currentTarget as HTMLElement);
      } else if (e.key === 'Enter' && preview) {
        e.preventDefault();
        e.stopPropagation();
        void usePreviewStore.getState().openPreview(path, sessionId);
      }
    },
    ...(preview
      ? {
          onClick: (e: React.MouseEvent) => {
            e.stopPropagation();
            void usePreviewStore.getState().openPreview(path, sessionId);
          },
        }
      : {}),
  };
}
