import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppWindow, ChevronRight, Command, Copy, ExternalLink, FolderOpen, Link2, PanelRight, Plus, Save, Share2 } from 'lucide-react';
import { relativeInside } from '../../shared/filePreview';
import { fileMenuModel, type FileMenuItem, type FileMenuItemId } from '../../shared/fileMenu';
import { addFileToChat, composerAvailable, runFileAction, usePreviewStore } from '../store/previewStore';
import { useSessionStore } from '../store/sessionStore';

const IS_WINDOWS = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent);

const ICONS: Record<FileMenuItemId, typeof Copy> = {
  preview: PanelRight,
  saveAs: Save,
  addToChat: Plus,
  openWith: Command,
  openDefault: ExternalLink,
  openChooser: AppWindow,
  reveal: FolderOpen,
  copyPath: Copy,
  copyRelative: Link2,
  share: Share2,
};

const TEST_IDS: Record<FileMenuItemId, string> = {
  preview: 'file-menu-preview',
  saveAs: 'file-menu-save-as',
  addToChat: 'file-menu-add-to-chat',
  openWith: 'file-menu-open-with',
  openDefault: 'file-menu-open',
  openChooser: 'file-menu-open-chooser',
  reveal: 'file-menu-reveal',
  copyPath: 'file-menu-copy-path',
  copyRelative: 'file-menu-copy-relative',
  share: 'file-menu-share',
};

function focusables(root: HTMLElement | null): HTMLButtonElement[] {
  return root ? Array.from(root.querySelectorAll<HTMLButtonElement>(':scope > [role="menuitem"]:not([aria-disabled="true"])')) : [];
}

function moveFocus(root: HTMLElement | null, delta: number | 'first' | 'last') {
  const items = focusables(root);
  if (items.length === 0) return;
  const at = items.indexOf(document.activeElement as HTMLButtonElement);
  let next: number;
  if (delta === 'first') next = 0;
  else if (delta === 'last') next = items.length - 1;
  else next = at < 0 ? (delta > 0 ? 0 : items.length - 1) : (at + delta + items.length) % items.length;
  items[next].focus();
}

/**
 * S20-A/J. The file menu of every surface (cards, chips, rows, Preview): sections as in the Qoder
 * reference, "Open with" submenu, arrows/Home/End/Enter/Esc, Shift+F10 or the menu key to open.
 */
