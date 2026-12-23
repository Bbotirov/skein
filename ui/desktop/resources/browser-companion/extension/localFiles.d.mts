export declare const DEFAULT_MAX_UPLOAD_BYTES: number;

export declare function sanitizeFilename(
  rawName: string,
  fallback?: string,
): { ok: true; filename: string } | { ok: false; reason: string };

export declare function validateUploadSpec(input?: {
  filePath?: string;
  mimeType?: string;
  sizeBytes?: number;
  maxBytes?: number;
  allowedTypes?: string[];
}): { ok: boolean; reason?: string };

export declare function createOffscreenGuard(options?: {
  createDocument: (opts: { url: string; reasons: string[]; justification: string }) => Promise<void>;
  hasDocument?: () => Promise<boolean>;
  url?: string;
  reasons?: string[];
  justification?: string;
}): { ensure(): Promise<{ created: boolean }> };
