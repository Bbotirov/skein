/**
 * S20-D. Model badge of a subagent: the model its own session ran on (session export
 * `model_config.model_name`), compared with the parent task's model.
 */

export type SubagentModelSource = 'actual' | 'declared' | 'unspecified';

export interface SubagentModelBadge {
  /** Model id to show; null when nothing is known. */
  model: string | null;
  source: SubagentModelSource;
  /** Same model as the parent and no model was asked for: goose inherited the parent's. */
  inherited: boolean;
  /** `≠`: a different model family than the parent. */
  differsFromParent: boolean;
  /** `↻`: the session reported more than one model while it ran. */
  changed: boolean;
  /** Every model seen, oldest first. */
  history: string[];
}

const FAMILIES: Array<[RegExp, string]> = [
  [/claude|anthropic|opus|sonnet|haiku|fable/, 'claude'],
  [/gpt|o[1-9](-|$)|openai|chatgpt|codex/, 'gpt'],
  [/gemini|gemma|palm|bard/, 'gemini'],
  [/deepseek/, 'deepseek'],
  [/qwen|qwq/, 'qwen'],
  [/glm|zhipu|chatglm/, 'glm'],
  [/kimi|moonshot/, 'kimi'],
  [/llama|meta-/, 'llama'],
  [/mistral|mixtral|codestral|devstral|magistral/, 'mistral'],
  [/grok|xai/, 'grok'],
  [/minimax|abab/, 'minimax'],
  [/phi-?\d/, 'phi'],
  [/command-?r|cohere/, 'cohere'],
];

/** Model family of an id: provider prefixes and versions do not matter (`openrouter/anthropic/claude-x` → claude). */
export function modelFamily(model: string | null | undefined): string | null {
  const id = String(model ?? '').trim().toLowerCase();
  if (!id) return null;
  for (const [re, family] of FAMILIES) if (re.test(id)) return family;
  const last = id.split('/').pop() ?? id;
  return last.split(/[-_:.@\d]/).find(Boolean) ?? last;
}

function sameModel(a: string, b: string): boolean {
  const n = (s: string) => s.trim().toLowerCase().split('/').pop() ?? '';
  return n(a) === n(b);
}

/** Appends a newly reported model to the history (no repeats in a row). */
export function appendModelHistory(history: readonly string[] | undefined, model: string | undefined): string[] {
  const list = [...(history ?? [])];
  const m = model?.trim();
  if (m && (list.length === 0 || !sameModel(list[list.length - 1], m))) list.push(m);
  return list;
}

export function subagentModelBadge(input: {
  actual?: string;
  declared?: string;
  parentModel?: string;
  history?: readonly string[];
}): SubagentModelBadge {
  const actual = input.actual?.trim() || undefined;
  const declared = input.declared?.trim() || undefined;
  const parent = input.parentModel?.trim() || undefined;
  const history = appendModelHistory(input.history, actual);
  const model = actual ?? declared ?? null;
  const source: SubagentModelSource = actual ? 'actual' : declared ? 'declared' : 'unspecified';
  const inherited = Boolean(actual && parent && !declared && sameModel(actual, parent));
  const pf = modelFamily(parent);
  const mf = modelFamily(model);
  return {
    model,
    source,
    inherited,
    differsFromParent: Boolean(pf && mf && pf !== mf),
    changed: new Set(history.map((h) => h.toLowerCase().split('/').pop())).size > 1,
    history,
  };
}
