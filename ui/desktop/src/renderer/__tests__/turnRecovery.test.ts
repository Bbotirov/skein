import { describe, expect, it } from 'vitest';
import type { TranscriptMessage } from '../../shared/chat';
import {
  RESUME_AFTER_STOP_PROMPT,
  buildRetryToolPrompt,
  findLastUserMessageIndex,
} from '../../shared/turnRecovery';

function msg(role: 'user' | 'assistant', opts?: { isSidechain?: boolean }): TranscriptMessage {
  return {
    id: `${role}-${Math.random()}`,
    role,
    timestamp: '2026-12-13T12:00:00.000Z',
    blocks: [{ type: 'text', text: role }],
    isSidechain: opts?.isSidechain,
  };
}

describe('turnRecovery', () => {
  it('builds a descriptive retry prompt from tool name, summary, and error', () => {
    expect(buildRetryToolPrompt({ name: 'shell', summary: 'npm test', error: 'ENOENT' })).toBe(
      'Retry failed tool "shell" — target: npm test — previous error: ENOENT',
    );
    expect(buildRetryToolPrompt({ name: 'read_file', summary: '' })).toBe(
      'Retry failed tool "read_file"',
    );
    expect(RESUME_AFTER_STOP_PROMPT).toContain('Continue');
  });

  it('finds the last non-sidechain user message index', () => {
    expect(findLastUserMessageIndex([])).toBe(-1);
    const list = [
      msg('user'),
      msg('assistant'),
      msg('user'),
      msg('user', { isSidechain: true }),
      msg('assistant'),
    ];
    expect(findLastUserMessageIndex(list)).toBe(2);
  });
});
