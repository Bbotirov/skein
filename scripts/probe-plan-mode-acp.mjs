// S16-4 probe: does Goose 1.62 ACP expose session modes usable as a plan mode?
// Usage: node scripts/probe-plan-mode-acp.mjs <outDir>
// Isolated GOOSE_PATH_ROOT, local OpenAI-compatible mock (no keys). Writes raw-messages.jsonl + summary.json.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const outDir = path.resolve(process.argv[2] || 'probe-plan-mode-out');
const goose = process.env.GOOSE_BINARY || path.join(os.homedir(), '.local', 'bin', 'goose.exe');
const root = path.join(outDir, 'goose-root');
const cwd = path.join(outDir, 'workspace');
fs.rmSync(outDir, { recursive: true, force: true });
for (const d of [path.join(root, 'config', 'custom_providers'), cwd]) fs.mkdirSync(d, { recursive: true });
const rawLog = path.join(outDir, 'raw-messages.jsonl');
const raw = (dir, msg) => fs.appendFileSync(rawLog, JSON.stringify({ dir, msg }) + '\n');

let hits = 0;
const mockCalls = [];
const server = http.createServer((req, res) => {
  if (req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ data: [{ id: 'm' }] })); return; }
  let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
    hits += 1;
    const parsed = JSON.parse(body || '{}');
    if (parsed.stream === false) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: 'Probe' }, finish_reason: 'stop' }] })); return; }
    const msgs = parsed.messages || [];
    const lastUser = msgs.map((m) => m.role).lastIndexOf('user');
    const after = msgs.slice(lastUser + 1);
    const tools = (parsed.tools || []).map((t) => t.function?.name || t.name);
    const system = String(msgs.find((m) => m.role === 'system')?.content ?? '').slice(-600);
    mockCalls.push({ hits, tools, after: after.map((m) => m.role), systemTail: system });
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const chunk = (delta, finish = null) => res.write(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
    const write = tools.find((n) => /__write$|^write$/.test(n));
    if (after.some((m) => m.role === 'tool') || !write) {
      chunk({ role: 'assistant', content: 'done: ' + JSON.stringify(after.filter((m) => m.role === 'tool').map((m) => m.content)).slice(0, 300) });
      chunk({}, 'stop');
    } else {
      chunk({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_' + hits, type: 'function', function: { name: write, arguments: JSON.stringify({ path: path.join(cwd, `probe-${hits}.txt`), content: 'x' }) } }] });
      chunk({}, 'tool_calls');
    }
    res.write(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', choices: [], usage: { prompt_tokens: 50, completion_tokens: 5, total_tokens: 55 } })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

fs.writeFileSync(path.join(root, 'config', 'config.yaml'), [
  'GOOSE_MODE: auto', 'GOOSE_PROVIDER: probe_mock', 'GOOSE_MODEL: m', 'extensions:',
  '  developer:', '    enabled: true', '    type: builtin', '    name: developer', '    timeout: 300', ''].join('\n'), 'utf8');
fs.writeFileSync(path.join(root, 'config', 'custom_providers', 'probe_mock.json'), JSON.stringify({
  name: 'probe_mock', engine: 'openai', display_name: 'probe', api_key_env: '', base_url: `http://127.0.0.1:${port}`, base_path: 'v1/chat/completions',
  models: [{ name: 'm', context_limit: 64000 }], supports_streaming: true, requires_auth: false }), 'utf8');

const env = { ...process.env, GOOSE_PATH_ROOT: root, GOOSE_DISABLE_KEYRING: '1' };
const child = spawn(goose, ['acp'], { env, cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
child.stderr.on('data', (d) => fs.appendFileSync(path.join(outDir, 'stderr.log'), d));
let nextId = 1; const pending = new Map(); let buf = ''; const updates = [];
const permissionRequests = [];
const send = (m) => { raw('out', m); child.stdin.write(`${JSON.stringify(m)}\n`); };
const request = (method, params) => { const id = nextId++; send({ jsonrpc: '2.0', id, method, params }); return new Promise((res, rej) => pending.set(id, { res, rej, method })); };
child.stdout.on('data', (c) => {
  buf += c.toString('utf8'); let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue;
    let msg; try { msg = JSON.parse(line); } catch { continue; }
    raw('in', msg);
    if (msg.id !== undefined && pending.has(msg.id) && !msg.method) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.rej(new Error(`${p.method}: ${JSON.stringify(msg.error)}`)) : p.res(msg.result); }
    else if (msg.method === 'session/update') updates.push(msg.params?.update);
    else if (msg.method === 'session/request_permission') {
      permissionRequests.push({ tool: msg.params?.toolCall?.title, options: msg.params?.options?.map((o) => o.optionId) });
      const reject = msg.params?.options?.find((o) => /reject/.test(o.kind || o.optionId));
      send({ jsonrpc: '2.0', id: msg.id, result: { outcome: reject ? { outcome: 'selected', optionId: reject.optionId } : { outcome: 'cancelled' } } });
    }
    else if (msg.method && msg.id !== undefined) send({ jsonrpc: '2.0', id: msg.id, result: {} });
  }
});

const summary = { goose, modeAttempts: {} };
try {
  const init = await request('initialize', { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'skein-plan-probe', version: '0.0.1' } });
  summary.agentCapabilities = init.agentCapabilities;
  const s = await request('session/new', { cwd, mcpServers: [] });
  summary.sessionNewKeys = Object.keys(s);
  summary.modes = s.modes ?? null;
  summary.configOptionIds = (s.configOptions || []).map((o) => ({ id: o.id, category: o.category, values: (o.options || []).map((x) => x.value ?? x.id).slice(0, 12) }));
  for (const modeId of ['plan', 'chat', 'read_only', 'architect', 'approve', 'smart_approve', 'auto']) {
    try { await request('session/set_mode', { sessionId: s.sessionId, modeId }); summary.modeAttempts[modeId] = 'ok'; }
    catch (e) { summary.modeAttempts[modeId] = String(e.message).slice(0, 240); }
  }
  for (const modeId of ['chat', 'approve']) {
    if (summary.modeAttempts[modeId] !== 'ok') continue;
    await request('session/set_mode', { sessionId: s.sessionId, modeId });
    const before = mockCalls.length;
    const r = await request('session/prompt', { sessionId: s.sessionId, prompt: [{ type: 'text', text: `create probe file in ${modeId} mode` }] });
    summary[`turn_${modeId}`] = {
      stopReason: r?.stopReason,
      toolsOfferedToModel: mockCalls.slice(before).map((c) => c.tools.length),
      writeOffered: mockCalls.slice(before).some((c) => c.tools.some((t) => /write/.test(t))),
      systemTail: mockCalls[before]?.systemTail?.slice(-300),
      filesInCwd: fs.readdirSync(cwd),
    };
  }
  summary.permissionRequests = permissionRequests;
  summary.currentModeUpdates = updates.filter((u) => u?.sessionUpdate === 'current_mode_update');
} catch (e) { summary.error = String(e.message); }
await new Promise((r) => setTimeout(r, 800));
fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');
console.log(JSON.stringify(summary, null, 2));
child.kill(); server.close(); setTimeout(() => process.exit(0), 300);
