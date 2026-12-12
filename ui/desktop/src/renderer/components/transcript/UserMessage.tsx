import React from 'react';
import { File } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { MessageAttachment } from '../../../shared/chat';
import { fileSurfaceProps } from '../../store/previewStore';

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
              <span
                key={att.id}
                data-testid="user-attachment"
                title={att.path}
                {...fileSurfaceProps(att.kind === 'folder' ? undefined : att.path, att.name)}
                style={{
                  cursor: att.path && att.kind !== 'folder' ? 'pointer' : undefined,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '3px 8px',
                  borderRadius: 7,
                  background: 'var(--bg-raised)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: 12,
                  color: 'var(--text-secondary)',
                }}
              >
                <File size={12} />
                <span>{att.name}</span>
                {att.byPath && (
                  <span data-testid="user-attachment-by-path" style={{ fontSize: 10, color: 'var(--text-faint)' }}>
                    {t('attachPlus.byPath')}
                  </span>
                )}
              </span>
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
