import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { History, RotateCcw, Camera, X, FileDiff } from 'lucide-react';
import type { CheckpointRecord, TurnFileDiff } from '../../../shared/checkpoints';
import { useAppStore } from '../../store/appStore';
import { confirmDialog } from '../ui/ConfirmDialog';
import { LoadingState } from '../ui/LoadingState';
import { Modal } from '../ui/Modal';

function formatTime(iso: string, lang: string): string {
  const d = new Date(iso);
  return d.toLocaleString(lang, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export const CheckpointsModal: React.FC = () => {
  const { t, i18n } = useTranslation();
  const taskId = useAppStore((s) => s.checkpointsTaskId);
  const setTaskId = useAppStore((s) => s.setCheckpointsTaskId);
  const pushToast = useAppStore((s) => s.pushToast);
  const [items, setItems] = useState<CheckpointRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [diffByCp, setDiffByCp] = useState<Record<string, { file: string; diff: TurnFileDiff | null; loading?: boolean }>>({});
  const [gitMissing, setGitMissing] = useState(false);

  useEffect(() => {
    void window.qoder.checkpoints.status?.().then((st) => setGitMissing(!st.available)).catch(() => undefined);
  }, []);

  const reload = useCallback(async () => {
    if (!taskId) return;
    setLoading(true);
    try {
      setItems(await window.qoder.checkpoints.list(taskId));
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [taskId, pushToast]);

  useEffect(() => {
    setExpanded(null);
    void reload();
  }, [reload]);

  if (!taskId) return null;

  const close = () => setTaskId(null);

  const restore = async (cp: CheckpointRecord) => {
    const ok = await confirmDialog({
      title: t('s24.confirm.restoreCheckpointTitle', { label: cp.label }),
      body: t('s24.confirm.restoreCheckpointBody'),
      confirmLabel: t('s24.confirm.actionRestore'),
      danger: true,
    });
    if (!ok) return;
    setBusyId(cp.id);
    try {
      const res = await window.qoder.checkpoints.restore(taskId, cp.id);
      pushToast(
        t('s24.checkpoints.restored', { restored: res.restoredFiles, removed: res.removedFiles ?? 0, label: cp.label, skipped: (res.skippedPatterns ?? []).join(', ') }),
        'success',
      );
      await reload();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const createNow = async () => {
    setBusyId('__create');
    try {
      const cp = await window.qoder.checkpoints.create(taskId);
      pushToast(cp ? t('s24.checkpoints.created', { count: cp.fileCount }) : t('s24.checkpoints.noChanges'));
      await reload();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Modal open onClose={close} label={t('s24.checkpoints.title')} width="lg" testId="checkpoints-modal">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
            <History size={16} /> {t('s24.checkpoints.title')}
          </h2>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="qv-btn"
              data-testid="checkpoints-create"
              disabled={busyId !== null || gitMissing}
              onClick={() => void createNow()}
            >
              <Camera size={14} /> {t('s24.checkpoints.createNow')}
            </button>
            <button type="button" className="titlebar-icon-btn" aria-label={t('s24.checkpoints.close')} onClick={close}>
              <X size={16} />
            </button>
          </div>
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          {t('s24.checkpoints.hint')}
        </div>
        <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {loading && items.length === 0 && (
            <LoadingState testId="checkpoints-loading" label={t('s24.checkpoints.loading')} skeletonLines={3} />
          )}
          {gitMissing && (
            <div role="status" style={{ padding: 16, textAlign: 'center', color: 'var(--danger-soft)' }} data-testid="checkpoints-no-git">
              {t('s25.checkpoints.noGit')}
            </div>
          )}
          {!loading && !gitMissing && items.length === 0 && (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }} data-testid="checkpoints-empty">
              {t('s24.checkpoints.empty')}
            </div>
          )}
          {items.map((cp) => (
            <div
              key={cp.id}
              data-testid="checkpoint-item"
              data-checkpoint-id={cp.id}
              style={{
                background: 'var(--bg-settings-card)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 10,
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 500 }}>{cp.reason}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    {formatTime(cp.createdAt, i18n.language)} · {cp.initial ? t('s24.checkpoints.captured', { count: cp.fileCount }) : t('s24.checkpoints.changed', { count: cp.fileCount })}
                  </div>
                </div>
                <button
                  type="button"
                  className="qv-btn"
                  data-testid="checkpoint-diff-btn"
                  disabled={cp.files.length === 0 || !taskId}
                  onClick={() => {
                    const existing = diffByCp[cp.id];
                    if (existing && !existing.loading) {
                      setDiffByCp((prev) => {
                        const copy = { ...prev };
                        delete copy[cp.id];
                        return copy;
                      });
                      return;
                    }
                    const targetFile = cp.files[0];
                    if (!targetFile || !taskId) return;
                    setDiffByCp((prev) => ({ ...prev, [cp.id]: { file: targetFile, diff: null, loading: true } }));
                    void window.qoder.checkpoints
                      .fileDiff(taskId, targetFile)
                      .then((diff) =>
                        setDiffByCp((prev) => ({ ...prev, [cp.id]: { file: targetFile, diff, loading: false } })),
                      )
                      .catch(() =>
                        setDiffByCp((prev) => ({ ...prev, [cp.id]: { file: targetFile, diff: null, loading: false } })),
                      );
                  }}
                >
                  <FileDiff size={13} /> {t('s26.p2.diffBtn')}
                </button>
                <button
                  type="button"
                  className="qv-btn"
                  onClick={() => setExpanded((v) => (v === cp.id ? null : cp.id))}
                  disabled={cp.files.length === 0}
                >
                  {t('s24.checkpoints.files')}
                </button>
                <button
                  type="button"
                  className="qv-btn qv-btn-accent"
                  data-testid={`checkpoint-restore-${cp.id}`}
                  disabled={busyId !== null}
                  onClick={() => void restore(cp)}
                >
                  <RotateCcw size={13} /> {t('s24.checkpoints.restore')}
                </button>
              </div>
              {expanded === cp.id && (
                <div
                  style={{
                    fontFamily: 'var(--font-mono, monospace)',
                    fontSize: 11.5,
                    color: 'var(--text-secondary)',
                    maxHeight: 160,
                    overflowY: 'auto',
                  }}
                >
                  {cp.files.map((f) => (
                    <div key={f}>{f}</div>
                  ))}
                  {cp.fileCount > cp.files.length && <div>{t('s24.checkpoints.more', { count: cp.fileCount - cp.files.length })}</div>}
                </div>
              )}
              {diffByCp[cp.id] && (
                <pre
                  data-testid="checkpoint-diff-preview"
                  style={{
                    margin: 0,
                    padding: 8,
                    borderRadius: 6,
                    background: 'var(--bg-raised)',
                    border: '1px solid var(--border-subtle)',
                    fontFamily: 'var(--font-mono, monospace)',
                    fontSize: 11,
                    color: 'var(--text-secondary)',
                    maxHeight: 160,
                    overflowY: 'auto',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {diffByCp[cp.id].loading
                    ? <LoadingState compact label={t('s26.p2.loadingDiff')} />
                    : diffByCp[cp.id].diff?.diff || t('s26.p2.noLiveDiff', { file: diffByCp[cp.id].file })}
                </pre>
              )}
            </div>
          ))}
        </div>
    </Modal>
  );
};
