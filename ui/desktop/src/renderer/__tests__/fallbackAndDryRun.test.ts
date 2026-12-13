import { describe, it, expect, beforeEach } from 'vitest';
import { buildDryRunSummary } from '../../shared/dryRun';
import {
  loadFallbackConfig,
  saveFallbackConfig,
  selectNextFallbackModel,
} from '../../shared/modelFallback';
import { resolveShellProfile } from '../../qoderBridge/terminalHost';

describe('buildDryRunSummary (G6)', () => {
  it('detects command execution targets and reversibility', () => {
    const safe = buildDryRunSummary({
      approvalId: 'a1',
      sessionId: 's1',
      runId: 'r1',
      toolName: 'bash',
      summary: 'List files',
      riskLevel: 'normal',
      reason: 'Read workspace',
      input: { command: 'ls -la', cwd: 'C:\\repo' },
      createdAt: '2026-01-01T00:00:00.000Z',
      cwd: 'C:\\repo',
    });
    expect(safe.operation).toBe('command_exec');
    expect(safe.reversible).toBe(true);
    expect(safe.targets).toContain('C:\\repo');
    expect(safe.commandPreview).toContain('ls -la');

    const risky = buildDryRunSummary({
      approvalId: 'a2',
      sessionId: 's1',
      runId: 'r1',
      toolName: 'shell',
      summary: 'Delete build folder',
      riskLevel: 'dangerous',
      reason: 'Destructive delete',
      input: { command: 'rm -rf dist' },
      risks: [{ kind: 'destructive', detail: 'rm -rf' }],
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    expect(risky.reversible).toBe(false);
  });
});

describe('modelFallback (E5)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('persists fallback chain and selects next untried candidate', () => {
    saveFallbackConfig({ autoSelect: false, fallbackChain: ['m-backup', 'm-third'] });
    const cfg = loadFallbackConfig();
    expect(cfg.fallbackChain).toEqual(['m-backup', 'm-third']);

    expect(
      selectNextFallbackModel('m-primary', ['m-primary'], ['m-primary', 'm-backup', 'm-third'], cfg),
    ).toBe('m-backup');

    expect(
      selectNextFallbackModel('m-backup', ['m-primary', 'm-backup'], ['m-primary', 'm-backup', 'm-third'], cfg),
    ).toBe('m-third');

    expect(
      selectNextFallbackModel('m-third', ['m-primary', 'm-backup', 'm-third'], ['m-primary', 'm-backup', 'm-third'], cfg),
    ).toBeNull();
  });

  it('falls back to autoSelect when fallbackChain is empty or exhausted', () => {
    const picked = selectNextFallbackModel('m-a', ['m-a'], ['m-a', 'm-b'], {
      autoSelect: true,
      fallbackChain: [],
    });
    expect(picked).toBe('m-b');
  });
});

describe('resolveShellProfile (E4)', () => {
  it('maps cmd and powershell profiles on Windows', () => {
    const cmd = resolveShellProfile('cmd', 'win32');
    expect(cmd.file).toBe('cmd.exe');
    expect(cmd.profile).toBe('cmd');

    const ps = resolveShellProfile('powershell', 'win32');
    expect(ps.file).toBe('powershell.exe');
    expect(ps.profile).toBe('powershell');
  });
});
