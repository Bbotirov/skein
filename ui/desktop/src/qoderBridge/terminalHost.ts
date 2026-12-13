import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { TerminalInfo, TerminalShellProfile } from '../shared/workspaceTools';

interface PtyLike {
  pid: number;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
  onData(cb: (data: string) => void): void;
  onExit(cb: (code: number) => void): void;
}

interface NodePtyModule {
  spawn(
    file: string,
    args: string[],
    opts: { name?: string; cols: number; rows: number; cwd: string; env: Record<string, string>; useConpty?: boolean },
  ): {
    pid: number;
    write(d: string): void;
    resize(c: number, r: number): void;
    kill(): void;
    onData(cb: (d: string) => void): unknown;
    onExit(cb: (e: { exitCode: number }) => void): unknown;
  };
}

/** Scrollback kept per terminal so a re-mounted panel shows the earlier output. */
const SCROLLBACK_CHARS = 200_000;

let nodePty: NodePtyModule | null | undefined;

function loadNodePty(): NodePtyModule | null {
  if (nodePty !== undefined) return nodePty;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
    nodePty = require('node-pty') as NodePtyModule;
  } catch (err) {
    console.warn('[terminal] node-pty unavailable, using the limited pipe terminal:', err);
    nodePty = null;
  }
  return nodePty;
}

export function resolveShellProfile(
  profile: TerminalShellProfile = 'default',
  platform: NodeJS.Platform = process.platform,
): { file: string; args: string[]; profile: TerminalShellProfile } {
  if (platform === 'win32') {
    if (profile === 'cmd') {
      return { file: 'cmd.exe', args: ['/Q'], profile: 'cmd' };
    }
    if (profile === 'bash') {
      const candidates = [
        'C:\\Program Files\\Git\\bin\\bash.exe',
        'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
      ];
      const gitBash = candidates.find((p) => fs.existsSync(p));
      if (gitBash) return { file: gitBash, args: ['--login'], profile: 'bash' };
    }
    return {
      file: 'powershell.exe',
      args: ['-NoLogo'],
      profile: profile === 'default' ? 'powershell' : profile,
    };
  }
  if (profile === 'bash') {
    return { file: '/bin/bash', args: ['-l'], profile: 'bash' };
  }
  return { file: process.env.SHELL || '/bin/bash', args: ['-l'], profile };
}

export function defaultShell(): { file: string; args: string[] } {
  const resolved = resolveShellProfile('default');
  return { file: resolved.file, args: resolved.args };
}

/** Kills the whole process tree (`taskkill /T` on Windows) so shells leave no orphans behind. */
export function killProcessTree(pid: number): void {
  if (!pid || pid <= 0) return;
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 8000 });
    } catch {
      // already gone
    }
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // already gone
    }
  }
}

function sanitizedEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v !== 'string') continue;
    if (k === 'ELECTRON_RUN_AS_NODE' || k.startsWith('QODER_E2E') || k === 'GOOSE_PATH_ROOT') continue;
    env[k] = v;
  }
  env.TERM_PROGRAM = 'Skein';
  return env;
}

function spawnPipe(file: string, args: string[], cwd: string, env: Record<string, string>): PtyLike {
  const child: ChildProcessWithoutNullStreams = spawn(file, args, { cwd, env, windowsHide: true, stdio: 'pipe' });
  const dataCbs: Array<(d: string) => void> = [];
  const emit = (d: Buffer) => {
    const text = d.toString('utf8').replace(/\r?\n/g, '\r\n');
    for (const cb of dataCbs) cb(text);
  };
  child.stdout.on('data', emit);
  child.stderr.on('data', emit);
  return {
    pid: child.pid ?? 0,
    write: (data) => {
      const normalized = data.replace(/\r/g, '\n');
      for (const cb of dataCbs) cb(data.replace(/\r/g, '\r\n'));
      child.stdin.write(normalized);
    },
    resize: () => undefined,
    kill: () => killProcessTree(child.pid ?? 0),
    onData: (cb) => dataCbs.push(cb),
    onExit: (cb) => child.on('exit', (code) => cb(code ?? 0)),
  };
}

