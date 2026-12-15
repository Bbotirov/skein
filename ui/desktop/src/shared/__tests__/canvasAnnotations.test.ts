import { describe, expect, it } from 'vitest';
import {
  buildAnnotatedFileName,
  createHistory,
  deserializeAnnotations,
  getAnnotationBounds,
  hitTestAnnotation,
  hitTestResizeHandle,
  isAnnotationStale,
  moveAnnotation,
  normalizeRect,
  pushHistory,
  redoHistory,
  resizeAnnotation,
  serializeAnnotations,
  undoHistory,
  type AnnotationDocument,
  type CanvasAnnotation,
} from '../canvasAnnotations';

describe('shared/canvasAnnotations', () => {
  it('normalizes rects and computes bounds for all annotation shapes', () => {
    expect(normalizeRect(100, 80, 20, 10)).toEqual({ x: 20, y: 10, width: 80, height: 70 });

    const rect: CanvasAnnotation = { id: 'r1', type: 'rect', x: 10, y: 20, width: 50, height: 30, color: '#ef4444', strokeWidth: 4 };
    expect(getAnnotationBounds(rect)).toEqual({ x: 10, y: 20, width: 50, height: 30 });

    const arrow: CanvasAnnotation = { id: 'a1', type: 'arrow', x1: 100, y1: 50, x2: 20, y2: 90, color: '#22c55e', strokeWidth: 4 };
    expect(getAnnotationBounds(arrow)).toEqual({ x: 20, y: 50, width: 80, height: 40 });

    const free: CanvasAnnotation = {
      id: 'f1',
      type: 'freehand',
      points: [{ x: 15, y: 30 }, { x: 45, y: 12 }, { x: 25, y: 60 }],
      color: '#3b82f6',
      strokeWidth: 2,
    };
    expect(getAnnotationBounds(free)).toEqual({ x: 15, y: 12, width: 30, height: 48 });

    const txt: CanvasAnnotation = { id: 't1', type: 'text', x: 5, y: 10, width: 100, height: 24, text: 'Bug', color: '#ffffff', fontSize: 18 };
    expect(getAnnotationBounds(txt)).toEqual({ x: 5, y: 10, width: 100, height: 24 });
  });

  it('hit-tests topmost annotation and resize handles', () => {
    const rect: CanvasAnnotation = { id: 'r1', type: 'rect', x: 10, y: 10, width: 100, height: 80, color: '#ef4444', strokeWidth: 4 };
    const arrow: CanvasAnnotation = { id: 'a1', type: 'arrow', x1: 10, y1: 10, x2: 110, y2: 10, color: '#22c55e', strokeWidth: 4 };
    const text: CanvasAnnotation = { id: 't1', type: 'text', x: 200, y: 200, width: 80, height: 24, text: 'Note', color: '#ffffff', fontSize: 18 };

    // Topmost hit at (60, 10) is arrow (later in array)
    expect(hitTestAnnotation([rect, arrow, text], 60, 10)?.id).toBe('a1');
    // Interior of rect does not hit empty box; edge does
    expect(hitTestAnnotation([rect], 60, 50)).toBeNull();
    expect(hitTestAnnotation([rect], 10, 50)?.id).toBe('r1');
    // Text box interior hits
    expect(hitTestAnnotation([rect, text], 230, 210)?.id).toBe('t1');

    // Resize handles
    expect(hitTestResizeHandle(rect, 110, 90, 10)).toBe('se');
    expect(hitTestResizeHandle(arrow, 10, 10, 10)).toBe('start');
    expect(hitTestResizeHandle(arrow, 110, 10, 10)).toBe('end');
  });

  it('moves and resizes annotations accurately', () => {
    const rect: CanvasAnnotation = { id: 'r1', type: 'rect', x: 20, y: 30, width: 60, height: 40, color: '#ef4444', strokeWidth: 4 };
    expect(moveAnnotation(rect, 15, -10)).toMatchObject({ x: 35, y: 20, width: 60, height: 40 });
    expect(resizeAnnotation(rect, 'se', 120, 110)).toMatchObject({ x: 20, y: 30, width: 100, height: 80 });

    const arrow: CanvasAnnotation = { id: 'a1', type: 'arrow', x1: 10, y1: 20, x2: 50, y2: 60, color: '#22c55e', strokeWidth: 4 };
    expect(moveAnnotation(arrow, 5, 5)).toMatchObject({ x1: 15, y1: 25, x2: 55, y2: 65 });
    expect(resizeAnnotation(arrow, 'end', 90, 100)).toMatchObject({ x1: 10, y1: 20, x2: 90, y2: 100 });

    const free: CanvasAnnotation = {
      id: 'f1',
      type: 'freehand',
      points: [{ x: 10, y: 10 }, { x: 30, y: 30 }],
      color: '#3b82f6',
      strokeWidth: 2,
    };
    const resizedFree = resizeAnnotation(free, 'se', 50, 50);
    expect(resizedFree.type === 'freehand' && resizedFree.points[1]).toEqual({ x: 50, y: 50 });
  });

  it('manages undo/redo history and clears future on new push', () => {
    const r1: CanvasAnnotation = { id: 'r1', type: 'rect', x: 0, y: 0, width: 20, height: 20, color: '#ef4444', strokeWidth: 2 };
    const r2: CanvasAnnotation = { id: 'r2', type: 'rect', x: 10, y: 10, width: 30, height: 30, color: '#22c55e', strokeWidth: 2 };

    let h = createHistory();
    h = pushHistory(h, [r1]);
    h = pushHistory(h, [r1, r2]);
    expect(h.present).toHaveLength(2);

    h = undoHistory(h);
    expect(h.present).toHaveLength(1);
    expect(h.future).toHaveLength(1);

    h = redoHistory(h);
    expect(h.present).toHaveLength(2);

    h = undoHistory(h);
    h = pushHistory(h, [r2]);
    expect(h.future).toHaveLength(0);
    expect(h.present).toEqual([r2]);
  });

  it('serializes/deserializes documents, detects staleness, and formats annotated filenames', () => {
    const doc: AnnotationDocument = {
      version: 1,
      sourcePath: 'C:/task/screen.png',
      sourceMtimeMs: 123456,
      sourceSize: 4096,
      naturalWidth: 800,
      naturalHeight: 600,
      items: [{ id: 'r1', type: 'rect', x: 10, y: 10, width: 40, height: 40, color: '#ef4444', strokeWidth: 4 }],
    };

    const raw = serializeAnnotations(doc);
    expect(deserializeAnnotations(raw)).toEqual(doc);
    expect(deserializeAnnotations('not json')).toBeNull();
    expect(deserializeAnnotations(JSON.stringify({ version: 2 }))).toBeNull();

    expect(isAnnotationStale(doc, 123456, 4096)).toBe(false);
    expect(isAnnotationStale(doc, 123457, 4096)).toBe(true);
    expect(isAnnotationStale(doc, 123456, 4097)).toBe(true);

    expect(buildAnnotatedFileName('diagram.jpg')).toBe('diagram-annotated.png');
    expect(buildAnnotatedFileName('diagram.png', 2)).toBe('diagram-annotated-2.png');
    expect(buildAnnotatedFileName('C:\\work\\sub\\photo.webp')).toBe('photo-annotated.png');
  });
});
