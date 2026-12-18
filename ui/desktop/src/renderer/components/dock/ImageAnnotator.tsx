import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowUpRight,
  MousePointer,
  PenTool,
  Redo2,
  RotateCw,
  Save,
  Square,
  Trash2,
  Type,
  Undo2,
  XCircle,
} from 'lucide-react';
import type { PreviewGrant } from '../../../shared/filePreview';
import {
  ANNOTATION_COLORS,
  STROKE_WIDTHS,
  createHistory,
  getAnnotationBounds,
  getResizeHandles,
  hitTestAnnotation,
  hitTestResizeHandle,
  moveAnnotation,
  normalizeRect,
  pushHistory,
  redoHistory,
  resizeAnnotation,
  undoHistory,
  type AnnotationHistory,
  type AnnotationTool,
  type CanvasAnnotation,
  type Point2D,
  type ResizeHandle,
} from '../../../shared/canvasAnnotations';
import { useAppStore } from '../../store/appStore';
import { usePreviewStore } from '../../store/previewStore';
import { useSessionStore } from '../../store/sessionStore';
import { LoadingState } from '../ui/LoadingState';
import { ToolButton } from './PreviewPanel';

interface ImageAnnotatorProps {
  grant: PreviewGrant;
  sessionId: string;
  onExit: () => void;
}

type DragMode =
  | { kind: 'draw-rect'; start: Point2D; current: Point2D }
  | { kind: 'draw-arrow'; start: Point2D; current: Point2D }
  | { kind: 'draw-freehand'; points: Point2D[] }
  | { kind: 'move'; itemId: string; last: Point2D; origin: CanvasAnnotation[] }
  | { kind: 'resize'; itemId: string; handle: ResizeHandle; origin: CanvasAnnotation[] };

interface TextDraft {
  id?: string;
  x: number;
  y: number;
  value: string;
  color: string;
  fontSize: number;
}

