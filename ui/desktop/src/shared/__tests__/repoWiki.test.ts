import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  analyzeRepo,
  collectRepoFiles,
  containsSecretContent,
  detectDocLanguage,
  diffLines,
  generateWikiDraft,
  isGitignored,
  isSecretFile,
  parseCardsJson,
  parseGitignore,
  searchWikiDocs,
  slugifyRepoPath,
} from '../../../resources/mcp-servers/wiki-core.mjs';
import { RepoWikiHost } from '../../qoderBridge/repoWikiHost';

function makeRepo(root: string, opts: { ru?: boolean } = {}): void {
  fs.mkdirSync(path.join(root, 'src', 'core'), { recursive: true });
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(root, 'node_modules', 'pkg'), { recursive: true });
  fs.writeFileSync(path.join(root, '.gitignore'), 'ignored.txt\nsecret-dir/\n*.log\n');
  fs.writeFileSync(
    path.join(root, 'README.md'),
    opts.ru
      ? '# Демо репозиторий\n\nНебольшой локальный проект для проверки Repo Wiki. Здесь описаны модули, счета и документация. Генератор создаёт страницы и карточки знаний без облака.\n'
      : '# Demo Repository\n\nA small local workspace used to test the Repo Wiki generator.\n',
  );
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo-repo', version: '1.2.3', dependencies: { react: '^19.0.0' }, scripts: { build: 'node build.mjs', test: 'vitest run' } }, null, 2));
  fs.writeFileSync(
    path.join(root, 'src', 'index.ts'),
    'export function startServer() { return true; }\nexport class RepoLoader { load() { return []; } }\nexport const VERSION = 1;\n',
  );
  fs.writeFileSync(
    path.join(root, 'src', 'core', 'billing.ts'),
    'export function calculateInvoiceTotal(items: number[]) { return items.reduce((a, b) => a + b, 0); }\nexport interface Invoice { id: string; total: number }\n',
  );
  fs.writeFileSync(path.join(root, 'docs', 'guide.md'), '# Guide\n\nBilling and invoices are handled by the core module.\n');
  fs.writeFileSync(path.join(root, '.env'), 'API_KEY=supersecretvalue123456\n');
  fs.writeFileSync(path.join(root, '.env.local'), 'DB_PASSWORD=another-secret-value\n');
  fs.writeFileSync(path.join(root, 'id_rsa'), '-----BEGIN PRIVATE KEY-----\nabc\n');
  fs.writeFileSync(path.join(root, 'credentials.json'), '{"token":"nope"}');
  fs.writeFileSync(path.join(root, 'src', 'leak.ts'), 'export const key = "AKIAIOSFODNN7EXAMPLE";\n');
  fs.writeFileSync(path.join(root, 'ignored.txt'), 'this file is gitignored and should never be indexed\n');
  fs.mkdirSync(path.join(root, 'secret-dir'), { recursive: true });
  fs.writeFileSync(path.join(root, 'secret-dir', 'hidden.ts'), 'export const hidden = true;\n');
  fs.writeFileSync(path.join(root, 'node_modules', 'pkg', 'index.js'), 'module.exports = 1;\n');
  fs.writeFileSync(path.join(root, 'debug.log'), 'log line\n');
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
  fs.writeFileSync(path.join(root, 'logo.png'), png);
  fs.writeFileSync(path.join(root, 'blob.txt'), Buffer.concat([Buffer.from('abc'), Buffer.from([0, 1, 2, 3])]));
  fs.writeFileSync(path.join(root, 'huge.txt'), 'x'.repeat(300 * 1024));
}

