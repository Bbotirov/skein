// S25: grep / glob session MCP — ripgrep and the Node fallback give the same answers, scoped to the task folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

type GrepModule = {
  grep: (args: Record<string, unknown>, ctx: { signal?: AbortSignal }) => Promise<string>;
  glob: (args: Record<string, unknown>, ctx: { signal?: AbortSignal }) => Promise<string>;
  globToRegExp: (g: string) => RegExp;
};

const RG = path.resolve('src', 'bin', process.platform === 'win32' ? 'rg.exe' : 'rg');
let ws = '';

async function load(rgPath: string): Promise<GrepModule> {
  vi.resetModules();
  process.env.SKEIN_WORKSPACE = ws;
  process.env.SKEIN_RG_PATH = rgPath;
  // @ts-expect-error plain .mjs without types
  return (await import('../../../resources/mcp-servers/grep-mcp.mjs')) as GrepModule;
}

beforeAll(() => {
  ws = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-grep-'));
  fs.mkdirSync(path.join(ws, 'src', 'deep'), { recursive: true });
  fs.mkdirSync(path.join(ws, 'node_modules', 'dep'), { recursive: true });
  fs.writeFileSync(path.join(ws, 'src', 'a.ts'), 'const needle = 1;\nother line\n', 'utf8');
  fs.writeFileSync(path.join(ws, 'src', 'deep', 'b.md'), '# Needle docs\n', 'utf8');
  fs.writeFileSync(path.join(ws, 'node_modules', 'dep', 'c.ts'), 'needle in deps\n', 'utf8');
});

afterAll(() => {
  fs.rmSync(ws, { recursive: true, force: true });
  delete process.env.SKEIN_WORKSPACE;
  delete process.env.SKEIN_RG_PATH;
});

const engines: Array<[string, string]> = [['node fallback', ''], ...(fs.existsSync(RG) ? [['ripgrep', RG] as [string, string]] : [])];

describe.each(engines)('grep-mcp (%s)', (engineName, rgPath) => {
  it('finds content case-insensitively, skips node_modules, reports the engine', async () => {
    const m = await load(rgPath);
    const out = await m.grep({ pattern: 'needle', ignore_case: true }, {});
    expect(out).toContain(engineName === 'ripgrep' ? 'engine: ripgrep' : 'engine: node');
    expect(out).toContain('src/a.ts:1:const needle = 1;');
    expect(out).toContain('src/deep/b.md:1:# Needle docs');
    expect(out).not.toContain('node_modules');
  });

  it('files / count modes and glob filter', async () => {
    const m = await load(rgPath);
    expect(await m.grep({ pattern: 'needle', ignore_case: true, output_mode: 'files', glob: '*.md' }, {})).toMatch(/src\/deep\/b\.md$/);
    expect(await m.grep({ pattern: 'line', output_mode: 'count' }, {})).toContain('src/a.ts:1');
    expect(await m.grep({ pattern: 'zzz_nothing' }, {})).toContain('No matches');
  });

  it('glob lists files by pattern and refuses paths outside the task folder', async () => {
    const m = await load(rgPath);
    const out = await m.glob({ pattern: '**/*.ts' }, {});
    expect(out).toContain('src/a.ts');
    expect(out).not.toContain('node_modules');
    await expect(m.grep({ pattern: 'x', path: '..' }, {})).rejects.toThrow(/outside the task folder/);
    await expect(m.glob({ pattern: '*', path: path.dirname(ws) }, {})).rejects.toThrow(/outside the task folder/);
  });
});

describe('globToRegExp', () => {
  it('supports **, *, ? and braces', async () => {
    const m = await load('');
    expect(m.globToRegExp('src/**/*.{ts,tsx}').test('src/a/b/c.tsx')).toBe(true);
    expect(m.globToRegExp('src/**/*.{ts,tsx}').test('src/c.ts')).toBe(true);
    expect(m.globToRegExp('*.md').test('a/b.md')).toBe(false);
    expect(m.globToRegExp('?.md').test('a.md')).toBe(true);
  });
});
