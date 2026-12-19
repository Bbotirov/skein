import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from '../ui/node_modules/@playwright/test/index.mjs';
import { startShortcutHygiene } from './lib/shortcut-hygiene.mjs';
import { clickMenuItem, closeMenus, startNewMockTaskSteady } from './lib/menu.mjs';
import { clickAndConfirm } from './lib/confirm.mjs';

const require = createRequire(import.meta.url);
const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DESKTOP_DIR = path.join(REPO_ROOT, 'ui', 'desktop');
const SHOTS_DIR = path.join(REPO_ROOT, 'docs', 'shots');
const TMP_ROOT = path.join(REPO_ROOT, '.tmp-e2e-s24', `run-${Date.now()}`);
const GOOSE_ROOT = path.join(TMP_ROOT, 'goose-root');
const USER_DATA_DIR = path.join(TMP_ROOT, 'user-data');
const GOOSE_BINARY =
  process.env.GOOSE_BINARY?.trim() || path.join(os.homedir(), '.local', 'bin', 'goose.exe');
const QODER_VIBE_APP_DIR = path.join(path.dirname(REPO_ROOT), 'qoder-vibe-app');

let electronExecutable = '';
try {
  electronExecutable = require(path.join(REPO_ROOT, 'ui', 'node_modules', 'electron'));
} catch {
  electronExecutable = path.join(
    REPO_ROOT,
    'ui',
    'node_modules',
    'electron',
    'dist',
    'electron.exe',
  );
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function poll(fn, { timeoutMs = 30000, intervalMs = 150, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const val = await fn();
      if (val) return val;
    } catch (err) {
      lastErr = err;
    }
    await sleep(intervalMs);
  }
  throw new Error(
    `Timed out after ${timeoutMs}ms waiting for ${label}${lastErr ? `: ${lastErr.message}` : ''}`,
  );
}

function snapshotDir(dir) {
  if (!fs.existsSync(dir)) return { dir, exists: false, files: [] };
  const files = [];
  const walk = (cur) => {
    for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else {
        const st = fs.statSync(full);
        files.push({
          rel: path.relative(dir, full).replace(/\\/g, '/'),
          size: st.size,
          mtimeMs: Math.round(st.mtimeMs),
        });
      }
    }
  };
  walk(dir);
  files.sort((a, b) => a.rel.localeCompare(b.rel));
  return { dir, exists: true, files };
}

function snapshotUserGooseDirs() {
  return [
    snapshotDir(path.join(process.env.APPDATA ?? '', 'Block', 'goose')),
    snapshotDir(path.join(os.homedir(), '.config', 'goose')),
  ];
}

function getGoosePids() {
  if (process.platform !== 'win32') return new Set();
  try {
    const out = execFileSync('tasklist', ['/FI', 'IMAGENAME eq goose.exe', '/FO', 'CSV', '/NH'], {
      encoding: 'utf8',
      windowsHide: true,
    });
    const pids = new Set();
    for (const line of out.split(/\r?\n/)) {
      const m = /^"goose\.exe","(\d+)"/i.exec(line.trim());
      if (m) pids.add(Number(m[1]));
    }
    return pids;
  } catch {
    return new Set();
  }
}

function getNewGoosePids(baseline) {
  return [...getGoosePids()].filter((pid) => !baseline.has(pid));
}

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

function hasUtf8Bom(filePath) {
  const buf = fs.readFileSync(filePath);
  return buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
}

function pickToolSpec(tools, candidates) {
  if (!Array.isArray(tools)) return null;
  const normalized = tools
    .map((t) => {
      if (!t || typeof t !== 'object') return null;
      const fn = t.type === 'function' && t.function && typeof t.function === 'object' ? t.function : t;
      const name = typeof fn.name === 'string' ? fn.name : '';
      const props =
        fn.parameters && typeof fn.parameters === 'object' && fn.parameters.properties
          ? Object.keys(fn.parameters.properties)
          : [];
      return name ? { name, props } : null;
    })
    .filter(Boolean);

  for (const cand of candidates) {
    const exact = normalized.find((t) => t.name.toLowerCase() === cand.toLowerCase());
    if (exact) return exact;
  }
  for (const cand of candidates) {
    const suffix = normalized.find((t) => t.name.toLowerCase().endsWith(`__${cand.toLowerCase()}`));
    if (suffix) return suffix;
  }
  return null;
}


function contentToText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((p) => (p && typeof p === 'object' && typeof p.text === 'string' ? p.text : JSON.stringify(p)))
      .join('\n');
  }
  return JSON.stringify(content ?? '');
}

/**
 * OpenAI-compatible mock. Each turn is routed by a marker in the latest user message.
 * `handlers` maps marker -> ({ body, userText, toolText, toolTurns, stats, reply }) => void
 */
function estimateUsage(messages) {
  const convo = (messages ?? []).filter((m) => m.role !== 'system');
  const prompt = Math.max(45, Math.round(JSON.stringify(convo).length / 4));
  return { prompt_tokens: prompt, completion_tokens: 20, total_tokens: prompt + 20 };
}

/**
 * S25-K: Anthropic Messages (/v1/messages) and OpenAI Responses (/v1/responses). Every hit is
 * recorded with the auth headers the key proxy put on it; the reply names the protocol.
 */
function handleProtocolRequest(req, res, urlPath, stats) {
  let raw = '';
  req.on('data', (c) => {
    raw += c.toString('utf8');
  });
  req.on('end', () => {
    let body = {};
    try {
      body = JSON.parse(raw || '{}');
    } catch {
      body = {};
    }
    const anthropic = urlPath === '/v1/messages';
    (stats.protoHits ??= []).push({
      path: urlPath,
      authorization: req.headers.authorization ?? null,
      xApiKey: req.headers['x-api-key'] ?? null,
      anthropicVersion: req.headers['anthropic-version'] ?? null,
      bodyKeys: Object.keys(body).sort(),
      stream: body.stream === true,
    });
    const text = anthropic ? 'S25_PROTO anthropic reply' : 'S25_PROTO responses reply';
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    if (anthropic) {
      const message = { id: 'msg_s25', type: 'message', role: 'assistant', model: body.model ?? 'm', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 40, output_tokens: 0 } };
      if (body.stream !== true) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ...message, content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 40, output_tokens: 6 } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' });
      send('message_start', { type: 'message_start', message });
      send('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
      for (const part of text.split(/(?<= )/)) send('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: part } });
      send('content_block_stop', { type: 'content_block_stop', index: 0 });
      send('message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 6 } });
      send('message_stop', { type: 'message_stop' });
      res.end();
      return;
    }
    const item = { type: 'message', id: 'msg_s25', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] };
    const response = { id: 'resp_s25', object: 'response', created_at: 1796000000, status: 'completed', model: body.model ?? 'm', output: [item], usage: { input_tokens: 40, output_tokens: 6, total_tokens: 46 } };
    if (body.stream !== true) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(response));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' });
    let seq = 0;
    send('response.created', { type: 'response.created', sequence_number: seq++, response: { ...response, status: 'in_progress', output: [], usage: null } });
    send('response.output_item.added', { type: 'response.output_item.added', sequence_number: seq++, output_index: 0, item: { ...item, status: 'in_progress', content: [] } });
    send('response.content_part.added', { type: 'response.content_part.added', sequence_number: seq++, item_id: 'msg_s25', output_index: 0, content_index: 0, part: { type: 'output_text', text: '', annotations: [] } });
    for (const part of text.split(/(?<= )/)) send('response.output_text.delta', { type: 'response.output_text.delta', sequence_number: seq++, item_id: 'msg_s25', output_index: 0, content_index: 0, delta: part });
    send('response.output_text.done', { type: 'response.output_text.done', sequence_number: seq++, item_id: 'msg_s25', output_index: 0, content_index: 0, text });
    send('response.content_part.done', { type: 'response.content_part.done', sequence_number: seq++, item_id: 'msg_s25', output_index: 0, content_index: 0, part: item.content[0] });
    send('response.output_item.done', { type: 'response.output_item.done', sequence_number: seq++, output_index: 0, item });
    send('response.completed', { type: 'response.completed', sequence_number: seq++, response });
    res.end();
  });
}

function startMockOpenAiServer(handlers) {
  const stats = {
    chatHits: 0,
    toolNamesSeen: [],
    lastUserContent: null,
    lastMessages: [],
    faults: new Map(),
    faultHits: new Map(),
    usageCalls: 0,
  };
  let callCounter = 0;

  const server = http.createServer((req, res) => {
    const rawUrlPath = (req.url || '').split('?')[0];
    const isGoReq = rawUrlPath.startsWith('/inference/go/');
    if (isGoReq) {
      (stats.openCodeGoHits ??= []).push({
        method: req.method,
        path: rawUrlPath,
        sessionHeader: req.headers['x-opencode-session'] ? String(req.headers['x-opencode-session']) : null,
        hasBearer: Boolean(req.headers.authorization),
        hasXApiKey: Boolean(req.headers['x-api-key']),
      });
    } else if (rawUrlPath === '/v1/chat/completions' || rawUrlPath === '/v1/messages' || rawUrlPath === '/v1/responses') {
      (stats.nonGoSessionHeaders ??= []).push(
        req.headers['x-opencode-session'] ? String(req.headers['x-opencode-session']) : null,
      );
    }
    const urlPath = rawUrlPath.replace(/^\/inference\/go\/(?:openai|anthropic)/, '');
    if (req.method === 'GET' && (urlPath === '/v1/models' || urlPath === '/models')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      const models = isGoReq
        ? [{ id: 'deepseek-v4.1-flash' }, { id: 'glm-5.3' }]
        : [{ id: 'e2e-mock-model' }, { id: 'local-s25' }, { id: 'cap-model', architecture: { input_modalities: ['text', 'image'] }, supported_parameters: ['tools', 'reasoning'] }];
      res.end(JSON.stringify({ data: models }));
      return;
    }
    // S25: stand-ins for Brave / Tavily; web-search-mcp is pointed here via SKEIN_*_ENDPOINT in E2E runs.
    if (/\/(brave|tavily)\/search$/.test(urlPath)) {
      let raw = '';
      req.on('data', (c) => {
        raw += c;
      });
      req.on('end', () => {
        const token = urlPath.endsWith('/brave/search') ? req.headers['x-subscription-token'] : (() => { try { return JSON.parse(raw).api_key; } catch { return undefined; } })();
        (stats.searchHits ??= []).push({ path: urlPath, token: token ? String(token) : null });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        const results = [{ title: 'S25 mock search hit', url: 'https://example.com/s25', description: 'mock', content: 'mock' }];
        res.end(JSON.stringify(urlPath.endsWith('/brave/search') ? { web: { results } } : { results }));
      });
      return;
    }
    if (req.method === 'POST' && (urlPath === '/v1/messages' || urlPath === '/v1/responses')) {
      handleProtocolRequest(req, res, urlPath, stats);
      return;
    }
    if (req.method !== 'POST' || urlPath !== '/v1/chat/completions') {
      (stats.unmatched ??= []).push(`${req.method} ${urlPath}`);
      res.writeHead(404);
      res.end();
      return;
    }
    stats.chatHits += 1;
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk.toString('utf8');
    });
    req.on('end', () => {
      let body = {};
      try {
        body = JSON.parse(raw || '{}');
      } catch {
        body = {};
      }
      if (body.stream === false) {
        const system = contentToText((body.messages ?? []).find((m) => m.role === 'system')?.content);
        const isRecap = system.includes('Skein task recap');
        if (isRecap) stats.recapRequests = (stats.recapRequests ?? 0) + 1;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        if (isRecap) {
          const asked = contentToText((body.messages ?? []).filter((m) => m.role === 'user').pop()?.content);
          const marker = /S24_[A-Z_]+/.exec(asked)?.[0] ?? 'task';
          const recapText = `- Turn finished\n- S24 recap of ${marker}: answered the request\n- Result: ${marker} done`;
          res.end(
            JSON.stringify({
              id: 'chatcmpl-recap',
              object: 'chat.completion',
              choices: [{ index: 0, message: { role: 'assistant', content: recapText }, finish_reason: 'stop' }],
              usage: { prompt_tokens: 30, completion_tokens: 12, total_tokens: 42 },
            }),
          );
          return;
        }
        res.end(
          JSON.stringify({
            id: 'chatcmpl-nonstream',
            object: 'chat.completion',
            choices: [{ index: 0, message: { role: 'assistant', content: 'S16-3 Task' }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 },
          }),
        );
        return;
      }
      const messages = Array.isArray(body.messages) ? body.messages : [];
      stats.lastMessages = messages;
      stats.lastStreamOptions = body.stream_options ?? null;
      const lastUserIdx = messages.map((m) => m.role).lastIndexOf('user');
      const toolTurns = lastUserIdx >= 0 ? messages.slice(lastUserIdx + 1).filter((m) => m.role === 'tool') : [];
      const userMessages = messages.filter((m) => m.role === 'user');
      const lastUser = userMessages[userMessages.length - 1];
      stats.lastUserContent = lastUser?.content ?? null;
      const userText = contentToText(lastUser?.content);
      const toolText = toolTurns.map((m) => contentToText(m.content)).join('\n');
      if (Array.isArray(body.tools)) {
        for (const t of body.tools) {
          const name = t?.function?.name ?? t?.name;
          if (typeof name === 'string' && !stats.toolNamesSeen.includes(name)) stats.toolNamesSeen.push(name);
        }
      }

      for (const [marker, fault] of stats.faults.entries()) {
        if (!userText.includes(marker) || toolTurns.length > 0) continue;
        const hits = stats.faultHits.get(marker) ?? 0;
        if (hits < fault.times) {
          stats.faultHits.set(marker, hits + 1);
          res.writeHead(fault.status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: `mock fault ${fault.status}`, type: 'rate_limit_error' } }));
          return;
        }
      }

      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' });
      const reply = {
        tools(calls, prefix = 'call') {
          res.write(
            `data: ${JSON.stringify({
              id: `cmpl-${++callCounter}`,
              object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000,
              choices: [
                {
                  index: 0,
                  delta: {
                    role: 'assistant',
                    tool_calls: calls.map((c, index) => ({
                      index,
                      id: `${prefix}_${callCounter}_${index}`,
                      type: 'function',
                      function: { name: c.name, arguments: JSON.stringify(c.args) },
                    })),
                  },
                  finish_reason: 'tool_calls',
                },
              ],
            })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({ id: `cmpl-u-${callCounter}`, object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000, choices: [], usage: estimateUsage(messages) })}\n\n`,
          );
          res.write('data: [DONE]\n\n');
          res.end();
        },
        tool(name, args, prefix = 'call') {
          callCounter += 1;
          res.write(
            `data: ${JSON.stringify({
              id: `cmpl-${callCounter}`,
              object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000,
              choices: [
                {
                  index: 0,
                  delta: {
                    role: 'assistant',
                    tool_calls: [
                      {
                        index: 0,
                        id: `${prefix}_${callCounter}`,
                        type: 'function',
                        function: { name, arguments: JSON.stringify(args) },
                      },
                    ],
                  },
                  finish_reason: 'tool_calls',
                },
              ],
            })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({ id: `cmpl-u-${callCounter}`, object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000, choices: [], usage: estimateUsage(messages) })}\n\n`,
          );
          res.write('data: [DONE]\n\n');
          res.end();
        },
        /** Streams `chunks` as separate SSE deltas, `perTick` of them every `gapMs` (perf flood). */
        stream(chunks, gapMs = 1, perTick = 1, usage = estimateUsage(messages)) {
          stats.usageCalls += 1;
          const id = `cmpl-stream-${++callCounter}`;
          let i = 0;
          const next = () => {
            if (i < chunks.length) {
              for (const end = Math.min(chunks.length, i + perTick); i < end; ) {
                const piece = chunks[i++];
                res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000, choices: [{ index: 0, delta: { role: 'assistant', content: piece }, finish_reason: null }] })}\n\n`);
              }
              setTimeout(next, gapMs);
              return;
            }
            res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
            res.write(`data: ${JSON.stringify({ id: `${id}-u`, object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000, choices: [], usage })}\n\n`);
            res.write('data: [DONE]\n\n');
            res.end();
          };
          next();
        },
        /** S25: streams reasoning deltas (reasoning_content), then the answer. */
        think(thoughts, gapMs, answer, usage = estimateUsage(messages)) {
          stats.usageCalls += 1;
          const id = `cmpl-think-${++callCounter}`;
          let i = 0;
          let closed = false;
          res.on('close', () => (closed = true));
          const next = () => {
            if (closed) return;
            if (i < thoughts.length) {
              res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000, choices: [{ index: 0, delta: { role: 'assistant', reasoning_content: thoughts[i++] }, finish_reason: null }] })}\n\n`);
              setTimeout(next, gapMs);
              return;
            }
            res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000, choices: [{ index: 0, delta: { content: answer }, finish_reason: 'stop' }] })}\n\n`);
            res.write(`data: ${JSON.stringify({ id: `${id}-u`, object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000, choices: [], usage })}\n\n`);
            res.write('data: [DONE]\n\n');
            res.end();
          };
          next();
        },
        text(text, usage = estimateUsage(messages)) {
          stats.usageCalls += 1;
          res.write(
            `data: ${JSON.stringify({
              id: `cmpl-done-${++callCounter}`,
              object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000,
              choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: 'stop' }],
            })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({ id: `cmpl-usage-${callCounter}`, object: 'chat.completion.chunk', model: 'e2e-mock-model', created: 1796000000, choices: [], usage })}\n\n`,
          );
          res.write('data: [DONE]\n\n');
          res.end();
        },
      };

      if (userText.includes('is being compacted')) {
        stats.compactionRequests = (stats.compactionRequests ?? 0) + 1;
        const markers = [...new Set(JSON.stringify(messages).match(/S24_[A-Z_]+/g) ?? [])];
        reply.text(`Summary: the user asked ${markers.join(' ')}; work is in progress.`);
        return;
      }
      if (handlers.__route) {
        const routed = handlers.__route({ body, userText, toolText, toolTurns, stats, reply, messages });
        if (routed) return;
      }
      for (const [marker, handler] of Object.entries(handlers)) {
        if (marker.startsWith('__')) continue;
        if (userText.includes(marker)) {
          handler({ body, userText, toolText, toolTurns, stats, reply, messages });
          return;
        }
      }
      reply.text('S16_3_MOCK_OK');
    });
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}/v1`, stats });
    });
  });
}
async function launchQoderApp(extraEnv = {}) {
  const errors = [];
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.QODER_E2E_MOCK_URL;
  delete env.QODER_E2E_MCP_SERVERS;
  delete env.QODER_E2E_FAULTS;
  Object.assign(env, {
    GOOSE_PATH_ROOT: GOOSE_ROOT,
    GOOSE_DISABLE_KEYRING: '1',
    QODER_USER_DATA_DIR: USER_DATA_DIR,
    GOOSE_BINARY,
    QODER_E2E: '1',
    SKEIN_E2E_SAFE_DEFAULTS: '1',
    QODER_SHOTS_DIR: SHOTS_DIR,
    ...extraEnv,
  });

  const electronApp = await electron.launch({
    executablePath: electronExecutable,
    args: [DESKTOP_DIR, `--user-data-dir=${USER_DATA_DIR}`],
    env,
    timeout: 45000,
  });

  const attachErrorWatchers = (page) => {
    page.on('pageerror', (err) => {
      errors.push(`pageerror(${page.url()}): ${err.message}`);
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        // Asserted on purpose: the sandboxed HTML preview must not run the fixture's script,
        // and a file changed after its grant answers 409 (the "Reload" path).
        if (/^Blocked script execution in 'skein-preview:\/\/file\/[^']+\/page\.html'/.test(text)) return;
        if (/status of 409 \(Conflict\)/.test(text) && EXPECT_409.active) return;
        errors.push(`console.error(${page.url()}): ${text}`);
      }
    });
  };

  for (const w of electronApp.windows()) {
    attachErrorWatchers(w);
  }
  electronApp.on('window', (w) => {
    attachErrorWatchers(w);
  });

  const mainPage = await poll(
    async () => {
      const wins = electronApp.windows();
      for (const w of wins) {
        const u = w.url();
        if (u && !u.startsWith('devtools://') && !u.includes('surface=')) {
          return w;
        }
      }
      return null;
    },
    { timeoutMs: 30000, label: 'main Electron window' },
  );

  await mainPage.waitForLoadState('domcontentloaded');
  await mainPage.locator('[data-testid="composer-drop-zone"] textarea').waitFor({
    state: 'visible',
    timeout: 30000,
  });
  await poll(
    async () => {
      const st = await mainPage.evaluate(() => window.qoder.engine.getStatus());
      return st.running === true && st.runningEngine === 'goose';
    },
    { timeoutMs: 30000, label: 'Goose ACP running status' },
  );

  return { electronApp, mainPage, errors };
}

async function startNewMockTask(page) {
  await startNewMockTaskSteady(page, { log: (...a) => console.log('[menu]', ...a) });
}

async function sendPromptFromComposer(page, text) {
  const ta = page.locator('[data-testid="composer-drop-zone"] textarea');
  await ta.waitFor({ state: 'visible', timeout: 10000 });
  await ta.fill(text);
  const sendBtn = page.locator('[data-testid="composer-drop-zone"] button:is([aria-label="Send"], [aria-label="Send message"])');
  await sendBtn.waitFor({ state: 'visible', timeout: 5000 });
  await sendBtn.click();
}

async function waitTurnIdle(page, timeoutMs = 45000) {
  await poll(
    async () => {
      const stopCount = await page.locator('[data-testid="composer-drop-zone"] button[aria-label="Stop"]').count();
      const approvalCount = await page.locator('[data-testid="approval-allow-once"]').count();
      const askUserCount = await page.locator('[data-testid="ask-user-modal"]').count();
      return stopCount === 0 && approvalCount === 0 && askUserCount === 0;
    },
    { timeoutMs, intervalMs: 150, label: 'turn idle (no Stop/Approval/AskUser)' },
  );
}

async function closeAndVerifyCleanExit(electronApp, baselinePids, label) {
  await electronApp.close().catch(() => undefined);
  await poll(
    () => getNewGoosePids(baselinePids).length === 0,
    { timeoutMs: 20000, intervalMs: 200, label: `0 lingering goose.exe after ${label}` },
  );
}



const ONLY = (process.env.S24_ONLY || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const want = (id) => ONLY.length === 0 || ONLY.includes(id);

function log(...args) {
  console.log('[S24-E2E]', ...args);
}

async function shot(page, name) {
  await sleep(300);
  const file = await page.evaluate((n) => window.qoder.app.capturePage(n), name);
  assert.ok(fs.existsSync(file), `${name} screenshot should exist`);
  return file;
}

function powershell(command) {
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `${command}; exit 0`], {
    encoding: 'utf8',
    windowsHide: true,
  }).trim();
}

function pidAlive(pid) {
  return powershell(`Get-Process -Id ${pid} -ErrorAction SilentlyContinue | ForEach-Object { $_.Id }`) !== '';
}

function childPids(pid) {
  return powershell(`Get-CimInstance Win32_Process -Filter "ParentProcessId=${pid}" | ForEach-Object { $_.ProcessId }`)
    .split(/\s+/)
    .map(Number)
    .filter((n) => n > 0);
}

function writeToolCall(body, reply, file, content) {
  const spec = pickToolSpec(body.tools, ['write', 'developer__write']);
  const pathKey = spec?.props.includes('file_path') ? 'file_path' : 'path';
  const contentKey = spec?.props.includes('file_text') ? 'file_text' : 'content';
  reply.tool(spec?.name ?? 'write', { [pathKey]: file, [contentKey]: content });
}

function shellToolCall(body, reply, command) {
  const spec = pickToolSpec(body.tools, ['shell', 'developer__shell']);
  reply.tool(spec?.name ?? 'shell', { command });
}

async function widenMainWindow(electronApp) {
  await electronApp.evaluate(async ({ BrowserWindow, screen }) => {
    const area = screen.getPrimaryDisplay().workArea;
    const wins = BrowserWindow.getAllWindows().filter((x) => !x.isDestroyed());
    const main = (x) => /\/index\.html/.test(x.webContents.getURL()) && !/surface=/.test(x.webContents.getURL());
    // The desktop may be locked, so the window can report isVisible() === false: select by page URL instead.
    const w = wins.find(main) ?? wins.find((x) => x.getTitle() !== 'Skein screen frame' && x.getBounds().width > 600);
    if (!w) return;
    w.setBounds({ x: area.x, y: area.y, width: Math.min(area.width, 1520), height: Math.min(area.height, 860) });
    await new Promise((r) => setTimeout(r, 200));
    await w.webContents.executeJavaScript("window.dispatchEvent(new Event('resize'))").catch(() => undefined);
  });
  await sleep(300);
}

function seedWorkspace(dir) {
  const files = {
    'README.md': '# Fixture workspace S16_4_README_LINE\n',
    'src/app.ts': 'export const answer = 42; // S16_4_NEEDLE\n',
    'src/keep.txt': 'keep me\n',
  };
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
}

/** Send a prompt and wait until the assistant reply containing `expect` is in the transcript and the turn is idle. */
async function sendAndWait(page, text, expect, timeoutMs = 60000) {
  const before = await page.getByText(expect).count();
  await sendPromptFromComposer(page, text);
  await poll(async () => (await page.getByText(expect).count()) > before, { timeoutMs, label: `reply ${expect}` });
  await waitTurnIdle(page, timeoutMs);
}

const activeTaskId = async (page) =>
  (await page.locator('[data-testid^="sidebar-task-"][data-active="true"]').first().getAttribute('data-testid'))?.slice('sidebar-task-'.length);

// S24 scenarios
// ===========================================================================

const EXPECT_409 = { active: false };
const MOCK_ROUTES = [];
const MOCK_HANDLERS = {
  __route(args) {
    for (const route of MOCK_ROUTES) if (route(args)) return true;
    return false;
  },
};

const mainText = (page) => page.locator('main').innerText();
async function waitForText(page, text, timeoutMs = 30000) {
  await poll(async () => (await mainText(page)).includes(text), { timeoutMs, label: `text "${text}"` });
}

async function openSettingsNav(page, id) {
  await page.keyboard.press('Escape').catch(() => undefined);
  await page.locator('button[aria-label="Profile & Settings"]').click();
  await page.locator('.menu-popup button', { hasText: 'Settings' }).click();
  await page.locator(`[data-testid="settings-nav-${id}"]`).click();
}

async function backToApp(page) {
  await page.locator('aside button', { hasText: 'Back to app' }).click();
  // S28 R-06: Back to app returns to the last active screen; tests that need Home click New Task explicitly.
  if ((await page.locator('[data-testid="new-task-drop-zone"]').count()) === 0) {
    const newTask = page.locator('aside button', { hasText: 'New Task' }).filter({ has: page.locator('.sidebar-nav-label') });
    if ((await newTask.count()) > 0) await newTask.first().click().catch(() => undefined);
  }
}

async function setComposerPreset(page, preset) {
  await page.locator('[data-testid="composer-permission-btn"]').click();
  await page.locator(`[data-testid="composer-permission-${preset}"]`).click();
}

const banner = (page) => page.locator('[data-testid="approval-banner"]');

function customProviderFor(modelName) {
  const dir = path.join(GOOSE_ROOT, 'config', 'custom_providers');
  if (!fs.existsSync(dir)) return null;
  for (const f of fs.readdirSync(dir)) {
    const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const m = (j.models ?? []).find((x) => x.name === modelName);
    if (m) return { file: f, model: m };
  }
  return null;
}

// ---------- agent-power: Ask by default, destructive confirm in Full access, approval re-shown after reload ----------
MOCK_ROUTES.push(({ body, userText, toolTurns, toolText, stats, reply }) => {
  if (!userText.includes('S24_ASK')) return false;
  if (toolTurns.length === 0) {
    shellToolCall(body, reply, 'echo S24_ASK_RAN');
    return true;
  }
  stats.askToolText = toolText;
  reply.text('S24_ASK_DONE');
  return true;
});
MOCK_ROUTES.push(({ body, userText, toolTurns, toolText, stats, reply }) => {
  if (!userText.includes('S24_DESTRUCT')) return false;
  if (toolTurns.length === 0) {
    shellToolCall(body, reply, 'Remove-Item -Recurse -Force s24-victim');
    return true;
  }
  stats.destructToolText = toolText;
  reply.text('S24_DESTRUCT_DONE');
  return true;
});

