import React, { useEffect } from 'react';
import { AlertTriangle, ShieldAlert, Check, ShieldCheck, X } from 'lucide-react';
import { useSessionStore } from '../store/sessionStore';

export interface ApprovalBannerProps {
  taskId: string;
}

export const ApprovalBanner: React.FC<ApprovalBannerProps> = ({ taskId }) => {
  const approval = useSessionStore((s) => s.pendingApprovals[taskId]);
  const respondApproval = useSessionStore((s) => s.respondApproval);

  useEffect(() => {
    if (!approval) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        const rejectDecision = approval.options ? 'reject_once' : 'deny';
        void respondApproval(taskId, approval.approvalId, rejectDecision);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [approval, taskId, respondApproval]);

  if (!approval) return null;

  const isDangerous = approval.riskLevel === 'dangerous';
  const hasAcpOptions = Boolean(approval.options && approval.options.length > 0);
  const canRejectAlways = Boolean(approval.options?.some((o) => o.optionId === 'reject_always'));

  return (
    <div
      data-testid="approval-banner"
      role="alertdialog"
      aria-label={isDangerous ? 'Dangerous action confirmation' : 'Tool permission confirmation'}
      style={{
        marginBottom: 10,
        borderRadius: 12,
        background: 'var(--bg-elevated)',
        border: isDangerous ? '1px solid var(--danger)' : '1px solid var(--border-strong)',
        boxShadow: 'var(--shadow-popover)',
        padding: '12px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: 9,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {isDangerous ? (
          <ShieldAlert size={16} style={{ color: 'var(--danger-soft)', flexShrink: 0 }} />
        ) : (
          <AlertTriangle size={16} style={{ color: 'var(--accent)', flexShrink: 0 }} />
        )}
        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
          {isDangerous ? 'Dangerous action requires confirmation' : 'Tool confirmation required'}
        </span>
        <span
          style={{
            fontSize: 10.5,
            fontWeight: 600,
            letterSpacing: '0.04em',
            padding: '2px 7px',
            borderRadius: 9999,
            background: isDangerous ? 'var(--danger-dim)' : 'var(--bg-raised)',
            color: isDangerous ? 'var(--danger-soft)' : 'var(--text-secondary)',
            border: isDangerous ? '1px solid var(--danger)' : '1px solid var(--border-subtle)',
          }}
        >
          {isDangerous ? 'DANGEROUS' : approval.toolName.toUpperCase()}
        </span>
        {isDangerous && (
          <span
            style={{
              fontSize: 11,
              fontFamily: 'var(--font-mono)',
              color: 'var(--text-muted)',
              padding: '2px 7px',
              borderRadius: 6,
              background: 'var(--bg-raised)',
            }}
          >
            {approval.toolName}
          </span>
        )}
      </div>

      <div
        className="selectable-text"
        style={{
          fontFamily: 'var(--font-mono)',
          fontSize: 12,
          padding: '8px 10px',
          borderRadius: 8,
          background: 'var(--bg-code)',
          border: '1px solid var(--border-subtle)',
          color: isDangerous ? 'var(--danger-soft)' : 'var(--text-primary)',
          wordBreak: 'break-all',
          maxHeight: 88,
          overflowY: 'auto',
        }}
      >
        {approval.summary || JSON.stringify(approval.input)}
      </div>

      <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{approval.reason}</div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <button
          type="button"
          data-testid="approval-allow-once"
          className="qv-btn qv-btn-primary"
          onClick={() => void respondApproval(taskId, approval.approvalId, 'allow_once')}
        >
          <Check size={13} />
          <span>Allow once</span>
        </button>

        {!isDangerous && (
          <button
            type="button"
            data-testid="approval-allow-always"
            className="qv-btn"
            onClick={() =>
              void respondApproval(
                taskId,
                approval.approvalId,
                hasAcpOptions ? 'allow_always' : 'allow_session',
              )
            }
          >
            <ShieldCheck size={13} />
            <span>Always allow for session</span>
          </button>
        )}

        <button
          type="button"
          data-testid="approval-deny"
          className="qv-btn"
          style={{
            borderColor: 'var(--danger)',
            color: 'var(--danger-soft)',
          }}
          onClick={() =>
            void respondApproval(
              taskId,
              approval.approvalId,
              hasAcpOptions ? 'reject_once' : 'deny',
            )
          }
        >
          <X size={13} />
          <span>Deny (Esc)</span>
        </button>

        {canRejectAlways && (
          <button
            type="button"
            data-testid="approval-reject-always"
            className="qv-btn"
            style={{ color: 'var(--text-muted)' }}
            onClick={() => void respondApproval(taskId, approval.approvalId, 'reject_always')}
          >
            <span>Never allow</span>
          </button>
        )}
      </div>
    </div>
  );
};
