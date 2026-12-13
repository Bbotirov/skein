import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createLocalSite, listLocalSites, sanitizeSiteSlug } from '../sitesHost';

const tempDirs: string[] = [];

function makeTempWorkspace(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-sites-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('sitesHost', () => {
  it('sanitizes slugs and creates valid UTF-8 HTML5 starter sites under <workspace>/sites', () => {
    const ws = makeTempWorkspace();
    expect(sanitizeSiteSlug('Landing Page 01')).toBe('landing-page-01');
    expect(() => sanitizeSiteSlug('...')).toThrow();
    expect(() => sanitizeSiteSlug('')).toThrow();

    const created = createLocalSite(ws, 'Landing Page 01');
    expect(created.slug).toBe('landing-page-01');
    expect(fs.existsSync(created.indexPath)).toBe(true);
    const html = fs.readFileSync(created.indexPath, 'utf8');
    expect(html.charCodeAt(0)).not.toBe(0xfeff);
    expect(html).toContain('<meta name="author" content="Bbotirov" />');
    expect(html).toContain('Landing Page 01');

    expect(() => createLocalSite(ws, 'Landing Page 01')).toThrow(/already exists/);
  });

  it('lists sites from sites/, root index.html, and workspace subfolders, blocking symlink escapes', () => {
    const ws = makeTempWorkspace();
    const outside = makeTempWorkspace();
    fs.writeFileSync(path.join(outside, 'index.html'), '<h1>Outside</h1>', 'utf8');
    fs.writeFileSync(path.join(ws, 'index.html'), '<h1>Root</h1>', 'utf8');
    fs.mkdirSync(path.join(ws, 'docs-site'));
    fs.writeFileSync(path.join(ws, 'docs-site', 'index.html'), '<h1>Docs</h1>', 'utf8');
    createLocalSite(ws, 'alpha');

    try {
      fs.symlinkSync(outside, path.join(ws, 'sites', 'escaped'), 'junction');
    } catch {
      // Symlink creation can be unprivileged on some Windows setups
    }

    const listed = listLocalSites(ws);
    const slugs = listed.map((s) => s.slug);
    expect(slugs).toContain('_root');
    expect(slugs).toContain('docs-site');
    expect(slugs).toContain('alpha');
    expect(slugs).not.toContain('escaped');
  });
});
