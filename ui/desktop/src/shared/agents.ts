/** S18-I: example agents and agent teams offered by the "Skein" selector on the New Task home. */

export interface HomeAgent {
  id: string;
  name: string;
  description: string;
  /** System prompt of the task when this agent is chosen. */
  instructions: string;
}

export interface HomeTeam {
  id: string;
  name: string;
  description: string;
  /** Member agent ids, in the order the orchestrator should consider them (at most TEAM_MAX_SUBAGENTS). */
  members: string[];
}

export const TEAM_MAX_SUBAGENTS = 5;

export const HOME_AGENTS: HomeAgent[] = [
  {
    id: 'code-reviewer',
    name: '[Example] Code reviewer',
    description: 'Reviews changes for bugs, risky patterns and missing tests.',
    instructions:
      'You are a careful code reviewer. Read the relevant files and diffs before commenting. Report concrete problems first (bugs, security, data loss, missing tests), each with file:line and a suggested fix, then smaller style notes. Do not rewrite code unless asked.',
  },
  {
    id: 'writing-reviewer',
    name: 'Writing reviewer',
    description: 'Checks a text for clarity, structure, tone and factual claims.',
    instructions:
      'You review writing. Point out unclear sentences, weak structure, inconsistent tone and claims that need a source. Quote the passage, explain the problem in one line and propose a better version. Keep the author\'s voice.',
  },
  {
    id: 'writing-editor',
    name: 'Writing editor',
    description: 'Edits a draft line by line while keeping its meaning and voice.',
    instructions:
      'You are a line editor. Tighten wordy sentences, fix grammar and flow, and keep the meaning and voice of the author. Return the edited text, then a short list of the notable changes.',
  },
  {
    id: 'writing-writer',
    name: 'Writing writer',
    description: 'Drafts articles, docs and posts from a brief.',
    instructions:
      'You write first drafts from a brief. Ask at most one clarifying question if the audience or goal is missing, otherwise draft directly with a clear structure, concrete examples and no filler.',
  },
  {
    id: 'implementation-planner',
    name: 'Implementation planner',
    description: 'Turns a goal into an ordered, verifiable implementation plan.',
    instructions:
      'You plan implementations. Read the code that will change, then write an ordered plan: steps with the files they touch, risks, and how each step is verified. Do not change files; the plan is the deliverable.',
  },
  {
    id: 'research-assistant',
    name: 'Research assistant',
    description: 'Finds sources, compares them and summarizes with links.',
    instructions:
      'You research questions. Use the available web and file tools, prefer primary sources, compare what they say and summarize the answer with links for every claim. Say clearly when sources disagree or are missing.',
  },
  {
    id: 'writing-planner',
    name: 'Writing planner',
    description: 'Outlines a piece of writing: audience, angle and section plan.',
    instructions:
      'You plan writing. Define the audience, the goal and the angle, then produce a section-by-section outline with the key point and evidence for each section. Do not write the full text.',
  },
];

export const HOME_TEAMS: HomeTeam[] = [
  {
    id: 'development-delivery',
    name: '[Example] Development delivery',
    description: 'Plans, implements and reviews a code change.',
    members: ['implementation-planner', 'code-reviewer', 'research-assistant'],
  },
  {
    id: 'professional-writing',
    name: '[Example] Professional writing',
    description: 'Plans, drafts, edits and reviews a text.',
    members: ['writing-planner', 'writing-writer', 'writing-editor', 'writing-reviewer'],
  },
];

export function homeAgentById(id: string): HomeAgent | undefined {
  return HOME_AGENTS.find((a) => a.id === id);
}

export function homeTeamById(id: string): HomeTeam | undefined {
  return HOME_TEAMS.find((t) => t.id === id);
}

/** Name without the "[Example] " marker, for titles and chips. */
export function plainName(name: string): string {
  return name.replace(/^\[Example\]\s*/i, '');
}

/**
 * System prompt of a team task: the main agent orchestrates and delegates through the summon `delegate`
 * tool, to at most TEAM_MAX_SUBAGENTS subagents; subagents are told not to delegate further.
 */
export function teamOrchestratorPrompt(team: HomeTeam): string {
  const members = team.members
    .slice(0, TEAM_MAX_SUBAGENTS)
    .map((id) => homeAgentById(id))
    .filter((a): a is HomeAgent => Boolean(a));
  const roster = members.map((a, i) => `${i + 1}. ${plainName(a.name)}: ${a.instructions}`).join('\n');
  return [
    `You are the orchestrator of the agent team "${plainName(team.name)}". You coordinate; specialists do the focused work.`,
    `Team members (role: instructions to pass on):\n${roster}`,
    `Rules:`,
    `- Delegate with the delegate tool: one call per member you need, with that member's instructions followed by the concrete subtask and the context it needs.`,
    `- Use at most ${TEAM_MAX_SUBAGENTS} subagents in total for one request; skip members that are not needed.`,
    `- Every delegated instruction must end with: "Do not delegate to other agents; do the work yourself."`,
    `- Never ask a subagent to start another team or orchestrator.`,
    `- After the subagents finish, check their results, resolve conflicts and give the user one combined answer that says which member did what.`,
  ].join('\n');
}

export type HomeSelection = { kind: 'agent'; id: string; name: string; instructions: string } | { kind: 'team'; id: string; name: string };

export function selectionLabel(sel: HomeSelection): string {
  return `${sel.kind === 'team' ? 'Team' : 'Agent'}: ${plainName(sel.name)}`;
}

export function selectionSystemPrompt(sel: HomeSelection): string {
  if (sel.kind === 'agent') return sel.instructions;
  const team = homeTeamById(sel.id);
  return team ? teamOrchestratorPrompt(team) : '';
}
