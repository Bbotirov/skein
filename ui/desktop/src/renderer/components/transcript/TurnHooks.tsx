import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Ban, CheckCircle2, ChevronDown, ChevronRight, Webhook, XCircle } from 'lucide-react';
import type { HookRunRecord, HookTurn } from '../../../shared/hooks';

export function formatHookDuration(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

function StatusIcon({ status }: { status: HookRunRecord['status'] }) {
  if (status === 'blocked') return <Ban size={12} style={{ color: 'var(--warning, #c9a227)', flexShrink: 0 }} />;
  if (status === 'fail') return <XCircle size={12} style={{ color: 'var(--danger)', flexShrink: 0 }} />;
  return <CheckCircle2 size={12} style={{ color: 'var(--ok)', flexShrink: 0 }} />;
}

type Props = {
  turn: HookTurn | null;
  /** Shown on the latest turn when there is nothing to list (hooks off, unavailable, or no events). */
  emptyNote?: string;
};

/** "Hooks · N" after an answer: every hook run of that turn with plugin, event, duration and status. */
export function TurnHooks({ turn, emptyNote }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const runs = turn?.runs ?? [];
  if (runs.length === 0) {
    if (!emptyNote) return null;
    return (
      <div data-testid="turn-hooks-empty" style={{ fontSize: 11.5, color: 'var(--text-faint)', display: 'flex', alignItems: 'center', gap: 6 }}>
        <Webhook size={12} /> {t('hooks.turnTitle', { count: 0 })} — {emptyNote}
      </div>
    );
  }
  const blocked = runs.filter((r) => r.status === 'blocked').length;
  const failed = runs.filter((r) => r.status === 'fail').length;
  const total = runs.reduce((sum, r) => sum + (r.durationMs || 0), 0);
  return (
    <div data-testid="turn-hooks" data-count={runs.length} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <button
        type="button"
        data-testid="turn-hooks-toggle"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-muted)', width: 'fit-content' }}
      >
        {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        <Webhook size={12} />
        <span>{t('hooks.turnTitle', { count: runs.length })}</span>
        <span style={{ color: 'var(--text-faint)' }}>· {formatHookDuration(total)}</span>
        {blocked > 0 && <span style={{ color: 'var(--warning, #c9a227)' }}>· {t('hooks.blockedCount', { count: blocked })}</span>}
        {failed > 0 && <span style={{ color: 'var(--danger-soft)' }}>· {t('hooks.failedCount', { count: failed })}</span>}
      </button>
      {open && (
        <div
          data-testid="turn-hooks-list"
          style={{ marginLeft: 18, display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11.5, color: 'var(--text-secondary)' }}
        >
          {runs.map((r) => (
            <div key={r.id} data-testid="turn-hook-run" data-event={r.event} data-status={r.status} style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
              <StatusIcon status={r.status} />
              <span style={{ fontFamily: 'var(--font-mono)', flexShrink: 0 }}>{r.event}</span>
              <span style={{ color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
                {r.plugin}/{r.hook}
                {r.toolName ? ` · ${r.toolName}` : ''}
                {r.reason ? ` · ${r.reason}` : ''}
              </span>
              <span style={{ marginLeft: 'auto', color: 'var(--text-faint)', flexShrink: 0 }}>{formatHookDuration(r.durationMs)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
