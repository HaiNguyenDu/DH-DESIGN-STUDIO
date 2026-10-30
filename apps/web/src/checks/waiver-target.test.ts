import { describe, expect, it } from 'vitest';
import type { WaivedFinding } from '@studio/contract';
import type { ChecksState } from './checks-store.js';
import { blockedCounts, firstWaivable, rootNode, targetOfRow, withoutWaived, type BlockingItem } from './waiver-target.js';

const blocking: BlockingItem[] = [
  { frame: 'S07@het-gio', rule: 'FILE_MISSING', theme: 'light', message: 'Thiếu file' },
  { frame: 'S07', rule: 'C-A11Y-01', theme: 'dark', node: 'S07.timer', message: 'Tương phản chữ thấp' },
  { frame: 'S07', rule: 'C-A11Y-01', theme: 'light', node: 'S07.timer', message: 'Tương phản chữ thấp' },
  { frame: 'S07@het-gio', rule: 'C-TOUCH-01', theme: 'light', message: 'Vùng bấm nhỏ' },
];

const finding = { rule: 'C-A11Y-01', severity: 'block', theme: 'dark', node: 'S07.timer', message: 'x', measured: '3,1:1', expected: '≥ 4,5:1', waived: false } as unknown as WaivedFinding;
const state = { loaded: true, themes: ['light', 'dark'], badges: new Map(), frames: { S07: { dark: { status: 'ready', findings: [finding], counts: { block: 1, should: 0, hint: 0 }, ranAt: null, error: null } } } } as unknown as ChecksState;

describe('waiver-target', () => {
  it('node gốc của frame trạng thái là mã màn', () => {
    expect(rootNode('S07@het-gio')).toBe('S07');
    expect(rootNode('S07')).toBe('S07');
  });

  it('đếm lỗi theo thứ tự theme của project, bỏ theme không có lỗi', () => {
    expect(blockedCounts(blocking, ['light', 'dark'])).toEqual({ total: 4, byTheme: [{ theme: 'light', count: 3 }, { theme: 'dark', count: 1 }] });
    expect(blockedCounts(blocking.slice(1, 2), ['light', 'dark']).byTheme).toEqual([{ theme: 'dark', count: 1 }]);
  });

  it('lấy lỗi Chặn đầu tiên miễn trừ được, kèm số đo từ kết quả kiểm', () => {
    expect(firstWaivable(blocking, state)).toEqual({ frame: 'S07', rule: 'C-A11Y-01', severity: 'block', theme: 'dark', node: 'S07.timer', message: 'Tương phản chữ thấp', measured: '3,1:1', expected: '≥ 4,5:1' });
  });

  it('miễn trừ từ dòng panel mang mức của lỗi, kể cả Nên sửa', () => {
    const should = { ...finding, severity: 'should', theme: 'light' } as unknown as WaivedFinding;
    expect(targetOfRow({ key: 'k', frame: 'S07', finding: should }).severity).toBe('should');
    expect(targetOfRow({ key: 'k', frame: 'S07', finding }).severity).toBe('block');
  });

  it('không có lỗi miễn trừ được thì trả null', () => {
    expect(firstWaivable(blocking.slice(0, 1), state)).toBeNull();
  });

  it('lỗi không có node dùng node gốc của frame', () => {
    expect(firstWaivable(blocking.slice(3), state)).toMatchObject({ frame: 'S07@het-gio', node: 'S07' });
  });

  it('miễn trừ bỏ lỗi ở mọi theme của cùng (luật, frame, node)', () => {
    const rest = withoutWaived(blocking, { frame: 'S07', rule: 'C-A11Y-01', severity: 'block', theme: 'dark', node: 'S07.timer', message: '' });
    expect(rest.map((item) => item.rule)).toEqual(['FILE_MISSING', 'C-TOUCH-01']);
  });
});
