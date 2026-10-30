import type { Box } from './measure.js';

/** Ảnh RGBA (cùng bố cục với `ImageData`), không cần DOM để dùng. */
export interface Raster {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Màu chữ: RGB và độ trong suốt (1 là đặc). */
export interface TextColor extends Rgb {
  a: number;
}

/** Điểm nền có điểm ảnh nào trong cửa sổ quanh nó cách màu chữ không quá ngần này (khoảng cách RGB) thì bỏ: đó là nét chữ hoặc viền khử răng cưa của nó. */
export const TEXT_DISTANCE = 96;
/** Nửa cạnh cửa sổ quanh điểm lấy mẫu, tính bằng điểm ảnh của ảnh chụp. */
export const NEAR_WINDOW = 3;
/** Số điểm lấy mẫu tối đa trên một hộp. */
export const MAX_SAMPLES = 400;

/** Ngưỡng WCAG 2.x theo cỡ chữ. */
export const THRESHOLDS = { normal: { AA: 4.5, AAA: 7 }, large: { AA: 3, AAA: 4.5 } } as const;

/** `#RRGGBB` hoặc `#RRGGBBAA`; `null` khi không đúng dạng. */
export function parseHex(hex: string): TextColor | null {
  const match = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(hex.trim());
  if (!match) return null;
  const value = Number.parseInt(match[1] as string, 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255, a: match[2] ? Number.parseInt(match[2], 16) / 255 : 1 };
}

const channel = (value: number): number => {
  const s = value / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

export const luminance = (color: Rgb): number => 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);

export function contrastRatio(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

const over = (color: TextColor, backdrop: Rgb): Rgb => ({
  r: color.r * color.a + backdrop.r * (1 - color.a),
  g: color.g * color.a + backdrop.g * (1 - color.a),
  b: color.b * color.a + backdrop.b * (1 - color.a),
});

const distance = (a: Rgb, b: Rgb): number => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);

const pixel = (image: Raster, x: number, y: number): Rgb => {
  const at = (y * image.width + x) * 4;
  return { r: image.data[at] as number, g: image.data[at + 1] as number, b: image.data[at + 2] as number };
};

/** Có điểm ảnh nào quanh `(x, y)` gần màu chữ không (nét chữ, viền khử răng cưa của nét chữ). So theo RGB của chữ, không tính độ trong suốt. */
function nearText(image: Raster, x: number, y: number, text: TextColor): boolean {
  for (let dy = -NEAR_WINDOW; dy <= NEAR_WINDOW; dy++) {
    for (let dx = -NEAR_WINDOW; dx <= NEAR_WINDOW; dx++) {
      const px = x + dx;
      const py = y + dy;
      if (px < 0 || py < 0 || px >= image.width || py >= image.height) continue;
      if (distance(pixel(image, px, py), text) <= TEXT_DISTANCE) return true;
    }
  }
  return false;
}

/**
 * Màu nền lấy mẫu trong hộp `rect` (CSS px của frame) trên ảnh chụp `scale` lần (ảnh 2x thì `scale = 2`):
 * lưới điểm đều trong hộp, bỏ điểm gần màu chữ. Rỗng khi hộp nằm ngoài ảnh hoặc mọi điểm đều gần màu chữ.
 */
export function sampleBackground(image: Raster, rect: Box, scale: number, text: TextColor): Rgb[] {
  const x0 = Math.max(0, Math.floor(rect.x * scale));
  const y0 = Math.max(0, Math.floor(rect.y * scale));
  const x1 = Math.min(image.width, Math.ceil((rect.x + rect.width) * scale));
  const y1 = Math.min(image.height, Math.ceil((rect.y + rect.height) * scale));
  if (x1 <= x0 || y1 <= y0) return [];

  const step = Math.max(1, Math.ceil(Math.sqrt(((x1 - x0) * (y1 - y0)) / MAX_SAMPLES)));
  const samples: Rgb[] = [];
  for (let y = y0; y < y1; y += step) {
    for (let x = x0; x < x1; x += step) {
      if (!nearText(image, x, y, text)) samples.push(pixel(image, x, y));
    }
  }
  return samples;
}

export interface ContrastReady {
  status: 'ready';
  /** Tỉ lệ xấu nhất trong các điểm nền lấy mẫu. */
  ratio: number;
  /** Màu nền cho tỉ lệ xấu nhất, `#RRGGBB`. */
  background: string;
}

/** `pending`: ảnh chụp của đúng phiên bản và theme chưa có. `no-background`: không có điểm nền nào để đo trong hộp. */
export type Contrast = ContrastReady | { status: 'pending' } | { status: 'no-background' };

const toHex = (color: Rgb): string => `#${[color.r, color.g, color.b].map((value) => Math.round(value).toString(16).padStart(2, '0')).join('').toUpperCase()}`;

/** Tỉ lệ tương phản xấu nhất của chữ `text` trên nền lấy mẫu từ ảnh chụp (AC16). */
export function worstContrast(image: Raster, rect: Box, scale: number, text: TextColor): Contrast {
  let worst: { ratio: number; background: Rgb } | null = null;
  for (const background of sampleBackground(image, rect, scale, text)) {
    const ratio = contrastRatio(over(text, background), background);
    if (!worst || ratio < worst.ratio) worst = { ratio, background };
  }
  return worst ? { status: 'ready', ratio: worst.ratio, background: toHex(worst.background) } : { status: 'no-background' };
}

export interface Levels {
  AA: boolean;
  AAA: boolean;
}

/** Đạt AA, AAA cho chữ thường và chữ lớn. */
export const wcagLevels = (ratio: number): Record<'normal' | 'large', Levels> => ({
  normal: { AA: ratio >= THRESHOLDS.normal.AA, AAA: ratio >= THRESHOLDS.normal.AAA },
  large: { AA: ratio >= THRESHOLDS.large.AA, AAA: ratio >= THRESHOLDS.large.AAA },
});

/** Tỉ lệ dạng `13.7:1`; làm tròn xuống một chữ số để `4.49` không hiện thành `4.5` rồi bị coi là đạt. */
export const formatRatio = (ratio: number): string => `${(Math.floor(ratio * 10) / 10).toFixed(1)}:1`;
