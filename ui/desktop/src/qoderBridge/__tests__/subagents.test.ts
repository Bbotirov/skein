import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createTurnStreamState,
  extractSubagentSessionId,
  normalizeGooseToolName,
  reconstructMessagesFromReplay,
  translateSessionUpdateToStreamEvents,
} from '../eventTranslator';
import {
  deleteLocalSubagentProfile,
  deriveSubagentStatus,
  findParentVerdict,
  listLocalSubagentProfiles,
  parseSubagentSession,
  saveLocalSubagentProfile,
  SubagentsHost,
} from '../subagentsHost';
import { addSummonExtensionOnce, buildDefaultConfigYaml } from '../providerConfig';

const fixture = (name: string): unknown =>
  JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8'));

// Raw ACP updates captured live from goose 1.62 (scripts/probe-summon-acp.mjs, run p1-auto-delegate).
const DELEGATE_CALL = {
  sessionUpdate: 'tool_call',
  toolCallId: 'call-3fdac577',
  title: 'delegate',
  rawInput: { instructions: 'Create a file named hello.html containing <h1>Hello</h1>' },
  _meta: { goose: { toolCall: { toolName: 'delegate', extensionName: 'summon' } } },
};
const DELEGATE_DONE = {
  sessionUpdate: 'tool_call_update',
  toolCallId: 'call-3fdac577',
  status: 'completed',
  content: [{ type: 'content', content: { type: 'text', text: 'Delegated to subagent 20261210_3' } }],
  _meta: { goose: { subagentSessionId: '20261210_3' } },
};

describe('summon tool mapping', () => {
  it('maps delegate (bare and summon__-prefixed) to RunSubagent', () => {
    expect(normalizeGooseToolName('delegate', 'summon')).toBe('RunSubagent');
    expect(normalizeGooseToolName('summon__delegate')).toBe('RunSubagent');
    expect(normalizeGooseToolName('delegate')).toBe('RunSubagent');
  });

  it('keeps summon load apart from a developer file load', () => {
    expect(normalizeGooseToolName('load', 'summon')).toBe('LoadSource');
    expect(normalizeGooseToolName('summon__load')).toBe('LoadSource');
    expect(normalizeGooseToolName('load')).toBe('LoadSource');
    expect(normalizeGooseToolName('load', 'developer')).toBe('Load');
    expect(normalizeGooseToolName('developer__write')).toBe('Write');
  });

  it('extracts the subagent session id from _meta or the delegate result text', () => {
    expect(extractSubagentSessionId(DELEGATE_DONE)).toBe('20261210_3');
    expect(extractSubagentSessionId({}, 'Delegated to subagent 20261210_7')).toBe('20261210_7');
    expect(extractSubagentSessionId({}, 'Resumed subagent 20261210_2')).toBe('20261210_2');
    expect(extractSubagentSessionId({}, 'nothing here')).toBeUndefined();
  });

  it('turns a live delegate call into a RunSubagent tool with a subagent ref', () => {
    const state = createTurnStreamState('g1');
    const start = translateSessionUpdateToStreamEvents('p', 'r', 'm', DELEGATE_CALL, state).events[0];
    expect(start).toMatchObject({
      type: 'tool_start',
      tool: { name: 'RunSubagent', subagent: { instructions: expect.stringContaining('hello.html') } },
    });
    const end = translateSessionUpdateToStreamEvents('p', 'r', 'm', DELEGATE_DONE, state).events[0];
    expect(end).toMatchObject({ type: 'tool_end', status: 'done', subagentSessionId: '20261210_3' });
  });

  it('keeps the subagent id on replayed transcripts', () => {
    const msgs = reconstructMessagesFromReplay('p', [
      { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'delegate it' } },
      DELEGATE_CALL,
      DELEGATE_DONE,
    ]);
    const group = msgs[1].blocks.find((b) => b.type === 'tool_group');
    expect(group && group.type === 'tool_group' && group.tools[0].subagent?.subagentSessionId).toBe('20261210_3');
  });
});