export function FileContextMenu() {
  const { t } = useTranslation();
  const target = usePreviewStore((s) => s.fileMenu);
  const close = usePreviewStore((s) => s.closeFileMenu);
  const openPreview = usePreviewStore((s) => s.openPreview);
  const ref = useRef<HTMLDivElement>(null);
  const subRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [subOpen, setSubOpen] = useState(false);
  const [subPos, setSubPos] = useState<{ left: number; top: number } | null>(null);
  const taskCwd = useSessionStore((s) => s.tasks.find((x) => x.id === target?.sessionId)?.cwd);
  // Without a task (New task view) relative paths are to the default folder the Workspace files panel shows.
  const [defaultRoot, setDefaultRoot] = useState<string | null>(null);
  useEffect(() => {
    if (!target || taskCwd) return undefined;
    let alive = true;
    void window.qoder.files.root(null).then((r) => alive && setDefaultRoot(r));
    return () => {
      alive = false;
    };
  }, [target, taskCwd]);

  const dismiss = useCallback(
    (restoreFocus: boolean) => {
      const back = target?.returnFocus;
      setSubOpen(false);
      close();
      if (restoreFocus && back && document.contains(back)) back.focus({ preventScroll: true });
    },
    [close, target],
  );

  useEffect(() => {
    if (!target) return undefined;
    const down = (e: MouseEvent) => {
      const node = e.target as Node;
      if (ref.current?.contains(node) || subRef.current?.contains(node)) return;
      dismiss(false);
    };
    const blur = () => dismiss(false);
    // Esc while focus is outside the menu (it moved away after a mouse open) still closes it, before the Preview sees it.
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const node = document.activeElement;
      if (node && (ref.current?.contains(node) || subRef.current?.contains(node))) return;
      e.preventDefault();
      e.stopPropagation();
      dismiss(true);
    };
    window.addEventListener('mousedown', down);
    window.addEventListener('blur', blur);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('mousedown', down);
      window.removeEventListener('blur', blur);
    };
  }, [target, dismiss]);

  useLayoutEffect(() => {
    setSubOpen(false);
    if (!target) {
      setPos(null);
      return;
    }
    const el = ref.current;
    const w = el?.offsetWidth ?? 240;
    const h = el?.offsetHeight ?? 300;
    const left = target.alignRight ? target.x - w : target.x;
    setPos({
      left: Math.max(4, Math.min(left, window.innerWidth - w - 4)),
      top: Math.max(4, Math.min(target.y, window.innerHeight - h - 4)),
    });
  }, [target]);

  // The menu takes focus so arrows, Enter and Esc work at once.
  useEffect(() => {
    if (pos && target) ref.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not([aria-disabled="true"])')?.focus({ preventScroll: true });
  }, [pos, target]);

  const openSub = (focusFirst: boolean) => {
    const anchor = ref.current?.querySelector<HTMLElement>('[data-testid="file-menu-open-with"]');
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    const w = 220;
    const fitsRight = r.right + w + 4 < window.innerWidth;
    setSubPos({ left: fitsRight ? r.right + 4 : r.left - w - 4, top: Math.min(r.top - 5, window.innerHeight - 110) });
    setSubOpen(true);
    if (focusFirst) requestAnimationFrame(() => moveFocus(subRef.current, 'first'));
  };

  if (!target) return null;
  const relative = relativeInside(taskCwd || defaultRoot, target.path);
  const sections = fileMenuModel({ name: target.name, hasRelative: Boolean(relative), canAddToChat: composerAvailable(), hasOpenWith: IS_WINDOWS });
  const topLevel = new Set(sections.flat());

  const run = (item: FileMenuItem) => {
    if (item.disabledReason) return;
    if (item.children) {
      openSub(true);
      return;
    }
    dismiss(false);
    if (item.id === 'preview') void openPreview(target.path, target.sessionId);
    else if (item.id === 'addToChat') addFileToChat(target.path, target.name);
    else if (item.action) void runFileAction(target.path, item.action, target.sessionId);
  };

  const label = (id: FileMenuItemId) => (id === 'reveal' ? t(IS_WINDOWS ? 'fileMenu.revealExplorer' : 'fileMenu.reveal') : t(`fileMenu.${id}`));

  const renderItem = (item: FileMenuItem) => {
    const Icon = ICONS[item.id];
    const disabled = Boolean(item.disabledReason);
    const reason = item.disabledReason ? t(`fileMenu.disabled.${item.disabledReason}`) : undefined;
    return (
      <button
        key={item.id}
        type="button"
        role="menuitem"
        className="menu-item file-menu-item"
        data-testid={TEST_IDS[item.id]}
        aria-disabled={disabled || undefined}
        aria-haspopup={item.children ? 'menu' : undefined}
        aria-expanded={item.children ? subOpen : undefined}
        title={reason}
        data-disabled-reason={item.disabledReason}
        tabIndex={-1}
        onMouseEnter={() => {
          if (item.children && !disabled) openSub(false);
          else if (subOpen && topLevel.has(item)) setSubOpen(false);
        }}
        onClick={() => run(item)}
      >
        <span className="menu-item-left">
          <Icon size={15} strokeWidth={1.75} />
          <span>{label(item.id)}</span>
        </span>
        {item.children && <ChevronRight size={14} className="menu-chevron" />}
        {item.confirms && <span className="menu-shortcut">{t('fileMenu.asksFirst')}</span>}
      </button>
    );
  };

  const onMenuKey = (e: React.KeyboardEvent, root: HTMLElement | null, isSub: boolean) => {
    const backToParent = () => {
      setSubOpen(false);
      ref.current?.querySelector<HTMLElement>('[data-testid="file-menu-open-with"]')?.focus();
    };
    switch (e.key) {
      case 'ArrowDown':
        moveFocus(root, 1);
        break;
      case 'ArrowUp':
        moveFocus(root, -1);
        break;
      case 'Home':
        moveFocus(root, 'first');
        break;
      case 'End':
        moveFocus(root, 'last');
        break;
      case 'ArrowRight':
        if (isSub || (document.activeElement as HTMLElement | null)?.dataset.testid !== 'file-menu-open-with') return;
        openSub(true);
        break;
      case 'ArrowLeft':
        if (!isSub) return;
        backToParent();
        break;
      case 'Escape':
        if (isSub) backToParent();
        else dismiss(true);
        break;
      case 'Tab':
        dismiss(true);
        break;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
  };

  const openWith = sections.flat().find((i) => i.id === 'openWith');

  return (
    <>
      <div
        ref={ref}
        role="menu"
        aria-label={t('fileMenu.label', { name: target.name })}
        className="menu-popup file-menu"
        data-testid="file-context-menu"
        data-file-path={target.path}
        style={{ position: 'fixed', left: pos?.left ?? target.x, top: pos?.top ?? target.y, zIndex: 400, visibility: pos ? 'visible' : 'hidden' }}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => onMenuKey(e, ref.current, false)}
      >
        {sections.map((section, i) => (
          <React.Fragment key={section[0].id}>
            {i > 0 && <div className="menu-separator" role="separator" />}
            {section.map(renderItem)}
          </React.Fragment>
        ))}
      </div>
      {subOpen && openWith?.children && (
        <div
          ref={subRef}
          role="menu"
          aria-label={t('fileMenu.openWith')}
          className="menu-popup file-menu"
          data-testid="file-menu-open-with-submenu"
          style={{ position: 'fixed', left: subPos?.left ?? 0, top: subPos?.top ?? 0, zIndex: 401, minWidth: 220 }}
          onKeyDown={(e) => onMenuKey(e, subRef.current, true)}
        >
          {openWith.children.map(renderItem)}
        </div>
      )}
    </>
  );
}
