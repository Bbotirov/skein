import { describe, expect, it } from 'vitest';
import { canAnswerAsText, textOnlyBody } from '../textOnlyBody';

describe('folderless conversation', () => {
  const input = {
    tools: [{ type: 'function' }],
    messages: [
      { role: 'system', content: 'Rules\n# Skills\n\nYou have these skills at your disposal.\n- test: abc\n# Extensions\nMore rules' },
      { role: 'assistant', content: 'Earlier answer' },
      { role: 'user', content: 'Привет!\n<turn-context>\ncontext\n</turn-context>' },
    ],
    reasoning_effort: 'max',
    tool_choice: 'auto',
    parallel_tool_calls: true,
  };
  it('keeps rules, history, effort and the question intact', () => {
    expect(JSON.parse(textOnlyBody(JSON.stringify(input), 'Привет!')!)).toEqual({
      messages: [{ role: 'system', content: 'Rules\n# Extensions\nMore rules' }, ...input.messages.slice(1)],
      reasoning_effort: 'max',
    });
  });
  it.each(['Привет, открой сайт', 'Что такое мой проект?', 'Сколько времени сейчас?', 'What is in my file?', 'Чем отличаются документы?', 'открой вкладку', 'прочитай файл', 'что такое https://example.org'])('keeps tools for %s', (q) => {
    expect(canAnswerAsText(q)).toBe(false);
  });
  it('keeps tools for a mismatched message, a tool turn or a required call', () => {
    expect(textOnlyBody(JSON.stringify(input), 'hello')).toBeNull();
    expect(textOnlyBody(JSON.stringify({ ...input, tool_choice: 'required' }), 'Привет!')).toBeNull();
    expect(textOnlyBody(JSON.stringify({ ...input, messages: [{role: 'tool', content: 'data'}, ...input.messages] }), 'Привет!')).toBeNull();
  });
});
