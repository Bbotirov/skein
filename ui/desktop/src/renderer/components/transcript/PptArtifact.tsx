import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { FileMoreButton, FileTypeTile } from '../files/FileCard';
import { fileSurfaceProps } from '../../store/previewStore';
import { ExternalLink, FolderOpen } from 'lucide-react';
import type { ToolCallItem } from '../../../shared/chat';
import { useSessionStore } from '../../store/sessionStore';
import { useAppStore } from '../../store/appStore';

const SAVED_RE = /Saved presentation: (.+?\.pptx)\s*$/im;
const SLIDES_RE = /Slides: (\d+)/i;

export function parsePptOutput(output: string | undefined): { file: string; slides?: number } | null {
  if (!output) return null;
  const m = SAVED_RE.exec(output);
  if (!m) return null;
  const slides = SLIDES_RE.exec(output);
  return { file: m[1].trim(), ...(slides ? { slides: Number(slides[1]) } : {}) };
}

/** Path of `file` relative to `root`, or null when it is outside (case-insensitive on Windows paths). */
export function relativeInside(root: string, file: string): string | null {
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');
  const r = norm(root);
  const f = norm(file);
  const ci = /^[a-z]:\//i.test(r);
  const prefix = `${r}/`;
  if (!(ci ? f.toLowerCase().startsWith(prefix.toLowerCase()) : f.startsWith(prefix))) return null;
  return f.slice(prefix.length);
}

/** Artifact card for a deck saved by the ppt tool: Open and Show in folder. */
export function PptArtifacts({ tools }: { tools: ToolCallItem[] }) {
  const { t } = useTranslation();
  const cwd = useSessionStore((s) => s.tasks.find((x) => x.id === s.activeTaskId)?.cwd);
  const pushToast = useAppStore((s) => s.pushToast);
  const decks = useMemo(
    () => tools.filter((x) => x.status === 'done').map((x) => ({ id: x.id, deck: parsePptOutput(x.output) })).filter((x) => x.deck),
    [tools],
  );
  if (decks.length === 0 || !cwd) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
      {decks.map(({ id, deck }) => {
        const rel = relativeInside(cwd, deck!.file);
        const name = deck!.file.split(/[\\/]/).pop() ?? deck!.file;
        return (
          <div key={id} className="ppt-artifact" data-testid="ppt-artifact" data-file={deck!.file}>
            <FileTypeTile name={name} size={36} />
            <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
              <span data-testid="ppt-artifact-name" style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} {...fileSurfaceProps(deck!.file, name, undefined, { clickToPreview: false })}>{name}</span>
              <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                {deck!.slides ? t('ppt.slides', { count: deck!.slides }) : 'PowerPoint'} · {rel ?? deck!.file}
              </span>
            </span>
            {rel && (
              <>
                <button
                  type="button"
                  className="qv-btn"
                  data-testid="ppt-artifact-open"
                  style={{ height: 26, fontSize: 12 }}
                  onClick={async () => {
                    const res = await window.qoder.files.openDefault(cwd, rel);
                    if (!res.ok) pushToast(res.error ?? t('ppt.openFailed'), 'error');
                  }}
                >
                  <ExternalLink size={12} /> {t('ppt.open')}
                </button>
                <button
                  type="button"
                  className="qv-btn"
                  data-testid="ppt-artifact-reveal"
                  style={{ height: 26, fontSize: 12 }}
                  onClick={async () => {
                    if (!(await window.qoder.files.reveal(cwd, rel))) pushToast(t('ppt.missing'), 'error');
                  }}
                >
                  <FolderOpen size={12} /> {t('ppt.showInFolder')}
                </button>
              </>
            )}
            <FileMoreButton path={deck!.file} name={name} />
          </div>
        );
      })}
    </div>
  );
}
