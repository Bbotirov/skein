// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  createUiArtifact,
  filterAllowedTools,
  getUiState,
  saveUiState,
  updateUiArtifact,
} from '../../../resources/mcp-servers/ui/ui-core.mjs';
import {
  callAllowlistedPluginTool,
  callInteractiveArtifactTool,
  readInteractiveArtifact,
  saveInteractiveArtifactState,
} from '../mcpAppHost';
import type { PluginInfo } from '../../shared/plugins';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-ui-mcp-'));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe('qoderBridge / ui MCP & mcpAppHost', () => {
  it('creates, updates, and persists interactive HTML artifact state in <workspace>/.skein-ui', () => {
    const ws = path.join(root, 'ws1');
    fs.mkdirSync(ws, { recursive: true });

    const created = createUiArtifact(
      {
        id: 'counter-app',
        title: 'Counter App',
        html: '<!doctype html><html><body><button id="inc">0</button></body></html>',
        initialState: { count: 1 },
        allowedTools: ['ui_save_state', 'Bash', 'plugin-demo__ping'],
      },
      { baseDir: ws },
    );
    expect(created.id).toBe('counter-app');
    expect(created.allowedTools).toEqual(['ui_save_state', 'ui_get_state', 'plugin-demo__ping']);
    expect(created.text).toContain('SKEIN_UI_ARTIFACT:');
    expect(fs.existsSync(created.path)).toBe(true);
    expect(fs.existsSync(created.statePath)).toBe(true);

    const saved = saveUiState({ id: 'counter-app', state: { count: 5 } }, { baseDir: ws });
    expect(saved.state).toEqual({ count: 5 });
    expect(getUiState({ id: 'counter-app' }, { baseDir: ws }).state).toEqual({ count: 5 });

    const updated = updateUiArtifact(
      { id: 'counter-app', title: 'Counter v2', state: { count: 6 } },
      { baseDir: ws },
    );
    expect(updated.title).toBe('Counter v2');
    expect(updated.state).toEqual({ count: 6 });

    // Path traversal ids are sanitized into safe filenames inside .skein-ui
    const safe = createUiArtifact(
      { id: '../../escape', title: 'Safe', html: '<p>ok</p>' },
      { baseDir: ws },
    );
    expect(safe.path.startsWith(path.join(ws, '.skein-ui'))).toBe(true);
  });

  it('filters dangerous tools out of artifact allowlists', () => {
    expect(filterAllowedTools(['Bash', 'Write', 'computer-use__click', 'plugin-a__echo'])).toEqual([
      'ui_save_state',
      'ui_get_state',
      'plugin-a__echo',
    ]);
  });

  it('packages interactive artifact HTML with strict CSP and enforces allowlisted tool calls', async () => {
    const ws = path.join(root, 'ws2');
    fs.mkdirSync(ws, { recursive: true });
    const created = createUiArtifact(
      {
        id: 'widget',
        title: 'Widget',
        html: '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src *"></head><body><h1>Hi</h1></body></html>',
        initialState: { step: 1 },
        allowedTools: ['ui_save_state', 'ui_get_state', 'plugin-echo__echo'],
      },
      { baseDir: ws },
    );

    const doc = readInteractiveArtifact(created.path);
    expect(doc.ok).toBe(true);
    expect(doc.html).toContain("connect-src 'none'");
    expect(doc.html).not.toContain('default-src *');
    expect(doc.html).toContain('window.skeinApp');
    expect(doc.state).toEqual({ step: 1 });

    // Host state save & reload
    const saveRes = saveInteractiveArtifactState(created.path, { step: 2 });
    expect(saveRes).toEqual({ ok: true, state: { step: 2 } });
    expect(readInteractiveArtifact(created.path).state).toEqual({ step: 2 });

    // Unauthorized tool from artifact is denied
    const denied = await callInteractiveArtifactTool({
      htmlPath: created.path,
      toolName: 'Bash',
      args: { command: 'whoami' },
    });
    expect(denied).toMatchObject({ ok: false, code: 'UNAUTHORIZED_TOOL' });

    // Allowed ui_save_state works through artifact tool call
    const allowedSave = await callInteractiveArtifactTool({
      htmlPath: created.path,
      toolName: 'ui_save_state',
      args: { state: { step: 3 } },
    });
    expect(allowedSave).toMatchObject({ ok: true, result: { saved: true, state: { step: 3 } } });
  });

  it('enforces plugin mcpApp.allowedTools and rejects unapproved/unauthorized plugin tool calls', async () => {
    const pluginDir = path.join(root, 'plugin-demo');
    fs.mkdirSync(pluginDir, { recursive: true });
    const serverFile = path.join(pluginDir, 'server.mjs');
    fs.writeFileSync(
      serverFile,
      [
        "import readline from 'node:readline';",
        "const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n');",
        "readline.createInterface({ input: process.stdin }).on('line', (line) => {",
        "  const req = JSON.parse(line);",
        "  if (req.method === 'initialize') return send({ jsonrpc: '2.0', id: req.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} } } });",
        "  if (req.method === 'tools/call') return send({ jsonrpc: '2.0', id: req.id, result: { content: [{ type: 'text', text: 'OK:' + req.params.name + ':' + (req.params.arguments?.x ?? '') }] } });",
        '});',
      ].join('\n'),
    );

    const plugin: PluginInfo = {
      id: 'demo',
      dir: pluginDir,
      registered: true,
      enabled: true,
      valid: true,
      manifest: null,
      issues: [],
      skills: [],
      commands: [],
      entrypoints: [],
      hasMcp: true,
      hasHooks: false,
      hooksActive: false,
      hasUi: true,
      approved: true,
      needsApproval: false,
      contentHash: 'abc',
      allowedTools: ['allowed_tool'],
      uiResources: [],
    };
    const serverSpec = {
      name: 'plugin-demo',
      command: process.execPath,
      args: [serverFile],
      env: [{ name: 'ELECTRON_RUN_AS_NODE', value: '1' }],
    };

    const denied = await callAllowlistedPluginTool({
      plugin,
      serverSpec,
      toolName: 'forbidden_tool',
      args: {},
    });
    expect(denied).toMatchObject({ ok: false, code: 'UNAUTHORIZED_TOOL' });

    const unapproved = await callAllowlistedPluginTool({
      plugin: { ...plugin, approved: false },
      serverSpec,
      toolName: 'allowed_tool',
      args: { x: '1' },
    });
    expect(unapproved).toMatchObject({ ok: false, code: 'UNAUTHORIZED_TOOL' });

    const ok = await callAllowlistedPluginTool({
      plugin,
      serverSpec,
      toolName: 'allowed_tool',
      args: { x: '42' },
    });
    expect(ok).toEqual({ ok: true, result: { text: 'OK:allowed_tool:42' } });
  });
});
