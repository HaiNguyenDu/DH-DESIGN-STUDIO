import { describe, expect, it } from 'vitest';
import { FIT_MARGIN, MAX_ZOOM, MIN_ZOOM, clampZoom, fitBounds, panBy, reset100, screenToWorld, worldToScreen, zoomAt, type Camera, type Point } from './camera.js';

const EPSILON = 1e-6;

/** Bộ sinh giả ngẫu nhiên có hạt giống, để test lặp lại được. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 2 ** 32;
    return state / 2 ** 32;
  };
}

describe('AC27: hằng số', () => {
  it('zoom trong [0.02, 8], lề fit 64', () => {
    expect([MIN_ZOOM, MAX_ZOOM, FIT_MARGIN]).toEqual([0.02, 8, 64]);
  });
});

describe('AC27: zoomAt giữ điểm thế giới dưới con trỏ', () => {
  it('ví dụ cụ thể theo công thức docs/04 mục 3.1', () => {
    const next = zoomAt({ x: 100, y: -40, z: 0.5 }, { x: 300, y: 200 }, 1);
    expect(next).toEqual({ x: 300 - (300 - 100) * 2, y: 200 - (200 + 40) * 2, z: 1 });
  });

  it('1000 ca ngẫu nhiên: điểm thế giới dưới con trỏ lệch < 1e-6', () => {
    const random = seeded(42);
    for (let i = 0; i < 1000; i++) {
      const camera: Camera = { x: (random() - 0.5) * 20000, y: (random() - 0.5) * 20000, z: MIN_ZOOM + random() * (MAX_ZOOM - MIN_ZOOM) };
      const at: Point = { x: random() * 2000, y: random() * 1200 };
      const target = 0.001 + random() * 12;

      const before = screenToWorld(camera, at);
      const next = zoomAt(camera, at, target);
      const after = screenToWorld(next, at);
      expect(Math.abs(after.x - before.x)).toBeLessThan(EPSILON);
      expect(Math.abs(after.y - before.y)).toBeLessThan(EPSILON);
      expect(worldToScreen(next, before).x).toBeCloseTo(at.x, 6);
      expect(worldToScreen(next, before).y).toBeCloseTo(at.y, 6);
    }
  });

  it('điểm thế giới vẫn đứng yên khi bị kẹp ở hai đầu', () => {
    const camera: Camera = { x: 37, y: -91, z: 1 };
    const at = { x: 640, y: 360 };
    const world = screenToWorld(camera, at);
    for (const target of [1e-9, 1e9]) {
      const next = zoomAt(camera, at, target);
      expect(screenToWorld(next, at).x).toBeCloseTo(world.x, 6);
      expect(screenToWorld(next, at).y).toBeCloseTo(world.y, 6);
    }
  });

  it('zoom liên tiếp nhiều lần vẫn giữ điểm', () => {
    let camera: Camera = { x: 0, y: 0, z: 1 };
    const at = { x: 500, y: 300 };
    const world = screenToWorld(camera, at);
    for (const factor of [1.3, 0.7, 2.2, 0.31, 1.05, 4]) camera = zoomAt(camera, at, camera.z * factor);
    expect(Math.abs(screenToWorld(camera, at).x - world.x)).toBeLessThan(EPSILON);
    expect(Math.abs(screenToWorld(camera, at).y - world.y)).toBeLessThan(EPSILON);
  });

  it('không sửa camera đầu vào', () => {
    const camera: Camera = { x: 1, y: 2, z: 1 };
    zoomAt(camera, { x: 10, y: 10 }, 2);
    expect(camera).toEqual({ x: 1, y: 2, z: 1 });
  });
});

describe('AC27: zoom luôn kẹp trong [0.02, 8]', () => {
  it('clampZoom', () => {
    expect(clampZoom(0)).toBe(MIN_ZOOM);
    expect(clampZoom(-3)).toBe(MIN_ZOOM);
    expect(clampZoom(0.0199)).toBe(MIN_ZOOM);
    expect(clampZoom(0.02)).toBe(0.02);
    expect(clampZoom(1)).toBe(1);
    expect(clampZoom(8)).toBe(8);
    expect(clampZoom(8.01)).toBe(MAX_ZOOM);
    expect(clampZoom(1e9)).toBe(MAX_ZOOM);
  });

  it('zoomAt kẹp ở cả hai đầu', () => {
    const camera: Camera = { x: 0, y: 0, z: 1 };
    expect(zoomAt(camera, { x: 0, y: 0 }, 100).z).toBe(8);
    expect(zoomAt(camera, { x: 0, y: 0 }, 0.0001).z).toBe(0.02);
  });

  it('fitBounds và reset100 cũng nằm trong khoảng', () => {
    const viewport = { width: 1280, height: 800 };
    expect(fitBounds({ x: 0, y: 0, width: 1, height: 1 }, viewport).z).toBe(MAX_ZOOM);
    expect(fitBounds({ x: 0, y: 0, width: 1e7, height: 1e7 }, viewport).z).toBe(MIN_ZOOM);
  });
});

describe('AC27: fitBounds chừa lề 64 mỗi phía và căn giữa', () => {
  const viewport = { width: 1280, height: 800 };

  it('bounds rộng: vừa chiều ngang, chạm đúng lề 64 hai bên, căn giữa chiều dọc', () => {
    const bounds = { x: 100, y: 200, width: 1000, height: 500 };
    const camera = fitBounds(bounds, viewport);
    expect(camera.z).toBeCloseTo((1280 - 128) / 1000, 12);

    const topLeft = worldToScreen(camera, { x: bounds.x, y: bounds.y });
    const bottomRight = worldToScreen(camera, { x: bounds.x + bounds.width, y: bounds.y + bounds.height });
    expect(topLeft.x).toBeCloseTo(64, 9);
    expect(viewport.width - bottomRight.x).toBeCloseTo(64, 9);
    expect(topLeft.y).toBeCloseTo(viewport.height - bottomRight.y, 9);
    expect(topLeft.y).toBeGreaterThanOrEqual(64);
  });

  it('bounds cao: vừa chiều dọc, chạm đúng lề 64 trên dưới, căn giữa chiều ngang', () => {
    const bounds = { x: -300, y: -50, width: 400, height: 2000 };
    const camera = fitBounds(bounds, viewport);
    expect(camera.z).toBeCloseTo((800 - 128) / 2000, 12);

    const topLeft = worldToScreen(camera, { x: bounds.x, y: bounds.y });
    const bottomRight = worldToScreen(camera, { x: bounds.x + bounds.width, y: bounds.y + bounds.height });
    expect(topLeft.y).toBeCloseTo(64, 9);
    expect(viewport.height - bottomRight.y).toBeCloseTo(64, 9);
    expect(topLeft.x).toBeCloseTo(viewport.width - bottomRight.x, 9);
  });

  it('tâm bounds rơi đúng tâm viewport với mọi bounds và viewport', () => {
    const random = seeded(7);
    for (let i = 0; i < 200; i++) {
      const bounds = { x: (random() - 0.5) * 10000, y: (random() - 0.5) * 10000, width: 10 + random() * 6000, height: 10 + random() * 6000 };
      const size = { width: 300 + random() * 2000, height: 300 + random() * 1200 };
      const camera = fitBounds(bounds, size);
      const center = worldToScreen(camera, { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 });
      expect(center.x).toBeCloseTo(size.width / 2, 6);
      expect(center.y).toBeCloseTo(size.height / 2, 6);
    }
  });

  it('không chọn zoom lớn hơn mức vừa lề (khi chưa chạm kẹp)', () => {
    const bounds = { x: 0, y: 0, width: 800, height: 600 };
    const camera = fitBounds(bounds, viewport);
    const topLeft = worldToScreen(camera, { x: 0, y: 0 });
    const bottomRight = worldToScreen(camera, { x: 800, y: 600 });
    expect(topLeft.x).toBeGreaterThanOrEqual(64 - EPSILON);
    expect(topLeft.y).toBeGreaterThanOrEqual(64 - EPSILON);
    expect(viewport.width - bottomRight.x).toBeGreaterThanOrEqual(64 - EPSILON);
    expect(viewport.height - bottomRight.y).toBeGreaterThanOrEqual(64 - EPSILON);
  });

  it('bounds rỗng hoặc viewport nhỏ hơn hai lề không sinh NaN', () => {
    for (const camera of [fitBounds({ x: 5, y: 5, width: 0, height: 0 }, viewport), fitBounds({ x: 0, y: 0, width: 100, height: 100 }, { width: 100, height: 100 })]) {
      expect(Object.values(camera).every(Number.isFinite)).toBe(true);
    }
    expect(fitBounds({ x: 0, y: 0, width: 100, height: 100 }, { width: 100, height: 100 }).z).toBe(MIN_ZOOM);
  });

  it('nhận lề tuỳ chọn', () => {
    const camera = fitBounds({ x: 0, y: 0, width: 1000, height: 100 }, viewport, 0);
    expect(camera.z).toBeCloseTo(1.28, 12);
  });
});

describe('AC27: reset100 và panBy', () => {
  it('reset100 về z = 1 và giữ điểm neo', () => {
    const camera: Camera = { x: -812, y: 331, z: 0.37 };
    const anchor = { x: 640, y: 400 };
    const world = screenToWorld(camera, anchor);
    const next = reset100(camera, anchor);
    expect(next.z).toBe(1);
    expect(screenToWorld(next, anchor).x).toBeCloseTo(world.x, 6);
    expect(screenToWorld(next, anchor).y).toBeCloseTo(world.y, 6);
  });

  it('panBy cộng delta vào x, y và giữ z', () => {
    expect(panBy({ x: 10, y: 20, z: 0.5 }, -30, 45)).toEqual({ x: -20, y: 65, z: 0.5 });
    expect(panBy({ x: 10, y: 20, z: 0.5 }, 0, 0)).toEqual({ x: 10, y: 20, z: 0.5 });
  });

  it('pan đúng delta trên màn hình: mọi điểm thế giới dịch đúng (dx, dy) px', () => {
    const camera: Camera = { x: 5, y: -7, z: 2.5 };
    const world = { x: 123, y: -456 };
    const before = worldToScreen(camera, world);
    const after = worldToScreen(panBy(camera, 17, -23), world);
    expect(after.x - before.x).toBeCloseTo(17, 9);
    expect(after.y - before.y).toBeCloseTo(-23, 9);
  });
});
