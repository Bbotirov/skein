import path from 'node:path';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { SkillDescriptor } from '../../shared/knowledge';
import {
  BUILTIN_AGENTS,
  COMMAND_NAMES,
  SLASH_ACTIONS,
  buildSlashItems,
  chipFromItem,
  composeSlashPrompt,
  filterSlashItems,
  slashQuery,
} from '../components/composer/slashItems';

function skill(slug: string, pack: string, enabled = true): SkillDescriptor {
  return { name: slug, slug, pack, enabled, description: `${slug} description`, dirPath: '', skillMdPath: '', body: '', source: 'global' };
}

describe('slash palette', () => {
  it('opens only for a single /word token', () => {
    expect(slashQuery('/')).toBe('');
    expect(slashQuery('/rese')).toBe('rese');
    expect(slashQuery('/security-scan')).toBe('security-scan');
    expect(slashQuery('hello /plan')).toBeNull();
    expect(slashQuery('/plan now')).toBeNull();
  });

  it('groups actions, commands in pack order, enabled skills and agents', () => {
    const items = buildSlashItems(
      [skill('build', 'commands'), skill('plan', 'commands'), skill('react-patterns', 'frontend'), skill('off', 'frontend', false)],
      [{ name: 'researcher', description: 'project researcher', file: 'C:/w/.agents/agents/researcher.md', origin: '.agents/agents' }],
    );
    expect(items.slice(0, 2).map((i) => i.action)).toEqual(['compact', 'clear']);
    expect(items.filter((i) => i.category === 'commands' && !i.action).map((i) => i.name)).toEqual(['plan', 'build']);
    expect(items.filter((i) => i.category === 'skills').map((i) => i.name)).toEqual(['react-patterns']);
    const agents = items.filter((i) => i.category === 'agents');
    expect(agents[0]).toMatchObject({ name: 'researcher', agentFile: 'C:/w/.agents/agents/researcher.md' });
    expect(agents.filter((a) => a.name === 'researcher')).toHaveLength(1);
    expect(agents.length).toBe(BUILTIN_AGENTS.length);
  });

  it('filters by name before description and by category', () => {
    const items = buildSlashItems([skill('review', 'commands'), skill('code-review', 'quality')], []);
    expect(filterSlashItems(items, 'research').map((i) => i.name)).toEqual(['researcher']);
    expect(filterSlashItems(items, 'review').map((i) => i.name).slice(0, 2)).toEqual(['review', 'code-review']);
    expect(filterSlashItems(items, '', 'agents').every((i) => i.category === 'agents')).toBe(true);
    expect(filterSlashItems(items, 'zzz-nothing')).toEqual([]);
  });

  it('composes load_skill and delegate instructions from chips', () => {
    const items = buildSlashItems([skill('plan', 'commands')], [], SLASH_ACTIONS);
    const plan = items.find((i) => i.name === 'plan')!;
    const researcher = items.find((i) => i.name === 'researcher')!;
    const text = composeSlashPrompt([chipFromItem(plan), chipFromItem(researcher)], 'add login');
    expect(text).toContain('load the `plan` skill with load_skill');
    expect(text).toContain('delegate tool');
    expect(text.startsWith('add login\n\n')).toBe(true);
    expect(text.startsWith('/')).toBe(false);
    expect(composeSlashPrompt([], '  hi  ')).toBe('hi');
    expect(composeSlashPrompt([chipFromItem(plan)], '').startsWith('Run /plan on the current workspace.')).toBe(true);
  });

  it('ships a SKILL.md for every command of the Command Pack', () => {
    const dir = path.resolve(__dirname, '..', '..', '..', 'resources', 'starter-skills', 'commands');
    for (const name of COMMAND_NAMES) {
      const md = fs.readFileSync(path.join(dir, name, 'SKILL.md'), 'utf8');
      expect(md.charCodeAt(0)).not.toBe(0xfeff);
      expect(md).toContain(`name: skein-${name}\n`);
      expect(md).toContain(`trigger: /${name}`);
    }
  });
});
