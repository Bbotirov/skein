import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileText, Hash, MessageSquare, Search } from 'lucide-react';
import {
  findRanges,
  splitHighlight,
  type FileSearchHit,
  type GlobalSearchHit,
  type GlobalSearchResult,
  type TextRange,
} from '../../shared/search';
import type { WorkspacePreview } from '../../shared/workspaceTools';
import { useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';

type Tab = 'all' | 'messages' | 'files';
type Scope = 'task' | 'all';

const EMPTY: GlobalSearchResult = { files: [], messages: [], recent: [], fileEngine: 'none', truncated: false };

function Highlighted({ text, ranges }: { text: string; ranges: TextRange[] }) {
  return (
    <>
      {splitHighlight(text, ranges).map((p, i) => (p.mark ? <mark key={i} className="search-mark">{p.text}</mark> : <React.Fragment key={i}>{p.text}</React.Fragment>))}
    </>
  );
}

function FilePreview({ cwd, hit, query }: { cwd: string; hit: FileSearchHit; query: string }) {
  const { t } = useTranslation();
  const [preview, setPreview] = useState<WorkspacePreview | null>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let cancelled = false;
    setPreview(null);
    void window.qoder.files
      .preview(cwd, hit.path)
      .then((p) => !cancelled && setPreview(p))
      .catch((err: unknown) => !cancelled && setPreview({ kind: 'error', rel: hit.path, message: String(err) }));
    return () => {
      cancelled = true;
    };
  }, [cwd, hit.path]);
  useEffect(() => {
    lineRef.current?.scrollIntoView({ block: 'center' });
  }, [preview, hit.line]);
  if (!preview) return <div className="search-preview" data-testid="global-search-preview" data-state="loading" />;
  if (preview.kind !== 'text') {
    return (
      <div className="search-preview" data-testid="global-search-preview" data-state="unavailable">
        <div className="search-preview-empty">{t('search.previewUnavailable')}</div>
      </div>
    );
  }
  const lines = preview.content.split(/\r?\n/);
  return (
    <div className="search-preview" data-testid="global-search-preview" data-state="ready" data-path={hit.path}>
      <div className="search-preview-title">{hit.path}</div>
      <div className="search-preview-code">
        {lines.map((line, i) => {
          const n = i + 1;
          const current = n === hit.line;
          return (
            <div
              key={n}
              ref={current ? lineRef : undefined}
              className="search-preview-line"
              data-testid="global-search-preview-line"
              data-line={n}
              data-hit={current ? 'true' : undefined}
            >
              <span className="search-preview-ln">{n}</span>
              <span className="search-preview-text">
                <Highlighted text={line} ranges={findRanges(line, query)} />
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** One search screen for workspace files (ripgrep) and task messages (Goose session store). */
export const GlobalSearch: React.FC = () => {
  const { t } = useTranslation();
  const openModal = useAppStore((s) => s.openModal);
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const navigate = useAppStore((s) => s.navigate);
  const activeView = useAppStore((s) => s.activeView);
  const tasks = useSessionStore((s) => s.tasks);
  const activeTaskId = useSessionStore((s) => s.activeTaskId);
  const workspaces = useSessionStore((s) => s.workspaces);
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId);
  const open = openModal === 'globalSearch';
  const activeTask = tasks.find((x) => x.id === activeTaskId) ?? null;
  const cwd = (activeView === 'chat' ? activeTask?.cwd : null) || workspaces.find((w) => w.id === activeWorkspaceId)?.path || activeTask?.cwd || null;
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<Tab>('all');
  const [scope, setScope] = useState<Scope>('all');
  const [result, setResult] = useState<GlobalSearchResult>(EMPTY);
  const [index, setIndex] = useState(0);
  const [previewHit, setPreviewHit] = useState<FileSearchHit | null>(null);
  const [loading, setLoading] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setIndex(0);
    setPreviewHit(null);
    setScope(activeView === 'chat' && activeTaskId ? 'task' : 'all');
  }, [open, activeView, activeTaskId]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      void window.qoder.sessions
        .globalSearch({ query, cwd, sessionId: scope === 'task' ? activeTaskId : null })
        .then((res) => {
          if (cancelled) return;
          setResult(res);
          setIndex(0);
          setPreviewHit(null);
        })
        .catch(() => !cancelled && setResult(EMPTY))
        .finally(() => !cancelled && setLoading(false));
    }, query ? 180 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, cwd, scope, activeTaskId]);

  const items = useMemo<GlobalSearchHit[]>(() => {
    if (!query.trim()) return result.recent;
    const msgs = tab === 'files' ? [] : result.messages;
    const files = tab === 'messages' ? [] : result.files;
    return [...msgs, ...files];
  }, [result, tab, query]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[data-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  if (!open) return null;

  const openTask = (sessionId: string, focusText?: string) => {
    const sess = useSessionStore.getState();
    sess.setActiveTaskId(sessionId);
    if (focusText) sess.setSearchFocus({ taskId: sessionId, text: focusText });
    navigate('chat', { taskId: sessionId });
    setOpenModal('none');
  };

  const activate = (hit: GlobalSearchHit | undefined) => {
    if (!hit) return;
    if (hit.kind === 'task') openTask(hit.sessionId);
    else if (hit.kind === 'message') openTask(hit.sessionId, query.trim());
    else setPreviewHit(hit);
  };

  let lastKind: string | null = null;
  const sectionLabel = (kind: GlobalSearchHit['kind']) =>
    kind === 'task' ? t('search.recent') : kind === 'message' ? t('search.messages') : t('search.files');

  return (
    <div className="modal-backdrop" onClick={() => setOpenModal('none')}>
      <div
        className="modal-card search-card"
        data-testid="global-search"
        data-has-preview={previewHit ? 'true' : 'false'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="search-input-row">
          <Search size={16} style={{ color: 'var(--text-muted)' }} />
          <input
            autoFocus
            data-testid="global-search-input"
            className="palette-input"
            placeholder={t('search.placeholder')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setIndex((i) => Math.min(items.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setIndex((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                activate(items[index]);
              }
            }}
          />
          <div className="search-segment" role="group">
            {(['task', 'all'] as const).map((s) => (
              <button
                key={s}
                type="button"
                className="search-segment-btn"
                data-testid={`global-search-scope-${s}`}
                data-active={scope === s}
                disabled={s === 'task' && !activeTaskId}
                title={s === 'task' && !activeTaskId ? t('palette.noTask') : undefined}
                onClick={() => setScope(s)}
              >
                {s === 'task' ? t('search.scopeTask') : t('search.scopeAll')}
              </button>
            ))}
          </div>
        </div>
        <div className="search-tabs">
          {(['all', 'messages', 'files'] as const).map((x) => (
            <button key={x} type="button" className="search-tab" data-testid={`global-search-tab-${x}`} data-active={tab === x} onClick={() => setTab(x)}>
              {x === 'all' ? t('search.tabAll') : x === 'messages' ? `${t('search.tabMessages')} · ${result.messages.length}` : `${t('search.tabFiles')} · ${result.files.length}`}
            </button>
          ))}
          <span className="search-status" data-testid="global-search-status" data-loading={loading}>
            {!cwd && query && tab !== 'messages' ? t('search.noWorkspace') : result.fileEngine === 'builtin' ? t('search.engineBuiltin') : result.truncated ? t('search.truncated') : ''}
          </span>
        </div>
        <div className="search-body">
          <div className="search-list" ref={listRef}>
            {items.length === 0 && !loading && <div className="palette-empty">{t('search.empty')}</div>}
            {items.map((hit, idx) => {
              const header = hit.kind !== lastKind ? sectionLabel(hit.kind) : null;
              lastKind = hit.kind;
              return (
                <React.Fragment key={`${hit.kind}:${hit.id}`}>
                  {header && <div className="palette-group">{header}</div>}
                  <button
                    type="button"
                    className="search-hit"
                    data-testid="global-search-hit"
                    data-kind={hit.kind}
                    data-id={hit.id}
                    data-selected={idx === index}
                    onMouseEnter={() => setIndex(idx)}
                    onClick={() => activate(hit)}
                  >
                    {hit.kind === 'task' && (
                      <>
                        <Hash size={13} className="search-hit-icon" />
                        <span className="search-hit-main">{hit.title}</span>
                        <span className="search-hit-sub">{hit.subtitle}</span>
                      </>
                    )}
                    {hit.kind === 'message' && (
                      <>
                        <MessageSquare size={13} className="search-hit-icon" />
                        <span className="search-hit-main">
                          <span className="search-hit-who">{hit.role === 'user' ? t('search.you') : t('search.agent')} · {hit.sessionTitle}</span>
                          <span className="search-hit-snippet"><Highlighted text={hit.snippet} ranges={hit.ranges} /></span>
                        </span>
                      </>
                    )}
                    {hit.kind === 'file' && (
                      <>
                        <FileText size={13} className="search-hit-icon" />
                        <span className="search-hit-main">
                          <span className="search-hit-who">{hit.path}:{hit.line}</span>
                          <span className="search-hit-snippet search-hit-code"><Highlighted text={hit.text} ranges={hit.ranges} /></span>
                        </span>
                      </>
                    )}
                  </button>
                </React.Fragment>
              );
            })}
          </div>
          {previewHit && cwd && <FilePreview cwd={cwd} hit={previewHit} query={query.trim()} />}
        </div>
      </div>
    </div>
  );
};
