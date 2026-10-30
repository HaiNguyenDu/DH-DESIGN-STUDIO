import type { Hotspot, NavTransition } from '@studio/contract/runtime-messages';
import type { Post } from './forward.js';
import { nodeOf, textOf } from './inspect.js';

const TRANSITIONS: readonly string[] = ['slide', 'slide-up', 'fade', 'none'];
/** Viền loé hiện 400 ms, dày 2 px, nới 2 px ra ngoài vùng (C7 của mockup). */
const HINT_MS = 400;
const RING = 4;
const HINT_ATTR = 'data-studio-hint';

const transitionOf = (element: Element): NavTransition => {
  const value = element.getAttribute('data-nav-transition') ?? '';
  return (TRANSITIONS.includes(value) ? value : 'slide') as NavTransition;
};

const hotspotOf = (element: Element): Hotspot | null => {
  const { x, y, width, height } = element.getBoundingClientRect();
  if (width <= 0 || height <= 0 || x + width <= 0 || y + height <= 0 || x >= innerWidth || y >= innerHeight) return null;
  const node = nodeOf(element)?.getAttribute('data-node') ?? '';
  return {
    rect: { x, y, width, height },
    radius: parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0,
    target: element.getAttribute('data-nav') ?? '',
    transition: transitionOf(element),
    node,
    label: element.getAttribute('aria-label') || textOf(element) || node,
  };
};

const hotspots = (): Hotspot[] =>
  Array.from(document.querySelectorAll('[data-nav]'), hotspotOf).filter((hotspot): hotspot is Hotspot => hotspot !== null);

/** Chữ ngoài vùng (cùng phần tử cha) nằm trong dải viền nới ra: viền phải vẽ vào trong để không đè chữ (C7). */
const nearText = (element: Element): boolean => {
  const parent = element.parentElement;
  if (!parent) return false;
  const { left, top, right, bottom } = element.getBoundingClientRect();
  const walker = document.createTreeWalker(parent, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (element.contains(node) || !node.textContent?.trim()) continue;
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) {
      if (rect.right > left - RING && rect.left < right + RING && rect.bottom > top - RING && rect.top < bottom + RING) return true;
    }
  }
  return false;
};

/** Viền loé bằng `outline` màu accent của Studio; vùng sát chữ dùng `outline-offset` âm. Không có chuyển động nên không cần nhánh reduced-motion. */
const hintStyle = (accent: string) => {
  let style = document.getElementById('studio-hint-style');
  if (!style) {
    style = document.createElement('style');
    style.id = 'studio-hint-style';
    document.head.append(style);
  }
  style.textContent = `[${HINT_ATTR}]{outline:2px solid ${accent} !important;outline-offset:2px !important}[${HINT_ATTR}="in"]{outline-offset:-2px !important}`;
};

/**
 * Chế độ Prototype (docs/03 mục 6.2): bấm `[data-nav]` thì báo cha chuyển màn, bấm vùng chết thì loé viền mọi vùng bấm được và gửi danh sách vùng.
 * Mọi click trong frame bị chặn mặc định. Danh sách vùng gửi lại khi ready, vào Prototype, `.scroll` cuộn và resize.
 */
export function initPrototype(post: Post, active: () => boolean) {
  const sendHotspots = () => {
    if (active()) post('hotspots', { hotspots: hotspots() });
  };

  let frameRequest = 0;
  const schedule = () => {
    if (!active() || frameRequest) return;
    frameRequest = requestAnimationFrame(() => {
      frameRequest = 0;
      sendHotspots();
    });
  };

  let accent = '';
  let hintTimer: ReturnType<typeof setTimeout> | undefined;
  const clearHints = () => {
    for (const element of document.querySelectorAll(`[${HINT_ATTR}]`)) element.removeAttribute(HINT_ATTR);
  };
  const flashHints = () => {
    if (!accent) return;
    clearTimeout(hintTimer);
    clearHints();
    for (const element of document.querySelectorAll('[data-nav]')) element.setAttribute(HINT_ATTR, nearText(element) ? 'in' : 'out');
    hintTimer = setTimeout(clearHints, HINT_MS);
  };
  /** Màu đến từ tin của app: chỉ nhận giá trị màu CSS hợp lệ trước khi ghép vào stylesheet. */
  const setAccent = (value: unknown) => {
    if (typeof value !== 'string' || value === accent || !CSS.supports('color', value)) return;
    accent = value;
    hintStyle(accent);
  };

  window.addEventListener('click', (event) => {
    if (!active()) return;
    event.preventDefault();
    event.stopPropagation();
    const element = event.target instanceof Element ? event.target.closest('[data-nav]') : null;
    const target = element?.getAttribute('data-nav');
    if (element && target) {
      post('nav', { target, node: nodeOf(element)?.getAttribute('data-node') ?? '', transition: transitionOf(element) });
    } else {
      flashHints();
      post('dead-click', { point: { x: event.clientX, y: event.clientY }, hotspots: hotspots() });
    }
  }, true);

  // `scroll` không nổi bọt: nghe ở pha capture rồi lọc vùng `.scroll`.
  document.addEventListener('scroll', (event) => {
    if (event.target instanceof Element && event.target.classList.contains('scroll')) schedule();
  }, true);
  window.addEventListener('resize', schedule);

  return { sendHotspots, setAccent };
}
