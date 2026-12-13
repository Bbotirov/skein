import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, FolderOpen, Pencil, Trash2 } from 'lucide-react';
import type { WorkspaceItem } from '../store/sessionStore';
import { WORKSPACE_COLORS } from './workspaceColors';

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
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"]') ?? []);
      if (items.length === 0) return;
      e.preventDefault();
      const at = items.indexOf(document.activeElement as HTMLElement);
      const next = at < 0 ? 0 : (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next].focus();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [onClose]);

  const act = (fn: () => void | Promise<void>) => () => {
    onClose();
    void fn();
  };

  return (
    <div
      ref={ref}
      className="menu-popup"
      role="menu"
      aria-label={t('s25.workspaces.menu')}
      data-testid="workspace-menu"
      style={{ left: Math.min(position.left, window.innerWidth - 230), top: position.top, minWidth: 210 }}
    >
      <button type="button" role="menuitem" className="menu-item" data-testid="workspace-menu-rename" onClick={act(onRename)}>
        <span className="menu-item-left">
          <Pencil size={14} />
          <span>{t('s25.workspaces.rename')}</span>
        </span>
        <span style={{ fontSize: 11, color: 'var(--text-faint)' }}>F2</span>
      </button>
      <button type="button" role="menuitem" className="menu-item" data-testid="workspace-menu-reveal" onClick={act(onReveal)}>
        <span className="menu-item-left">
          <FolderOpen size={14} />
          <span>{t('s25.workspaces.reveal')}</span>
        </span>
      </button>
      <div style={{ padding: '6px 10px 4px', fontSize: 11, color: 'var(--text-muted)' }}>{t('s25.workspaces.color')}</div>
      <div role="group" aria-label={t('s25.workspaces.color')} style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 18px)', gap: 6, padding: '0 10px 8px' }}>
        {WORKSPACE_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            role="menuitemradio"
            aria-checked={ws.color === c}
            aria-label={c}
            data-testid={`workspace-color-${c.slice(1)}`}
            onClick={act(() => onColor(c))}
            style={{ width: 18, height: 18, borderRadius: 9999, background: c, border: '1px solid var(--border-default)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', padding: 0 }}
          >
            {ws.color === c && <Check size={11} color="#111" />}
          </button>
        ))}
      </div>
      <button type="button" role="menuitem" className="menu-item" data-testid="workspace-menu-remove" style={{ color: 'var(--danger, #e5484d)' }} onClick={act(onRemove)}>
        <span className="menu-item-left">
          <Trash2 size={14} />
          <span>{t('s25.workspaces.remove')}</span>
        </span>
      </button>
    </div>
  );
}
