import type { ToolCallItem, TranscriptMessage } from '../../../shared/chat';

export function isSubagentToolItem(tool: ToolCallItem): boolean {
  return tool.name === 'RunSubagent';
}

/** All delegate tool calls of a task, in transcript order (Task feed → Subagents). */
export function collectSubagentTools(
  messages: TranscriptMessage[],
): Array<{ tool: ToolCallItem; startedAt: number }> {
  const out: Array<{ tool: ToolCallItem; startedAt: number }> = [];
  for (const msg of messages) {
    if (msg.role !== 'assistant') continue;
    for (const block of msg.blocks) {
      if (block.type !== 'tool_group') continue;
      for (const tool of block.tools) {
        if (isSubagentToolItem(tool)) out.push({ tool, startedAt: block.startedAt });
      }
    }
  }
  return out;
}

/** Task runtime → Subagents toggle: hidden means delegate calls stay plain tool rows. */
export function splitToolsForSubagents(
  tools: ToolCallItem[],
  subagentsVisible: boolean,
): { subagentTools: ToolCallItem[]; otherTools: ToolCallItem[] } {
  if (!subagentsVisible) return { subagentTools: [], otherTools: tools };
  return {
    subagentTools: tools.filter(isSubagentToolItem),
    otherTools: tools.filter((tool) => !isSubagentToolItem(tool)),
  };
}
