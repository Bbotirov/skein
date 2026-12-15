// Bundled stdio MCP "record": Record & Replay (Windows event stream) as seen by the agent.
// The main process owns the session, timer, loopback endpoint and artifacts; this server forwards
// event_stream_start / event_stream_status / event_stream_stop and event_stream_create_skill.
import { runStdioMcpServer } from './mcp-stdio.mjs';

const baseUrl = (process.env.SKEIN_RECORD_REPLAY_URL || '').replace(/\/+$/, '');
const token = process.env.SKEIN_RECORD_REPLAY_TOKEN || '';

async function callHost(route, body = {}) {
  if (!baseUrl || !token) {
    throw new Error('Record & Replay is not available in this session (loopback endpoint is not configured)');
  }
  let resp;
  try {
    resp = await fetch(`${baseUrl}${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Skein-Token': token },
      body: JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    throw new Error(`Record & Replay host did not answer: ${err instanceof Error ? err.message : String(err)}`);
  }
  let json = {};
  try {
    json = await resp.json();
  } catch {
    json = {};
  }
  if (!resp.ok) throw new Error(String(json?.error || `Record & Replay host returned HTTP ${resp.status}`));
  return json;
}

const TOOLS = [
  {
    name: 'event_stream_start',
    description:
      'Start recording the user demonstration into a Windows event stream (events.jsonl + session.json). ' +
      'Call only when the user is ready to demonstrate. After a successful start tell the user the time limit and that the recording bar can stop & keep or discard, then end the turn.',
    inputSchema: {
      type: 'object',
      properties: {
        max_duration_seconds: { type: 'number', description: 'Recording time limit in seconds (1–3600, default 1800).' },
        screenshot_mode: {
          type: 'string',
          enum: ['off', 'window_changes', 'interaction_settled'],
          description: 'When to capture screenshots (default off).',
        },
      },
    },
  },
  {
    name: 'event_stream_status',
    description:
      'Return the active recording status (isRecording, paths, time limit, settings) or, when idle, the last finished recording with its endReason. Only call while recording when the user explicitly asks or for recovery.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'event_stream_stop',
    description: 'Stop the active recording and keep it on the user\'s behalf (the user asked to stop the recording). Without an active recording returns the last status.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'event_stream_create_skill',
    description:
      'Create a reusable skill from a finished recording through the app skills host. Provide a unique kebab-case name, a trigger description and the SKILL.md body derived from events.jsonl (never include secrets or recording paths).',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'kebab-case skill name.' },
        description: { type: 'string', description: 'When the skill should trigger.' },
        body: { type: 'string', description: 'Markdown instructions body of SKILL.md.' },
      },
      required: ['name', 'description', 'body'],
    },
  },
];

runStdioMcpServer({
  name: 'record',
  tools: TOOLS,
  handlers: {
    async event_stream_start(args) {
      const payload = {};
      if (args && args.max_duration_seconds !== undefined) payload.max_duration_seconds = args.max_duration_seconds;
      if (args && args.screenshot_mode !== undefined) payload.screenshot_mode = args.screenshot_mode;
      return JSON.stringify(await callHost('/mcp/start', payload));
    },
    async event_stream_status() {
      return JSON.stringify(await callHost('/mcp/status', {}));
    },
    async event_stream_stop() {
      return JSON.stringify(await callHost('/mcp/stop', {}));
    },
    async event_stream_create_skill(args) {
      const payload = {
        name: args?.name,
        description: args?.description,
        body: args?.body,
        ...(Array.isArray(args?.allowed_tools) ? { allowed_tools: args.allowed_tools } : {}),
      };
      return JSON.stringify(await callHost('/mcp/create-skill', payload));
    },
  },
});
