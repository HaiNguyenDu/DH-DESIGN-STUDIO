import { MAX_ZOOM, MIN_ZOOM, clampZoom, zoomAt, type Camera, type Point } from './camera.js';

/** Hệ số zoom khi chụm ngón trên Chromium: `z2 = z1 · exp(−deltaY · 0.01)` (docs/04 mục 3.1). */
export const PINCH_SENSITIVITY = 0.01;
/** ⌘ + cuộn chuột: bước wheel lớn hơn nhiều so với chụm ngón, nên nhạy thấp hơn. */
export const WHEEL_ZOOM_SENSITIVITY = 0.002;

/** Bậc zoom của ⌘= / ⌘− (docs/02 mục 4.4), tính bằng phần trăm. */
export const ZOOM_STEPS = [2, 5, 10, 15, 25, 33, 50, 75, 100, 150, 200, 300, 400, 800] as const;

const LINE_HEIGHT = 16;

export interface WheelLike {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
}

/** `deltaMode` dòng hoặc trang thì quy ra pixel (DOM_DELTA_LINE = 1, DOM_DELTA_PAGE = 2). */
export function wheelPixels(event: WheelLike, pageHeight: number): { dx: number; dy: number } {
  const factor = event.deltaMode === 1 ? LINE_HEIGHT : event.deltaMode === 2 ? pageHeight : 1;
  return { dx: event.deltaX * factor, dy: event.deltaY * factor };
}

export const pinchZoom = (z: number, deltaY: number): number => clampZoom(z * Math.exp(-deltaY * PINCH_SENSITIVITY));
export const wheelZoom = (z: number, deltaY: number): number => clampZoom(z * Math.exp(-deltaY * WHEEL_ZOOM_SENSITIVITY));

/** Bậc zoom kế tiếp (lên hoặc xuống) so với `z`, trong [2%, 800%]. */
export function stepZoom(z: number, direction: 1 | -1): number {
  const percent = z * 100;
  const epsilon = 1e-6;
  const next =
    direction === 1
      ? ZOOM_STEPS.find((step) => step > percent + epsilon)
      : [...ZOOM_STEPS].reverse().find((step) => step < percent - epsilon);
  return clampZoom((next ?? (direction === 1 ? MAX_ZOOM * 100 : MIN_ZOOM * 100)) / 100);
}

export const zoomStepAt = (camera: Camera, at: Point, direction: 1 | -1): Camera => zoomAt(camera, at, stepZoom(camera.z, direction));

export interface InputHandlers {
  /** Camera hiện tại; hàm này được gọi lúc mỗi sự kiện tới. */
  get: () => Camera;
  set: (camera: Camera) => void;
  /** Vị trí màn hình của phần tử canvas, để đổi toạ độ clientX/Y sang toạ độ canvas. */
  origin: () => Point;
  pageHeight: () => number;
}

/** Cờ `Space` đang giữ và công cụ Bàn tay: pan bằng kéo chuột trái. */
export interface PanState {
  space: boolean;
  hand: boolean;
}

