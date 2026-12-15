// S22c-K Skill evolution suggestions: local heuristics over a completed task (tools, repeated steps, hooks).
// No network and no auto-creation: the card only offers an editable SKILL.md draft; Create goes through the skills host.

export interface TaskSkillTool {
  name: string;
  status?: string;
  summary?: string;
}

export interface TaskSkillMessage {
  role: string;
  text?: string;
  tools?: TaskSkillTool[];
  /** Number of hook runs attached to this message/turn. */
  hooks?: number;
}

export interface TaskSkillInput {
  sessionId: string;
  title: string;
  status: string;
  cwd?: string | null;
  messages: TaskSkillMessage[];
}

export interface SkillDraft {
  name: string;
  description: string;
  body: string;
  steps: string[];
}

export interface SkillSuggestion {
  fingerprint: string;
  sessionId: string;
  title: string;
  draft: SkillDraft;
  signals: {
    completed: boolean;
    toolCalls: number;
    uniqueTools: number;
    repeatedTool: string | null;
    hooksRuns: number;
    userTurns: number;
  };
}

export interface ExistingSkillLike {
  name: string;
  slug: string;
}

export const SKILL_SUGGESTION_DISMISSED_KEY = 'skein.skillEvolution.dismissed';

export function skillNameFromTitle(title: string): string {
  const base = String(title ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 44)
    .replace(/-+$/g, '');
  return base || 'task-workflow';
}

export function normalizeSkillSlug(name: string): string {
  return String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'skill';
}

/** Tool -> human action line templates (keyed by the bare tool name after `<ext>__`). */
const TOOL_ACTIONS: Record<string, string> = {
  shell: 'Run the required shell commands',
  bash: 'Run the required shell commands',
  exec: 'Run the required shell commands',
  run_command: 'Run the required shell commands',
  read: 'Read the relevant files',
  read_text: 'Read the text from the target window',
  read_image: 'Inspect the relevant image',
  write: 'Write or update the project files',
  edit: 'Write or update the project files',
  str_replace: 'Write or update the project files',
  text_editor: 'Write or update the project files',
  apply_patch: 'Apply the code changes',
  grep: 'Search the codebase for relevant references',
  glob: 'Locate the relevant files',
  search_code: 'Search the codebase index',
  search_files: 'Locate the relevant files',
  search_messages: 'Review earlier task messages',
  wiki_search: 'Search Repo Wiki knowledge cards and pages',
  load_skill: 'Load the required skill',
  delegate: 'Delegate a focused subtask to a subagent',
  ui_create_artifact: 'Build an interactive artifact',
  ui_update_artifact: 'Update the interactive artifact',
  ui_get_state: 'Read the current artifact state',
  ui_save_state: 'Persist the artifact state',
  list_windows: 'Inspect the open desktop windows',
  list_monitors: 'Inspect the connected monitors',
  screen_screenshot: 'Capture the screen state',
  window_screenshot: 'Capture the target window',
  click_at: 'Click the target control',
  type_text: 'Type the required input',
  press_keys: 'Send the keyboard shortcut',
  event_stream_start: 'Start a Record & Replay event stream',
  event_stream_status: 'Check the recording status',
  event_stream_stop: 'Stop the recording',
  event_stream_create_skill: 'Save the recorded workflow as a skill',
};

function bareToolName(raw: string): string {
  const trimmed = String(raw ?? '').trim();
  const idx = trimmed.lastIndexOf('__');
  return idx >= 0 ? trimmed.slice(idx + 2) : trimmed;
}

function actionForTool(raw: string): string {
  const bare = bareToolName(raw);
  return TOOL_ACTIONS[bare.toLowerCase()] ?? `Use ${bare || 'the available tool'}`;
}

function fnv1a(parts: string[]): string {
  const text = parts.join('\u0000');
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `se-${hash.toString(16).padStart(8, '0')}-${parts.length}`;
}

