// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { writeUtf8NoBomAtomic } from '../providerConfig';

const baseDir = path.join(process.cwd(), 'node_modules', '.cache', 'atomic-no-spin-test');
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(baseDir, { recursive: true, force: true });
});

describe('writeUtf8NoBomAtomic without main-thread busy-wait', () => {
  it('does not spin-wait on persistent EPERM and still writes full content without leftover tmp', () => {
    fs.mkdirSync(baseDir, { recursive: true });
    const file = path.join(baseDir, 'settings.json');
    const eperm = Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
    vi.spyOn(fs, 'renameSync').mockImplementation(() => { throw eperm; });

    const t0 = performance.now();
    writeUtf8NoBomAtomic(file, '{"ok":true,"text":"привет"}');
    const elapsed = performance.now() - t0;

    expect(elapsed).toBeLessThan(60);
    expect(fs.readFileSync(file, 'utf8')).toBe('{"ok":true,"text":"привет"}');
    const leftovers = fs.readdirSync(baseDir).filter((n) => n.endsWith('.tmp'));
    expect(leftovers).toEqual([]);
  });

  it('uses atomic rename retry when transient EPERM clears immediately', () => {
    fs.mkdirSync(baseDir, { recursive: true });
    const file = path.join(baseDir, 'state.json');
    const orig = fs.renameSync;
    let attempts = 0;
    vi.spyOn(fs, 'renameSync').mockImplementation((src, dst) => {
      attempts += 1;
      if (attempts === 1) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
      return orig(src, dst);
    });
    writeUtf8NoBomAtomic(file, '{"n":1}');
    expect(attempts).toBe(2);
    expect(fs.readFileSync(file, 'utf8')).toBe('{"n":1}');
  });
});
