import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AppWindow,
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  Copy,
  ExternalLink,
  FolderOpen,
  Globe,
  Link2,
  ListOrdered,
  ListTree,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  PenLine,
  Plus,
  RotateCw,
  Save,
  Scan,
  Share2,
  SquareCode,
  WrapText,
  X,
  XSquare,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from 'lucide-react';
import { PREVIEW_TEXT_LIMIT_BYTES, type FileActionKind, type PreviewGrant } from '../../../shared/filePreview';
import { hasTextContent } from '../../../shared/fileMenu';
import { formatFileSize } from '../../../shared/dnd';
import { addFileToChat, composerAvailable, runFileAction, usePreviewStore, type PreviewTab } from '../../store/previewStore';
import { SIDE_PANEL_WIDTH, useAppStore } from '../../store/appStore';
import { ResizeHandle } from '../ui/ResizeHandle';
import { useBrowserStore } from '../../store/browserStore';
import { CodeBlock, MarkdownContent } from '../transcript/MarkdownContent';
import { FileTypeTile, fileTypeVisual } from '../files/FileCard';
import { Select } from '../ui/Select';
import { ModalShell } from '../ui/Modal';
import { ImageAnnotator } from './ImageAnnotator';
import { isOfficePreviewKind, OfficeTools, OfficeView, useOfficePreview, type OfficeViewControls } from './OfficePreview';

const ZOOM_STEP = 1.25;
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

/** Toolbar icon button: tooltip with its shortcut, pressed state for toggles. */
export function ToolButton({
  icon: Icon,
  label,
  shortcut,
  testId,
  onClick,
  pressed,
  disabled,
  size = 15,
}: {
  icon: LucideIcon;
  label: string;
  shortcut?: string;
  testId: string;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  size?: number;
}) {
  const tip = shortcut ? `${label} (${shortcut})` : label;
  return (
    <button
      type="button"
      className="pv-btn"
      data-testid={testId}
      title={tip}
      aria-label={label}
      aria-pressed={pressed}
      aria-keyshortcuts={shortcut}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon size={size} strokeWidth={1.75} />
    </button>
  );
}

// ---------------------------------------------------------------------------
// Image: zoom in/out/fit/100 %, rotate, size; wheel zoom around the cursor, drag to pan.
// ---------------------------------------------------------------------------
interface ImageControls {
  scale: number;
  rotation: number;
  setScale: (fn: (s: number) => number) => void;
  fit: () => void;
  actual: () => void;
  rotate: () => void;
}

function useImageControls(): ImageControls & {
  offset: { x: number; y: number };
  setOffset: React.Dispatch<React.SetStateAction<{ x: number; y: number }>>;
  imgRef: React.RefObject<HTMLImageElement | null>;
  natural: { w: number; h: number } | null;
  setNatural: (n: { w: number; h: number } | null) => void;
} {
  const [scale, setScaleState] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const clamp = (v: number) => Math.min(16, Math.max(0.1, v));
  return {
    scale,
    rotation,
    offset,
    setOffset,
    imgRef,
    natural,
    setNatural,
    setScale: (fn) => setScaleState((s) => clamp(fn(s))),
    fit: () => {
      setScaleState(1);
      setOffset({ x: 0, y: 0 });
    },
    actual: () => {
      const img = imgRef.current;
      // scale 1 is "fit": the 100 % scale is natural pixels over the fitted width.
      if (img && img.offsetWidth > 0) setScaleState(clamp(img.naturalWidth / img.offsetWidth));
      setOffset({ x: 0, y: 0 });
    },
    rotate: () => setRotation((r) => (r + 90) % 360),
  };
}

type ImageState = ReturnType<typeof useImageControls>;

