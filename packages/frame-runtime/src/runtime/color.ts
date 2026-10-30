const channel = (value: number) => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, '0').toUpperCase();

const number = (part: string, scale: number) => (part.endsWith('%') ? (parseFloat(part) * scale) / 100 : parseFloat(part));

/** Chuẩn hoá màu CSS (hex 3/4/6/8 chữ số, `rgb()` / `rgba()`) về `#RRGGBB`, thêm `AA` khi alpha < 1. Dạng khác trả `null`. */
export function toHex(value: string): string | null {
  const text = value.trim().toLowerCase();
  let rgba: number[] | null = null;
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(text)?.[1];
  if (hex) {
    const full = hex.length <= 4 ? Array.from(hex, (digit) => digit + digit).join('') : hex;
    const [red = 0, green = 0, blue = 0, alpha = 255] = (full.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
    rgba = [red, green, blue, alpha / 255];
  } else {
    const parts = /^rgba?\(([^)]*)\)$/.exec(text)?.[1]?.split(/[\s,/]+/).filter(Boolean);
    if (parts && (parts.length === 3 || parts.length === 4)) {
      rgba = parts.map((part, index) => (index === 3 ? number(part, 1) : number(part, 255)));
    }
  }
  if (!rgba || rgba.length < 3 || rgba.some(Number.isNaN)) return null;
  const [red = 0, green = 0, blue = 0, alpha = 1] = rgba;
  return `#${channel(red)}${channel(green)}${channel(blue)}${alpha < 1 ? channel(alpha * 255) : ''}`;
}
