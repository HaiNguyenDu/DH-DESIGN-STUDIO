import { PNG } from 'pngjs';
import type { Page } from 'playwright';
import { contrastRatio, over, type Rgb, type Rgba } from './color.js';
import type { CheckContext, Rect } from './types.js';

// Ẩn chữ nhưng giữ nguyên bố cục. `color` không đổi để viền `currentColor` còn nguyên.
const HIDE_TEXT_CSS = `*, *::before, *::after {
  -webkit-text-fill-color: transparent !important;
  -webkit-text-stroke: 0 !important;
  text-shadow: none !important;
  text-decoration-color: transparent !important;
  caret-color: transparent !important;
}`;

/** Ảnh chụp frame đã ẩn chữ, để đọc màu nền thật sau ảnh, gradient, bóng và phần tử chồng nhau. */
export class FrameShot {
  readonly #png: PNG;
  /** Số điểm ảnh của ảnh trên mỗi px CSS. */
  readonly scale: number;

  constructor(png: PNG, scale: number) {
    this.#png = png;
    this.scale = scale;
  }

  static async capture(page: Page, frame: Rect): Promise<FrameShot> {
    await page.evaluate((css) => {
      const style = document.createElement('style');
      style.setAttribute('data-studio-checks', 'hide-text');
      style.textContent = css;
      document.head.appendChild(style);
    }, HIDE_TEXT_CSS);
    try {
      const buffer = await page.screenshot({ type: 'png', clip: frame, caret: 'hide' });
      const png = PNG.sync.read(buffer);
      return new FrameShot(png, png.width / frame.width);
    } finally {
      await page.evaluate(() => document.querySelectorAll('style[data-studio-checks="hide-text"]').forEach((style) => style.remove()));
    }
  }

  /** Điểm ảnh của một hộp (px CSS), có thể co lại `inset` px mỗi cạnh, đã kẹp vào ảnh. `out` làm tròn ra ngoài thay vì vào trong. */
  #pixelBox(rect: Rect, inset: number, out = false) {
    const [near, far] = out ? [Math.floor, Math.ceil] : [Math.ceil, Math.floor];
    return {
      left: Math.max(0, near((rect.x + inset) * this.scale)),
      top: Math.max(0, near((rect.y + inset) * this.scale)),
      right: Math.min(this.#png.width, far((rect.x + rect.width - inset) * this.scale)),
      bottom: Math.min(this.#png.height, far((rect.y + rect.height - inset) * this.scale)),
    };
  }

  /** Narrows a pixel box to `clip` (CSS px) when given. */
  #within(box: { left: number; top: number; right: number; bottom: number }, clip: Rect | undefined) {
    if (!clip) return box;
    const limit = this.#pixelBox(clip, 0);
    return { left: Math.max(box.left, limit.left), top: Math.max(box.top, limit.top), right: Math.min(box.right, limit.right), bottom: Math.min(box.bottom, limit.bottom) };
  }

  #at(x: number, y: number): Rgb {
    const index = (y * this.#png.width + x) * 4;
    const data = this.#png.data;
    // Ảnh chụp trang luôn đặc; alpha còn lại (nếu có) coi như đặc.
    return [data[index] ?? 0, data[index + 1] ?? 0, data[index + 2] ?? 0];
  }

  /** Số điểm ảnh có màu cách một trong `targets` không quá `tolerance` (khoảng cách Euclid trong RGB), trên tổng số điểm ảnh. */
  countNear(targets: readonly Rgb[], tolerance: number): { matched: number; total: number } {
    const limit = tolerance * tolerance;
    const data = this.#png.data;
    let matched = 0;
    for (let index = 0; index < data.length; index += 4) {
      const r = data[index] ?? 0;
      const g = data[index + 1] ?? 0;
      const b = data[index + 2] ?? 0;
      if (targets.some((target) => (r - target[0]) ** 2 + (g - target[1]) ** 2 + (b - target[2]) ** 2 <= limit)) matched += 1;
    }
    return { matched, total: this.#png.width * this.#png.height };
  }

  /**
   * Mọi màu khác nhau trong các hộp (đã co `inset` px mỗi cạnh). Rỗng nếu hộp nằm ngoài ảnh.
   * With `clip`, only pixels inside it are sampled.
   */
  colorsIn(rects: readonly Rect[], inset: number, clip?: Rect): Rgb[] {
    const seen = new Map<number, Rgb>();
    for (const rect of rects) {
      const { left, top, right, bottom } = this.#within(this.#pixelBox(rect, inset), clip);
      for (let y = top; y < bottom; y += 1) {
        for (let x = left; x < right; x += 1) {
          const color = this.#at(x, y);
          seen.set(((color[0] << 16) | (color[1] << 8)) + color[2], color);
        }
      }
    }
    return [...seen.values()];
  }

  /**
   * Mọi màu khác nhau ở vòng từ `inner` tới `outer` px bên ngoài hộp (hộp mở rộng `inner - 1` px vẫn bị loại).
   * With `clip`, only pixels inside it are sampled.
   */
  ringColors(rect: Rect, inner: number, outer: number, clip?: Rect): Rgb[] {
    const grow = (by: number): Rect => ({ x: rect.x - by, y: rect.y - by, width: rect.width + by * 2, height: rect.height + by * 2 });
    const hole = this.#pixelBox(grow(inner - 1), 0, true);
    const box = this.#within(this.#pixelBox(grow(outer), 0), clip);
    const seen = new Map<number, Rgb>();
    for (let y = box.top; y < box.bottom; y += 1) {
      for (let x = box.left; x < box.right; x += 1) {
        if (x >= hole.left && x < hole.right && y >= hole.top && y < hole.bottom) continue;
        const color = this.#at(x, y);
        seen.set(((color[0] << 16) | (color[1] << 8)) + color[2], color);
      }
    }
    return [...seen.values()];
  }
}

/** Ảnh chụp đã ẩn chữ của frame, chụp một lần cho mỗi lượt chạy rồi dùng chung giữa các luật. */
export const hiddenTextShot = (page: Page, ctx: CheckContext): Promise<FrameShot> => ctx.memo('shot:hidden-text', () => FrameShot.capture(page, ctx.frameRect));

/** Tương phản xấu nhất của màu `fg` (có alpha) trên mọi màu nền đã lấy mẫu. `undefined` khi không có mẫu nào. */
export function worstContrast(fg: Rgba, backdrops: readonly Rgb[]): number | undefined {
  let worst: number | undefined;
  for (const backdrop of backdrops) {
    const mixed = fg.alpha === 1 ? fg.rgb : over(fg, { rgb: backdrop, alpha: 1 }).rgb;
    const ratio = contrastRatio(mixed, backdrop);
    if (worst === undefined || ratio < worst) worst = ratio;
  }
  return worst;
}
