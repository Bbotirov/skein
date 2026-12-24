// S22c-M2 Repo Wiki host: local-only store under <dataDir>/repoWiki/<repoSlug>/, background generation with
// Pause/Resume/Cancel, incremental git-commit auto-update, version history with diffs, search and card sources.
// The repository is only ever read; every write stays inside the data dir and is atomic (tmp + rename).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  analyzeRepo,
  collectRepoFiles,
  detectDocLanguage,
  diffLines,
  generateWikiDraft,
  parseCardsJson,
  searchWikiDocs,
  slugifyRepoPath,
  type DraftCard,
  type DraftPage,
  type WikiSearchDoc,
} from '../../resources/mcp-servers/wiki-core.mjs';
import { writeUtf8NoBomAtomic } from './providerConfig';
import type {
  RepoWikiSnapshot,
  WikiCardRecord,
  WikiCardSource,
  WikiGenerationOptions,
  WikiGenerationState,
  WikiLanguage,
  WikiPageDetails,
  WikiPageMetaRecord,
  WikiRepoDetails,
  WikiRepoSummary,
  WikiSearchHitView,
  WikiVersionRecord,
} from '../shared/repoWiki';

interface StoredMeta {
  version: number;
  slug: string;
  name: string;
  path: string;
  pinned: boolean;
  autoUpdate: boolean;
  language: WikiLanguage;
  modelId: string;
  resolvedLanguage?: 'en' | 'ru';
  lastCommit?: string;
  lastBranch?: string;
  lastGeneratedAt?: string;
  pagesCount: number;
  cardsCount: number;
  versions: WikiVersionRecord[];
}

interface StoredHistory {
  pages: Record<string, Array<{ version: number; updatedAt: string; commit?: string; title: string; content: string }>>;
  cards: Record<string, Array<{ version: number; updatedAt: string; commit?: string; title?: string; summary?: string; body?: string }>>;
}

class CancelledError extends Error {
  constructor() {
    super('cancelled');
    this.name = 'CancelledError';
  }
}

interface InternalJob {
  generation: WikiGenerationState;
  cancelRequested: boolean;
  done: Promise<void>;
  resolveDone: () => void;
  repoPath: string;
  repoName: string;
}

export interface RepoWikiHostOptions {
  dataDir: string;
  getWorkspaces: () => Array<{ id: string; name: string; path: string }>;
  getDefaultModelId?: () => string;
  summarize?: (input: {
    repoName: string;
    language: 'en' | 'ru';
    analysis: ReturnType<typeof analyzeRepo>;
    modelId: string;
    system: string;
    user: string;
  }) => Promise<string | null>;
  getUseCardsAsSources?: () => boolean;
  onChanged?: (snapshot: RepoWikiSnapshot) => void;
  stepDelayMs?: number;
  now?: () => Date;
  maxHistory?: number;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function safeJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function gitOut(repoPath: string, args: string[]): string | undefined {
  try {
    return execFileSync('git', ['-C', repoPath, ...args], { encoding: 'utf8', windowsHide: true, timeout: 5000 }).trim() || undefined;
  } catch {
    return undefined;
  }
}

function normPath(p: string): string {
  return path.resolve(p).replace(/\\/g, '/').toLowerCase().replace(/\/+$/, '');
}

export class RepoWikiHost {
  private readonly opts: RepoWikiHostOptions;
  private readonly root: string;
  private readonly now: () => Date;
  private readonly stepDelayMs: number;
  private readonly maxHistory: number;
  private activeJob: InternalJob | null = null;
  private lastGeneration: WikiGenerationState | null = null;
  private autoTimer: NodeJS.Timeout | null = null;

  constructor(opts: RepoWikiHostOptions) {
    this.opts = opts;
    this.root = path.join(path.resolve(opts.dataDir), 'repoWiki');
    this.now = opts.now ?? (() => new Date());
    this.stepDelayMs = opts.stepDelayMs ?? (Number(process.env.SKEIN_WIKI_STEP_DELAY_MS) || 170);
    this.maxHistory = opts.maxHistory ?? 8;
  }

  private repoDir(slug: string): string {
    const safe = String(slug || '').replace(/[^a-z0-9._-]+/gi, '');
    if (!safe) throw new Error('Invalid repository slug');
    return path.join(this.root, safe);
  }

  private metaPath(slug: string): string {
    return path.join(this.repoDir(slug), 'meta.json');
  }

  private pagesMetaPath(slug: string): string {
    return path.join(this.repoDir(slug), 'pages.json');
  }

  private cardsPath(slug: string): string {
    return path.join(this.repoDir(slug), 'cards.json');
  }

  private historyPath(slug: string): string {
    return path.join(this.repoDir(slug), 'history.json');
  }

