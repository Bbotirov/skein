import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Puzzle, RotateCw, ShieldCheck, X } from 'lucide-react';
import { useMcpAppStore } from '../../store/mcpAppStore';
import { ModalShell } from '../ui/Modal';
import { onTabListKeyDown } from '../ui/tabList';
import { McpAppFrame } from './McpAppFrame';

export const PluginAppModal: React.FC = () => {
  const { t } = useTranslation();
  const pluginId = useMcpAppStore((s) => s.activePluginId);
  const resourceId = useMcpAppStore((s) => s.activeResourceId);
  const openPluginApp = useMcpAppStore((s) => s.openPluginApp);
  const closePluginApp = useMcpAppStore((s) => s.closePluginApp);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<{
    html: string;
    title: string;
    allowedTools: string[];
    resources: Array<{ id: string; title?: string }>;
  } | null>(null);

  const load = useCallback(async () => {
    if (!pluginId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await window.qoder.mcpApp.readPluginUi(pluginId, resourceId);
      if (!res.ok || !res.html) {
        setData(null);
        setError(res.error ?? t('s22b.mcpApp.errorFallback'));
      } else {
        setData({
          html: res.html,
          title: res.title ?? pluginId,
          allowedTools: res.allowedTools ?? [],
          resources: res.resources ?? [],
        });
      }
    } catch (err) {
      setData(null);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [pluginId, resourceId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!pluginId) return null;

  return (
    <ModalShell
      onClose={closePluginApp}
      label={`${pluginId} — ${t('s22b.mcpApp.title')}`}
      testId="plugin-mcp-app-modal"
      className="modal-card mcp-app-modal-card"
    >
      <div className="mcp-app-modal">
        <div className="mcp-app-modal-header">
          <div className="mcp-app-modal-title-group">
            <Puzzle size={16} />
            <span className="mcp-app-modal-title" data-testid="plugin-mcp-app-title">
              {data?.title ?? pluginId}
            </span>
            <span className="files-badge" data-testid="plugin-mcp-app-sandbox">
              <ShieldCheck size={11} /> {t('s22b.mcpApp.sandboxNotice')}
            </span>
          </div>
          <div className="mcp-app-modal-actions">
            {data && data.resources.length > 1 && (
              <div className="mcp-app-resource-tabs" role="tablist" aria-label={t('s22b.mcpApp.title')} onKeyDown={onTabListKeyDown}>
                {data.resources.map((r, idx) => {
                  const active = (resourceId ?? data.resources[0]?.id) === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      role="tab"
                      id={`mcp-app-tab-${idx}`}
                      aria-controls="mcp-app-panel"
                      tabIndex={active ? 0 : -1}
                      aria-selected={active}
                      className={`qv-btn ${active ? 'qv-btn-accent' : ''}`}
                      onClick={() => openPluginApp(pluginId, r.id)}
                    >
                      {r.title ?? r.id}
                    </button>
                  );
                })}
              </div>
            )}
            <button
              type="button"
              className="qv-btn"
              data-testid="plugin-mcp-app-reload"
              aria-label={t('s22b.mcpApp.reload')}
              onClick={() => void load()}
            >
              <RotateCw size={13} />
            </button>
            <button
              type="button"
              className="qv-btn"
              data-testid="plugin-mcp-app-close"
              aria-label={t('s22b.mcpApp.close')}
              onClick={closePluginApp}
            >
              <X size={14} />
            </button>
          </div>
        </div>

        <div className="mcp-app-allowlist-bar" data-testid="plugin-mcp-app-allowlist">
          <span>{t('s22b.mcpApp.allowedToolsLabel')}:</span>
          {data && data.allowedTools.length > 0 ? (
            data.allowedTools.map((tool) => (
              <code key={tool} className="files-badge">
                {tool}
              </code>
            ))
          ) : (
            <span className="mcp-app-muted">{t('s22b.mcpApp.noAllowedTools')}</span>
          )}
        </div>

        <div
          className="mcp-app-modal-body"
          id="mcp-app-panel"
          role="tabpanel"
          aria-labelledby={`mcp-app-tab-${data ? Math.max(0, data.resources.findIndex((r) => r.id === (resourceId ?? data.resources[0]?.id))) : 0}`}
        >
          <McpAppFrame
            title={`${pluginId} — ${data?.title ?? t('s28.plugins.mcpApp')}`}
            srcDoc={data?.html ?? null}
            loading={loading}
            error={error}
            allowlist={data?.allowedTools ?? []}
            initialHeight={420}
            testId="plugin-mcp-app-frame"
            onReload={() => void load()}
            onInvokeTool={async (toolName, args, timeoutMs) => {
              const res = await window.qoder.mcpApp.callPluginTool(pluginId, toolName, args, timeoutMs);
              if (!res.ok) {
                throw Object.assign(new Error(res.error ?? 'Tool execution failed'), {
                  code: res.code ?? 'EXECUTION_ERROR',
                });
              }
              return res.result;
            }}
          />
        </div>
      </div>
    </ModalShell>
  );
};
