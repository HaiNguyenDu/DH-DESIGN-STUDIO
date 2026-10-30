import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { DIFF_FILL, comparePngs } from './compare.js';

/** Ảnh trắng đục `width`×`height`; `dots` là các điểm tô đen. */
function image(width: number, height: number, dots: [number, number][] = []): PNG {
  const png = new PNG({ width, height });
  png.data.fill(255);
  for (const [x, y] of dots) png.data.set([0, 0, 0, 255], (y * width + x) * 4);
  return png;
}

const pixel = (png: PNG, x: number, y: number) => [...png.data.subarray((y * png.width + x) * 4, (y * png.width + x) * 4 + 4)];
const rgba = (hex: string) => [1, 3, 5, 7].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));

/** 100 điểm rời nhau (lưới 10×10, cách 10 px) để pixelmatch không coi là khử răng cưa. */
const GRID: [number, number][] = Array.from({ length: 100 }, (_, i) => [(i % 10) * 10 + 5, Math.floor(i / 10) * 10 + 5]);

describe('comparePngs', () => {
  it('100 điểm khác trên 10 000 thì percent = 1; ảnh diff tô đúng các điểm đó bằng màu diff', () => {
    const result = comparePngs(image(100, 100), image(100, 100, GRID));
    expect(result).toMatchObject({ width: 100, height: 100, changedPixels: 100, totalPixels: 10_000, percent: 1 });
    expect([result.diff.width, result.diff.height]).toEqual([100, 100]);
    expect(pixel(result.diff, 5, 5)).toEqual(rgba(DIFF_FILL.light));
    expect(pixel(result.diff, 6, 5)).toEqual([0, 0, 0, 0]);
  });

  it('hai ảnh giống nhau: 0 điểm khác, ảnh diff trong suốt', () => {
    const result = comparePngs(image(20, 20, GRID.slice(0, 1)), image(20, 20, GRID.slice(0, 1)));
    expect(result).toMatchObject({ changedPixels: 0, percent: 0 });
    expect(result.diff.data.every((value) => value === 0)).toBe(true);
  });

  it('màu tô theo tham số: bản tối của token', () => {
    const result = comparePngs(image(100, 100), image(100, 100, GRID), DIFF_FILL.dark);
    expect(pixel(result.diff, 5, 5)).toEqual(rgba(DIFF_FILL.dark));
  });

  it('khác kích thước: đệm về khung lớn hơn, phần đệm tính là khác', () => {
    // a 100×80, b 100×100 giống nhau ở phần chung: 20 hàng đệm × 100 = 2 000 điểm khác.
    const taller = comparePngs(image(100, 80), image(100, 100));
    expect(taller).toMatchObject({ width: 100, height: 100, changedPixels: 2_000, totalPixels: 10_000, percent: 20 });
    expect(pixel(taller.diff, 50, 90)).toEqual(rgba(DIFF_FILL.light));
    expect(pixel(taller.diff, 50, 10)).toEqual([0, 0, 0, 0]);

    // a 50×100, b 100×50: khung 100×100, phần chung 50×50, còn lại đều là đệm.
    const crossed = comparePngs(image(50, 100), image(100, 50));
    expect(crossed).toMatchObject({ width: 100, height: 100, changedPixels: 7_500, percent: 75 });
  });

  it('màu tô khớp token color.diff-fill của Studio ở cả sáng và tối, bán trong suốt và khác token error', () => {
    const tokens = JSON.parse(readFileSync(new URL('../../../../apps/web/src/styles/studio-tokens.json', import.meta.url), 'utf8'));
    expect(tokens.color['diff-fill'].$value).toEqual(DIFF_FILL);
    for (const scheme of ['light', 'dark'] as const) {
      const alpha = rgba(DIFF_FILL[scheme])[3] as number;
      expect(alpha).toBeGreaterThan(0);
      expect(alpha).toBeLessThan(255);
      expect(DIFF_FILL[scheme].slice(0, 7)).not.toBe(tokens.color.error.$value[scheme]);
    }
  });
});
