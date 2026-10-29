import { describe, expect, it } from 'vitest';
import { filterItems, fold, highlight, type PaletteItem } from './filter.js';

const run = () => undefined;
const items: PaletteItem[] = [
  { id: 'p1', group: 'projects', name: 'Sổ tay giao thông', meta: 'StarNest', run },
  { id: 'c1', group: 'commands', name: 'Vừa tất cả', keys: '⇧1', run },
  { id: 's7', group: 'screens', code: 'S07', name: 'Làm bài thi', meta: 'Ôn tập', run },
  { id: 's6', group: 'screens', code: 'S06', name: 'Thi thử', meta: 'Ôn tập', run },
];

describe('bảng lệnh ⌘K', () => {
  it('fold bỏ dấu tiếng Việt và đ', () => {
    expect(fold('Đường trường Thi thử')).toBe('duong truong thi thu');
  });

  it('gõ mã màn tìm được màn đó', () => {
    expect(filterItems(items, 'S07').map((item) => item.id)).toEqual(['s7']);
  });

  it('gõ "thi thu" (không dấu) tìm được "Thi thử"', () => {
    expect(filterItems(items, 'thi thu').map((item) => item.id)).toEqual(['s6']);
  });

  it('kết quả xếp theo nhóm Màn, Lệnh, Project; truy vấn rỗng trả tất cả', () => {
    expect(filterItems(items, '').map((item) => item.group)).toEqual(['screens', 'screens', 'commands', 'projects']);
  });

  it('không có kết quả thì trả mảng rỗng', () => {
    expect(filterItems(items, 'zzz')).toEqual([]);
  });

  it('highlight tô đoạn khớp đầu tiên, giữ nguyên dấu của chữ gốc', () => {
    expect(highlight('Thi thử', 'thu')).toEqual([{ text: 'Thi ', hit: false }, { text: 'thử', hit: true }]);
    expect(highlight('S07', 's0')).toEqual([{ text: 'S0', hit: true }, { text: '7', hit: false }]);
    expect(highlight('abc', '')).toEqual([{ text: 'abc', hit: false }]);
  });
});
