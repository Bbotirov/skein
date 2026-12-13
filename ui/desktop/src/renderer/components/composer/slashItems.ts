import type { SkillDescriptor } from '../../../shared/knowledge';
import type { LocalSubagentProfile } from '../../../shared/subagents';

/** "/" palette in the composer: Command Pack commands, enabled skills, subagents and two task actions. */

export type SlashCategory = 'commands' | 'skills' | 'agents';

export type SlashAction = 'compact' | 'clear';

export interface SlashItem {
  id: string;
  category: SlashCategory;
  /** What the user types after "/". */
  name: string;
  description: string;
  /** commands/skills: the Goose skill name for `load_skill`. */
  skill?: string;
  /** agents: profile file for project agents; absent for built-in agents. */
  agentFile?: string;
  /** agents: persona instructions for built-in agents. */
  agentInstructions?: string;
  /** Task actions run at once instead of becoming a chip. */
  action?: SlashAction;
}

export type SlashChip = Pick<SlashItem, 'id' | 'category' | 'name' | 'skill' | 'agentFile' | 'agentInstructions'>;

export const COMMAND_PACK = 'commands';

export const COMMAND_NAMES = [
  'plan',
  'build',
  'test',
  'review',
  'commit',
  'pr',
  'ship',
  'deploy',
  'debug',
  'audit',
  'checkpoint',
  'handoff',
  'docs',
  'security-scan',
  'deps',
] as const;

export interface BuiltinAgent {
  name: string;
  description: string;
  instructions: string;
}

export const BUILTIN_AGENTS: BuiltinAgent[] = [
  {
    name: 'researcher',
    description: 'Researches a question across the codebase and the web and reports findings with sources.',
    instructions:
      'You are a research subagent. Investigate the question thoroughly: read the relevant code, search the web when it helps, and return a concise report with concrete findings, file paths and source URLs. Do not edit files.',
  },
  {
    name: 'code-reviewer',
    description: 'Reviews the current changes for bugs, security issues and maintainability.',
    instructions:
      'You are a code review subagent. Read the current git diff and the surrounding code, then return findings ranked by severity with file:line, the failure scenario and a fix. Do not edit files.',
  },
  {
    name: 'planner',
    description: 'Turns a goal into an ordered, file-level implementation plan with risks.',
    instructions:
      'You are a planning subagent. Read the code the goal touches and return an ordered implementation plan: steps with files, risks and a verification checklist. Do not edit files.',
  },
  {
    name: 'test-writer',
    description: 'Writes and runs tests for the code named in the task.',
    instructions:
      'You are a testing subagent. Find the project test runner, write focused tests for the code named in the task, run them and report the real results.',
  },
];

export const SLASH_ACTIONS: SlashItem[] = [
  { id: 'action:compact', category: 'commands', name: 'compact', description: '', action: 'compact' },
  { id: 'action:clear', category: 'commands', name: 'clear', description: '', action: 'clear' },
];

export function buildSlashItems(
  skills: SkillDescriptor[],
  agents: LocalSubagentProfile[],
  actions: SlashItem[] = SLASH_ACTIONS,
): SlashItem[] {
  const enabled = skills.filter((s) => s.enabled);
  const commands: SlashItem[] = enabled
    .filter((s) => s.pack === COMMAND_PACK)
    .sort((a, b) => COMMAND_NAMES.indexOf(a.slug as never) - COMMAND_NAMES.indexOf(b.slug as never))
    .map((s) => ({ id: `command:${s.slug}`, category: 'commands', name: s.slug, description: s.description, skill: s.name }));
  const skillItems: SlashItem[] = enabled
    .filter((s) => s.pack !== COMMAND_PACK)
    .map((s) => ({ id: `skill:${s.source}:${s.slug}`, category: 'skills', name: s.slug, description: s.description, skill: s.name }));
  const projectAgents: SlashItem[] = agents.map((a) => ({
    id: `agent:file:${a.file}`,
    category: 'agents',
    name: a.name,
    description: a.description ?? a.origin,
    agentFile: a.file,
  }));
  const taken = new Set(projectAgents.map((a) => a.name.toLowerCase()));
  const builtins: SlashItem[] = BUILTIN_AGENTS.filter((a) => !taken.has(a.name)).map((a) => ({
    id: `agent:builtin:${a.name}`,
    category: 'agents',
    name: a.name,
    description: a.description,
    agentInstructions: a.instructions,
  }));
  return [...actions, ...commands, ...skillItems, ...projectAgents, ...builtins];
}

/** The palette is open while the composer holds a single "/word" token. */
export function slashQuery(text: string): string | null {
  const m = /^\/([\w.:-]*)$/.exec(text);
  return m ? m[1] : null;
}

export interface SlashToken {
  query: string;
  /** Index of the "/" in the text. */
  start: number;
  /** Index just past the token. */
  end: number;
}

