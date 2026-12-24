// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { composeRulesSystemPromptAsync, saveGlobalRules, saveProjectRules } from '../rulesHost';

const dir = path.join(process.cwd(), 'node_modules', '.cache', 'rules-compose-cache-test');
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('composeRulesSystemPromptAsync short TTL cache', () => {
  it('skips filesystem walk on repeat within TTL and invalidates immediately on save', async () => {
    const dataDir = path.join(dir, 'data');
    const cwd = path.join(dir, 'proj');
    fs.mkdirSync(cwd, { recursive: true });
    fs.writeFileSync(path.join(cwd, 'AGENTS.md'), 'rule one');
    const p1 = await composeRulesSystemPromptAsync(dataDir, cwd, 'extra');
    expect(p1).toContain('rule one');

    let readdirCalls = 0;
    const orig = fs.promises.readdir;
    vi.spyOn(fs.promises, 'readdir').mockImplementation((...args: Parameters<typeof fs.promises.readdir>) => {
      readdirCalls += 1;
      return Reflect.apply(orig, fs.promises, args);
    });
    const p2 = await composeRulesSystemPromptAsync(dataDir, cwd, 'extra');
    expect(p2).toBe(p1);
    expect(readdirCalls).toBe(0);
    vi.restoreAllMocks();

    // Saving via host invalidates immediately
    saveProjectRules(cwd, 'rule two updated');
    const p3 = await composeRulesSystemPromptAsync(dataDir, cwd, 'extra');
    expect(p3).toContain('rule two updated');

    saveGlobalRules(dataDir, 'global rule X');
    const p4 = await composeRulesSystemPromptAsync(dataDir, cwd, 'extra');
    expect(p4).toContain('global rule X');
  });
});
