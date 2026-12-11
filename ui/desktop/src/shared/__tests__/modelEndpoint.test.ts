import { describe, expect, it } from 'vitest';
import {
  checkApiKey,
  checkBaseUrl,
  checkModelId,
  hostOf,
  maskKey,
  normalizeBaseUrl,
  parseModelList,
  upstreamUrl,
} from '../modelEndpoint';

describe('Add model: Base URL', () => {
  it('normalizes pasted endpoints to the base', () => {
    expect(normalizeBaseUrl(' https://api.example.com/v1/ ')).toBe('https://api.example.com/v1');
    expect(normalizeBaseUrl('https://api.example.com/v1/chat/completions')).toBe('https://api.example.com/v1');
    expect(normalizeBaseUrl('https://api.example.com/v1/models/')).toBe('https://api.example.com/v1');
  });

  it('accepts https anywhere and http only on localhost', () => {
    expect(checkBaseUrl('https://api.example.com/v1')).toEqual({ ok: true, value: 'https://api.example.com/v1' });
    expect(checkBaseUrl('http://localhost:11434/v1').ok).toBe(true);
    expect(checkBaseUrl('http://127.0.0.1:1234/v1').ok).toBe(true);
    expect(checkBaseUrl('http://api.example.com/v1')).toMatchObject({ ok: false, error: expect.stringMatching(/https/) });
  });

  it('rejects empty, relative, non-http and credential URLs', () => {
    expect(checkBaseUrl('')).toMatchObject({ ok: false, error: 'Base URL is required' });
    expect(checkBaseUrl('api.example.com/v1').ok).toBe(false);
    expect(checkBaseUrl('ftp://example.com').ok).toBe(false);
    expect(checkBaseUrl('file:///C:/x').ok).toBe(false);
    expect(checkBaseUrl('https://user:secret@api.example.com/v1')).toMatchObject({ ok: false, error: expect.stringMatching(/API key field/) });
  });
});

describe('Add model: API key', () => {
  it('requires a single-token key of sane length', () => {
    expect(checkApiKey('  sk-test-1234567890  ')).toEqual({ ok: true, value: 'sk-test-1234567890' });
    expect(checkApiKey('').ok).toBe(false);
    expect(checkApiKey('short').ok).toBe(false);
    expect(checkApiKey('sk-abc def-123456').ok).toBe(false);
    expect(checkApiKey('x'.repeat(2000)).ok).toBe(false);
  });

  it('refuses a pasted "Bearer" prefix', () => {
    expect(checkApiKey('Bearer sk-test-1234567890')).toMatchObject({ ok: false, error: expect.stringMatching(/Bearer/) });
  });

  it('error messages never echo the key', () => {
    const key = 'sk-secret value-0123456789';
    const res = checkApiKey(key);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).not.toContain('secret');
  });
});

describe('Add model: model list and ids', () => {
  it('parses OpenAI, {models} and bare-array answers', () => {
    expect(parseModelList({ object: 'list', data: [{ id: 'b-model' }, { id: 'a-model' }, { id: 'a-model' }] })).toEqual(['a-model', 'b-model']);
    expect(parseModelList({ models: [{ name: 'models/gemma' }, { model: 'llama3.2' }] })).toEqual(['gemma', 'llama3.2']);
    expect(parseModelList(['x', 'y'])).toEqual(['x', 'y']);
  });

  it('returns nothing for answers without a list', () => {
    expect(parseModelList({})).toEqual([]);
    expect(parseModelList(null)).toEqual([]);
    expect(parseModelList('<html>')).toEqual([]);
    expect(parseModelList({ data: [{ id: '' }, { id: 'has space' }, 42] })).toEqual([]);
  });

  it('checks a manual model id', () => {
    expect(checkModelId(' org/model-7b ')).toEqual({ ok: true, value: 'org/model-7b' });
    expect(checkModelId('').ok).toBe(false);
    expect(checkModelId('two words').ok).toBe(false);
  });
});

describe('Add model: what the UI may show', () => {
  it('masks keys down to the last four characters', () => {
    expect(maskKey('sk-test-1234567890abcd')).toBe('••••••••abcd');
    expect(maskKey('12345678')).toBe('••••••••');
    expect(maskKey('')).toBe('');
    expect(maskKey(undefined)).toBe('');
  });

  it('shows the host and joins upstream paths', () => {
    expect(hostOf('https://api.example.com/v1')).toBe('api.example.com');
    expect(hostOf('http://localhost:11434/v1')).toBe('localhost:11434');
    expect(upstreamUrl('https://api.example.com/v1/', '/chat/completions')).toBe('https://api.example.com/v1/chat/completions');
    expect(upstreamUrl('https://api.example.com/v1', 'models')).toBe('https://api.example.com/v1/models');
  });
});
