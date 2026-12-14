import { describe, expect, it } from 'vitest';
import {
  BROWSER_BLANK_URL,
  formatSnapshotForAgent,
  isExternalAppScheme,
  sanitizeDownloadFilename,
  validateBrowserUrl,
} from '../inAppBrowser';
import { classifyComputerTool } from '../computerUse';

describe('inAppBrowser URL & scheme validation', () => {
  it('accepts http, https, localhost, and 127.0.0.1 URLs', () => {
    expect(validateBrowserUrl('https://example.com/path?a=1')).toEqual({
      ok: true,
      url: 'https://example.com/path?a=1',
    });
    expect(validateBrowserUrl('http://localhost:3000/app')).toEqual({
      ok: true,
      url: 'http://localhost:3000/app',
    });
    expect(validateBrowserUrl('http://127.0.0.1:8080/health')).toEqual({
      ok: true,
      url: 'http://127.0.0.1:8080/health',
    });
  });

  it('forbids file:// and local filesystem/UNC paths', () => {
    for (const raw of [
      'file:///C:/Windows/win.ini',
      'FILE://localhost/etc/passwd',
      'C:\\Users\\user\\secret.txt',
      'D:/work/index.html',
      '\\\\server\\share\\file.txt',
    ]) {
      const res = validateBrowserUrl(raw, { normalizeAddressBar: true });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.code).toBe('file-forbidden');
    }
  });

  it('forbids javascript:, data:, vbscript:, devtools:, and skein-preview: schemes', () => {
    for (const raw of [
      'javascript:alert(1)',
      'data:text/html,<h1>xss</h1>',
      'vbscript:msgbox(1)',
      'devtools://devtools/bundled/inspector.html',
      'skein-preview://file/123/test.png',
    ]) {
      const res = validateBrowserUrl(raw, { normalizeAddressBar: true });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.code).toBe('scheme-forbidden');
    }
  });

  it('detects external app schemes like mailto: and tel:', () => {
    expect(isExternalAppScheme('mailto:test@example.com')).toBe('mailto');
    expect(isExternalAppScheme('tel:+15551234')).toBe('tel');
    expect(isExternalAppScheme('https://example.com')).toBeNull();
    expect(isExternalAppScheme('file:///C:/a.txt')).toBeNull();

    const mail = validateBrowserUrl('mailto:test@example.com');
    expect(mail.ok).toBe(false);
    if (!mail.ok) {
      expect(mail.code).toBe('external-scheme');
      expect(mail.scheme).toBe('mailto');
    }
  });

  it('normalizes address bar inputs and respects allowBlank', () => {
    expect(validateBrowserUrl('localhost:5173/docs', { normalizeAddressBar: true })).toEqual({
      ok: true,
      url: 'http://localhost:5173/docs',
    });
    expect(validateBrowserUrl('example.com/guide', { normalizeAddressBar: true })).toEqual({
      ok: true,
      url: 'https://example.com/guide',
    });
    expect(validateBrowserUrl(BROWSER_BLANK_URL).ok).toBe(false);
    expect(validateBrowserUrl(BROWSER_BLANK_URL, { allowBlank: true })).toEqual({
      ok: true,
      url: BROWSER_BLANK_URL,
    });
  });

  it('sanitizes download filenames safely', () => {
    expect(sanitizeDownloadFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeDownloadFilename('report<2026>?.pdf')).toBe('report_2026_.pdf');
    expect(sanitizeDownloadFilename('...')).toBe('download.bin');
    expect(sanitizeDownloadFilename('\u0000bad\u001fname.txt')).toBe('_bad_name.txt');
  });

  it('formats interactive snapshot refs cleanly and never triggers desktop HUD', () => {
    const text = formatSnapshotForAgent({
      tabId: 'tab-1',
      url: 'http://127.0.0.1:9000/',
      title: 'Test Page',
      generation: 3,
      elements: [
        { ref: 'e1', tag: 'button', role: 'button', name: 'Increment', text: 'Increment' },
        { ref: 'e2', tag: 'input', role: 'textbox', name: '', text: '', type: 'text', placeholder: 'Enter note' },
      ],
      textPreview: 'Hello world',
    });
    expect(text).toContain('Page: Test Page');
    expect(text).toContain('Snapshot generation: 3');
    expect(text).toContain('[e1] button "Increment"');
    expect(text).toContain('[e2] textbox (type=text, placeholder="Enter note")');
    expect(text).toContain('Hello world');

    expect(classifyComputerTool('browser__browser_navigate', 'browser')).toBeNull();
    expect(classifyComputerTool('browser__browser_click', 'browser')).toBeNull();
    expect(classifyComputerTool('browser_snapshot')).toBeNull();
  });
});
