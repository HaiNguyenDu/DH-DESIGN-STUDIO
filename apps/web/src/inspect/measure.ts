/** Hộp ở toạ độ CSS px của frame (cùng hệ với `getBoundingClientRect` trong iframe). */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Đường đo: điểm đầu `(x, y)` và độ dài theo hướng của nó, toạ độ frame; `value` là số px hiển thị. */
export interface MeasureLine {
  orientation: 'h' | 'v';
  x: number;
  y: number;
  length: number;
  value: number;
}

const right = (box: Box) => box.x + box.width;
const bottom = (box: Box) => box.y + box.height;

/** Đoạn giao của hai khoảng `[a0, a1]` và `[b0, b1]`; `null` khi tách nhau. */
const overlap = (a0: number, a1: number, b0: number, b1: number): [number, number] | null => {
  const start = Math.max(a0, b0);
  const end = Math.min(a1, b1);
  return start < end ? [start, end] : null;
};

const mid = (range: [number, number]) => (range[0] + range[1]) / 2;

/** Đường nằm ngang nối hai mép dọc `x0` và `x1` tại `y`. */
const horizontal = (x0: number, x1: number, y: number): MeasureLine => ({ orientation: 'h', x: Math.min(x0, x1), y, length: Math.abs(x1 - x0), value: Math.abs(x1 - x0) });
const vertical = (y0: number, y1: number, x: number): MeasureLine => ({ orientation: 'v', x, y: Math.min(y0, y1), length: Math.abs(y1 - y0), value: Math.abs(y1 - y0) });

/**
 * Đường đo giữa hộp đang chọn `from` và hộp đang hover `to` (kiểu Figma).
 * - Tách nhau theo một trục: khoảng cách giữa hai cạnh gần nhất, vẽ ở giữa đoạn chồng của trục kia.
 * - Tách nhau theo cả hai trục (chéo): hai khoảng cách, vẽ từ hộp `from`.
 * - Chồng nhau (gồm lồng nhau): khoảng cách giữa từng cặp cạnh cùng phía (trên, phải, dưới, trái), bỏ cạnh trùng nhau;
 *   hộp nằm trong hộp kia thì đó là khoảng cách tới 4 cạnh.
 */
export function measure(from: Box, to: Box): MeasureLine[] {
  const x = overlap(from.x, right(from), to.x, right(to));
  const y = overlap(from.y, bottom(from), to.y, bottom(to));

  if (x && y) {
    const lines = [
      vertical(from.y, to.y, mid(x)),
      horizontal(right(from), right(to), mid(y)),
      vertical(bottom(from), bottom(to), mid(x)),
      horizontal(from.x, to.x, mid(y)),
    ];
    return lines.filter((line) => line.length > 0);
  }

  const lines: MeasureLine[] = [];
  const fromRight = right(from);
  const toRight = right(to);
  if (!x) {
    const [a, b] = fromRight <= to.x ? [fromRight, to.x] : [toRight, from.x];
    lines.push(horizontal(a, b, y ? mid(y) : from.y + from.height / 2));
  }
  if (!y) {
    const fromBottom = bottom(from);
    const [a, b] = fromBottom <= to.y ? [fromBottom, to.y] : [bottom(to), from.y];
    lines.push(vertical(a, b, x ? mid(x) : from.x + from.width / 2));
  }
  return lines;
}

/** Số px hiển thị: làm tròn về số nguyên (cùng quy tắc với nhãn `364 × 56`). */
export const formatPx = (value: number): string => String(Math.round(value));
