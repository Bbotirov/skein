import type { TranscriptMessage } from '../../../shared/chat';
import type { SkillDescriptor } from '../../../shared/knowledge';
import type { McpServerStatus } from '../../../shared/mcp';

/**
 * Context window popover numbers. Goose reports only the total tokens in use, so the parts are
 * estimated at ~4 characters per token; "Other" is whatever the reported total leaves over.
 */

export const CHARS_PER_TOKEN = 4;

export type ContextRowId = 'systemPrompt' | 'systemTools' | 'skills' | 'messages' | 'other';

export interface ContextRow {
  id: ContextRowId;
  tokens: number;
  /** Share of the whole context window, 0–100. */
  percent: number;
  /** Skills row: number of enabled skills. */
  count?: number;
}

export interface ContextBreakdown {
  windowTokens: number;
  usedTokens: number;
  percent: number;
  rows: ContextRow[];
  /** True when the total came from the engine, false when it is the sum of estimates. */
  reported: boolean;
}

export function estimateTokens(chars: number): number {
  return Math.ceil(Math.max(0, chars) / CHARS_PER_TOKEN);
}

export function messageChars(messages: TranscriptMessage[]): number {
  let chars = 0;
  for (const msg of messages) {
    for (const block of msg.blocks) {
      if (block.type === 'text' || block.type === 'thinking') chars += block.text.length;
      else if (block.type === 'tool_group') {
        for (const tool of block.tools) {
          chars += JSON.stringify(tool.input ?? {}).length + (tool.output?.length ?? 0);
        }
      }
    }
    for (const att of msg.attachments ?? []) chars += att.contextText?.length ?? 0;
  }
  return chars;
}

/** Tool schemas of connected, enabled MCP servers as Goose sends them to the model. */
export function toolSchemaChars(servers: McpServerStatus[]): number {
  let chars = 0;
  for (const s of servers) {
    if (!s.enabled || s.state !== 'connected') continue;
    for (const tool of s.tools) chars += tool.fullName.length + tool.description.length + JSON.stringify(tool.inputSchema ?? {}).length;
  }
  return chars;
}

/** Enabled skills cost their name + description always and their SKILL.md body once loaded. */
export function skillChars(skills: SkillDescriptor[], loadedSkillNames: Set<string>): { count: number; chars: number } {
  const enabled = skills.filter((s) => s.enabled);
  let chars = 0;
  for (const s of enabled) {
    chars += s.name.length + s.description.length;
    if (loadedSkillNames.has(s.name.toLowerCase()) || loadedSkillNames.has(s.slug.toLowerCase())) chars += s.body.length;
  }
  return { count: enabled.length, chars };
}

export interface ContextInputs {
  windowTokens: number;
  /** Engine-reported percent of the window in use (0 when unknown). */
  percent: number;
  systemPromptChars: number;
  toolChars: number;
  skills: { count: number; chars: number };
  messageChars: number;
}

export function computeContextBreakdown(input: ContextInputs): ContextBreakdown {
  const windowTokens = Math.max(1, input.windowTokens);
  const known: Array<Omit<ContextRow, 'percent'>> = [
    { id: 'systemPrompt', tokens: estimateTokens(input.systemPromptChars) },
    { id: 'systemTools', tokens: estimateTokens(input.toolChars) },
    { id: 'skills', tokens: estimateTokens(input.skills.chars), count: input.skills.count },
    { id: 'messages', tokens: estimateTokens(input.messageChars) },
  ];
  const knownSum = known.reduce((sum, r) => sum + r.tokens, 0);
  const reported = input.percent > 0;
  const reportedTokens = Math.round((Math.min(100, input.percent) / 100) * windowTokens);
  const usedTokens = reported ? Math.max(reportedTokens, 0) : knownSum;
  const other = Math.max(0, usedTokens - knownSum);
  const rows = [...known, { id: 'other' as const, tokens: other }].map((r) => ({
    ...r,
    percent: Math.round((r.tokens / windowTokens) * 1000) / 10,
  }));
  const shownTokens = Math.max(usedTokens, knownSum);
  const percent = Math.min(100, Math.round((shownTokens / windowTokens) * 100));
  return { windowTokens, usedTokens: shownTokens, percent, rows, reported };
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}