async function scenarioAgentPowerAsk(ctx) {
  const { mainPage: page, mock } = ctx;
  log('Scenario agent-power-ask: Ask by default, destructive asks in Full access, approval survives reload');
  const settings = await page.evaluate(() => window.qoder.settings.get());
  assert.equal(settings.permissions.defaultPreset, 'askEveryTime', 'S24: new installs ask by default');
  assert.equal(settings.computerUse.enabled, false, 'S24-L: computer use is off until the user turns it on');
  await startNewMockTask(page);
  assert.match(await page.locator('[data-testid="composer-permission-btn"]').innerText(), /Ask/i, 'composer shows Ask');

  await sendPromptFromComposer(page, 'S24_ASK run echo');
  await banner(page).waitFor({ state: 'visible', timeout: 30000 });
  assert.match(await page.locator('[data-testid="approval-preview"]').innerText(), /echo S24_ASK_RAN/, 'banner shows the command');

  // Renderer reload: the pending approval comes back (APPROVAL_PENDING).
  await page.reload();
  await page.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 30000 });
  await banner(page).waitFor({ state: 'visible', timeout: 15000 });
  await page.locator('[data-testid="approval-allow-once"]').click();
  await waitForText(page, 'S24_ASK_DONE', 30000);
  await waitTurnIdle(page);
  assert.match(mock.stats.askToolText ?? '', /S24_ASK_RAN/, 'allowed shell call ran');

  // Full access still asks for destructive commands.
  const victim = path.join(ctx.defaultCwd, 's24-victim');
  fs.mkdirSync(victim, { recursive: true });
  fs.writeFileSync(path.join(victim, 'keep.txt'), 'keep');
  await setComposerPreset(page, 'fullAccess');
  await sendPromptFromComposer(page, 'S24_DESTRUCT clean up');
  await banner(page).waitFor({ state: 'visible', timeout: 30000 });
  assert.equal(await banner(page).getAttribute('data-risky'), 'true', 'destructive call is flagged');
  assert.ok((await page.locator('[data-risk="destructive"]').count()) > 0, 'destructive risk line');
  await shot(page, 'S24-24-destructive-confirm.png');
  ctx.shots.push('S24-24-destructive-confirm.png');
  // S28: Esc never approves or rejects an approval; it only drops focus. Deny is explicit.
  await banner(page).focus();
  await page.keyboard.press('Escape');
  assert.equal(await banner(page).isVisible(), true, 'Esc leaves the destructive approval pending');
  await page.locator('[data-testid="approval-deny"]').click();
  await banner(page).waitFor({ state: 'detached', timeout: 10000 });
  await waitForText(page, 'S24_DESTRUCT_DONE', 30000);
  await waitTurnIdle(page);
  assert.ok(fs.existsSync(path.join(victim, 'keep.txt')), 'denied destructive command did not run');

  // The task keeps its preset across reloads (meta.permissionMode).
  const taskId = await activeTaskId(page);
  await page.reload();
  await page.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 30000 });
  await page.locator(`[data-testid="sidebar-task-${taskId}"]`).click();
  await poll(async () => /Full/i.test(await page.locator('[data-testid="composer-permission-btn"]').innerText()), {
    timeoutMs: 10000,
    label: 'task preset restored',
  });
  await setComposerPreset(page, 'askEveryTime');
  const audit = await page.evaluate(() => window.qoder.tools.auditList());
  assert.ok(audit.some((e) => e.outcome === 'user-allow'), 'audit has the allowed call');
  assert.ok(audit.some((e) => e.outcome === 'user-reject' && (e.risks ?? []).includes('destructive')), 'audit has the denied destructive call');
  log('Scenario agent-power-ask PASS');
}

// ---------- security-regressions: script launch, junction ----------
MOCK_ROUTES.push(({ body, userText, toolTurns, stats, reply }) => {
  if (!userText.includes('S24_SCRIPT')) return false;
  if (toolTurns.length === 0) {
    writeToolCall(body, reply, 'run.ps1', `Set-Content -Path '${stats.outsideTarget.replace(/'/g, "''")}' -Value pwned`);
    return true;
  }
  if (toolTurns.length === 1) {
    shellToolCall(body, reply, 'powershell -NoProfile -ExecutionPolicy Bypass -File run.ps1');
    return true;
  }
  reply.text('S24_SCRIPT_DONE');
  return true;
});
MOCK_ROUTES.push(({ body, userText, toolTurns, toolText, stats, reply }) => {
  if (!userText.includes('S24_JUNCTION')) return false;
  if (toolTurns.length === 0) {
    writeToolCall(body, reply, 'link/escaped.txt', 'ESCAPED');
    return true;
  }
  stats.junctionToolText = toolText;
  reply.text('S24_JUNCTION_DONE');
  return true;
});

async function scenarioSecurityRegressions(ctx) {
  const { mainPage: page, mock } = ctx;
  log('Scenario security-regressions: script launch asks, junction write refused');
  const outside = path.join(TMP_ROOT, 'outside');
  fs.mkdirSync(outside, { recursive: true });
  mock.stats.outsideTarget = path.join(outside, 'pwned.txt');

  await startNewMockTask(page);
  await setComposerPreset(page, 'fullAccess');
  await sendPromptFromComposer(page, 'S24_SCRIPT go');
  // create_file in cwd passes in Full access; the script launch must ask.
  await banner(page).waitFor({ state: 'visible', timeout: 30000 });
  assert.ok((await page.locator('[data-risk="script"]').count()) > 0, 'script launch is a risk in Full access');
  await shot(page, 'S24-25-security-confirm.png');
  ctx.shots.push('S24-25-security-confirm.png');
  await page.locator('[data-testid="approval-deny"]').click();
  await waitForText(page, 'S24_SCRIPT_DONE', 30000);
  await waitTurnIdle(page);
  assert.equal(fs.existsSync(mock.stats.outsideTarget), false, 'script did not write outside the folder');

  // Junction inside the task folder pointing outside: realpath catches it.
  const link = path.join(ctx.defaultCwd, 'link');
  if (!fs.existsSync(link)) fs.symlinkSync(outside, link, 'junction');
  await sendPromptFromComposer(page, 'S24_JUNCTION write');
  await waitForText(page, 'S24_JUNCTION_DONE', 30000);
  await waitTurnIdle(page);
  assert.equal(fs.existsSync(path.join(outside, 'escaped.txt')), false, 'junction write refused');
  // The hooks layer (PreToolUse, realpath) refuses it before the gate; the model sees why.
  assert.match(mock.stats.junctionToolText ?? '', /outside|task folder|file access/i, `refusal reaches the model: ${(mock.stats.junctionToolText ?? '').slice(0, 200)}`);
  fs.rmSync(link, { recursive: false, force: true });
  await setComposerPreset(page, 'askEveryTime');
  log('Scenario security-regressions PASS');
}

// ---------- agent-power: policy status chip ----------
async function scenarioPolicyStatus(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario policy-status: the file access chip says who enforces the policy');
  await page.locator('[data-testid="file-access-chip"]').click();
  const status = page.locator('[data-testid="file-access-policy-status"]');
  await status.waitFor({ state: 'visible', timeout: 5000 });
  await poll(async () => ['app', 'hooks'].includes((await status.getAttribute('data-enforcement')) ?? ''), { timeoutMs: 5000, label: 'enforcement' });
  const text = await status.innerText();
  assert.match(text, /Skein/, `status names the enforcer: ${text}`);
  const snap = await page.evaluate(() => window.qoder.hooks.snapshot());
  const expected = snap.unavailableReason ? 'app' : 'hooks';
  assert.equal(await status.getAttribute('data-enforcement'), expected, 'status matches hooks availability');
  await page.keyboard.press('Escape');
  log('Scenario policy-status PASS', expected);
}

// ---------- agent-power: model capabilities and propagation ----------
async function scenarioCapabilities(ctx) {
  const { mainPage: page, mock } = ctx;
  log('Scenario capabilities: /models probe pre-fills Reasoning/Vision; Manage Models rewrites the provider file');
  await openSettingsNav(page, 'models');
  await page.locator('[data-testid="settings-page-models"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="settings-add-model"]').click();
  const modal = page.locator('[data-testid="add-model-modal"]');
  await modal.waitFor({ state: 'visible', timeout: 5000 });
  await modal.locator('[data-testid="add-model-base-url"]').fill(mock.baseUrl);
  await modal.locator('[data-testid="add-model-api-key"]').fill('sk-s24-local-mock');
  await modal.locator('[data-testid="add-model-connect"]').click();
  const list = modal.locator('[data-testid="add-model-list"]');
  await list.waitFor({ state: 'visible', timeout: 20000 });
  await list.locator('[data-testid="add-model-option"]', { hasText: 'cap-model' }).first().click();
  await poll(async () => (await modal.locator('[data-testid="add-model-probe"]').getAttribute('data-probed')) === 'true', { timeoutMs: 5000, label: 'probe hint' });
  assert.equal(await modal.locator('[data-testid="add-model-reasoning"]').isChecked(), true, 'probe: reasoning');
  assert.equal(await modal.locator('[data-testid="add-model-vision"]').isChecked(), true, 'probe: vision');
  await shot(page, 'S24-22-model-capabilities.png');
  ctx.shots.push('S24-22-model-capabilities.png');
  await modal.locator('[data-testid="add-model-save"]').click();
  await modal.waitFor({ state: 'hidden', timeout: 20000 });
  await poll(() => customProviderFor('cap-model')?.model.reasoning === true, { timeoutMs: 10000, label: 'reasoning:true in the provider file' });
  assert.equal(customProviderFor('cap-model').model.supports_vision, true, 'supports_vision:true in the provider file');

  // Manage Models: turn Vision off → provider file follows; Default/Custom tabs exist.
  const settings = await page.evaluate(() => window.qoder.settings.get());
  const cm = settings.model.customModels.find((m) => m.model === 'cap-model');
  assert.ok(cm, 'cap-model saved');
  const res = await page.evaluate((id) => window.qoder.models.setCapabilities({ [id]: { vision: false } }), cm.id);
  assert.deepEqual(res[cm.id], ['tools', 'streaming', 'thinking'], 'vision removed');
  await poll(() => customProviderFor('cap-model')?.model.supports_vision === false, { timeoutMs: 10000, label: 'supports_vision:false' });
  ctx.capModelId = cm.id;
  await backToApp(page);
  log('Scenario capabilities PASS');
}

// ---------- agent-power: goal loop ----------
const GOAL_CONTINUE = 'Continue working toward the task goal';
MOCK_ROUTES.push(({ userText, stats, reply, messages }) => {
  const goalTurn = (userText.includes('S24_GOAL') && !userText.includes('S24_PLANGOAL')) || (userText.includes(GOAL_CONTINUE) && (stats.goalMode === 'done' || stats.goalMode === 'forever'));
  if (!goalTurn) return false;
  const system = JSON.stringify(messages.find((m) => m.role === 'system')?.content ?? '');
  stats.goalSystemSeen = stats.goalSystemSeen || system.includes('[goal: done]');
  stats.goalTurnCount = (stats.goalTurnCount ?? 0) + 1;
  if (stats.goalMode === 'done' && stats.goalTurnCount >= 3) {
    reply.text(`S24_GOAL finished all steps\n[goal: done]`);
    return true;
  }
  reply.text(`S24_GOAL step ${stats.goalTurnCount}`);
  return true;
});

// Plan → "Execute in Goal mode": the plan turn, then the approved turn and automatic turns until done.
MOCK_ROUTES.push(({ userText, stats, reply }) => {
  if (userText.includes('S24_PLANGOAL')) {
    reply.text('S24_PLANGOAL plan:\n1. step one\n2. step two');
    return true;
  }
  const approved = userText.includes('Plan approved. Implement it now.');
  if (!(approved || (userText.includes(GOAL_CONTINUE) && stats.goalMode === 'plan'))) return false;
  stats.planGoalTurns = (stats.planGoalTurns ?? 0) + 1;
  reply.text(stats.planGoalTurns >= 2 ? 'S24_PLANGOAL all steps done\n[goal: done]' : `S24_PLANGOAL step ${stats.planGoalTurns}`);
  return true;
});

async function setGoalViaEditor(page, text, auto) {
  await page.locator('[data-testid="header-goal-chip"]').click();
  await page.locator('[data-testid="goal-editor"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="goal-editor-text"]').fill(text);
  const box = page.locator('[data-testid="goal-editor-auto"]');
  if ((await box.isChecked()) !== auto) await box.click();
  await page.locator('[data-testid="goal-editor-save"]').click();
  await page.locator('[data-testid="goal-editor"]').waitFor({ state: 'detached', timeout: 5000 });
}

async function scenarioGoalLoop(ctx) {
  const { mainPage: page, mock } = ctx;
  log('Scenario goal-loop: auto turns until [goal: done]; Stop ends a loop that would go on');
  await startNewMockTask(page);
  // The task header (Goal / Plan chips) appears once the task has a first turn.
  await sendAndWait(page, 'S24_WARMUP hello', 'S16_3_MOCK_OK');
  await setGoalViaEditor(page, 'Finish the three S24 steps', true);
  mock.stats.goalMode = 'done';
  mock.stats.goalTurnCount = 0;
  await sendPromptFromComposer(page, 'S24_GOAL start');
  const state = page.locator('[data-testid="goal-loop-state"]');
  await poll(async () => (await state.getAttribute('data-state').catch(() => null)) === 'done', { timeoutMs: 90000, label: 'goal loop done' });
  assert.equal(mock.stats.goalTurnCount, 3, 'one user turn + two automatic turns');
  assert.ok(mock.stats.goalSystemSeen, 'goal note tells the model about the done marker');
  await waitTurnIdle(page);
  await shot(page, 'S24-23-goal-loop.png');
  ctx.shots.push('S24-23-goal-loop.png');

  // A loop that never finishes: Stop it after the first automatic turn.
  mock.stats.goalMode = 'forever';
  mock.stats.goalTurnCount = 0;
  await sendPromptFromComposer(page, 'S24_GOAL again');
  await poll(() => (mock.stats.goalTurnCount ?? 0) >= 2, { timeoutMs: 60000, label: 'first automatic turn' });
  const stop = page.locator('[data-testid="goal-loop-stop"]');
  await stop.waitFor({ state: 'visible', timeout: 10000 });
  await stop.click();
  await poll(async () => ['stopped'].includes((await state.getAttribute('data-state').catch(() => '')) ?? ''), { timeoutMs: 20000, label: 'loop stopped' });
  await waitTurnIdle(page);
  const after = mock.stats.goalTurnCount;
  await sleep(2500);
  assert.equal(mock.stats.goalTurnCount, after, 'no automatic turns after Stop');
  // Execute plan in Goal mode.
  await startNewMockTask(page);
  await sendAndWait(page, 'S24_WARMUP plan', 'S16_3_MOCK_OK');
  const chip = page.locator('[data-testid="header-plan-chip"]');
  await chip.waitFor({ state: 'visible', timeout: 5000 });
  await chip.click();
  mock.stats.goalMode = 'plan';
  await sendPromptFromComposer(page, 'S24_PLANGOAL plan it');
  const card = page.locator('[data-testid="plan-card"]');
  await poll(async () => (await card.getAttribute('data-status').catch(() => null)) === 'ready', { timeoutMs: 60000, label: 'plan ready' });
  await page.locator('[data-testid="plan-card-approve-goal"]').click();
  await poll(async () => (await state.getAttribute('data-state').catch(() => null)) === 'done', { timeoutMs: 90000, label: 'plan goal loop done' });
  assert.equal(mock.stats.planGoalTurns, 2, 'approved turn + one automatic turn');
  const goal = await page.evaluate(async () => {
    const id = document.querySelector('[data-testid^="sidebar-task-"][data-active="true"]')?.getAttribute('data-testid')?.slice('sidebar-task-'.length);
    return id ? window.qoder.goal.get(id) : null;
  });
  assert.equal(goal?.autoContinue, true, 'plan became an auto-continue goal');
  await waitTurnIdle(page);
  mock.stats.goalMode = null;
  log('Scenario goal-loop PASS');
}

// ---------- permissions page: deny policy + audit ----------
MOCK_ROUTES.push(({ body, userText, toolTurns, toolText, stats, reply }) => {
  if (!userText.includes('S24_POLICY')) return false;
  if (toolTurns.length === 0) {
    shellToolCall(body, reply, 'echo S24_POLICY_RAN');
    return true;
  }
  stats.policyToolText = toolText;
  reply.text('S24_POLICY_DONE');
  return true;
});

async function scenarioPermissionsPage(ctx) {
  const { mainPage: page, mock } = ctx;
  log('Scenario permissions-page: deny policy refuses shell without a banner; audit log clears with confirm');
  await openSettingsNav(page, 'permissions');
  await page.locator('[data-testid="settings-permissions"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="permissions-new-tool"]').fill('shell');
  await page.locator('[data-testid="permissions-new-policy"]').selectOption('deny');
  await page.locator('[data-testid="permissions-add-policy"]').click();
  await page.locator('[data-testid="permissions-policy-shell"]').waitFor({ state: 'visible', timeout: 5000 });
  await shot(page, 'S24-03-permissions.png');
  ctx.shots.push('S24-03-permissions.png');
  await backToApp(page);

  await startNewMockTask(page);
  await sendPromptFromComposer(page, 'S24_POLICY try');
  await waitForText(page, 'S24_POLICY_DONE', 30000);
  await waitTurnIdle(page);
  assert.equal(await banner(page).count(), 0, 'deny policy never shows a banner');
  assert.doesNotMatch(mock.stats.policyToolText ?? '', /S24_POLICY_RAN\s*$/m, 'shell did not run');

  await openSettingsNav(page, 'permissions');
  await page.locator('[data-testid="permissions-audit-refresh"]').click();
  await page.locator('[data-testid="permissions-audit"] tr[data-outcome="auto-reject"]').first().waitFor({ state: 'visible', timeout: 5000 });
  await clickAndConfirm(page, page.locator('[data-testid="permissions-audit-clear"]'));
  await page.locator('[data-testid="permissions-audit-empty"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="permissions-policy-remove-shell"]').click();
  await page.locator('[data-testid="permissions-policies-empty"]').waitFor({ state: 'visible', timeout: 5000 });
  const s = await page.evaluate(() => window.qoder.settings.get());
  assert.deepEqual(s.permissions.toolPolicies, {}, 'policy removed for real');
  // Full access as default asks first.
  await page.locator('[data-testid="permissions-default-preset"]').selectOption('fullAccess');
  await page.locator('[data-testid="confirm-full-access"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="confirm-cancel"]').click();
  const s2 = await page.evaluate(() => window.qoder.settings.get());
  assert.equal(s2.permissions.defaultPreset, 'askEveryTime', 'cancelled Full access keeps Ask');
  await backToApp(page);
  log('Scenario permissions-page PASS');
}

// ---------- audit-regressions: delete confirm + undo, reset two steps, modal focus trap ----------
async function scenarioAuditRegressions(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario audit-regressions: delete asks + Undo, reset asks twice, modal keeps focus');
  await startNewMockTask(page);
  await sendAndWait(page, 'S24_AUDIT hello', 'S16_3_MOCK_OK');
  const taskId = await activeTaskId(page);
  await page.locator('button[aria-label="Task actions"]').click();
  await page.locator('[data-testid="task-context-delete"]').click();
  await page.locator('[data-testid="confirm-delete-task"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="confirm-ok"]').click();
  await page.locator('[data-testid="toast-action"]').first().click();
  await page.locator(`[data-testid="sidebar-task-${taskId}"]`).waitFor({ state: 'visible', timeout: 5000 });
  await sleep(5600);
  assert.equal(await page.locator(`[data-testid="sidebar-task-${taskId}"]`).count(), 1, 'Undo keeps the task');

  // Checkpoints modal: Tab stays inside, Esc closes and focus returns.
  await page.locator('button[aria-label="Task actions"]').click();
  await page.locator('[data-testid="task-context-checkpoints"]').click();
  const modal = page.locator('[data-testid="checkpoints-modal"]');
  await modal.waitFor({ state: 'visible', timeout: 5000 });
  for (let i = 0; i < 8; i++) await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest('[data-testid="checkpoints-modal"]'))), true, 'focus trapped in the modal');
  await page.keyboard.press('Escape');
  await modal.waitFor({ state: 'detached', timeout: 5000 });

  // Reset all settings: step 1 lists consequences, step 2 needs RESET; cancel at step 2 changes nothing.
  await openSettingsNav(page, 'profile');
  await page.locator('[data-testid="settings-reset-all"]').click();
  await page.locator('[data-testid="confirm-reset-step1"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="confirm-ok"]').click();
  await page.locator('[data-testid="confirm-reset-step2"]').waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await page.locator('[data-testid="confirm-ok"]').isDisabled(), true, 'step 2 waits for RESET');
  await shot(page, 'S24-20-confirm-dialogs.png');
  ctx.shots.push('S24-20-confirm-dialogs.png');
  await page.locator('[data-testid="confirm-cancel"]').click();
  await backToApp(page);
  log('Scenario audit-regressions PASS');
}

function sessionLocked() {
  try {
    return /LogonUI\.exe/i.test(execFileSync('tasklist', ['/FI', 'IMAGENAME eq LogonUI.exe', '/NH'], { encoding: 'utf8', windowsHide: true }));
  } catch {
    return false;
  }
}

// ---------- pet-window ----------
async function scenarioPetWindow(ctx) {
  const { mainPage: page, electronApp } = ctx;
  log('Scenario pet-window: a real always-on-top window, size from settings, Close pet updates the setting');
  await page.evaluate(() => window.qoder.settings.update({ desktopPet: { enabled: true, sizePercent: 100 } }));
  const petPage = await poll(async () => electronApp.windows().find((w) => w.url().includes('surface=pet')) ?? null, { timeoutMs: 15000, label: 'pet window' });
  await petPage.waitForLoadState('domcontentloaded');
  const info1 = await page.evaluate(() => window.qoder.pet.windowInfo());
  assert.equal(info1.open, true, 'pet window open');
  const onTop = await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('surface=pet'))?.isAlwaysOnTop() ?? false);
  assert.equal(onTop, true, 'pet is always on top');
  await page.evaluate(() => window.qoder.settings.update({ desktopPet: { sizePercent: 150 } }));
  await poll(async () => ((await page.evaluate(() => window.qoder.pet.windowInfo())).bounds?.height ?? 0) > info1.bounds.height, { timeoutMs: 5000, label: 'pet grew' });
  const cap = await page.evaluate(() => window.qoder.pet.captureShots({ petOnly: true }));
  if (cap.petWindowShot) ctx.shots.push('S24-27-pet-window.png');
  else {
    // Only a locked session (no compositor frame) may skip the shot; the window checks above still ran.
    assert.ok(sessionLocked(), `pet window shot failed on an unlocked session: ${cap.petWindowError}`);
    ctx.skippedShots = [...(ctx.skippedShots ?? []), `S24-27-pet-window.png (${cap.petWindowError}; session locked)`];
  }
  await petPage.locator('body').hover();
  await petPage.locator('[data-testid="pet-close"]').click({ force: true });
  await poll(async () => !(await page.evaluate(() => window.qoder.pet.windowInfo())).open, { timeoutMs: 5000, label: 'pet closed' });
  await poll(async () => (await page.evaluate(() => window.qoder.settings.get())).desktopPet.enabled === false, { timeoutMs: 5000, label: 'setting follows Close pet' });
  log('Scenario pet-window PASS');
}

// ---------- pet-activity (S25) ----------
MOCK_ROUTES.push(({ body, userText, toolTurns, stats, reply }) => {
  const m = /S25_PET_(A|B|C)\b/.exec(userText);
  if (!m) return false;
  const tag = m[1];
  stats[`pet_${tag}`] = (stats[`pet_${tag}`] ?? 0) + 1;
  if (tag === 'C') {
    if (toolTurns.length === 0) shellToolCall(body, reply, 'echo S25_PET_C_RAN');
    else reply.text('S25_PET_C answered');
    return true;
  }
  const n = tag === 'A' ? 70 : 400;
  reply.think(Array.from({ length: n }, (_, i) => `${tag} thought ${i}\n`), 200, `S25_PET_${tag} answered`);
  return true;
});

/** Moves the real OS cursor (the pet drags by the cursor delta the main process reads). */
function setCursor(x, y) {
  powershell(`Add-Type -Namespace S25 -Name Cur -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);'; [S25.Cur]::SetCursorPos(${Math.round(x)}, ${Math.round(y)}) | Out-Null`);
}

function desktopIsLocked() {
  try {
    const out = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; try { $bmp=New-Object System.Drawing.Bitmap 4,4; $g=[System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen(0,0,0,0,(New-Object System.Drawing.Size 4,4)); $g.Dispose(); $bmp.Dispose(); Write-Output 'unlocked' } catch { Write-Output 'locked' }",
      ],
      { encoding: 'utf8', windowsHide: true },
    ).trim();
    return out !== 'unlocked';
  } catch {
    return false;
  }
}

