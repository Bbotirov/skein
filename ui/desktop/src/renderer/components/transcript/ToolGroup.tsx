import React, { useEffect, useRef, useState } from 'react';
import { useSettingsStore } from '../../store/settingsStore';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight, CheckCircle2, XCircle, Loader2, CircleSlash, Copy, Check, RotateCcw, Sparkles } from 'lucide-react';
import type { ToolCallItem } from '../../../shared/chat';
import { computeDiffHunks } from '../../../shared/diffHunks';
import { stripImagesMarker } from '../../../shared/imageTools';
import { ToolMedia } from './ToolMedia';
import { PptArtifacts } from './PptArtifact';
import { BrowserScreenshotArtifacts } from './BrowserScreenshotArtifact';
import { InteractiveUiArtifacts } from './InteractiveUiArtifacts';
import { filePathsOfToolInput } from '../../../shared/filePreview';
import { FileCard } from '../files/FileCard';
import { JsonViewer } from './JsonViewer';

function toolFiles(tool: ToolCallItem): string[] {
  const files = filePathsOfToolInput(tool.input);
  if (tool.artifactPath && !files.includes(tool.artifactPath)) files.push(tool.artifactPath);
  return files;
}

const ToolFileChips: React.FC<{ files: string[] }> = ({ files }) => (
  <div data-testid="tool-files" className="tool-files-row">
    {files.map((f) => (
      <FileCard key={f} variant="chip" testId="tool-file-chip" className="tool-file-chip" path={f} name={f.replace(/\\/g, '/').split('/').pop() || f} />
    ))}
  </div>
);

function shortBadgeLabel(raw: string): string {
  const parts = raw.split('/');
  return parts[parts.length - 1] || raw;
}

export interface ToolGroupProps {
  status: 'running' | 'done';
  startedAt: number;
  tools: ToolCallItem[];
  sessionId?: string;
  turnModel?: string;
  onRetryTool?: (tool: ToolCallItem) => void;
  onExplainDiff?: (diff: NonNullable<ToolCallItem['diff']>) => void;
  busy?: boolean;
}

