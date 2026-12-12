import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  autoCompactAt,
  checkContextWindow,
  checkContextWindowThousands,
  contextWindowForModel,
  DEFAULT_CONTEXT_WINDOW,
  formatTokensShort,
  normalizeContextWindow,
} from '../models';
import { CustomModelConfigSchema, SettingsSchema } from '../settings';
import { writeProxiedProviderFile } from '../../qoderBridge/providerConfig';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('S20-I context window', () => {
  it('accepts 8k…2M and refuses the rest', () => {
    expect(checkContextWindow(8000)).toEqual({ ok: true, value: 8000 });
    expect(checkContextWindow(2000000)).toEqual({ ok: true, value: 2000000 });
    expect(checkContextWindow(7999).ok).toBe(false);
    expect(checkContextWindow(2000001).ok).toBe(false);
    expect(checkContextWindow(128000.5).ok).toBe(false);
  });

  it('Custom is typed in thousands of tokens', () => {
    expect(checkContextWindowThousands('300')).toEqual({ ok: true, value: 300000 });
    expect(checkContextWindowThousands(' 2000 ')).toEqual({ ok: true, value: 2000000 });
    expect(checkContextWindowThousands('7').ok).toBe(false);
    expect(checkContextWindowThousands('2001').ok).toBe(false);
    expect(checkContextWindowThousands('1.5').ok).toBe(false);
    expect(checkContextWindowThousands('').ok).toBe(false);
  });

  it('migrates missing or broken stored values to 128k and keeps valid ones', () => {
    const base = { id: 'p::m', label: 'm', providerId: 'p', model: 'm' };
    expect(CustomModelConfigSchema.parse(base).contextWindow).toBe(DEFAULT_CONTEXT_WINDOW);
    expect(CustomModelConfigSchema.parse({ ...base, contextWindow: 0 }).contextWindow).toBe(128000);
    expect(CustomModelConfigSchema.parse({ ...base, contextWindow: 5e9 }).contextWindow).toBe(128000);
    expect(CustomModelConfigSchema.parse({ ...base, contextWindow: 400000, maxContextWindow: 400000 })).toMatchObject({
      contextWindow: 400000,
      maxContextWindow: 400000,
    });
    // A whole settings file from S19 (128k everywhere) parses unchanged.
    const s19 = SettingsSchema.parse({
      model: { customModels: [{ ...base, contextWindow: 128000, maxContextWindow: 128000 }], defaultModelId: 'p::m' },
    });
    expect(s19.model.customModels[0]).toMatchObject({ contextWindow: 128000, maxContextWindow: 128000 });
    expect(normalizeContextWindow('400000')).toBe(128000);
  });

  it('auto-compaction threshold is 80%', () => {
    expect(autoCompactAt(400000)).toBe(320000);
    expect(autoCompactAt(128000)).toBe(102400);
    expect(formatTokensShort(320000)).toBe('320k');
    expect(formatTokensShort(1000000)).toBe('1M');
    expect(formatTokensShort(1600000)).toBe('1.6M');
  });

  it('a task takes its model window; unknown models get 128k', () => {
    const models = [{ id: 'a::x', contextWindow: 400000 }, { id: 'b::y', contextWindow: 1000000 }];
    expect(contextWindowForModel('a::x', models)).toBe(400000);
    expect(contextWindowForModel('b::y', models)).toBe(1000000);
    expect(contextWindowForModel('gone', models)).toBe(128000);
    expect(contextWindowForModel(undefined, models)).toBe(128000);
  });

  it('writes context_limit into the custom provider file', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-s20-ctx-'));
    dirs.push(root);
    const provider = {
      id: 'model-demo',
      label: 'demo',
      type: 'openai-compatible' as const,
      protocol: 'openai' as const,
      authType: 'bearer' as const,
      baseUrl: 'https://api.example.com/v1',
      apiKeyRef: 'vault:model-demo',
      models: ['big', 'legacy'],
      enabled: true,
    };
    const models = [
      CustomModelConfigSchema.parse({ id: 'model-demo::big', label: 'big', providerId: 'model-demo', model: 'big', contextWindow: 400000 }),
      CustomModelConfigSchema.parse({ id: 'model-demo::legacy', label: 'legacy', providerId: 'model-demo', model: 'legacy' }),
    ];
    const { filePath } = writeProxiedProviderFile(root, provider, models, { apiUrl: 'http://127.0.0.1:1', basePath: 't/p/x' });
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    expect(parsed.models).toEqual([
      expect.objectContaining({ name: 'big', context_limit: 400000 }),
      expect.objectContaining({ name: 'legacy', context_limit: 128000 }),
    ]);
    const text = fs.readFileSync(filePath, 'utf8');
    expect(text).not.toContain('vault:');
    expect(text).not.toContain('api.example.com');
  });
});
