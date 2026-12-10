// stdio MCP "code-index": BM25 search over the session workspace (SKEIN_WORKSPACE).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { indexStatus, indexWorkspace, openIndex, searchIndex } from './code-index-core.mjs';
import { runStdioMcpServer } from './mcp-stdio.mjs';

const DATA_DIR = process.env.SKEIN_CODE_INDEX_DATA_DIR || path.join(os.tmpdir(), 'skein-code-index');
const DEFAULT_ROOT = process.env.SKEIN_WORKSPACE || process.cwd();
const REFRESH_MS = 5000;
const indexes = new Map();

function resolveRoot(root) {
  const r = path.resolve(typeof root === 'string' && root.trim() ? root.trim() : DEFAULT_ROOT);
  if (!fs.existsSync(r) || !fs.statSync(r).isDirectory()) throw new Error(`Каталог не найден: ${r}`);
  return r;
}

function getIndex(root, { refresh = true, full = false } = {}) {
  let entry = indexes.get(root);
  if (!entry) {
    entry = { index: openIndex(DATA_DIR, root), lastRun: 0, lastStats: null };
    indexes.set(root, entry);
  }
  if (full || (refresh && Date.now() - entry.lastRun > REFRESH_MS)) {
    entry.lastStats = indexWorkspace(entry.index, { full });
    entry.lastRun = Date.now();
  }
  return entry;
}

runStdioMcpServer({
  name: 'code-index',
  tools: [
    {
      name: 'search_code',
      description:
        'Полнотекстовый поиск по коду рабочей папки (SQLite FTS5, ранжирование BM25). Возвращает строки вида path:line: фрагмент. ' +
        'Индекс обновляется инкрементально по mtime перед поиском. Используй для поиска символов, идентификаторов и строк.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Что искать: слова или идентификаторы; * в конце слова — поиск по префиксу.' },
          limit: { type: 'number', description: 'Максимум результатов (1–100, по умолчанию 20).' },
          root: { type: 'string', description: 'Необязательно: другой корневой каталог вместо рабочей папки сессии.' },
        },
        required: ['query'],
      },
    },
    {
      name: 'index_status',
      description: 'Состояние индекса кода: корень, число файлов, размер, время последней индексации.',
      inputSchema: { type: 'object', properties: { root: { type: 'string', description: 'Необязательно: каталог.' } } },
    },
    {
      name: 'reindex',
      description: 'Переиндексировать рабочую папку. full=true — с нуля, иначе инкрементально по mtime.',
      inputSchema: {
        type: 'object',
        properties: {
          full: { type: 'boolean', description: 'Полная переиндексация с нуля.' },
          root: { type: 'string', description: 'Необязательно: каталог.' },
        },
      },
    },
  ],
  handlers: {
    search_code: (args) => {
      const query = String(args.query ?? '').trim();
      if (!query) throw new Error('Пустой запрос');
      const root = resolveRoot(args.root);
      const { index } = getIndex(root);
      const hits = searchIndex(index, query, Number(args.limit) || 20);
      if (hits.length === 0) return `Ничего не найдено по запросу «${query}» в ${root}`;
      return [`Найдено ${hits.length} (корень ${root}):`, ...hits.map((h) => `${h.path}:${h.line}: ${h.snippet}`)].join('\n');
    },
    index_status: (args) => {
      const root = resolveRoot(args.root);
      const entry = getIndex(root, { refresh: false });
      return JSON.stringify(indexStatus(entry.index), null, 2);
    },
    reindex: (args) => {
      const root = resolveRoot(args.root);
      const entry = getIndex(root, { full: Boolean(args.full) });
      return JSON.stringify({ ...entry.lastStats, ...indexStatus(entry.index) }, null, 2);
    },
  },
});
