import React, { useEffect, useRef, useState } from 'react';
import { useSettingsStore } from '../../store/settingsStore';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight, CheckCircle2, XCircle, Loader2, CircleSlash } from 'lucide-react';
import type { ToolCallItem } from '../../../shared/chat';
import { stripImagesMarker } from '../../../shared/imageTools';
import { ToolMedia } from './ToolMedia';
import { PptArtifacts } from './PptArtifact';
import { filePathsOfToolInput } from '../../../shared/filePreview';
import { fileSurfaceProps } from '../../store/previewStore';

function toolFiles(tool: ToolCallItem): string[] {
  const files = filePathsOfToolInput(tool.input);
  if (tool.artifactPath && !files.includes(tool.artifactPath)) files.push(tool.artifactPath);
  return files;
}

const ToolFileChips: React.FC<{ files: string[] }> = ({ files }) => (
  <div data-testid="tool-files" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginLeft: 22 }}>
    {files.map((f) => (
      <span
        key={f}
        className="tool-file-chip"
        data-testid="tool-file-chip"
        title={f}
        {...fileSurfaceProps(f)}
        style={{ fontSize: 11, fontFamily: 'var(--font-mono)', padding: '1px 7px', borderRadius: 6, border: '1px solid var(--border-subtle)', background: 'var(--bg-raised)', color: 'var(--text-secondary)', cursor: 'pointer', maxWidth: 360, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
      >
        {f.replace(/\\/g, '/').split('/').pop()}
      </span>
    ))}
  </div>
);

export interface ToolGroupProps {
  status: 'running' | 'done';
  startedAt: number;
  tools: ToolCallItem[];
}

export const ToolGroup: React.FC<ToolGroupProps> = ({ status, startedAt, tools }) => {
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

  return (
    <div data-testid="tool-group" data-expanded={expanded} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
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

      {expanded && tools.length > 0 && (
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
          {tools.map((tool) => {
            const detailOpen =
              Boolean(expandedToolIds[tool.id]) ||
              tool.status === 'failed' ||
              Boolean(tool.diff) ||
              Boolean(tool.images?.length);
            const beforeLines = tool.diff ? tool.diff.before.split(/\r?\n/) : [];
            const afterLines = tool.diff ? tool.diff.after.split(/\r?\n/) : [];
            const removedLines = tool.diff ? beforeLines.filter((l) => !afterLines.includes(l)) : [];
            const addedLines = tool.diff ? afterLines.filter((l) => !beforeLines.includes(l)) : [];

            return (
              <div key={tool.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <button
                  type="button"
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
                  <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>
                    Run {tool.name}
                  </span>
                  <span
                    style={{
                      color: tool.status === 'failed' ? 'var(--danger-soft)' : 'var(--text-muted)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {tool.summary}
                  </span>
                  {tool.durationMs !== undefined && (
                    <span style={{ fontSize: 11, color: 'var(--text-faint)', marginLeft: 'auto' }}>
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
                    {tool.input && (
                      <div style={{ color: 'var(--text-muted)' }}>
                        {JSON.stringify(tool.input)}
                      </div>
                    )}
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
                    {tool.diff && (
                      <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <div style={{ color: 'var(--text-muted)', marginBottom: 2 }}>{tool.diff.filePath}</div>
                        {removedLines.slice(0, 12).map((line, i) => (
                          <div key={`r-${i}`} style={{ background: 'var(--danger-dim)', color: 'var(--danger-soft)', padding: '1px 6px', borderRadius: 4, whiteSpace: 'pre-wrap' }}>
                            - {line}
                          </div>
                        ))}
                        {addedLines.slice(0, 12).map((line, i) => (
                          <div key={`a-${i}`} style={{ background: 'var(--ok-dim)', color: 'var(--ok)', padding: '1px 6px', borderRadius: 4, whiteSpace: 'pre-wrap' }}>
                            + {line}
                          </div>
                        ))}
                        {removedLines.length === 0 && addedLines.length === 0 && (
                          <div style={{ color: 'var(--text-faint)' }}>(no line delta)</div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <ToolMedia tools={tools} />
      <PptArtifacts tools={tools} />
    </div>
  );
};
