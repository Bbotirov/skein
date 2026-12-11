export declare const MAX_SLIDES: number;
export declare const MAX_BULLETS: number;
export interface PptSlideSpec {
  title: string;
  bullets: string[];
  notes: string;
}
export interface PptSpec {
  title: string;
  subtitle: string;
  theme: 'graphite' | 'light';
  slides: PptSlideSpec[];
}
export declare function normalizeSpec(input: unknown): PptSpec;
export declare function targetPath(baseDir: string, fileName: string | undefined, title: string, now?: Date): string;
export declare function renderDeck(spec: PptSpec): Promise<Buffer>;
export declare function createPresentation(
  args: Record<string, unknown>,
  opts: { baseDir: string },
): Promise<{ file: string; slides: number; bytes: number }>;
