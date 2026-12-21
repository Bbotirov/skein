import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FolderOpen, Info, Keyboard, Settings2 } from 'lucide-react';
import { useAppStore } from '../store/appStore';
import { Menu, MenuItem } from './ui/Menu';

export function HelpButton() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const navigate = useAppStore((s) => s.navigate);

  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <div className="help-anchor">
      <button
        ref={triggerRef}
        type="button"
        className="help-btn"
        data-testid="help-button"
        aria-label={t('s28.a11y.floatingHelp')}
        title={t('s28.a11y.floatingHelp')}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        ?
      </button>

      {open && (
        <Menu
          open
          onClose={() => setOpen(false)}
          label={t('s28.a11y.floatingHelp')}
          anchorRef={triggerRef}
          returnFocusRef={triggerRef}
          className="help-menu"
        >
          <MenuItem
            icon={<Keyboard size={14} aria-hidden="true" />}
            shortcut="?"
            onSelect={run(() => setOpenModal('shortcutsHelp'))}
          >
            {t('shortcutsHelp.title')}
          </MenuItem>
          <MenuItem
            icon={<Settings2 size={14} aria-hidden="true" />}
            onSelect={run(() => navigate('settings', { settingsTab: 'keyboardShortcuts' }))}
          >
            {t('settings.pages.keyboardShortcuts')}
          </MenuItem>
          <MenuItem
            icon={<FolderOpen size={14} aria-hidden="true" />}
            onSelect={run(() => void window.qoder.app.openDataDir())}
          >
            {t('settings.general.openFolder')}
          </MenuItem>
          <div className="menu-separator" role="separator" />
          <MenuItem icon={<Info size={14} aria-hidden="true" />} onSelect={run(() => setOpenModal('about'))}>
            {t('menu.about')}
          </MenuItem>
        </Menu>
      )}
    </div>
  );
}
