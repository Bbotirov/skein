import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Bug,
  FlaskConical,
  GitBranch,
  Globe,
  Hammer,
  Package,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  Settings2,
  Sparkles,
  SquareTerminal,
  Trash2,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { ACTION_ICONS, ACTION_COMMAND_MAX, ACTION_NAME_MAX, terminalInput, type ActionIcon, type WorkspaceAction } from '../../shared/actions';
import type { TaskItem } from '../store/sessionStore';
import { useSessionStore } from '../store/sessionStore';
import { useAppStore } from '../store/appStore';
import { useTerminalStore } from '../store/terminalStore';

export const ACTION_ICON_COMPONENTS: Record<ActionIcon, LucideIcon> = {
  play: Play,
  hammer: Hammer,
  flask: FlaskConical,
  rocket: Rocket,
  bug: Bug,
  terminal: SquareTerminal,
  package: Package,
  refresh: RefreshCw,
  trash: Trash2,
  sparkles: Sparkles,
  branch: GitBranch,
  globe: Globe,
};

type Draft = { id?: string; name: string; icon: ActionIcon; command: string };
const EMPTY_DRAFT: Draft = { name: '', icon: 'play', command: '' };

/** Lightning button in the task header: runs and edits this workspace's one-click Actions. */
export function WorkspaceActions({ task }: { task: TaskItem }) {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const setTerminalPanel = useAppStore((s) => s.setTerminalPanel);
  const workspacePath = useSessionStore((s) => s.workspaces.find((w) => w.id === task.workspaceId)?.path ?? task.cwd);
  const [actions, setActions] = useState<WorkspaceAction[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const reload = useCallback(async () => {
    if (!workspacePath) return;
    setActions(await window.qoder.actions.list(workspacePath));
  }, [workspacePath]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (!menuOpen) return;
    const down = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', down);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key);
    };
  }, [menuOpen]);

  const run = async (action: WorkspaceAction) => {
    setMenuOpen(false);
    try {
      const info = await window.qoder.terminal.create({ cwd: task.cwd, cols: 100, rows: 24 });
      useTerminalStore.getState().addTab({ ...info, title: action.name });
      setTerminalPanel('open');
      await window.qoder.terminal.write(info.id, terminalInput(action.command));
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const persist = async (next: WorkspaceAction[]) => {
    try {
      setActions(await window.qoder.actions.save(workspacePath, next));
      setError(null);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err));
      return false;
    }
  };

  const saveDraft = async () => {
    if (!draft) return;
    const item = { id: draft.id ?? '', name: draft.name, icon: draft.icon, command: draft.command };
    const next = draft.id ? actions.map((a) => (a.id === draft.id ? item : a)) : [...actions, item];
    if (await persist(next)) setDraft(null);
  };

  const closeEditor = () => {
    setEditorOpen(false);
    setDraft(null);
    setError(null);
  };

  return (
    <div ref={wrapRef} style={{ position: 'relative' }}>
      <button
        type="button"
        className="titlebar-icon-btn"
        data-testid="task-actions-btn"
        title={t('actions.tooltip')}
        aria-label={t('actions.tooltip')}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => {
          void reload();
          setMenuOpen((v) => !v);
        }}
      >
        <Zap size={15} />
      </button>
      {menuOpen && (
        <div className="menu-popup" role="menu" data-testid="actions-menu" style={{ position: 'absolute', right: 0, top: 32, minWidth: 240, zIndex: 120 }}>
          {actions.length === 0 && (
            <div data-testid="actions-empty" style={{ padding: '8px 10px', fontSize: 12, color: 'var(--text-muted)', maxWidth: 260 }}>
              {t('actions.empty')}
            </div>
          )}
          {actions.map((a) => {
            const Icon = ACTION_ICON_COMPONENTS[a.icon];
            return (
              <button key={a.id} type="button" role="menuitem" className="menu-item" data-testid="actions-run" data-action-id={a.id} title={a.command} onClick={() => void run(a)}>
                <span className="menu-item-left">
                  <Icon size={14} />
                  <span>{a.name}</span>
                </span>
              </button>
            );
          })}
          <div style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 0' }} />
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            data-testid="actions-configure"
            onClick={() => {
              setMenuOpen(false);
              setEditorOpen(true);
              if (actions.length === 0) setDraft({ ...EMPTY_DRAFT });
            }}
          >
            <span className="menu-item-left">
              <Settings2 size={14} />
              <span>{t('actions.configure')}</span>
            </span>
          </button>
        </div>
      )}
      {editorOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeEditor();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') closeEditor();
          }}
        >
          <div className="modal-card" role="dialog" aria-label={t('actions.title')} data-testid="actions-dialog" style={{ width: 520 }}>
            <div style={{ fontWeight: 600, fontSize: 14 }}>{t('actions.title')}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', margin: '4px 0 12px', wordBreak: 'break-all' }}>{t('actions.subtitle', { path: workspacePath })}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 220, overflowY: 'auto' }}>
              {actions.map((a) => {
                const Icon = ACTION_ICON_COMPONENTS[a.icon];
                return (
                  <div key={a.id} className="actions-row" data-testid="actions-row" data-action-id={a.id}>
                    <Icon size={14} />
                    <span style={{ fontWeight: 500 }}>{a.name}</span>
                    <code style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text-muted)' }}>{a.command}</code>
                    <button type="button" className="titlebar-icon-btn" data-testid="actions-edit" aria-label={t('actions.edit')} title={t('actions.edit')} onClick={() => setDraft({ ...a })}>
                      <Pencil size={13} />
                    </button>
                    <button
                      type="button"
                      className="titlebar-icon-btn"
                      data-testid="actions-delete"
                      aria-label={t('actions.delete')}
                      title={t('actions.delete')}
                      onClick={() => void persist(actions.filter((x) => x.id !== a.id))}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
            {draft ? (
              <div className="actions-form" data-testid="actions-form">
                <label className="actions-field">
                  <span>{t('actions.name')}</span>
                  <input
                    className="qv-input"
                    data-testid="actions-name"
                    autoFocus
                    maxLength={ACTION_NAME_MAX}
                    value={draft.name}
                    placeholder={t('actions.namePlaceholder')}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  />
                </label>
                <div className="actions-field">
                  <span>{t('actions.icon')}</span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }} role="radiogroup" aria-label={t('actions.icon')}>
                    {ACTION_ICONS.map((icon) => {
                      const Icon = ACTION_ICON_COMPONENTS[icon];
                      return (
                        <button
                          key={icon}
                          type="button"
                          role="radio"
                          aria-checked={draft.icon === icon}
                          aria-label={icon}
                          title={icon}
                          className="actions-icon-btn"
                          data-testid={`actions-icon-${icon}`}
                          data-active={draft.icon === icon ? 'true' : 'false'}
                          onClick={() => setDraft({ ...draft, icon })}
                        >
                          <Icon size={14} />
                        </button>
                      );
                    })}
                  </div>
                </div>
                <label className="actions-field">
                  <span>{t('actions.command')}</span>
                  <textarea
                    className="qv-input"
                    data-testid="actions-command"
                    rows={3}
                    maxLength={ACTION_COMMAND_MAX}
                    value={draft.command}
                    placeholder="npm test"
                    style={{ fontFamily: 'var(--font-mono, monospace)', height: 'auto', padding: 8 }}
                    onChange={(e) => setDraft({ ...draft, command: e.target.value })}
                  />
                </label>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('actions.runsIn')}</div>
                {error && (
                  <div data-testid="actions-error" role="alert" style={{ fontSize: 12, color: 'var(--danger-soft)' }}>
                    {error}
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button type="button" className="qv-btn" data-testid="actions-form-cancel" onClick={() => { setDraft(null); setError(null); }}>
                    {t('common.cancel')}
                  </button>
                  <button type="button" className="qv-btn qv-btn-primary" data-testid="actions-save" onClick={() => void saveDraft()}>
                    {t('common.save')}
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 12 }}>
                <button type="button" className="qv-btn" data-testid="actions-add" onClick={() => setDraft({ ...EMPTY_DRAFT })}>
                  <Plus size={13} /> {t('actions.add')}
                </button>
                <button type="button" className="qv-btn" data-testid="actions-dialog-close" onClick={closeEditor}>
                  {t('actions.done')}
                </button>
              </div>
            )}
            {!draft && error && (
              <div data-testid="actions-error" role="alert" style={{ fontSize: 12, color: 'var(--danger-soft)', marginTop: 8 }}>
                {error}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