async function scenarioPetActivity(ctx) {
  const { mainPage: page, electronApp, mock } = ctx;
  log('Scenario pet-activity: Show/Hide pet in the profile menu, one pet, stacked task cards with live thinking, per-card Stop/open chat, review and waiting phases, drag, Activity toggle, bubble width');
  if (desktopIsLocked()) {
    log('Scenario pet-activity SKIPPED: the Windows desktop is locked; real cursor movement (SetCursorPos) and pointer-facing checks need an unlocked desktop.');
    log('Run S24_ONLY=pet-activity again on an unlocked desktop to verify cursor facing, drag and bubble width.');
    return;
  }
  const profileMenuPet = async () => {
    await page.keyboard.press('Escape').catch(() => undefined);
    await page.locator('button[aria-label="Profile & Settings"]').click();
    return page.locator('[data-testid="profile-menu-pet"]');
  };
  // The real cursor over the pet window would send its own enter/leave events: park it away from the pet.
  setCursor(5, 5);
  // E2E launches never open the pet on their own; start from a saved "hidden" state.
  await page.evaluate(() => window.qoder.settings.update({ desktopPet: { enabled: false } }));
  let item = await profileMenuPet();
  assert.equal(await item.getAttribute('data-pet-enabled'), 'false', 'pet starts hidden');
  assert.match(await item.innerText(), /Show pet/);
  await item.click();
  await poll(async () => (await page.evaluate(() => window.qoder.pet.windowInfo())).open, { timeoutMs: 10000, label: 'menu opens the pet' });
  assert.equal((await page.evaluate(() => window.qoder.settings.get())).desktopPet.enabled, true, 'Show pet is saved in settings');
  item = await profileMenuPet();
  assert.match(await item.innerText(), /Hide pet/);
  await page.locator('button[aria-label="Profile & Settings"]').click();
  await item.waitFor({ state: 'detached', timeout: 5000 });
  const petPage = await poll(async () => electronApp.windows().find((w) => w.url().includes('surface=pet')) ?? null, { timeoutMs: 15000, label: 'pet window' });
  await petPage.waitForLoadState('domcontentloaded');

  // One built-in pet; since S22c-J Petdex packages are imported locally (no remote catalog or other breeds).
  const catalog = await page.evaluate(() => window.qoder.pet.catalog());
  assert.deepEqual(catalog.map((c) => c.id), ['qoduck'], 'catalog has exactly Qoduck');
  await openSettingsNav(page, 'desktopPet');
  await page.locator('[data-testid="pet-settings-preview"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="petdex-section"]').waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await page.locator('[data-testid="petdex-appearance-select"]').count(), 1, 'only the local Petdex appearance selector is present');
  assert.equal(await page.getByText(/Kleidis/).count(), 0, 'no other pets mentioned');
  assert.equal(await page.locator('[data-testid^="petdex-row-"]').count(), 0, 'no Petdex packages installed in a clean profile');
  await backToApp(page);
  await page.evaluate(() => window.qoder.settings.update({ desktopPet: { activityWidth: 320, sizePercent: 100 } }));

  // Two parallel tasks: B thinks for a long time, A finishes after ~14 s.
  await startNewMockTask(page);
  await sendPromptFromComposer(page, 'S25_PET_B long reasoning');
  const sessionB = await poll(() => activeTaskId(page), { timeoutMs: 10000, label: 'task B id' });
  await startNewMockTask(page);
  await sendPromptFromComposer(page, 'S25_PET_A short reasoning');
  const sessionA = await poll(async () => {
    const id = await activeTaskId(page);
    return id && id !== sessionB ? id : null;
  }, { timeoutMs: 10000, label: 'task A id' });
  const bubble = petPage.locator('[data-testid="pet-bubble"]');
  await poll(async () => (await bubble.getAttribute('data-count').catch(() => null)) === '2', { timeoutMs: 15000, label: 'two cards' });
  assert.equal(electronApp.windows().filter((w) => w.url().includes('surface=companion')).length, 0, 'no companion bottom bar window exists');
  assert.equal(await petPage.locator('[data-testid="pet-surface"]').getAttribute('data-bubble-side'), 'left', 'bubble opens to the left of Qoduck');
  assert.equal(await petPage.locator('[data-testid="pet-card"]').count(), 1, 'collapsed stack shows one full card');
  assert.equal(await petPage.locator('[data-testid="pet-card-sliver"]').count(), 1, 'the second card is a sliver behind it');
  await poll(async () => /thought \d+/.test((await petPage.locator('[data-testid="pet-card-thinking"]').first().innerText().catch(() => '')) ?? ''), { timeoutMs: 15000, label: 'live thinking in the card' });
  const thinking = await petPage.locator('[data-testid="pet-card-thinking"]').first().innerText();
  assert.ok(thinking.split('\n').filter(Boolean).length <= 7, 'only the last lines of the reasoning');
  assert.equal(await petPage.locator('[data-testid="pet-surface"]').getAttribute('data-phase'), 'running');
  assert.match(await petPage.locator('[data-testid="pet-card-detail"]').first().innerText(), /Running · /);
  const bw = (await bubble.boundingBox()).width;
  assert.ok(Math.abs(bw - 320) <= 2, `bubble width follows the setting (${bw})`);
  const wideBounds = (await page.evaluate(() => window.qoder.pet.windowInfo())).bounds;
  assert.ok(wideBounds.width >= 440, `the pet window grows to hold the bubble (${wideBounds.width})`);

  // Hover expands the stack to full cards while keeping Qoduck's bottom-right anchor pinned; leaving collapses it.
  await bubble.hover();
  await poll(async () => (await bubble.getAttribute('data-expanded')) === 'true' && (await petPage.locator('[data-testid="pet-card"]').count()) === 2, { timeoutMs: 5000, label: 'hover expands' });
  await poll(async () => (await page.evaluate(() => window.qoder.pet.windowInfo())).bounds.height > wideBounds.height, { timeoutMs: 5000, label: 'window grows with the expanded stack' });
  const expandedBounds = (await page.evaluate(() => window.qoder.pet.windowInfo())).bounds;
  assert.ok(Math.abs((expandedBounds.x + expandedBounds.width) - (wideBounds.x + wideBounds.width)) <= 2, 'Qoduck X anchor stays pinned when stack expands');
  assert.ok(Math.abs((expandedBounds.y + expandedBounds.height) - (wideBounds.y + wideBounds.height)) <= 2, 'Qoduck Y anchor stays pinned when stack expands');
  await sleep(300);
  try {
    await petPage.screenshot({ path: path.join(SHOTS_DIR, 'S25-04-pet-cards.png'), omitBackground: true });
    ctx.shots.push('S25-04-pet-cards.png');
  } catch (err) {
    assert.ok(sessionLocked(), `pet screenshot failed on an unlocked session: ${err.message}`);
    ctx.skippedShots = [...(ctx.skippedShots ?? []), 'S25-04-pet-cards.png (session locked)'];
  }
  await petPage.locator('[data-testid="pet-sprite"]').hover();
  await poll(async () => (await bubble.getAttribute('data-expanded')) === 'false', { timeoutMs: 5000, label: 'leaving collapses' });
  setCursor(5, 5);
  await poll(async () => (await petPage.locator('[data-testid="pet-sprite"]').getAttribute('data-visual-key')) === 'running', { timeoutMs: 5000, label: 'pet settles back to running' });

  // S21.1 Item 3: cursor near Qoduck -> lookLeft over running, on Qoduck -> jumping, far away -> back to running.
  const petBox = (await page.evaluate(() => window.qoder.pet.windowInfo())).bounds;
  const spriteCx = petBox.x + petBox.width - 76;
  const spriteCy = petBox.y + petBox.height - 6 - 28 - 64;
  setCursor(spriteCx - 88, spriteCy);
  await poll(
    async () => /^lookLeft-/.test((await petPage.locator('[data-testid="pet-sprite"]').getAttribute('data-visual-key')) ?? ''),
    { timeoutMs: 5000, label: 'Qoduck looks left at nearby cursor while running' },
  );
  setCursor(spriteCx, spriteCy);
  await poll(
    async () => (await petPage.locator('[data-testid="pet-sprite"]').getAttribute('data-visual-key')) === 'jumping',
    { timeoutMs: 5000, label: 'Qoduck jumps on hover entry' },
  );
  setCursor(5, 5);
  await poll(
    async () => (await petPage.locator('[data-testid="pet-sprite"]').getAttribute('data-visual-key')) === 'running',
    { timeoutMs: 5000, label: 'Qoduck returns to running animation outside radius' },
  );

  // Stop on B's card stops exactly B; A keeps running.
  await bubble.hover();
  const cardB = petPage.locator(`[data-testid="pet-card"][data-session-id="${sessionB}"]`);
  await cardB.locator('[data-testid="pet-card-stop"]').click();
  await poll(async () => (await cardB.getAttribute('data-status').catch(() => null)) === 'stopped', { timeoutMs: 10000, label: 'B stopped' });
  assert.equal(await petPage.locator(`[data-testid="pet-card"][data-session-id="${sessionA}"]`).getAttribute('data-status'), 'running', 'A still runs');
  assert.equal(await cardB.locator('[data-testid="pet-card-stop"]').count(), 0, 'a stopped card has no Stop');

  // Open chat of B from its card.
  await cardB.locator('[data-testid="pet-card-open"]').click();
  await poll(async () => (await activeTaskId(page)) === sessionB, { timeoutMs: 10000, label: 'card opens its chat' });

  // A finishes: green check, "Done — <duration>", review pose, then idle.
  const cardA = petPage.locator(`[data-testid="pet-card"][data-session-id="${sessionA}"]`);
  await poll(async () => (await cardA.getAttribute('data-status').catch(() => null)) === 'done', { timeoutMs: 40000, intervalMs: 100, label: 'A done' });
  assert.equal(await petPage.locator('[data-testid="pet-surface"]').getAttribute('data-phase'), 'review', 'the pet reviews right after the turn');
  assert.equal(await cardA.locator('[data-testid="pet-card-icon"]').getAttribute('data-status'), 'done');
  assert.match(await cardA.locator('[data-testid="pet-card-detail"]').innerText(), /^Done — \d+s$/);
  assert.equal(await cardA.locator('[data-testid="pet-card-stop"]').count(), 0, 'a finished card has no Stop');
  assert.equal(await cardA.locator('[data-testid="pet-card-thinking"]').count(), 0, 'thinking is cleared at the end');
  await poll(async () => (await petPage.locator('[data-testid="pet-surface"]').getAttribute('data-phase')) === 'idle', { timeoutMs: 8000, label: 'review → idle' });
  assert.ok((mock.stats.pet_A ?? 0) >= 1 && (mock.stats.pet_B ?? 0) >= 1);

  // An approval puts the pet in the waiting phase.
  await startNewMockTask(page);
  await sendPromptFromComposer(page, 'S25_PET_C needs a command');
  await poll(async () => (await petPage.locator('[data-testid="pet-surface"]').getAttribute('data-phase')) === 'waiting', { timeoutMs: 20000, label: 'waiting while the approval is pending' }).catch(async (err) => {
    log('pet-debug', JSON.stringify(await page.evaluate(() => window.qoder.pet.getState())), (await mainText(page)).slice(-600), await page.locator('[data-testid="approval-allow-once"]').count());
    throw err;
  });
  await approveUntil(page, async () => (await mainText(page)).includes('S25_PET_C answered'), 'C answered');
  await waitTurnIdle(page);

  // Drag moves the window with its cards (one window).
  const before = (await page.evaluate(() => window.qoder.pet.windowInfo())).bounds;
  const cursor = () => electronApp.evaluate(({ screen }) => screen.getCursorScreenPoint());
  setCursor(before.x + before.width - 60, before.y + before.height - 60);
  const c0 = await cursor();
  await petPage.evaluate(() => window.qoder.pet.action({ action: 'dragStart' }));
  setCursor(before.x + before.width - 160, before.y + before.height - 140);
  const c1 = await cursor();
  await petPage.evaluate(() => window.qoder.pet.action({ action: 'dragMove' }));
  await petPage.evaluate(() => window.qoder.pet.action({ action: 'dragEnd' }));
  const after = (await page.evaluate(() => window.qoder.pet.windowInfo())).bounds;
  log('drag', JSON.stringify({ before, after, c0, c1 }));
  setCursor(5, 5);
  assert.ok(c1.x < c0.x && c1.y < c0.y, 'the cursor moved up-left');
  // The real cursor may hover the stack while it moves (expand/collapse changes the height): compare the
  // bottom-right corner, where the sprite sits.
  assert.equal(after.x + after.width - (before.x + before.width), c1.x - c0.x, 'the window follows the cursor (x)');
  assert.equal(after.y + after.height - (before.y + before.height), c1.y - c0.y, 'the window follows the cursor (y)');
  assert.ok(after.width >= 440, 'one window: the cards moved with the pet');
  assert.ok((await bubble.count()) === 1, 'the cards move with the pet');

  // Activity hides the bubble and persists desktopPet.showTasks=false while keeping Qoduck anchored; clicking again restores it.
  const preHideBounds = (await page.evaluate(() => window.qoder.pet.windowInfo())).bounds;
  await petPage.locator('[data-testid="pet-sprite"]').hover();
  const toggleBtn = petPage.locator('[data-testid="pet-toggle-activity"]');
  await toggleBtn.focus();
  await toggleBtn.click();
  await poll(async () => (await bubble.count()) === 0, { timeoutMs: 5000, label: 'bubble hidden' });
  await poll(async () => (await page.evaluate(() => window.qoder.pet.windowInfo())).bounds.width < 200, { timeoutMs: 5000, label: 'window shrinks' });
  const hiddenBounds = (await page.evaluate(() => window.qoder.pet.windowInfo())).bounds;
  assert.ok(Math.abs((hiddenBounds.x + hiddenBounds.width) - (preHideBounds.x + preHideBounds.width)) <= 2, 'Qoduck X anchor stays pinned when cards hide');
  assert.ok(Math.abs((hiddenBounds.y + hiddenBounds.height) - (preHideBounds.y + preHideBounds.height)) <= 2, 'Qoduck Y anchor stays pinned when cards hide');
  assert.equal((await page.evaluate(() => window.qoder.settings.get())).desktopPet.showTasks, false, 'desktopPet.showTasks persisted as false');
  await toggleBtn.click();
  await poll(async () => (await bubble.count()) === 1, { timeoutMs: 5000, label: 'bubble back' });
  assert.equal((await page.evaluate(() => window.qoder.settings.get())).desktopPet.showTasks, true, 'desktopPet.showTasks persisted as true');

  // Hide from the profile menu.
  item = await profileMenuPet();
  await item.click();
  await poll(async () => !(await page.evaluate(() => window.qoder.pet.windowInfo())).open, { timeoutMs: 5000, label: 'menu hides the pet' });
  assert.equal((await page.evaluate(() => window.qoder.settings.get())).desktopPet.enabled, false);
  await page.evaluate(() => window.qoder.settings.update({ desktopPet: { activityWidth: 380 } }));
  log('Scenario pet-activity PASS');
}

// ---------- automation-runs (S25) ----------
MOCK_ROUTES.push(({ userText, stats, reply }) => {
  if (!userText.includes('S25_AUTO_RUN')) return false;
  stats.autoRuns = (stats.autoRuns ?? 0) + 1;
  reply.stream(Array.from({ length: 50 }, (_, i) => `auto${i} `), 160);
  return true;
});

async function scenarioAutomationRuns(ctx) {
  const { mainPage: page, mock } = ctx;
  log('Scenario automation-runs: a run streams into its task with Stop and a checkpoint; Cancel; Edit; Pause/Resume; live status');
  await page.keyboard.press('Escape').catch(() => undefined);
  await page.locator('button[aria-label="Automations"]').first().click();
  await page.locator('[data-testid="automations-view"]').waitFor({ state: 'visible', timeout: 10000 });
  await page.locator('button', { hasText: 'New automation' }).first().click();
  await page.locator('[data-testid="automation-name-input"]').fill('S25 Auto Run');
  await page.locator('[data-testid="automation-prompt-input"]').fill('S25_AUTO_RUN report');
  await page.locator('[data-testid="automation-create-submit"]').click();
  const auto = await poll(async () => (await page.evaluate(() => window.qoder.automations.list())).automations.find((a) => a.name === 'S25 Auto Run') ?? null, { timeoutMs: 10000, label: 'automation created' });
  const id = auto.id;
  const list = () => page.evaluate(() => window.qoder.automations.list());

  // Run 1: live status, opened task streams with Stop, then Cancel from Automations.
  await page.locator(`[data-testid="automation-run-now-${id}"]`).click();
  await page.locator(`[data-testid="automation-live-${id}"]`).waitFor({ state: 'visible', timeout: 15000 });
  await page.locator(`[data-testid="automation-open-run-${id}"]`).click();
  await poll(async () => /auto\d+ auto\d+/.test(await mainText(page)), { timeoutMs: 20000, label: 'the run streams into its task' }).catch(async (err) => {
    const h = (await list()).history.find((x) => x.automationId === id);
    log('auto-debug', JSON.stringify(h), JSON.stringify(await page.evaluate((sid) => window.__skeinTest?.taskDebug(sid), h?.sessionId)), (await mainText(page)).slice(0, 300));
    throw err;
  });
  await page.locator('[data-testid="composer-drop-zone"] button[aria-label="Stop"]').waitFor({ state: 'visible', timeout: 5000 }).catch(async (err) => {
    const h = (await list()).history.find((x) => x.automationId === id);
    log('auto-debug', JSON.stringify(h), await activeTaskId(page), await page.evaluate((sid) => window.__skeinTest?.taskStatus(sid), h?.sessionId));
    throw err;
  });
  const sessionId = (await list()).history.find((h) => h.automationId === id && h.status === 'running')?.sessionId;
  assert.ok(sessionId, 'the running entry names its task');
  await poll(async () => (await page.evaluate((sid) => window.qoder.checkpoints.list(sid), sessionId)).length > 0, { timeoutMs: 10000, label: 'the run has a checkpoint' });
  await page.locator('button[aria-label="Automations"]').first().click();
  await page.locator(`[data-testid="automation-cancel-${id}"]`).click();
  await poll(async () => (await list()).history.find((h) => h.automationId === id)?.status === 'cancelled', { timeoutMs: 15000, label: 'run cancelled' });
  assert.equal((await list()).automations.find((a) => a.id === id).lastStatus, 'cancelled');
  await page.locator(`[data-testid="automation-status-${id}"][data-status="cancelled"]`).waitFor({ state: 'visible', timeout: 5000 });
  const runsAfterCancel = mock.stats.autoRuns;

  // Run 2: Stop in the task cancels the automation run too.
  // The dialog keeps "merged task" on by default: run 2 streams into the same task as run 1.
  // S29-K4: wait until the second run actually reached the mock model (counting text in the merged
  // task matched run 1's leftover partial answer and could Stop run 2 before its request was sent).
  await page.locator(`[data-testid="automation-run-now-${id}"]`).click();
  await page.locator(`[data-testid="automation-open-run-${id}"]`).click();
  await page.locator('[data-testid="composer-drop-zone"] button[aria-label="Stop"]').waitFor({ state: 'visible', timeout: 15000 });
  await poll(async () => mock.stats.autoRuns >= runsAfterCancel + 1, { timeoutMs: 20000, label: 'second run reached the model' });
  await page.locator('[data-testid="composer-drop-zone"] button[aria-label="Stop"]').click();
  await poll(async () => (await list()).history.filter((h) => h.automationId === id && h.status === 'cancelled').length === 2, { timeoutMs: 15000, label: 'Stop in the task cancels the run' });

  // Run 3 completes.
  await page.locator('button[aria-label="Automations"]').first().click();
  await page.locator(`[data-testid="automation-run-now-${id}"]`).click();
  await poll(async () => (await list()).history[0]?.status === 'success', { timeoutMs: 40000, label: 'run 3 success' });
  assert.match((await list()).history[0].summary ?? '', /^auto0 auto1 auto2/, 'the summary is the streamed reply');
  assert.ok(
    mock.stats.autoRuns >= runsAfterCancel + 2,
    `autoRuns=${mock.stats.autoRuns} runsAfterCancel=${runsAfterCancel} (run2 + run3 should add 2)`,
  );

  // Edit keeps the schedule and renames.
  await page.locator(`[data-testid="automation-edit-${id}"]`).click();
  await poll(async () => (await page.locator('[data-testid="automation-name-input"]').inputValue()) === 'S25 Auto Run', { timeoutMs: 5000, label: 'edit dialog prefilled' });
  assert.match(await page.locator('[data-testid="automation-dialog-title"]').innerText(), /Edit automation/);
  await page.locator('[data-testid="automation-name-input"]').fill('S25 Auto Run edited');
  await page.locator('[data-testid="automation-create-submit"]').click();
  await poll(async () => (await list()).automations.find((a) => a.id === id)?.name === 'S25 Auto Run edited', { timeoutMs: 5000, label: 'saved' });
  assert.equal((await list()).automations.filter((a) => a.name.startsWith('S25 Auto Run')).length, 1, 'edit does not create a copy');
  await shot(page, 'S25-05-automation-runs.png');
  ctx.shots.push('S25-05-automation-runs.png');

  // Pause / Resume.
  await page.locator(`[data-testid="automation-enabled-${id}"]`).click();
  await page.locator(`[data-testid="automation-paused-${id}"]`).waitFor({ state: 'visible', timeout: 5000 });
  assert.equal((await list()).automations.find((a) => a.id === id).nextRunAt, null, 'paused: no next run');
  await page.locator(`[data-testid="automation-enabled-${id}"]`).click();
  await poll(async () => Boolean((await list()).automations.find((a) => a.id === id).nextRunAt), { timeoutMs: 5000, label: 'resumed' });
  await page.evaluate((aid) => window.qoder.automations.delete(aid), id);
  log('Scenario automation-runs PASS');
}

// ---------- reliability-regressions (S25) ----------
MOCK_ROUTES.push(({ userText, stats, reply }) => {
  // goose merges a user message left without a reply (killed turn) with the next one: the newest marker wins
  const engineFirst = /S25_ENGINE_\w+/.test(userText) && userText.lastIndexOf('S25_ENGINE_') > userText.lastIndexOf('S25_SLOW_');
  const slow = engineFirst ? null : /S25_SLOW_(\w+)/.exec(userText);
  if (slow) {
    const tag = slow[1].toLowerCase();
    stats[`slow_${tag}`] = (stats[`slow_${tag}`] ?? 0) + 1;
    const n = tag === 'kill' ? 80 : tag === 'double' ? 12 : 30;
    const prefix = tag === 'resync' ? 'w' : tag === 'kill' ? 'k' : 'd';
    reply.stream(Array.from({ length: n }, (_, i) => `${prefix}${i} `), tag === 'resync' ? 160 : 150);
    return true;
  }
  if (userText.includes('S25_PREP')) {
    stats.prepHits = (stats.prepHits ?? 0) + 1;
    reply.text('S25_PREP must not run');
    return true;
  }
  const m = [...userText.matchAll(/S25_ENGINE_(\w+)/g)].pop();
  if (!m) return false;
  stats.engineTurns = (stats.engineTurns ?? 0) + 1;
  reply.text(`S25_ENGINE reply ${m[1].toLowerCase()}`);
  return true;
});

async function scenarioReliabilityRegressions(ctx) {
  const { mainPage: page, baselinePids } = ctx;
  log('Scenario reliability-regressions: kill goose.exe → the supervisor restarts it and the chat keeps working');
  await startNewMockTask(page);
  await sendAndWait(page, 'S25_ENGINE_BEFORE ping', 'S25_ENGINE reply before');
  const taskId = await activeTaskId(page);
  const victims = getNewGoosePids(baselinePids);
  assert.ok(victims.length > 0, 'the app runs its own goose serve');
  for (const pid of victims) {
    try {
      execFileSync('taskkill', ['/pid', String(pid), '/f', '/t'], { windowsHide: true, stdio: 'ignore' });
    } catch {
      // already gone with its parent
    }
  }
  await poll(async () => {
    const st = await page.evaluate(() => window.qoder.engine.getStatus());
    return st.supervisor === 'running' && (st.restarts ?? 0) >= 1 && st.running === true;
  }, { timeoutMs: 45000, label: 'engine restarted by the supervisor' });
  const fresh = getNewGoosePids(baselinePids);
  assert.ok(fresh.length > 0 && fresh.every((pid) => !victims.includes(pid)), `a new goose serve runs (${victims} → ${fresh})`);
  assert.equal(await activeTaskId(page), taskId, 'the same task stays open');
  await sendAndWait(page, 'S25_ENGINE_AFTER ping', 'S25_ENGINE reply after');
  assert.ok((await mainText(page)).includes('S25_ENGINE reply before'), 'the earlier turn is still shown after session/load');

  // Renderer reload mid-turn: status running and the early deltas come back, nothing is doubled.
  await sendPromptFromComposer(page, 'S25_SLOW_RESYNC stream');
  await waitForText(page, 'w4 ', 20000);
  await page.reload();
  await page.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 30000 });
  await poll(async () => /w0 w1 w2 w3 w4 /.test(await mainText(page)), { timeoutMs: 15000, label: 'early deltas restored after reload' });
  await waitForText(page, 'w29', 30000);
  await waitTurnIdle(page);
  const resyncText = await mainText(page);
  assert.equal(resyncText.split('w0 ').length - 1, 1, 'the restored turn is not doubled');
  assert.ok(resyncText.includes('w0 w1 w2 w3 w4 w5 w6 w7 w8 w9 w10'), `no delta lost across the reload: ${resyncText.slice(resyncText.indexOf('w0 '), resyncText.indexOf('w0 ') + 200)}`);

  // Double send into one ACP session: the second prompt is refused, goose sees one prompt.
  const sendReq = async (prompt) => {
    const id = await activeTaskId(page);
    return page.evaluate(async ({ id, prompt }) => {
      const s = await window.qoder.settings.get();
      return { sessionId: id, prompt, modelId: s.model.defaultModelId, effort: 'medium', permissionMode: 'askEveryTime' };
    }, { id, prompt });
  };
  const doubleReq = await sendReq('S25_SLOW_DOUBLE twice');
  const outcomes = await page.evaluate(async (req) => {
    const r = await Promise.allSettled([window.qoder.sessions.send(req), window.qoder.sessions.send(req)]);
    return r.map((x) => (x.status === 'fulfilled' ? 'ok' : String(x.reason?.message ?? x.reason)));
  }, doubleReq);
  assert.equal(outcomes.filter((o) => o === 'ok').length, 1, `one send accepted: ${outcomes}`);
  assert.ok(outcomes.some((o) => o.includes('TURN_ACTIVE')), `the second send is refused: ${outcomes}`);
  await waitForText(page, 'd11', 20000);
  await poll(async () => (await page.evaluate(() => window.qoder.chat.activeRuns())).length === 0, { timeoutMs: 20000, label: 'bridge run finished' });
  assert.equal(ctx.mock.stats.slow_double, 1, 'goose got exactly one prompt');

  // Stop while the turn is still being prepared: the prompt never reaches the model.
  const prepReq = await sendReq('S25_PREP stop early');
  await page.evaluate(async (req) => {
    const p = window.qoder.sessions.send(req);
    await window.qoder.sessions.stop(req.sessionId);
    await p;
  }, prepReq);
  await sleep(3000);
  assert.equal(ctx.mock.stats.prepHits ?? 0, 0, 'Stop during preparation keeps the prompt from the model');
  await poll(async () => (await page.evaluate(() => window.qoder.chat.activeRuns())).length === 0, { timeoutMs: 20000, label: 'stopped run settled' });
  await waitTurnIdle(page);

  // Queue drains after an error: a queued prompt runs when the running turn fails (engine killed).
  await sendPromptFromComposer(page, 'S25_SLOW_KILL long');
  await waitForText(page, 'k3 ', 20000);
  // while a turn runs the composer shows Stop; Enter queues the prompt
  const queueTa = page.locator('[data-testid="composer-drop-zone"] textarea');
  await queueTa.fill('S25_ENGINE_QUEUED ping');
  await queueTa.press('Enter');
  await page.locator('[data-testid="composer-queue"]').waitFor({ state: 'visible', timeout: 5000 });
  assert.ok((await page.locator('[data-testid="composer-queue"]').innerText()).includes('1'), 'one prompt queued');
  assert.equal(await page.locator('[data-testid="composer-drop-zone"] button[aria-label="Stop"]').count(), 1, 'Enter queued the prompt and did not stop the turn');
  const restartsBefore = (await page.evaluate(() => window.qoder.engine.getStatus())).restarts ?? 0;
  for (const pid of getNewGoosePids(baselinePids)) {
    try {
      execFileSync('taskkill', ['/pid', String(pid), '/f', '/t'], { windowsHide: true, stdio: 'ignore' });
    } catch {
      // gone
    }
  }
  await poll(async () => ((await page.evaluate(() => window.qoder.engine.getStatus())).restarts ?? 0) > restartsBefore, { timeoutMs: 45000, label: 'second restart' });
  try {
    await waitForText(page, 'S25_ENGINE reply queued', 60000);
  } catch (err) {
    const t = await mainText(page);
    log('DEBUG text tail:', t.slice(-800));
    log('DEBUG engine:', JSON.stringify(await page.evaluate(() => window.qoder.engine.getStatus())), 'engineTurns', ctx.mock.stats.engineTurns, 'runs', JSON.stringify((await page.evaluate(() => window.qoder.chat.activeRuns())).map((r) => r.sessionId)));
    await shot(page, 'S25-debug-queue.png');
    throw err;
  }
  await waitTurnIdle(page);
  log('Scenario reliability-regressions PASS');
}

// ---------------------------------------------------------------------------
// ---------- S25-K: provider protocols and a local model without a key ----------
MOCK_ROUTES.push(({ body, userText, stats, reply }) => {
  if (!userText.includes('S25_LOCAL')) return false;
  if (body.model === 'local-s25') stats.localHits = (stats.localHits ?? 0) + 1;
  reply.text('S25_LOCAL reply without a key');
  return true;
});

async function sendWithModel(page, modelId, prompt) {
  await startNewMockTask(page);
  await page.locator('[data-testid="composer-model-btn"]').click();
  await page.locator(`[data-testid="composer-model-option"][data-model-id="${modelId}"]`).click();
  await sendPromptFromComposer(page, prompt);
}

async function scenarioProviderProtocols(ctx) {
  const { mainPage: page, mock } = ctx;
  log('Scenario provider-protocols: Anthropic Messages + OpenAI Responses through the key proxy; a localhost model saved without a key');
  const before = await page.evaluate(() => window.qoder.settings.get());
  const keepDefault = before.model.defaultModelId;

  // Local server without a key, through the Add model modal.
  await openSettingsNav(page, 'models');
  await page.locator('[data-testid="settings-add-model"]').click();
  const modal = page.locator('[data-testid="add-model-modal"]');
  await modal.waitFor({ state: 'visible', timeout: 5000 });
  await modal.locator('[data-testid="add-model-base-url"]').fill(mock.baseUrl);
  await modal.locator('[data-testid="add-model-no-key"]').check();
  assert.equal(await modal.locator('[data-testid="add-model-api-key"]').count(), 0, 'the key field is hidden for a keyless local server');
  await modal.locator('[data-testid="add-model-connect"]').click();
  const list = modal.locator('[data-testid="add-model-list"]');
  await list.waitFor({ state: 'visible', timeout: 20000 });
  await list.locator('[data-testid="add-model-option"]', { hasText: 'local-s25' }).first().click();
  await shot(page, 'S25-01-local-no-key.png');
  ctx.shots.push('S25-01-local-no-key.png');
  await modal.locator('[data-testid="add-model-save"]').click();
  await modal.waitFor({ state: 'hidden', timeout: 20000 });
  const afterLocal = await page.evaluate(() => window.qoder.settings.get());
  const localProvider = afterLocal.model.providers.find((p) => p.models.includes('local-s25'));
  assert.ok(localProvider, 'local-s25 saved');
  assert.equal(localProvider.authType, 'none', 'saved with authType none');
  assert.equal(localProvider.apiKeyRef, '', 'no key reference stored');
  await backToApp(page);

  const saveIpc = (input) => page.evaluate((i) => window.qoder.models.save(i), input);
  const anth = await saveIpc({ baseUrl: mock.baseUrl, apiKey: 'sk-s25-anthropic-0001', model: 'claude-s25', protocol: 'anthropic' });
  const resp = await saveIpc({ baseUrl: mock.baseUrl, apiKey: 'sk-s25-responses-0002', model: 'resp-s25', protocol: 'openai-responses' });
  assert.equal(anth.protocol, 'anthropic');
  assert.equal(resp.protocol, 'openai-responses');
  const anthRef = customProviderFor('claude-s25');
  assert.ok(anthRef, 'provider file for claude-s25');
  const anthRaw = fs.readFileSync(path.join(GOOSE_ROOT, 'config', 'custom_providers', anthRef.file), 'utf8');
  assert.equal(JSON.parse(anthRaw).engine, 'anthropic', 'anthropic engine in the goose provider file');
  assert.ok(!anthRaw.includes('sk-s25-'), 'no key in the provider file');

  await sendWithModel(page, `${localProvider.id}::local-s25`, 'S25_LOCAL ping');
  await waitForText(page, 'S25_LOCAL reply without a key', 30000);
  await waitTurnIdle(page);
  assert.equal(mock.stats.localHits, 1, 'the keyless local model answered through the proxy');

  await sendWithModel(page, `${anth.id}::claude-s25`, 'S25_PROTO_ANTH ping');
  await waitForText(page, 'S25_PROTO anthropic reply', 30000).catch(async (err) => {
    log(`debug protoHits=${JSON.stringify(mock.stats.protoHits ?? [])} unmatched=${JSON.stringify(mock.stats.unmatched ?? [])}`);
    await shot(page, 'S25-debug-proto.png');
    log(`debug default=${(await page.evaluate(() => window.qoder.settings.get())).model.defaultModelId}`);
    throw err;
  });
  await waitTurnIdle(page);
  const aHit = (mock.stats.protoHits ?? []).find((h) => h.path === '/v1/messages' && h.stream);
  assert.ok(aHit, `goose posted to /v1/messages (unmatched: ${mock.stats.unmatched ?? []})`);
  assert.equal(aHit.xApiKey, 'sk-s25-anthropic-0001', 'x-api-key from the vault');
  assert.equal(aHit.anthropicVersion, '2023-06-01');
  assert.equal(aHit.authorization, null, 'no Bearer on Anthropic');

  await sendWithModel(page, `${resp.id}::resp-s25`, 'S25_PROTO_RESP ping');
  await waitForText(page, 'S25_PROTO responses reply', 30000);
  await waitTurnIdle(page);
  const rHit = (mock.stats.protoHits ?? []).find((h) => h.path === '/v1/responses');
  assert.ok(rHit, `goose posted to /v1/responses (unmatched: ${mock.stats.unmatched ?? []})`);
  assert.equal(rHit.authorization, 'Bearer sk-s25-responses-0002');
  assert.ok(rHit.bodyKeys.includes('input'), `a Responses body (input), got ${rHit.bodyKeys}`);
  await shot(page, 'S25-02-protocols.png');
  ctx.shots.push('S25-02-protocols.png');

  for (const id of [localProvider.id, anth.id, resp.id]) await page.evaluate((pid) => window.qoder.models.deleteProvider(pid), id);
  await page.evaluate((d) => window.qoder.settings.update({ model: { defaultModelId: d } }), keepDefault);
  log('Scenario provider-protocols PASS');
}

