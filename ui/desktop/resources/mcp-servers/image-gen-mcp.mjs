// Bundled MCP: image generation through an OpenAI-compatible /images/generations endpoint,
// NVIDIA NIM SDXL, or a local Stable Diffusion WebUI / ComfyUI. Files go to <dataDir>/generated.
import path from 'node:path';
import { runStdioMcpServer } from './mcp-stdio.mjs';
import { formatGenOutput, generateImage, redact } from './image-tools-core.mjs';

const outDir = process.env.SKEIN_GENERATED_DIR || path.join(process.env.SKEIN_CODE_INDEX_DATA_DIR || process.cwd(), 'generated');

runStdioMcpServer({
  name: 'image-gen',
  tools: [
    {
      name: 'generate_image',
      description:
        'Generate one image from a text prompt with the provider chosen in Settings. Saves the file in the app data folder and returns its path; the app shows the image in the chat.',
      inputSchema: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: 'Detailed description of the image' },
          size: { type: 'string', description: 'WIDTHxHEIGHT, 256-2048 per side (default 1024x1024)' },
        },
        required: ['prompt'],
      },
    },
  ],
  handlers: {
    async generate_image(args, { signal }) {
      try {
        return formatGenOutput(await generateImage({ prompt: args.prompt, size: args.size, outDir, signal }));
      } catch (err) {
        throw new Error(redact(err instanceof Error ? err.message : String(err), process.env));
      }
    },
  },
});
