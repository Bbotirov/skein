import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  PLUGIN_COMMAND_RE,
  PLUGIN_ID_RE,
  pluginMcpName,
  pluginSkillSlug,
  type PluginCommand,
  type PluginEntrypoint,
  type PluginInfo,
  type PluginManifest,
  type PluginMcpAppConfig,
  type PluginsSnapshot,
  type PluginUiResource,
  type PluginValidationIssue,
} from '../shared/plugins';
import { buildBridgeBootstrapScript } from '../shared/mcpAppBridge';
import { writeUtf8NoBom } from './providerConfig';

export const REGISTRY_FILE = 'installed_plugins.json';
export const SETTINGS_FILE = 'settings.json';
const MIRROR_PREFIX = 'skein-plugin-';
const SECRET_ENV_RE = /(KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH)/i;

export interface RegistryEntry {
  path: string;
  installedAt: string;
  source: 'local' | 'created';
}

export interface PluginStdioServer {
  name: string;
  command: string;
  args: string[];
  env: Array<{ name: string; value: string }>;
}

function readJson(file: string): unknown {
  try {
    let raw = fs.readFileSync(file, 'utf8');
    if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** `rel` resolved inside `root`, or null when it escapes it. */
function insideDir(root: string, rel: string): string | null {
  const abs = path.resolve(root, rel);
  const back = path.relative(path.resolve(root), abs);
  if (back.startsWith('..') || path.isAbsolute(back)) return null;
  return abs;
}

/**
 * Lenient reader: the agent may write `plugins` as an object keyed by id, an array of ids or an array of
 * `{ id | name, path }`. Everything is normalized to `{ [id]: RegistryEntry }`.
 */
export function normalizeRegistry(raw: unknown, pluginsDir: string): Record<string, RegistryEntry> {
  const out: Record<string, RegistryEntry> = {};
  const list = isPlainObject(raw) ? raw.plugins : undefined;
  const add = (id: unknown, entry?: Record<string, unknown>) => {
    if (typeof id !== 'string' || !PLUGIN_ID_RE.test(id)) return;
    out[id] = {
      path: typeof entry?.path === 'string' && entry.path.trim() ? entry.path : path.join(pluginsDir, id),
      installedAt: typeof entry?.installedAt === 'string' ? entry.installedAt : new Date(0).toISOString(),
      source: entry?.source === 'created' ? 'created' : 'local',
    };
  };
  if (Array.isArray(list)) {
    for (const item of list) {
      if (typeof item === 'string') add(item);
      else if (isPlainObject(item)) add(item.id ?? item.name, item);
    }
  } else if (isPlainObject(list)) {
    for (const [id, entry] of Object.entries(list)) add(id, isPlainObject(entry) ? entry : undefined);
  }
  return out;
}

/** `enabledPlugins` as a map (`{ id: true }`) or an array of ids. */
export function normalizeEnabled(raw: unknown): Set<string> {
  const out = new Set<string>();
  const val = isPlainObject(raw) ? raw.enabledPlugins : undefined;
  if (Array.isArray(val)) {
    for (const v of val) if (typeof v === 'string') out.add(v);
  } else if (isPlainObject(val)) {
    for (const [k, v] of Object.entries(val)) if (v === true) out.add(k);
  }
  return out;
}

export function discoverSkills(dir: string): string[] {
  const root = path.join(dir, 'skills');
  try {
    return fs
      .readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory() && fs.existsSync(path.join(root, d.name, 'SKILL.md')))
      .map((d) => d.name)
      .sort();
  } catch {
    return [];
  }
}

export interface ValidationResult {
  manifest: PluginManifest | null;
  issues: PluginValidationIssue[];
  skills: string[];
  commands: PluginCommand[];
  entrypoints: PluginEntrypoint[];
  hooksFile?: string;
  uiPath?: string;
  allowedTools: string[];
  uiResources: Array<PluginUiResource & { absPath: string }>;
}

const TOOL_NAME_RE = /^[a-zA-Z0-9_.-]{1,64}$/;
const RESOURCE_ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;

export function validatePluginDir(dir: string, expectedId: string): ValidationResult {
  const issues: PluginValidationIssue[] = [];
  const err = (field: string, message: string): void => {
    issues.push({ level: 'error', field, message });
  };
  const warn = (field: string, message: string): void => {
    issues.push({ level: 'warning', field, message });
  };
  const empty: ValidationResult = {
    manifest: null,
    issues,
    skills: [],
    commands: [],
    entrypoints: [],
    allowedTools: [],
    uiResources: [],
  };

  if (!PLUGIN_ID_RE.test(expectedId)) {
    err('id', `Folder name "${expectedId}" is not a valid plugin id (lowercase letters, digits and "-", 2–48 chars).`);
  }
  const manifestPath = path.join(dir, 'plugin.json');
  if (!fs.existsSync(manifestPath)) {
    err('plugin.json', 'plugin.json is missing in the plugin folder.');
    return empty;
  }
  const raw = readJson(manifestPath);
  if (!isPlainObject(raw)) {
    err('plugin.json', 'plugin.json is not a valid JSON object.');
    return empty;
  }

  const name = raw.name;
  if (typeof name !== 'string' || !name.trim()) err('name', '"name" is required.');
  else if (name !== expectedId) err('name', `"name" must equal the folder name "${expectedId}" (got "${name}").`);
  const version = raw.version;
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+([-+][\w.-]+)?$/.test(version)) {
    err('version', '"version" must be a semver string like "1.0.0".');
  }
  const description = raw.description;
  if (typeof description !== 'string' || !description.trim()) err('description', '"description" is required.');

  let uiPath: string | undefined;
  if (raw.ui !== undefined) {
    if (typeof raw.ui !== 'string' || !raw.ui.trim()) err('ui', '"ui" must be a relative path such as "ui/index.html".');
    else {
      const abs = insideDir(dir, raw.ui);
      if (!abs) err('ui', '"ui" must stay inside the plugin folder.');
      else if (!fs.existsSync(abs)) err('ui', `UI file not found: ${raw.ui}`);
      else if (!/\.html?$/i.test(abs)) err('ui', '"ui" must point to an .html file.');
      else uiPath = abs;
    }
  }

  const entrypoints: PluginEntrypoint[] = [];
  if (raw.entrypoints !== undefined) {
    if (!Array.isArray(raw.entrypoints)) err('entrypoints', '"entrypoints" must be an array.');
    else {
      raw.entrypoints.forEach((ep, i): void => {
        const f = `entrypoints[${i}]`;
        if (!isPlainObject(ep)) return err(f, 'must be an object.');
        if (ep.kind !== 'global' && ep.kind !== 'chat') return err(`${f}.kind`, 'must be "global" or "chat".');
        if (typeof ep.label !== 'string' || !ep.label.trim()) return err(`${f}.label`, 'is required.');
        if (ep.action !== 'open-ui' && ep.action !== 'prompt') return err(`${f}.action`, 'must be "open-ui" or "prompt".');
        if (ep.action === 'open-ui' && !uiPath) return err(`${f}.action`, '"open-ui" needs a valid "ui" file.');
        if (ep.action === 'prompt' && (typeof ep.prompt !== 'string' || !ep.prompt.trim())) {
          return err(`${f}.prompt`, '"prompt" is required for action "prompt".');
        }
        entrypoints.push({
          kind: ep.kind,
          label: ep.label.trim(),
          action: ep.action,
          ...(typeof ep.prompt === 'string' ? { prompt: ep.prompt } : {}),
          ...(typeof ep.description === 'string' ? { description: ep.description } : {}),
        });
      });
    }
  }

  const discovered = discoverSkills(dir);
  let skills = discovered;
  if (raw.skills !== undefined) {
    if (!Array.isArray(raw.skills) || raw.skills.some((s) => typeof s !== 'string')) {
      err('skills', '"skills" must be an array of skill folder names under skills/.');
      skills = [];
    } else {
      skills = [];
      for (const s of raw.skills as string[]) {
        const slug = s.replace(/^skills[\\/]/, '').replace(/[\\/]+$/, '');
        if (!PLUGIN_COMMAND_RE.test(slug)) err('skills', `Skill name "${s}" must be lowercase letters, digits and "-".`);
        else if (!discovered.includes(slug)) err('skills', `skills/${slug}/SKILL.md not found.`);
        else skills.push(slug);
      }
    }
  }
  for (const s of skills) {
    const md = fs.readFileSync(path.join(dir, 'skills', s, 'SKILL.md'), 'utf8');
    if (!/^\uFEFF?---\s*[\r\n]/.test(md)) warn(`skills/${s}`, 'SKILL.md has no YAML front matter (name, description).');
  }

  const commands: PluginCommand[] = [];
  if (raw.commands !== undefined) {
    if (!Array.isArray(raw.commands)) err('commands', '"commands" must be an array.');
    else {
      raw.commands.forEach((c, i): void => {
        const f = `commands[${i}]`;
        if (!isPlainObject(c)) return err(f, 'must be an object.');
        if (typeof c.name !== 'string' || !PLUGIN_COMMAND_RE.test(c.name)) return err(`${f}.name`, 'must be lowercase letters, digits and "-".');
        if (typeof c.prompt !== 'string' || !c.prompt.trim()) return err(`${f}.prompt`, 'is required.');
        commands.push({ name: c.name, prompt: c.prompt, ...(typeof c.description === 'string' ? { description: c.description } : {}) });
      });
    }
  }

  let hooksFile: string | undefined;
  const hooksRel =
    raw.hooks !== undefined ? raw.hooks : fs.existsSync(path.join(dir, 'hooks', 'hooks.json')) ? 'hooks/hooks.json' : undefined;
  if (hooksRel !== undefined) {
    if (typeof hooksRel !== 'string') err('hooks', '"hooks" must be a relative path such as "hooks/hooks.json".');
    else {
      const abs = insideDir(dir, hooksRel);
      if (!abs) err('hooks', '"hooks" must stay inside the plugin folder.');
      else if (path.relative(dir, abs).split(path.sep).join('/') !== 'hooks/hooks.json') {
        err('hooks', 'Goose reads hooks only from hooks/hooks.json.');
      } else if (!fs.existsSync(abs)) err('hooks', 'hooks/hooks.json not found.');
      else {
        const hj = readJson(abs);
        if (!isPlainObject(hj) || !isPlainObject(hj.hooks)) err('hooks', 'hooks/hooks.json must be {"hooks": {"<Event>": [...]}}.');
        else hooksFile = abs;
      }
    }
  }

  if (raw.mcp !== undefined) {
    const m = raw.mcp;
    if (!isPlainObject(m)) err('mcp', '"mcp" must be an object {command, args, env}.');
    else {
      if (typeof m.command !== 'string' || !m.command.trim()) err('mcp.command', 'is required.');
      if (m.args !== undefined && (!Array.isArray(m.args) || m.args.some((a) => typeof a !== 'string'))) {
        err('mcp.args', 'must be an array of strings.');
      } else if (Array.isArray(m.args)) {
        for (const a of m.args as string[]) {
          if (/\.(m?js|cjs|py|ps1)$/i.test(a) && !path.isAbsolute(a)) {
            const abs = insideDir(dir, a.replace('${PLUGIN_ROOT}/', ''));
            if (!abs) err('mcp.args', `"${a}" must stay inside the plugin folder.`);
            else if (!fs.existsSync(abs)) err('mcp.args', `Server script not found: ${a}`);
          }
        }
      }
      if (m.env !== undefined) {
        if (!isPlainObject(m.env)) err('mcp.env', 'must be an object of strings.');
        else {
          for (const [k, v] of Object.entries(m.env)) {
            if (typeof v !== 'string') err('mcp.env', `${k} must be a string.`);
            else if (SECRET_ENV_RE.test(k)) {
              err('mcp.env', `${k} looks like a secret. Keys come from the environment or the vault, never from plugin.json.`);
            }
          }
        }
      }
    }
  }

  const allowedTools: string[] = [];
  const uiResources: Array<PluginUiResource & { absPath: string }> = [];
  const rawMcpApp = raw.mcpApp !== undefined
    ? raw.mcpApp
    : raw.allowedTools !== undefined || raw.uiResources !== undefined
      ? { allowedTools: raw.allowedTools, uiResources: raw.uiResources }
      : undefined;

  if (rawMcpApp !== undefined) {
    if (!isPlainObject(rawMcpApp)) {
      err('mcpApp', '"mcpApp" must be an object {allowedTools?, uiResources?}.');
    } else {
      if (rawMcpApp.allowedTools !== undefined) {
        if (!Array.isArray(rawMcpApp.allowedTools) || rawMcpApp.allowedTools.some((t) => typeof t !== 'string')) {
          err('mcpApp.allowedTools', '"allowedTools" must be an array of tool names.');
        } else {
          const seen = new Set<string>();
          for (const t of rawMcpApp.allowedTools as string[]) {
            const clean = t.trim();
            if (!TOOL_NAME_RE.test(clean) || clean.includes('__')) {
              err('mcpApp.allowedTools', `Invalid tool name "${t}": only local plugin tool names without "__" are allowed.`);
            } else if (!seen.has(clean)) {
              seen.add(clean);
              allowedTools.push(clean);
            }
          }
        }
      }

      if (rawMcpApp.uiResources !== undefined) {
        if (!Array.isArray(rawMcpApp.uiResources)) {
          err('mcpApp.uiResources', '"uiResources" must be an array of {id, path, title?}.');
        } else {
          const seenIds = new Set<string>();
          rawMcpApp.uiResources.forEach((res, i) => {
            const f = `mcpApp.uiResources[${i}]`;
            if (!isPlainObject(res)) return err(f, 'must be an object.');
            if (typeof res.id !== 'string' || !RESOURCE_ID_RE.test(res.id)) {
              return err(`${f}.id`, 'must be lowercase letters, digits and "-".');
            }
            if (seenIds.has(res.id)) return err(`${f}.id`, `duplicate resource id "${res.id}".`);
            seenIds.add(res.id);
            if (typeof res.path !== 'string' || !res.path.trim()) {
              return err(`${f}.path`, 'is required.');
            }
            const abs = insideDir(dir, res.path);
            if (!abs) return err(`${f}.path`, 'must stay inside the plugin folder.');
            if (!fs.existsSync(abs)) return err(`${f}.path`, `UI resource file not found: ${res.path}`);
            if (!/\.html?$/i.test(abs)) return err(`${f}.path`, 'must point to an .html file.');
            uiResources.push({
              id: res.id,
              path: res.path,
              ...(typeof res.title === 'string' && res.title.trim() ? { title: res.title.trim() } : {}),
              absPath: abs,
            });
          });
        }
      }
    }
  }

  if (uiPath && uiResources.length === 0) {
    uiResources.push({
      id: 'default',
      path: raw.ui as string,
      title: name as string,
      absPath: uiPath,
    });
  } else if (!uiPath && uiResources.length > 0) {
    uiPath = uiResources[0].absPath;
  }

  const mcpAppConfig: PluginMcpAppConfig | undefined =
    rawMcpApp !== undefined && isPlainObject(rawMcpApp)
      ? {
          ...(allowedTools.length > 0 || Array.isArray(rawMcpApp.allowedTools) ? { allowedTools } : {}),
          ...(uiResources.length > 0
            ? {
                uiResources: uiResources.map(({ id, path: p, title }) => ({
                  id,
                  path: p,
                  ...(title ? { title } : {}),
                })),
              }
            : {}),
        }
      : undefined;

  const hasErrors = issues.some((i) => i.level === 'error');
  const manifest: PluginManifest | null = hasErrors
    ? null
    : {
        name: name as string,
        version: version as string,
        description: description as string,
        ...(entrypoints.length ? { entrypoints } : {}),
        skills,
        ...(commands.length ? { commands } : {}),
        ...(hooksFile ? { hooks: 'hooks/hooks.json' } : {}),
        ...(isPlainObject(raw.mcp) ? { mcp: raw.mcp as unknown as PluginManifest['mcp'] } : {}),
        ...(uiPath ? { ui: (raw.ui as string | undefined) ?? uiResources[0]?.path } : {}),
        ...(mcpAppConfig ? { mcpApp: mcpAppConfig } : {}),
      };
  return { manifest, issues, skills, commands, entrypoints, hooksFile, uiPath, allowedTools, uiResources };
}

