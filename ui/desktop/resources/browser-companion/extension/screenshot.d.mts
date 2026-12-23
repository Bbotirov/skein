export declare const MAX_LONG_EDGE: number;
export declare const MAX_CAPTURE_PIXELS: number;
export declare const DEFAULT_JPEG_QUALITY: number;

export interface ScreenshotOptions {
  fullPage: boolean;
  format: 'png' | 'jpeg';
  quality?: number;
  annotate: boolean;
  ref: string;
  maxLongEdge: number;
}

export declare function normalizeScreenshotOptions(params?: Record<string, unknown>): ScreenshotOptions;
export declare function computeScaledDimensions(input: {
  width: number;
  height: number;
  maxLongEdge?: number;
}): { width: number; height: number; scale: number };
export declare function capCaptureClip(input: {
  width: number;
  height: number;
  dpr?: number;
  maxPixels?: number;
}): { x: number; y: number; width: number; height: number; scale: number; capped: boolean };
export declare function computeCropClip(input: {
  bbox: { x?: number; y?: number; left?: number; top?: number; width?: number; height?: number };
  scrollX?: number;
  scrollY?: number;
  dpr?: number;
  zoom?: number;
}): { x: number; y: number; width: number; height: number; scale: number };
export declare function buildAnnotationOverlay(
  items: Array<{ ref?: string; label?: string; name?: string; bbox?: { x?: number; y?: number; left?: number; top?: number; width?: number; height?: number } }>,
  options?: { scaleX?: number; scaleY?: number },
): Array<{ index: number; ref: string; label: string; x: number; y: number; width: number; height: number }>;
