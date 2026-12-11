// Image search and image generation providers for the bundled image MCP servers (S16-4 block G).
// Keys come only from the environment (the user's env or the app vault passed to goose serve);
// they are never written to output, logs or files.
import fs from 'node:fs';
import path from 'node:path';

export const IMAGES_MARKER = 'SKEIN_IMAGES_JSON:';
export const SEARCH_TIMEOUT_MS = 12000;
export const GEN_TIMEOUT_MS = 120000;
export const MAX_RESULTS = 24;
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

export function redact(text, env) {
  let out = String(text ?? '');
  for (const name of KEY_NAMES) {
    const v = env?.[name];
    if (v && v.length >= 6) out = out.split(v).join('***');
  }
  return out.replace(/(Bearer|token|key)([=:\s]+)[A-Za-z0-9._-]{12,}/gi, '$1$2***');
}

const KEY_NAMES = ['BRAVE_SEARCH_API_KEY', 'SERPAPI_API_KEY', 'SKEIN_IMAGE_GEN_API_KEY', 'OPENAI_API_KEY', 'NVIDIA_API_KEY'];

function isLocalUrl(url) {
  try {
    const h = new URL(url).hostname;
    return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1' || h.endsWith('.localhost');
  } catch {
    return false;
  }
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function clampMax(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return 8;
  return Math.min(Math.floor(v), MAX_RESULTS);
}

function normalizeResult(r) {
  const url = String(r.url ?? '');
  const thumbnail = String(r.thumbnail ?? r.image ?? '');
  if (!/^https?:\/\//i.test(url) || !/^https?:\/\//i.test(thumbnail)) return null;
  return {
    title: String(r.title ?? '').trim().slice(0, 200) || hostOf(url),
    url,
    thumbnail,
    image: /^https?:\/\//i.test(String(r.image ?? '')) ? String(r.image) : thumbnail,
    source: String(r.source ?? '').trim() || hostOf(url),
    width: Number(r.width) || undefined,
    height: Number(r.height) || undefined,
  };
}

// ---------- search providers ----------

export function resolveSearchProvider(env = process.env) {
  const provider = String(env.SKEIN_IMAGE_SEARCH_PROVIDER || 'duckduckgo').toLowerCase();
  if (provider === 'duckduckgo') return { provider };
  if (provider === 'brave') {
    if (!env.BRAVE_SEARCH_API_KEY) return { provider, error: 'BRAVE_SEARCH_API_KEY is not set (environment or app vault)' };
    return { provider, key: env.BRAVE_SEARCH_API_KEY };
  }
  if (provider === 'serpapi') {
    if (!env.SERPAPI_API_KEY) return { provider, error: 'SERPAPI_API_KEY is not set (environment or app vault)' };
    return { provider, key: env.SERPAPI_API_KEY };
  }
  return { provider, error: `Unknown image search provider "${provider}" (duckduckgo, brave, serpapi)` };
}

/** DuckDuckGo hands out a per-query `vqd` token on its HTML page; the image API needs it. */
export function parseDdgVqd(html) {
  const m = /vqd=["']?([\d-]+)["']?/.exec(String(html));
  return m ? m[1] : null;
}

export function parseDdgImages(json) {
  const rows = Array.isArray(json?.results) ? json.results : [];
  return rows
    .map((r) => normalizeResult({ title: r.title, url: r.url, thumbnail: r.thumbnail, image: r.image, source: r.source, width: r.width, height: r.height }))
    .filter(Boolean);
}

export function parseBraveImages(json) {
  const rows = Array.isArray(json?.results) ? json.results : [];
  return rows
    .map((r) =>
      normalizeResult({
        title: r.title,
        url: r.url,
        thumbnail: r.thumbnail?.src,
        image: r.properties?.url,
        source: r.source || r.meta_url?.hostname,
        width: r.properties?.width,
        height: r.properties?.height,
      }),
    )
    .filter(Boolean);
}

export function parseSerpApiImages(json) {
  const rows = Array.isArray(json?.images_results) ? json.images_results : [];
  return rows
    .map((r) =>
      normalizeResult({ title: r.title, url: r.link, thumbnail: r.thumbnail, image: r.original, source: r.source, width: r.original_width, height: r.original_height }),
    )
    .filter(Boolean);
}

// NIM answers 404 when the key's account has no access to the function and 410 once a model is retired.
async function nvidiaJson(call) {
  try {
    return await call();
  } catch (err) {
    const m = /^HTTP (404|410) /.exec(err instanceof Error ? err.message : '');
    if (!m) throw err;
    const why = m[1] === '410' ? 'this NVIDIA model has been retired' : 'this NVIDIA model is not available for the key\'s account';
    throw new Error(`${err.message}: ${why}. Set SKEIN_IMAGE_GEN_BASE_URL to a model your NVIDIA account can call, or pick another provider in Settings → Network.`);
  }
}

async function getJson(fetchImpl, url, init, signal, timeoutMs) {
  const resp = await fetchImpl(url, { ...init, signal: anySignal(signal, timeoutMs) });
  if (!resp.ok) throw new Error(`HTTP ${resp.status} from ${hostOf(url)}`);
  return resp.json();
}

function anySignal(signal, timeoutMs) {
  const t = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, t]) : t;
}

export async function searchImages({ query, maxResults, env = process.env, fetchImpl = fetch, signal }) {
  const q = String(query ?? '').trim();
  if (!q) throw new Error('query is required');
  if (q.length > 300) throw new Error('query is too long (max 300 characters)');
  const max = clampMax(maxResults);
  const cfg = resolveSearchProvider(env);
  if (cfg.error) throw new Error(cfg.error);
  let results;
  if (cfg.provider === 'duckduckgo') {
    const base = (env.SKEIN_IMAGE_SEARCH_DDG_BASE || 'https://duckduckgo.com').replace(/\/+$/, '');
    const page = await fetchImpl(`${base}/?q=${encodeURIComponent(q)}&iax=images&ia=images`, {
      headers: { 'User-Agent': UA, Accept: 'text/html' },
      signal: anySignal(signal, SEARCH_TIMEOUT_MS),
    });
    if (!page.ok) throw new Error(`HTTP ${page.status} from DuckDuckGo`);
    const vqd = parseDdgVqd(await page.text());
    if (!vqd) throw new Error('DuckDuckGo did not return a search token; try again later or switch provider');
    const json = await getJson(
      fetchImpl,
      `${base}/i.js?l=wt-wt&o=json&q=${encodeURIComponent(q)}&vqd=${encodeURIComponent(vqd)}&f=,,,,,&p=1`,
      { headers: { 'User-Agent': UA, Accept: 'application/json', Referer: `${base}/` } },
      signal,
      SEARCH_TIMEOUT_MS,
    );
    results = parseDdgImages(json);
  } else if (cfg.provider === 'brave') {
    const base = (env.SKEIN_IMAGE_SEARCH_BRAVE_BASE || 'https://api.search.brave.com').replace(/\/+$/, '');
    const json = await getJson(
      fetchImpl,
      `${base}/res/v1/images/search?q=${encodeURIComponent(q)}&count=${max}&safesearch=strict`,
      { headers: { Accept: 'application/json', 'X-Subscription-Token': cfg.key } },
      signal,
      SEARCH_TIMEOUT_MS,
    );
    results = parseBraveImages(json);
  } else {
    const base = (env.SKEIN_IMAGE_SEARCH_SERPAPI_BASE || 'https://serpapi.com').replace(/\/+$/, '');
    const json = await getJson(
      fetchImpl,
      `${base}/search.json?engine=google_images&q=${encodeURIComponent(q)}&api_key=${encodeURIComponent(cfg.key)}`,
      { headers: { Accept: 'application/json' } },
      signal,
      SEARCH_TIMEOUT_MS,
    );
    results = parseSerpApiImages(json);
  }
  return { provider: cfg.provider, query: q, results: results.slice(0, max) };
}

export function formatSearchOutput({ provider, query, results }) {
  const lines = [`Found ${results.length} image(s) for "${query}" via ${provider}.`];
  results.forEach((r, i) => lines.push(`${i + 1}. ${r.title} - ${r.url} (${r.source})`));
  lines.push(`${IMAGES_MARKER} ${JSON.stringify({ kind: 'search', provider, query, results })}`);
  return lines.join('\n');
}

// ---------- generation providers ----------

export function parseSize(size) {
  const m = /^(\d{3,4})x(\d{3,4})$/.exec(String(size || '1024x1024').trim());
  if (!m) throw new Error('size must look like 1024x1024');
  const w = Number(m[1]);
  const h = Number(m[2]);
  if (w < 256 || h < 256 || w > 2048 || h > 2048) throw new Error('size must be between 256 and 2048 px per side');
  return { width: w, height: h };
}

export function resolveGenProvider(env = process.env) {
  const provider = String(env.SKEIN_IMAGE_GEN_PROVIDER || 'openai').toLowerCase();
  const model = String(env.SKEIN_IMAGE_GEN_MODEL || '').trim();
  if (provider === 'openai') {
    const baseUrl = (env.SKEIN_IMAGE_GEN_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const key = env.SKEIN_IMAGE_GEN_API_KEY || env.OPENAI_API_KEY || '';
    if (!key && !isLocalUrl(baseUrl)) {
      return { provider, baseUrl, model, error: 'SKEIN_IMAGE_GEN_API_KEY (or OPENAI_API_KEY) is not set (environment or app vault)' };
    }
    return { provider, baseUrl, model, key };
  }
  if (provider === 'nvidia') {
    const baseUrl = (env.SKEIN_IMAGE_GEN_BASE_URL || 'https://ai.api.nvidia.com/v1/genai/stabilityai/stable-diffusion-xl').replace(/\/+$/, '');
    const key = env.NVIDIA_API_KEY || env.SKEIN_IMAGE_GEN_API_KEY || '';
    if (!key && !isLocalUrl(baseUrl)) return { provider, baseUrl, model, error: 'NVIDIA_API_KEY is not set (environment or app vault)' };
    return { provider, baseUrl, model, key };
  }
  if (provider === 'a1111') {
    return { provider, baseUrl: (env.SKEIN_IMAGE_GEN_BASE_URL || 'http://127.0.0.1:7860').replace(/\/+$/, ''), model };
  }
  if (provider === 'comfyui') {
    const baseUrl = (env.SKEIN_IMAGE_GEN_BASE_URL || 'http://127.0.0.1:8188').replace(/\/+$/, '');
    if (!model) return { provider, baseUrl, model, error: 'SKEIN_IMAGE_GEN_MODEL must name a ComfyUI checkpoint (for example sd_xl_base_1.0.safetensors)' };
    return { provider, baseUrl, model };
  }
  if (provider === 'none') return { provider, error: 'Image generation is turned off in Settings' };
  return { provider, error: `Unknown image generation provider "${provider}" (openai, nvidia, a1111, comfyui)` };
}

export function comfyWorkflow({ prompt, width, height, checkpoint, seed }) {
  return {
    4: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: checkpoint } },
    5: { class_type: 'EmptyLatentImage', inputs: { width, height, batch_size: 1 } },
    6: { class_type: 'CLIPTextEncode', inputs: { text: prompt, clip: ['4', 1] } },
    7: { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['4', 1] } },
    3: {
      class_type: 'KSampler',
      inputs: { seed, steps: 25, cfg: 7, sampler_name: 'euler', scheduler: 'normal', denoise: 1, model: ['4', 0], positive: ['6', 0], negative: ['7', 0], latent_image: ['5', 0] },
    },
    8: { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
    9: { class_type: 'SaveImage', inputs: { filename_prefix: 'skein', images: ['8', 0] } },
  };
}

