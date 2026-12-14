// stdio MCP "browser": controls Skein's built-in Chromium in the right dock via localhost token bridge.
import { runStdioMcpServer } from '../mcp-stdio.mjs';
import { callBrowserBridge } from './browser-core.mjs';

const invoke = (tool) => (args, ctx) => callBrowserBridge(tool, args, { signal: ctx?.signal });

runStdioMcpServer({
  name: 'browser',
  tools: [
    {
      name: 'browser_navigate',
      description:
        'Open or navigate the built-in browser panel in Skein to an http:// or https:// URL (including http://localhost / 127.0.0.1). file:// is forbidden.',
      inputSchema: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'Target http:// or https:// URL.' },
          tab: { type: 'string', description: 'Optional tab ID; defaults to the active tab.' },
        },
        required: ['url'],
      },
    },
    {
      name: 'browser_snapshot',
      description:
        'Capture numbered interactive elements (ref like e1, e2) and visible text from the current page. Refs remain stable until the next navigation.',
      inputSchema: {
        type: 'object',
        properties: {
          tab: { type: 'string', description: 'Optional tab ID.' },
        },
      },
    },
    {
      name: 'browser_read',
      description: 'Read the full visible text or Markdown representation of the current page.',
      inputSchema: {
        type: 'object',
        properties: {
          format: { type: 'string', enum: ['text', 'markdown'], description: 'Output format (default text).' },
          tab: { type: 'string', description: 'Optional tab ID.' },
        },
      },
    },
    {
      name: 'browser_click',
      description: 'Click an element on the current page by snapshot ref (e1), CSS selector, or visible text.',
      inputSchema: {
        type: 'object',
        properties: {
          ref: { type: 'string', description: 'Snapshot ref (e.g. e1).' },
          selector: { type: 'string', description: 'CSS selector.' },
          text: { type: 'string', description: 'Visible button/link text.' },
          tab: { type: 'string', description: 'Optional tab ID.' },
        },
      },
    },
    {
      name: 'browser_type',
      description: 'Type text into an input/textarea by snapshot ref or CSS selector, optionally submitting.',
      inputSchema: {
        type: 'object',
        properties: {
          ref: { type: 'string', description: 'Snapshot ref (e.g. e2).' },
          selector: { type: 'string', description: 'CSS selector.' },
          text: { type: 'string', description: 'Text to enter.' },
          submit: { type: 'boolean', description: 'Press Enter / submit the form after typing.' },
          tab: { type: 'string', description: 'Optional tab ID.' },
        },
        required: ['text'],
      },
    },
    {
      name: 'browser_press',
      description: 'Press a keyboard key or chord (e.g. Enter, Escape, Tab, ArrowDown, Ctrl+A) in the page.',
      inputSchema: {
        type: 'object',
        properties: {
          key: { type: 'string', description: 'Key or chord to send.' },
          tab: { type: 'string', description: 'Optional tab ID.' },
        },
        required: ['key'],
      },
    },
    {
      name: 'browser_scroll',
      description: 'Scroll the current page vertically or horizontally.',
      inputSchema: {
        type: 'object',
        properties: {
          delta: { type: 'number', description: 'Vertical scroll delta in pixels (positive = down).' },
          deltaY: { type: 'number', description: 'Vertical scroll delta in pixels.' },
          deltaX: { type: 'number', description: 'Horizontal scroll delta in pixels.' },
          tab: { type: 'string', description: 'Optional tab ID.' },
        },
      },
    },
    {
      name: 'browser_back',
      description: 'Go back in the current tab history.',
      inputSchema: { type: 'object', properties: { tab: { type: 'string' } } },
    },
    {
      name: 'browser_forward',
      description: 'Go forward in the current tab history.',
      inputSchema: { type: 'object', properties: { tab: { type: 'string' } } },
    },
    {
      name: 'browser_reload',
      description: 'Reload the current browser tab.',
      inputSchema: { type: 'object', properties: { tab: { type: 'string' } } },
    },
    {
      name: 'browser_screenshot',
      description: 'Take a PNG screenshot of the current page, save it to the task folder, and show it as an artifact.',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Optional filename (without path).' },
          tab: { type: 'string', description: 'Optional tab ID.' },
        },
      },
    },
    {
      name: 'browser_tabs',
      description: 'Manage built-in browser tabs (up to 5): new, list, switch, or close.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['new', 'list', 'switch', 'close'] },
          tab: { type: 'string', description: 'Target tab ID for switch or close.' },
          url: { type: 'string', description: 'Optional URL when creating a new tab.' },
        },
        required: ['action'],
      },
    },
    {
      name: 'browser_close',
      description: 'Close a specific tab (if `tab` is provided) or hide the built-in browser panel.',
      inputSchema: { type: 'object', properties: { tab: { type: 'string' } } },
    },
  ],
  handlers: {
    browser_navigate: invoke('browser_navigate'),
    browser_snapshot: invoke('browser_snapshot'),
    browser_read: invoke('browser_read'),
    browser_click: invoke('browser_click'),
    browser_type: invoke('browser_type'),
    browser_press: invoke('browser_press'),
    browser_scroll: invoke('browser_scroll'),
    browser_back: invoke('browser_back'),
    browser_forward: invoke('browser_forward'),
    browser_reload: invoke('browser_reload'),
    browser_screenshot: invoke('browser_screenshot'),
    browser_tabs: invoke('browser_tabs'),
    browser_close: invoke('browser_close'),
  },
});
