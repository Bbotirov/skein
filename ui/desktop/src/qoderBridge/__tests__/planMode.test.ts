import { describe, expect, it } from 'vitest';
import {
  baseToolName,
  buildPlanRevisionPrompt,
  decidePlanModeTool,
  isReadOnlyShellCommand,
  nextPlanStatus,
  toolNameFromPermissionTitle,
} from '../../shared/planMode';

describe('plan mode policy', () => {
  it('blocks write/edit/create/delete tools', () => {
    for (const t of ['write', 'developer__write', 'edit', 'developer__text_editor', 'str_replace', 'create_file', 'delete_file', 'filesystem__move_file', 'computer-use__type_text', 'computer-use__launch_app', 'memory__remember_memory', 'code-index__reindex']) {
      expect(decidePlanModeTool(t, {}).allow, t).toBe(false);
    }
  });

  it('allows read-only tools', () => {
    for (const t of ['read', 'developer__read', 'load', 'load_skill', 'code-index__search_code', 'glob', 'grep', 'fetch__fetch', 'web-search__web_search', 'todo__todo_write', 'context7__resolve-library-id', 'filesystem__list_directory', 'plugin-x__get_status', 'delegate']) {
      expect(decidePlanModeTool(t, {}).allow, t).toBe(true);
    }
  });

  it('treats unknown tools as not read-only', () => {
    expect(decidePlanModeTool('plugin-x__frobnicate', {}).allow).toBe(false);
    expect(decidePlanModeTool('', {}).allow).toBe(false);
  });

  it('allows read-only shell commands and blocks mutating ones', () => {
    const ok = ['ls -la', 'git status', 'git diff HEAD~1', 'rg -n foo src', 'Get-ChildItem -Recurse | Select-String foo', 'cat a.txt | head -5', 'dir', 'git branch --show-current', 'ls 2>nul', 'node --version'];
    const bad = ['echo hi > a.txt', 'echo hi >> a.txt', 'rm -rf x', 'Remove-Item x', 'git commit -m x', 'git branch new-one', 'npm install', 'ls; rm a', 'ls && touch b', 'find . -delete', 'node -e "require(\'fs\').writeFileSync(1)"', 'cat $(rm a)', 'Set-Content a.txt x', ''];
    for (const c of ok) expect(isReadOnlyShellCommand(c), c).toBe(true);
    for (const c of bad) expect(isReadOnlyShellCommand(c), c).toBe(false);
    expect(decidePlanModeTool('developer__shell', { command: 'git log -3' }).allow).toBe(true);
    expect(decidePlanModeTool('shell', { command: 'mkdir build' }).allow).toBe(false);
  });

  it('parses tool names from ACP permission titles', () => {
    expect(toolNameFromPermissionTitle('write · C:\\x\\a.txt')).toBe('write');
    expect(toolNameFromPermissionTitle(undefined)).toBe('');
    expect(baseToolName('developer__shell')).toBe('shell');
  });

  it('moves through plan states', () => {
    let s = nextPlanStatus(undefined, 'turn_start');
    expect(s).toBe('drafting');
    s = nextPlanStatus(s, 'turn_done');
    expect(s).toBe('ready');
    s = nextPlanStatus(s, 'reject');
    expect(s).toBe('rejected');
    s = nextPlanStatus(s, 'revise');
    expect(s).toBe('drafting');
    expect(nextPlanStatus(s, 'turn_aborted')).toBe('discarded');
    s = nextPlanStatus(nextPlanStatus(s, 'turn_done'), 'approve');
    expect(s).toBe('approved');
    expect(nextPlanStatus(s, 'reject')).toBe('approved');
    expect(nextPlanStatus(s, 'exit')).toBeUndefined();
  });

  it('builds revision prompts', () => {
    expect(buildPlanRevisionPrompt('  use TS  ')).toContain('use TS');
    expect(buildPlanRevisionPrompt('')).toMatch(/rejected/);
  });
});
