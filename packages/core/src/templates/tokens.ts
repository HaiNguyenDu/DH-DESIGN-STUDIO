import { themeFilePath, TOKEN_FILE_PATH, type Themes } from '@studio/contract';

type Theme = Themes[number];

const color = (hex: string) => {
  const components = [1, 3, 5].map((start) => Number((Number.parseInt(hex.slice(start, start + 2), 16) / 255).toFixed(4)));
  return { $type: 'color', $value: { colorSpace: 'srgb', components, hex: hex.toUpperCase() } };
};
const alias = (path: string) => ({ $type: 'color', $value: `{${path}}` });
const dimension = (value: number) => ({ $type: 'dimension', $value: { value, unit: 'px' } });
const shadow = (offsetY: number, blur: number, alpha: number) => ({
  $type: 'shadow',
  $value: [
    {
      color: { colorSpace: 'srgb', components: [0.1216, 0.1137, 0.102], alpha, hex: '#1F1D1A' },
      offsetX: { value: 0, unit: 'px' },
      offsetY: { value: offsetY, unit: 'px' },
      blur: { value: blur, unit: 'px' },
      spread: { value: 0, unit: 'px' },
    },
  ],
});
const typography = (fontSize: number, fontWeight: number, lineHeight: number, family = 'system-ui') => ({
  $type: 'typography',
  $value: { fontFamily: [family, 'sans-serif'], fontSize: { value: fontSize, unit: 'px' }, fontWeight, letterSpacing: { value: 0, unit: 'px' }, lineHeight },
});

const CONTRACT = { 'studio.contract': { schemaVersion: 1 } };

const PRIMITIVES = {
  neutral: { 0: '#FFFFFF', 100: '#F6F4F0', 200: '#EAE6E0', 300: '#D6D0C7', 400: '#A8A196', 500: '#7A7367', 600: '#5C564C', 800: '#2A2622', 900: '#1F1D1A', 950: '#141311' },
  orange: { 100: '#FFEDE0', 200: '#FAD0B4', 400: '#F58A4A', 500: '#E4642B', 600: '#C2410C', 700: '#9A330A', 900: '#3B1A0B' },
  green: { 100: '#DDF3E4', 400: '#5CC389', 700: '#1B6B3C', 900: '#123B24' },
  red: { 100: '#FBE0DC', 400: '#F28B7E', 700: '#A12118', 900: '#4A1511' },
} as const;

const SEMANTIC_COLORS: Record<Theme, Record<string, Record<string, string>>> = {
  light: {
    bg: { canvas: 'neutral.100', surface: 'neutral.0', subtle: 'neutral.200' },
    text: { primary: 'neutral.900', secondary: 'neutral.600', 'on-accent': 'neutral.0' },
    border: { default: 'neutral.300', strong: 'neutral.500' },
    accent: { default: 'orange.600', pressed: 'orange.700', soft: 'orange.100', text: 'orange.700' },
    success: { fill: 'green.700', icon: 'green.700', subtle: 'green.100', text: 'green.700' },
    error: { fill: 'red.700', icon: 'red.700', subtle: 'red.100', text: 'red.700' },
  },
  dark: {
    bg: { canvas: 'neutral.950', surface: 'neutral.900', subtle: 'neutral.800' },
    text: { primary: 'neutral.100', secondary: 'neutral.400', 'on-accent': 'neutral.950' },
    border: { default: 'neutral.800', strong: 'neutral.500' },
    accent: { default: 'orange.400', pressed: 'orange.500', soft: 'orange.900', text: 'orange.200' },
    success: { fill: 'green.400', icon: 'green.400', subtle: 'green.900', text: 'green.400' },
    error: { fill: 'red.400', icon: 'red.400', subtle: 'red.900', text: 'red.400' },
  },
};

const PAIRS = [
  ['text.primary', 'bg.canvas', 'text'],
  ['text.primary', 'bg.surface', 'text'],
  ['text.secondary', 'bg.canvas', 'text'],
  ['text.secondary', 'bg.surface', 'text'],
  ['text.on-accent', 'accent.default', 'text'],
  ['accent.text', 'accent.soft', 'text'],
  ['accent.text', 'bg.surface', 'text'],
  ['success.text', 'success.subtle', 'text'],
  ['error.text', 'error.subtle', 'text'],
  ['border.strong', 'bg.surface', 'ui'],
  ['accent.default', 'bg.surface', 'ui'],
] as const;

const mapValues = <T, U>(record: Record<string, T>, map: (value: T) => U) => Object.fromEntries(Object.entries(record).map(([key, value]) => [key, map(value)]));

const baseTokens = () => ({
  color: mapValues(PRIMITIVES, (scale) => mapValues(scale, color)),
  space: Object.fromEntries([4, 8, 12, 16, 20, 24, 32, 40].map((value) => [String(value), dimension(value)])),
  radius: { sm: dimension(8), md: dimension(16), lg: dimension(24), full: dimension(999) },
  shadow: { card: shadow(2, 8, 0.12), sheet: shadow(-4, 16, 0.16) },
  type: {
    'title-lg': typography(24, 600, 1.3333),
    'title-sm': typography(18, 600, 1.3333),
    body: typography(16, 400, 1.5),
    caption: typography(13, 400, 1.4),
    'label-mono': typography(14, 500, 1.4, 'ui-monospace'),
  },
  $extensions: {
    ...CONTRACT,
    'studio.pairs': PAIRS.map(([fg, bg, kind]) => ({ fg: `{color.${fg}}`, bg: `{color.${bg}}`, kind })),
  },
});

const themeTokens = (theme: Theme) => ({
  color: mapValues(SEMANTIC_COLORS[theme], (group) => mapValues(group, (path) => alias(`color.${path}`))),
  $extensions: CONTRACT,
});

const resolverFor = (themes: Themes) => {
  const header = { $schema: 'https://www.designtokens.org/schemas/2025.10/resolver.json', version: '2025.10' };
  const base = { sources: [{ $ref: TOKEN_FILE_PATH }] };
  const extensions = { $extensions: CONTRACT };
  if (themes.length === 1) {
    return {
      ...header,
      sets: { base, theme: { sources: [{ $ref: themeFilePath(themes[0]) }] } },
      resolutionOrder: [{ $ref: '#/sets/base' }, { $ref: '#/sets/theme' }],
      ...extensions,
    };
  }
  return {
    ...header,
    sets: { base },
    modifiers: { theme: { default: 'light', contexts: Object.fromEntries(themes.map((theme) => [theme, [{ $ref: themeFilePath(theme) }]])) } },
    resolutionOrder: [{ $ref: '#/sets/base' }, { $ref: '#/modifiers/theme' }],
    ...extensions,
  };
};

export interface TokenSourceFile {
  /** Đường dẫn tương đối so với thư mục project. */
  path: string;
  data: unknown;
}

/** Bộ token mẫu: resolver, tokens.json (primitives, space, radius, shadow, type) và một file mỗi theme. */
export function starterTokenFiles(themes: Themes): TokenSourceFile[] {
  return [
    { path: 'tokens/tokens.resolver.json', data: resolverFor(themes) },
    { path: `tokens/${TOKEN_FILE_PATH}`, data: baseTokens() },
    ...themes.map((theme) => ({ path: `tokens/${themeFilePath(theme)}`, data: themeTokens(theme) })),
  ];
}
