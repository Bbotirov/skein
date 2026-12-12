import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fileSurfaceProps } from '../../store/previewStore';
import { ExternalLink, FolderOpen, ImageOff } from 'lucide-react';
import type { ToolCallItem } from '../../../shared/chat';
import { parseImageToolOutput, type GeneratedImage, type ImageSearchResult } from '../../../shared/imageTools';

/** Loads an image through the main-process proxy; the renderer never fetches remote hosts itself. */
function useProxiedImage(load: () => Promise<string>, key: string): { src: string | null; failed: boolean } {
  const [state, setState] = useState<{ src: string | null; failed: boolean }>({ src: null, failed: false });
  useEffect(() => {
    let cancelled = false;
    setState({ src: null, failed: false });
    load()
      .then((src) => !cancelled && setState({ src, failed: false }))
      .catch(() => !cancelled && setState({ src: null, failed: true }));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

function SearchTile({ result }: { result: ImageSearchResult }) {
  const { src, failed } = useProxiedImage(() => window.qoder.media.fetchImage(result.thumbnail), result.thumbnail);
  return (
    <button
      type="button"
      className="image-tile"
      data-testid="image-search-tile"
      data-loaded={src ? 'true' : failed ? 'failed' : 'loading'}
      title={`${result.title}\n${result.url}`}
      onClick={() => void window.qoder.app.openExternal(result.url)}
    >
      <span className="image-tile-frame">
        {src ? <img src={src} alt={result.title} /> : failed ? <ImageOff size={18} /> : <span className="image-tile-skeleton" />}
      </span>
      <span className="image-tile-caption">
        <span className="image-tile-title">{result.title}</span>
        <span className="image-tile-source">
          {result.source} <ExternalLink size={10} />
        </span>
      </span>
    </button>
  );
}

function GeneratedTile({ image }: { image: GeneratedImage }) {
  const { t } = useTranslation();
  const { src, failed } = useProxiedImage(() => window.qoder.media.readGenerated(image.path), image.path);
  return (
    <figure className="generated-image" data-testid="generated-image" data-loaded={src ? 'true' : failed ? 'failed' : 'loading'}>
      {src ? <img src={src} alt={image.prompt} style={{ cursor: 'zoom-in' }} {...fileSurfaceProps(image.path)} /> : failed ? <ImageOff size={22} /> : <span className="image-tile-skeleton" />}
      <figcaption>
        <span className="generated-image-path" data-testid="generated-image-path" title={image.path} {...fileSurfaceProps(image.path, undefined, undefined, { clickToPreview: false })}>
          {image.path}
        </span>
        <span className="generated-image-meta">
          {image.provider}
          {image.model ? ` · ${image.model}` : ''} · {image.width}×{image.height}
        </span>
        <button type="button" className="message-action" title={t('tools.reveal')} aria-label={t('tools.reveal')} onClick={() => void window.qoder.media.revealGenerated(image.path)}>
          <FolderOpen size={13} />
        </button>
      </figcaption>
    </figure>
  );
}

/** Image grid / generated image for the bundled image tools, shown under the tool group. */
export function ToolMedia({ tools }: { tools: ToolCallItem[] }) {
  const payloads = useMemo(
    () => tools.filter((x) => x.status === 'done').map((x) => ({ id: x.id, payload: parseImageToolOutput(x.output) })).filter((x) => x.payload),
    [tools],
  );
  if (payloads.length === 0) return null;
  return (
    <div className="tool-media">
      {payloads.map(({ id, payload }) =>
        payload!.kind === 'search' ? (
          <div key={id} className="image-grid" data-testid="image-search-grid" data-provider={payload!.provider}>
            {payload!.results.map((r) => (
              <SearchTile key={r.url + r.thumbnail} result={r} />
            ))}
          </div>
        ) : (
          <div key={id} className="generated-images">
            {payload!.images.map((img) => (
              <GeneratedTile key={img.path} image={img} />
            ))}
          </div>
        ),
      )}
    </div>
  );
}
