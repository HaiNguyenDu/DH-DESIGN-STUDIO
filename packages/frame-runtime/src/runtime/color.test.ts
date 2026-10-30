import { describe, expect, it } from 'vitest';
import { toHex } from './color.js';

describe('AC15: toHex', () => {
  it('chuẩn hoá hex về chữ hoa 6 chữ số', () => {
    expect(toHex('#c2410c')).toBe('#C2410C');
    expect(toHex('#fff')).toBe('#FFFFFF');
    expect(toHex(' #FFFFFF ')).toBe('#FFFFFF');
  });

  it('đổi rgb() và rgba() (cú pháp dấu phẩy và dấu cách)', () => {
    expect(toHex('rgb(194, 65, 12)')).toBe('#C2410C');
    expect(toHex('rgb(194 65 12)')).toBe('#C2410C');
    expect(toHex('rgb(100% 0% 0%)')).toBe('#FF0000');
  });

  it('thêm kênh alpha khi alpha < 1 và bỏ khi alpha = 1', () => {
    expect(toHex('rgba(31, 29, 26, 0.12)')).toBe('#1F1D1A1F');
    expect(toHex('rgb(31 29 26 / 50%)')).toBe('#1F1D1A80');
    expect(toHex('rgba(0, 0, 0, 0)')).toBe('#00000000');
    expect(toHex('rgba(1, 2, 3, 1)')).toBe('#010203');
    expect(toHex('#11223344')).toBe('#11223344');
    expect(toHex('#f008')).toBe('#FF000088');
    expect(toHex('#112233ff')).toBe('#112233');
  });

  it('dạng không hiểu thì trả null', () => {
    for (const value of ['', 'red', '8px', 'oklch(0.5 0.1 30)', '#12', '#12345', 'rgb(1, 2)', 'rgb(a, b, c)']) {
      expect(toHex(value), value).toBeNull();
    }
  });
});
