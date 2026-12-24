// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as skillsHost from '../skillsHost';
import { PluginsHost } from '../pluginsHost';
import { setExtraSkillSources } from '../skillsHost';

const base = path.join(process.cwd(), 'node_modules', '.cache', 'skills-plugins-cache-test');
const TEMPLATE = path.resolve(__dirname, '..', '..', '..', 'resources', 'plugin-template');

afterEach(() => {
  vi.restoreAllMocks();
  setExtraSkillSources(() => []);
  fs.rmSync(base, { recursive: true, force: true });
});

describe('syncSkillsToGooseRootIfChanged fingerprint cache', () => {
  it('skips SKILL.md reads when unchanged and invalidates on skill edit or state toggle', () => {
    const mod = skillsHost as unknown as {
      syncSkillsToGooseRootIfChanged?: (dataDir: string, gooseRoot?: string) => boolean;
    };
    expect(typeof mod.syncSkillsToGooseRootIfChanged).toBe('function');

    const dataDir = path.join(base, 'data');
    const gooseRoot = path.join(base, 'goose-root');
    const packDir = path.join(dataDir, 'skills', 'packA');
    fs.mkdirSync(path.join(packDir, 'alpha'), { recursive: true });
    fs.mkdirSync(path.join(packDir, 'beta'), { recursive: true });
    const mdAlpha = path.join(packDir, 'alpha', 'SKILL.md');
    const mdBeta = path.join(packDir, 'beta', 'SKILL.md');
    fs.writeFileSync(mdAlpha, '---\nname: alpha\ndescription: Alpha desc\n---\nbody alpha');
    fs.writeFileSync(mdBeta, '---\nname: beta\ndescription: Beta desc\n---\nbody beta');
    fs.writeFileSync(path.join(dataDir, 'skills', 'skills-state.json'), JSON.stringify({ alpha: true, beta: true }));

    expect(mod.syncSkillsToGooseRootIfChanged!(dataDir, gooseRoot)).toBe(true);
    expect(fs.existsSync(path.join(gooseRoot, 'config', 'skills', 'alpha', 'SKILL.md'))).toBe(true);
    expect(fs.existsSync(path.join(gooseRoot, 'config', 'skills', 'beta', 'SKILL.md'))).toBe(true);

    // Unchanged repeat must not read any SKILL.md from disk
    const origRead = fs.readFileSync;
    const reads: string[] = [];
    const spy = vi.spyOn(fs, 'readFileSync').mockImplementation((...args: Parameters<typeof fs.readFileSync>) => {
      const p = String(args[0]);
      if (p.endsWith('SKILL.md')) reads.push(p);
      return Reflect.apply(origRead, fs, args) as never;
    });
    try {
      expect(mod.syncSkillsToGooseRootIfChanged!(dataDir, gooseRoot)).toBe(false);
      expect(reads).toEqual([]);
    } finally {
      spy.mockRestore();
    }

    // External in-place edit of a SKILL.md must invalidate fingerprint and re-sync
    fs.writeFileSync(mdBeta, '---\nname: beta\ndescription: UPDATED desc\n---\nbody beta');
    const future = new Date(Date.now() + 60_000);
    fs.utimesSync(mdBeta, future, future);
    expect(mod.syncSkillsToGooseRootIfChanged!(dataDir, gooseRoot)).toBe(true);
    expect(fs.readFileSync(path.join(gooseRoot, 'config', 'skills', 'beta', 'SKILL.md'), 'utf8')).toContain('UPDATED desc');

    // Disabling in skills-state.json removes from config/skills
    const stateFile = path.join(dataDir, 'skills', 'skills-state.json');
    fs.writeFileSync(stateFile, JSON.stringify({ alpha: false, beta: true }));
    fs.utimesSync(stateFile, future, future);
    expect(mod.syncSkillsToGooseRootIfChanged!(dataDir, gooseRoot)).toBe(true);
    expect(fs.existsSync(path.join(gooseRoot, 'config', 'skills', 'alpha'))).toBe(false);

    // Full explicit sync refreshes shared cache
    skillsHost.syncSkillsToGooseRoot(dataDir, gooseRoot);
    expect(mod.syncSkillsToGooseRootIfChanged!(dataDir, gooseRoot)).toBe(false);
  });
});

describe('PluginsHost.apply mirror memoization', () => {
  it('does not rmSync/recopy mirror when plugins unchanged, re-applies on plugin change', () => {
    const dataDir = path.join(base, 'pdata');
    const gooseRoot = path.join(base, 'pgoose');
    fs.mkdirSync(dataDir, { recursive: true });
    const host = new PluginsHost({ dataDir, gooseRoot, templateDir: TEMPLATE, nodeRuntime: 'C:\\electron.exe' });
    const dir = path.join(host.pluginsDir, 'echo-demo');
    fs.cpSync(TEMPLATE, dir, { recursive: true });
    const manifestPath = path.join(dir, 'plugin.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    manifest.name = 'echo-demo';
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    fs.mkdirSync(path.join(dir, 'hooks'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'hooks', 'hooks.json'), JSON.stringify({ hooks: { Stop: [{ matcher: '.*', hooks: [{ type: 'command', command: 'true' }] }] } }));
    host.register('echo-demo');
    host.setEnabled('echo-demo', true);

    const mirrorDir = path.join(gooseRoot, '.agents', 'plugins', 'skein-plugin-echo-demo');
    expect(fs.existsSync(path.join(mirrorDir, 'hooks', 'hooks.json'))).toBe(true);

    const sentinel = path.join(mirrorDir, 'hooks', 'KEEP_SENTINEL.tmp');
    fs.writeFileSync(sentinel, 'untouched');
    const r1 = host.apply();
    expect(fs.existsSync(sentinel)).toBe(true); // skipped destructive mirror rebuild
    expect(r1.some((p) => p.id === 'echo-demo' && p.hooksActive)).toBe(true);

    // Change hook file content + mtime -> fingerprint changes -> real re-apply removes sentinel
    const hookFile = path.join(dir, 'hooks', 'hooks.json');
    const content = fs.readFileSync(hookFile, 'utf8');
    fs.writeFileSync(hookFile, content);
    fs.utimesSync(hookFile, new Date(Date.now() + 60_000), new Date(Date.now() + 60_000));
    host.apply();
    expect(fs.existsSync(sentinel)).toBe(false);
  });
});
