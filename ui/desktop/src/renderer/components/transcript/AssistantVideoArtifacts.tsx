import React, { useMemo } from 'react';
import type { MessageAttachment, TranscriptMessage } from '../../../shared/chat';
import { collectMessageVideoPaths } from '../../../shared/videoPlayer';
import { useLightboxStore } from '../../store/lightboxStore';
import { InlineVideoPlayer } from '../media/InlineVideoPlayer';

export interface AssistantVideoArtifactsProps {
  message: TranscriptMessage;
  sessionId?: string;
  cwd?: string;
}

export const AssistantVideoArtifacts: React.FC<AssistantVideoArtifactsProps> = ({ message, sessionId, cwd }) => {
  const paths = useMemo(() => collectMessageVideoPaths(message, cwd), [message, cwd]);

  const lightboxItems = useMemo<MessageAttachment[]>(
    () =>
      paths.map((p, idx) => ({
        id: `${message.id}-vid-${idx}`,
        name: p.split(/[\\/]/).pop() || p,
        kind: 'video',
        path: p,
      })),
    [paths, message.id],
  );

  if (paths.length === 0) return null;

  return (
    <div className="ivp-list" data-testid="assistant-video-artifacts">
      {lightboxItems.map((att, idx) => (
        <InlineVideoPlayer
          key={att.id}
          path={att.path}
          name={att.name}
          sessionId={sessionId}
          onOpenLightbox={() => useLightboxStore.getState().openLightbox(lightboxItems, idx, sessionId)}
        />
      ))}
    </div>
  );
};