describe('subagent transcript parsing (goose export)', () => {
  it('reads thoughts, tool calls with results and the final answer', () => {
    const parsed = parseSubagentSession(fixture('subagent-completed.json'));
    expect(parsed.model).toBe('nvidia/nemotron-3.5-lightning-30b-a3b');
    expect(parsed.instructions).toMatch(/^Create a file named goodbye\.html/);
    expect(parsed.toolCallCount).toBe(1);
    expect(parsed.items.map((i) => i.kind)).toEqual(['thought', 'tool', 'thought', 'final']);
    const tool = parsed.items.find((i) => i.kind === 'tool');
    expect(tool).toMatchObject({ toolName: 'Write', toolStatus: 'done', summary: 'goodbye.html' });
    expect(tool?.result).toMatch(/Created goodbye\.html/);
    expect(parsed.finalOutput).toMatch(/Created goodbye\.html/);
    expect(parsed.hasDanglingTool).toBe(false);
    expect(parsed.startedAt).toBe(Date.parse('2026-12-10T14:48:26Z'));
  });

  it('flags a tool request cut off by session/cancel', () => {
    const parsed = parseSubagentSession(fixture('subagent-cancelled.json'));
    expect(parsed.finalOutput).toBeUndefined();
    expect(parsed.hasDanglingTool).toBe(true);
    expect(parsed.items.find((i) => i.kind === 'tool')).toMatchObject({ toolName: 'Bash', toolStatus: 'running' });
  });

  it('finds the parent verdict injected by goose', () => {
    const parent = {
      conversation: [
        { role: 'user', content: [{ type: 'text', text: 'Subagent 20261210_3 completed: {"summary":"ok"}\nSubagent 20261210_2 failed: boom' }] },
      ],
    };
    expect(findParentVerdict(parent, '20261210_3')).toEqual({ outcome: 'completed', text: '{"summary":"ok"}' });
    expect(findParentVerdict(parent, '20261210_2')).toEqual({ outcome: 'failed', text: 'boom' });
    expect(findParentVerdict(parent, '20261210_9')).toBeNull();
  });
});

describe('subagent status transitions', () => {
  const base = {
    verdict: null,
    subagentRunActive: false,
    parentTurnActive: false,
    stoppedByUser: false,
    hasDanglingTool: false,
  };
  it.each([
    [{ ...base, subagentRunActive: true }, 'running'],
    [{ ...base, parentTurnActive: true }, 'running'],
    [{ ...base, parentTurnActive: true, finalOutput: 'x' }, 'completed'],
    [{ ...base, verdict: { outcome: 'failed' as const, text: 'e' }, finalOutput: 'x' }, 'failed'],
    [{ ...base, stoppedByUser: true, parentTurnActive: true }, 'interrupted'],
    [{ ...base, hasDanglingTool: true }, 'interrupted'],
    [base, 'failed'],
  ])('%o -> %s', (input, status) => {
    expect(deriveSubagentStatus(input).status).toBe(status);
  });

  it('host reports running → completed, and Stop → interrupted', async () => {
    let runActive = true;
    let parentActive = true;
    const exports: Record<string, unknown> = {
      sub1: fixture('subagent-cancelled.json'),
      parent: { conversation: [] },
    };
    const host = new SubagentsHost({
      exportSession: async (id) => JSON.stringify(exports[id]),
      getSessionActiveRunId: async () => (runActive ? 'run_1' : null),
      isParentTurnActive: () => parentActive,
    });
    expect((await host.getActivity('parent', 'sub1')).status).toBe('running');

    exports.sub1 = fixture('subagent-completed.json');
    runActive = false;
    const done = await host.getActivity('parent', 'sub1');
    expect(done.status).toBe('completed');
    expect(done.endedAt! - done.startedAt!).toBe(3000);

    host.markParentStopped('parent');
    const afterStop = await host.getActivity('parent', 'sub1');
    expect(afterStop.status).toBe('completed');
    expect(afterStop.endedAt).toBe(done.endedAt);

    exports.sub1 = fixture('subagent-cancelled.json');
    runActive = true;
    parentActive = false;
    const stopped = await host.getActivity('parent', 'sub1');
    expect(stopped.status).toBe('interrupted');
    expect(stopped.items.find((i) => i.kind === 'tool')?.toolStatus).toBe('failed');
  });
});

