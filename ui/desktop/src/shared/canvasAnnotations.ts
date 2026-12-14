/**
 * S22b Block D: Pure geometry, hit-testing, undo/redo history, naming, and serialization
 * for Canvas image annotations. All coordinates are in natural image pixel space.
 */

export type AnnotationTool = 'select' | 'rect' | 'arrow' | 'freehand' | 'text';
export type ResizeHandle = 'nw' | 'ne' | 'sw' | 'se' | 'start' | 'end';

export interface Point2D {
  x: number;
  y: number;
}

export interface RectAnnotation {
  id: string;
  type: 'rect';
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  strokeWidth: number;
}

export interface ArrowAnnotation {
  id: string;
  type: 'arrow';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  strokeWidth: number;
}

export interface FreehandAnnotation {
  id: string;
  type: 'freehand';
  points: Point2D[];
  color: string;
  strokeWidth: number;
}

export interface TextAnnotation {
  id: string;
  type: 'text';
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  color: string;
  fontSize: number;
}

export type CanvasAnnotation =
  | RectAnnotation
  | ArrowAnnotation
  | FreehandAnnotation
  | TextAnnotation;

export interface AnnotationDocument {
  version: 1;
  sourcePath: string;
  sourceMtimeMs: number;
  sourceSize: number;
  naturalWidth: number;
  naturalHeight: number;
  items: CanvasAnnotation[];
}

export interface AnnotationBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const ANNOTATION_COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#ffffff'] as const;
export const STROKE_WIDTHS = [2, 4, 6] as const;
export const MAX_HISTORY_ENTRIES = 100;
const MIN_BOX_SIZE = 8;

export function normalizeRect(x1: number, y1: number, x2: number, y2: number): AnnotationBounds {
  const x = Math.min(x1, x2);
  const y = Math.min(y1, y2);
  return {
    x,
    y,
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  };
}

