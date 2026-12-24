// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import * as rules from '../rulesHost';

const dir = path.join(process.cwd(), 'node_modules', '.cache', 'rules-async-test');
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('async rule loading (non-blocking main thread)', () => {
  it('loadRulesAsync and composeRulesSystemPromptAsync match sync versions 1:1 with exact ordering and skips', async () => {
    const mod = rules as unknown as {
      loadRulesAsync?: typeof rules.loadRules;
      composeRulesSystemPromptAsync?: typeof rules.composeRulesSystemPrompt;
    };
    expect(typeof mod.loadRulesAsync).toBe('function');
    expect(typeof mod.composeRulesSystemPromptAsync).toBe('function');

    const dataDir = path.join(dir, 'data');
    const cwd = path.join(dir, 'project');
    fs.mkdirSync(path.join(dataDir, 'rules'), { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'rules', 'AGENTS.md'), '# Global\nAlways be concise.\n');
    fs.mkdirSync(path.join(cwd, '.cursor', 'rules'), { recursive: true });
    fs.mkdirSync(path.join(cwd, 'src', 'feature'), { recursive: true });
    fs.mkdirSync(path.join(cwd, 'node_modules', 'pkg'), { recursive: true });
    fs.mkdirSync(path.join(cwd, '.git'), { recursive: true });
    fs.writeFileSync(path.join(cwd, 'AGENTS.md'), '# Root agents\nRule root');
    fs.writeFileSync(path.join(cwd, '.cursor', 'rules', 'style.mdc'), 'rule cursor');
    fs.writeFileSync(path.join(cwd, 'src', 'AGENTS.md'), '# Src rules\nNested rule');
    fs.writeFileSync(path.join(cwd, 'src', 'feature', 'CLAUDE.md'), 'deep rule');
    fs.writeFileSync(path.join(cwd, 'node_modules', 'pkg', 'AGENTS.md'), 'must be ignored');
    fs.writeFileSync(path.join(cwd, '.git', 'AGENTS.md'), 'git must be ignored');

    const syncDocs = rules.loadRules(dataDir, cwd).map((d) => ({ ...d, path: path.basename(d.path) }));
    const asyncDocsRaw = await mod.loadRulesAsync!(dataDir, cwd);
    const asyncDocs = asyncDocsRaw.map((d) => ({ ...d, path: path.basename(d.path) }));
    expect(asyncDocs).toEqual(syncDocs);

    const syncComposed = rules.composeRulesSystemPrompt(dataDir, cwd, 'Session specific instruction');
    const asyncComposed = await mod.composeRulesSystemPromptAsync!(dataDir, cwd, 'Session specific instruction');
    expect(asyncComposed).toBe(syncComposed);
  });
});
