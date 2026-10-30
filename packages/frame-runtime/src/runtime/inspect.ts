import { normalizeText } from '@studio/contract/anchor';
import type { AnchorRect } from '@studio/contract/anchor';
import type { NodeBox, NodeInfo, NodeStyle } from '@studio/contract/runtime-messages';
import { toHex } from './color.js';
import { COLOR_PROPS } from './tokens.js';
import type { TokenTable } from './tokens.js';

/** Cùng giới hạn chữ với bản đồ node của renderer. */
const TEXT_MAX = 200;

const STYLE_PROPS = [
  'display', 'flex-direction', 'justify-content', 'align-items', 'gap',
  'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'background-color', 'border-top-color', 'border-top-width', 'border-top-style', 'border-radius', 'box-shadow',
  'color', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing',
];

/** Phần tử gần nhất (kể cả chính nó) có `data-node`. */
export const nodeOf = (target: EventTarget | null): Element | null => (target instanceof Element ? target.closest('[data-node]') : null);

export const findNode = (id: string): Element | null => document.querySelector(`[data-node="${CSS.escape(id)}"]`);

const rectOf = (element: Element): AnchorRect => {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x, y, width, height };
};

export const boxOf = (element: Element): NodeBox => ({ node: element.getAttribute('data-node') ?? '', rect: rectOf(element) });

/** Chữ đã gộp khoảng trắng, cắt ≤ 200 ký tự và không cắt giữa cặp surrogate. */
export const textOf = (element: Element): string => normalizeText(element.textContent ?? '').slice(0, TEXT_MAX).replace(/[\uD800-\uDBFF]$/, '');

function styleOf(element: Element, table: TokenTable): NodeStyle {
  const computed = getComputedStyle(element);
  const style: NodeStyle = { values: {}, tokens: {} };
  for (const prop of STYLE_PROPS) {
    const raw = computed.getPropertyValue(prop);
    const value = COLOR_PROPS.has(prop) ? (toHex(raw) ?? raw) : raw;
    style.values[prop] = value;
    const token = table.find(prop, value);
    if (token) style.tokens[prop] = token;
  }
  return style;
}

export function infoOf(element: Element, table: TokenTable): NodeInfo {
  const info: NodeInfo = { ...boxOf(element), tag: element.tagName.toLowerCase(), text: textOf(element), style: styleOf(element, table) };
  const role = element.getAttribute('data-role');
  const nav = element.getAttribute('data-nav');
  if (role) info.role = role;
  if (nav) info.nav = nav;
  return info;
}

/** Các `data-node` con trực tiếp của `scope` trong cây node (bỏ qua phần tử trung gian không có `data-node`); `null` là gốc tài liệu. */
const childNodes = (scope: Element | null): Element[] =>
  Array.from((scope ?? document).querySelectorAll('[data-node]')).filter((child) => child.parentElement?.closest('[data-node]') === scope);

/** Node liên quan trong cây `data-node`; `null` khi không có (gốc không có cha, lá không có con, đầu/cuối hàng anh em). */
export function relativeOf(from: Element, direction: 'parent' | 'child' | 'prev' | 'next'): Element | null {
  const parent = from.parentElement?.closest('[data-node]') ?? null;
  if (direction === 'parent') return parent;
  if (direction === 'child') return childNodes(from)[0] ?? null;
  const siblings = childNodes(parent);
  return siblings[siblings.indexOf(from) + (direction === 'next' ? 1 : -1)] ?? null;
}