export function getAnnotationBounds(item: CanvasAnnotation): AnnotationBounds {
  switch (item.type) {
    case 'rect':
      return normalizeRect(item.x, item.y, item.x + item.width, item.y + item.height);
    case 'arrow':
      return normalizeRect(item.x1, item.y1, item.x2, item.y2);
    case 'text':
      return {
        x: item.x,
        y: item.y,
        width: Math.max(MIN_BOX_SIZE, item.width),
        height: Math.max(MIN_BOX_SIZE, item.height),
      };
    case 'freehand': {
      if (item.points.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
      let minX = item.points[0].x;
      let maxX = item.points[0].x;
      let minY = item.points[0].y;
      let maxY = item.points[0].y;
      for (let i = 1; i < item.points.length; i++) {
        const p = item.points[i];
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
    }
  }
}

export function distanceToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function hitTestSingle(item: CanvasAnnotation, px: number, py: number, tolerance = 8): boolean {
  switch (item.type) {
    case 'rect': {
      const b = getAnnotationBounds(item);
      const tol = Math.max(tolerance, item.strokeWidth / 2 + 4);
      const inOuter = px >= b.x - tol && px <= b.x + b.width + tol && py >= b.y - tol && py <= b.y + b.height + tol;
      if (!inOuter) return false;
      if (b.width <= tol * 2 || b.height <= tol * 2) return true;
      const onEdge =
        Math.abs(px - b.x) <= tol ||
        Math.abs(px - (b.x + b.width)) <= tol ||
        Math.abs(py - b.y) <= tol ||
        Math.abs(py - (b.y + b.height)) <= tol;
      return onEdge;
    }
    case 'text': {
      const b = getAnnotationBounds(item);
      return px >= b.x - tolerance && px <= b.x + b.width + tolerance && py >= b.y - tolerance && py <= b.y + b.height + tolerance;
    }
    case 'arrow': {
      const tol = Math.max(tolerance, item.strokeWidth / 2 + 4);
      return distanceToSegment(px, py, item.x1, item.y1, item.x2, item.y2) <= tol;
    }
    case 'freehand': {
      if (item.points.length === 0) return false;
      const tol = Math.max(tolerance, item.strokeWidth / 2 + 4);
      if (item.points.length === 1) {
        return Math.hypot(px - item.points[0].x, py - item.points[0].y) <= tol;
      }
      for (let i = 1; i < item.points.length; i++) {
        const a = item.points[i - 1];
        const b = item.points[i];
        if (distanceToSegment(px, py, a.x, a.y, b.x, b.y) <= tol) return true;
      }
      return false;
    }
  }
}

/** Returns the topmost hit annotation (last in draw order). */
export function hitTestAnnotation(items: readonly CanvasAnnotation[], px: number, py: number, tolerance = 8): CanvasAnnotation | null {
  for (let i = items.length - 1; i >= 0; i--) {
    if (hitTestSingle(items[i], px, py, tolerance)) return items[i];
  }
  return null;
}

export function getResizeHandles(item: CanvasAnnotation): Array<{ handle: ResizeHandle; x: number; y: number }> {
  if (item.type === 'arrow') {
    return [
      { handle: 'start', x: item.x1, y: item.y1 },
      { handle: 'end', x: item.x2, y: item.y2 },
    ];
  }
  const b = getAnnotationBounds(item);
  return [
    { handle: 'nw', x: b.x, y: b.y },
    { handle: 'ne', x: b.x + b.width, y: b.y },
    { handle: 'sw', x: b.x, y: b.y + b.height },
    { handle: 'se', x: b.x + b.width, y: b.y + b.height },
  ];
}

export function hitTestResizeHandle(item: CanvasAnnotation, px: number, py: number, radius = 10): ResizeHandle | null {
  for (const h of getResizeHandles(item)) {
    if (Math.hypot(px - h.x, py - h.y) <= radius) return h.handle;
  }
  return null;
}

export function moveAnnotation(item: CanvasAnnotation, dx: number, dy: number): CanvasAnnotation {
  switch (item.type) {
    case 'rect':
    case 'text':
      return { ...item, x: item.x + dx, y: item.y + dy };
    case 'arrow':
      return { ...item, x1: item.x1 + dx, y1: item.y1 + dy, x2: item.x2 + dx, y2: item.y2 + dy };
    case 'freehand':
      return { ...item, points: item.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) };
  }
}

export function resizeAnnotation(item: CanvasAnnotation, handle: ResizeHandle, px: number, py: number): CanvasAnnotation {
  if (item.type === 'arrow') {
    if (handle === 'start') return { ...item, x1: px, y1: py };
    if (handle === 'end') return { ...item, x2: px, y2: py };
    return item;
  }
  const old = getAnnotationBounds(item);
  let left = old.x;
  let top = old.y;
  let right = old.x + old.width;
  let bottom = old.y + old.height;
  if (handle === 'nw' || handle === 'sw') left = px;
  if (handle === 'ne' || handle === 'se') right = px;
  if (handle === 'nw' || handle === 'ne') top = py;
  if (handle === 'sw' || handle === 'se') bottom = py;

  const next = normalizeRect(left, top, right, bottom);
  const w = Math.max(MIN_BOX_SIZE, next.width);
  const h = Math.max(MIN_BOX_SIZE, next.height);

  if (item.type === 'rect') {
    return { ...item, x: next.x, y: next.y, width: w, height: h };
  }
  if (item.type === 'text') {
    return { ...item, x: next.x, y: next.y, width: w, height: h };
  }
  // freehand: scale points proportionally from old bounds to new bounds
  const sx = old.width > 0 ? w / old.width : 1;
  const sy = old.height > 0 ? h / old.height : 1;
  return {
    ...item,
    points: item.points.map((p) => ({
      x: next.x + (p.x - old.x) * sx,
      y: next.y + (p.y - old.y) * sy,
    })),
  };
}

export interface AnnotationHistory {
  past: CanvasAnnotation[][];
  present: CanvasAnnotation[];
  future: CanvasAnnotation[][];
}

export function createHistory(initial: CanvasAnnotation[] = []): AnnotationHistory {
  return { past: [], present: initial, future: [] };
}

export function pushHistory(history: AnnotationHistory, next: CanvasAnnotation[]): AnnotationHistory {
  const past = [...history.past, history.present];
  if (past.length > MAX_HISTORY_ENTRIES) past.shift();
  return { past, present: next, future: [] };
}

export function undoHistory(history: AnnotationHistory): AnnotationHistory {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  };
}

