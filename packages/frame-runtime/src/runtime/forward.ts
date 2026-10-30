import type { KeyModifiers, RuntimeMessageMap, RuntimeMessageType } from '@studio/contract/runtime-messages';

export type Post = <K extends RuntimeMessageType>(type: K, data: RuntimeMessageMap[K]) => void;

const modifiers = (event: KeyboardEvent | WheelEvent): KeyModifiers => ({
  altKey: event.altKey,
  ctrlKey: event.ctrlKey,
  metaKey: event.metaKey,
  shiftKey: event.shiftKey,
});

const isEditable = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(input|textarea|select)$/i.test(target.tagName));

/**
 * Chuyển wheel (cả `ctrlKey`, tức chụm trên Chromium), gesture* (Safari) và phím về cha, kèm `preventDefault()`
 * để trình duyệt không zoom trang. Toạ độ ở hệ viewport của frame: cha đổi sang toạ độ của nó theo vị trí và zoom của iframe.
 */
export function forwardInput(post: Post): void {
  const options = { capture: true, passive: false };
  let pointer = { x: 0, y: 0 };

  window.addEventListener('mousemove', (event) => { pointer = { x: event.clientX, y: event.clientY }; }, { capture: true, passive: true });

  window.addEventListener('wheel', (event) => {
    event.preventDefault();
    post('wheel', { deltaX: event.deltaX, deltaY: event.deltaY, deltaMode: event.deltaMode, clientX: event.clientX, clientY: event.clientY, ...modifiers(event) });
  }, options);

  // GestureEvent (scale, rotation, clientX, clientY) chỉ có ở WebKit; thiếu trường nào thì dùng giá trị trung tính.
  for (const [name, phase] of [['gesturestart', 'start'], ['gesturechange', 'change'], ['gestureend', 'end']] as const) {
    window.addEventListener(name, (event) => {
      event.preventDefault();
      const { scale, rotation, clientX, clientY } = event as Event & Partial<Record<'scale' | 'rotation' | 'clientX' | 'clientY', number>>;
      post('gesture', { phase, scale: scale ?? 1, rotation: rotation ?? 0, clientX: clientX ?? pointer.x, clientY: clientY ?? pointer.y });
    }, options);
  }

  for (const [name, phase] of [['keydown', 'down'], ['keyup', 'up']] as const) {
    window.addEventListener(name, (event) => {
      // Đang gõ vào ô nhập thì để phím yên, trừ tổ hợp ⌘/Ctrl (phím tắt của app, ví dụ ⌘K).
      if (isEditable(event.target) && !event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      post('key', { phase, key: event.key, code: event.code, repeat: event.repeat, ...modifiers(event) });
    }, options);
  }
}
