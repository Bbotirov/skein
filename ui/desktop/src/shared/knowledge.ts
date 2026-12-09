export type MemoryScope = 'global' | 'project';

export interface MemoryEntry {
  slug: string;
  scope: MemoryScope;
  title: string;
  category: string;
  summary: string;
  content: string;
  filePath: string;
  updatedAt: string;
}

export interface SaveMemoryInput {
  slug?: string;
  scope: MemoryScope;
  title: string;
  category?: string;
  summary: string;
  content: string;
  cwd?: string;
}

export interface RuleDoc {
  source: 'global' | 'project';
  path: string;
  content: string;
}

export interface SkillDescriptor {
  name: string;
  slug: string;
  pack: string;
  enabled: boolean;
  description: string;
  allowedTools?: string[];
  dirPath: string;
  skillMdPath: string;
  body: string;
  source: 'global' | 'project';
}

export interface CreateSkillInput {
  name: string;
  description: string;
  body: string;
  allowedTools?: string[];
}

export interface AgentProfile {
  name: string;
  slug: string;
  description: string;
  skills: string[];
  mcpServers: string[];
  systemPrompt: string;
  filePath: string;
}

export interface SaveAgentInput {
  slug?: string;
  name: string;
  description: string;
  skills?: string[];
  mcpServers?: string[];
  systemPrompt: string;
}
