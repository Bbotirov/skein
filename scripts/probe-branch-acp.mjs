// S18 probe: can a Goose 1.62 session be forked and truncated at a message (branch from here)?
// Usage: node scripts/probe-branch-acp.mjs <outDir>
// Isolated GOOSE_PATH_ROOT, local OpenAI-compatible mock (no keys). Writes summary.json.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const outDir = path.resolve(process.argv[2] || 'probe-branch-out');
const goose = process.env.GOOSE_BINARY || path.join(os.homedir(), '.local', 'bin', 'goose.exe');
const root = path.join(outDir, 'goose-root');
const cwd = path.join(outDir, 'workspace');
fs.rmSync(outDir, { recursive: true, force: true });
for (const d of [path.join(root, 'config', 'custom_providers'), cwd]) fs.mkdirSync(d, { recursive: true });

const server = http.createServer((req, res) => {
  if (req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ data: [{ id: 'm' }] })); return; }
  let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
    const parsed = JSON.parse(body || '{}');
    if (parsed.stream === false) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: 'Probe' }, finish_reason: 'stop' }] })); return; }
    const msgs = parsed.messages || [];
    const users = msgs.filter((m) => m.role === 'user').map((m) => JSON.stringify(m.content));
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { role: 'assistant', content: `reply#${users.length} sees ${users.length} user msgs` }, finish_reason: 'stop' }] })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
fs.writeFileSync(path.join(root, 'config', 'config.yaml'), ['GOOSE_MODE: auto', 'GOOSE_PROVIDER: probe_mock', 'GOOSE_MODEL: m', 'extensions: {}', ''].join('\n'), 'utf8');
fs.writeFileSync(path.join(root, 'config', 'custom_providers', 'probe_mock.json'), JSON.stringify({
  name: 'probe_mock', engine: 'openai', display_name: 'probe', api_key_env: '', base_url: `http://127.0.0.1:${port}`, base_path: 'v1/chat/completions',
  models: [{ name: 'm', context_limit: 64000 }], supports_streaming: true, requires_auth: false }), 'utf8');

const child = spawn(goose, ['acp'], { env: { ...process.env, GOOSE_PATH_ROOT: root, GOOSE_DISABLE_KEYRING: '1' }, cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
let nextId = 1; const pending = new Map(); let buf = '';
const send = (m) => child.stdin.write(`${JSON.stringify(m)}\n`);
const request = (method, params) => { const id = nextId++; send({ jsonrpc: '2.0', id, method, params }); return new Promise((res, rej) => pending.set(id, { res, rej, method })); };
child.stdout.on('data', (c) => {
  buf += c.toString('utf8'); let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue;
    let msg; try { msg = JSON.parse(line); } catch { continue; }
    if (msg.id !== undefined && pending.has(msg.id) && !msg.method) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.rej(new Error(`${p.method}: ${JSON.stringify(msg.error)}`)) : p.res(msg.result); }
    else if (msg.method && msg.id !== undefined) send({ jsonrpc: '2.0', id: msg.id, result: {} });
  }
});
const exportMsgs = async (sessionId) => {
  const r = await request('_goose/unstable/session/export', { sessionId, format: 'json' });
  const data = JSON.parse(r.data);
  const conv = data.conversation ?? data.messages ?? data;
  return (Array.isArray(conv) ? conv : conv?.messages ?? []).map((m) => ({ role: m.role, created: m.created, text: (m.content || []).map((c) => c.text ?? c.type).join(' ').slice(0, 60) }));
};
const summary = {};
try {
  await request('initialize', { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'skein-branch-probe', version: '0.0.1' } });
  const s = await request('session/new', { cwd, mcpServers: [] });
  for (const p of ['first', 'second', 'third']) {
    await request('session/prompt', { sessionId: s.sessionId, prompt: [{ type: 'text', text: `${p} message` }] });
  }
  summary.source = await exportMsgs(s.sessionId);
  const exportRaw = JSON.parse((await request('_goose/unstable/session/export', { sessionId: s.sessionId, format: 'json' })).data);
  summary.exportKeys = Object.keys(exportRaw);
  for (const [label, value] of [['index2', 2], ['index4', 4]]) {
    const f = await request('session/fork', { sessionId: s.sessionId, cwd, mcpServers: [] });
    try {
      await request('_goose/unstable/session/conversation/truncate', { sessionId: f.sessionId, truncateFrom: value });
      summary[label] = await exportMsgs(f.sessionId);
    } catch (e) { summary[label] = String(e.message).slice(0, 300); }
  }
  const tsCut = summary.source[2]?.created;
  if (tsCut) {
    const f = await request('session/fork', { sessionId: s.sessionId, cwd, mcpServers: [] });
    try {
      await request('_goose/unstable/session/conversation/truncate', { sessionId: f.sessionId, truncateFrom: tsCut });
      summary.timestampCut = await exportMsgs(f.sessionId);
      const r = await request('session/prompt', { sessionId: f.sessionId, prompt: [{ type: 'text', text: 'after truncate' }] });
      summary.afterPrompt = { stop: r.stopReason, msgs: await exportMsgs(f.sessionId) };
    } catch (e) { summary.timestampCut = String(e.message).slice(0, 300); }
  }
  const full = JSON.parse((await request('_goose/unstable/session/export', { sessionId: s.sessionId, format: 'json' })).data);
  const conv = full.conversation;
  summary.convShape = Array.isArray(conv) ? 'array' : Object.keys(conv ?? {});
  const list = Array.isArray(conv) ? conv : conv.messages;
  const sliced = list.slice(0, 6);
  const input = { ...full, name: 'Branch probe', conversation: Array.isArray(conv) ? sliced : { ...conv, messages: sliced } };
  try {
    const imp = await request('_goose/unstable/session/import', { input: JSON.stringify(input) });
    summary.imported = imp;
    summary.importedMsgs = await exportMsgs(imp.sessionId);
    await request('session/load', { sessionId: imp.sessionId, cwd, mcpServers: [] });
    const r = await request('session/prompt', { sessionId: imp.sessionId, prompt: [{ type: 'text', text: 'after import' }] });
    summary.importedAfterPrompt = (await exportMsgs(imp.sessionId)).slice(-1);
  } catch (e) { summary.imported = String(e.message).slice(0, 400); }
  summary.sourceAfter = (await exportMsgs(s.sessionId)).length;
} catch (e) { summary.error = String(e.message); }
fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');
console.log(JSON.stringify(summary, null, 2));
child.kill(); server.close(); setTimeout(() => process.exit(0), 300);
