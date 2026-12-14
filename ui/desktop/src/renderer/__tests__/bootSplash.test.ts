import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const DESKTOP_DIR = path.resolve(__dirname, '..', '..', '..');

describe('P6 & P8 black boot splash and loading clarity', () => {
  it('forces pure black #000000 splash background without light-mode override in root and renderer index.html', () => {
    for (const rel of ['index.html', path.join('src', 'renderer', 'index.html')]) {
      const html = fs.readFileSync(path.join(DESKTOP_DIR, rel), 'utf8');
      expect(html).toContain('--qoder-boot-bg: #000000;');
      expect(html).not.toMatch(/prefers-color-scheme:\s*light/i);
      expect(html).not.toContain('#f6f6f3');
      expect(html).toContain('--qoder-boot-logo-base: rgba(232, 234, 237, 0.78);');
      expect(html).toContain('--qoder-boot-logo-sweep: rgba(242, 241, 232, 0.65);');
    }
  });

  it('includes Skein title, status text, visible spinner, slow-path container, and reduced-motion rules on splash', () => {
    for (const rel of ['index.html', path.join('src', 'renderer', 'index.html')]) {
      const html = fs.readFileSync(path.join(DESKTOP_DIR, rel), 'utf8');
      expect(html).toContain('aria-busy="true"');
      expect(html).toContain('<div class="qoder-boot-title">Skein</div>');
      expect(html).toContain('id="qoder-boot-status"');
      expect(html).toContain('class="qoder-boot-spinner"');
      expect(html).toContain('id="qoder-boot-slow"');
      expect(html).toContain('prefers-reduced-motion: reduce');
    }
    const rootHtml = fs.readFileSync(path.join(DESKTOP_DIR, 'index.html'), 'utf8');
    expect(rootHtml).toContain('navigator.language');
    expect(rootHtml).toContain('Загрузка…');
  });

  it('sets main BrowserWindow backgroundColor to pure black #000000', () => {
    const mainTs = fs.readFileSync(path.join(DESKTOP_DIR, 'src', 'main.ts'), 'utf8');
    expect(mainTs).toContain("backgroundColor: '#000000',");
    expect(mainTs).not.toContain("backgroundColor: '#10110e',");
  });
});
