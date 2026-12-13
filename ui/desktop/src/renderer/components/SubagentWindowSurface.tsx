import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowUpLeft, CheckCircle2, CircleSlash, Loader2, Square, XCircle } from 'lucide-react';
import type { SubagentActivity } from '../../shared/subagents';
import { useSettingsStore } from '../store/settingsStore';
import { ConfirmDialogHost, confirmDialog } from './ui/ConfirmDialog';
import { Toasts } from './ui/Toasts';
import { useAppStore } from '../store/appStore';

function paramsOfWindow(): { parentId: string; subagentId: string; title: string } {
  const qs = new URLSearchParams(window.location.search);
  return {
    parentId: qs.get('parent') ?? '',
    subagentId: qs.get('subagent') ?? '',
    title: qs.get('title') ?? '',
  };
}

export const SubagentWindowSurface: React.FC = () => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const [{ parentId, subagentId, title }] = useState(paramsOfWindow);
  const [activity, setActivity] = useState<SubagentActivity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    void useSettingsStore
      .getState()
      .init()
      .then((fn) => {
        cleanup = fn;
      })
      .catch(() => undefined);
    return () => cleanup?.();
  }, []);

  useEffect(() => {
    if (!parentId || !subagentId || typeof window === 'undefined' || !window.qoder?.subagents) {
      return;
    }
    let cancelled = false;
    const pollOnce = async () => {
      try {
        const res = await window.qoder.subagents.getActivity(parentId, subagentId);
        if (!cancelled) {
          setActivity(res);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      }
    };
    void pollOnce();
    const timer = window.setInterval(() => {
      if (activity && activity.status !== 'running') return;
      void pollOnce();
    }, 1500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [parentId, subagentId, activity]);

  const status = activity?.status ?? 'running';
  const displayTitle = title || activity?.instructions || subagentId || t('subagents.adHoc');

  const handleStop = async () => {
    const ok = await confirmDialog({
      title: t('s24.confirm.genericTitle'),
      body: t('subagents.stopConfirm'),
      confirmLabel: t('s24.confirm.actionStop'),
      danger: true,
      testId: 'confirm-subagent-window-stop',
    });
    if (!ok) return;
    setStopping(true);
    try {
      await window.qoder.subagents.stop(parentId);
      pushToast(t('s26.subagentWindow.stoppedToast'), 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setStopping(false);
    }
  };

  return (
    <div
      data-testid="subagent-window"
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--bg-app)',
        color: 'var(--text-primary)',
        padding: 16,
        gap: 12,
      }}
    >
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          paddingBottom: 10,
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {displayTitle}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
            <span data-testid="subagent-window-status" data-status={status} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              {status === 'running' ? (
                <Loader2 size={12} className="qv-spin" style={{ color: 'var(--accent)' }} />
              ) : status === 'completed' ? (
                <CheckCircle2 size={12} style={{ color: 'var(--ok)' }} />
              ) : status === 'failed' ? (
                <XCircle size={12} style={{ color: 'var(--danger-soft)' }} />
              ) : (
                <CircleSlash size={12} />
              )}
              <span>{t(`subagents.${status}`, { sec: 0 })}</span>
            </span>
            {activity?.model && <span>· {activity.model}</span>}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <button
            type="button"
            className="qv-btn"
            data-testid="subagent-jump-parent"
            onClick={() => void window.qoder.subagents.focusParent(parentId)}
          >
            <ArrowUpLeft size={13} />
            <span>{t('s26.subagentWindow.jumpToParent')}</span>
          </button>
          {status === 'running' && (
            <button
              type="button"
              className="qv-btn qv-btn-outline-danger"
              data-testid="subagent-window-stop"
              disabled={stopping}
              onClick={() => void handleStop()}
            >
              <Square size={11} />
              <span>{t('subagents.stop')}</span>
            </button>
          )}
        </div>
      </header>

      {activity?.instructions && (
        <div
          style={{
            padding: '8px 10px',
            borderRadius: 8,
            background: 'var(--bg-raised)',
            border: '1px solid var(--border-subtle)',
            fontSize: 12.5,
            color: 'var(--text-secondary)',
          }}
        >
          {activity.instructions}
        </div>
      )}

      {error && (
        <div
          style={{
            padding: '8px 10px',
            borderRadius: 8,
            background: 'var(--danger-dim)',
            color: 'var(--danger-soft)',
            fontSize: 12,
          }}
        >
          {error}
        </div>
      )}

      <div
        data-testid="subagent-window-tools"
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          padding: 10,
          borderRadius: 10,
          background: 'var(--bg-panel)',
          border: '1px solid var(--border-subtle)',
        }}
      >
        {!activity || activity.items.length === 0 ? (
          <div style={{ color: 'var(--text-faint)', fontSize: 12.5 }}>
            {t('s26.subagentWindow.waitingActivity')}
          </div>
        ) : (
          activity.items.map((item) => (
            <div
              key={item.id}
              data-testid="subagent-window-item"
              data-kind={item.kind}
              style={{
                padding: '6px 8px',
                borderRadius: 7,
                background: 'var(--bg-raised)',
                border: '1px solid var(--border-subtle)',
                fontSize: 12,
              }}
            >
              {item.kind === 'tool' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <div style={{ fontWeight: 500, color: item.toolStatus === 'failed' ? 'var(--danger-soft)' : 'var(--text-primary)' }}>
                    {item.toolName || 'tool'} {item.toolStatus ? `· ${item.toolStatus}` : ''}
                  </div>
                  {item.summary && (
                    <div style={{ color: 'var(--text-muted)', whiteSpace: 'pre-wrap' }}>{item.summary}</div>
                  )}
                  {item.result && (
                    <div style={{ color: 'var(--text-secondary)', whiteSpace: 'pre-wrap', fontFamily: 'var(--font-mono)', fontSize: 11.5 }}>
                      {item.result}
                    </div>
                  )}
                </div>
              ) : (
                <div style={{ color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>{item.text}</div>
              )}
            </div>
          ))
        )}
      </div>

      {activity?.finalOutput && (
        <div
          data-testid="subagent-window-final"
          style={{
            padding: '10px 12px',
            borderRadius: 8,
            background: 'var(--bg-raised)',
            border: '1px solid var(--border-strong)',
            fontSize: 12.5,
            color: 'var(--text-primary)',
          }}
        >
          {activity.finalOutput}
        </div>
      )}

      <div style={{ fontSize: 11, color: 'var(--text-faint)' }}>
        {t('subagents.engineLimitsNote')}
      </div>

      <ConfirmDialogHost />
      <Toasts />
    </div>
  );
};
