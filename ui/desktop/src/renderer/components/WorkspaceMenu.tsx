import { useTranslation } from 'react-i18next';
import { Check, FolderOpen, Pencil, Trash2 } from 'lucide-react';
import type { WorkspaceItem } from '../store/sessionStore';
import { WORKSPACE_COLORS } from './workspaceColors';
import { Menu, MenuItem } from './ui/Menu';

type Props = {
  ws: WorkspaceItem;
  position: { left: number; top: number };
  onClose: () => void;
  onRename: () => void;
  onColor: (color: string) => void;
  onReveal: () => void;
  onRemove: () => void | Promise<void>;
};

/** S25-J: workspace CRUD from the sidebar — rename, color, show in Explorer, remove from the list. */
export function WorkspaceMenu({ ws, position, onClose, onRename, onColor, onReveal, onRemove }: Props) {
  const { t } = useTranslation();

  const act = (fn: () => void | Promise<void>) => () => {
    onClose();
    void fn();
  };

  return (
    <Menu
      open
      onClose={onClose}
      label={t('s25.workspaces.menu')}
      className="workspace-menu"
      data-testid="workspace-menu"
      style={{ left: Math.min(position.left, window.innerWidth - 280), top: position.top, minWidth: 248 }}
    >
      <MenuItem
        icon={<Pencil size={14} aria-hidden="true" />}
        shortcut="F2"
        data-testid="workspace-menu-rename"
        onSelect={act(onRename)}
      >
        {t('s25.workspaces.rename')}
      </MenuItem>
      <MenuItem
        icon={<FolderOpen size={14} aria-hidden="true" />}
        data-testid="workspace-menu-reveal"
        onSelect={act(onReveal)}
      >
        {t('s25.workspaces.reveal')}
      </MenuItem>
      <div className="s28-group-title workspace-menu-label">{t('s25.workspaces.color')}</div>
      <div role="group" aria-label={t('s25.workspaces.color')} className="workspace-color-grid">
        {WORKSPACE_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            role="menuitemradio"
            tabIndex={-1}
            aria-checked={ws.color === c}
            aria-label={c}
            data-testid={`workspace-color-${c.slice(1)}`}
            onClick={act(() => onColor(c))}
            className="workspace-color-btn"
            style={{ background: c }}
          >
            {ws.color === c && <Check size={11} aria-hidden="true" />}
          </button>
        ))}
      </div>
      <MenuItem
        icon={<Trash2 size={14} aria-hidden="true" />}
        className="danger workspace-menu-remove"
        data-testid="workspace-menu-remove"
        onSelect={act(onRemove)}
      >
        {t('s25.workspaces.remove')}
      </MenuItem>
    </Menu>
  );
}