export interface WheelInput extends WheelLike {
  clientX: number;
  clientY: number;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

export type PinchPhase = 'start' | 'change' | 'end';

/** Điểm vào chung của cử chỉ camera: sự kiện thật trên canvas và sự kiện runtime chuyển tiếp từ iframe đi cùng một đường. */
export interface CameraGestures {
  wheel: (event: WheelInput) => void;
  gesture: (phase: PinchPhase, event: { scale: number; clientX: number; clientY: number }) => void;
}

/**
 * Logic cử chỉ của camera (docs/04 mục 3.1): `wheel` có ctrlKey là chụm ngón Chromium, ⌘ + cuộn là zoom, cuộn thường là pan;
 * `gesture` là chụm ngón Safari. Toạ độ `clientX/Y` là toạ độ cửa sổ. `onPinch` báo mỗi sự kiện của một cú chụm
 * (wheel có ctrlKey tính là `change`), để giữ lớp chắn iframe tới khi cú chụm kết thúc.
 */
export function createCameraGestures(handlers: InputHandlers, onPinch?: (phase: PinchPhase) => void): CameraGestures {
  const local = (event: { clientX: number; clientY: number }): Point => {
    const origin = handlers.origin();
    return { x: event.clientX - origin.x, y: event.clientY - origin.y };
  };

  let gestureStart: { z: number; at: Point } | null = null;
  return {
    wheel(event) {
      const camera = handlers.get();
      if (event.ctrlKey) {
        onPinch?.('change');
        handlers.set(zoomAt(camera, local(event), pinchZoom(camera.z, event.deltaY)));
      } else if (event.metaKey) {
        handlers.set(zoomAt(camera, local(event), wheelZoom(camera.z, event.deltaY)));
      } else {
        const { dx, dy } = wheelPixels(event, handlers.pageHeight());
        const horizontal = event.shiftKey && dx === 0;
        handlers.set({ ...camera, x: camera.x - (horizontal ? dy : dx), y: camera.y - (horizontal ? 0 : dy) });
      }
    },
    gesture(phase, event) {
      onPinch?.(phase);
      if (phase === 'start') {
        gestureStart = { z: handlers.get().z, at: local(event) };
      } else if (phase === 'change') {
        if (gestureStart) handlers.set(zoomAt(handlers.get(), gestureStart.at, clampZoom(gestureStart.z * event.scale)));
      } else {
        gestureStart = null;
      }
    },
  };
}

/**
 * Gắn cử chỉ lên phần tử canvas (docs/04 mục 3.1): chụm ngón Chromium (`wheel` có ctrlKey), chụm ngón Safari
 * (`gesture*`), ⌘ + cuộn, cuộn thường là pan, Space/nút giữa/công cụ H + kéo là pan. Listener `wheel` và `gesture*` gắn
 * `passive: false` để `preventDefault()` chặn zoom của trang. Trả về hàm gỡ.
 */
export function attachCanvasInput(
  element: HTMLElement,
  handlers: InputHandlers,
  pan: PanState,
  onPanning: (active: boolean) => void,
  gestures: CameraGestures = createCameraGestures(handlers),
): () => void {
  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    gestures.wheel(event);
  };

  // Safari: gesturestart/change/end. Chỉ Safari có sự kiện này; trình duyệt khác không bao giờ gọi.
  const onGesture = (phase: PinchPhase) => (event: Event) => {
    event.preventDefault();
    const { scale, clientX, clientY } = event as unknown as { scale: number; clientX: number; clientY: number };
    gestures.gesture(phase, { scale, clientX, clientY });
  };
  const onGestureStart = onGesture('start');
  const onGestureChange = onGesture('change');
  const onGestureEnd = onGesture('end');

  let drag: { pointerId: number; last: Point } | null = null;
  const onPointerDown = (event: PointerEvent) => {
    const wantsPan = event.button === 1 || (event.button === 0 && (pan.space || pan.hand));
    if (!wantsPan) return;
    event.preventDefault();
    element.setPointerCapture(event.pointerId);
    drag = { pointerId: event.pointerId, last: { x: event.clientX, y: event.clientY } };
    onPanning(true);
  };
  const onPointerMove = (event: PointerEvent) => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const camera = handlers.get();
    handlers.set({ ...camera, x: camera.x + event.clientX - drag.last.x, y: camera.y + event.clientY - drag.last.y });
    drag.last = { x: event.clientX, y: event.clientY };
  };
  const onPointerEnd = (event: PointerEvent) => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag = null;
    onPanning(false);
  };

  element.addEventListener('wheel', onWheel, { passive: false });
  element.addEventListener('gesturestart', onGestureStart, { passive: false });
  element.addEventListener('gesturechange', onGestureChange, { passive: false });
  element.addEventListener('gestureend', onGestureEnd, { passive: false });
  element.addEventListener('pointerdown', onPointerDown);
  element.addEventListener('pointermove', onPointerMove);
  element.addEventListener('pointerup', onPointerEnd);
  element.addEventListener('pointercancel', onPointerEnd);
  return () => {
    element.removeEventListener('wheel', onWheel);
    element.removeEventListener('gesturestart', onGestureStart);
    element.removeEventListener('gesturechange', onGestureChange);
    element.removeEventListener('gestureend', onGestureEnd);
    element.removeEventListener('pointerdown', onPointerDown);
    element.removeEventListener('pointermove', onPointerMove);
    element.removeEventListener('pointerup', onPointerEnd);
    element.removeEventListener('pointercancel', onPointerEnd);
  };
}
