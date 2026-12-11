// Pure helpers for the ppt MCP: validates a deck spec, renders it with pptxgenjs and saves it inside the workspace.
import fs from 'node:fs';
import path from 'node:path';
import PptxGenJS from 'pptxgenjs';

export const MAX_SLIDES = 40;
export const MAX_BULLETS = 12;

const THEMES = {
  graphite: { bg: '1F2023', title: 'F2F2F2', text: 'D6D6D6', accent: '8DC6EC' },
  light: { bg: 'FFFFFF', title: '1F2023', text: '3A3C40', accent: '2F6FB2' },
};

function clean(value, max) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .trim()
    .slice(0, max);
}

export function normalizeSpec(input) {
  const spec = input && typeof input === 'object' ? input : {};
  const title = clean(spec.title, 200);
  if (!title) throw new Error('title is required');
  const slides = Array.isArray(spec.slides) ? spec.slides : [];
  if (slides.length === 0) throw new Error('slides must be a non-empty list');
  if (slides.length > MAX_SLIDES) throw new Error(`at most ${MAX_SLIDES} slides`);
  return {
    title,
    subtitle: clean(spec.subtitle, 300),
    theme: spec.theme === 'light' ? 'light' : 'graphite',
    slides: slides.map((s, i) => {
      const slide = s && typeof s === 'object' ? s : {};
      const t = clean(slide.title, 200);
      if (!t) throw new Error(`slide ${i + 1}: title is required`);
      const bullets = (Array.isArray(slide.bullets) ? slide.bullets : [])
        .map((b) => clean(b, 400))
        .filter(Boolean)
        .slice(0, MAX_BULLETS);
      return { title: t, bullets, notes: clean(slide.notes, 2000) };
    }),
  };
}

/** File name in the workspace: sanitized, always .pptx, never overwrites an existing file. */
export function targetPath(baseDir, fileName, title, now = new Date()) {
  const stem =
    String(fileName || title || 'presentation')
      .replace(/\.pptx$/i, '')
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'presentation';
  const pad = (n) => String(n).padStart(2, '0');
  const dated = `${stem}-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  // an existing deck is never overwritten: a repeat run on the same day gets " (2)", " (3)", ...
  let candidate = path.join(baseDir, `${dated}.pptx`);
  for (let n = 2; fs.existsSync(candidate); n += 1) candidate = path.join(baseDir, `${dated} (${n}).pptx`);
  return candidate;
}

export async function renderDeck(spec) {
  const theme = THEMES[spec.theme];
  const pres = new PptxGenJS();
  pres.layout = 'LAYOUT_16x9';
  pres.title = spec.title;

  const cover = pres.addSlide();
  cover.background = { color: theme.bg };
  cover.addShape('rect', { x: 0.6, y: 2.45, w: 1.2, h: 0.06, fill: { color: theme.accent }, line: { color: theme.accent } });
  cover.addText(spec.title, { x: 0.6, y: 1.2, w: 8.8, h: 1.2, fontSize: 36, bold: true, color: theme.title, fontFace: 'Segoe UI' });
  if (spec.subtitle) cover.addText(spec.subtitle, { x: 0.6, y: 2.7, w: 8.8, h: 0.9, fontSize: 18, color: theme.text, fontFace: 'Segoe UI' });

  for (const s of spec.slides) {
    const slide = pres.addSlide();
    slide.background = { color: theme.bg };
    slide.addText(s.title, { x: 0.6, y: 0.35, w: 8.8, h: 0.8, fontSize: 26, bold: true, color: theme.title, fontFace: 'Segoe UI' });
    slide.addShape('rect', { x: 0.6, y: 1.15, w: 0.9, h: 0.05, fill: { color: theme.accent }, line: { color: theme.accent } });
    if (s.bullets.length > 0) {
      slide.addText(
        s.bullets.map((b) => ({ text: b, options: { bullet: true, breakLine: true } })),
        { x: 0.6, y: 1.4, w: 8.8, h: 3.8, fontSize: 18, color: theme.text, fontFace: 'Segoe UI', valign: 'top', paraSpaceAfter: 6 },
      );
    }
    if (s.notes) slide.addNotes(s.notes);
  }
  return pres.write({ outputType: 'nodebuffer' });
}

export async function createPresentation(args, { baseDir }) {
  const spec = normalizeSpec(args);
  const root = path.resolve(baseDir);
  fs.mkdirSync(root, { recursive: true });
  const file = targetPath(root, args?.file_name, spec.title);
  const buffer = await renderDeck(spec);
  fs.writeFileSync(file, buffer);
  return { file, slides: spec.slides.length + 1, bytes: buffer.length };
}
