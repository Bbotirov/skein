import type { ToolCallItem, TranscriptMessage } from './chat';

export const RESUME_AFTER_STOP_PROMPT =
  'Continue from where you were interrupted and finish the remaining steps.';

export function buildRetryToolPrompt(
  tool: Pick<ToolCallItem, 'name' | 'summary' | 'error'>,
): string {
  const parts = [`Retry failed tool "${tool.name}"`];
  const summary = tool.summary?.trim();
  if (summary) {
    parts.push(`target: ${summary.slice(0, 200)}`);
  }
  const err = tool.error?.trim();
  if (err) {
    parts.push(`previous error: ${err.slice(0, 200)}`);
  }
  return parts.join(' — ');
}

export function findLastUserMessageIndex(messages: readonly TranscriptMessage[]): number {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m.role === 'user' && !m.isSidechain) {
      return i;
    }
  }
  return -1;
}