function copyDir(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === '.git') continue;
    const s = path.join(src, ent.name);
    const d = path.join(dest, ent.name);
    if (ent.isDirectory()) copyDir(s, d);
    else if (ent.isFile()) fs.copyFileSync(s, d);
  }
}

export interface PluginsHostOptions {
  dataDir: string;
  /** GOOSE_PATH_ROOT; hooks are mirrored into `<root>/.agents/plugins` only when it is set. */
  gooseRoot?: string;
  templateDir: string;
  /** Electron binary used as Node for `"command": "node"` MCP servers. */
  nodeRuntime: string;
  trash?: (dir: string) => Promise<void>;
  /**
   * S25 L-P1: approvals given in the enable dialog, kept outside the plugins folder. A plugin is active only while
   * the hash of its plugin.json + hooks file matches the approved one, so a manifest written or changed by an agent
   * (or by hand) runs nothing until the user approves it in Skein. Without a store every enabled plugin is active.
   */
  approvals?: PluginApprovalStore;
}

export interface PluginApprovalStore {
  get(id: string): string | undefined;
  set(id: string, hash: string): void;
  delete(id: string): void;
}

/** What the approval covers: the manifest and the hooks file (both decide what runs). */
export function pluginContentHash(dir: string, hooksFile?: string): string {
  const h = crypto.createHash('sha256');
  for (const f of [path.join(dir, 'plugin.json'), ...(hooksFile ? [hooksFile] : [])]) {
    h.update(f.slice(dir.length));
    try {
      h.update(fs.readFileSync(f));
    } catch {
      h.update('<missing>');
    }
  }
  return h.digest('hex');
}