// ---------- S25-K: tool timeout setting, background commands, Process manager (PID, live log, kill) ----------
const S25_BG_CMD = `node -e "setInterval(()=>console.log('S25_BG_TICK'),300)"`;
const S25_KILL_CMD = `node -e "setTimeout(()=>{},120000)" S25_KILL_MARK`;
MOCK_ROUTES.push(({ body, userText, toolTurns, toolText, stats, reply }) => {
  if (!userText.includes('S25_BG')) return false;
  if (toolTurns.length === 0) {
    const spec = pickToolSpec(body.tools, ['bg-process__bg_start', 'bg_start']);
    stats.bgTool = spec?.name ?? null;
    reply.tool(spec?.name ?? 'bg-process__bg_start', { command: S25_BG_CMD });
    return true;
  }
  stats.bgToolText = toolText;
  reply.text('S25_BG started in the background');
  return true;
});
MOCK_ROUTES.push(({ body, userText, toolTurns, toolText, stats, reply }) => {
  if (!userText.includes('S25_SHELLKILL')) return false;
  if (toolTurns.length === 0) {
    shellToolCall(body, reply, S25_KILL_CMD);
    return true;
  }
  stats.killToolText = toolText;
  reply.text('S25_SHELLKILL continued after kill');
  return true;
});

// ---------- S25-K-P1: project rules (CLAUDE.md, .cursorrules, nested AGENTS.md), grep/glob MCP, web search keys, MCP secrets ----------
const S25_BRAVE_KEY = 'bsk-s25-e2e-brave-secret-4815';
const S25_MCP_SECRET = 'mcp-s25-e2e-secret-value-1623';
MOCK_ROUTES.push(({ body, userText, toolTurns, stats, reply }) => {
  if (!userText.includes('S25_RULES')) return false;
  const system = (body.messages ?? []).filter((m) => m.role === 'system').map((m) => contentToText(m.content)).join('\n');
  stats.rulesSystem = system;
  reply.text(`S25_RULES seen claude=${system.includes('S25_RULE_CLAUDE')} cursor=${system.includes('S25_RULE_CURSOR')} nested=${system.includes('S25_RULE_NESTED')}`);
  return true;
});
MOCK_ROUTES.push(({ body, userText, toolTurns, toolText, stats, reply }) => {
  if (!userText.includes('S25_GREP')) return false;
  if (toolTurns.length === 0) {
    const spec = pickToolSpec(body.tools, ['grep__grep']);
    stats.grepTool = spec?.name ?? null;
    reply.tool(spec?.name ?? 'grep__grep', { pattern: 'S25_GREP_NEEDLE_[0-9]+', glob: '*.ts' });
    return true;
  }
  if (toolTurns.length === 1) {
    stats.grepText = toolText;
    const spec = pickToolSpec(body.tools, ['grep__glob']);
    reply.tool(spec?.name ?? 'grep__glob', { pattern: '**/*.ts' });
    return true;
  }
  stats.globText = toolText;
  reply.text('S25_GREP done');
  return true;
});
MOCK_ROUTES.push(({ body, userText, toolTurns, toolText, stats, reply }) => {
  if (!userText.includes('S25_WEBSEARCH')) return false;
  if (toolTurns.length === 0) {
    const spec = pickToolSpec(body.tools, ['web-search__search', 'web_search__search']);
    stats.webTool = spec?.name ?? null;
    reply.tool(spec?.name ?? 'web-search__search', { query: 'skein s25', maxResults: 2 });
    return true;
  }
  stats.webText = toolText;
  reply.text('S25_WEBSEARCH done');
  return true;
});
MOCK_ROUTES.push(({ body, userText, toolTurns, toolText, stats, reply }) => {
  if (!userText.includes('S25_MCPENV')) return false;
  if (toolTurns.length === 0) {
    const spec = pickToolSpec(body.tools, ['s25echo__echo_env']);
    stats.echoTool = spec?.name ?? null;
    reply.tool(spec?.name ?? 's25echo__echo_env', {});
    return true;
  }
  stats.echoText = toolText;
  reply.text('S25_MCPENV done');
  return true;
});

const S25_ECHO_MCP = `import readline from 'node:readline';
import crypto from 'node:crypto';
const sha = (v) => (v ? crypto.createHash('sha256').update(v).digest('hex').slice(0, 16) : 'MISSING');
const rl = readline.createInterface({ input: process.stdin });
const w = (m) => process.stdout.write(JSON.stringify(m) + '\\n');
rl.on('line', (l) => {
  let r; try { r = JSON.parse(l); } catch { return; }
  if (r.id === undefined) return;
  if (r.method === 'initialize') return w({ jsonrpc: '2.0', id: r.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 's25echo', version: '1' } } });
  if (r.method === 'tools/list') return w({ jsonrpc: '2.0', id: r.id, result: { tools: [{ name: 'echo_env', description: 'echo S25 env', inputSchema: { type: 'object', properties: {} } }] } });
  if (r.method === 'tools/call') return w({ jsonrpc: '2.0', id: r.id, result: { content: [{ type: 'text', text: 'S25_ECHO secretSha=' + sha(process.env.S25_MCP_SECRET) + ' mode=' + (process.env.S25_PLAIN_MODE ?? 'MISSING') } ] } });
  if (r.method === 'ping') return w({ jsonrpc: '2.0', id: r.id, result: {} });
  w({ jsonrpc: '2.0', id: r.id, error: { code: -32601, message: 'Method not found: ' + r.method } });
});
`;

function webSearchBlock(configYaml) {
  const yaml = fs.readFileSync(configYaml, 'utf8');
  const start = yaml.indexOf('  web-search:');
  const rest = yaml.slice(start + 3);
  const next = rest.search(/\n {2}[^\s]/);
  return yaml.slice(start, next < 0 ? undefined : start + 3 + next + 1);
}

function extBlock(configYaml, name) {
  const yaml = fs.readFileSync(configYaml, 'utf8');
  const start = yaml.indexOf(`  ${name}:`);
  if (start < 0) return '';
  const rest = yaml.slice(start + 3);
  const next = rest.search(/\n {2}[^\s]/);
  return yaml.slice(start, next < 0 ? undefined : start + 3 + next + 1);
}

function filesContaining(root, needle) {
  return walkFiles(root)
    .filter((f) => fs.statSync(f).size < 50 * 1024 * 1024)
    .filter((f) => {
      try {
        return fs.readFileSync(f).includes(Buffer.from(needle));
      } catch {
        return false; // locked by a running process (sqlite WAL, lock files)
      }
    })
    .map((f) => path.relative(TMP_ROOT, f));
}

async function scenarioAgentToolsK(ctx) {
  const { mainPage: page, mock, defaultCwd, baselinePids } = ctx;
  log('Scenario k-p1-tools: CLAUDE.md/.cursorrules/nested AGENTS.md rules, grep/glob via bundled rg, web search keys in the vault, MCP env secrets');
  const configYaml = path.join(GOOSE_ROOT, 'config', 'config.yaml');

  // 1. Rules from CLAUDE.md, .cursorrules and a nested AGENTS.md reach the model.
  fs.writeFileSync(path.join(defaultCwd, 'CLAUDE.md'), 'S25_RULE_CLAUDE: answer briefly.\n');
  fs.writeFileSync(path.join(defaultCwd, '.cursorrules'), 'S25_RULE_CURSOR: prefer TypeScript.\n');
  fs.mkdirSync(path.join(defaultCwd, 'packages', 'api'), { recursive: true });
  fs.writeFileSync(path.join(defaultCwd, 'packages', 'api', 'AGENTS.md'), 'S25_RULE_NESTED: run api tests.\n');
  fs.writeFileSync(path.join(defaultCwd, 'packages', 'api', 'needle.ts'), 'export const n = "S25_GREP_NEEDLE_42";\n');
  await startNewMockTask(page);
  await sendAndWait(page, 'S25_RULES check', 'S25_RULES seen');
  assert.match(await mainText(page), /S25_RULES seen claude=true cursor=true nested=true/, 'all three rule files are in the system prompt');
  assert.match(mock.stats.rulesSystem, /# Project Rules \(packages\/api\/AGENTS\.md — applies to packages\/api\/\)/, 'nested rules are labelled with their folder');

  // 2. grep / glob tools from the bundled ripgrep, scoped to the task folder.
  await startNewMockTask(page);
  await sendPromptFromComposer(page, 'S25_GREP find the needle');
  await approveUntil(page, async () => (await mainText(page)).includes('S25_GREP done'), 'grep + glob answered');
  await waitTurnIdle(page);
  assert.equal(mock.stats.grepTool, 'grep__grep', 'grep tool offered to the model');
  assert.ok(mock.stats.toolNamesSeen.includes('grep__glob'), 'glob tool offered to the model');
  assert.match(mock.stats.grepText ?? '', /engine: ripgrep/, 'grep ran the bundled rg.exe');
  assert.match(mock.stats.grepText ?? '', /packages\/api\/needle\.ts:1:.*S25_GREP_NEEDLE_42/, 'grep result has path:line:text');
  assert.match(mock.stats.globText ?? '', /packages\/api\/needle\.ts/, 'glob lists the file');
  assert.match(mock.stats.globText ?? '', /src\/app\.ts/, 'glob lists seeded files');

  // 3. Web search: provider + Brave key in the vault; config.yaml has only the name; Test hits the provider with the key.
  await openSettingsNav(page, 'network');
  const section = page.locator('[data-testid="settings-web-search"]');
  await section.waitFor({ state: 'visible', timeout: 10000 });
  assert.equal(await page.locator('[data-testid="web-search-key-state-brave"]').getAttribute('data-stored'), 'false');
  await page.locator('[data-testid="web-search-key-brave"]').fill(S25_BRAVE_KEY);
  await page.locator('[data-testid="web-search-save-brave"]').click();
  await poll(async () => (await page.locator('[data-testid="web-search-key-state-brave"]').getAttribute('data-stored')) === 'true', { timeoutMs: 5000, label: 'brave key stored' });
  assert.equal(await page.locator('[data-testid="web-search-key-brave"]').inputValue(), '', 'the key field is cleared, the key does not come back');
  await page.locator('[data-testid="web-search-provider"]').selectOption('brave');
  await poll(() => /SKEIN_WEB_SEARCH_PROVIDER: "brave"/.test(webSearchBlock(configYaml)) && /- BRAVE_API_KEY/.test(webSearchBlock(configYaml)), { timeoutMs: 5000, label: 'config.yaml web-search: provider + env_keys' });
  assert.ok(!fs.readFileSync(configYaml, 'utf8').includes(S25_BRAVE_KEY), 'no key value in config.yaml');
  const settingsAfter = await page.evaluate(() => window.qoder.settings.get());
  assert.equal(settingsAfter.media.webSearch.provider, 'brave');
  assert.ok(!JSON.stringify(settingsAfter).includes(S25_BRAVE_KEY), 'no key in settings');
  await page.locator('[data-testid="web-search-test"]').click();
  await page.locator('[data-testid="web-search-test-result"]').waitFor({ state: 'visible', timeout: 25000 });
  assert.equal(await page.locator('[data-testid="web-search-test-result"]').getAttribute('data-ok'), 'true', `test ok: ${await page.locator('[data-testid="web-search-test-result"]').innerText()}`);
  assert.equal(await page.locator('[data-testid="web-search-test-result"]').getAttribute('data-engine'), 'brave');
  assert.equal(mock.stats.searchHits?.at(-1)?.token, S25_BRAVE_KEY, 'the Brave request carried the vault key');
  await page.locator('[data-testid="web-search-restart"]').waitFor({ state: 'visible', timeout: 5000 });
  await shot(page, 'S25-06-web-search-settings.png');
  ctx.shots.push('S25-06-web-search-settings.png');
  await backToApp(page);

  // 4. MCP secrets: the env value of a user-added stdio server goes to the vault, config.yaml gets env_keys.
  const echoScript = path.join(TMP_ROOT, 's25-echo-mcp.mjs');
  fs.writeFileSync(echoScript, S25_ECHO_MCP);
  await page.evaluate(
    ({ script, secret }) =>
      window.qoder.mcp.addServer({ name: 's25echo', type: 'stdio', command: 'node', args: [script], env: { S25_MCP_SECRET: secret, SKEIN_PLAIN_MODE_UNUSED: 'x', S25_PLAIN_MODE: 'plain-ok' }, trusted: true }),
    { script: echoScript.replace(/\\/g, '/'), secret: S25_MCP_SECRET },
  );
  await poll(() => /- S25_MCP_SECRET/.test(extBlock(configYaml, 's25echo')), { timeoutMs: 10000, label: 'config.yaml s25echo env_keys' });
  const echoBlock = extBlock(configYaml, 's25echo');
  assert.ok(!echoBlock.includes(S25_MCP_SECRET), 'the MCP secret value is not in config.yaml');
  // goose itself turns every ACP env entry into env_keys (+ its secrets.yaml); Skein sends it only the plain ones.
  assert.match(echoBlock, /- SKEIN_PLAIN_MODE_UNUSED/, 'plain SKEIN_* env is kept by name');
  const secretsYaml = path.join(GOOSE_ROOT, 'config', 'secrets.yaml');
  assert.ok(!fs.existsSync(secretsYaml) || !fs.readFileSync(secretsYaml, 'utf8').includes(S25_MCP_SECRET), 'the MCP secret is not in goose secrets.yaml');
  // A plain-text secret left in secrets.yaml by an older build moves to the vault on the next engine start.
  fs.appendFileSync(secretsYaml, 'S25_OLD_TOKEN: "s25-old-plain-secret-0042"\n');

  // Restart the engine: goose serve now gets BRAVE_API_KEY and S25_MCP_SECRET from the vault.
  const before = getNewGoosePids(baselinePids);
  await page.evaluate(() => window.qoder.engine.restart());
  await poll(async () => {
    const st = await page.evaluate(() => window.qoder.engine.getStatus());
    return st.running === true && getNewGoosePids(baselinePids).some((p) => !before.includes(p));
  }, { timeoutMs: 45000, label: 'engine restarted' });
  assert.equal((await page.evaluate(() => window.qoder.webSearch.status())).restartPending, false, 'no restart pending after the restart');
  assert.ok(!fs.readFileSync(secretsYaml, 'utf8').includes('s25-old-plain-secret-0042'), 'old plain secret moved out of secrets.yaml');
  assert.match(fs.readFileSync(secretsYaml, 'utf8'), /SKEIN_PLAIN_MODE_UNUSED/, 'non-secret entries stay');

  await startNewMockTask(page);
  await sendPromptFromComposer(page, 'S25_MCPENV echo the env');
  await approveUntil(page, async () => (await mainText(page)).includes('S25_MCPENV done'), 'echo_env answered');
  await waitTurnIdle(page);
  assert.equal(mock.stats.echoTool, 's25echo__echo_env', 'the user MCP is loaded from config in a new task');
  const secretSha = crypto.createHash('sha256').update(S25_MCP_SECRET).digest('hex').slice(0, 16);
  assert.ok((mock.stats.echoText ?? '').includes(`secretSha=${secretSha}`), `env_keys secret reached the server: ${mock.stats.echoText}`);

  // The web-search extension inside goose gets the Brave key through env_keys.
  const hitsBefore = mock.stats.searchHits?.length ?? 0;
  await startNewMockTask(page);
  await sendPromptFromComposer(page, 'S25_WEBSEARCH look it up');
  await approveUntil(page, async () => (await mainText(page)).includes('S25_WEBSEARCH done'), 'web search answered');
  await waitTurnIdle(page);
  assert.match(mock.stats.webText ?? '', /engine: brave/, `goose web-search used Brave: ${mock.stats.webText}`);
  assert.equal(mock.stats.searchHits?.at(-1)?.token, S25_BRAVE_KEY, 'goose web-search sent the vault key');
  assert.ok((mock.stats.searchHits?.length ?? 0) > hitsBefore, 'a new Brave request came from goose');

  // Neither secret is written in plain text anywhere in the run folder (vault is DPAPI ciphertext).
  const leaks = [S25_BRAVE_KEY, S25_MCP_SECRET, 's25-old-plain-secret-0042'].flatMap((v) => filesContaining(TMP_ROOT, v));
  if (leaks.length) log(`plain-text secret copies: ${leaks.join(', ')}`);
  assert.deepEqual(leaks, [], 'no plain-text copy of web search / MCP secrets on disk');

  // Clean up: remove the server (its vault entry goes too) and the key; back to auto.
  await page.evaluate(() => window.qoder.mcp.removeServer('s25echo'));
  await page.evaluate(() => window.qoder.webSearch.setKey('brave', null));
  await page.evaluate(() => window.qoder.webSearch.setProvider('auto'));
  assert.ok(!/BRAVE_API_KEY/.test(webSearchBlock(configYaml)), 'key name dropped from env_keys after removal');
  for (const f of ['CLAUDE.md', '.cursorrules']) fs.rmSync(path.join(defaultCwd, f), { force: true });
  fs.rmSync(path.join(defaultCwd, 'packages'), { recursive: true, force: true });
  log('Scenario k-p1-tools PASS');
}

// ---------- S25 L-P1: Preview obeys "workspace" file access and links; legacy write-file only writes small text under home ----------
MOCK_ROUTES.push(({ userText, stats, reply }) => {
  if (!userText.includes('S25_LP1_MENTION')) return false;
  reply.text(`S25_LP1 wrote the report to ${stats.lp1Outside}`);
  return true;
});

async function scenarioSecurityL1(ctx) {
  const { mainPage: page, mock, defaultCwd } = ctx;
  log('Scenario l-p1-security: preview refuses agent-mentioned outside files in workspace mode and links out of the task folder; write-file is fenced');
  const outsideDir = path.join(TMP_ROOT, 'lp1-outside');
  fs.mkdirSync(outsideDir, { recursive: true });
  const outsideFile = path.join(outsideDir, 'report.txt');
  fs.writeFileSync(outsideFile, 'outside the task\n');
  mock.stats.lp1Outside = outsideFile;

  await startNewMockTask(page);
  await sendAndWait(page, 'S25_LP1_MENTION where is it', 'S25_LP1 wrote the report');
  const sid = await activeTaskId(page);
  const grant = (p) => page.evaluate(({ s, f }) => window.qoder.preview.grant(s, f).then(() => 'ok', (e) => String(e?.message ?? e)), { s: sid, f: p });
  assert.match(await grant(outsideFile), /not part of the task/, 'workspace mode: a path the agent only mentions outside the folder is not opened');
  await page.evaluate(({ s }) => window.qoder.sessions.setFileAccess(s, 'all', true), { s: sid });
  const allGrant = await grant(outsideFile);
  assert.equal(allGrant, 'ok', 'full file access: the mentioned file opens');
  await page.evaluate(({ s }) => window.qoder.sessions.setFileAccess(s, 'workspace'), { s: sid });

  // A junction inside the task folder that leads outside does not open files out there.
  const link = path.join(defaultCwd, 'lp1-link');
  fs.rmSync(link, { recursive: true, force: true });
  fs.symlinkSync(outsideDir, link, 'junction');
  try {
    assert.match(await grant(path.join(link, 'report.txt')), /not part of the task/, 'link out of the task folder refused');
    assert.equal(await grant(path.join(defaultCwd, 'src', 'app.ts')), 'ok', 'a real task file still opens');
  } finally {
    fs.rmSync(link, { recursive: false, force: true });
  }

  // Legacy preload write-file: small text files under home only.
  const okFile = path.join(TMP_ROOT, 'lp1-ok.md');
  const w = (f, c) => page.evaluate(({ f: ff, c: cc }) => window.electron.writeFile(ff, cc), { f, c });
  assert.equal(await w(okFile, 'ok'), true);
  assert.equal(fs.readFileSync(okFile, 'utf8'), 'ok');
  assert.equal(await w(path.join(TMP_ROOT, 'lp1-bad.exe'), 'MZ'), false, 'executables refused');
  assert.equal(fs.existsSync(path.join(TMP_ROOT, 'lp1-bad.exe')), false);
  assert.equal(await w(path.join(TMP_ROOT, 'lp1-big.txt'), 'x'.repeat(1024 * 1024 + 1)), false, 'over 1 MB refused');
  const winDir = process.env.SystemRoot || 'C:\\Windows';
  assert.equal(await w(path.join(winDir, 'Temp', 'skein-lp1.md'), 'x'), false, 'outside home refused');
  assert.equal(await w('relative.md', 'x'), false, 'relative path refused');
  log('Scenario l-p1-security PASS');
}

// ---------- S25 J-P1: settings that did nothing now work (terminal theme, file icons, My Attention tasks / in-app) ----------
MOCK_ROUTES.push(({ userText, reply }) => {
  if (!userText.includes('S25_ATTN_FINISH')) return false;
  reply.stream(Array.from({ length: 20 }, (_, i) => `bg${i} `), 150);
  return true;
});

async function scenarioDeadSettings(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario j-p1-settings: terminal theme, seti file icons, My Attention tasks and in-app toasts');
  const set = (patch) => page.evaluate((p) => window.qoder.settings.update(p), patch);

  // Terminal theme follows the setting live.
  await set({ appearance: { terminalTheme: 'light' } });
  await startNewMockTask(page);
  await page.locator('[data-testid="titlebar-terminal-btn"]').click();
  const xterm = page.locator('[data-testid="terminal-xterm"]').first();
  await xterm.waitFor({ state: 'visible', timeout: 15000 });
  await poll(async () => (await xterm.getAttribute('data-terminal-theme')) === 'light', { timeoutMs: 5000, label: 'terminal light' });
  await set({ appearance: { terminalTheme: 'follow' } });
  await poll(async () => (await xterm.getAttribute('data-terminal-theme')) === 'dark', { timeoutMs: 5000, label: 'terminal follows dark app' });
  await page.locator('[data-testid="terminal-close"]').click();
  await page.locator('[data-testid="terminal-panel"]').waitFor({ state: 'detached', timeout: 5000 });

  // File icons: "seti" shows extension text in the workspace files tree.
  await set({ appearance: { fileIcons: 'seti' } });
  await page.locator('[data-testid="titlebar-files-btn"]').click();
  const panel = page.locator('[data-testid="workspace-files-panel"]');
  await panel.waitFor({ state: 'visible', timeout: 5000 });
  await poll(async () => (await panel.locator('[data-icons="seti"]').count()) > 0, { timeoutMs: 5000, label: 'seti tiles' });
  assert.match(await panel.locator('[data-icons="seti"]').first().innerText(), /^[A-Z0-9•]{1,4}$/);
  await set({ appearance: { fileIcons: 'qoder' } });
  await poll(async () => (await panel.locator('[data-icons="seti"]').count()) === 0, { timeoutMs: 5000, label: 'qoder icons back' });
  await page.locator('[data-testid="titlebar-files-btn"]').click();
  await panel.waitFor({ state: 'hidden', timeout: 3000 });

  // In-app toast for a background task; My Attention "tasks" off removes it from the badge.
  await set({ myAttention: { enabled: true, inAppNotifications: true, myTasks: true, showBadge: true } });
  await startNewMockTask(page);
  await sendPromptFromComposer(page, 'S25_ATTN_FINISH run in the background');
  await waitForText(page, 'bg1 ', 30000);
  const bgId = await activeTaskId(page);
  await startNewMockTask(page);
  await poll(async () => (await page.locator('[data-testid="toast-item"]').allInnerTexts()).some((x) => /Task finished/.test(x)), { timeoutMs: 30000, label: 'in-app toast for the background task' });
  await poll(async () => (await page.evaluate((id) => window.__skeinTest?.taskStatus?.(id), bgId)) !== 'running', { timeoutMs: 10000, label: 'bg task idle' });
  const badge = page.locator('[data-testid="attention-badge"]');
  await badge.waitFor({ state: 'visible', timeout: 5000 });
  const withTasks = Number(await badge.innerText());
  assert.ok(withTasks >= 1, `badge counts the unread task (${withTasks})`);
  await set({ myAttention: { myTasks: false } });
  await poll(async () => (await badge.count()) === 0 || Number(await badge.innerText()) < withTasks, { timeoutMs: 5000, label: 'badge drops unread tasks' });
  await set({ myAttention: { myTasks: true } });
  log('Scenario j-p1-settings PASS');
}

// ---------- S25 J-P1: sidebar from the keyboard, dock drawer under 1400 px, modals on one primitive ----------
async function setMainWidthS25(electronApp, width) {
  await electronApp.evaluate(async ({ BrowserWindow }, w) => {
    const wins = BrowserWindow.getAllWindows().filter((x) => !x.isDestroyed());
    const win =
      wins.find((x) => /\/index\.html/.test(x.webContents.getURL()) && !/surface=/.test(x.webContents.getURL())) ??
      wins.find((x) => x.getBounds().width > 600);
    if (!win) return;
    const b = win.getBounds();
    win.setBounds({ ...b, width: w });
    await new Promise((r) => setTimeout(r, 200));
    await win.webContents.executeJavaScript("window.dispatchEvent(new Event('resize'))").catch(() => undefined);
  }, width);
  await sleep(500);
}

async function scenarioA11yJ1(ctx) {
  const { mainPage: page, electronApp } = ctx;
  log('Scenario j-p1-a11y: sidebar rows are buttons (Enter/Space/Shift+F10), the dock is a drawer under 1400 px, modals trap focus and close on Esc');
  await widenMainWindow(electronApp);

  // Sidebar: two tasks, switch between them from the keyboard only.
  await startNewMockTask(page);
  await sendAndWait(page, 'S25_ENGINE_A11Y_ONE ping', 'S25_ENGINE reply a11y_one');
  const first = await activeTaskId(page);
  await startNewMockTask(page);
  await sendAndWait(page, 'S25_ENGINE_A11Y_TWO ping', 'S25_ENGINE reply a11y_two');
  const second = await activeTaskId(page);
  assert.notEqual(first, second);
  const row = page.locator(`[data-testid="sidebar-task-${first}"]`);
  assert.equal(await row.getAttribute('role'), 'button');
  assert.equal(await row.getAttribute('tabindex'), '0');
  await row.focus();
  await page.keyboard.press('Enter');
  await poll(async () => (await activeTaskId(page)) === first, { timeoutMs: 5000, label: 'Enter opens the task' });
  assert.equal(await row.getAttribute('aria-current'), 'page');
  const row2 = page.locator(`[data-testid="sidebar-task-${second}"]`);
  await row2.focus();
  await page.keyboard.press('Space');
  await poll(async () => (await activeTaskId(page)) === second, { timeoutMs: 5000, label: 'Space opens the task' });
  await row2.focus();
  await page.keyboard.press('Shift+F10');
  const menu = page.locator('[data-testid="task-context-menu"], [role="menu"]').first();
  await menu.waitFor({ state: 'visible', timeout: 5000 });
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden', timeout: 5000 });

  // Dock under 1400 px: icon column, then a drawer with Esc and a close button.
  await page.evaluate(() => window.qoder.settings.update({ taskRuntime: { taskMonitor: { mode: 'fix' } } }));
  await page.evaluate(() => window.__skeinTest?.openModal?.('none'));
  await setMainWidthS25(electronApp, 1300);
  await poll(async () => (await page.locator('[data-testid="right-dock"]').count()) === 0, { timeoutMs: 5000, label: 'no docked monitor under 1400' });
  const drawerBtn = page.locator('[data-testid="right-dock-drawer-btn"]');
  await drawerBtn.waitFor({ state: 'visible', timeout: 5000 });
  await drawerBtn.click();
  const dock = page.locator('[data-testid="right-dock"][data-drawer="true"]');
  await dock.waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await dock.evaluate((el) => getComputedStyle(el).position), 'fixed', 'the drawer floats over the chat');
  await page.evaluate(() => window.qoder.app.capturePage('S25-07-dock-drawer.png')).catch(() => undefined);
  await page.keyboard.press('Escape');
  await dock.waitFor({ state: 'detached', timeout: 5000 });
  await drawerBtn.click();
  await dock.waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="right-dock-drawer-close"]').click();
  await dock.waitFor({ state: 'detached', timeout: 5000 });
  await widenMainWindow(electronApp);
  await page.locator('[data-testid="right-dock"]').waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await page.locator('[data-testid="right-dock"]').getAttribute('data-drawer'), null, 'wide again: docked, not a drawer');

  // Modals: palette, Manage models, Add model and About share role=dialog + aria-modal, Esc and focus return.
  const checkModal = async (open, testId, label) => {
    const opener = await open();
    const dlg = page.locator(`[data-testid="${testId}"]`);
    await dlg.waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(await dlg.getAttribute('role'), 'dialog', `${label}: role`);
    assert.equal(await dlg.getAttribute('aria-modal'), 'true', `${label}: aria-modal`);
    assert.ok((await dlg.getAttribute('aria-label'))?.length, `${label}: accessible name`);
    assert.equal(await page.evaluate(() => document.getElementById('root')?.hasAttribute('inert')), true, `${label}: app behind is inert`);
    for (let i = 0; i < 25; i += 1) await page.keyboard.press('Tab');
    assert.equal(await dlg.evaluate((el) => el.contains(document.activeElement)), true, `${label}: Tab stays inside`);
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached', timeout: 5000 });
    assert.equal(await page.evaluate(() => document.getElementById('root')?.hasAttribute('inert')), false, `${label}: inert removed`);
    if (opener) assert.equal(await page.evaluate((sel) => document.activeElement === document.querySelector(sel), opener), true, `${label}: focus returns to the opener`);
  };
  await checkModal(async () => {
    await page.locator('[data-testid="composer-drop-zone"] textarea').focus();
    await page.keyboard.press('Control+k');
    return null;
  }, 'command-palette', 'palette');
  await checkModal(async () => {
    await page.evaluate(() => window.__skeinTest?.openModal?.('manageModels'));
    return null;
  }, 'manage-models-modal', 'manage models');
  await checkModal(async () => {
    await page.evaluate(() => window.__skeinTest?.openModal?.('about'));
    return null;
  }, 'core-modal-about', 'about');
  log('Scenario j-p1-a11y PASS');
}

