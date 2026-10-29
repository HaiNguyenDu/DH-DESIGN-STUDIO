import type { CanvasSection, FileError } from '@studio/contract';
import { fold } from '../palette/filter.js';
import type { FrameInfo } from './frame-info.js';

export interface LayerSection {
  id: string;
  name: string;
  frames: FrameInfo[];
}

/** Section → frame → trạng thái, theo thứ tự canvas. Frame không thuộc section nào (design system) vào một nhóm không tên. */
export function buildLayerTree(sections: readonly CanvasSection[], frames: readonly FrameInfo[], filter: string): LayerSection[] {
  const terms = fold(filter).split(/\s+/).filter(Boolean);
  const matches = (frame: FrameInfo) => terms.every((term) => fold(`${frame.code} ${frame.title}`).includes(term));
  const groups: LayerSection[] = sections.map((section) => ({ id: section.id, name: section.name, frames: frames.filter((frame) => frame.section === section.id) }));
  const known = new Set(sections.map((section) => section.id));
  const loose = frames.filter((frame) => !frame.section || !known.has(frame.section));
  if (loose.length > 0) groups.push({ id: '', name: '', frames: loose });
  if (terms.length === 0) return groups.filter((group) => group.frames.length > 0);
  // Lọc: giữ frame khớp, và màn gốc nếu có trạng thái khớp (để cây không mồ côi).
  return groups
    .map((group) => {
      const hit = new Set(group.frames.filter(matches).map((frame) => frame.id));
      for (const frame of group.frames) if (hit.has(frame.id) && frame.parent) hit.add(frame.parent);
      return { ...group, frames: group.frames.filter((frame) => hit.has(frame.id)) };
    })
    .filter((group) => group.frames.length > 0);
}

/** Mã màn có file `screens/<mã>/...` đang lỗi JSON. */
export function screensWithErrors(errors: readonly FileError[]): Set<string> {
  const set = new Set<string>();
  for (const error of errors) {
    const match = /^screens\/([^/]+)\//.exec(error.file);
    if (match?.[1]) set.add(match[1]);
  }
  return set;
}
