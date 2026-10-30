import { useEffect, useRef, type ReactNode } from 'react';
import type { CameraStore } from '../canvas/camera-store.js';
import { worldToScreen, type Camera } from '../canvas/camera.js';
import { placePopover } from './popover-place.js';
import { useFocusTrap } from './useFocusTrap.js';

/** Đặt popover cạnh điểm neo theo toạ độ màn hình; canvas là `offsetParent` (lớp overlay phủ kín canvas). */
const place = (element: HTMLElement, anchor: { x: number; y: number }) => {
  const parent = element.offsetParent;
  const viewport = { width: parent?.clientWidth ?? Infinity, height: parent?.clientHeight ?? Infinity };
  const { x, y } = placePopover(anchor, { width: element.offsetWidth, height: element.offsetHeight }, viewport);
  element.style.transform = `translate(${x}px, ${y}px)`;
};

interface AnchoredPopoverProps {
  camera: CameraStore;
  /** Điểm neo trong toạ độ thế giới (tâm ghim). */
  world: { x: number; y: number };
  /** Esc khi focus đang ở trong popover. */
  onEscape: () => void;
  children: ReactNode;
}

/** Khung vị trí cho ô soạn và popover thread: bám ghim theo camera, bẫy focus, Esc đóng. */
export function AnchoredPopover({ camera, world, onEscape, children }: AnchoredPopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const { x, y } = world;
  // Đặt lại theo mỗi khung camera, và khi popover đổi cỡ (hiện dòng lỗi, tin mới) để luôn nằm trọn trong canvas.
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const apply = (current: Camera) => place(element, worldToScreen(current, { x, y }));
    apply(camera.camera);
    const off = camera.onFrame(apply);
    const observer = new ResizeObserver(() => apply(camera.camera));
    observer.observe(element);
    return () => {
      off();
      observer.disconnect();
    };
  }, [camera, x, y]);
  useFocusTrap(ref);
  return (
    <div
      ref={ref}
      className="anchored"
      style={{ left: 0, top: 0 }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        onEscape();
      }}
    >
      {children}
    </div>
  );
}
