import React from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, FolderOpen, Plus } from 'lucide-react';
import { formatFileSize } from '../../../shared/dnd';
import { addFileToChat, composerAvailable, fileSurfaceProps, usePreviewStore } from '../../store/previewStore';
import { useMediaGrantUrl } from '../media/useMediaGrantUrl';

export interface AnnotatedImageArtifactProps {
  path: string;
  name: string;
  size?: number;
  annotationCount?: number;
  sessionId?: string;
}

export const AnnotatedImageArtifact: React.FC<AnnotatedImageArtifactProps> = ({
  path,
  name,
  size,
  annotationCount,
  sessionId,
}) => {
  const { t } = useTranslation();
  const { url } = useMediaGrantUrl(undefined, path, sessionId);
  const canAdd = composerAvailable();
  const surface = fileSurfaceProps(path, name, sessionId);

  return (
    <div
      className="pv-artifact-card"
      data-testid="canvas-annotated-artifact"
      data-path={path}
      {...surface}
    >
      <div className="pv-artifact-thumb">
        {url ? <img src={url} alt={name} draggable={false} /> : <span className="pv-artifact-placeholder" />}
      </div>
      <div className="pv-artifact-info">
        <div className="pv-artifact-title-row">
          <span className="pv-artifact-name" title={path}>
            {name}
          </span>
          <span className="files-badge">
            {t('s22b.canvas.annotatedBadge', { count: annotationCount ?? 0 })}
          </span>
        </div>
        <div className="pv-artifact-meta">
          {typeof size === 'number' && <span>{formatFileSize(size)}</span>}
          <span className="pv-artifact-path" title={path}>
            {path}
          </span>
        </div>
        <div className="pv-artifact-actions" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="qv-btn"
            data-testid="canvas-artifact-preview"
            onClick={() => void usePreviewStore.getState().openPreview(path, sessionId)}
          >
            <Eye size={12} /> {t('s22b.canvas.openInPreview')}
          </button>
          <button
            type="button"
            className="qv-btn"
            data-testid="canvas-artifact-add-chat"
            disabled={!canAdd}
            onClick={() => addFileToChat(path, name)}
          >
            <Plus size={12} /> {t('s22b.canvas.addToChat')}
          </button>
          <button
            type="button"
            className="qv-btn"
            data-testid="canvas-artifact-reveal"
            onClick={() => void window.qoder.app.showInFolder(path)}
          >
            <FolderOpen size={12} /> {t('s22b.canvas.showInFolder')}
          </button>
        </div>
      </div>
    </div>
  );
};