export class PluginsHost {
  readonly pluginsDir: string;
  readonly registryPath: string;
  readonly settingsPath: string;

  private lastMirrorFingerprint: string | null = null;

  constructor(private readonly opts: PluginsHostOptions) {
    this.pluginsDir = path.join(opts.dataDir, 'plugins');
    this.registryPath = path.join(this.pluginsDir, REGISTRY_FILE);
    this.settingsPath = path.join(opts.dataDir, SETTINGS_FILE);
    fs.mkdirSync(this.pluginsDir, { recursive: true });
    if (!fs.existsSync(this.registryPath)) this.writeRegistry({});
    if (!fs.existsSync(this.settingsPath)) writeUtf8NoBom(this.settingsPath, `${JSON.stringify({ enabledPlugins: {} }, null, 2)}\n`);
  }

  public hooksUnsupportedReason(): string | undefined {
    return this.opts.gooseRoot ? undefined : 'Plugin hooks need the isolated Goose data root (GOOSE_PATH_ROOT); Skein never writes to ~/.agents.';
  }

  private mirrorRoot(): string | null {
    return this.opts.gooseRoot ? path.join(this.opts.gooseRoot, '.agents', 'plugins') : null;
  }

  public readRegistry(): Record<string, RegistryEntry> {
    return normalizeRegistry(readJson(this.registryPath), this.pluginsDir);
  }

