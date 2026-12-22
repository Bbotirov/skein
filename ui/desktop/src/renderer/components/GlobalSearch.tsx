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
import type { WebSearchTestResult } from '../../shared/webSearch';
import { useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';
import { ModalShell } from './ui/Modal';
import { ErrorState } from './ui/ErrorState';

type Tab = 'all' | 'messages' | 'files' | 'web';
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
  const [radius, setRadius] = useState(100);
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
  const first = Math.max(0, hit.line - 1 - radius);
  const end = Math.min(lines.length, hit.line + radius);
  return (
    <div className="search-preview" data-testid="global-search-preview" data-state="ready" data-path={hit.path}>
      <div className="search-preview-title">{hit.path}
        {(first > 0 || end < lines.length) && (
          <button type="button" className="qv-btn" onClick={() => setRadius((n) => n + 100)}>
            {t('search.moreLines', { start: first + 1, end, total: lines.length })}
          </button>
        )}
      </div>
      <div className="search-preview-code">
        {lines.slice(first, end).map((line, i) => {
          const n = first + i + 1;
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
  const [extFilter, setExtFilter] = useState('');
  const [result, setResult] = useState<GlobalSearchResult>(EMPTY);
  const [webResult, setWebResult] = useState<WebSearchTestResult | null>(null);
  const [webLoading, setWebLoading] = useState(false);
  const [index, setIndex] = useState(0);
  const [previewHit, setPreviewHit] = useState<FileSearchHit | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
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
    setError(null);
    const timer = setTimeout(() => {
      void window.qoder.sessions
        .globalSearch({ query, cwd, sessionId: scope === 'task' ? activeTaskId : null })
        .then((res) => {
          if (cancelled) return;
          setResult(res);
          setError(null);
          setIndex(0);
          setPreviewHit(null);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setResult(EMPTY);
          setError(err instanceof Error ? err.message : String(err));
        })
        .finally(() => !cancelled && setLoading(false));
    }, query ? 180 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, cwd, scope, activeTaskId, reloadNonce]);

  useEffect(() => {
    if (!open || tab !== 'web') return;
    const q = query.trim();
    if (!q || !window.qoder?.webSearch?.test) {
      setWebResult(null);
      return;
    }
    let cancelled = false;
    setWebLoading(true);
    const timer = setTimeout(() => {
      void window.qoder.webSearch
        .test(q)
        .then((res) => {
          if (!cancelled) setWebResult(res);
        })
        .catch(() => {
          if (!cancelled) setWebResult({ ok: false, engine: null, count: 0, ms: 0, sample: '' });
        })
        .finally(() => {
          if (!cancelled) setWebLoading(false);
        });
    }, 240);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, tab, query]);

  const items = useMemo<GlobalSearchHit[]>(() => {
    if (tab === 'web') return [];
    if (!query.trim()) return result.recent;
    const msgs = tab === 'files' ? [] : result.messages;
    const rawExt = extFilter.trim().toLowerCase();
    const normExt = rawExt ? (rawExt.startsWith('.') ? rawExt : `.${rawExt}`) : '';
    const filesRaw = tab === 'messages' ? [] : result.files;
    const files = normExt ? filesRaw.filter((f) => f.path.toLowerCase().endsWith(normExt)) : filesRaw;
    return [...msgs, ...files];
  }, [result, tab, query, extFilter]);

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

  const TABS: Tab[] = ['all', 'messages', 'files', 'web'];
  const moveTab = (delta: number) => {
    const next = TABS[(TABS.indexOf(tab) + delta + TABS.length) % TABS.length];
    setTab(next);
  };
  const listboxId = 'global-search-listbox';

  return (
    <ModalShell
      className="modal-card search-card"
      data-testid="global-search"
      label={t('search.placeholder')}
      onClose={() => setOpenModal('none')}
      data-has-preview={previewHit ? 'true' : 'false'}
    >
        <div className="search-input-row">
          <Search size={16} className="search-input-icon" aria-hidden="true" />
          <input
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={items[index] ? `global-search-opt-${index}` : undefined}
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
          <div className="search-segment" role="group" aria-label={t('search.placeholder')}>
            {(['task', 'all'] as const).map((s) => (
              <button
                key={s}
                type="button"
                className="search-segment-btn"
                aria-pressed={scope === s}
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
        <div className="search-tabs" role="tablist" aria-label={t('search.placeholder')}>
          {TABS.map((x) => (
            <button
              key={x}
              type="button"
              role="tab"
              id={`global-search-tab-${x}`}
              aria-controls="global-search-panel"
              aria-selected={tab === x}
              tabIndex={tab === x ? 0 : -1}
              className="search-tab"
              data-testid={`global-search-tab-${x}`}
              data-active={tab === x}
              onClick={() => setTab(x)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  moveTab(1);
                } else if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  moveTab(-1);
                } else if (e.key === 'Home') {
                  e.preventDefault();
                  setTab(TABS[0]);
                } else if (e.key === 'End') {
                  e.preventDefault();
                  setTab(TABS[TABS.length - 1]);
                }
              }}
            >
              {x === 'all'
                ? t('search.tabAll')
                : x === 'messages'
                  ? `${t('search.tabMessages')} · ${result.messages.length}`
                  : x === 'files'
                    ? `${t('search.tabFiles')} · ${result.files.length}`
                    : t('s26.search.tabWeb')}
            </button>
          ))}
          {tab !== 'web' && tab !== 'messages' && (
            <input
              type="text"
              className="qv-input search-ext-filter"
              aria-label={t('s26.search.extPlaceholder')}
              data-testid="global-search-ext-filter"
              placeholder={t('s26.search.extPlaceholder')}
              value={extFilter}
              onChange={(e) => setExtFilter(e.target.value)}
            />
          )}
          {result.truncated && tab !== 'web' && (
            <span className="search-truncated-badge" data-testid="global-search-truncated">
              {t('search.truncated')}
            </span>
          )}
          <span className="search-status" data-testid="global-search-status" data-loading={loading || webLoading}>
            {tab === 'web'
              ? webLoading
                ? t('s26.search.webSearching')
                : webResult?.engine ?? ''
              : !cwd && query && tab !== 'messages'
                ? t('search.noWorkspace')
                : result.fileEngine === 'builtin'
                  ? t('search.engineBuiltin')
                  : result.truncated
                    ? t('search.truncated')
                    : ''}
          </span>
        </div>
        <div className="search-body" id="global-search-panel" role="tabpanel" aria-labelledby={`global-search-tab-${tab}`}>
          <div className="search-list" ref={listRef} id={tab === 'web' ? undefined : listboxId} role={tab === 'web' || error ? undefined : 'listbox'}>
            {tab === 'web' ? (
              <div data-testid="global-search-web-pane" className="search-web-pane">
                {!query.trim() ? (
                  <div className="palette-empty">{t('s26.search.webPrompt')}</div>
                ) : webLoading ? (
                  <div className="palette-empty">{t('s26.search.webSearching')}</div>
                ) : webResult?.ok ? (
                  <div className="search-web-result">
                    <div className="search-web-summary">
                      {t('s26.search.webSummary', {
                        engine: webResult.engine ?? 'web',
                        count: webResult.count,
                        ms: webResult.ms,
                      })}
                    </div>
                    <pre data-testid="global-search-web-sample" className="search-web-sample">
                      {webResult.sample}
                    </pre>
                  </div>
                ) : (
                  <div className="search-web-unavailable">
                    <div className="palette-empty search-web-unavailable-text">
                      {webResult?.sample || t('s26.search.webUnavailable')}
                    </div>
                    <button
                      type="button"
                      className="qv-btn"
                      onClick={() => {
                        setOpenModal('none');
                        navigate('settings', { settingsTab: 'network' });
                      }}
                    >
                      {t('s26.search.configureWebSearch')}
                    </button>
                  </div>
                )}
              </div>
            ) : error ? (
              <ErrorState
                variant="action"
                className="search-error"
                description={t('s28.common.errorHint')}
                detail={error}
                onRetry={() => {
                  setError(null);
                  setReloadNonce((n) => n + 1);
                }}
              />
            ) : (
              <>
            {items.length === 0 && !loading && <div className="palette-empty">{t('search.empty')}</div>}
            {items.map((hit, idx) => {
              const header = hit.kind !== lastKind ? sectionLabel(hit.kind) : null;
              lastKind = hit.kind;
              return (
                <React.Fragment key={`${hit.kind}:${hit.id}`}>
                  {header && <div className="palette-group" role="group" aria-label={header}>{header}</div>}
                  <button
                    type="button"
                    role="option"
                    id={`global-search-opt-${idx}`}
                    aria-selected={idx === index}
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
              </>
            )}
          </div>
          {tab !== 'web' && previewHit && cwd && <FilePreview key={JSON.stringify([cwd, previewHit.path, previewHit.line])} cwd={cwd} hit={previewHit} query={query.trim()} />}
        </div>
    </ModalShell>
  );
};
