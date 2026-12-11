// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  isIgnoredName,
  languageForFile,
  listWorkspaceDir,
  previewWorkspaceFile,
  resolveInside,
  searchWorkspaceFiles,
} from '../workspaceFiles';
import { TerminalHost } from '../terminalHost';

const dirs: string[] = [];
function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-files-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function makeTree(): string {
  const root = tmp();
  for (const rel of ['src/app.ts', 'src/util/math.ts', 'README.md', 'logo.png', 'tool.exe', 'node_modules/x/index.js', '.git/HEAD', 'dist/out.js', 'Zeta.txt', 'alpha.json']) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, rel.endsWith('.png') ? Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]) : `// ${rel}\n`);
  }
  fs.mkdirSync(path.join(root, 'empty'));
  return root;
}

describe('workspace files', () => {
  it('lists folders first, sorted by name, and hides .git, node_modules, build output and binaries', () => {
    const root = makeTree();
    const res = listWorkspaceDir(root);
    expect(res.entries.map((e) => `${e.kind}:${e.name}`)).toEqual([
      'dir:empty',
      'dir:src',
      'file:alpha.json',
      'file:logo.png',
      'file:README.md',
      'file:Zeta.txt',
    ]);
    expect(res.ignored).toBe(4);
    expect(listWorkspaceDir(root, 'src').entries.map((e) => e.rel)).toEqual(['src/util', 'src/app.ts']);
  });

  it('refuses paths that escape the workspace', () => {
    const root = makeTree();
    expect(() => resolveInside(root, '../outside')).toThrow(/escapes/);
    expect(() => listWorkspaceDir(root, '..')).toThrow(/escapes/);
    expect(previewWorkspaceFile(root, '../../etc/hosts').kind).toBe('error');
  });

  it('searches by file name without entering ignored folders', () => {
    const root = makeTree();
    const res = searchWorkspaceFiles(root, 'MATH');
    expect(res.hits.map((h) => h.rel)).toEqual(['src/util/math.ts']);
    expect(searchWorkspaceFiles(root, 'index').hits).toEqual([]);
    expect(searchWorkspaceFiles(root, '   ').hits).toEqual([]);
  });

  it('previews text with a language, images as data URLs and binaries without content', () => {
    const root = makeTree();
    const text = previewWorkspaceFile(root, 'src/app.ts');
    expect(text).toMatchObject({ kind: 'text', language: 'typescript', truncated: false });
    expect(text.kind === 'text' && text.content).toContain('src/app.ts');
    const img = previewWorkspaceFile(root, 'logo.png');
    expect(img.kind).toBe('image');
    expect(img.kind === 'image' && img.dataUrl.startsWith('data:image/png;base64,')).toBe(true);
    fs.writeFileSync(path.join(root, 'blob.dat'), Buffer.from([1, 0, 2, 0]));
    expect(previewWorkspaceFile(root, 'blob.dat').kind).toBe('binary');
    expect(previewWorkspaceFile(root, 'src').kind).toBe('error');
  });

  it('maps names to languages and ignore rules', () => {
    expect(languageForFile('Dockerfile')).toBe('dockerfile');
    expect(languageForFile('x.ps1')).toBe('powershell');
    expect(isIgnoredName('node_modules', true)).toBe(true);
    expect(isIgnoredName('node_modules.md', false)).toBe(false);
    expect(isIgnoredName('a.DLL', false)).toBe(true);
  });
});

describe('terminal host', () => {
  function fakePty() {
    const spawned: Array<{ file: string; cwd: string; data: string[]; resized: Array<[number, number]>; emit: (d: string) => void; exit: (c: number) => void; killed: boolean }> = [];
    const mod = {
      spawn(file: string, _args: string[], opts: { cwd: string }) {
        let onData: (d: string) => void = () => undefined;
        let onExit: (e: { exitCode: number }) => void = () => undefined;
        const rec = {
          file,
          cwd: opts.cwd,
          data: [] as string[],
          resized: [] as Array<[number, number]>,
          emit: (d: string) => onData(d),
          exit: (c: number) => onExit({ exitCode: c }),
          killed: false,
        };
        spawned.push(rec);
        return {
          pid: 0,
          write: (d: string) => rec.data.push(d),
          resize: (c: number, r: number) => rec.resized.push([c, r]),
          kill: () => {
            rec.killed = true;
          },
          onData: (cb: (d: string) => void) => {
            onData = cb;
          },
          onExit: (cb: (e: { exitCode: number }) => void) => {
            onExit = cb;
          },
        };
      },
    };
    return { mod, spawned };
  }

  it('spawns the shell in the task folder, relays input, resize, output with sequence numbers and exit', () => {
    const { mod, spawned } = fakePty();
    const out: Array<[string, string, number]> = [];
    const exits: Array<[string, number]> = [];
    const host = new TerminalHost({ ptyModule: mod, onData: (id, d, seq) => out.push([id, d, seq]), onExit: (id, c) => exits.push([id, c]) });
    const cwd = tmp();
    const info = host.create(cwd, 120, 30);
    expect(info).toMatchObject({ cwd, pty: true });
    expect(spawned[0].file).toBe(process.platform === 'win32' ? 'powershell.exe' : process.env.SHELL || '/bin/bash');
    expect(host.write(info.id, 'echo SKEIN_TERM_OK\r')).toBe(true);
    expect(spawned[0].data).toEqual(['echo SKEIN_TERM_OK\r']);
    host.resize(info.id, 90, 20);
    expect(spawned[0].resized).toEqual([[90, 20]]);
    spawned[0].emit('SKEIN_TERM_OK\r\n');
    spawned[0].emit('PS> ');
    expect(out.map((o) => o[2])).toEqual([1, 2]);
    expect(host.scrollback(info.id)).toEqual({ text: 'SKEIN_TERM_OK\r\nPS> ', seq: 2 });
    spawned[0].exit(0);
    expect(exits).toEqual([[info.id, 0]]);
    expect(host.list()).toEqual([]);
  });

  it('falls back to the current folder for a missing cwd and kills every terminal on killAll', () => {
    const { mod, spawned } = fakePty();
    const host = new TerminalHost({ ptyModule: mod, onData: () => undefined, onExit: () => undefined });
    const a = host.create(path.join(tmp(), 'missing'), 80, 24);
    host.create(tmp(), 80, 24);
    expect(a.cwd).toBe(process.cwd());
    host.killAll();
    expect(spawned.every((s) => s.killed)).toBe(true);
    expect(host.list()).toEqual([]);
    expect(host.write(a.id, 'x')).toBe(false);
  });

  it('reports the pipe fallback as a limited terminal when node-pty is missing', () => {
    const host = new TerminalHost({ ptyModule: null, onData: () => undefined, onExit: () => undefined });
    expect(host.isPtyAvailable()).toBe(false);
  });
});