export function firstComfyImage(history, promptId) {
  const outputs = history?.[promptId]?.outputs ?? {};
  for (const node of Object.values(outputs)) {
    const img = node?.images?.[0];
    if (img?.filename) return img;
  }
  return null;
}

function decodeBase64Image(b64) {
  const clean = String(b64 ?? '').replace(/^data:image\/\w+;base64,/, '');
  if (!clean) throw new Error('the provider returned no image data');
  const buf = Buffer.from(clean, 'base64');
  if (buf.length === 0 || buf.length > MAX_IMAGE_BYTES) throw new Error('the provider returned an empty or oversized image');
  return buf;
}

async function downloadBytes(fetchImpl, url, signal) {
  const resp = await fetchImpl(url, { signal: anySignal(signal, GEN_TIMEOUT_MS) });
  if (!resp.ok) throw new Error(`HTTP ${resp.status} while downloading the image`);
  const buf = Buffer.from(await resp.arrayBuffer());
  if (buf.length === 0 || buf.length > MAX_IMAGE_BYTES) throw new Error('downloaded image is empty or too large');
  return buf;
}

function imageExt(buf) {
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'jpg';
  if (buf.slice(0, 4).toString('ascii') === 'RIFF') return 'webp';
  throw new Error('the provider returned data that is not a PNG, JPEG or WebP image');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function generateImage({ prompt, size, env = process.env, fetchImpl = fetch, outDir, signal, now = Date.now }) {
  const text = String(prompt ?? '').trim();
  if (!text) throw new Error('prompt is required');
  if (text.length > 2000) throw new Error('prompt is too long (max 2000 characters)');
  if (!outDir) throw new Error('output folder is not configured');
  const { width, height } = parseSize(size);
  const cfg = resolveGenProvider(env);
  if (cfg.error) throw new Error(cfg.error);
  let bytes;
  if (cfg.provider === 'openai') {
    const body = { prompt: text, n: 1, size: `${width}x${height}`, ...(cfg.model ? { model: cfg.model } : {}) };
    const json = await getJson(
      fetchImpl,
      `${cfg.baseUrl}/images/generations`,
      { method: 'POST', headers: { 'Content-Type': 'application/json', ...(cfg.key ? { Authorization: `Bearer ${cfg.key}` } : {}) }, body: JSON.stringify(body) },
      signal,
      GEN_TIMEOUT_MS,
    );
    const item = json?.data?.[0];
    if (item?.b64_json) bytes = decodeBase64Image(item.b64_json);
    else if (item?.url) bytes = await downloadBytes(fetchImpl, item.url, signal);
    else throw new Error('the provider response has no image (data[0].b64_json or data[0].url)');
  } else if (cfg.provider === 'nvidia') {
    const json = await nvidiaJson(() => getJson(
      fetchImpl,
      cfg.baseUrl,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(cfg.key ? { Authorization: `Bearer ${cfg.key}` } : {}) },
        body: JSON.stringify({ text_prompts: [{ text, weight: 1 }], width, height, cfg_scale: 5, sampler: 'K_DPM_2_ANCESTRAL', steps: 25, seed: 0 }),
      },
      signal,
      GEN_TIMEOUT_MS,
    ));
    bytes = decodeBase64Image(json?.artifacts?.[0]?.base64 ?? json?.image);
  } else if (cfg.provider === 'a1111') {
    const json = await getJson(
      fetchImpl,
      `${cfg.baseUrl}/sdapi/v1/txt2img`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: text, width, height, steps: 25 }) },
      signal,
      GEN_TIMEOUT_MS,
    );
    bytes = decodeBase64Image(json?.images?.[0]);
  } else {
    const seed = Math.floor(now() % 1_000_000_007);
    const queued = await getJson(
      fetchImpl,
      `${cfg.baseUrl}/prompt`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: comfyWorkflow({ prompt: text, width, height, checkpoint: cfg.model, seed }), client_id: 'skein' }) },
      signal,
      GEN_TIMEOUT_MS,
    );
    const promptId = queued?.prompt_id;
    if (!promptId) throw new Error('ComfyUI did not accept the workflow');
    const deadline = now() + GEN_TIMEOUT_MS;
    let img = null;
    while (!img) {
      if (signal?.aborted) throw new Error('cancelled');
      if (now() > deadline) throw new Error('ComfyUI did not finish in time');
      const history = await getJson(fetchImpl, `${cfg.baseUrl}/history/${encodeURIComponent(promptId)}`, {}, signal, SEARCH_TIMEOUT_MS);
      img = firstComfyImage(history, promptId);
      if (!img) await sleep(500);
    }
    const q = new URLSearchParams({ filename: img.filename, subfolder: img.subfolder ?? '', type: img.type ?? 'output' });
    bytes = await downloadBytes(fetchImpl, `${cfg.baseUrl}/view?${q.toString()}`, signal);
  }
  const ext = imageExt(bytes);
  fs.mkdirSync(outDir, { recursive: true });
  const slug = text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'image';
  const file = path.join(outDir, `${new Date(now()).toISOString().replace(/[:.]/g, '-')}-${slug}.${ext}`);
  fs.writeFileSync(file, bytes);
  return { provider: cfg.provider, model: cfg.model || undefined, prompt: text, path: file, width, height, bytes: bytes.length };
}

export function formatGenOutput(img) {
  return [
    `Generated an image with ${img.provider}${img.model ? ` (${img.model})` : ''}: ${img.path}`,
    `${IMAGES_MARKER} ${JSON.stringify({ kind: 'generated', images: [img] })}`,
  ].join('\n');
}
