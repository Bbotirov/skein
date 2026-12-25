// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { applyExtensionTimeouts, resolveProviderAndModel } from '../providerConfig';
import { DEFAULT_SETTINGS } from '../../shared/settings';

const dir = path.join(process.cwd(), 'node_modules', '.cache', 'ext-timeout-null-test');
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('applyExtensionTimeouts and resolveProviderAndModel edge cases', () => {
  it('applyExtensionTimeouts replaces timeout: null as well as numeric timeout (developer extension)', () => {
    fs.mkdirSync(dir, { recursive: true });
    const cfg = path.join(dir, 'config.yaml');
    fs.writeFileSync(cfg, [
      'extensions:',
      '  developer:',
      '    enabled: true',
      '    type: builtin',
      '    timeout: null',
      '  memory:',
      '    enabled: true',
      '    timeout: 300',
      '  tutorial:',
      '    enabled: true',
      '    timeout: null',
      '',
    ].join('\n'));
    expect(applyExtensionTimeouts(cfg, 30)).toBe(true);
    const out = fs.readFileSync(cfg, 'utf8');
    expect(out).toContain('    timeout: 30\n  memory:');
    expect(out).toContain('    timeout: 30\n  tutorial:');
    expect(out).not.toContain('timeout: null');
    expect(out).not.toContain('timeout: 300');
  });

  it('resolveProviderAndModel falls back to defaultModelId instead of throwing .trim() on undefined/null modelId', () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    settings.model.defaultModelId = 'model-opencode-go-deepseek-v4-1-flash::deepseek-v4.1-flash';
    settings.model.customModels = [
      ...settings.model.customModels.filter((m) => m.id !== settings.model.defaultModelId),
      {
        id: 'model-opencode-go-deepseek-v4-1-flash::deepseek-v4.1-flash',
        label: 'DS',
        providerId: 'model-opencode-go-deepseek-v4-1-flash',
        model: 'deepseek-v4.1-flash',
        contextWindow: 1000000,
        maxContextWindow: 1000000,
        capabilities: ['tools', 'thinking'],
      } as never,
    ];
    const r1 = resolveProviderAndModel(undefined as unknown as string, settings);
    const r2 = resolveProviderAndModel(null as unknown as string, settings);
    expect(r1).not.toBeNull();
    expect(r1?.modelName).toBe('deepseek-v4.1-flash');
    expect(r2?.modelName).toBe('deepseek-v4.1-flash');
  });
});
