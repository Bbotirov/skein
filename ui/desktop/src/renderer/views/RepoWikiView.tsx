import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileText,
  FolderGit2,
  ListTree,
  PanelLeft,
  Pause,
  Pin,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Star,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  RepoWikiSnapshot,
  WikiGenerationState,
  WikiLanguage,
  WikiPageDetails,
  WikiPageMetaRecord,
  WikiRepoDetails,
  WikiRepoSummary,
} from '../../shared/repoWiki';
import { useAppStore } from '../store/appStore';
import { Toggle } from '../components/Toggle';
import { Select } from '../components/ui/Select';
import { Sheet } from '../components/ui/Sheet';
import { LoadingState } from '../components/ui/LoadingState';
import { ErrorState } from '../components/ui/ErrorState';
import { onTabListKeyDown } from '../components/ui/tabList';

const EMPTY_SNAPSHOT: RepoWikiSnapshot = { repos: [], generation: null, settings: { useCardsAsSources: true } };

function headingSlug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9а-яё]+/gi, '-')
      .replace(/^-+|-+$/g, '') || 'section'
  );
}

interface Heading {
  level: number;
  text: string;
  id: string;
}

/** Extracts h2/h3 headings (h1 fallback) in document order and assigns stable DOM ids. */
function extractHeadings(content: string): Heading[] {
  const lines = String(content || '').split(/\r?\n/);
  const all: Heading[] = [];
  let inFence = false;
  for (const line of lines) {
    if (/^```/.test(line.trim())) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = /^(#{1,4})\s+(.+?)\s*$/.exec(line);
    if (m) all.push({ level: m[1].length, text: m[2].replace(/[*`]/g, '').trim(), id: `wiki-h-${all.length}-${headingSlug(m[2])}` });
  }
  return all;
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const token = m[0];
    if (token.startsWith('**')) parts.push(<strong key={`${keyPrefix}-b-${i++}`}>{token.slice(2, -2)}</strong>);
    else parts.push(<code key={`${keyPrefix}-c-${i++}`} className="rw-inline-code">{token.slice(1, -1)}</code>);
    last = m.index + token.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/** Lightweight local Markdown renderer with heading anchors (no network, no HTML injection). */
const MarkdownDoc: React.FC<{ content: string; headings: Heading[] }> = ({ content, headings }) => {
  const lines = String(content || '').split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let headingIdx = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }
    if (trimmed.startsWith('```')) {
      const buf: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        buf.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push(
        <pre key={`k${key++}`} className="rw-code-block">
          <code>{buf.join('\n')}</code>
        </pre>,
      );
      continue;
    }
    const h = /^(#{1,4})\s+(.+?)\s*$/.exec(trimmed);
    if (h) {
      const level = h[1].length;
      const hd = headings[headingIdx];
      headingIdx += 1;
      const id = hd?.id ?? `wiki-h-${headingIdx - 1}`;
      const contentNode = renderInline(h[2], `k${key}`);
      if (level === 1) blocks.push(<h1 key={`k${key++}`} id={id} className="rw-h1">{contentNode}</h1>);
      else if (level === 2) blocks.push(<h2 key={`k${key++}`} id={id} className="rw-h2">{contentNode}</h2>);
      else if (level === 3) blocks.push(<h3 key={`k${key++}`} id={id} className="rw-h3">{contentNode}</h3>);
      else blocks.push(<h4 key={`k${key++}`} id={id} className="rw-h4">{contentNode}</h4>);
      i += 1;
      continue;
    }
    if (/^(-|\*|\d+\.)\s+/.test(trimmed)) {
      const items: React.ReactNode[] = [];
      const ordered = /^\d+\.\s+/.test(trimmed);
      while (i < lines.length && /^(-|\*|\d+\.)\s+/.test(lines[i].trim())) {
        const text = lines[i].trim().replace(/^(-|\*|\d+\.)\s+/, '');
        items.push(<li key={`li-${items.length}`}>{renderInline(text, `k${key}-${items.length}`)}</li>);
        i += 1;
      }
      blocks.push(ordered ? <ol key={`k${key++}`} className="rw-list">{items}</ol> : <ul key={`k${key++}`} className="rw-list">{items}</ul>);
      continue;
    }
    if (trimmed.startsWith('> ')) {
      blocks.push(
        <blockquote key={`k${key++}`} className="rw-quote">
          {renderInline(trimmed.slice(2), `k${key}`)}
        </blockquote>,
      );
      i += 1;
      continue;
    }
    const para: string[] = [trimmed];
    i += 1;
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|> |(-|\*|\d+\.)\s)/.test(lines[i].trim())) {
      para.push(lines[i].trim());
      i += 1;
    }
    blocks.push(<p key={`k${key++}`} className="rw-p">{renderInline(para.join(' '), `k${key}`)}</p>);
  }
  return <div className="rw-doc-body" data-testid="wiki-doc-body">{blocks}</div>;
};

