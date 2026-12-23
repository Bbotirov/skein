/**
 * Detects leaked tool-call control markup in assistant plain text output.
 * Intentionally excludes reasoning streams and structured `tool_calls`.
 */
const FULLWIDTH_BAR = '\uFF5C'; // ｜

const RAW_TOOL_MARKUP_RE = new RegExp(
  [
    `<\\/?(?:${FULLWIDTH_BAR}|\\|)DSML(?:${FULLWIDTH_BAR}|\\|)`,
    '<\\|tool_calls_section_begin\\|>',
    '<\\|tool_call_begin\\|>',
    '<invoke\\s+name=["\']developer__',
  ].join('|'),
  'i',
);

/**
 * Exact prefixes of markers we buffer across chunk boundaries so split SSE
 * deltas (e.g. `<｜DS` + `ML｜function_calls>`) are caught before emitting.
 */
const MARKUP_PREFIXES = [
  `<${FULLWIDTH_BAR}DSML${FULLWIDTH_BAR}`,
  `</${FULLWIDTH_BAR}DSML${FULLWIDTH_BAR}`,
  '<|DSML|',
  '</|DSML|',
  '<|tool_calls_section_begin|>',
  '<|tool_call_begin|>',
  '<invoke name="developer__',
  "<invoke name='developer__",
];

const MAX_HOLD_CHARS = 40;

export const DSML_OUTPUT_ERROR_TYPE = 'skein_invalid_model_output';
export const DSML_OUTPUT_ERROR_MESSAGE =
  'The model emitted raw tool-call markup (DSML) as text instead of a valid reply. The output was blocked and no command was executed.';

export function containsRawToolMarkup(text: string): boolean {
  return text.length > 0 && RAW_TOOL_MARKUP_RE.test(text);
}

function couldStartMarkup(tail: string): boolean {
  if (!tail.startsWith('<') || tail.length > MAX_HOLD_CHARS) return false;
  const lower = tail.toLowerCase();
  if (lower.startsWith('<invoke')) return true;
  for (const prefix of MARKUP_PREFIXES) {
    const pLower = prefix.toLowerCase();
    if (pLower.startsWith(lower)) return true;
  }
  return false;
}

/**
 * Splits a streaming text chunk into a safe prefix that can be emitted immediately
 * and a short pending suffix that might still complete a tool-markup tag.
 */
export function filterStreamTextChunk(
  pending: string,
  incoming: string,
): { emit: string; pending: string; blocked: boolean } {
  if (!pending && !incoming.includes('<')) {
    return { emit: incoming, pending: '', blocked: false };
  }
  const combined = pending + incoming;
  if (containsRawToolMarkup(combined)) {
    return { emit: '', pending: '', blocked: true };
  }
  let holdAt = -1;
  const searchFrom = Math.max(0, combined.length - MAX_HOLD_CHARS);
  for (let i = combined.indexOf('<', searchFrom); i !== -1; i = combined.indexOf('<', i + 1)) {
    const tail = combined.slice(i);
    if (couldStartMarkup(tail)) {
      holdAt = i;
      break;
    }
  }
  if (holdAt === -1) {
    return { emit: combined, pending: '', blocked: false };
  }
  return {
    emit: combined.slice(0, holdAt),
    pending: combined.slice(holdAt),
    blocked: false,
  };
}

export function flushStreamTextPending(pending: string): { emit: string; blocked: boolean } {
  if (!pending) return { emit: '', blocked: false };
  if (containsRawToolMarkup(pending)) return { emit: '', blocked: true };
  return { emit: pending, blocked: false };
}

/** Checks a non-streaming OpenAI Chat Completions JSON response body for raw DSML in assistant text. */
export function responseJsonHasRawToolMarkup(rawJson: string): boolean {
  if (!rawJson.includes('<')) return false;
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return false;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
  const choices = (parsed as { choices?: unknown }).choices;
  if (!Array.isArray(choices)) return false;
  for (const choice of choices) {
    if (!choice || typeof choice !== 'object') continue;
    const msg = (choice as { message?: unknown }).message;
    if (!msg || typeof msg !== 'object') continue;
    const content = (msg as { content?: unknown }).content;
    if (typeof content === 'string' && containsRawToolMarkup(content)) return true;
    if (Array.isArray(content)) {
      for (const part of content) {
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
          if (containsRawToolMarkup((part as { text: string }).text)) return true;
        }
      }
    }
  }
  return false;
}

