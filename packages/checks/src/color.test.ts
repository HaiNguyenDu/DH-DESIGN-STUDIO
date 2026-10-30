import { describe, expect, it } from 'vitest';
import { contrastRatio, flatBackdrop, floorRatio, over, parseComputedColor, rgbHex } from './color.js';

describe('parseComputedColor', () => {
  it('đọc rgb, rgba, màu trong suốt và color(srgb)', () => {
    expect(parseComputedColor('rgb(31, 29, 26)')).toEqual({ rgb: [31, 29, 26], alpha: 1 });
    expect(parseComputedColor('rgba(31, 29, 26, 0.12)')).toEqual({ rgb: [31, 29, 26], alpha: 0.12 });
    expect(parseComputedColor('rgb(31 29 26 / 50%)')).toEqual({ rgb: [31, 29, 26], alpha: 0.5 });
    expect(parseComputedColor('rgba(0, 0, 0, 0)')?.alpha).toBe(0);
    expect(parseComputedColor('transparent')?.alpha).toBe(0);
    expect(parseComputedColor('color(srgb 1 0.5 0 / 0.25)')).toEqual({ rgb: [255, 128, 0], alpha: 0.25 });
  });

  it('dạng không đọc được thì undefined', () => {
    expect(parseComputedColor('oklch(0.5 0.1 200)')).toBeUndefined();
    expect(parseComputedColor('red')).toBeUndefined();
  });
});

describe('tương phản', () => {
  it('khớp số trong tokens.contrast.json của project mẫu', () => {
    // color.text.primary trên color.bg.canvas, theme light: 15.3068…
    expect(contrastRatio([0x1f, 0x1d, 0x1a], [0xf6, 0xf4, 0xf0])).toBeCloseTo(15.3068, 3);
    expect(contrastRatio([0xf6, 0xf4, 0xf0], [0x14, 0x13, 0x11])).toBeCloseTo(16.903, 3);
  });

  it('đen trên trắng là 21, floorRatio không làm tròn lên', () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(floorRatio(4.499)).toBe(4.49);
    expect(floorRatio(4.5)).toBe(4.5);
  });

  it('trộn alpha source-over rồi mới đo', () => {
    const mixed = over({ rgb: [0, 0, 0], alpha: 0.5 }, { rgb: [255, 255, 255], alpha: 1 });
    expect(rgbHex(mixed.rgb)).toBe('#808080');
    expect(mixed.alpha).toBe(1);
  });

  it('nền phẳng trộn các lớp từ ngoài vào trong, opacity nhân vào alpha của lớp', () => {
    const backdrop = flatBackdrop([
      { bg: 'rgb(0, 0, 0)', opacity: 1 },
      { bg: 'rgb(255, 255, 255)', opacity: 0.5 },
    ]);
    expect(rgbHex(backdrop.rgb)).toBe('#808080');
    // Không lớp nào có màu thì nền là trắng của canvas.
    expect(rgbHex(flatBackdrop([]).rgb)).toBe('#FFFFFF');
  });
});
