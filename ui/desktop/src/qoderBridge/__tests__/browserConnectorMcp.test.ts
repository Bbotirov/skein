// @vitest-environment node
import { spawn } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SCRIPT = path.join(__dirname, '..', '..', '..', 'resources', 'mcp-servers', 'browser-connector', 'browser-connector-mcp.mjs');

function listTools(): Promise<Array<{ name: string; description: string; inputSchema?: Record<string, unknown> }>> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT], { env: { ...process.env, SKEIN_CONNECTOR_PORT: '1', SKEIN_CONNECTOR_TOKEN: 'test' }, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('timeout waiting for browser-connector MCP tools/list'));
    }, 8000);
    child.stdout.on('data', (chunk) => {
      out += String(chunk);
      const lines = out.split(/\r?\n/);
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const msg = JSON.parse(line) as { id?: number; result?: { tools?: unknown } };
          if (msg.id === 2 && Array.isArray(msg.result?.tools)) {
            clearTimeout(timer);
            child.kill();
            resolve(msg.result.tools as Array<{ name: string; description: string; inputSchema?: Record<string, unknown> }>);
            return;
          }
        } catch {
          // incomplete line
        }
      }
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })}\n`);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })}\n`);
  });
}

describe('S23.1 browser-connector MCP tool list', () => {
  it('exposes the AI-browser tools and snapshot modes', async () => {
    const tools = await listTools();
    const names = tools.map((t) => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'connector_list_tabs',
        'connector_read_tab',
        'connector_snapshot',
        'connector_console',
        'connector_network',
        'connector_extract',
        'connector_screenshot',
        'connector_navigate',
        'connector_click',
        'connector_hover',
        'connector_double_click',
        'connector_right_click',
        'connector_drag',
        'connector_press_key',
        'connector_scroll_to',
        'connector_wait_for',
        'connector_type',
        'connector_select',
        'connector_scroll',
        'connector_web_search',
        'connector_search_site',
      ]),
    );
    expect(new Set(names).size).toBe(names.length);
    const snapshot = tools.find((t) => t.name === 'connector_snapshot');
    const props = (snapshot?.inputSchema?.properties ?? {}) as { mode?: { enum?: string[] } };
    expect(props.mode?.enum).toEqual(['compact', 'full']);
    const consoleTool = tools.find((t) => t.name === 'connector_console');
    expect(consoleTool?.description).toMatch(/read-only/i);
    const networkTool = tools.find((t) => t.name === 'connector_network');
    expect(networkTool?.description).toMatch(/no headers or bodies/i);
  });
});
