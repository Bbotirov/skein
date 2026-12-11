export interface ImageResult {
  title: string;
  url: string;
  thumbnail: string;
  image: string;
  source: string;
  width?: number;
  height?: number;
}
export interface GeneratedImageFile {
  provider: string;
  model?: string;
  prompt: string;
  path: string;
  width: number;
  height: number;
  bytes: number;
}
type Env = Record<string, string | undefined>;
type FetchLike = (url: string, init?: Record<string, unknown>) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
  text: () => Promise<string>;
  arrayBuffer: () => Promise<ArrayBufferLike>;
}>;
export const IMAGES_MARKER: string;
export const MAX_RESULTS: number;
export function redact(text: string, env: Env): string;
export function resolveSearchProvider(env?: Env): { provider: string; key?: string; error?: string };
export function parseDdgVqd(html: string): string | null;
export function parseDdgImages(json: unknown): ImageResult[];
export function parseBraveImages(json: unknown): ImageResult[];
export function parseSerpApiImages(json: unknown): ImageResult[];
export function searchImages(opts: { query: string; maxResults?: number; env?: Env; fetchImpl?: FetchLike; signal?: AbortSignal }): Promise<{ provider: string; query: string; results: ImageResult[] }>;
export function formatSearchOutput(res: { provider: string; query: string; results: ImageResult[] }): string;
export function parseSize(size?: string): { width: number; height: number };
export function resolveGenProvider(env?: Env): { provider: string; baseUrl?: string; model?: string; key?: string; error?: string };
export function comfyWorkflow(opts: { prompt: string; width: number; height: number; checkpoint: string; seed: number }): Record<string, unknown>;
export function firstComfyImage(history: unknown, promptId: string): { filename: string; subfolder?: string; type?: string } | null;
export function generateImage(opts: { prompt: string; size?: string; env?: Env; fetchImpl?: FetchLike; outDir: string; signal?: AbortSignal; now?: () => number }): Promise<GeneratedImageFile>;
export function formatGenOutput(img: GeneratedImageFile): string;
