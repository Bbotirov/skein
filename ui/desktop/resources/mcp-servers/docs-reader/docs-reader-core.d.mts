export const MAX_DOCUMENT_BYTES: number;
export const DEFAULT_MAX_CHARS: number;
export const SUPPORTED_EXTENSIONS: string[];
export interface ReadDocumentResult {
  path: string;
  type: string;
  size: number;
  pages: number | null;
  chars: number;
  truncated: boolean;
  text: string;
}
export function readDocument(
  filePath: string,
  options?: { baseDir?: string; maxChars?: number },
): Promise<ReadDocumentResult>;
export function formatDocument(doc: ReadDocumentResult): string;