  private writeRegistry(plugins: Record<string, RegistryEntry>): void {
    writeUtf8NoBom(this.registryPath, `${JSON.stringify({ version: 1, plugins }, null, 2)}\n`);
  }

  public readEnabled(): Set<string> {
    return normalizeEnabled(readJson(this.settingsPath));
  }

  private writeEnabled(enabled: Set<string>): void {
    const raw = readJson(this.settingsPath);
    const base = isPlainObject(raw) ? raw : {};
    const map: Record<string, boolean> = {};
    for (const id of [...enabled].sort()) map[id] = true;
    writeUtf8NoBom(this.settingsPath, `${JSON.stringify({ ...base, enabledPlugins: map }, null, 2)}\n`);
  }

  private pluginDirFor(id: string, entry?: RegistryEntry): string {
    const candidate = entry?.path ? path.resolve(entry.path) : path.join(this.pluginsDir, id);
    return insideDir(this.pluginsDir, path.relative(this.pluginsDir, candidate)) ?? path.join(this.pluginsDir, id);
  }

  public list(): PluginInfo[] {
    const registry = this.readRegistry();
    const enabled = this.readEnabled();
    const ids = new Set<string>(Object.keys(registry));
    try {
      for (const d of fs.readdirSync(this.pluginsDir, { withFileTypes: true })) {
        if (d.isDirectory() && fs.existsSync(path.join(this.pluginsDir, d.name, 'plugin.json'))) ids.add(d.name);
      }
    } catch {
      // plugins dir removed under us; registry entries still listed
    }
    const mirror = this.mirrorRoot();
    return [...ids].sort().map((id) => {
      const registered = Boolean(registry[id]);
      const dir = this.pluginDirFor(id, registry[id]);
      const v = fs.existsSync(dir)
        ? validatePluginDir(dir, id)
        : {
            manifest: null,
            issues: [{ level: 'error' as const, field: 'path', message: `Plugin folder not found: ${dir}` }],
            skills: [],
            commands: [],
            entrypoints: [],
            allowedTools: [],
            uiResources: [],
          };
      const valid = v.manifest !== null;
      const isOn = registered && enabled.has(id);
      const hasHooks = Boolean(v.hooksFile);
      const contentHash = valid ? pluginContentHash(dir, v.hooksFile) : '';
      const approved = !this.opts.approvals || (valid && this.opts.approvals.get(id) === contentHash);
      return {
        id,
        dir,
        registered,
        enabled: isOn,
        valid,
        manifest: v.manifest,
        issues: v.issues,
        skills: v.skills,
        commands: v.commands,
        entrypoints: v.entrypoints,
        hasMcp: Boolean(v.manifest?.mcp),
        hasHooks,
        hooksActive: Boolean(isOn && valid && approved && hasHooks && mirror && fs.existsSync(path.join(mirror, MIRROR_PREFIX + id))),
        approved,
        needsApproval: Boolean(isOn && valid && !approved),
        contentHash,
        hasUi: Boolean(v.uiPath || v.uiResources.length > 0),
        ...(v.uiPath ? { uiPath: v.uiPath } : {}),
        allowedTools: v.allowedTools,
        uiResources: v.uiResources,
      };
    });
  }

