// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  MAX_CAPTURE_PIXELS,
  MAX_LONG_EDGE,
  buildAnnotationOverlay,
  capCaptureClip,
  computeCropClip,
  computeScaledDimensions,
  normalizeScreenshotOptions,
} from '../../../resources/browser-companion/extension/screenshot.mjs';

describe('screenshot.mjs (Stage 5)', () => {
  it('downscales long edge to 1280px and normalizes jpeg quality 70', () => {
    expect(normalizeScreenshotOptions({ format: 'jpeg', fullPage: true })).toMatchObject({
      format: 'jpeg',
      quality: 70,
      fullPage: true,
      maxLongEdge: MAX_LONG_EDGE,
    });
    const scaled = computeScaledDimensions({ width: 2560, height: 1440 });
    expect(scaled.width).toBe(1280);
    expect(scaled.height).toBe(720);
  });

  it('caps huge pages before capture to avoid exceeding pixel limit', () => {
    const capped = capCaptureClip({ width: 2000, height: 20000, dpr: 2, maxPixels: MAX_CAPTURE_PIXELS });
    expect(capped.capped).toBe(true);
    expect(capped.height).toBeLessThan(20000);
  });

  it('computes CSS-pixel crop clips and scaled annotation boxes at 125% DPR/zoom', () => {
    const clip = computeCropClip({ bbox: { x: 100, y: 200, width: 80, height: 40 }, scrollX: 0, scrollY: 50, dpr: 1.25, zoom: 1.25 });
    expect(clip.x).toBe(100);
    expect(clip.y).toBe(250);
    expect(clip.width).toBe(80);
    expect(clip.height).toBe(40);
    expect(clip.scale).toBe(1);

    const boxes = buildAnnotationOverlay([{ ref: 'd1_f0_n1', name: 'Send', bbox: { x: 100, y: 200, width: 80, height: 40 } }], { scaleX: 1.25, scaleY: 1.25 });
    expect(boxes[0]).toEqual({ index: 1, ref: 'd1_f0_n1', label: 'Send', x: 125, y: 250, width: 100, height: 50 });
  });
});