function formatTime(iso: string | undefined | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

const PhaseText: React.FC<{ gen: WikiGenerationState | null; repo: WikiRepoSummary; t: (k: string, o?: Record<string, unknown>) => string }> = ({ gen, repo, t }) => {
  if (!gen) return <>{repo.status === 'generated' ? t('s22d.wiki.statusGenerated') : t('s22d.wiki.statusNotGenerated')}</>;
  if (gen.state === 'paused') return <>{t('s22d.wiki.paused')} · {gen.phase === 'cards' ? t('s22d.wiki.generatingCardsLine') : gen.phase === 'pages' ? t('s22d.wiki.generatingWiki') : t('s22d.wiki.analyzingStructure')}</>;
  if (gen.state === 'generating') {
    if (gen.phase === 'cards') return <>{t('s22d.wiki.generatingCards')}</>;
    if (gen.phase === 'pages') return <>{t('s22d.wiki.generatingWiki')}</>;
    if (gen.phase === 'summary') return <>{t('s22d.wiki.analyzingStructure')}</>;
    return <>{t('s22d.wiki.initializing')}</>;
  }
  if (gen.state === 'done') return <>{t('s22d.wiki.statusGenerated')}</>;
  if (gen.state === 'cancelled') return <>{t('s22d.wiki.generationCancelled')}</>;
  return <>{t('s22d.wiki.error', { error: gen.error ?? '' })}</>;
};

export const RepoWikiView: React.FC = () => {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const windowWidth = useAppStore((s) => s.windowWidth);
  const narrow = windowWidth < 1400;

  const [snapshot, setSnapshot] = useState<RepoWikiSnapshot>(EMPTY_SNAPSHOT);
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [tab, setTab] = useState<'overview' | 'wiki' | 'cards'>('overview');
  const [details, setDetails] = useState<WikiRepoDetails | null>(null);
  const [selectedPageId, setSelectedPageId] = useState<string | null>(null);
  const [pageDetails, setPageDetails] = useState<WikiPageDetails | null>(null);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'generated' | 'not_generated'>('all');
  const [projectQuery, setProjectQuery] = useState('');
  const [cardQuery, setCardQuery] = useState('');
  const [pageQuery, setPageQuery] = useState('');
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [docMode, setDocMode] = useState<'reader' | 'code'>('reader');
  const [activeToc, setActiveToc] = useState<string | null>(null);
  const [treeDrawer, setTreeDrawer] = useState(false);
  const [tocDrawer, setTocDrawer] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [stateTick, setStateTick] = useState(0);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [models, setModels] = useState<Array<{ id: string; label: string }>>([]);
  const [refreshTick, setRefreshTick] = useState(0);
  const pageScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLoadError(null);
    void window.qoder.repoWiki
      .state()
      .then((s) => {
        if (alive) setSnapshot(s);
      })
      .catch((err) => {
        if (alive) setLoadError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    const off = window.qoder.repoWiki.onChanged((s) => {
      setSnapshot(s);
      setLoading(false);
      setLoadError(null);
    });
    void window.qoder.models
      .list()
      .then((res) => {
        if (!alive) return;
        const list = res.models.map((m) => ({ id: m.id, label: `${m.name} · ${m.providerName}` }));
        setModels(list);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      off();
    };
  }, [stateTick]);

  const refresh = () => setRefreshTick((v) => v + 1);
  const repo = useMemo(() => snapshot.repos.find((r) => r.slug === selectedSlug) ?? details?.repo ?? null, [snapshot.repos, selectedSlug, details]);
  const gen = snapshot.generation && snapshot.generation.repoSlug === selectedSlug ? snapshot.generation : null;
  const genStatusKey = snapshot.generation ? `${snapshot.generation.repoSlug}:${snapshot.generation.state}:${snapshot.generation.phase}` : '';

  useEffect(() => {
    if (!selectedSlug) {
      setDetails(null);
      return undefined;
    }
    let alive = true;
    void window.qoder.repoWiki
      .repo(selectedSlug)
      .then((d) => {
        if (!alive) return;
        setDetails(d);
        setSelectedPageId((cur) => {
          if (cur && d.pages.some((p) => p.id === cur)) return cur;
          return (d.pages.find((p) => p.id === 'overview') ?? d.pages[0])?.id ?? null;
        });
        setSelectedCardId((cur) => {
          if (cur && d.cards.some((c) => c.id === cur)) return cur;
          return d.cards[0]?.id ?? null;
        });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [selectedSlug, refreshTick, genStatusKey]);

  useEffect(() => {
    if (!selectedSlug || !selectedPageId) {
      setPageDetails(null);
      return undefined;
    }
    let alive = true;
    void window.qoder.repoWiki
      .page(selectedSlug, selectedPageId)
      .then((p) => {
        if (alive) {
          setPageDetails(p);
          setActiveToc(null);
          pageScrollRef.current?.scrollTo({ top: 0 });
        }
      })
      .catch(() => {
        if (alive) setPageDetails(null);
      });
    return () => {
      alive = false;
    };
  }, [selectedSlug, selectedPageId, refreshTick, genStatusKey]);

  const openRepo = (slug: string, nextTab: 'overview' | 'wiki' | 'cards' = 'overview') => {
    setSelectedSlug(slug);
    setTab(nextTab);
    setSelectedPageId(null);
    setSelectedCardId(null);
    setPageDetails(null);
    setDetails(null);
    setTreeDrawer(false);
    setTocDrawer(false);
    setTagFilter(null);
    setCardQuery('');
    setPageQuery('');
    setRefreshTick((v) => v + 1);
  };

  const goHome = () => {
    setSelectedSlug(null);
    setDetails(null);
    setPageDetails(null);
  };

  // ---- actions -------------------------------------------------------------------------------
  const startGeneration = async () => {
    if (!selectedSlug) return;
    try {
      await window.qoder.repoWiki.generate(selectedSlug, { language: repo?.language ?? 'auto', modelId: repo?.modelId ?? '' });
    } catch (err) {
      pushToast(t('s22d.wiki.error', { error: err instanceof Error ? err.message : String(err) }), 'error');
    }
  };
  const pauseGeneration = async () => {
    if (selectedSlug) await window.qoder.repoWiki.pause(selectedSlug).catch(() => undefined);
  };
  const resumeGeneration = async () => {
    if (selectedSlug) await window.qoder.repoWiki.resume(selectedSlug).catch(() => undefined);
  };
  const cancelGeneration = async () => {
    if (!selectedSlug) return;
    await window.qoder.repoWiki.cancel(selectedSlug).catch(() => undefined);
    pushToast(t('s22d.wiki.generationCancelled'), 'info');
    refresh();
  };
  const togglePinRepo = async (slug: string) => {
    await window.qoder.repoWiki.pinRepo(slug).catch(() => undefined);
  };
  const togglePinPage = async (pageId: string) => {
    if (!selectedSlug) return;
    await window.qoder.repoWiki.pinPage(selectedSlug, pageId).catch(() => undefined);
    refresh();
  };
  const togglePinCard = async (cardId: string) => {
    if (!selectedSlug) return;
    await window.qoder.repoWiki.pinCard(selectedSlug, cardId).catch(() => undefined);
    refresh();
  };
  const deleteCard = async (cardId: string) => {
    if (!selectedSlug) return;
    await window.qoder.repoWiki.deleteCard(selectedSlug, cardId).catch(() => undefined);
    pushToast(t('s22d.wiki.cardDeleted'), 'success');
    setSelectedCardId(null);
    refresh();
  };
  const regenerateCard = async (cardId: string) => {
    if (!selectedSlug) return;
    try {
      await window.qoder.repoWiki.regenerateCard(selectedSlug, cardId);
      pushToast(t('s22d.wiki.movedVersion'), 'success');
      refresh();
    } catch (err) {
      pushToast(t('s22d.wiki.error', { error: err instanceof Error ? err.message : String(err) }), 'error');
    }
  };
  const deletePage = async (pageId: string) => {
    if (!selectedSlug) return;
    await window.qoder.repoWiki.deletePage(selectedSlug, pageId).catch(() => undefined);
    pushToast(t('s22d.wiki.pageDeleted'), 'success');
    setSelectedPageId(null);
    setPageDetails(null);
    refresh();
  };
  const setRepoOptions = async (patch: { language?: WikiLanguage; modelId?: string }) => {
    if (!selectedSlug) return;
    await window.qoder.repoWiki.setRepoOptions(selectedSlug, patch).catch(() => undefined);
    refresh();
  };
  const setAutoUpdate = async (enabled: boolean) => {
    if (!selectedSlug) return;
    await window.qoder.repoWiki.setAutoUpdate(selectedSlug, enabled).catch(() => undefined);
    refresh();
  };
  const setSourcesToggle = async (enabled: boolean) => {
    const next = await window.qoder.repoWiki.setSettings({ useCardsAsSources: enabled }).catch(() => null);
    if (next) setSnapshot(next);
  };
  const copyPage = async () => {
    if (!pageDetails) return;
    try {
      await navigator.clipboard?.writeText(pageDetails.page.content);
    } catch {
      // clipboard may be unavailable
    }
    pushToast(t('s22d.wiki.copied'), 'success');
  };
  const exportPage = async () => {
    if (!selectedSlug || !pageDetails) return;
    try {
      const out = await window.qoder.repoWiki.exportPage(selectedSlug, pageDetails.page.id);
      pushToast(t('s22d.wiki.exported', { path: out }), 'success');
    } catch (err) {
      pushToast(t('s22d.wiki.error', { error: err instanceof Error ? err.message : String(err) }), 'error');
    }
  };

  const headings = useMemo(() => (pageDetails ? extractHeadings(pageDetails.page.content).filter((h) => h.level >= 2 || true) : []), [pageDetails]);
  const tocHeadings = useMemo(() => {
    const h2 = headings.filter((h) => h.level >= 2 && h.level <= 3);
    return h2.length > 0 ? h2 : headings.filter((h) => h.level === 1);
  }, [headings]);

  const jumpToHeading = (id: string) => {
    setActiveToc(id);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    if (narrow) setTocDrawer(false);
  };

  // ---- derived lists -------------------------------------------------------------------------
  const filteredRepos = useMemo(() => {
    const q = projectQuery.trim().toLowerCase();
    return snapshot.repos.filter((r) => {
      if (filter === 'generated' && r.status !== 'generated') return false;
      if (filter === 'not_generated' && r.status === 'generated') return false;
      if (!q) return true;
      return r.name.toLowerCase().includes(q) || r.path.toLowerCase().includes(q) || r.slug.includes(q);
    });
  }, [snapshot.repos, filter, projectQuery]);

  const cards = useMemo(() => details?.cards ?? [], [details]);
  const tags = useMemo(() => {
    const set = new Map<string, number>();
    for (const c of cards) for (const tg of c.tags) set.set(tg, (set.get(tg) ?? 0) + 1);
    return [...set.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8).map(([tg]) => tg);
  }, [cards]);
  const filteredCards = useMemo(() => {
    const q = cardQuery.trim().toLowerCase();
    return cards.filter((c) => {
      if (tagFilter && !c.tags.includes(tagFilter)) return false;
      if (!q) return true;
      return c.title.toLowerCase().includes(q) || c.summary.toLowerCase().includes(q) || c.tags.some((tg) => tg.includes(q)) || c.body.toLowerCase().includes(q);
    });
  }, [cards, cardQuery, tagFilter]);
  const selectedCard = cards.find((c) => c.id === selectedCardId) ?? null;
  const pages = useMemo(() => details?.pages ?? [], [details]);
  const filteredPages = useMemo(() => {
    const q = pageQuery.trim().toLowerCase();
    if (!q) return pages;
    return pages.filter((p) => p.title.toLowerCase().includes(q) || (p.summary ?? '').toLowerCase().includes(q));
  }, [pages, pageQuery]);
  const pinnedPages = pages.filter((p) => p.pinned);
  const pinnedCards = cards.filter((c) => c.pinned);
  const pinnedRepos = snapshot.repos.filter((r) => r.pinned);
  const childrenOf = (parentId: string | null) => filteredPages.filter((p) => (p.parent ?? null) === parentId).sort((a, b) => a.order - b.order);
  const activeGeneration = Boolean(gen && (gen.state === 'generating' || gen.state === 'paused'));
  const shortCommit = (repo?.lastCommit ?? '').slice(0, 8);

  // ---- render helpers ------------------------------------------------------------------------
  const renderGenerationPanel = () => {
    if (!repo) return null;
    const progress = gen ? gen.progress : repo.status === 'generated' ? 100 : 0;
    const activeLabel =
      gen?.phase === 'cards'
        ? t('s22d.wiki.generatingCardsLine')
        : gen?.phase === 'pages'
          ? t('s22d.wiki.generatingWiki')
          : gen?.phase === 'summary'
            ? t('s22d.wiki.analyzingStructure')
            : t('s22d.wiki.analyzingStructure');
    const modelOptions = models.length > 0 ? models : repo.modelId ? [{ id: repo.modelId, label: repo.modelId }] : [];
    return (
      <div className="rw-gen-panel" data-testid="wiki-generation-panel" data-state={gen?.state ?? 'idle'}>
        <div className="rw-gen-head">
          <PhaseText gen={gen} repo={repo} t={t as unknown as (k: string, o?: Record<string, unknown>) => string} />
          <span className="rw-gen-progress-label" data-testid="wiki-progress-label">{progress}%</span>
        </div>
        <div className="rw-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} data-testid="wiki-progress-bar">
          <div className="rw-progress-fill" style={{ width: `${progress}%` }} />
        </div>
        {gen && (gen.state === 'generating' || gen.state === 'paused') && (
          <div className="rw-gen-phase" data-testid="wiki-generation-phase">{activeLabel}</div>
        )}
        <div className="rw-gen-rows">
          <div className="rw-gen-row">
            <span>{t('s22d.wiki.language')}</span>
            <Select
              className="qv-select rw-select"
              data-testid="wiki-language-select"
              disabled={activeGeneration}
              value={repo.language}
              onChange={(e) => void setRepoOptions({ language: e.target.value as WikiLanguage })}
            >
              <option value="auto">{t('s22d.wiki.autoLanguage')}</option>
              <option value="en">{t('s22d.wiki.english')}</option>
              <option value="ru">{t('s22d.wiki.russian')}</option>
            </Select>
          </div>
          <div className="rw-gen-row">
            <span>{t('s22d.wiki.generationModel')}</span>
            <Select
              className="qv-select rw-select"
              data-testid="wiki-model-select"
              disabled={activeGeneration}
              value={repo.modelId || modelOptions[0]?.id || ''}
              onChange={(e) => void setRepoOptions({ modelId: e.target.value })}
            >
              {(repo.modelId && !modelOptions.some((m) => m.id === repo.modelId) ? [{ id: repo.modelId, label: repo.modelId }, ...modelOptions] : modelOptions).map((m) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
              {modelOptions.length === 0 && <option value="">{t('s22d.wiki.mockModelLabel')}</option>}
            </Select>
          </div>
          <div className="rw-gen-row">
            <span>{t('s22d.wiki.cardsCount')}</span>
            <span data-testid="wiki-cards-count">{gen && activeGeneration ? `${gen.cardsDone} / ${gen.cardsTotal}` : repo.cardsCount}</span>
          </div>
          <div className="rw-gen-row">
            <span>{t('s22d.wiki.pagesCount')}</span>
            <span data-testid="wiki-pages-count">{gen && activeGeneration ? `${gen.pagesDone} / ${gen.pagesTotal}` : repo.pagesCount}</span>
          </div>
          <div className="rw-gen-row">
            <span>{t('s22d.wiki.taskTarget')}</span>
            <span className="rw-mono" data-testid="wiki-task-target">{(gen?.taskTarget && gen.taskTarget !== 'workspace' ? gen.taskTarget : repo.branch) || 'workspace'}</span>
          </div>
        </div>
        <div className="rw-gen-actions">
          {activeGeneration && gen?.state === 'generating' && (
            <button type="button" className="qv-btn rw-btn-accent" data-testid="wiki-pause" onClick={() => void pauseGeneration()}>
              <Pause size={13} />
              <span>{t('s22d.wiki.pause')}</span>
            </button>
          )}
          {gen?.state === 'paused' && (
            <button type="button" className="qv-btn rw-btn-accent" data-testid="wiki-resume" onClick={() => void resumeGeneration()}>
              <Play size={13} />
              <span>{t('s22d.wiki.resume')}</span>
            </button>
          )}
          {activeGeneration && (
            <button type="button" className="qv-btn" data-testid="wiki-cancel" onClick={() => void cancelGeneration()}>
              <Square size={12} />
              <span>{t('s22d.wiki.cancel')}</span>
            </button>
          )}
          {!activeGeneration && (
            <button type="button" className="qv-btn rw-btn-accent" data-testid="wiki-generate-btn" onClick={() => void startGeneration()}>
              <Wand2 size={13} />
              <span>{repo.status === 'generated' ? t('s22d.wiki.regenerate') : t('s22d.wiki.generateAll')}</span>
            </button>
          )}
        </div>
        {gen && gen.log.length > 0 && (
          <pre className="rw-log" data-testid="wiki-log">{gen.log.slice(-12).join('\n')}</pre>
        )}
        <div className="rw-local-note">{t('s22d.wiki.localOnly')}</div>
      </div>
    );
  };

  const renderTree = () => (
    <div className="rw-tree" data-testid="wiki-tree">
      <div className="rw-panel-title">
        <ListTree size={13} />
        <span>{t('s22d.wiki.wikiTab')}</span>
      </div>
      <div className="rw-search-wrap">
        <Search size={13} />
        <input
          className="rw-search-input"
          data-testid="wiki-page-search"
          placeholder={t('s22d.wiki.searchPages')}
          value={pageQuery}
          onChange={(e) => setPageQuery(e.target.value)}
        />
      </div>
      <div className="rw-tree-scroll">
        {pinnedPages.length > 0 && (
          <div className="rw-pinned-group">
            <div className="rw-group-label"><Star size={11} /> {t('s22d.wiki.pins')}</div>
            {pinnedPages.map((p) => (
              <button
                key={`pin-${p.id}`}
                type="button"
                className="rw-tree-item"
                data-active={selectedPageId === p.id ? 'true' : 'false'}
                onClick={() => setSelectedPageId(p.id)}
              >
                <Pin size={11} />
                <span>{p.title}</span>
              </button>
            ))}
          </div>
        )}
        {filteredPages.length === 0 ? (
          <div className="rw-empty-small">{t('s22d.wiki.noResults')}</div>
        ) : (
          (() => {
            const rows: React.ReactNode[] = [];
            const renderNode = (p: WikiPageMetaRecord, depth: number) => {
              const kids = childrenOf(p.id);
              const isCollapsed = collapsed[p.id] === true;
              rows.push(
                <div key={p.id} className="rw-tree-row" style={{ paddingLeft: 4 + depth * 14 }}>
                  {kids.length > 0 ? (
                    <button
                      type="button"
                      className="rw-tree-caret"
                      aria-label={t(isCollapsed ? 's22d.wiki.expandTree' : 's22d.wiki.collapseTree')}
                      data-testid={`wiki-tree-toggle-${p.id}`}
                      onClick={() => setCollapsed((c) => ({ ...c, [p.id]: !isCollapsed }))}
                    >
                      {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                    </button>
                  ) : (
                    <span className="rw-tree-caret rw-tree-caret-empty" />
                  )}
                  <button
                    type="button"
                    className="rw-tree-item"
                    data-testid={`wiki-page-item-${p.id}`}
                    data-active={selectedPageId === p.id ? 'true' : 'false'}
                    onClick={() => setSelectedPageId(p.id)}
                    title={p.summary || p.title}
                  >
                    <span className="rw-tree-title">{p.title}</span>
                    {p.pinned && <Pin size={10} className="rw-pin-mark" />}
                  </button>
                </div>,
              );
              if (!isCollapsed) for (const k of kids) renderNode(k, depth + 1);
            };
            for (const p of childrenOf(null)) renderNode(p, 0);
            for (const p of filteredPages) {
              if (p.parent && !filteredPages.some((x) => x.id === p.parent) && p.parent !== null) renderNode(p, 0);
            }
            return rows;
          })()
        )}
      </div>
      {activeGeneration && (
        <div className="rw-tree-generating" data-testid="wiki-tree-generating">
          <span className="rw-spinner" /> {t('s22d.wiki.generating')}
        </div>
      )}
    </div>
  );

  const renderToc = () => (
    <div className="rw-toc" data-testid="wiki-toc">
      <div className="rw-toc-title">{t('s22d.wiki.onThisPage')}</div>
      {tocHeadings.length === 0 ? (
        <div className="rw-empty-small">—</div>
      ) : (
        <nav className="rw-toc-nav">
          {tocHeadings.map((h, idx) => (
            <button
              key={h.id}
              type="button"
              className="rw-toc-item"
              style={{ paddingLeft: h.level >= 3 ? 18 : 8 }}
              data-testid={`wiki-toc-item-${idx}`}
              data-active={activeToc === h.id ? 'true' : 'false'}
              onClick={() => jumpToHeading(h.id)}
            >
              {h.text}
            </button>
          ))}
        </nav>
      )}
    </div>
  );

  // ---- render: overview of all repositories ------------------------------------------------
  if (!selectedSlug) {
    return (
      <div className="rw-shell" data-testid="repo-wiki-view" data-screen="overview">
        <aside className="rw-sidebar">
          <div className="rw-side-title">{t('s22d.wiki.navTitle')}</div>
          <button type="button" className="rw-home-btn" data-active="true" data-testid="wiki-home">
            <BookOpen size={14} />
            <span>{t('s22d.wiki.home')}</span>
          </button>
          <div className="rw-side-section">{t('s22d.wiki.pinned')}</div>
          {pinnedRepos.length === 0 ? (
            <div className="rw-side-hint">{t('s22d.wiki.pinnedHint')}</div>
          ) : (
            pinnedRepos.map((r) => (
              <button key={r.slug} type="button" className="rw-side-link" data-testid={`wiki-pinned-repo-${r.slug}`} onClick={() => openRepo(r.slug)}>
                <FolderGit2 size={13} />
                <span>{r.name}</span>
              </button>
            ))
          )}
        </aside>
        <div className="rw-main rw-overview" data-testid="wiki-overview">
          {loading || loadError ? (
            loading ? (
              <LoadingState label={t('s28.wiki.loading')} skeletonLines={3} testId="wiki-loading" />
            ) : (
              <ErrorState
                variant="load"
                detail={loadError ?? undefined}
                onRetry={() => setStateTick((v) => v + 1)}
                testId="wiki-error"
              />
            )
          ) : (
          <>
          <div className="rw-overview-top">
            <input
              className="rw-search-input rw-project-search"
              data-testid="wiki-project-search"
              placeholder={t('s22d.wiki.searchProjects')}
              value={projectQuery}
              onChange={(e) => setProjectQuery(e.target.value)}
            />
            <button type="button" className="qv-btn" title={t('s28.wiki.refresh')} onClick={() => void window.qoder.repoWiki.state().then(setSnapshot)}>
              <RefreshCw size={13} />
            </button>
          </div>
          <div className="rw-hero">
            <div className="rw-hero-text">
              <h1>
                {t('s22d.wiki.heroLead')} <span className="rw-hero-accent"><Sparkles size={20} /> {t('s22d.wiki.heroName')}</span>
              </h1>
              <p>{t('s22d.wiki.heroSub')}</p>
            </div>
            <div className="rw-hero-art" aria-hidden="true">
              <span className="rw-art-tile rw-art-a"><FileText size={18} /></span>
              <span className="rw-art-tile rw-art-b"><Sparkles size={18} /></span>
              <span className="rw-art-tile rw-art-c"><BookOpen size={18} /></span>
            </div>
          </div>
          {snapshot.repos.length === 0 ? (
            <div className="rw-empty-state" data-testid="wiki-no-workspaces">{t('s22d.wiki.noWorkspace')}</div>
          ) : (
            <>
              <div className="rw-filters">
                <span className="rw-filter-label">{t('s22d.wiki.allWorkspaces')}</span>
                {(
                  [
                    ['all', 's22d.wiki.filterAll'],
                    ['generated', 's22d.wiki.filterGenerated'],
                    ['not_generated', 's22d.wiki.filterNotGenerated'],
                  ] as const
                ).map(([id, key]) => (
                  <button
                    key={id}
                    type="button"
                    className="rw-filter-pill"
                    data-testid={`wiki-filter-${id}`}
                    data-active={filter === id ? 'true' : 'false'}
                    aria-pressed={filter === id}
                    onClick={() => setFilter(id)}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
              <div className="rw-card-grid">
                {filteredRepos.map((r) => (
                  <div
                    key={r.slug}
                    className="rw-repo-card"
                    data-testid={`wiki-repo-card-${r.slug}`}
                    data-status={r.status}
                    data-pinned={r.pinned ? 'true' : 'false'}
                    role="button"
                    tabIndex={0}
                    onClick={() => openRepo(r.slug)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openRepo(r.slug);
                      }
                    }}
                  >
                    <div className="rw-repo-card-top">
                      <span className="rw-repo-icon"><FolderGit2 size={16} /></span>
                      <div className="rw-repo-card-name">
                        <div className="rw-repo-title">{r.name}</div>
                        <div className="rw-repo-counts">
                          <span><FileText size={11} /> {r.pagesCount} {t('s22d.wiki.pages')}</span>
                          <span><Sparkles size={11} /> {r.cardsCount} {t('s22d.wiki.cards')}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="rw-icon-btn"
                        data-testid={`wiki-pin-repo-${r.slug}`}
                        aria-label={r.pinned ? t('s22d.wiki.unpin') : t('s22d.wiki.pin')}
                        title={r.pinned ? t('s22d.wiki.unpin') : t('s22d.wiki.pin')}
                        onClick={(e) => {
                          e.stopPropagation();
                          void togglePinRepo(r.slug);
                        }}
                      >
                        <Pin size={13} className={r.pinned ? 'rw-pin-on' : undefined} />
                      </button>
                    </div>
                    <div className="rw-repo-card-bottom">
                      <span className="rw-status" data-status={r.status} data-testid={`wiki-repo-status-${r.slug}`}>
                        {r.status === 'generated' ? t('s22d.wiki.statusGenerated') : r.status === 'generating' ? t('s22d.wiki.statusGenerating') : t('s22d.wiki.statusNotGenerated')}
                      </span>
                      <button
                        type="button"
                        className="rw-link-btn"
                        data-testid={`wiki-go-generate-${r.slug}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          openRepo(r.slug);
                        }}
                      >
                        {r.status === 'generated' ? t('s22d.wiki.openRepo') : t('s22d.wiki.goToGenerate')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
          </>
          )}
        </div>
      </div>
    );
  }

  // ---- render: repository view ---------------------------------------------------------------
  return (
    <div className="rw-shell" data-testid="repo-wiki-view" data-screen="repo" data-repo={selectedSlug}>
      <aside className="rw-sidebar">
        <div className="rw-side-title">{t('s22d.wiki.navTitle')}</div>
        <button type="button" className="rw-home-btn" data-testid="wiki-home" onClick={goHome}>
          <BookOpen size={14} />
          <span>{t('s22d.wiki.home')}</span>
        </button>
        <div className="rw-side-section">{t('s22d.wiki.pinned')}</div>
        {pinnedPages.length + pinnedCards.length === 0 ? (
          <div className="rw-side-hint">{t('s22d.wiki.pinnedEmpty')}</div>
        ) : (
          <>
            {pinnedPages.map((p) => (
              <button
                key={p.id}
                type="button"
                className="rw-side-link"
                data-testid={`wiki-pinned-page-${p.id}`}
                onClick={() => {
                  setTab('wiki');
                  setSelectedPageId(p.id);
                }}
              >
                <FileText size={12} />
                <span>{p.title}</span>
              </button>
            ))}
            {pinnedCards.map((c) => (
              <button
                key={c.id}
                type="button"
                className="rw-side-link"
                data-testid={`wiki-pinned-card-${c.id}`}
                onClick={() => {
                  setTab('cards');
                  setSelectedCardId(c.id);
                }}
              >
                <Sparkles size={12} />
                <span>{c.title}</span>
              </button>
            ))}
          </>
        )}
      </aside>

      <div className="rw-main">
        <div className="rw-repo-header">
          <div className="rw-breadcrumb">
            <button type="button" className="rw-crumb-link" onClick={goHome}>{t('s22d.wiki.navTitle')}</button>
            <ChevronRight size={13} />
            <span className="rw-crumb-current">{repo?.name ?? selectedSlug}</span>
          </div>
          <div className="rw-tabs" role="tablist" aria-label={t('s22d.wiki.navTitle')} onKeyDown={onTabListKeyDown}>
            {(['overview', 'wiki', 'cards'] as const).map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`wiki-tab-${id}`}
                aria-controls={`wiki-panel-${id}`}
                tabIndex={tab === id ? 0 : -1}
                className="rw-tab"
                aria-selected={tab === id}
                data-active={tab === id ? 'true' : 'false'}
                data-testid={`wiki-tab-${id}`}
                onClick={() => setTab(id)}
              >
                {id === 'overview' ? t('s22d.wiki.overview') : id === 'wiki' ? t('s22d.wiki.wikiTab') : t('s22d.wiki.knowledgeCards')}
              </button>
            ))}
          </div>
          <div className="rw-header-actions">
            {activeGeneration && gen?.state === 'paused' && (
              <button type="button" className="qv-btn" data-testid="wiki-header-resume" onClick={() => void resumeGeneration()}>
                <Play size={12} />
                <span>{t('s22d.wiki.resume')}</span>
              </button>
            )}
            {activeGeneration && gen?.state === 'generating' && (
              <button type="button" className="qv-btn" data-testid="wiki-header-pause" onClick={() => void pauseGeneration()}>
                <Pause size={12} />
                <span>{t('s22d.wiki.pause')}</span>
              </button>
            )}
            {activeGeneration && (
              <button type="button" className="qv-btn" data-testid="wiki-header-cancel" onClick={() => void cancelGeneration()}>
                <Square size={11} />
                <span>{t('s22d.wiki.cancel')}</span>
              </button>
            )}
          </div>
        </div>

        {tab === 'overview' && repo && (
          <div className="rw-overview rw-tab-panel" id="wiki-panel-overview" role="tabpanel" aria-labelledby="wiki-tab-overview" data-testid="wiki-tab-panel-overview">
            {activeGeneration && (
              <div className="rw-generating-banner" data-testid="wiki-generating-banner">
                <span className="rw-spinner" /> {t('s22d.wiki.generatingFor', { repo: repo.name })}
              </div>
            )}
            <div className="rw-repo-summary">
              <div>
                <h2 className="rw-repo-h2">{repo.name}</h2>
                <div className="rw-meta-line">
                  <span><FolderGit2 size={12} /> {t('s22d.wiki.branch')} <code className="rw-inline-code">{repo.branch || 'workspace'}</code></span>
                  {shortCommit && <span className="rw-mono">{shortCommit}</span>}
                  <span>{t('s22d.wiki.lastUpdated')}: {formatTime(repo.lastGeneratedAt)}</span>
                  <span>{repo.pagesCount} {t('s22d.wiki.pages')} · {repo.cardsCount} {t('s22d.wiki.cards')}</span>
                </div>
              </div>
              <span className="rw-status" data-status={repo.status} data-testid="wiki-repo-status-detail">
                {repo.status === 'generated' ? t('s22d.wiki.statusGenerated') : repo.status === 'generating' ? t('s22d.wiki.statusGenerating') : t('s22d.wiki.statusNotGenerated')}
              </span>
            </div>
            {repo.status === 'not_generated' && !activeGeneration && (
              <div className="rw-empty-inline" data-testid="wiki-not-generated">
                <strong>{t('s22d.wiki.notGeneratedTitle')}</strong>
                <span>{t('s22d.wiki.notGeneratedHint')}</span>
              </div>
            )}
            <div className="rw-overview-grid">
              <div className="rw-panel">{renderGenerationPanel()}</div>
              <div className="rw-panel rw-settings-panel" data-testid="wiki-overview-settings">
                <div className="rw-panel-title"><Sparkles size={13} /> <span>{t('s22d.wiki.overviewTitle')}</span></div>
                <div className="rw-setting-row">
                  <div>
                    <div className="rw-setting-title">{t('s22d.wiki.autoUpdate')}</div>
                    <div className="rw-setting-desc">{t('s22d.wiki.autoUpdateDesc')}</div>
                  </div>
                  <Toggle checked={repo.autoUpdate} testId="wiki-auto-update-toggle" ariaLabel={t('s22d.wiki.autoUpdate')} onChange={(v) => void setAutoUpdate(v)} />
                </div>
                <div className="rw-setting-row">
                  <div>
                    <div className="rw-setting-title">{t('s22d.wiki.sourcesToggle')}</div>
                    <div className="rw-setting-desc">{t('s22d.wiki.sourcesToggleDesc')}</div>
                  </div>
                  <Toggle
                    checked={snapshot.settings.useCardsAsSources}
                    testId="wiki-sources-toggle"
                    ariaLabel={t('s22d.wiki.sourcesToggle')}
                    onChange={(v) => void setSourcesToggle(v)}
                  />
                </div>
                {details && details.versions.length > 0 && (
                  <div className="rw-history" data-testid="wiki-history">
                    <div className="rw-group-label">{t('s22d.wiki.history')}</div>
                    {[...details.versions].reverse().slice(0, 6).map((v) => (
                      <div key={v.version} className="rw-history-row" data-testid={`wiki-history-v${v.version}`}>
                        <span className="rw-version-chip">v{v.version}</span>
                        <span className="rw-history-summary">{v.summary}</span>
                        <span className="rw-history-time" title={v.commit || ''}>{formatTime(v.at)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'wiki' && repo && (
          <div className="rw-wiki-grid rw-tab-panel" id="wiki-panel-wiki" role="tabpanel" aria-labelledby="wiki-tab-wiki" data-testid="wiki-tab-panel-wiki">
            {narrow ? (
              <>
                <button type="button" className="qv-btn rw-drawer-btn" data-testid="wiki-tree-toggle" onClick={() => setTreeDrawer(true)}>
                  <PanelLeft size={13} />
                  <span>{t('s22d.wiki.wikiTab')}</span>
                </button>
                {treeDrawer && (
                  <Sheet
                    open
                    onClose={() => setTreeDrawer(false)}
                    side="left"
                    width={320}
                    label={t('s22d.wiki.wikiTab')}
                    title={t('s22d.wiki.wikiTab')}
                    data-testid="wiki-tree-drawer"
                    customClose={(
                      <button
                        type="button"
                        className="titlebar-icon-btn s28-sheet-close rw-drawer-close"
                        data-testid="wiki-drawer-close"
                        aria-label={t('s22d.wiki.closeDrawer')}
                        title={t('s22d.wiki.closeDrawer')}
                        onClick={() => setTreeDrawer(false)}
                      >
                        <X size={16} aria-hidden="true" />
                      </button>
                    )}
                  >
                    <span hidden data-testid="wiki-drawer-backdrop" />
                    {renderTree()}
                  </Sheet>
                )}
              </>
            ) : (
              renderTree()
            )}

            <div className="rw-doc" data-testid="wiki-doc">
              {!pageDetails ? (
                <div className="rw-empty-state">
                  <strong>{t('s22d.wiki.noPages')}</strong>
                  <span>{t('s22d.wiki.noPagesHint')}</span>
                </div>
              ) : (
                <>
                  <div className="rw-doc-top">
                    <div className="rw-doc-chip"><FileText size={12} /> {pageDetails.page.title}</div>
                    <div className="rw-doc-tools">
                      {narrow && (
                        <button type="button" className="rw-icon-btn" data-testid="wiki-toc-toggle" title={t('s22d.wiki.onThisPage')} aria-label={t('s22d.wiki.onThisPage')} onClick={() => setTocDrawer(true)}>
                          <ListTree size={14} />
                        </button>
                      )}
                      <div className="rw-seg" role="group">
                        <button type="button" data-testid="wiki-mode-reader" data-active={docMode === 'reader' ? 'true' : 'false'} title={t('s22d.wiki.readerMode')} aria-label={t('s22d.wiki.readerMode')} onClick={() => setDocMode('reader')}>Aa</button>
                        <button type="button" data-testid="wiki-mode-code" data-active={docMode === 'code' ? 'true' : 'false'} title={t('s22d.wiki.codeMode')} aria-label={t('s22d.wiki.codeMode')} onClick={() => setDocMode('code')}>{'</>'}</button>
                      </div>
                      <button type="button" className="rw-icon-btn" data-testid="wiki-copy" title={t('s28.wiki.copyPage')} aria-label={t('s28.wiki.copyPage')} onClick={() => void copyPage()}>
                        <Copy size={14} />
                      </button>
                      <button type="button" className="rw-icon-btn" data-testid="wiki-export" title={t('s22d.wiki.exportMd')} aria-label={t('s22d.wiki.exportMd')} onClick={() => void exportPage()}>
                        <Download size={14} />
                      </button>
                    </div>
                  </div>
                  <div className="rw-doc-scroll" ref={pageScrollRef}>
                    <div className="rw-doc-title-row">
                      <h1 className="rw-doc-title" data-testid="wiki-page-title">{pageDetails.page.title}</h1>
                      <div className="rw-doc-meta">
                        <span><FolderGit2 size={12} /> {repo.branch || 'workspace'}</span>
                        <span>{t('s22d.wiki.lastUpdated')}: {formatTime(pageDetails.page.updatedAt)}</span>
                        {pageDetails.page.commit && <span className="rw-mono">{pageDetails.page.commit.slice(0, 8)}</span>}
                        <span className="rw-version-chip" data-testid="wiki-page-version">v{pageDetails.page.version}</span>
                        <button
                          type="button"
                          className="rw-icon-btn"
                          data-testid="wiki-pin-page"
                          aria-label={pageDetails.page.pinned ? t('s22d.wiki.unpin') : t('s22d.wiki.pinPage')}
                          title={pageDetails.page.pinned ? t('s22d.wiki.unpin') : t('s22d.wiki.pinPage')}
                          onClick={() => void togglePinPage(pageDetails.page.id)}
                        >
                          <Pin size={13} className={pageDetails.page.pinned ? 'rw-pin-on' : undefined} />
                        </button>
                        <button
                          type="button"
                          className="rw-icon-btn rw-danger-icon"
                          data-testid="wiki-page-delete"
                          aria-label={t('s22d.wiki.deleteCard')}
                          title={t('s22d.wiki.deleteCard')}
                          onClick={() => void deletePage(pageDetails.page.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                    {pageDetails.diff && (pageDetails.diff.added.length > 0 || pageDetails.diff.removed.length > 0) && (
                      <div className="rw-diff" data-testid="wiki-diff">
                        <div className="rw-diff-title">
                          {t('s22d.wiki.diffFrom')}: <span className="rw-diff-add">+{pageDetails.diff.added.length}</span>{' '}
                          <span className="rw-diff-remove">−{pageDetails.diff.removed.length}</span>
                        </div>
                        {pageDetails.diff.removed.slice(0, 4).map((line, i) => (
                          <div key={`r-${i}`} className="rw-diff-line rw-diff-line-remove">- {line}</div>
                        ))}
                        {pageDetails.diff.added.slice(0, 6).map((line, i) => (
                          <div key={`a-${i}`} className="rw-diff-line rw-diff-line-add">+ {line}</div>
                        ))}
                      </div>
                    )}
                    {docMode === 'code' ? (
                      <pre className="rw-code-view" data-testid="wiki-code-view">{pageDetails.page.content}</pre>
                    ) : (
                      <MarkdownDoc content={pageDetails.page.content} headings={headings} />
                    )}
                  </div>
                </>
              )}
            </div>

            {narrow ? (
              tocDrawer && (
                <Sheet
                  open
                  onClose={() => setTocDrawer(false)}
                  side="right"
                  width={280}
                  label={t('s22d.wiki.onThisPage')}
                  title={t('s22d.wiki.onThisPage')}
                  data-testid="wiki-toc-drawer"
                  customClose={(
                    <button
                      type="button"
                      className="titlebar-icon-btn s28-sheet-close rw-drawer-close"
                      aria-label={t('s22d.wiki.closeDrawer')}
                      title={t('s22d.wiki.closeDrawer')}
                      onClick={() => setTocDrawer(false)}
                    >
                      <X size={16} aria-hidden="true" />
                    </button>
                  )}
                >
                  {renderToc()}
                </Sheet>
              )
            ) : (
              renderToc()
            )}
          </div>
        )}

        {tab === 'cards' && repo && (
          <div className="rw-cards-grid rw-tab-panel" id="wiki-panel-cards" role="tabpanel" aria-labelledby="wiki-tab-cards" data-testid="wiki-tab-panel-cards">
            <div className="rw-cards-list" data-testid="wiki-cards-list">
              <div className="rw-search-wrap">
                <Search size={13} />
                <input
                  className="rw-search-input"
                  data-testid="wiki-card-search"
                  placeholder={t('s22d.wiki.searchCards')}
                  value={cardQuery}
                  onChange={(e) => setCardQuery(e.target.value)}
                />
              </div>
              <button
                type="button"
                className="rw-cards-overview-item"
                data-testid="wiki-cards-overview"
                data-active={!selectedCardId ? 'true' : 'false'}
                onClick={() => setSelectedCardId(null)}
              >
                <Sparkles size={14} />
                <span>{t('s22d.wiki.cardsOverview')}</span>
                <span className="rw-count-badge">{cards.length}</span>
              </button>
              {tags.length > 0 && (
                <div className="rw-tag-filter">
                  <button type="button" className="rw-tag-chip" data-active={tagFilter === null ? 'true' : 'false'} onClick={() => setTagFilter(null)}>
                    {t('s22d.wiki.allTags')}
                  </button>
                  {tags.map((tg) => (
                    <button
                      key={tg}
                      type="button"
                      className="rw-tag-chip"
                      data-testid={`wiki-tag-${tg}`}
                      data-active={tagFilter === tg ? 'true' : 'false'}
                      onClick={() => setTagFilter(tagFilter === tg ? null : tg)}
                    >
                      {tg}
                    </button>
                  ))}
                </div>
              )}
              {filteredCards.length === 0 ? (
                <div className="rw-empty-state rw-empty-cards" data-testid="wiki-cards-empty">
                  <Sparkles size={22} />
                  <strong>{t('s22d.wiki.noCards')}</strong>
                  <span>{t('s22d.wiki.noCardsHint')}</span>
                </div>
              ) : (
                <div className="rw-cards-scroll">
                  {filteredCards.map((card) => (
                    <div
                      key={card.id}
                      role="button"
                      tabIndex={0}
                      className="rw-card-item"
                      data-testid={`wiki-card-item-${card.id}`}
                      data-selected={selectedCardId === card.id ? 'true' : 'false'}
                      data-pinned={card.pinned ? 'true' : 'false'}
                      onClick={() => setSelectedCardId(card.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedCardId(card.id);
                        }
                      }}
                    >
                      <div className="rw-card-item-head">
                        <span className="rw-card-item-title">{card.title}</span>
                        <button
                          type="button"
                          className="rw-icon-btn"
                          data-testid={`wiki-card-pin-${card.id}`}
                          aria-label={card.pinned ? t('s22d.wiki.unpin') : t('s22d.wiki.pin')}
                          onClick={(e) => {
                            e.stopPropagation();
                            void togglePinCard(card.id);
                          }}
                        >
                          <Pin size={12} className={card.pinned ? 'rw-pin-on' : undefined} />
                        </button>
                      </div>
                      <div className="rw-card-item-summary">{card.summary}</div>
                      <div className="rw-card-item-tags">
                        {card.tags.slice(0, 2).map((tg) => (
                          <span key={tg} className="rw-tag">{tg}</span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="rw-cards-right">
              {activeGeneration || !selectedCard ? (
                renderGenerationPanel()
              ) : (
                <div className="rw-card-detail" data-testid="wiki-card-detail" data-card-id={selectedCard.id}>
                  <div className="rw-card-detail-head">
                    <span className="rw-version-chip" data-testid="wiki-card-version">v{selectedCard.version}</span>
                    <span className="rw-history-time">{formatTime(selectedCard.updatedAt)}</span>
                    <span className="rw-spacer" />
                    <button type="button" className="qv-btn rw-icon-btn" data-testid="wiki-card-detail-pin" title={selectedCard.pinned ? t('s22d.wiki.unpin') : t('s22d.wiki.pin')} aria-label={selectedCard.pinned ? t('s22d.wiki.unpin') : t('s22d.wiki.pin')} onClick={() => void togglePinCard(selectedCard.id)}>
                      <Pin size={13} className={selectedCard.pinned ? 'rw-pin-on' : undefined} />
                    </button>
                  </div>
                  <h2 className="rw-card-detail-title" data-testid="wiki-card-detail-title">{selectedCard.title}</h2>
                  <p className="rw-card-detail-summary" data-testid="wiki-card-detail-summary">{selectedCard.summary}</p>
                  <div className="rw-card-item-tags">
                    {selectedCard.tags.map((tg) => (
                      <button key={tg} type="button" className="rw-tag" onClick={() => { setTagFilter(tg); setCardQuery(''); }}>{tg}</button>
                    ))}
                  </div>
                  <div className="rw-detail-section">
                    <div className="rw-group-label">{t('s22d.wiki.relatedFiles')}</div>
                    <div className="rw-file-list" data-testid="wiki-card-related-files">
                      {selectedCard.relatedFiles.map((f) => (
                        <code key={f} className="rw-file-chip">{f}</code>
                      ))}
                      {selectedCard.relatedFiles.length === 0 && <span className="rw-empty-small">—</span>}
                    </div>
                  </div>
                  <div className="rw-detail-section">
                    <div className="rw-group-label">{t('s22d.wiki.sourceLinks')}</div>
                    <div className="rw-file-list" data-testid="wiki-card-links">
                      {selectedCard.links.map((l) => (
                        <span key={l} className="rw-source-chip">{l}</span>
                      ))}
                    </div>
                  </div>
                  <div className="rw-detail-section rw-card-body">
                    <MarkdownDoc content={selectedCard.body} headings={extractHeadings(selectedCard.body)} />
                  </div>
                  <div className="rw-gen-actions">
                    <button type="button" className="qv-btn rw-btn-accent" data-testid="wiki-card-regenerate" onClick={() => void regenerateCard(selectedCard.id)}>
                      <RefreshCw size={13} />
                      <span>{t('s22d.wiki.regenerateCard')}</span>
                    </button>
                    <button type="button" className="qv-btn rw-danger-btn" data-testid="wiki-card-delete" onClick={() => void deleteCard(selectedCard.id)}>
                      <Trash2 size={13} />
                      <span>{t('s22d.wiki.deleteCard')}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {!repo && (
          <div className="rw-empty-state" data-testid="wiki-repo-missing">{t('s22d.wiki.noWorkspace')}</div>
        )}
      </div>
    </div>
  );
};