export interface SseDsmlGuardResult {
  chunks: string[];
  blocked: boolean;
}

/**
 * Stateful guard for OpenAI Chat Completions SSE responses.
 * Inspects only `choices[*].delta.content`. Reasoning deltas, structured `tool_calls`,
 * usage chunks and `[DONE]` pass through untouched.
 */
export function createSseDsmlGuard(): {
  push: (chunk: string) => SseDsmlGuardResult;
  finish: () => SseDsmlGuardResult;
} {
  let lineBuffer = '';
  let eventLines: string[] = [];
  let blocked = false;
  const pendingByChoice = new Map<number, string>();
  const lastChoiceTemplate = new Map<number, Record<string, unknown>>();

  const processDataFrame = (dataPayload: string): { out: string | null; hit: boolean } => {
    const trimmed = dataPayload.trim();
    if (!trimmed || trimmed === '[DONE]') {
      return { out: `data: ${dataPayload}\n\n`, hit: false };
    }
    if (!trimmed.includes('"content"') && pendingByChoice.size === 0) {
      return { out: `data: ${dataPayload}\n\n`, hit: false };
    }
    let obj: Record<string, unknown>;
    try {
      const parsed = JSON.parse(trimmed);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { out: `data: ${dataPayload}\n\n`, hit: false };
      }
      obj = parsed as Record<string, unknown>;
    } catch {
      return { out: `data: ${dataPayload}\n\n`, hit: false };
    }
    const choices = obj.choices;
    if (!Array.isArray(choices) || choices.length === 0) {
      return { out: `data: ${dataPayload}\n\n`, hit: false };
    }
    let changed = false;
    let shouldDropFrame = false;
    const nextChoices = choices.map((rawChoice, fallbackIdx) => {
      if (!rawChoice || typeof rawChoice !== 'object') return rawChoice;
      const choice = rawChoice as Record<string, unknown>;
      const index = typeof choice.index === 'number' ? choice.index : fallbackIdx;
      const delta = choice.delta;
      if (delta && typeof delta === 'object' && !Array.isArray(delta)) {
        const d = delta as Record<string, unknown>;
        if (typeof d.content === 'string') {
          const prev = pendingByChoice.get(index) ?? '';
          const res = filterStreamTextChunk(prev, d.content);
          if (res.blocked) {
            blocked = true;
            return choice;
          }
          if (res.pending !== prev || res.emit !== d.content) {
            changed = true;
            if (res.pending) {
              pendingByChoice.set(index, res.pending);
              lastChoiceTemplate.set(index, {
                ...obj,
                choices: [{ ...choice, delta: { content: '' }, finish_reason: null }],
              });
            } else {
              pendingByChoice.delete(index);
              lastChoiceTemplate.delete(index);
            }
            const nextDelta = { ...d, content: res.emit };
            if (res.emit === '' && Object.keys(nextDelta).length === 1 && !choice.finish_reason) {
              shouldDropFrame = true;
            }
            return { ...choice, delta: nextDelta };
          }
        }
      }
      if (choice.finish_reason && pendingByChoice.has(index)) {
        const prev = pendingByChoice.get(index) ?? '';
        const flushed = flushStreamTextPending(prev);
        if (flushed.blocked) {
          blocked = true;
          return choice;
        }
        pendingByChoice.delete(index);
        lastChoiceTemplate.delete(index);
        if (flushed.emit) {
          changed = true;
          const d = (delta && typeof delta === 'object' && !Array.isArray(delta)
            ? delta
            : {}) as Record<string, unknown>;
          const prevContent = typeof d.content === 'string' ? d.content : '';
          return { ...choice, delta: { ...d, content: flushed.emit + prevContent } };
        }
      }
      return choice;
    });

    if (blocked) return { out: null, hit: true };
    if (!changed) return { out: `data: ${dataPayload}\n\n`, hit: false };
    if (shouldDropFrame && nextChoices.length === 1) return { out: null, hit: false };
    return { out: `data: ${JSON.stringify({ ...obj, choices: nextChoices })}\n\n`, hit: false };
  };

  const flushEventBlock = (lines: string[]): { out: string | null; hit: boolean } => {
    if (lines.length === 0) return { out: null, hit: false };
    const dataLines: string[] = [];
    const otherLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).replace(/^ /, ''));
      } else {
        otherLines.push(line);
      }
    }
    if (dataLines.length === 0) {
      return { out: `${lines.join('\n')}\n\n`, hit: false };
    }
    const payload = dataLines.join('\n');
    const isErrorEvent = otherLines.some((l) => /^event:\s*error/i.test(l));
    if (isErrorEvent) {
      return { out: `${lines.join('\n')}\n\n`, hit: false };
    }
    const res = processDataFrame(payload);
    if (res.hit) return res;
    if (res.out === null) return { out: null, hit: false };
    if (otherLines.length === 0) return res;
    return { out: `${otherLines.join('\n')}\n${res.out}`, hit: false };
  };

  const flushPendingText = (): SseDsmlGuardResult => {
    const chunks: string[] = [];
    for (const [index, pending] of pendingByChoice.entries()) {
      const flushed = flushStreamTextPending(pending);
      if (flushed.blocked) {
        blocked = true;
        return { chunks: [], blocked: true };
      }
      if (flushed.emit) {
        const tmpl = lastChoiceTemplate.get(index);
        if (tmpl && Array.isArray(tmpl.choices) && tmpl.choices[0] && typeof tmpl.choices[0] === 'object') {
          const c0 = tmpl.choices[0] as Record<string, unknown>;
          chunks.push(
            `data: ${JSON.stringify({
              ...tmpl,
              choices: [{ ...c0, delta: { content: flushed.emit }, finish_reason: null }],
            })}\n\n`,
          );
        }
      }
    }
    pendingByChoice.clear();
    lastChoiceTemplate.clear();
    return { chunks, blocked: false };
  };

  const processLine = (rawLine: string, out: string[]): boolean => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line === '') {
      const res = flushEventBlock(eventLines);
      eventLines = [];
      if (res.hit) return true;
      if (res.out !== null) out.push(res.out);
      return false;
    }
    eventLines.push(line);
    return false;
  };

  return {
    push(chunk: string): SseDsmlGuardResult {
      if (blocked) return { chunks: [], blocked: true };
      const out: string[] = [];
      lineBuffer += chunk;
      let nl = lineBuffer.indexOf('\n');
      while (nl !== -1) {
        const line = lineBuffer.slice(0, nl);
        lineBuffer = lineBuffer.slice(nl + 1);
        if (processLine(line, out)) {
          return { chunks: out, blocked: true };
        }
        nl = lineBuffer.indexOf('\n');
      }
      return { chunks: out, blocked: false };
    },
    finish(): SseDsmlGuardResult {
      if (blocked) return { chunks: [], blocked: true };
      const out: string[] = [];
      if (lineBuffer.length > 0) {
        const tail = lineBuffer;
        lineBuffer = '';
        if (processLine(tail, out)) return { chunks: out, blocked: true };
      }
      if (eventLines.length > 0) {
        const res = flushEventBlock(eventLines);
        eventLines = [];
        if (res.hit) return { chunks: out, blocked: true };
        if (res.out !== null) out.push(res.out);
      }
      const flushed = flushPendingText();
      if (flushed.blocked) return { chunks: out, blocked: true };
      out.push(...flushed.chunks);
      return { chunks: out, blocked: false };
    },
  };
}

export function sseErrorFrame(message = DSML_OUTPUT_ERROR_MESSAGE, type = DSML_OUTPUT_ERROR_TYPE): string {
  return `event: error\ndata: ${JSON.stringify({ error: { message, type } })}\n\n`;
}

export function jsonErrorBody(message = DSML_OUTPUT_ERROR_MESSAGE, type = DSML_OUTPUT_ERROR_TYPE): string {
  return JSON.stringify({ error: { message, type } });
}