  private readMeta(slug: string): StoredMeta | null {
    if (!fs.existsSync(this.metaPath(slug))) return null;
    const raw = safeJson<Partial<StoredMeta> | null>(this.metaPath(slug), null);
    if (!raw || typeof raw !== 'object' || typeof raw.slug !== 'string') return null;
    return {
      version: Number(raw.version) || 0,
      slug: raw.slug,
      name: String(raw.name || raw.slug),
      path: String(raw.path || ''),
      pinned: raw.pinned === true,
      autoUpdate: raw.autoUpdate === true,
      language: raw.language === 'en' || raw.language === 'ru' ? raw.language : 'auto',
      modelId: typeof raw.modelId === 'string' ? raw.modelId : '',
      resolvedLanguage: raw.resolvedLanguage === 'en' || raw.resolvedLanguage === 'ru' ? raw.resolvedLanguage : undefined,
      lastCommit: typeof raw.lastCommit === 'string' ? raw.lastCommit : undefined,
      lastBranch: typeof raw.lastBranch === 'string' ? raw.lastBranch : undefined,
      lastGeneratedAt: typeof raw.lastGeneratedAt === 'string' ? raw.lastGeneratedAt : undefined,
      pagesCount: Number(raw.pagesCount) || 0,
      cardsCount: Number(raw.cardsCount) || 0,
      versions: Array.isArray(raw.versions) ? (raw.versions as WikiVersionRecord[]) : [],
    };
  }

  private readonly searchDocsCache = new Map<string, { atMs: number; docs: WikiSearchDoc[] }>();
  private static readonly SEARCH_DOCS_TTL_MS = 2_000;

  private writeMeta(slug: string, meta: StoredMeta): void {
    this.searchDocsCache.clear();
    fs.mkdirSync(this.repoDir(slug), { recursive: true });
    writeUtf8NoBomAtomic(this.metaPath(slug), `${JSON.stringify(meta, null, 2)}\n`);
  }

  private workspaceFor(slug: string): { id: string; name: string; path: string } | undefined {
    return this.opts.getWorkspaces().find((w) => slugifyRepoPath(w.path, w.name) === slug);
  }

  private readPagesMeta(slug: string): WikiPageMetaRecord[] {
    const raw = safeJson<unknown>(this.pagesMetaPath(slug), []);
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
      .map((p) => ({
        id: String(p.id ?? ''),
        slug: String(p.slug ?? p.id ?? ''),
        title: String(p.title ?? p.id ?? 'Page'),
        parent: typeof p.parent === 'string' ? p.parent : null,
        order: Number(p.order) || 0,
        pinned: p.pinned === true,
        updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : new Date(0).toISOString(),
        version: Number(p.version) || 1,
        ...(typeof p.commit === 'string' ? { commit: p.commit } : {}),
        ...(typeof p.summary === 'string' ? { summary: p.summary } : {}),
      }))
      .filter((p) => p.id)
      .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
  }

  private readCards(slug: string): WikiCardRecord[] {
    if (!fs.existsSync(this.cardsPath(slug))) return [];
    try {
      return parseCardsJson(fs.readFileSync(this.cardsPath(slug), 'utf8')) as unknown as WikiCardRecord[];
    } catch {
      return [];
    }
  }

  private readHistory(slug: string): StoredHistory {
    const raw = safeJson<Partial<StoredHistory> | null>(this.historyPath(slug), null);
    return {
      pages: raw && raw.pages && typeof raw.pages === 'object' ? raw.pages : {},
      cards: raw && raw.cards && typeof raw.cards === 'object' ? raw.cards : {},
    };
  }

  private summarizeRepo(slug: string): WikiRepoSummary {
    const ws = this.workspaceFor(slug);
    const meta = this.readMeta(slug);
    const generating = this.activeJob && this.activeJob.generation.repoSlug === slug && (this.activeJob.generation.state === 'generating' || this.activeJob.generation.state === 'paused');
    const pagesCount = meta?.pagesCount || 0;
    const cardsCount = meta?.cardsCount || 0;
    const generated = Boolean(meta && meta.lastGeneratedAt && (pagesCount > 0 || cardsCount > 0));
    const branch = meta?.lastBranch || (ws ? gitOut(ws.path, ['rev-parse', '--abbrev-ref', 'HEAD']) : undefined);
    return {
      slug,
      name: ws?.name || meta?.name || slug,
      path: ws?.path || meta?.path || '',
      pinned: meta?.pinned === true,
      status: generating ? 'generating' : generated ? 'generated' : 'not_generated',
      pagesCount,
      cardsCount,
      ...(branch ? { branch } : {}),
      ...(meta?.lastGeneratedAt ? { lastGeneratedAt: meta.lastGeneratedAt } : {}),
      ...(meta?.lastCommit ? { lastCommit: meta.lastCommit } : {}),
      autoUpdate: meta?.autoUpdate === true,
      language: meta?.language || 'auto',
      ...(meta?.resolvedLanguage ? { resolvedLanguage: meta.resolvedLanguage } : {}),
      modelId: meta?.modelId || this.opts.getDefaultModelId?.() || '',
      version: meta?.version || 0,
    };
  }

  public listRepos(): WikiRepoSummary[] {
    const slugs = new Map<string, string>();
    for (const ws of this.opts.getWorkspaces()) {
      slugs.set(slugifyRepoPath(ws.path, ws.name), ws.name);
    }
    if (fs.existsSync(this.root)) {
      for (const ent of fs.readdirSync(this.root, { withFileTypes: true })) {
        if (!ent.isDirectory()) continue;
        const meta = this.readMeta(ent.name);
        if (meta) slugs.set(ent.name, meta.name);
      }
    }
    return [...slugs.keys()].map((slug) => this.summarizeRepo(slug)).sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.name.localeCompare(b.name));
  }

