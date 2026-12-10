// S16-3.2 probe: which plugin directories Goose 1.62 loads hooks from, and how a hook decides.
// Usage: node scripts/probe-hooks-acp.mjs <outDir>
// Isolated GOOSE_PATH_ROOT; local OpenAI-compatible mock (no keys). Never touches ~/.agents.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const outDir = path.resolve(process.argv[2] || 'probe-hooks-out');
const goose = process.env.GOOSE_BINARY || path.join(os.homedir(), '.local', 'bin', 'goose.exe');
const root = path.join(outDir, 'goose-root');
const cwd = path.join(outDir, 'workspace');
const fakeHome = path.join(outDir, 'home');
const logFile = path.join(outDir, 'hook-events.jsonl');
const overrideHome = process.env.PROBE_OVERRIDE_HOME === '1';
fs.rmSync(outDir, { recursive: true, force: true });
for (const d of [path.join(root, 'config', 'custom_providers'), cwd, fakeHome]) fs.mkdirSync(d, { recursive: true });

const hookScript = `
const fs = require('fs');
const name = process.argv[2];
const ev = process.argv[3];
let raw = '';
process.stdin.on('data', (d) => (raw += d));
process.stdin.on('end', () => {
  let payload = null; try { payload = JSON.parse(raw); } catch {}
  const cmd = JSON.stringify(payload && payload.tool_input || '');
  const block = ev === 'PreToolUse' && /FORBIDDEN/.test(cmd);
  fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({ name, ev, cwd: process.cwd(), keys: payload ? Object.keys(payload) : null, payload, block }) + '\\n');
  if (block) process.stdout.write(JSON.stringify({ decision: 'block', reason: 'probe rule: FORBIDDEN' }));
  else process.stdout.write(JSON.stringify({ decision: 'allow' }));
});
`;
const EVENTS = ['SessionStart', 'SessionEnd', 'Stop', 'UserPromptSubmit', 'PreToolUse', 'PreToolUseResult', 'PostToolUse', 'PostToolUseFailure', 'BeforeShellExecution', 'AfterShellExecution', 'BeforeReadFile', 'AfterFileEdit'];
function writePlugin(dir, name) {
  fs.mkdirSync(path.join(dir, '.plugin'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'hooks'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.plugin', 'plugin.json'), JSON.stringify({ name, version: '0.1.0', description: 'probe' }), 'utf8');
  fs.writeFileSync(path.join(dir, 'hook.cjs'), hookScript, 'utf8');
  const hooks = {};
  for (const ev of EVENTS) hooks[ev] = [{ matcher: '.*', hooks: [{ type: 'command', command: `node "\${PLUGIN_ROOT}/hook.cjs" ${name} ${ev}`, timeout: 20 }] }];
  fs.writeFileSync(path.join(dir, 'hooks', 'hooks.json'), JSON.stringify({ hooks }, null, 2), 'utf8');
}
const candidates = {
  'p-cwd-agents': path.join(cwd, '.agents', 'plugins', 'p-cwd-agents'),
  'p-cwd-goose': path.join(cwd, '.goose', 'plugins', 'p-cwd-goose'),
  'p-root-config': path.join(root, 'config', 'plugins', 'p-root-config'),
  'p-root-data': path.join(root, 'data', 'plugins', 'p-root-data'),
  'p-root-agents': path.join(root, '.agents', 'plugins', 'p-root-agents'),
  'p-home-agents': path.join(fakeHome, '.agents', 'plugins', 'p-home-agents'),
};
for (const [n, d] of Object.entries(candidates)) writePlugin(d, n);

// Mock: turn 1 -> shell tool call; second request (after tool result) -> text; FORBIDDEN prompt -> forbidden shell.
let hits = 0;
const server = http.createServer((req, res) => {
  if (req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ data: [{ id: 'm' }] })); return; }
  let raw = ''; req.on('data', (c) => (raw += c)); req.on('end', () => {
    hits += 1;
    const body = JSON.parse(raw || '{}');
    if (body.stream === false) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: 'Probe' }, finish_reason: 'stop' }] })); return; }
    const msgs = body.messages || [];
    const lastUser = msgs.map((m) => m.role).lastIndexOf('user');
    const after = msgs.slice(lastUser + 1);
    const userText = JSON.stringify(msgs[lastUser]?.content ?? '');
    const tools = (body.tools || []).map((t) => t.function?.name || t.name);
    fs.appendFileSync(path.join(outDir, 'mock.log'), JSON.stringify({ hits, tools, after: after.map((m) => m.role) }) + '\n');
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const chunk = (delta, finish = null) => res.write(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
    if (after.some((m) => m.role === 'tool')) {
      chunk({ role: 'assistant', content: 'done: ' + JSON.stringify(after.filter((m) => m.role === 'tool').map((m) => m.content)).slice(0, 300) });
      chunk({}, 'stop');
    } else {
      const shell = tools.find((n) => /shell/.test(n)) || 'shell';
      const command = /FORBIDDEN/.test(userText) ? 'echo FORBIDDEN' : 'echo hello-probe';
      chunk({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_' + hits, type: 'function', function: { name: shell, arguments: JSON.stringify({ command }) } }] });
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
if (overrideHome) { env.USERPROFILE = fakeHome; env.HOME = fakeHome; }
const child = spawn(goose, ['acp'], { env, cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
child.stderr.on('data', (d) => fs.appendFileSync(path.join(outDir, 'stderr.log'), d));
let nextId = 1; const pending = new Map(); let buf = ''; const updates = [];
const send = (m) => child.stdin.write(`${JSON.stringify(m)}\n`);
const request = (method, params) => { const id = nextId++; send({ jsonrpc: '2.0', id, method, params }); return new Promise((res, rej) => pending.set(id, { res, rej, method })); };
child.stdout.on('data', (c) => {
  buf += c.toString('utf8'); let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue;
    let msg; try { msg = JSON.parse(line); } catch { continue; }
    if (msg.id !== undefined && pending.has(msg.id) && !msg.method) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.rej(new Error(`${p.method}: ${JSON.stringify(msg.error)}`)) : p.res(msg.result); }
    else if (msg.method === 'session/update') updates.push(msg.params?.update);
    else if (msg.method && msg.id !== undefined) send({ jsonrpc: '2.0', id: msg.id, result: {} });
  }
});
const summary = { overrideHome };
try {
  await request('initialize', { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'skein-hooks-probe', version: '0.0.1' } });
  const s = await request('session/new', { cwd, mcpServers: [] });
  summary.sessionId = s.sessionId;
  const r1 = await request('session/prompt', { sessionId: s.sessionId, prompt: [{ type: 'text', text: 'run the echo' }] });
  summary.stop1 = r1?.stopReason;
  if (process.env.PROBE_REMOVE_BETWEEN === '1') {
    fs.renameSync(candidates['p-root-agents'], path.join(outDir, 'p-root-agents-off'));
    summary.removedRootPluginAfterTurn1 = true;
  }
  const r2 = await request('session/prompt', { sessionId: s.sessionId, prompt: [{ type: 'text', text: 'run FORBIDDEN echo' }] });
  summary.stop2 = r2?.stopReason;
} catch (e) { summary.error = String(e.message); }
await new Promise((r) => setTimeout(r, 1500));
summary.toolResults = updates.filter((u) => u?.sessionUpdate === 'tool_call_update').map((u) => ({ status: u.status, text: String(JSON.stringify(u.content ?? null)).slice(0, 300) }));
const lines = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
summary.loadedFrom = [...new Set(lines.map((l) => l.name))];
summary.events = [...new Set(lines.map((l) => `${l.name}:${l.ev}`))];
summary.rootPluginPrompts = lines.filter((l) => l.name === 'p-root-agents' && l.ev === 'UserPromptSubmit').map((l) => l.payload?.message);
summary.sample = lines.slice(0, 3);
fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');
console.log(JSON.stringify({ ...summary, sample: undefined }, null, 2));
child.kill(); server.close(); setTimeout(() => process.exit(0), 300);
