// S16-3.1 live probe: isolated GOOSE_PATH_ROOT, `goose acp` over stdio, raw JSON-RPC capture.
// Usage: node scripts/probe-summon-acp.mjs <outDir> [mode=auto|approve|smart_approve] [promptKind=delegate|plain]
// The NVIDIA key is read from env (NVIDIA_API_KEY) by Goose itself; nothing secret is written.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const outDir = path.resolve(process.argv[2] || 'probe-out');
const mode = process.argv[3] || 'auto';
const promptKind = process.argv[4] || 'delegate';
const withSummonInConfig = process.env.PROBE_SUMMON_IN_CONFIG !== '0';
const summonEnabled = process.env.PROBE_SUMMON_IN_CONFIG !== 'off';
const model = process.env.PROBE_MODEL || 'nvidia/nemotron-3.5-lightning-30b-a3b';
const goose = process.env.GOOSE_BINARY || path.join(os.homedir(), '.local', 'bin', 'goose.exe');

const root = path.join(outDir, 'goose-root');
const cwd = path.join(outDir, 'workspace');
for (const d of [path.join(root, 'config', 'custom_providers'), cwd]) fs.mkdirSync(d, { recursive: true });

const config = [
  `GOOSE_MODE: ${mode}`,
  'GOOSE_PROVIDER: custom_nvidia_nim',
  `GOOSE_MODEL: ${model}`,
  'extensions:',
  '  developer:',
  '    enabled: true',
  '    type: builtin',
  '    name: developer',
  '    timeout: 300',
  '  todo:',
  '    enabled: true',
  '    type: platform',
  '    name: todo',
  ...(withSummonInConfig
    ? ['  summon:', `    enabled: ${summonEnabled}`, '    type: platform', '    name: summon']
    : []),
  '',
].join('\n');
fs.writeFileSync(path.join(root, 'config', 'config.yaml'), config, 'utf8');
fs.writeFileSync(
  path.join(root, 'config', 'custom_providers', 'custom_nvidia_nim.json'),
  JSON.stringify(
    {
      name: 'custom_nvidia_nim',
      engine: 'openai',
      display_name: 'NVIDIA NIM',
      api_key_env: 'NVIDIA_API_KEY',
      base_url: 'https://integrate.api.nvidia.com',
      base_path: 'v1/chat/completions',
      models: [{ name: model, context_limit: 131072 }],
      supports_streaming: true,
      requires_auth: true,
    },
    null,
    2,
  ),
  'utf8',
);

const rawLog = fs.createWriteStream(path.join(outDir, 'acp-raw.ndjson'));
const env = { ...process.env, GOOSE_PATH_ROOT: root, GOOSE_DISABLE_KEYRING: '1' };
const child = spawn(goose, ['acp'], { env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
child.stderr.on('data', (d) => fs.appendFileSync(path.join(outDir, 'stderr.log'), d));

let nextId = 1;
const pending = new Map();
const t0 = Date.now();
function send(msg) {
  rawLog.write(`${JSON.stringify({ t: Date.now() - t0, dir: 'out', msg })}\n`);
  child.stdin.write(`${JSON.stringify(msg)}\n`);
}
function request(method, params) {
  const id = nextId++;
  send({ jsonrpc: '2.0', id, method, params });
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject, method }));
}

let buf = '';
const permissionRequests = [];
const subagentIds = [];
const exportsLog = [];
child.stdout.on('data', (chunk) => {
  buf += chunk.toString('utf8');
  let idx;
  while ((idx = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    rawLog.write(`${JSON.stringify({ t: Date.now() - t0, dir: 'in', msg })}\n`);
    if (msg.id !== undefined && pending.has(msg.id) && !msg.method) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(`${p.method}: ${JSON.stringify(msg.error)}`));
      else p.resolve(msg.result);
    } else if (msg.method === 'session/update') {
      const u = msg.params?.update ?? {};
      const sub = u._meta?.goose?.subagentSessionId;
      if (sub && !subagentIds.includes(sub)) subagentIds.push(sub);
    }
    if (msg.method === 'session/request_permission') {
      permissionRequests.push(msg.params?.toolCall?.title ?? '?');
      const opt = (msg.params?.options ?? []).find((o) => o.kind === 'allow_once') ?? msg.params?.options?.[0];
      send({ jsonrpc: '2.0', id: msg.id, result: { outcome: { outcome: 'selected', optionId: opt?.optionId } } });
    } else if (msg.method && msg.id !== undefined) {
      send({ jsonrpc: '2.0', id: msg.id, result: {} });
    }
  }
});

