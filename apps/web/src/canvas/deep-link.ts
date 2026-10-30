import { clampZoom, type Camera, type Point, type Size } from './camera.js';

/** Vị trí trong URL: frame đang chọn, zoom và tâm viewport theo toạ độ thế giới (không phụ thuộc cỡ cửa sổ). */
export interface DeepLink {
  frame?: string;
  /** Zoom và tâm viewport (thế giới). Có cả hai hoặc không có. */
  view?: { z: number; cx: number; cy: number };
  /** Theme app đang xem. */
  theme?: string;
}

const round = (value: number, digits: number) => Number(value.toFixed(digits));

export function parseDeepLink(search: URLSearchParams): DeepLink {
  const link: DeepLink = {};
  const frame = search.get('frame');
  if (frame) link.frame = frame;
  const z = Number(search.get('z'));
  const cx = Number(search.get('cx'));
  const cy = Number(search.get('cy'));
  if (search.has('z') && search.has('cx') && search.has('cy') && [z, cx, cy].every(Number.isFinite) && z > 0) {
    link.view = { z: clampZoom(z), cx, cy };
  }
  const theme = search.get('theme');
  if (theme === 'light' || theme === 'dark') link.theme = theme;
  return link;
}

export function serializeDeepLink(link: DeepLink): string {
  const params = new URLSearchParams();
  if (link.frame) params.set('frame', link.frame);
  if (link.view) {
    params.set('z', String(round(link.view.z, 4)));
    params.set('cx', String(round(link.view.cx, 1)));
    params.set('cy', String(round(link.view.cy, 1)));
  }
  if (link.theme) params.set('theme', link.theme);
  return params.toString();
}

/** Camera và tâm thế giới của viewport có cỡ `viewport`. */
export const viewOf = (camera: Camera, viewport: Size): NonNullable<DeepLink['view']> => ({
  z: camera.z,
  cx: (viewport.width / 2 - camera.x) / camera.z,
  cy: (viewport.height / 2 - camera.y) / camera.z,
});

export const cameraFromView = (view: NonNullable<DeepLink['view']>, viewport: Size): Camera => ({
  z: view.z,
  x: viewport.width / 2 - view.cx * view.z,
  y: viewport.height / 2 - view.cy * view.z,
});

export const centerOf = (view: NonNullable<DeepLink['view']>): Point => ({ x: view.cx, y: view.cy });