function firstLine(text: string | undefined): string {
  const line = String(text ?? '')
    .split(/\r?\n/)
    .map((l) => l.replace(/^[#>\-*\s]+/, '').trim())
    .find(Boolean);
  return line ? line.slice(0, 140) : '';
}

/**
 * Analyzes a finished task. Returns null while the task is still running, failed, has no tool work, or
 * shows no repeatable signal (repeated tool, 3+ tool calls, hook runs, or a multi-turn workflow).
 */
export function analyzeTaskForSkill(input: TaskSkillInput): SkillSuggestion | null {
  const status = String(input.status ?? '').toLowerCase();
  const completed = status === 'idle' || status === 'completed' || status === 'done';
  if (!completed) return null;
  const messages = Array.isArray(input.messages) ? input.messages : [];
  const hasAssistantFinal = messages.some((m) => m.role === 'assistant' && firstLine(m.text).length > 0);
  if (!hasAssistantFinal) return null;

  const tools: TaskSkillTool[] = [];
  let hooksRuns = 0;
  let userTurns = 0;
  let finalText = '';
  for (const m of messages) {
    if (m.role === 'user') userTurns += 1;
    if (m.role === 'assistant') {
      for (const t of m.tools ?? []) {
        if (t && typeof t.name === 'string' && t.name.trim()) tools.push(t);
      }
      const line = firstLine(m.text);
      if (line) finalText = line;
    }
    hooksRuns += Math.max(0, Math.round(Number(m.hooks) || 0));
  }
  if (tools.length === 0) return null;

  const counts = new Map<string, number>();
  for (const t of tools) {
    const key = bareToolName(t.name).toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const repeatedEntry = [...counts.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1])[0];
  const repeatedTool = repeatedEntry ? repeatedEntry[0] : null;
  const candidate = Boolean(repeatedTool) || tools.length >= 3 || hooksRuns > 0 || (userTurns >= 2 && tools.length >= 2);
  if (!candidate) return null;

  // Collapse consecutive identical actions into "… (×N)" lines.
  const steps: string[] = [];
  const stepCounts: Array<{ line: string; count: number }> = [];
  for (const t of tools) {
    const line = actionForTool(t.name);
    const last = stepCounts[stepCounts.length - 1];
    if (last && last.line === line) last.count += 1;
    else stepCounts.push({ line, count: 1 });
  }
  for (const s of stepCounts) steps.push(s.count > 1 ? `${s.line} (×${s.count})` : s.line);
  if (hooksRuns > 0) steps.push(`Run the workflow with the task hooks active (${hooksRuns} hook run${hooksRuns === 1 ? '' : 's'} recorded)`);
  if (finalText) steps.push(`Verify the result: ${finalText}`);

  const title = String(input.title ?? '').trim() || 'Task workflow';
  const name = skillNameFromTitle(title);
  const description = `Reusable workflow from "${title.slice(0, 120)}" — ${tools.length} recorded step${tools.length === 1 ? '' : 's'}.`;
  const body = [
    `# ${title.slice(0, 120)}`,
    '',
    '## When to use',
    `Use this skill when the user asks to repeat the workflow from the task "${title.slice(0, 120)}".`,
    '',
    '## Steps',
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    '',
    '## Notes',
    '- Ask the user for any values that were specific to the original task; do not copy secrets or passwords.',
    '- Confirm the final result before finishing.',
  ].join('\n');

  const fingerprint = fnv1a([String(input.sessionId ?? ''), title.toLowerCase(), ...tools.map((t) => bareToolName(t.name).toLowerCase())]);
  return {
    fingerprint,
    sessionId: String(input.sessionId ?? ''),
    title,
    draft: { name, description, body, steps },
    signals: {
      completed,
      toolCalls: tools.length,
      uniqueTools: counts.size,
      repeatedTool,
      hooksRuns,
      userTurns,
    },
  };
}

export function parseDismissedSuggestions(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Dedup: hidden when a skill with the same name already exists or the fingerprint was dismissed/created before. */
export function isSuggestionOffered(
  suggestion: SkillSuggestion | null,
  opts: { enabled: boolean; existingSkills?: ExistingSkillLike[]; dismissed?: string[]; draftName?: string },
): boolean {
  if (!suggestion || !opts.enabled) return false;
  if ((opts.dismissed ?? []).includes(suggestion.fingerprint)) return false;
  const wanted = normalizeSkillSlug(opts.draftName ?? suggestion.draft.name);
  for (const skill of opts.existingSkills ?? []) {
    if (normalizeSkillSlug(skill.slug) === wanted || normalizeSkillSlug(skill.name) === wanted) return false;
  }
  return true;
}
