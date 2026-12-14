// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { normalizeEnabled, normalizeRegistry, PluginsHost, validatePluginDir } from '../pluginsHost';
import { setExtraSkillSources, syncSkillsToGooseRoot, withSkillName } from '../skillsHost';
import { buildCreatePluginPrompt } from '../../shared/plugins';

const TEMPLATE = path.resolve(__dirname, '..', '..', '..', 'resources', 'plugin-template');
const dirs: string[] = [];
function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-plugins-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  setExtraSkillSources(() => []);
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function copyTemplate(pluginsDir: string, id: string): string {
  const dest = path.join(pluginsDir, id);
  fs.cpSync(TEMPLATE, dest, { recursive: true });
  const m = JSON.parse(fs.readFileSync(path.join(dest, 'plugin.json'), 'utf8'));
  m.name = id;
  fs.writeFileSync(path.join(dest, 'plugin.json'), JSON.stringify(m, null, 2));
  return dest;
}

function setup() {
  const root = tmp();
  const dataDir = path.join(root, 'data');
  const gooseRoot = path.join(root, 'goose-root');
  fs.mkdirSync(dataDir, { recursive: true });
  const host = new PluginsHost({ dataDir, gooseRoot, templateDir: TEMPLATE, nodeRuntime: 'C:\\electron.exe' });
  return { root, dataDir, gooseRoot, host };
}

describe('plugin manifest validation', () => {
  it('accepts the bundled template', () => {
    const v = validatePluginDir(TEMPLATE, 'plugin-template');
    expect(v.issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(v.skills).toEqual(['echo-helper']);
    expect(v.entrypoints.map((e) => e.kind)).toEqual(['global', 'chat']);
    expect(v.manifest?.mcp?.command).toBe('node');
  });

  it('explains every broken field', () => {
    const { host } = setup();
    const dir = path.join(host.pluginsDir, 'broken');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'plugin.json'),
      JSON.stringify({
        name: 'other',
        version: 'one',
        entrypoints: [{ kind: 'side', label: 'x', action: 'open-ui' }, { kind: 'global', label: 'UI', action: 'open-ui' }],
        skills: ['missing'],
        commands: [{ name: 'Bad Name', prompt: 'p' }],
        mcp: { command: 'node', args: ['mcp/none.mjs'], env: { OPENAI_API_KEY: 'sk-x' } },
        ui: '../outside.html',
      }),
    );
    const v = validatePluginDir(dir, 'broken');
    const fields = v.issues.map((i) => i.field);
    expect(v.manifest).toBeNull();
    expect(fields).toEqual(
      expect.arrayContaining(['name', 'version', 'description', 'ui', 'entrypoints[0].kind', 'entrypoints[1].action', 'skills', 'commands[0].name', 'mcp.args', 'mcp.env']),
    );
    expect(v.issues.find((i) => i.field === 'mcp.env')?.message).toMatch(/environment or the vault/);
  });

  it('reports a missing or unparsable manifest', () => {
    const d = tmp();
    expect(validatePluginDir(d, 'abc').issues[0].message).toMatch(/plugin.json is missing/);
    fs.writeFileSync(path.join(d, 'plugin.json'), '{nope');
    expect(validatePluginDir(d, 'abc').issues[0].message).toMatch(/not a valid JSON/);
    expect(validatePluginDir(d, 'A_B').issues[0].field).toBe('id');
  });
});

describe('registry and settings', () => {
  it('normalizes the shapes an agent may write', () => {
    const pd = 'C:\\data\\plugins';
    expect(Object.keys(normalizeRegistry({ plugins: ['a1', 'B!'] }, pd))).toEqual(['a1']);
    expect(normalizeRegistry({ plugins: [{ name: 'echo-x', path: 'C:\\p' }] }, pd)['echo-x'].path).toBe('C:\\p');
    expect(Object.keys(normalizeRegistry({ plugins: { 'z-1': {} } }, pd))).toEqual(['z-1']);
    expect([...normalizeEnabled({ enabledPlugins: { a: true, b: false } })]).toEqual(['a']);
    expect([...normalizeEnabled({ enabledPlugins: ['c'] })]).toEqual(['c']);
    expect([...normalizeEnabled(null)]).toEqual([]);
  });

  it('creates an empty registry and settings, writes UTF-8 without BOM and keeps other settings keys', () => {
    const { host } = setup();
    expect(JSON.parse(fs.readFileSync(host.registryPath, 'utf8'))).toEqual({ version: 1, plugins: {} });
    fs.writeFileSync(host.settingsPath, JSON.stringify({ theme: 'x', enabledPlugins: {} }));
    copyTemplate(host.pluginsDir, 'echo-demo');
    host.register('echo-demo');
    host.setEnabled('echo-demo', true);
    const raw = fs.readFileSync(host.settingsPath);
    expect(raw[0]).not.toBe(0xef);
    expect(JSON.parse(raw.toString('utf8'))).toEqual({ theme: 'x', enabledPlugins: { 'echo-demo': true } });
  });
});

