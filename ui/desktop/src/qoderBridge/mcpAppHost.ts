import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  MCP_APP_MAX_MESSAGE_BYTES,
  MCP_APP_MAX_STATE_BYTES,
  buildBridgeBootstrapScript,
  clampTimeout,
  isToolAllowed,
  measureJsonBytes,
  type McpAppErrorCode,
} from '../shared/mcpAppBridge';
import type { PluginInfo } from '../shared/plugins';
import type { PluginStdioServer } from './pluginsHost';

export interface McpAppToolCallResult {
  ok: boolean;
  result?: unknown;
  code?: McpAppErrorCode;
  error?: string;
}

export interface InteractiveArtifactReadResult {
  ok: boolean;
  id?: string;
  title?: string;
  html?: string;
  state?: unknown;
  allowedTools?: string[];
  error?: string;
}

export interface InteractiveArtifactStateResult {
  ok: boolean;
  state?: unknown;
  code?: McpAppErrorCode;
  error?: string;
}

const MAX_ARTIFACT_HTML_BYTES = 512 * 1024;
const SANDBOX_CSP_META =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; connect-src \'none\'; form-action \'none\';" />';

export function invokeStdioMcpTool(
  command: string,
  args: string[],
  env: Record<string, string>,
  toolName: string,
  toolArgs: Record<string, unknown>,
  timeoutMs: number,
): Promise<{ text: string; isError: boolean; timedOut?: boolean }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      env: { ...process.env, ...env },
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    let buf = '';
    let settled = false;
    const finish = (text: string, isError: boolean, timedOut = false): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.stdin?.end();
      } catch {
        // ignore
      }
      try {
        child.kill();
      } catch {
        // ignore
      }
      resolve({ text, isError, timedOut });
    };
    const timer = setTimeout(() => finish(`Tool call timed out after ${timeoutMs} ms`, true, true), timeoutMs);
    child.on('error', (err) => finish(err.message, true));
    child.on('exit', (code) => {
      if (!settled) finish(`MCP process exited early with code ${code ?? 'unknown'}`, true);
    });
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      buf += chunk;
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const msg = JSON.parse(line) as {
            id?: number;
            result?: { content?: Array<{ text?: string }>; isError?: boolean };
            error?: { message?: string };
          };
          if (msg.id === 1) {
            child.stdin?.write(
              `${JSON.stringify({
                jsonrpc: '2.0',
                id: 2,
                method: 'tools/call',
                params: { name: toolName, arguments: toolArgs },
              })}\n`,
            );
          } else if (msg.id === 2) {
            const text =
              msg.error?.message ??
              (msg.result?.content ?? []).map((c) => c.text ?? '').join('\n');
            finish(text, Boolean(msg.error || msg.result?.isError));
          }
        } catch {
          // ignore non-JSON lines
        }
      }
    });
    child.stdin?.write(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'skein-mcp-app', version: '1.0' } },
      })}\n`,
    );
  });
}

export async function callAllowlistedPluginTool(opts: {
  plugin: PluginInfo | undefined;
  serverSpec: PluginStdioServer | undefined;
  toolName: string;
  args: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<McpAppToolCallResult> {
  const { plugin, serverSpec, toolName, args } = opts;
  if (!plugin || !plugin.enabled || !plugin.valid || !plugin.approved) {
    return { ok: false, code: 'UNAUTHORIZED_TOOL', error: 'Plugin is not active and approved.' };
  }
  if (!isToolAllowed(toolName, plugin.allowedTools)) {
    return {
      ok: false,
      code: 'UNAUTHORIZED_TOOL',
      error: `Tool "${toolName}" is not allowlisted by plugin "${plugin.id}".`,
    };
  }
  if (!serverSpec) {
    return { ok: false, code: 'EXECUTION_ERROR', error: `Plugin "${plugin.id}" has no active MCP server.` };
  }
  if (measureJsonBytes(args) > MCP_APP_MAX_MESSAGE_BYTES) {
    return { ok: false, code: 'PAYLOAD_TOO_LARGE', error: 'Tool arguments exceed message size limit.' };
  }

  const envMap: Record<string, string> = {};
  for (const e of serverSpec.env) envMap[e.name] = e.value;

  const waitMs = clampTimeout(opts.timeoutMs);
  const res = await invokeStdioMcpTool(serverSpec.command, serverSpec.args, envMap, toolName, args, waitMs);
  if (res.timedOut) {
    return { ok: false, code: 'TIMEOUT', error: res.text };
  }
  if (res.isError) {
    return { ok: false, code: 'EXECUTION_ERROR', error: res.text || 'Tool call failed.' };
  }
  const payload = { text: res.text };
  if (measureJsonBytes(payload) > MCP_APP_MAX_MESSAGE_BYTES) {
    return { ok: false, code: 'PAYLOAD_TOO_LARGE', error: 'Tool response exceeds message size limit.' };
  }
  return { ok: true, result: payload };
}

function statePathForHtml(htmlPath: string): string {
  const parsed = path.parse(htmlPath);
  return path.join(parsed.dir, `${parsed.name}.state.json`);
}

function readSidecarRecord(htmlPath: string): {
  id: string;
  title: string;
  state: unknown;
  allowedTools: string[];
} {
  const parsed = path.parse(htmlPath);
  const sp = statePathForHtml(htmlPath);
  if (fs.existsSync(sp)) {
    try {
      const data = JSON.parse(fs.readFileSync(sp, 'utf8')) as {
        id?: unknown;
        title?: unknown;
        state?: unknown;
        allowedTools?: unknown;
      };
      return {
        id: typeof data.id === 'string' && data.id ? data.id : parsed.name,
        title: typeof data.title === 'string' && data.title ? data.title : parsed.name,
        state: data.state ?? {},
        allowedTools: Array.isArray(data.allowedTools)
          ? data.allowedTools.filter((t): t is string => typeof t === 'string')
          : ['ui_save_state', 'ui_get_state'],
      };
    } catch {
      // fall through
    }
  }
  return {
    id: parsed.name,
    title: parsed.name,
    state: {},
    allowedTools: ['ui_save_state', 'ui_get_state'],
  };
}

export function packageSandboxedHtmlDocument(rawHtml: string): string {
  let html = rawHtml.replace(/<meta[^>]*http-equiv\s*=\s*["']?Content-Security-Policy["']?[^>]*>/gi, '');
  const bootstrap = buildBridgeBootstrapScript();
  if (/<head[^>]*>/i.test(html)) {
    html = html.replace(/<head([^>]*)>/i, `<head$1>\n  ${SANDBOX_CSP_META}\n  ${bootstrap}`);
  } else if (/<html[^>]*>/i.test(html)) {
    html = html.replace(/<html([^>]*)>/i, `<html$1><head>${SANDBOX_CSP_META}\n${bootstrap}</head>`);
  } else {
    html = `<!doctype html><html><head>${SANDBOX_CSP_META}\n${bootstrap}</head><body>${html}</body></html>`;
  }
  return html;
}

export function readInteractiveArtifact(htmlPath: string): InteractiveArtifactReadResult {
  if (!fs.existsSync(htmlPath)) {
    return { ok: false, error: `Interactive artifact not found: ${htmlPath}` };
  }
  const st = fs.statSync(htmlPath);
  if (!st.isFile() || st.size > MAX_ARTIFACT_HTML_BYTES) {
    return { ok: false, error: `Interactive artifact exceeds ${MAX_ARTIFACT_HTML_BYTES} bytes.` };
  }
  const rawHtml = fs.readFileSync(htmlPath, 'utf8');
  const sidecar = readSidecarRecord(htmlPath);
  return {
    ok: true,
    id: sidecar.id,
    title: sidecar.title,
    html: packageSandboxedHtmlDocument(rawHtml),
    state: sidecar.state,
    allowedTools: sidecar.allowedTools,
  };
}

export function saveInteractiveArtifactState(htmlPath: string, state: unknown): InteractiveArtifactStateResult {
  if (measureJsonBytes(state) > MCP_APP_MAX_STATE_BYTES) {
    return { ok: false, code: 'PAYLOAD_TOO_LARGE', error: `State exceeds ${MCP_APP_MAX_STATE_BYTES} bytes.` };
  }
  const sidecar = readSidecarRecord(htmlPath);
  const sp = statePathForHtml(htmlPath);
  const next = {
    id: sidecar.id,
    title: sidecar.title,
    htmlPath,
    state: state ?? {},
    allowedTools: sidecar.allowedTools,
    updatedAt: new Date().toISOString(),
  };
  const tmp = `${sp}.${crypto.randomUUID().slice(0, 8)}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, sp);
  return { ok: true, state: next.state };
}

