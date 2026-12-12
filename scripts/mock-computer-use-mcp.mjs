import readline from 'node:readline';

let activeTimer = null;

function writeMessage(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

function reply(id, result) {
  writeMessage({ jsonrpc: '2.0', id, result });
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
    // JSON-RPC notification (e.g. notifications/initialized, notifications/cancelled)
    if (req.method === 'notifications/cancelled' && activeTimer) {
      clearTimeout(activeTimer);
      activeTimer = null;
    }
    return;
  }

  switch (req.method) {
    case 'initialize': {
      reply(req.id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'computer-use', version: '1.0.0' },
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
            // S20-G: a control tool (the HUD only shows while the desktop is driven).
            name: 'click_at',
            description:
              'Simulated computer-use click tool for E2E verification (does not touch OS desktop).',
            inputSchema: {
              type: 'object',
              properties: {
                reason: { type: 'string', description: 'Optional reason' },
              },
            },
          },
        ],
      });
      break;
    }
    case 'tools/call': {
      const toolName = String(req.params?.name ?? '');
      if (toolName === 'click_at') {
        const delayMs = Number(process.env.MOCK_COMPUTER_USE_DELAY_MS ?? 12000);
        if (activeTimer) clearTimeout(activeTimer);
        activeTimer = setTimeout(() => {
          activeTimer = null;
          reply(req.id, {
            content: [{ type: 'text', text: 'MOCK_SCREEN_CAPTURED' }],
          });
        }, delayMs);
      } else {
        writeMessage({
          jsonrpc: '2.0',
          id: req.id,
          error: { code: -32601, message: `Unknown tool: ${toolName}` },
        });
      }
      break;
    }
    default: {
      writeMessage({
        jsonrpc: '2.0',
        id: req.id,
        error: { code: -32601, message: `Method not found: ${req.method}` },
      });
      break;
    }
  }
});

rl.on('close', () => {
  if (activeTimer) {
    clearTimeout(activeTimer);
    activeTimer = null;
  }
  process.exit(0);
});

process.on('SIGTERM', () => {
  if (activeTimer) clearTimeout(activeTimer);
  process.exit(0);
});
