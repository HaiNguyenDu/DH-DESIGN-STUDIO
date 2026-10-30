export type Rgb = [number, number, number];

export interface Rgba {
  /** Ba kênh 0 đến 255. */
  rgb: Rgb;
  /** 0 đến 1. */
  alpha: number;
}

export const WHITE: Rgba = { rgb: [255, 255, 255], alpha: 1 };

const NUMBER = String.raw`[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?`;
const RGB_FUNCTION = new RegExp(String.raw`^rgba?\(\s*(${NUMBER})(%?)[\s,]+(${NUMBER})(%?)[\s,]+(${NUMBER})(%?)(?:\s*[,/]\s*(${NUMBER})(%?))?\s*\)$`, 'i');
const SRGB_FUNCTION = new RegExp(String.raw`^color\(\s*srgb\s+(${NUMBER})\s+(${NUMBER})\s+(${NUMBER})(?:\s*/\s*(${NUMBER})(%?))?\s*\)$`, 'i');

const byte = (value: number) => Math.min(255, Math.max(0, Math.round(value)));

/** Đọc màu ở dạng `getComputedStyle` trả về (`rgb()`, `rgba()`, `color(srgb …)`). Dạng khác thì `undefined`. */
export function parseComputedColor(value: string): Rgba | undefined {
  const text = value.trim();
  if (text === 'transparent') return { rgb: [0, 0, 0], alpha: 0 };
  const rgb = RGB_FUNCTION.exec(text);
  if (rgb) {
    const channel = (number: string | undefined, percent: string | undefined) => byte(percent ? (Number(number) / 100) * 255 : Number(number));
    const alpha = rgb[7] === undefined ? 1 : rgb[8] ? Number(rgb[7]) / 100 : Number(rgb[7]);
    return { rgb: [channel(rgb[1], rgb[2]), channel(rgb[3], rgb[4]), channel(rgb[5], rgb[6])], alpha: Math.min(1, Math.max(0, alpha)) };
  }
  const srgb = SRGB_FUNCTION.exec(text);
  if (srgb) {
    const alpha = srgb[4] === undefined ? 1 : srgb[5] ? Number(srgb[4]) / 100 : Number(srgb[4]);
    return { rgb: [byte(Number(srgb[1]) * 255), byte(Number(srgb[2]) * 255), byte(Number(srgb[3]) * 255)], alpha: Math.min(1, Math.max(0, alpha)) };
  }
  return undefined;
}

const byteHex = (value: number) => value.toString(16).padStart(2, '0').toUpperCase();

export const rgbHex = ([r, g, b]: Rgb) => `#${byteHex(r)}${byteHex(g)}${byteHex(b)}`;

/** Trộn source-over trên giá trị sRGB mã hoá gamma, làm tròn về 8 bit như trình duyệt: co = αs·Cs + (1 − αs)·Cb. Backdrop đặc thì kết quả đặc. */
export const over = (source: Rgba, backdrop: Rgba): Rgba => {
  const alpha = source.alpha + backdrop.alpha * (1 - source.alpha);
  if (alpha === 0) return { rgb: [0, 0, 0], alpha: 0 };
  const mixed = source.rgb.map((channel, index) => Math.round((source.alpha * channel + backdrop.alpha * (1 - source.alpha) * (backdrop.rgb[index] ?? 0)) / alpha));
  return { rgb: mixed as Rgb, alpha };
};

const linearize = (channel: number) => {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** Độ chói tương đối theo WCAG 2.2. */
export const relativeLuminance = ([r, g, b]: Rgb) => 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);

/** Tỉ lệ tương phản WCAG 2.2, chưa làm tròn. */
export const contrastRatio = (a: Rgb, b: Rgb) => {
  const [lighter, darker] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return ((lighter ?? 0) + 0.05) / ((darker ?? 0) + 0.05);
};

/** Làm tròn xuống 2 chữ số để so với ngưỡng: 4.499 hiện là 4.49, không được thành 4.50 rồi đạt. */
export const floorRatio = (ratio: number) => Math.floor(ratio * 100) / 100;

export interface PaintLayer {
  /** `background-color` tính được của một tổ tiên (hoặc chính phần tử). */
  bg: string;
  /** Tích `opacity` từ gốc tới lớp này. */
  opacity: number;
}

/** Nền phẳng: trộn lần lượt các lớp từ ngoài vào trong lên nền trắng của canvas. */
export function flatBackdrop(layers: readonly PaintLayer[]): Rgba {
  let backdrop = WHITE;
  for (const layer of layers) {
    const bg = parseComputedColor(layer.bg);
    if (!bg || bg.alpha === 0) continue;
    backdrop = over({ rgb: bg.rgb, alpha: bg.alpha * layer.opacity }, backdrop);
  }
  return backdrop;
}
