import readline from 'node:readline';

function writeMessage(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

function reply(id, result) {
  writeMessage({ jsonrpc: '2.0', id, result });
}

function replyError(id, code, message) {
  writeMessage({ jsonrpc: '2.0', id, error: { code, message } });
}

function decodeHtml(str) {
  return String(str)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveDdgUrl(rawHref) {
  if (!rawHref) return '';
  let href = rawHref.replace(/&amp;/g, '&');
  if (href.startsWith('//')) href = `https:${href}`;
  try {
    const parsed = new URL(href, 'https://duckduckgo.com');
    const uddg = parsed.searchParams.get('uddg');
    if (uddg) return decodeURIComponent(uddg);
    return parsed.toString();
  } catch {
    return href;
  }
}

async function searchDuckDuckGo(query, maxResults) {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const resp = await fetch(url, {
    method: 'GET',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Accept: 'text/html',
    },
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) {
    throw new Error(`DuckDuckGo HTTP ${resp.status}`);
  }
  const html = await resp.text();
  const results = [];
  const linkRe = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRe = /<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;

  const links = [];
  let match;
  while ((match = linkRe.exec(html)) !== null) {
    links.push({
      url: resolveDdgUrl(match[1]),
      title: decodeHtml(match[2]),
    });
  }

  const snippets = [];
  while ((match = snippetRe.exec(html)) !== null) {
    snippets.push(decodeHtml(match[1]));
  }

  for (let i = 0; i < Math.min(links.length, maxResults); i += 1) {
    results.push({
      title: links[i].title,
      url: links[i].url,
      snippet: snippets[i] || '',
    });
  }
  return results;
}

async function searchBrave(query, maxResults, apiKey) {
  const url = `${(process.env.SKEIN_BRAVE_ENDPOINT || 'https://api.search.brave.com/res/v1/web/search').trim()}?q=${encodeURIComponent(query)}&count=${maxResults}`;
  const resp = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'X-Subscription-Token': apiKey,
    },
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) throw new Error(`Brave Search HTTP ${resp.status}`);
  const data = await resp.json();
  const items = Array.isArray(data?.web?.results) ? data.web.results : [];
  return items.slice(0, maxResults).map((r) => ({
    title: String(r.title || ''),
    url: String(r.url || ''),
    snippet: String(r.description || ''),
  }));
}

async function searchTavily(query, maxResults, apiKey) {
  const resp = await fetch((process.env.SKEIN_TAVILY_ENDPOINT || 'https://api.tavily.com/search').trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ api_key: apiKey, query, max_results: maxResults }),
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) throw new Error(`Tavily HTTP ${resp.status}`);
  const data = await resp.json();
  const items = Array.isArray(data?.results) ? data.results : [];
  return items.slice(0, maxResults).map((r) => ({
    title: String(r.title || ''),
    url: String(r.url || ''),
    snippet: String(r.content || ''),
  }));
}

// S25: Settings → Web search picks the provider (SKEIN_WEB_SEARCH_PROVIDER). "auto" tries Brave → Tavily → DuckDuckGo
// with whatever keys the vault gave goose; a named provider is used alone, so a bad key is reported instead of hidden.
async function runSearch(query, maxResults = 5) {
  const limit = Math.min(Math.max(Number(maxResults) || 5, 1), 15);
  const provider = (process.env.SKEIN_WEB_SEARCH_PROVIDER || 'auto').trim().toLowerCase();
  const braveKey = process.env.BRAVE_API_KEY?.trim();
  const tavilyKey = process.env.TAVILY_API_KEY?.trim();
  if (provider === 'brave') {
    if (!braveKey) throw new Error('Brave Search is selected but BRAVE_API_KEY is not set (Settings → Web search)');
    return { engine: 'brave', items: await searchBrave(query, limit, braveKey) };
  }
  if (provider === 'tavily') {
    if (!tavilyKey) throw new Error('Tavily is selected but TAVILY_API_KEY is not set (Settings → Web search)');
    return { engine: 'tavily', items: await searchTavily(query, limit, tavilyKey) };
  }
  if (provider === 'duckduckgo') return { engine: 'duckduckgo', items: await searchDuckDuckGo(query, limit) };
  if (braveKey) {
    try {
      return { engine: 'brave', items: await searchBrave(query, limit, braveKey) };
    } catch {
      // Fall through to Tavily / DuckDuckGo
    }
  }
  if (tavilyKey) {
    try {
      return { engine: 'tavily', items: await searchTavily(query, limit, tavilyKey) };
    } catch {
      // Fall through to DuckDuckGo
    }
  }
  return { engine: 'duckduckgo', items: await searchDuckDuckGo(query, limit) };
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    return;
  }

  if (req.id === undefined || req.id === null) {
    return;
  }

  switch (req.method) {
    case 'initialize': {
      reply(req.id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'web-search', version: '1.0.0' },
      });
      break;
    }
    case 'ping': {
      reply(req.id, {});
      break;
    }
    case 'tools/list': {
      reply(req.id, {
        tools: [
          {
            name: 'search',
            description: 'Search the web (DuckDuckGo without a key; Brave Search or Tavily when a key is set in Settings → Web search).',
            inputSchema: {
              type: 'object',
              properties: {
                query: { type: 'string', description: 'Search query string' },
                maxResults: { type: 'number', description: 'Maximum results (1-15, default 5)' },
              },
              required: ['query'],
            },
          },
        ],
      });
      break;
    }
    case 'tools/call': {
      const toolName = String(req.params?.name ?? '');
      if (toolName !== 'search') {
        replyError(req.id, -32601, `Unknown tool: ${toolName}`);
        break;
      }
      const query = String(req.params?.arguments?.query ?? '').trim();
      const maxResults = req.params?.arguments?.maxResults;
      if (!query) {
        reply(req.id, {
          content: [{ type: 'text', text: 'Missing search query' }],
          isError: true,
        });
        break;
      }
      try {
        const { engine, items } = await runSearch(query, maxResults);
        const formatted =
          items.length === 0
            ? `No results found. (engine: ${engine})`
            : `engine: ${engine}\n\n` + items
                .map(
                  (r, i) =>
                    `${i + 1}. ${r.title}\n   URL: ${r.url}${r.snippet ? `\n   ${r.snippet}` : ''}`,
                )
                .join('\n\n');
        reply(req.id, {
          content: [{ type: 'text', text: formatted }],
        });
      } catch (err) {
        reply(req.id, {
          content: [
            {
              type: 'text',
              text: `Web search failed: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
          isError: true,
        });
      }
      break;
    }
    default: {
      replyError(req.id, -32601, `Method not found: ${req.method}`);
      break;
    }
  }
});

rl.on('close', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));
