#!/usr/bin/env node
// S23: Skein native messaging host (stdio, 4-byte little-endian length frames).
// Chrome/Edge start it, the extension asks it which local Skein instances are alive.
import fs from 'node:fs';
import path from 'node:path';

function argValue(name, fallback = '') {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const clientsDir = path.resolve(
  argValue('--clients-dir', process.env.SKEIN_CONNECTOR_CLIENTS_DIR || ''),
);

function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'EPERM');
  }
}

function readClients() {
  const clients = [];
  if (!clientsDir || !fs.existsSync(clientsDir)) return { clients };
  for (const name of fs.readdirSync(clientsDir)) {
    if (!name.endsWith('.json')) continue;
    const file = path.join(clientsDir, name);
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!data || typeof data !== 'object') continue;
      if (String(data.product || '').toLowerCase() !== 'skein') continue;
      if (typeof data.port !== 'number' || !Number.isInteger(data.port)) continue;
      if (!alive(Number(data.pid))) continue;
      clients.push({
        id: String(data.id || ''),
        product: 'skein',
        name: String(data.name || 'Skein'),
        port: data.port,
        pid: Number(data.pid),
        timestamp: Number(data.timestamp) || Date.now(),
        relayToken: typeof data.relayToken === 'string' ? data.relayToken : '',
      });
    } catch {
      // A client file can be half-written; the next tick picks it up.
    }
  }
  clients.sort((a, b) => b.timestamp - a.timestamp);
  return { clients };
}

function writeFrame(message) {
  const body = Buffer.from(JSON.stringify(message), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length, 0);
  process.stdout.write(Buffer.concat([header, body]));
}

let lastPayload = '';
let sendTimer = null;
function sendClients(force = false) {
  const payload = JSON.stringify(readClients());
  if (!force && payload === lastPayload) return;
  lastPayload = payload;
  writeFrame({ type: 'clients', clients: JSON.parse(payload).clients, at: Date.now() });
}

function scheduleSend() {
  if (sendTimer) return;
  sendTimer = setTimeout(() => {
    sendTimer = null;
    sendClients();
  }, 250);
}

sendClients(true);

let watcher = null;
try {
  if (clientsDir && fs.existsSync(clientsDir)) {
    watcher = fs.watch(clientsDir, { persistent: false }, scheduleSend);
    watcher.on('error', () => undefined);
  }
} catch {
  watcher = null;
}

// Polling is the fallback for filesystems where watch does not fire, and also re-checks pid liveness.
const poll = setInterval(() => sendClients(), 2000);
poll.unref?.();

let buffer = Buffer.alloc(0);
process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  while (buffer.length >= 4) {
    const len = buffer.readUInt32LE(0);
    if (len > 1024 * 1024) {
      process.exit(1);
    }
    if (buffer.length < 4 + len) return;
    const body = buffer.subarray(4, 4 + len);
    buffer = buffer.subarray(4 + len);
    try {
      const msg = JSON.parse(body.toString('utf8'));
      if (msg && msg.type === 'ping') writeFrame({ type: 'pong', at: Date.now() });
      if (msg && msg.type === 'refresh') sendClients(true);
    } catch {
      // ignore malformed input
    }
  }
});

process.stdin.on('end', () => process.exit(0));
process.stdin.on('close', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));
process.on('SIGINT', () => process.exit(0));