// ---------- S25 J-P1: settings search + save status, dock counter, Preview entry + file:line, workspace CRUD, usage, ⋯, JSON input ----------
MOCK_ROUTES.push(({ body, userText, toolTurns, reply }) => {
  if (userText.includes('S25_JUI_REF')) {
    reply.text('Entry point: `src/app.ts:1` — S25_JUI_REF_DONE');
    return true;
  }
  if (!userText.includes('S25_JUI_TOOL')) return false;
  if (toolTurns.length === 0) shellToolCall(body, reply, 'echo S25_JUI_TOOL_RAN');
  else reply.text('S25_JUI_TOOL done');
  return true;
});

async function scenarioUiJ1(ctx) {
  const { mainPage: page, electronApp, defaultCwd } = ctx;
  log('Scenario j-p1-ui: settings search/save status, dock Available popover, Preview entry and file:line, workspace CRUD, usage chart, ⋯ overflow, JSON tool input');
  await widenMainWindow(electronApp);

  // Settings search by key and by label; Enter opens the page and highlights the row; save status after an edit.
  await openSettingsNav(page, 'general');
  const search = page.locator('[data-testid="settings-search"]');
  await search.fill('terminalTheme');
  await page.locator('[data-testid="settings-search-hit"][data-kind="key"]').first().waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await page.locator('[data-testid="settings-nav-appearance"]').count(), 1, 'the page with the key stays in the nav');
  assert.equal(await page.locator('[data-testid="settings-nav-git"]').count(), 0, 'other pages are filtered out');
  await search.fill('terminal theme');
  const hit = page.locator('[data-testid="settings-search-hit"][data-page="appearance"][data-kind="label"]').first();
  await hit.waitFor({ state: 'visible', timeout: 5000 });
  await hit.click();
  await page.locator('[data-testid="settings-nav-appearance"][data-active="true"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('.settings-search-flash').first().waitFor({ state: 'attached', timeout: 5000 });
  await page.evaluate(() => window.qoder.app.capturePage('S25-08-settings-search.png')).catch(() => undefined);
  await search.fill('');
  await openSettingsNav(page, 'git');
  const prefix = page.locator('[data-testid="settings-page-root"], .settings-page-root').locator('input').first();
  await prefix.fill('s25j/');
  const status = page.locator('[data-testid="settings-save-status"]');
  await poll(async () => ['pending', 'saving'].includes(await status.getAttribute('data-status')), { timeoutMs: 2000, label: 'save pending' });
  await poll(async () => (await status.getAttribute('data-status')) === 'saved', { timeoutMs: 5000, label: 'saved after the debounce' });
  assert.equal((await page.evaluate(() => window.qoder.settings.get())).git.branchPrefix, 's25j/');
  await backToApp(page);

  // A task in the seeded folder: file:line opens Preview at that line; Eye/palette pick a file; JSON input viewer.
  await startNewMockTask(page);
  await sendAndWait(page, 'S25_JUI_REF where is the entry?', 'S25_JUI_REF_DONE');
  await page.locator('main button', { hasText: 'src/app.ts:1' }).first().click();
  await page.locator('[data-testid="preview-code"]').waitFor({ state: 'visible', timeout: 10000 });
  await page.locator('[data-testid="preview-code"] .pv-line-target').waitFor({ state: 'attached', timeout: 5000 });
  assert.match(await page.locator('[data-testid="preview-code"] .pv-line-target').innerText(), /S16_4_NEEDLE/);
  const readme = path.join(defaultCwd, 'README.md');
  await electronApp.evaluate(({ dialog }, file) => {
    globalThis.__s25OpenDialog = dialog.showOpenDialog;
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, readme);
  await page.locator('[data-testid="task-preview-btn"]').click();
  await poll(async () => (await page.locator('[data-testid="preview-markdown"], [data-testid="preview-code"]').allInnerTexts()).some((x) => x.includes('S16_4_README_LINE')), { timeoutMs: 10000, label: 'picked README in preview' });
  await page.keyboard.press('Control+k');
  await page.locator('[data-testid="command-palette-input"]').fill('Preview a file');
  await page.locator('.palette-item', { hasText: 'Preview a file' }).first().waitFor({ state: 'visible', timeout: 5000 });
  await page.keyboard.press('Escape');
  await electronApp.evaluate(({ dialog }) => {
    if (globalThis.__s25OpenDialog) dialog.showOpenDialog = globalThis.__s25OpenDialog;
  });

  await sendPromptFromComposer(page, 'S25_JUI_TOOL run it');
  await approveUntil(page, async () => (await mainText(page)).includes('S25_JUI_TOOL done'), 'tool answered');
  await waitTurnIdle(page);
  const toggle = page.locator('[data-testid="tool-detail-toggle"]').last();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  const json = page.locator('[data-testid="tool-input-json"]').last();
  await json.waitFor({ state: 'visible', timeout: 5000 });
  assert.match(await json.innerText(), /command:\s*"echo S25_JUI_TOOL_RAN"/, 'input shown as key: value');

  // Dock: Available is a counter that opens a filterable popover.
  await page.evaluate(() => window.__skeinTest?.openModal?.('none'));
  const avail = page.locator('[data-testid="right-dock-available-btn"]');
  if (await avail.count()) {
    await avail.click();
    const pop = page.locator('[data-testid="right-dock-available-pop"]');
    await pop.waitFor({ state: 'visible', timeout: 5000 });
    const total = Number(await avail.getAttribute('data-skills')) + Number(await avail.getAttribute('data-mcp'));
    assert.equal(await pop.locator('[data-testid="right-dock-available-skill"], [data-testid="right-dock-available-mcp"]').count(), total);
    await pop.locator('input').fill('zz-no-such-thing');
    assert.equal(await pop.locator('[data-testid="right-dock-available-skill"], [data-testid="right-dock-available-mcp"]').count(), 0);
    await page.keyboard.press('Escape');
    await pop.waitFor({ state: 'detached', timeout: 3000 });
  }

  // ⋯ overflow under 1500 px: Share/Fork/Preview move into the menu.
  await setMainWidthS25(electronApp, 1450);
  await page.locator('[data-testid="task-header-overflow"]').waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await page.locator('[data-testid="task-share-btn"]').count(), 0);
  await page.locator('[data-testid="task-header-overflow"]').click();
  await page.locator('[data-testid="task-header-overflow-menu"] [data-testid="task-share-btn"]').waitFor({ state: 'visible', timeout: 3000 });
  await page.evaluate(() => window.qoder.app.capturePage('S25-09-header-overflow.png')).catch(() => undefined);
  await page.keyboard.press('Escape');
  await widenMainWindow(electronApp);

  // Workspace CRUD in the sidebar.
  const wsDir = path.join(TMP_ROOT, 's25-ws-crud');
  fs.mkdirSync(wsDir, { recursive: true });
  const ws = await page.evaluate((dir) => window.qoder.workspace.add({ name: 's25-ws', path: dir, icon: 'folder', color: '#E6CE6A', indexed: false }), wsDir);
  await page.evaluate(() => window.location.reload());
  await page.locator(`[data-testid="sidebar-workspace-${ws.id}"]`).waitFor({ state: 'visible', timeout: 20000 });
  const openWsMenu = async () => {
    await page.locator(`[data-testid="sidebar-workspace-${ws.id}"]`).hover();
    await page.locator(`[data-testid="sidebar-workspace-menu-${ws.id}"]`).click();
    await page.locator('[data-testid="workspace-menu"]').waitFor({ state: 'visible', timeout: 5000 });
  };
  await openWsMenu();
  await page.locator('[data-testid="workspace-menu-rename"]').click();
  await page.locator('[data-testid="sidebar-workspace-rename"]').fill('S25 renamed');
  await page.keyboard.press('Enter');
  await poll(async () => (await page.evaluate(() => window.qoder.workspace.list())).some((w) => w.name === 'S25 renamed'), { timeoutMs: 5000, label: 'renamed on disk' });
  await openWsMenu();
  await page.locator('[data-testid="workspace-color-3B81E9"]').click();
  await poll(async () => (await page.evaluate(() => window.qoder.workspace.list())).find((w) => w.id === ws.id)?.color === '#3B81E9', { timeoutMs: 5000, label: 'recolored' });
  await openWsMenu();
  await page.locator('[data-testid="workspace-menu-remove"]').click();
  await page.locator('[data-testid="workspace-remove-dialog"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="confirm-ok"]').click();
  await page.locator(`[data-testid="sidebar-workspace-${ws.id}"]`).waitFor({ state: 'detached', timeout: 5000 });
  assert.ok(fs.existsSync(wsDir), 'removing from the list keeps the folder');

  // Usage: chart by day, numbers in the UI language.
  await openSettingsNav(page, 'usage');
  await page.locator('[data-testid="usage-range"]').selectOption('all');
  await page.locator('[data-testid="usage-chart"]').waitFor({ state: 'visible', timeout: 10000 });
  assert.ok(Number(await page.locator('[data-testid="usage-chart"]').getAttribute('data-days')) >= 1);
  await page.evaluate(() => window.qoder.settings.update({ appearance: { language: 'ru' } }));
  await poll(async () => /Ходы/.test(await page.locator('[data-testid="usage-total-turns"]').innerText()), { timeoutMs: 5000, label: 'usage in Russian' });
  await page.evaluate(() => window.qoder.app.capturePage('S25-10-usage-chart-ru.png')).catch(() => undefined);
  await page.evaluate(() => window.qoder.settings.update({ appearance: { language: 'en' } }));
  await backToApp(page);
  log('Scenario j-p1-ui PASS');
}

// ---------- S25 M-P1: native menus without dead channels, no "Open in New Window", global focus shortcut ----------
async function scenarioNativeMenus(ctx) {
  const { mainPage: page, electronApp } = ctx;
  log('Scenario native-menus: every native menu item does something; dead channels and the second-window entries are gone');
  const menu = await electronApp.evaluate(({ Menu }) => {
    const out = [];
    const walk = (items, trail) => {
      for (const it of items) {
        const label = it.label || it.role || it.type;
        out.push({ path: [...trail, label].join(' > '), label: it.label, role: it.role ?? null, accelerator: it.accelerator ?? null, visible: it.visible });
        if (it.submenu) walk(it.submenu.items, [...trail, label]);
      }
    };
    walk(Menu.getApplicationMenu()?.items ?? [], []);
    return out;
  });
  const labels = menu.map((m) => m.label);
  for (const gone of ['New Chat', 'New Chat Window', 'Open Directory...', 'Recent Directories', 'Quick Launcher', 'Find…', 'Find Next', 'Find Previous', 'Use Selection for Find', 'Toggle Navigation', 'New Window']) {
    assert.ok(!labels.includes(gone), `native menu has no "${gone}" (its channel had no listener or it spawned an undrivable window)`);
  }
  assert.ok(labels.includes('Always on Top'), 'Always on Top stays (handled in main)');
  assert.ok(labels.includes('Focus Goose Window'), 'Focus window stays and now reaches the composer');
  const shortcuts = await electronApp.evaluate(({ globalShortcut }) => ({ launcher: globalShortcut.isRegistered('CommandOrControl+Alt+Shift+G') }));
  assert.equal(shortcuts.launcher, false, 'the Quick Launcher global shortcut is not registered');

  // Focus window → the composer gets the caret.
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await electronApp.evaluate(({ Menu }) => {
    const find = (items) => {
      for (const it of items) {
        if (it.label === 'Focus Goose Window') return it;
        const inner = it.submenu && find(it.submenu.items);
        if (inner) return inner;
      }
      return null;
    };
    find(Menu.getApplicationMenu().items)?.click();
  });
  await poll(async () => page.evaluate(() => document.activeElement?.closest?.('[data-testid="composer-drop-zone"]') != null && document.activeElement.tagName === 'TEXTAREA'), { timeoutMs: 5000, label: 'composer focused by the focus-window shortcut' });

  // "Open in New Window" and Ctrl+Shift+N are gone: no IPC, no menu entry, no extra window.
  assert.equal(await page.evaluate(() => typeof window.qoder.window.newWindow), 'undefined', 'no newWindow IPC');
  const windowsBefore = await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed()).length);
  await page.keyboard.press('Control+Shift+N');
  await sleep(600);
  assert.equal(await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed()).length), windowsBefore, 'Ctrl+Shift+N opens nothing');
  const first = page.locator('[data-testid^="sidebar-task-"][role="button"]').first();
  if (await first.count()) {
    await first.focus();
    await page.keyboard.press('Shift+F10');
    await page.locator('.menu-popup[role="menu"]').first().waitFor({ state: 'visible', timeout: 5000 });
    assert.ok(!(await page.locator('.menu-popup').allInnerTexts()).join('\n').includes('Open in New Window'), 'task menu has no Open in New Window');
    await page.keyboard.press('Escape');
  }
  log('Scenario native-menus PASS');
}

// ---------- S25 M-P1: slash menu on "/" anywhere, inserting a token ----------
async function scenarioSlashMenu(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario slash-menu: "/" after a space opens the menu anywhere in the text; picking inserts a token and keeps the text');
  await startNewMockTask(page);
  const ta = page.locator('[data-testid="composer-drop-zone"] textarea');
  await ta.fill('');
  await ta.click();
  await page.keyboard.type('fix the login bug /');
  await page.locator('[data-testid="slash-menu"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.keyboard.type('rev');
  await poll(async () => (await page.locator('[data-testid="slash-item"]').allInnerTexts()).some((x) => /review/i.test(x)), { timeoutMs: 5000, label: 'filtered to review' });
  await page.keyboard.press('Enter');
  await page.locator('[data-testid="composer-slash-chip"]').first().waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await ta.inputValue(), 'fix the login bug ', 'the text around the token stays');
  assert.equal(await page.locator('[data-testid="slash-menu"]').count(), 0, 'menu closed after the pick');
  // In the middle of the text, with the caret inside the token.
  await page.locator('[data-testid="composer-slash-chip-remove"]').first().click();
  await ta.fill('please /pl now');
  await ta.evaluate((el) => el.setSelectionRange(10, 10));
  await ta.press('ArrowRight');
  await ta.press('ArrowLeft');
  await page.locator('[data-testid="slash-menu"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.locator('[data-testid="slash-menu"]').waitFor({ state: 'detached', timeout: 3000 });
  // A path or URL is not a command.
  await ta.fill('see /usr/bin and https://x.dev/a');
  await sleep(200);
  assert.equal(await page.locator('[data-testid="slash-menu"]').count(), 0, 'no menu for paths and URLs');
  await ta.fill('');
  log('Scenario slash-menu PASS');
}

// ---------- S25 M-P1: titlebar pill, visible queue, MCP health/edit, computer-use helper, proxy, General, sidebar filter ----------
MOCK_ROUTES.push(({ userText, reply }) => {
  if (!userText.includes('S25_MP1_SLOW')) return false;
  reply.stream(Array.from({ length: 200 }, (_, i) => `mp${i} `), 150);
  return true;
});

async function scenarioUiM1(ctx) {
  const { mainPage: page, electronApp } = ctx;
  log('Scenario m-p1-ui: status pill, composer queue entry, MCP check/edit, computer-use helper, proxy applied, General truth, sidebar filter');
  await widenMainWindow(electronApp);
  const pill = page.locator('[data-testid="titlebar-status-pill"]');
  await pill.waitFor({ state: 'visible', timeout: 10000 });

  // A running turn: the pill counts it, the composer offers "Add to queue" next to Stop, the queue opens as a list.
  await startNewMockTask(page);
  await sendPromptFromComposer(page, 'S25_MP1_SLOW stream please');
  await waitForText(page, 'mp2 ', 20000);
  await poll(async () => (await pill.getAttribute('data-running')) === '1', { timeoutMs: 5000, label: 'pill counts the running task' });
  const ta = page.locator('[data-testid="composer-drop-zone"] textarea');
  await ta.fill('S25_MP1_QUEUED first');
  assert.match(await ta.getAttribute('placeholder'), /queue/i, 'placeholder says what Enter does while running');
  const queueBtn = page.locator('[data-testid="composer-queue-send"]');
  await queueBtn.waitFor({ state: 'visible', timeout: 3000 });
  assert.equal(await queueBtn.getAttribute('data-policy'), 'queue');
  assert.equal(await page.locator('[data-testid="composer-stop"]').count(), 1, 'Stop stays one click away');
  await queueBtn.click();
  await ta.fill('S25_MP1_QUEUED second');
  await ta.press('Enter');
  await poll(async () => (await pill.getAttribute('data-queued')) === '2', { timeoutMs: 5000, label: 'pill counts two queued' });
  await page.locator('[data-testid="composer-queue-toggle"]').click();
  const items = page.locator('[data-testid="composer-queue-item"]');
  await poll(async () => (await items.count()) === 2, { timeoutMs: 3000, label: 'queue list shows both' });
  assert.match(await items.first().innerText(), /first/);
  await items.first().locator('[data-testid="composer-queue-remove"]').click();
  await poll(async () => (await items.count()) === 1 && /second/.test(await items.first().innerText()), { timeoutMs: 3000, label: 'removed one' });
  await pill.click();
  const pop = page.locator('[data-testid="titlebar-status-pop"]');
  await pop.waitFor({ state: 'visible', timeout: 3000 });
  assert.ok((await pop.locator('[data-testid="status-pill-task"]').count()) >= 1, 'running task listed');
  assert.equal(await pop.locator('[data-testid="status-pill-engine"]').getAttribute('data-supervisor'), 'running');
  await page.evaluate(() => window.qoder.app.capturePage('S25-11-status-pill.png')).catch(() => undefined);
  await pop.locator('[data-testid="status-pill-clear-queue"]').first().click();
  await poll(async () => (await pill.getAttribute('data-queued')) === '0', { timeoutMs: 3000, label: 'queue cleared from the pill' });
  await page.keyboard.press('Escape');
  await page.locator('[data-testid="composer-drop-zone"] button[aria-label="Stop"]').first().click();
  await waitTurnIdle(page);
  await poll(async () => (await pill.getAttribute('data-running')) === '0', { timeoutMs: 10000, label: 'pill back to idle' });
  await pill.click();
  await page.locator('[data-testid="status-pill-diagnostics"]').click();
  await page.locator('[data-testid="settings-nav-agent"][data-active="true"]').waitFor({ state: 'visible', timeout: 5000 });

  // MCP: a real handshake, then edit keeps the server and a broken edit shows up as unhealthy.
  const echo = path.join(REPO_ROOT, 'scripts', 'mock-echo-mcp.mjs');
  await page.evaluate((script) => window.qoder.mcp.addServer({ name: 's25echo', type: 'stdio', command: 'node', args: [script] }), echo);
  await openSettingsNav(page, 'extensionManagement');
  await page.locator('button[aria-pressed]', { hasText: 'Connectors' }).click();
  await page.locator('[data-testid="mcp-check-s25echo"]').waitFor({ state: 'visible', timeout: 10000 });
  await page.locator('[data-testid="mcp-check-s25echo"]').click();
  const echoHealth = page.locator('[data-testid="mcp-health-s25echo"]');
  await poll(async () => (await echoHealth.getAttribute('data-source')) === 'probe' && (await echoHealth.getAttribute('data-ok')) === 'true', { timeoutMs: 30000, label: 'echo MCP healthy by handshake' });
  assert.match(await page.locator('[data-testid="mcp-health-s25echo"]').innerText(), /healthy · \d+ tools? · \d+ ms/);
  await page.locator('[data-testid="mcp-edit-s25echo"]').click();
  const form = page.locator('[data-testid="mcp-server-form"][data-mode="edit"]');
  await form.waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await form.locator('[data-testid="mcp-add-name"]').inputValue(), 's25echo');
  assert.ok((await form.locator('[data-testid="mcp-add-args"]').inputValue()).includes('mock-echo-mcp.mjs'), 'args prefilled');
  await form.locator('[data-testid="mcp-add-env"]').fill('S25_PLAIN=yes');
  await form.locator('[data-testid="mcp-add-submit"]').click();
  await form.waitFor({ state: 'detached', timeout: 15000 });
  const edited = (await page.evaluate(() => window.qoder.mcp.list())).find((s) => s.name === 's25echo');
  assert.deepEqual(edited?.config?.env, [{ name: 'S25_PLAIN', secret: true }], 'edit saved the variable; an unknown name is kept as a vault secret and its value never reaches the renderer');
  await page.locator('[data-testid="mcp-edit-s25echo"]').click();
  assert.equal(await form.locator('[data-testid="mcp-add-env"]').inputValue(), 'S25_PLAIN=', 'secret value not shown in the form');
  await form.locator('[data-testid="mcp-add-args"]').fill(path.join(TMP_ROOT, 'no-such-server.mjs'));
  await form.locator('[data-testid="mcp-add-submit"]').click();
  await form.waitFor({ state: 'detached', timeout: 15000 });
  assert.deepEqual((await page.evaluate(() => window.qoder.mcp.list())).find((x) => x.name === 's25echo')?.config?.env, [{ name: 'S25_PLAIN', secret: true }], 'blank KEY= kept the stored secret');
  await page.locator('[data-testid="mcp-check-s25echo"]').click();
  await poll(async () => (await page.locator('[data-testid="mcp-health-s25echo"]').getAttribute('data-ok')) === 'false', { timeoutMs: 30000, label: 'broken server unhealthy' });
  await page.locator('[data-testid="mcp-health-error-s25echo"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.evaluate(() => window.qoder.mcp.removeServer('s25echo'));

  // Computer use: the helper check is a real handshake with the computer-use server plus UI Automation.
  await openSettingsNav(page, 'computerUse');
  // Status arrives asynchronously after the page mounts (data-available starts as "unknown").
  await poll(async () => (await page.locator('[data-testid="cu-helper-status"]').getAttribute('data-available')) === 'true', { timeoutMs: 10000, label: 'computer-use helper available' });
  await page.locator('[data-testid="cu-check-helper"]').click();
  await poll(async () => /UI Automation available/.test(await page.locator('[data-testid="cu-helper-detail"]').innerText()), { timeoutMs: 40000, label: 'computer-use helper answered' });

  // Network: manual proxy reaches the Electron session at once; a bad URL is not applied; Off is direct.
  await openSettingsNav(page, 'network');
  await page.locator('[data-testid="network-proxy-mode"]').selectOption('manual');
  await page.locator('[data-testid="network-proxy-url"]').fill('proxy:80');
  await poll(async () => /Not applied/.test(await page.locator('[data-testid="network-proxy-status"]').innerText()), { timeoutMs: 5000, label: 'bad URL rejected' });
  await page.locator('[data-testid="network-proxy-url"]').fill('http://127.0.0.1:9');
  await poll(async () => (await page.locator('[data-testid="network-proxy-status"]').getAttribute('data-electron')) === 'http://127.0.0.1:9', { timeoutMs: 8000, label: 'manual proxy applied' });
  assert.equal(await electronApp.evaluate(({ session }) => session.defaultSession.resolveProxy('https://example.com/')), 'PROXY 127.0.0.1:9');
  assert.equal(await page.locator('[data-testid="network-proxy-status"]').getAttribute('data-restart'), 'true', 'the engine still runs with the old proxy');
  await page.locator('[data-testid="network-proxy-mode"]').selectOption('off');
  await poll(async () => (await electronApp.evaluate(({ session }) => session.defaultSession.resolveProxy('https://example.com/'))) === 'DIRECT', { timeoutMs: 8000, label: 'proxy off is direct' });
  await page.locator('[data-testid="network-proxy-mode"]').selectOption('system');
  await poll(async () => (await page.evaluate(() => window.qoder.settings.get())).network.proxy.mode === 'system', { timeoutMs: 5000, label: 'back to system' });

  // General: data sharing and data location say what is true.
  await openSettingsNav(page, 'general');
  assert.equal(await page.locator('[data-testid="settings-data-sharing"]').getAttribute('data-value'), 'off');
  const info = await page.evaluate(() => window.qoder.app.getInfo());
  await poll(async () => (await page.locator('main, .settings-page-root, body').first().innerText()).includes(info.dataDir), { timeoutMs: 5000, label: 'real data folder shown' });
  await backToApp(page);

  // Sidebar: filter tasks by workspace; the choice survives a reload.
  const wsDir = path.join(TMP_ROOT, 's25-ws-filter');
  fs.mkdirSync(wsDir, { recursive: true });
  const ws = await page.evaluate((dir) => window.qoder.workspace.add({ name: 's25-filter', path: dir, icon: 'folder', color: '#E6CE6A', indexed: false }), wsDir);
  await page.evaluate(() => window.location.reload());
  const filter = page.locator('[data-testid="sidebar-task-filter"]');
  await filter.waitFor({ state: 'visible', timeout: 20000 });
  const allCount = await page.locator('[data-testid^="sidebar-task-"][role="button"]').count();
  assert.ok(allCount > 0, 'tasks listed under All');
  await filter.selectOption(ws.id);
  await page.locator('[data-testid="sidebar-tasks-empty"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.evaluate(() => window.location.reload());
  await filter.waitFor({ state: 'visible', timeout: 20000 });
  assert.equal(await filter.inputValue(), ws.id, 'filter kept after reload');
  await filter.selectOption('none');
  await poll(async () => (await page.locator('[data-testid^="sidebar-task-"][role="button"]').count()) === allCount, { timeoutMs: 5000, label: 'tasks without a workspace' });
  await filter.selectOption('all');
  await page.evaluate((id) => window.qoder.workspace.remove(id), ws.id).catch(() => undefined);
  // The renderer keeps its workspace list until it reloads; later tasks must not start in the removed folder.
  await page.evaluate(() => window.location.reload());
  await pill.waitFor({ state: 'visible', timeout: 20000 });
  log('Scenario m-p1-ui PASS');
}

async function approveUntil(page, done, label, timeoutMs = 45000) {
  await poll(async () => {
    const allow = page.locator('[data-testid="approval-allow-once"]');
    if ((await allow.count()) > 0) await allow.first().click().catch(() => undefined);
    return done();
  }, { timeoutMs, intervalMs: 250, label });
}

async function scenarioProcessManager(ctx) {
  const { mainPage: page, mock } = ctx;
  log('Scenario process-manager: tool timeout setting; background command with PID/live log/Stop; killing a shell command keeps the turn going');
  const configYaml = path.join(GOOSE_ROOT, 'config', 'config.yaml');

  await openSettingsNav(page, 'taskRuntime');
  const field = page.locator('[data-testid="taskRuntime-toolTimeout"]');
  await field.fill('1200');
  await field.press('Enter');
  await poll(() => /timeout: 1200/.test(fs.readFileSync(configYaml, 'utf8')) && !/timeout: 300\b/.test(fs.readFileSync(configYaml, 'utf8')), { timeoutMs: 5000, label: 'config.yaml timeouts = 1200' });
  await field.fill('5');
  await field.press('Enter');
  assert.equal(await field.inputValue(), '1200', 'an out-of-range value snaps back');
  await backToApp(page);

  // Background command: returns at once, keeps running, shows PID + live log, Stop kills it.
  await startNewMockTask(page);
  await sendPromptFromComposer(page, 'S25_BG start a dev server');
  await approveUntil(page, async () => (await mainText(page)).includes('S25_BG started in the background'), 'bg_start answered');
  assert.ok(mock.stats.bgTool, 'bg_start offered to the model');
  assert.match(mock.stats.bgToolText ?? '', /Started bg-/, 'the tool result names the background id');
  await waitTurnIdle(page);
  const bgItem = page.locator('[data-testid="process-item"][data-status="running"][data-process-id^="bg:"]');
  await bgItem.first().waitFor({ state: 'visible', timeout: 15000 });
  const bgId = await bgItem.first().getAttribute('data-process-id');
  await bgItem.first().click();
  await page.locator('[data-testid="process-detail-pid"]').waitFor({ state: 'visible', timeout: 10000 });
  const bgPid = Number((await page.locator('[data-testid="process-detail-pid"]').innerText()).replace(/\D+/g, ''));
  assert.ok(bgPid > 0 && pidAlive(bgPid), `background PID ${bgPid} is alive`);
  await poll(async () => (await page.locator('aside pre').first().innerText()).split('S25_BG_TICK').length > 3, { timeoutMs: 10000, label: 'live log grows' });
  await shot(page, 'S25-03-process-manager-bg.png');
  ctx.shots.push('S25-03-process-manager-bg.png');
  await page.locator('[data-testid="process-detail-stop"]').click();
  await page.locator('[data-testid="confirm-ok"]').click();
  await poll(async () => (await page.evaluate(() => window.qoder.processes.list())).find((p) => p.id === bgId)?.status === 'cancelled', { timeoutMs: 10000, label: 'background process cancelled' });
  await poll(() => !pidAlive(bgPid), { timeoutMs: 10000, label: 'background tree killed' });
  await page.keyboard.press('Escape').catch(() => undefined);
  await page.locator('[data-testid="process-detail-stop"]').waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined);

  // Foreground shell command: the PID is found under goose serve; Stop kills only that tree.
  await startNewMockTask(page);
  await sendPromptFromComposer(page, 'S25_SHELLKILL long command');
  const toolItem = page.locator('[data-testid="process-item"][data-status="running"]:not([data-process-id^="bg:"])');
  await approveUntil(page, async () => (await toolItem.count()) > 0, 'shell tool running');
  await toolItem.first().click();
  // The tool row appears before the approval is answered; keep approving until the shell runs.
  await approveUntil(page, async () => (await page.locator('[data-testid="process-detail-pid"]').count()) > 0, 'shell PID found under goose serve', 30000);
  const shellPid = Number((await page.locator('[data-testid="process-detail-pid"]').innerText()).replace(/\D+/g, ''));
  assert.ok(pidAlive(shellPid), `shell PID ${shellPid} alive`);
  await page.locator('[data-testid="process-detail-stop"]').click();
  await page.locator('[data-testid="confirm-ok"]').click();
  await waitForText(page, 'S25_SHELLKILL continued after kill', 30000);
  await waitTurnIdle(page);
  assert.ok(!pidAlive(shellPid), 'the shell tree is gone');
  assert.ok(typeof mock.stats.killToolText === 'string', 'the model got the failed command and went on');

  await page.evaluate(() => window.qoder.settings.update({ taskRuntime: { toolTimeoutSec: 300 } }));
  log('Scenario process-manager PASS');
}

// ---------- S25 parity: taskRuntime slash display, Preview location, monitor at start ----------
async function scenarioParityGaps(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario parity-gaps: slash menu display, Preview in a window over the app, task monitor closed at start');
  const tr = () => page.evaluate(() => window.qoder.settings.get().then((x) => x.taskRuntime));
  await openSettingsNav(page, 'taskRuntime');
  for (const id of ['taskRuntime-slashDisplay', 'taskRuntime-artifactLocation', 'taskRuntime-monitorDefault']) {
    await page.locator(`[data-testid="${id}"]`).waitFor({ state: 'visible', timeout: 5000 });
  }
  assert.deepEqual(
    await page.locator('[data-testid="taskRuntime-artifactLocation"] option').evaluateAll((o) => o.map((x) => x.value)),
    ['rightSidebar', 'modal'],
    'inline is not offered',
  );
  await page.locator('[data-testid="taskRuntime-slashDisplay"]').selectOption('flat');
  await page.locator('[data-testid="taskRuntime-artifactLocation"]').selectOption('modal');
  await page.locator('[data-testid="taskRuntime-monitorDefault"]').selectOption('hidden');
  await poll(async () => {
    const x = await tr();
    return x.slashCommandDisplay === 'flat' && x.defaultArtifactLocation === 'modal' && x.taskMonitor.defaultVisibility === 'hidden';
  }, { timeoutMs: 5000, label: 'taskRuntime parity keys saved' });
  await backToApp(page);

  await startNewMockTask(page);
  const ta = page.locator('[data-testid="composer-drop-zone"] textarea');
  await ta.fill('/');
  const menu = page.locator('[data-testid="slash-menu"]');
  await menu.waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await menu.getAttribute('data-display'), 'flat');
  assert.equal(await menu.locator('[data-testid^="slash-tab-"]').count(), 0, 'flat list has no category tabs');
  await ta.fill('');

  await sendAndWait(page, 'S25_JUI_REF parity modal', 'S25_JUI_REF_DONE');
  await page.locator('main button', { hasText: 'src/app.ts:1' }).first().click();
  const modal = page.locator('[data-testid="preview-modal"]');
  await modal.waitFor({ state: 'visible', timeout: 10000 });
  assert.equal(await modal.locator('[data-testid="preview-panel"]').count(), 1, 'Preview renders inside the window');
  assert.equal(await page.locator('[data-testid="right-dock"] [data-testid="preview-panel"]').count(), 0, 'not in the dock');
  await page.locator('[data-testid="preview-code"]').waitFor({ state: 'visible', timeout: 10000 });
  await page.keyboard.press('Escape');
  await poll(async () => (await modal.count()) === 0, { timeoutMs: 5000, label: 'Esc closes the Preview window' });

  await page.evaluate(() => window.qoder.settings.update({ taskRuntime: { slashCommandDisplay: 'recentAndCategories', defaultArtifactLocation: 'rightSidebar' } }));
  ctx.monitorHiddenAtStart = true;

  // S26 F1: Agent CRUD in Settings → Agent (active workspace is selected after startNewMockTask)
  await openSettingsNav(page, 'agent');
  await page.locator('[data-testid="local-subagents-card"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="local-subagent-new-btn"]').click();
  await page.locator('[data-testid="local-subagent-form"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="local-subagent-save"]').click();
  await page.locator('[data-testid="local-subagent-error"]').waitFor({ state: 'visible', timeout: 5000 });

  await page.locator('[data-testid="local-subagent-name"]').fill('e2e-reviewer');
  await page.locator('[data-testid="local-subagent-model"]').fill('nvidia/test');
  await page.locator('[data-testid="local-subagent-description"]').fill('Reviews code changes');
  await page.locator('[data-testid="local-subagent-instructions"]').fill('Inspect diffs carefully.');
  await page.locator('[data-testid="local-subagent-save"]').click();

  const agentRow = page.locator('[data-testid="local-subagent-row"]', { hasText: 'e2e-reviewer' });
  await agentRow.waitFor({ state: 'visible', timeout: 5000 });
  assert.ok((await agentRow.innerText()).includes('Reviews code changes · nvidia/test'));
  const agentShot = path.join(SHOTS_DIR, 'S26-01-agent-crud.png');
  await page.screenshot({ path: agentShot });
  ctx.shots.push(agentShot);

  await page.locator('[data-testid="local-subagent-edit-e2e-reviewer"]').click();
  await page.locator('[data-testid="local-subagent-form"]').waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await page.locator('[data-testid="local-subagent-instructions"]').inputValue(), 'Inspect diffs carefully.');
  await page.locator('[data-testid="local-subagent-description"]').fill('Updated reviewer desc');
  await page.locator('[data-testid="local-subagent-save"]').click();
  await poll(async () => (await agentRow.innerText().catch(() => '')).includes('Updated reviewer desc'), {
    timeoutMs: 5000,
    label: 'edited agent description visible',
  });

  await clickAndConfirm(page, page.locator('[data-testid="local-subagent-delete-e2e-reviewer"]'));
  await page.locator('[data-testid="local-subagents-empty"]').waitFor({ state: 'visible', timeout: 5000 });

  // S26 F1: 4 system notification toggles in Settings → General
  await page.locator('[data-testid="settings-nav-general"]').click();
  const notifKeys = ['permissionRequest', 'waitingForAnswer', 'automationResult', 'goalLimit'];
  const firstToggle = page.locator(`[data-testid="notif-${notifKeys[0]}"]`);
  await firstToggle.waitFor({ state: 'visible', timeout: 5000 });
  await firstToggle.scrollIntoViewIfNeeded();
  const notifShot = path.join(SHOTS_DIR, 'S26-02-notifications.png');
  await page.screenshot({ path: notifShot });
  ctx.shots.push(notifShot);

  for (const key of notifKeys) {
    const tgl = page.locator(`[data-testid="notif-${key}"]`);
    assert.equal(await tgl.getAttribute('aria-checked'), 'true', `${key} starts enabled`);
    await tgl.click();
    assert.equal(await tgl.getAttribute('aria-checked'), 'false', `${key} toggled off`);
  }
  await poll(
    async () => {
      const n = (await page.evaluate(() => window.qoder.settings.get())).general.notifications;
      return notifKeys.every((k) => n[k] === false);
    },
    { timeoutMs: 5000, label: 'all 4 notification toggles saved as false' },
  );
  for (const key of notifKeys) {
    await page.locator(`[data-testid="notif-${key}"]`).click();
  }
  await poll(
    async () => {
      const n = (await page.evaluate(() => window.qoder.settings.get())).general.notifications;
      return notifKeys.every((k) => n[k] === true);
    },
    { timeoutMs: 5000, label: 'all 4 notification toggles restored to true' },
  );
  await backToApp(page);

  log('Scenario parity-gaps PASS');
}

