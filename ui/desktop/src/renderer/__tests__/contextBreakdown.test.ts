import { describe, expect, it } from 'vitest';
import type { TranscriptMessage } from '../../shared/chat';
import type { SkillDescriptor } from '../../shared/knowledge';
import type { McpServerStatus } from '../../shared/mcp';
import {
  computeContextBreakdown,
  estimateTokens,
  formatTokens,
  messageChars,
  skillChars,
  toolSchemaChars,
} from '../components/composer/contextBreakdown';

describe('context window breakdown', () => {
  it('returns five rows and puts the unexplained remainder into Other', () => {
    const b = computeContextBreakdown({
      windowTokens: 100_000,
      percent: 10,
      systemPromptChars: 4000,
      toolChars: 8000,
      skills: { count: 3, chars: 400 },
      messageChars: 20_000,
    });
    expect(b.rows.map((r) => r.id)).toEqual(['systemPrompt', 'systemTools', 'skills', 'messages', 'other']);
    expect(b.rows.find((r) => r.id === 'skills')?.count).toBe(3);
    expect(b.rows.find((r) => r.id === 'other')?.tokens).toBe(10_000 - 1000 - 2000 - 100 - 5000);
    expect(b.percent).toBe(10);
    expect(b.reported).toBe(true);
  });

  it('never shows a header percent below the sum of its own rows', () => {
    const b = computeContextBreakdown({ windowTokens: 100_000, percent: 1, systemPromptChars: 0, toolChars: 40_000, skills: { count: 1, chars: 0 }, messageChars: 0 });
    expect(b.usedTokens).toBe(10_000);
    expect(b.percent).toBe(10);
  });

  it('falls back to the sum of estimates when the engine reported nothing', () => {
    const b = computeContextBreakdown({ windowTokens: 10_000, percent: 0, systemPromptChars: 4000, toolChars: 0, skills: { count: 0, chars: 0 }, messageChars: 0 });
    expect(b.usedTokens).toBe(1000);
    expect(b.percent).toBe(10);
    expect(b.rows.find((r) => r.id === 'other')?.tokens).toBe(0);
  });

  it('estimates messages, tool schemas and skills from real content', () => {
    const msgs = [
      { id: 'u', role: 'user', timestamp: '', blocks: [{ type: 'text', text: 'abcd' }] },
      { id: 'a', role: 'assistant', timestamp: '', blocks: [{ type: 'tool_group', tools: [{ id: 't', name: 'Bash', status: 'done', input: { c: 1 }, output: 'xy' }] }] },
    ] as unknown as TranscriptMessage[];
    expect(messageChars(msgs)).toBe(4 + JSON.stringify({ c: 1 }).length + 2);
    const servers = [
      { name: 'a', enabled: true, state: 'connected', tools: [{ name: 't', fullName: 'a__t', description: 'd', inputSchema: {} }] },
      { name: 'b', enabled: false, state: 'connected', tools: [{ name: 't', fullName: 'b__t', description: 'd', inputSchema: {} }] },
    ] as unknown as McpServerStatus[];
    expect(toolSchemaChars(servers)).toBe('a__t'.length + 1 + 2);
    const skill = (name: string, enabled: boolean) => ({ name, slug: name, enabled, description: 'dd', body: 'BODY' }) as unknown as SkillDescriptor;
    expect(skillChars([skill('plan', true), skill('x', false)], new Set())).toEqual({ count: 1, chars: 6 });
    expect(skillChars([skill('plan', true)], new Set(['plan']))).toEqual({ count: 1, chars: 10 });
  });

  it('formats tokens compactly', () => {
    expect(estimateTokens(9)).toBe(3);
    expect(formatTokens(950)).toBe('950');
    expect(formatTokens(1500)).toBe('1.5k');
    expect(formatTokens(128_000)).toBe('128k');
  });
});
