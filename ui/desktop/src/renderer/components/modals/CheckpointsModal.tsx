import React, { useCallback, useEffect, useState } from 'react';
import { History, RotateCcw, Camera, X } from 'lucide-react';
import type { CheckpointRecord } from '../../../shared/checkpoints';
import { useAppStore } from '../../store/appStore';

function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export const CheckpointsModal: React.FC = () => {
  const taskId = useAppStore((s) => s.checkpointsTaskId);
  const setTaskId = useAppStore((s) => s.setCheckpointsTaskId);
  const pushToast = useAppStore((s) => s.pushToast);
  const [items, setItems] = useState<CheckpointRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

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
    const ok = window.confirm(
      `Restore files to checkpoint "${cp.label}"?\n\nFiles changed since then are overwritten with their checkpoint version. ` +
        'Files created after the checkpoint are kept. A safety checkpoint is taken first.',
    );
    if (!ok) return;
    setBusyId(cp.id);
    try {
      const res = await window.qoder.checkpoints.restore(taskId, cp.id);
      pushToast(`Restored ${res.restoredFiles} file(s) from ${cp.label}`, 'success');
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
      pushToast(cp ? `Checkpoint created (${cp.fileCount} file(s))` : 'No changes since the last checkpoint');
      await reload();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="modal-backdrop" onClick={close}>
      <div
        className="modal-card"
        data-testid="checkpoints-modal"
        style={{ width: 620, maxWidth: '94vw', maxHeight: '80vh', padding: 20, gap: 14, background: 'var(--bg-modal-outer)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
            <History size={16} /> Checkpoints
          </h2>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="qv-btn"
              data-testid="checkpoints-create"
              disabled={busyId !== null}
              onClick={() => void createNow()}
            >
              <Camera size={14} /> Checkpoint now
            </button>
            <button type="button" className="titlebar-icon-btn" aria-label="Close" onClick={close}>
              <X size={16} />
            </button>
          </div>
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          Taken automatically before each prompt and before file-writing or shell tool calls (last 50 kept). Stored
          in a separate shadow repository; the project&apos;s own .git and .env files are never touched.
        </div>
        <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {loading && items.length === 0 && <div style={{ color: 'var(--text-muted)' }}>Loading…</div>}
          {!loading && items.length === 0 && (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }} data-testid="checkpoints-empty">
              No checkpoints yet for this task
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
                    {formatTime(cp.createdAt)} · {cp.initial ? `${cp.fileCount} file(s) captured` : `${cp.fileCount} file(s) changed`}
                  </div>
                </div>
                <button
                  type="button"
                  className="qv-btn"
                  onClick={() => setExpanded((v) => (v === cp.id ? null : cp.id))}
                  disabled={cp.files.length === 0}
                >
                  Files
                </button>
                <button
                  type="button"
                  className="qv-btn qv-btn-accent"
                  data-testid={`checkpoint-restore-${cp.id}`}
                  disabled={busyId !== null}
                  onClick={() => void restore(cp)}
                >
                  <RotateCcw size={13} /> Restore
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
                  {cp.fileCount > cp.files.length && <div>… and {cp.fileCount - cp.files.length} more</div>}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
