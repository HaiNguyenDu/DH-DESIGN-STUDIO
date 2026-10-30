import type { RuntimeMessage } from '@studio/contract/runtime-messages';
import type { Point } from './camera.js';
import type { PinchPhase, WheelInput } from './gestures.js';

/** Hộp của iframe trên màn hình (đã gồm zoom của canvas) và cỡ thật của frame. */
export interface FrameBox {
  left: number;
  top: number;
  /** Chiều rộng trên màn hình; chia cho `frameWidth` ra hệ số zoom. */
  width: number;
  frameWidth: number;
}

/** Đổi điểm ở hệ viewport của frame sang toạ độ cửa sổ cha. */
export function frameToWindow(box: FrameBox, point: Point): Point {
  const scale = box.frameWidth > 0 ? box.width / box.frameWidth : 1;
  return { x: box.left + point.x * scale, y: box.top + point.y * scale };
}

/** Sự kiện runtime chuyển tiếp, đã đổi sang toạ độ cửa sổ cha. */
export type ForwardedInput =
  | { kind: 'wheel'; event: WheelInput }
  | { kind: 'gesture'; phase: PinchPhase; event: { scale: number; clientX: number; clientY: number } }
  | { kind: 'key'; type: 'keydown' | 'keyup'; init: KeyboardEventInit };

/** Tin chuyển tiếp của runtime thành sự kiện cho canvas; `null` với tin không phải wheel, gesture, phím. */
export function forwardedInput(message: RuntimeMessage, toWindow: (point: Point) => Point): ForwardedInput | null {
  if (message.type === 'wheel') {
    const { x, y } = toWindow({ x: message.clientX, y: message.clientY });
    const { deltaX, deltaY, deltaMode, ctrlKey, metaKey, shiftKey } = message;
    return { kind: 'wheel', event: { deltaX, deltaY, deltaMode, ctrlKey, metaKey, shiftKey, clientX: x, clientY: y } };
  }
  if (message.type === 'gesture') {
    const { x, y } = toWindow({ x: message.clientX, y: message.clientY });
    return { kind: 'gesture', phase: message.phase, event: { scale: message.scale, clientX: x, clientY: y } };
  }
  if (message.type === 'key') {
    const { key, code, repeat, altKey, ctrlKey, metaKey, shiftKey } = message;
    return { kind: 'key', type: message.phase === 'down' ? 'keydown' : 'keyup', init: { key, code, repeat, altKey, ctrlKey, metaKey, shiftKey } };
  }
  return null;
}
