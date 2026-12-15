// Minimal newline-delimited JSON-RPC stdio MCP server (tools only).
// Handlers get ({ signal }) as a second argument; `notifications/cancelled` aborts that request.
import readline from 'node:readline';

export function runStdioMcpServer({ name, version = '1.0.0', tools, handlers }) {
  const write = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`);
  const inflight = new Map();
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    let req;
    try {
      req = JSON.parse(line.trim());
    } catch {
      return;
    }
    if (req.id === undefined || req.id === null) {
      if (req.method === 'notifications/cancelled') {
        inflight.get(String(req.params?.requestId))?.abort();
      }
      return;
    }
    const ok = (result) => write({ jsonrpc: '2.0', id: req.id, result });
    const fail = (code, message) => write({ jsonrpc: '2.0', id: req.id, error: { code, message } });
    switch (req.method) {
      case 'initialize':
        ok({ protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name, version } });
        return;
      case 'ping':
        ok({});
        return;
      case 'tools/list':
        ok({ tools });
        return;
      case 'tools/call': {
        const toolName = String(req.params?.name ?? '');
        const handler = handlers[toolName];
        if (!handler) {
          fail(-32601, `Unknown tool: ${toolName}`);
          return;
        }
        const controller = new AbortController();
        const key = String(req.id);
        inflight.set(key, controller);
        Promise.resolve()
          .then(() => handler(req.params?.arguments ?? {}, { signal: controller.signal }))
          .then((result) => {
            // Structured results (resource links, images) pass through; plain values wrap as text.
            if (result && typeof result === 'object' && Array.isArray(result.content)) {
              ok({ content: result.content, ...(result.isError ? { isError: true } : {}) });
            } else {
              ok({ content: [{ type: 'text', text: String(result) }] });
            }
          })
          .catch((err) =>
            ok({ content: [{ type: 'text', text: `Ошибка: ${err instanceof Error ? err.message : String(err)}` }], isError: true }),
          )
          .finally(() => inflight.delete(key));
        return;
      }
      default:
        fail(-32601, `Method not found: ${req.method}`);
    }
  });
  rl.on('close', () => {
    for (const c of inflight.values()) c.abort();
    process.exit(0);
  });
}
