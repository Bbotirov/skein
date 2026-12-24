/** Below this size the catalogue is cheap enough to send word for word. */
const COMPACT_ABOVE_CHARS = 12_000;
const KEEP_WHOLE_CHARS = 200;
const SUMMARY_CHARS = 110;
const TRIGGER_CHARS = 130;

const HEADING = '# Skills\n';
const ENTRY = /^- ([^\s:][^:\n]*(?::[^\s:][^:\n]*)?): (.+)$/;
const TRIGGER =
  /(?:^|[.!?;。]\s*|\s[-–—]\s)((?:ALWAYS |MUST |You MUST )?(?:use (?:this|it|when|for|before|after|if|whenever|proactively)|triggers?\b|применять|использовать|当用户).*)/is;
const NOTE = 'Descriptions ending in "…" are shortened here; load the skill to read all of it.';

function clip(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit - 1);
  const space = cut.lastIndexOf(' ');
  const whole = space > limit * 0.6 ? cut.slice(0, space) : cut.replace(/[\uD800-\uDBFF]$/, '');
  return `${whole.replace(/[\s,;:.–—-]+$/, '')}…`;
}

/** Keeps what the model picks a skill by: what it does (the start) and when to use it (the trigger phrase). */
export function shortenSkillDescription(description: string): string {
  if (description.length <= KEEP_WHOLE_CHARS) return description;
  const trigger = TRIGGER.exec(description);
  const triggerAt = trigger ? trigger.index + trigger[0].length - trigger[1].length : -1;
  if (!trigger || triggerAt < SUMMARY_CHARS / 2) return clip(description, SUMMARY_CHARS + TRIGGER_CHARS);
  return `${clip(description.slice(0, triggerAt).trim(), SUMMARY_CHARS)} ${clip(trigger[1], TRIGGER_CHARS)}`;
}

const CATALOGUE_MEMO_MAX = 16;
const catalogueMemo = new Map<string, string>();

/**
 * goose repeats the full description of every installed skill in every request; with a few hundred skills
 * that is most of the system prompt. Every name stays, only long descriptions get shorter, and the result
 * depends on nothing but the text, so provider prompt caches keep working.
 */
export function compactSkillCatalogue(system: string, browserOnly = false): string {
  const memoKey = system.length > COMPACT_ABOVE_CHARS ? `${browserOnly ? 1 : 0}\u0000${system}` : '';
  if (memoKey) {
    const hit = catalogueMemo.get(memoKey);
    if (hit !== undefined) {
      catalogueMemo.delete(memoKey);
      catalogueMemo.set(memoKey, hit);
      return hit;
    }
  }
  const out = compactSkillCatalogueUncached(system, browserOnly);
  if (memoKey) {
    if (catalogueMemo.size >= CATALOGUE_MEMO_MAX) {
      const oldest = catalogueMemo.keys().next().value;
      if (oldest !== undefined) catalogueMemo.delete(oldest);
    }
    catalogueMemo.set(memoKey, out);
  }
  return out;
}

function compactSkillCatalogueUncached(system: string, browserOnly = false): string {
  const start = system.startsWith(HEADING) ? 0 : system.indexOf(`\n${HEADING}`) + 1;
  if (start === 0 && !system.startsWith(HEADING)) return system;
  const next = system.indexOf('\n# ', start + HEADING.length);
  const end = next === -1 ? system.length : next;
  const section = system.slice(start, end);
  if (section.length <= COMPACT_ABOVE_CHARS) return system;

  // Keep the whole index stable for prompt caching, but cap the description budget
  // when hundreds of skills are installed. The skill loader still has the full text.
  const entries = section.split('\n').filter((line) => ENTRY.test(line)).length;
  // Companion has no desktop skill loader. Keep the index and mandatory
  // directives without advertising hundreds of unavailable workflows.
  if (browserOnly && entries >= 100) {
    const index = section.split('\n').map(line => {
      const match = ENTRY.exec(line);
      if (!match || /\b(?:always|must|required|never)\b|обязательно|всегда|никогда/iu.test(match[2])) return line;
      return '- ' + match[1];
    });
    return system.slice(0, start) + index.join('\n') + system.slice(end);
  }
  const limit = entries >= 120 ? Math.max(48, Math.floor(24_000 / entries)) : null;
  let shortened = false;
  let noteAt = -1;
  const lines = section.split('\n').map((line, index) => {
    const entry = ENTRY.exec(line);
    if (!entry) return line;
    if (noteAt === -1) noteAt = index;
    const summary = shortenSkillDescription(entry[2]);
    const description = limit && !/\b(?:ALWAYS|MUST)\b/.test(entry[2]) ? clip(summary, limit) : summary;
    if (description !== entry[2]) shortened = true;
    return `- ${entry[1]}: ${description}`;
  });
  if (!shortened) return system;
  lines.splice(noteAt, 0, NOTE);
  return system.slice(0, start) + lines.join('\n') + system.slice(end);
}

function compactContent(content: unknown, browserOnly: boolean): unknown {
  if (typeof content === 'string') return compactSkillCatalogue(content, browserOnly);
  if (!Array.isArray(content)) return content;
  return content.map((part: unknown) => {
    if (!part || typeof part !== 'object') return part;
    const { text } = part as { text?: unknown };
    return typeof text === 'string' ? { ...part, text: compactSkillCatalogue(text, browserOnly) } : part;
  });
}

function compactMessages(messages: unknown, browserOnly: boolean): unknown {
  if (!Array.isArray(messages)) return messages;
  return messages.map((message: unknown) => {
    if (!message || typeof message !== 'object') return message;
    const { role, content } = message as { role?: unknown; content?: unknown };
    return role === 'system' || role === 'developer' ? { ...message, content: compactContent(content, browserOnly) } : message;
  });
}

/** Chat Completions `messages`, Responses `instructions`/`input`, Anthropic `system`; null when nothing changed. */
export function compactSkillsInBody(raw: string, browserOnly = false): string | null {
  if (raw.length <= COMPACT_ABOVE_CHARS || !raw.includes('# Skills')) return null;
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const body = payload as Record<string, unknown>;
  const compacted: Record<string, unknown> = { ...body };
  if ('messages' in body) compacted.messages = compactMessages(body.messages, browserOnly);
  if ('input' in body) compacted.input = compactMessages(body.input, browserOnly);
  if ('system' in body) compacted.system = compactContent(body.system, browserOnly);
  if ('instructions' in body) compacted.instructions = compactContent(body.instructions, browserOnly);
  const before = JSON.stringify(body);
  const after = JSON.stringify(compacted);
  return after === before ? null : after;
}
