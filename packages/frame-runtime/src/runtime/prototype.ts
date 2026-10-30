import type { Hotspot, NavTransition } from '@studio/contract/runtime-messages';
import type { Post } from './forward.js';
import { nodeOf, textOf } from './inspect.js';

const TRANSITIONS: readonly string[] = ['slide', 'slide-up', 'fade', 'none'];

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

/**
 * Chế độ Prototype (docs/03 mục 6.2): bấm `[data-nav]` thì báo cha chuyển màn, bấm vùng chết thì gửi danh sách vùng bấm được.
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

  window.addEventListener('click', (event) => {
    if (!active()) return;
    event.preventDefault();
    event.stopPropagation();
    const element = event.target instanceof Element ? event.target.closest('[data-nav]') : null;
    const target = element?.getAttribute('data-nav');
    if (element && target) {
      post('nav', { target, node: nodeOf(element)?.getAttribute('data-node') ?? '', transition: transitionOf(element) });
    } else {
      post('dead-click', { point: { x: event.clientX, y: event.clientY }, hotspots: hotspots() });
    }
  }, true);

  // `scroll` không nổi bọt: nghe ở pha capture rồi lọc vùng `.scroll`.
  document.addEventListener('scroll', (event) => {
    if (event.target instanceof Element && event.target.classList.contains('scroll')) schedule();
  }, true);
  window.addEventListener('resize', schedule);

  return { sendHotspots };
}