/** The "/word" token the caret sits in: at the start or after whitespace, anywhere in the text. */
export function slashTokenAt(text: string, caret: number): SlashToken | null {
  const at = Math.max(0, Math.min(caret, text.length));
  const m = /(^|\s)\/([\w.:-]*)$/.exec(text.slice(0, at));
  if (!m) return null;
  const rest = /^[\w.:-]*/.exec(text.slice(at))?.[0] ?? '';
  const start = m.index + m[1].length;
  return { query: m[2] + rest, start, end: at + rest.length };
}

/** Removes the token and joins the text around it with a single space. */
export function removeSlashToken(text: string, token: SlashToken): { text: string; caret: number } {
  const before = text.slice(0, token.start);
  const after = text.slice(token.end);
  const joined = before.endsWith(' ') && after.startsWith(' ') ? before + after.slice(1) : before + after;
  return { text: joined, caret: before.length };
}

export function filterSlashItems(items: SlashItem[], query: string, category: SlashCategory | 'all' = 'all'): SlashItem[] {
  const q = query.trim().toLowerCase();
  const inCategory = category === 'all' ? items : items.filter((i) => i.category === category);
  if (!q) return inCategory;
  const scored = inCategory
    .map((item) => {
      const name = item.name.toLowerCase();
      const desc = item.description.toLowerCase();
      const score = name === q ? 0 : name.startsWith(q) ? 1 : name.includes(q) ? 2 : desc.includes(q) ? 3 : -1;
      return { item, score };
    })
    .filter((x) => x.score >= 0);
  return scored.sort((a, b) => a.score - b.score).map((x) => x.item);
}

export function chipFromItem(item: SlashItem): SlashChip {
  const { id, category, name, skill, agentFile, agentInstructions } = item;
  return { id, category, name, skill, agentFile, agentInstructions };
}

/**
 * Turns chips into the text Goose receives. The text never starts with "/": Goose 1.62 treats a
 * leading "/name" as its own slash command and resolves it against every skill source, including
 * the user's home directories. Commands and skills run through Goose's `load_skill`;
 * agents through the summon `delegate` tool (project profiles by source name, built-ins by persona).
 */
export function composeSlashPrompt(chips: SlashChip[], text: string): string {
  const body = text.trim();
  if (chips.length === 0) return body;
  const lines: string[] = [];
  for (const chip of chips) {
    const label = chip.category === 'commands' ? 'Command' : 'Skill';
    if (chip.category === 'agents') {
      if (chip.agentFile) {
        lines.push(
          `Agent /${chip.name}: delegate this task to the \`${chip.name}\` subagent: call the delegate tool with source \`${chip.name}\` (profile ${chip.agentFile}) and pass the task above as its instructions.`,
        );
      } else {
        lines.push(
          `Agent /${chip.name}: delegate this task to a \`${chip.name}\` subagent: call the delegate tool with these instructions: ${chip.agentInstructions ?? ''} Task: see above.`,
        );
      }
    } else {
      lines.push(`${label} /${chip.name}: load the \`${chip.skill ?? chip.name}\` skill with load_skill and follow its instructions.`);
    }
  }
  const task = body || `Run ${chips.map((c) => `/${c.name}`).join(' ')} on the current ${chips.some((c) => c.category === 'agents') ? 'conversation' : 'workspace'}.`;
  return `${task}\n\n${lines.join('\n')}`;
}

export type SlashDisplay = 'recentAndCategories' | 'flat' | 'categoriesOnly';
const SLASH_RECENTS_KEY = 'skein.slash.recents';
const SLASH_RECENTS_MAX = 5;

/** Settings → Task runtime → Slash command display: recent picks on top, one flat list, or categories only. */
export function arrangeSlashItems(
  items: SlashItem[],
  display: SlashDisplay,
  recents: string[],
  query: string,
): { items: SlashItem[]; recentCount: number } {
  if (display !== 'recentAndCategories' || query.trim()) return { items, recentCount: 0 };
  const recent = recents.map((id) => items.find((i) => i.id === id)).filter((i): i is SlashItem => Boolean(i));
  if (recent.length === 0) return { items, recentCount: 0 };
  const taken = new Set(recent.map((i) => i.id));
  return { items: [...recent, ...items.filter((i) => !taken.has(i.id))], recentCount: recent.length };
}

export function readSlashRecents(): string[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(SLASH_RECENTS_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string').slice(0, SLASH_RECENTS_MAX) : [];
  } catch {
    return [];
  }
}

export function pushSlashRecent(id: string): string[] {
  const next = [id, ...readSlashRecents().filter((x) => x !== id)].slice(0, SLASH_RECENTS_MAX);
  try {
    window.localStorage.setItem(SLASH_RECENTS_KEY, JSON.stringify(next));
  } catch {
    // storage unavailable: recents last for this window only
  }
  return next;
}
