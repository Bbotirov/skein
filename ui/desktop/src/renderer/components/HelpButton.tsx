import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Keyboard, FolderOpen, Info } from 'lucide-react';
import { useAppStore } from '../store/appStore';

export const HelpButton: React.FC = () => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const navigate = useAppStore((s) => s.navigate);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);

  return (
    <div ref={ref}>
      <button
        type="button"
        className="help-fab"
        aria-label={t('s28.a11y.floatingHelp')}
        title={t('s28.a11y.floatingHelp')}
        onClick={() => setOpen((v) => !v)}
      >
        ?
      </button>

      {open && (
        <div className="menu-popup" style={{ right: 16, bottom: 52, minWidth: 215 }}>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setOpen(false);
              setOpenModal('shortcutsHelp');
            }}
          >
            <span className="menu-item-left">
              <Keyboard size={14} />
              <span>{t('shortcutsHelp.title')}</span>
            </span>
            <kbd className="palette-kbd">?</kbd>
          </button>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setOpen(false);
              navigate('settings', { settingsTab: 'keyboardShortcuts' });
            }}
          >
            <span className="menu-item-left">
              <Keyboard size={14} />
              <span>{t('settings.pages.keyboardShortcuts')}</span>
            </span>
          </button>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setOpen(false);
              void window.qoder.app.openDataDir();
            }}
          >
            <span className="menu-item-left">
              <FolderOpen size={14} />
              <span>{t('settings.general.openFolder')}</span>
            </span>
          </button>
          <div className="menu-separator" />
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setOpen(false);
              setOpenModal('about');
            }}
          >
            <span className="menu-item-left">
              <Info size={14} />
              <span>{t('menu.about')}</span>
            </span>
          </button>
        </div>
      )}
    </div>
  );
};
