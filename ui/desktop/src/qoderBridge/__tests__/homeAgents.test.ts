import { describe, expect, it } from 'vitest';
import {
  HOME_AGENTS,
  HOME_TEAMS,
  plainName,
  selectionLabel,
  selectionSystemPrompt,
  TEAM_MAX_SUBAGENTS,
  teamOrchestratorPrompt,
} from '../../shared/agents';

describe('home agents and teams', () => {
  it('lists the seven example agents and two teams in the agreed order', () => {
    expect(HOME_AGENTS.map((a) => a.name)).toEqual([
      '[Example] Code reviewer',
      'Writing reviewer',
      'Writing editor',
      'Writing writer',
      'Implementation planner',
      'Research assistant',
      'Writing planner',
    ]);
    expect(HOME_TEAMS.map((t) => t.name)).toEqual(['[Example] Development delivery', '[Example] Professional writing']);
    for (const t of HOME_TEAMS) {
      expect(t.members.length).toBeLessThanOrEqual(TEAM_MAX_SUBAGENTS);
      for (const m of t.members) expect(HOME_AGENTS.some((a) => a.id === m)).toBe(true);
    }
  });

  it('team prompt delegates through summon, caps subagents and forbids recursion', () => {
    const p = teamOrchestratorPrompt(HOME_TEAMS[1]);
    expect(p).toContain('delegate tool');
    expect(p).toContain(`at most ${TEAM_MAX_SUBAGENTS} subagents`);
    expect(p).toContain('Do not delegate to other agents');
    expect(p).toContain('Writing planner');
  });

  it('labels and prompts follow the selection', () => {
    const agent = HOME_AGENTS[0];
    expect(selectionLabel({ kind: 'agent', id: agent.id, name: agent.name, instructions: agent.instructions })).toBe('Agent: Code reviewer');
    expect(selectionLabel({ kind: 'team', id: HOME_TEAMS[0].id, name: HOME_TEAMS[0].name })).toBe('Team: Development delivery');
    expect(selectionSystemPrompt({ kind: 'team', id: HOME_TEAMS[0].id, name: HOME_TEAMS[0].name })).toContain('orchestrator');
    expect(plainName('[Example] X')).toBe('X');
  });
});
