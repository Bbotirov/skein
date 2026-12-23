import { describe, expect, it } from 'vitest';
import { canAnswerAsText, textOnlyBody } from '../textOnlyBody';

describe('folderless conversation', () => {
  const input = {
    model: 'deepseek-v4.1-flash',
    tools: [{ type: 'function', function: { name: 'developer__shell' } }],
    messages: [
      {
        role: 'system',
        content: [
          'You are a general-purpose AI agent called goose.',
          '# Skills\n\nYou have these skills at your disposal.\n- test: abc',
          '# Extensions\n\nUse developer__shell to run commands in the working directory.',
          '# Global Skein Rules\nAlways answer concisely in Russian.',
          '# Project Rules (AGENTS.md)\nNever break public APIs.',
          '# Session Instructions\nPrefer plain examples.',
        ].join('\n\n'),
      },
      { role: 'assistant', content: 'Earlier answer' },
      { role: 'user', content: 'Привет!\n<turn-context>\n<working-directory>C:\\tmp</working-directory>\n</turn-context>' },
    ],
    reasoning_effort: 'max',
    tool_choice: 'auto',
    parallel_tool_calls: true,
    stream: true,
    stream_options: { include_usage: true },
  };

  it('replaces agent/tool instructions and turn-context while keeping user rules, history, model and effort', () => {
    const out = JSON.parse(textOnlyBody(JSON.stringify(input), 'Привет!')!);
    expect(out.tools).toBeUndefined();
    expect(out.tool_choice).toBeUndefined();
    expect(out.parallel_tool_calls).toBeUndefined();
    expect(out.model).toBe('deepseek-v4.1-flash');
    expect(out.reasoning_effort).toBe('max');
    expect(out.stream).toBe(true);
    expect(out.stream_options).toEqual({ include_usage: true });
    expect(out.messages).toHaveLength(3);
    expect(out.messages[0].role).toBe('system');
    expect(out.messages[0].content).toContain('No tools are available in this turn');
    expect(out.messages[0].content).not.toContain('developer__shell');
    expect(out.messages[0].content).not.toContain('# Extensions');
    expect(out.messages[0].content).not.toContain('# Skills');
    expect(out.messages[0].content).toContain('# Global Skein Rules\nAlways answer concisely in Russian.');
    expect(out.messages[0].content).toContain('# Project Rules (AGENTS.md)\nNever break public APIs.');
    expect(out.messages[0].content).toContain('# Session Instructions\nPrefer plain examples.');
    expect(out.messages[1]).toEqual({ role: 'assistant', content: 'Earlier answer' });
    expect(out.messages[2]).toEqual({ role: 'user', content: 'Привет!' });
  });

  it('drops standalone turn-context user messages and strips inline turn-context from earlier turns', () => {
    const withCtx = {
      ...input,
      messages: [
        input.messages[0],
        { role: 'user', content: '<turn-context>\n<working-directory>C:\\tmp</working-directory>\n</turn-context>' },
        { role: 'user', content: 'Earlier question\n<turn-context>\nold\n</turn-context>' },
        input.messages[1],
        input.messages[2],
      ],
    };
    const out = JSON.parse(textOnlyBody(JSON.stringify(withCtx), 'Привет!')!);
    expect(out.messages.slice(1)).toEqual([
      { role: 'user', content: 'Earlier question' },
      { role: 'assistant', content: 'Earlier answer' },
      { role: 'user', content: 'Привет!' },
    ]);
  });

  it.each([
    'Привет, открой сайт',
    'Что такое мой проект?',
    'Сколько времени сейчас?',
    'What is in my file?',
    'Чем отличаются документы?',
    'открой вкладку',
    'прочитай файл',
    'что такое https://example.org',
    'запусти команду dir',
    'проверь репозиторий',
  ])('keeps tools for %s', (q) => {
    expect(canAnswerAsText(q)).toBe(false);
  });

  it('keeps tools for a mismatched message, a tool turn or a required call', () => {
    expect(textOnlyBody(JSON.stringify(input), 'hello')).toBeNull();
    expect(textOnlyBody(JSON.stringify({ ...input, tool_choice: 'required' }), 'Привет!')).toBeNull();
    expect(
      textOnlyBody(JSON.stringify({ ...input, messages: [{ role: 'tool', content: 'data' }, ...input.messages] }), 'Привет!'),
    ).toBeNull();
  });
});
