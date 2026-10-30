import { NodeId } from '@studio/contract';
import type { Page } from 'playwright';
import type { Rect, TextEntry } from './types.js';

const round = (value: number) => Math.round(value * 100) / 100;

export const roundRect = (rect: Rect): Rect => ({ x: round(rect.x), y: round(rect.y), width: round(rect.width), height: round(rect.height) });

/** `data-node` chỉ đi vào kết quả khi đúng dạng của hợp đồng; giá trị sai dạng bị bỏ. */
export const nodeIdOf = (value: string | null | undefined): string | undefined => (NodeId.safeParse(value).success ? (value as string) : undefined);

/** Chữ nhìn thấy của frame. Không tính chữ của `.icon` (tên ligature như `title`, `label` không phải copy). */
export async function collectTexts(page: Page): Promise<TextEntry[]> {
  const raw = await page.evaluate(() => {
    const entries: { text: string; node: string | null; rect: { x: number; y: number; width: number; height: number } }[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let current = walker.nextNode(); current; current = walker.nextNode()) {
      const text = (current.textContent ?? '').replace(/\s+/g, ' ').trim();
      const parent = current.parentElement;
      if (!text || !parent || parent.closest('script, style, noscript, template, .icon')) continue;
      if (!parent.checkVisibility({ visibilityProperty: true })) continue;
      const owner = parent.closest('[data-node]') ?? parent;
      const box = owner.getBoundingClientRect();
      entries.push({ text, node: owner.getAttribute('data-node'), rect: { x: box.x, y: box.y, width: box.width, height: box.height } });
    }
    return entries;
  });
  return raw.map(({ text, node, rect }) => {
    const id = nodeIdOf(node);
    return { text, ...(id ? { node: id } : {}), rect: roundRect(rect) };
  });
}

export interface LocatedElement {
  node?: string;
  rect: Rect;
}

/** Phần tử đầu tiên khớp mỗi selector (selector sai cú pháp hoặc không khớp thì `undefined`). */
export async function locateSelectors(page: Page, selectors: string[]): Promise<(LocatedElement | undefined)[]> {
  const raw = await page.evaluate((list) => {
    return list.map((selector) => {
      let element: Element | null;
      try {
        element = document.querySelector(selector);
      } catch {
        return null;
      }
      if (!element) return null;
      const box = element.getBoundingClientRect();
      return { node: element.closest('[data-node]')?.getAttribute('data-node') ?? null, rect: { x: box.x, y: box.y, width: box.width, height: box.height } };
    });
  }, selectors);
  return raw.map((entry) => {
    if (!entry) return undefined;
    const node = nodeIdOf(entry.node);
    return { ...(node ? { node } : {}), rect: roundRect(entry.rect) };
  });
}

/** Hộp của phần tử `data-node` đầu tiên theo từng id. */
export async function collectNodeRects(page: Page): Promise<Map<string, Rect>> {
  const raw = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-node]'), (element) => {
      const box = element.getBoundingClientRect();
      return { id: element.getAttribute('data-node') ?? '', rect: { x: box.x, y: box.y, width: box.width, height: box.height } };
    }),
  );
  const rects = new Map<string, Rect>();
  for (const { id, rect } of raw) if (!rects.has(id)) rects.set(id, roundRect(rect));
  return rects;
}
