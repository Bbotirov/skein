// Bundled read-only stdio MCP "wiki": search locally generated Repo Wiki pages and Knowledge Cards.
// Reads <dataDir>/repoWiki/<repoSlug>/ (never the repository itself); no network.
import fs from 'node:fs';
import path from 'node:path';
import { runStdioMcpServer } from './mcp-stdio.mjs';
import { parseCardsJson, searchWikiDocs } from './wiki-core.mjs';

function dataDir() {
  return (
    process.env.SKEIN_CODE_INDEX_DATA_DIR ||
    process.env.SKEIN_DATA_DIR ||
    path.join(process.env.SKEIN_WORKSPACE || process.cwd(), '.skein-data')
  );
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function loadDocs(repoSlug) {
  const root = path.join(dataDir(), 'repoWiki');
  if (!fs.existsSync(root)) return [];
  const slugs = repoSlug ? [String(repoSlug).replace(/[^a-z0-9._-]+/gi, '')] : fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  const docs = [];
  for (const slug of slugs) {
    const dir = path.join(root, slug);
    if (!fs.existsSync(dir)) continue;
    const meta = readJson(path.join(dir, 'meta.json'), null);
    const repoName = typeof meta?.name === 'string' ? meta.name : slug;
    const pages = readJson(path.join(dir, 'pages.json'), []);
    if (Array.isArray(pages)) {
      for (const p of pages) {
        if (!p || typeof p.id !== 'string') continue;
        const file = path.join(dir, 'pages', `${p.id}.md`);
        const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
        docs.push({
          repoSlug: slug,
          repoName,
          type: 'page',
          id: p.id,
          title: String(p.title || p.id),
          summary: String(p.summary || ''),
          text,
        });
      }
    }
    const cardsFile = path.join(dir, 'cards.json');
    if (fs.existsSync(cardsFile)) {
      let cards = [];
      try {
        cards = parseCardsJson(fs.readFileSync(cardsFile, 'utf8'));
      } catch {
        cards = [];
      }
      for (const c of cards) {
        docs.push({
          repoSlug: slug,
          repoName,
          type: 'card',
          id: c.id,
          title: c.title,
          summary: c.summary,
          text: `${c.body || ''}\n${(c.tags || []).join(' ')}`,
          tags: c.tags || [],
          relatedFiles: c.relatedFiles || [],
        });
      }
    }
  }
  return docs;
}

runStdioMcpServer({
  name: 'wiki',
  tools: [
    {
      name: 'wiki_search',
      description:
        'Search the locally generated Repo Wiki pages and Knowledge Cards of the workspace repositories (read-only, offline). ' +
        'Returns matching pages/cards with citations (repo, type, id), snippets, tags and related files.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'What to look up (module, feature, file, concept).' },
          repo: { type: 'string', description: 'Optional repository slug to limit the search.' },
          limit: { type: 'number', description: 'Maximum results (1–20, default 6).' },
        },
        required: ['query'],
      },
    },
  ],
  handlers: {
    async wiki_search(args) {
      const query = String(args?.query ?? '').trim();
      if (!query) throw new Error('query is required');
      const repo = typeof args?.repo === 'string' && args.repo.trim() ? args.repo.trim() : undefined;
      const limit = Math.max(1, Math.min(20, Number(args?.limit) || 6));
      const docs = loadDocs(repo);
      const hits = searchWikiDocs(docs, query, { ...(repo ? { repoSlug: repo } : {}), limit });
      return JSON.stringify({
        query,
        count: hits.length,
        hits: hits.map((h) => ({
          ...h,
          citation: `repo-wiki://${h.repoSlug}/${h.type === 'card' ? 'cards' : 'pages'}/${h.id}`,
          readOnly: true,
        })),
      });
    },
  },
});
