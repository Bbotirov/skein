import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, Maximize2, Minimize2, RotateCw, Sparkles } from 'lucide-react';
import type { ToolCallItem } from '../../../shared/chat';
import { usePreviewStore } from '../../store/previewStore';
import { McpAppFrame } from '../mcpApps/McpAppFrame';

const MARKER_RE = /^SKEIN_UI_ARTIFACT:(\{[^\r\n]+\})/m;

export interface ParsedUiArtifactMeta {
  id: string;
  title: string;
  path: string;
  statePath?: string;
  allowedTools?: string[];
}

export function extractUiArtifacts(tools: ToolCallItem[]): ParsedUiArtifactMeta[] {
  const byId = new Map<string, ParsedUiArtifactMeta>();
  for (const tool of tools) {
    if (tool.status === 'failed' || tool.status === 'aborted' || !tool.output) continue;
    const m = MARKER_RE.exec(tool.output);
    if (!m) continue;
    try {
      const meta = JSON.parse(m[1]) as Partial<ParsedUiArtifactMeta>;
      if (typeof meta.id === 'string' && typeof meta.path === 'string') {
        byId.set(meta.id, {
          id: meta.id,
          title: typeof meta.title === 'string' && meta.title ? meta.title : meta.id,
          path: meta.path,
          statePath: meta.statePath,
          allowedTools: Array.isArray(meta.allowedTools) ? meta.allowedTools : undefined,
        });
      }
    } catch {
      // ignore malformed markers
    }
  }
  return [...byId.values()];
}

export const InteractiveUiArtifactCard: React.FC<{
  artifact: ParsedUiArtifactMeta;
  sessionId?: string;
}> = ({ artifact, sessionId }) => {
  const { t } = useTranslation();
  const sid = sessionId || '__composer__';
  const [expanded, setExpanded] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doc, setDoc] = useState<{
    html: string;
    title: string;
    allowedTools: string[];
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await window.qoder.mcpApp.readArtifact(sid, artifact.path);
      if (!res.ok || !res.html) {
        setDoc(null);
        setError(res.error ?? t('s22b.mcpApp.errorFallback'));
      } else {
        setDoc({
          html: res.html,
          title: res.title ?? artifact.title,
          allowedTools: res.allowedTools ?? artifact.allowedTools ?? ['ui_save_state', 'ui_get_state'],
        });
      }
    } catch (err) {
      setDoc(null);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [sid, artifact.path, artifact.title, artifact.allowedTools, t]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div
      className="mcp-app-artifact-card"
      data-testid="interactive-ui-artifact"
      data-artifact-id={artifact.id}
      data-path={artifact.path}
    >
      <div className="mcp-app-artifact-header">
        <div className="mcp-app-artifact-title-row">
          <Sparkles size={13} />
          <span className="mcp-app-artifact-title">{doc?.title ?? artifact.title}</span>
          <span className="files-badge">{t('s22b.mcpApp.interactiveArtifact')}</span>
        </div>
        <div className="mcp-app-artifact-actions">
          <button
            type="button"
            className="qv-btn"
            data-testid="interactive-ui-preview"
            onClick={() => void usePreviewStore.getState().openPreview(artifact.path, sessionId)}
          >
            <Eye size={12} /> {t('s22b.mcpApp.openSource')}
          </button>
          <button
            type="button"
            className="qv-btn"
            data-testid="interactive-ui-reload"
            aria-label={t('s22b.mcpApp.reload')}
            onClick={() => void load()}
          >
            <RotateCw size={12} />
          </button>
          <button
            type="button"
            className="qv-btn"
            data-testid="interactive-ui-toggle"
            aria-label={expanded ? t('s22b.mcpApp.collapse') : t('s22b.mcpApp.expand')}
            onClick={() => setExpanded((e) => !e)}
          >
            {expanded ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
          </button>
        </div>
      </div>

      {expanded && (
        <McpAppFrame
          title={doc?.title ?? artifact.title}
          srcDoc={doc?.html ?? null}
          loading={loading}
          error={error}
          allowlist={doc?.allowedTools ?? artifact.allowedTools ?? ['ui_save_state', 'ui_get_state']}
          initialHeight={280}
          testId={`interactive-ui-${artifact.id}`}
          onReload={() => void load()}
          onSaveState={async (state) => {
            const res = await window.qoder.mcpApp.saveArtifactState(sid, artifact.path, state);
            if (!res.ok) {
              throw Object.assign(new Error(res.error ?? 'Failed to save state'), {
                code: res.code ?? 'EXECUTION_ERROR',
              });
            }
            return { saved: true, state: res.state };
          }}
          onLoadState={async () => {
            const res = await window.qoder.mcpApp.readArtifact(sid, artifact.path);
            return res.ok ? res.state : {};
          }}
          onInvokeTool={async (toolName, args) => {
            const res = await window.qoder.mcpApp.callArtifactTool(sid, artifact.path, toolName, args);
            if (!res.ok) {
              throw Object.assign(new Error(res.error ?? 'Tool execution failed'), {
                code: res.code ?? 'EXECUTION_ERROR',
              });
            }
            return res.result;
          }}
        />
      )}
    </div>
  );
};

export const InteractiveUiArtifacts: React.FC<{
  tools: ToolCallItem[];
  sessionId?: string;
}> = ({ tools, sessionId }) => {
  const artifacts = useMemo(() => extractUiArtifacts(tools), [tools]);
  if (artifacts.length === 0) return null;
  return (
    <div className="mcp-app-artifact-list" data-testid="interactive-ui-artifacts">
      {artifacts.map((art) => (
        <InteractiveUiArtifactCard key={art.id} artifact={art} sessionId={sessionId} />
      ))}
    </div>
  );
};
