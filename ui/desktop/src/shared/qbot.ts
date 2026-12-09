import type { ThinkingEffort } from './settings';

export const QBOT_AVATAR_IDS = ['qoduck-01', 'qoduck-02', 'qoduck-03', 'qoduck-04'] as const;
export type QBotAvatarId = (typeof QBOT_AVATAR_IDS)[number];

export const QBOT_AVAILABLE_TOOLS = [
  'Read',
  'Write',
  'Edit',
  'Bash',
  'Glob',
  'Grep',
  'WebFetch',
  'TodoWrite',
  'MCP',
] as const;

export interface QBotRecord {
  id: string;
  name: string;
  avatar: QBotAvatarId;
  description: string;
  systemPrompt: string;
  modelId: string;
  effort: ThinkingEffort;
  tools: string[];
  workspace?: string;
  createdAt: string;
  updatedAt: string;
}

export interface QBotCreateInput {
  name: string;
  avatar?: QBotAvatarId;
  description?: string;
  systemPrompt: string;
  modelId?: string;
  effort?: ThinkingEffort;
  tools?: string[];
  workspace?: string;
}

export interface QBotUpdateInput {
  name?: string;
  avatar?: QBotAvatarId;
  description?: string;
  systemPrompt?: string;
  modelId?: string;
  effort?: ThinkingEffort;
  tools?: string[];
  workspace?: string;
}
