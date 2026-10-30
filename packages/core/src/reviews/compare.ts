import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

/** Ngưỡng pixelmatch của kiểu so sánh Khác biệt (E13-S3). */
export const COMPARE_THRESHOLD = 0.1;

/**
 * Màu tô vùng khác: bằng token `color.diff-fill` của Studio (apps/web/src/styles/studio-tokens.json), `#RRGGBBAA`.
 * compare.test.ts so khớp hằng số này với token.
 */
export const DIFF_FILL = { light: '#B8228F52', dark: '#FF66C452' } as const;

export interface CompareStats {
  width: number;
  height: number;
  changedPixels: number;
  totalPixels: number;
  /** `changedPixels / totalPixels * 100`. */
  percent: number;
}

export interface CompareOutput extends CompareStats {
  /** Nền trong suốt, điểm ảnh khác tô bằng `fill`. */
  diff: PNG;
}

const rgba = (hex: string): [number, number, number, number] => {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
};

/** Chép ảnh vào khung `width`×`height` từ góc trên trái; phần thừa trong suốt. */
function pad(image: PNG, width: number, height: number): Uint8Array {
  if (image.width === width && image.height === height) return image.data;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < image.height; y += 1) data.set(image.data.subarray(y * image.width * 4, (y + 1) * image.width * 4), y * width * 4);
  return data;
}

/**
 * So `a` (trước) với `b` (sau) bằng pixelmatch. Hai ảnh khác kích thước thì đệm về kích thước lớn hơn;
 * điểm ảnh nằm ngoài một trong hai ảnh luôn tính là khác.
 */
export function comparePngs(a: PNG, b: PNG, fill: string = DIFF_FILL.light): CompareOutput {
  const width = Math.max(a.width, b.width);
  const height = Math.max(a.height, b.height);
  const mask = new Uint8Array(width * height * 4);
  pixelmatch(pad(a, width, height), pad(b, width, height), mask, width, height, { threshold: COMPARE_THRESHOLD, diffMask: true });

  const diff = new PNG({ width, height });
  const color = rgba(fill);
  let changedPixels = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pos = (y * width + x) * 4;
      const padded = x >= a.width || y >= a.height || x >= b.width || y >= b.height;
      if (!padded && mask[pos + 3] === 0) continue;
      changedPixels += 1;
      diff.data.set(color, pos);
    }
  }
  const totalPixels = width * height;
  return { width, height, changedPixels, totalPixels, percent: (changedPixels / totalPixels) * 100, diff };
}
