import { describe, expect, it } from 'vitest';
import { MAX_ZOOM, MIN_ZOOM } from './camera.js';
import { pinchZoom, stepZoom, wheelPixels, wheelZoom } from './gestures.js';

describe('wheelPixels', () => {
  it('deltaMode pixel giữ nguyên, dòng nhân 16, trang nhân chiều cao', () => {
    expect(wheelPixels({ deltaX: 3, deltaY: 4, deltaMode: 0 }, 800)).toEqual({ dx: 3, dy: 4 });
    expect(wheelPixels({ deltaX: 0, deltaY: 3, deltaMode: 1 }, 800)).toEqual({ dx: 0, dy: 48 });
    expect(wheelPixels({ deltaX: 0, deltaY: 1, deltaMode: 2 }, 800)).toEqual({ dx: 0, dy: 800 });
  });
});

describe('zoom bằng chụm ngón và wheel', () => {
  it('z2 = z1 · exp(−deltaY · 0.01); deltaY âm là phóng to', () => {
    expect(pinchZoom(1, 0)).toBe(1);
    expect(pinchZoom(1, -10)).toBeCloseTo(Math.exp(0.1), 10);
    expect(pinchZoom(1, 10)).toBeCloseTo(Math.exp(-0.1), 10);
  });

  it('luôn bị kẹp trong [2%, 800%]', () => {
    expect(pinchZoom(1, 10_000)).toBe(MIN_ZOOM);
    expect(pinchZoom(1, -10_000)).toBe(MAX_ZOOM);
    expect(wheelZoom(1, 100_000)).toBe(MIN_ZOOM);
  });
});

describe('stepZoom (⌘= và ⌘−)', () => {
  it('đi theo các bậc 2, 5, 10, 15, 25, 33, 50, 75, 100, 150, 200, 300, 400, 800', () => {
    expect(stepZoom(1, 1)).toBe(1.5);
    expect(stepZoom(1, -1)).toBe(0.75);
    expect(stepZoom(0.37, 1)).toBe(0.5);
    expect(stepZoom(0.37, -1)).toBe(0.33);
  });

  it('chạm biên thì đứng ở biên', () => {
    expect(stepZoom(8, 1)).toBe(8);
    expect(stepZoom(0.02, -1)).toBe(0.02);
  });
});
