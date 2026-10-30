import type { Bounds } from './camera.js';

/** Số theo docs/02 mục 4.1. */
export const SECTION_LABEL_GAP = 40;
export const STATE_GAP = 40;
export const GROUP_GAP = 120;
export const SECTION_GAP = 240;

/** Ngưỡng zoom của nhãn frame, docs/02 mục 4.2. */
export const LABEL_FULL_MIN_ZOOM = 0.15;
export const LABEL_CODE_MIN_ZOOM = 0.06;

export interface LayoutSectionInput {
  id: string;
  name: string;
}

export interface LayoutFrameInput {
  /** `S07` hoặc `S07@het-gio`. */
  id: string;
  kind: 'screen' | 'state';
  /** Mã màn; frame trạng thái dùng nó để tìm màn gốc. */
  screen: string;
  section: string;
  order: number;
  width: number;
  height: number;
}

export interface LayoutInput {
  /** Theo thứ tự trong `project.json`. */
  sections: LayoutSectionInput[];
  frames: LayoutFrameInput[];
}

export interface FramePlacement extends Bounds {
  id: string;
  section: string;
}

export interface SectionPlacement extends Bounds {
  id: string;
  name: string;
  /** Hàng frame của section nằm từ `rowY`; nhãn section ở `y`, cách hàng `SECTION_LABEL_GAP`. */
  rowY: number;
}

export interface CanvasLayout {
  sections: SectionPlacement[];
  frames: FramePlacement[];
  /** Id frame theo thứ tự đọc: section, rồi nhóm màn gốc, rồi các trạng thái của nó (cho `N` / `⇧N`). */
  readingOrder: string[];
  bounds: Bounds;
}

export type FrameLabelMode = 'full' | 'code-only' | 'hidden';

/** Nhãn frame: đầy đủ khi zoom ≥ 15%, chỉ mã màn khi 6% ≤ zoom < 15%, ẩn khi < 6%. */
export function frameLabelMode(zoom: number): FrameLabelMode {
  if (zoom >= LABEL_FULL_MIN_ZOOM) return 'full';
  if (zoom >= LABEL_CODE_MIN_ZOOM) return 'code-only';
  return 'hidden';
}

/**
 * Vị trí frame trên canvas (docs/02 mục 4.1). Mỗi section là một hàng ngang theo thứ tự `sections`, section cách nhau
 * `SECTION_GAP`; frame gốc theo `order` rồi mã, frame trạng thái ngay bên phải cách `STATE_GAP`, nhóm cách `GROUP_GAP`.
 * Section không có frame bị bỏ qua; frame trạng thái không có màn gốc không được xếp.
 */
export function layoutCanvas({ sections, frames }: LayoutInput): CanvasLayout {
  const sectionDefs = [...sections];
  for (const frame of frames) {
    if (!sectionDefs.some((section) => section.id === frame.section)) sectionDefs.push({ id: frame.section, name: frame.section });
  }

  const placedSections: SectionPlacement[] = [];
  const placedFrames: FramePlacement[] = [];
  let top = 0;
  for (const def of sectionDefs) {
    const groups = groupScreens(frames.filter((frame) => frame.section === def.id));
    if (groups.length === 0) continue;
    const rowY = top + SECTION_LABEL_GAP;
    let x = 0;
    let rowHeight = 0;
    groups.forEach((group, groupIndex) => {
      if (groupIndex > 0) x += GROUP_GAP;
      group.forEach((frame, index) => {
        if (index > 0) x += STATE_GAP;
        placedFrames.push({ id: frame.id, section: def.id, x, y: rowY, width: frame.width, height: frame.height });
        x += frame.width;
        rowHeight = Math.max(rowHeight, frame.height);
      });
    });
    placedSections.push({ id: def.id, name: def.name, x: 0, y: top, width: x, height: SECTION_LABEL_GAP + rowHeight, rowY });
    top += SECTION_LABEL_GAP + rowHeight + SECTION_GAP;
  }

  return { sections: placedSections, frames: placedFrames, readingOrder: placedFrames.map((frame) => frame.id), bounds: unionBounds(placedSections) };
}

function groupScreens(frames: LayoutFrameInput[]): LayoutFrameInput[][] {
  const roots = frames.filter((frame) => frame.kind === 'screen').sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  return roots.map((root) => [root, ...frames.filter((frame) => frame.kind === 'state' && frame.screen === root.screen)]);
}

function unionBounds(boxes: Bounds[]): Bounds {
  if (boxes.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}
