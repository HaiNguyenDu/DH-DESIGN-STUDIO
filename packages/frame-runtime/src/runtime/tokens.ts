import { toHex } from './color.js';

/** Thuộc tính màu: giá trị so khớp ở dạng hex (`toHex`), mọi thuộc tính khác so khớp theo giá trị tính được. */
export const COLOR_PROPS: ReadonlySet<string> = new Set(['background-color', 'color', 'border-top-color']);

/** Token không phải màu so khớp theo tên biến (quy ước của `studio tokens build`): tên → thuộc tính nó có thể là giá trị của. */
const VALUE_TOKENS: Array<[RegExp, string[]]> = [
  [/^--space-/, ['padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'gap']],
  [/^--radius-/, ['border-radius']],
  [/^--shadow-/, ['box-shadow']],
  [/-font-size$/, ['font-size']],
  [/-font-weight$/, ['font-weight']],
  [/-font-family$/, ['font-family']],
  [/-letter-spacing$/, ['letter-spacing']],
];

export interface TokenTable {
  /** Tên biến token có giá trị bằng `value` ở theme hiện tại (màu: hex; thuộc tính khác: giá trị tính được), hoặc `undefined`. */
  find(prop: string, value: string): string | undefined;
}

/** Tên mọi custom property khai báo trong stylesheet đã nạp; biến khai báo trong khối theo `data-theme` (ngữ nghĩa) xếp trước. */
function declaredProperties(): string[] {
  const themed = new Map<string, boolean>();
  const visit = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule) {
        for (let at = 0; at < rule.style.length; at++) {
          const name = rule.style.item(at);
          if (name.startsWith('--')) themed.set(name, themed.get(name) === true || rule.selectorText.includes('data-theme'));
        }
      }
      if ('cssRules' in rule) visit(rule.cssRules as CSSRuleList);
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      visit(sheet.cssRules);
    } catch {
      // stylesheet khác origin: không đọc được luật
    }
  }
  const names = Array.from(themed.keys());
  return [...names.filter((name) => themed.get(name)), ...names.filter((name) => !themed.get(name))];
}

/** Dựng bảng giá trị → tên biến từ giá trị tính được của các custom property ở theme hiện tại của `<html>`. */
export function buildTokenTable(): TokenTable {
  const colors = new Map<string, string>();
  const values = new Map<string, Map<string, string>>();
  const probe = document.createElement('div');
  probe.style.display = 'none';
  document.documentElement.append(probe);
  const root = getComputedStyle(document.documentElement);
  const style = getComputedStyle(probe);

  const colorOf = (raw: string) => {
    const hex = toHex(raw);
    if (hex) return hex;
    probe.style.color = '';
    probe.style.color = raw;
    return probe.style.color ? toHex(style.color) : null;
  };

  for (const name of declaredProperties()) {
    const raw = root.getPropertyValue(name).trim();
    if (!raw) continue;
    const color = colorOf(raw);
    if (color) {
      if (!colors.has(color)) colors.set(color, name);
      continue;
    }
    for (const [pattern, props] of VALUE_TOKENS) {
      if (!pattern.test(name)) continue;
      for (const prop of props) {
        probe.style.setProperty(prop, raw);
        if (probe.style.getPropertyValue(prop)) {
          const byValue = values.get(prop) ?? new Map<string, string>();
          const computed = style.getPropertyValue(prop);
          if (!byValue.has(computed)) byValue.set(computed, name);
          values.set(prop, byValue);
        }
        probe.style.removeProperty(prop);
      }
    }
  }
  probe.remove();

  return { find: (prop, value) => (COLOR_PROPS.has(prop) ? colors.get(value) : values.get(prop)?.get(value)) };
}
