import type { Bounds, Camera, Point, Size } from './camera.js';

export const MINIMAP_WIDTH = 200;
export const MINIMAP_HEIGHT = 140;
const PADDING = 8;

export interface MinimapTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
  bounds: Bounds;
}

/** Phép đổi thế giới → minimap: vừa `bounds` vào hộp 200 × 140 chừa lề 8, căn giữa. */
export function minimapTransform(bounds: Bounds): MinimapTransform {
  const scale = Math.min((MINIMAP_WIDTH - 2 * PADDING) / Math.max(bounds.width, 1), (MINIMAP_HEIGHT - 2 * PADDING) / Math.max(bounds.height, 1));
  return {
    scale,
    offsetX: (MINIMAP_WIDTH - bounds.width * scale) / 2 - bounds.x * scale,
    offsetY: (MINIMAP_HEIGHT - bounds.height * scale) / 2 - bounds.y * scale,
    bounds,
  };
}

export const worldToMinimap = (t: MinimapTransform, point: Point): Point => ({ x: point.x * t.scale + t.offsetX, y: point.y * t.scale + t.offsetY });
export const minimapToWorld = (t: MinimapTransform, point: Point): Point => ({ x: (point.x - t.offsetX) / t.scale, y: (point.y - t.offsetY) / t.scale });

/** Khung nhìn của camera trên minimap. */
export function viewRect(t: MinimapTransform, camera: Camera, viewport: Size): Bounds {
  const origin = worldToMinimap(t, { x: -camera.x / camera.z, y: -camera.y / camera.z });
  return { x: origin.x, y: origin.y, width: (viewport.width / camera.z) * t.scale, height: (viewport.height / camera.z) * t.scale };
}

/** Camera để tâm thế giới của viewport nằm đúng `center` (điểm thế giới). */
export const cameraCenteredOn = (camera: Camera, center: Point, viewport: Size): Camera => ({
  z: camera.z,
  x: viewport.width / 2 - center.x * camera.z,
  y: viewport.height / 2 - center.y * camera.z,
});
