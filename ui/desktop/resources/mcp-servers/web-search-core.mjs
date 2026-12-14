// S23: shared web search used by the web-search MCP and by the Browser Companion bridge.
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

export async function searchDuckDuckGo(query, maxResults, env = process.env) {
  const base = (env.SKEIN_DDG_BASE || 'https://html.duckduckgo.com').replace(/\/+$/, '');
  const url = `${base}/html/?q=${encodeURIComponent(query)}`;
  const resp = await fetch(url, {
    method: 'GET',
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Accept: 'text/html',
    },
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) throw new Error(`DuckDuckGo HTTP ${resp.status}`);
  const html = await resp.text();
  const results = [];
  const linkRe = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRe = /<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  const links = [];
  let match;
  while ((match = linkRe.exec(html)) !== null) links.push({ url: resolveDdgUrl(match[1]), title: decodeHtml(match[2]) });
  const snippets = [];
  while ((match = snippetRe.exec(html)) !== null) snippets.push(decodeHtml(match[1]));
  for (let i = 0; i < Math.min(links.length, maxResults); i += 1) {
    results.push({ title: links[i].title, url: links[i].url, snippet: snippets[i] || '' });
  }
  return results;
}

export async function searchBrave(query, maxResults, apiKey, env = process.env) {
  const url = `${(env.SKEIN_BRAVE_ENDPOINT || 'https://api.search.brave.com/res/v1/web/search').trim()}?q=${encodeURIComponent(query)}&count=${maxResults}`;
  const resp = await fetch(url, {
    headers: { Accept: 'application/json', 'X-Subscription-Token': apiKey },
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) throw new Error(`Brave Search HTTP ${resp.status}`);
  const data = await resp.json();
  const items = Array.isArray(data?.web?.results) ? data.web.results : [];
  return items.slice(0, maxResults).map((r) => ({ title: String(r.title || ''), url: String(r.url || ''), snippet: String(r.description || '') }));
}

export async function searchTavily(query, maxResults, apiKey, env = process.env) {
  const resp = await fetch((env.SKEIN_TAVILY_ENDPOINT || 'https://api.tavily.com/search').trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ api_key: apiKey, query, max_results: maxResults }),
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) throw new Error(`Tavily HTTP ${resp.status}`);
  const data = await resp.json();
  const items = Array.isArray(data?.results) ? data.results : [];
  return items.slice(0, maxResults).map((r) => ({ title: String(r.title || ''), url: String(r.url || ''), snippet: String(r.content || '') }));
}

/** Settings → Web search picks the provider; "auto" tries Brave → Tavily → DuckDuckGo. */
export async function runSearch(query, maxResults = 5, env = process.env) {
  const limit = Math.min(Math.max(Number(maxResults) || 5, 1), 15);
  const provider = (env.SKEIN_WEB_SEARCH_PROVIDER || 'auto').trim().toLowerCase();
  const braveKey = env.BRAVE_API_KEY?.trim();
  const tavilyKey = env.TAVILY_API_KEY?.trim();
  if (provider === 'brave') {
    if (!braveKey) throw new Error('Brave Search is selected but BRAVE_API_KEY is not set (Settings → Web search)');
    return { engine: 'brave', items: await searchBrave(query, limit, braveKey, env) };
  }
  if (provider === 'tavily') {
    if (!tavilyKey) throw new Error('Tavily is selected but TAVILY_API_KEY is not set (Settings → Web search)');
    return { engine: 'tavily', items: await searchTavily(query, limit, tavilyKey, env) };
  }
  if (provider === 'duckduckgo') return { engine: 'duckduckgo', items: await searchDuckDuckGo(query, limit, env) };
  if (braveKey) {
    try {
      return { engine: 'brave', items: await searchBrave(query, limit, braveKey, env) };
    } catch {
      // fall through
    }
  }
  if (tavilyKey) {
    try {
      return { engine: 'tavily', items: await searchTavily(query, limit, tavilyKey, env) };
    } catch {
      // fall through
    }
  }
  return { engine: 'duckduckgo', items: await searchDuckDuckGo(query, limit, env) };
}
