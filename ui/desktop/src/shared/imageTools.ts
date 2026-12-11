/** Output of the bundled image-search / image-gen MCP tools, as the UI reads it (S16-4 block G). */

export const IMAGES_MARKER = 'SKEIN_IMAGES_JSON:';

export interface ImageSearchResult {
  title: string;
  url: string;
  thumbnail: string;
  image?: string;
  source: string;
  width?: number;
  height?: number;
}

export interface GeneratedImage {
  provider: string;
  model?: string;
  prompt: string;
  path: string;
  width: number;
  height: number;
}

export type ImageToolPayload =
  | { kind: 'search'; provider: string; query: string; results: ImageSearchResult[] }
  | { kind: 'generated'; images: GeneratedImage[] };

const isHttp = (u: unknown): u is string => typeof u === 'string' && /^https?:\/\//i.test(u);

/** Finds the marker line in a tool output and validates it; anything malformed is ignored. */
export function parseImageToolOutput(output: string | undefined): ImageToolPayload | null {
  if (!output) return null;
  const line = output.split(/\r?\n/).find((l) => l.startsWith(IMAGES_MARKER));
  if (!line) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(line.slice(IMAGES_MARKER.length).trim());
  } catch {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (obj?.kind === 'search' && Array.isArray(obj.results)) {
    const results = (obj.results as Array<Record<string, unknown>>)
      .filter((r) => isHttp(r.url) && isHttp(r.thumbnail))
      .slice(0, 24)
      .map((r) => ({
        title: String(r.title ?? ''),
        url: r.url as string,
        thumbnail: r.thumbnail as string,
        image: isHttp(r.image) ? r.image : undefined,
        source: String(r.source ?? ''),
        width: typeof r.width === 'number' ? r.width : undefined,
        height: typeof r.height === 'number' ? r.height : undefined,
      }));
    return { kind: 'search', provider: String(obj.provider ?? ''), query: String(obj.query ?? ''), results };
  }
  if (obj?.kind === 'generated' && Array.isArray(obj.images)) {
    const images = (obj.images as Array<Record<string, unknown>>)
      .filter((i) => typeof i.path === 'string' && i.path)
      .map((i) => ({
        provider: String(i.provider ?? ''),
        model: typeof i.model === 'string' ? i.model : undefined,
        prompt: String(i.prompt ?? ''),
        path: i.path as string,
        width: Number(i.width) || 0,
        height: Number(i.height) || 0,
      }));
    return { kind: 'generated', images };
  }
  return null;
}

/** Tool output without the machine-readable marker line. */
export function stripImagesMarker(output: string): string {
  return output
    .split(/\r?\n/)
    .filter((l) => !l.startsWith(IMAGES_MARKER))
    .join('\n')
    .trim();
}

export const MEDIA_PROXY_MAX_BYTES = 5 * 1024 * 1024;
export const MEDIA_PROXY_TIMEOUT_MS = 10000;

/** Only real image types travel through the proxy (no SVG: it can carry script). */
export function isProxyImageType(contentType: string | null | undefined): boolean {
  return /^image\/(png|jpe?g|gif|webp|avif|bmp)\b/i.test(String(contentType ?? ''));
}

/** A generated file may be read back only from inside the generated folder. */
export function isInsideDir(file: string, dir: string, sep = '/'): boolean {
  const norm = (p: string) => p.replace(/[\\/]+/g, sep).replace(new RegExp(`\\${sep}+$`), '').toLowerCase();
  const f = norm(file);
  const d = norm(dir);
  return f.startsWith(`${d}${sep}`) && !f.slice(d.length).split(sep).includes('..');
}
