import { describe, expect, it } from 'vitest';
import { contrastRatio, formatRatio, parseHex, sampleBackground, wcagLevels, worstContrast, type Raster, type Rgb, type TextColor } from './contrast.js';

/** Ảnh tổng hợp: `paint(x, y)` cho màu của từng điểm ảnh. */
const image = (width: number, height: number, paint: (x: number, y: number) => Rgb): Raster => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const { r, g, b } = paint(x, y);
      data.set([r, g, b, 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
};

const rgb = (hex: string): Rgb => {
  const color = parseHex(hex) as TextColor;
  return { r: color.r, g: color.g, b: color.b };
};
const text = (hex: string): TextColor => parseHex(hex) as TextColor;

describe('contrastRatio', () => {
  it('đen trên trắng là 21:1, cùng màu là 1:1', () => {
    expect(contrastRatio(rgb('#000000'), rgb('#FFFFFF'))).toBeCloseTo(21, 5);
    expect(contrastRatio(rgb('#777777'), rgb('#777777'))).toBeCloseTo(1, 5);
  });

  it('không phụ thuộc thứ tự hai màu', () => {
    expect(contrastRatio(rgb('#17251B'), rgb('#E3F1E7'))).toBeCloseTo(contrastRatio(rgb('#E3F1E7'), rgb('#17251B')), 10);
  });

  it('#767676 trên trắng đạt AA chữ thường (4.54)', () => {
    expect(contrastRatio(rgb('#767676'), rgb('#FFFFFF'))).toBeCloseTo(4.54, 2);
  });
});

describe('parseHex', () => {
  it('đọc #RRGGBB và #RRGGBBAA', () => {
    expect(parseHex('#E3F1E7')).toEqual({ r: 227, g: 241, b: 231, a: 1 });
    expect(parseHex('#00000080')?.a).toBeCloseTo(0.502, 3);
  });

  it('từ chối chuỗi sai dạng', () => {
    expect(parseHex('rgb(0, 0, 0)')).toBeNull();
    expect(parseHex('#FFF')).toBeNull();
  });
});

describe('worstContrast (AC16)', () => {
  const rect = { x: 10, y: 10, width: 40, height: 20 };

  it('nền đồng nhất: tỉ lệ của đúng cặp chữ và nền', () => {
    const flat = image(200, 100, () => rgb('#E3F1E7'));
    const result = worstContrast(flat, rect, 2, text('#17251B'));
    expect(result.status).toBe('ready');
    if (result.status !== 'ready') return;
    expect(result.ratio).toBeCloseTo(contrastRatio(rgb('#17251B'), rgb('#E3F1E7')), 10);
    expect(result.background).toBe('#E3F1E7');
  });

  it('nền hai màu: lấy tỉ lệ xấu nhất, không phải trung bình', () => {
    // Nửa trái trắng, nửa phải xám 777777; hộp (CSS px 10..50, ảnh 2x: 20..100) cắt ngang đường ranh giữa ở x = 60
    const split = image(200, 100, (x) => (x < 60 ? rgb('#FFFFFF') : rgb('#777777')));
    const result = worstContrast(split, rect, 2, text('#000000'));
    expect(result.status).toBe('ready');
    if (result.status !== 'ready') return;
    expect(result.background).toBe('#777777');
    expect(result.ratio).toBeCloseTo(contrastRatio(rgb('#000000'), rgb('#777777')), 10);
    expect(result.ratio).toBeLessThan(contrastRatio(rgb('#000000'), rgb('#FFFFFF')));
  });

  it('bỏ điểm gần màu chữ: nét chữ và viền khử răng cưa không làm tỉ lệ xấu đi', () => {
    // Nền trắng, chữ đen: vài khối đen và điểm xám đậm quanh chúng
    const glyphs = image(200, 100, (x, y) => {
      if (x >= 30 && x < 34 && y >= 30 && y < 50) return rgb('#000000');
      if (x >= 28 && x < 36 && y >= 28 && y < 52) return rgb('#808080');
      return rgb('#FFFFFF');
    });
    const result = worstContrast(glyphs, rect, 2, text('#000000'));
    expect(result.status).toBe('ready');
    if (result.status !== 'ready') return;
    expect(result.ratio).toBeCloseTo(21, 5);
  });

  it('hộp nằm ngoài ảnh: không có nền để đo', () => {
    const flat = image(200, 100, () => rgb('#FFFFFF'));
    expect(worstContrast(flat, { x: 500, y: 500, width: 10, height: 10 }, 2, text('#000000'))).toEqual({ status: 'no-background' });
  });

  it('mọi điểm đều gần màu chữ: không có nền để đo', () => {
    const solid = image(200, 100, () => rgb('#000000'));
    expect(worstContrast(solid, rect, 2, text('#000000'))).toEqual({ status: 'no-background' });
  });

  it('chữ trong suốt một phần được trộn lên nền trước khi đo', () => {
    const flat = image(200, 100, () => rgb('#FFFFFF'));
    const half = worstContrast(flat, rect, 2, { r: 0, g: 0, b: 0, a: 0.5 });
    const solid = worstContrast(flat, rect, 2, text('#000000'));
    expect(half.status === 'ready' && solid.status === 'ready' && half.ratio < solid.ratio).toBe(true);
  });
});

describe('sampleBackground', () => {
  it('số điểm lấy mẫu có trần, hộp lớn không quét từng điểm ảnh', () => {
    const big = image(1000, 1000, () => rgb('#FFFFFF'));
    const samples = sampleBackground(big, { x: 0, y: 0, width: 500, height: 500 }, 2, text('#000000'));
    expect(samples.length).toBeGreaterThan(0);
    expect(samples.length).toBeLessThanOrEqual(900);
  });

  it('chia theo tỉ lệ ảnh: cùng hộp CSS cho cùng vùng ở ảnh 1x và 2x', () => {
    const at1x = image(100, 100, (x) => (x < 20 ? rgb('#FFFFFF') : rgb('#777777')));
    const at2x = image(200, 200, (x) => (x < 40 ? rgb('#FFFFFF') : rgb('#777777')));
    const box = { x: 15, y: 10, width: 20, height: 20 }; // cắt ngang đường ranh ở x = 20 (ảnh 2x: x = 40)
    const grey1 = worstContrast(at1x, box, 1, text('#000000'));
    const grey2 = worstContrast(at2x, box, 2, text('#000000'));
    expect(grey1).toEqual(grey2);
    expect(grey1.status === 'ready' && grey1.background).toBe('#777777');
  });
});

describe('wcagLevels', () => {
  it('chữ thường: AA từ 4.5, AAA từ 7', () => {
    expect(wcagLevels(4.49).normal).toEqual({ AA: false, AAA: false });
    expect(wcagLevels(4.5).normal).toEqual({ AA: true, AAA: false });
    expect(wcagLevels(7).normal).toEqual({ AA: true, AAA: true });
  });

  it('chữ lớn: AA từ 3, AAA từ 4.5', () => {
    expect(wcagLevels(2.99).large).toEqual({ AA: false, AAA: false });
    expect(wcagLevels(3).large).toEqual({ AA: true, AAA: false });
    expect(wcagLevels(4.5).large).toEqual({ AA: true, AAA: true });
  });
});

describe('formatRatio', () => {
  it('một chữ số thập phân, làm tròn xuống', () => {
    expect(formatRatio(13.74)).toBe('13.7:1');
    expect(formatRatio(4.49)).toBe('4.4:1');
    expect(formatRatio(21)).toBe('21.0:1');
  });
});
