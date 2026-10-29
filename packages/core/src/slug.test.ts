import { describe, expect, it } from 'vitest';
import { slugify } from './slug.js';

describe('AC13: slugify', () => {
  it.each([
    ['Học lái ô tô', 'hoc-lai-o-to'],
    ['Đường trường', 'duong-truong'],
    ['đường ĐI', 'duong-di'],
    ['Sa hình', 'sa-hinh'],
    ['Ứng dụng Thi Bằng Lái', 'ung-dung-thi-bang-lai'],
  ])('bỏ dấu tiếng Việt: %s → %s', (input, expected) => {
    expect(slugify(input)).toBe(expected);
  });

  it('gộp khoảng trắng liên tiếp thành một dấu gạch', () => {
    expect(slugify('a    b\t\nc')).toBe('a-b-c');
  });

  it('gộp ký tự đặc biệt thành một dấu gạch', () => {
    expect(slugify('a!!@#b___c&&d')).toBe('a-b-c-d');
    expect(slugify('a - / - b')).toBe('a-b');
  });

  it('bỏ dấu gạch ở đầu và cuối', () => {
    expect(slugify('  --Học lái--  ')).toBe('hoc-lai');
    expect(slugify('!!!x!!!')).toBe('x');
  });

  it('giữ chữ số và chuyển về chữ thường', () => {
    expect(slugify('Phiên Bản 2 BETA')).toBe('phien-ban-2-beta');
  });

  it('chuỗi chỉ có ký tự đặc biệt hay rỗng cho ra chuỗi rỗng', () => {
    expect(slugify('')).toBe('');
    expect(slugify('  !!! ')).toBe('');
  });

  it('chữ ở dạng tổ hợp (NFD) cho cùng kết quả với dạng dựng sẵn (NFC)', () => {
    expect(slugify('Học lái ô tô'.normalize('NFD'))).toBe(slugify('Học lái ô tô'.normalize('NFC')));
  });

  it('kết quả luôn khớp a-z0-9 và dấu gạch đơn', () => {
    expect(slugify('Ăn Ở Ưu Đãi 100% — Mới!')).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  });
});
