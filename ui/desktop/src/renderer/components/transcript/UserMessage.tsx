import React from 'react';
import { useTranslation } from 'react-i18next';
import type { MessageAttachment } from '../../../shared/chat';
import { isVideoFile } from '../../../shared/filePreview';
import { useLightboxStore } from '../../store/lightboxStore';
import { fileSurfaceProps } from '../../store/previewStore';
import { FileCard } from '../files/FileCard';
import { InlineVideoPlayer } from '../media/InlineVideoPlayer';
import { useMediaGrantUrl } from '../media/useMediaGrantUrl';

export interface UserMessageProps {
  text: string;
  attachments?: MessageAttachment[];
  sessionId?: string;
}

const UserImageAttachment: React.FC<{
  att: MessageAttachment;
  sessionId?: string;
  onOpenLightbox: () => void;
}> = ({ att, sessionId, onOpenLightbox }) => {
  const { t } = useTranslation();
  const { url } = useMediaGrantUrl(att.previewUrl, att.path, sessionId);
  const surface = att.path ? fileSurfaceProps(att.path, att.name, sessionId, { clickToPreview: false }) : {};
  if (!url) {
    return (
      <FileCard
        testId="user-attachment"
        sessionId={sessionId}
        path={att.path}
        name={att.name}
        size={att.size}
        badge={
          att.byPath ? (
            <span className="file-card-badge" data-testid="user-attachment-by-path">
              {t('attachPlus.byPath')}
            </span>
          ) : undefined
        }
      />
    );
  }
  return (
    <button
      type="button"
      className="user-att-img-btn"
      aria-label={t('s21_2.lightbox.openTileHint', { name: att.name })}
      title={att.path ?? att.name}
      onContextMenu={surface.onContextMenu}
      onClick={(e) => {
        e.stopPropagation();
        onOpenLightbox();
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') {
          surface.onKeyDown?.(e);
        }
      }}
    >
      <img
        src={url}
        alt={att.name}
        data-testid="user-attachment-image"
        data-file-path={att.path}
        className="user-att-img"
      />
    </button>
  );
};

export const UserMessage: React.FC<UserMessageProps> = ({ text, attachments, sessionId }) => {
  const { t } = useTranslation();
  const openAt = (idx: number) => {
    if (!attachments || attachments.length === 0) return;
    useLightboxStore.getState().openLightbox(attachments, idx, sessionId);
  };

  return (
    <div className="user-msg">
      {attachments && attachments.length > 0 && (
        <div className="user-msg-attachments">
          {attachments.map((att, idx) =>
            att.kind === 'image' && (att.previewUrl || att.path) ? (
              <UserImageAttachment
                key={att.id}
                att={att}
                sessionId={sessionId}
                onOpenLightbox={() => openAt(idx)}
              />
            ) : (att.kind === 'video' || isVideoFile(att.name, att.mimeType)) && (att.previewUrl || att.path) ? (
              <InlineVideoPlayer
                key={att.id}
                compact
                src={att.previewUrl}
                path={att.path}
                name={att.name}
                sessionId={sessionId}
                onOpenLightbox={() => openAt(idx)}
              />
            ) : (
              <FileCard
                key={att.id}
                testId="user-attachment"
                sessionId={sessionId}
                path={att.kind === 'folder' ? undefined : att.path}
                name={att.name}
                size={att.size}
                isFolder={att.kind === 'folder'}
                badge={
                  att.byPath ? (
                    <span className="file-card-badge" data-testid="user-attachment-by-path">
                      {t('attachPlus.byPath')}
                    </span>
                  ) : undefined
                }
              />
            ),
          )}
        </div>
      )}

      {text && <div className="user-msg-bubble">{text}</div>}
    </div>
  );
};
