import type { SrgbColor } from '@studio/contract';

export interface Rgba {
  /** Ba kênh 0 đến 255, số nguyên. */
  rgb: [number, number, number];
  /** 0 đến 1, làm tròn 3 chữ số như khi ghi ra CSS. */
  alpha: number;
}

export const toRgba = (color: SrgbColor): Rgba => {
  const hex = color.hex.slice(1);
  const channel = (index: number) => Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  return { rgb: [channel(0), channel(1), channel(2)], alpha: Number((color.alpha ?? 1).toFixed(3)) };
};

const byteHex = (value: number) => value.toString(16).padStart(2, '0').toUpperCase();

export const rgbHex = ([r, g, b]: [number, number, number]) => `#${byteHex(r)}${byteHex(g)}${byteHex(b)}`;

/** `#RRGGBB` khi đặc, `#RRGGBBAA` khi có alpha. */
export const rgbaHex = ({ rgb, alpha }: Rgba) => (alpha === 1 ? rgbHex(rgb) : `${rgbHex(rgb)}${byteHex(Math.round(alpha * 255))}`);

/** `#RRGGBB` khi alpha bằng 1, ngược lại `rgb(R G B / a)`. */
export const cssColor = ({ rgb, alpha }: Rgba) => (alpha === 1 ? rgbHex(rgb) : `rgb(${rgb.join(' ')} / ${alpha})`);

/** Trộn source-over trên giá trị sRGB mã hoá gamma, làm tròn về 8 bit như trình duyệt: co = αs·Cs + (1 − αs)·Cb. */
export const compositeOver = (source: Rgba, backdrop: Rgba): Rgba => {
  const mixed = source.rgb.map((channel, index) => Math.round(source.alpha * channel + (1 - source.alpha) * (backdrop.rgb[index] ?? 0)));
  return { rgb: mixed as [number, number, number], alpha: 1 };
};

const linearize = (channel: number) => {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** Độ chói tương đối theo WCAG 2.2. */
export const relativeLuminance = ([r, g, b]: [number, number, number]) => 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);

/** Tỉ lệ tương phản WCAG 2.2, chưa làm tròn. */
export const contrastRatio = (a: [number, number, number], b: [number, number, number]) => {
  const [lighter, darker] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return ((lighter ?? 0) + 0.05) / ((darker ?? 0) + 0.05);
};
