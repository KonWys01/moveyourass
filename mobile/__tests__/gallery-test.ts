import {
  MAX_SCALE,
  NO_ZOOM,
  clampZoom,
  pageAfterSwipe,
  swipeOffset,
  zoomAt,
} from '@/gallery';

const W = 400;
const H = 800;

describe('clampZoom', () => {
  test('an unzoomed photo cannot be moved', () => {
    expect(clampZoom({ scale: 1, x: 50, y: -30 }, W, H)).toEqual(NO_ZOOM);
  });

  test('a zoomed photo moves at most by the part outside the screen', () => {
    // scale 2: the picture sticks out W/2 on each side horizontally
    expect(clampZoom({ scale: 2, x: 500, y: -900 }, W, H)).toEqual({
      scale: 2,
      x: 200,
      y: -400,
    });
    expect(clampZoom({ scale: 2, x: 30, y: 40 }, W, H)).toEqual({
      scale: 2,
      x: 30,
      y: 40,
    });
  });

  test('scale stays between 1 and the maximum', () => {
    expect(clampZoom({ scale: 0.5, x: 0, y: 0 }, W, H).scale).toBe(1);
    expect(clampZoom({ scale: 9, x: 0, y: 0 }, W, H).scale).toBe(MAX_SCALE);
  });
});

describe('zoomAt', () => {
  test('zooming at the centre does not move the photo', () => {
    expect(zoomAt(NO_ZOOM, 2, W / 2, H / 2, W, H)).toEqual({
      scale: 2,
      x: 0,
      y: 0,
    });
  });

  test('the point under the finger stays under the finger', () => {
    const px = 300;
    const py = 200;
    const z = zoomAt(NO_ZOOM, 2, px, py, W, H);
    // where that picture point is drawn now: centre + offset + u * scale
    const ux = px - W / 2;
    const uy = py - H / 2;
    expect(W / 2 + z.x + ux * z.scale).toBeCloseTo(px);
    expect(H / 2 + z.y + uy * z.scale).toBeCloseTo(py);
  });
});

describe('paging', () => {
  test('a long or fast swipe changes the photo, a short one does not', () => {
    expect(pageAfterSwipe(0, 3, -W * 0.5, 0, W)).toBe(1);
    expect(pageAfterSwipe(1, 3, W * 0.5, 0, W)).toBe(0);
    expect(pageAfterSwipe(1, 3, -40, 1.2, W)).toBe(2); // flick
    expect(pageAfterSwipe(1, 3, -40, 0.1, W)).toBe(1);
  });

  test('cannot swipe past the first or last photo', () => {
    expect(pageAfterSwipe(0, 3, W, 0, W)).toBe(0);
    expect(pageAfterSwipe(2, 3, -W, 0, W)).toBe(2);
  });

  test('dragging past the ends only stretches a bit', () => {
    expect(swipeOffset(0, 3, 100)).toBe(30);
    expect(swipeOffset(0, 3, -100)).toBe(-100);
    expect(swipeOffset(2, 3, -100)).toBe(-30);
  });
});