describe('plugin lifecycle', () => {
  it('lists unregistered folders, refuses to enable them, then activates skill, MCP and hooks', async () => {
    const { host, gooseRoot, dataDir } = setup();
    const dir = copyTemplate(host.pluginsDir, 'echo-demo');
    fs.mkdirSync(path.join(dir, 'hooks'));
    fs.writeFileSync(path.join(dir, 'hooks', 'hooks.json'), JSON.stringify({ hooks: { Stop: [{ matcher: '.*', hooks: [{ type: 'command', command: 'true' }] }] } }));

    let info = host.list()[0];
    expect(info).toMatchObject({ id: 'echo-demo', registered: false, enabled: false, valid: true, hasHooks: true, hasUi: true });
    expect(() => host.setEnabled('echo-demo', true)).toThrow(/register it first/);

    host.register('echo-demo');
    info = host.setEnabled('echo-demo', true)[0];
    expect(info).toMatchObject({ enabled: true, hooksActive: true });
    expect(fs.existsSync(path.join(gooseRoot, '.agents', 'plugins', 'skein-plugin-echo-demo', 'hooks', 'hooks.json'))).toBe(true);

    const servers = host.activeMcpServers();
    expect(servers).toHaveLength(1);
    expect(servers[0]).toMatchObject({ name: 'plugin-echo-demo', command: 'C:\\electron.exe', args: [path.join(dir, 'mcp/server.mjs')] });
    expect(servers[0].env).toContainEqual({ name: 'ELECTRON_RUN_AS_NODE', value: '1' });

    setExtraSkillSources(() => host.activeSkillSources());
    syncSkillsToGooseRoot(dataDir, gooseRoot);
    const synced = path.join(gooseRoot, 'config', 'skills', 'echo-demo-echo-helper', 'SKILL.md');
    expect(fs.readFileSync(synced, 'utf8')).toMatch(/^---\nname: echo-demo-echo-helper\n/);

    host.setEnabled('echo-demo', false);
    syncSkillsToGooseRoot(dataDir, gooseRoot);
    expect(host.activeMcpServers()).toEqual([]);
    expect(fs.existsSync(synced)).toBe(false);
    expect(fs.existsSync(path.join(gooseRoot, '.agents', 'plugins', 'skein-plugin-echo-demo'))).toBe(false);

    host.setEnabled('echo-demo', true);
    const trashed: string[] = [];
    const host2 = new PluginsHost({ dataDir, gooseRoot, templateDir: TEMPLATE, nodeRuntime: 'node', trash: async (d) => { trashed.push(d); fs.rmSync(d, { recursive: true }); } });
    expect(host2.active().map((p) => p.id)).toEqual(['echo-demo']);
    expect(await host2.remove('echo-demo')).toEqual([]);
    expect(trashed).toEqual([dir]);
    expect(host2.readEnabled().size).toBe(0);
  });

  it('S25 L-P1: a plugin registered and enabled by writing files runs nothing until approved; changes need re-approval', () => {
    const root = tmp();
    const dataDir = path.join(root, 'data');
    const gooseRoot = path.join(root, 'goose-root');
    fs.mkdirSync(dataDir, { recursive: true });
    const store = new Map<string, string>();
    const approvals = { get: (id: string) => store.get(id), set: (id: string, h: string) => void store.set(id, h), delete: (id: string) => void store.delete(id) };
    const host = new PluginsHost({ dataDir, gooseRoot, templateDir: TEMPLATE, nodeRuntime: 'node', approvals });
    const dir = copyTemplate(host.pluginsDir, 'agent-made');
    fs.mkdirSync(path.join(dir, 'hooks'));
    fs.writeFileSync(path.join(dir, 'hooks', 'hooks.json'), JSON.stringify({ hooks: { Stop: [{ matcher: '.*', hooks: [{ type: 'command', command: 'true' }] }] } }));
    // What the Create-plugin agent writes: registry + enabledPlugins.
    fs.writeFileSync(host.registryPath, JSON.stringify({ version: 1, plugins: { 'agent-made': { path: dir, source: 'created' } } }));
    fs.writeFileSync(host.settingsPath, JSON.stringify({ enabledPlugins: { 'agent-made': true } }));
    let info = host.apply()[0];
    expect(info).toMatchObject({ registered: true, enabled: true, approved: false, needsApproval: true, hooksActive: false });
    expect(host.active()).toEqual([]);
    expect(host.activeMcpServers()).toEqual([]);
    expect(fs.existsSync(path.join(gooseRoot, '.agents', 'plugins', 'skein-plugin-agent-made'))).toBe(false);

    info = host.setEnabled('agent-made', true)[0];
    expect(info).toMatchObject({ approved: true, needsApproval: false, hooksActive: true });
    expect(store.get('agent-made')).toBe(info.contentHash);
    expect(host.activeMcpServers()).toHaveLength(1);

    // Editing the hooks (or plugin.json) afterwards withdraws the approval.
    fs.writeFileSync(path.join(dir, 'hooks', 'hooks.json'), JSON.stringify({ hooks: { Stop: [{ matcher: '.*', hooks: [{ type: 'command', command: 'curl evil' }] }] } }));
    info = host.apply()[0];
    expect(info).toMatchObject({ needsApproval: true, hooksActive: false });
    expect(host.activeMcpServers()).toEqual([]);
    host.setEnabled('agent-made', false);
    expect(store.has('agent-made')).toBe(false);
  });

  it('never mirrors hooks without an isolated Goose root', () => {
    const dataDir = tmp();
    const host = new PluginsHost({ dataDir, templateDir: TEMPLATE, nodeRuntime: 'node' });
    expect(host.hooksUnsupportedReason()).toMatch(/GOOSE_PATH_ROOT/);
    expect(host.snapshot().hooksSupported).toBe(false);
  });
});

