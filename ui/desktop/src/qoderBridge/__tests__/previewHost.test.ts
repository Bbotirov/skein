// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { COMPOSER_SCOPE, PreviewHost } from '../previewHost';
import { PREVIEW_GRANT_TTL_MS } from '../../shared/filePreview';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skein-preview-')));
const cwd = path.join(root, 'task');
const outside = path.join(root, 'outside');
fs.mkdirSync(path.join(cwd, 'src'), { recursive: true });
fs.mkdirSync(outside, { recursive: true });
const codeFile = path.join(cwd, 'src', 'main.ts');
fs.writeFileSync(codeFile, 'export const answer = 42;\n');
const outsideFile = path.join(outside, 'secret.txt');
fs.writeFileSync(outsideFile, 'not for the task');
const exeFile = path.join(outside, 'tool.exe');
fs.writeFileSync(exeFile, 'MZ');
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

function makeHost(over: Partial<ConstructorParameters<typeof PreviewHost>[0]> = {}) {
  let clock = 1_000_000;
  const deps = {
    sessionRoots: () => ({ cwd, readOnlyRoots: [] as string[] }),
    confirmOpen: vi.fn(async () => false),
    openPath: vi.fn(async () => ''),
    showItemInFolder: vi.fn(),
    writeClipboard: vi.fn(),
    saveDialog: vi.fn(async (_name: string): Promise<string | null> => null),
    openWith: vi.fn(async () => ''),
    shareFile: vi.fn(async () => ''),
    now: () => clock,
    ...over,
  };
  const host = new PreviewHost(deps);
  return { host, deps, tick: (ms: number) => (clock += ms) };
}

