// S23: build the Skein Browser Connector extension (plain MV3 JS, no bundler).
// Usage: node scripts/build-browser-companion.mjs
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const REPO = path.resolve(import.meta.dirname, '..');
const ROOT = path.join(REPO, 'ui', 'desktop', 'resources', 'browser-companion');
const SRC = path.join(ROOT, 'extension');
const DIST = path.join(ROOT, 'dist');

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(src, dst);
    else fs.copyFileSync(src, dst);
  }
}

const manifest = JSON.parse(fs.readFileSync(path.join(SRC, 'manifest.json'), 'utf8'));
if (manifest.manifest_version !== 3) throw new Error('manifest must be MV3');
if (!manifest.key) throw new Error('manifest.key is required for a stable extension id');
const manifestText = JSON.stringify(manifest);
if (manifestText.includes('__MSG_') && !manifest.default_locale) {
  throw new Error('manifest.default_locale is required when using __MSG_ placeholders');
}
if (!fs.existsSync(path.join(SRC, manifest.background?.service_worker || ''))) {
  throw new Error('background service worker is missing');
}
for (const locale of ['en', 'ru']) {
  JSON.parse(fs.readFileSync(path.join(SRC, '_locales', locale, 'messages.json'), 'utf8'));
}
for (const script of manifest.content_scripts || []) {
  for (const file of script.js || []) {
    if (!fs.existsSync(path.join(SRC, file))) throw new Error(`missing content script: ${file}`);
  }
}

// S23.2: standalone agent tools must stay identical to the connector_* MCP schemas (minus web_search).
const mcpSource = fs.readFileSync(path.join(REPO, 'ui', 'desktop', 'resources', 'mcp-servers', 'browser-connector', 'browser-connector-mcp.mjs'), 'utf8');
const toolsStart = mcpSource.indexOf('const TOOLS = [');
const toolsEnd = mcpSource.indexOf('\n];', toolsStart);
if (toolsStart < 0 || toolsEnd < 0) throw new Error('browser-connector-mcp.mjs: TOOLS literal not found');
const mcpTools = new Function(`return ${mcpSource.slice(toolsStart + 'const TOOLS = '.length, toolsEnd + 2)}`)();
const mcpByName = new Map(mcpTools.map((t) => [t.name, t]));
const { STANDALONE_TOOLS, STANDALONE_TOOL_NAMES } = await import(pathToFileURL(path.join(SRC, 'agentTools.mjs')).href);
const EXPECTED_STANDALONE = [
  'connector_list_tabs', 'connector_read_tab', 'connector_snapshot', 'connector_extract', 'connector_console',
  'connector_network', 'connector_screenshot', 'connector_navigate', 'connector_click', 'connector_type',
  'connector_select', 'connector_scroll', 'connector_scroll_to', 'connector_hover', 'connector_double_click',
  'connector_right_click', 'connector_drag', 'connector_press_key', 'connector_wait_for', 'connector_back',
  'connector_forward', 'connector_reload', 'connector_switch_tab', 'connector_close_tab', 'connector_search_site',
];
if (JSON.stringify([...STANDALONE_TOOL_NAMES].sort()) !== JSON.stringify([...EXPECTED_STANDALONE].sort())) {
  throw new Error(`agentTools.mjs: standalone tool set drifted: ${STANDALONE_TOOL_NAMES.join(', ')}`);
}
for (const tool of STANDALONE_TOOLS) {
  const ref = mcpByName.get(tool.name);
  if (!ref) throw new Error(`agentTools.mjs: ${tool.name} is not in browser-connector-mcp.mjs`);
  if (tool.description !== ref.description) throw new Error(`agentTools.mjs: description drift for ${tool.name}`);
  if (JSON.stringify(tool.inputSchema) !== JSON.stringify(ref.inputSchema)) throw new Error(`agentTools.mjs: inputSchema drift for ${tool.name}`);
  if (/desktop|shell|file_|terminal|exec/i.test(tool.name)) throw new Error(`agentTools.mjs: non-browser tool not allowed: ${tool.name}`);
}

fs.rmSync(DIST, { recursive: true, force: true });
copyDir(SRC, DIST);
fs.writeFileSync(
  path.join(DIST, 'BUILD.json'),
  `${JSON.stringify({ name: manifest.name, version: manifest.version, builtAt: new Date().toISOString(), files: fs.readdirSync(DIST).length }, null, 2)}\n`,
  'utf8',
);
console.log(`[browser-companion] built ${path.relative(REPO, DIST)} (manifest ${manifest.version})`);
