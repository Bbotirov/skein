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
  NVIDIA_DEFAULT_MODEL,
  NVIDIA_PROVIDER_ID,
  ensureIsolatedGooseProviders,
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
        title: 'Capture screen',
        rawInput: {},
        _meta: {
          goose: {
            toolCall: { toolName: 'computer-use__screen_capture', extensionName: 'computer-use' },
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
        content: [{ type: 'text', text: 'Captured 1920x1080' }],
      },
      state,
    );
    expect(cuEnd.events[0]).toMatchObject({
      type: 'tool_end',
      toolId: 'tool-cu',
      status: 'done',
      output: 'Captured 1920x1080',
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
    expect(isComputerControlTool('computer-use__screen_capture', 'computer-use')).toBe(true);
    expect(isComputerControlTool('screen_capture', 'Computer Use')).toBe(true);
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

  it('writes UTF-8 no-BOM isolated NVIDIA provider config using api_key_env without leaking secret', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'qoder-s16-provider-'));
    createdDirs.push(tmpRoot);
    const dummySecret = 'nvapi-dummy-unit-test-token-do-not-write';
    process.env.NVIDIA_API_KEY = dummySecret;

    const res = ensureIsolatedGooseProviders(tmpRoot);
    expect(res.defaultProvider).toBe(NVIDIA_PROVIDER_ID);
    expect(res.defaultModel).toBe(NVIDIA_DEFAULT_MODEL);

    const providerFile = path.join(tmpRoot, 'config', 'custom_providers', `${NVIDIA_PROVIDER_ID}.json`);
    const rawBuf = fs.readFileSync(providerFile);
    expect(rawBuf.length).toBeGreaterThan(10);
    expect(rawBuf[0] === 0xef && rawBuf[1] === 0xbb && rawBuf[2] === 0xbf).toBe(false);

    const parsed = JSON.parse(rawBuf.toString('utf8'));
    expect(parsed.name).toBe(NVIDIA_PROVIDER_ID);
    expect(parsed.api_key_env).toBe('NVIDIA_API_KEY');
    expect(parsed.base_url).toBe('https://integrate.api.nvidia.com');
    expect(parsed.base_path).toBe('v1/chat/completions');
    expect(rawBuf.toString('utf8')).not.toContain(dummySecret);

    const configYamlBuf = fs.readFileSync(path.join(tmpRoot, 'config', 'config.yaml'));
    expect(configYamlBuf[0] === 0xef && configYamlBuf[1] === 0xbb && configYamlBuf[2] === 0xbf).toBe(
      false,
    );
    const yamlText = configYamlBuf.toString('utf8');
    expect(yamlText).toContain('web-search:');
    expect(yamlText).toContain('fetch:');
    expect(yamlText).toContain('playwright:');
    expect(yamlText).toContain('context7:');
    expect(yamlText).toContain('memory:');
    expect(yamlText).toContain('todo:');
  });
});
