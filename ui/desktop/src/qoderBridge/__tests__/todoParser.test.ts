import { describe, expect, it } from 'vitest';
import {
  extractLatestTodosFromReplay,
  extractTodoUpdateFromSessionUpdate,
  extractTodoUpdateFromToolCall,
  parseTodoItemsFromAcpPlan,
  parseTodoItemsFromText,
} from '../todoParser';

describe('todoParser', () => {
  it('parses markdown checklists with completed, in_progress, and pending statuses', () => {
    const md = [
      '# Plan',
      '- [x] Initialize workspace',
      '- [~] Run integration check',
      '- [ ] Write final report',
      '2. [/] Second in-progress step',
      '* [X] Capital X completed',
    ].join('\n');

    const items = parseTodoItemsFromText(md);
    expect(items).toHaveLength(5);
    expect(items[0]).toEqual({
      id: 'todo-1',
      content: 'Initialize workspace',
      status: 'completed',
    });
    expect(items[1]).toEqual({
      id: 'todo-2',
      content: 'Run integration check',
      status: 'in_progress',
    });
    expect(items[2]).toEqual({
      id: 'todo-3',
      content: 'Write final report',
      status: 'pending',
    });
    expect(items[3].status).toBe('in_progress');
    expect(items[4].status).toBe('completed');
  });

  it('parses JSON array todo inputs', () => {
    const json = JSON.stringify([
      { id: 'a1', content: 'First task', status: 'done' },
      { title: 'Second task', status: 'active' },
      { text: 'Third task' },
    ]);
    const items = parseTodoItemsFromText(json);
    expect(items).toEqual([
      { id: 'a1', content: 'First task', status: 'completed' },
      { id: 'todo-2', content: 'Second task', status: 'in_progress' },
      { id: 'todo-3', content: 'Third task', status: 'pending' },
    ]);
  });

  it('parses ACP plan entries and markdown plan updates', () => {
    const fromEntries = parseTodoItemsFromAcpPlan([
      { content: 'Step 1', status: 'completed', priority: 'high' },
      { content: 'Step 2', status: 'in_progress', priority: 'medium' },
      { content: 'Step 3', status: 'pending', priority: 'low' },
    ]);
    expect(fromEntries.map((t) => [t.content, t.status])).toEqual([
      ['Step 1', 'completed'],
      ['Step 2', 'in_progress'],
      ['Step 3', 'pending'],
    ]);

    const fromPlanUpdate = extractTodoUpdateFromSessionUpdate({
      sessionUpdate: 'plan_update',
      plan: {
        type: 'markdown',
        planId: 'p1',
        content: '- [x] Done\n- [ ] Next',
      },
    });
    expect(fromPlanUpdate?.todos).toEqual([
      { id: 'todo-1', content: 'Done', status: 'completed' },
      { id: 'todo-2', content: 'Next', status: 'pending' },
    ]);
  });

  it('extracts todo updates from todo__todo_write tool calls and replay updates', () => {
    expect(extractTodoUpdateFromToolCall('developer__shell', { command: 'ls' })).toBeNull();

    const fromTool = extractTodoUpdateFromToolCall('todo__todo_write', {
      content: '- [x] Inspect\n- [~] Implement\n- [ ] Verify',
    });
    expect(fromTool?.map((t) => t.status)).toEqual(['completed', 'in_progress', 'pending']);

    const replayed = extractLatestTodosFromReplay([
      { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'hi' } },
      {
        sessionUpdate: 'tool_call',
        toolCallId: 'tc-1',
        _meta: { goose: { toolCall: { toolName: 'todo__todo_write' } } },
        rawInput: { content: '- [ ] First' },
      },
      {
        sessionUpdate: 'plan',
        entries: [
          { content: 'First', status: 'completed', priority: 'medium' },
          { content: 'Second', status: 'in_progress', priority: 'medium' },
        ],
      },
    ]);
    expect(replayed).toEqual([
      { id: 'todo-1', content: 'First', status: 'completed' },
      { id: 'todo-2', content: 'Second', status: 'in_progress' },
    ]);
  });
});
