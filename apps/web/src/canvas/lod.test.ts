import { describe, expect, it } from 'vitest';
import { chooseModes, framesInView, imageLevel, MAX_LIVE_FRAMES, visibleWorldRect } from './lod.js';

const frame = (id: string, x: number, y = 0) => ({ id, x, y, width: 412, height: 915 });
const viewport = { width: 1200, height: 800 };
/** Camera đặt tâm viewport ở toạ độ thế giới `cx`, zoom 50%. */
const lookAt = (cx: number, z = 0.5) => ({ x: viewport.width / 2 - cx * z, y: 0, z });
const liveOf = (modes: Map<string, string>) => [...modes.entries()].filter(([, mode]) => mode === 'live').map(([id]) => id).sort();

describe('chooseModes', () => {
  it('zoom < 35%: frame trong vùng nhìn là ảnh chụp, không có iframe', () => {
    const { modes, live } = chooseModes([frame('S01', 0), frame('S02', 532)], { x: 0, y: 0, z: 0.34 }, viewport);
    expect([...modes.values()]).toEqual(['image', 'image']);
    expect(live).toEqual([]);
  });

  it('zoom ≥ 35%: frame trong vùng nhìn là iframe thật', () => {
    const { modes } = chooseModes([frame('S01', 0)], { x: 0, y: 0, z: 0.35 }, viewport);
    expect(modes.get('S01')).toBe('live');
  });

  it('frame ngoài vùng nhìn (đã mở rộng 25%) chỉ là khung giữ chỗ', () => {
    const area = visibleWorldRect({ x: 0, y: 0, z: 0.5 }, viewport);
    const inside = frame('in', area.x + area.width - 100);
    const outside = frame('out', area.x + area.width + 10);
    const { modes } = chooseModes([inside, outside], { x: 0, y: 0, z: 0.5 }, viewport);
    expect(modes.get('in')).toBe('live');
    expect(modes.get('out')).toBe('placeholder');
  });

  it('tối đa 8 iframe sống; frame xa tâm nhất trả về ảnh chụp', () => {
    const frames = Array.from({ length: 12 }, (_, i) => frame(`S${i}`, i * 100));
    const { modes, live } = chooseModes(frames, { x: 0, y: 0, z: 0.5 }, { width: 4000, height: 800 });
    expect(live).toHaveLength(MAX_LIVE_FRAMES);
    const centre = 4000 / 2 / 0.5;
    const distance = (id: string) => Math.abs((frames.find((f) => f.id === id) as { x: number }).x + 206 - centre);
    const farthestLive = Math.max(...live.map(distance));
    const nearestImage = Math.min(...[...modes.entries()].filter(([, mode]) => mode === 'image').map(([id]) => distance(id)));
    expect(farthestLive).toBeLessThanOrEqual(nearestImage);
  });
});

describe('LRU iframe', () => {
  const row = Array.from({ length: 6 }, (_, i) => frame(`F${i}`, i * 5000));

  it('frame vừa ra khỏi vùng nhìn vẫn giữ iframe khi tổng chưa quá 8', () => {
    const first = chooseModes(row, lookAt(206), viewport);
    expect(liveOf(first.modes)).toEqual(['F0']);
    const panned = chooseModes(row, lookAt(5206), viewport, first.live);
    expect(panned.modes.get('F0')).toBe('live');
    expect(panned.modes.get('F1')).toBe('live');
  });

  it('pan đi rồi về không đổi tập iframe', () => {
    const a = chooseModes(row, lookAt(206), viewport);
    const b = chooseModes(row, lookAt(5206), viewport, a.live);
    const back = chooseModes(row, lookAt(206), viewport, b.live);
    expect(liveOf(back.modes)).toEqual(liveOf(b.modes));
    expect(back.live.at(-1)).toBe('F0');
  });

  it('cùng đầu vào và previous = kết quả trước thì kết quả không đổi', () => {
    const a = chooseModes(row, lookAt(5206), viewport, ['F0']);
    expect(chooseModes(row, lookAt(5206), viewport, a.live)).toEqual(a);
  });

  it('không bao giờ quá 8 iframe khi pan dọc dải 20 frame', () => {
    const strip = Array.from({ length: 20 }, (_, i) => frame(`F${String(i).padStart(2, '0')}`, i * 5000));
    let previous: string[] = [];
    for (let i = 0; i < 20; i += 1) {
      const result = chooseModes(strip, lookAt(i * 5000 + 206), viewport, previous);
      previous = result.live;
      expect(liveOf(result.modes).length).toBeLessThanOrEqual(MAX_LIVE_FRAMES);
      expect(result.modes.get(`F${String(i).padStart(2, '0')}`)).toBe('live');
    }
    expect(previous).toHaveLength(MAX_LIVE_FRAMES);
  });

  it('vượt 8: bỏ frame ngoài vùng nhìn dùng lâu nhất trước', () => {
    const strip = Array.from({ length: 12 }, (_, i) => frame(`F${String(i).padStart(2, '0')}`, i * 5000));
    let previous: string[] = [];
    for (let i = 0; i < 9; i += 1) previous = chooseModes(strip, lookAt(i * 5000 + 206), viewport, previous).live;
    // F00 là frame cũ nhất; F01..F08 còn lại.
    expect(previous).toEqual(['F01', 'F02', 'F03', 'F04', 'F05', 'F06', 'F07', 'F08']);
  });

  it('frame trong vùng nhìn không bị đuổi dù cũ: chỉ bỏ frame xa tâm nhất khi bản thân vùng nhìn quá 8', () => {
    const crowd = Array.from({ length: 12 }, (_, i) => frame(`S${i}`, i * 100));
    const wide = { width: 4000, height: 800 };
    const camera = { x: 0, y: 0, z: 0.5 };
    const { live } = chooseModes(crowd, camera, wide, ['S11', 'S10']);
    expect(live).toHaveLength(MAX_LIVE_FRAMES);
    const centre = 4000 / 2 / 0.5;
    const distance = (id: string) => Math.abs((crowd.find((f) => f.id === id) as { x: number }).x + 206 - centre);
    const dropped = crowd.map((f) => f.id).filter((id) => !live.includes(id));
    expect(Math.min(...dropped.map(distance))).toBeGreaterThanOrEqual(Math.max(...live.map(distance)));
  });

  it('frame đã bị xoá khỏi danh sách không được giữ', () => {
    const result = chooseModes([frame('A', 0)], lookAt(206), viewport, ['gone']);
    expect(result.live).toEqual(['A']);
  });

  it('zoom < 35% bỏ hết iframe', () => {
    const result = chooseModes(row, lookAt(206, 0.2), viewport, ['F0', 'F1']);
    expect(result.live).toEqual([]);
    expect(liveOf(result.modes)).toEqual([]);
  });
});

describe('framesInView', () => {
  it('trả frame giao với vùng nhìn', () => {
    expect(framesInView([frame('in', 0), frame('out', 50_000)], { x: 0, y: 0, z: 1 }, viewport).map((f) => f.id)).toEqual(['in']);
  });
});

describe('imageLevel', () => {
  it.each([
    [0.1, 1, '0.25x'],
    [0.25, 1, '0.25x'],
    [0.26, 1, '1x'],
    [1, 1, '1x'],
    [1.01, 1, '2x'],
    [0.5, 2, '1x'],
    [0.125, 2, '0.25x'],
    [1, 2, '2x'],
  ])('z=%s, dpr=%s → %s', (zoom, ratio, level) => {
    expect(imageLevel(zoom, ratio)).toBe(level);
  });
});
