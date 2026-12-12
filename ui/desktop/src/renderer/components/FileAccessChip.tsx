import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, FolderLock, FolderOpen, ShieldAlert } from 'lucide-react';
import type { TaskItem } from '../store/sessionStore';
import { useSessionStore } from '../store/sessionStore';
import { useAppStore } from '../store/appStore';

type Mode = 'workspace' | 'all';

/** Header chip: per-task file access ("Workspace only" / "All files") with a one-time risk note. */
export function FileAccessChip({ task }: { task: TaskItem }) {
  const { t } = useTranslation();
  const setTaskFileAccess = useSessionStore((s) => s.setTaskFileAccess);
  const pushToast = useAppStore((s) => s.pushToast);
  const [open, setOpen] = useState(false);
  const [riskOpen, setRiskOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const mode: Mode = task.fileAccess === 'all' ? 'all' : 'workspace';
  const [enforcement, setEnforcement] = useState<'app' | 'hooks'>('app');

  useEffect(() => {
    if (!open) return;
    let alive = true;
    window.qoder.hooks
      .snapshot(task.cwd)
      .then((snap) => {
        if (alive) setEnforcement(snap.unavailableReason ? 'app' : 'hooks');
      })
      .catch(() => {
        if (alive) setEnforcement('app');
      });
    return () => {
      alive = false;
    };
  }, [open, task.cwd]);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', down);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key);
    };
  }, [open]);

  const apply = async (next: Mode, acknowledge?: boolean) => {
    try {
      await setTaskFileAccess(task.id, next, acknowledge);
      pushToast(next === 'all' ? t('fileAccess.switchedAll') : t('fileAccess.switchedWorkspace'), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const choose = async (next: Mode) => {
    setOpen(false);
    if (next === mode) return;
    if (next === 'all' && !(await window.qoder.sessions.fileAccessAcknowledged())) {
      setRiskOpen(true);
      return;
    }
    await apply(next);
  };

  const tooltip = mode === 'all' ? t('fileAccess.tooltipAll', { cwd: task.cwd }) : t('fileAccess.tooltipWorkspace', { cwd: task.cwd });

  return (
    <div ref={wrapRef} style={{ position: 'relative' }}>
      <button
        type="button"
        className="header-mode-chip"
        data-testid="file-access-chip"
        data-mode={mode}
        data-active={mode === 'all' ? 'true' : 'false'}
        title={tooltip}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {mode === 'all' ? <FolderOpen size={12} /> : <FolderLock size={12} />}
        {mode === 'all' ? t('fileAccess.chipAll') : t('fileAccess.chipWorkspace')}
      </button>
      {open && (
        <div className="menu-popup" role="menu" data-testid="file-access-menu" style={{ position: 'absolute', right: 0, top: 30, minWidth: 280, zIndex: 120 }}>
          {(['workspace', 'all'] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="menuitemradio"
              aria-checked={mode === m}
              className="menu-item"
              data-testid={`file-access-option-${m}`}
              onClick={() => void choose(m)}
            >
              <span className="menu-item-left" style={{ alignItems: 'flex-start' }}>
                {m === 'all' ? <FolderOpen size={14} /> : <FolderLock size={14} />}
                <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span>{m === 'all' ? t('fileAccess.optionAll') : t('fileAccess.optionWorkspace')}</span>
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted)', whiteSpace: 'normal' }}>
                    {m === 'all' ? t('fileAccess.optionAllHint') : t('fileAccess.optionWorkspaceHint')}
                  </span>
                </span>
              </span>
              {mode === m && <Check size={13} />}
            </button>
          ))}
          <div
            className="qv-policy-status"
            data-testid="file-access-policy-status"
            data-enforcement={enforcement}
            role="note"
          >
            {enforcement === 'hooks' ? t('s24.policy.enforcedHooks') : t('s24.policy.enforcedApp')}
          </div>
        </div>
      )}
      {riskOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setRiskOpen(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setRiskOpen(false);
          }}
        >
          <div className="modal-card" role="alertdialog" aria-label={t('fileAccess.riskTitle')} data-testid="file-access-risk" style={{ width: 440 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 14 }}>
              <ShieldAlert size={16} style={{ color: 'var(--warning, var(--accent))' }} />
              {t('fileAccess.riskTitle')}
            </div>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5, margin: '10px 0 6px' }}>{t('fileAccess.riskBody')}</p>
            <p style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.5, margin: '0 0 14px' }}>{t('fileAccess.riskWrites', { cwd: task.cwd })}</p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="qv-btn" data-testid="file-access-risk-cancel" autoFocus onClick={() => setRiskOpen(false)}>
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="qv-btn qv-btn-primary"
                data-testid="file-access-risk-confirm"
                onClick={() => {
                  setRiskOpen(false);
                  void apply('all', true);
                }}
              >
                {t('fileAccess.riskConfirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
