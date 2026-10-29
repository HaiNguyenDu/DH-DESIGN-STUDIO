import { describe, expect, it } from 'vitest';
import { MINIMAP_HEIGHT, MINIMAP_WIDTH, cameraCenteredOn, minimapToWorld, minimapTransform, viewRect, worldToMinimap } from './minimap-math.js';

const bounds = { x: 100, y: 50, width: 4000, height: 2000 };

describe('minimap', () => {
  it('vừa bounds vào hộp 200 × 140 chừa lề 8 và căn giữa', () => {
    const t = minimapTransform(bounds);
    const topLeft = worldToMinimap(t, { x: bounds.x, y: bounds.y });
    const bottomRight = worldToMinimap(t, { x: bounds.x + bounds.width, y: bounds.y + bounds.height });
    expect(topLeft.x).toBeCloseTo(8, 6);
    expect(bottomRight.x).toBeCloseTo(MINIMAP_WIDTH - 8, 6);
    expect((topLeft.y + bottomRight.y) / 2).toBeCloseTo(MINIMAP_HEIGHT / 2, 6);
  });

  it('đổi qua lại thế giới và minimap trả về điểm cũ', () => {
    const t = minimapTransform(bounds);
    const point = minimapToWorld(t, worldToMinimap(t, { x: 1234, y: 567 }));
    expect(point.x).toBeCloseTo(1234, 6);
    expect(point.y).toBeCloseTo(567, 6);
  });

  it('khung nhìn có cỡ viewport/zoom nhân tỉ lệ minimap; kéo tâm khung ra đúng camera', () => {
    const t = minimapTransform(bounds);
    const camera = { x: -500, y: -200, z: 0.5 };
    const viewport = { width: 1000, height: 600 };
    const rect = viewRect(t, camera, viewport);
    expect(rect.width).toBeCloseTo((1000 / 0.5) * t.scale, 6);
    const centred = cameraCenteredOn(camera, { x: 2000, y: 1000 }, viewport);
    expect(centred).toEqual({ z: 0.5, x: 500 - 1000, y: 300 - 500 });
  });
});
