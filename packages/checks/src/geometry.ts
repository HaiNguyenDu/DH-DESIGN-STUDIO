import type { Rect } from './types.js';

const EPSILON = 0.5;

/** `outer` chứa trọn `inner` (sai số nửa điểm ảnh). */
export const contains = (outer: Rect, inner: Rect): boolean =>
  outer.x <= inner.x + EPSILON &&
  outer.y <= inner.y + EPSILON &&
  outer.x + outer.width >= inner.x + inner.width - EPSILON &&
  outer.y + outer.height >= inner.y + inner.height - EPSILON;

/** Hai hộp chồng lên nhau quá nửa điểm ảnh ở cả hai trục (chạm cạnh không tính). */
export const overlaps = (a: Rect, b: Rect): boolean =>
  Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > EPSILON && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > EPSILON;

/** Common part of two boxes; `null` when they do not overlap. */
export const intersection = (a: Rect, b: Rect): Rect | null => {
  const [left, top] = [Math.max(a.x, b.x), Math.max(a.y, b.y)];
  const [right, bottom] = [Math.min(a.x + a.width, b.x + b.width), Math.min(a.y + a.height, b.y + b.height)];
  return right > left && bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null;
};
