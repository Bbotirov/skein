export type MemoryScope = 'global' | 'project';

export interface MemoryEntry {
  slug: string;
  scope: MemoryScope;
  title: string;
  category: string;
  summary: string;
  content: string;
  source?: string;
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
  source?: string;
  cwd?: string;
}

export interface RuleDoc {
  source: 'global' | 'project';
  path: string;
  content: string;
  /** S25: path relative to the task folder (nested AGENTS.md / CLAUDE.md, .cursor/rules/*). */
  relPath?: string;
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

