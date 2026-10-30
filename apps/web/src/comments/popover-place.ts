export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

/** Cách ghim 20 px (ghim 24 px) và cách mép canvas 8 px. */
export const POPOVER_GAP = 20;
export const POPOVER_MARGIN = 8;

/**
 * Vị trí góc trên trái của popover cạnh một ghim (toạ độ màn hình, trong canvas): bên phải ghim; hết chỗ thì sang trái;
 * luôn nằm trọn trong canvas theo chiều dọc. Canvas quá nhỏ thì ưu tiên mép trên và mép trái.
 */
export function placePopover(anchor: Point, popover: Size, viewport: Size): Point {
  let left = anchor.x + POPOVER_GAP;
  if (left + popover.width > viewport.width - POPOVER_MARGIN) left = anchor.x - POPOVER_GAP - popover.width;
  let top = anchor.y - POPOVER_MARGIN * 1.5;
  top = Math.min(top, viewport.height - POPOVER_MARGIN - popover.height);
  return { x: Math.max(POPOVER_MARGIN, Math.round(left)), y: Math.max(POPOVER_MARGIN, Math.round(top)) };
}
