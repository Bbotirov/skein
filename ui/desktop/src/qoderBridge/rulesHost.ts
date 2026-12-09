import fs from 'node:fs';
import path from 'node:path';
import type { RuleDoc } from '../shared/knowledge';
import { writeUtf8NoBom } from './providerConfig';

export function getGlobalRulesPath(dataDir: string): string {
  return path.join(dataDir, 'rules', 'AGENTS.md');
}

function readUtf8IfFile(filePath: string): string | null {
  try {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      return null;
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    return raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  } catch {
    return null;
  }
}

export function loadRules(dataDir: string, cwd?: string): RuleDoc[] {
  const docs: RuleDoc[] = [];
  const globalPath = getGlobalRulesPath(dataDir);
  const globalContent = readUtf8IfFile(globalPath) ?? '';
  docs.push({
    source: 'global',
    path: globalPath,
    content: globalContent,
  });

  if (cwd && cwd.trim()) {
    const resolvedCwd = path.resolve(cwd.trim());
    const candidates = [
      path.join(resolvedCwd, 'AGENTS.md'),
      path.join(resolvedCwd, '.goosehints'),
      path.join(resolvedCwd, '.qoder', 'AGENTS.md'),
    ];
    const seen = new Set<string>();
    for (const candidate of candidates) {
      const normalized = path.normalize(candidate).toLowerCase();
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      const content = readUtf8IfFile(candidate);
      if (content !== null && content.trim().length > 0) {
        docs.push({
          source: 'project',
          path: candidate,
          content,
        });
      }
    }
  }

  return docs;
}

export function saveGlobalRules(dataDir: string, content: string): RuleDoc {
  const globalPath = getGlobalRulesPath(dataDir);
  writeUtf8NoBom(globalPath, content);
  return {
    source: 'global',
    path: globalPath,
    content: content.charCodeAt(0) === 0xfeff ? content.slice(1) : content,
  };
}

export function composeRulesSystemPrompt(
  dataDir: string,
  cwd?: string,
  extraSystemPrompt?: string,
): string {
  const docs = loadRules(dataDir, cwd);
  const sections: string[] = [];

  for (const doc of docs) {
    const trimmed = doc.content.trim();
    if (!trimmed) continue;
    if (doc.source === 'global') {
      sections.push(`# Global Skein Rules\n${trimmed}`);
    } else {
      sections.push(`# Project Rules (${path.basename(doc.path)})\n${trimmed}`);
    }
  }

  const extra = extraSystemPrompt?.trim();
  if (extra) {
    sections.push(`# Session Instructions\n${extra}`);
  }

  return sections.join('\n\n').trim();
}
