import type {
  ContentBlock,
  StreamEvent,
  SubagentRef,
  TokenUsage,
  ToolCallItem,
  TranscriptMessage,
} from '../shared/chat';
import type {
  ApprovalDecision,
  ApprovalOptionInfo,
  ApprovalRequest,
  ApprovalRiskLevel,
} from '../shared/tools';
import { extractThinkingEffortOptions } from './effortMapping';
import { classifyComputerTool } from '../shared/computerUse';
import { classifyFile, splitByPathManifest } from '../shared/filePreview';

export interface AcpTurnStreamState {
  thinkingStarted: boolean;
  groupId: string;
  startedToolIds: Set<string>;
  endedToolIds: Set<string>;
  toolStartedAt: Map<string, number>;
  toolMetaById: Map<string, { toolName: string; extensionName?: string }>;
  /** S25-K: last streamed partial output per running tool. */
  toolProgress?: Map<string, string>;
}

export function createTurnStreamState(groupId = `grp-${Date.now()}`): AcpTurnStreamState {
  return {
    thinkingStarted: false,
    groupId,
    startedToolIds: new Set<string>(),
    endedToolIds: new Set<string>(),
    toolStartedAt: new Map<string, number>(),
    toolMetaById: new Map<string, { toolName: string; extensionName?: string }>(),
  };
}

export function mapPermissionModeToGooseMode(
  mode: 'askEveryTime' | 'autoApprove' | 'fullAccess',
): 'approve' | 'smart_approve' | 'auto' {
  switch (mode) {
    case 'askEveryTime':
      return 'approve';
    case 'autoApprove':
      return 'smart_approve';
    case 'fullAccess':
      return 'auto';
  }
}

export function normalizeGooseToolName(rawName: string, extensionName?: string): string {
  const cleaned = rawName.trim();
  if (!cleaned) return 'Tool';
  const ext = extensionName?.trim().toLowerCase();
  const summonPrefixed = cleaned.toLowerCase().startsWith('summon__');
  const base = cleaned.startsWith('developer__')
    ? cleaned.slice('developer__'.length)
    : summonPrefixed
      ? cleaned.slice('summon__'.length)
      : cleaned;
  const fromSummon = summonPrefixed || ext === 'summon';
  switch (base.toLowerCase()) {
    case 'write':
      return 'Write';
    case 'edit':
      return 'Edit';
    case 'read':
      return 'Read';
    case 'load':
      // Goose 1.62: the unprefixed `load` belongs to summon (loads recipes/agents into context),
      // not a file read. Only an explicit developer origin means a file load.
      return ext === 'developer' && !fromSummon ? 'Load' : 'LoadSource';
    case 'shell':
      return 'Bash';
    case 'tree':
      return 'Glob';
    case 'read_image':
      return 'ReadImage';
    case 'load_skill':
      return 'UseSkill';
    case 'delegate':
      return 'RunSubagent';
    default:
      return base;
  }
}

export function isSubagentTool(toolName: string): boolean {
  return toolName === 'RunSubagent';
}

const SUBAGENT_ID_TEXT = /\b(?:Delegated to|Resumed) subagent\s+([A-Za-z0-9_.:-]+)/;

export function extractSubagentSessionId(
  update: Record<string, unknown>,
  text?: string,
): string | undefined {
  const meta = update._meta as Record<string, unknown> | undefined;
  const goose = meta?.goose as Record<string, unknown> | undefined;
  const fromMeta = goose?.subagentSessionId;
  if (typeof fromMeta === 'string' && fromMeta.trim()) return fromMeta.trim();
  const m = text ? SUBAGENT_ID_TEXT.exec(text) : null;
  return m?.[1];
}

export function buildSubagentRef(input: Record<string, unknown>): SubagentRef {
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
  return {
    source: str(input.source),
    instructions: str(input.instructions),
    model: str(input.model),
    ...(str(input.resume) ? { subagentSessionId: str(input.resume) } : {}),
  };
}

