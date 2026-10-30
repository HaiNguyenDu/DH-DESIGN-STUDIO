import type { CanvasFrame } from '@studio/contract';
import { describe, expect, it } from 'vitest';
import { describeFrames, fullLabel } from './frame-info.js';

const base = { file: 'x.html', device: 'android-medium', version: 'abc', x: 0, y: 0, width: 412, height: 915, error: null };
const frames: CanvasFrame[] = [
  { ...base, id: 'S07', kind: 'screen', name: 'Làm bài thi' },
  { ...base, id: 'S07@het-gio', kind: 'state', name: 'Làm bài thi · Hết giờ' },
  { ...base, id: 'S07@mat-mang', kind: 'state', name: 'Làm bài thi · Mất mạng' },
  { ...base, id: 'DS-colors', kind: 'system', name: 'Màu' },
];

describe('describeFrames', () => {
  it('màn có mã S07; trạng thái đánh số S07.1, S07.2 và bỏ tên màn gốc khỏi tiêu đề', () => {
    const described = describeFrames(frames);
    expect(described.map((frame) => frame.code)).toEqual(['S07', 'S07.1', 'S07.2', 'colors']);
    expect(described.map((frame) => frame.title)).toEqual(['Làm bài thi', 'Hết giờ', 'Mất mạng', 'Màu']);
    expect(described[1]?.parent).toBe('S07');
  });

  it('nhãn đầy đủ: màn là "mã · tên", trạng thái chỉ có tên', () => {
    const described = describeFrames(frames);
    expect(fullLabel(described[0] as never)).toBe('S07 · Làm bài thi');
    expect(fullLabel(described[1] as never)).toBe('Hết giờ');
  });
});
