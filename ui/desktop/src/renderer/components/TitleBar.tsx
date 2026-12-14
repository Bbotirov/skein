import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ArrowRight, Menu, Minus, PanelLeft, Square, Copy, X } from 'lucide-react';
import { useAppStore } from '../store/appStore';
import { TitleBarStatusPill } from './TitleBarStatusPill';
import { NotificationCenter } from './NotificationCenter';

type MenuKey = 'file' | 'edit' | 'view' | 'help' | null;

export interface TitleBarProps {
  canGoBack?: boolean;
  canGoForward?: boolean;
  onBack?: () => void;
  onForward?: () => void;
  onToggleSidebar?: () => void;
  onNewTask?: () => void;
  onOpenSettings?: () => void;
  onOpenAbout?: () => void;
  onExportMarkdown?: () => void;
  canExportSession?: boolean;
  onNotify?: (message: string) => void;
  rightSlot?: React.ReactNode;
  hideMenuBar?: boolean;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  canGoBack = false,
  canGoForward = false,
  onBack,
  onForward,
  onToggleSidebar,
  onNewTask,
  onOpenSettings,
  onOpenAbout,
  onExportMarkdown,
  canExportSession = false,
  rightSlot,
  hideMenuBar = false,
}) => {
  const { t } = useTranslation();
  const windowWidth = useAppStore((s) => s.windowWidth);
  const compactMenu = windowWidth < 760;
  const [openMenu, setOpenMenu] = useState<MenuKey | 'compact'>(null);
  const [menuPos, setMenuPos] = useState<{ left: number; top: number }>({ left: 80, top: 36 });
  const [isMaximized, setIsMaximized] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void window.qoder.window.isMaximized().then(setIsMaximized).catch(() => undefined);
    const unsub = window.qoder.window.onStateChanged((st) => {
      setIsMaximized(st.isMaximized);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!openMenu) return;
    const handleDown = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    window.addEventListener('mousedown', handleDown);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handleDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, [openMenu]);

  const toggleMenu = (key: Exclude<MenuKey, null> | 'compact', el: HTMLButtonElement) => {
    if (openMenu === key) {
      setOpenMenu(null);
      return;
    }
    const rect = el.getBoundingClientRect();
    setMenuPos({ left: Math.max(8, Math.min(rect.left, window.innerWidth - 230)), top: rect.bottom + 4 });
    setOpenMenu(key);
  };

  const execEdit = (cmd: string) => {
    setOpenMenu(null);
    try {
      document.execCommand(cmd);
    } catch {
      // Ignore unsupported execCommand in synthetic targets
    }
  };

  return (
    <header
      className="titlebar"
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest('.titlebar-interactive')) return;
        void window.qoder.window.toggleMaximize();
      }}
    >
      <div className="titlebar-left titlebar-interactive" ref={menuContainerRef}>
        <button
          type="button"
          className="titlebar-icon-btn"
          title={t('nav.collapseSidebar')}
          aria-label={t('nav.collapseSidebar')}
          onClick={onToggleSidebar}
        >
          <PanelLeft size={15} />
        </button>
        <button
          type="button"
          className="titlebar-icon-btn"
          title={t('nav.back')}
          aria-label={t('nav.back')}
          disabled={!canGoBack}
          onClick={onBack}
        >
          <ArrowLeft size={15} />
        </button>
        <button
          type="button"
          className="titlebar-icon-btn"
          title={t('nav.forward')}
          aria-label={t('nav.forward')}
          disabled={!canGoForward}
          onClick={onForward}
        >
          <ArrowRight size={15} />
        </button>

        {!hideMenuBar && !compactMenu && (
          <nav className="menubar" aria-label="Application menu">
            {(['file', 'edit', 'view', 'help'] as const).map((key) => (
              <button
                key={key}
                type="button"
                className="menubar-btn"
                data-open={openMenu === key}
                onClick={(e) => toggleMenu(key, e.currentTarget)}
              >
                {t(`menu.${key}`)}
              </button>
            ))}
          </nav>
        )}

        {!hideMenuBar && compactMenu && (
          <button
            type="button"
            className="titlebar-icon-btn"
            data-testid="titlebar-compact-menu"
            data-open={openMenu === 'compact'}
            title={t('s21_2.snap.appMenu')}
            aria-label={t('s21_2.snap.appMenu')}
            aria-haspopup="menu"
            aria-expanded={openMenu === 'compact'}
            onClick={(e) => toggleMenu('compact', e.currentTarget)}
          >
            <Menu size={15} />
          </button>
        )}

        {!hideMenuBar && openMenu && (
          <div
            className="menu-popup"
            style={{ left: menuPos.left, top: menuPos.top, maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}
            role="menu"
          >
            {openMenu === 'compact' && (
              <>
                {(['file', 'edit', 'view', 'help'] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    className="menu-item"
                    data-testid={`titlebar-compact-${key}`}
                    onClick={() => setOpenMenu(key)}
                  >
                    <span>{t(`menu.${key}`)}</span>
                    <span className="menu-shortcut">›</span>
                  </button>
                ))}
              </>
            )}
            {openMenu === 'file' && (
              <>
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    setOpenMenu(null);
                    onNewTask?.();
                  }}
                >
                  <span>{t('menu.newTask')}</span>
                  <span className="menu-shortcut">Ctrl+N</span>
                </button>
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    setOpenMenu(null);
                    onOpenSettings?.();
                  }}
                >
                  <span>{t('menu.settings')}</span>
                  <span className="menu-shortcut">Ctrl+,</span>
                </button>
                {canExportSession && (
                  <button
                    type="button"
                    className="menu-item"
                    onClick={() => {
                      setOpenMenu(null);
                      onExportMarkdown?.();
                    }}
                  >
                    <span>Export conversation (Markdown)</span>
                  </button>
                )}
                <div className="menu-separator" />
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    setOpenMenu(null);
                    void window.qoder.window.close();
                  }}
                >
                  <span>{t('menu.closeWindow')}</span>
                  <span className="menu-shortcut">Ctrl+W</span>
                </button>
              </>
            )}

            {openMenu === 'edit' && (
              <>
                <button type="button" className="menu-item" onClick={() => execEdit('undo')}>
                  <span>{t('menu.undo')}</span>
                  <span className="menu-shortcut">Ctrl+Z</span>
                </button>
                <button type="button" className="menu-item" onClick={() => execEdit('redo')}>
                  <span>{t('menu.redo')}</span>
                  <span className="menu-shortcut">Ctrl+Y</span>
                </button>
                <div className="menu-separator" />
                <button type="button" className="menu-item" onClick={() => execEdit('cut')}>
                  <span>{t('menu.cut')}</span>
                  <span className="menu-shortcut">Ctrl+X</span>
                </button>
                <button type="button" className="menu-item" onClick={() => execEdit('copy')}>
                  <span>{t('menu.copy')}</span>
                  <span className="menu-shortcut">Ctrl+C</span>
                </button>
                <button type="button" className="menu-item" onClick={() => execEdit('paste')}>
                  <span>{t('menu.paste')}</span>
                  <span className="menu-shortcut">Ctrl+V</span>
                </button>
                <button type="button" className="menu-item" onClick={() => execEdit('paste')}>
                  <span>{t('menu.pasteAndMatchStyle')}</span>
                  <span className="menu-shortcut">Ctrl+Shift+V</span>
                </button>
                <button type="button" className="menu-item" onClick={() => execEdit('delete')}>
                  <span>{t('menu.delete')}</span>
                </button>
                <div className="menu-separator" />
                <button type="button" className="menu-item" onClick={() => execEdit('selectAll')}>
                  <span>{t('menu.selectAll')}</span>
                  <span className="menu-shortcut">Ctrl+A</span>
                </button>
              </>
            )}

            {openMenu === 'view' && (
              <>
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    setOpenMenu(null);
                    void window.qoder.window.reload();
                  }}
                >
                  <span>{t('menu.reload')}</span>
                  <span className="menu-shortcut">Ctrl+R</span>
                </button>
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    setOpenMenu(null);
                    void window.qoder.window.forceReload();
                  }}
                >
                  <span>{t('menu.forceReload')}</span>
                  <span className="menu-shortcut">Ctrl+Shift+R</span>
                </button>
                <div className="menu-separator" />
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    setOpenMenu(null);
                    void window.qoder.window.setZoom('reset');
                  }}
                >
                  <span>{t('menu.actualSize')}</span>
                  <span className="menu-shortcut">Ctrl+0</span>
                </button>
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    setOpenMenu(null);
                    void window.qoder.window.setZoom('in');
                  }}
                >
                  <span>{t('menu.zoomIn')}</span>
                  <span className="menu-shortcut">Ctrl+=</span>
                </button>
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    setOpenMenu(null);
                    void window.qoder.window.setZoom('out');
                  }}
                >
                  <span>{t('menu.zoomOut')}</span>
                  <span className="menu-shortcut">Ctrl+-</span>
                </button>
                <div className="menu-separator" />
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    setOpenMenu(null);
                    void window.qoder.window.toggleFullscreen();
                  }}
                >
                  <span>{t('menu.toggleFullScreen')}</span>
                  <span className="menu-shortcut">F11</span>
                </button>
              </>
            )}

            {openMenu === 'help' && (
              <>
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    setOpenMenu(null);
                    void window.qoder.app.openDataDir();
                  }}
                >
                  <span>{t('settings.general.openFolder')}</span>
                </button>
                <div className="menu-separator" />
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    setOpenMenu(null);
                    onOpenAbout?.();
                  }}
                >
                  <span>{t('menu.about')}</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <TitleBarStatusPill />
        <NotificationCenter />
        {rightSlot && <div className="titlebar-interactive">{rightSlot}</div>}
        <div className="window-controls titlebar-interactive">
          <button
            type="button"
            className="window-ctrl-btn"
            aria-label="Minimize"
            onClick={() => void window.qoder.window.minimize()}
          >
            <Minus size={14} />
          </button>
          <button
            type="button"
            className="window-ctrl-btn"
            aria-label={isMaximized ? 'Restore' : 'Maximize'}
            onClick={() => void window.qoder.window.toggleMaximize()}
          >
            {isMaximized ? <Copy size={12} /> : <Square size={12} />}
          </button>
          <button
            type="button"
            className="window-ctrl-btn close"
            aria-label="Close"
            onClick={() => void window.qoder.window.close()}
          >
            <X size={15} />
          </button>
        </div>
      </div>
    </header>
  );
};
