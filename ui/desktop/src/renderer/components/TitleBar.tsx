import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ArrowRight, Menu as MenuIcon, Minus, PanelLeft, Square, Copy, X } from 'lucide-react';
import { useAppStore } from '../store/appStore';
import { useSettingsStore } from '../store/settingsStore';
import { DEFAULT_SHORTCUTS } from '../settings/VoiceAndAttentionPanels';
import { Menu, MenuItem } from './ui/Menu';
import { TitleBarStatusPill } from './TitleBarStatusPill';
import { NotificationCenter } from './NotificationCenter';

type MenuKey = 'file' | 'edit' | 'view' | 'help' | null;

const SHORTCUT_DEFAULTS = new Map(DEFAULT_SHORTCUTS.map((d) => [d.id, d.defaultCombo]));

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
  const shortcutOverrides = useSettingsStore((s) => s.settings.shortcuts ?? {});
  const compactMenu = windowWidth < 760;
  const [openMenu, setOpenMenu] = useState<MenuKey | 'compact'>(null);
  const [menuPos, setMenuPos] = useState<{ left: number; top: number }>({ left: 80, top: 36 });
  const [isMaximized, setIsMaximized] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    void window.qoder.window.isMaximized().then(setIsMaximized).catch(() => undefined);
    const unsub = window.qoder.window.onStateChanged((st) => {
      setIsMaximized(st.isMaximized);
    });
    return unsub;
  }, []);

  const shortcutFor = (id: string, fallback: string): string => {
    return shortcutOverrides[id] || SHORTCUT_DEFAULTS.get(id) || fallback;
  };

  const toggleMenu = (key: Exclude<MenuKey, null> | 'compact', el: HTMLButtonElement) => {
    triggerRef.current = el;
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

  const pasteAndMatchStyle = () => {
    setOpenMenu(null);
    window.qoder.edit.pasteAndMatchStyle();
  };

  const closeMenu = () => setOpenMenu(null);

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
          <PanelLeft size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="titlebar-icon-btn"
          title={t('nav.back')}
          aria-label={t('nav.back')}
          disabled={!canGoBack}
          onClick={onBack}
        >
          <ArrowLeft size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="titlebar-icon-btn"
          title={t('nav.forward')}
          aria-label={t('nav.forward')}
          disabled={!canGoForward}
          onClick={onForward}
        >
          <ArrowRight size={15} aria-hidden="true" />
        </button>

        {!hideMenuBar && !compactMenu && (
          <nav className="menubar" aria-label={t('s28.a11y.appMenu')}>
            {(['file', 'edit', 'view', 'help'] as const).map((key) => (
              <button
                key={key}
                type="button"
                className="menubar-btn"
                data-menu={key}
                aria-haspopup="menu"
                aria-expanded={openMenu === key}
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
            ref={triggerRef}
            type="button"
            className="titlebar-icon-btn"
            data-testid="titlebar-compact-menu"
            data-open={openMenu === 'compact'}
            title={t('s28.a11y.appMenu')}
            aria-label={t('s28.a11y.appMenu')}
            aria-haspopup="menu"
            aria-expanded={openMenu === 'compact'}
            onClick={(e) => toggleMenu('compact', e.currentTarget)}
          >
            <MenuIcon size={15} aria-hidden="true" />
          </button>
        )}

        {!hideMenuBar && openMenu && (
          <Menu
            key={openMenu}
            open
            onClose={closeMenu}
            label={t('s28.a11y.appMenu')}
            anchorRef={menuContainerRef}
            returnFocusRef={triggerRef}
            className="titlebar-menu"
            style={{ left: menuPos.left, top: menuPos.top }}
          >
            {compactMenu && openMenu !== 'compact' && (
              <>
                <MenuItem data-testid="titlebar-compact-back" icon={<ArrowLeft size={14} aria-hidden="true" />} onSelect={() => setOpenMenu('compact')}>
                  {t('s28.menu.back')}
                </MenuItem>
                <div className="menu-separator" role="separator" />
              </>
            )}
            {openMenu === 'compact' && (
              <>
                {(['file', 'edit', 'view', 'help'] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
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
                <MenuItem
                  shortcut={shortcutFor('task.new', 'Ctrl+N')}
                  onSelect={() => {
                    setOpenMenu(null);
                    onNewTask?.();
                  }}
                >
                  {t('menu.newTask')}
                </MenuItem>
                <MenuItem
                  shortcut={shortcutFor('nav.settings', 'Ctrl+,')}
                  onSelect={() => {
                    setOpenMenu(null);
                    onOpenSettings?.();
                  }}
                >
                  {t('menu.settings')}
                </MenuItem>
                {canExportSession && (
                  <MenuItem
                    onSelect={() => {
                      setOpenMenu(null);
                      onExportMarkdown?.();
                    }}
                  >
                    {t('s28.menu.exportSession')}
                  </MenuItem>
                )}
                <div className="menu-separator" role="separator" />
                <MenuItem
                  shortcut={shortcutFor('system.close', 'Ctrl+W')}
                  onSelect={() => {
                    setOpenMenu(null);
                    void window.qoder.window.close();
                  }}
                >
                  {t('menu.closeWindow')}
                </MenuItem>
              </>
            )}

            {openMenu === 'edit' && (
              <>
                <MenuItem shortcut="Ctrl+Z" onSelect={() => execEdit('undo')}>{t('menu.undo')}</MenuItem>
                <MenuItem shortcut="Ctrl+Y" onSelect={() => execEdit('redo')}>{t('menu.redo')}</MenuItem>
                <div className="menu-separator" role="separator" />
                <MenuItem shortcut="Ctrl+X" onSelect={() => execEdit('cut')}>{t('menu.cut')}</MenuItem>
                <MenuItem shortcut="Ctrl+C" onSelect={() => execEdit('copy')}>{t('menu.copy')}</MenuItem>
                <MenuItem shortcut="Ctrl+V" onSelect={() => execEdit('paste')}>{t('menu.paste')}</MenuItem>
                <MenuItem shortcut="Ctrl+Shift+V" onSelect={pasteAndMatchStyle}>{t('menu.pasteAndMatchStyle')}</MenuItem>
                <MenuItem onSelect={() => execEdit('delete')}>{t('menu.delete')}</MenuItem>
                <div className="menu-separator" role="separator" />
                <MenuItem shortcut="Ctrl+A" onSelect={() => execEdit('selectAll')}>{t('menu.selectAll')}</MenuItem>
              </>
            )}

            {openMenu === 'view' && (
              <>
                <MenuItem
                  shortcut="Ctrl+R"
                  onSelect={() => {
                    setOpenMenu(null);
                    void window.qoder.window.reload();
                  }}
                >
                  {t('menu.reload')}
                </MenuItem>
                <MenuItem
                  shortcut="Ctrl+Shift+R"
                  onSelect={() => {
                    setOpenMenu(null);
                    void window.qoder.window.forceReload();
                  }}
                >
                  {t('menu.forceReload')}
                </MenuItem>
                <div className="menu-separator" role="separator" />
                <MenuItem
                  shortcut="Ctrl+0"
                  onSelect={() => {
                    setOpenMenu(null);
                    void window.qoder.window.setZoom('reset');
                  }}
                >
                  {t('menu.actualSize')}
                </MenuItem>
                <MenuItem
                  shortcut="Ctrl+="
                  onSelect={() => {
                    setOpenMenu(null);
                    void window.qoder.window.setZoom('in');
                  }}
                >
                  {t('menu.zoomIn')}
                </MenuItem>
                <MenuItem
                  shortcut="Ctrl+-"
                  onSelect={() => {
                    setOpenMenu(null);
                    void window.qoder.window.setZoom('out');
                  }}
                >
                  {t('menu.zoomOut')}
                </MenuItem>
                <div className="menu-separator" role="separator" />
                <MenuItem
                  shortcut="F11"
                  onSelect={() => {
                    setOpenMenu(null);
                    void window.qoder.window.toggleFullscreen();
                  }}
                >
                  {t('menu.toggleFullScreen')}
                </MenuItem>
              </>
            )}

            {openMenu === 'help' && (
              <>
                <MenuItem
                  onSelect={() => {
                    setOpenMenu(null);
                    void window.qoder.app.openDataDir();
                  }}
                >
                  {t('settings.general.openFolder')}
                </MenuItem>
                <div className="menu-separator" role="separator" />
                <MenuItem
                  onSelect={() => {
                    setOpenMenu(null);
                    onOpenAbout?.();
                  }}
                >
                  {t('menu.about')}
                </MenuItem>
              </>
            )}
          </Menu>
        )}
      </div>

      <div className="titlebar-right">
        <TitleBarStatusPill />
        <NotificationCenter />
        {rightSlot && <div className="titlebar-interactive">{rightSlot}</div>}
        <div className="window-controls titlebar-interactive">
          <button
            type="button"
            className="window-ctrl-btn"
            aria-label={t('s28.a11y.minimize')}
            title={t('s28.a11y.minimize')}
            onClick={() => void window.qoder.window.minimize()}
          >
            <Minus size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="window-ctrl-btn"
            aria-label={isMaximized ? t('s28.a11y.restore') : t('s28.a11y.maximize')}
            title={isMaximized ? t('s28.a11y.restore') : t('s28.a11y.maximize')}
            onClick={() => void window.qoder.window.toggleMaximize()}
          >
            {isMaximized ? <Copy size={12} aria-hidden="true" /> : <Square size={12} aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="window-ctrl-btn close"
            aria-label={t('s28.a11y.closeWindow')}
            title={t('s28.a11y.closeWindow')}
            onClick={() => void window.qoder.window.close()}
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
};