  public currentGeneration(): WikiGenerationState | null {
    if (this.activeJob) return { ...this.activeJob.generation, log: [...this.activeJob.generation.log] };
    return this.lastGeneration ? { ...this.lastGeneration, log: [...this.lastGeneration.log] } : null;
  }

  public snapshot(): RepoWikiSnapshot {
    return {
      repos: this.listRepos(),
      generation: this.currentGeneration(),
      settings: { useCardsAsSources: this.opts.getUseCardsAsSources?.() !== false },
    };
  }

  private emit(): void {
    try {
      this.opts.onChanged?.(this.snapshot());
    } catch {
      // listeners never break generation
    }
  }

  public getRepo(slug: string): WikiRepoDetails {
    const meta = this.readMeta(slug);
    return {
      repo: this.summarizeRepo(slug),
      pages: this.readPagesMeta(slug),
      cards: this.readCards(slug),
      versions: meta?.versions ?? [],
    };
  }

  public getPage(slug: string, pageId: string): WikiPageDetails | null {
    const pages = this.readPagesMeta(slug);
    const meta = pages.find((p) => p.id === pageId) ?? pages.find((p) => p.slug === pageId);
    if (!meta) return null;
    const file = path.join(this.repoDir(slug), 'pages', `${meta.id}.md`);
    const content = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const history = this.readHistory(slug).pages[meta.id] ?? [];
    const previous = history.length > 0 ? history[history.length - 1] : undefined;
    return {
      page: { ...meta, content },
      versions: history.map((h) => ({ version: h.version, updatedAt: h.updatedAt, ...(h.commit ? { commit: h.commit } : {}), title: h.title })),
      ...(previous ? { previousContent: previous.content } : {}),
      diff: previous ? diffLines(previous.content, content) : null,
    };
  }

  public docsForSearch(slug?: string): WikiSearchDoc[] {
    const key = slug ?? ' all';
    const nowMs = this.now().getTime();
    const hit = this.searchDocsCache.get(key);
    if (hit && nowMs - hit.atMs < RepoWikiHost.SEARCH_DOCS_TTL_MS) return [...hit.docs];
    const slugs = slug ? [slug] : this.listRepos().filter((r) => r.status === 'generated').map((r) => r.slug);
    const docs: WikiSearchDoc[] = [];
    for (const s of slugs) {
      const meta = this.readMeta(s);
      const name = this.workspaceFor(s)?.name || meta?.name || s;
      for (const p of this.readPagesMeta(s)) {
        const file = path.join(this.repoDir(s), 'pages', `${p.id}.md`);
        const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
        docs.push({ repoSlug: s, repoName: name, type: 'page', id: p.id, title: p.title, summary: p.summary ?? '', text });
      }
      for (const c of this.readCards(s)) {
        docs.push({ repoSlug: s, repoName: name, type: 'card', id: c.id, title: c.title, summary: c.summary, text: `${c.body}\n${c.tags.join(' ')}`, tags: c.tags, relatedFiles: c.relatedFiles });
      }
    }
    if (this.searchDocsCache.size > 64) this.searchDocsCache.clear();
    this.searchDocsCache.set(key, { atMs: nowMs, docs });
    return [...docs];
  }

  public search(query: string, slug?: string, limit = 8): WikiSearchHitView[] {
    return searchWikiDocs(this.docsForSearch(slug), query, { ...(slug ? { repoSlug: slug } : {}), limit }) as WikiSearchHitView[];
  }

  /** Cards relevant to a prompt, used as cited sources when the Repo Wiki sources toggle is on. */
  public findSourceCards(prompt: string, cwd: string | null | undefined, limit = 3): WikiCardSource[] {
    const docs = this.docsForSearch();
    const generated = new Set(docs.map((d) => d.repoSlug));
    if (generated.size === 0) return [];
    const cwdNorm = cwd ? normPath(cwd) : '';
    const matching = new Set<string>();
    for (const s of generated) {
      const meta = this.readMeta(s);
      const repoNorm = meta?.path ? normPath(meta.path) : '';
      if (cwdNorm && repoNorm && (cwdNorm === repoNorm || cwdNorm.startsWith(`${repoNorm}/`))) matching.add(s);
    }
    const repoSlugs = matching.size > 0 ? matching : generated;
    const hits = searchWikiDocs(docs.filter((d) => d.type === 'card' && repoSlugs.has(d.repoSlug)), prompt, { limit });
    const out: WikiCardSource[] = [];
    for (const hit of hits) {
      if (hit.score < 1) continue;
      const cards = this.readCards(hit.repoSlug);
      const card = cards.find((c) => c.id === hit.id);
      if (!card) continue;
      out.push({
        repoSlug: hit.repoSlug,
        repoName: hit.repoName,
        card,
        citation: `repo-wiki://${hit.repoSlug}/cards/${card.id}`,
      });
      if (out.length >= limit) break;
    }
    return out;
  }

