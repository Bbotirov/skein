#!/usr/bin/env node
// S20-H: latency of the computer-use MCP tools, persistent worker vs one PowerShell per call.
// Drives a real Notepad window it starts itself and closes it without saving.
// Usage: node scripts/perf-uia.mjs [--json docs/perf/S20-uia.json]
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER = path.join(ROOT, 'ui', 'desktop', 'resources', 'mcp-servers', 'computer-use-mcp.mjs');
const jsonOut = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;

function startServer(env) {
  const child = spawn(process.execPath, [SERVER], { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'inherit'] });
  let buf = '';
  let seq = 0;
  const waiters = new Map();
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    buf += d;
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const msg = JSON.parse(buf.slice(0, nl));
      buf = buf.slice(nl + 1);
      waiters.get(msg.id)?.(msg);
      waiters.delete(msg.id);
    }
  });
  const send = (method, params) => {
    const id = ++seq;
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    return { id, done: new Promise((resolve) => waiters.set(id, resolve)) };
  };
  const call = async (name, args) => {
    const t0 = performance.now();
    const msg = await send('tools/call', { name, arguments: args }).done;
    const ms = performance.now() - t0;
    const text = msg.result?.content?.[0]?.text ?? '';
    if (msg.result?.isError) throw new Error(`${name}: ${text}`);
    return { ms, text, json: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : null };
  };
  const cancel = (id) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id } })}\n`);
  return { child, send, call, cancel, stop: () => child.stdin.end() };
}

function powershellChildren(pid) {
  const out = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-Command', `@(Get-CimInstance Win32_Process -Filter "ParentProcessId=${pid} AND Name='powershell.exe'").Count`],
    { encoding: 'utf8' },
  );
  return Number(out.trim());
}

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const p95 = (xs) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil(xs.length * 0.95) - 1)];

async function measure(mode) {
  const srv = startServer({ SKEIN_UIA_WORKER: mode === 'worker' ? '1' : '0' });
  await srv.send('initialize', {}).done;
  const r = { mode };
  r.cold = (await srv.call('list_windows', {})).ms;
  const lw = [];
  for (let i = 0; i < 7; i++) lw.push((await srv.call('list_windows', {})).ms);
  r.list_windows = median(lw);
  r.list_windows_p95 = p95(lw);
  const launch = await srv.call('launch_app', { command: 'notepad.exe', timeout_s: 20 });
  r.launch_app = launch.ms;
  const hwnd = launch.json.hwnd;
  const tt = [];
  const pk = [];
  const rt = [];
  for (let i = 0; i < 5; i++) {
    tt.push((await srv.call('type_text', { hwnd, text: `perf ${i} ` })).ms);
    pk.push((await srv.call('press_keys', { hwnd, keys: '{END}' })).ms);
    rt.push((await srv.call('read_text', { hwnd })).ms);
  }
  r.type_text = median(tt);
  r.press_keys = median(pk);
  r.read_text = median(rt);
  const last = await srv.call('read_text', { hwnd });
  r.readBack = /perf 4/.test(last.json?.text ?? '');
  try {
    await srv.call('close_document', { hwnd, title_contains: last.json?.title?.split(' ')[0] || 'Untitled' });
  } catch (e) {
    await srv.call('press_keys', { hwnd, keys: '%{F4}' }).catch(() => undefined);
    r.closeNote = String(e.message).slice(0, 120);
  }

  if (mode === 'worker') {
    const pending = srv.send('tools/call', { name: 'wait_for_window', arguments: { title_contains: 'SKEIN_PERF_NEVER', timeout_s: 60 } });
    await new Promise((res) => setTimeout(res, 600));
    const t0 = performance.now();
    srv.cancel(pending.id);
    const msg = await pending.done;
    r.cancelMs = performance.now() - t0;
    r.cancelError = msg.result?.content?.[0]?.text ?? '';
    await new Promise((res) => setTimeout(res, 300));
    r.psChildrenAfterCancel = powershellChildren(srv.child.pid);
    r.afterCancel = (await srv.call('list_windows', {})).ms;
    r.psChildrenAfterRestart = powershellChildren(srv.child.pid);
  }
  srv.stop();
  await new Promise((res) => srv.child.on('exit', res));
  return r;
}

const results = [];
for (const mode of ['worker', 'oneshot']) {
  const r = await measure(mode);
  results.push(r);
  console.log(JSON.stringify(r));
}
const fmt = (v) => (typeof v === 'number' ? `${Math.round(v)} ms` : String(v));
console.log('\n| tool | worker | one-shot | budget |');
console.log('|---|---|---|---|');
const budget = { cold: 3000, list_windows: 300, read_text: 400, type_text: 300, press_keys: 300, launch_app: 800 };
for (const k of Object.keys(budget)) console.log(`| ${k} | ${fmt(results[0][k])} | ${fmt(results[1][k])} | ≤${budget[k]} ms |`);
const w = results[0];
const fails = Object.entries(budget).filter(([k, b]) => !(w[k] <= b)).map(([k]) => k);
if (!w.readBack) fails.push('readBack');
if (w.psChildrenAfterCancel !== 0) fails.push('psChildrenAfterCancel');
if (jsonOut) fs.writeFileSync(path.resolve(ROOT, jsonOut), `${JSON.stringify({ at: new Date().toISOString(), results, budget, fails }, null, 2)}\n`);
console.log(fails.length ? `\nOVER BUDGET: ${fails.join(', ')}` : '\nALL WITHIN BUDGET');
process.exit(fails.length ? 1 : 0);
