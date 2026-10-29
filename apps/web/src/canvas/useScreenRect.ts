import { useEffect, type RefObject } from 'react';
import type { CameraStore } from './camera-store.js';
import { worldToScreen, type Bounds, type Camera } from './camera.js';

/** Đặt phần tử overlay theo toạ độ màn hình của một hộp thế giới, cập nhật trong cùng rAF với camera (docs/04 mục 3.2). */
export function useScreenRect(
  store: CameraStore,
  ref: RefObject<HTMLElement | null>,
  bounds: Bounds | undefined,
  place: (element: HTMLElement, rect: { x: number; y: number; width: number; height: number }) => void,
): void {
  useEffect(() => {
    const element = ref.current;
    if (!element || !bounds) return;
    const apply = (camera: Camera) => {
      const origin = worldToScreen(camera, bounds);
      place(element, { x: origin.x, y: origin.y, width: bounds.width * camera.z, height: bounds.height * camera.z });
    };
    apply(store.camera);
    return store.onFrame(apply);
  }, [store, ref, bounds, place]);
}
