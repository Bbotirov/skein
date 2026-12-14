import readline from 'node:readline';
import { runSearch } from './web-search-core.mjs';

function writeMessage(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

function reply(id, result) {
  writeMessage({ jsonrpc: '2.0', id, result });
}

function replyError(id, code, message) {
  writeMessage({ jsonrpc: '2.0', id, error: { code, message } });
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    return;
  }
  if (req.id === undefined || req.id === null) return;

  switch (req.method) {
    case 'initialize':
      reply(req.id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'web-search', version: '1.0.0' },
      });
      break;
    case 'ping':
      reply(req.id, {});
      break;
    case 'tools/list':
      reply(req.id, {
        tools: [
          {
            name: 'search',
            description:
              'Search the web (DuckDuckGo without a key; Brave Search or Tavily when a key is set in Settings → Web search).',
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
    case 'tools/call': {
      const toolName = String(req.params?.name ?? '');
      if (toolName !== 'search') {
        replyError(req.id, -32601, `Unknown tool: ${toolName}`);
        break;
      }
      const query = String(req.params?.arguments?.query ?? '').trim();
      const maxResults = req.params?.arguments?.maxResults;
      if (!query) {
        reply(req.id, { content: [{ type: 'text', text: 'Missing search query' }], isError: true });
        break;
      }
      try {
        const { engine, items } = await runSearch(query, maxResults);
        const formatted =
          items.length === 0
            ? `No results found. (engine: ${engine})`
            : `engine: ${engine}\n\n` +
              items.map((r, i) => `${i + 1}. ${r.title}\n   URL: ${r.url}${r.snippet ? `\n   ${r.snippet}` : ''}`).join('\n\n');
        reply(req.id, { content: [{ type: 'text', text: formatted }] });
      } catch (err) {
        reply(req.id, {
          content: [{ type: 'text', text: `Web search failed: ${err instanceof Error ? err.message : String(err)}` }],
          isError: true,
        });
      }
      break;
    }
    default:
      replyError(req.id, -32601, `Method not found: ${req.method}`);
  }
});

rl.on('close', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));
