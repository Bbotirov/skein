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

export interface UpdateSkillInput {
  slug: string;
  name: string;
  description: string;
  body: string;
  cwd?: string;
}

export interface RulesValidationResult {
  ok: boolean;
  warnings: string[];
  charCount: number;
  lineCount: number;
}

export function validateRulesContent(content: string): RulesValidationResult {
  const warnings: string[] = [];
  const charCount = content.length;
  const lineCount = content ? content.split(/\r?\n/).length : 0;
  if (charCount > 32000) {
    warnings.push('lengthExceeded');
  }
  const fenceMatches = content.match(/```/g);
  if (fenceMatches && fenceMatches.length % 2 !== 0) {
    warnings.push('unclosedFence');
  }
  return {
    ok: warnings.length === 0,
    warnings,
    charCount,
    lineCount,
  };
}

