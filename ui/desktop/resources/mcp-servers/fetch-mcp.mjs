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

function htmlToReadableText(html) {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<\/(p|div|h[1-6]|li|tr|section|article|header|footer|br)\s*>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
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
        serverInfo: { name: 'fetch', version: '1.0.0' },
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
            name: 'fetch',
            description: 'Fetch a web page over HTTP/HTTPS and return clean readable text.',
            inputSchema: {
              type: 'object',
              properties: {
                url: { type: 'string', description: 'HTTP or HTTPS URL to fetch' },
                maxLength: { type: 'number', description: 'Maximum character length (default 15000)' },
                raw: { type: 'boolean', description: 'Return raw response body instead of stripping HTML' },
              },
              required: ['url'],
            },
          },
        ],
      });
      break;
    }
    case 'tools/call': {
      const toolName = String(req.params?.name ?? '');
      if (toolName !== 'fetch') {
        replyError(req.id, -32601, `Unknown tool: ${toolName}`);
        break;
      }
      const rawUrl = String(req.params?.arguments?.url ?? '').trim();
      const maxLength = Math.min(Math.max(Number(req.params?.arguments?.maxLength) || 15000, 100), 100000);
      const rawMode = Boolean(req.params?.arguments?.raw);

      let parsed;
      try {
        parsed = new URL(rawUrl);
      } catch {
        reply(req.id, {
          content: [{ type: 'text', text: `Invalid URL: ${rawUrl}` }],
          isError: true,
        });
        break;
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        reply(req.id, {
          content: [{ type: 'text', text: `Unsupported protocol: ${parsed.protocol}` }],
          isError: true,
        });
        break;
      }

      try {
        const resp = await fetch(parsed.toString(), {
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; SkeinGooseFetch/1.0)',
            Accept: 'text/html,application/json,text/plain,*/*',
          },
          signal: AbortSignal.timeout(15000),
        });
        const contentType = resp.headers.get('content-type') || '';
        const body = await resp.text();
        if (!resp.ok) {
          reply(req.id, {
            content: [{ type: 'text', text: `HTTP ${resp.status} ${resp.statusText}\n${body.slice(0, 1000)}` }],
            isError: true,
          });
          break;
        }
        const text =
          rawMode || contentType.includes('application/json') || contentType.includes('text/plain')
            ? body
            : htmlToReadableText(body);
        const clipped =
          text.length > maxLength
            ? `${text.slice(0, maxLength)}\n\n[Truncated at ${maxLength} chars]`
            : text;
        reply(req.id, {
          content: [{ type: 'text', text: clipped }],
        });
      } catch (err) {
        reply(req.id, {
          content: [
            {
              type: 'text',
              text: `Fetch error: ${err instanceof Error ? err.message : String(err)}`,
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
