import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { classifyFile, extractAbsolutePaths, filePathsOfToolInput } from '../../../shared/filePreview';
import type { SubagentActivityItem } from '../../../shared/subagents';
import { fileSurfaceProps, usePreviewStore } from '../../store/previewStore';

const MAX_THUMBS = 4;

function stringsOf(value: unknown, depth = 0): string[] {
  if (typeof value === 'string') return [value];
  if (depth > 10 || value === null || typeof value !== 'object') return [];
  return Object.values(value as Record<string, unknown>).flatMap((v) => stringsOf(v, depth + 1));
}

/** S20-E: image files a subagent step wrote or read (arguments and result). */
export function subagentImagePaths(item: Pick<SubagentActivityItem, 'args' | 'result'>): string[] {
  // Whole-path arguments (write/read tools) and paths inside commands (shell) or the result.
  const all = [
    ...filePathsOfToolInput(item.args ?? {}),
    ...stringsOf(item.args).flatMap((s) => extractAbsolutePaths(s)),
    ...extractAbsolutePaths(item.result ?? ''),
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of all) {
    const key = p.replace(/\\/g, '/').toLowerCase();
    if (seen.has(key) || classifyFile(p).kind !== 'image') continue;
    seen.add(key);
    out.push(p);
    if (out.length >= MAX_THUMBS) break;
  }
  return out;
}

function Thumb({ path, parentSessionId }: { path: string; parentSessionId: string }) {
  const { t } = useTranslation();
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let grantId: string | null = null;
    let alive = true;
    window.qoder.preview
      .grant(parentSessionId, path)
      .then((g) => {
        if (!alive) return void window.qoder.preview.revoke(g.grantId);
        grantId = g.grantId;
        setSrc(g.url);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      if (grantId) void window.qoder.preview.revoke(grantId);
    };
  }, [path, parentSessionId]);
  if (failed) return null;
  const name = path.replace(/\\/g, '/').split('/').pop() ?? path;
  const surface = fileSurfaceProps(path, name, parentSessionId, { clickToPreview: false });
  return (
    <button
      type="button"
      className="subagent-thumb"
      data-testid="subagent-thumb"
      data-path={path}
      data-loaded={src ? 'true' : 'false'}
      title={`${name}\n${t('preview.preview')}`}
      aria-label={`${t('preview.preview')}: ${name}`}
      onContextMenu={surface.onContextMenu}
      onClick={(e) => {
        e.stopPropagation();
        void usePreviewStore.getState().openPreview(path, parentSessionId);
      }}
    >
      {src ? <img src={src} alt={name} draggable={false} /> : <span className="subagent-thumb-placeholder" />}
    </button>
  );
}

export function SubagentThumbnails({ item, parentSessionId }: { item: SubagentActivityItem; parentSessionId: string }) {
  const paths = subagentImagePaths(item);
  if (paths.length === 0) return null;
  return (
    <div data-testid="subagent-thumbs" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginLeft: 22 }}>
      {paths.map((p) => (
        <Thumb key={JSON.stringify([p, item.toolStatus])} path={p} parentSessionId={parentSessionId} />
      ))}
    </div>
  );
}