  public togglePinRepo(slug: string): WikiRepoSummary {
    const ws = this.workspaceFor(slug);
    const existing = this.readMeta(slug);
    if (!existing && !ws) throw new Error(`Unknown repository ${slug}`);
    const meta: StoredMeta = existing ?? {
      version: 0,
      slug,
      name: ws?.name || slug,
      path: ws?.path || '',
      pinned: false,
      autoUpdate: false,
      language: 'auto',
      modelId: this.opts.getDefaultModelId?.() || '',
      pagesCount: 0,
      cardsCount: 0,
      versions: [],
    };
    meta.pinned = !meta.pinned;
    this.writeMeta(slug, meta);
    this.emit();
    return this.summarizeRepo(slug);
  }

  public togglePinPage(slug: string, pageId: string): WikiPageMetaRecord[] {
    const pages = this.readPagesMeta(slug);
    const next = pages.map((p) => (p.id === pageId ? { ...p, pinned: !p.pinned } : p));
    fs.mkdirSync(this.repoDir(slug), { recursive: true });
    writeUtf8NoBomAtomic(this.pagesMetaPath(slug), `${JSON.stringify(next, null, 2)}\n`);
    this.emit();
    return next;
  }

  public togglePinCard(slug: string, cardId: string): WikiCardRecord[] {
    const cards = this.readCards(slug);
    const next = cards.map((c) => (c.id === cardId ? { ...c, pinned: !c.pinned } : c));
    writeUtf8NoBomAtomic(this.cardsPath(slug), `${JSON.stringify(next, null, 2)}\n`);
    this.emit();
    return next;
  }

  public deleteCard(slug: string, cardId: string): WikiCardRecord[] {
    const cards = this.readCards(slug).filter((c) => c.id !== cardId);
    writeUtf8NoBomAtomic(this.cardsPath(slug), `${JSON.stringify(cards, null, 2)}\n`);
    const meta = this.readMeta(slug);
    if (meta) {
      meta.cardsCount = cards.length;
      this.writeMeta(slug, meta);
    }
    this.emit();
    return cards;
  }

  public deletePage(slug: string, pageId: string): WikiPageMetaRecord[] {
    const pages = this.readPagesMeta(slug).filter((p) => p.id !== pageId);
    fs.rmSync(path.join(this.repoDir(slug), 'pages', `${pageId}.md`), { force: true });
    writeUtf8NoBomAtomic(this.pagesMetaPath(slug), `${JSON.stringify(pages, null, 2)}\n`);
    const meta = this.readMeta(slug);
    if (meta) {
      meta.pagesCount = pages.length;
      this.writeMeta(slug, meta);
    }
    this.emit();
    return pages;
  }

  public regenerateCard(slug: string, cardId: string): WikiCardRecord[] {
    const ws = this.workspaceFor(slug);
    const meta = this.readMeta(slug);
    if (!ws) throw new Error('Repository folder is not in the workspace list');
    const cards = this.readCards(slug);
    const old = cards.find((c) => c.id === cardId);
    if (!old) throw new Error('Knowledge card not found');
    const scan = collectRepoFiles(ws.path);
    const analysis = analyzeRepo(scan);
    const language = meta?.resolvedLanguage ?? (meta?.language === 'ru' ? 'ru' : 'en');
    const draft = generateWikiDraft({ repoName: ws.name, language, files: scan.files, analysis, commit: meta?.lastCommit, branch: meta?.lastBranch });
    const fresh: DraftCard | undefined = draft.cards.find((c) => c.id === cardId);
    const nowIso = this.now().toISOString();
    const historyEntry = { version: old.version, updatedAt: old.updatedAt, ...(old.commit ? { commit: old.commit } : {}), title: old.title, summary: old.summary, body: old.body };
    const updated: WikiCardRecord = fresh
      ? {
          id: old.id,
          slug: old.slug,
          title: fresh.title,
          summary: fresh.summary,
          body: fresh.body,
          tags: fresh.tags,
          links: fresh.links,
          relatedFiles: fresh.relatedFiles,
          ...(fresh.commit ? { commit: fresh.commit } : {}),
          pinned: old.pinned,
          updatedAt: nowIso,
          version: old.version + 1,
          history: [...(old.history ?? []), historyEntry].slice(-this.maxHistory),
        }
      : { ...old, updatedAt: nowIso, version: old.version + 1, history: [...(old.history ?? []), historyEntry].slice(-this.maxHistory) };
    const next = cards.map((c) => (c.id === cardId ? updated : c));
    writeUtf8NoBomAtomic(this.cardsPath(slug), `${JSON.stringify(next, null, 2)}\n`);
    this.emit();
    return next;
  }

  public setAutoUpdate(slug: string, enabled: boolean): WikiRepoSummary {
    const ws = this.workspaceFor(slug);
    const existing = this.readMeta(slug);
    if (!existing && !ws) throw new Error(`Unknown repository ${slug}`);
    const meta: StoredMeta = existing ?? {
      version: 0,
      slug,
      name: ws?.name || slug,
      path: ws?.path || '',
      pinned: false,
      autoUpdate: false,
      language: 'auto',
      modelId: this.opts.getDefaultModelId?.() || '',
      pagesCount: 0,
      cardsCount: 0,
      versions: [],
    };
    meta.autoUpdate = enabled;
    this.writeMeta(slug, meta);
    this.emit();
    return this.summarizeRepo(slug);
  }

