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

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', (line) => {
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
        serverInfo: { name: 'mock-echo-mcp', version: '1.0.0' },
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
            name: 'echo',
            description: 'Echoes input text prefixed with ECHO_OK: for S16-2 MCP verification.',
            inputSchema: {
              type: 'object',
              properties: {
                text: { type: 'string', description: 'Text to echo back' },
              },
              required: ['text'],
            },
          },
        ],
      });
      break;
    }
    case 'tools/call': {
      const toolName = String(req.params?.name ?? '');
      if (toolName !== 'echo') {
        replyError(req.id, -32601, `Unknown tool: ${toolName}`);
        break;
      }
      const text = String(req.params?.arguments?.text ?? '');
      reply(req.id, {
        content: [{ type: 'text', text: `ECHO_OK:${text}` }],
      });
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
