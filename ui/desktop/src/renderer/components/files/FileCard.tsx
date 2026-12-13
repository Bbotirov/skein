import React, { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useSettingsStore } from '../../store/settingsStore';
import {
  Copy,
  Eye,
  File,
  FileArchive,
  FileAudio,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileTerminal,
  FileText,
  FileVideo2,
  Folder,
  MoreHorizontal,
  Presentation,
} from 'lucide-react';
import { classifyFile, extOf, isPreviewable } from '../../../shared/filePreview';
import { formatFileSize } from '../../../shared/dnd';
import { fileSurfaceProps, runFileAction, usePreviewStore } from '../../store/previewStore';

type Tone = 'info' | 'ok' | 'warn' | 'danger' | 'accent' | 'muted';

const ARCHIVE = new Set(['.zip', '.7z', '.rar', '.tar', '.gz', '.tgz', '.bz2', '.xz']);
const SHEET = new Set(['.xlsx', '.xls', '.csv', '.tsv', '.ods']);
const SLIDES = new Set(['.pptx', '.ppt', '.key', '.odp']);
const DOC = new Set(['.docx', '.doc', '.rtf', '.odt']);

/** Icon and colour of a file type: the tile on cards, rows and the Preview header. */
export function fileTypeVisual(name: string, isFolder = false): { Icon: typeof File; tone: Tone; label: string } {
  if (isFolder) return { Icon: Folder, tone: 'accent', label: 'Folder' };
  const c = classifyFile(name);
  const ext = extOf(name);
  const label = ext ? ext.slice(1).toUpperCase() : 'File';
  if (c.risky && !['code', 'text', 'markdown', 'html'].includes(c.kind)) return { Icon: FileTerminal, tone: 'danger', label };
  if (ARCHIVE.has(ext)) return { Icon: FileArchive, tone: 'warn', label };
  if (SHEET.has(ext)) return { Icon: FileSpreadsheet, tone: 'ok', label };
  if (SLIDES.has(ext)) return { Icon: Presentation, tone: 'warn', label };
  if (DOC.has(ext)) return { Icon: FileText, tone: 'info', label };
  switch (c.kind) {
    case 'image':
      return { Icon: FileImage, tone: 'ok', label };
    case 'video':
      return { Icon: FileVideo2, tone: 'accent', label };
    case 'audio':
      return { Icon: FileAudio, tone: 'warn', label };
    case 'pdf':
      return { Icon: FileText, tone: 'danger', label };
    case 'code':
    case 'html':
      return { Icon: FileCode2, tone: 'info', label };
    case 'markdown':
    case 'text':
      return { Icon: FileText, tone: 'muted', label };
    default:
      return { Icon: File, tone: 'muted', label };
  }
}

export function FileTypeTile({ name, size = 38, isFolder = false }: { name: string; size?: number; isFolder?: boolean }) {
  const { Icon, tone, label } = fileTypeVisual(name, isFolder);
  const iconSet = useSettingsStore((st) => st.settings.appearance.fileIcons);
  // S25 J-P1: Settings → Appearance → File icons. "seti" shows the extension as text on the type colour.
  if (iconSet === 'seti' && !isFolder) {
    const text = (label === 'File' ? '•' : label).slice(0, 4);
    return (
      <span
        className={`file-tile file-tile-seti tone-${tone}`}
        data-testid="file-tile"
        data-tone={tone}
        data-icons="seti"
        style={{ ['--tile' as string]: `${size}px`, fontSize: Math.max(7, Math.round(size * (text.length > 3 ? 0.26 : 0.32))) }}
        aria-hidden
      >
        {text}
      </span>
    );
  }
  return (
    <span className={`file-tile tone-${tone}`} data-testid="file-tile" data-tone={tone} style={{ ['--tile' as string]: `${size}px` }} aria-hidden>
      <Icon size={Math.round(size * 0.5)} strokeWidth={1.75} />
    </span>
  );
}

