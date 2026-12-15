import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CircleStop, Trash2 } from 'lucide-react';
import { formatRecordingElapsed, remainingRecordingSeconds } from '../../shared/recordReplay';
import { useRecordReplayStore } from '../store/recordReplayStore';
import { useAppStore } from '../store/appStore';

/** S22c-H: floating recording bar with «Stop and keep» / «Discard» controls while an event stream is active. */
export const RecordControlsBar: React.FC = () => {
  const { t } = useTranslation();
  const state = useRecordReplayStore((s) => s.state);
  const stopAndKeep = useRecordReplayStore((s) => s.stopAndKeep);
  const discard = useRecordReplayStore((s) => s.discard);
  const pushToast = useAppStore((s) => s.pushToast);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<'keep' | 'discard' | null>(null);

  const recording = Boolean(state?.isRecording);
  useEffect(() => {
    if (!recording) return undefined;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [recording]);

  if (!state || !recording) return null;
  const elapsed = formatRecordingElapsed(state.startedAt, now);
  const remaining = remainingRecordingSeconds(state.startedAt, state.maxDurationSeconds, now);
  const remainingLabel = `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;

  const finish = async (mode: 'keep' | 'discard') => {
    if (busy) return;
    setBusy(mode);
    try {
      const next = mode === 'keep' ? await stopAndKeep() : await discard();
      if (mode === 'keep') {
        pushToast(t('s22c.record.savedToast', { path: next?.sessionDirectoryPath ?? '' }), 'success');
      } else {
        pushToast(t('s22c.record.discardedToast'), 'info');
      }
    } catch (err) {
      pushToast(t('s22c.record.stopFailed', { error: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="record-controls-bar" data-testid="record-controls-bar" role="status" aria-live="polite">
      <span className="record-dot" aria-hidden="true" />
      <span className="record-bar-title">{t('s22c.record.recording')}</span>
      <span className="record-bar-meta" data-testid="record-elapsed">{elapsed}</span>
      <span className="record-bar-meta" data-testid="record-remaining">{t('s22c.record.limit', { time: remainingLabel })}</span>
      <div className="record-bar-actions">
        <button
          type="button"
          className="record-btn record-btn-keep"
          data-testid="record-stop-keep"
          disabled={busy !== null}
          onClick={() => void finish('keep')}
        >
          <CircleStop size={13} />
          <span>{t('s22c.record.stopKeep')}</span>
        </button>
        <button
          type="button"
          className="record-btn record-btn-discard"
          data-testid="record-discard"
          disabled={busy !== null}
          onClick={() => void finish('discard')}
        >
          <Trash2 size={13} />
          <span>{t('s22c.record.discard')}</span>
        </button>
      </div>
    </div>
  );
};