describe('S22c-M2 Repo Wiki core: scan, exclusions, generator, parser, search, diff', () => {
  const dirs: string[] = [];
  const tmp = () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-wiki-'));
    dirs.push(d);
    return d;
  };
  afterEach(() => {
    for (const d of dirs.splice(0)) {
      try {
        fs.rmSync(d, { recursive: true, force: true });
      } catch {
        // git objects on Windows can be read-only; best effort
      }
    }
  });

  it('builds stable repo slugs from folder name and path', () => {
    const a = slugifyRepoPath('C:\\Projects\\Demo Repo', 'Demo Repo');
    const b = slugifyRepoPath('c:/projects/demo repo/', 'Demo Repo');
    expect(a).toBe(b);
    expect(a).toMatch(/^demo-repo-[0-9a-f]{6}$/);
    expect(slugifyRepoPath('C:\\Other\\Demo Repo', 'Demo Repo')).match(/^demo-repo-[0-9a-f]{6}$/);
    expect(slugifyRepoPath('C:\\Other\\Demo Repo', 'Demo Repo')).not.toBe(a);
  });

  it('parses .gitignore patterns and recognizes secret files and contents', () => {
    const rules = parseGitignore('ignored.txt\nsecret-dir/\n*.log\n!keep.log\nbuild/*.js\n');
    expect(isGitignored('ignored.txt', false, rules)).toBe(true);
    expect(isGitignored('deep/ignored.txt', false, rules)).toBe(true);
    expect(isGitignored('debug.log', false, rules)).toBe(true);
    expect(isGitignored('keep.log', false, rules)).toBe(false);
    expect(isGitignored('secret-dir', true, rules)).toBe(true);
    expect(isGitignored('build/main.js', false, rules)).toBe(true);
    expect(isGitignored('src/index.ts', false, rules)).toBe(false);
    expect(isSecretFile('.env')).toBe(true);
    expect(isSecretFile('config/.env.production')).toBe(true);
    expect(isSecretFile('certs/server.pem')).toBe(true);
    expect(isSecretFile('home/.ssh/id_rsa')).toBe(true);
    expect(isSecretFile('src/env.ts')).toBe(false);
    expect(containsSecretContent('token = "AKIAIOSFODNN7EXAMPLE"')).toBe(true);
    expect(containsSecretContent('-----BEGIN RSA PRIVATE KEY-----')).toBe(true);
    expect(containsSecretContent('api_key: "0123456789abcdef0123"')).toBe(true);
    expect(containsSecretContent('export function hello() { return 1; }')).toBe(false);
  });

  it('collects repo files read-only while excluding gitignored, secret, binary and oversized files', () => {
    const root = path.join(tmp(), 'demo');
    makeRepo(root);
    const before = fs.readdirSync(root).sort();
    const scan = collectRepoFiles(root);
    const rels = scan.files.map((f) => f.rel).sort();
    expect(rels).toEqual(['.gitignore', 'README.md', 'docs/guide.md', 'package.json', 'src/core/billing.ts', 'src/index.ts']);
    expect(rels).not.toContain('ignored.txt');
    expect(rels).not.toContain('debug.log');
    expect(rels.some((r) => r.startsWith('secret-dir/'))).toBe(false);
    expect(rels.some((r) => r.startsWith('node_modules/'))).toBe(false);
    expect(rels).not.toContain('src/leak.ts');
    expect(rels).not.toContain('.env');
    expect(rels).not.toContain('.env.local');
    expect(rels).not.toContain('id_rsa');
    expect(rels).not.toContain('credentials.json');
    expect(rels).not.toContain('logo.png');
    expect(rels).not.toContain('blob.txt');
    expect(rels).not.toContain('huge.txt');
    expect(scan.skipped.secret).toBeGreaterThanOrEqual(5);
    expect(scan.skipped.binary).toBeGreaterThanOrEqual(1);
    expect(scan.skipped.large).toBeGreaterThanOrEqual(1);
    expect(scan.skipped.ignored).toBeGreaterThanOrEqual(2);
    expect(fs.readdirSync(root).sort()).toEqual(before);
    expect(detectDocLanguage(scan.files)).toBe('en');
    const ruRoot = path.join(tmp(), 'ru');
    makeRepo(ruRoot, { ru: true });
    expect(detectDocLanguage(collectRepoFiles(ruRoot).files)).toBe('ru');
  });

  it('analyzes the repository and generates localized Wiki pages + knowledge cards', () => {
    const root = path.join(tmp(), 'demo');
    makeRepo(root);
    const scan = collectRepoFiles(root);
    const analysis = analyzeRepo(scan);
    expect(analysis.fileCount).toBe(6);
    expect(analysis.languages).toContainEqual({ name: 'TypeScript', count: 2 });
    expect(analysis.languages.slice(0, 2).map((l) => l.name).sort()).toEqual(['Markdown', 'TypeScript']);
    expect(analysis.directories.map((d) => d.name)).toEqual(['src', 'docs']);
    expect(analysis.entryFiles).toContain('src/index.ts');
    const draft = generateWikiDraft({
      repoName: 'Demo Repo',
      language: 'en',
      files: scan.files,
      analysis,
      commit: 'abcdef1234567890',
      branch: 'main',
      changedFiles: ['src/index.ts'],
      modelSummary: 'BYOK model summary: a small billing demo.',
      packageInfo: { name: 'demo-repo', version: '1.2.3', dependencies: { react: '^19' }, scripts: { build: 'node build.mjs' } },
    });
    expect(draft.pages.map((p) => p.id)).toEqual(['overview', 'architecture', 'setup', 'module-src', 'module-docs']);
    expect(draft.pages[0].content).toContain('BYOK model summary: a small billing demo.');
    expect(draft.pages[0].content).toContain('src/index.ts');
    expect(draft.pages[0].content).toContain('TypeScript');
    expect(draft.pages[3].parent).toBe('architecture');
    expect(draft.pages[3].content).toContain('calculateInvoiceTotal');
    expect(draft.pages[2].content).toContain('npm run build');
    expect(draft.cards.map((c) => c.id)).toEqual(['card-src', 'card-docs', 'card-root-files', 'card-dependencies']);
    const srcCard = draft.cards[0];
    expect(srcCard.tags).toContain('architecture');
    expect(srcCard.tags).toContain('src');
    expect(srcCard.relatedFiles).toContain('src/core/billing.ts');
    expect(srcCard.links).toContain('page:module-src');
    expect(srcCard.summary).toContain('calculateInvoiceTotal');
    expect(srcCard.commit).toBe('abcdef1234567890');
    // No secret content may leak into generated pages/cards.
    const allText = JSON.stringify(draft);
    expect(allText).not.toContain('supersecretvalue');
    expect(allText).not.toContain('AKIAIOSFODNN7EXAMPLE');
    expect(allText).not.toContain('.env');
    // Russian output.
    const ruDraft = generateWikiDraft({ repoName: 'Демо', language: 'ru', files: scan.files, analysis });
    expect(ruDraft.pages[0].title).toContain('Обзор Repo Wiki');
    expect(ruDraft.cards[0].title).toContain('Модуль');
    expect(ruDraft.cards[0].tags).toContain('архитектура');
  });

  it('parses cards.json defensively and validates shape', () => {
    expect(() => parseCardsJson('{broken')).toThrow(/not valid JSON/);
    expect(() => parseCardsJson('{"not":"array"}')).toThrow(/must be an array/);
    const parsed = parseCardsJson(
      JSON.stringify([
        { id: 'c1', title: 'Card 1', summary: 'sum', body: '# body', tags: ['a'], links: ['page:overview'], relatedFiles: ['src/a.ts'], pinned: true, version: 2 },
        { id: 'bad' },
        null,
      ]),
    );
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({ id: 'c1', slug: 'c1', tags: ['a'], pinned: true, version: 2 });
    const clean = parseCardsJson([{ id: 'x', title: 'X', summary: 'Y' }]);
    expect(clean[0]).toMatchObject({ body: '', tags: [], links: [], relatedFiles: [], pinned: false, version: 1 });
  });

  it('searches pages and cards with weighted scoring, repo filter and snippets', () => {
    const docs = [
      { repoSlug: 'r1', repoName: 'Repo 1', type: 'card' as const, id: 'card-src', title: 'Module: src', summary: 'Groups billing and invoices.', text: '# Module: src\nBilling code lives here. calculateInvoiceTotal', tags: ['architecture', 'src'], relatedFiles: ['src/core/billing.ts'] },
      { repoSlug: 'r1', repoName: 'Repo 1', type: 'page' as const, id: 'overview', title: 'Repo Wiki Overview — Demo', summary: 'Overview', text: 'Demo repository with a src folder.', tags: [] },
      { repoSlug: 'r2', repoName: 'Repo 2', type: 'card' as const, id: 'card-other', title: 'Billing notes', summary: 'Billing module of repo 2.', text: 'billing billing billing', tags: ['billing'], relatedFiles: [] },
    ];
    const hits = searchWikiDocs(docs, 'billing');
    expect(hits.length).toBe(2);
    expect(hits[0].repoSlug).toBe('r2');
    expect(hits[0].score).toBeGreaterThan(hits[1].score);
    expect(hits[1].snippet.toLowerCase()).toContain('billing');
    expect(searchWikiDocs(docs, 'billing', { repoSlug: 'r1' })).toHaveLength(1);
    expect(searchWikiDocs(docs, 'src module')[0]).toMatchObject({ type: 'card', id: 'card-src' });
    expect(searchWikiDocs(docs, '')).toEqual([]);
    expect(searchWikiDocs(docs, 'zzz').length).toBe(0);
  });

  it('computes a line diff for version history', () => {
    const diff = diffLines('a\nb\nc', 'a\nB\nc\nd');
    expect(diff.added).toEqual(['B', 'd']);
    expect(diff.removed).toEqual(['b']);
    expect(diff.unchanged).toBe(2);
    expect(diffLines('same', 'same')).toEqual({ added: [], removed: [], unchanged: 1 });
  });
});

