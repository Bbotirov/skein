// Conservative fast path for self-contained conversation. An ambiguous request
// still gets the full agent. Do not rewrite the stored transcript or the model.
const CONVERSATION_SYSTEM_PROMPT =
  'You are a helpful AI assistant. Answer the user directly in plain text in the language of the request. No tools are available in this turn; do not output tool calls, XML, or DSML markup.';

const USER_RULE_HEADINGS = new Set([
  '# Global Skein Rules',
  '# Project Rules',
  '# Session Instructions',
]);

const TURN_CONTEXT_RE = /\n?<turn-context>[\s\S]*?<\/turn-context>\s*/gi;

export function canAnswerAsText(text: string): boolean {
  const q = text.trim().toLowerCase();
  if (!q || q.length > 160 || /[\n\r@#/\\:=<>]/u.test(q)) return false;
  if (/^(?:привет(?:ствую)?|здравствуй(?:те)?|доброе утро|добрый (?:день|вечер)|спасибо|как дела|ты тут|hello|hi|thanks|thank you|how are you)[.!? ,🙂]*$/u.test(q)) return true;
  if (/(?:мо[йяиюё]|наш|тво|сайт|код|проект|файл|документ|вкладк|ссылк|найди|проверь|поищи|сейчас|сегодня|погод|цен[аыу]|курс|последн|новост|интернет|браузер|запусти|открой|покажи|создай|сохрани|удали|отправь|источник|памят|истори|команд|репозитор|website|today|current|latest|search|file|browser|project|source|\b(?:my|your|our)\b)/iu.test(q)) return false;
  return /^(?:сколько (?:секунд|минут|часов|дней|метров|сантиметров|грамм|килограмм(?:ов)?) в |сколько будет [0-9]|что такое |чем отличается |чем отличаются |в чём разница между |what is |what are |what is the difference between |how many (?:minutes|seconds|hours) in )[\p{L}\p{N} +*(),-]+[?!.]*(?: (?:ответь одним числом|одним предложением|кратко|briefly)[.!]?)?$/u.test(q);
}

/**
 * Extracts user-authored rule sections (`composeRulesSystemPrompt` output) from a Goose
 * system message so agent/tool instructions can be replaced without losing user rules.
 */
function extractUserRuleSections(content: string): string[] {
  const sections: string[] = [];
  const lines = content.split(/\r?\n/);
  let current: string[] | null = null;
  let inFence = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      if (current) current.push(line);
      continue;
    }
    if (!inFence && line.startsWith('# ')) {
      if (current) {
        const joined = current.join('\n').trim();
        if (joined) sections.push(joined);
        current = null;
      }
      const isRuleHeading =
        USER_RULE_HEADINGS.has(line.trim()) ||
        line.startsWith('# Project Rules (');
      if (isRuleHeading) {
        current = [line];
      }
      continue;
    }
    if (current) current.push(line);
  }
  if (current) {
    const joined = current.join('\n').trim();
    if (joined) sections.push(joined);
  }
  return sections;
}

function stripTurnContext(content: string): string {
  return content.replace(TURN_CONTEXT_RE, '').trim();
}

export function textOnlyBody(raw: string, expectedPrompt: string): string | null {
  if (!canAnswerAsText(expectedPrompt)) return null;
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(body?.messages) || !Array.isArray(body.tools) || !body.tools.length) return null;
  if (body.tool_choice && !['auto', 'none'].includes(body.tool_choice)) return null;
  for (const m of body.messages) {
    if (!m || m.role === 'tool' || m.tool_calls?.length || typeof m.content !== 'string') return null;
  }
  const last = body.messages.at(-1);
  if (last?.role !== 'user' || last.content.split('\n<turn-context>')[0].trim() !== expectedPrompt.trim()) return null;

  const userRules: string[] = [];
  const conversation: Array<Record<string, unknown>> = [];
  for (const m of body.messages) {
    if (m.role === 'system' || m.role === 'developer') {
      userRules.push(...extractUserRuleSections(m.content));
      continue;
    }
    if (m.role === 'user') {
      const cleaned = stripTurnContext(m.content);
      if (!cleaned) continue;
      conversation.push({ ...m, content: cleaned });
      continue;
    }
    conversation.push(m);
  }

  const systemParts = [CONVERSATION_SYSTEM_PROMPT, ...userRules];
  body.messages = [{ role: 'system', content: systemParts.join('\n\n') }, ...conversation];
  delete body.tools;
  delete body.tool_choice;
  delete body.parallel_tool_calls;
  return JSON.stringify(body);
}
