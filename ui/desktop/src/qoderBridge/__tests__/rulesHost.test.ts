import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { composeRulesSystemPrompt, getGlobalRulesPath, loadRules, saveGlobalRules } from '../rulesHost';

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
});
