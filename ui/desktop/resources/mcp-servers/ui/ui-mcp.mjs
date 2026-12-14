// stdio MCP "ui": creates and updates interactive HTML artifacts in the task folder.
import { runStdioMcpServer } from '../mcp-stdio.mjs';
import { createUiArtifact, getUiState, saveUiState, updateUiArtifact } from './ui-core.mjs';

const BASE_DIR = process.env.SKEIN_WORKSPACE || process.cwd();

runStdioMcpServer({
  name: 'ui',
  tools: [
    {
      name: 'ui_create_artifact',
      description:
        'Create an interactive HTML UI artifact in the task folder (<workspace>/.skein-ui/<id>.html). ' +
        'The HTML runs sandboxed in the chat with window.skeinApp ({ callTool, saveState, loadState, resize }).',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Optional artifact id (alphanumeric, -, _).' },
          title: { type: 'string', description: 'Short card title shown in chat.' },
          html: { type: 'string', description: 'Self-contained HTML document for the interactive artifact.' },
          allowedTools: {
            type: 'array',
            items: { type: 'string' },
            description: 'Optional allowlisted tools callable from the artifact (defaults to ui_save_state, ui_get_state).',
          },
          initialState: { type: 'object', description: 'Optional initial JSON state persisted alongside the HTML.' },
        },
        required: ['title', 'html'],
      },
    },
    {
      name: 'ui_update_artifact',
      description: 'Update an existing interactive HTML UI artifact or its persisted state.',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Artifact id to update.' },
          title: { type: 'string' },
          html: { type: 'string' },
          state: { type: 'object' },
          allowedTools: { type: 'array', items: { type: 'string' } },
        },
        required: ['id'],
      },
    },
    {
      name: 'ui_get_state',
      description: 'Read the persisted JSON state of an interactive UI artifact.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' } },
        required: ['id'],
      },
    },
    {
      name: 'ui_save_state',
      description: 'Save the JSON state of an interactive UI artifact.',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          state: { type: 'object' },
        },
        required: ['id', 'state'],
      },
    },
  ],
  handlers: {
    ui_create_artifact: (args) => createUiArtifact(args, { baseDir: BASE_DIR }).text,
    ui_update_artifact: (args) => updateUiArtifact(args, { baseDir: BASE_DIR }).text,
    ui_get_state: (args) => JSON.stringify(getUiState(args, { baseDir: BASE_DIR })),
    ui_save_state: (args) => JSON.stringify(saveUiState(args, { baseDir: BASE_DIR })),
  },
});
