import React from 'react';
import { useTranslation } from 'react-i18next';
import type { MessageAttachment } from '../../../shared/chat';
import { fileSurfaceProps } from '../../store/previewStore';
import { FileCard } from '../files/FileCard';

export interface UserMessageProps {
  text: string;
  attachments?: MessageAttachment[];
}

export const UserMessage: React.FC<UserMessageProps> = ({ text, attachments }) => {
  const { t } = useTranslation();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
      {attachments && attachments.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'flex-end' }}>
          {attachments.map((att) =>
            att.kind === 'image' && att.previewUrl ? (
              <img
                key={att.id}
                src={att.previewUrl}
                alt={att.name}
                data-testid="user-attachment-image"
                {...fileSurfaceProps(att.path, att.name)}
                style={{ maxWidth: 160, maxHeight: 110, borderRadius: 8, border: '1px solid var(--border-default)', cursor: att.path ? 'zoom-in' : undefined }}
              />
            ) : (
              <FileCard
                key={att.id}
                testId="user-attachment"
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

      {text && (
        <div
          style={{
            maxWidth: '72%',
            padding: '9px 14px',
            borderRadius: 12,
            background: 'var(--user-bubble-bg)',
            border: 'none',
            color: 'var(--text-primary)',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}
        >
          {text}
        </div>
      )}
    </div>
  );
};
