import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Eye,
  Film,
  FolderLock,
  Loader2,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { MessageAttachment } from '../../../shared/chat';
import { formatFileSize } from '../../../shared/dnd';
import { isPreviewable, isVideoFile } from '../../../shared/filePreview';
import { useLightboxStore } from '../../store/lightboxStore';
import { usePreviewStore } from '../../store/previewStore';
import { FileTypeTile, fileTypeVisual } from '../files/FileCard';
import { useModalBehavior } from '../ui/Modal';
import { InlineVideoPlayer } from './InlineVideoPlayer';
import { useMediaGrantUrl } from './useMediaGrantUrl';

const ZOOM_MIN = 0.25;
const ZOOM_MAX = 6;
const ZOOM_STEP = 1.25;

function clampZoom(v: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v));
}

const LightboxImageContent: React.FC<{
  item: MessageAttachment;
  sessionId?: string;
  scale: number;
  setScale: React.Dispatch<React.SetStateAction<number>>;
  offset: { x: number; y: number };
  setOffset: React.Dispatch<React.SetStateAction<{ x: number; y: number }>>;
}> = ({ item, sessionId, scale, setScale, offset, setOffset }) => {
  const { t } = useTranslation();
  const { url, loading, error } = useMediaGrantUrl(item.previewUrl, item.path, sessionId);
  const [imgError, setImgError] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [item.id, url]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return undefined;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      setScale((prev) => {
        const next = clampZoom(prev * factor);
        if (next <= 1) {
          setOffset({ x: 0, y: 0 });
        }
        return next;
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [setScale, setOffset]);

  if (loading) {
    return (
      <div className="lb-state" data-testid="lightbox-loading" aria-busy="true">
        <Loader2 size={24} className="qv-spin" />
        <span>{t('s21_2.lightbox.loading')}</span>
      </div>
    );
  }

  if (error || imgError || !url) {
    return (
      <div className="lb-state lb-state--error" data-testid="lightbox-error" role="alert">
        <AlertTriangle size={24} />
        <span>{error || t('s21_2.lightbox.loadError')}</span>
      </div>
    );
  }

  return (
    <div
      ref={stageRef}
      className="lb-image-stage"
      data-zoomed={scale > 1 ? 'true' : 'false'}
      data-dragging={dragging ? 'true' : 'false'}
      onMouseDown={(e) => {
        if (e.button !== 0 || scale <= 1) return;
        e.stopPropagation();
        dragRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
        setDragging(true);
      }}
      onMouseMove={(e) => {
        if (!dragRef.current) return;
        setOffset({
          x: dragRef.current.ox + e.clientX - dragRef.current.x,
          y: dragRef.current.oy + e.clientY - dragRef.current.y,
        });
      }}
      onMouseUp={() => {
        dragRef.current = null;
        setDragging(false);
      }}
      onMouseLeave={() => {
        dragRef.current = null;
        setDragging(false);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        setScale(1);
        setOffset({ x: 0, y: 0 });
      }}
    >
      <img
        src={url}
        alt={item.name}
        className="lb-image"
        data-testid="lightbox-image"
        data-scale={scale.toFixed(2)}
        draggable={false}
        onError={() => setImgError(true)}
        style={{
          transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
          transition: dragging ? 'none' : undefined,
        }}
      />
    </div>
  );
};

const LightboxFilmstripThumb: React.FC<{
  item: MessageAttachment;
  active: boolean;
  sessionId?: string;
  onClick: () => void;
}> = ({ item, active, sessionId, onClick }) => {
  const isVideo = item.kind === 'video' || isVideoFile(item.name, item.mimeType);
  const isImage = item.kind === 'image';
  const { url } = useMediaGrantUrl(
    isImage || isVideo ? item.previewUrl : undefined,
    isImage ? item.path : undefined,
    sessionId,
  );

  return (
    <button
      type="button"
      className="lb-thumb"
      data-testid="lightbox-thumb"
      data-active={active ? 'true' : 'false'}
      aria-label={item.name}
      aria-current={active ? 'true' : undefined}
      title={item.name}
      onClick={onClick}
    >
      {isImage && url ? (
        <img src={url} alt="" draggable={false} />
      ) : isVideo ? (
        <span className="lb-thumb-icon">
          <Film size={16} />
        </span>
      ) : (
        <FileTypeTile name={item.name} size={24} isFolder={item.kind === 'folder'} />
      )}
    </button>
  );
};

export const AttachmentLightbox: React.FC = () => {
  const { t } = useTranslation();
  const open = useLightboxStore((s) => s.open);
  const items = useLightboxStore((s) => s.items);
  const index = useLightboxStore((s) => s.index);
  const sessionId = useLightboxStore((s) => s.sessionId);
  const closeLightbox = useLightboxStore((s) => s.closeLightbox);
  const goPrev = useLightboxStore((s) => s.goPrev);
  const goNext = useLightboxStore((s) => s.goNext);
  const goTo = useLightboxStore((s) => s.goTo);

  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  useModalBehavior(open, dialogRef, closeLightbox, closeBtnRef);

  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  const current = items[index];
  const currentId = current?.id;
  const isImage = current?.kind === 'image';
  const isVideo = Boolean(current && (current.kind === 'video' || isVideoFile(current.name, current.mimeType)));

  useEffect(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, [currentId, index, open]);

  const resetZoom = useCallback(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (target?.closest('[data-testid="lightbox-video"]')) return;

      if (e.key === 'ArrowLeft' && items.length > 1) {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowRight' && items.length > 1) {
        e.preventDefault();
        goNext();
      } else if (isImage && (e.key === '+' || e.key === '=')) {
        e.preventDefault();
        setScale((s) => clampZoom(s * ZOOM_STEP));
      } else if (isImage && e.key === '-') {
        e.preventDefault();
        setScale((s) => {
          const next = clampZoom(s / ZOOM_STEP);
          if (next <= 1) setOffset({ x: 0, y: 0 });
          return next;
        });
      } else if (isImage && e.key === '0') {
        e.preventDefault();
        resetZoom();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, items.length, isImage, goPrev, goNext, resetZoom]);

  if (!open || !current) return null;

  const canOpenInPreview = Boolean(current.path && current.kind !== 'folder' && isPreviewable(current.name));
  const visual = fileTypeVisual(current.name, current.kind === 'folder');
  const sizeText =
    current.kind === 'folder'
      ? t('s21_2.lightbox.folderReadOnly', { count: current.fileCount ?? 0 })
      : typeof current.size === 'number'
        ? formatFileSize(current.size)
        : '';

  const openInPreview = () => {
    if (!current.path) return;
    const targetPath = current.path;
    closeLightbox();
    void usePreviewStore.getState().openPreview(targetPath, sessionId);
  };

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={t('s21_2.lightbox.title', { name: current.name })}
      tabIndex={-1}
      data-testid="attachment-lightbox"
      className="lb-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeLightbox();
      }}
    >
      <div className="lb-topbar" onMouseDown={(e) => e.stopPropagation()}>
        <div className="lb-meta">
          <FileTypeTile name={current.name} size={28} isFolder={current.kind === 'folder'} />
          <div className="lb-meta-text">
            <span className="lb-filename" data-testid="lightbox-filename" title={current.path ?? current.name}>
              {current.name}
            </span>
            <span className="lb-submeta">
              {visual.label}
              {sizeText ? ` · ${sizeText}` : ''}
            </span>
          </div>
        </div>

        <div className="lb-actions">
          {items.length > 0 && (
            <span className="lb-counter" data-testid="lightbox-counter">
              {t('s21_2.lightbox.counter', { current: index + 1, total: items.length })}
            </span>
          )}

          {isImage && (
            <div className="lb-zoom-group">
              <button
                type="button"
                className="lb-tool-btn"
                data-testid="lightbox-zoom-out"
                title={t('s21_2.lightbox.zoomOut')}
                aria-label={t('s21_2.lightbox.zoomOut')}
                disabled={scale <= ZOOM_MIN}
                onClick={() =>
                  setScale((s) => {
                    const next = clampZoom(s / ZOOM_STEP);
                    if (next <= 1) setOffset({ x: 0, y: 0 });
                    return next;
                  })
                }
              >
                <ZoomOut size={15} />
              </button>
              <span className="lb-zoom-readout" data-testid="lightbox-zoom-level">
                {Math.round(scale * 100)}%
              </span>
              <button
                type="button"
                className="lb-tool-btn"
                data-testid="lightbox-zoom-in"
                title={t('s21_2.lightbox.zoomIn')}
                aria-label={t('s21_2.lightbox.zoomIn')}
                disabled={scale >= ZOOM_MAX}
                onClick={() => setScale((s) => clampZoom(s * ZOOM_STEP))}
              >
                <ZoomIn size={15} />
              </button>
              <button
                type="button"
                className="lb-tool-btn"
                data-testid="lightbox-zoom-reset"
                title={t('s21_2.lightbox.zoomReset')}
                aria-label={t('s21_2.lightbox.zoomReset')}
                disabled={scale === 1 && offset.x === 0 && offset.y === 0}
                onClick={resetZoom}
              >
                <RotateCcw size={14} />
              </button>
            </div>
          )}

          {canOpenInPreview && (
            <button
              type="button"
              className="lb-preview-btn"
              data-testid="lightbox-open-preview"
              title={t('s21_2.lightbox.openInPreview')}
              onClick={openInPreview}
            >
              <Eye size={14} />
              <span>{t('s21_2.lightbox.openInPreview')}</span>
            </button>
          )}

          <button
            ref={closeBtnRef}
            type="button"
            className="lb-close-btn"
            data-testid="lightbox-close"
            title={t('s21_2.lightbox.close')}
            aria-label={t('s21_2.lightbox.close')}
            onClick={closeLightbox}
          >
            <X size={18} />
          </button>
        </div>
      </div>

      <div
        className="lb-stage"
        data-testid="lightbox-backdrop"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) closeLightbox();
        }}
      >
        {items.length > 1 && (
          <button
            type="button"
            className="lb-nav-btn lb-nav-btn--prev"
            data-testid="lightbox-prev"
            title={`${t('s21_2.lightbox.prev')} (←)`}
            aria-label={t('s21_2.lightbox.prev')}
            onClick={(e) => {
              e.stopPropagation();
              goPrev();
            }}
          >
            <ChevronLeft size={22} />
          </button>
        )}

        <div className="lb-content" onMouseDown={(e) => e.stopPropagation()}>
          {isImage ? (
            <LightboxImageContent
              item={current}
              sessionId={sessionId}
              scale={scale}
              setScale={setScale}
              offset={offset}
              setOffset={setOffset}
            />
          ) : isVideo ? (
            <div className="lb-video-wrap">
              <InlineVideoPlayer
                testId="lightbox-video"
                src={current.previewUrl}
                path={current.path}
                name={current.name}
                sessionId={sessionId}
                onOpenPreview={canOpenInPreview ? openInPreview : undefined}
              />
            </div>
          ) : (
            <div className="lb-file-card" data-testid="lightbox-file-card">
              <div className="lb-file-card-top">
                {current.kind === 'folder' ? (
                  <span className="lb-folder-tile">
                    <FolderLock size={30} />
                  </span>
                ) : (
                  <FileTypeTile name={current.name} size={56} />
                )}
                <div className="lb-file-card-info">
                  <div className="lb-file-card-name">{current.name}</div>
                  <div className="lb-file-card-meta">
                    <span>
                      {t('s21_2.lightbox.fileCardType')}: {visual.label}
                    </span>
                    {sizeText && (
                      <span>
                        {t('s21_2.lightbox.fileCardSize')}: {sizeText}
                      </span>
                    )}
                  </div>
                  {current.path && (
                    <div className="lb-file-card-path" title={current.path}>
                      {t('s21_2.lightbox.fileCardPath')}: {current.path}
                    </div>
                  )}
                </div>
              </div>
              {current.contextText && (
                <pre className="lb-file-card-text selectable-text" data-testid="lightbox-file-text">
                  {current.contextText}
                </pre>
              )}
              {canOpenInPreview && (
                <div className="lb-file-card-footer">
                  <button type="button" className="qv-btn" onClick={openInPreview}>
                    <Eye size={14} />
                    <span>{t('s21_2.lightbox.openInPreview')}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {items.length > 1 && (
          <button
            type="button"
            className="lb-nav-btn lb-nav-btn--next"
            data-testid="lightbox-next"
            title={`${t('s21_2.lightbox.next')} (→)`}
            aria-label={t('s21_2.lightbox.next')}
            onClick={(e) => {
              e.stopPropagation();
              goNext();
            }}
          >
            <ChevronRight size={22} />
          </button>
        )}
      </div>

      {items.length > 1 && (
        <div className="lb-filmstrip" onMouseDown={(e) => e.stopPropagation()}>
          {items.map((it, i) => (
            <LightboxFilmstripThumb
              key={it.id}
              item={it}
              active={i === index}
              sessionId={sessionId}
              onClick={() => goTo(i)}
            />
          ))}
        </div>
      )}
    </div>,
    document.body,
  );
};
