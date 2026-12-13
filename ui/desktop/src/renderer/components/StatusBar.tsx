import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Activity, Download } from 'lucide-react';
import { buildRedactedDebugBundle } from '../../shared/diagnosticsBundle';
import { useAppStore } from '../store/appStore';
import type { TaskItem } from '../store/sessionStore';

export const StatusBar: React.FC<{ task: TaskItem }> = ({ task }) => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);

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

  return (
    <div
      data-testid="status-bar"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        flexWrap: 'wrap',
        padding: '4px 10px',
        marginTop: 6,
        borderRadius: 7,
        background: 'var(--bg-raised)',
        border: '1px solid var(--border-subtle)',
        fontSize: 11,
        color: 'var(--text-muted)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', minWidth: 0 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--text-secondary)', minWidth: 0 }}>
          <Activity size={11} style={{ color: 'var(--ok)', flexShrink: 0 }} />
          <span
            data-testid="status-bar-model"
            title={task.modelId || t('s26.diagnostics.noModel')}
            style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
          >
            {task.modelId || t('s26.diagnostics.noModel')}
          </span>
        </span>
        <span data-testid="status-bar-ttfb">
          {t('s26.diagnostics.ttfb', {
            value: stats.lastTtfbMs !== undefined ? `${stats.lastTtfbMs}ms` : '—',
          })}
        </span>
        <span data-testid="status-bar-tokens">
          {t('s26.diagnostics.tokens', { count: stats.totalTokens.toLocaleString() })}
        </span>
        <span data-testid="status-bar-context">
          {t('s26.diagnostics.context', { pct: task.contextPercent })}
        </span>
        <span data-testid="status-bar-tool-latency">
          {t('s26.diagnostics.toolLatency', {
            value: stats.avgToolLatencyMs !== undefined ? `${stats.avgToolLatencyMs}ms` : '—',
          })}
        </span>
      </div>

      <button
        type="button"
        data-testid="status-bar-debug-export"
        className="qv-btn"
        style={{ height: 22, padding: '0 8px', fontSize: 11 }}
        title={t('s26.diagnostics.exportTitle')}
        onClick={handleExportDebugBundle}
      >
        <Download size={11} />
        <span>{t('s26.diagnostics.exportBtn')}</span>
      </button>
    </div>
  );
};
