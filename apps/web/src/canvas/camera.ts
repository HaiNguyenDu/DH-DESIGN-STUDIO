/** Camera `{ x, y, z }`: điểm thế giới `w` hiện ở điểm màn hình `w · z + (x, y)` (docs/04 mục 3.1). */
export interface Camera {
  x: number;
  y: number;
  z: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

/** Hộp theo toạ độ thế giới. */
export interface Bounds extends Point, Size {}

export const MIN_ZOOM = 0.02;
export const MAX_ZOOM = 8;
export const FIT_MARGIN = 64;

export const clampZoom = (z: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

export const worldToScreen = (camera: Camera, world: Point): Point => ({ x: world.x * camera.z + camera.x, y: world.y * camera.z + camera.y });

export const screenToWorld = (camera: Camera, screen: Point): Point => ({ x: (screen.x - camera.x) / camera.z, y: (screen.y - camera.y) / camera.z });

/** Zoom về `z` (đã kẹp) quanh điểm màn hình `at`: điểm thế giới dưới `at` đứng yên. */
export function zoomAt(camera: Camera, at: Point, z: number): Camera {
  const next = clampZoom(z);
  return { x: at.x - ((at.x - camera.x) * next) / camera.z, y: at.y - ((at.y - camera.y) * next) / camera.z, z: next };
}

/** Đưa `bounds` vào giữa viewport, chừa `margin` px mỗi phía; zoom bị kẹp trong [MIN_ZOOM, MAX_ZOOM]. */
export function fitBounds(bounds: Bounds, viewport: Size, margin: number = FIT_MARGIN): Camera {
  const availableWidth = Math.max(0, viewport.width - 2 * margin);
  const availableHeight = Math.max(0, viewport.height - 2 * margin);
  const scale = Math.min(bounds.width > 0 ? availableWidth / bounds.width : Infinity, bounds.height > 0 ? availableHeight / bounds.height : Infinity);
  const z = clampZoom(Number.isFinite(scale) ? scale : 1);
  return {
    x: viewport.width / 2 - (bounds.x + bounds.width / 2) * z,
    y: viewport.height / 2 - (bounds.y + bounds.height / 2) * z,
    z,
  };
}

/** Về 100% quanh `anchor` (điểm màn hình, thường là tâm viewport). */
export const reset100 = (camera: Camera, anchor: Point): Camera => zoomAt(camera, anchor, 1);

/** Pan theo delta màn hình. */
export const panBy = (camera: Camera, dx: number, dy: number): Camera => ({ ...camera, x: camera.x + dx, y: camera.y + dy });
