import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  firstComfyImage,
  formatGenOutput,
  formatSearchOutput,
  generateImage,
  parseBraveImages,
  parseDdgImages,
  parseDdgVqd,
  parseSerpApiImages,
  parseSize,
  redact,
  resolveGenProvider,
  resolveSearchProvider,
  searchImages,
} from '../../../resources/mcp-servers/image-tools-core.mjs';
import { isInsideDir, isProxyImageType, parseImageToolOutput, stripImagesMarker } from '../../shared/imageTools';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skein-img-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a5e2a8a90000000049454e44ae426082', 'hex');
const KEY = 'sk-test-secret-123456';

type Call = { url: string; init?: Record<string, unknown> };
function fakeFetch(routes: Array<[RegExp, (call: Call) => unknown]>, calls: Call[] = []) {
  return async (url: string, init?: Record<string, unknown>) => {
    calls.push({ url, init });
    const route = routes.find(([re]) => re.test(url));
    if (!route) return { ok: false, status: 404, json: async () => ({}), text: async () => '', arrayBuffer: async () => new ArrayBuffer(0) };
    const body = route[1]({ url, init });
    return {
      ok: true,
      status: 200,
      json: async () => body,
      text: async () => String(body),
      arrayBuffer: async () => {
        const b = body as Buffer;
        return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
      },
    };
  };
}

describe('image search providers', () => {
  it('validates keys per provider', () => {
    expect(resolveSearchProvider({})).toEqual({ provider: 'duckduckgo' });
    expect(resolveSearchProvider({ SKEIN_IMAGE_SEARCH_PROVIDER: 'brave' }).error).toMatch(/BRAVE_SEARCH_API_KEY/);
    expect(resolveSearchProvider({ SKEIN_IMAGE_SEARCH_PROVIDER: 'serpapi', SERPAPI_API_KEY: KEY }).key).toBe(KEY);
    expect(resolveSearchProvider({ SKEIN_IMAGE_SEARCH_PROVIDER: 'bing' }).error).toMatch(/Unknown/);
  });

  it('parses DuckDuckGo, Brave and SerpAPI payloads and drops non-http rows', () => {
    expect(parseDdgVqd(`<script>vqd="4-123456789";</script>`)).toBe('4-123456789');
    expect(parseDdgVqd('nothing')).toBeNull();
    const ddg = parseDdgImages({ results: [{ title: 'Cat', url: 'https://a.example/cat', thumbnail: 'https://t.example/1.jpg', image: 'https://i.example/1.jpg', source: 'Bing' }, { title: 'bad', url: 'javascript:alert(1)', thumbnail: 'https://t/x' }] });
    expect(ddg).toHaveLength(1);
    expect(ddg[0]).toMatchObject({ title: 'Cat', source: 'Bing' });
    const brave = parseBraveImages({ results: [{ title: 'Dog', url: 'https://www.dogs.example/p', thumbnail: { src: 'https://t.example/d.jpg' }, properties: { url: 'https://i.example/d.jpg', width: 800, height: 600 } }] });
    expect(brave[0]).toMatchObject({ source: 'dogs.example', width: 800 });
    const serp = parseSerpApiImages({ images_results: [{ title: 'Owl', link: 'https://owl.example', thumbnail: 'https://t.example/o.jpg', original: 'https://i.example/o.jpg', source: 'Owls' }] });
    expect(serp[0].image).toBe('https://i.example/o.jpg');
  });

  it('DuckDuckGo flow: token page, then the JSON API, capped results', async () => {
    const calls: Call[] = [];
    const rows = Array.from({ length: 30 }, (_, i) => ({ title: `r${i}`, url: `https://s.example/${i}`, thumbnail: `https://t.example/${i}.jpg` }));
    const res = await searchImages({
      query: 'red panda',
      maxResults: 5,
      env: { SKEIN_IMAGE_SEARCH_DDG_BASE: 'http://127.0.0.1:1' },
      fetchImpl: fakeFetch([[/\/\?q=/, () => 'vqd="4-42"'], [/\/i\.js/, () => ({ results: rows })]], calls),
    });
    expect(res.results).toHaveLength(5);
    expect(calls[1].url).toContain('vqd=4-42');
    expect(formatSearchOutput(res)).toContain('SKEIN_IMAGES_JSON:');
  });

  it('Brave sends the key as a header, never in the URL', async () => {
    const calls: Call[] = [];
    await searchImages({
      query: 'x',
      env: { SKEIN_IMAGE_SEARCH_PROVIDER: 'brave', BRAVE_SEARCH_API_KEY: KEY, SKEIN_IMAGE_SEARCH_BRAVE_BASE: 'http://127.0.0.1:1' },
      fetchImpl: fakeFetch([[/images\/search/, () => ({ results: [] })]], calls),
    });
    expect(calls[0].url).not.toContain(KEY);
    expect((calls[0].init?.headers as Record<string, string>)['X-Subscription-Token']).toBe(KEY);
  });

  it('rejects empty and oversized queries', async () => {
    await expect(searchImages({ query: '  ' })).rejects.toThrow(/required/);
    await expect(searchImages({ query: 'x'.repeat(301) })).rejects.toThrow(/too long/);
  });
});

