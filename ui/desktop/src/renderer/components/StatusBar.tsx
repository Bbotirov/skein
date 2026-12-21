import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Stethoscope } from 'lucide-react';
import { buildRedactedDebugBundle } from '../../shared/diagnosticsBundle';
import { useAppStore } from '../store/appStore';
import type { TaskItem } from '../store/sessionStore';

const formatDuration = (ms: number, locale: string): string =>
  new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: ms < 1000 ? 'millisecond' : 'second',
    unitDisplay: 'short',
    maximumFractionDigits: ms < 1000 ? 0 : 1,
  }).format(ms < 1000 ? ms : ms / 1000);

// Measurements that do not exist yet stay available to assistive tech but take no space.
const measureClass = (hasValue: boolean): string => (hasValue ? 'status-bar-measure' : 'status-bar-secondary');

const DIAG_PREF_KEY = 'skein.ui.statusBar.diagnosticsOpen';

export const StatusBar: React.FC<{ task: TaskItem }> = ({ task }) => {
  const { t, i18n } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const [diagOpen, setDiagOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(DIAG_PREF_KEY) === '1';
    } catch {
      return false;
    }
  });
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!diagOpen) return undefined;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setDiagOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setDiagOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [diagOpen]);

  const toggleDiagnostics = () => {
    setDiagOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(DIAG_PREF_KEY, next ? '1' : '0');
      } catch {
        // storage unavailable: keep the in-memory state
      }
      return next;
    });
  };

  const stats = useMemo(() => {
    let totalTokens = 0;
    let lastTtfbMs: number | undefined;
    let toolSum = 0;
    let toolCount = 0;
    const toolNames = new Set<string>();
    const recentNotes: string[] = [];

    for (const msg of task.messages) {
      if (msg.usage) {
        totalTokens += (msg.usage.inputTokens || 0) + (msg.usage.outputTokens || 0);
      }
      if (msg.metrics?.firstTokenAt && msg.metrics.startedAt && msg.metrics.firstTokenAt >= msg.metrics.startedAt) {
        lastTtfbMs = msg.metrics.firstTokenAt - msg.metrics.startedAt;
      }
      if (msg.errorMessage) {
        recentNotes.push(msg.errorMessage);
      }
      for (const blk of msg.blocks) {
        if (blk.type === 'tool_group') {
          for (const tool of blk.tools) {
            toolNames.add(tool.name);
            if (typeof tool.durationMs === 'number' && tool.durationMs >= 0) {
              toolSum += tool.durationMs;
              toolCount += 1;
            }
          }
        }
      }
    }

    return {
      totalTokens,
      lastTtfbMs,
      avgToolLatencyMs: toolCount > 0 ? Math.round(toolSum / toolCount) : undefined,
      toolNames: [...toolNames],
      recentNotes: recentNotes.slice(-5),
    };
  }, [task.messages]);

  const handleExportDebugBundle = () => {
    const json = buildRedactedDebugBundle({
      taskId: task.id,
      title: task.title,
      modelId: task.modelId,
      cwd: task.cwd,
      contextPercent: task.contextPercent,
      turnsCount: task.messages.filter((m) => m.role === 'user').length,
      totalTokens: stats.totalTokens,
      lastTtfbMs: stats.lastTtfbMs,
      avgToolLatencyMs: stats.avgToolLatencyMs,
      toolNames: stats.toolNames,
      recentNotes: stats.recentNotes,
    });
    void navigator.clipboard?.writeText(json).catch(() => undefined);
    try {
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `skein-debug-${task.id}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Clipboard copy already ran
    }
    pushToast(t('s26.diagnostics.exportedToast'), 'success');
  };

  const ttfbText = t('s26.diagnostics.ttfb', {
    value: stats.lastTtfbMs !== undefined ? formatDuration(stats.lastTtfbMs, i18n.language) : '—',
  });
  const tokensText = t('s26.diagnostics.tokens', { count: stats.totalTokens.toLocaleString(i18n.language) });
  const latencyText = t('s26.diagnostics.toolLatency', {
    value: stats.avgToolLatencyMs !== undefined ? formatDuration(stats.avgToolLatencyMs, i18n.language) : '—',
  });
  const contextText = t('s26.diagnostics.context', { pct: task.contextPercent });

  return (
    <footer ref={wrapRef} data-testid="status-bar" className="status-bar" aria-label={t('s28.status.landmark')}>
      <div className="status-bar-main">
        <span data-testid="status-bar-model" className="status-bar-secondary">
          {task.modelId || t('s26.diagnostics.noModel')}
        </span>
        <span data-testid="status-bar-context" className="status-bar-secondary">
          {contextText}
        </span>
        <span data-testid="status-bar-ttfb" className={measureClass(stats.lastTtfbMs !== undefined)}>
          {ttfbText}
        </span>
        <span data-testid="status-bar-tokens" className="status-bar-secondary">
          {tokensText}
        </span>
        <span data-testid="status-bar-tool-latency" className="status-bar-secondary">
          {latencyText}
        </span>
      </div>

      <div className="status-bar-actions">
        <button
          type="button"
          className="status-bar-diag-btn"
          data-testid="status-bar-diagnostics"
          aria-expanded={diagOpen}
          aria-controls="status-bar-diag-popover"
          aria-label={t('s28.status.diagnostics')}
          title={t('s28.status.diagnostics')}
          onClick={toggleDiagnostics}
        >
          <Stethoscope size={12} aria-hidden="true" />
          <span className="status-bar-diag-label">{t('s28.status.diagnostics')}</span>
        </button>
        <button
          type="button"
          data-testid="status-bar-debug-export"
          className="qv-btn status-bar-export-btn"
          title={t('s26.diagnostics.exportTitle')}
          aria-label={t('s26.diagnostics.exportTitle')}
          onClick={handleExportDebugBundle}
        >
          <Download size={11} aria-hidden="true" />
          <span className="status-bar-export-label">{t('s26.diagnostics.exportBtn')}</span>
        </button>
      </div>

      {diagOpen && (
        <div
          id="status-bar-diag-popover"
          className="menu-popup status-bar-diag-pop"
          role="dialog"
          aria-label={t('s28.status.diagnostics')}
          data-testid="status-bar-diagnostics-popover"
        >
          <div className="status-bar-diag-row">
            <span className="status-bar-diag-val">{task.modelId || t('s26.diagnostics.noModel')}</span>
          </div>
          <div className="status-bar-diag-row">
            <span className="status-bar-diag-val">{ttfbText}</span>
          </div>
          <div className="status-bar-diag-row">
            <span className="status-bar-diag-val">{tokensText}</span>
          </div>
          <div className="status-bar-diag-row">
            <span className="status-bar-diag-val">{latencyText}</span>
          </div>
          <div className="status-bar-diag-row">
            <span className="status-bar-diag-val">{contextText}</span>
          </div>
        </div>
      )}
    </footer>
  );
};
