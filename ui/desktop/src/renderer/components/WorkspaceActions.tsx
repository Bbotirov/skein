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
import { Menu, MenuItem } from './ui/Menu';
import { ModalShell } from './ui/Modal';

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
  const triggerRef = useRef<HTMLButtonElement>(null);

  const reload = useCallback(async () => {
    if (!workspacePath) return;
    setActions(await window.qoder.actions.list(workspacePath));
  }, [workspacePath]);

  useEffect(() => {
    void reload();
  }, [reload]);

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

  const openEditor = () => {
    setMenuOpen(false);
    setEditorOpen(true);
    if (actions.length === 0) setDraft({ ...EMPTY_DRAFT });
  };

  return (
    <div className="actions-wrap">
      <button
        ref={triggerRef}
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
        <Zap size={15} aria-hidden="true" />
      </button>
      {menuOpen && (
        <Menu open onClose={() => setMenuOpen(false)} label={t('actions.tooltip')} anchorRef={triggerRef} returnFocusRef={triggerRef} className="actions-menu" data-testid="actions-menu">
          {actions.length === 0 && (
            <div className="s28-menu-empty actions-empty" data-testid="actions-empty">
              {t('actions.empty')}
            </div>
          )}
          {actions.map((a) => {
            const Icon = ACTION_ICON_COMPONENTS[a.icon];
            return (
              <MenuItem key={a.id} icon={<Icon size={14} aria-hidden="true" />} data-testid="actions-run" data-action-id={a.id} title={a.command} onSelect={() => void run(a)}>
                {a.name}
              </MenuItem>
            );
          })}
          <div className="s28-menu-sep" role="separator" />
          <MenuItem icon={<Settings2 size={14} aria-hidden="true" />} data-testid="actions-configure" onSelect={openEditor}>
            {t('actions.configure')}
          </MenuItem>
        </Menu>
      )}
      {editorOpen && (
        <ModalShell className="modal-card actions-dialog" data-testid="actions-dialog" label={t('actions.title')} onClose={closeEditor}>
          <div className="actions-dialog-head">
            <h2 className="actions-dialog-title">{t('actions.title')}</h2>
            <div className="actions-dialog-sub">{t('actions.subtitle', { path: workspacePath })}</div>
          </div>
          <div className="actions-list">
            {actions.map((a) => {
              const Icon = ACTION_ICON_COMPONENTS[a.icon];
              return (
                <div key={a.id} className="actions-row" data-testid="actions-row" data-action-id={a.id}>
                  <Icon size={14} aria-hidden="true" />
                  <span className="actions-row-name">{a.name}</span>
                  <code className="actions-row-command">{a.command}</code>
                  <button type="button" className="titlebar-icon-btn" data-testid="actions-edit" aria-label={t('actions.edit')} title={t('actions.edit')} onClick={() => setDraft({ ...a })}>
                    <Pencil size={13} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="titlebar-icon-btn"
                    data-testid="actions-delete"
                    aria-label={t('actions.delete')}
                    title={t('actions.delete')}
                    onClick={() => void persist(actions.filter((x) => x.id !== a.id))}
                  >
                    <Trash2 size={13} aria-hidden="true" />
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
                <div className="actions-icon-row" role="radiogroup" aria-label={t('actions.icon')}>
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
                        <Icon size={14} aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              </div>
              <label className="actions-field">
                <span>{t('actions.command')}</span>
                <textarea
                  className="qv-input actions-command-input"
                  data-testid="actions-command"
                  rows={3}
                  maxLength={ACTION_COMMAND_MAX}
                  value={draft.command}
                  placeholder="npm test"
                  onChange={(e) => setDraft({ ...draft, command: e.target.value })}
                />
              </label>
              <div className="actions-note">{t('actions.runsIn')}</div>
              {error && (
                <div className="actions-error" data-testid="actions-error" role="alert">
                  {error}
                </div>
              )}
              <div className="actions-form-actions">
                <button type="button" className="qv-btn" data-testid="actions-form-cancel" onClick={() => { setDraft(null); setError(null); }}>
                  {t('common.cancel')}
                </button>
                <button type="button" className="qv-btn qv-btn-primary" data-testid="actions-save" onClick={() => void saveDraft()}>
                  {t('common.save')}
                </button>
              </div>
            </div>
          ) : (
            <div className="actions-dialog-actions">
              <button type="button" className="qv-btn" data-testid="actions-add" onClick={() => setDraft({ ...EMPTY_DRAFT })}>
                <Plus size={13} aria-hidden="true" /> {t('actions.add')}
              </button>
              <button type="button" className="qv-btn" data-testid="actions-dialog-close" onClick={closeEditor}>
                {t('actions.done')}
              </button>
            </div>
          )}
          {!draft && error && (
            <div className="actions-error" data-testid="actions-error" role="alert">
              {error}
            </div>
          )}
        </ModalShell>
      )}
    </div>
  );
}
