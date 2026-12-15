import { describe, expect, it } from 'vitest';
import {
  analyzeTaskForSkill,
  isSuggestionOffered,
  normalizeSkillSlug,
  parseDismissedSuggestions,
  skillNameFromTitle,
  type TaskSkillInput,
} from '../skillEvolution';

function baseInput(over: Partial<TaskSkillInput> = {}): TaskSkillInput {
  return {
    sessionId: 'sess-1',
    title: 'Prepare weekly invoice report',
    status: 'idle',
    messages: [
      { role: 'user', text: 'Prepare the weekly invoice report' },
      {
        role: 'assistant',
        text: 'The weekly invoice report is ready and saved to report.csv.',
        tools: [
          { name: 'record__event_stream_status' },
          { name: 'record__event_stream_status' },
        ],
      },
    ],
    ...over,
  };
}

describe('S22c-K skill evolution heuristics', () => {
  it('builds kebab-case skill names from task titles', () => {
    expect(skillNameFromTitle('Prepare weekly invoice report!')).toBe('prepare-weekly-invoice-report');
    expect(skillNameFromTitle('  ___  ')).toBe('task-workflow');
    expect(skillNameFromTitle('a'.repeat(100))).toHaveLength(44);
    expect(normalizeSkillSlug(' My Skill / v2 ')).toBe('my-skill-v2');
  });

  it('does not suggest for running, failed, empty or one-off tasks', () => {
    expect(analyzeTaskForSkill(baseInput({ status: 'running' }))).toBeNull();
    expect(analyzeTaskForSkill(baseInput({ status: 'failed' }))).toBeNull();
    expect(
      analyzeTaskForSkill(
        baseInput({
          messages: [
            { role: 'user', text: 'hi' },
            { role: 'assistant', text: 'hello' },
          ],
        }),
      ),
    ).toBeNull();
    expect(
      analyzeTaskForSkill(
        baseInput({
          messages: [
            { role: 'user', text: 'read one file' },
            { role: 'assistant', text: 'done', tools: [{ name: 'read' }] },
          ],
        }),
      ),
    ).toBeNull();
    expect(
      analyzeTaskForSkill(
        baseInput({
          messages: [
            { role: 'user', text: 'working' },
            { role: 'assistant', text: '', tools: [{ name: 'read' }, { name: 'read' }] },
          ],
        }),
      ),
    ).toBeNull();
  });

  it('suggests a skill for repeated tools and drafts an editable SKILL.md body', () => {
    const s = analyzeTaskForSkill(baseInput());
    expect(s).not.toBeNull();
    expect(s!.draft.name).toBe('prepare-weekly-invoice-report');
    expect(s!.draft.description).toContain('Prepare weekly invoice report');
    expect(s!.draft.description).toContain('2 recorded steps');
    expect(s!.signals).toMatchObject({ completed: true, toolCalls: 2, uniqueTools: 1, repeatedTool: 'event_stream_status', hooksRuns: 0, userTurns: 1 });
    expect(s!.draft.steps[0]).toBe('Check the recording status (×2)');
    expect(s!.draft.steps[1]).toContain('Verify the result: The weekly invoice report is ready');
    expect(s!.draft.body).toContain('# Prepare weekly invoice report');
    expect(s!.draft.body).toContain('## Steps');
    expect(s!.draft.body).toContain('1. Check the recording status (×2)');
    expect(s!.draft.body).toContain('do not copy secrets');
    expect(s!.fingerprint).toMatch(/^se-[0-9a-f]{8}-4$/);
    // Deterministic for the same task, different for another title or tool sequence.
    expect(analyzeTaskForSkill(baseInput())!.fingerprint).toBe(s!.fingerprint);
    expect(analyzeTaskForSkill(baseInput({ title: 'Another task' }))!.fingerprint).not.toBe(s!.fingerprint);
  });

  it('recognises hook usage, 3+ tool calls and multi-turn tool work as repeatable signals', () => {
    const withHooks = analyzeTaskForSkill(
      baseInput({
        messages: [
          { role: 'user', text: 'do it' },
          { role: 'assistant', text: 'done', tools: [{ name: 'developer__write' }], hooks: 3 },
        ],
      }),
    );
    expect(withHooks).not.toBeNull();
    expect(withHooks!.signals.hooksRuns).toBe(3);
    expect(withHooks!.draft.steps).toContain('Run the workflow with the task hooks active (3 hook runs recorded)');
    const three = analyzeTaskForSkill(
      baseInput({
        messages: [
          { role: 'user', text: 'go' },
          {
            role: 'assistant',
            text: 'all set',
            tools: [{ name: 'developer__grep' }, { name: 'developer__read' }, { name: 'wiki__wiki_search' }],
          },
        ],
      }),
    );
    expect(three?.signals.repeatedTool).toBeNull();
    expect(three?.draft.steps.slice(0, 3)).toEqual([
      'Search the codebase for relevant references',
      'Read the relevant files',
      'Search Repo Wiki knowledge cards and pages',
    ]);
    const multiTurn = analyzeTaskForSkill(
      baseInput({
        messages: [
          { role: 'user', text: 'first' },
          { role: 'assistant', text: 'ok', tools: [{ name: 'ui__ui_get_state' }] },
          { role: 'user', text: 'second' },
          { role: 'assistant', text: 'finished', tools: [{ name: 'ui__ui_save_state' }] },
        ],
      }),
    );
    expect(multiTurn?.signals.userTurns).toBe(2);
    expect(multiTurn?.signals.toolCalls).toBe(2);
  });

  it('dedupes against existing skills and dismissed fingerprints', () => {
    const s = analyzeTaskForSkill(baseInput())!;
    expect(isSuggestionOffered(s, { enabled: true })).toBe(true);
    expect(isSuggestionOffered(s, { enabled: false })).toBe(false);
    expect(isSuggestionOffered(null, { enabled: true })).toBe(false);
    expect(isSuggestionOffered(s, { enabled: true, dismissed: [s.fingerprint] })).toBe(false);
    expect(isSuggestionOffered(s, { enabled: true, existingSkills: [{ name: 'Weekly Report', slug: 'prepare-weekly-invoice-report' }] })).toBe(false);
    expect(isSuggestionOffered(s, { enabled: true, existingSkills: [{ name: 'prepare-weekly-invoice-report', slug: 'other-slug' }] })).toBe(false);
    expect(isSuggestionOffered(s, { enabled: true, existingSkills: [{ name: 'Unrelated', slug: 'unrelated' }] })).toBe(true);
    expect(isSuggestionOffered(s, { enabled: true, draftName: 'custom-name', existingSkills: [{ name: 'Custom Name', slug: 'custom-name' }] })).toBe(false);
    expect(parseDismissedSuggestions('["a","b",3]')).toEqual(['a', 'b']);
    expect(parseDismissedSuggestions('not json')).toEqual([]);
    expect(parseDismissedSuggestions(null)).toEqual([]);
  });
});
