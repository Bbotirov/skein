// Runs many stdio MCP servers inside one process: each server script is loaded unchanged into
// its own worker thread, with its own env and its own stdin/stdout, so a busy or crashed server
// does not affect the others.
// Parent protocol: { type: 'open', key, script, env } | { type: 'send', key, message } | { type: 'drop', key }
// Replies: { type: 'message', key, message } | { type: 'closed', key, error }
import readline from 'node:readline';
import { Worker } from 'node:worker_threads';

const workers = new Map();

function post(message) {
  if (process.connected) process.send(message);
}

function open(key, script, env) {
  if (workers.has(key)) return;
  const worker = new Worker(script, { env, stdin: true, stdout: true, stderr: true });
  workers.set(key, worker);
  let failure = '';
  const lines = readline.createInterface({ input: worker.stdout, crlfDelay: Infinity });
  lines.on('line', (line) => {
    try {
      post({ type: 'message', key, message: JSON.parse(line) });
    } catch {
      // Not JSON-RPC: a dependency printed to stdout.
    }
  });
  worker.stderr.resume();
  worker.on('error', (err) => {
    failure = err instanceof Error ? err.message : String(err);
  });
  worker.on('exit', (code) => {
    if (workers.get(key) === worker) workers.delete(key);
    post({ type: 'closed', key, error: failure || `exit code ${code}` });
  });
}

process.on('message', (msg) => {
  if (msg?.type === 'open') open(msg.key, msg.script, msg.env);
  else if (msg?.type === 'send') workers.get(msg.key)?.stdin.write(`${JSON.stringify(msg.message)}\n`);
  else if (msg?.type === 'drop') workers.get(msg.key)?.stdin.end();
});

// Closing stdin lets every server run its own exit cleanup (computer use stops its PowerShell helper).
process.on('disconnect', () => {
  for (const worker of workers.values()) worker.stdin.end();
  setInterval(() => workers.size === 0 && process.exit(0), 50);
  setTimeout(() => process.exit(0), 2000);
});