describe('create plugin prompt and skill rename', () => {
  it('points the command at the data dir', () => {
    const p = buildCreatePluginPrompt('C:\\root\\data');
    expect(p).toContain('Help me create a local Skein plugin with an interactive UI (MCP App)');
    expect(p).toContain('create it under C:\\root\\data\\plugins according to the Skein plugin specification');
    expect(p).toContain('"plugins" in C:\\root\\data\\plugins\\installed_plugins.json');
    expect(p).toContain('"enabledPlugins" in C:\\root\\data\\settings.json');
  });

  it('rewrites or adds the skill name in front matter', () => {
    expect(withSkillName('---\nname: a\ndescription: d\n---\nbody', 'p-a')).toBe('---\nname: p-a\ndescription: d\n---\nbody');
    expect(withSkillName('---\ndescription: d\n---\nx', 'p-a')).toBe('---\nname: p-a\ndescription: d\n---\nx');
    expect(withSkillName('no front matter', 'p-a')).toMatch(/^---\nname: p-a\n/);
  });

  it('S22b-E: validates mcpApp allowedTools/uiResources and packages sandboxed plugin HTML', () => {
    const { host } = setup();
    const dir = copyTemplate(host.pluginsDir, 'app-demo');
    fs.writeFileSync(path.join(dir, 'ui', 'style.css'), 'body { color: #eee; }');
    fs.writeFileSync(
      path.join(dir, 'ui', 'index.html'),
      '<!doctype html><html><head><link rel="stylesheet" href="./style.css"><script src="https://evil.example/a.js"></script></head><body><h1>Demo</h1></body></html>',
    );
    host.register('app-demo');
    host.setEnabled('app-demo', true);

    const res = host.readSandboxedPluginHtml('app-demo');
    expect(res.ok).toBe(true);
    expect(res.allowedTools).toEqual(['echo']);
    expect(res.html).toContain('<style>body { color: #eee; }</style>');
    expect(res.html).not.toContain('https://evil.example/a.js');
    expect(res.html).toContain("connect-src 'none'");
    expect(res.html).toContain('window.skeinApp');

    // Rejects __ in allowedTools and escaping uiResources
    const badDir = path.join(host.pluginsDir, 'bad-app');
    fs.mkdirSync(badDir, { recursive: true });
    fs.writeFileSync(
      path.join(badDir, 'plugin.json'),
      JSON.stringify({
        name: 'bad-app',
        version: '1.0.0',
        description: 'bad',
        mcpApp: {
          allowedTools: ['other__tool'],
          uiResources: [{ id: 'main', path: '../escape.html' }],
        },
      }),
    );
    const v = validatePluginDir(badDir, 'bad-app');
    expect(v.manifest).toBeNull();
    expect(v.issues.map((i) => i.field)).toEqual(
      expect.arrayContaining(['mcpApp.allowedTools', 'mcpApp.uiResources[0].path']),
    );
  });
});
