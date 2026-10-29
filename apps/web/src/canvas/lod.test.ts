import { describe, expect, it } from 'vitest';
import { chooseModes, MAX_LIVE_FRAMES, visibleWorldRect } from './lod.js';

const frame = (id: string, x: number, y = 0) => ({ id, x, y, width: 412, height: 915 });
const viewport = { width: 1200, height: 800 };

describe('chooseModes', () => {
  it('zoom < 35%: frame trong vùng nhìn là ảnh chụp, không có iframe', () => {
    const modes = chooseModes([frame('S01', 0), frame('S02', 532)], { x: 0, y: 0, z: 0.34 }, viewport);
    expect([...modes.values()]).toEqual(['image', 'image']);
  });

  it('zoom ≥ 35%: frame trong vùng nhìn là iframe thật', () => {
    const modes = chooseModes([frame('S01', 0)], { x: 0, y: 0, z: 0.35 }, viewport);
    expect(modes.get('S01')).toBe('live');
  });

  it('frame ngoài vùng nhìn (đã mở rộng 25%) chỉ là khung giữ chỗ', () => {
    const area = visibleWorldRect({ x: 0, y: 0, z: 0.5 }, viewport);
    const inside = frame('in', area.x + area.width - 100);
    const outside = frame('out', area.x + area.width + 10);
    const modes = chooseModes([inside, outside], { x: 0, y: 0, z: 0.5 }, viewport);
    expect(modes.get('in')).toBe('live');
    expect(modes.get('out')).toBe('placeholder');
  });

  it('tối đa 8 iframe sống; frame xa tâm nhất trả về ảnh chụp', () => {
    const frames = Array.from({ length: 12 }, (_, i) => frame(`S${i}`, i * 100));
    const modes = chooseModes(frames, { x: 0, y: 0, z: 0.5 }, { width: 4000, height: 800 });
    const live = [...modes.entries()].filter(([, mode]) => mode === 'live');
    expect(live).toHaveLength(MAX_LIVE_FRAMES);
    const centre = (4000 / 2) / 0.5;
    const distance = (id: string) => Math.abs((frames.find((f) => f.id === id) as { x: number }).x + 206 - centre);
    const farthestLive = Math.max(...live.map(([id]) => distance(id)));
    const nearestImage = Math.min(...[...modes.entries()].filter(([, mode]) => mode === 'image').map(([id]) => distance(id)));
    expect(farthestLive).toBeLessThanOrEqual(nearestImage);
  });
});
