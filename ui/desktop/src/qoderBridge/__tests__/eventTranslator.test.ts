import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createTurnStreamState,
  isComputerControlTool,
  mapDecisionToOptionId,
  reconstructMessagesFromReplay,
  translatePermissionRequest,
  translateSessionUpdateToStreamEvents,
} from '../eventTranslator';
import {
  ensureIsolatedGooseProviders,
  setGooseDefaultModelInConfig,
  writeProxiedProviderFile,
} from '../providerConfig';

describe('qoderBridge/eventTranslator', () => {
  it('translates thought, message, tool_call, tool_call_update, and usage_update', () => {
    const state = createTurnStreamState('grp-1');

    const t1 = translateSessionUpdateToStreamEvents(
      'sess-1',
      'run-1',
      'msg-1',
      { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Planning ' } },
      state,
    );
    expect(t1.events.map((e) => e.type)).toEqual(['thinking_start', 'thinking_delta']);

    const t2 = translateSessionUpdateToStreamEvents(
      'sess-1',
      'run-1',
      'msg-1',
      { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'steps' } },
      state,
    );
    expect(t2.events.map((e) => e.type)).toEqual(['thinking_delta']);

    const tc = translateSessionUpdateToStreamEvents(
      'sess-1',
      'run-1',
      'msg-1',
      {
        sessionUpdate: 'tool_call',
        toolCallId: 'tool-1',
        title: 'Write file',
        rawInput: { path: 'hello.txt', content: 'hi' },
        _meta: { goose: { toolCall: { toolName: 'developer__write', extensionName: 'developer' } } },
      },
      state,
    );
    expect(tc.events).toHaveLength(1);
    expect(tc.events[0]).toMatchObject({
      type: 'tool_start',
      groupId: 'grp-1',
      tool: { id: 'tool-1', name: 'Write', summary: 'hello.txt', status: 'running' },
    });
    expect(tc.startedTools[0].isComputerControl).toBe(false);

    const cuStart = translateSessionUpdateToStreamEvents(
      'sess-1',
      'run-1',
      'msg-1',
      {
        sessionUpdate: 'tool_call',
        toolCallId: 'tool-cu',
        title: 'Type text',
        rawInput: {},
        _meta: {
          goose: {
            toolCall: { toolName: 'computer-use__type_text', extensionName: 'computer-use' },
          },
        },
      },
      state,
    );
    expect(cuStart.startedTools[0].isComputerControl).toBe(true);

    const cuEnd = translateSessionUpdateToStreamEvents(
      'sess-1',
      'run-1',
      'msg-1',
      {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'tool-cu',
        status: 'completed',
        content: [{ type: 'text', text: 'Typed 12 chars' }],
      },
      state,
    );
    expect(cuEnd.events[0]).toMatchObject({
      type: 'tool_end',
      toolId: 'tool-cu',
      status: 'done',
      output: 'Typed 12 chars',
    });
    expect(cuEnd.endedTools[0].isComputerControl).toBe(true);

    const msg = translateSessionUpdateToStreamEvents(
      'sess-1',
      'run-1',
      'msg-1',
      { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'All done.' } },
      state,
    );
    expect(msg.events[0]).toMatchObject({ type: 'text_delta', delta: 'All done.' });

    const usage = translateSessionUpdateToStreamEvents(
      'sess-1',
      'run-1',
      'msg-1',
      { sessionUpdate: 'usage_update', inputTokens: 120, outputTokens: 45 },
      state,
    );
    expect(usage.events[0]).toMatchObject({
      type: 'usage',
      usage: { inputTokens: 120, outputTokens: 45 },
    });
  });

  it('reconstructs transcript messages from ACP session replay updates', () => {
    const messages = reconstructMessagesFromReplay('sess-replay', [
      { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'Create note.txt' } },
      { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Let me write it' } },
      {
        sessionUpdate: 'tool_call',
        toolCallId: 'call-1',
        rawInput: { path: 'note.txt' },
        _meta: { goose: { toolCall: { toolName: 'developer__write', extensionName: 'developer' } } },
      },
      {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'call-1',
        status: 'completed',
        content: [{ type: 'text', text: 'Written' }],
      },
      { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Done writing.' } },
    ]);

    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe('user');
    expect(messages[0].blocks).toEqual([{ type: 'text', text: 'Create note.txt' }]);

    const assistant = messages[1];
    expect(assistant.role).toBe('assistant');
    expect(assistant.status).toBe('done');
    expect(assistant.blocks.find((b) => b.type === 'thinking')).toMatchObject({
      type: 'thinking',
      text: 'Let me write it',
      active: false,
    });
    expect(assistant.blocks.find((b) => b.type === 'tool_group')).toMatchObject({
      type: 'tool_group',
      status: 'done',
    });
    expect(assistant.blocks.find((b) => b.type === 'text')).toMatchObject({
      type: 'text',
      text: 'Done writing.',
    });
  });

  it('translates permission requests, detects dangerous shell commands, and maps decisions', () => {
    const safeReq = translatePermissionRequest('sess-1', 'apr-1', {
      toolCall: {
        rawInput: { path: 'out.txt', file_text: 'ok' },
        _meta: { goose: { toolCall: { toolName: 'developer__write' } } },
      },
      options: [
        { optionId: 'allow_once', kind: 'allow_once', name: 'Allow once' },
        { optionId: 'reject_once', kind: 'reject_once', name: 'Deny' },
      ],
    });
    expect(safeReq.toolName).toBe('Write');
    expect(safeReq.riskLevel).toBe('normal');
    expect(mapDecisionToOptionId('allow_once', safeReq.options ?? [])).toBe('allow_once');
    expect(mapDecisionToOptionId('deny', safeReq.options ?? [])).toBe('reject_once');

    const dangerousReq = translatePermissionRequest('sess-1', 'apr-2', {
      toolCall: {
        rawInput: { command: 'rm -rf /tmp/danger-test' },
        _meta: { goose: { toolCall: { toolName: 'developer__shell' } } },
      },
      options: [
        { optionId: 'opt-allow', kind: 'allow_once' },
        { optionId: 'opt-always', kind: 'allow_always' },
        { optionId: 'opt-reject-always', kind: 'reject_always' },
      ],
    });
    expect(dangerousReq.toolName).toBe('Bash');
    expect(dangerousReq.riskLevel).toBe('dangerous');
    expect(mapDecisionToOptionId('allow_session', dangerousReq.options ?? [])).toBe('opt-always');
    expect(mapDecisionToOptionId('reject_always', dangerousReq.options ?? [])).toBe('opt-reject-always');

    for (const cmd of ['rm -rf /', 'format C: /fs:NTFS', 'shutdown /s /t 0', 'diskpart', 'del /s /q C:\\temp']) {
      const req = translatePermissionRequest('sess-1', 'apr-deny', {
        toolCall: {
          rawInput: { command: cmd },
          _meta: { goose: { toolCall: { toolName: 'developer__shell' } } },
        },
        options: [],
      });
      expect(req.riskLevel).toBe('dangerous');
    }
  });

  it('detects computer-control tools accurately', () => {
    expect(isComputerControlTool('computercontroller__click', 'computercontroller')).toBe(true);
    // S20-G: looking at the screen is not controlling it.
    expect(isComputerControlTool('computer-use__screen_capture', 'computer-use')).toBe(false);
    expect(isComputerControlTool('type_text', 'Computer Use')).toBe(true);
    expect(isComputerControlTool('developer__write', 'developer')).toBe(false);
    expect(isComputerControlTool('developer__shell', 'developer')).toBe(false);
  });
});

