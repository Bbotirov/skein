// Bundled MCP: web image search (DuckDuckGo without a key; Brave or SerpAPI with a key from env/vault).
import { runStdioMcpServer } from './mcp-stdio.mjs';
import { formatSearchOutput, redact, searchImages, MAX_RESULTS } from './image-tools-core.mjs';

runStdioMcpServer({
  name: 'image-search',
  tools: [
    {
      name: 'search_images',
      description:
        'Search the web for images. Returns title, page URL, thumbnail and source for each result; the app shows them as an image grid. Use for "find pictures of ..." requests.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'What to search for' },
          max_results: { type: 'number', description: `How many results (1-${MAX_RESULTS}, default 8)` },
        },
        required: ['query'],
      },
    },
  ],
  handlers: {
    async search_images(args, { signal }) {
      try {
        const res = await searchImages({ query: args.query, maxResults: args.max_results, signal });
        return formatSearchOutput(res);
      } catch (err) {
        throw new Error(redact(err instanceof Error ? err.message : String(err), process.env));
      }
    },
  },
});
