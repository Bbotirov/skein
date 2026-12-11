// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import JSZip from '../../../resources/mcp-servers/ppt/node_modules/jszip';
import { createPresentation, normalizeSpec, targetPath } from '../../../resources/mcp-servers/ppt/ppt-core.mjs';

const today = (() => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
})();

describe('ppt MCP core', () => {
  it('writes a valid .pptx with cover + content slides and never overwrites', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-ppt-'));
    const args = { title: 'Quarterly review', slides: [{ title: 'One', bullets: ['a', 'b'] }, { title: 'Two', notes: 'say this' }, { title: 'Three' }] };
    const first = await createPresentation(args, { baseDir: dir });
    const second = await createPresentation(args, { baseDir: dir });
    expect(path.basename(first.file)).toBe(`Quarterly review-${today}.pptx`);
    expect(path.basename(second.file)).toBe(`Quarterly review-${today} (2).pptx`);
    expect(first.slides).toBe(4);
    const zip = await JSZip.loadAsync(fs.readFileSync(first.file));
    const slides = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
    expect(slides.length).toBe(4);
    expect(await zip.file('ppt/slides/slide2.xml')!.async('string')).toContain('One');
  });

  it('validates the spec with readable errors', () => {
    expect(() => normalizeSpec({ slides: [{ title: 'x' }] })).toThrow(/title is required/);
    expect(() => normalizeSpec({ title: 'x', slides: [] })).toThrow(/non-empty/);
    expect(() => normalizeSpec({ title: 'x', slides: [{}] })).toThrow(/slide 1: title/);
  });

  it('keeps file names inside the folder', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-ppt-name-'));
    expect(path.dirname(targetPath(dir, '..\\..\\evil', 't'))).toBe(dir);
    expect(path.basename(targetPath(dir, '', 'My: deck?', new Date(2026, 11, 12)))).toBe('My deck-2026-12-12.pptx');
  });
});

describe('ppt artifact parsing', () => {
  it('reads the saved path and slide count, and keeps it relative to the task folder', async () => {
    const { parsePptOutput, relativeInside } = await import('../../renderer/components/transcript/PptArtifact');
    expect(parsePptOutput('Saved presentation: C:\\p\\Deck.pptx\nSlides: 4 (cover + 3)\nSize: 1 bytes')).toEqual({ file: 'C:\\p\\Deck.pptx', slides: 4 });
    expect(parsePptOutput('nothing')).toBeNull();
    expect(relativeInside('C:\\P', 'c:\\p\\sub\\Deck.pptx')).toBe('sub/Deck.pptx');
    expect(relativeInside('C:\\p', 'C:\\other\\Deck.pptx')).toBeNull();
  });
});
