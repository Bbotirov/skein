// Conservative fast path for self-contained conversation. An ambiguous request
// still gets the full agent. Do not rewrite the stored transcript or the model.
export function canAnswerAsText(text: string): boolean {
  const q = text.trim().toLowerCase();
  if (!q || q.length > 160 || /[\n\r@#/\\:=<>]/u.test(q)) return false;
  if (/^(?:привет(?:ствую)?|здравствуй(?:те)?|доброе утро|добрый (?:день|вечер)|спасибо|как дела|ты тут|hello|hi|thanks|thank you|how are you)[.!? ,🙂]*$/u.test(q)) return true;
  if (/(?:мо[йяиюё]|наш|тво|сайт|код|проект|файл|документ|вкладк|ссылк|найди|проверь|поищи|сейчас|сегодня|погод|цен[аыу]|курс|последн|новост|интернет|браузер|запусти|открой|покажи|создай|сохрани|удали|отправь|источник|памят|истори|команд|репозитор|website|today|current|latest|search|file|browser|project|source|\b(?:my|your|our)\b)/iu.test(q)) return false;
  return /^(?:сколько (?:секунд|минут|часов|дней|метров|сантиметров|грамм|килограмм(?:ов)?) в |сколько будет [0-9]|что такое |чем отличается |чем отличаются |в чём разница между |what is |what are |what is the difference between |how many (?:minutes|seconds|hours) in )[\p{L}\p{N} +*(),-]+[?!.]*(?: (?:ответь одним числом|одним предложением|кратко|briefly)[.!]?)?$/u.test(q);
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
  for (const m of body.messages) {
    if (m.role !== 'system') continue;
    const from = m.content.indexOf('\n# Skills\n\nYou have these skills at your disposal.');
    const end = m.content.indexOf('\n# Extensions\n', from + 1);
    if (from >= 0 && end > from) m.content = m.content.slice(0, from) + m.content.slice(end);
  }
  delete body.tools;
  delete body.tool_choice;
  delete body.parallel_tool_calls;
  return JSON.stringify(body);
}