  public setRepoOptions(slug: string, patch: { language?: WikiLanguage; modelId?: string }): WikiRepoSummary {
    const ws = this.workspaceFor(slug);
    const existing = this.readMeta(slug);
    if (!existing && !ws) throw new Error(`Unknown repository ${slug}`);
    const meta: StoredMeta = existing ?? {
      version: 0,
      slug,
      name: ws?.name || slug,
      path: ws?.path || '',
      pinned: false,
      autoUpdate: false,
      language: 'auto',
      modelId: this.opts.getDefaultModelId?.() || '',
      pagesCount: 0,
      cardsCount: 0,
      versions: [],
    };
    if (patch.language === 'auto' || patch.language === 'en' || patch.language === 'ru') meta.language = patch.language;
    if (typeof patch.modelId === 'string') meta.modelId = patch.modelId;
    this.writeMeta(slug, meta);
    this.emit();
    return this.summarizeRepo(slug);
  }

  public exportPage(slug: string, pageId: string): string {
    const details = this.getPage(slug, pageId);
    if (!details) throw new Error('Wiki page not found');
    const dir = path.join(this.root, 'exports');
    fs.mkdirSync(dir, { recursive: true });
    const out = path.join(dir, `${slug}-${pageId}.md`);
    writeUtf8NoBomAtomic(out, details.page.content);
    return out;
  }

  public startGeneration(slug: string, options: WikiGenerationOptions = {}): WikiGenerationState {
    if (this.activeJob) {
      const cur = this.activeJob.generation;
      if (cur.repoSlug === slug) return this.currentGeneration()!;
      throw new Error('Another Repo Wiki generation is already running');
    }
    const ws = this.workspaceFor(slug);
    if (!ws) throw new Error('Repository is not in the workspace list');
    if (!fs.existsSync(ws.path) || !fs.statSync(ws.path).isDirectory()) throw new Error(`Repository folder does not exist: ${ws.path}`);
    const meta = this.readMeta(slug);
    const language: WikiLanguage = options.language ?? meta?.language ?? 'auto';
    const modelId = options.modelId ?? meta?.modelId ?? this.opts.getDefaultModelId?.() ?? '';
    if (meta) {
      meta.language = language;
      meta.modelId = modelId;
      this.writeMeta(slug, meta);
    }
    const languageValid: WikiLanguage = language === 'en' || language === 'ru' ? language : 'auto';
    let resolveDone: () => void = () => undefined;
    const done = new Promise<void>((res) => {
      resolveDone = res;
    });
    const generation: WikiGenerationState = {
      repoSlug: slug,
      state: 'generating',
      phase: 'analyzing',
      progress: 2,
      language: languageValid,
      modelId,
      modelUsed: false,
      pagesTotal: 0,
      pagesDone: 0,
      cardsTotal: 0,
      cardsDone: 0,
      taskTarget: 'workspace',
      log: [`[${this.now().toISOString()}] Generation started for ${ws.name} (${options.mode === 'incremental' ? 'incremental' : 'full'})`],
      startedAt: this.now().toISOString(),
      mode: options.mode === 'incremental' ? 'incremental' : 'full',
      changedFiles: [],
    };
    const job: InternalJob = { generation, cancelRequested: false, done, resolveDone, repoPath: ws.path, repoName: ws.name };
    this.activeJob = job;
    this.lastGeneration = null;
    this.emit();
    void this.runJob(job);
    return this.currentGeneration()!;
  }

  private pushLog(job: InternalJob, line: string): void {
    job.generation.log.push(`[${this.now().toISOString()}] ${line}`);
    if (job.generation.log.length > 200) job.generation.log.splice(0, job.generation.log.length - 200);
  }

  /** Cancellable, pausable delay: loops while the job is paused; throws CancelledError when cancelled. */
  private async tick(job: InternalJob, ms: number): Promise<void> {
    const step = Math.max(25, Math.min(ms, 60));
    let left = ms;
    while (true) {
      if (job.cancelRequested) throw new CancelledError();
      if (job.generation.state === 'paused') {
        await sleep(50);
        continue;
      }
      if (left <= 0) break;
      const chunk = Math.min(step, left);
      await sleep(chunk);
      left -= chunk;
    }
    if (job.cancelRequested) throw new CancelledError();
  }

