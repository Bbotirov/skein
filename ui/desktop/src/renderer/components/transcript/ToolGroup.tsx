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
  <div data-testid="tool-files" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginLeft: 22 }}>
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
    <div data-testid="tool-group" data-expanded={expanded} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            width: 'fit-content',
            fontSize: 13,
            color: failedCount > 0 && status === 'done' ? 'var(--danger-soft)' : 'var(--text-muted)',
          }}
        >
          <span
            style={{
              width: 20,
              height: 20,
              borderRadius: 6,
              border: '1px solid var(--border-default)',
              display: 'grid',
              placeItems: 'center',
              color: 'var(--text-secondary)',
            }}
          >
            {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </span>
          <span>{headerLabel}</span>
        </button>

        {expanded && failedCount > 0 && (
          <button
            type="button"
            data-testid="tool-filter-errors"
            aria-pressed={errorsOnly}
            onClick={() => setErrorsOnly((v) => !v)}
            style={{
              fontSize: 11,
              padding: '2px 8px',
              borderRadius: 9999,
              border: `1px solid ${errorsOnly ? 'var(--danger)' : 'var(--border-subtle)'}`,
              background: errorsOnly ? 'var(--danger-dim)' : 'var(--bg-raised)',
              color: errorsOnly ? 'var(--danger-soft)' : 'var(--text-muted)',
            }}
          >
            {t('transcript.errorsOnly')} ({failedCount})
          </button>
        )}
      </div>

      {expanded && visibleTools.length > 0 && (
        <div
          style={{
            marginLeft: 10,
            paddingLeft: 14,
            borderLeft: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          {visibleTools.map((tool) => {
            const detailOpen =
              Boolean(expandedToolIds[tool.id]) ||
              tool.status === 'failed' ||
              Boolean(tool.diff) ||
              Boolean(tool.images?.length);
            const badgeRaw = tool.subagent?.source || tool.subagent?.model || tool.model || turnModel;

            return (
              <div key={tool.id} data-testid="tool-call-row" data-status={tool.status} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <button
                  type="button"
                  data-testid="tool-detail-toggle"
                  aria-expanded={detailOpen}
                  onClick={() => toggleToolDetail(tool.id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 12.5,
                    color: 'var(--text-secondary)',
                    textAlign: 'left',
                  }}
                >
                  {tool.status === 'done' ? (
                    <CheckCircle2 size={14} style={{ color: 'var(--ok)', flexShrink: 0 }} />
                  ) : tool.status === 'failed' ? (
                    <XCircle size={14} style={{ color: 'var(--danger)', flexShrink: 0 }} />
                  ) : tool.status === 'aborted' ? (
                    <CircleSlash size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                  ) : (
                    <Loader2 size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                  )}
                  <span style={{ fontWeight: 500, color: 'var(--text-primary)', flexShrink: 0 }}>
                    {t('s24i.misc.runTool', { name: tool.name })}
                  </span>
                  <span
                    style={{
                      color: tool.status === 'failed' ? 'var(--danger-soft)' : 'var(--text-muted)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      minWidth: 0,
                    }}
                  >
                    {tool.summary}
                  </span>
                  {badgeRaw && (
                    <span
                      data-testid="tool-call-badge"
                      title={badgeRaw}
                      style={{
                        fontSize: 10.5,
                        padding: '1px 6px',
                        borderRadius: 9999,
                        border: '1px solid var(--border-subtle)',
                        background: 'var(--bg-raised)',
                        color: 'var(--text-muted)',
                        maxWidth: 140,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                        marginLeft: tool.durationMs === undefined ? 'auto' : 0,
                      }}
                    >
                      {shortBadgeLabel(badgeRaw)}
                    </span>
                  )}
                  {tool.durationMs !== undefined && (
                    <span style={{ fontSize: 11, color: 'var(--text-faint)', marginLeft: badgeRaw ? 4 : 'auto', flexShrink: 0 }}>
                      {tool.durationMs}ms
                    </span>
                  )}
                </button>

                {toolFiles(tool).length > 0 && <ToolFileChips files={toolFiles(tool)} />}
                {detailOpen && (tool.output || tool.error || tool.diff || tool.input || tool.images?.length) && (
                  <div
                    style={{
                      marginLeft: 22,
                      padding: '8px 10px',
                      borderRadius: 8,
                      background: 'var(--bg-raised)',
                      border: tool.status === 'failed' ? '1px solid var(--danger-dim)' : '1px solid var(--border-subtle)',
                      fontFamily: 'var(--font-mono)',
                      fontSize: 11.5,
                      lineHeight: 1.5,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                      {tool.status === 'failed' && onRetryTool && (
                        <button
                          type="button"
                          data-testid="tool-retry-btn"
                          disabled={busy}
                          aria-label={t('s26.recovery.retryTool')}
                          title={busy ? t('taskActions.stopFirst') : t('s26.recovery.retryTool')}
                          onClick={() => onRetryTool(tool)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            padding: '2px 7px',
                            borderRadius: 6,
                            border: '1px solid var(--danger)',
                            background: 'var(--bg-panel)',
                            color: 'var(--danger-soft)',
                            fontSize: 10.5,
                            fontFamily: 'var(--font-sans)',
                            cursor: busy ? 'not-allowed' : 'pointer',
                            opacity: busy ? 0.5 : 1,
                          }}
                        >
                          <RotateCcw size={11} />
                          <span>{t('s26.recovery.retryTool')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="tool-copy-btn"
                        aria-label={copiedToolId === tool.id ? t('transcript.copied') : t('transcript.copyDetail')}
                        title={copiedToolId === tool.id ? t('transcript.copied') : t('transcript.copyDetail')}
                        onClick={() => copyToolDetail(tool)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          padding: '2px 6px',
                          borderRadius: 6,
                          border: '1px solid var(--border-subtle)',
                          background: 'var(--bg-panel)',
                          color: copiedToolId === tool.id ? 'var(--ok)' : 'var(--text-muted)',
                          fontSize: 10.5,
                          fontFamily: 'var(--font-sans)',
                        }}
                      >
                        {copiedToolId === tool.id ? <Check size={11} /> : <Copy size={11} />}
                        <span>{copiedToolId === tool.id ? t('transcript.copied') : t('transcript.copyCode')}</span>
                      </button>
                    </div>
                    {tool.input && <JsonViewer value={tool.input} testId="tool-input-json" />}
                    {tool.output && (
                      <div style={{ color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>
                        {stripImagesMarker(tool.output)}
                      </div>
                    )}
                    {tool.error && (
                      <div style={{ color: 'var(--danger-soft)', whiteSpace: 'pre-wrap' }}>
                        {tool.error}
                      </div>
                    )}
                    {tool.images && tool.images.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, paddingTop: 4 }}>
                        {tool.images.map((img, i) => (
                          <div
                            key={`${tool.id}-img-${i}`}
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 4,
                              maxWidth: 360,
                            }}
                          >
                            <img
                              src={img.url}
                              alt={img.label || 'Computer Use screenshot'}
                              style={{
                                maxWidth: '100%',
                                maxHeight: 220,
                                borderRadius: 8,
                                border: '1px solid var(--border-default)',
                                objectFit: 'contain',
                                background: '#0c0d0b',
                              }}
                            />
                            {(img.width || img.height) && (
                              <span style={{ fontSize: 10.5, color: 'var(--text-faint)' }}>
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
                        <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 6, display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                            <span style={{ color: 'var(--text-muted)' }}>{diff.filePath}</span>
                            {onExplainDiff && (
                              <button
                                type="button"
                                data-testid="diff-explain-btn"
                                disabled={busy}
                                onClick={() => onExplainDiff(diff)}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  padding: '2px 7px',
                                  borderRadius: 6,
                                  border: '1px solid var(--border-subtle)',
                                  background: 'var(--bg-panel)',
                                  color: 'var(--accent)',
                                  fontSize: 10.5,
                                  fontFamily: 'var(--font-sans)',
                                  cursor: busy ? 'not-allowed' : 'pointer',
                                  opacity: busy ? 0.5 : 1,
                                }}
                              >
                                <Sparkles size={11} />
                                <span>{t('s26.diff.explainBtn')}</span>
                              </button>
                            )}
                          </div>
                          {hunks.length === 0 ? (
                            <div style={{ color: 'var(--text-faint)' }}>(no line delta)</div>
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
                                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 2 }}>
                                    <span style={{ fontSize: 10.5, color: 'var(--text-faint)' }}>
                                      @@ -{hunk.startBefore} +{hunk.startAfter}
                                    </span>
                                    <div style={{ display: 'flex', gap: 4 }}>
                                      <button
                                        type="button"
                                        data-testid="diff-hunk-accept"
                                        aria-pressed={decision === 'accepted'}
                                        onClick={() =>
                                          setHunkDecisions((prev) => ({
                                            ...prev,
                                            [key]: prev[key] === 'accepted' ? 'rejected' : 'accepted',
                                          }))
                                        }
                                        style={{
                                          padding: '1px 6px',
                                          borderRadius: 5,
                                          border: '1px solid var(--ok)',
                                          background: decision === 'accepted' ? 'var(--ok-dim)' : 'transparent',
                                          color: 'var(--ok)',
                                          fontSize: 10,
                                          fontFamily: 'var(--font-sans)',
                                        }}
                                      >
                                        {t('s26.diff.accept')}
                                      </button>
                                      <button
                                        type="button"
                                        data-testid="diff-hunk-reject"
                                        aria-pressed={decision === 'rejected'}
                                        onClick={() =>
                                          setHunkDecisions((prev) => ({
                                            ...prev,
                                            [key]: 'rejected',
                                          }))
                                        }
                                        style={{
                                          padding: '1px 6px',
                                          borderRadius: 5,
                                          border: '1px solid var(--danger)',
                                          background: decision === 'rejected' ? 'var(--danger-dim)' : 'transparent',
                                          color: 'var(--danger-soft)',
                                          fontSize: 10,
                                          fontFamily: 'var(--font-sans)',
                                        }}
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
