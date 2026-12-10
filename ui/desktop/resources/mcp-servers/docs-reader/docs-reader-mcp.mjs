// stdio MCP "docs-reader": plain text from PDF / DOCX attachments (pdf-parse + mammoth, offline).
import { runStdioMcpServer } from '../mcp-stdio.mjs';
import { DEFAULT_MAX_CHARS, formatDocument, readDocument } from './docs-reader-core.mjs';

const BASE_DIR = process.env.SKEIN_WORKSPACE || process.cwd();

runStdioMcpServer({
  name: 'docs-reader',
  tools: [
    {
      name: 'read_document',
      description:
        'Extract the plain text of a local PDF or DOCX file (for example a file the user attached). ' +
        'Pass the absolute path. Returns the file path, type, page count (PDF) and the text.',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Absolute path to a .pdf or .docx file.' },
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
    read_document: async (args) =>
      formatDocument(await readDocument(args.path, { baseDir: BASE_DIR, maxChars: args.max_chars })),
  },
});