export async function callInteractiveArtifactTool(opts: {
  htmlPath: string;
  toolName: string;
  args: Record<string, unknown>;
  invokePluginTool?: (pluginId: string, toolName: string, args: Record<string, unknown>) => Promise<McpAppToolCallResult>;
}): Promise<McpAppToolCallResult> {
  const sidecar = readSidecarRecord(opts.htmlPath);
  if (!isToolAllowed(opts.toolName, sidecar.allowedTools)) {
    return {
      ok: false,
      code: 'UNAUTHORIZED_TOOL',
      error: `Tool "${opts.toolName}" is not allowlisted for this artifact.`,
    };
  }
  if (opts.toolName === 'ui_save_state') {
    const saved = saveInteractiveArtifactState(opts.htmlPath, opts.args?.state);
    return saved.ok
      ? { ok: true, result: { saved: true, state: saved.state } }
      : { ok: false, code: saved.code ?? 'EXECUTION_ERROR', error: saved.error };
  }
  if (opts.toolName === 'ui_get_state') {
    return { ok: true, result: { state: sidecar.state } };
  }
  const m = /^plugin-([a-z0-9-]+)__(.+)$/.exec(opts.toolName);
  if (m && opts.invokePluginTool) {
    return opts.invokePluginTool(m[1], m[2], opts.args);
  }
  return {
    ok: false,
    code: 'UNAUTHORIZED_TOOL',
    error: `Tool "${opts.toolName}" cannot be invoked from an interactive artifact.`,
  };
}
