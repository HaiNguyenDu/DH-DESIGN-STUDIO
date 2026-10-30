import { describe, expect, it } from 'vitest';
import { formatPx, measure, type Box } from './measure.js';

const box = (x: number, y: number, width: number, height: number): Box => ({ x, y, width, height });

describe('measure (AC18)', () => {
  it('tách ngang: một đường ngang giữa hai cạnh gần nhất, ở giữa đoạn chồng theo trục dọc', () => {
    // from: x 0..100, y 0..40; to: x 130..230, y 20..80 (chồng dọc 20..40)
    const lines = measure(box(0, 0, 100, 40), box(130, 20, 100, 60));
    expect(lines).toEqual([{ orientation: 'h', x: 100, y: 30, length: 30, value: 30 }]);
  });

  it('tách ngang khi hộp hover nằm bên trái: vẫn đo giữa cạnh phải của nó và cạnh trái của hộp chọn', () => {
    const lines = measure(box(200, 0, 50, 50), box(100, 10, 60, 30));
    expect(lines).toEqual([{ orientation: 'h', x: 160, y: 25, length: 40, value: 40 }]);
  });

  it('tách dọc: một đường dọc giữa cạnh dưới và cạnh trên, ở giữa đoạn chồng theo trục ngang', () => {
    // from: x 0..364, y 0..56; to: x 0..364, y 68..124 (khoảng cách 12)
    const lines = measure(box(0, 0, 364, 56), box(0, 68, 364, 56));
    expect(lines).toEqual([{ orientation: 'v', x: 182, y: 56, length: 12, value: 12 }]);
  });

  it('tách dọc khi hộp hover nằm phía trên', () => {
    const lines = measure(box(10, 100, 50, 20), box(20, 10, 30, 40));
    expect(lines).toEqual([{ orientation: 'v', x: 35, y: 50, length: 50, value: 50 }]);
  });

  it('tách chéo: hai đường, cùng xuất phát từ hộp đang chọn', () => {
    const lines = measure(box(0, 0, 10, 10), box(30, 50, 10, 10));
    expect(lines).toEqual([
      { orientation: 'h', x: 10, y: 5, length: 20, value: 20 },
      { orientation: 'v', x: 5, y: 10, length: 40, value: 40 },
    ]);
  });

  it('lồng nhau: khoảng cách tới 4 cạnh của hộp ngoài', () => {
    const lines = measure(box(0, 0, 100, 100), box(10, 20, 60, 40));
    expect(lines).toHaveLength(4);
    const byOrientation = (orientation: 'h' | 'v') => lines.filter((line) => line.orientation === orientation).map((line) => line.value).sort((a, b) => a - b);
    expect(byOrientation('v')).toEqual([20, 40]); // trên 20, dưới 100 - 60 = 40
    expect(byOrientation('h')).toEqual([10, 30]); // trái 10, phải 100 - 70 = 30
    // mỗi đường nằm giữa hộp trong
    expect(lines.find((line) => line.orientation === 'v' && line.value === 20)).toMatchObject({ x: 40, y: 0 });
    expect(lines.find((line) => line.orientation === 'h' && line.value === 10)).toMatchObject({ x: 0, y: 40 });
  });

  it('lồng nhau, hộp trong chọn trước: cùng bốn khoảng cách', () => {
    const lines = measure(box(10, 20, 60, 40), box(0, 0, 100, 100));
    expect(lines.map((line) => line.value).sort((a, b) => a - b)).toEqual([10, 20, 30, 40]);
  });

  it('lồng nhau sát một cạnh: bỏ đường dài 0', () => {
    const lines = measure(box(0, 0, 100, 100), box(0, 10, 50, 40));
    expect(lines.map((line) => line.value).sort((a, b) => a - b)).toEqual([10, 50, 50]);
  });

  it('chồng một phần: khoảng cách giữa từng cặp cạnh cùng phía', () => {
    // from: x 0..100, y 0..100; to: x 60..160, y 40..140
    const lines = measure(box(0, 0, 100, 100), box(60, 40, 100, 100));
    expect(lines).toHaveLength(4);
    expect(lines.find((line) => line.orientation === 'v' && line.y === 0)).toMatchObject({ x: 80, length: 40, value: 40 }); // cạnh trên: 0 và 40
    expect(lines.find((line) => line.orientation === 'v' && line.y === 100)).toMatchObject({ x: 80, length: 40, value: 40 }); // cạnh dưới: 100 và 140
    expect(lines.find((line) => line.orientation === 'h' && line.x === 100)).toMatchObject({ y: 70, length: 60, value: 60 }); // cạnh phải: 100 và 160
    expect(lines.find((line) => line.orientation === 'h' && line.x === 0)).toMatchObject({ y: 70, length: 60, value: 60 }); // cạnh trái: 0 và 60
  });

  it('hai hộp trùng nhau: không có đường nào', () => {
    expect(measure(box(5, 5, 20, 20), box(5, 5, 20, 20))).toEqual([]);
  });

  it('hai hộp chạm cạnh: khoảng cách 0', () => {
    expect(measure(box(0, 0, 10, 10), box(10, 0, 10, 10))).toEqual([{ orientation: 'h', x: 10, y: 5, length: 0, value: 0 }]);
  });
});

describe('formatPx', () => {
  it('làm tròn về số nguyên', () => {
    expect(formatPx(12)).toBe('12');
    expect(formatPx(11.6)).toBe('12');
    expect(formatPx(363.5)).toBe('364');
  });
});