export interface FileCardProps {
  path?: string;
  name: string;
  size?: number;
  sessionId?: string;
  /** card: chat attachments, artifacts, Preview header. chip: tool-call files and other dense lists. */
  variant?: 'card' | 'chip';
  testId?: string;
  /** Extra label after the type/size line (e.g. "by path"). */
  badge?: React.ReactNode;
  /** Click opens the Preview for previewable files (default). */
  clickToPreview?: boolean;
  /** Hide the hover actions (Preview header shows its own toolbar). */
  actions?: boolean;
  isFolder?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * S20-J. One file, one look everywhere: a type tile, the name with ellipsis, "TYPE · size",
 * hover actions (Preview, Copy path) and the "…" menu. Right click, the menu key or Shift+F10 open
 * the same menu; Enter previews.
 */
export function FileCard({
  path,
  name,
  size,
  sessionId,
  variant = 'card',
  testId = 'file-card',
  badge,
  clickToPreview = true,
  actions = true,
  isFolder = false,
  className,
  style,
}: FileCardProps) {
  const { t } = useTranslation();
  const moreRef = useRef<HTMLButtonElement>(null);
  const menuPath = usePreviewStore((s) => s.fileMenu?.path);
  const { label } = fileTypeVisual(name, isFolder);
  const surface = isFolder ? {} : fileSurfaceProps(path, name, sessionId, { clickToPreview });
  const previewable = Boolean(path) && !isFolder && isPreviewable(name);
  const subtitle = [label, typeof size === 'number' ? formatFileSize(size) : null].filter(Boolean).join(' · ');
  const menuOpen = Boolean(path) && menuPath === path;

  const openMenu = (e: React.MouseEvent | React.KeyboardEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (!path) return;
    const r = (moreRef.current ?? (e.currentTarget as HTMLElement)).getBoundingClientRect();
    usePreviewStore.getState().openFileMenu({ x: r.right, y: r.bottom + 4, path, name, sessionId, alignRight: true, returnFocus: moreRef.current });
  };
  const stop = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    fn();
  };

  const chip = variant === 'chip';
  return (
    <div
      className={`file-card file-card--${variant}${className ? ` ${className}` : ''}`}
      data-testid={testId}
      data-menu-open={menuOpen ? 'true' : 'false'}
      data-previewable={previewable ? 'true' : 'false'}
      title={path ?? name}
      role={path ? 'button' : undefined}
      aria-label={path ? `${name}, ${subtitle}` : undefined}
      {...surface}
      style={style}
    >
      <FileTypeTile name={name} size={chip ? 22 : 38} isFolder={isFolder} />
      <span className="file-card-text">
        <span className="file-card-name" data-testid={`${testId}-name`}>
          {name}
        </span>
        {!chip && (
          <span className="file-card-meta">
            <span>{subtitle}</span>
            {badge}
          </span>
        )}
      </span>
      {chip && badge}
      {actions && path && !isFolder && (
        <span className="file-card-actions">
          {previewable && !chip && (
            <button
              type="button"
              className="file-card-btn file-card-btn--reveal"
              data-testid="file-card-preview"
              title={t('fileMenu.preview')}
              aria-label={t('fileMenu.preview')}
              onClick={stop(() => void usePreviewStore.getState().openPreview(path, sessionId))}
            >
              <Eye size={14} />
            </button>
          )}
          {!chip && (
            <button
              type="button"
              className="file-card-btn file-card-btn--reveal"
              data-testid="file-card-copy-path"
              title={t('fileMenu.copyPath')}
              aria-label={t('fileMenu.copyPath')}
              onClick={stop(() => void runFileAction(path, 'copyPath', sessionId))}
            >
              <Copy size={14} />
            </button>
          )}
          <button
            ref={moreRef}
            type="button"
            className="file-card-btn"
            data-testid="file-card-more"
            title={t('fileMenu.more')}
            aria-label={t('fileMenu.label', { name })}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={openMenu}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') openMenu(e);
              else e.stopPropagation();
            }}
          >
            <MoreHorizontal size={chip ? 13 : 16} />
          </button>
        </span>
      )}
    </div>
  );
}

/** The "…" button alone, for rows that are buttons themselves (workspace tree, dock lists, artifact cards). */
export function FileMoreButton({ path, name, sessionId, small = false, className }: { path: string; name: string; sessionId?: string; small?: boolean; className?: string }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLButtonElement>(null);
  const open = usePreviewStore((s) => s.fileMenu?.path === path);
  const show = (e: React.SyntheticEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const r = ref.current!.getBoundingClientRect();
    usePreviewStore.getState().openFileMenu({ x: r.right, y: r.bottom + 4, path, name, sessionId, alignRight: true, returnFocus: ref.current });
  };
  return (
    <button
      ref={ref}
      type="button"
      className={`file-card-btn file-more-btn${className ? ` ${className}` : ''}`}
      data-testid="file-more"
      data-open={open ? 'true' : 'false'}
      title={t('fileMenu.more')}
      aria-label={t('fileMenu.label', { name })}
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={show}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') show(e);
      }}
      style={small ? { width: 22, height: 22 } : undefined}
    >
      <MoreHorizontal size={small ? 13 : 16} />
    </button>
  );
}
