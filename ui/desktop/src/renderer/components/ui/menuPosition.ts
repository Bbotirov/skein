export interface MenuPosition {
  left: number;
  top: number;
}

const VIEWPORT_MARGIN = 8;

/** Keeps a menu opened at a point fully inside the window, preferring the point itself. */
export function clampMenuPosition(
  point: MenuPosition,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
): MenuPosition {
  const maxLeft = viewport.width - size.width - VIEWPORT_MARGIN;
  const maxTop = viewport.height - size.height - VIEWPORT_MARGIN;
  return {
    left: Math.round(Math.max(VIEWPORT_MARGIN, Math.min(point.left, maxLeft))),
    top: Math.round(Math.max(VIEWPORT_MARGIN, Math.min(point.top, maxTop))),
  };
}
