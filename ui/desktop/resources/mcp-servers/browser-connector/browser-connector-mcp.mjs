#!/usr/bin/env node
// S23: MCP stdio bridge to the running Skein Browser Connector.
// Tools are executed by the Chrome/Edge extension through Skein's loopback server.
import readline from 'node:readline';

const PORT = Number(process.env.SKEIN_CONNECTOR_PORT || 0);
const TOKEN = String(process.env.SKEIN_CONNECTOR_TOKEN || '');

function writeMessage(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

function reply(id, result) {
  writeMessage({ jsonrpc: '2.0', id, result });
}

function replyError(id, code, message) {
  writeMessage({ jsonrpc: '2.0', id, error: { code, message } });
}

const TOOLS = [
  {
    name: 'connector_list_tabs',
    description: 'List tabs in the connected Chrome/Edge browser.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'connector_read_tab',
    description: 'Read the current (or given) tab: title, URL, visible text, markdown and links.',
    inputSchema: {
      type: 'object',
      properties: { tabId: { type: 'number', description: 'Tab id from connector_list_tabs; omit for the active tab' } },
    },
  },
  {
    name: 'connector_snapshot',
    description: 'Accessibility-style snapshot of interactive elements on the active tab with refs (e1, e2, …) for connector_click/connector_type.',
    inputSchema: { type: 'object', properties: { tabId: { type: 'number' } } },
  },
  {
    name: 'connector_screenshot',
    description: 'Screenshot the visible area of the active tab and save it as a PNG artifact.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'connector_navigate',
    description: 'Open a URL in the active tab or a new tab.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string' },
        newTab: { type: 'boolean', description: 'Open in a new tab (default false)' },
      },
      required: ['url'],
    },
  },
  {
    name: 'connector_click',
    description: 'Click an element by ref, CSS selector or visible text. Submit/pay/login controls ask the user first.',
    inputSchema: {
      type: 'object',
      properties: {
        ref: { type: 'string', description: 'Element ref from a page snapshot' },
        selector: { type: 'string', description: 'CSS selector' },
        text: { type: 'string', description: 'Visible link/button text' },
        tabId: { type: 'number' },
      },
    },
  },
  {
    name: 'connector_type',
    description: 'Type into a field by ref or CSS selector. Password fields ask the user first.',
    inputSchema: {
      type: 'object',
      properties: {
        ref: { type: 'string' },
        selector: { type: 'string' },
        text: { type: 'string', description: 'Text to type' },
        submit: { type: 'boolean', description: 'Press Enter after typing' },
        tabId: { type: 'number' },
      },
      required: ['text'],
    },
  },
  {
    name: 'connector_select',
    description: 'Choose an option in a <select> by ref or selector.',
    inputSchema: {
      type: 'object',
      properties: { ref: { type: 'string' }, selector: { type: 'string' }, value: { type: 'string' }, tabId: { type: 'number' } },
      required: ['value'],
    },
  },
  {
    name: 'connector_scroll',
    description: 'Scroll the active tab.',
    inputSchema: { type: 'object', properties: { deltaY: { type: 'number' }, deltaX: { type: 'number' } } },
  },
  {
    name: 'connector_back',
    description: 'Go back in the active tab.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'connector_forward',
    description: 'Go forward in the active tab.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'connector_reload',
    description: 'Reload the active tab.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'connector_switch_tab',
    description: 'Activate a tab by id.',
    inputSchema: { type: 'object', properties: { tabId: { type: 'number' } }, required: ['tabId'] },
  },
  {
    name: 'connector_close_tab',
    description: 'Close a tab by id.',
    inputSchema: { type: 'object', properties: { tabId: { type: 'number' } }, required: ['tabId'] },
  },
  {
    name: 'connector_web_search',
    description: 'Search the web through Skein (DuckDuckGo keyless, Brave/Tavily when configured) and return titles, URLs and snippets.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string' }, maxResults: { type: 'number', description: '1-15, default 5' } },
      required: ['query'],
    },
  },
];

async function callTool(name, args) {
  const tool = String(name || '').replace(/^connector_/, '');
  const resp = await fetch(`http://127.0.0.1:${PORT}/tool`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ tool, args }),
    signal: AbortSignal.timeout(65_000),
  });
  if (!resp.ok) throw new Error(`Skein connector HTTP ${resp.status}`);
  const data = await resp.json();
  if (!data.ok) throw new Error(String(data.error || 'Browser action failed'));
  return data.text ? String(data.text) : JSON.stringify(data.data ?? { ok: true });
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
        serverInfo: { name: 'browser-connector', version: '1.0.0' },
      });
      break;
    case 'ping':
      reply(req.id, {});
      break;
    case 'tools/list':
      reply(req.id, { tools: TOOLS });
      break;
    case 'tools/call': {
      const name = String(req.params?.name ?? '');
      const args = req.params?.arguments && typeof req.params.arguments === 'object' ? req.params.arguments : {};
      if (!TOOLS.some((t) => t.name === name)) {
        replyError(req.id, -32601, `Unknown tool: ${name}`);
        break;
      }
      try {
        const text = await callTool(name, args);
        reply(req.id, { content: [{ type: 'text', text }] });
      } catch (err) {
        reply(req.id, {
          content: [{ type: 'text', text: `Browser connector error: ${err instanceof Error ? err.message : String(err)}` }],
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