  /** Plugins that are registered, enabled and pass validation. */
  public active(): PluginInfo[] {
    return this.list().filter((p) => p.enabled && p.valid && p.approved);
  }

  public snapshot(): PluginsSnapshot {
    const plugins = this.apply();
    const reason = this.hooksUnsupportedReason();
    return {
      pluginsDir: this.pluginsDir,
      registryPath: this.registryPath,
      settingsPath: this.settingsPath,
      templateDir: this.opts.templateDir,
      hooksSupported: !reason,
      ...(reason ? { hooksUnsupportedReason: reason } : {}),
      plugins,
    };
  }

  public register(id: string): PluginInfo[] {
    if (!PLUGIN_ID_RE.test(id)) throw new Error(`Invalid plugin id: ${id}`);
    const dir = path.join(this.pluginsDir, id);
    if (!fs.existsSync(path.join(dir, 'plugin.json'))) throw new Error(`No plugin.json in ${dir}`);
    const reg = this.readRegistry();
    reg[id] = { path: dir, installedAt: new Date().toISOString(), source: 'local' };
    this.writeRegistry(reg);
    return this.apply();
  }

  public setEnabled(id: string, on: boolean): PluginInfo[] {
    const info = this.list().find((p) => p.id === id);
    if (!info) throw new Error(`Unknown plugin: ${id}`);
    if (on && !info.registered) throw new Error(`Plugin ${id} is not in installed_plugins.json; register it first.`);
    if (on && !info.valid) throw new Error(`Plugin ${id} has manifest errors: ${info.issues.filter((i) => i.level === 'error').map((i) => i.message).join(' ')}`);
    const enabled = this.readEnabled();
    if (on) enabled.add(id);
    else enabled.delete(id);
    this.writeEnabled(enabled);
    if (on) this.opts.approvals?.set(id, info.contentHash);
    else this.opts.approvals?.delete(id);
    return this.apply();
  }

