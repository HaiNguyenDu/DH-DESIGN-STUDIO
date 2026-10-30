import { generate, parse, walk, type CssNode } from 'css-tree';
import type { ThemeName, TokenSet } from './types.js';

const ROOT_SELECTOR = /^:root(?:\[data-theme=["']?(light|dark)["']?\])?$/;

/** Đọc `system/tokens.css` (docs/03 mục 7): biến ở `:root` dùng chung, biến ở `:root[data-theme]` thắng khi trùng tên. */
export function resolveTokens(css: string, theme: ThemeName): TokenSet {
  const shared = new Map<string, string>();
  const themed = new Map<string, string>();
  walk(parse(css), {
    visit: 'Rule',
    enter(rule) {
      const match = ROOT_SELECTOR.exec(generate(rule.prelude).replace(/\s+/g, ''));
      if (!match) return;
      const target = match[1] === undefined ? shared : match[1] === theme ? themed : undefined;
      if (!target) return;
      for (const declaration of rule.block.children) {
        if (declaration.type === 'Declaration' && declaration.property.startsWith('--')) target.set(declaration.property, generate(declaration.value as CssNode).trim());
      }
    },
  });
  return { theme, vars: new Map([...shared, ...themed]) };
}
