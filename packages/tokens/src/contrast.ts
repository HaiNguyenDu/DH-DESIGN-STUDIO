import { TokensContrastSchema, type ContrastPair, type TokenBundle, type TokensContrast } from '@studio/contract';
import { compositeOver, contrastRatio, rgbHex, rgbaHex, toRgba, type Rgba } from './color.js';
import { TokenBuildError, type TokenIssue } from './errors.js';
import type { ResolvedTheme } from './resolve.js';

type ThemeName = TokenBundle['themes'][number];

const THRESHOLDS = { text: 4.5, 'large-text': 3, ui: 3 } as const;
const CANVAS = 'color.bg.canvas';

const pathOf = (alias: string) => alias.slice(1, -1);

/** Tương phản của các cặp `studio.pairs`, tính riêng từng theme: nền trong suốt trộn lên canvas, rồi chữ trộn lên nền đặc. */
export function buildContrast(themes: readonly ThemeName[], resolved: Record<ThemeName, ResolvedTheme>, pairs: readonly ContrastPair[]): TokensContrast {
  const issues: TokenIssue[] = [];
  const result: TokensContrast['themes'] = {};

  for (const theme of themes) {
    const tokens = resolved[theme];
    const colorOf = (path: string, issuePath: PropertyKey[]): Rgba | undefined => {
      const token = tokens.get(path);
      if (token?.type === 'color') return toRgba(token.value);
      issues.push({ path: issuePath, message: token ? `${path} không phải token color` : `${path} không resolve được ở theme ${theme}` });
      return undefined;
    };

    const canvasToken = tokens.get(CANVAS);
    const canvas = canvasToken?.type === 'color' ? toRgba(canvasToken.value) : undefined;
    if (canvas && canvas.alpha !== 1) issues.push({ path: [theme, ...CANVAS.split('.')], message: `${CANVAS} phải đặc (alpha bằng 1)` });

    result[theme] = pairs.flatMap((pair, index) => {
      const fgPath = pathOf(pair.fg);
      const bgPath = pathOf(pair.bg);
      const fg = colorOf(fgPath, [theme, 'studio.pairs', index, 'fg']);
      const bg = colorOf(bgPath, [theme, 'studio.pairs', index, 'bg']);
      if (!fg || !bg) return [];
      if (bg.alpha !== 1 && !canvas) {
        issues.push({ path: [theme, 'studio.pairs', index, 'bg'], message: `${bgPath} có alpha nhỏ hơn 1 nhưng không có ${CANVAS} để trộn` });
        return [];
      }
      const compositedBg = bg.alpha === 1 ? bg : compositeOver(bg, canvas as Rgba);
      const compositedFg = fg.alpha === 1 ? fg : compositeOver(fg, compositedBg);
      const ratio = contrastRatio(compositedFg.rgb, compositedBg.rgb);
      const threshold = THRESHOLDS[pair.kind];
      return [
        {
          fg: fgPath,
          bg: bgPath,
          kind: pair.kind,
          fgHex: rgbaHex(fg),
          bgHex: rgbaHex(bg),
          compositedBg: rgbHex(compositedBg.rgb),
          compositedFg: rgbHex(compositedFg.rgb),
          ratio,
          threshold,
          pass: ratio >= threshold,
        },
      ];
    });
  }

  if (issues.length > 0) throw new TokenBuildError(issues);
  return TokensContrastSchema.parse({ schemaVersion: 1, themes: result });
}
