import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type Theme = 'light' | 'dark';
const tokens = JSON.parse(readFileSync(new URL('../styles/studio-tokens.json', import.meta.url), 'utf8')) as { color: Record<string, { $value: Record<Theme, string> }> };
const css = readFileSync(new URL('../styles/comments.css', import.meta.url), 'utf8');

const color = (name: string, theme: Theme) => tokens.color[name]!.$value[theme];
const channels = (hex: string) => [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));
const linear = (value: number) => ((value / 255) <= 0.03928 ? value / 255 / 12.92 : (((value / 255) + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string) => {
  const [r = 0, g = 0, b = 0] = channels(hex).map(linear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
/** `color-mix(in srgb, a 50%, b)`. */
const mix50 = (a: string, b: string) => `#${channels(a).map((value, index) => Math.round((value + (channels(b)[index] ?? 0)) / 2).toString(16).padStart(2, '0')).join('')}`;

describe('ghim Đã đóng (C6)', () => {
  const rule = /\.pin--closed\{([^}]*)\}/.exec(css)?.[1] ?? '';

  it('CSS chỉ pha nền với panel, chữ số và viền dùng màu chữ, không giảm opacity', () => {
    expect(rule).toContain('background:color-mix(in srgb,var(--color-pin) 50%,var(--color-panel))');
    expect(rule).toContain('color:var(--color-text)');
    expect(rule).toContain('border-color:var(--color-text)');
    expect(rule).not.toContain('opacity');
  });

  for (const theme of ['light', 'dark'] as const) {
    it(`chữ số và viền đạt 4.5:1 trên nền đã pha, theme ${theme}`, () => {
      const background = mix50(color('pin', theme), color('panel', theme));
      expect(ratio(color('text', theme), background)).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('ghim Mở vẫn đạt 4.5:1 giữa chữ số và nền ghim', () => {
    for (const theme of ['light', 'dark'] as const) expect(ratio(color('on-pin', theme), color('pin', theme))).toBeGreaterThanOrEqual(4.5);
  });
});
