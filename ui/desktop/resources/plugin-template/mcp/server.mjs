// Minimal stdio MCP server with no dependencies: one `echo` tool.
import readline from 'node:readline';

const send = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`);
const reply = (id, result) => send({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } });

const TOOLS = [
  {
    name: 'echo',
    description: 'Echoes the text back as PLUGIN_ECHO:<text>.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
  },
];

readline.createInterface({ input: process.stdin, crlfDelay: Infinity }).on('line', (line) => {
  let req;
  try {
    req = JSON.parse(line);
  } catch {
    return;
  }
  if (req.id === undefined || req.id === null) return;
  if (req.method === 'initialize') {
    return reply(req.id, {
      protocolVersion: '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: 'plugin-template', version: '1.0.0' },
    });
  }
  if (req.method === 'ping') return reply(req.id, {});
  if (req.method === 'tools/list') return reply(req.id, { tools: TOOLS });
  if (req.method === 'tools/call') {
    if (req.params?.name !== 'echo') return fail(req.id, -32601, `Unknown tool: ${req.params?.name}`);
    return reply(req.id, { content: [{ type: 'text', text: `PLUGIN_ECHO:${String(req.params?.arguments?.text ?? '')}` }] });
  }
  return fail(req.id, -32601, `Method not found: ${req.method}`);
}).on('close', () => process.exit(0));
