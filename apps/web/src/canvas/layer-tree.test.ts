import type { CanvasFrame, CanvasSection } from '@studio/contract';
import { describe, expect, it } from 'vitest';
import { describeFrames } from './frame-info.js';
import { buildLayerTree, screensWithErrors } from './layer-tree.js';

const base = { file: 'x.html', device: 'android-medium', version: 'abc', x: 0, y: 0, width: 412, height: 915, error: null };
const sections: CanvasSection[] = [
  { id: 'a', name: 'Khởi đầu', x: 0, y: 0, width: 1, height: 1 },
  { id: 'b', name: 'Lý thuyết', x: 0, y: 0, width: 1, height: 1 },
];
const frames = describeFrames([
  { ...base, id: 'S01', kind: 'screen', name: 'Chào mừng', section: 'a' },
  { ...base, id: 'S07', kind: 'screen', name: 'Làm bài thi', section: 'b' },
  { ...base, id: 'S07@het-gio', kind: 'state', name: 'Làm bài thi · Hết giờ', section: 'b' },
] as CanvasFrame[]);

describe('buildLayerTree', () => {
  it('nhóm theo section theo thứ tự canvas', () => {
    const tree = buildLayerTree(sections, frames, '');
    expect(tree.map((group) => [group.name, group.frames.map((frame) => frame.id)])).toEqual([
      ['Khởi đầu', ['S01']],
      ['Lý thuyết', ['S07', 'S07@het-gio']],
    ]);
  });

  it('lọc không phân biệt dấu; giữ màn gốc khi chỉ trạng thái khớp, bỏ section không còn gì', () => {
    const tree = buildLayerTree(sections, frames, 'het gio');
    expect(tree).toHaveLength(1);
    expect(tree[0]?.frames.map((frame) => frame.id)).toEqual(['S07', 'S07@het-gio']);
  });

  it('screensWithErrors lấy mã màn từ đường dẫn file lỗi', () => {
    expect([...screensWithErrors([{ file: 'screens/S07/screen.json', path: 'states.1.file', message: 'x' }, { file: 'project.json', path: '', message: 'y' }])]).toEqual(['S07']);
  });
});