export function redoHistory(history: AnnotationHistory): AnnotationHistory {
  if (history.future.length === 0) return history;
  const next = history.future[0];
  return {
    past: [...history.past, history.present],
    present: next,
    future: history.future.slice(1),
  };
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isValidAnnotation(raw: unknown): raw is CanvasAnnotation {
  if (!raw || typeof raw !== 'object') return false;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id || typeof o.color !== 'string') return false;
  switch (o.type) {
    case 'rect':
      return isFiniteNum(o.x) && isFiniteNum(o.y) && isFiniteNum(o.width) && isFiniteNum(o.height) && isFiniteNum(o.strokeWidth);
    case 'arrow':
      return isFiniteNum(o.x1) && isFiniteNum(o.y1) && isFiniteNum(o.x2) && isFiniteNum(o.y2) && isFiniteNum(o.strokeWidth);
    case 'freehand':
      return (
        isFiniteNum(o.strokeWidth) &&
        Array.isArray(o.points) &&
        o.points.every((p) => p && typeof p === 'object' && isFiniteNum((p as Point2D).x) && isFiniteNum((p as Point2D).y))
      );
    case 'text':
      return (
        isFiniteNum(o.x) &&
        isFiniteNum(o.y) &&
        isFiniteNum(o.width) &&
        isFiniteNum(o.height) &&
        isFiniteNum(o.fontSize) &&
        typeof o.text === 'string'
      );
    default:
      return false;
  }
}

export function serializeAnnotations(doc: AnnotationDocument): string {
  return JSON.stringify(doc, null, 2);
}

export function deserializeAnnotations(raw: string): AnnotationDocument | null {
  try {
    const parsed = JSON.parse(raw) as Partial<AnnotationDocument>;
    if (!parsed || parsed.version !== 1 || typeof parsed.sourcePath !== 'string') return null;
    if (!isFiniteNum(parsed.sourceMtimeMs) || !isFiniteNum(parsed.sourceSize)) return null;
    if (!isFiniteNum(parsed.naturalWidth) || !isFiniteNum(parsed.naturalHeight)) return null;
    const items = Array.isArray(parsed.items) ? parsed.items.filter(isValidAnnotation) : [];
    return {
      version: 1,
      sourcePath: parsed.sourcePath,
      sourceMtimeMs: parsed.sourceMtimeMs,
      sourceSize: parsed.sourceSize,
      naturalWidth: parsed.naturalWidth,
      naturalHeight: parsed.naturalHeight,
      items,
    };
  } catch {
    return null;
  }
}

export function buildAnnotatedFileName(originalName: string, suffixIndex?: number): string {
  const clean = originalName.replace(/\\/g, '/').split('/').pop() || 'image';
  const dot = clean.lastIndexOf('.');
  const stem = dot > 0 ? clean.slice(0, dot) : clean;
  const suffix = suffixIndex && suffixIndex > 1 ? `-${suffixIndex}` : '';
  return `${stem}-annotated${suffix}.png`;
}

export function isAnnotationStale(
  doc: Pick<AnnotationDocument, 'sourceMtimeMs' | 'sourceSize'>,
  currentMtimeMs: number,
  currentSize: number,
): boolean {
  return doc.sourceMtimeMs !== currentMtimeMs || doc.sourceSize !== currentSize;
}
