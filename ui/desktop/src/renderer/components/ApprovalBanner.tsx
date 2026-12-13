import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ShieldAlert, Check, ShieldCheck, X, Eye } from 'lucide-react';
import { useSessionStore } from '../store/sessionStore';
import { buildDryRunSummary } from '../../shared/dryRun';

export interface ApprovalBannerProps {
  taskId: string;
}

function formatLeft(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}s`;
}

/** Lines starting with "+"/"-" are shown as a diff; anything else as the command text. */
function PreviewBlock({ text, danger }: { text: string; danger: boolean }) {
  const lines = text.split('\n');
  const isDiff = lines.some((l) => l.startsWith('+ ') || l.startsWith('- '));
  return (
    <pre className="qv-approval-preview selectable-text" data-testid="approval-preview" data-danger={danger || undefined}>
      {isDiff
        ? lines.map((l, i) => (
            <span key={i} className={l.startsWith('+ ') ? 'qv-diff-add' : l.startsWith('- ') ? 'qv-diff-del' : undefined}>
              {l}
              {'\n'}
            </span>
          ))
        : text}
    </pre>
  );
}

/**
 * S24-J: the approval banner. RU/EN, shows the full command or diff and what will happen before Allow,
 * risk lines from the bridge gate, and Esc denies only while focus is inside the banner.
 */
export const ApprovalBanner: React.FC<ApprovalBannerProps> = ({ taskId }) => {
  const { t } = useTranslation();
  const approval = useSessionStore((s) => s.pendingApprovals[taskId]);
  const respondApproval = useSessionStore((s) => s.respondApproval);
  const ref = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => Date.now());
  const [showDryRun, setShowDryRun] = useState(false);
  const dryRun = useMemo(() => (approval ? buildDryRunSummary(approval) : null), [approval]);

  useEffect(() => {
    if (!approval?.expiresAt) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [approval?.expiresAt]);

  if (!approval) return null;

  const risks = approval.risks ?? [];
  const isDangerous = approval.riskLevel === 'dangerous' || risks.length > 0;
  const hasAcpOptions = Boolean(approval.options && approval.options.length > 0);
  const canRejectAlways = Boolean(approval.options?.some((o) => o.optionId === 'reject_always'));
  const rejectDecision = hasAcpOptions ? 'reject_once' : 'deny';
  const preview = approval.preview || approval.summary || '';
  const isWrite = /write|edit|create|patch|replace|insert|delete|remove|move|rename/i.test(approval.toolName);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      void respondApproval(taskId, approval.approvalId, rejectDecision);
    }
  };

  return (
    <div
      ref={ref}
      data-testid="approval-banner"
      data-risky={isDangerous || undefined}
      role="alertdialog"
      aria-label={isDangerous ? t('s24.approval.titleRisky') : t('s24.approval.titleTool')}
      aria-describedby={`approval-what-${approval.approvalId}`}
      tabIndex={-1}
      className="qv-approval"
      onKeyDown={onKeyDown}
    >
      <div className="qv-approval-head">
        {isDangerous ? (
          <ShieldAlert className="qv-approval-icon" data-danger aria-hidden="true" />
        ) : (
          <AlertTriangle className="qv-approval-icon" aria-hidden="true" />
        )}
        <span className="qv-approval-title">{isDangerous ? t('s24.approval.titleRisky') : t('s24.approval.titleTool')}</span>
        {isDangerous && <span className="qv-approval-badge" data-danger>{t('s24.approval.riskBadge')}</span>}
        <span className="qv-approval-tool" title={t('s24.approval.toolLabel')}>
          {approval.toolName}
        </span>
        {approval.expiresAt && (
          <span className="qv-approval-timer" data-testid="approval-timer">
            {t('s24.approval.expiresIn', { time: formatLeft(approval.expiresAt - now) })}
          </span>
        )}
      </div>

      {preview && (
        <div className="qv-approval-section">
          <span className="qv-approval-label">
            {preview.split('\n').some((l) => l.startsWith('+ ') || l.startsWith('- ')) ? t('s24.approval.diffLabel') : t('s24.approval.commandLabel')}
          </span>
          <PreviewBlock text={preview} danger={isDangerous} />
        </div>
      )}

      <div className="qv-approval-section" id={`approval-what-${approval.approvalId}`} data-testid="approval-consequences">
        <span className="qv-approval-label">{t('s24.approval.consequences')}</span>
        <ul className="qv-approval-list">
          {risks.map((r) => (
            <li key={r.kind + r.detail} data-risk={r.kind} data-danger>
              {t(`s24.approval.risk.${r.kind}`, { detail: r.detail })}
            </li>
          ))}
          <li>{t('s24.approval.consequenceTool', { tool: approval.toolName })}</li>
          {isWrite && <li>{t('s24.approval.consequenceWrite')}</li>}
          {approval.cwd && <li className="qv-approval-cwd">{t('s24.approval.folderLabel', { cwd: approval.cwd })}</li>}
        </ul>
      </div>

      {showDryRun && dryRun && (
        <div className="qv-approval-section qv-dry-run-panel" data-testid="approval-dry-run-panel">
          <div className="qv-dry-run-head">
            <span className="qv-approval-label">{t('s26.dryRun.title')}</span>
            <span className="qv-dry-run-badge" data-reversible={dryRun.reversible}>
              {dryRun.reversible ? t('s26.dryRun.reversible') : t('s26.dryRun.irreversible')}
            </span>
          </div>
          <div className="qv-dry-run-meta">
            <span>{t('s26.dryRun.operation', { op: dryRun.operation })}</span>
            {dryRun.targets.length > 0 && (
              <span className="qv-approval-cwd">
                {t('s26.dryRun.targets', { targets: dryRun.targets.join(', ') })}
              </span>
            )}
          </div>
          {dryRun.commandPreview && (
            <pre className="qv-approval-preview">{dryRun.commandPreview}</pre>
          )}
          <div className="qv-dry-run-note">{t('s26.dryRun.note')}</div>
        </div>
      )}

      <div className="qv-approval-actions">
        <button
          type="button"
          data-testid="approval-dry-run-btn"
          className="qv-btn qv-btn-ghost"
          aria-expanded={showDryRun}
          onClick={() => setShowDryRun((v) => !v)}
        >
          <Eye size={14} aria-hidden="true" />
          <span>{t('s26.dryRun.toggleBtn')}</span>
        </button>
        <button
          type="button"
          data-testid="approval-allow-once"
          className={isDangerous ? 'qv-btn qv-btn-danger' : 'qv-btn qv-btn-primary'}
          onClick={() => void respondApproval(taskId, approval.approvalId, 'allow_once')}
        >
          <Check size={13} aria-hidden="true" />
          <span>{t('s24.approval.allowOnce')}</span>
        </button>

        {!isDangerous && (
          <button
            type="button"
            data-testid="approval-allow-always"
            className="qv-btn"
            onClick={() => void respondApproval(taskId, approval.approvalId, hasAcpOptions ? 'allow_always' : 'allow_session')}
          >
            <ShieldCheck size={13} aria-hidden="true" />
            <span>{t('s24.approval.allowSession')}</span>
          </button>
        )}

        <button
          type="button"
          data-testid="approval-deny"
          className="qv-btn qv-btn-outline-danger"
          title={t('s24.approval.denyHint')}
          onClick={() => void respondApproval(taskId, approval.approvalId, rejectDecision)}
        >
          <X size={13} aria-hidden="true" />
          <span>{t('s24.approval.deny')}</span>
          <kbd className="qv-kbd">Esc</kbd>
        </button>

        {canRejectAlways && (
          <button
            type="button"
            data-testid="approval-reject-always"
            className="qv-btn qv-btn-ghost"
            onClick={() => void respondApproval(taskId, approval.approvalId, 'reject_always')}
          >
            <span>{t('s24.approval.never')}</span>
          </button>
        )}
      </div>
    </div>
  );
};