/** S20-G: true only for tools that drive the desktop (input, focus, launch, close). */
export function isComputerControlTool(
  toolName?: string | null,
  extensionName?: string | null,
): boolean {
  return classifyComputerTool(toolName, extensionName) === 'control';
}

export function extractAcpTextContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!content) return '';

  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const item of content) {
      const piece = extractAcpTextContent(item);
      if (piece) parts.push(piece);
    }
    return parts.join('\n').trim();
  }

  if (typeof content === 'object') {
    const obj = content as Record<string, unknown>;
    if (typeof obj.text === 'string') {
      return obj.text;
    }
    if (obj.content !== undefined) {
      return extractAcpTextContent(obj.content);
    }
    if (typeof obj.message === 'string') {
      return obj.message;
    }
  }
  return '';
}

export function extractToolMeta(payload: Record<string, unknown>): {
  rawToolName: string;
  toolName: string;
  extensionName?: string;
  input: Record<string, unknown>;
  title: string;
} {
  const title = typeof payload.title === 'string' ? payload.title : '';
  const rawInput =
    payload.rawInput && typeof payload.rawInput === 'object' && !Array.isArray(payload.rawInput)
      ? (payload.rawInput as Record<string, unknown>)
      : {};

  const meta = payload._meta as Record<string, unknown> | undefined;
  const gooseMeta = meta?.goose as Record<string, unknown> | undefined;
  const toolMeta = gooseMeta?.toolCall as Record<string, unknown> | undefined;
  const metaName = typeof toolMeta?.toolName === 'string' ? toolMeta.toolName : '';
  const extensionName =
    typeof toolMeta?.extensionName === 'string' ? toolMeta.extensionName : undefined;

  const fallbackName = title.split(/[·:(\s]/)[0]?.trim() || 'Tool';
  const rawToolName = metaName || fallbackName;
  const toolName = normalizeGooseToolName(rawToolName, extensionName);

  return {
    rawToolName,
    toolName,
    extensionName,
    input: rawInput,
    title,
  };
}

/** Extension + raw name + start time kept on the tool item (Skills & MCP usage, Web reading). */
export function toolOrigin(
  rawToolName: string,
  extensionName?: string,
  now: number = Date.now(),
): Pick<ToolCallItem, 'extension' | 'rawName' | 'startedAt'> {
  const sep = rawToolName.indexOf('__');
  const extension = extensionName?.trim() || (sep > 0 ? rawToolName.slice(0, sep) : undefined);
  return { rawName: rawToolName, startedAt: now, ...(extension ? { extension } : {}) };
}

export function summarizeToolInput(
  toolName: string,
  input: Record<string, unknown>,
  fallbackTitle?: string,
): string {
  const filePath = input.path ?? input.file_path ?? input.target_file;
  if (typeof filePath === 'string' && filePath.trim()) {
    return filePath.trim();
  }
  const cmd = input.command ?? input.cmd;
  if (typeof cmd === 'string' && cmd.trim()) {
    return cmd.trim().slice(0, 120);
  }
  const pattern = input.pattern ?? input.query;
  if (typeof pattern === 'string' && pattern.trim()) {
    return pattern.trim().slice(0, 120);
  }
  const textArg = input.text ?? input.message ?? input.msg;
  if (typeof textArg === 'string' && textArg.trim()) {
    return textArg.trim().slice(0, 120);
  }
  if (fallbackTitle && fallbackTitle.trim()) {
    return fallbackTitle.trim();
  }
  return toolName;
}

export interface TranslationOutcome {
  events: StreamEvent[];
  startedTools: Array<{
    toolId: string;
    toolName: string;
    rawToolName: string;
    extensionName?: string;
    isComputerControl: boolean;
  }>;
  endedTools: Array<{
    toolId: string;
    toolName: string;
    isComputerControl: boolean;
  }>;
}

export function translateSessionUpdateToStreamEvents(
  sessionId: string,
  runId: string,
  messageId: string,
  update: Record<string, unknown>,
  state: AcpTurnStreamState,
): TranslationOutcome {
  const kind = typeof update.sessionUpdate === 'string' ? update.sessionUpdate : '';
  const events: StreamEvent[] = [];
  const startedTools: TranslationOutcome['startedTools'] = [];
  const endedTools: TranslationOutcome['endedTools'] = [];

  switch (kind) {
    case 'agent_thought_chunk': {
      const text = extractAcpTextContent(update.content);
      if (!text) break;
      if (!state.thinkingStarted) {
        state.thinkingStarted = true;
        events.push({
          type: 'thinking_start',
          sessionId,
          runId,
          messageId,
          phrase: 'Thinking…',
        });
      }
      events.push({
        type: 'thinking_delta',
        sessionId,
        runId,
        messageId,
        delta: text,
      });
      break;
    }

    case 'agent_message_chunk': {
      const text = extractAcpTextContent(update.content);
      if (text) {
        events.push({
          type: 'text_delta',
          sessionId,
          runId,
          messageId,
          delta: text,
        });
      }
      break;
    }

    case 'tool_call': {
      const toolId = typeof update.toolCallId === 'string' ? update.toolCallId : '';
      if (!toolId || state.startedToolIds.has(toolId)) break;
      state.startedToolIds.add(toolId);

      const { rawToolName, toolName, extensionName, input, title } = extractToolMeta(update);
      state.toolStartedAt.set(toolId, Date.now());
      state.toolMetaById.set(toolId, { toolName: rawToolName, extensionName });

      const toolItem: ToolCallItem = {
        id: toolId,
        name: toolName,
        summary: summarizeToolInput(toolName, input, title),
        input,
        status: 'running',
        ...toolOrigin(rawToolName, extensionName),
        ...(isSubagentTool(toolName) ? { subagent: buildSubagentRef(input) } : {}),
      };
      events.push({
        type: 'tool_start',
        sessionId,
        runId,
        messageId,
        groupId: state.groupId,
        tool: toolItem,
      });
      startedTools.push({
        toolId,
        toolName,
        rawToolName,
        extensionName,
        isComputerControl:
          isComputerControlTool(rawToolName, extensionName) || isComputerControlTool(title),
      });
      break;
    }

    case 'tool_call_update': {
      const toolId = typeof update.toolCallId === 'string' ? update.toolCallId : '';
      if (!toolId) break;
      const rawStatus = typeof update.status === 'string' ? update.status.toLowerCase() : '';

      if (!state.startedToolIds.has(toolId)) {
        state.startedToolIds.add(toolId);
        const { rawToolName, toolName, extensionName, input, title } = extractToolMeta(update);
        state.toolStartedAt.set(toolId, Date.now());
        state.toolMetaById.set(toolId, { toolName: rawToolName, extensionName });

        events.push({
          type: 'tool_start',
          sessionId,
          runId,
          messageId,
          groupId: state.groupId,
          tool: {
            id: toolId,
            name: toolName,
            summary: summarizeToolInput(toolName, input, title),
            input,
            status: 'running',
            ...toolOrigin(rawToolName, extensionName),
            ...(isSubagentTool(toolName) ? { subagent: buildSubagentRef(input) } : {}),
          },
        });
        startedTools.push({
          toolId,
          toolName,
          rawToolName,
          extensionName,
          isComputerControl:
          isComputerControlTool(rawToolName, extensionName) || isComputerControlTool(title),
        });
      }

      if (
        rawStatus !== 'completed' &&
        rawStatus !== 'failed' &&
        rawStatus !== 'error' &&
        rawStatus !== 'cancelled'
      ) {
        // S25-K: a running tool that reports content (MCP progress / partial output) streams it.
        const partial = state.endedToolIds.has(toolId) ? '' : extractAcpTextContent(update.content);
        if (partial && partial !== state.toolProgress?.get(toolId)) {
          (state.toolProgress ??= new Map()).set(toolId, partial);
          events.push({ type: 'tool_progress', sessionId, runId, messageId, groupId: state.groupId, toolId, output: partial });
        }
        break;
      }
      if (state.endedToolIds.has(toolId)) break;
      state.endedToolIds.add(toolId);

      const startedAt = state.toolStartedAt.get(toolId);
      const durationMs = startedAt ? Math.max(1, Date.now() - startedAt) : undefined;
      const text = extractAcpTextContent(update.content);
      const subagentSessionId = extractSubagentSessionId(update, text);
      const locations = Array.isArray(update.locations) ? update.locations : [];
      const firstLoc = locations.find(
        (loc): loc is { path?: unknown } => Boolean(loc && typeof loc === 'object'),
      );
      const artifactPath =
        firstLoc && typeof firstLoc.path === 'string' && firstLoc.path.trim()
          ? firstLoc.path.trim()
          : undefined;

      const status: 'done' | 'failed' | 'aborted' =
        rawStatus === 'cancelled'
          ? 'aborted'
          : rawStatus === 'failed' || rawStatus === 'error'
            ? 'failed'
            : 'done';

      events.push({
        type: 'tool_end',
        sessionId,
        runId,
        messageId,
        groupId: state.groupId,
        toolId,
        status,
        ...(status === 'done'
          ? { output: text || 'OK' }
          : { error: text || (status === 'aborted' ? 'Cancelled' : 'Tool execution failed') }),
        durationMs,
        ...(artifactPath ? { artifactPath } : {}),
        ...(subagentSessionId ? { subagentSessionId } : {}),
      });

      const meta = state.toolMetaById.get(toolId);
      endedTools.push({
        toolId,
        toolName: meta?.toolName ?? 'Tool',
        isComputerControl: isComputerControlTool(meta?.toolName, meta?.extensionName),
      });
      break;
    }

    case 'usage_update': {
      const used = typeof update.used === 'number' ? update.used : 0;
      const inputTokens = typeof update.inputTokens === 'number' ? update.inputTokens : used;
      const outputTokens = typeof update.outputTokens === 'number' ? update.outputTokens : 0;
      const size = typeof update.size === 'number' ? update.size : 0;
      events.push({
        type: 'usage',
        sessionId,
        runId,
        messageId,
        usage: {
          inputTokens,
          outputTokens,
        },
        ...(typeof update.used === 'number' && size > 0 ? { context: { used: update.used, size } } : {}),
      });
      break;
    }

    case 'session_info_update': {
      const title = typeof update.title === 'string' ? update.title.trim() : '';
      if (title) {
        events.push({
          type: 'session_title',
          sessionId,
          title,
        });
      }
      break;
    }

    case 'config_option_update': {
      const extracted = extractThinkingEffortOptions(update.configOptions);
      events.push({
        type: 'config_options',
        sessionId,
        availableEfforts: extracted.values,
        ...(extracted.current ? { currentEffort: extracted.current } : {}),
      });
      break;
    }

    default:
      break;
  }

  return { events, startedTools, endedTools };
}

export function reconstructMessagesFromReplay(
  sessionId: string,
  updates: Record<string, unknown>[],
): TranscriptMessage[] {
  const messages: TranscriptMessage[] = [];
  let turnIndex = 0;
  let turnState = createTurnStreamState(`replay-grp-${turnIndex}`);

  const ensureAssistantMsg = (): TranscriptMessage => {
    const last = messages[messages.length - 1];
    if (last && last.role === 'assistant') {
      return last;
    }
    turnIndex += 1;
    turnState = createTurnStreamState(`replay-grp-${turnIndex}`);
    const created: TranscriptMessage = {
      id: `replay-a-${turnIndex}`,
      role: 'assistant',
      timestamp: new Date().toISOString(),
      status: 'done',
      blocks: [],
    };
    messages.push(created);
    return created;
  };

  for (const update of updates) {
    const kind = typeof update.sessionUpdate === 'string' ? update.sessionUpdate : '';

    if (kind === 'user_message_chunk') {
      const text = extractAcpTextContent(update.content);
      if (!text) continue;
      const last = messages[messages.length - 1];
      if (last && last.role === 'user') {
        const lastBlock = last.blocks[last.blocks.length - 1];
        if (lastBlock && lastBlock.type === 'text') {
          lastBlock.text += text;
        } else {
          last.blocks.push({ type: 'text', text });
        }
      } else {
        turnIndex += 1;
        messages.push({
          id: `replay-u-${turnIndex}`,
          role: 'user',
          timestamp: new Date().toISOString(),
          blocks: [{ type: 'text', text }],
        });
      }
      continue;
    }

    if (
      kind === 'agent_thought_chunk' ||
      kind === 'agent_message_chunk' ||
      kind === 'tool_call' ||
      kind === 'tool_call_update' ||
      kind === 'usage_update'
    ) {
      const assistant = ensureAssistantMsg();
      const { events } = translateSessionUpdateToStreamEvents(
        sessionId,
        'replay',
        assistant.id,
        update,
        turnState,
      );
      applyEventsToMessage(assistant, events);
    }
  }

  for (const msg of messages) {
    if (msg.role === 'user') restoreByPathAttachments(msg);
    if (msg.role !== 'assistant') continue;
    msg.status = 'done';
    msg.blocks = msg.blocks.map((b) =>
      b.type === 'thinking'
        ? { ...b, active: false }
        : b.type === 'tool_group'
          ? {
              ...b,
              status: 'done',
              tools: b.tools.map((t) => (t.status === 'running' ? { ...t, status: 'done' } : t)),
            }
          : b,
    );
  }

  return messages;
}

/** S20-B: a replayed prompt carries the by-path manifest as text; turn it back into chips. */
function restoreByPathAttachments(msg: TranscriptMessage): void {
  const idx = msg.blocks.findIndex((b) => b.type === 'text');
  const block = msg.blocks[idx];
  if (!block || block.type !== 'text') return;
  const { text, files } = splitByPathManifest(block.text);
  if (files.length === 0) return;
  block.text = text;
  msg.attachments = files.map((f, i) => ({
    id: `${msg.id}-bypath-${i}`,
    name: f.name,
    kind: classifyFile(f.name).kind === 'image' ? 'image' : 'file',
    path: f.path,
    size: f.size,
    mimeType: f.mimeType,
    mtimeMs: f.mtimeMs,
    byPath: true,
  }));
}

function applyEventsToMessage(msg: TranscriptMessage, events: StreamEvent[]): void {
  for (const ev of events) {
    switch (ev.type) {
      case 'thinking_start': {
        const existing = msg.blocks.find((b) => b.type === 'thinking');
        if (!existing) {
          msg.blocks.push({ type: 'thinking', phrase: ev.phrase, text: '', active: true });
        }
        break;
      }
      case 'thinking_delta': {
        const existing = msg.blocks.find(
          (b): b is Extract<ContentBlock, { type: 'thinking' }> => b.type === 'thinking',
        );
        if (existing) {
          existing.text += ev.delta;
        }
        break;
      }
      case 'tool_start': {
        for (const b of msg.blocks) {
          if (b.type === 'thinking') b.active = false;
        }
        const tg = msg.blocks.find(
          (b): b is Extract<ContentBlock, { type: 'tool_group' }> =>
            b.type === 'tool_group' && b.id === ev.groupId,
        );
        if (!tg) {
          msg.blocks.push({
            type: 'tool_group',
            id: ev.groupId,
            status: 'running',
            startedAt: Date.now(),
            tools: [ev.tool],
          });
        } else {
          tg.tools.push(ev.tool);
        }
        break;
      }
      case 'tool_end': {
        const tg = msg.blocks.find(
          (b): b is Extract<ContentBlock, { type: 'tool_group' }> =>
            b.type === 'tool_group' && b.id === ev.groupId,
        );
        if (tg) {
          const target = tg.tools.find((t) => t.id === ev.toolId);
          if (target) {
            target.status = ev.status;
            target.output = ev.output;
            target.error = ev.error;
            target.durationMs = ev.durationMs;
            target.diff = ev.diff;
            target.images = ev.images;
            if (ev.artifactPath) target.artifactPath = ev.artifactPath;
            if (ev.subagentSessionId) {
              target.subagent = { ...target.subagent, subagentSessionId: ev.subagentSessionId };
            }
          }
          if (tg.tools.every((t) => t.status !== 'running')) {
            tg.status = 'done';
          }
        }
        break;
      }
      case 'text_delta': {
        for (const b of msg.blocks) {
          if (b.type === 'thinking') b.active = false;
        }
        const last = msg.blocks[msg.blocks.length - 1];
        if (last && last.type === 'text') {
          last.text += ev.delta;
        } else {
          msg.blocks.push({ type: 'text', text: ev.delta });
        }
        break;
      }
      case 'usage': {
        msg.usage = ev.usage as TokenUsage;
        break;
      }
      default:
        break;
    }
  }
}

const DANGEROUS_SHELL_PATTERNS: RegExp[] = [
  /\brm\s+-[a-z]*r[a-z]*f\b/i,
  /\brm\s+-[a-z]*f[a-z]*r\b/i,
  /\bdel\s+\/[sfq]/i,
  /\bRemove-Item\b.*-Recurse/i,
  /\bformat(\.com|\.exe)?\s+[a-z]:/i,
  /\bformat\s+\/[a-z]/i,
  /\bshutdown\b/i,
  /\bdiskpart\b/i,
  /\bmkfs\b/i,
];

export function detectRiskLevel(
  toolName: string,
  input: Record<string, unknown>,
): ApprovalRiskLevel {
  const command = String(input.command ?? input.cmd ?? '');
  if (
    (toolName === 'Bash' || toolName.toLowerCase().includes('shell')) &&
    DANGEROUS_SHELL_PATTERNS.some((re) => re.test(command))
  ) {
    return 'dangerous';
  }
  return 'normal';
}

export function translatePermissionRequest(
  sessionId: string,
  approvalId: string,
  params: Record<string, unknown>,
  runId = 'acp-run',
): ApprovalRequest {
  const toolCall =
    params.toolCall && typeof params.toolCall === 'object'
      ? (params.toolCall as Record<string, unknown>)
      : {};
  const { toolName, input, title } = extractToolMeta(toolCall);
  const rawOptions = Array.isArray(params.options) ? params.options : [];
  const options: ApprovalOptionInfo[] = rawOptions
    .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
    .map((o) => ({
      optionId: String(o.optionId ?? ''),
      name: typeof o.name === 'string' ? o.name : undefined,
      kind: typeof o.kind === 'string' ? o.kind : undefined,
    }))
    .filter((o) => Boolean(o.optionId));

  const riskLevel = detectRiskLevel(toolName, input);

  return {
    approvalId,
    sessionId,
    runId,
    toolName,
    summary: summarizeToolInput(toolName, input, title),
    riskLevel,
    reason:
      riskLevel === 'dangerous'
        ? `Goose flagged potentially destructive command for ${toolName}`
        : `Goose requests permission to execute ${toolName}`,
    input,
    options:
      options.length > 0
        ? options
        : [
            { optionId: 'allow_once', name: 'Allow once', kind: 'allow_once' },
            { optionId: 'allow_always', name: 'Allow always', kind: 'allow_always' },
            { optionId: 'reject_once', name: 'Reject once', kind: 'reject_once' },
            { optionId: 'reject_always', name: 'Reject always', kind: 'reject_always' },
          ],
    createdAt: new Date().toISOString(),
  };
}

export function mapDecisionToOptionId(
  decision: ApprovalDecision,
  options: Array<{ optionId?: string; kind?: string }>,
): string | null {
  const desiredKind =
    decision === 'allow_once'
      ? 'allow_once'
      : decision === 'allow_always' || decision === 'allow_session'
        ? 'allow_always'
        : decision === 'reject_always'
          ? 'reject_always'
          : 'reject_once';

  const byKind = options.find((o) => o.kind === desiredKind && o.optionId);
  if (byKind?.optionId) return byKind.optionId;

  const byId = options.find((o) => o.optionId === desiredKind);
  if (byId?.optionId) return byId.optionId;

  return desiredKind;
}
