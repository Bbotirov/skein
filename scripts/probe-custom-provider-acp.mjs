// S17-H probe: how goose 1.62 registers a custom provider over ACP when Skein keeps the key.
// The provider points at a local proxy that adds the Authorization header, so goose gets no key.
// Usage: node scripts/probe-custom-provider-acp.mjs <outDir>
// Isolated GOOSE_PATH_ROOT, local mock only, a throwaway test key generated here.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const outDir = path.resolve(process.argv[2] || 'probe-custom-provider-out');
const goose = process.env.GOOSE_BINARY || path.join(os.homedir(), '.local', 'bin', 'goose.exe');
const root = path.join(outDir, 'goose-root');
const cwd = path.join(outDir, 'workspace');
fs.rmSync(outDir, { recursive: true, force: true });
for (const d of [path.join(root, 'config', 'custom_providers'), cwd]) fs.mkdirSync(d, { recursive: true });

const KEY = `probe-${crypto.randomBytes(12).toString('hex')}`;
const TOKEN = crypto.randomBytes(16).toString('hex');
const seen = [];

const upstream = http.createServer((req, res) => {
  const authed = req.headers.authorization === `Bearer ${KEY}`;
  seen.push({ url: req.url, authed });
  if (!authed) { res.writeHead(401); res.end('{"error":"no key"}'); return; }
  if (req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ data: [{ id: 'm' }] })); return; }
  let raw = ''; req.on('data', (c) => (raw += c)); req.on('end', () => {
    const body = JSON.parse(raw || '{}');
    if (body.stream === false) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: 'Probe' }, finish_reason: 'stop' }] })); return; }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const chunk = (delta, finish = null) => res.write(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
    chunk({ role: 'assistant', content: 'PROXY_OK' }); chunk({}, 'stop');
    res.end('data: [DONE]\n\n');
  });
});
await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
const upPort = upstream.address().port;

const proxy = http.createServer((req, res) => {
  const prefix = `/${TOKEN}/p/demo/`;
  if (!req.url.startsWith(prefix)) { res.writeHead(404); res.end(); return; }
  const target = `http://127.0.0.1:${upPort}/v1/${req.url.slice(prefix.length)}`;
  const headers = { ...req.headers, authorization: `Bearer ${KEY}` };
  delete headers.host;
  const up = http.request(target, { method: req.method, headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  req.pipe(up);
});
await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
const proxyPort = proxy.address().port;

fs.writeFileSync(path.join(root, 'config', 'config.yaml'), 'GOOSE_MODE: auto\nextensions: {}\n', 'utf8');
const env = { ...process.env, GOOSE_PATH_ROOT: root, GOOSE_DISABLE_KEYRING: '1' };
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
const listFiles = () => {
  const out = {};
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else out[path.relative(root, p)] = fs.readFileSync(p, 'utf8').slice(0, 2000); } };
  walk(path.join(root, 'config'));
  return out;
};
const summary = {};
try {
  await request('initialize', { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'skein-provider-probe', version: '0.0.1' } });
  const base = { engine: 'openai', displayName: 'Demo Model', apiUrl: `http://127.0.0.1:${proxyPort}`, apiKey: null, models: ['m'], supportsStreaming: true, requiresAuth: false, basePath: `${TOKEN}/p/demo/chat/completions`, preservesThinking: true, toolshim: false };
  try { summary.updateBeforeCreate = await request('_goose/unstable/providers/custom/update', { ...base, providerId: 'custom_skein_demo' }); } catch (e) { summary.updateBeforeCreateError = String(e.message).slice(0, 300); }
  summary.create = await request('_goose/unstable/providers/custom/create', base);
  summary.filesAfterCreate = Object.keys(listFiles());
  const pid = summary.create.providerId;
  summary.update = await request('_goose/unstable/providers/custom/update', { ...base, providerId: pid, displayName: 'Demo Model 2' });
  fs.writeFileSync(path.join(root, 'config', 'config.yaml'), `GOOSE_MODE: auto\nGOOSE_PROVIDER: ${pid}\nGOOSE_MODEL: m\nextensions: {}\n`, 'utf8');
  const s = await request('session/new', { cwd, mcpServers: [] });
  await request('session/set_config_option', { sessionId: s.sessionId, configId: 'provider', value: pid });
  await request('session/set_config_option', { sessionId: s.sessionId, configId: 'model', value: 'm' });
  const r = await request('session/prompt', { sessionId: s.sessionId, prompt: [{ type: 'text', text: 'say hi' }] });
  summary.stop = r?.stopReason;
  summary.text = updates.filter((u) => u?.sessionUpdate === 'agent_message_chunk').map((u) => u.content?.text ?? '').join('');
  // A provider file written by Skein after goose started: does update pick it up?
  fs.writeFileSync(path.join(root, 'config', 'custom_providers', 'custom_skein_late.json'), JSON.stringify({ name: 'custom_skein_late', engine: 'openai', display_name: 'Late', api_key_env: '', base_url: `http://127.0.0.1:${proxyPort}`, base_path: `${TOKEN}/p/demo/chat/completions`, models: [{ name: 'm', context_limit: 64000 }], supports_streaming: true, requires_auth: false }), 'utf8');
  try { summary.updateLate = await request('_goose/unstable/providers/custom/update', { ...base, providerId: 'custom_skein_late', displayName: 'Late' }); } catch (e) { summary.updateLateError = String(e.message).slice(0, 300); }
  const s2 = await request('session/new', { cwd, mcpServers: [] });
  try { await request('session/set_config_option', { sessionId: s2.sessionId, configId: 'provider', value: 'custom_skein_late' }); summary.lateSelectable = true; } catch (e) { summary.lateSelectError = String(e.message).slice(0, 300); }
  summary.delete = await request('_goose/unstable/providers/custom/delete', { providerId: pid });
} catch (e) { summary.error = String(e.message); }
const files = listFiles();
summary.files = Object.keys(files);
summary.keyInGooseFiles = Object.entries(files).filter(([, v]) => v.includes(KEY)).map(([k]) => k);
summary.createdFile = files[Object.keys(files).find((k) => k.includes('custom_demo') || k.includes('demo_model')) ?? ''] ?? null;
summary.upstreamCalls = seen;
fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');
console.log(JSON.stringify(summary, null, 2));
child.kill(); upstream.close(); proxy.close(); setTimeout(() => process.exit(0), 300);
