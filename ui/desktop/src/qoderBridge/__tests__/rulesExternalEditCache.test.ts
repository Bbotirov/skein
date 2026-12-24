// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { composeRulesSystemPromptAsync } from '../rulesHost';

const dir = path.join(process.cwd(), 'node_modules', '.cache', 'rules-ext-edit-cache-test');
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('rules async cache invalidates immediately on external file edit', () => {
  it('detects direct on-disk edit of root AGENTS.md without calling saveProjectRules', async () => {
    const dataDir = path.join(dir, 'data');
    const cwd = path.join(dir, 'proj');
    fs.mkdirSync(cwd, { recursive: true });
    const file = path.join(cwd, 'AGENTS.md');
    fs.writeFileSync(file, 'EXTERNAL_RULE_ALPHA');

    const s1 = await composeRulesSystemPromptAsync(dataDir, cwd);
    expect(s1).toContain('EXTERNAL_RULE_ALPHA');

    // Simulate external editor write (e.g. user/notepad/E2E script) right away without saveProjectRules
    fs.writeFileSync(file, 'EXTERNAL_RULE_BETA_CHANGED');
    const future = new Date(Date.now() + 30_000);
    fs.utimesSync(file, future, future);

    const s2 = await composeRulesSystemPromptAsync(dataDir, cwd);
    expect(s2).toContain('EXTERNAL_RULE_BETA_CHANGED');
    expect(s2).not.toContain('EXTERNAL_RULE_ALPHA');
  });
});