describe('qoderBridge/previewHost', () => {
  it('allows the task folder, shown files and composer picks; refuses the rest', () => {
    const { host } = makeHost();
    expect(host.resolveAllowed('s1', codeFile)).toBe(codeFile);
    expect(() => host.resolveAllowed('s1', outsideFile)).toThrow(/not part of the task/);
    expect(() => host.resolveAllowed('s1', 'src/main.ts')).toThrow(/absolute/);
    expect(() => host.resolveAllowed('s1', '\\\\server\\share\\a.txt')).toThrow();
    host.registerVisibleText('s1', `Wrote ${outsideFile} for you`);
    expect(host.resolveAllowed('s1', outsideFile)).toBe(outsideFile);
    expect(() => host.resolveAllowed('s2', outsideFile)).toThrow();
    host.registerVisible(COMPOSER_SCOPE, [outsideFile]);
    expect(host.resolveAllowed('s2', outsideFile)).toBe(outsideFile);
    host.forgetSession('s1');
  });

  it('S25 L-P1: workspace file access refuses agent-mentioned outside files but keeps user ones', () => {
    const { host } = makeHost({ sessionRoots: () => ({ cwd, readOnlyRoots: [] as string[], mode: 'workspace' as const }) });
    host.registerVisibleText('w1', `Read ${outsideFile}`);
    expect(() => host.resolveAllowed('w1', outsideFile)).toThrow(/not part of the task/);
    host.registerVisible('w1', [outsideFile], 'user');
    expect(host.resolveAllowed('w1', outsideFile)).toBe(outsideFile);
    const { host: allHost } = makeHost({ sessionRoots: () => ({ cwd, readOnlyRoots: [] as string[], mode: 'all' as const }) });
    allHost.registerVisibleText('a1', `Read ${outsideFile}`);
    expect(allHost.resolveAllowed('a1', outsideFile)).toBe(outsideFile);
  });

  it('S25 L-P1: a link inside the task folder cannot reach a file outside it', () => {
    const link = path.join(cwd, 'escape');
    try {
      fs.symlinkSync(outside, link, 'junction');
    } catch {
      return; // no junction support on this file system
    }
    try {
      const { host } = makeHost();
      expect(() => host.resolveAllowed('j1', path.join(link, 'secret.txt'))).toThrow(/not part of the task/);
      expect(host.resolveAllowed('j1', codeFile)).toBe(codeFile);
    } finally {
      fs.rmSync(link, { force: true, recursive: false });
    }
  });

  it('grants a URL on the preview scheme, never a file path', () => {
    const { host } = makeHost();
    const g = host.grant('s1', codeFile);
    expect(g.url).toMatch(/^skein-preview:\/\/file\/[0-9a-f-]{36}\/main\.ts$/);
    expect(g).toMatchObject({ kind: 'code', language: 'typescript', relativePath: 'src/main.ts', fitsInline: true, needsOpenConfirmation: false });
  });

  it('serves the file, ranges, and refuses unknown, revoked, expired or changed grants', async () => {
    const file = path.join(cwd, 'notes.txt');
    fs.writeFileSync(file, '0123456789');
    const { host, tick } = makeHost();
    const g = host.grant('s1', file);
    const full = await host.handleRequest(new Request(g.url));
    expect(full.status).toBe(200);
    expect(await full.text()).toBe('0123456789');
    expect(full.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(full.headers.get('x-content-type-options')).toBe('nosniff');

    const part = await host.handleRequest(new Request(g.url, { headers: { Range: 'bytes=2-4' } }));
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe('bytes 2-4/10');
    expect(await part.text()).toBe('234');
    expect((await host.handleRequest(new Request(g.url, { headers: { Range: 'bytes=50-' } }))).status).toBe(416);

    expect((await host.handleRequest(new Request('skein-preview://file/00000000-0000-0000-0000-000000000000/x'))).status).toBe(404);

    fs.writeFileSync(file, '0123456789-changed');
    expect((await host.handleRequest(new Request(g.url))).status).toBe(409);

    const g2 = host.grant('s1', file);
    tick(PREVIEW_GRANT_TTL_MS + 1);
    expect((await host.handleRequest(new Request(g2.url))).status).toBe(410);

    const g3 = host.grant('s1', file);
    host.revoke(g3.grantId);
    expect((await host.handleRequest(new Request(g3.url))).status).toBe(404);
  });

  it('HTML is served sandboxed with no scripts', async () => {
    const file = path.join(cwd, 'page.html');
    fs.writeFileSync(file, '<script>alert(1)</script>');
    const { host } = makeHost();
    const res = await host.handleRequest(new Request(host.grant('s1', file).url));
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain('sandbox');
    expect(csp).not.toContain('script-src');
  });

  it('file actions: copy path, copy relative path, reveal, open with confirmation for executables', async () => {
    const { host, deps } = makeHost();
    expect(await host.fileAction('s1', codeFile, 'copyPath')).toEqual({ ok: true, text: codeFile });
    expect(await host.fileAction('s1', codeFile, 'copyRelativePath')).toEqual({ ok: true, text: 'src/main.ts' });
    expect(deps.writeClipboard).toHaveBeenLastCalledWith('src/main.ts');
    expect(await host.fileAction('s1', codeFile, 'reveal')).toEqual({ ok: true });
    expect(deps.showItemInFolder).toHaveBeenCalledWith(codeFile);
    expect(await host.fileAction('s1', codeFile, 'open')).toEqual({ ok: true });
    expect(deps.confirmOpen).not.toHaveBeenCalled();

    host.registerVisible('s1', [exeFile]);
    expect(await host.fileAction('s1', exeFile, 'open')).toEqual({ ok: false, cancelled: true });
    expect(deps.confirmOpen).toHaveBeenCalledWith(exeFile);
    expect(deps.openPath).toHaveBeenCalledTimes(1);
    expect((await host.fileAction('s1', exeFile, 'copyRelativePath')).ok).toBe(false);
    expect((await host.fileAction('s1', outsideFile, 'copyPath')).ok).toBe(false);
  });

  it('S20-J: Save as copies the file, Open with / Share go to the system, Copy content reads text only', async () => {
    const dest = path.join(root, 'saved-copy.ts');
    const { host, deps } = makeHost({ saveDialog: vi.fn(async () => dest) });
    expect(await host.fileAction('s1', codeFile, 'saveAs')).toEqual({ ok: true, text: dest });
    expect(fs.readFileSync(dest, 'utf8')).toBe('export const answer = 42;\n');
    expect(deps.saveDialog).toHaveBeenCalledWith('main.ts');

    const cancelled = makeHost();
    expect(await cancelled.host.fileAction('s1', codeFile, 'saveAs')).toEqual({ ok: false, cancelled: true });

    expect(await host.fileAction('s1', codeFile, 'openWith')).toEqual({ ok: true });
    expect(deps.openWith).toHaveBeenCalledWith(codeFile);
    expect(await host.fileAction('s1', codeFile, 'share')).toEqual({ ok: true, text: codeFile });
    expect(deps.shareFile).toHaveBeenCalledWith(codeFile);

    expect(await host.fileAction('s1', codeFile, 'copyContent')).toMatchObject({ ok: true });
    expect(deps.writeClipboard).toHaveBeenLastCalledWith('export const answer = 42;\n');
    const png = path.join(cwd, 'pic.png');
    fs.writeFileSync(png, 'x');
    expect(await host.fileAction('s1', png, 'copyContent')).toMatchObject({ ok: false });
    // Paths the task does not show are refused before any system call.
    expect(await host.fileAction('s1', outsideFile, 'share')).toMatchObject({ ok: false });
    expect(deps.shareFile).toHaveBeenCalledTimes(1);
  });

  it('S22b-D: saves annotated PNG copy without modifying original and detects stale grants', async () => {
    const srcPng = path.join(cwd, 'shot.png');
    const validPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    fs.writeFileSync(srcPng, validPng);
    const { host } = makeHost();

    const grant = host.grant('s1', srcPng);
    expect(host.checkFresh(grant.grantId)).toMatchObject({ fresh: true, status: 200 });

    const res1 = await host.saveAnnotatedImage('s1', srcPng, `data:image/png;base64,${validPng.toString('base64')}`);
    expect(res1.ok).toBe(true);
    expect(res1.name).toBe('shot-annotated.png');
    expect(res1.path).toBe(path.join(cwd, 'shot-annotated.png'));
    expect(fs.readFileSync(srcPng)).toEqual(validPng);

    // Second save creates -2 without overwriting the first annotated copy or original
    const res2 = await host.saveAnnotatedImage('s1', srcPng, validPng.toString('base64'));
    expect(res2.ok).toBe(true);
    expect(res2.name).toBe('shot-annotated-2.png');

    // Invalid PNG rejected
    const bad = await host.saveAnnotatedImage('s1', srcPng, Buffer.from('not-a-png').toString('base64'));
    expect(bad.ok).toBe(false);

    // Modifying source image marks grant stale (409)
    fs.writeFileSync(srcPng, Buffer.concat([validPng, Buffer.from([0])]));
    expect(host.checkFresh(grant.grantId)).toMatchObject({ fresh: false, status: 409 });
  });
});
