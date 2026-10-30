import type { TokenBundle } from '@studio/contract';
import { cssColor, toRgba } from './color.js';
import { TokenBuildError, type TokenIssue } from './errors.js';
import type { ResolvedTheme, ResolvedToken } from './resolve.js';

type ThemeName = TokenBundle['themes'][number];

const SEGMENT = /^[A-Za-z0-9_-]+$/;
const GENERIC_FAMILIES = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded']);

const px = (dimension: { value: number }) => `${dimension.value}px`;

const fontFamily = (name: string) => (SEGMENT.test(name) || GENERIC_FAMILIES.has(name) ? name : `"${name.replaceAll('"', '\\"')}"`);

/** Một token thành một hay nhiều biến CSS (typography tách theo trường). Giá trị đã resolve. */
function cssVariables(token: ResolvedToken): [string, string][] {
  const name = `--${token.path.split('.').join('-')}`;
  switch (token.type) {
    case 'color':
      return [[name, cssColor(toRgba(token.value))]];
    case 'dimension':
      return [[name, px(token.value)]];
    case 'shadow':
      return [
        [
          name,
          token.value.length === 0
            ? 'none'
            : token.value
                .map((layer) => [layer.inset ? 'inset' : '', px(layer.offsetX), px(layer.offsetY), px(layer.blur), px(layer.spread), cssColor(toRgba(layer.color))].filter(Boolean).join(' '))
                .join(', '),
        ],
      ];
    case 'typography': {
      const families = Array.isArray(token.value.fontFamily) ? token.value.fontFamily : [token.value.fontFamily];
      return [
        [`${name}-font-family`, families.map(fontFamily).join(', ')],
        [`${name}-font-size`, px(token.value.fontSize)],
        [`${name}-font-weight`, String(token.value.fontWeight)],
        [`${name}-letter-spacing`, px(token.value.letterSpacing)],
        [`${name}-line-height`, String(token.value.lineHeight)],
      ];
    }
  }
}

function themeVariables(theme: ThemeName, resolved: ResolvedTheme, issues: TokenIssue[]) {
  const variables = new Map<string, { value: string; path: string }>();
  for (const token of resolved.values()) {
    const segments = token.path.split('.');
    if (!segments.every((segment) => SEGMENT.test(segment))) {
      issues.push({ path: [theme, ...segments], message: 'Tên token chỉ gồm A-Z a-z 0-9 _ - để thành tên biến CSS' });
      continue;
    }
    for (const [name, value] of cssVariables(token)) {
      const existing = variables.get(name);
      if (existing) issues.push({ path: [theme, ...segments], message: `Trùng tên biến ${name} với token ${existing.path}` });
      else variables.set(name, { value, path: token.path });
    }
  }
  return variables;
}

const block = (selector: string, variables: [string, string][]) =>
  variables.length === 0 ? '' : `${selector} {\n${variables.map(([name, value]) => `  ${name}: ${value};`).join('\n')}\n}\n`;

/**
 * Biến giống nhau ở mọi theme vào `:root`, biến khác nhau vào `:root[data-theme="<theme>"]`.
 * Không có var() trỏ chéo: mọi giá trị đã resolve.
 */
export function renderTokensCss(themes: readonly ThemeName[], resolved: Record<ThemeName, ResolvedTheme>): string {
  const issues: TokenIssue[] = [];
  const perTheme = themes.map((theme) => [theme, themeVariables(theme, resolved[theme], issues)] as const);
  if (issues.length > 0) throw new TokenBuildError(issues);

  const [first] = perTheme;
  const shared: [string, string][] = [];
  const differing = new Map<ThemeName, [string, string][]>(themes.map((theme) => [theme, []]));
  for (const [name, { value }] of first?.[1] ?? []) {
    const sameEverywhere = perTheme.every(([, variables]) => variables.get(name)?.value === value);
    if (sameEverywhere) shared.push([name, value]);
    else {
      for (const [theme, variables] of perTheme) differing.get(theme)?.push([name, variables.get(name)?.value ?? '']);
    }
  }

  const blocks = [block(':root', shared), ...themes.map((theme) => block(`:root[data-theme="${theme}"]`, differing.get(theme) ?? []))];
  return `/* SINH RA từ tokens/ bằng studio tokens build. Không sửa tay. */\n${blocks.filter(Boolean).join('\n')}`;
}
