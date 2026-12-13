import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { RENDERER_WRITE_MAX_BYTES, checkRendererPath, checkRendererWrite } from './rendererWrite';

const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skein-home-')));
const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skein-out-')));
afterAll(() => {
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(outside, { recursive: true, force: true });
});

describe('S25 L-P1 renderer write-file checks', () => {
  it('accepts small text files under home, new folders included', () => {
    expect(checkRendererWrite(path.join(home, 'a', 'notes.md'), 'hi', home).file).toBe(path.join(home, 'a', 'notes.md'));
    expect(checkRendererPath(path.join(home, 'new', 'dir'), home, 'dir')).toBe(path.join(home, 'new', 'dir'));
  });

  it('refuses relative, outside, network, executable, oversized and non-text input', () => {
    expect(() => checkRendererWrite('notes.md', 'x', home)).toThrow(/absolute/);
    expect(() => checkRendererWrite(path.join(outside, 'a.md'), 'x', home)).toThrow(/home folder/);
    expect(() => checkRendererWrite(path.join(home, '..', path.basename(outside), 'a.md'), 'x', home)).toThrow(/home folder/);
    expect(() => checkRendererWrite('\\\\server\\share\\a.md', 'x', home)).toThrow(/network/);
    expect(() => checkRendererWrite(path.join(home, 'run.exe'), 'x', home)).toThrow(/file type/);
    expect(() => checkRendererWrite(path.join(home, 'run.ps1'), 'x', home)).toThrow(/file type/);
    expect(() => checkRendererWrite(path.join(home, 'big.txt'), 'x'.repeat(RENDERER_WRITE_MAX_BYTES + 1), home)).toThrow(/larger/);
    expect(() => checkRendererWrite(path.join(home, 'a.txt'), { a: 1 }, home)).toThrow(/text/);
    expect(() => checkRendererPath(42, home, 'file')).toThrow(/non-empty/);
  });

  it('refuses a junction inside home that leads outside', () => {
    const link = path.join(home, 'escape');
    try {
      fs.symlinkSync(outside, link, 'junction');
    } catch {
      return;
    }
    expect(() => checkRendererWrite(path.join(link, 'a.md'), 'x', home)).toThrow(/home folder/);
  });
});