const PROMPTS = {
  delegate:
    'Use the summon delegate tool to run TWO subagents in parallel (async). ' +
    'Subagent 1: create the file hello.html in the current directory containing <h1>Hello</h1>. ' +
    'Subagent 2: create the file goodbye.html in the current directory containing <h1>Goodbye</h1>. ' +
    'Do not write the files yourself; only delegate. Then wait for both and report.',
  plain: 'Reply with the word PONG only.',
  long:
    'Use the delegate tool ONCE (one subagent) with instructions: "Run the shell command `ping -n 60 127.0.0.1` and report its last line." ' +
    'Do not run anything yourself; only delegate and wait for the result.',
};

const summary = { mode, promptKind, withSummonInConfig, model };
try {
  await request('initialize', {
    protocolVersion: 1,
    clientCapabilities: { fs: { readTextFile: false, writeTextFile: false } },
    clientInfo: { name: 'skein-probe', version: '0.0.1' },
  });
  const sess = await request('session/new', { cwd, mcpServers: [] });
  summary.sessionId = sess.sessionId;
  summary.modes = sess.modes ?? null;
  try {
    await request('session/set_mode', { sessionId: sess.sessionId, modeId: mode });
  } catch (err) {
    summary.setModeError = String(err.message);
  }
  const tools = await request('_goose/unstable/tools/list', { sessionId: sess.sessionId });
  summary.tools = (tools?.tools ?? []).map((t) => t.name ?? t);
  summary.summonTools = summary.tools.filter((n) => /summon|delegate/.test(String(n)));
  const started = Date.now();
  const cancelAfter = Number(process.env.PROBE_CANCEL_AFTER_MS || 0);
  const poller = setInterval(async () => {
    for (const sid of subagentIds) {
      try {
        const ex = await request('_goose/unstable/session/export', { sessionId: sid });
        const j = JSON.parse(ex.data);
        exportsLog.push({ t: Date.now() - t0, sid, keys: Object.keys(j), n: j.conversation?.length ?? j.messages?.length, last: JSON.stringify((j.conversation ?? j.messages ?? []).slice(-1)).slice(0, 400) });
      } catch (err) {
        exportsLog.push({ t: Date.now() - t0, sid, error: String(err.message).slice(0, 300) });
      }
    }
  }, 1500);
  if (cancelAfter) setTimeout(() => { summary.cancelSentAt = Date.now() - t0; send({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: summary.sessionId } }); }, cancelAfter);
  const result = await Promise.race([
    request('session/prompt', { sessionId: sess.sessionId, prompt: [{ type: 'text', text: PROMPTS[promptKind] }] }),
    new Promise((_, rej) => setTimeout(() => rej(new Error('prompt timeout 420s')), 420000)),
  ]);
  clearInterval(poller);
  summary.stopReason = result?.stopReason;
  await new Promise((r) => setTimeout(r, Number(process.env.PROBE_TAIL_MS || 3000)));
  for (const sid of subagentIds) {
    const ex = await request('_goose/unstable/session/export', { sessionId: sid });
    fs.writeFileSync(path.join(outDir, `subagent-${sid}.json`), ex.data, 'utf8');
    try { summary[`info_${sid}`] = await request('_goose/unstable/session/info', { sessionId: sid }); } catch (e) { summary[`info_${sid}`] = String(e.message); }
  }
  summary.promptMs = Date.now() - started;
} catch (err) {
  summary.error = String(err.message);
}
summary.permissionRequests = permissionRequests;
summary.subagentIds = subagentIds;
fs.writeFileSync(path.join(outDir, 'exports-log.json'), JSON.stringify(exportsLog, null, 2), 'utf8');
summary.files = fs.readdirSync(cwd);
fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');
console.log(JSON.stringify({ ...summary, tools: summary.tools?.length }, null, 2));
child.kill();
setTimeout(() => process.exit(0), 500);