interface TerminalRecord {
  info: TerminalInfo;
  proc: PtyLike;
  buffer: string;
  seq: number;
  exited: boolean;
}

export interface TerminalHostOptions {
  onData: (id: string, data: string, seq: number) => void;
  onExit: (id: string, exitCode: number) => void;
  /** Injected for tests. */
  ptyModule?: NodePtyModule | null;
}

export class TerminalHost {
  private terms = new Map<string, TerminalRecord>();
  private counter = 0;

  constructor(private readonly opts: TerminalHostOptions) {}

  public isPtyAvailable(): boolean {
    return (this.opts.ptyModule !== undefined ? this.opts.ptyModule : loadNodePty()) !== null;
  }

  public create(cwd: string, cols: number, rows: number, profile: TerminalShellProfile = 'default'): TerminalInfo {
    const safeCwd = cwd && fs.existsSync(cwd) && fs.statSync(cwd).isDirectory() ? cwd : process.cwd();
    const resolved = resolveShellProfile(profile);
    const { file, args } = resolved;
    const env = sanitizedEnv();
    const ptyMod = this.opts.ptyModule !== undefined ? this.opts.ptyModule : loadNodePty();
    let proc: PtyLike;
    if (ptyMod) {
      const p = ptyMod.spawn(file, args, {
        name: 'xterm-256color',
        cols: Math.max(10, Math.floor(cols) || 80),
        rows: Math.max(4, Math.floor(rows) || 24),
        cwd: safeCwd,
        env,
      });
      proc = {
        pid: p.pid,
        write: (d) => p.write(d),
        resize: (c, r) => p.resize(Math.max(10, Math.floor(c)), Math.max(4, Math.floor(r))),
        kill: () => {
          killProcessTree(p.pid);
          try {
            p.kill();
          } catch {
            // pty already closed by the tree kill
          }
        },
        onData: (cb) => void p.onData(cb),
        onExit: (cb) => void p.onExit((e) => cb(e.exitCode)),
      };
    } else {
      proc = spawnPipe(file, args.filter((a) => a !== '-l' && a !== '--login'), safeCwd, env);
    }
    this.counter += 1;
    const id = `term-${Date.now().toString(36)}-${this.counter}`;
    const info: TerminalInfo = {
      id,
      pid: proc.pid,
      cwd: safeCwd,
      shell: path.basename(file),
      title: path.basename(safeCwd) || safeCwd,
      pty: Boolean(ptyMod),
      profile: resolved.profile,
    };
    const rec: TerminalRecord = { info, proc, buffer: '', seq: 0, exited: false };
    this.terms.set(id, rec);
    proc.onData((data) => {
      rec.buffer = (rec.buffer + data).slice(-SCROLLBACK_CHARS);
      rec.seq += 1;
      this.opts.onData(id, data, rec.seq);
    });
    proc.onExit((code) => {
      rec.exited = true;
      this.terms.delete(id);
      this.opts.onExit(id, code);
    });
    return info;
  }

  public list(): TerminalInfo[] {
    return [...this.terms.values()].map((r) => r.info);
  }

  /** Output so far and the sequence number of its last chunk; live events with a higher seq follow it. */
  public scrollback(id: string): { text: string; seq: number } {
    const rec = this.terms.get(id);
    return { text: rec?.buffer ?? '', seq: rec?.seq ?? 0 };
  }

  public write(id: string, data: string): boolean {
    const rec = this.terms.get(id);
    if (!rec || typeof data !== 'string') return false;
    rec.proc.write(data);
    return true;
  }

  public resize(id: string, cols: number, rows: number): boolean {
    const rec = this.terms.get(id);
    if (!rec) return false;
    try {
      rec.proc.resize(cols, rows);
      return true;
    } catch {
      return false;
    }
  }

  public kill(id: string): boolean {
    const rec = this.terms.get(id);
    if (!rec) return false;
    this.terms.delete(id);
    rec.proc.kill();
    return true;
  }

  public killAll(): void {
    for (const id of [...this.terms.keys()]) this.kill(id);
  }
}