function ImageView({ grant, c }: { grant: PreviewGrant; c: ImageState }) {
  const { t } = useTranslation();
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const { setScale, setOffset } = c;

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
  }, [setScale, setOffset]);

  return (
    <div
      ref={boxRef}
      className="pv-image-box"
      data-testid="preview-image-box"
      data-scale={c.scale.toFixed(3)}
      data-rotation={c.rotation}
      title={t('preview.zoomHint')}
      onMouseDown={(e) => {
        drag.current = { x: e.clientX, y: e.clientY, ox: c.offset.x, oy: c.offset.y };
      }}
      onMouseMove={(e) => {
        if (!drag.current) return;
        c.setOffset({ x: drag.current.ox + e.clientX - drag.current.x, y: drag.current.oy + e.clientY - drag.current.y });
      }}
      onMouseUp={() => (drag.current = null)}
      onMouseLeave={() => (drag.current = null)}
      onDoubleClick={c.fit}
    >
      <img
        ref={c.imgRef}
        data-testid="preview-image"
        src={grant.url}
        alt={grant.name}
        draggable={false}
        onLoad={(e) => c.setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
        style={{
          maxWidth: '100%',
          maxHeight: '100%',
          transform: `translate(${c.offset.x}px, ${c.offset.y}px) scale(${c.scale}) rotate(${c.rotation}deg)`,
          transformOrigin: 'center',
          transition: drag.current ? undefined : 'transform 140ms ease-out',
          userSelect: 'none',
        }}
      />
    </div>
  );
}

