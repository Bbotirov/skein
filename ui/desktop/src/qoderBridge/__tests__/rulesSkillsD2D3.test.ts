import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { validateRulesContent } from '../../shared/knowledge';
import { loadRules, saveProjectRules } from '../rulesHost';
import { createSkill, getSkill, updateSkill } from '../skillsHost';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('D2/D3 project rules & skill update', () => {
  it('validates rules content and detects unclosed fences or excessive length', () => {
    const ok = validateRulesContent('# Rules\n```ts\nconst x = 1;\n```\n');
    expect(ok.ok).toBe(true);
    expect(ok.warnings).toEqual([]);

    const badFence = validateRulesContent('# Broken\n```ts\nconst x = 1;');
    expect(badFence.ok).toBe(false);
    expect(badFence.warnings).toContain('unclosedFence');

    const huge = validateRulesContent('a'.repeat(32_500));
    expect(huge.warnings).toContain('lengthExceeded');
  });

  it('writes UTF-8 no-BOM project AGENTS.md cleanly via saveProjectRules', () => {
    const dataDir = makeTempDir('skein-d2-data-');
    const wsDir = makeTempDir('skein-d2-ws-');
    const doc = saveProjectRules(wsDir, '\uFEFF# Repo Rules\nAlways test.');
    expect(doc.source).toBe('project');
    expect(doc.relPath).toBe('AGENTS.md');
    const raw = fs.readFileSync(path.join(wsDir, 'AGENTS.md'), 'utf8');
    expect(raw.charCodeAt(0)).not.toBe(0xfeff);
    expect(raw).toContain('# Repo Rules');
    const loaded = loadRules(dataDir, wsDir);
    expect(loaded.some((d) => d.source === 'project' && d.content.includes('# Repo Rules'))).toBe(true);
  });

  it('updates an existing custom skill in place', () => {
    const dataDir = makeTempDir('skein-d3-data-');
    const created = createSkill(dataDir, {
      name: 'Release Helper',
      description: 'Initial desc',
      body: 'Step 1',
    });
    const updated = updateSkill(dataDir, {
      slug: created.slug,
      name: 'Release Helper v2',
      description: 'Updated desc',
      body: 'Step 1\nStep 2',
    });
    expect(updated.name).toBe('Release Helper v2');
    expect(updated.description).toBe('Updated desc');
    expect(updated.body).toContain('Step 2');
    expect(getSkill(dataDir, created.slug)?.name).toBe('Release Helper v2');
  });
});
