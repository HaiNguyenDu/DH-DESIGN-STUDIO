import type { Bounds, Camera, Size } from './camera.js';

/** Từ mức zoom này trở lên, frame trong vùng nhìn là iframe thật (docs/02 mục 4.5). */
export const LIVE_MIN_ZOOM = 0.35;
/** Số iframe sống tối đa (docs/04 mục 3.3). */
export const MAX_LIVE_FRAMES = 8;
/** Vùng nhìn được mở rộng 25% mỗi chiều khi tính frame nhìn thấy. */
export const VIEW_MARGIN = 0.25;

export type FrameMode = 'placeholder' | 'image' | 'live';

export interface LodFrame extends Bounds {
  id: string;
}

const intersects = (a: Bounds, b: Bounds) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

/** Vùng nhìn theo toạ độ thế giới, đã mở rộng 25%. */
export function visibleWorldRect(camera: Camera, viewport: Size, margin: number = VIEW_MARGIN): Bounds {
  const width = viewport.width / camera.z;
  const height = viewport.height / camera.z;
  return { x: -camera.x / camera.z - width * margin, y: -camera.y / camera.z - height * margin, width: width * (1 + 2 * margin), height: height * (1 + 2 * margin) };
}

/**
 * Chọn cách hiện từng frame. Ngoài vùng nhìn: khung giữ chỗ. Trong vùng nhìn: ảnh chụp khi zoom < 35%; từ 35% trở lên là
 * iframe thật, tối đa 8 (frame gần tâm viewport nhất giữ iframe), phần còn lại trả về ảnh chụp.
 */
export function chooseModes(frames: readonly LodFrame[], camera: Camera, viewport: Size): Map<string, FrameMode> {
  const area = visibleWorldRect(camera, viewport);
  const centerX = (viewport.width / 2 - camera.x) / camera.z;
  const centerY = (viewport.height / 2 - camera.y) / camera.z;
  const modes = new Map<string, FrameMode>();
  const inView = frames.filter((frame) => intersects(frame, area));
  for (const frame of frames) modes.set(frame.id, 'placeholder');
  for (const frame of inView) modes.set(frame.id, 'image');
  if (camera.z >= LIVE_MIN_ZOOM) {
    const distance = (frame: LodFrame) => Math.hypot(frame.x + frame.width / 2 - centerX, frame.y + frame.height / 2 - centerY);
    for (const frame of [...inView].sort((a, b) => distance(a) - distance(b) || a.id.localeCompare(b.id)).slice(0, MAX_LIVE_FRAMES)) modes.set(frame.id, 'live');
  }
  return modes;
}