describe('summon config and local profiles', () => {
  it('writes summon into the default config and migrates old configs once', () => {
    expect(buildDefaultConfigYaml()).toMatch(/\n {2}summon:\n {4}enabled: true\n {4}type: platform\n {4}name: summon\n/);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-summon-'));
    const cfg = path.join(dir, 'config.yaml');
    fs.writeFileSync(cfg, 'GOOSE_MODE: approve\nextensions:\n  developer:\n    enabled: true\n');
    expect(addSummonExtensionOnce(dir, cfg)).toBe(true);
    expect(fs.readFileSync(cfg, 'utf8')).toMatch(/extensions:\n {2}summon:\n {4}enabled: true/);
    fs.writeFileSync(cfg, fs.readFileSync(cfg, 'utf8').replace(/summon:\n {4}enabled: true/, 'summon:\n    enabled: false'));
    expect(addSummonExtensionOnce(dir, cfg)).toBe(false);
    expect(fs.readFileSync(cfg, 'utf8')).toMatch(/summon:\n {4}enabled: false/);
    expect(fs.readFileSync(cfg)[0]).not.toBe(0xef);
  });

  it('lists project agent profiles read-only from the summon folders', () => {
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-agents-'));
    fs.mkdirSync(path.join(ws, '.agents', 'agents'), { recursive: true });
    fs.mkdirSync(path.join(ws, '.claude', 'agents'), { recursive: true });
    fs.writeFileSync(
      path.join(ws, '.agents', 'agents', 'researcher.md'),
      '---\nname: Research assistant\ndescription: Finds facts\nmodel: nvidia/x\n---\nBody',
    );
    fs.writeFileSync(path.join(ws, '.claude', 'agents', 'reviewer.md'), '# no frontmatter');
    fs.writeFileSync(path.join(ws, '.claude', 'agents', 'notes.txt'), 'skip');
    const before = fs.readdirSync(path.join(ws, '.agents', 'agents'));
    const list = listLocalSubagentProfiles(ws);
    expect(list.map((p) => [p.origin, p.name, p.model, p.instructions])).toEqual([
      ['.agents/agents', 'Research assistant', 'nvidia/x', 'Body'],
      ['.claude/agents', 'reviewer', undefined, '# no frontmatter'],
    ]);
    expect(fs.readdirSync(path.join(ws, '.agents', 'agents'))).toEqual(before);
    expect(listLocalSubagentProfiles(undefined)).toEqual([]);
  });

  it('creates, edits, renames and deletes local agent profiles with boundary checks', () => {
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-agent-crud-'));
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-outside-'));
    const outsideFile = path.join(outside, 'evil.md');
    fs.writeFileSync(outsideFile, '---\nname: evil\n---\nNo');

    const created = saveLocalSubagentProfile(ws, {
      name: 'Code Reviewer',
      description: 'Checks PRs: strictly & safely',
      model: 'anthropic/claude-sonnet',
      instructions: 'Review diffs for bugs and security issues.',
    });
    expect(created.origin).toBe('.agents/agents');
    expect(created.file.endsWith(path.join('.agents', 'agents', 'code-reviewer.md'))).toBe(true);
    expect(fs.readFileSync(created.file)[0]).not.toBe(0xef);

    let listed = listLocalSubagentProfiles(ws);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      name: 'Code Reviewer',
      description: 'Checks PRs: strictly & safely',
      model: 'anthropic/claude-sonnet',
      instructions: 'Review diffs for bugs and security issues.',
    });

    const renamed = saveLocalSubagentProfile(ws, {
      name: 'Security Reviewer',
      description: 'Audits auth',
      instructions: 'Audit permissions and inputs.',
      previousFile: created.file,
      origin: created.origin,
    });
    expect(fs.existsSync(created.file)).toBe(false);
    expect(fs.existsSync(renamed.file)).toBe(true);

    expect(() =>
      saveLocalSubagentProfile(ws, { name: '', instructions: 'x' }),
    ).toThrow(/name/i);
    expect(() =>
      saveLocalSubagentProfile(ws, { name: 'valid', instructions: '   ' }),
    ).toThrow(/instructions/i);
    expect(() =>
      saveLocalSubagentProfile(ws, {
        name: 'hack',
        instructions: 'x',
        origin: '../escape',
      }),
    ).toThrow(/Unsupported/);
    expect(() =>
      saveLocalSubagentProfile(ws, {
        name: 'hack',
        instructions: 'x',
        previousFile: outsideFile,
      }),
    ).toThrow(/outside/);
    expect(() => deleteLocalSubagentProfile(ws, outsideFile)).toThrow(/outside/);

    expect(deleteLocalSubagentProfile(ws, renamed.file)).toBe(true);
    expect(fs.existsSync(renamed.file)).toBe(false);
    listed = listLocalSubagentProfiles(ws);
    expect(listed).toEqual([]);
  });
});
