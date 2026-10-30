import type { CanvasSection, Project } from '@studio/contract';
import type { FrameRecord } from './frames.js';
import { DEVICES } from './templates/base-css.js';

export interface Placement {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LayoutPage {
  id: 'design' | 'system';
  name: string;
  sections: CanvasSection[];
  placements: Placement[];
}

/** Số theo docs/02 mục 4.1. */
const SECTION_LABEL_GAP = 40;
const STATE_GAP = 40;
const GROUP_GAP = 120;
const SECTION_GAP = 240;

/**
 * Vị trí frame trên canvas, tính từ hợp đồng: mỗi section là một hàng ngang theo thứ tự trong `project.json`;
 * frame gốc theo `order` rồi mã màn, frame trạng thái xếp ngay bên phải; page Design System là một hàng.
 */
export function layoutCanvas(project: Project, frames: FrameRecord[]): LayoutPage[] {
  const screens = frames.filter((frame) => frame.kind !== 'system');
  const sectionDefs = [...project.sections];
  for (const frame of screens) {
    if (frame.section && !sectionDefs.some((section) => section.id === frame.section)) sectionDefs.push({ id: frame.section, name: frame.section });
  }

  const sections: CanvasSection[] = [];
  const placements: Placement[] = [];
  let top = 0;
  for (const def of sectionDefs) {
    const groups = groupScreens(screens.filter((frame) => frame.section === def.id));
    if (groups.length === 0) continue;
    const row = placeRow(groups, top + SECTION_LABEL_GAP);
    placements.push(...row.placements);
    sections.push({ id: def.id, name: def.name, x: 0, y: top, width: row.width, height: SECTION_LABEL_GAP + row.height });
    top += SECTION_LABEL_GAP + row.height + SECTION_GAP;
  }

  const system = frames.filter((frame) => frame.kind === 'system');
  const systemRow = placeRow(system.map((frame) => [frame]), SECTION_LABEL_GAP);
  return [
    { id: 'design', name: 'Design', sections, placements },
    { id: 'system', name: 'Design System', sections: [], placements: systemRow.placements },
  ];
}

/** Mỗi nhóm là một frame gốc cùng các frame trạng thái của nó. */
function groupScreens(frames: FrameRecord[]): FrameRecord[][] {
  const roots = frames.filter((frame) => frame.kind === 'screen').sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  return roots.map((root) => [root, ...frames.filter((frame) => frame.kind === 'state' && frame.screen === root.screen)]);
}

function placeRow(groups: FrameRecord[][], y: number): { placements: Placement[]; width: number; height: number } {
  const placements: Placement[] = [];
  let x = 0;
  let height = 0;
  groups.forEach((group, groupIndex) => {
    if (groupIndex > 0) x += GROUP_GAP;
    group.forEach((frame, index) => {
      if (index > 0) x += STATE_GAP;
      const { width, height: frameHeight } = DEVICES[frame.device];
      placements.push({ id: frame.id, x, y, width, height: frameHeight });
      x += width;
      height = Math.max(height, frameHeight);
    });
  });
  return { placements, width: x, height };
}
