import React from 'react';
import { useTranslation } from 'react-i18next';
import { FolderLock, Play, X } from 'lucide-react';
import type { MessageAttachment } from '../../../shared/chat';
import { DND_MIME_ATTACHMENT_ID, formatFileSize } from '../../../shared/dnd';
import { isVideoFile } from '../../../shared/filePreview';
import { fileSurfaceProps } from '../../store/previewStore';
import { FileTypeTile, fileTypeVisual } from '../files/FileCard';
import { useMediaGrantUrl } from '../media/useMediaGrantUrl';

export interface ComposerAttachmentTileProps {
  attachment: MessageAttachment;
  sessionId?: string;
  dragging: boolean;
  reorderTarget: boolean;
  onDragStart: (id: string, e: React.DragEvent) => void;
  onDragOver: (id: string, e: React.DragEvent) => void;
  onDragLeave: (id: string) => void;
  onDrop: (id: string, e: React.DragEvent) => void;
  onDragEnd: () => void;
  onOpenLightbox: () => void;
  onRemove: (id: string) => void;
}

export const ComposerAttachmentTile: React.FC<ComposerAttachmentTileProps> = ({
  attachment: att,
  sessionId,
  dragging,
  reorderTarget,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
  onOpenLightbox,
  onRemove,
}) => {
  const { t } = useTranslation();
  const isImage = att.kind === 'image';
  const isVideo = att.kind === 'video' || isVideoFile(att.name, att.mimeType);
  const isFolder = att.kind === 'folder';
  const isAppShot = att.kind === 'image' && att.name.startsWith('AppShot · ');

  const { url: mediaUrl } = useMediaGrantUrl(
    isImage || isVideo ? att.previewUrl : undefined,
    isImage || isVideo ? att.path : undefined,
    sessionId,
  );

  const surface = !isFolder && att.path ? fileSurfaceProps(att.path, att.name, sessionId, { clickToPreview: false }) : {};
  const { label: typeLabel } = fileTypeVisual(att.name, isFolder);
  const sizeLabel = isFolder
    ? `${t('attachPlus.files', { count: att.fileCount ?? 0 })}${att.truncated ? '+' : ''} · ${t('attachPlus.readOnly')}`
    : typeof att.size === 'number'
      ? [typeLabel, formatFileSize(att.size)].filter(Boolean).join(' · ')
      : typeLabel;

  const tileVariant = isImage ? 'image' : isVideo ? 'video' : 'file';

  return (
    <div
      data-testid="composer-attachment-chip"
      data-attachment-id={att.id}
      data-attachment-name={att.name}
      data-attachment-kind={att.kind}
      data-appshot={isAppShot ? 'true' : undefined}
      data-tile-variant={tileVariant}
      data-dragging={dragging ? 'true' : 'false'}
      data-reorder-target={reorderTarget ? 'true' : 'false'}
      className={`qv-attachment-chip qv-att-tile qv-att-tile--${tileVariant}`}
      draggable
      role="button"
      tabIndex={0}
      aria-label={t('s21_2.lightbox.openTileHint', { name: att.name })}
      title={isFolder ? t('attachPlus.folderChipHint', { path: att.path ?? att.name }) : att.path ?? att.name}
      onDragStart={(e) => {
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          try {
            e.dataTransfer.setData(DND_MIME_ATTACHMENT_ID, att.id);
            e.dataTransfer.setData('text/plain', att.id);
          } catch {
            // Ignore synthetic read-only dataTransfer errors
          }
        }
        onDragStart(att.id, e);
      }}
      onDragOver={(e) => onDragOver(att.id, e)}
      onDragLeave={() => onDragLeave(att.id)}
      onDrop={(e) => onDrop(att.id, e)}
      onDragEnd={onDragEnd}
      onContextMenu={surface.onContextMenu}
      onClick={(e) => {
        e.stopPropagation();
        onOpenLightbox();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          onOpenLightbox();
          return;
        }
        surface.onKeyDown?.(e);
      }}
    >
      {isImage ? (
        <div className="qv-att-thumb-wrap">
          {mediaUrl ? (
            <img src={mediaUrl} alt={att.name} className="qv-att-thumb-img" draggable={false} />
          ) : (
            <FileTypeTile name={att.name} size={36} />
          )}
          <div className="qv-att-thumb-caption">
            <span className="qv-att-name" data-testid="composer-attachment-name">
              {att.name}
            </span>
          </div>
        </div>
      ) : isVideo ? (
        <div className="qv-att-thumb-wrap qv-att-thumb-wrap--video">
          {mediaUrl ? (
            <video src={mediaUrl} className="qv-att-thumb-video" preload="metadata" muted playsInline />
          ) : (
            <FileTypeTile name={att.name} size={36} />
          )}
          <span className="qv-att-play-badge" aria-hidden="true">
            <Play size={14} fill="currentColor" />
          </span>
          <div className="qv-att-thumb-caption">
            <span className="qv-att-name" data-testid="composer-attachment-name">
              {att.name}
            </span>
          </div>
        </div>
      ) : (
        <div className="qv-att-file-body">
          {isFolder ? (
            <span className="qv-att-folder-tile" aria-hidden="true">
              <FolderLock size={18} />
            </span>
          ) : (
            <FileTypeTile name={att.name} size={34} />
          )}
          <div className="qv-att-file-text">
            <span className="qv-att-name" data-testid="composer-attachment-name">
              {att.name}
            </span>
            <span
              className="qv-att-meta"
              data-testid={isFolder ? 'composer-attachment-folder-count' : undefined}
            >
              {sizeLabel}
            </span>
          </div>
        </div>
      )}

      {(att.byPath || (att.contextText && !isFolder)) && (
        <div className="qv-att-badges">
          {att.byPath && (
            <span
              className="qv-att-badge"
              data-testid="composer-attachment-by-path"
              title={t('attachPlus.byPathHint', { path: att.path ?? att.name })}
            >
              {t('attachPlus.byPath')}
            </span>
          )}
          {att.contextText && !isFolder && !isAppShot && (
            <span className="qv-att-badge qv-att-badge--uia">UIA</span>
          )}
        </div>
      )}

      <button
        type="button"
        className="qv-att-remove"
        data-testid="composer-attachment-remove"
        aria-label={t('s21_2.lightbox.removeAttachment', { name: att.name })}
        title={t('s21_2.lightbox.removeAttachment', { name: att.name })}
        onClick={(e) => {
          e.stopPropagation();
          onRemove(att.id);
        }}
      >
        <X size={12} />
      </button>
    </div>
  );
};