function drawSingleAnnotation(ctx: CanvasRenderingContext2D, item: CanvasAnnotation): void {
  ctx.save();
  ctx.strokeStyle = item.color;
  ctx.fillStyle = item.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (item.type) {
    case 'rect': {
      ctx.lineWidth = item.strokeWidth;
      ctx.strokeRect(item.x, item.y, item.width, item.height);
      break;
    }
    case 'arrow': {
      ctx.lineWidth = item.strokeWidth;
      ctx.beginPath();
      ctx.moveTo(item.x1, item.y1);
      ctx.lineTo(item.x2, item.y2);
      ctx.stroke();

      const angle = Math.atan2(item.y2 - item.y1, item.x2 - item.x1);
      const headLen = Math.max(12, item.strokeWidth * 4);
      ctx.beginPath();
      ctx.moveTo(item.x2, item.y2);
      ctx.lineTo(item.x2 - headLen * Math.cos(angle - Math.PI / 6), item.y2 - headLen * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(item.x2 - headLen * Math.cos(angle + Math.PI / 6), item.y2 - headLen * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'freehand': {
      if (item.points.length === 0) break;
      ctx.lineWidth = item.strokeWidth;
      ctx.beginPath();
      ctx.moveTo(item.points[0].x, item.points[0].y);
      for (let i = 1; i < item.points.length; i++) {
        ctx.lineTo(item.points[i].x, item.points[i].y);
      }
      if (item.points.length === 1) {
        ctx.lineTo(item.points[0].x + 0.1, item.points[0].y + 0.1);
      }
      ctx.stroke();
      break;
    }
    case 'text': {
      ctx.font = `600 ${item.fontSize}px system-ui, -apple-system, sans-serif`;
      ctx.textBaseline = 'top';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = 4;
      const lines = item.text.split(/\r?\n/);
      const lineHeight = item.fontSize * 1.25;
      lines.forEach((line, idx) => {
        ctx.fillText(line, item.x, item.y + idx * lineHeight);
      });
      break;
    }
  }
  ctx.restore();
}

function canvasToken(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function drawSelectionOverlay(ctx: CanvasRenderingContext2D, item: CanvasAnnotation): void {
  ctx.save();
  const b = getAnnotationBounds(item);
  ctx.strokeStyle = canvasToken('--info', 'skyblue');
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 4]);
  ctx.strokeRect(b.x - 4, b.y - 4, b.width + 8, b.height + 8);
  ctx.setLineDash([]);
  for (const h of getResizeHandles(item)) {
    ctx.fillStyle = 'white';
    ctx.strokeStyle = canvasToken('--info', 'steelblue');
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(h.x, h.y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function makeId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `ann-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export const ImageAnnotator: React.FC<ImageAnnotatorProps> = ({ grant, sessionId, onExit }) => {
  const { t } = useTranslation();
  const reloadTab = usePreviewStore((s) => s.reloadTab);
  const pushToast = useAppStore((s) => s.pushToast);
  const appendLocalArtifactCard = useSessionStore((s) => s.appendLocalArtifactCard);

  const [imgState, setImgState] = useState<
    | { status: 'loading' }
    | { status: 'error'; stale?: boolean }
    | { status: 'ready'; img: HTMLImageElement; width: number; height: number }
  >({ status: 'loading' });

  const [tool, setTool] = useState<AnnotationTool>('rect');
  const [color, setColor] = useState<string>(ANNOTATION_COLORS[0]);
  const [strokeWidth, setStrokeWidth] = useState<number>(STROKE_WIDTHS[1]);
  const [history, setHistory] = useState<AnnotationHistory>(() => createHistory([]));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [textDraft, setTextDraft] = useState<TextDraft | null>(null);
  const [stale, setStale] = useState(false);
  const [saving, setSaving] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textInputRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<DragMode | null>(null);
  const previewDraftRef = useRef<CanvasAnnotation | null>(null);

  // Load image via fetch -> Blob -> ObjectURL so canvas export never taints.
  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;
    setImgState({ status: 'loading' });
    setStale(false);
    setHistory(createHistory([]));
    setSelectedId(null);
    setTextDraft(null);

    fetch(grant.url)
      .then(async (res) => {
        if (!res.ok) {
          throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
        }
        return res.blob();
      })
      .then((blob) => {
        if (!alive) return;
        objectUrl = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
          if (!alive) return;
          setImgState({ status: 'ready', img, width: img.naturalWidth || 1, height: img.naturalHeight || 1 });
        };
        img.onerror = () => {
          if (alive) setImgState({ status: 'error' });
        };
        img.src = objectUrl;
      })
      .catch((err: Error & { status?: number }) => {
        if (!alive) return;
        if (err.status === 409) setStale(true);
        setImgState({ status: 'error', stale: err.status === 409 });
      });

    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [grant.url]);

  // Periodically and on-focus check whether the file changed on disk.
  const verifyFreshness = useCallback(async (): Promise<boolean> => {
    if (typeof window === 'undefined' || !window.qoder?.preview?.checkFresh) return true;
    try {
      const res = await window.qoder.preview.checkFresh(grant.grantId);
      if (!res.fresh && (res.status === 409 || res.status === 404)) {
        setStale(true);
        return false;
      }
      return res.fresh;
    } catch {
      return true;
    }
  }, [grant.grantId]);

  useEffect(() => {
    const onFocus = () => void verifyFreshness();
    window.addEventListener('focus', onFocus);
    const timer = window.setInterval(() => void verifyFreshness(), 3000);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.clearInterval(timer);
    };
  }, [verifyFreshness]);

  useEffect(() => {
    if (textDraft) {
      requestAnimationFrame(() => textInputRef.current?.focus());
    }
  }, [textDraft]);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || imgState.status !== 'ready') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, imgState.width, imgState.height);
    ctx.drawImage(imgState.img, 0, 0, imgState.width, imgState.height);

    for (const item of history.present) {
      drawSingleAnnotation(ctx, item);
    }
    if (previewDraftRef.current) {
      drawSingleAnnotation(ctx, previewDraftRef.current);
    }
    if (selectedId) {
      const sel = history.present.find((it) => it.id === selectedId);
      if (sel) drawSelectionOverlay(ctx, sel);
    }
  }, [imgState, history.present, selectedId]);

  useEffect(() => {
    redraw();
  }, [redraw]);

  const toCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point2D => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const w = rect.width || 1;
    const h = rect.height || 1;
    return {
      x: Math.max(0, Math.min(canvas.width, ((e.clientX - rect.left) / w) * canvas.width)),
      y: Math.max(0, Math.min(canvas.height, ((e.clientY - rect.top) / h) * canvas.height)),
    };
  };

  const commitTextDraft = useCallback(() => {
    if (!textDraft) return;
    const trimmed = textDraft.value.trim();
    if (!trimmed) {
      setTextDraft(null);
      return;
    }
    const fontSize = textDraft.fontSize;
    const lines = trimmed.split(/\r?\n/);
    const maxChars = Math.max(...lines.map((l) => l.length), 1);
    const estWidth = Math.max(40, Math.round(maxChars * fontSize * 0.62));
    const estHeight = Math.max(24, Math.round(lines.length * fontSize * 1.25));

    if (textDraft.id) {
      const next = history.present.map((it) =>
        it.id === textDraft.id && it.type === 'text'
          ? { ...it, text: trimmed, width: estWidth, height: estHeight }
          : it,
      );
      setHistory((h) => pushHistory(h, next));
      setSelectedId(textDraft.id);
    } else {
      const item: CanvasAnnotation = {
        id: makeId(),
        type: 'text',
        x: textDraft.x,
        y: textDraft.y,
        width: estWidth,
        height: estHeight,
        text: trimmed,
        color: textDraft.color,
        fontSize,
      };
      setHistory((h) => pushHistory(h, [...h.present, item]));
      setSelectedId(item.id);
    }
    setTextDraft(null);
  }, [textDraft, history.present]);

  const deleteSelected = useCallback(() => {
    if (!selectedId) return;
    setHistory((h) => pushHistory(h, h.present.filter((it) => it.id !== selectedId)));
    setSelectedId(null);
  }, [selectedId]);

  const handleUndo = useCallback(() => {
    setHistory((h) => undoHistory(h));
    setSelectedId(null);
  }, []);

  const handleRedo = useCallback(() => {
    setHistory((h) => redoHistory(h));
    setSelectedId(null);
  }, []);

  const handleClear = useCallback(() => {
    if (history.present.length === 0) return;
    setHistory((h) => pushHistory(h, []));
    setSelectedId(null);
  }, [history.present.length]);

  const handleSave = useCallback(async () => {
    if (imgState.status !== 'ready' || saving) return;
    setSaving(true);
    try {
      await verifyFreshness();
      const offscreen = document.createElement('canvas');
      offscreen.width = imgState.width;
      offscreen.height = imgState.height;
      const ctx = offscreen.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable');
      ctx.drawImage(imgState.img, 0, 0, imgState.width, imgState.height);
      for (const item of history.present) {
        drawSingleAnnotation(ctx, item);
      }
      const dataUrl = offscreen.toDataURL('image/png');
      const res = await window.qoder.preview.saveAnnotated(sessionId, grant.path, dataUrl);
      if (!res.ok || !res.path || !res.name) {
        throw new Error(res.error ?? 'Save failed');
      }
      appendLocalArtifactCard(sessionId, {
        type: 'artifact',
        artifactKind: 'annotated-image',
        id: makeId(),
        path: res.path,
        name: res.name,
        sourcePath: grant.path,
        size: res.size,
        annotationCount: history.present.length,
        createdAt: new Date().toISOString(),
      });
      pushToast(t('s22b.canvas.savedToast', { name: res.name }), 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      pushToast(t('s22b.canvas.saveFailed', { error: msg }), 'error');
    } finally {
      setSaving(false);
    }
  }, [imgState, saving, verifyFreshness, history.present, sessionId, grant.path, appendLocalArtifactCard, pushToast, t]);

  // Keyboard shortcuts within Annotate mode.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (textDraft) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setTextDraft(null);
        }
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        e.stopPropagation();
        handleRedo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault();
        e.stopPropagation();
        deleteSelected();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (selectedId) setSelectedId(null);
        else onExit();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [textDraft, selectedId, handleUndo, handleRedo, deleteSelected, onExit]);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (imgState.status !== 'ready') return;
    if (textDraft) {
      commitTextDraft();
      return;
    }
    const p = toCanvasPoint(e);
    if (tool === 'text') {
      const baseFontSize = Math.max(16, Math.round(Math.min(imgState.width, imgState.height) * 0.04));
      setTextDraft({ x: p.x, y: p.y, value: '', color, fontSize: baseFontSize });
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);

    if (tool === 'select') {
      const currentSelected = selectedId ? history.present.find((it) => it.id === selectedId) : null;
      if (currentSelected) {
        const handle = hitTestResizeHandle(currentSelected, p.x, p.y, Math.max(12, imgState.width * 0.02));
        if (handle) {
          dragRef.current = { kind: 'resize', itemId: currentSelected.id, handle, origin: history.present };
          return;
        }
      }
      const hit = hitTestAnnotation(history.present, p.x, p.y, Math.max(10, imgState.width * 0.015));
      if (hit) {
        setSelectedId(hit.id);
        dragRef.current = { kind: 'move', itemId: hit.id, last: p, origin: history.present };
      } else {
        setSelectedId(null);
      }
      return;
    }

    setSelectedId(null);
    if (tool === 'rect') {
      dragRef.current = { kind: 'draw-rect', start: p, current: p };
    } else if (tool === 'arrow') {
      dragRef.current = { kind: 'draw-arrow', start: p, current: p };
    } else if (tool === 'freehand') {
      dragRef.current = { kind: 'draw-freehand', points: [p] };
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const p = toCanvasPoint(e);

    if (drag.kind === 'draw-rect') {
      drag.current = p;
      const b = normalizeRect(drag.start.x, drag.start.y, p.x, p.y);
      previewDraftRef.current = { id: 'draft', type: 'rect', ...b, color, strokeWidth };
      redraw();
    } else if (drag.kind === 'draw-arrow') {
      drag.current = p;
      previewDraftRef.current = { id: 'draft', type: 'arrow', x1: drag.start.x, y1: drag.start.y, x2: p.x, y2: p.y, color, strokeWidth };
      redraw();
    } else if (drag.kind === 'draw-freehand') {
      drag.points.push(p);
      previewDraftRef.current = { id: 'draft', type: 'freehand', points: drag.points, color, strokeWidth };
      redraw();
    } else if (drag.kind === 'move') {
      const dx = p.x - drag.last.x;
      const dy = p.y - drag.last.y;
      drag.last = p;
      setHistory((h) => ({
        ...h,
        present: h.present.map((it) => (it.id === drag.itemId ? moveAnnotation(it, dx, dy) : it)),
      }));
    } else if (drag.kind === 'resize') {
      setHistory((h) => ({
        ...h,
        present: h.present.map((it) => (it.id === drag.itemId ? resizeAnnotation(it, drag.handle, p.x, p.y) : it)),
      }));
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    previewDraftRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (drag.kind === 'draw-rect') {
      const b = normalizeRect(drag.start.x, drag.start.y, drag.current.x, drag.current.y);
      if (b.width >= 4 && b.height >= 4) {
        const item: CanvasAnnotation = { id: makeId(), type: 'rect', ...b, color, strokeWidth };
        setHistory((h) => pushHistory(h, [...h.present, item]));
        setSelectedId(item.id);
      }
      redraw();
    } else if (drag.kind === 'draw-arrow') {
      if (Math.hypot(drag.current.x - drag.start.x, drag.current.y - drag.start.y) >= 6) {
        const item: CanvasAnnotation = {
          id: makeId(),
          type: 'arrow',
          x1: drag.start.x,
          y1: drag.start.y,
          x2: drag.current.x,
          y2: drag.current.y,
          color,
          strokeWidth,
        };
        setHistory((h) => pushHistory(h, [...h.present, item]));
        setSelectedId(item.id);
      }
      redraw();
    } else if (drag.kind === 'draw-freehand') {
      if (drag.points.length >= 1) {
        const item: CanvasAnnotation = {
          id: makeId(),
          type: 'freehand',
          points: drag.points,
          color,
          strokeWidth,
        };
        setHistory((h) => pushHistory(h, [...h.present, item]));
        setSelectedId(item.id);
      }
      redraw();
    } else if (drag.kind === 'move' || drag.kind === 'resize') {
      const changed = JSON.stringify(drag.origin) !== JSON.stringify(history.present);
      if (changed) {
        const present = history.present;
        setHistory((h) => pushHistory({ ...h, present: drag.origin }, present));
      }
    }
  };

  const onDoubleClick = (e: React.PointerEvent<HTMLCanvasElement> | React.MouseEvent<HTMLCanvasElement>) => {
    if (imgState.status !== 'ready') return;
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / (rect.width || 1)) * canvas.width;
    const py = ((e.clientY - rect.top) / (rect.height || 1)) * canvas.height;
    const hit = hitTestAnnotation(history.present, px, py, 12);
    if (hit && hit.type === 'text') {
      setSelectedId(hit.id);
      setTextDraft({ id: hit.id, x: hit.x, y: hit.y, value: hit.text, color: hit.color, fontSize: hit.fontSize });
    }
  };

  return (
    <div className="pv-canvas-wrap" data-testid="canvas-annotator">
      <div className="pv-canvas-toolbar" role="toolbar" aria-label={t('s22b.canvas.toolbar')} data-testid="canvas-toolbar">
        <ToolButton icon={MousePointer} label={t('s22b.canvas.toolSelect')} testId="canvas-tool-select" pressed={tool === 'select'} onClick={() => setTool('select')} />
        <ToolButton icon={Square} label={t('s22b.canvas.toolRect')} testId="canvas-tool-rect" pressed={tool === 'rect'} onClick={() => setTool('rect')} />
        <ToolButton icon={ArrowUpRight} label={t('s22b.canvas.toolArrow')} testId="canvas-tool-arrow" pressed={tool === 'arrow'} onClick={() => setTool('arrow')} />
        <ToolButton icon={PenTool} label={t('s22b.canvas.toolFreehand')} testId="canvas-tool-freehand" pressed={tool === 'freehand'} onClick={() => setTool('freehand')} />
        <ToolButton icon={Type} label={t('s22b.canvas.toolText')} testId="canvas-tool-text" pressed={tool === 'text'} onClick={() => setTool('text')} />

        <span className="pv-divider" />

        <div className="pv-canvas-colors" role="group" aria-label={t('s22b.canvas.color')}>
          {ANNOTATION_COLORS.map((c, idx) => (
            <button
              key={c}
              type="button"
              className="pv-canvas-swatch"
              data-testid={`canvas-color-${idx}`}
              data-active={color === c ? 'true' : 'false'}
              aria-label={`${t('s22b.canvas.color')} ${c}`}
              aria-pressed={color === c}
              style={{ backgroundColor: c }}
              onClick={() => setColor(c)}
            />
          ))}
        </div>

        <div className="pv-canvas-widths" role="group" aria-label={t('s22b.canvas.strokeWidth')}>
          {STROKE_WIDTHS.map((w) => (
            <button
              key={w}
              type="button"
              className="pv-btn pv-btn--text"
              data-testid={`canvas-width-${w}`}
              aria-pressed={strokeWidth === w}
              onClick={() => setStrokeWidth(w)}
            >
              {w}px
            </button>
          ))}
        </div>

        <span className="pv-divider" />

        <ToolButton icon={Undo2} label={t('s22b.canvas.undo')} shortcut="Ctrl+Z" testId="canvas-undo" disabled={history.past.length === 0} onClick={handleUndo} />
        <ToolButton icon={Redo2} label={t('s22b.canvas.redo')} shortcut="Ctrl+Y" testId="canvas-redo" disabled={history.future.length === 0} onClick={handleRedo} />
        <ToolButton icon={Trash2} label={t('s22b.canvas.deleteSelected')} testId="canvas-delete" disabled={!selectedId} onClick={deleteSelected} />
        <ToolButton icon={XCircle} label={t('s22b.canvas.clearAll')} testId="canvas-clear" disabled={history.present.length === 0} onClick={handleClear} />

        <span className="pv-spacer" />

        <button
          type="button"
          className="qv-btn qv-btn-accent pv-canvas-save-btn"
          data-testid="canvas-save"
          disabled={imgState.status !== 'ready' || saving}
          onClick={() => void handleSave()}
        >
          <Save size={13} aria-hidden="true" />
          <span>{saving ? t('s22b.canvas.saving') : t('s22b.canvas.saveCopy')}</span>
        </button>
      </div>

      <div className="pv-canvas-instructions" data-testid="canvas-instructions">
        {t('s22b.canvas.instructions')}
      </div>

      {stale && (
        <div className="pv-canvas-stale" role="alert" data-testid="canvas-stale-banner">
          <span>{t('s22b.canvas.stale')}</span>
          <button
            type="button"
            className="qv-btn"
            data-testid="canvas-stale-reload"
            onClick={() => void reloadTab(grant.grantId)}
          >
            <RotateCw size={12} aria-hidden="true" /> {t('s22b.canvas.reloadImage')}
          </button>
        </div>
      )}

      <div className="pv-canvas-stage-wrap">
        {imgState.status === 'loading' && (
          <LoadingState label={t('s22b.canvas.loadingImage')} skeletonLines={3} testId="canvas-loading" />
        )}
        {imgState.status === 'error' && (
          <div className="pv-notice pv-notice--error" data-testid="canvas-error">
            <span>{t('s22b.canvas.loadError')}</span>
            <button type="button" className="qv-btn" onClick={() => void reloadTab(grant.grantId)}>
              <RotateCw size={13} aria-hidden="true" /> {t('s22b.canvas.reloadImage')}
            </button>
          </div>
        )}
        {imgState.status === 'ready' && (
          <div className="pv-canvas-surface" style={{ aspectRatio: `${imgState.width} / ${imgState.height}` }}>
            <canvas
              ref={canvasRef}
              width={imgState.width}
              height={imgState.height}
              className="pv-canvas-stage"
              data-testid="canvas-stage"
              data-tool={tool}
              data-count={history.present.length}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onDoubleClick={onDoubleClick}
            />
            {textDraft && (
              <input
                ref={textInputRef}
                type="text"
                className="pv-canvas-text-input"
                data-testid="canvas-text-input"
                aria-label={t('s22b.canvas.textPlaceholder')}
                placeholder={t('s22b.canvas.textPlaceholder')}
                value={textDraft.value}
                style={{
                  left: `${(textDraft.x / imgState.width) * 100}%`,
                  top: `${(textDraft.y / imgState.height) * 100}%`,
                  color: textDraft.color,
                }}
                onChange={(e) => setTextDraft((d) => (d ? { ...d, value: e.target.value } : d))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    commitTextDraft();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    setTextDraft(null);
                  }
                }}
                onBlur={commitTextDraft}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
};
