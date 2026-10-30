import type { Page } from 'playwright';
import type { PaintLayer } from '../color.js';
import { nodeIdOf, roundRect } from '../dom.js';
import type { CheckContext, Rect } from '../types.js';

// Các hàm ở đây đo DOM đã render một lần cho mỗi lượt chạy (qua `ctx.memo`), để nhiều luật dùng chung số đo.

export interface Located {
  /** `data-node` hợp lệ gần nhất. */
  node?: string;
  /** Hộp của phần tử mang `data-node` gần nhất, không có thì của chính phần tử. */
  rect: Rect;
  /** `tag.class` đầu tiên, để nói tới phần tử trong thông báo. */
  selector: string;
}

export interface TextProbe extends Located {
  kind: 'text' | 'icon';
  text: string;
  /** Hộp chữ từng dòng (chữ) hoặc hộp của icon. */
  boxes: Rect[];
  color: string;
  /** Tích `opacity` từ gốc tới phần tử. */
  opacity: number;
  fontSize: number;
  fontWeight: number;
  fontFamily: string;
  /** Các lớp nền có màu của tổ tiên, từ ngoài vào trong (gồm cả chính phần tử). */
  layers: PaintLayer[];
  /** Có ảnh, gradient hoặc phần tử khác nằm sau/đè lên chữ: màu nền không tính được từ computed style. */
  underlay: boolean;
  inStatusBar: boolean;
  /** Icon trang trí (`aria-hidden="true"` ở chính nó hoặc tổ tiên). */
  decorative: boolean;
  /** Area left visible by ancestors whose overflow is not visible (e.g. `.scroll`); `null` when the element is clipped away. */
  clip: Rect | null;
}

export interface ControlProbe extends Located {
  /** Màu viền (cạnh đầu tiên có viền nhìn thấy); `null` khi không có viền. */
  border: string | null;
  /** Các lớp nền có màu từ ngoài vào trong, lớp cuối là của chính control. */
  layers: PaintLayer[];
  /** Control có nền của riêng nó. */
  filled: boolean;
  box: Rect;
  /** Area left visible by ancestors whose overflow is not visible (e.g. `.scroll`); `null` when the element is clipped away. */
  clip: Rect | null;
}

export interface TapProbe extends Located {
  box: Rect;
  /** Area left visible by ancestors whose overflow is not visible (e.g. `.scroll`); `null` when the element is clipped away. */
  clip: Rect | null;
  iconOnly: boolean;
  ariaLabel: string;
}

export interface BoxProbe extends Located {
  /** Màu chữ, chỉ có khi phần tử trực tiếp chứa chữ hoặc là icon. */
  color: string | null;
  background: string | null;
  borders: string[];
  /** Trên, phải, dưới, trái. */
  padding: [number, number, number, number];
  /** Hàng, cột. */
  gap: [number, number];
  /** Bốn góc, mỗi góc là chuỗi computed (`8px`, `8px 16px`). */
  radius: string[];
  shadow: string;
}

/** `data-role` thuộc nhóm control (docs/05 mục 1.2, C-A11Y-02). */
export const CONTROL_ROLE = /^(?:Button|IconButton|Input|TextField|SearchField|Field|Select|Checkbox|Radio|Switch|Toggle|Slider|Chip|Tab|Segmented\w*|Stepper)(?:\/|$)/;

export const locate = (located: { node: string | null; rect: Rect; selector: string }): Located => {
  const node = nodeIdOf(located.node);
  return { ...(node ? { node } : {}), rect: roundRect(located.rect), selector: located.selector };
};

