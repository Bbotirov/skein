export const MAX_DOCUMENT_BYTES: number;
export const DEFAULT_MAX_CHARS: number;
export interface ReadDocumentOptions {
  baseDir?: string;
  maxChars?: number;
  offset?: number;
  pages?: string;
  sheet?: string;
  query?: string;
  entry?: string;
}
export interface ReadDocumentResult {
  path: string;
  type: string;
  size: number;
  pages: number | null;
  parts: { kind: 'page' | 'slide' | 'chapter' | 'sheet'; titles: string[] } | null;
  chars: number;
  offset: number;
  truncated: boolean;
  searched: boolean;
  notes: string[];
  text: string;
}
export function parsePageRange(range: string, total: number): number[];
export function readDocument(filePath: string, options?: ReadDocumentOptions): Promise<ReadDocumentResult>;
export function formatDocument(doc: ReadDocumentResult): string;
