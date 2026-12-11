// stdio MCP "ppt": creates .pptx presentations in the task folder (pptxgenjs, offline).
import { runStdioMcpServer } from '../mcp-stdio.mjs';
import { createPresentation, MAX_BULLETS, MAX_SLIDES } from './ppt-core.mjs';

const BASE_DIR = process.env.SKEIN_WORKSPACE || process.cwd();

runStdioMcpServer({
  name: 'ppt',
  tools: [
    {
      name: 'create_presentation',
      description:
        'Create a PowerPoint (.pptx) file in the task folder: a cover slide plus one slide per item in `slides` ' +
        '(title, bullet points, optional speaker notes). Returns the absolute path of the saved file.',
      inputSchema: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Presentation title (cover slide).' },
          subtitle: { type: 'string', description: 'Optional cover subtitle.' },
          file_name: { type: 'string', description: 'Optional file name without folders; .pptx is added. Existing files are never overwritten.' },
          theme: { type: 'string', enum: ['graphite', 'light'], description: 'Color theme (default graphite).' },
          slides: {
            type: 'array',
            description: `Content slides (1-${MAX_SLIDES}).`,
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                bullets: { type: 'array', items: { type: 'string' }, description: `Up to ${MAX_BULLETS} bullet points.` },
                notes: { type: 'string', description: 'Speaker notes.' },
              },
              required: ['title'],
            },
          },
        },
        required: ['title', 'slides'],
      },
    },
  ],
  handlers: {
    create_presentation: async (args) => {
      const res = await createPresentation(args, { baseDir: BASE_DIR });
      return `Saved presentation: ${res.file}\nSlides: ${res.slides} (cover + ${res.slides - 1})\nSize: ${res.bytes} bytes`;
    },
  },
});
