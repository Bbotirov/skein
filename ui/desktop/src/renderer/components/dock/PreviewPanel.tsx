import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, ExternalLink, FileText, FolderOpen, RotateCw, X } from 'lucide-react';
import { PREVIEW_TEXT_LIMIT_BYTES, type PreviewGrant } from '../../../shared/filePreview';
import { formatFileSize } from '../../../shared/dnd';
import { runFileAction, usePreviewStore, type PreviewTab } from '../../store/previewStore';
import { CodeBlock, MarkdownContent } from '../transcript/MarkdownContent';

const iconBtn: React.CSSProperties = { display: 'inline-grid', placeItems: 'center', width: 26, height: 26, borderRadius: 6, color: 'var(--text-secondary)' };

/** Zoom with the wheel around the cursor, drag to pan, double-click to reset. */
function ImageView({ grant }: { grant: PreviewGrant }) {
  const { t } = useTranslation();
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return undefined;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const cx = e.clientX - rect.left - rect.width / 2;
      const cy = e.clientY - rect.top - rect.height / 2;
      setScale((prev) => {
        const next = Math.min(16, Math.max(0.1, prev * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
        const k = next / prev;
        setOffset((o) => ({ x: cx - (cx - o.x) * k, y: cy - (cy - o.y) * k }));
        return next;
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  return (
    <div
      ref={boxRef}
      data-testid="preview-image-box"
      data-scale={scale.toFixed(3)}
      title={t('preview.zoomHint')}
      onMouseDown={(e) => {
        drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
      }}
      onMouseMove={(e) => {
        if (!drag.current) return;
        setOffset({ x: drag.current.ox + e.clientX - drag.current.x, y: drag.current.oy + e.clientY - drag.current.y });
      }}
      onMouseUp={() => (drag.current = null)}
      onMouseLeave={() => (drag.current = null)}
      onDoubleClick={() => {
        setScale(1);
        setOffset({ x: 0, y: 0 });
      }}
      style={{
        flex: 1,
        minHeight: 0,
        overflow: 'hidden',
        display: 'grid',
        placeItems: 'center',
        cursor: drag.current ? 'grabbing' : 'grab',
        background: 'repeating-conic-gradient(var(--bg-raised) 0% 25%, var(--bg-container) 0% 50%) 50% / 16px 16px',
        borderRadius: 8,
      }}
    >
      <img
        data-testid="preview-image"
        src={grant.url}
        alt={grant.name}
        draggable={false}
        style={{
          maxWidth: '100%',
          maxHeight: '100%',
          transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
          transformOrigin: 'center',
          userSelect: 'none',
        }}
      />
    </div>
  );
}

type TextState = { status: 'loading' } | { status: 'ok'; text: string; truncated: boolean } | { status: 'error'; code: number; message: string };

function useFileText(grant: PreviewGrant): TextState {
  const [state, setState] = useState<TextState>({ status: 'loading' });
  useEffect(() => {
    let alive = true;
    setState({ status: 'loading' });
    const truncated = grant.size > PREVIEW_TEXT_LIMIT_BYTES;
    const headers: Record<string, string> = truncated ? { Range: `bytes=0-${PREVIEW_TEXT_LIMIT_BYTES - 1}` } : {};
    fetch(grant.url, { headers })
      .then(async (res) => {
        if (!res.ok) throw Object.assign(new Error(await res.text()), { code: res.status });
        const text = await res.text();
        if (alive) setState({ status: 'ok', text, truncated });
      })
      .catch((err: Error & { code?: number }) => {
        if (alive) setState({ status: 'error', code: err.code ?? 0, message: err.message });
      });
    return () => {
      alive = false;
    };
  }, [grant.url, grant.size]);
  return state;
}

function TextView({ grant }: { grant: PreviewGrant }) {
  const { t } = useTranslation();
  const state = useFileText(grant);
  const reload = usePreviewStore((s) => s.reloadTab);
  if (state.status === 'loading') return <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>…</div>;
  if (state.status === 'error') {
    return (
      <div data-testid="preview-error" style={{ fontSize: 12.5, color: 'var(--danger-soft)', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span>{state.code === 409 ? t('preview.changed') : t('preview.loadFailed', { error: state.message })}</span>
        <button type="button" className="qv-btn" style={{ alignSelf: 'flex-start' }} onClick={() => void reload(grant.grantId)}>
          <RotateCw size={13} /> {t('preview.reload')}
        </button>
      </div>
    );
  }
  return (
    <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }} className="selectable-text">
      {state.truncated && (
        <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 6 }}>{t('preview.truncated', { size: formatFileSize(PREVIEW_TEXT_LIMIT_BYTES) })}</div>
      )}
      {grant.kind === 'markdown' ? (
        <div data-testid="preview-markdown" style={{ fontSize: 13.5, lineHeight: 1.6 }}>
          <MarkdownContent content={state.text} />
        </div>
      ) : (
        <div data-testid="preview-code" data-language={grant.language ?? 'text'}>
          <CodeBlock code={state.text} lang={grant.language ?? 'text'} />
        </div>
      )}
    </div>
  );
}

function PreviewBody({ grant }: { grant: PreviewGrant }) {
  const { t } = useTranslation();
  if (!grant.fitsInline) {
    return (
      <div data-testid="preview-too-large" style={{ fontSize: 12.5, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <span>{t('preview.tooLarge', { size: formatFileSize(grant.size) })}</span>
        <button type="button" className="qv-btn" style={{ alignSelf: 'flex-start' }} onClick={() => void runFileAction(grant.path, 'open')}>
          <ExternalLink size={13} /> {t('preview.open')}
        </button>
      </div>
    );
  }
  switch (grant.kind) {
    case 'image':
      return <ImageView key={grant.grantId} grant={grant} />;
    case 'video':
      return (
        <video data-testid="preview-video" key={grant.grantId} src={grant.url} controls style={{ width: '100%', maxHeight: '100%', borderRadius: 8, background: '#000' }} />
      );
    case 'audio':
      return <audio data-testid="preview-audio" key={grant.grantId} src={grant.url} controls style={{ width: '100%' }} />;
    case 'pdf':
      return (
        <iframe
          data-testid="preview-pdf"
          key={grant.grantId}
          title={grant.name}
          src={grant.url}
          style={{ flex: 1, minHeight: 0, width: '100%', border: '1px solid var(--border-subtle)', borderRadius: 8, background: '#fff' }}
        />
      );
    case 'html':
      return (
        <iframe
          data-testid="preview-html"
          key={grant.grantId}
          title={grant.name}
          src={grant.url}
          sandbox=""
          referrerPolicy="no-referrer"
          style={{ flex: 1, minHeight: 0, width: '100%', border: '1px solid var(--border-subtle)', borderRadius: 8, background: '#fff' }}
        />
      );
    case 'markdown':
    case 'code':
    case 'text':
      return <TextView key={grant.grantId} grant={grant} />;
    default:
      return (
        <div data-testid="preview-none" style={{ fontSize: 12.5, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <span>{t('preview.noPreview')}</span>
          <button type="button" className="qv-btn" style={{ alignSelf: 'flex-start' }} onClick={() => void runFileAction(grant.path, 'open')}>
            <ExternalLink size={13} /> {t('preview.open')}
          </button>
        </div>
      );
  }
}

/**
 * S20-C. Preview in the right dock: up to five tabs, header with size/path and file actions,
 * Esc or × closes it and returns focus where it was.
 */
export function PreviewPanel({ floating = false }: { floating?: boolean }) {
  const { t } = useTranslation();
  const tabs = usePreviewStore((s) => s.tabs);
  const activeId = usePreviewStore((s) => s.activeGrantId);
  const activate = usePreviewStore((s) => s.activate);
  const closeTab = usePreviewStore((s) => s.closeTab);
  const closePanel = usePreviewStore((s) => s.closePanel);
  const active: PreviewTab | undefined = tabs.find((x) => x.grant.grantId === activeId) ?? tabs[tabs.length - 1];

  const onKey = useCallback(
    (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('.modal-backdrop, [data-testid="file-context-menu"]')) return;
      e.preventDefault();
      closePanel();
    },
    [closePanel],
  );
  useEffect(() => {
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onKey]);

  if (!active) return null;
  const g = active.grant;

  return (
    <aside
      data-testid="preview-panel"
      data-kind={g.kind}
      data-floating={floating ? 'true' : 'false'}
      aria-label={t('preview.title')}
      style={{
        width: floating ? 'min(520px, calc(100vw - 72px))' : 460,
        borderLeft: '1px solid var(--border-subtle)',
        background: 'var(--bg-container)',
        display: 'flex',
        flexDirection: 'column',
        flexShrink: 0,
        minHeight: 0,
        ...(floating
          ? { position: 'fixed', right: 56, top: 52, bottom: 8, zIndex: 250, borderRadius: 12, border: '1px solid var(--border-default)', boxShadow: '0 12px 40px rgba(0,0,0,0.4)' }
          : {}),
      }}
    >
      <div role="tablist" data-testid="preview-tabs" style={{ display: 'flex', alignItems: 'stretch', gap: 2, padding: '6px 6px 0', borderBottom: '1px solid var(--border-subtle)', overflowX: 'auto' }}>
        {tabs.map((tab) => {
          const on = tab.grant.grantId === g.grantId;
          return (
            <div
              key={tab.grant.grantId}
              role="tab"
              aria-selected={on}
              data-testid="preview-tab"
              data-active={on ? 'true' : 'false'}
              title={tab.grant.path}
              onClick={() => activate(tab.grant.grantId)}
              onAuxClick={(e) => e.button === 1 && closeTab(tab.grant.grantId)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                maxWidth: 160,
                padding: '4px 4px 5px 9px',
                fontSize: 12,
                borderRadius: '7px 7px 0 0',
                cursor: 'pointer',
                background: on ? 'var(--bg-raised)' : 'transparent',
                color: on ? 'var(--text-primary)' : 'var(--text-muted)',
                borderBottom: on ? '2px solid var(--accent)' : '2px solid transparent',
              }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tab.grant.name}</span>
              <button
                type="button"
                aria-label={t('preview.closeTab')}
                data-testid="preview-tab-close"
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(tab.grant.grantId);
                }}
                style={{ ...iconBtn, width: 18, height: 18 }}
              >
                <X size={11} />
              </button>
            </div>
          );
        })}
      </div>

      <div style={{ padding: '10px 12px 8px', display: 'flex', alignItems: 'flex-start', gap: 8, borderBottom: '1px solid var(--border-subtle)' }}>
        <FileText size={15} style={{ color: 'var(--text-muted)', flexShrink: 0, marginTop: 2 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div data-testid="preview-name" style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {g.name}
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', display: 'flex', gap: 6, minWidth: 0 }}>
            <span data-testid="preview-size" style={{ flexShrink: 0 }}>{formatFileSize(g.size)}</span>
            <span data-testid="preview-path" title={g.path} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', direction: 'rtl', textAlign: 'left' }}>
              {g.relativePath ?? g.path}
            </span>
          </div>
        </div>
        <button type="button" style={iconBtn} title={t('preview.open')} aria-label={t('preview.open')} data-testid="preview-open" onClick={() => void runFileAction(g.path, 'open', active.sessionId)}>
          <ExternalLink size={14} />
        </button>
        <button type="button" style={iconBtn} title={t('preview.showInFolder')} aria-label={t('preview.showInFolder')} data-testid="preview-reveal" onClick={() => void runFileAction(g.path, 'reveal', active.sessionId)}>
          <FolderOpen size={14} />
        </button>
        <button type="button" style={iconBtn} title={t('preview.copyPath')} aria-label={t('preview.copyPath')} data-testid="preview-copy-path" onClick={() => void runFileAction(g.path, 'copyPath', active.sessionId)}>
          <Copy size={14} />
        </button>
        <button type="button" style={iconBtn} title={t('preview.close')} aria-label={t('preview.close')} data-testid="preview-close" onClick={closePanel}>
          <X size={15} />
        </button>
      </div>

      <div style={{ flex: 1, minHeight: 0, padding: 12, display: 'flex', flexDirection: 'column' }}>
        <PreviewBody grant={g} />
      </div>
    </aside>
  );
}
