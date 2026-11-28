/** Pure maths for the photo viewer's gestures (kept apart so it is testable). */

export const MAX_SCALE = 4;
export const DOUBLE_TAP_SCALE = 2.5;

export type Zoom = { scale: number; x: number; y: number };
export const NO_ZOOM: Zoom = { scale: 1, x: 0, y: 0 };

/**
 * Keeps a zoomed photo covering the screen: the offset may move the
 * picture at most by the part that sticks out on each side.
 * (Transform order is translate, then scale around the centre.)
 */
export function clampZoom(z: Zoom, width: number, height: number): Zoom {
  const scale = Math.min(MAX_SCALE, Math.max(1, z.scale));
  const maxX = ((scale - 1) * width) / 2;
  const maxY = ((scale - 1) * height) / 2;
  // `|| 0` turns -0 (from clamping to -0 when unzoomed) into 0
  return {
    scale,
    x: Math.min(maxX, Math.max(-maxX, z.x)) || 0,
    y: Math.min(maxY, Math.max(-maxY, z.y)) || 0,
  };
}

/**
 * Zoom to `scale` keeping the point under the finger (`px`, `py`, in
 * screen coordinates) in place.
 */
export function zoomAt(
  from: Zoom,
  scale: number,
  px: number,
  py: number,
  width: number,
  height: number,
): Zoom {
  // point relative to the centre, in the picture's own (unzoomed) units
  const ux = (px - width / 2 - from.x) / from.scale;
  const uy = (py - height / 2 - from.y) / from.scale;
  return clampZoom(
    { scale, x: px - width / 2 - ux * scale, y: py - height / 2 - uy * scale },
    width,
    height,
  );
}

/** Which page a finished horizontal swipe lands on. */
export function pageAfterSwipe(
  index: number,
  count: number,
  dx: number,
  vx: number,
  width: number,
): number {
  const far = Math.abs(dx) > width * 0.2;
  const fast = Math.abs(vx) > 0.4 && Math.abs(dx) > 10;
  if (!far && !fast) return index;
  const next = dx < 0 ? index + 1 : index - 1;
  return Math.min(count - 1, Math.max(0, next));
}

/** Drag offset for paging; past the first/last photo it only stretches. */
export function swipeOffset(
  index: number,
  count: number,
  dx: number,
): number {
  const atEdge = (index === 0 && dx > 0) || (index === count - 1 && dx < 0);
  return atEdge ? dx * 0.3 : dx;
}
