import { spawn, execFile } from 'node:child_process';
import type { McpHealth } from '../shared/mcp';

export type McpProbeTarget =
  | { type: 'stdio'; command: string; args: string[]; env: Record<string, string>; cwd?: string }
  | { type: 'http'; url: string; headers: Record<string, string> }
  | { type: 'sse'; url: string; headers: Record<string, string> };

const PROTOCOL_VERSION = '2025-06-18';
const CLIENT_INFO = { name: 'skein-health-check', version: '1' };

function initializeRequest(id: number) {
  return { jsonrpc: '2.0', id, method: 'initialize', params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT_INFO } };
}

function result(ok: boolean, started: number, extra: Partial<McpHealth> = {}): McpHealth {
  return { ok, source: 'probe', latencyMs: Date.now() - started, checkedAt: new Date().toISOString(), ...extra };
}

function killTree(pid: number | undefined): void {
  if (!pid) return;
  if (process.platform === 'win32') {
    execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => undefined);
  } else {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // already gone
    }
  }
}

/** Runs the MCP handshake (initialize → tools/list) against a stdio server and stops it again. */
export function probeStdio(target: Extract<McpProbeTarget, { type: 'stdio' }>, timeoutMs: number): Promise<McpHealth> {
  const started = Date.now();
  return new Promise((resolve) => {
    let settled = false;
    let stderr = '';
    let buffer = '';
    let serverName: string | undefined;
    // Windows resolves npx/uvx shims only through the shell; a bare `node`/`.exe` path works either way.
    const needsShell = process.platform === 'win32' && !/\.(exe|com)$/i.test(target.command) && !/^node$/i.test(target.command);
    const child = spawn(target.command, target.args, {
      cwd: target.cwd,
      env: { ...process.env, ...target.env },
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: needsShell,
      windowsHide: true,
    });
    const finish = (health: McpHealth) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      killTree(child.pid);
      resolve(health);
    };
    const timer = setTimeout(() => {
      const tail = stderr.trim().split(/\r?\n/).slice(-1)[0];
      finish(result(false, started, { error: `No MCP handshake within ${Math.round(timeoutMs / 1000)} s${tail ? `: ${tail}` : ''}` }));
    }, timeoutMs);
    const send = (msg: unknown) => {
      try {
        child.stdin?.write(`${JSON.stringify(msg)}\n`);
      } catch {
        // the exit handler reports the failure
      }
    };
    child.on('error', (err) => finish(result(false, started, { error: err.message })));
    child.on('exit', (code) => {
      const tail = stderr.trim().split(/\r?\n/).slice(-2).join(' ').slice(0, 300);
      finish(result(false, started, { error: `Server exited with code ${code ?? 'null'} before the handshake${tail ? `: ${tail}` : ''}` }));
    });
    child.stderr?.on('data', (d: Buffer) => {
      stderr = (stderr + d.toString('utf8')).slice(-4000);
    });
    child.stdout?.on('data', (d: Buffer) => {
      buffer += d.toString('utf8');
      let nl = buffer.indexOf('\n');
      while (nl >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        nl = buffer.indexOf('\n');
        if (!line.startsWith('{')) continue;
        let msg: { id?: number; result?: Record<string, unknown>; error?: { message?: string } };
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg.id === 1) {
          if (msg.error) return finish(result(false, started, { error: msg.error.message ?? 'initialize failed' }));
          serverName = (msg.result?.serverInfo as { name?: string } | undefined)?.name;
          send({ jsonrpc: '2.0', method: 'notifications/initialized' });
          send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
        } else if (msg.id === 2) {
          const tools = Array.isArray(msg.result?.tools) ? (msg.result?.tools as unknown[]).length : undefined;
          return finish(result(true, started, { toolCount: tools, serverName }));
        }
      }
    });
    send(initializeRequest(1));
  });
}