export function textProbes(page: Page, ctx: CheckContext): Promise<TextProbe[]> {
  return ctx.memo('probe:text', async () => {
    const raw = await page.evaluate(() => {
      type R = { x: number; y: number; width: number; height: number };
      const box = (rect: DOMRectReadOnly): R => ({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
      const describe = (element: Element) => `${element.tagName.toLowerCase()}${element.classList[0] ? `.${element.classList[0]}` : ''}`;
      const visible = (element: Element) => element.checkVisibility({ visibilityProperty: true, opacityProperty: true });

      const opacities = new Map<Element, number>();
      const opacityOf = (element: Element): number => {
        let value = opacities.get(element);
        if (value === undefined) {
          value = Number.parseFloat(getComputedStyle(element).opacity) * (element.parentElement ? opacityOf(element.parentElement) : 1);
          opacities.set(element, value);
        }
        return value;
      };
      const hasBackground = (style: CSSStyleDeclaration) => style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.backgroundColor !== 'transparent';
      // Area left visible by ancestors whose overflow is not visible (e.g. `.scroll`); null when nothing is left.
      const clipOf = (element: Element): R | null => {
        const root = document.documentElement;
        let [left, top, right, bottom] = [0, 0, root.scrollWidth, root.scrollHeight];
        for (let current = element.parentElement; current; current = current.parentElement) {
          const style = getComputedStyle(current);
          if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
          const clip = current.getBoundingClientRect();
          if (style.overflowX !== 'visible') [left, right] = [Math.max(left, clip.left), Math.min(right, clip.right)];
          if (style.overflowY !== 'visible') [top, bottom] = [Math.max(top, clip.top), Math.min(bottom, clip.bottom)];
        }
        return right > left && bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null;
      };

      // Mọi phần tử vẽ được thứ gì đó (ảnh, nền): chữ chồng lên chúng thì không đo bằng computed style được.
      const painters: { element: Element; rect: R }[] = [];
      for (const element of document.body.querySelectorAll('*')) {
        if (!visible(element)) continue;
        const style = getComputedStyle(element);
        const media = ['IMG', 'VIDEO', 'CANVAS', 'SVG', 'PICTURE'].includes(element.tagName.toUpperCase());
        if (media || style.backgroundImage !== 'none' || hasBackground(style)) painters.push({ element, rect: box(element.getBoundingClientRect()) });
      }
      const overlap = (a: R, b: R) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 1 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 1;

      const inspect = (element: Element, kind: 'text' | 'icon', boxes: R[], text: string) => {
        const style = getComputedStyle(element);
        const layers: { bg: string; opacity: number }[] = [];
        let underlay = false;
        for (let current: Element | null = element; current; current = current.parentElement) {
          const currentStyle = getComputedStyle(current);
          if (currentStyle.backgroundImage !== 'none') underlay = true;
          if (hasBackground(currentStyle)) layers.unshift({ bg: currentStyle.backgroundColor, opacity: opacityOf(current) });
        }
        if (!underlay) underlay = painters.some((painter) => !painter.element.contains(element) && boxes.some((textBox) => overlap(textBox, painter.rect)));
        const owner = element.closest('[data-node]') ?? element;
        return {
          kind,
          text,
          boxes,
          color: style.color,
          opacity: opacityOf(element),
          fontSize: Number.parseFloat(style.fontSize),
          fontWeight: Number.parseInt(style.fontWeight, 10),
          fontFamily: style.fontFamily,
          layers,
          underlay,
          inStatusBar: element.closest('.c-status-bar, [data-role="System/StatusBar"]') !== null,
          decorative: element.closest('[aria-hidden="true"]') !== null,
          clip: clipOf(element),
          located: { node: owner.getAttribute('data-node'), rect: box(owner.getBoundingClientRect()), selector: describe(element) },
        };
      };

      const probes: ReturnType<typeof inspect>[] = [];
      for (const element of document.body.querySelectorAll('*')) {
        if (element.closest('script, style, noscript, template') || !visible(element)) continue;
        if (element.matches('.icon')) {
          const rect = element.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) probes.push(inspect(element, 'icon', [box(rect)], (element.textContent ?? '').trim()));
          continue;
        }
        if (element.closest('.icon')) continue;
        const boxes: R[] = [];
        let text = '';
        for (const child of element.childNodes) {
          if (child.nodeType !== Node.TEXT_NODE || !(child.textContent ?? '').trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(child);
          for (const rect of range.getClientRects()) if (rect.width >= 1 && rect.height >= 1) boxes.push(box(rect));
          text += ` ${(child.textContent ?? '').replace(/\s+/g, ' ').trim()}`;
        }
        if (boxes.length > 0) probes.push(inspect(element, 'text', boxes, text.trim()));
      }
      return probes;
    });
    return raw.map(({ located, boxes, clip, ...probe }) => ({ ...probe, ...locate(located), boxes: boxes.map(roundRect), clip: clip && roundRect(clip) }));
  });
}

export function controlProbes(page: Page, ctx: CheckContext): Promise<ControlProbe[]> {
  return ctx.memo('probe:control', async () => {
    const raw = await page.evaluate((rolePattern) => {
      type R = { x: number; y: number; width: number; height: number };
      const roleOf = new RegExp(rolePattern);
      const box = (rect: DOMRectReadOnly): R => ({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
      const describe = (element: Element) => `${element.tagName.toLowerCase()}${element.classList[0] ? `.${element.classList[0]}` : ''}`;
      const opacities = new Map<Element, number>();
      const opacityOf = (element: Element): number => {
        let value = opacities.get(element);
        if (value === undefined) {
          value = Number.parseFloat(getComputedStyle(element).opacity) * (element.parentElement ? opacityOf(element.parentElement) : 1);
          opacities.set(element, value);
        }
        return value;
      };
      const isClear = (color: string) => color === 'rgba(0, 0, 0, 0)' || color === 'transparent';
      // Area left visible by ancestors whose overflow is not visible (e.g. `.scroll`); null when nothing is left.
      const clipOf = (element: Element): R | null => {
        const root = document.documentElement;
        let [left, top, right, bottom] = [0, 0, root.scrollWidth, root.scrollHeight];
        for (let current = element.parentElement; current; current = current.parentElement) {
          const style = getComputedStyle(current);
          if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
          const clip = current.getBoundingClientRect();
          if (style.overflowX !== 'visible') [left, right] = [Math.max(left, clip.left), Math.min(right, clip.right)];
          if (style.overflowY !== 'visible') [top, bottom] = [Math.max(top, clip.top), Math.min(bottom, clip.bottom)];
        }
        return right > left && bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null;
      };
      const result: { located: { node: string | null; rect: R; selector: string }; border: string | null; layers: { bg: string; opacity: number }[]; filled: boolean; box: R; clip: R | null }[] = [];
      for (const element of document.body.querySelectorAll('button, input, select, textarea, [role="button"], [data-role]')) {
        const role = element.getAttribute('data-role');
        const native = element.matches('button, input, select, textarea, [role="button"]');
        if (!native && !(role !== null && roleOf.test(role))) continue;
        if (!element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        const style = getComputedStyle(element);
        const sides = [
          [style.borderTopWidth, style.borderTopStyle, style.borderTopColor],
          [style.borderRightWidth, style.borderRightStyle, style.borderRightColor],
          [style.borderBottomWidth, style.borderBottomStyle, style.borderBottomColor],
          [style.borderLeftWidth, style.borderLeftStyle, style.borderLeftColor],
        ];
        const side = sides.find(([width, kind, color]) => Number.parseFloat(width ?? '0') > 0 && kind !== 'none' && kind !== 'hidden' && !isClear(color ?? ''));
        const layers: { bg: string; opacity: number }[] = [];
        for (let current: Element | null = element; current; current = current.parentElement) {
          const currentStyle = getComputedStyle(current);
          if (!isClear(currentStyle.backgroundColor)) layers.unshift({ bg: currentStyle.backgroundColor, opacity: opacityOf(current) });
        }
        const owner = element.closest('[data-node]') ?? element;
        result.push({
          located: { node: owner.getAttribute('data-node'), rect: box(owner.getBoundingClientRect()), selector: describe(element) },
          border: side?.[2] ?? null,
          layers,
          filled: !isClear(style.backgroundColor),
          box: box(rect),
          clip: clipOf(element),
        });
      }
      return result;
    }, CONTROL_ROLE.source);
    return raw.map(({ located, box, clip, ...probe }) => ({ ...probe, ...locate(located), box: roundRect(box), clip: clip && roundRect(clip) }));
  });
}

export function tapProbes(page: Page, ctx: CheckContext): Promise<TapProbe[]> {
  return ctx.memo('probe:tap', async () => {
    const raw = await page.evaluate(() => {
      type R = { x: number; y: number; width: number; height: number };
      const box = (rect: DOMRectReadOnly): R => ({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
      const describe = (element: Element) => `${element.tagName.toLowerCase()}${element.classList[0] ? `.${element.classList[0]}` : ''}`;
      const taps = Array.from(document.body.querySelectorAll('button, a, [role="button"], [data-nav]')).filter((element) => {
        if (!element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
        // Liên kết nằm giữa dòng chữ không phải ô bấm độc lập.
        if (getComputedStyle(element).display === 'inline') return false;
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      });
      // Area left visible by ancestors whose overflow is not visible (e.g. `.scroll`); null when nothing is left.
      const clipOf = (element: Element): R | null => {
        const root = document.documentElement;
        let [left, top, right, bottom] = [0, 0, root.scrollWidth, root.scrollHeight];
        for (let current = element.parentElement; current; current = current.parentElement) {
          const style = getComputedStyle(current);
          if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
          const clip = current.getBoundingClientRect();
          if (style.overflowX !== 'visible') [left, right] = [Math.max(left, clip.left), Math.min(right, clip.right)];
          if (style.overflowY !== 'visible') [top, bottom] = [Math.max(top, clip.top), Math.min(bottom, clip.bottom)];
        }
        return right > left && bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null;
      };
      return taps.map((element) => {
        const owner = element.closest('[data-node]') ?? element;
        let text = '';
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        for (let current = walker.nextNode(); current; current = walker.nextNode()) {
          if (!current.parentElement?.closest('.icon')) text += current.textContent ?? '';
        }
        return {
          located: { node: owner.getAttribute('data-node'), rect: box(owner.getBoundingClientRect()), selector: describe(element) },
          box: box(element.getBoundingClientRect()),
          clip: clipOf(element),
          iconOnly: text.trim() === '' && element.querySelector('.icon') !== null,
          ariaLabel: (element.getAttribute('aria-label') ?? '').trim(),
        };
      });
    });
    return raw.map(({ located, box, clip, ...probe }) => ({ ...probe, ...locate(located), box: roundRect(box), clip: clip && roundRect(clip) }));
  });
}

export function boxProbes(page: Page, ctx: CheckContext): Promise<BoxProbe[]> {
  return ctx.memo('probe:box', async () => {
    const raw = await page.evaluate(() => {
      type R = { x: number; y: number; width: number; height: number };
      const box = (rect: DOMRectReadOnly): R => ({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
      const describe = (element: Element) => `${element.tagName.toLowerCase()}${element.classList[0] ? `.${element.classList[0]}` : ''}`;
      const isClear = (color: string) => color === 'rgba(0, 0, 0, 0)' || color === 'transparent';
      const px = (value: string) => (Number.parseFloat(value) || 0);
      const result = [];
      for (const element of [document.documentElement, ...document.body.querySelectorAll('*')]) {
        if (element.closest('script, style, noscript, template') || !element.checkVisibility({ visibilityProperty: true })) continue;
        const style = getComputedStyle(element);
        const ownText = Array.from(element.childNodes).some((child) => child.nodeType === Node.TEXT_NODE && (child.textContent ?? '').trim() !== '');
        const borders = [
          [style.borderTopWidth, style.borderTopStyle, style.borderTopColor],
          [style.borderRightWidth, style.borderRightStyle, style.borderRightColor],
          [style.borderBottomWidth, style.borderBottomStyle, style.borderBottomColor],
          [style.borderLeftWidth, style.borderLeftStyle, style.borderLeftColor],
        ]
          .filter(([width, kind]) => Number.parseFloat(width ?? '0') > 0 && kind !== 'none' && kind !== 'hidden')
          .map(([, , color]) => color as string)
          .filter((color) => !isClear(color));
        const owner = element.closest('[data-node]') ?? element;
        result.push({
          located: { node: owner.getAttribute('data-node'), rect: box(owner.getBoundingClientRect()), selector: describe(element) },
          color: ownText || element.matches('.icon') ? style.color : null,
          background: isClear(style.backgroundColor) ? null : style.backgroundColor,
          borders: [...new Set(borders)],
          padding: [px(style.paddingTop), px(style.paddingRight), px(style.paddingBottom), px(style.paddingLeft)],
          gap: [px(style.rowGap), px(style.columnGap)],
          radius: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius],
          shadow: style.boxShadow,
        });
      }
      return result;
    });
    return raw.map(({ located, ...probe }) => ({ ...probe, ...locate(located) }) as BoxProbe);
  });
}

/**
 * Chuẩn hoá giá trị CSS qua chính trình duyệt, để so với giá trị tính được: `#1F1D1A` thành `rgb(31, 29, 26)`.
 * Giá trị không hợp lệ cho thuộc tính thì bị bỏ.
 */
export async function normalizeCss(page: Page, property: 'color' | 'box-shadow', values: readonly string[]): Promise<Set<string>> {
  const normalized = await page.evaluate(
    ({ property: name, values: list }) => {
      const probe = document.createElement('div');
      probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none';
      document.body.appendChild(probe);
      try {
        return list.flatMap((value) => {
          probe.style.setProperty(name, '');
          probe.style.setProperty(name, value);
          return probe.style.getPropertyValue(name) === '' ? [] : [getComputedStyle(probe).getPropertyValue(name)];
        });
      } finally {
        probe.remove();
      }
    },
    { property, values },
  );
  return new Set(normalized);
}
