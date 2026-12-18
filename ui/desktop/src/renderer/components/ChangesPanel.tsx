import React, { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronDown, ChevronUp, FileDiff, RotateCcw } from 'lucide-react';
import type { TurnFileChange } from '../../shared/checkpoints';
import { EMPTY_REVIEW, useChangesStore } from '../store/changesStore';

interface ChangesPanelProps {
  taskId: string;
  busy: boolean;
}

const STATUS_LETTER: Record<TurnFileChange['status'], string> = { added: 'A', modified: 'M', deleted: 'D' };

function DiffView({ diff }: { diff: string }) {
  const lines = useMemo(() => diff.split('\n').filter((l, i) => i > 3 || !/^(diff --git|index |--- |\+\+\+ |new file|deleted file)/.test(l)), [diff]);
  return (
    <pre className="changes-diff" data-testid="changes-diff">
      {lines.map((line, i) => {
        const kind = line.startsWith('@@') ? 'hunk' : line.startsWith('+') ? 'add' : line.startsWith('-') ? 'del' : 'ctx';
        return (
          <div key={i} className={`changes-diff-line changes-diff-${kind}`} data-kind={kind}>
            {line || ' '}
          </div>
        );
      })}
    </pre>
  );
}

/** "Changes · N files" after a turn: review the turn's files against the pre-prompt checkpoint. */
export const ChangesPanel: React.FC<ChangesPanelProps> = ({ taskId, busy }) => {
  const { t } = useTranslation();
  const review = useChangesStore((s) => s.byTask[taskId] ?? EMPTY_REVIEW);
  const { refresh, setOpen, select, accept, acceptAll, reject, rejectAll } = useChangesStore.getState();

  useEffect(() => {
    void refresh(taskId);
  }, [taskId, refresh]);

  const files = review.changes?.files ?? [];
  if (files.length === 0) return null;
  const totals = files.reduce((acc, f) => ({ add: acc.add + f.additions, del: acc.del + f.deletions }), { add: 0, del: 0 });
  const pending = files.filter((f) => !review.reviewed.includes(f.path));
  const selectedFile = files.find((f) => f.path === review.selected) ?? null;
  const disabled = busy || review.busy;
  const disabledTitle = busy ? t('changes.busy') : undefined;

  return (
    <div className="changes-panel" data-testid="changes-panel" data-open={review.open ? 'true' : 'false'}>
      <div className="changes-bar">
        <button
          type="button"
          className="changes-toggle"
          data-testid="changes-toggle"
          aria-expanded={review.open}
          aria-controls={`changes-body-${taskId}`}
          onClick={() => setOpen(taskId, !review.open)}
        >
          <FileDiff size={13} aria-hidden="true" />
          <span data-testid="changes-count">{t('changes.title', { count: files.length })}</span>
          <span className="changes-plus">+{totals.add}</span>
          <span className="changes-minus">−{totals.del}</span>
          {pending.length < files.length && <span className="changes-reviewed">{t('changes.reviewedCount', { count: files.length - pending.length })}</span>}
          {review.open ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronUp size={13} aria-hidden="true" />}
        </button>
        <div className="changes-bar-actions">
          <button type="button" className="qv-btn" data-testid="changes-accept-all" disabled={pending.length === 0} onClick={() => acceptAll(taskId)}>
            {t('changes.acceptAll')}
          </button>
          <button type="button" className="qv-btn" data-testid="changes-reject-all" disabled={disabled || pending.length === 0} title={disabledTitle} onClick={() => void rejectAll(taskId)}>
            {t('changes.rejectAll')}
          </button>
        </div>
      </div>
      {review.open && (
        <div className="changes-body" id={`changes-body-${taskId}`}>
          <ul className="changes-list" data-testid="changes-list">
            {files.map((f) => {
              const reviewed = review.reviewed.includes(f.path);
              return (
                <li
                  key={f.path}
                  className="changes-file"
                  data-testid="changes-file"
                  data-path={f.path}
                  data-status={f.status}
                  data-reviewed={reviewed ? 'true' : 'false'}
                  data-selected={review.selected === f.path ? 'true' : 'false'}
                >
                  <button type="button" className="changes-file-main" onClick={() => void select(taskId, f.path)} title={f.path}>
                    <span className={`changes-badge changes-badge-${f.status}`}>{STATUS_LETTER[f.status]}</span>
                    <span className="changes-file-path">{f.path}</span>
                    {f.binary || f.large ? (
                      <span className="changes-file-note">{f.binary ? t('changes.binary') : t('changes.large')}</span>
                    ) : (
                      <span className="changes-file-stat">
                        <span className="changes-plus">+{f.additions}</span> <span className="changes-minus">−{f.deletions}</span>
                      </span>
                    )}
                  </button>
                  {reviewed ? (
                    <span className="changes-file-ok" data-testid="changes-file-reviewed" title={t('changes.reviewed')}>
                      <Check size={12} aria-hidden="true" />
                    </span>
                  ) : (
                    <span className="changes-file-actions">
                      <button type="button" data-testid="changes-file-accept" aria-label={t('changes.accept')} title={t('changes.accept')} onClick={() => accept(taskId, f.path)}>
                        <Check size={12} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        data-testid="changes-file-reject"
                        aria-label={t('changes.reject')}
                        title={disabledTitle ?? t('changes.reject')}
                        disabled={disabled}
                        onClick={() => void reject(taskId, f.path)}
                      >
                        <RotateCcw size={12} aria-hidden="true" />
                      </button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="changes-viewer">
            {!selectedFile && <div className="changes-empty">{t('changes.pick')}</div>}
            {selectedFile && (selectedFile.binary || selectedFile.large || review.diff?.unavailable) && (
              <div className="changes-empty" data-testid="changes-diff-unavailable">
                {t('changes.unavailable', { kind: selectedFile.binary || review.diff?.unavailable === 'binary' ? 'binary' : 'large' })}
              </div>
            )}
            {selectedFile && !selectedFile.binary && !selectedFile.large && review.diff && !review.diff.unavailable && <DiffView diff={review.diff.diff} />}
          </div>
        </div>
      )}
      {review.error && <div className="changes-error" data-testid="changes-error">{review.error}</div>}
    </div>
  );
};
