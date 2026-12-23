// Screenshot geometry, scaling, pixel-cap protection, and annotation helpers.
// Pure module (no chrome.* dependencies).

export const MAX_LONG_EDGE = 1280;
export const MAX_CAPTURE_PIXELS = 16_000_000;
export const DEFAULT_JPEG_QUALITY = 70;

export function normalizeScreenshotOptions(params = {}) {
  const format = params.format === 'jpeg' || params.format === 'jpg' ? 'jpeg' : 'png';
  const quality = format === 'jpeg' ? Math.max(10, Math.min(100, Number(params.quality) || DEFAULT_JPEG_QUALITY)) : undefined;
  return {
    fullPage: Boolean(params.fullPage),
    format,
    quality,
    annotate: Boolean(params.annotate),
    ref: typeof params.ref === 'string' && params.ref.trim() ? params.ref.trim() : '',
    maxLongEdge: Math.max(128, Math.min(MAX_LONG_EDGE, Number(params.maxLongEdge) || MAX_LONG_EDGE)),
  };
}

export function computeScaledDimensions({ width, height, maxLongEdge = MAX_LONG_EDGE } = {}) {
  const w = Math.max(1, Math.round(Number(width) || 1));
  const h = Math.max(1, Math.round(Number(height) || 1));
  const longEdge = Math.max(w, h);
  if (longEdge <= maxLongEdge) return { width: w, height: h, scale: 1 };
  const scale = maxLongEdge / longEdge;
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
    scale,
  };
}

/**
 * Checks whether a full-page capture fits within the safe pixel cap before capture.
 * If oversized, returns a bounded height clip instead of exhausting memory.
 */
export function capCaptureClip({ width, height, dpr = 1, maxPixels = MAX_CAPTURE_PIXELS } = {}) {
  const w = Math.max(1, Number(width) || 1);
  const h = Math.max(1, Number(height) || 1);
  const scale = Math.max(0.5, Number(dpr) || 1);
  const totalPixels = Math.ceil(w * scale) * Math.ceil(h * scale);
  if (totalPixels <= maxPixels) {
    return { x: 0, y: 0, width: w, height: h, scale: 1, capped: false };
  }
  const maxHeight = Math.max(100, Math.floor(maxPixels / Math.max(1, Math.ceil(w * scale) * scale)));
  return { x: 0, y: 0, width: w, height: Math.min(h, maxHeight), scale: 1, capped: true };
}

/**
 * Computes a CDP capture clip rectangle for an element bounding box.
 * Chrome's Page.captureScreenshot `clip` expects unzoomed DIP coordinates when
 * `captureBeyondViewport: true` is set, while getBoundingClientRect() returns zoomed CSS px.
 */
export function computeCropClip({ bbox, scrollX = 0, scrollY = 0, zoom = 1 } = {}) {
  const z = Number.isFinite(Number(zoom)) && Number(zoom) > 0.25 ? Number(zoom) : 1;
  const x = Math.max(0, (Number(bbox?.left ?? bbox?.x ?? 0) + Number(scrollX || 0)) * z);
  const y = Math.max(0, (Number(bbox?.top ?? bbox?.y ?? 0) + Number(scrollY || 0)) * z);
  const width = Math.max(1, Number(bbox?.width || 1) * z);
  const height = Math.max(1, Number(bbox?.height || 1) * z);
  return { x, y, width, height, scale: 1 };
}

/**
 * Maps element rects into numbered overlay box coordinates scaled to the output image.
 */
export function buildAnnotationOverlay(items = [], { scaleX = 1, scaleY = 1 } = {}) {
  const out = [];
  for (let i = 0; i < (Array.isArray(items) ? items.length : 0); i += 1) {
    const it = items[i];
    if (!it?.bbox) continue;
    out.push({
      index: i + 1,
      ref: String(it.ref || ''),
      label: String(it.label || it.name || '').slice(0, 60),
      x: Math.round((Number(it.bbox.x ?? it.bbox.left ?? 0)) * scaleX),
      y: Math.round((Number(it.bbox.y ?? it.bbox.top ?? 0)) * scaleY),
      width: Math.max(1, Math.round((Number(it.bbox.width || 1)) * scaleX)),
      height: Math.max(1, Math.round((Number(it.bbox.height || 1)) * scaleY)),
    });
  }
  return out;
}
