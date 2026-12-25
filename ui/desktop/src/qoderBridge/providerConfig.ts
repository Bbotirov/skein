import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { McpServer } from '@agentclientprotocol/sdk/unstable';
import type { AppSettings, CustomModelConfig, ModelProviderConfig } from '../shared/settings';
import { normalizeContextWindow } from '../shared/models';


export const E2E_MOCK_PROVIDER_ID = 'custom_e2e_mock';
export const E2E_MOCK_MODEL = 'e2e-mock-model';
export const QODER_E2E_PROVIDER_ID = 'e2e-mock';
export const QODER_E2E_MODEL_ID = `${QODER_E2E_PROVIDER_ID}::${E2E_MOCK_MODEL}`;

export function writeUtf8NoBom(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const clean = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  fs.writeFileSync(filePath, clean, { encoding: 'utf8' });
}

/**
 * S25 reliability: tmp + rename, so a crash or power loss mid-write leaves the previous file whole.
 * Windows may refuse the rename for a moment (indexer/antivirus holding the target): retried, then
 * written in place as the last resort so the data is never lost.
 */
export function writeUtf8NoBomAtomic(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const clean = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  const tmp = `${filePath}.${process.pid}.${Date.now().toString(36)}.${process.hrtime.bigint().toString(36)}.tmp`;
  fs.writeFileSync(tmp, clean, { encoding: 'utf8' });
  for (let attempt = 0; ; attempt += 1) {
    try {
      fs.renameSync(tmp, filePath);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      // Never busy-wait on the Electron main thread: one immediate retry, then in-place write.
      if ((code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') && attempt < 1) {
        continue;
      }
      fs.writeFileSync(filePath, clean, { encoding: 'utf8' });
      try { fs.rmSync(tmp, { force: true }); } catch { /* best-effort temp cleanup */ }
      return;
    }
  }
}

export function resolveGooseEndpoint(
  rawBaseUrl: string,
  protocol: 'openai' | 'anthropic' | 'openai-responses',
): { baseUrl: string; basePath?: string } {
  const normalized = rawBaseUrl.trim().replace(/\/+$/, '');
  if (protocol === 'anthropic') {
    return {
      baseUrl: normalized.replace(/\/v1$/i, '') || normalized,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return { baseUrl: normalized };
  }

  const trimmedPath = parsed.pathname.replace(/^\/+|\/+$/g, '');
  const basePath = trimmedPath.endsWith('chat/completions')
    ? trimmedPath
    : trimmedPath
      ? `${trimmedPath}/chat/completions`
      : 'v1/chat/completions';

  return {
    baseUrl: `${parsed.origin}${parsed.search}`,
    basePath,
  };
}

export function resolveResourcePath(...segments: string[]): string {
  const bundled = process.resourcesPath ? [path.join(process.resourcesPath, ...segments)] : [];
  // A packaged app reads its own resources first; the cwd fallbacks only serve dev runs, and in a packaged
  // app started from a source checkout they would pick up that checkout's files.
  const packaged = __dirname.includes('app.asar');
  const candidates = [
    ...(packaged ? bundled : []),
    path.resolve(__dirname, '..', '..', 'resources', ...segments),
    path.resolve(process.cwd(), 'resources', ...segments),
    path.resolve(process.cwd(), 'ui', 'desktop', 'resources', ...segments),
    ...(packaged ? [] : bundled),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0];
}

interface McpLaunch {
  cmd: string;
  args: string[];
  envs?: Record<string, string>;
}

let nodeOnPathCache: boolean | undefined;
/** Whether a system Node.js is on PATH. A clean Windows has none; Skein then runs its own MCP scripts with itself. */
export function hasNodeOnPath(): boolean {
  if (nodeOnPathCache !== undefined) return nodeOnPathCache;
  try {
    execFileSync(process.platform === 'win32' ? 'where' : 'which', ['node'], { stdio: 'ignore', windowsHide: true, timeout: 4000 });
    nodeOnPathCache = true;
  } catch {
    nodeOnPathCache = false;
  }
  return nodeOnPathCache;
}

function resolveBundledMcpLaunch(filename: string, nodeAvailable = hasNodeOnPath()): McpLaunch {
  const scriptPath = resolveResourcePath('mcp-servers', filename).replace(/\\/g, '/');
  if (nodeAvailable || !process.versions.electron) return { cmd: 'node', args: [scriptPath] };
  // Packaged Skein keeps the RunAsNode fuse on for exactly this: the Electron binary runs the .mjs as Node.
  return { cmd: process.execPath.replace(/\\/g, '/'), args: [scriptPath], envs: { ELECTRON_RUN_AS_NODE: '1' } };
}

function yamlEnvs(launch: McpLaunch): string[] {
  const entries = Object.entries(launch.envs ?? {});
  if (!entries.length) return ['    envs: {}'];
  return ['    envs:', ...entries.map(([k, v]) => `      ${k}: ${formatYamlQuoted(v)}`)];
}

function resolveNpmMcpLaunch(
  relParts: string[],
  fallbackPkg: string,
): { cmd: string; args: string[] } {
  const roots = [
    process.env.APPDATA ? path.join(process.env.APPDATA, 'npm', 'node_modules') : '',
    path.join(os.homedir(), 'AppData', 'Roaming', 'npm', 'node_modules'),
  ].filter(Boolean);

  for (const root of roots) {
    const candidate = path.join(root, ...relParts);
    if (fs.existsSync(candidate)) {
      return { cmd: 'node', args: [candidate.replace(/\\/g, '/')] };
    }
  }
  return { cmd: 'npx', args: ['-y', fallbackPkg] };
}

function formatYamlQuoted(value: string): string {
  return JSON.stringify(value);
}

const COMPUTER_CONTROLLER_MIGRATION_FLAG = '.skein-computercontroller-default';

/**
 * S16-3 turned the builtin computercontroller on by default. Isolated configs created earlier get it
 * enabled exactly once; a later manual "off" in Connectors is respected because the flag stays.
 */
export function enableComputerControllerOnce(configDir: string, configPath: string): boolean {
  const flag = path.join(configDir, COMPUTER_CONTROLLER_MIGRATION_FLAG);
  if (fs.existsSync(flag)) return false;
  const yaml = fs.readFileSync(configPath, 'utf8');
  const next = yaml.replace(/(\r?\n {2}computercontroller:\r?\n {4}enabled: )false\b/, '$1true');
  if (next !== yaml) writeUtf8NoBom(configPath, next);
  writeUtf8NoBom(flag, `${new Date().toISOString()}\n`);
  return next !== yaml;
}

const SUMMON_MIGRATION_FLAG = '.skein-summon-default';

const SUMMON_CONFIG_LINES = [
  '  summon:',
  '    enabled: true',
  '    type: platform',
  '    name: summon',
  '    display_name: Summon',
  '    description: Load knowledge and delegate tasks to subagents.',
];

/**
 * Goose 1.62 loads the platform `summon` extension (unprefixed `delegate` / `load`) even when the
 * config does not list it. S16-3.1 writes it explicitly so Connectors can show and toggle it; older
 * isolated configs get the entry exactly once, and a later manual "off" is respected.
 */
export function addSummonExtensionOnce(configDir: string, configPath: string): boolean {
  const flag = path.join(configDir, SUMMON_MIGRATION_FLAG);
  if (fs.existsSync(flag)) return false;
  const yaml = fs.readFileSync(configPath, 'utf8');
  let next = yaml;
  if (!/\r?\n {2}summon:\r?\n/.test(yaml) && /(^|\n)extensions:\r?\n/.test(yaml)) {
    next = yaml.replace(/(^|\n)(extensions:\r?\n)/, `$1$2${SUMMON_CONFIG_LINES.join('\n')}\n`);
    writeUtf8NoBom(configPath, next);
  }
  writeUtf8NoBom(flag, `${new Date().toISOString()}\n`);
  return next !== yaml;
}

/**
 * S25-K: sets `timeout:` of every extension in the isolated config.yaml (Settings → Task runtime →
 * Tool timeout). goose reads it when it opens a session, so new tasks get the new value.
 * Returns true when the file changed.
 */
export function applyExtensionTimeouts(configPath: string, seconds: number): boolean {
  const sec = Math.max(30, Math.min(86400, Math.round(seconds)));
  let yaml: string;
  try {
    yaml = fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, '');
  } catch {
    return false;
  }
  const next = yaml.replace(/^( {4}timeout:)(?: *(?:\d+|null))? *$/gm, `$1 ${sec}`);
  if (next === yaml) return false;
  writeUtf8NoBom(configPath, next);
  return true;
}

/**
 * S25: env names that stay as plain `envs:` in config.yaml (paths, runtime switches, Skein's own settings).
 * Every other env value of an MCP server is a secret: it goes to the vault and config.yaml keeps only its name in `env_keys`.
 * These are also never injected into goose serve's own environment, where they would change goose itself.
 */
const PLAIN_ENV_RE = /^(PATH|PATHEXT|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMDATA|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|TEMP|TMP|ELECTRON_RUN_AS_NODE|NODE_OPTIONS|NODE_PATH|GOOSE_[A-Z0-9_]*)$|^SKEIN_/i;
export function isSecretEnvName(name: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !PLAIN_ENV_RE.test(name);
}

interface YamlExtBlock {
  name: string;
  start: number;
  end: number;
}

function extensionBlocks(lines: string[]): YamlExtBlock[] {
  const top = lines.findIndex((l) => /^extensions:\s*$/.test(l));
  if (top < 0) return [];
  const blocks: YamlExtBlock[] = [];
  let i = top + 1;
  while (i < lines.length && (lines[i].startsWith(' ') || lines[i].trim() === '')) {
    const m = /^ {2}([^\s#][^:]*):\s*$/.exec(lines[i]);
    if (m) {
      let end = i + 1;
      while (end < lines.length && (/^ {4}/.test(lines[end]) || lines[end].trim() === '')) end += 1;
      blocks.push({ name: m[1].replace(/^["']|["']$/g, ''), start: i, end });
      i = end;
    } else i += 1;
  }
  return blocks;
}

function parseYamlScalar(raw: string): string {
  const v = raw.trim();
  if (v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
  if (v.startsWith('"') && v.endsWith('"')) {
    try {
      return JSON.parse(v) as string;
    } catch {
      return v.slice(1, -1);
    }
  }
  return v;
}

interface ExtEnv {
  envs: Array<[string, string]>;
  envKeys: string[];
}

/** Reads `envs:` / `env_keys:` of one extension block and returns the block without them. */
function splitEnvLines(block: string[]): { rest: string[]; env: ExtEnv; at: number } {
  const rest: string[] = [];
  const env: ExtEnv = { envs: [], envKeys: [] };
  let at = -1;
  for (let i = 0; i < block.length; i += 1) {
    const line = block[i];
    const head = /^ {4}(envs|env_keys):\s*(.*)$/.exec(line);
    if (!head) {
      rest.push(line);
      continue;
    }
    if (at < 0) at = rest.length;
    const inline = head[2].trim();
    if (inline.startsWith('[') && inline.endsWith(']') && head[1] === 'env_keys') {
      env.envKeys.push(...inline.slice(1, -1).split(',').map(parseYamlScalar).filter(Boolean));
    }
    // serde_yaml (goose) writes list items at the key's indent (`    - NAME`), Skein writes them indented.
    while (i + 1 < block.length && (/^ {6}/.test(block[i + 1]) || (head[1] === 'env_keys' && /^ {4}- /.test(block[i + 1])))) {
      i += 1;
      const item = block[i].trim();
      if (head[1] === 'env_keys') {
        if (item.startsWith('- ')) env.envKeys.push(parseYamlScalar(item.slice(2)));
      } else {
        const kv = /^("(?:[^"\\]|\\.)*"|'[^']*'|[^:]+):\s?(.*)$/.exec(item);
        if (kv) env.envs.push([parseYamlScalar(kv[1]), parseYamlScalar(kv[2])]);
      }
    }
  }
  return { rest, env, at: at < 0 ? rest.length : at };
}

function envLines(env: ExtEnv): string[] {
  const keys = [...new Set(env.envKeys)];
  return [
    ...(env.envs.length ? ['    envs:', ...env.envs.map(([k, v]) => `      ${k}: ${formatYamlQuoted(v)}`)] : ['    envs: {}']),
    ...(keys.length ? ['    env_keys:', ...keys.map((k) => `      - ${k}`)] : ['    env_keys: []']),
  ];
}

function rewriteExtensionEnv(configPath: string, edit: (name: string, env: ExtEnv) => ExtEnv | null): boolean {
  let yaml: string;
  try {
    yaml = fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, '');
  } catch {
    return false;
  }
  const lines = yaml.split(/\r?\n/);
  let changed = false;
  for (const block of extensionBlocks(lines).reverse()) {
    const body = lines.slice(block.start + 1, block.end);
    if (!body.some((l) => /^ {4}type: *(stdio|"stdio")\s*$/.test(l))) continue;
    const { rest, env, at } = splitEnvLines(body);
    const next = edit(block.name, env);
    if (!next) continue;
    const before = JSON.stringify(env);
    if (JSON.stringify({ envs: next.envs, envKeys: [...new Set(next.envKeys)] }) === before) continue;
    rest.splice(at, 0, ...envLines(next));
    lines.splice(block.start + 1, block.end - block.start - 1, ...rest);
    changed = true;
  }
  if (changed) writeUtf8NoBom(configPath, lines.join('\n'));
  return changed;
}

/**
 * S25: moves plain-text secrets out of config.yaml. Every stdio extension env value whose name is a
 * secret (see isSecretEnvName) is handed to `store` (the vault) and replaced by its name in `env_keys`;
 * goose then reads the value from its own environment, which Skein fills from the vault at spawn.
 * Returns the names moved.
 */
export function moveExtensionEnvSecrets(configPath: string, store: (name: string, value: string) => void): string[] {
  const moved: string[] = [];
  rewriteExtensionEnv(configPath, (_ext, env) => {
    const secret = env.envs.filter(([k, v]) => isSecretEnvName(k) && v.trim());
    if (!secret.length) return null;
    for (const [k, v] of secret) {
      store(k, v);
      moved.push(k);
    }
    return {
      envs: env.envs.filter(([k]) => !secret.some(([s]) => s === k)),
      envKeys: [...env.envKeys, ...secret.map(([k]) => k)],
    };
  });
  return moved;
}

/**
 * S25: goose keeps `env` values of extensions added over ACP (and OAuth tokens) in its secrets file, which is plain
 * text with GOOSE_DISABLE_KEYRING=1. Secret-named entries move to the vault; goose finds them in its environment first.
 */
export function moveGooseSecretsFile(secretsPath: string, store: (name: string, value: string) => void): string[] {
  let text: string;
  try {
    text = fs.readFileSync(secretsPath, 'utf8').replace(/^\uFEFF/, '');
  } catch {
    return [];
  }
  const moved: string[] = [];
  const keep: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*):\s*(.*)$/.exec(line);
    const value = m ? parseYamlScalar(m[2]) : '';
    if (m && isSecretEnvName(m[1]) && value && !value.startsWith('{') && !value.startsWith('[')) {
      store(m[1], value);
      moved.push(m[1]);
    } else keep.push(line);
  }
  if (!moved.length) return [];
  const rest = keep.join('\n').trim();
  writeUtf8NoBom(secretsPath, rest ? `${rest}\n` : '{}\n');
  return moved;
}

/** S25: sets the plain envs and env_keys of one stdio extension (web-search provider + which vault keys it gets). */
export function setExtensionEnv(configPath: string, extName: string, plain: Record<string, string>, envKeys: string[]): boolean {
  return rewriteExtensionEnv(configPath, (name, env) => {
    if (name !== extName) return null;
    const keep = env.envs.filter(([k]) => k === 'ELECTRON_RUN_AS_NODE');
    return { envs: [...keep, ...Object.entries(plain)], envKeys };
  });
}

/** env_keys of every stdio extension, by extension name. */
export function readExtensionEnvKeys(configPath: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  rewriteExtensionEnv(configPath, (name, env) => {
    out[name] = env.envKeys;
    return null;
  });
  return out;
}

export function buildDefaultConfigYaml(nodeAvailable = hasNodeOnPath()): string {
  const webSearch = resolveBundledMcpLaunch('web-search-mcp.mjs', nodeAvailable);
  const fetchMcp = resolveBundledMcpLaunch('fetch-mcp.mjs', nodeAvailable);
  const playwright = resolveNpmMcpLaunch(['@playwright', 'mcp', 'cli.js'], '@playwright/mcp@latest');
  const context7 = resolveNpmMcpLaunch(
    ['@upstash', 'context7-mcp', 'dist', 'index.js'],
    '@upstash/context7-mcp',
  );

  return [
    'GOOSE_MODE: approve',
    'extensions:',
    '  developer:',
    '    enabled: true',
    '    type: builtin',
    '    name: developer',
    '    display_name: Developer',
    '    description: General development tools useful for software engineering.',
    '    timeout: 300',
    '  memory:',
    '    enabled: true',
    '    type: builtin',
    '    name: memory',
    '    display_name: Memory',
    '    description: Teach goose your preferences and project context as you go.',
    '    timeout: 300',
    '  todo:',
    '    enabled: true',
    '    type: platform',
    '    name: todo',
    '    display_name: Todo',
    '    description: Enable a todo list for goose so it can keep track of what it is doing.',
    ...SUMMON_CONFIG_LINES,
    '  computercontroller:',
    '    enabled: true',
    '    type: builtin',
    '    name: computercontroller',
    '    display_name: Computer Controller',
    '    description: General computer control tools.',
    '    timeout: 300',
    '  autovisualiser:',
    '    enabled: false',
    '    type: builtin',
    '    name: autovisualiser',
    '    display_name: Auto Visualiser',
    '    description: Automatically see your data with UI generation.',
    '    timeout: 300',
    '  tutorial:',
    '    enabled: false',
    '    type: builtin',
    '    name: tutorial',
    '    display_name: Tutorial',
    '    description: Access interactive tutorials and guides.',
    '  web-search:',
    '    enabled: true',
    '    type: stdio',
    '    name: web-search',
    '    display_name: Web Search',
    '    description: Search the web (DuckDuckGo keyless; optional Brave/Tavily via env).',
    `    cmd: ${formatYamlQuoted(webSearch.cmd)}`,
    '    args:',
    ...webSearch.args.map((a) => `      - ${formatYamlQuoted(a)}`),
    ...yamlEnvs(webSearch),
    '    env_keys: []',
    '    timeout: 300',
    '  fetch:',
    '    enabled: true',
    '    type: stdio',
    '    name: fetch',
    '    display_name: Fetch',
    '    description: Fetch and extract readable text from HTTP/HTTPS web pages.',
    `    cmd: ${formatYamlQuoted(fetchMcp.cmd)}`,
    '    args:',
    ...fetchMcp.args.map((a) => `      - ${formatYamlQuoted(a)}`),
    ...yamlEnvs(fetchMcp),
    '    env_keys: []',
    '    timeout: 300',
    '  playwright:',
    `    enabled: ${nodeAvailable}`,
    '    type: stdio',
    '    name: playwright',
    '    display_name: Playwright',
    '    description: Browser automation via Playwright MCP.',
    `    cmd: ${formatYamlQuoted(playwright.cmd)}`,
    '    args:',
    ...playwright.args.map((a) => `      - ${formatYamlQuoted(a)}`),
    '    envs: {}',
    '    env_keys: []',
    '    timeout: 300',
    '  context7:',
    `    enabled: ${nodeAvailable}`,
    '    type: stdio',
    '    name: context7',
    '    display_name: Context7',
    '    description: Up-to-date library and framework documentation.',
    `    cmd: ${formatYamlQuoted(context7.cmd)}`,
    '    args:',
    ...context7.args.map((a) => `      - ${formatYamlQuoted(a)}`),
    '    envs: {}',
    '    env_keys: []',
    '    timeout: 300',
    '',
  ].join('\n');
}

export function toSafeProviderSlug(providerId: string): string {
  const base = providerId
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_')
    .toUpperCase();
  const safe = base || 'PROVIDER';
  return /^\d/.test(safe) ? `P_${safe}` : safe;
}

export function toGooseCustomProviderName(providerId: string): string {
  if (providerId === QODER_E2E_PROVIDER_ID || providerId === E2E_MOCK_PROVIDER_ID) {
    return E2E_MOCK_PROVIDER_ID;
  }
  if (providerId.startsWith('custom_')) {
    return providerId;
  }
  return `custom_qoder_${toSafeProviderSlug(providerId).toLowerCase()}`;
}

export function ensureIsolatedGooseProviders(gooseRoot?: string): {
  defaultProvider?: string;
  defaultModel?: string;
  defaultCwd?: string;
} {
  if (!gooseRoot || !gooseRoot.trim()) {
    return {};
  }

  const root = path.resolve(gooseRoot.trim());
  const configDir = path.join(root, 'config');
  const customProvidersDir = path.join(configDir, 'custom_providers');
  const dataDir = path.join(root, 'data');
  const stateDir = path.join(root, 'state');
  const defaultCwd = path.join(root, 'default-cwd');

  for (const dir of [root, configDir, customProvidersDir, dataDir, stateDir, defaultCwd]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const configPath = path.join(configDir, 'config.yaml');
  if (!fs.existsSync(configPath)) {
    writeUtf8NoBom(configPath, buildDefaultConfigYaml());
    writeUtf8NoBom(path.join(configDir, SUMMON_MIGRATION_FLAG), `${new Date().toISOString()}\n`);
  } else {
    enableComputerControllerOnce(configDir, configPath);
    addSummonExtensionOnce(configDir, configPath);
  }

  let defaultProvider: string | undefined;
  let defaultModel: string | undefined;

  const mockUrl = process.env.QODER_E2E_MOCK_URL?.trim();
  if (mockUrl) {
    const endpoint = resolveGooseEndpoint(mockUrl, 'openai');
    const mockPayload = {
      name: E2E_MOCK_PROVIDER_ID,
      engine: 'openai',
      display_name: 'E2E Mock OpenAI',
      description: 'Local OpenAI-compatible mock server for E2E verification',
      api_key_env: '',
      base_url: endpoint.baseUrl,
      ...(endpoint.basePath ? { base_path: endpoint.basePath } : {}),
      models: [{ name: E2E_MOCK_MODEL, context_limit: 128000, reasoning: true, supports_vision: true }],
      supports_streaming: true,
      requires_auth: false,
      dynamic_models: false,
    };
    writeUtf8NoBom(
      path.join(customProvidersDir, `${E2E_MOCK_PROVIDER_ID}.json`),
      `${JSON.stringify(mockPayload, null, 2)}\n`,
    );
    defaultProvider = E2E_MOCK_PROVIDER_ID;
    defaultModel = E2E_MOCK_MODEL;
  }

  return { defaultProvider, defaultModel, defaultCwd };
}

/**
 * goose's view of a user-added model: an OpenAI-compatible provider whose URL is Skein's loopback
 * proxy. The file carries no key and no api_key_env; the proxy adds the key from the vault.
 */
export function writeProxiedProviderFile(
  gooseRoot: string,
  provider: ModelProviderConfig,
  customModels: CustomModelConfig[],
  endpoint: { apiUrl: string; basePath: string },
): { gooseProviderName: string; filePath: string; engine: 'openai' | 'anthropic'; apiUrl: string; basePath: string | null } {
  const customProvidersDir = path.join(path.resolve(gooseRoot), 'config', 'custom_providers');
  fs.mkdirSync(customProvidersDir, { recursive: true });
  const gooseProviderName = toGooseCustomProviderName(provider.id);
  const matching = customModels.filter((cm) => cm.providerId === provider.id);
  const modelNames = Array.from(
    new Set([...provider.models, ...matching.map((cm) => cm.model)].map((s) => s.trim()).filter(Boolean)),
  );
  const models = modelNames.map((name) => {
    const cm = matching.find((m) => m.model === name);
    return {
      name,
      // S20-I: the window set in Add model / Manage Models; goose compacts at 80% of it.
      context_limit: normalizeContextWindow(cm?.contextWindow),
      reasoning: cm ? cm.capabilities.includes('thinking') : false,
      supports_vision: cm ? cm.capabilities.includes('vision') : false,
    };
  });

  // goose's anthropic engine posts `v1/messages` below base_url, so the proxy prefix goes there.
  const anthropic = provider.protocol === 'anthropic';
  const location = anthropic
    ? { base_url: `${endpoint.apiUrl}/${endpoint.basePath.replace(/\/v1\/messages$/, '')}` }
    : { base_url: endpoint.apiUrl, base_path: endpoint.basePath };
  const payload = {
    name: gooseProviderName,
    engine: anthropic ? 'anthropic' : 'openai',
    display_name: provider.label?.trim() || provider.id,
    description: 'Added in Skein; requests go through the Skein key proxy',
    api_key_env: '',
    ...location,
    models,
    supports_streaming: true,
    requires_auth: false,
    dynamic_models: false,
  };

  const filePath = path.join(customProvidersDir, `${gooseProviderName}.json`);
  writeUtf8NoBom(filePath, `${JSON.stringify(payload, null, 2)}\n`);
  return {
    gooseProviderName,
    filePath,
    engine: payload.engine === 'anthropic' ? 'anthropic' : 'openai',
    apiUrl: location.base_url,
    basePath: ('base_path' in location ? location.base_path : undefined) ?? null,
  };
}

/**
 * Sets (or clears) the top-level GOOSE_PROVIDER / GOOSE_MODEL in an isolated goose config.yaml.
 * goose re-reads the file when it opens a session, so this works while goose serve runs.
 */
export function setGooseDefaultModelInConfig(configPath: string, provider?: string, model?: string): void {
  let lines: string[];
  try {
    lines = fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/);
  } catch {
    lines = [];
  }
  const kept = lines.filter((l) => !/^GOOSE_(PROVIDER|MODEL)\s*:/.test(l));
  const head = provider && model ? [`GOOSE_PROVIDER: ${formatYamlQuoted(provider)}`, `GOOSE_MODEL: ${formatYamlQuoted(model)}`] : [];
  const body = [...head, ...kept].join('\n');
  writeUtf8NoBom(configPath, body.endsWith('\n') ? body : `${body}\n`);
}

export function resolveProviderAndModel(
  modelId: string | null | undefined,
  settings: AppSettings,
): { providerId: string; modelName: string } | null {
  const clean = String(modelId ?? '').trim() || String(settings.model.defaultModelId || '').trim();
  if (!clean) return null;
  if (clean.startsWith('goose::')) {
    const rest = clean.slice('goose::'.length);
    const sep = rest.indexOf('::');
    if (sep > 0) {
      return {
        providerId: rest.slice(0, sep),
        modelName: rest.slice(sep + 2),
      };
    }
  }

  const cm = settings.model.customModels.find((m) => m.id === clean);
  if (cm) {
    return {
      providerId: toGooseCustomProviderName(cm.providerId),
      modelName: cm.model,
    };
  }

  if (clean.includes('::')) {
    const [provId, ...rest] = clean.split('::');
    const modelName = rest.join('::');
    if (provId && modelName) {
      return {
        providerId: toGooseCustomProviderName(provId),
        modelName,
      };
    }
  }

  if (process.env.QODER_E2E_MOCK_URL?.trim()) {
    return { providerId: E2E_MOCK_PROVIDER_ID, modelName: E2E_MOCK_MODEL };
  }

  return null;
}

export function parseE2eMcpServers(): McpServer[] {
  const raw = process.env.QODER_E2E_MCP_SERVERS?.trim();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const result: McpServer[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      if (typeof obj.name !== 'string' || !obj.name.trim()) continue;
      if (typeof obj.command === 'string' && obj.command.trim()) {
        result.push({
          name: obj.name.trim(),
          command: obj.command.trim(),
          args: Array.isArray(obj.args) ? obj.args.map(String) : [],
          env:
            obj.env && typeof obj.env === 'object'
              ? Object.entries(obj.env as Record<string, unknown>).map(([name, value]) => ({
                  name,
                  value: String(value ?? ''),
                }))
              : [],
        });
      } else if (typeof obj.url === 'string' && obj.url.trim()) {
        result.push({
          type: 'http',
          name: obj.name.trim(),
          url: obj.url.trim(),
          headers: [],
        });
      }
    }
    return result;
  } catch {
    return [];
  }
}

export function hashForRedaction(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex').slice(0, 12);
}