describe('S22c-M2 RepoWikiHost: local store, generation pause/cancel, versions, pins, auto-update, sources', () => {
  const dirs: string[] = [];
  const tmp = () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-wikihost-'));
    dirs.push(d);
    return d;
  };
  afterEach(() => {
    for (const d of dirs.splice(0)) {
      try {
        fs.rmSync(d, { recursive: true, force: true });
      } catch {
        // best effort
      }
    }
  });

  async function waitFor(cond: () => boolean, timeoutMs = 6000, label = 'condition') {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (cond()) return;
      await new Promise((r) => setTimeout(r, 15));
    }
    throw new Error(`timeout waiting for ${label}`);
  }

  function makeHost(dataDir: string, repo: { name: string; path: string }, extra: Partial<ConstructorParameters<typeof RepoWikiHost>[0]> = {}) {
    let useSources = true;
    const host = new RepoWikiHost({
      dataDir,
      getWorkspaces: () => [{ id: 'ws-1', name: repo.name, path: repo.path }],
      getUseCardsAsSources: () => useSources,
      stepDelayMs: extra.stepDelayMs ?? 3,
      summarize: extra.summarize,
      ...extra,
    });
    return { host, setUseSources: (v: boolean) => (useSources = v) };
  }

  it('generates the Repo Wiki outside the repo, stores pages/cards/meta/history, searches and supports pins/regenerate/delete', async () => {
    const root = tmp();
    const repoPath = path.join(root, 'demo-repo');
    makeRepo(repoPath);
    const repoFilesBefore = fs.readdirSync(repoPath).sort();
    const dataDir = path.join(root, 'data');
    const { host } = makeHost(dataDir, { name: 'demo-repo', path: repoPath }, {
      summarize: async () => 'Model summary for demo repo.',
    });
    const slug = slugifyRepoPath(repoPath, 'demo-repo');
    const initial = host.snapshot();
    expect(initial.repos).toHaveLength(1);
    expect(initial.repos[0]).toMatchObject({ slug, name: 'demo-repo', status: 'not_generated', pagesCount: 0, cardsCount: 0 });
    expect(initial.settings.useCardsAsSources).toBe(true);

    const started = host.startGeneration(slug, { language: 'en' });
    expect(started.state).toBe('generating');
    expect(started.repoSlug).toBe(slug);
    await waitFor(() => host.currentGeneration()?.state === 'done', 8000, 'generation done');

    const detail = host.getRepo(slug);
    expect(detail.repo.status).toBe('generated');
    expect(detail.repo.pagesCount).toBeGreaterThanOrEqual(4);
    expect(detail.repo.cardsCount).toBeGreaterThanOrEqual(3);
    expect(detail.repo.resolvedLanguage).toBe('en');
    expect(detail.versions).toHaveLength(1);
    expect(detail.versions[0].summary).toContain('pages');
    const dir = path.join(dataDir, 'repoWiki', slug);
    expect(fs.existsSync(path.join(dir, 'meta.json'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'pages.json'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'cards.json'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'history.json'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'pages', 'overview.md'))).toBe(true);
    // Repository stays read-only: no wiki files were created inside it.
    expect(fs.readdirSync(repoPath).sort()).toEqual(repoFilesBefore);
    const overview = host.getPage(slug, 'overview')!;
    expect(overview.page.content).toContain('Model summary for demo repo.');
    expect(overview.page.content).toContain('demo-repo');
    expect(overview.diff).toBeNull();
    // Secrets never reach the generated store.
    const storeText = fs.readdirSync(path.join(dir, 'pages')).map((f) => fs.readFileSync(path.join(dir, 'pages', f), 'utf8')).join('\n') + fs.readFileSync(path.join(dir, 'cards.json'), 'utf8');
    expect(storeText).not.toContain('supersecretvalue');
    expect(storeText).not.toContain('AKIAIOSFODNN7EXAMPLE');

    // Search (host docs)
    const hits = host.search('billing', slug);
    expect(hits.length).toBeGreaterThan(0);
    const cardHit = hits.find((h) => h.type === 'card');
    expect(cardHit).toBeTruthy();
    expect(cardHit).toMatchObject({ type: 'card', repoSlug: slug });
    expect(cardHit!.snippet.toLowerCase()).toContain('billing');
    // Card sources relevant to a prompt (read-only citation refs).
    const sources = host.findSourceCards('how does billing work in src?', repoPath, 3);
    expect(sources.length).toBeGreaterThan(0);
    expect(sources[0].citation).toMatch(new RegExp(`^repo-wiki://${slug}/cards/`));
    expect(sources[0].card.title).toContain('src');

    // Pin page + card, regenerate card (version + history), delete card.
    host.togglePinPage(slug, 'overview');
    expect(host.getRepo(slug).pages.find((p) => p.id === 'overview')?.pinned).toBe(true);
    const card = host.getRepo(slug).cards[0];
    host.togglePinCard(slug, card.id);
    expect(host.getRepo(slug).cards.find((c) => c.id === card.id)?.pinned).toBe(true);
    const regenerated = host.regenerateCard(slug, card.id);
    const newCard = regenerated.find((c) => c.id === card.id)!;
    expect(newCard.version).toBe(card.version + 1);
    expect(newCard.pinned).toBe(true);
    expect(newCard.history?.length ?? 0).toBeGreaterThanOrEqual(1);
    host.deleteCard(slug, card.id);
    expect(host.getRepo(slug).cards.some((c) => c.id === card.id)).toBe(false);
    // Export writes a markdown copy inside dataDir/repoWiki/exports.
    const exported = host.exportPage(slug, 'overview');
    expect(fs.existsSync(exported)).toBe(true);
    expect(exported.startsWith(path.join(dataDir, 'repoWiki', 'exports'))).toBe(true);

    // Card sources relevant to a prompt (read-only citation refs) — checked before deleting the src card.
  });

  it('supports Pause/Resume and Cancel without losing the previous Wiki version', async () => {
    const root = tmp();
    const repoPath = path.join(root, 'slow-repo');
    makeRepo(repoPath);
    const dataDir = path.join(root, 'data');
    const { host } = makeHost(dataDir, { name: 'slow-repo', path: repoPath }, { stepDelayMs: 40 });
    const slug = slugifyRepoPath(repoPath, 'slow-repo');
    host.startGeneration(slug, { language: 'en', modelId: 'model-a' });
    await waitFor(() => host.currentGeneration()?.phase === 'pages' && (host.currentGeneration()?.pagesDone ?? 0) >= 1, 5000, 'pages phase');
    host.pause(slug);
    expect(host.currentGeneration()?.state).toBe('paused');
    const frozen = host.currentGeneration()?.pagesDone ?? 0;
    await new Promise((r) => setTimeout(r, 220));
    expect(host.currentGeneration()?.pagesDone).toBe(frozen);
    host.resume(slug);
    await waitFor(() => host.currentGeneration()?.state === 'done', 10000, 'generation done after resume');
    const detail = host.getRepo(slug);
    expect(detail.repo.status).toBe('generated');
    expect(detail.versions).toHaveLength(1);
    const storedBefore = fs.readFileSync(path.join(dataDir, 'repoWiki', slug, 'pages', 'overview.md'), 'utf8');

    // Start a regenerate and cancel in the cards phase: previous version must survive intact.
    host.startGeneration(slug, { language: 'en', mode: 'full' });
    await waitFor(() => host.currentGeneration()?.phase === 'cards', 6000, 'cards phase');
    const cancelled = await host.cancel(slug);
    expect(cancelled?.state).toBe('cancelled');
    const after = host.getRepo(slug);
    expect(after.versions).toHaveLength(1);
    expect(after.repo.status).toBe('generated');
    expect(fs.readFileSync(path.join(dataDir, 'repoWiki', slug, 'pages', 'overview.md'), 'utf8')).toBe(storedBefore);
    expect(host.currentGeneration()?.state).toBe('cancelled');
  });

  it('auto-updates incrementally when a new git commit lands (opt-in) and bumps versions only for changed pages', async () => {
    const root = tmp();
    const repoPath = path.join(root, 'git-repo');
    fs.mkdirSync(repoPath, { recursive: true });
    makeRepo(repoPath);
    const git = (...args: string[]) => execFileSync('git', ['-C', repoPath, ...args], { stdio: 'ignore', windowsHide: true });
    try {
      git('init');
      git('config', 'user.email', 'test@example.com');
      git('config', 'user.name', 'Test');
      git('add', '-A');
      git('commit', '-m', 'init');
    } catch {
      return; // git not available: covered by E2E
    }
    const dataDir = path.join(root, 'data');
    const { host } = makeHost(dataDir, { name: 'git-repo', path: repoPath }, { stepDelayMs: 2 });
    const slug = slugifyRepoPath(repoPath, 'git-repo');
    let events = 0;
    host.startGeneration(slug, { language: 'en' });
    await waitFor(() => host.currentGeneration()?.state === 'done', 8000, 'initial generation');
    const v1 = host.getRepo(slug);
    expect(v1.repo.status).toBe('generated');
    expect(v1.versions).toHaveLength(1);
    const initialCommit = v1.repo.lastCommit;
    expect(initialCommit).toMatch(/^[0-9a-f]{40}$/);

    // Without autoUpdate, a new commit is ignored.
    fs.writeFileSync(path.join(repoPath, 'src', 'core', 'billing.ts'), 'export function calculateInvoiceTotal(items: number[]) { return items.reduce((a, b) => a + b, 0) * 1.1; }\nexport const VAT = 0.1;\n');
    git('add', '-A');
    git('commit', '-m', 'feat: add vat');
    const noAuto = await host.checkAutoUpdates();
    expect(noAuto).toEqual([]);

    host.setAutoUpdate(slug, true);
    const auto = await host.checkAutoUpdates();
    expect(auto).toEqual([{ slug, updated: true }]);
    const v2 = host.getRepo(slug);
    expect(v2.versions).toHaveLength(2);
    expect(v2.versions[1].mode).toBe('incremental');
    expect(v2.versions[1].changedFiles).toContain('src/core/billing.ts');
    expect(v2.repo.lastCommit).not.toBe(initialCommit);
    const overviewPage = host.getPage(slug, 'overview')!;
    expect(overviewPage.page.content).toContain('Changes Since Previous Version');
    expect(overviewPage.page.content).toContain('src/core/billing.ts');
    expect(overviewPage.diff?.added.length).toBeGreaterThan(0);
    expect(overviewPage.page.version).toBe(2);
    const modulePage = host.getPage(slug, 'module-src')!;
    expect(modulePage.page.content).toContain('VAT');
    expect(modulePage.page.version).toBe(2);
    const cardSrc = v2.cards.find((c) => c.id === 'card-src')!;
    expect(cardSrc.version).toBe(2);
    expect(cardSrc.summary).toContain('VAT');
    // Unchanged page keeps its version (incremental); only pages whose content changed bump.
    const setup = v2.pages.find((p) => p.id === 'setup');
    expect(setup?.version).toBe(1);
    expect(host.getPage(slug, 'setup')?.diff).toBeNull();
    const docs = v2.pages.find((p) => p.id === 'module-docs');
    expect(docs?.version).toBe(1);
    // Second check with no new commit is a no-op.
    expect(await host.checkAutoUpdates()).toEqual([]);
    void events;
  }, 20_000);
});