  private async runJob(job: InternalJob): Promise<void> {
    const g = job.generation;
    const slug = g.repoSlug;
    const started = Date.now();
    try {
      const scan = collectRepoFiles(job.repoPath);
      const analysis = analyzeRepo(scan);
      const prevMeta = this.readMeta(slug);
      const commit = gitOut(job.repoPath, ['rev-parse', 'HEAD']);
      const branch = gitOut(job.repoPath, ['rev-parse', '--abbrev-ref', 'HEAD']);
      g.taskTarget = branch || 'workspace';
      let changedFiles: string[] = [];
      if (g.mode === 'incremental' && prevMeta?.lastCommit && commit && prevMeta.lastCommit !== commit) {
        const out = gitOut(job.repoPath, ['diff', '--name-only', `${prevMeta.lastCommit}..${commit}`]);
        changedFiles = out ? out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [];
      }
      g.changedFiles = changedFiles;
      const resolvedLanguage: 'en' | 'ru' = g.language === 'auto' ? detectDocLanguage(scan.files) : g.language;
      g.resolvedLanguage = resolvedLanguage;
      this.pushLog(job, `Indexed ${scan.files.length} file(s), ${scan.totalBytes} bytes; excluded ${scan.skipped.secret} secret, ${scan.skipped.binary} binary, ${scan.skipped.ignored} ignored, ${scan.skipped.large} large`);
      if (changedFiles.length) this.pushLog(job, `Incremental changes since ${prevMeta!.lastCommit!.slice(0, 10)}: ${changedFiles.slice(0, 12).join(', ')}`);
      g.phase = 'analyzing';
      g.progress = 12;
      this.emit();
      await this.tick(job, Math.max(120, Math.round(this.stepDelayMs * 0.8)));

      let modelSummary: string | null = null;
      const pkg = scan.files.find((f) => f.rel === 'package.json');
      let packageInfo: { name?: string; version?: string; dependencies?: Record<string, string>; scripts?: Record<string, string> } | null = null;
      if (pkg) {
        try {
          const parsed = JSON.parse(pkg.text) as Record<string, unknown>;
          packageInfo = {
            ...(typeof parsed.name === 'string' ? { name: parsed.name } : {}),
            ...(typeof parsed.version === 'string' ? { version: parsed.version } : {}),
            ...(parsed.dependencies && typeof parsed.dependencies === 'object' ? { dependencies: parsed.dependencies as Record<string, string> } : {}),
            ...(parsed.scripts && typeof parsed.scripts === 'object' ? { scripts: parsed.scripts as Record<string, string> } : {}),
          };
        } catch {
          packageInfo = null;
        }
      }
      if (this.opts.summarize) {
        g.phase = 'summary';
        g.progress = 22;
        this.emit();
        const system = 'You write a short repository overview for a local Repo Wiki. Reply with plain text only (2-4 sentences, no markdown headings).';
        const user = [
          'SKEIN_WIKI_SUMMARY',
          `Repository: ${job.repoName} (${resolvedLanguage === 'ru' ? 'Russian' : 'English'} output)`,
          `Files: ${analysis.fileCount}; lines: ${analysis.totalLines}`,
          `Languages: ${analysis.languages.slice(0, 6).map((l) => `${l.name} (${l.count})`).join(', ') || 'text'}`,
          `Top folders: ${analysis.directories.slice(0, 6).map((d) => `${d.name}/ (${d.fileCount})`).join(', ') || 'none'}`,
          `Entry files: ${analysis.entryFiles.slice(0, 8).join(', ') || 'none'}`,
          `Sample files: ${scan.files.slice(0, 12).map((f) => f.rel).join(', ')}`,
        ].join('\n');
        try {
          modelSummary = await this.opts.summarize({ repoName: job.repoName, language: resolvedLanguage, analysis, modelId: g.modelId || '', system, user });
        } catch {
          modelSummary = null;
        }
        if (job.cancelRequested) throw new CancelledError();
        g.modelUsed = Boolean(modelSummary);
        this.pushLog(job, modelSummary ? `BYOK model summary applied${g.modelId ? ` (${g.modelId})` : ''}` : 'Model summary unavailable — local analyzer summary used');
        this.emit();
        await this.tick(job, Math.max(100, Math.round(this.stepDelayMs * 0.6)));
      }

      const draft = generateWikiDraft({
        repoName: job.repoName,
        language: resolvedLanguage,
        files: scan.files,
        analysis,
        ...(commit ? { commit } : {}),
        ...(branch ? { branch } : {}),
        changedFiles,
        ...(modelSummary ? { modelSummary } : {}),
        packageInfo,
      });
      g.pagesTotal = draft.pages.length;
      g.cardsTotal = draft.cards.length;
      g.phase = 'pages';
      this.emit();
      for (let i = 0; i < draft.pages.length; i += 1) {
        await this.tick(job, this.stepDelayMs);
        g.pagesDone = i + 1;
        g.progress = 28 + Math.round((50 * g.pagesDone) / Math.max(1, g.pagesTotal));
        this.pushLog(job, `Page ready: ${draft.pages[i].title}`);
        this.emit();
      }
      g.phase = 'cards';
      this.emit();
      for (let i = 0; i < draft.cards.length; i += 1) {
        await this.tick(job, this.stepDelayMs);
        g.cardsDone = i + 1;
        g.progress = 78 + Math.round((20 * g.cardsDone) / Math.max(1, g.cardsTotal));
        this.pushLog(job, `Card ready: ${draft.cards[i].title}`);
        this.emit();
      }
      if (job.cancelRequested) throw new CancelledError();
      this.commitDraft(slug, job.repoName, job.repoPath, draft, { resolvedLanguage, commit, branch, changedFiles, modelId: g.modelId, modelUsed: g.modelUsed, mode: g.mode });
      g.phase = 'done';
      g.state = 'done';
      g.progress = 100;
      g.endedAt = this.now().toISOString();
      this.pushLog(job, `Done: ${draft.pages.length} pages, ${draft.cards.length} cards in ${Math.max(1, Math.round((Date.now() - started) / 100)) / 10}s`);
      this.pushLog(job, 'Stored locally in the app data folder; repository was only read.');
      this.lastGeneration = { ...g, log: [...g.log] };
      this.activeJob = null;
      this.emit();
    } catch (err) {
      if (err instanceof CancelledError || job.cancelRequested) {
        g.state = 'cancelled';
        g.phase = 'cancelled';
        g.endedAt = this.now().toISOString();
        this.pushLog(job, 'Generation cancelled — the previous Repo Wiki was kept');
      } else {
        g.state = 'error';
        g.phase = 'error';
        g.error = err instanceof Error ? err.message : String(err);
        g.endedAt = this.now().toISOString();
        this.pushLog(job, `Generation failed: ${g.error}`);
      }
      this.lastGeneration = { ...g, log: [...g.log] };
      this.activeJob = null;
      this.emit();
    } finally {
      job.resolveDone();
    }
  }