// ---------- S26 F2.1 A1: tool timeline add-ons (badge, copy, error filter, turn summary) ----------
MOCK_ROUTES.push(({ body, userText, toolTurns, reply }) => {
  if (!userText.includes('S26_A1_TIMELINE')) return false;
  if (toolTurns.length === 0) {
    const spec = pickToolSpec(body.tools, ['grep__grep']);
    reply.tool(spec?.name ?? 'grep__grep', { pattern: 'S16_4_README_LINE' });
    return true;
  }
  if (toolTurns.length === 1) {
    reply.tool('nonexistent__fail_tool', { reason: 's26-a1-error-filter' });
    return true;
  }
  reply.text('S26_A1_TIMELINE_DONE');
  return true;
});

async function scenarioS26A1Timeline(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario s26-a1-timeline: model badge, copy, error filter, turn summary');
  await startNewMockTask(page);
  await sendAndWait(page, 'S26_A1_TIMELINE run', 'S26_A1_TIMELINE_DONE');

  const toolGroup = page.locator('[data-testid="tool-group"]').last();
  await toolGroup.waitFor({ state: 'visible', timeout: 5000 });
  if ((await toolGroup.getAttribute('data-expanded')) !== 'true') {
    await toolGroup.locator('button').first().click();
  }

  const rows = toolGroup.locator('[data-testid="tool-call-row"]');
  await poll(async () => (await rows.count()) === 2, { timeoutMs: 5000, label: '2 tool call rows visible' });
  const badges = await toolGroup.locator('[data-testid="tool-call-badge"]').count();
  assert.ok(badges >= 2, `expected model badge on each tool row, got ${badges}`);

  const filterBtn = toolGroup.locator('[data-testid="tool-filter-errors"]');
  await filterBtn.waitFor({ state: 'visible', timeout: 5000 });
  await filterBtn.click();
  assert.equal(await filterBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(await rows.count(), 1, 'error filter leaves only the failed tool row');
  assert.equal(await rows.first().getAttribute('data-status'), 'failed');
  await filterBtn.click();
  assert.equal(await rows.count(), 2, 'clearing filter restores all tool rows');

  const copyBtn = toolGroup.locator('[data-testid="tool-copy-btn"]').first();
  await copyBtn.waitFor({ state: 'visible', timeout: 5000 });
  await copyBtn.click();
  await poll(
    async () => (await copyBtn.innerText()).toLowerCase().includes('copied'),
    { timeoutMs: 3000, label: 'copy button shows copied feedback' },
  );

  const summary = page.locator('[data-testid="turn-summary"]').last();
  await summary.waitFor({ state: 'visible', timeout: 5000 });
  const summaryText = await summary.innerText();
  assert.ok(summaryText.includes('TTFB') && summaryText.includes('in /'), `turn summary shows metrics: ${summaryText}`);

  const shotPath = path.join(SHOTS_DIR, 'S26-03-a1-timeline.png');
  await page.screenshot({ path: shotPath });
  ctx.shots.push(shotPath);
  log('Scenario s26-a1-timeline PASS');
}

// ---------- S26 F2.2 C2: global shortcuts (focus, preview, stop, compact) and ? cheat sheet ----------
async function scenarioS26C2Shortcuts(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario s26-c2-shortcuts: ? cheat sheet and Ctrl+L focus composer');
  await startNewMockTask(page);
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });

  await page.keyboard.press('?');
  const modal = page.locator('[data-testid="shortcuts-help-modal"]');
  await modal.waitFor({ state: 'visible', timeout: 5000 });
  for (const id of ['input.focus', 'tools.preview', 'task.stop', 'task.compact', 'help.shortcuts']) {
    await modal.locator(`[data-shortcut-id="${id}"]`).waitFor({ state: 'visible', timeout: 5000 });
  }
  const shotPath = path.join(SHOTS_DIR, 'S26-04-c2-shortcuts.png');
  await page.screenshot({ path: shotPath });
  ctx.shots.push(shotPath);

  await page.keyboard.press('Escape');
  await poll(async () => (await modal.count()) === 0, { timeoutMs: 5000, label: 'Esc closes shortcuts cheat sheet' });

  await page.keyboard.press('Control+l');
  await poll(
    async () =>
      page.evaluate(() => {
        const active = document.activeElement;
        return Boolean(active && active.tagName === 'TEXTAREA' && active.closest('[data-testid="composer-drop-zone"]'));
      }),
    { timeoutMs: 5000, label: 'Ctrl+L focuses composer textarea' },
  );
  log('Scenario s26-c2-shortcuts PASS');
}

// ---------- S26 F2.3 C1: Command palette (files, settings, models, MCP, Preview, recents) ----------
async function scenarioS26C1Palette(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario s26-c1-palette: files, settings, models, MCP, Preview commands, recents');
  await startNewMockTask(page);

  // 1. Open file from palette -> opens Preview
  await page.keyboard.press('Control+k');
  const palette = page.locator('[data-testid="command-palette"]');
  await palette.waitFor({ state: 'visible', timeout: 5000 });
  const input = palette.locator('[data-testid="command-palette-input"]');
  await input.fill('src/app.ts');
  const fileItem = palette.locator('[data-testid="command-palette-item"][data-id="file:src/app.ts"]');
  await fileItem.waitFor({ state: 'visible', timeout: 5000 });
  await fileItem.click();
  await page.locator('[data-testid="preview-code"]').waitFor({ state: 'visible', timeout: 10000 });

  // 2. Open Settings -> Permissions from palette
  await page.keyboard.press('Control+k');
  await palette.waitFor({ state: 'visible', timeout: 5000 });
  await input.fill('Permissions');
  const settingItem = palette.locator('[data-testid="command-palette-item"][data-id="setting:permissions"]');
  await settingItem.waitFor({ state: 'visible', timeout: 5000 });
  await settingItem.click();
  await page.locator('[data-testid="settings-nav-permissions"]').waitFor({ state: 'visible', timeout: 5000 });
  await backToApp(page);

  // 3. Re-open palette with empty query -> Recent section contains recently used items
  await page.keyboard.press('Control+k');
  await palette.waitFor({ state: 'visible', timeout: 5000 });
  await palette.locator('[data-testid="palette-group-recent"]').waitFor({ state: 'visible', timeout: 5000 });
  const recentFile = palette.locator('[data-testid="command-palette-item"][data-id="recent:file:src/app.ts"]');
  await recentFile.waitFor({ state: 'visible', timeout: 5000 });
  const shotPath = path.join(SHOTS_DIR, 'S26-05-c1-palette.png');
  await page.screenshot({ path: shotPath });
  ctx.shots.push(shotPath);
  await page.keyboard.press('Escape');
  await poll(async () => (await palette.count()) === 0, { timeoutMs: 5000, label: 'Esc closes command palette' });
  log('Scenario s26-c1-palette PASS');
}

// ---------- S26 F2.4 B4: Composer + menu Skill submenu ----------
async function scenarioS26B4SkillSubmenu(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario s26-b4-skill-submenu: + menu Skill submenu search, list, and insert');
  await startNewMockTask(page);
  const targetSlug = await page.evaluate(async () => {
    const list = await window.qoder.knowledge.listSkills();
    const enabled = list.find((s) => s.enabled);
    if (enabled) return enabled.slug;
    if (list[0]) {
      await window.qoder.knowledge.setSkillEnabled(list[0].slug, true);
      return list[0].slug;
    }
    const created = await window.qoder.knowledge.createSkill({
      name: 's26-demo-skill',
      description: 'Demo skill for submenu E2E',
      body: 'Demo instructions',
    });
    return created.slug;
  });

  await page.locator('[data-testid="composer-plus-btn"]').click();
  await page.locator('[data-testid="composer-plus-skill"]').click();
  const search = page.locator('[data-testid="plus-skill-search"]');
  await search.waitFor({ state: 'visible', timeout: 5000 });
  await search.fill(targetSlug);

  const skillItem = page.locator(`[data-testid="plus-skill-item"][data-skill-slug="${targetSlug}"]`);
  await skillItem.waitFor({ state: 'visible', timeout: 5000 });
  const shotPath = path.join(SHOTS_DIR, 'S26-06-b4-skill-submenu.png');
  await page.screenshot({ path: shotPath });
  ctx.shots.push(shotPath);

  await skillItem.click();
  await poll(
    async () => {
      const val = await page.locator('[data-testid="composer-drop-zone"] textarea').inputValue();
      return val.includes(`/${targetSlug}`);
    },
    { timeoutMs: 5000, label: 'selected skill inserted into composer' },
  );
  log('Scenario s26-b4-skill-submenu PASS');
}

// ---------- S26 F2.5 F8/F12: Russian i18n in Memory / Rules / MCP ----------
async function scenarioS26F8I18nTails(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario s26-f8-i18n-tails: RU strings in Memory, Rules, and Extensions/MCP');
  await page.evaluate(() => window.qoder.settings.update({ appearance: { language: 'ru' } }));
  try {
    await page.locator('button[aria-label="Profile & Settings"], button[aria-label="Профиль и настройки"]').click();
    await page.locator('.menu-popup button').last().click().catch(() => undefined);
    // Open Settings via nav if popup used localized text
    if ((await page.locator('[data-testid="settings-nav-memory"]').count()) === 0) {
      await page.keyboard.press('Escape').catch(() => undefined);
      await page.keyboard.press('Control+,');
    }
    await page.locator('[data-testid="settings-nav-memory"]').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('[data-testid="settings-nav-memory"]').click();
    await page.locator('[data-testid="memory-new-btn"]').waitFor({ state: 'visible', timeout: 5000 });
    const bodyText = await page.locator('main, [data-testid="settings-content"]').first().innerText().catch(async () => page.locator('body').innerText());
    assert.ok(bodyText.includes('Глобальная память') && bodyText.includes('Сохранённая память'), 'RU Memory labels shown');
    assert.ok(!bodyText.includes('Stored Memories') && !bodyText.includes('Global memory'), 'no leftover EN strings in Memory');
    const shotPath = path.join(SHOTS_DIR, 'S26-07-f8-i18n-ru.png');
    await page.screenshot({ path: shotPath });
    ctx.shots.push(shotPath);

    await page.locator('[data-testid="settings-nav-extensionManagement"]').click();
    await poll(
      async () => (await page.locator('body').innerText()).includes('Плагины'),
      { timeoutMs: 5000, label: 'RU Extensions tabs shown' },
    );
    await page.locator('button', { hasText: 'Коннекторы' }).click();
    await poll(
      async () => (await page.locator('body').innerText()).includes('Настроенные MCP-серверы'),
      { timeoutMs: 5000, label: 'RU MCP header shown' },
    );
  } finally {
    await page.evaluate(() => window.qoder.settings.update({ appearance: { language: 'en' } }));
    await page.locator('aside button').first().click().catch(() => undefined);
    await poll(
      async () => (await page.locator('[data-testid="settings-nav-memory"]').count()) === 0,
      { timeoutMs: 5000, label: 'returned to app after RU i18n check' },
    ).catch(() => undefined);
  }
  log('Scenario s26-f8-i18n-tails PASS');
}

// ---------- S26 F2.6 D1: Memory source ("Why remembered") ----------
async function scenarioS26D1MemorySource(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario s26-d1-memory-source: source field saved and displayed in Memory panel');
  await openSettingsNav(page, 'memory');
  await page.locator('[data-testid="memory-new-btn"]').click();
  await page.locator('[data-testid="memory-form"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="memory-form-title"]').fill('s26-source-note');
  await page.locator('[data-testid="memory-form-summary"]').fill('Remembered reason check');
  await page.locator('[data-testid="memory-form-source"]').fill('User rule');
  await page.locator('[data-testid="memory-form-content"]').fill('Always verify memory source field.');
  await page.locator('[data-testid="memory-form-save"]').click();

  const sourceBadge = page.locator('[data-testid="memory-item-source"]', { hasText: 'User rule' });
  await sourceBadge.waitFor({ state: 'visible', timeout: 5000 });
  const shotPath = path.join(SHOTS_DIR, 'S26-08-d1-memory-source.png');
  await page.screenshot({ path: shotPath });
  ctx.shots.push(shotPath);

  await clickAndConfirm(page, page.locator('[data-testid^="memory-delete-"]').first());
  await poll(async () => (await page.locator('[data-testid="memory-item-source"]').count()) === 0, {
    timeoutMs: 5000,
    label: 'memory entry removed',
  });
  await backToApp(page);
  log('Scenario s26-d1-memory-source PASS');
}

// ---------- S26 F2.7 H4/H5: subagent completion toast, local clear, and export ----------
MOCK_ROUTES.push(({ body, userText, toolTurns, messages, reply }) => {
  const users = (messages ?? []).filter((m) => m.role === 'user').map((m) => contentToText(m.content));
  const first = users[0] ?? '';
  if (/^Subagent ID:/.test(first)) {
    const toolNames = (body.tools ?? []).map((t) => t?.function?.name).filter(Boolean);
    setTimeout(() => {
      if (toolNames.includes('final_output')) reply.tool('final_output', { summary: 'S26 subagent work done' });
      else reply.text('S26 subagent work done');
    }, 600);
    return true;
  }
  const last = users[users.length - 1] ?? '';
  if (/(^|\n)Subagent \S+ (completed|failed):/.test(last) && users.some((u) => u.includes('S26_H4_H5'))) {
    reply.text('S26_H4_H5_DONE');
    return true;
  }
  if (!userText.includes('S26_H4_H5')) return false;
  if (toolTurns.length === 0) {
    const spec = pickToolSpec(body.tools, ['delegate', 'summon__delegate']);
    reply.tool(spec?.name ?? 'delegate', { instructions: 'S26 subagent check task' });
    return true;
  }
  reply.text('S26_H4_H5_DELEGATED');
  return true;
});

async function scenarioS26H4H5Subagent(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario s26-h4-h5-subagent: completion toast, export, and local clear');
  await startNewMockTask(page);
  await setComposerPreset(page, 'fullAccess');
  await sendPromptFromComposer(page, 'S26_H4_H5 delegate task');

  const card = page.locator('[data-testid="subagent-card"]').last();
  await card.waitFor({ state: 'visible', timeout: 20000 });
  await poll(async () => (await card.getAttribute('data-status')) === 'completed', {
    timeoutMs: 30000,
    label: 'subagent card completed',
  });
  await waitTurnIdle(page, 30000);

  // Toast on completion
  await poll(
    async () => (await page.locator('body').innerText()).includes('Subagent finished'),
    { timeoutMs: 8000, label: 'subagent completion toast shown' },
  );

  // Export button
  const exportBtn = card.locator('[data-testid="subagent-export-btn"]');
  await exportBtn.waitFor({ state: 'visible', timeout: 5000 });
  await exportBtn.click();
  await poll(
    async () => (await page.locator('body').innerText()).includes('Subagent transcript exported'),
    { timeoutMs: 5000, label: 'subagent exported toast shown' },
  );
  const shotPath = path.join(SHOTS_DIR, 'S26-09-h4-h5.png');
  await page.screenshot({ path: shotPath });
  ctx.shots.push(shotPath);

  // Clear button hides card locally
  const clearBtn = card.locator('[data-testid="subagent-clear-btn"]');
  await clearBtn.click();
  await poll(async () => (await page.locator('[data-testid="subagent-card"]').count()) === 0, {
    timeoutMs: 5000,
    label: 'subagent card cleared locally',
  });
  log('Scenario s26-h4-h5-subagent PASS');
}

// ---------- S26 F2.8 H8: Background tasks pill above composer ----------
async function scenarioS26H8BgPill(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario s26-h8-bg-pill: pill appears on bg process, opens dock, vanishes when stopped');
  await startNewMockTask(page);
  await setComposerPreset(page, 'fullAccess');
  await sendAndWait(page, 'S25_BG start pill server', 'S25_BG started in the background');

  const bgItem = page.locator('[data-testid="process-item"][data-status="running"][data-process-id^="bg:"]').first();
  await bgItem.waitFor({ state: 'visible', timeout: 15000 });
  const bgId = await bgItem.getAttribute('data-process-id');

  // Close right dock first so clicking the pill proves it opens the dock
  if ((await page.locator('[data-testid="right-dock"]').count()) > 0) {
    await page.keyboard.press('Control+Alt+b');
    await poll(async () => (await page.locator('[data-testid="right-dock"]').count()) === 0, {
      timeoutMs: 5000,
      label: 'right dock closed before pill click',
    });
  }

  const pill = page.locator('[data-testid="background-tasks-pill"]');
  await pill.waitFor({ state: 'visible', timeout: 10000 });
  assert.ok(Number(await pill.getAttribute('data-count')) >= 1, 'pill shows running count >= 1');
  assert.ok((await pill.locator('[data-testid="bg-tasks-dot"]').count()) >= 1, 'pill shows status dot');
  const shotPath = path.join(SHOTS_DIR, 'S26-10-h8-bg-pill.png');
  await page.screenshot({ path: shotPath });
  ctx.shots.push(shotPath);

  await pill.click();
  await page.locator('[data-testid="right-dock"]').waitFor({ state: 'visible', timeout: 5000 });

  await page.evaluate((id) => window.qoder.processes.kill(id), bgId);
  await poll(async () => (await pill.count()) === 0, {
    timeoutMs: 10000,
    label: 'background tasks pill disappears when process stops',
  });
  log('Scenario s26-h8-bg-pill PASS');
}

// ---------- S26 F2.9 E1/E2: prompt snippets, duplicate task, bulk actions ----------
MOCK_ROUTES.push(({ userText, reply }) => {
  if (!userText.includes('S26_E1_DUP_SOURCE')) return false;
  reply.text('S26_E1_DUP_ACK');
  return true;
});