export const ToolGroup: React.FC<ToolGroupProps> = ({ status, startedAt, tools, sessionId, turnModel, onRetryTool, onExplainDiff, busy }) => {
  const { t } = useTranslation();
  const hasImages = tools.some((x) => Boolean(x.images?.length));
  const compactTools = useSettingsStore((s) => s.settings.taskRuntime.conversationDisplay.compactTools);
  const [expanded, setExpanded] = useState(status === 'running' || hasImages || !compactTools);
  const compactRef = useRef(compactTools);
  useEffect(() => {
    if (compactRef.current === compactTools) return;
    compactRef.current = compactTools;
    if (status !== 'running' && !hasImages) setExpanded(!compactTools);
  }, [compactTools, status, hasImages]);
  const [expandedToolIds, setExpandedToolIds] = useState<Record<string, boolean>>({});
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [copiedToolId, setCopiedToolId] = useState<string | null>(null);
  const [hunkDecisions, setHunkDecisions] = useState<Record<string, 'accepted' | 'rejected'>>({});
  const [elapsedSec, setElapsedSec] = useState(1);

  useEffect(() => {
    if (hasImages) {
      setExpanded(true);
    }
  }, [hasImages]);

  useEffect(() => {
    if (status === 'running') {
      setExpanded(true);
      const timer = setInterval(() => {
        setElapsedSec(Math.max(1, Math.round((Date.now() - startedAt) / 1000)));
      }, 400);
      return () => clearInterval(timer);
    }
    return undefined;
  }, [status, startedAt]);

  const failedCount = tools.filter((x) => x.status === 'failed').length;
  const headerLabel =
    status === 'running'
      ? t('transcript.runningFor', { sec: elapsedSec })
      : failedCount > 0
        ? t('transcript.ranToolsFailed', { count: tools.length, failed: failedCount })
        : tools.length === 0
          ? t('transcript.processed')
          : t('transcript.ranTools', { count: tools.length });

  const toggleToolDetail = (id: string) => {
    setExpandedToolIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const copyToolDetail = (tool: ToolCallItem) => {
    const payload = JSON.stringify(
      {
        name: tool.name,
        ...(tool.input !== undefined ? { input: tool.input } : {}),
        ...(tool.output !== undefined ? { output: tool.output } : {}),
        ...(tool.error !== undefined ? { error: tool.error } : {}),
      },
      null,
      2,
    );
    void navigator.clipboard?.writeText(payload).catch(() => undefined);
    setCopiedToolId(tool.id);
    setTimeout(() => {
      setCopiedToolId((cur) => (cur === tool.id ? null : cur));
    }, 1500);
  };

  const visibleTools = errorsOnly && failedCount > 0 ? tools.filter((x) => x.status === 'failed') : tools;

  return (
    <div data-testid="tool-group" data-expanded={expanded} className="tool-group">
      <div className="tool-group-head">
        <button
          type="button"
          className="tool-group-toggle"
          data-failed={failedCount > 0 && status === 'done' ? 'true' : undefined}
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          <span className="tool-group-chevron">
            {expanded ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
          </span>
          <span>{headerLabel}</span>
        </button>

        {expanded && failedCount > 0 && (
          <button
            type="button"
            className="tool-group-filter"
            data-active={errorsOnly ? 'true' : undefined}
            data-testid="tool-filter-errors"
            aria-pressed={errorsOnly}
            onClick={() => setErrorsOnly((v) => !v)}
          >
            {t('transcript.errorsOnly')} ({failedCount})
          </button>
        )}
      </div>

      {expanded && visibleTools.length > 0 && (
        <div className="tool-group-list">
          {visibleTools.map((tool) => {
            const detailOpen =
              Boolean(expandedToolIds[tool.id]) ||
              tool.status === 'failed' ||
              Boolean(tool.diff) ||
              Boolean(tool.images?.length);
            const badgeRaw = tool.subagent?.source || tool.subagent?.model || tool.model || turnModel;

            return (
              <div key={tool.id} data-testid="tool-call-row" data-status={tool.status} className="tool-call-row">
                <button
                  type="button"
                  className="tool-call-toggle"
                  data-testid="tool-detail-toggle"
                  aria-expanded={detailOpen}
                  onClick={() => toggleToolDetail(tool.id)}
                >
                  {tool.status === 'done' ? (
                    <CheckCircle2 size={14} className="tool-status-icon" data-status="done" aria-hidden="true" />
                  ) : tool.status === 'failed' ? (
                    <XCircle size={14} className="tool-status-icon" data-status="failed" aria-hidden="true" />
                  ) : tool.status === 'aborted' ? (
                    <CircleSlash size={14} className="tool-status-icon" data-status="aborted" aria-hidden="true" />
                  ) : (
                    <Loader2 size={14} className="tool-status-icon" data-status="running" aria-hidden="true" />
                  )}
                  <span className="tool-call-name">{t('s24i.misc.runTool', { name: tool.name })}</span>
                  <span className="tool-call-summary" data-failed={tool.status === 'failed' ? 'true' : undefined}>
                    {tool.summary}
                  </span>
                  {badgeRaw && (
                    <span
                      data-testid="tool-call-badge"
                      className="tool-call-badge"
                      title={badgeRaw}
                      data-auto-margin={tool.durationMs === undefined ? 'true' : undefined}
                    >
                      {shortBadgeLabel(badgeRaw)}
                    </span>
                  )}
                  {tool.durationMs !== undefined && (
                    <span className="tool-call-duration" data-after-badge={badgeRaw ? 'true' : undefined}>
                      {tool.durationMs}ms
                    </span>
                  )}
                </button>

                {toolFiles(tool).length > 0 && <ToolFileChips files={toolFiles(tool)} />}
                {detailOpen && (tool.output || tool.error || tool.diff || tool.input || tool.images?.length) && (
                  <div className="tool-detail-panel" data-failed={tool.status === 'failed' ? 'true' : undefined}>
                    <div className="tool-detail-actions">
                      {tool.status === 'failed' && onRetryTool && (
                        <button
                          type="button"
                          className="qv-btn tool-detail-action tool-detail-action--danger"
                          data-testid="tool-retry-btn"
                          disabled={busy}
                          aria-label={t('s26.recovery.retryTool')}
                          title={busy ? t('taskActions.stopFirst') : t('s26.recovery.retryTool')}
                          onClick={() => onRetryTool(tool)}
                        >
                          <RotateCcw size={11} aria-hidden="true" />
                          <span>{t('s26.recovery.retryTool')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="qv-btn tool-detail-action"
                        data-copied={copiedToolId === tool.id ? 'true' : undefined}
                        data-testid="tool-copy-btn"
                        aria-label={copiedToolId === tool.id ? t('transcript.copied') : t('transcript.copyDetail')}
                        title={copiedToolId === tool.id ? t('transcript.copied') : t('transcript.copyDetail')}
                        onClick={() => copyToolDetail(tool)}
                      >
                        {copiedToolId === tool.id ? <Check size={11} aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
                        <span>{copiedToolId === tool.id ? t('transcript.copied') : t('transcript.copyCode')}</span>
                      </button>
                    </div>
                    {tool.input && <JsonViewer value={tool.input} testId="tool-input-json" />}
                    {tool.output && <div className="tool-detail-output">{stripImagesMarker(tool.output)}</div>}
                    {tool.error && <div className="tool-detail-error">{tool.error}</div>}
                    {tool.images && tool.images.length > 0 && (
                      <div className="tool-detail-images">
                        {tool.images.map((img, i) => (
                          <div key={`${tool.id}-img-${i}`} className="tool-detail-image-wrap">
                            <img
                              src={img.url}
                              alt={img.label || t('s31.misc.computerScreenshot')}
                              className="tool-detail-image"
                            />
                            {(img.width || img.height) && (
                              <span className="tool-detail-image-meta">
                                {img.width ?? '?'}×{img.height ?? '?'} px
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                    {tool.diff && (() => {
                      const diff = tool.diff;
                      const hunks = computeDiffHunks(diff.before, diff.after);
                      return (
                        <div className="tool-diff">
                          <div className="tool-diff-head">
                            <span className="tool-diff-path">{diff.filePath}</span>
                            {onExplainDiff && (
                              <button
                                type="button"
                                className="qv-btn tool-detail-action tool-detail-action--accent"
                                data-testid="diff-explain-btn"
                                disabled={busy}
                                onClick={() => onExplainDiff(diff)}
                              >
                                <Sparkles size={11} aria-hidden="true" />
                                <span>{t('s26.diff.explainBtn')}</span>
                              </button>
                            )}
                          </div>
                          {hunks.length === 0 ? (
                            <div className="tool-diff-empty">{t('s28.changes.noLineDelta')}</div>
                          ) : (
                            hunks.map((hunk) => {
                              const key = `${tool.id}:${hunk.id}`;
                              const decision = hunkDecisions[key];
                              return (
                                <div
                                  key={key}
                                  data-testid="diff-hunk"
                                  data-decision={decision ?? 'pending'}
                                  style={{
                                    borderRadius: 6,
                                    border:
                                      decision === 'accepted'
                                        ? '1px solid var(--ok)'
                                        : decision === 'rejected'
                                          ? '1px solid var(--danger)'
                                          : '1px solid var(--border-subtle)',
                                    padding: 6,
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: 2,
                                  }}
                                >
                                  <div className="tool-diff-hunk-head">
                                    <span className="tool-diff-hunk-meta">
                                      @@ -{hunk.startBefore} +{hunk.startAfter}
                                    </span>
                                    <div style={{ display: 'flex', gap: 4 }}>
                                      <button
                                        type="button"
                                        className="tool-diff-btn tool-diff-btn--accept"
                                        data-active={decision === 'accepted' ? 'true' : undefined}
                                        data-testid="diff-hunk-accept"
                                        aria-pressed={decision === 'accepted'}
                                        onClick={() =>
                                          setHunkDecisions((prev) => ({
                                            ...prev,
                                            [key]: prev[key] === 'accepted' ? 'rejected' : 'accepted',
                                          }))
                                        }
                                      >
                                        {t('s26.diff.accept')}
                                      </button>
                                      <button
                                        type="button"
                                        className="tool-diff-btn tool-diff-btn--reject"
                                        data-active={decision === 'rejected' ? 'true' : undefined}
                                        data-testid="diff-hunk-reject"
                                        aria-pressed={decision === 'rejected'}
                                        onClick={() =>
                                          setHunkDecisions((prev) => ({
                                            ...prev,
                                            [key]: 'rejected',
                                          }))
                                        }
                                      >
                                        {t('s26.diff.reject')}
                                      </button>
                                    </div>
                                  </div>
                                  {hunk.removed.slice(0, 10).map((line, i) => (
                                    <div key={`r-${i}`} style={{ background: 'var(--danger-dim)', color: 'var(--danger-soft)', padding: '1px 6px', borderRadius: 4, whiteSpace: 'pre-wrap' }}>
                                      - {line}
                                    </div>
                                  ))}
                                  {hunk.added.slice(0, 10).map((line, i) => (
                                    <div key={`a-${i}`} style={{ background: 'var(--ok-dim)', color: 'var(--ok)', padding: '1px 6px', borderRadius: 4, whiteSpace: 'pre-wrap' }}>
                                      + {line}
                                    </div>
                                  ))}
                                </div>
                              );
                            })
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <ToolMedia tools={tools} />
      <PptArtifacts tools={tools} />
      <BrowserScreenshotArtifacts tools={tools} />
      <InteractiveUiArtifacts tools={tools} sessionId={sessionId} />
    </div>
  );
};