  private commitDraft(
    slug: string,
    repoName: string,
    repoPath: string,
    draft: { pages: DraftPage[]; cards: DraftCard[]; language: 'en' | 'ru'; summaryText: string },
    metaInfo: { resolvedLanguage: 'en' | 'ru'; commit?: string; branch?: string; changedFiles: string[]; modelId: string; modelUsed: boolean; mode: 'full' | 'incremental' },
  ): void {
    const dir = this.repoDir(slug);
    const pagesDir = path.join(dir, 'pages');
    fs.mkdirSync(pagesDir, { recursive: true });
    const nowIso = this.now().toISOString();
    const prevMeta = this.readMeta(slug);
    const prevPages = this.readPagesMeta(slug);
    const prevCards = this.readCards(slug);
    const history = this.readHistory(slug);
    const language = metaInfo.resolvedLanguage;

    const nextPages: WikiPageMetaRecord[] = [];
    for (const p of draft.pages) {
      const prevFile = path.join(pagesDir, `${p.id}.md`);
      const prevContent = fs.existsSync(prevFile) ? fs.readFileSync(prevFile, 'utf8') : null;
      const prev = prevPages.find((x) => x.id === p.id);
      const changed = prevContent === null || prevContent !== p.content;
      let version = prev?.version ?? 0;
      let updatedAt = prev?.updatedAt ?? nowIso;
      if (changed) {
        if (prev && prevContent !== null) {
          const list = history.pages[p.id] ?? [];
          list.push({ version: prev.version, updatedAt: prev.updatedAt, ...(prev.commit ? { commit: prev.commit } : {}), title: prev.title, content: prevContent });
          history.pages[p.id] = list.slice(-this.maxHistory);
        }
        version = (prev?.version ?? 0) + 1;
        updatedAt = nowIso;
        writeUtf8NoBomAtomic(prevFile, p.content);
      }
      nextPages.push({
        id: p.id,
        slug: p.slug,
        title: p.title,
        parent: p.parent,
        order: p.order,
        pinned: prev?.pinned ?? false,
        updatedAt,
        version,
        ...(metaInfo.commit ? { commit: metaInfo.commit } : {}),
        summary: p.summary,
      });
    }
    // Remove markdown files of pages that no longer exist.
    for (const prev of prevPages) {
      if (!nextPages.some((p) => p.id === prev.id)) fs.rmSync(path.join(pagesDir, `${prev.id}.md`), { force: true });
    }
    const oldIds = new Set(nextPages.map((p) => p.id));
    for (const file of fs.readdirSync(pagesDir)) {
      const id = file.replace(/\.md$/i, '');
      if (file.endsWith('.md') && !oldIds.has(id)) fs.rmSync(path.join(pagesDir, file), { force: true });
    }

    const nextCards: WikiCardRecord[] = [];
    for (const c of draft.cards) {
      const prev = prevCards.find((x) => x.id === c.id);
      const changed = !prev || prev.title !== c.title || prev.summary !== c.summary || prev.body !== c.body || prev.tags.join(',') !== c.tags.join(',') || prev.relatedFiles.join(',') !== c.relatedFiles.join(',');
      let version = prev?.version ?? 0;
      let updatedAt = prev?.updatedAt ?? nowIso;
      let cardHistory = prev?.history ?? [];
      if (changed) {
        if (prev) {
          const list = history.cards[c.id] ?? [];
          list.push({ version: prev.version, updatedAt: prev.updatedAt, ...(prev.commit ? { commit: prev.commit } : {}), title: prev.title, summary: prev.summary, body: prev.body });
          history.cards[c.id] = list.slice(-this.maxHistory);
          cardHistory = [...cardHistory, { version: prev.version, updatedAt: prev.updatedAt, ...(prev.commit ? { commit: prev.commit } : {}), title: prev.title, summary: prev.summary, body: prev.body }].slice(-this.maxHistory);
        }
        version = (prev?.version ?? 0) + 1;
        updatedAt = nowIso;
      }
      nextCards.push({
        id: c.id,
        slug: c.slug,
        title: c.title,
        summary: c.summary,
        body: c.body,
        tags: c.tags,
        links: c.links,
        relatedFiles: c.relatedFiles,
        ...(metaInfo.commit ? { commit: metaInfo.commit } : {}),
        pinned: prev?.pinned ?? false,
        updatedAt,
        version,
        ...(cardHistory.length ? { history: cardHistory } : {}),
      });
    }

    writeUtf8NoBomAtomic(this.pagesMetaPath(slug), `${JSON.stringify(nextPages, null, 2)}\n`);
    writeUtf8NoBomAtomic(this.cardsPath(slug), `${JSON.stringify(nextCards, null, 2)}\n`);
    writeUtf8NoBomAtomic(this.historyPath(slug), `${JSON.stringify(history, null, 2)}\n`);

    const prevVersion = prevMeta?.version ?? 0;
    const version = prevVersion + 1;
    const changedPages = nextPages.filter((p) => prevPages.find((x) => x.id === p.id)?.version !== p.version).length;
    const changedCards = nextCards.filter((c) => prevCards.find((x) => x.id === c.id)?.version !== c.version).length;
    const versions = [
      ...(prevMeta?.versions ?? []),
      {
        version,
        at: nowIso,
        ...(metaInfo.commit ? { commit: metaInfo.commit } : {}),
        summary: `${nextPages.length} pages (${changedPages} updated), ${nextCards.length} cards (${changedCards} updated)`,
        language,
        mode: metaInfo.mode,
        changedFiles: metaInfo.changedFiles,
      },
    ].slice(-30);
    const meta: StoredMeta = {
      version,
      slug,
      name: repoName,
      path: repoPath,
      pinned: prevMeta?.pinned ?? false,
      autoUpdate: prevMeta?.autoUpdate ?? false,
      language: prevMeta?.language ?? 'auto',
      modelId: metaInfo.modelId,
      resolvedLanguage: language,
      ...(metaInfo.commit ? { lastCommit: metaInfo.commit } : {}),
      ...(metaInfo.branch ? { lastBranch: metaInfo.branch } : {}),
      lastGeneratedAt: nowIso,
      pagesCount: nextPages.length,
      cardsCount: nextCards.length,
      versions,
    };
    this.writeMeta(slug, meta);
  }

