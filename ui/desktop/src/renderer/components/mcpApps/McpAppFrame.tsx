import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RotateCw } from 'lucide-react';
import {
  createBridgeDispatcher,
  MCP_APP_BRIDGE_CHANNEL,
  MCP_APP_BRIDGE_VERSION,
} from '../../../shared/mcpAppBridge';
import { LoadingState } from '../ui/LoadingState';

export interface McpAppFrameProps {
  title: string;
  srcDoc: string | null;
  loading?: boolean;
  error?: string | null;
  allowlist: string[];
  initialHeight?: number;
  testId?: string;
  onInvokeTool?: (toolName: string, args: Record<string, unknown>, timeoutMs: number) => Promise<unknown>;
  onSaveState?: (state: unknown) => Promise<unknown>;
  onLoadState?: () => Promise<unknown>;
  onReload?: () => void;
}

export const McpAppFrame: React.FC<McpAppFrameProps> = ({
  title,
  srcDoc,
  loading = false,
  error = null,
  allowlist,
  initialHeight = 320,
  testId = 'mcp-app-frame',
  onInvokeTool,
  onSaveState,
  onLoadState,
  onReload,
}) => {
  const { t } = useTranslation();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [frameHeight, setFrameHeight] = useState(initialHeight);
  const [loaded, setLoaded] = useState(false);

  const invokeRef = useRef(onInvokeTool);
  const saveRef = useRef(onSaveState);
  const loadRef = useRef(onLoadState);
  invokeRef.current = onInvokeTool;
  saveRef.current = onSaveState;
  loadRef.current = onLoadState;

  useEffect(() => {
    setLoaded(false);
  }, [srcDoc]);

  const dispatcher = useMemo(
    () =>
      createBridgeDispatcher({
        allowlist,
        invokeTool: (name, args, timeoutMs) =>
          invokeRef.current
            ? invokeRef.current(name, args, timeoutMs)
            : Promise.reject(new Error('Tool handler unavailable')),
        saveState: (state) =>
          saveRef.current
            ? saveRef.current(state)
            : Promise.reject(new Error('State persistence unavailable')),
        loadState: () =>
          loadRef.current
            ? loadRef.current()
            : Promise.resolve({}),
        onResize: (h) => setFrameHeight(Math.max(140, Math.min(720, Math.round(h)))),
      }),
    [allowlist],
  );

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      const win = iframeRef.current?.contentWindow;
      if (!win || ev.source !== win) return;
      const data = ev.data as { channel?: unknown; version?: unknown } | null;
      if (!data || data.channel !== MCP_APP_BRIDGE_CHANNEL || data.version !== MCP_APP_BRIDGE_VERSION) return;
      void dispatcher.dispatch(data).then((response) => {
        if (response && iframeRef.current?.contentWindow === win) {
          win.postMessage(response, '*');
        }
      });
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [dispatcher]);

  if (loading) {
    return <LoadingState label={t('s22b.mcpApp.loading')} skeletonLines={3} testId={`${testId}-loading`} />;
  }

  if (error || !srcDoc) {
    return (
      <div className="pv-notice pv-notice--error" data-testid={`${testId}-error`}>
        <span>{error ?? t('s22b.mcpApp.errorFallback')}</span>
        {onReload && (
          <button type="button" className="qv-btn" onClick={onReload}>
            <RotateCw size={12} /> {t('s22b.mcpApp.reload')}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="mcp-app-frame-wrap" data-testid={testId}>
      {!loaded && <LoadingState compact label={t('s22b.mcpApp.loading')} />}
      <iframe
        ref={iframeRef}
        title={title}
        srcDoc={srcDoc}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        className="mcp-app-iframe"
        data-testid={`${testId}-iframe`}
        style={{ height: frameHeight, display: loaded ? 'block' : 'none' }}
        onLoad={() => setLoaded(true)}
      />
    </div>
  );
};
