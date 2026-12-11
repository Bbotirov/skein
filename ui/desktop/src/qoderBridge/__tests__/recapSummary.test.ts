import { describe, expect, it } from 'vitest';
import { recapSummaryLines } from '../../shared/recap';

describe('recapSummaryLines (S18-B)', () => {
  it('drops "Turn finished" boilerplate and keeps at most two lines', () => {
    expect(recapSummaryLines({ source: 'model', lines: ['S16_4 recap of X', 'Turn finished, see the transcript'] })).toEqual(['S16_4 recap of X']);
    expect(recapSummaryLines({ source: 'model', lines: ['Fixed the parser', 'Added two tests', 'Ran vitest'] })).toEqual(['Fixed the parser', 'Added two tests']);
  });

  it('orders heuristic lines result → changes → goal, tool tallies last', () => {
    const lines = ['Goal: create hello.html', 'Changed 1 file: hello.html', 'Tools: Write, Bash ×2', 'Result: Created hello.html.'];
    expect(recapSummaryLines({ source: 'heuristic', lines })).toEqual(['Result: Created hello.html.', 'Changed 1 file: hello.html']);
    expect(recapSummaryLines({ source: 'heuristic', lines: ['Tools: Read'] })).toEqual(['Tools: Read']);
    expect(recapSummaryLines({ source: 'heuristic', lines: ['Goal: a', 'Last turn was stopped.'] })).toEqual(['Last turn was stopped.', 'Goal: a']);
  });

  it('an empty or boilerplate-only recap yields no lines', () => {
    expect(recapSummaryLines({ source: 'model', lines: ['Turn finished', '  '] })).toEqual([]);
  });
});
