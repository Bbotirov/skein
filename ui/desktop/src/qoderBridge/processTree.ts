import { execFile, spawnSync } from 'node:child_process';

export interface OsProcess {
  pid: number;
  ppid: number;
  name: string;
  /** ms since epoch; 0 when the OS did not report it. */
  createdAt: number;
}

/** Shells goose's developer tool runs commands in (direct children of goose serve). */
const SHELL_NAMES = /^(cmd|powershell|pwsh|bash|sh|zsh|wsl)(\.exe)?$/i;

function parseCimDate(v: unknown): number {
  if (typeof v !== 'string') return 0;
  const ms = /\/Date\((\d+)\)\//.exec(v);
  if (ms) return Number(ms[1]);
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : 0;
}

/** Parses `Get-CimInstance Win32_Process | ConvertTo-Json` output. */
export function parseCimProcessList(json: string): OsProcess[] {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return [];
  }
  const rows = Array.isArray(data) ? data : data ? [data] : [];
  const out: OsProcess[] = [];
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const pid = Number(o.ProcessId);
    const ppid = Number(o.ParentProcessId);
    if (!Number.isFinite(pid) || !Number.isFinite(ppid)) continue;
    out.push({ pid, ppid, name: String(o.Name ?? ''), createdAt: parseCimDate(o.CreationDate) });
  }
  return out;
}

/** One snapshot of the process table (Windows: CIM via PowerShell, ~0.5–1 s; elsewhere: ps). */
export function listOsProcesses(timeoutMs = 8000): Promise<OsProcess[]> {
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      execFile(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CreationDate | ConvertTo-Json -Compress',
        ],
        { windowsHide: true, timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 },
        (err, stdout) => resolve(err ? [] : parseCimProcessList(stdout)),
      );
      return;
    }
    execFile('ps', ['-eo', 'pid=,ppid=,comm='], { timeout: timeoutMs }, (err, stdout) => {
      if (err) return resolve([]);
      resolve(
        stdout
          .split('\n')
          .map((l) => l.trim().split(/\s+/))
          .filter((p) => p.length >= 3)
          .map(([pid, ppid, ...name]) => ({ pid: Number(pid), ppid: Number(ppid), name: name.join(' '), createdAt: 0 })),
      );
    });
  });
}

/**
 * The shell goose started for a tool call: a direct child of goose serve with a shell name, created
 * at/after the tool started (1.5 s slack), newest first. MCP servers started with the session are
 * older and are not shells, so they never match.
 */
export function findToolShell(all: OsProcess[], goosePid: number, startedAtMs: number, exclude: ReadonlySet<number>): number | null {
  const candidates = all
    .filter((p) => p.ppid === goosePid && SHELL_NAMES.test(p.name) && !exclude.has(p.pid))
    .filter((p) => p.createdAt === 0 || p.createdAt >= startedAtMs - 1500)
    .sort((a, b) => b.createdAt - a.createdAt);
  return candidates[0]?.pid ?? null;
}

/** Kills a process and its descendants. Returns false when the OS refused. */
export function killProcessTree(pid: number): boolean {
  if (!pid || pid === process.pid) return false;
  if (process.platform === 'win32') {
    const r = spawnSync('taskkill', ['/pid', String(pid), '/t', '/f'], { windowsHide: true, timeout: 8000 });
    return r.status === 0;
  }
  try {
    process.kill(pid, 'SIGKILL');
    return true;
  } catch {
    return false;
  }
}