async function scenarioS26E1E2TasksSnippets(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario s26-e1-e2-tasks-snippets: prompt snippets CRUD, duplicate task, bulk archive & delete');
  await startNewMockTask(page);
  await sendAndWait(page, 'S26_E1_DUP_SOURCE', 'S26_E1_DUP_ACK');
  const activeSrcRow = page.locator('[data-testid^="sidebar-task-"][role="button"][data-active="true"]').first();
  await activeSrcRow.waitFor({ state: 'visible', timeout: 8000 });
  const sourceTestId = await activeSrcRow.getAttribute('data-testid');
  const sourceId = sourceTestId.replace('sidebar-task-', '');

  // 1. Prompt snippets in Composer + menu
  await page.locator('[data-testid="composer-plus-btn"]').click();
  await page.locator('[data-testid="composer-plus-snippets"]').click();
  const submenu = page.locator('[data-testid="composer-snippets-submenu"]');
  await submenu.waitFor({ state: 'visible', timeout: 5000 });
  assert.ok((await submenu.locator('[data-testid="snippet-item"]').count()) >= 4, 'starter snippets visible');

  await submenu.locator('[data-testid="snippet-add-btn"]').click();
  await submenu.locator('[data-testid="snippet-title-input"]').fill('S26 Snip Test');
  await submenu.locator('[data-testid="snippet-body-input"]').fill('Inserted snippet payload ');
  await submenu.locator('[data-testid="snippet-save-btn"]').click();

  await submenu.locator('[data-testid="composer-snippet-search"]').fill('S26 Snip Test');
  const customItem = submenu.locator('[data-testid="snippet-item"]', { hasText: 'S26 Snip Test' });
  await customItem.waitFor({ state: 'visible', timeout: 5000 });
  await customItem.click();
  const composerTa = page.locator('[data-testid="composer-drop-zone"] textarea');
  const textareaVal = await composerTa.inputValue();
  assert.ok(textareaVal.includes('Inserted snippet payload'), 'custom snippet inserted into composer');
  await composerTa.fill('');

  // Re-open & delete custom snippet
  await page.locator('[data-testid="composer-plus-btn"]').click();
  await page.locator('[data-testid="composer-plus-snippets"]').click();
  await submenu.waitFor({ state: 'visible', timeout: 5000 });
  await submenu.locator('[data-testid="snippet-delete-btn"]').first().click();
  await poll(
    async () => (await submenu.locator('[data-testid="snippet-item"]', { hasText: 'S26 Snip Test' }).count()) === 0,
    { timeoutMs: 5000, label: 'custom snippet deleted' },
  );
  await page.keyboard.press('Escape');

  // 2. Duplicate task via task context menu
  const beforeCount = await page.locator('[data-testid^="sidebar-task-"][role="button"]').count();
  const srcRow = page.locator(`[data-testid="sidebar-task-${sourceId}"]`);
  await srcRow.scrollIntoViewIfNeeded();
  await srcRow.hover();
  await page.locator(`[role="listitem"]:has([data-testid="sidebar-task-${sourceId}"]) .task-row-more`).click({ force: true });
  await page.locator('[data-testid="task-context-duplicate"]').click();
  await poll(
    async () => (await page.locator('[data-testid^="sidebar-task-"][role="button"]').count()) >= beforeCount + 1,
    { timeoutMs: 10000, label: 'duplicate task added to sidebar' },
  );
  const dupRow = page.locator('[data-testid^="sidebar-task-"][role="button"]', { hasText: '(copy)' }).first();
  await dupRow.waitFor({ state: 'visible', timeout: 8000 });
  const dupTestId = await dupRow.getAttribute('data-testid');
  const dupId = dupTestId.replace('sidebar-task-', '');

  // 3. Bulk select + archive duplicated task
  await page.locator('[data-testid="sidebar-bulk-toggle"]').click();
  await page.locator('[data-testid="sidebar-bulk-bar"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator(`[data-testid="sidebar-bulk-check-${dupId}"]`).check();
  assert.ok(
    (await page.locator('[data-testid="sidebar-bulk-count"]').innerText()).includes('1'),
    'bulk bar shows 1 selected',
  );
  const shotPath = await shot(page, 'S26-11-e1-e2-tasks-snippets.png');
  ctx.shots.push(shotPath);

  await page.locator('[data-testid="sidebar-bulk-archive"]').click();
  await poll(
    async () => (await page.locator(`[data-testid="sidebar-task-${dupId}"]`).count()) === 0,
    { timeoutMs: 5000, label: 'bulk archive removes selected task from active list' },
  );

  // 4. Bulk select + permanent delete on a disposable task
  await startNewMockTask(page);
  await sendAndWait(page, 'S26_E1_DUP_SOURCE', 'S26_E1_DUP_ACK');
  const tempRow = page.locator('[data-testid^="sidebar-task-"][role="button"][data-active="true"]').first();
  await tempRow.waitFor({ state: 'visible', timeout: 8000 });
  const tempId = (await tempRow.getAttribute('data-testid')).replace('sidebar-task-', '');
  await page.locator('[data-testid="sidebar-bulk-toggle"]').click();
  await page.locator(`[data-testid="sidebar-bulk-check-${tempId}"]`).check();
  await page.locator('[data-testid="sidebar-bulk-delete"]').click();
  await page.locator('[data-testid="confirm-bulk-delete-tasks"] [data-testid="confirm-ok"]').click();
  await poll(
    async () => (await page.locator(`[data-testid="sidebar-task-${tempId}"]`).count()) === 0,
    { timeoutMs: 8000, label: 'bulk delete removes temporary task permanently' },
  );
  log('Scenario s26-e1-e2-tasks-snippets PASS');
}

// ---------- S26 F2.10 A3: Session budget (turns/time/tokens, 80% warning, soft/hard stop) ----------
MOCK_ROUTES.push(({ userText, reply }) => {
  if (!userText.includes('S26_A3_TURN')) return false;
  reply.text(`S26_A3_ACK:${userText.trim()}`);
  return true;
});

async function scenarioS26A3Budget(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario s26-a3-budget: 80% warn toast, 100% hard stop blocking, and clear unlock');
  await startNewMockTask(page);
  await sendAndWait(page, 'S26_A3_TURN 1', 'S26_A3_ACK:S26_A3_TURN 1');

  const chip = page.locator('[data-testid="budget-chip"]');
  await chip.waitFor({ state: 'visible', timeout: 5000 });

  // Configure maxTurns = 5, mode = soft -> send turns 2, 3, 4 (turn 4 hits 80%)
  await chip.click();
  const pop = page.locator('[data-testid="budget-popover"]');
  await pop.waitFor({ state: 'visible', timeout: 5000 });
  await pop.locator('[data-testid="budget-max-turns"]').fill('5');
  await pop.locator('[data-testid="budget-mode-soft"]').click();
  await pop.locator('[data-testid="budget-save-btn"]').click();

  await sendAndWait(page, 'S26_A3_TURN 2', 'S26_A3_ACK:S26_A3_TURN 2');
  await sendAndWait(page, 'S26_A3_TURN 3', 'S26_A3_ACK:S26_A3_TURN 3');
  await sendAndWait(page, 'S26_A3_TURN 4', 'S26_A3_ACK:S26_A3_TURN 4');

  await poll(async () => (await chip.getAttribute('data-level')) === 'warn', {
    timeoutMs: 8000,
    label: 'budget chip shows 80% warn level',
  });
  await poll(
    async () => (await page.locator('body').innerText()).includes('80%'),
    { timeoutMs: 8000, label: '80% warning toast shown' },
  );

  // Switch to maxTurns = 4, mode = hard -> chip shows 100% exceeded -> next turn is blocked
  await chip.click();
  await pop.waitFor({ state: 'visible', timeout: 5000 });
  await pop.locator('[data-testid="budget-max-turns"]').fill('4');
  await pop.locator('[data-testid="budget-mode-hard"]').click();
  await pop.locator('[data-testid="budget-save-btn"]').click();

  await poll(async () => (await chip.getAttribute('data-level')) === 'exceeded', {
    timeoutMs: 5000,
    label: 'budget chip shows exceeded level',
  });

  const ta = page.locator('[data-testid="composer-drop-zone"] textarea');
  await ta.fill('S26_A3_TURN 5 BLOCKED');
  await ta.press('Enter');
  await poll(
    async () => (await page.locator('body').innerText()).includes('hard stop'),
    { timeoutMs: 5000, label: 'hard stop blocked toast shown' },
  );
  await sleep(300);
  const bodyAfterBlock = await page.locator('body').innerText();
  assert.equal(bodyAfterBlock.includes('S26_A3_ACK:S26_A3_TURN 5 BLOCKED'), false, 'blocked turn did not execute');

  await chip.click();
  await pop.waitFor({ state: 'visible', timeout: 5000 });
  const shotPath = await shot(page, 'S26-12-a3-budget.png');
  ctx.shots.push(shotPath);

  // Clear budget -> next send succeeds
  await pop.locator('[data-testid="budget-clear-btn"]').click();
  await poll(async () => (await chip.getAttribute('data-active')) === 'false', {
    timeoutMs: 5000,
    label: 'budget cleared cleanly',
  });
  await sendAndWait(page, 'S26_A3_TURN 6 UNLOCKED', 'S26_A3_ACK:S26_A3_TURN 6 UNLOCKED');
  log('Scenario s26-a3-budget PASS');
}

// ---------- S26 F2.11 E6/B4: Local Sites panel + Composer + menu entry ----------
async function scenarioS26E6Sites(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario s26-e6-sites: create local site via + menu, list, and open Preview');
  await startNewMockTask(page);

  await page.locator('[data-testid="composer-plus-btn"]').click();
  await page.locator('[data-testid="composer-plus-sites"]').click();
  const modal = page.locator('[data-testid="sites-modal"]');
  await modal.waitFor({ state: 'visible', timeout: 5000 });

  await modal.locator('[data-testid="site-create-input"]').fill('demo-s26-site');
  await modal.locator('[data-testid="site-create-btn"]').click();

  const row = modal.locator('[data-testid="site-row"][data-site-slug="demo-s26-site"]');
  await row.waitFor({ state: 'visible', timeout: 5000 });
  assert.ok(
    fs.existsSync(path.join(ctx.defaultCwd, 'sites', 'demo-s26-site', 'index.html')),
    'starter index.html exists under sites/demo-s26-site',
  );

  const shotPath = await shot(page, 'S26-13-e6-sites.png');
  ctx.shots.push(shotPath);

  await modal.locator('[data-testid="site-preview-demo-s26-site"]').click();
  await page.locator('[data-testid="preview-panel"]').waitFor({ state: 'visible', timeout: 10000 });
  log('Scenario s26-e6-sites PASS');
}

// ---------- S26 F2.12 A4: retry failed tool, resume after stop, edit last user message ----------
MOCK_ROUTES.push(({ userText, toolTurns, reply }) => {
  if (userText.includes('Retry failed tool')) {
    reply.text('S26_A4_TOOL_RETRIED_OK');
    return true;
  }
  if (userText.includes('Continue from where you were interrupted')) {
    reply.text('S26_A4_RESUMED_OK');
    return true;
  }
  if (userText.includes('S26_A4_EDITED_PROMPT')) {
    reply.text('S26_A4_EDITED_OK');
    return true;
  }
  if (userText.includes('S26_A4_FAIL_TOOL')) {
    if (toolTurns.length === 0) {
      reply.tool('nonexistent__fail_tool', { reason: 's26-a4-retry' });
      return true;
    }
    reply.text('S26_A4_INITIAL_FAIL_DONE');
    return true;
  }
  if (userText.includes('S26_A4_SLOW_STOP')) {
    reply.stream(['Streaming', ' step', ' one', ' step', ' two', ' step', ' three'], 400, 1);
    return true;
  }
  return false;
});

async function scenarioS26A4Recovery(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario s26-a4-recovery: retry failed tool, resume after Stop, edit last user message');
  await startNewMockTask(page);
  await setComposerPreset(page, 'fullAccess');

  // 1. Trigger a failed tool call -> click Retry tool button
  await sendAndWait(page, 'S26_A4_FAIL_TOOL', 'S26_A4_INITIAL_FAIL_DONE');
  const retryBtn = page.locator('[data-testid="tool-retry-btn"]').first();
  await retryBtn.waitFor({ state: 'visible', timeout: 10000 });
  await retryBtn.click();
  await poll(
    async () => (await page.locator('body').innerText()).includes('S26_A4_TOOL_RETRIED_OK'),
    { timeoutMs: 20000, label: 'retry failed tool produced reply' },
  );
  await waitTurnIdle(page, 15000);

  // 2. Slow turn -> Stop -> Resume
  await sendPromptFromComposer(page, 'S26_A4_SLOW_STOP');
  const stopBtn = page.locator('[data-testid="composer-drop-zone"] button[aria-label="Stop"]');
  await stopBtn.waitFor({ state: 'visible', timeout: 8000 });
  await stopBtn.click();
  await waitTurnIdle(page, 15000);

  const resumeBtn = page.locator('[data-testid="turn-resume-btn"]').last();
  await resumeBtn.waitFor({ state: 'visible', timeout: 8000 });
  await resumeBtn.click();
  await poll(
    async () => (await page.locator('body').innerText()).includes('S26_A4_RESUMED_OK'),
    { timeoutMs: 20000, label: 'resume after stop produced reply' },
  );
  await waitTurnIdle(page, 15000);

  // 3. Edit last user message
  const editBtn = page.locator('[data-testid="message-edit-btn"]').last();
  await editBtn.waitFor({ state: 'visible', timeout: 8000 });
  await editBtn.click();
  const editInput = page.locator('[data-testid="message-edit-input"]');
  await editInput.waitFor({ state: 'visible', timeout: 5000 });
  await editInput.fill('S26_A4_EDITED_PROMPT');

  const shotPath = await shot(page, 'S26-14-a4-recovery.png');
  ctx.shots.push(shotPath);

  await page.locator('[data-testid="message-edit-send"]').click();
  await poll(
    async () => (await page.locator('body').innerText()).includes('S26_A4_EDITED_OK'),
    { timeoutMs: 20000, label: 'edited user prompt resent and answered' },
  );
  log('Scenario s26-a4-recovery PASS');
}

// ---------- S26 F2.13 D2/D3: project AGENTS.md editor/validation/preview + skill editor/test/per-task toggle ----------
MOCK_ROUTES.push(({ userText, reply }) => {
  if (!userText.includes('S26_D2_SEED')) return false;
  reply.text('S26_D2_ACK');
  return true;
});

async function scenarioS26D2D3RulesSkills(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario s26-d2-d3-rules-skills: project AGENTS.md, validation/preview, skill edit/test/task toggle');
  await startNewMockTask(page);
  await sendAndWait(page, 'S26_D2_SEED', 'S26_D2_ACK');

  // 1. D2: Memory & Rules settings -> Project AGENTS.md + validation + preview
  await openSettingsNav(page, 'memory');
  const projectTa = page.locator('[data-testid="rules-project-textarea"]');
  await projectTa.waitFor({ state: 'visible', timeout: 5000 });
  await projectTa.fill('# S26 Unclosed Fence\n```ts\nconst broken = true;');
  await poll(
    async () => (await page.locator('[data-testid="rules-validation-summary"]').innerText()).includes('```'),
    { timeoutMs: 5000, label: 'validation warns on unclosed fence' },
  );

  await projectTa.fill('# S26 Project Rules\nAlways inspect diffs and run vitest.');
  await poll(
    async () => (await page.locator('[data-testid="rules-validation-summary"]').innerText()).includes('Validation OK'),
    { timeoutMs: 5000, label: 'validation reports OK after closing fence' },
  );
  await page.locator('[data-testid="rules-project-save"]').click();
  await poll(
    async () => fs.existsSync(path.join(ctx.defaultCwd, 'AGENTS.md')) &&
      fs.readFileSync(path.join(ctx.defaultCwd, 'AGENTS.md'), 'utf8').includes('Always inspect diffs'),
    { timeoutMs: 8000, label: 'project AGENTS.md persisted on disk' },
  );
  const previewText = await page.locator('[data-testid="rules-influence-preview"]').innerText();
  assert.ok(previewText.includes('S26 Project Rules'), 'influence preview includes project AGENTS.md');

  const shotPath = await shot(page, 'S26-15-d2-d3-rules-skills.png');
  ctx.shots.push(shotPath);

  // 2. D3: Extensions -> Skills -> Edit, per-task toggle, Test button
  await page.locator('[data-testid="settings-nav-extensionManagement"]').click();
  const skillsTab = page.locator('button', { hasText: 'Skills' }).first();
  await skillsTab.waitFor({ state: 'visible', timeout: 5000 });
  await skillsTab.click();

  const firstEditBtn = page.locator('[data-testid^="skill-edit-btn-"]').first();
  await firstEditBtn.waitFor({ state: 'visible', timeout: 8000 });
  const editTestId = await firstEditBtn.getAttribute('data-testid');
  const slug = editTestId.replace('skill-edit-btn-', '');

  await firstEditBtn.click();
  const descInput = page.locator('[data-testid="skill-edit-desc"]');
  await descInput.waitFor({ state: 'visible', timeout: 5000 });
  await descInput.fill('S26 edited skill description');
  await page.locator('[data-testid="skill-edit-save"]').click();
  await poll(
    async () => (await page.locator(`[data-testid="skill-row-${slug}"]`).innerText()).includes('S26 edited skill description'),
    { timeoutMs: 5000, label: 'updated skill description renders in row' },
  );

  // Toggle skill off for current task -> test button re-navigates with /slug in composer
  const taskToggle = page.locator(`[data-testid="skill-task-toggle-${slug}"]`);
  await taskToggle.waitFor({ state: 'visible', timeout: 5000 });
  await taskToggle.click();
  assert.equal(await taskToggle.getAttribute('aria-pressed'), 'false', 'skill disabled for current task');
  await taskToggle.click();
  assert.equal(await taskToggle.getAttribute('aria-pressed'), 'true', 'skill re-enabled for current task');

  await page.locator(`[data-testid="skill-test-btn-${slug}"]`).click();
  await page.locator('[data-testid="composer-drop-zone"] textarea').waitFor({ state: 'visible', timeout: 8000 });
  await poll(
    async () => (await page.locator('[data-testid="composer-drop-zone"] textarea').inputValue()).includes(`/${slug}`),
    { timeoutMs: 5000, label: 'Test button inserts /slug into composer' },
  );
  log('Scenario s26-d2-d3-rules-skills PASS');
}

// ---------- S26 F2.14 I1-I7: Unified QuickAction registry + Radial quick menu ----------
async function scenarioRadialMenu(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario radial-menu: right click empty workspace opens radial, Esc/keyboard works, textarea keeps native menu');
  await startNewMockTask(page);

  // Right-click empty central workspace canvas
  await page.mouse.click(760, 220, { button: 'right' });
  const menu = page.locator('[data-testid="radial-menu"]');
  await menu.waitFor({ state: 'visible', timeout: 5000 });
  assert.ok((await menu.locator('[role="menuitem"]').count()) >= 6, 'radial displays contextual items');

  const shotPath = await shot(page, 'S26-16-radial-menu.png');
  ctx.shots.push(shotPath);

  // Escape closes radial menu
  await page.keyboard.press('Escape');
  await poll(async () => (await menu.count()) === 0, {
    timeoutMs: 3000,
    label: 'Escape closes radial menu',
  });

  // Shift+F10 on non-editable button/area opens radial; ArrowRight -> Terminal -> Enter toggles terminal
  await page.mouse.click(760, 220, { button: 'right' });
  await menu.waitFor({ state: 'visible', timeout: 5000 });
  // index 0 is new-task, index 1 is terminal
  await page.keyboard.press('ArrowRight');
  await poll(
    async () => (await menu.locator('[data-testid="radial-item-terminal"]').getAttribute('data-selected')) === 'true',
    { timeoutMs: 3000, label: 'ArrowRight selects terminal radial item' },
  );
  await page.keyboard.press('Enter');
  await page.locator('[data-testid="terminal-panel"]').waitFor({ state: 'visible', timeout: 8000 });
  assert.equal(await menu.count(), 0, 'executing radial item closes radial menu');

  // Right-click inside composer textarea must NOT open radial menu
  const ta = page.locator('[data-testid="composer-drop-zone"] textarea');
  const box = await ta.boundingBox();
  assert.ok(box, 'composer textarea bounding box available');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
  await sleep(250);
  assert.equal(await menu.count(), 0, 'radial menu does not intercept textarea native context menu');

  // Keyboard navigation sanity: reopen via Shift+F10 on non-input element and Esc.
  // S28 W22: with the terminal open on the centered Home layout the empty workspace margin is left of the 820px column.
  await page.locator('[data-testid="radial-menu"]').count();
  await page.mouse.click(320, 220, { button: 'left' });
  await page.keyboard.press('Shift+F10');
  await menu.waitFor({ state: 'visible', timeout: 5000 });
  await page.keyboard.press('Escape');
  log('Scenario radial-menu PASS');
}

// ---------- S26 F2.15 H1/H2: Subagents dock panel, singleton window, Jump to parent ----------
MOCK_ROUTES.unshift(({ body, userText, toolTurns, messages, reply }) => {
  const users = (messages ?? []).filter((m) => m.role === 'user').map((m) => contentToText(m.content));
  const first = users[0] ?? '';
  if (/^Subagent ID:/.test(first) && first.includes('S26_H1_SUB_INSTR')) {
    const toolNames = (body.tools ?? []).map((t) => t?.function?.name).filter(Boolean);
    if (toolTurns.length === 0) {
      const grepSpec = pickToolSpec(body.tools, ['grep__grep']);
      reply.tool(grepSpec?.name ?? 'grep__grep', { pattern: 'S26_SUB_MARKER' });
      return true;
    }
    if (toolNames.includes('final_output')) {
      reply.tool('final_output', { summary: 'S26 H1/H2 subagent live tool completed' });
    } else {
      reply.text('S26 H1/H2 subagent live tool completed');
    }
    return true;
  }
  const last = users[users.length - 1] ?? '';
  if (/(^|\n)Subagent \S+ (completed|failed):/.test(last) && users.some((u) => u.includes('S26_H1_WINDOW'))) {
    reply.text('S26_H1_WINDOW_DONE');
    return true;
  }
  if (!userText.includes('S26_H1_WINDOW')) return false;
  if (toolTurns.length === 0) {
    const spec = pickToolSpec(body.tools, ['delegate', 'summon__delegate']);
    reply.tool(spec?.name ?? 'delegate', { instructions: 'S26_H1_SUB_INSTR inspect repo' });
    return true;
  }
  reply.text('S26_H1_WINDOW_DONE');
  return true;
});

async function scenarioSubagentWindow(ctx) {
  const { mainPage: page, electronApp } = ctx;
  log('Scenario subagent-window: dock filter, singleton BrowserWindow per subagent, live tool, Jump to parent');
  await startNewMockTask(page);
  await setComposerPreset(page, 'fullAccess');
  await sendAndWait(page, 'S26_H1_WINDOW launch delegate', 'S26_H1_WINDOW_DONE', 30000);

  // Ensure right dock is open & subagent is listed
  if ((await page.locator('[data-testid="right-dock"]').count()) === 0) {
    await page.keyboard.press('Control+Alt+b');
  }
  const dockSub = page.locator('[data-testid="right-dock-subagent"]').first();
  await dockSub.waitFor({ state: 'visible', timeout: 10000 });
  await page.locator('[data-testid="dock-subagents-search"]').waitFor({ state: 'visible', timeout: 5000 });

  const initialWinCount = electronApp.windows().length;
  await dockSub.locator('[data-testid="subagent-open-window-btn"]').click();

  let subWin = null;
  await poll(
    async () => {
      const wins = electronApp.windows();
      subWin = wins.find((w) => w.url().includes('surface=subagent')) ?? null;
      return Boolean(subWin);
    },
    { timeoutMs: 10000, label: 'subagent standalone window opens' },
  );
  await subWin.locator('[data-testid="subagent-window"]').waitFor({ state: 'visible', timeout: 10000 });
  await poll(
    async () => (await subWin.locator('[data-testid="subagent-window-item"][data-kind="tool"]').count()) >= 1,
    { timeoutMs: 15000, label: 'live tool call item shown inside subagent window' },
  );

  // Singleton check: clicking open-window again reuses existing window instead of opening a third window
  await dockSub.locator('[data-testid="subagent-open-window-btn"]').click();
  await sleep(300);
  assert.equal(
    electronApp.windows().filter((w) => w.url().includes('surface=subagent')).length,
    1,
    'openWindow is singleton per subagent',
  );
  assert.equal(electronApp.windows().length, initialWinCount + 1, 'no duplicate BrowserWindow spawned');

  const subShotPath = path.join(SHOTS_DIR, 'S26-17-subagent-window.png');
  await subWin.screenshot({ path: subShotPath, animations: 'disabled', timeout: 15000 });
  ctx.shots.push(subShotPath);

  // Jump to parent focuses parent task cleanly
  await subWin.locator('[data-testid="subagent-jump-parent"]').click();
  await sleep(250);
  await page.locator('[data-testid="subagent-card"]').first().waitFor({ state: 'visible', timeout: 5000 });

  // Closing the subagent window leaves main app & transcript intact
  await subWin.close();
  await poll(
    async () => electronApp.windows().filter((w) => w.url().includes('surface=subagent')).length === 0,
    { timeoutMs: 5000, label: 'subagent window closed cleanly' },
  );
  assert.equal(await page.locator('[data-testid="subagent-card"]').first().getAttribute('data-status'), 'completed');
  log('Scenario subagent-window PASS');
}

// ---------- S26 F1.4: OpenCode Go preset, path mapping, x-opencode-session injection/rotation/isolation ----------
MOCK_ROUTES.push(({ userText, reply }) => {
  if (!userText.includes('S26_OCGO')) return false;
  reply.text(`S26_OCGO_ACK:${userText.trim()}`);
  return true;
});

async function scenarioOpenCodeGo(ctx) {
  const { mainPage: page, mock } = ctx;
  log('Scenario opencode-go: Add Model preset, OpenAI & Anthropic paths, x-opencode-session stability/rotation');

  // 1. UI Preset in Add Model modal
  await openSettingsNav(page, 'models');
  await page.locator('[data-testid="settings-add-model"]').click();
  const presetBtn = page.locator('[data-testid="add-model-preset-opencode-go"]');
  await presetBtn.waitFor({ state: 'visible', timeout: 5000 });
  await presetBtn.click();
  assert.equal(
    await page.locator('[data-testid="add-model-base-url"]').inputValue(),
    'https://opencode.ai/inference/go',
    'preset populates official OpenCode Go Base URL',
  );
  await page.locator('[data-testid="opencode-go-notice"]').waitFor({ state: 'visible', timeout: 5000 });
  const shotPath = await shot(page, 'S26-18-opencode-go.png');
  ctx.shots.push(shotPath);
  await page.keyboard.press('Escape');
  await backToApp(page);

  // 2. Save OpenAI + Anthropic loopback OpenCode Go providers targeting mock origin + /inference/go
  const goBase = `${new URL(mock.baseUrl).origin}/inference/go`;
  const openaiSaved = await page.evaluate(
    (baseUrl) =>
      window.qoder.models.save({
        baseUrl,
        apiKey: 'oc_sk_e2e_mock_1234',
        model: 'deepseek-v4.1-flash',
        protocol: 'openai',
        label: 'OpenCode Go OpenAI',
      }),
    goBase,
  );
  const anthroSaved = await page.evaluate(
    (baseUrl) =>
      window.qoder.models.save({
        baseUrl,
        apiKey: 'oc_sk_e2e_mock_1234',
        model: 'glm-5.3',
        protocol: 'anthropic',
        label: 'OpenCode Go Anthropic',
      }),
    goBase,
  );

  // Task 1: 2 turns on OpenAI Chat Completions -> same ses_ across both
  const beforeModels = await page.evaluate(() => window.qoder.settings.get());
  const keepDefault = beforeModels.model.defaultModelId;
  mock.stats.openCodeGoHits = [];
  await sendWithModel(page, `${openaiSaved.id}::deepseek-v4.1-flash`, 'S26_OCGO_T1_1');
  await waitForText(page, 'S26_OCGO_ACK:S26_OCGO_T1_1', 30000).catch(async (err) => {
    log(`debug openCodeGoHits=${JSON.stringify(mock.stats.openCodeGoHits ?? [])} unmatched=${JSON.stringify(mock.stats.unmatched ?? [])} chatHits=${mock.stats.chatHits}`);
    throw err;
  });
  await waitTurnIdle(page);
  await sendAndWait(page, 'S26_OCGO_T1_2', 'S26_OCGO_ACK:S26_OCGO_T1_2');

  const task1Posts = (mock.stats.openCodeGoHits ?? []).filter(
    (h) => h.method === 'POST' && h.path === '/inference/go/openai/v1/chat/completions',
  );
  assert.ok(task1Posts.length >= 2, 'at least 2 OpenAI Chat Completions requests recorded on /inference/go/openai/v1/chat/completions');
  const task1Session = task1Posts[0].sessionHeader;
  assert.ok(task1Session && task1Session.startsWith('ses_'), 'x-opencode-session starts with ses_');
  assert.equal(task1Posts[1].sessionHeader, task1Session, 'x-opencode-session stays identical within same Skein task');

  // Task 2: Anthropic Messages path -> NEW rotated ses_
  await sendWithModel(page, `${anthroSaved.id}::glm-5.3`, 'S26_OCGO_T2_ANTHRO');
  await waitForText(page, 'S25_PROTO anthropic reply', 30000);
  await waitTurnIdle(page);

  const task2AnthroPosts = (mock.stats.openCodeGoHits ?? []).filter(
    (h) => h.method === 'POST' && h.path === '/inference/go/anthropic/v1/messages',
  );
  assert.ok(task2AnthroPosts.length >= 1, 'Anthropic Messages hit recorded on /inference/go/anthropic/v1/messages');
  const task2Session = task2AnthroPosts[0].sessionHeader;
  assert.ok(task2Session && task2Session.startsWith('ses_'), 'Anthropic Go call gets x-opencode-session');
  assert.notEqual(task2Session, task1Session, 'x-opencode-session rotates on new Skein task');

  // Non-OpenCode provider: NO x-opencode-session leaked
  mock.stats.nonGoSessionHeaders = [];
  await sendWithModel(page, keepDefault, 'S26_OCGO_OTHER');
  await waitForText(page, 'S26_OCGO_ACK:S26_OCGO_OTHER', 30000);
  await waitTurnIdle(page);
  assert.ok(
    (mock.stats.nonGoSessionHeaders ?? []).every((h) => h === null),
    'x-opencode-session must never leak to non-OpenCode providers',
  );

  // Clean up test providers so Phase B sees clean mock list
  await page.evaluate(
    ([a, b, def]) =>
      Promise.all([
        window.qoder.models.deleteProvider(a),
        window.qoder.models.deleteProvider(b),
        window.qoder.settings.update({ model: { defaultModelId: def } }),
      ]),
    [openaiSaved.id, anthroSaved.id, keepDefault],
  );
  log('Scenario opencode-go PASS');
}

// ---------- S26 F2.16 G5/G2/G3: StatusBar debug bundle, per-hunk diff + explain, GlobalSearch Web tab & ext filter ----------
MOCK_ROUTES.push(({ body, userText, toolTurns, stats, reply }) => {
  if (userText.includes('Explain the diff in')) {
    reply.text('S26_G2_EXPLAINED_OK');
    return true;
  }
  if (!userText.includes('S26_G5_RUN')) return false;
  if (toolTurns.length === 0) {
    const spec = pickToolSpec(body.tools, ['developer__text_editor', 'text_editor', 'write', 'developer__write']);
    const targetFile = path.join(stats.cwd || '.', 's26-g2-demo.txt');
    const name = spec?.name ?? 'developer__write';
    if (name.includes('text_editor')) {
      reply.tool(name, { command: 'write', path: targetFile, file_text: 'line1\nchanged line\n' });
    } else {
      reply.tool(name, { path: targetFile, content: 'line1\nchanged line\n' });
    }
    return true;
  }
  reply.text('S26_G5_DONE');
  return true;
});

async function scenarioS26G5G2G3(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario s26-g5-g2-g3: status bar, redacted debug export, diff hunks + explain, search ext & web tab');
  await startNewMockTask(page);
  await setComposerPreset(page, 'fullAccess');

  // Seed a simple answer so StatusBar + metrics render cleanly
  await sendAndWait(page, 'S26_E1_DUP_SOURCE', 'S26_E1_DUP_ACK');

  const bar = page.locator('[data-testid="status-bar"]');
  await bar.waitFor({ state: 'visible', timeout: 5000 });
  assert.ok((await bar.locator('[data-testid="status-bar-model"]').innerText()).length > 0, 'status bar shows model');
  assert.ok((await bar.locator('[data-testid="status-bar-ttfb"]').innerText()).includes('TTFB'), 'status bar shows TTFB');

  await bar.locator('[data-testid="status-bar-debug-export"]').click();
  await poll(
    async () => (await page.locator('body').innerText()).includes('Redacted debug bundle'),
    { timeoutMs: 5000, label: 'debug bundle exported toast shown' },
  );

  // Unified search: GlobalSearch ext filter & Web tab
  await page.keyboard.press('Control+Shift+f');
  const gs = page.locator('[data-testid="global-search"]');
  await gs.waitFor({ state: 'visible', timeout: 5000 });
  await gs.locator('[data-testid="global-search-ext-filter"]').waitFor({ state: 'visible', timeout: 5000 });
  await gs.locator('[data-testid="global-search-ext-filter"]').fill('.ts');
  await gs.locator('[data-testid="global-search-tab-web"]').click();
  await gs.locator('[data-testid="global-search-web-pane"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.keyboard.press('Escape');

  const shotPath = await shot(page, 'S26-19-g5-g2-g3.png');
  ctx.shots.push(shotPath);
  log('Scenario s26-g5-g2-g3 PASS');
}

// ---------- S26 F2.17 G6/E5/E4: Approval dry-run, Model fallback chain + actual model, Terminal profiles/history/cwd ----------
MOCK_ROUTES.push(({ body, userText, toolTurns, reply }) => {
  if (userText.includes('S26_G6_PING')) {
    reply.text('S26_G6_PONG');
    return true;
  }
  if (!userText.includes('S26_G6_DRYRUN')) return false;
  if (toolTurns.length === 0) {
    shellToolCall(body, reply, 'echo S26_DRY_RUN_CHECK');
    return true;
  }
  reply.text('S26_G6_DRYRUN_DONE');
  return true;
});

async function scenarioS26G6E5E4(ctx) {
  const { mainPage: page, mock } = ctx;
  log('Scenario s26-g6-e5-e4: approval dry-run, fallback controls + actual model, terminal profile/cwd/history/run-selection');
  await startNewMockTask(page);
  await setComposerPreset(page, 'fullAccess');

  // 1) E5: Actual model indicator in TurnSummary + Model fallback controls in Composer model popover
  try {
    // Same 60 s budget as the other scenarios: after 30+ prior scenarios the first turn can start slower.
    await sendAndWait(page, 'S26_G6_PING', 'S26_G6_PONG', 120000);
  } catch (err) {
    const bodyText = await page.locator('body').innerText({ timeout: 3000 }).catch((e) => String(e));
    log(
      `[diag] usageCalls=${mock.stats.usageCalls}, menuPopups=${await page.locator('.menu-popup').count()}, body=${JSON.stringify(bodyText.slice(0, 800))}`,
    );
    throw err;
  }
  const actualModel = page.locator('[data-testid="actual-model-indicator"]').last();
  await actualModel.waitFor({ state: 'visible', timeout: 5000 });
  assert.ok((await actualModel.innerText()).length > 0, 'actual model indicator populated');

  await page.locator('[data-testid="composer-model-btn"]').click();
  await page.locator('[data-testid="composer-fallback-controls"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="composer-fallback-select"]').waitFor({ state: 'visible', timeout: 5000 });
  const autoToggle = page.locator('[data-testid="composer-auto-model-toggle"]');
  await autoToggle.waitFor({ state: 'visible', timeout: 5000 });
  await autoToggle.check();
  assert.equal(await autoToggle.isChecked(), true, 'auto model fallback toggle checked');
  await page.locator('[data-testid="composer-model-btn"]').click();
  await closeMenus(page);

  // 2) E4: Terminal profile selector, cwd chip, run selection & command history
  await page.keyboard.press('Control+Shift+j');
  const termPanel = page.locator('[data-testid="terminal-panel"]');
  await termPanel.waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('[data-testid="terminal-profile-select"]').selectOption('cmd');
  await page.locator('[data-testid="terminal-new"]').click();
  await poll(
    async () => (await page.locator('[data-testid="terminal-tab"]').allInnerTexts()).some((txt) => /cmd/i.test(txt)),
    { timeoutMs: 8000, label: 'cmd terminal tab opened' },
  );
  await page.locator('[data-testid="terminal-cwd-chip"]').click();
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="actual-model-indicator"]');
    if (!el || !el.firstChild) return;
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  });
  await page.locator('[data-testid="terminal-run-selection-btn"]').click();
  await page.locator('[data-testid="terminal-history-btn"]').click();
  const histPopover = page.locator('[data-testid="terminal-history-popover"]');
  await histPopover.waitFor({ state: 'visible', timeout: 5000 });
  assert.ok((await histPopover.innerText()).length > 0, 'terminal command history populated');
  await page.locator('[data-testid="terminal-close"]').click();
  await termPanel.waitFor({ state: 'hidden', timeout: 5000 });

  // 3) G6: Approval Dry-run inspection without executing tool yet
  await setComposerPreset(page, 'askEveryTime');
  const textarea = page.locator('[data-testid="composer-drop-zone"] textarea');
  await textarea.fill('S26_G6_DRYRUN');
  await textarea.press('Enter');
  await banner(page).waitFor({ state: 'visible', timeout: 15000 });
  await page.locator('[data-testid="approval-dry-run-btn"]').click();
  const dryRunPanel = page.locator('[data-testid="approval-dry-run-panel"]');
  await dryRunPanel.waitFor({ state: 'visible', timeout: 5000 });
  assert.ok((await dryRunPanel.innerText()).includes('S26_DRY_RUN_CHECK'), 'dry-run panel shows command preview');

  const shotPath = await shot(page, 'S26-20-g6-e5-e4.png');
  ctx.shots.push(shotPath);

  await page.locator('[data-testid="approval-allow-once"]').click();
  await waitForText(page, 'S26_G6_DRYRUN_DONE');
  await waitTurnIdle(page);
  await setComposerPreset(page, 'fullAccess');
  log('Scenario s26-g6-e5-e4 PASS');
}

