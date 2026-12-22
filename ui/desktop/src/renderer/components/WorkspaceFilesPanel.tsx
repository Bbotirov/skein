import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileMoreButton, FileTypeTile } from './files/FileCard';
import { fileSurfaceProps, usePreviewStore } from '../store/previewStore';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  File,
  FileCode2,
  FileImage,
  Folder,
  FolderOpen,
  FolderSearch,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import type { WorkspaceFileEntry, WorkspacePreview } from '../../shared/workspaceTools';
import { useAppStore } from '../store/appStore';
import { useSettingsStore } from '../store/settingsStore';
import { getShikiHighlighter, normalizeLanguage } from './transcript/shikiSingleton';

const HIGHLIGHT_LIMIT = 150_000;
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|ico|svg)$/i;

type Props = {
  cwd: string;
  onClose: () => void;
};

function entryIcon(entry: WorkspaceFileEntry, expanded: boolean) {
  if (entry.kind === 'dir') return expanded ? <FolderOpen size={14} /> : <Folder size={14} />;
  if (IMAGE_EXT.test(entry.name)) return <FileImage size={14} />;
  if (/\.(tsx?|jsx?|mjs|cjs|json|css|html|py|rs|go|md|ya?ml|toml|ps1|sh)$/i.test(entry.name)) return <FileCode2 size={14} />;
  return <File size={14} />;
}

function formatSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function HighlightedCode({ code, language }: { code: string; language: string }) {
  const themeMode = useSettingsStore((s) => s.settings.appearance.themeMode);
  const [html, setHtml] = useState<string | null>(null);
  const lang = normalizeLanguage(language);

  useEffect(() => {
    let alive = true;
    setHtml(null);
    if (lang === 'text' || code.length > HIGHLIGHT_LIMIT) return undefined;
    void getShikiHighlighter()
      .then((hl) => {
        if (!alive) return;
        // Shiki escapes the source text; the markup is its own token spans.
        setHtml(hl.codeToHtml(code, { lang, theme: themeMode === 'light' ? 'github-light-default' : 'github-dark-default' }));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [code, lang, themeMode]);

  if (html) return <div className="files-preview-code shiki-host" dangerouslySetInnerHTML={{ __html: html }} />;
  return (
    <pre className="files-preview-code">
      <code>{code}</code>
    </pre>
  );
}

export function WorkspaceFilesPanel({ cwd, onClose }: Props) {
  // The folder the main process lists (an empty cwd means the default folder): Preview needs absolute paths.
  const [rootAbs, setRootAbs] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void window.qoder.files.root(cwd || null).then((r) => alive && setRootAbs(r));
    return () => {
      alive = false;
    };
  }, [cwd]);
  const absOf = (rel: string) => `${(rootAbs ?? cwd).replace(/[\\/]+$/, '')}/${rel}`;
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const windowWidth = useAppStore((s) => s.windowWidth);
  const setNarrowSidebarDrawerOpen = useAppStore((s) => s.setNarrowSidebarDrawerOpen);
  const compactFiles = windowWidth < 960;
  const [root, setRoot] = useState('');
  const [children, setChildren] = useState<Record<string, WorkspaceFileEntry[]>>({});
  const [ignoredCount, setIgnoredCount] = useState(0);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<WorkspaceFileEntry[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState<WorkspacePreview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDir = useCallback(
    async (rel: string) => {
      const res = await window.qoder.files.list(cwd, rel);
      setChildren((c) => ({ ...c, [rel]: res.entries }));
      if (rel === '') {
        setRoot(res.root);
        setIgnoredCount(res.ignored);
      }
    },
    [cwd],
  );

  const refresh = useCallback(async () => {
    setError(null);
    try {
      const keep = [...expanded];
      setChildren({});
      await loadDir('');
      for (const rel of keep) await loadDir(rel).catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [expanded, loadDir]);

  useEffect(() => {
    setExpanded(new Set());
    setSelected(null);
    setPreview(null);
    setQuery('');
    setHits(null);
    setChildren({});
    void loadDir('').catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, [loadDir]);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setHits(null);
      return undefined;
    }
    const timer = setTimeout(() => {
      void window.qoder.files.search(cwd, q).then((r) => setHits(r.hits));
    }, 160);
    return () => clearTimeout(timer);
  }, [query, cwd]);

  const toggleDir = (rel: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(rel)) next.delete(rel);
      else {
        next.add(rel);
        if (!children[rel]) void loadDir(rel).catch((err) => setError(String(err)));
      }
      return next;
    });
  };

  const revealDir = async (rel: string) => {
    setQuery('');
    const parts = rel.split('/');
    const chain = parts.map((_, i) => parts.slice(0, i + 1).join('/'));
    for (const r of chain) if (!children[r]) await loadDir(r).catch(() => undefined);
    setExpanded((prev) => new Set([...prev, ...chain]));
  };


  const openFile = async (rel: string) => {
    setSelected(rel);
    setPreview(await window.qoder.files.preview(cwd, rel));
  };

  const act = async (kind: 'open' | 'reveal' | 'copy', rel: string) => {
    if (kind === 'open') {
      const r = await window.qoder.files.openDefault(cwd, rel);
      if (!r.ok) pushToast(r.error ?? t('s31.misc.cannotOpen'), 'error');
    } else if (kind === 'reveal') {
      await window.qoder.files.reveal(cwd, rel);
    } else {
      await window.qoder.files.copyPath(cwd, rel);
      pushToast(t('tools.pathCopied'), 'success');
    }
  };

  const renderRow = (entry: WorkspaceFileEntry, depth: number, flat = false) => {
    const isDir = entry.kind === 'dir';
    const isOpen = expanded.has(entry.rel);
    return (
      <div key={entry.rel}>
        <div className="file-row-wrap">
        <button
          type="button"
          className="files-row"
          data-testid="files-row"
          data-rel={entry.rel}
          data-kind={entry.kind}
          data-selected={selected === entry.rel}
          style={{ paddingLeft: 8 + depth * 14 }}
          title={entry.rel}
          onClick={() => (isDir && !flat ? toggleDir(entry.rel) : isDir ? void revealDir(entry.rel) : void openFile(entry.rel))}
          onDoubleClick={isDir ? undefined : () => void usePreviewStore.getState().openPreview(absOf(entry.rel))}
          onContextMenu={isDir ? undefined : fileSurfaceProps(absOf(entry.rel), entry.name).onContextMenu}
        >
          <span className="files-row-chevron">
            {isDir && !flat ? isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} /> : null}
          </span>
          <span className="files-row-icon">{isDir ? entryIcon(entry, isOpen) : <FileTypeTile name={entry.name} size={18} />}</span>
          <span className="files-row-name">{flat ? entry.rel : entry.name}</span>
        </button>
        {!isDir && <FileMoreButton path={absOf(entry.rel)} name={entry.name} small />}
        </div>
        {isDir && !flat && isOpen && (
          <div>
            {(children[entry.rel] ?? []).map((c) => renderRow(c, depth + 1))}
            {children[entry.rel]?.length === 0 && (
              <div className="files-empty" style={{ paddingLeft: 30 + depth * 14 }}>
                {t('tools.emptyDir')}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const top = children[''] ?? [];

  return (
    <aside
      className={`files-panel${compactFiles ? ' files-panel--overlay' : ''}`}
      data-testid="workspace-files-panel"
      aria-label={t('tools.files')}
      onMouseDown={() => setNarrowSidebarDrawerOpen(false)}
    >
      <div className="files-tree">
        <div className="files-header">
          <span className="files-title" title={root}>
            {root ? root.split(/[\\/]/).filter(Boolean).pop() : t('tools.files')}
          </span>
          <button type="button" className="titlebar-icon-btn" title={t('tools.refresh')} aria-label={t('tools.refresh')} data-testid="files-refresh" onClick={() => void refresh()}>
            <RefreshCw size={13} />
          </button>
          <button type="button" className="titlebar-icon-btn" title={t('tools.reveal')} aria-label={t('tools.reveal')} onClick={() => void act('reveal', '.')}>
            <FolderSearch size={13} />
          </button>
          <button type="button" className="titlebar-icon-btn" title={t('tools.collapse')} aria-label={t('tools.collapse')} data-testid="files-close" onClick={onClose}>
            <X size={13} />
          </button>
        </div>
        <label className="files-search">
          <Search size={13} />
          <input
            data-testid="files-search"
            value={query}
            placeholder={t('tools.searchFiles')}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setQuery('');
            }}
          />
        </label>
        <div className="files-list">
          {error && <div className="files-error">{error}</div>}
          {hits
            ? hits.length === 0
              ? <div className="files-empty">{t('tools.noMatches')}</div>
              : hits.map((h) => renderRow(h, 0, true))
            : top.map((e) => renderRow(e, 0))}
          {!hits && children[''] && top.length === 0 && <div className="files-empty">{t('tools.emptyDir')}</div>}
        </div>
        {ignoredCount > 0 && !hits && <div className="files-footnote">{t('tools.ignoredHint', { count: ignoredCount })}</div>}
      </div>

      {preview && (
        <section className="files-preview" data-testid="files-preview" data-kind={preview.kind}>
          <div className="files-header">
            <span className="files-title" title={preview.rel}>{preview.rel}</span>
            {preview.kind !== 'error' && (
              <>
                <span className="files-badge">{t('tools.readOnly')}</span>
                <button type="button" className="titlebar-icon-btn" title={t('tools.openDefault')} aria-label={t('tools.openDefault')} data-testid="files-open-default" onClick={() => void act('open', preview.rel)}>
                  <ExternalLink size={13} />
                </button>
                <button type="button" className="titlebar-icon-btn" title={t('tools.reveal')} aria-label={t('tools.reveal')} data-testid="files-reveal" onClick={() => void act('reveal', preview.rel)}>
                  <FolderSearch size={13} />
                </button>
                <button type="button" className="titlebar-icon-btn" title={t('tools.copyPath')} aria-label={t('tools.copyPath')} data-testid="files-copy-path" onClick={() => void act('copy', preview.rel)}>
                  <Copy size={13} />
                </button>
              </>
            )}
            <button type="button" className="titlebar-icon-btn" title={t('tools.closePanel')} aria-label={t('tools.closePanel')} data-testid="files-preview-close" onClick={() => { setPreview(null); setSelected(null); }}>
              <X size={13} />
            </button>
          </div>
          <div className="files-preview-body">
            {preview.kind === 'text' && (
              <>
                {preview.truncated && <div className="files-footnote">{t('tools.truncated')}</div>}
                <HighlightedCode code={preview.content} language={preview.language} />
              </>
            )}
            {preview.kind === 'image' && (
              <div className="files-preview-image">
                <img src={preview.dataUrl} alt={preview.rel} />
                <span className="files-footnote">{formatSize(preview.size)}</span>
              </div>
            )}
            {preview.kind === 'binary' && <div className="files-empty">{t('tools.binaryFile')} ({formatSize(preview.size)})</div>}
            {preview.kind === 'error' && <div className="files-error">{preview.message}</div>}
          </div>
        </section>
      )}
    </aside>
  );
}
