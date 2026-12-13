// S25-K: background commands for the agent (dev servers, watchers, long builds) that must not block
// a turn or hit the tool timeout. Each process gets a record + log file under SKEIN_BG_DIR; Skein's
// Process manager reads them (real PID, live log, kill of the whole tree).
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { runStdioMcpServer } from './mcp-stdio.mjs';

const DIR = process.env.SKEIN_BG_DIR || path.join(process.cwd(), '.skein-bg');
const WORKSPACE = process.env.SKEIN_WORKSPACE || process.cwd();
const SESSION_HINT = process.env.SKEIN_SESSION_CWD || WORKSPACE;
const MAX_TAIL = 8000;
fs.mkdirSync(DIR, { recursive: true });

const children = new Map();

function recordPath(id) {
  return path.join(DIR, `${id}.json`);
}

function writeRecord(rec) {
  const file = recordPath(rec.id);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(rec, null, 2), 'utf8');
  try {
    fs.renameSync(tmp, file);
  } catch {
    fs.writeFileSync(file, JSON.stringify(rec, null, 2), 'utf8');
    fs.rmSync(tmp, { force: true });
  }
}

function readRecord(id) {
  try {
    return JSON.parse(fs.readFileSync(recordPath(id), 'utf8'));
  } catch {
    return null;
  }
}

function tail(file, max = MAX_TAIL) {
  try {
    const st = fs.statSync(file);
    const fd = fs.openSync(file, 'r');
    const len = Math.min(st.size, max);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, st.size - len);
    fs.closeSync(fd);
    const text = buf.toString('utf8');
    return st.size > max ? `…${text}` : text;
  } catch {
    return '';
  }
}

function killTree(pid) {
  if (!pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/t', '/f'], { windowsHide: true, timeout: 5000 });
  else {
    try {
      process.kill(-pid, 'SIGTERM');
    } catch {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {
        // already gone
      }
    }
  }
}

function start({ command, cwd }) {
  const cmd = String(command ?? '').trim();
  if (!cmd) throw new Error('command is required');
  const workDir = cwd ? path.resolve(WORKSPACE, String(cwd)) : WORKSPACE;
  if (!fs.existsSync(workDir)) throw new Error(`cwd does not exist: ${workDir}`);
  const id = `bg-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  const logFile = path.join(DIR, `${id}.log`);
  const out = fs.openSync(logFile, 'a');
  const shell = process.platform === 'win32' ? 'cmd.exe' : '/bin/sh';
  const args = process.platform === 'win32' ? ['/d', '/s', '/c', `"${cmd}"`] : ['-c', cmd];
  const child = spawn(shell, args, {
    cwd: workDir,
    stdio: ['ignore', out, out],
    windowsHide: true,
    detached: process.platform !== 'win32',
    windowsVerbatimArguments: process.platform === 'win32',
  });
  fs.closeSync(out);
  const rec = {
    id,
    pid: child.pid ?? null,
    command: cmd,
    cwd: workDir,
    sessionCwd: SESSION_HINT,
    status: 'running',
    exitCode: null,
    startedAt: new Date().toISOString(),
    log: logFile,
  };
  writeRecord(rec);
  children.set(id, child);
  child.on('exit', (code) => {
    children.delete(id);
    const cur = readRecord(id) ?? rec;
    if (cur.status === 'running') {
      cur.status = code === 0 ? 'done' : 'failed';
    }
    cur.exitCode = code;
    cur.endedAt = new Date().toISOString();
    writeRecord(cur);
  });
  child.on('error', (err) => {
    const cur = readRecord(id) ?? rec;
    cur.status = 'failed';
    cur.endedAt = new Date().toISOString();
    fs.appendFileSync(logFile, `\n[spawn error] ${err.message}\n`);
    writeRecord(cur);
  });
  return rec;
}

function listRecords() {
  return fs
    .readdirSync(DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => readRecord(f.slice(0, -5)))
    .filter(Boolean)
    .sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
}

process.on('exit', () => {
  for (const [id, child] of children) {
    killTree(child.pid);
    const cur = readRecord(id);
    if (cur && cur.status === 'running') {
      cur.status = 'cancelled';
      cur.endedAt = new Date().toISOString();
      writeRecord(cur);
    }
  }
});

runStdioMcpServer({
  name: 'bg-process',
  tools: [
    {
      name: 'bg_start',
      description:
        'Start a long-running shell command in the background (dev server, watcher, long build) and return at once with its id. Use this instead of the shell tool when the command does not finish on its own or may take longer than the tool timeout. Read its output later with bg_output.',
      inputSchema: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Shell command line (cmd.exe on Windows, /bin/sh elsewhere)' },
          cwd: { type: 'string', description: 'Working directory, relative to the workspace (default: workspace root)' },
        },
        required: ['command'],
      },
    },
    {
      name: 'bg_output',
      description: 'Status and the last part of the output of a background process started with bg_start.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' }, maxChars: { type: 'number', description: 'Tail size (default 8000)' } },
        required: ['id'],
      },
    },
    {
      name: 'bg_stop',
      description: 'Stop a background process and everything it started.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    },
    {
      name: 'bg_list',
      description: 'List background processes with status, PID and command.',
      inputSchema: { type: 'object', properties: {} },
    },
  ],
  handlers: {
    bg_start: async (args) => {
      const rec = start(args);
      await new Promise((r) => setTimeout(r, 400));
      const now = readRecord(rec.id) ?? rec;
      return `Started ${rec.id} (pid ${rec.pid}) in ${rec.cwd}; status ${now.status}.\n${tail(rec.log, 2000)}`.trim();
    },
    bg_output: async ({ id, maxChars }) => {
      const rec = readRecord(String(id));
      if (!rec) throw new Error(`No background process ${id}`);
      const exit = rec.exitCode === null ? '' : `, exit code ${rec.exitCode}`;
      return `${rec.id} · ${rec.status}${exit} · pid ${rec.pid}\n$ ${rec.command}\n${tail(rec.log, Number(maxChars) > 0 ? Number(maxChars) : MAX_TAIL)}`;
    },
    bg_stop: async ({ id }) => {
      const rec = readRecord(String(id));
      if (!rec) throw new Error(`No background process ${id}`);
      if (rec.status !== 'running') return `${rec.id} is not running (${rec.status}).`;
      rec.status = 'cancelled';
      writeRecord(rec);
      killTree(rec.pid);
      return `Stopped ${rec.id} (pid ${rec.pid}).`;
    },
    bg_list: async () => {
      const all = listRecords();
      if (all.length === 0) return 'No background processes.';
      return all.map((r) => `${r.id} · ${r.status} · pid ${r.pid} · ${r.command}`).join('\n');
    },
  },
});