  public pause(slug: string): WikiGenerationState | null {
    const job = this.activeJob;
    if (!job || job.generation.repoSlug !== slug || job.generation.state !== 'generating') return this.currentGeneration();
    job.generation.state = 'paused';
    this.pushLog(job, 'Paused by user');
    this.emit();
    return this.currentGeneration();
  }

  public resume(slug: string): WikiGenerationState | null {
    const job = this.activeJob;
    if (!job || job.generation.repoSlug !== slug || job.generation.state !== 'paused') return this.currentGeneration();
    job.generation.state = 'generating';
    this.pushLog(job, 'Resumed by user');
    this.emit();
    return this.currentGeneration();
  }

  public async cancel(slug: string): Promise<WikiGenerationState | null> {
    const job = this.activeJob;
    if (!job || job.generation.repoSlug !== slug) return this.currentGeneration();
    job.cancelRequested = true;
    if (job.generation.state === 'paused') job.generation.state = 'generating';
    await Promise.race([job.done, sleep(4000)]);
    return this.currentGeneration();
  }

  /** Opt-in auto-update: repos with autoUpdate and a new git HEAD are regenerated incrementally. */
  public async checkAutoUpdates(): Promise<Array<{ slug: string; updated: boolean; reason?: string }>> {
    const results: Array<{ slug: string; updated: boolean; reason?: string }> = [];
    if (this.activeJob) return results;
    for (const repo of this.listRepos()) {
      if (!repo.autoUpdate || repo.status !== 'generated' || !repo.path) continue;
      const meta = this.readMeta(repo.slug);
      if (!meta?.lastCommit) continue;
      const head = gitOut(repo.path, ['rev-parse', 'HEAD']);
      if (!head || head === meta.lastCommit) continue;
      try {
        this.startGeneration(repo.slug, { language: meta.language, modelId: meta.modelId, mode: 'incremental' });
        const job = this.activeJob as InternalJob | null;
        if (job) await job.done;
        results.push({ slug: repo.slug, updated: true });
      } catch (err) {
        results.push({ slug: repo.slug, updated: false, reason: err instanceof Error ? err.message : String(err) });
      }
    }
    return results;
  }

  public startAutoUpdateWatcher(intervalMs = 30000): void {
    if (this.autoTimer) return;
    this.autoTimer = setInterval(() => {
      void this.checkAutoUpdates().catch(() => undefined);
    }, Math.max(2000, intervalMs));
    this.autoTimer.unref?.();
  }

  public dispose(): void {
    if (this.autoTimer) clearInterval(this.autoTimer);
    this.autoTimer = null;
    if (this.activeJob) {
      this.activeJob.cancelRequested = true;
      this.activeJob.generation.state = 'generating';
    }
  }
}
