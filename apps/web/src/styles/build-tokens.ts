/**
 * Sinh `tokens.css` của Studio từ `studio-tokens.json` (spec token của mockup, DTCG).
 * Màu theo từng theme của Studio nằm trong `:root[data-studio-theme="light"|"dark"]`; phần còn lại dùng chung ở `:root`.
 * Theme của Studio tách khỏi theme của app được thiết kế: app thật chạy trong iframe với `tokens.css` riêng của project.
 */
export type Theme = 'light' | 'dark';

interface Token<T> {
  $type: string;
  $value: T;
}

export interface StudioTokens {
  color: Record<string, Token<Record<Theme, string>>>;
  fontFamily: Token<string>;
  fontFamilyMono: Token<string>;
  typography: Record<string, Token<{ fontSize: string; lineHeight: string; fontWeight: number }>>;
  spacing: Record<string, Token<string>>;
  radius: Record<string, Token<string>>;
  shadow: Record<string, Token<string>>;
  blur: Record<string, Token<string>>;
  glass: { alpha: Token<number>; saturate: Token<number> };
  motion: {
    duration: Record<string, Token<string>>;
    delay: Record<string, Token<string>>;
    easing: Record<string, Token<[number, number, number, number]>>;
  };
}

export const THEMES: readonly Theme[] = ['light', 'dark'];

const decl = (name: string, value: string | number) => `  --${name}: ${value};`;

const shared = (tokens: StudioTokens): string[] => [
  decl('font-family', tokens.fontFamily.$value),
  decl('font-mono', tokens.fontFamilyMono.$value),
  ...Object.entries(tokens.typography).flatMap(([name, { $value }]) => [
    decl(`text-${name}-size`, $value.fontSize),
    decl(`text-${name}-line`, $value.lineHeight),
    decl(`text-${name}-weight`, $value.fontWeight),
  ]),
  ...Object.entries(tokens.spacing).map(([name, { $value }]) => decl(`space-${name}`, $value)),
  ...Object.entries(tokens.radius).map(([name, { $value }]) => decl(`radius-${name}`, $value)),
  ...Object.entries(tokens.shadow).map(([name, { $value }]) => decl(`shadow-${name}`, $value)),
  ...Object.entries(tokens.blur).map(([name, { $value }]) => decl(`blur-${name}`, $value)),
  decl('glass-alpha', `${Math.round(tokens.glass.alpha.$value * 100)}%`),
  decl('glass-saturate', tokens.glass.saturate.$value),
  ...Object.entries(tokens.motion.duration).map(([name, { $value }]) => decl(`dur-${name}`, $value)),
  ...Object.entries(tokens.motion.delay).map(([name, { $value }]) => decl(`delay-${name}`, $value)),
  ...Object.entries(tokens.motion.easing).map(([name, { $value }]) => decl(`ease-${name}`, `cubic-bezier(${$value.join(',')})`)),
];

const colors = (tokens: StudioTokens, theme: Theme): string[] => [
  `  color-scheme: ${theme};`,
  ...Object.entries(tokens.color).map(([name, { $value }]) => decl(`color-${name}`, $value[theme])),
];

/**
 * Màu overlay Inspect (`--ov-*`) theo theme của frame đang xem, không theo theme Studio: overlay nằm trên frame,
 * nên frame sáng luôn dùng bản sáng của token và frame tối luôn dùng bản tối. Canvas đặt `data-app-theme` theo theme app đang xem.
 */
const OVERLAY_COLORS = { 'ov-accent': 'accent', 'ov-on-accent': 'on-status', 'ov-error': 'error', 'ov-on-error': 'on-status' } as const;

const overlayColors = (tokens: StudioTokens, theme: Theme): string[] =>
  Object.entries(OVERLAY_COLORS).map(([name, token]) => decl(name, (tokens.color[token] as Token<Record<Theme, string>>).$value[theme]));

/** Khi người dùng bật "giảm chuyển động", mọi thời lượng về 0 (components.css tắt animation/transition ở `.studio`). */
const reducedMotion = (tokens: StudioTokens): string[] => [
  '@media (prefers-reduced-motion: reduce) {',
  '  :root {',
  ...[...Object.keys(tokens.motion.duration).map((name) => `dur-${name}`), 'delay-tooltip'].map((name) => `  ${decl(name, '0ms')}`),
  '  }',
  '}',
];

export function buildStudioTokensCss(tokens: StudioTokens): string {
  const lines = [
    '/* Sinh từ studio-tokens.json bằng build-tokens.ts. Sửa token, không sửa file này (npm run tokens:build -w @studio/web). */',
    '',
    ':root {',
    ...shared(tokens),
    '}',
  ];
  for (const theme of THEMES) lines.push('', `:root[data-studio-theme="${theme}"] {`, ...colors(tokens, theme), '}');
  // Theme app không phải sáng hoặc tối dùng bản sáng (khối `:root`).
  lines.push('', ':root, [data-app-theme="light"] {', ...overlayColors(tokens, 'light'), '}');
  lines.push('', '[data-app-theme="dark"] {', ...overlayColors(tokens, 'dark'), '}');
  lines.push('', ...reducedMotion(tokens), '');
  return lines.join('\n');
}