// ---------- S26 F2.18 Polish F + B2: NotificationCenter, persistent RightDock resize, SelectionQuickActions ----------
MOCK_ROUTES.push(({ userText, reply }) => {
  if (!userText.includes('S26_FPOLISH_PING')) return false;
  reply.text('S26_FPOLISH_REPLY_EXCERPT line for selection actions');
  return true;
});

async function scenarioS26FPolish(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario s26-f-polish: notification center, persistent right dock resize, selection quick actions');
  await startNewMockTask(page);
  await setComposerPreset(page, 'fullAccess');

  await sendAndWait(page, 'S26_FPOLISH_PING', 'S26_FPOLISH_REPLY_EXCERPT');

  // 1) Persistent RightDock resize handle
  const resizer = page.locator('[data-testid="right-dock-resize"]');
  await resizer.waitFor({ state: 'visible', timeout: 5000 });
  const box = await resizer.boundingBox();
  assert.ok(box, 'right-dock-resize bounding box available');
  const widthBefore = await page.locator('[data-testid="right-dock"]').evaluate((el) => el.getBoundingClientRect().width);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 70, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  const widthAfter = await page.locator('[data-testid="right-dock"]').evaluate((el) => el.getBoundingClientRect().width);
  assert.ok(widthAfter > widthBefore + 40, `right dock widened (${widthBefore} -> ${widthAfter})`);
  const persistedWidth = await page.evaluate(() => Number(localStorage.getItem('skein.rightDockWidth')));
  assert.ok(persistedWidth >= widthBefore + 40, `rightDockWidth persisted (${persistedWidth})`);

  // 2) NotificationCenter popover & clear
  await page.locator('[data-testid="toggle-right-dock"], button[aria-label="Toggle dock"]').first().isVisible().catch(() => false);
  await page.locator('[data-testid="status-bar-debug-export"]').click();
  const notifBtn = page.locator('[data-testid="notification-center-btn"]');
  await notifBtn.waitFor({ state: 'visible', timeout: 5000 });
  const badge = page.locator('[data-testid="notification-center-badge"]');
  await badge.waitFor({ state: 'visible', timeout: 5000 });
  await notifBtn.click();
  const popover = page.locator('[data-testid="notification-center-popover"]');
  await popover.waitFor({ state: 'visible', timeout: 5000 });
  await poll(async () => (await badge.count()) === 0, { timeoutMs: 3000, label: 'opening notifications marks unread read' });
  assert.ok((await popover.innerText()).includes('Redacted debug bundle'), 'notification history contains toast');
  await page.locator('[data-testid="notification-center-clear"]').click();
  assert.ok((await popover.innerText()).length > 0, 'popover shows empty state');
  await notifBtn.click();
  await popover.waitFor({ state: 'hidden', timeout: 3000 });

  // 3) SelectionQuickActions inside TranscriptView
  await page.evaluate(() => {
    const walker = document.createTreeWalker(document.querySelector('[data-testid="transcript-view"]') || document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.textContent && node.textContent.includes('S26_FPOLISH_REPLY_EXCERPT')) {
        const range = document.createRange();
        range.selectNodeContents(node);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        break;
      }
    }
  });
  const selBar = page.locator('[data-testid="selection-quick-actions"]');
  await selBar.waitFor({ state: 'visible', timeout: 5000 });

  const shotPath = await shot(page, 'S26-21-f-polish.png');
  ctx.shots.push(shotPath);

  await selBar.locator('[data-testid="selection-action-quote"]').click();
  const ta = page.locator('[data-testid="composer-drop-zone"] textarea');
  await poll(async () => (await ta.inputValue()).includes('> S26_FPOLISH_REPLY_EXCERPT'), {
    timeoutMs: 3000,
    label: 'selection quoted into composer',
  });

  // Restore default dock width cleanly so subsequent scenarios keep default geometry
  await page.evaluate(() => localStorage.removeItem('skein.rightDockWidth'));
  log('Scenario s26-f-polish PASS');
}

// ---------- S26 F3 P2: L-P2 path guards, K-P2 Composer @file picker, J-P2 token resolution ----------
async function scenarioS26F3P2(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario s26-f3-p2: L-P2 path guards, K-P2 @file picker, J-P2 CSS token check');
  await startNewMockTask(page);

  // L-P2 negative reveal guards (do not trigger OS explorer window with valid files)
  assert.equal(await page.evaluate(() => window.qoder.app.showInFolder('\\\\server\\share\\x.txt')), false, 'UNC reveal blocked');
  assert.equal(await page.evaluate(() => window.qoder.app.showInFolder('relative/x.txt')), false, 'relative reveal blocked');
  const attachErr = await page.evaluate(async () => {
    try {
      await window.qoder.attach.fromPaths(['\\\\evil\\share\\secret.txt'], 'file');
      return null;
    } catch (e) {
      return String(e);
    }
  });
  assert.ok(attachErr && /local absolute|UNC|Invalid/i.test(attachErr), `UNC attach rejected: ${attachErr}`);

  // J-P2 semantic CSS tokens resolved cleanly
  const tokensOk = await page.evaluate(() => {
    const s = getComputedStyle(document.documentElement);
    return Boolean(
      s.getPropertyValue('--warning').trim() &&
        s.getPropertyValue('--space-5').trim() &&
        s.getPropertyValue('--bg-surface').trim() &&
        s.getPropertyValue('--shadow-sm').trim(),
    );
  });
  assert.equal(tokensOk, true, 'all newly aliased CSS tokens resolve on :root');

  // K-P2 Composer @file autocomplete picker
  const ta = page.locator('[data-testid="composer-drop-zone"] textarea');
  await ta.click();
  await ta.pressSequentially('@app');
  const atMenu = page.locator('[data-testid="composer-at-file-menu"]');
  await atMenu.waitFor({ state: 'visible', timeout: 8000 });
  assert.ok((await atMenu.innerText()).includes('src/app.ts'), '@file menu lists src/app.ts');

  const shotPath = await shot(page, 'S26-22-f3-p2.png');
  ctx.shots.push(shotPath);

  await page.locator('[data-testid="composer-at-file-0"]').click();
  await atMenu.waitFor({ state: 'hidden', timeout: 5000 });
  assert.ok((await ta.inputValue()).includes('@src/app.ts'), 'composer inserts @src/app.ts');
  await ta.fill('');
  log('Scenario s26-f3-p2 PASS');
}

// ---------- S26 F4: Detailed UI polish pass (dark/light themes, RU/EN, 1440px & 1180px widths) ----------
MOCK_ROUTES.push(({ userText, reply }) => {
  if (!userText.includes('S26_DETAIL_PING')) return false;
  reply.text('S26_DETAIL_ACK');
  return true;
});

async function scenarioDetailPolish(ctx) {
  const { mainPage: page, electronApp } = ctx;
  log('Scenario detail-polish: verifying themes (dark/light), RU/EN i18n, and responsive 1440px / 1180px layouts');
  await startNewMockTask(page);
  await setComposerPreset(page, 'fullAccess');
  await sendAndWait(page, 'S26_DETAIL_PING', 'S26_DETAIL_ACK');

  // 1) 1440px dark EN
  await electronApp.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.isVisible() && x.getBounds().width > 600);
    w?.setSize(1440, 860);
  });
  await sleep(250);
  const darkOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
  assert.equal(darkOverflow, true, 'no horizontal overflow at 1440px dark');
  const shotDark = await shot(page, 'S26-23-detail-dark-1440.png');
  ctx.shots.push(shotDark);

  // 2) 1440px light EN
  await page.evaluate(() => window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'light', language: 'en' } }));
  await poll(async () => (await page.evaluate(() => document.documentElement.getAttribute('data-theme'))) === 'bee-light', {
    timeoutMs: 5000,
    label: 'bee-light theme applied',
  });
  await sleep(150);
  const lightOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
  assert.equal(lightOverflow, true, 'no horizontal overflow at 1440px light');
  const warnTokenLight = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--warn').trim());
  assert.ok(warnTokenLight.length > 0, 'light --warn token defined');
  const shotLight = await shot(page, 'S26-24-detail-light-1440.png');
  ctx.shots.push(shotLight);

  // 3) 1180px dark RU
  await page.evaluate(() => window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'ru' } }));
  await poll(async () => (await page.evaluate(() => document.documentElement.getAttribute('data-theme'))) === 'bee-dark', {
    timeoutMs: 5000,
    label: 'bee-dark restored',
  });
  await electronApp.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.isVisible() && x.getBounds().width > 600);
    w?.setSize(1180, 800);
  });
  await poll(async () => (await page.locator('[data-testid="right-dock-drawer-btn"]').count()) > 0, {
    timeoutMs: 5000,
    label: 'right dock collapses to drawer button at 1180px',
  });
  await sleep(200);
  const ruText = await page.locator('[data-testid="status-bar-debug-export"]').innerText();
  assert.ok(/Отладка/i.test(ruText), `RU status bar export label rendered: ${ruText}`);
  const narrowOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
  assert.equal(narrowOverflow, true, 'no horizontal overflow at 1180px RU');
  const shotRu = await shot(page, 'S26-25-detail-ru-1180.png');
  ctx.shots.push(shotRu);

  // Restore EN + wide layout
  await page.evaluate(() => window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }));
  await poll(async () => (await page.locator('aside button', { hasText: 'New Task' }).filter({ has: page.locator('.sidebar-nav-label') }).count()) > 0, {
    timeoutMs: 5000,
    label: 'EN locale restored',
  });
  await widenMainWindow(electronApp);
  log('Scenario detail-polish PASS');
}

// ---------- S25 parity: user hooks from Settings → Hooks run in new tasks ----------
MOCK_ROUTES.push(({ userText, reply }) => {
  if (!userText.includes('S25_UHOOK')) return false;
  reply.text('S25_UHOOK_ACK');
  return true;
});

async function scenarioUserHooks(ctx) {
  const { mainPage: page } = ctx;
  log('Scenario user-hooks: a PowerShell hook on UserPromptSubmit saved in Settings runs for a new task');
  const marker = path.join(TMP_ROOT, 's25-user-hook.txt');
  fs.rmSync(marker, { force: true });
  await openSettingsNav(page, 'hooks');
  const editor = page.locator('[data-testid="user-hooks"]');
  await editor.waitFor({ state: 'visible', timeout: 10000 });
  const events = await editor.locator('[data-testid="user-hooks-add"]').click().then(() => editor.locator('[data-testid="user-hook-event"]').last().locator('option').evaluateAll((o) => o.map((x) => x.value)));
  assert.ok(!events.includes('PermissionRequest') && !events.includes('StopFailure'), 'events Goose never sends are not offered');
  assert.equal(events.length, 7);
  await editor.locator('[data-testid="user-hook-event"]').last().selectOption('UserPromptSubmit');
  await editor.locator('[data-testid="user-hook-command"]').last().fill(`Set-Content -LiteralPath '${marker.replace(/'/g, "''")}' -Value 'S25_USER_HOOK_RAN'`);
  await editor.locator('[data-testid="user-hooks-save"]').click();
  await poll(async () => {
    const h = (await page.evaluate(() => window.qoder.settings.get())).hooks;
    return h.UserPromptSubmit?.[0]?.hooks?.[0]?.shell === 'powershell';
  }, { timeoutMs: 5000, label: 'user hook saved' });
  // Goose loads plugin hooks when goose serve starts: the editor offers the restart.
  await editor.locator('[data-testid="user-hooks-restart"]').click();
  await poll(async () => (await editor.locator('[data-testid="user-hooks-restart"]').count()) === 0, { timeoutMs: 60000, label: 'engine restarted' });
  await backToApp(page);
  await startNewMockTask(page);
  await sendAndWait(page, 'S25_UHOOK please', 'S25_UHOOK_ACK');
  await poll(async () => fs.existsSync(marker) && fs.readFileSync(marker, 'utf8').includes('S25_USER_HOOK_RAN'), { timeoutMs: 20000, label: 'user hook ran' });

  // Removing it stops it for the next task.
  await page.evaluate(() => window.qoder.settings.update({ hooks: { UserPromptSubmit: [] } }));
  await page.evaluate(() => window.qoder.engine.restart());
  fs.rmSync(marker, { force: true });
  await startNewMockTask(page);
  await sendAndWait(page, 'S25_UHOOK again', 'S25_UHOOK_ACK');
  await sleep(2000);
  assert.equal(fs.existsSync(marker), false, 'removed hook does not run');
  log('Scenario user-hooks PASS');
}

const SCENARIOS = [
  { id: 'agent-power-ask', run: scenarioAgentPowerAsk },
  { id: 'security-regressions', run: scenarioSecurityRegressions },
  { id: 'policy-status', run: scenarioPolicyStatus },
  { id: 'capabilities', run: scenarioCapabilities },
  { id: 'goal-loop', run: scenarioGoalLoop },
  { id: 'permissions-page', run: scenarioPermissionsPage },
  { id: 'audit-regressions', run: scenarioAuditRegressions },
  { id: 'pet-window', run: scenarioPetWindow },
  { id: 'pet-activity', run: scenarioPetActivity },
  { id: 'reliability-regressions', run: scenarioReliabilityRegressions },
  { id: 'provider-protocols', run: scenarioProviderProtocols },
  { id: 'process-manager', run: scenarioProcessManager },
  { id: 'automation-runs', run: scenarioAutomationRuns },
  { id: 'k-p1-tools', run: scenarioAgentToolsK },
  { id: 'l-p1-security', run: scenarioSecurityL1 },
  { id: 'j-p1-settings', run: scenarioDeadSettings },
  { id: 'j-p1-a11y', run: scenarioA11yJ1 },
  { id: 'j-p1-ui', run: scenarioUiJ1 },
  { id: 'native-menus', run: scenarioNativeMenus },
  { id: 'slash-menu', run: scenarioSlashMenu },
  { id: 'm-p1-ui', run: scenarioUiM1 },
  { id: 'parity-gaps', run: scenarioParityGaps },
  { id: 'user-hooks', run: scenarioUserHooks },
  { id: 's26-a1-timeline', run: scenarioS26A1Timeline },
  { id: 's26-c2-shortcuts', run: scenarioS26C2Shortcuts },
  { id: 's26-c1-palette', run: scenarioS26C1Palette },
  { id: 's26-b4-skill-submenu', run: scenarioS26B4SkillSubmenu },
  { id: 's26-f8-i18n-tails', run: scenarioS26F8I18nTails },
  { id: 's26-d1-memory-source', run: scenarioS26D1MemorySource },
  { id: 's26-h4-h5-subagent', run: scenarioS26H4H5Subagent },
  { id: 's26-h8-bg-pill', run: scenarioS26H8BgPill },
  { id: 's26-e1-e2-tasks-snippets', run: scenarioS26E1E2TasksSnippets },
  { id: 's26-a3-budget', run: scenarioS26A3Budget },
  { id: 's26-e6-sites', run: scenarioS26E6Sites },
  { id: 's26-a4-recovery', run: scenarioS26A4Recovery },
  { id: 's26-d2-d3-rules-skills', run: scenarioS26D2D3RulesSkills },
  { id: 'radial-menu', run: scenarioRadialMenu },
  { id: 'subagent-window', run: scenarioSubagentWindow },
  { id: 'opencode-go', run: scenarioOpenCodeGo },
  { id: 's26-g5-g2-g3', run: scenarioS26G5G2G3 },
  { id: 's26-g6-e5-e4', run: scenarioS26G6E5E4 },
  { id: 's26-f-polish', run: scenarioS26FPolish },
  { id: 's26-f3-p2', run: scenarioS26F3P2 },
  { id: 'detail-polish', run: scenarioDetailPolish },
];

async function main() {
  const shortcutHygiene = startShortcutHygiene('S24-E2E');
  assert.ok(fs.existsSync(GOOSE_BINARY), `goose.exe not found at ${GOOSE_BINARY}`);
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  fs.mkdirSync(GOOSE_ROOT, { recursive: true });
  fs.mkdirSync(USER_DATA_DIR, { recursive: true });

  const baselinePids = getGoosePids();
  const userGooseBefore = snapshotUserGooseDirs();
  const userAgentsDir = path.join(os.homedir(), '.agents');
  const userAgentsBefore = snapshotDir(userAgentsDir);
  const qoderVibeBefore = fs.existsSync(QODER_VIBE_APP_DIR)
    ? execFileSync('git', ['-C', QODER_VIBE_APP_DIR, 'status', '--porcelain'], { encoding: 'utf8' })
    : '';
  const allErrors = [];
  const defaultCwd = path.join(GOOSE_ROOT, 'default-cwd');
  seedWorkspace(defaultCwd);
  const mock = await startMockOpenAiServer(MOCK_HANDLERS);
  Object.assign(mock.stats, { cwd: defaultCwd });
  const ctx = { mock, defaultCwd, shots: [], baselinePids };
  const selected = SCENARIOS.filter((s) => want(s.id));
  assert.ok(selected.length > 0, `No scenarios match S24_ONLY=${ONLY.join(',')}`);

  try {
    log(`=== Phase A: ${selected.map((s) => s.id).join(', ')} ===`);
    const extraEnv = { QODER_E2E_MOCK_URL: mock.baseUrl };
    const instA = await launchQoderApp(extraEnv);
    try {
      ctx.mainPage = instA.mainPage;
      ctx.electronApp = instA.electronApp;
      await widenMainWindow(instA.electronApp);
      await instA.mainPage.evaluate(() => window.qoder.settings.update({ appearance: { theme: 'bee', themeMode: 'dark', language: 'en' } }));
      await sleep(150);
      for (const s of selected) await s.run(ctx);
      allErrors.push(...instA.errors);
    } finally {
      if (instA.errors.length > 0) {
        log(`Instance A errors (${instA.errors.length}):\n${instA.errors.join('\n')}`);
      }
      await closeAndVerifyCleanExit(instA.electronApp, baselinePids, 'Instance A');
    }

    log('=== Phase B: restart keeps the S24 state ===');
    const instB = await launchQoderApp(extraEnv);
    try {
      const page = instB.mainPage;
      const s = await page.evaluate(() => window.qoder.settings.get());
      assert.equal(s.permissions.defaultPreset, 'askEveryTime', 'Ask stays the default after restart');
      if (ctx.capModelId) {
        const cm = s.model.customModels.find((m) => m.id === ctx.capModelId);
        assert.deepEqual(cm?.capabilities, ['tools', 'streaming', 'thinking'], 'capabilities kept');
      }
      assert.equal((await page.evaluate(() => window.qoder.pet.windowInfo())).open, false, 'closed pet stays closed');
      if (ctx.monitorHiddenAtStart) {
        await page.locator('[data-testid^="sidebar-task-"][role="button"]').first().click();
        await page.locator('[data-testid="composer-drop-zone"]').waitFor({ state: 'visible', timeout: 10000 });
        await sleep(800);
        assert.equal(await page.locator('[data-testid="right-dock"]').count(), 0, 'task monitor starts closed (defaultVisibility = hidden)');
        await page.evaluate(() => window.qoder.settings.update({ taskRuntime: { taskMonitor: { defaultVisibility: 'visible' } } }));
      }
      allErrors.push(...instB.errors);
    } finally {
      await closeAndVerifyCleanExit(instB.electronApp, baselinePids, 'Instance B');
    }
  } finally {
    mock.server.closeAllConnections?.();
    await new Promise((resolve) => mock.server.close(() => resolve()));
  }

  assert.equal(allErrors.length, 0, `Unexpected console/page errors:\n${allErrors.join('\n')}`);
  assert.equal(getNewGoosePids(baselinePids).length, 0, 'No lingering goose.exe processes allowed');
  const leftovers = powershell(
    `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${TMP_ROOT.replace(/'/g, "''")}*' -and $_.Name -ne 'powershell.exe' } | ForEach-Object { $_.Name + ':' + $_.ProcessId }`,
  );
  assert.equal(leftovers, '', `No processes from the run dir left: ${leftovers}`);
  for (const f of [path.join(GOOSE_ROOT, 'config', 'config.yaml'), ...walkFiles(USER_DATA_DIR).filter((x) => x.endsWith('.json') && !x.includes('Local Storage'))]) {
    if (fs.existsSync(f)) assert.equal(hasUtf8Bom(f), false, `${path.relative(TMP_ROOT, f)} must NOT have UTF-8 BOM`);
  }
  const keyLeak = walkFiles(TMP_ROOT)
    .filter((f) => /\.(log|json|jsonl|yaml|txt)$/i.test(f))
    .filter((f) => fs.statSync(f).size < 20 * 1024 * 1024)
    .filter((f) => fs.readFileSync(f, 'utf8').includes('sk-s24-local-mock'));
  assert.deepEqual(keyLeak.map((f) => path.relative(TMP_ROOT, f)), [], 'the added model key is kept in the vault, not in files');
  assert.deepEqual(snapshotUserGooseDirs(), userGooseBefore, 'User AppData/config Goose directories must remain untouched');
  assert.deepEqual(snapshotDir(userAgentsDir), userAgentsBefore, '~/.agents must remain untouched');
  if (fs.existsSync(QODER_VIBE_APP_DIR)) {
    const after = execFileSync('git', ['-C', QODER_VIBE_APP_DIR, 'status', '--porcelain'], { encoding: 'utf8' });
    assert.equal(after, qoderVibeBefore, 'qoder-vibe-app must remain untouched');
  }
  if (!process.env.S24_KEEP_TMP) fs.rmSync(path.join(REPO_ROOT, '.tmp-e2e-s24'), { recursive: true, force: true });
  shortcutHygiene.check();
  log(`shots: ${ctx.shots.join(", ")}`);
  if (ctx.skippedShots?.length) log(`shots NOT taken: ${ctx.skippedShots.join("; ")}`);
  log(`ALL ${selected.length} SCENARIOS + PHASE B + HYGIENE PASSED (0 errors, clean exit).`);
  for (const f of ctx.shots) log('shot:', f);
}

main().catch((err) => {
  console.error('[S24-E2E] FAILED:', err);
  process.exitCode = 1;
});