describe('image generation providers', () => {
  it('validates provider config and keys', () => {
    expect(resolveGenProvider({}).error).toMatch(/SKEIN_IMAGE_GEN_API_KEY/);
    expect(resolveGenProvider({ SKEIN_IMAGE_GEN_BASE_URL: 'http://127.0.0.1:9000/v1' }).error).toBeUndefined();
    expect(resolveGenProvider({ SKEIN_IMAGE_GEN_PROVIDER: 'nvidia' }).error).toMatch(/NVIDIA_API_KEY/);
    expect(resolveGenProvider({ SKEIN_IMAGE_GEN_PROVIDER: 'comfyui' }).error).toMatch(/checkpoint/);
    expect(resolveGenProvider({ SKEIN_IMAGE_GEN_PROVIDER: 'a1111' }).baseUrl).toBe('http://127.0.0.1:7860');
    expect(resolveGenProvider({ SKEIN_IMAGE_GEN_PROVIDER: 'none' }).error).toMatch(/off/);
  });

  it('parses size with limits', () => {
    expect(parseSize(undefined)).toEqual({ width: 1024, height: 1024 });
    expect(parseSize('512x768')).toEqual({ width: 512, height: 768 });
    expect(() => parseSize('4096x4096')).toThrow();
    expect(() => parseSize('big')).toThrow();
  });

  it('OpenAI-compatible: bearer key, b64 image saved as PNG', async () => {
    const calls: Call[] = [];
    const img = await generateImage({
      prompt: 'A lighthouse at dusk',
      env: { SKEIN_IMAGE_GEN_API_KEY: KEY, SKEIN_IMAGE_GEN_BASE_URL: 'http://127.0.0.1:1/v1' },
      fetchImpl: fakeFetch([[/images\/generations/, () => ({ data: [{ b64_json: PNG.toString('base64') }] })]], calls),
      outDir: path.join(tmp, 'gen'),
      now: () => 1796000000000,
    });
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(String(calls[0].init?.body))).not.toHaveProperty('model');
    expect(img.path.endsWith('-a-lighthouse-at-dusk.png')).toBe(true);
    expect(fs.readFileSync(img.path).equals(PNG)).toBe(true);
    expect(formatGenOutput(img)).not.toContain(KEY);
  });

  it('OpenAI-compatible url response, NVIDIA artifacts, A1111 images, ComfyUI history flow', async () => {
    const outDir = path.join(tmp, 'gen2');
    const viaUrl = await generateImage({
      prompt: 'url',
      env: { SKEIN_IMAGE_GEN_BASE_URL: 'http://localhost:1/v1', SKEIN_IMAGE_GEN_MODEL: 'local-sd' },
      fetchImpl: fakeFetch([[/generations/, () => ({ data: [{ url: 'http://localhost:1/f.png' }] })], [/f\.png/, () => PNG]]),
      outDir,
    });
    expect(viaUrl.model).toBe('local-sd');
    const nim = await generateImage({
      prompt: 'nim',
      env: { SKEIN_IMAGE_GEN_PROVIDER: 'nvidia', NVIDIA_API_KEY: KEY, SKEIN_IMAGE_GEN_BASE_URL: 'http://127.0.0.1:1/sdxl' },
      fetchImpl: fakeFetch([[/sdxl/, () => ({ artifacts: [{ base64: PNG.toString('base64') }] })]]),
      outDir,
    });
    expect(nim.provider).toBe('nvidia');
    await expect(
      generateImage({
        prompt: 'nim gone',
        env: { SKEIN_IMAGE_GEN_PROVIDER: 'nvidia', NVIDIA_API_KEY: KEY, SKEIN_IMAGE_GEN_BASE_URL: 'http://127.0.0.1:1/retired' },
        fetchImpl: fakeFetch([]),
        outDir,
      }),
    ).rejects.toThrow(/HTTP 404 .*not available for the key's account.*SKEIN_IMAGE_GEN_BASE_URL/);
    const a1111 = await generateImage({
      prompt: 'a1111',
      size: '512x512',
      env: { SKEIN_IMAGE_GEN_PROVIDER: 'a1111' },
      fetchImpl: fakeFetch([[/txt2img/, () => ({ images: [PNG.toString('base64')] })]]),
      outDir,
    });
    expect(a1111.width).toBe(512);
    let polls = 0;
    const comfy = await generateImage({
      prompt: 'comfy',
      env: { SKEIN_IMAGE_GEN_PROVIDER: 'comfyui', SKEIN_IMAGE_GEN_MODEL: 'sd.safetensors' },
      fetchImpl: fakeFetch([
        [/\/prompt$/, () => ({ prompt_id: 'p1' })],
        [/\/history\/p1/, () => (++polls < 2 ? {} : { p1: { outputs: { 9: { images: [{ filename: 'skein_0001.png', subfolder: '', type: 'output' }] } } } })],
        [/\/view\?/, () => PNG],
      ]),
      outDir,
    });
    expect(comfy.provider).toBe('comfyui');
    expect(firstComfyImage({}, 'x')).toBeNull();
  });

  it('refuses non-image data and redacts keys in errors', async () => {
    await expect(
      generateImage({
        prompt: 'x',
        env: { SKEIN_IMAGE_GEN_PROVIDER: 'a1111' },
        fetchImpl: fakeFetch([[/txt2img/, () => ({ images: [Buffer.from('not an image').toString('base64')] })]]),
        outDir: tmp,
      }),
    ).rejects.toThrow(/not a PNG/);
    expect(redact(`failed with ${KEY}`, { OPENAI_API_KEY: KEY })).toBe('failed with ***');
    expect(redact('Authorization: Bearer abcdefghijklmnop', {})).toBe('Authorization: Bearer ***');
  });
});