async function readJsonRpc(res: Response): Promise<{ result?: Record<string, unknown>; error?: { message?: string } } | null> {
  const type = res.headers.get('content-type') ?? '';
  const body = await res.text();
  const raw = type.includes('text/event-stream')
    ? body
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim())
        .find((l) => l.startsWith('{'))
    : body;
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Streamable HTTP: POST initialize, then tools/list on the same MCP session. */
export async function probeHttp(target: Extract<McpProbeTarget, { type: 'http' }>, timeoutMs: number): Promise<McpHealth> {
  const started = Date.now();
  const signal = AbortSignal.timeout(timeoutMs);
  const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...target.headers };
  try {
    const init = await fetch(target.url, { method: 'POST', headers, body: JSON.stringify(initializeRequest(1)), signal });
    if (init.status === 401 || init.status === 403) return result(false, started, { error: `Authorization required (HTTP ${init.status})` });
    if (!init.ok) return result(false, started, { error: `HTTP ${init.status} ${init.statusText}`.trim() });
    const initMsg = await readJsonRpc(init);
    if (!initMsg?.result) return result(false, started, { error: initMsg?.error?.message ?? 'The endpoint did not answer the MCP initialize request' });
    const serverName = (initMsg.result.serverInfo as { name?: string } | undefined)?.name;
    const session = init.headers.get('mcp-session-id');
    const next = { ...headers, ...(session ? { 'mcp-session-id': session } : {}), 'mcp-protocol-version': PROTOCOL_VERSION };
    await fetch(target.url, { method: 'POST', headers: next, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }), signal }).catch(() => undefined);
    const list = await fetch(target.url, { method: 'POST', headers: next, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }), signal });
    const listMsg = list.ok ? await readJsonRpc(list) : null;
    const tools = Array.isArray(listMsg?.result?.tools) ? (listMsg?.result?.tools as unknown[]).length : undefined;
    return result(true, started, { toolCount: tools, serverName });
  } catch (err) {
    const msg = err instanceof Error ? (err.name === 'TimeoutError' ? `No answer within ${Math.round(timeoutMs / 1000)} s` : err.message) : String(err);
    return result(false, started, { error: msg });
  }
}

/** Legacy SSE transport: the stream must open and announce its message endpoint. */
export async function probeSse(target: Extract<McpProbeTarget, { type: 'sse' }>, timeoutMs: number): Promise<McpHealth> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(target.url, { headers: { accept: 'text/event-stream', ...target.headers }, signal: controller.signal });
    if (res.status === 401 || res.status === 403) return result(false, started, { error: `Authorization required (HTTP ${res.status})` });
    if (!res.ok || !res.body) return result(false, started, { error: `HTTP ${res.status} ${res.statusText}`.trim() });
    const reader = res.body.getReader();
    let text = '';
    while (!/event:\s*endpoint/.test(text)) {
      const chunk = await reader.read();
      if (chunk.done) return result(false, started, { error: 'The stream closed before announcing its endpoint' });
      text += new TextDecoder().decode(chunk.value);
    }
    return result(true, started);
  } catch (err) {
    return result(false, started, { error: controller.signal.aborted ? `No endpoint event within ${Math.round(timeoutMs / 1000)} s` : err instanceof Error ? err.message : String(err) });
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

/** The PowerShell UI Automation assemblies the computer-use server loads on every call. */
export function checkUiAutomation(timeoutMs = 15_000): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', 'Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes; [System.Windows.Automation.AutomationElement]::RootElement.Current.ClassName'],
      { windowsHide: true, timeout: timeoutMs },
      (err, stdout, stderr) => {
        if (err) resolve({ ok: false, error: (stderr || err.message).trim().split(/\r?\n/)[0] });
        else resolve({ ok: stdout.trim().length > 0, error: stdout.trim() ? undefined : 'No desktop root element' });
      },
    );
  });
}

export function probeMcpServer(target: McpProbeTarget, timeoutMs = 20_000): Promise<McpHealth> {
  if (target.type === 'stdio') return probeStdio(target, timeoutMs);
  if (target.type === 'http') return probeHttp(target, timeoutMs);
  return probeSse(target, timeoutMs);
}
