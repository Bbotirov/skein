// stdio MCP "docs-reader": plain text from documents, spreadsheets, scans, mail, archives and databases (offline).
import { runStdioMcpServer } from '../mcp-stdio.mjs';
import { DEFAULT_MAX_CHARS, formatDocument, readDocument } from './docs-reader-core.mjs';

const BASE_DIR = process.env.SKEIN_WORKSPACE || process.cwd();

runStdioMcpServer({
  name: 'docs-reader',
  tools: [
    {
      name: 'read_document',
      description:
        'Read any local file that is not plain source code as text: PDF (scans are recognized), Word, Excel, PowerPoint, ' +
        'OpenDocument, RTF, EPUB/FB2, e-mail (EML/MSG), Jupyter notebooks, HTML, text in any encoding, pictures (OCR), ' +
        'archives (file list, or one file with `entry`) and SQLite databases (schema and sample rows). ' +
        'Long documents: search with `query`, take `pages` or a `sheet`, or continue with `offset`.',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Absolute path to the file.' },
          pages: { type: 'string', description: 'Pages, slides or chapters to read: "3", "3-7", "1,4-6".' },
          sheet: { type: 'string', description: 'Spreadsheet sheet: its name or number.' },
          query: { type: 'string', description: 'Return only the places that contain this text, with their page.' },
          entry: { type: 'string', description: 'File inside a ZIP archive to read.' },
          offset: { type: 'number', description: 'Character to start from, to continue a long text.' },
          max_chars: {
            type: 'number',
            description: `Maximum characters of text to return (default ${DEFAULT_MAX_CHARS}).`,
          },
        },
        required: ['path'],
      },
    },
  ],
  handlers: {
    read_document: async ({ path, max_chars: maxChars, offset, pages, sheet, query, entry }) =>
      formatDocument(await readDocument(path, { baseDir: BASE_DIR, maxChars, offset, pages, sheet, query, entry })),
  },
});