describe('qoderBridge/providerConfig', () => {
  const prevNvidia = process.env.NVIDIA_API_KEY;
  const createdDirs: string[] = [];

  afterEach(() => {
    if (prevNvidia === undefined) delete process.env.NVIDIA_API_KEY;
    else process.env.NVIDIA_API_KEY = prevNvidia;
    for (const dir of createdDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a clean isolated root gets no built-in model, even with NVIDIA_API_KEY in the environment', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-s17-provider-'));
    createdDirs.push(tmpRoot);
    process.env.NVIDIA_API_KEY = 'nvapi-dummy-unit-test-token-do-not-write';

    const res = ensureIsolatedGooseProviders(tmpRoot);
    expect(res.defaultProvider).toBeUndefined();
    expect(res.defaultModel).toBeUndefined();
    expect(fs.readdirSync(path.join(tmpRoot, 'config', 'custom_providers'))).toEqual([]);

    const configYamlBuf = fs.readFileSync(path.join(tmpRoot, 'config', 'config.yaml'));
    expect(configYamlBuf[0] === 0xef && configYamlBuf[1] === 0xbb && configYamlBuf[2] === 0xbf).toBe(false);
    const yamlText = configYamlBuf.toString('utf8');
    expect(yamlText).not.toContain('GOOSE_PROVIDER');
    expect(yamlText).toContain('web-search:');
    expect(yamlText).toContain('fetch:');
    expect(yamlText).toContain('playwright:');
    expect(yamlText).toContain('context7:');
    expect(yamlText).toContain('memory:');
    expect(yamlText).toContain('todo:');
  });

  it('writes an added model as a keyless provider that points at the Skein proxy', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-s17-proxied-'));
    createdDirs.push(tmpRoot);
    const { gooseProviderName, filePath } = writeProxiedProviderFile(
      tmpRoot,
      {
        id: 'model-api-example-com-abc',
        label: 'demo-model',
        type: 'openai-compatible',
        protocol: 'openai',
        authType: 'bearer',
        baseUrl: 'https://api.example.com/v1',
        apiKeyRef: 'vault:model-api-example-com-abc',
        models: ['demo-model'],
        enabled: true,
      },
      [],
      { apiUrl: 'http://127.0.0.1:5555', basePath: 'tok/p/model-api-example-com-abc/chat/completions' },
    );
    const raw = fs.readFileSync(filePath);
    expect(raw[0]).not.toBe(0xef);
    const parsed = JSON.parse(raw.toString('utf8'));
    expect(parsed.name).toBe(gooseProviderName);
    expect(parsed.base_url).toBe('http://127.0.0.1:5555');
    expect(parsed.base_path).toBe('tok/p/model-api-example-com-abc/chat/completions');
    expect(parsed.api_key_env).toBe('');
    expect(parsed.requires_auth).toBe(false);
    expect(raw.toString('utf8')).not.toContain('api.example.com');
    expect(parsed.models.map((m: { name: string }) => m.name)).toEqual(['demo-model']);
  });

  it('sets and clears the default model in config.yaml without touching other keys', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-s17-default-'));
    createdDirs.push(tmpRoot);
    const cfg = path.join(tmpRoot, 'config.yaml');
    fs.writeFileSync(cfg, '\uFEFFGOOSE_MODE: auto\nGOOSE_PROVIDER: old\nextensions:\n  todo:\n    enabled: true\n');
    setGooseDefaultModelInConfig(cfg, 'custom_qoder_x', 'org/model');
    let text = fs.readFileSync(cfg, 'utf8');
    expect(text.startsWith('GOOSE_PROVIDER: "custom_qoder_x"\nGOOSE_MODEL: "org/model"\n')).toBe(true);
    expect(text).toContain('GOOSE_MODE: auto');
    expect(text).toContain('  todo:');
    expect(text).not.toContain('old');
    setGooseDefaultModelInConfig(cfg);
    text = fs.readFileSync(cfg, 'utf8');
    expect(text).not.toContain('GOOSE_PROVIDER');
    expect(text).not.toContain('GOOSE_MODEL');
  });
});

describe('reconstructMessagesFromReplay by-path attachments (S20-B)', () => {
  it('restores by-path chips from the replayed manifest', () => {
    const text = 'S20_BYPATH use the big file\n\nLocal files by path (read-only, not inlined: read what you need with your tools; never write, move or delete them):\n- C:\\w\\big.bin · 22020096 bytes · type application/octet-stream\n- C:\\w\\shot.png · 665 bytes · type image/png';
    const [user] = reconstructMessagesFromReplay('s', [{ sessionUpdate: 'user_message_chunk', content: { type: 'text', text } }]);
    expect(user.blocks).toEqual([{ type: 'text', text: 'S20_BYPATH use the big file' }]);
    expect(user.attachments?.map((a) => [a.name, a.kind, a.byPath, a.size])).toEqual([
      ['big.bin', 'file', true, 22020096],
      ['shot.png', 'image', true, 665],
    ]);
  });
});