describe('UI side of image tools', () => {
  it('parses the marker line and strips it from the visible output', () => {
    const out = `Found 1 image\nSKEIN_IMAGES_JSON: ${JSON.stringify({ kind: 'search', provider: 'duckduckgo', query: 'q', results: [{ title: 't', url: 'https://a', thumbnail: 'https://b', source: 's' }, { url: 'file:///c', thumbnail: 'https://x' }] })}`;
    const p = parseImageToolOutput(out);
    expect(p?.kind).toBe('search');
    expect(p && p.kind === 'search' ? p.results.length : 0).toBe(1);
    expect(stripImagesMarker(out)).toBe('Found 1 image');
    expect(parseImageToolOutput('SKEIN_IMAGES_JSON: {broken')).toBeNull();
    expect(parseImageToolOutput(undefined)).toBeNull();
  });

  it('proxy accepts raster images only and generated files only from their folder', () => {
    expect(isProxyImageType('image/png')).toBe(true);
    expect(isProxyImageType('image/svg+xml')).toBe(false);
    expect(isProxyImageType('text/html')).toBe(false);
    expect(isInsideDir('C:\\data\\generated\\a.png', 'C:\\data\\generated', '\\')).toBe(true);
    expect(isInsideDir('C:\\data\\generated\\..\\secret.json', 'C:\\data\\generated', '\\')).toBe(false);
    expect(isInsideDir('C:\\data\\generated-evil\\a.png', 'C:\\data\\generated', '\\')).toBe(false);
  });
});