  public async remove(id: string): Promise<PluginInfo[]> {
    const reg = this.readRegistry();
    const dir = this.pluginDirFor(id, reg[id]);
    delete reg[id];
    this.writeRegistry(reg);
    const enabled = this.readEnabled();
    enabled.delete(id);
    this.writeEnabled(enabled);
    if (fs.existsSync(dir) && path.dirname(dir) === path.resolve(this.pluginsDir)) {
      if (this.opts.trash) await this.opts.trash(dir);
      else fs.rmSync(dir, { recursive: true, force: true });
    }
    return this.apply();
  }

  /** Brings Goose in line with the registry: plugin skills (via skillsHost) and hook mirrors. */
  private mirrorFingerprintOf(plugins: PluginInfo[], mirror: string | null): string {
    if (!mirror) return 'no-mirror';
    const rows: string[] = [];
    for (const p of plugins) {
      if (!(p.enabled && p.valid && p.approved && p.hasHooks)) continue;
      const parts: string[] = [`${p.id}:${p.contentHash}:${p.manifest?.version ?? ''}`];
      const hooksDir = path.join(p.dir, 'hooks');
      const walk = (dir: string): void => {
        try {
          for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            const abs = path.join(dir, e.name);
            if (e.isDirectory()) walk(abs);
            else if (e.isFile()) {
              const st = fs.statSync(abs, { throwIfNoEntry: false });
              if (st) parts.push(`${path.relative(hooksDir, abs)}=${st.size}:${st.mtimeMs}`);
            }
          }
        } catch { /* unreadable hooks folder during fingerprint walk */ }
      };
      walk(hooksDir);
      const mf = fs.statSync(path.join(p.dir, 'plugin.json'), { throwIfNoEntry: false });
      if (mf) parts.push(`plugin.json=${mf.size}:${mf.mtimeMs}`);
      parts.sort();
      rows.push(parts.join(','));
    }
    rows.sort();
    return JSON.stringify([mirror, rows]);
  }

  public apply(): PluginInfo[] {
    const plugins = this.list();
    const mirror = this.mirrorRoot();
    if (mirror) {
      const want = new Set<string>();
      const mirrorDirsReady: string[] = [];
      for (const p of plugins) {
        if (!(p.enabled && p.valid && p.approved && p.hasHooks)) continue;
        const dest = path.join(mirror, MIRROR_PREFIX + p.id);
        want.add(MIRROR_PREFIX + p.id);
        mirrorDirsReady.push(dest);
      }
      const fp = this.mirrorFingerprintOf(plugins, mirror);
      const allPresent = mirrorDirsReady.every((d) => fs.existsSync(d));
      if (fp !== this.lastMirrorFingerprint || !allPresent) {
        for (const dest of mirrorDirsReady) {
          fs.rmSync(dest, { recursive: true, force: true });
        }
        for (const p of plugins) {
          if (!(p.enabled && p.valid && p.approved && p.hasHooks)) continue;
          const dest = path.join(mirror, MIRROR_PREFIX + p.id);
          copyDir(p.dir, dest);
          fs.mkdirSync(path.join(dest, '.plugin'), { recursive: true });
          writeUtf8NoBom(
            path.join(dest, '.plugin', 'plugin.json'),
            `${JSON.stringify({ name: MIRROR_PREFIX + p.id, version: p.manifest?.version ?? '0.0.0', description: p.manifest?.description ?? '' }, null, 2)}\n`,
          );
        }
        try {
          for (const d of fs.readdirSync(mirror, { withFileTypes: true })) {
            if (d.isDirectory() && d.name.startsWith(MIRROR_PREFIX) && !want.has(d.name)) {
              fs.rmSync(path.join(mirror, d.name), { recursive: true, force: true });
            }
          }
        } catch {
          // no mirror dir yet
        }
        this.lastMirrorFingerprint = fp;
      }
    }
    return this.list();
  }

  /** Skill folders of active plugins, for skillsHost to sync into Goose as `<id>-<skill>`. */
  public activeSkillSources(): Array<{ slug: string; dirPath: string }> {
    return this.active().flatMap((p) =>
      p.skills.map((s) => ({ slug: pluginSkillSlug(p.id, s), dirPath: path.join(p.dir, 'skills', s) })),
    );
  }

  public activeMcpServers(): PluginStdioServer[] {
    const out: PluginStdioServer[] = [];
    for (const p of this.active()) {
      const m = p.manifest?.mcp;
      if (!m) continue;
      const args = (m.args ?? []).map((a) => {
        const sub = a.replace('${PLUGIN_ROOT}', p.dir);
        return !path.isAbsolute(sub) && /[\\/]|\.(m?js|cjs|py|ps1)$/i.test(sub) ? path.join(p.dir, sub) : sub;
      });
      const isNode = m.command === 'node';
      const env = [
        ...(isNode ? [{ name: 'ELECTRON_RUN_AS_NODE', value: '1' }] : []),
        { name: 'SKEIN_PLUGIN_ROOT', value: p.dir },
        ...Object.entries(m.env ?? {}).map(([name, value]) => ({ name, value })),
      ];
      out.push({ name: pluginMcpName(p.id), command: isNode ? this.opts.nodeRuntime : m.command, args, env });
    }
    return out;
  }

  public uiPathFor(id: string): string | null {
    return this.list().find((x) => x.id === id && x.valid)?.uiPath ?? null;
  }

  public resolveUiResource(
    id: string,
    resourceId?: string,
  ): { plugin: PluginInfo; absPath: string; title: string; allowedTools: string[] } | null {
    const plugin = this.active().find((x) => x.id === id);
    if (!plugin) return null;
    const res = resourceId
      ? plugin.uiResources.find((r) => r.id === resourceId)
      : plugin.uiResources[0];
    const absPath = res?.absPath ?? plugin.uiPath;
    if (!absPath) return null;
    const verified = insideDir(plugin.dir, path.relative(plugin.dir, absPath));
    if (!verified || !fs.existsSync(verified)) return null;
    return {
      plugin,
      absPath: verified,
      title: res?.title ?? plugin.id,
      allowedTools: plugin.allowedTools,
    };
  }

  /**
   * Reads a plugin UI HTML resource and packages it for a sandboxed iframe (`sandbox="allow-scripts"`).
   * Inlines only relative local CSS/JS files strictly inside `plugin.dir`; blocks external URLs and Node.
   */
  public readSandboxedPluginHtml(
    id: string,
    resourceId?: string,
  ): {
    ok: boolean;
    html?: string;
    title?: string;
    allowedTools?: string[];
    resources?: Array<{ id: string; title?: string }>;
    error?: string;
  } {
    const resolved = this.resolveUiResource(id, resourceId);
    if (!resolved) {
      const exists = this.list().find((x) => x.id === id);
      if (exists && !exists.enabled) return { ok: false, error: `Plugin "${id}" is disabled.` };
      if (exists && !exists.approved) return { ok: false, error: `Plugin "${id}" requires approval first.` };
      return { ok: false, error: `Plugin "${id}" has no accessible UI resource.` };
    }

    const { plugin, absPath, title, allowedTools } = resolved;
    const maxHtmlBytes = 2 * 1024 * 1024;
    const st = fs.statSync(absPath);
    if (st.size > maxHtmlBytes) {
      return { ok: false, error: `Plugin UI HTML exceeds ${maxHtmlBytes} bytes.` };
    }

    const baseDir = path.dirname(absPath);
    let html = fs.readFileSync(absPath, 'utf8');

    // Strip any existing CSP meta so our strict sandbox CSP always wins.
    html = html.replace(/<meta[^>]*http-equiv\s*=\s*["']?Content-Security-Policy["']?[^>]*>/gi, '');

    // Inline local <link rel="stylesheet" href="..."> strictly inside plugin.dir; drop external links.
    html = html.replace(/<link\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>/gi, (full, href: string) => {
      if (!/rel\s*=\s*["']?stylesheet["']?/i.test(full)) return '';
      if (/^(?:https?:|file:|data:|\/\/)/i.test(href.trim())) return '';
      const target = insideDir(plugin.dir, path.relative(plugin.dir, path.resolve(baseDir, href.trim())));
      if (!target || !fs.existsSync(target) || fs.statSync(target).size > 512 * 1024) return '';
      const css = fs.readFileSync(target, 'utf8').replace(/<\/style/gi, '<\\/style');
      return `<style>${css}</style>`;
    });

    // Inline local <script src="..."> strictly inside plugin.dir; drop external scripts.
    html = html.replace(/<script\b([^>]*)src\s*=\s*["']([^"']+)["']([^>]*)>\s*<\/script>/gi, (_full, _a, src: string) => {
      if (/^(?:https?:|file:|data:|\/\/)/i.test(src.trim())) return '';
      const target = insideDir(plugin.dir, path.relative(plugin.dir, path.resolve(baseDir, src.trim())));
      if (!target || !fs.existsSync(target) || fs.statSync(target).size > 512 * 1024) return '';
      const js = fs.readFileSync(target, 'utf8').replace(/<\/script/gi, '<\\/script');
      return `<script>${js}</script>`;
    });

    const cspMeta =
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; connect-src \'none\'; form-action \'none\';" />';
    const bootstrap = buildBridgeBootstrapScript();

    if (/<head[^>]*>/i.test(html)) {
      html = html.replace(/<head([^>]*)>/i, `<head$1>\n  ${cspMeta}\n  ${bootstrap}`);
    } else if (/<html[^>]*>/i.test(html)) {
      html = html.replace(/<html([^>]*)>/i, `<html$1><head>${cspMeta}\n${bootstrap}</head>`);
    } else {
      html = `<!doctype html><html><head>${cspMeta}\n${bootstrap}</head><body>${html}</body></html>`;
    }

    return {
      ok: true,
      html,
      title,
      allowedTools,
      resources: plugin.uiResources.map((r) => ({ id: r.id, ...(r.title ? { title: r.title } : {}) })),
    };
  }
}