function ImageTools({
  c,
  annotating,
  onToggleAnnotate,
}: {
  c: ImageState;
  annotating: boolean;
  onToggleAnnotate: () => void;
}) {
  const { t } = useTranslation();
  const img = c.imgRef.current;
  const percent = img && img.naturalWidth > 0 && img.offsetWidth > 0 ? Math.round((c.scale * img.offsetWidth * 100) / img.naturalWidth) : Math.round(c.scale * 100);
  return (
    <>
      <ToolButton
        icon={PenLine}
        label={annotating ? t('s22b.canvas.stopAnnotating') : t('s22b.canvas.annotate')}
        testId="preview-annotate-toggle"
        pressed={annotating}
        onClick={onToggleAnnotate}
      />
      <span className="pv-divider" />
      <ToolButton icon={ZoomOut} label={t('preview.tools.zoomOut')} shortcut="-" testId="preview-zoom-out" disabled={annotating} onClick={() => c.setScale((s) => s / ZOOM_STEP)} />
      <span className="pv-readout" data-testid="preview-zoom-level">{percent}%</span>
      <ToolButton icon={ZoomIn} label={t('preview.tools.zoomIn')} shortcut="+" testId="preview-zoom-in" disabled={annotating} onClick={() => c.setScale((s) => s * ZOOM_STEP)} />
      <ToolButton icon={Scan} label={t('preview.tools.fit')} shortcut="0" testId="preview-zoom-fit" disabled={annotating} onClick={c.fit} />
      <button type="button" className="pv-btn pv-btn--text" data-testid="preview-zoom-actual" title={`${t('preview.tools.actual')} (1)`} aria-keyshortcuts="1" disabled={annotating} onClick={c.actual}>
        1:1
      </button>
      <ToolButton icon={RotateCw} label={t('preview.tools.rotate')} shortcut="R" testId="preview-rotate" disabled={annotating} onClick={c.rotate} />
      <span className="pv-spacer" />
      {c.natural && (
        <span className="pv-readout pv-readout--muted" data-testid="preview-dimensions">
          {c.natural.w} × {c.natural.h}
        </span>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Text, code and Markdown
// ---------------------------------------------------------------------------
type TextState = { status: 'loading' } | { status: 'ok'; text: string; truncated: boolean } | { status: 'error'; code: number; message: string };

function useFileText(grant: PreviewGrant, enabled: boolean): TextState {
  const [state, setState] = useState<TextState>({ status: 'loading' });
  useEffect(() => {
    if (!enabled) return undefined;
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
  }, [grant.url, grant.size, enabled]);
  return state;
}

/** Headings of a Markdown file, outside code fences. */
export function markdownHeadings(text: string): Array<{ level: number; title: string }> {
  const out: Array<{ level: number; title: string }> = [];
  let fence = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (fence) continue;
    const m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) out.push({ level: m[1].length, title: m[2] });
  }
  return out;
}

interface TextOptions {
  wrap: boolean;
  lineNumbers: boolean;
  toc: boolean;
  source: boolean;
}

function TextView({ grant, state, opts, line }: { grant: PreviewGrant; state: TextState; opts: TextOptions; line?: number }) {
  const { t } = useTranslation();
  const reload = usePreviewStore((s) => s.reloadTab);
  const bodyRef = useRef<HTMLDivElement>(null);
  const headings = useMemo(() => (state.status === 'ok' && grant.kind === 'markdown' ? markdownHeadings(state.text) : []), [state, grant.kind]);
  const asSource = grant.kind !== 'markdown' || opts.source;
  useEffect(() => {
    if (!line || state.status !== 'ok' || !asSource) return;
    const el = bodyRef.current?.querySelectorAll<HTMLElement>('.line')[line - 1];
    if (!el) return;
    el.classList.add('pv-line-target');
    el.scrollIntoView({ block: 'center' });
  }, [line, state, asSource, grant.grantId]);

  if (state.status === 'loading') return <div className="pv-skeleton" aria-busy="true" />;
  if (state.status === 'error') {
    return (
      <div data-testid="preview-error" className="pv-notice pv-notice--error">
        <span>{state.code === 409 ? t('preview.changed') : t('preview.loadFailed', { error: state.message })}</span>
        <button type="button" className="qv-btn" style={{ alignSelf: 'flex-start' }} onClick={() => void reload(grant.grantId)}>
          <RotateCw size={13} /> {t('preview.reload')}
        </button>
      </div>
    );
  }
  const scrollTo = (index: number) => {
    const el = bodyRef.current?.querySelectorAll('h1, h2, h3, h4, h5, h6')[index] as HTMLElement | undefined;
    el?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };
  const asMarkdown = grant.kind === 'markdown' && !opts.source;
  return (
    <div className="pv-text">
      {asMarkdown && opts.toc && headings.length > 0 && (
        <nav className="pv-toc" data-testid="preview-toc" aria-label={t('preview.tools.toc')}>
          {headings.map((h, i) => (
            <button key={`${i}-${h.title}`} type="button" className="pv-toc-item" style={{ paddingLeft: 8 + (h.level - 1) * 10 }} onClick={() => scrollTo(i)}>
              {h.title}
            </button>
          ))}
        </nav>
      )}
      <div ref={bodyRef} className="pv-text-body selectable-text">
        {state.truncated && <div className="pv-readout pv-readout--muted" style={{ marginBottom: 6 }}>{t('preview.truncated', { size: formatFileSize(PREVIEW_TEXT_LIMIT_BYTES) })}</div>}
        {asMarkdown ? (
          <div data-testid="preview-markdown" className="pv-markdown">
            <MarkdownContent content={state.text} />
          </div>
        ) : (
          <div
            data-testid="preview-code"
            data-language={grant.kind === 'markdown' ? 'markdown' : grant.language ?? 'text'}
            data-wrap={opts.wrap ? 'true' : 'false'}
            data-line-numbers={opts.lineNumbers ? 'true' : 'false'}
            className={`pv-code${opts.wrap ? ' pv-code--wrap' : ''}${opts.lineNumbers ? ' pv-code--lines' : ''}`}
          >
            <CodeBlock code={state.text} lang={grant.kind === 'markdown' ? 'markdown' : grant.language ?? 'text'} bare />
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// PDF: page, zoom, fit width through the viewer's URL parameters.
// ---------------------------------------------------------------------------
interface PdfState {
  page: number;
  pages: number | null;
  zoom: number | 'fit';
}

function usePdfPages(grant: PreviewGrant, enabled: boolean): number | null {
  const [pages, setPages] = useState<number | null>(null);
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    setPages(null);
    fetch(grant.url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((buf) => {
        const text = new TextDecoder('latin1').decode(buf);
        const count = (text.match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;
        if (alive) setPages(count > 0 ? count : null);
      })
      .catch(() => alive && setPages(null));
    return () => {
      alive = false;
    };
  }, [grant.url, enabled]);
  return pages;
}

function pdfSrc(url: string, s: PdfState): string {
  const view = s.zoom === 'fit' ? 'view=FitH' : `zoom=${Math.round(s.zoom * 100)}`;
  return `${url}#page=${s.page}&${view}`;
}

function PdfTools({ s, set }: { s: PdfState; set: (fn: (s: PdfState) => PdfState) => void }) {
  const { t } = useTranslation();
  const max = s.pages ?? Number.MAX_SAFE_INTEGER;
  const zoomBy = (k: number) => set((p) => ({ ...p, zoom: Math.min(4, Math.max(0.25, (p.zoom === 'fit' ? 1 : p.zoom) * k)) }));
  return (
    <>
      <ToolButton icon={ChevronLeft} label={t('preview.tools.prevPage')} shortcut="PageUp" testId="preview-pdf-prev" disabled={s.page <= 1} onClick={() => set((p) => ({ ...p, page: Math.max(1, p.page - 1) }))} />
      <input
        className="pv-page-input"
        data-testid="preview-pdf-page"
        aria-label={t('preview.tools.page')}
        type="number"
        min={1}
        max={s.pages ?? undefined}
        value={s.page}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n) && n >= 1) set((p) => ({ ...p, page: Math.min(max, Math.round(n)) }));
        }}
      />
      <span className="pv-readout pv-readout--muted" data-testid="preview-pdf-pages">
        / {s.pages ?? '–'}
      </span>
      <ToolButton icon={ChevronRight} label={t('preview.tools.nextPage')} shortcut="PageDown" testId="preview-pdf-next" disabled={s.page >= max} onClick={() => set((p) => ({ ...p, page: Math.min(max, p.page + 1) }))} />
      <span className="pv-divider" />
      <ToolButton icon={ZoomOut} label={t('preview.tools.zoomOut')} shortcut="-" testId="preview-pdf-zoom-out" onClick={() => zoomBy(1 / ZOOM_STEP)} />
      <span className="pv-readout" data-testid="preview-pdf-zoom">{s.zoom === 'fit' ? t('preview.tools.fitWidthShort') : `${Math.round(s.zoom * 100)}%`}</span>
      <ToolButton icon={ZoomIn} label={t('preview.tools.zoomIn')} shortcut="+" testId="preview-pdf-zoom-in" onClick={() => zoomBy(ZOOM_STEP)} />
      <ToolButton icon={Scan} label={t('preview.tools.fitWidth')} shortcut="0" testId="preview-pdf-fit" pressed={s.zoom === 'fit'} onClick={() => set((p) => ({ ...p, zoom: 'fit' }))} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Overflow "…" menu of the Preview toolbar
// ---------------------------------------------------------------------------
export interface OverflowItem {
  id: string;
  icon: LucideIcon;
  label: string;
  run: () => void;
  disabledReason?: string;
  separatorBefore?: boolean;
}

export function OverflowMenu({
  items,
  onClose: onCloseProp,
  anchor,
  testId = 'preview-overflow-menu',
  itemTestIdPrefix = 'preview-more',
}: {
  items: OverflowItem[];
  onClose: (refocus: boolean) => void;
  anchor: HTMLElement | null;
  testId?: string;
  itemTestIdPrefix?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const closeRef = useRef(onCloseProp);
  closeRef.current = onCloseProp;
  const onClose = useCallback((refocus: boolean) => closeRef.current(refocus), []);
  useEffect(() => {
    const r = anchor?.getBoundingClientRect();
    const w = ref.current?.offsetWidth ?? 230;
    if (r) setPos({ left: Math.max(4, Math.min(r.right - w, window.innerWidth - w - 4)), top: r.bottom + 4 });
    requestAnimationFrame(() => ref.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not([aria-disabled="true"])')?.focus());
    const down = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node) && !anchor?.contains(e.target as Node)) onClose(false);
    };
    // Esc closes it even when focus went elsewhere (the PDF viewer takes focus when it loads).
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || ref.current?.contains(document.activeElement)) return;
      e.preventDefault();
      e.stopPropagation();
      onClose(true);
    };
    window.addEventListener('mousedown', down);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key, true);
    };
  }, [anchor, onClose]);
  const move = (d: number) => {
    const list = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? []);
    if (list.length === 0) return;
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    list[(at + d + list.length) % list.length].focus();
  };
  return (
    <div
      ref={ref}
      role="menu"
      className="menu-popup file-menu"
      data-testid={testId}
      style={{ position: 'fixed', left: pos?.left ?? 0, top: pos?.top ?? 0, zIndex: 400, visibility: pos ? 'visible' : 'hidden' }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown') move(1);
        else if (e.key === 'ArrowUp') move(-1);
        else if (e.key === 'Escape' || e.key === 'Tab') onClose(true);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {items.map((it) => (
        <React.Fragment key={it.id}>
          {it.separatorBefore && <div className="menu-separator" role="separator" />}
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className="menu-item file-menu-item"
            data-testid={`${itemTestIdPrefix}-${it.id}`}
            aria-disabled={it.disabledReason ? true : undefined}
            title={it.disabledReason}
            onClick={() => {
              if (it.disabledReason) return;
              onClose(false);
              it.run();
            }}
          >
            <span className="menu-item-left">
              <it.icon size={15} strokeWidth={1.75} />
              <span>{it.label}</span>
            </span>
          </button>
        </React.Fragment>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The panel
// ---------------------------------------------------------------------------
function TooLarge({ grant, sessionId }: { grant: PreviewGrant; sessionId: string }) {
  const { t } = useTranslation();
  return (
    <div data-testid={grant.fitsInline ? 'preview-none' : 'preview-too-large'} className="pv-notice">
      <FileTypeTile name={grant.name} size={48} />
      <span>{grant.fitsInline ? t('preview.noPreview') : t('preview.tooLarge', { size: formatFileSize(grant.size) })}</span>
      <button type="button" className="qv-btn" onClick={() => void runFileAction(grant.path, 'open', sessionId)}>
        <ExternalLink size={13} /> {t('preview.open')}
      </button>
    </div>
  );
}

/**
 * S20-C/J. Preview in the right dock: up to five tabs; a header with the file card, its actions and an
 * overflow menu; a toolbar for the file type (image zoom/rotate, PDF pages/zoom, code wrap/lines,
 * Markdown contents/source, media speed). Esc or × closes it and returns focus where it was.
 */
export function PreviewPanel({ floating = false }: { floating?: boolean }) {
  const { t } = useTranslation();
  const tabs = usePreviewStore((s) => s.tabs);
  const browserOpen = useBrowserStore((s) => s.open);
  const setActiveDockSurface = useAppStore((s) => s.setActiveDockSurface);
  const windowWidth = useAppStore((s) => s.windowWidth);
  const sidePanelWidth = useAppStore((s) => s.sidePanelWidth);
  const setSidePanelWidth = useAppStore((s) => s.setSidePanelWidth);
  const activeId = usePreviewStore((s) => s.activeGrantId);
  const activate = usePreviewStore((s) => s.activate);
  const closeTab = usePreviewStore((s) => s.closeTab);
  const closeOthers = usePreviewStore((s) => s.closeOthers);
  const closePanel = usePreviewStore((s) => s.closePanel);
  const active: PreviewTab | undefined = tabs.find((x) => x.grant.grantId === activeId) ?? tabs[tabs.length - 1];
  const line = active?.line;
  const g = active?.grant;
  const panelRef = useRef<HTMLElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const mediaRef = useRef<HTMLMediaElement | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const docked = !floating && !fullscreen;
  const panelWidth = Math.max(SIDE_PANEL_WIDTH.min, Math.min(sidePanelWidth, Math.round(windowWidth * 0.6)));
  const [annotating, setAnnotating] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [officeFilter, setOfficeFilter] = useState('');
  const [csvMode, setCsvMode] = useState<'table' | 'raw'>('table');
  const [textOpts, setTextOpts] = useState<TextOptions>({ wrap: false, lineNumbers: true, toc: true, source: false });
  const [pdf, setPdf] = useState<PdfState>({ page: 1, pages: null, zoom: 'fit' });
  const image = useImageControls();
  const isText = Boolean(g && g.fitsInline && (g.kind === 'markdown' || g.kind === 'code' || g.kind === 'text'));
  const isOffice = Boolean(g && g.fitsInline && isOfficePreviewKind(g.kind));
  const text = useFileText(g ?? ({ url: '', size: 0 } as PreviewGrant), isText);
  const office = useOfficePreview(g, active?.sessionId ?? '__composer__', isOffice);
  const pdfPages = usePdfPages(g ?? ({ url: '' } as PreviewGrant), Boolean(g && g.kind === 'pdf' && g.fitsInline));

  // Per-file view state starts fresh on every tab switch.
  const grantId = g?.grantId;
  const { fit } = image;
  useEffect(() => {
    fit();
    image.setNatural(null);
    setPdf({ page: 1, pages: null, zoom: 'fit' });
    setSpeed(1);
    setMoreOpen(false);
    setAnnotating(false);
    setSheetIndex(0);
    setOfficeFilter('');
    setCsvMode('table');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grantId]);
  useEffect(() => setPdf((p) => ({ ...p, pages: pdfPages })), [pdfPages]);
  useEffect(() => {
    if (mediaRef.current) mediaRef.current.playbackRate = speed;
  }, [speed, grantId]);
  useEffect(() => {
    const on = () => setFullscreen(document.fullscreenElement === panelRef.current && panelRef.current !== null);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void panelRef.current?.requestFullscreen();
  }, []);

  const onKey = useCallback(
    (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || annotating) return;
      if (document.fullscreenElement) return;
      if (document.querySelector('.modal-backdrop, [data-testid="file-context-menu"], [data-testid="preview-overflow-menu"]')) return;
      e.preventDefault();
      closePanel();
    },
    [closePanel, annotating],
  );
  useEffect(() => {
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onKey]);

  if (!active || !g) return null;
  const sid = active.sessionId;
  const officeControls: OfficeViewControls = {
    sheetIndex,
    setSheetIndex,
    filter: officeFilter,
    setFilter: setOfficeFilter,
    csvMode,
    setCsvMode,
  };
  const act = (action: FileActionKind) => () => void runFileAction(g.path, action, sid);
  const { label: typeLabel } = fileTypeVisual(g.name);
  const canAdd = composerAvailable();

  // Shortcuts work while focus is in the panel and not in a field.
  const onPanelKey = (e: React.KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return;
    const k = e.key;
    let handled = true;
    if (g.kind === 'image' && g.fitsInline && !annotating) {
      if (k === '+' || k === '=') image.setScale((s) => s * ZOOM_STEP);
      else if (k === '-') image.setScale((s) => s / ZOOM_STEP);
      else if (k === '0') image.fit();
      else if (k === '1') image.actual();
      else if (k === 'r' || k === 'R') image.rotate();
      else handled = false;
    } else if (g.kind === 'pdf' && g.fitsInline) {
      if (k === 'PageDown') setPdf((p) => ({ ...p, page: Math.min(p.pages ?? Number.MAX_SAFE_INTEGER, p.page + 1) }));
      else if (k === 'PageUp') setPdf((p) => ({ ...p, page: Math.max(1, p.page - 1) }));
      else if (k === '0') setPdf((p) => ({ ...p, zoom: 'fit' }));
      else handled = false;
    } else if (isText) {
      if (k === 'w' || k === 'W') setTextOpts((o) => ({ ...o, wrap: !o.wrap }));
      else if (k === 'l' || k === 'L') setTextOpts((o) => ({ ...o, lineNumbers: !o.lineNumbers }));
      else handled = false;
    } else handled = false;
    if (k === 'f' || k === 'F') {
      toggleFullscreen();
      handled = true;
    }
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const overflow: OverflowItem[] = [
    { id: 'save-as', icon: Save, label: t('fileMenu.saveAs'), run: act('saveAs') },
    { id: 'share', icon: Share2, label: t('fileMenu.share'), run: act('share') },
    {
      id: 'copy-content',
      icon: ClipboardCopy,
      label: t('preview.tools.copyContent'),
      run: act('copyContent'),
      separatorBefore: true,
      ...(hasTextContent(g.name) ? {} : { disabledReason: t('preview.tools.noTextContent') }),
    },
    { id: 'copy-relative', icon: Link2, label: t('fileMenu.copyRelative'), run: act('copyRelativePath'), ...(g.relativePath ? {} : { disabledReason: t('fileMenu.disabled.outsideFolder') }) },
    { id: 'open-with', icon: AppWindow, label: t('fileMenu.openChooser'), run: act('openWith') },
    { id: 'fullscreen', icon: fullscreen ? Minimize2 : Maximize2, label: t(fullscreen ? 'preview.tools.exitFullscreen' : 'preview.tools.fullscreen'), run: toggleFullscreen, separatorBefore: true },
    { id: 'close-others', icon: XSquare, label: t('preview.tools.closeOthers'), run: () => closeOthers(g.grantId), ...(tabs.length > 1 ? {} : { disabledReason: t('preview.tools.onlyTab') }) },
    { id: 'close-all', icon: X, label: t('preview.tools.closeAll'), run: closePanel },
  ];

  const kindTools = (() => {
    if (!g.fitsInline) return null;
    switch (g.kind) {
      case 'image':
        return <ImageTools c={image} annotating={annotating} onToggleAnnotate={() => setAnnotating((a) => !a)} />;
      case 'pdf':
        return <PdfTools s={pdf} set={setPdf} />;
      case 'markdown':
      case 'code':
      case 'text':
        return (
          <>
            {g.kind === 'markdown' && (
              <>
                <ToolButton icon={ListTree} label={t('preview.tools.toc')} testId="preview-toc-toggle" pressed={textOpts.toc && !textOpts.source} disabled={textOpts.source} onClick={() => setTextOpts((o) => ({ ...o, toc: !o.toc }))} />
                <ToolButton icon={SquareCode} label={t('preview.tools.source')} testId="preview-md-source" pressed={textOpts.source} onClick={() => setTextOpts((o) => ({ ...o, source: !o.source }))} />
                <span className="pv-divider" />
              </>
            )}
            <ToolButton icon={WrapText} label={t('preview.tools.wrap')} shortcut="W" testId="preview-wrap" pressed={textOpts.wrap} disabled={g.kind === 'markdown' && !textOpts.source} onClick={() => setTextOpts((o) => ({ ...o, wrap: !o.wrap }))} />
            <ToolButton icon={ListOrdered} label={t('preview.tools.lineNumbers')} shortcut="L" testId="preview-line-numbers" pressed={textOpts.lineNumbers} disabled={g.kind === 'markdown' && !textOpts.source} onClick={() => setTextOpts((o) => ({ ...o, lineNumbers: !o.lineNumbers }))} />
            <ToolButton icon={Copy} label={t('preview.tools.copyContent')} testId="preview-copy-content" onClick={act('copyContent')} />
            <span className="pv-spacer" />
            {text.status === 'ok' && <span className="pv-readout pv-readout--muted" data-testid="preview-lines-count">{t('preview.tools.lines', { count: text.text.split('\n').length })}</span>}
          </>
        );
      case 'video':
      case 'audio':
        return (
          <>
            <label className="pv-readout pv-readout--muted" htmlFor="pv-speed">
              {t('preview.tools.speed')}
            </label>
            <Select id="pv-speed" variant="compact" data-testid="preview-speed" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
              {SPEEDS.map((s) => (
                <option key={s} value={s}>
                  {s}×
                </option>
              ))}
            </Select>
          </>
        );
      case 'docx':
      case 'xlsx':
      case 'csv':
      case 'pptx':
        return <OfficeTools grant={g} sessionId={sid} state={office} controls={officeControls} />;
      default:
        return null;
    }
  })();

  const body = (() => {
    if (!g.fitsInline) return <TooLarge grant={g} sessionId={sid} />;
    switch (g.kind) {
      case 'image':
        return annotating ? (
          <ImageAnnotator key={g.grantId} grant={g} sessionId={sid} onExit={() => setAnnotating(false)} />
        ) : (
          <ImageView key={g.grantId} grant={g} c={image} />
        );
      case 'video':
        return (
          <video
            data-testid="preview-video"
            key={g.grantId}
            ref={(el) => {
              mediaRef.current = el;
            }}
            src={g.url}
            controls
            className="pv-media"
          />
        );
      case 'audio':
        return (
          <div className="pv-audio">
            <FileTypeTile name={g.name} size={56} />
            <audio
              data-testid="preview-audio"
              key={g.grantId}
              ref={(el) => {
                mediaRef.current = el;
              }}
              src={g.url}
              controls
              style={{ width: '100%' }}
            />
          </div>
        );
      case 'pdf':
        return <iframe data-testid="preview-pdf" key={`${g.grantId}-${pdf.page}-${pdf.zoom}`} title={g.name} src={pdfSrc(g.url, pdf)} className="pv-frame" />;
      case 'html':
        return <iframe data-testid="preview-html" key={g.grantId} title={g.name} src={g.url} sandbox="" referrerPolicy="no-referrer" className="pv-frame" />;
      case 'markdown':
      case 'code':
      case 'text':
        return <TextView key={`${g.grantId}:${active?.line ?? ''}`} grant={g} state={text} opts={line ? { ...textOpts, source: true } : textOpts} line={line} />;
      case 'docx':
      case 'xlsx':
      case 'csv':
      case 'pptx':
        return <OfficeView key={g.grantId} grant={g} sessionId={sid} state={office} controls={officeControls} />;
      default:
        return <TooLarge grant={g} sessionId={sid} />;
    }
  })();

  return (
    <aside
      ref={panelRef}
      data-testid="preview-panel"
      data-kind={g.kind}
      data-floating={floating ? 'true' : 'false'}
      data-fullscreen={fullscreen ? 'true' : 'false'}
      aria-label={t('preview.title')}
      className={`pv-panel${floating ? ' pv-panel--floating' : ''}`}
      style={docked ? { width: panelWidth, position: 'relative' } : undefined}
      onKeyDown={onPanelKey}
    >
      {docked && (
        <ResizeHandle
          grows="start"
          axis="x"
          value={panelWidth}
          min={SIDE_PANEL_WIDTH.min}
          max={SIDE_PANEL_WIDTH.max}
          step={16}
          label={t('s26.dock.resizeLabel')}
          className="qv-dock-resizer"
          data-testid="preview-dock-resize"
          onChange={setSidePanelWidth}
        />
      )}
      <div role="tablist" aria-label={t('preview.title')} data-testid="preview-tabs" className="pv-tabs">
        {tabs.map((tab) => {
          const on = tab.grant.grantId === g.grantId;
          return (
            <div
              key={tab.grant.grantId}
              role="tab"
              id={`preview-tab-${tab.grant.grantId}`}
              aria-controls="preview-tabpanel"
              aria-selected={on}
              tabIndex={on ? 0 : -1}
              data-testid="preview-tab"
              data-active={on ? 'true' : 'false'}
              title={tab.grant.path}
              className="pv-tab"
              onClick={() => activate(tab.grant.grantId)}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
                const i = tabs.indexOf(tab);
                const targetIndex =
                  e.key === 'Home'
                    ? 0
                    : e.key === 'End'
                      ? tabs.length - 1
                      : (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
                activate(tabs[targetIndex].grant.grantId);
                e.preventDefault();
              }}
              onAuxClick={(e) => e.button === 1 && closeTab(tab.grant.grantId)}
            >
              <FileTypeTile name={tab.grant.name} size={16} />
              <span className="pv-tab-name">{tab.grant.name}</span>
              <button
                type="button"
                aria-label={t('preview.closeTab')}
                title={t('preview.closeTab')}
                data-testid="preview-tab-close"
                className="pv-tab-close"
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(tab.grant.grantId);
                }}
              >
                <X size={12} />
              </button>
            </div>
          );
        })}
      </div>

      <div className="pv-header">
        <FileTypeTile name={g.name} size={36} />
        <div className="pv-title">
          <div data-testid="preview-name" className="pv-name" title={g.name}>
            {g.name}
          </div>
          <div className="pv-meta">
            <span data-testid="preview-type">{typeLabel}</span>
            <span aria-hidden>·</span>
            <span data-testid="preview-size">{formatFileSize(g.size)}</span>
          </div>
          <div data-testid="preview-path" className="pv-path" title={g.path}>
            {g.relativePath ?? g.path}
          </div>
        </div>
        <div className="pv-actions" role="toolbar" aria-label={t('preview.tools.fileActions')}>
          <ToolButton icon={ExternalLink} label={t('preview.open')} testId="preview-open" onClick={act('open')} />
          <ToolButton icon={FolderOpen} label={t('preview.showInFolder')} testId="preview-reveal" onClick={act('reveal')} />
          <ToolButton icon={Copy} label={t('preview.copyPath')} testId="preview-copy-path" onClick={act('copyPath')} />
          <ToolButton icon={Plus} label={t('fileMenu.addToChat')} testId="preview-add-to-chat" disabled={!canAdd} onClick={() => addFileToChat(g.path, g.name)} />
          {browserOpen && (
            <ToolButton icon={Globe} label={t('preview.switchToBrowser')} testId="preview-switch-browser" onClick={() => setActiveDockSurface('browser')} />
          )}
          <button
            ref={moreRef}
            type="button"
            className="pv-btn"
            data-testid="preview-more"
            title={t('fileMenu.more')}
            aria-label={t('fileMenu.more')}
            aria-haspopup="menu"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((o) => !o)}
          >
            <MoreHorizontal size={16} strokeWidth={1.75} />
          </button>
          <ToolButton icon={X} label={t('preview.close')} shortcut="Esc" testId="preview-close" onClick={closePanel} size={16} />
        </div>
      </div>

      {kindTools && (
        <div className="pv-toolbar" role="toolbar" data-testid="preview-toolbar" data-kind={g.kind} aria-label={t('preview.tools.viewTools')}>
          {kindTools}
        </div>
      )}

      <div className="pv-body" id="preview-tabpanel" role="tabpanel" aria-labelledby={`preview-tab-${g.grantId}`}>{body}</div>

      {moreOpen && (
        <OverflowMenu
          items={overflow}
          anchor={moreRef.current}
          onClose={(refocus) => {
            setMoreOpen(false);
            if (refocus) moreRef.current?.focus();
          }}
        />
      )}
    </aside>
  );
}

/** S25 parity: taskRuntime.defaultArtifactLocation = 'modal' — the same Preview in a window over the app. */
export function PreviewModal() {
  const { t } = useTranslation();
  const closePanel = usePreviewStore((s) => s.closePanel);
  return (
    <ModalShell onClose={closePanel} label={t('preview.title')} testId="preview-modal" className="modal-card pv-modal-card">
      <PreviewPanel />
    </ModalShell>
  );
}
