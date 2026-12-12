import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, Eye, ExternalLink, FolderOpen, Link2 } from 'lucide-react';
import { isPreviewable, relativeInside } from '../../shared/filePreview';
import { runFileAction, usePreviewStore } from '../store/previewStore';
import { useSessionStore } from '../store/sessionStore';

/**
 * S20-A. Right-click menu for any file the task shows: Preview, Open (asks first for executables and
 * unknown types — the main process shows that dialog), Show in folder, Copy path, Copy relative path.
 */
export function FileContextMenu() {
  const { t } = useTranslation();
  const target = usePreviewStore((s) => s.fileMenu);
  const close = usePreviewStore((s) => s.closeFileMenu);
  const openPreview = usePreviewStore((s) => s.openPreview);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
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

  useEffect(() => {
    if (!target) return undefined;
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        close();
      }
    };
    window.addEventListener('mousedown', down);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', close);
    };
  }, [target, close]);

  useLayoutEffect(() => {
    if (!target) {
      setPos(null);
      return;
    }
    const el = ref.current;
    const w = el?.offsetWidth ?? 240;
    const h = el?.offsetHeight ?? 200;
    setPos({
      left: Math.max(4, Math.min(target.x, window.innerWidth - w - 4)),
      top: Math.max(4, Math.min(target.y, window.innerHeight - h - 4)),
    });
  }, [target]);

  if (!target) return null;
  const relative = relativeInside(taskCwd || defaultRoot, target.path);
  const act = (fn: () => void) => () => {
    close();
    fn();
  };

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={t('fileMenu.label', { name: target.name })}
      className="menu-popup"
      data-testid="file-context-menu"
      data-file-path={target.path}
      style={{ position: 'fixed', left: pos?.left ?? target.x, top: pos?.top ?? target.y, minWidth: 230, zIndex: 400, visibility: pos ? 'visible' : 'hidden' }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {isPreviewable(target.name) && (
        <button type="button" role="menuitem" className="menu-item" data-testid="file-menu-preview" onClick={act(() => void openPreview(target.path, target.sessionId))}>
          <span className="menu-item-left">
            <Eye size={14} />
            <span>{t('preview.preview')}</span>
          </span>
        </button>
      )}
      <button type="button" role="menuitem" className="menu-item" data-testid="file-menu-open" onClick={act(() => void runFileAction(target.path, 'open', target.sessionId))}>
        <span className="menu-item-left">
          <ExternalLink size={14} />
          <span>{t('preview.open')}</span>
        </span>
      </button>
      <button type="button" role="menuitem" className="menu-item" data-testid="file-menu-reveal" onClick={act(() => void runFileAction(target.path, 'reveal', target.sessionId))}>
        <span className="menu-item-left">
          <FolderOpen size={14} />
          <span>{t('preview.showInFolder')}</span>
        </span>
      </button>
      <button type="button" role="menuitem" className="menu-item" data-testid="file-menu-copy-path" onClick={act(() => void runFileAction(target.path, 'copyPath', target.sessionId))}>
        <span className="menu-item-left">
          <Copy size={14} />
          <span>{t('preview.copyPath')}</span>
        </span>
      </button>
      {relative && (
        <button
          type="button"
          role="menuitem"
          className="menu-item"
          data-testid="file-menu-copy-relative"
          onClick={act(() => void runFileAction(target.path, 'copyRelativePath', target.sessionId))}
        >
          <span className="menu-item-left">
            <Link2 size={14} />
            <span>{t('preview.copyRelativePath')}</span>
          </span>
        </button>
      )}
    </div>
  );
}
