import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { RULES_LIMITS, composeRulesSystemPrompt, getGlobalRulesPath, loadRules, saveGlobalRules } from '../rulesHost';

describe('rulesHost', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir && fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  function makeTempDir(prefix: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  it('saves and reads global rules as UTF-8 without BOM and merges project AGENTS.md + .goosehints', () => {
    const dataDir = makeTempDir('skein-rules-data-');
    const projectDir = makeTempDir('skein-rules-proj-');

    const saved = saveGlobalRules(dataDir, '\uFEFFAlways verify assumptions.');
    expect(saved.source).toBe('global');
    expect(saved.path).toBe(getGlobalRulesPath(dataDir));

    const bytes = fs.readFileSync(saved.path);
    expect(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf).toBe(false);

    fs.writeFileSync(path.join(projectDir, 'AGENTS.md'), 'Use pnpm test:run in repo root.', 'utf8');
    fs.writeFileSync(path.join(projectDir, '.goosehints'), 'Never touch external folders.', 'utf8');

    const docs = loadRules(dataDir, projectDir);
    expect(docs).toHaveLength(3);
    expect(docs[0].source).toBe('global');
    expect(docs[1].source).toBe('project');
    expect(docs[1].path).toContain('AGENTS.md');
    expect(docs[2].source).toBe('project');
    expect(docs[2].path).toContain('.goosehints');

    const prompt = composeRulesSystemPrompt(dataDir, projectDir, 'Focus on S16-2.');
    expect(prompt).toContain('# Global Skein Rules');
    expect(prompt).toContain('Always verify assumptions.');
    expect(prompt).toContain('# Project Rules (AGENTS.md)');
    expect(prompt).toContain('Use pnpm test:run in repo root.');
    expect(prompt).toContain('# Project Rules (.goosehints)');
    expect(prompt).toContain('Never touch external folders.');
    expect(prompt).toContain('# Session Instructions');
    expect(prompt).toContain('Focus on S16-2.');
  });

  it('returns empty composed prompt when neither global nor project rules exist', () => {
    const dataDir = makeTempDir('skein-rules-empty-data-');
    const projectDir = makeTempDir('skein-rules-empty-proj-');

    const docs = loadRules(dataDir, projectDir);
    expect(docs).toHaveLength(1);
    expect(docs[0].source).toBe('global');
    expect(docs[0].content).toBe('');
    expect(composeRulesSystemPrompt(dataDir, projectDir)).toBe('');
  });

  it('S25: reads CLAUDE.md, .cursorrules, .cursor/rules and nested AGENTS.md/CLAUDE.md with scope labels', () => {
    const dataDir = makeTempDir('skein-rules-s25-data-');
    const projectDir = makeTempDir('skein-rules-s25-proj-');
    fs.writeFileSync(path.join(projectDir, 'CLAUDE.md'), 'Claude root rule.', 'utf8');
    fs.writeFileSync(path.join(projectDir, '.cursorrules'), 'Cursor root rule.', 'utf8');
    fs.mkdirSync(path.join(projectDir, '.cursor', 'rules'), { recursive: true });
    fs.writeFileSync(path.join(projectDir, '.cursor', 'rules', 'style.mdc'), 'Cursor mdc rule.', 'utf8');
    fs.mkdirSync(path.join(projectDir, 'packages', 'api'), { recursive: true });
    fs.writeFileSync(path.join(projectDir, 'packages', 'api', 'AGENTS.md'), 'API nested rule.', 'utf8');
    fs.mkdirSync(path.join(projectDir, 'web'), { recursive: true });
    fs.writeFileSync(path.join(projectDir, 'web', 'CLAUDE.md'), 'Web nested rule.', 'utf8');
    fs.mkdirSync(path.join(projectDir, 'node_modules', 'dep'), { recursive: true });
    fs.writeFileSync(path.join(projectDir, 'node_modules', 'dep', 'AGENTS.md'), 'SHOULD NOT LOAD', 'utf8');
    fs.mkdirSync(path.join(projectDir, 'a', 'b', 'c', 'd'), { recursive: true });
    fs.writeFileSync(path.join(projectDir, 'a', 'b', 'c', 'd', 'AGENTS.md'), 'TOO DEEP', 'utf8');

    const docs = loadRules(dataDir, projectDir);
    const rels = docs.filter((d) => d.source === 'project').map((d) => d.relPath);
    expect(rels).toEqual(['CLAUDE.md', '.cursorrules', '.cursor/rules/style.mdc', 'packages/api/AGENTS.md', 'web/CLAUDE.md']);

    const prompt = composeRulesSystemPrompt(dataDir, projectDir);
    expect(prompt).toContain('# Project Rules (CLAUDE.md)');
    expect(prompt).toContain('# Project Rules (.cursorrules)');
    expect(prompt).toContain('# Project Rules (.cursor/rules/style.mdc)');
    expect(prompt).toContain('# Project Rules (packages/api/AGENTS.md — applies to packages/api/)');
    expect(prompt).toContain('Web nested rule.');
    expect(prompt).not.toContain('SHOULD NOT LOAD');
    expect(prompt).not.toContain('TOO DEEP');
  });

  it('S25: limits nested files, truncates big files and caps the total size', () => {
    const dataDir = makeTempDir('skein-rules-s25l-data-');
    const projectDir = makeTempDir('skein-rules-s25l-proj-');
    fs.writeFileSync(path.join(projectDir, 'AGENTS.md'), 'x'.repeat(RULES_LIMITS.fileChars + 500), 'utf8');
    for (let i = 0; i < RULES_LIMITS.nestedFiles + 4; i += 1) {
      const dir = path.join(projectDir, `pkg${String(i).padStart(2, '0')}`);
      fs.mkdirSync(dir);
      fs.writeFileSync(path.join(dir, 'AGENTS.md'), `rule ${i} ` + 'y'.repeat(9_000), 'utf8');
    }
    const docs = loadRules(dataDir, projectDir).filter((d) => d.source === 'project');
    expect(docs[0].content).toContain('[… truncated: 500 more characters in AGENTS.md]');
    const nested = docs.slice(1);
    expect(nested.length).toBeLessThanOrEqual(RULES_LIMITS.nestedFiles);
    const total = docs.reduce((n, d) => n + d.content.replace(/\n\[… truncated[^\]]*\]$/, '').length, 0);
    expect(total).toBeLessThanOrEqual(RULES_LIMITS.totalChars);
    expect(nested.at(-1)?.content).toContain('truncated');
  });
});
