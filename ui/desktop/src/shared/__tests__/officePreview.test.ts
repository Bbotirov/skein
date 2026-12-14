import { describe, expect, it } from 'vitest';
import {
  extractPptxSlideOutline,
  parseCsv,
  parseOfficeHtmlToNodes,
  sanitizeOfficeHtml,
  sortSlidePaths,
} from '../officePreview';

describe('shared/officePreview', () => {
  it('parses RFC 4180 CSV with quoted fields, escaped quotes, newlines, and delimiters', () => {
    const csv = '\uFEFFname,note,amount\r\n"Doe, Jane","Line 1\nLine ""2""",100\r\nBob,Simple,200\n';
    const parsed = parseCsv(csv);
    expect(parsed.delimiter).toBe(',');
    expect(parsed.totalRows).toBe(3);
    expect(parsed.totalCols).toBe(3);
    expect(parsed.rows).toEqual([
      ['name', 'note', 'amount'],
      ['Doe, Jane', 'Line 1\nLine "2"', '100'],
      ['Bob', 'Simple', '200'],
    ]);

    const tsv = parseCsv('a\tb\n1\t2', { ext: '.tsv' });
    expect(tsv.delimiter).toBe('\t');
    expect(tsv.rows).toEqual([['a', 'b'], ['1', '2']]);

    const semi = parseCsv('col1;col2\n10;20\n30;40');
    expect(semi.delimiter).toBe(';');
    expect(semi.rows).toEqual([['col1', 'col2'], ['10', '20'], ['30', '40']]);
  });

  it('sanitizes dangerous HTML tags, event handlers, and unsafe URLs', () => {
    const dirty =
      '<h1 onclick="alert(1)">Title</h1>' +
      '<script>evil()</script>' +
      '<iframe src="https://evil.test"></iframe>' +
      '<p><a href="javascript:alert(1)">bad</a> <a href="https://example.com">ok</a></p>' +
      '<img src="data:text/html,<script>1</script>" alt="bad"><img src="data:image/png;base64,AAAA" alt="ok">';
    const clean = sanitizeOfficeHtml(dirty);
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('<iframe');
    expect(clean).not.toContain('onclick');
    expect(clean).not.toContain('javascript:');
    expect(clean).not.toContain('data:text/html');
    expect(clean).toContain('href="https://example.com"');
    expect(clean).toContain('src="data:image/png;base64,AAAA"');

    const nodes = parseOfficeHtmlToNodes(clean);
    expect(nodes.some((n) => n.kind === 'element' && n.tag === 'h1')).toBe(true);
    expect(nodes.some((n) => n.kind === 'element' && n.tag === 'script')).toBe(false);
  });

  it('sorts PPTX slide paths numerically and extracts slide title, bullets, and speaker notes', () => {
    expect(
      sortSlidePaths(['ppt/slides/slide10.xml', 'ppt/slides/slide2.xml', 'ppt/slides/slide1.xml', 'ppt/notesSlides/notesSlide1.xml']),
    ).toEqual(['ppt/slides/slide1.xml', 'ppt/slides/slide2.xml', 'ppt/slides/slide10.xml']);

    const slideXml =
      '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
      '<p:cSld><p:spTree>' +
      '<p:sp><p:nvSpPr><p:nvPr><p:ph type="ctrTitle"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Q4 &amp; Roadmap</a:t></a:r></a:p></p:txBody></p:sp>' +
      '<p:sp><p:nvSpPr><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Ship Canvas</a:t></a:r></a:p><a:p><a:r><a:t>Ship Office</a:t></a:r></a:p></p:txBody></p:sp>' +
      '</p:spTree></p:cSld></p:sld>';
    const notesXml =
      '<p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
      '<p:cSld><p:spTree>' +
      '<p:sp><p:nvSpPr><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>1</a:t></a:r></a:p></p:txBody></p:sp>' +
      '<p:sp><p:nvSpPr><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Remind audience of outline mode.</a:t></a:r></a:p></p:txBody></p:sp>' +
      '</p:spTree></p:cSld></p:notes>';

    expect(extractPptxSlideOutline(slideXml, notesXml, 1)).toEqual({
      index: 1,
      title: 'Q4 & Roadmap',
      body: ['Ship Canvas', 'Ship Office'],
      notes: 'Remind audience of outline mode.',
    });
  });
});
