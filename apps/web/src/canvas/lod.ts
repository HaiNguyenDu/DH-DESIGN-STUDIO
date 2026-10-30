import type { SnapshotLevelName } from '@studio/contract';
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

/** Mức ảnh chụp theo z × devicePixelRatio: ≤ 0.25 dùng 0.25x, ≤ 1 dùng 1x, còn lại 2x (docs/04 mục 3.3). */
export function imageLevel(zoom: number, pixelRatio: number): SnapshotLevelName {
  const scale = zoom * pixelRatio;
  if (scale <= 0.25) return '0.25x';
  return scale <= 1 ? '1x' : '2x';
}

/** Frame nằm trong vùng nhìn (đã mở rộng 25%), theo thứ tự đầu vào. */
export const framesInView = <T extends LodFrame>(frames: readonly T[], camera: Camera, viewport: Size): T[] => {
  const area = visibleWorldRect(camera, viewport);
  return frames.filter((frame) => intersects(frame, area));
};

export interface LodResult {
  modes: Map<string, FrameMode>;
  /** Frame đang giữ iframe, cũ dùng nhất đứng đầu. Đưa lại làm `previous` ở lần gọi sau. */
  live: string[];
}

/**
 * Chọn cách hiện từng frame. Ngoài vùng nhìn: khung giữ chỗ. Trong vùng nhìn: ảnh chụp khi zoom < 35%; từ 35% trở lên là
 * iframe thật (frame gần tâm viewport được ưu tiên). `previous` là danh sách iframe lần trước (cũ nhất đứng đầu): frame vừa
 * ra khỏi vùng nhìn vẫn giữ iframe khi tổng chưa quá 8; vượt 8 thì bỏ frame ngoài vùng nhìn dùng lâu nhất, rồi frame xa tâm nhất.
 * Frame trong vùng nhìn vượt 8 thì phần xa tâm nhất trả về ảnh chụp.
 */
export function chooseModes(frames: readonly LodFrame[], camera: Camera, viewport: Size, previous: readonly string[] = []): LodResult {
  const modes = new Map<string, FrameMode>();
  const inView = framesInView(frames, camera, viewport);
  for (const frame of frames) modes.set(frame.id, 'placeholder');
  for (const frame of inView) modes.set(frame.id, 'image');
  if (camera.z < LIVE_MIN_ZOOM) return { modes, live: [] };

  const centerX = (viewport.width / 2 - camera.x) / camera.z;
  const centerY = (viewport.height / 2 - camera.y) / camera.z;
  const distance = (frame: LodFrame) => Math.hypot(frame.x + frame.width / 2 - centerX, frame.y + frame.height / 2 - centerY);
  // Gần tâm đứng sau (mới dùng nhất).
  const wanted = [...inView].sort((a, b) => distance(b) - distance(a) || b.id.localeCompare(a.id)).slice(-MAX_LIVE_FRAMES);
  const wantedIds = new Set(wanted.map((frame) => frame.id));
  const known = new Set(frames.map((frame) => frame.id));
  const kept = previous.filter((id) => known.has(id) && !wantedIds.has(id));
  const live = [...kept.slice(Math.max(0, kept.length - (MAX_LIVE_FRAMES - wanted.length))), ...wanted.map((frame) => frame.id)];
  for (const id of live) modes.set(id, 'live');
  return { modes, live };
}
