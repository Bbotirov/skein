// PDF text page by page.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

function pageText(content) {
  let out = '';
  let lastY = null;
  for (const item of content.items) {
    const y = item.transform[5];
    if (lastY !== null && lastY !== y) out += '\n';
    out += item.str;
    lastY = y;
  }
  return out;
}

export async function readPdf(buffer) {
  // The package entry point of pdf-parse 1.1.1 runs a self-test when loaded without a parent module;
  // the library file does not.
  const pdfParse = require('pdf-parse/lib/pdf-parse.js');
  const pages = [];
  // Small files come from Node's shared Buffer pool (byteOffset != 0); pdf.js 1.10 reads the whole
  // underlying ArrayBuffer, so hand it a copy that owns its memory.
  const { numpages } = await pdfParse(new Uint8Array(buffer), {
    pagerender: async (page) => {
      const text = pageText(await page.getTextContent({ normalizeWhitespace: false, disableCombineTextItems: false }));
      pages[page.pageIndex] = text;
      return text;
    },
  });
  return Array.from({ length: numpages }, (_, i) => pages[i] ?? '');
}
