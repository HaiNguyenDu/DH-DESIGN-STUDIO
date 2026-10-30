import { describe, expect, it } from 'vitest';
import type { ReviewRoundFrame, ReviewRoundSummary } from '@studio/contract';
import { clampPosition, compareModeForKey, compareVersions, defaultPair, fitSize, formatPercent } from './compare.js';

const V1 = 'a1b2c3d4e5f6';
const V2 = 'e4f5a6b7c8d9';
const V3 = '0123456789ab';

const item = (frame: string, versions: string[]): ReviewRoundFrame => ({
  frame,
  review: null,
  fixes: { blocker: { open: 0, fixed: 0, verified: 0 }, should: { open: 0, fixed: 0, verified: 0 }, polish: { open: 0, fixed: 0, verified: 0 } },
  snapshots: versions.map((version) => ({ version, themes: ['light', 'dark'] })),
});
const round = (n: number, frames: ReviewRoundFrame[]): ReviewRoundSummary => ({ round: n, status: 'closed', startedAt: '2026-10-28T12:00:00+07:00', rules: [], frames });

describe('formatPercent', () => {
  it('một chữ số thập phân, dấu phẩy', () => {
    expect(formatPercent(3.4)).toBe('3,4%');
    expect(formatPercent(4.2167)).toBe('4,2%');
    expect(formatPercent(12)).toBe('12,0%');
    expect(formatPercent(0.05)).toBe('0,1%');
  });
  it('không làm tròn một chút khác biệt thành 0 hay 100', () => {
    expect(formatPercent(0)).toBe('0%');
    expect(formatPercent(0.01)).toBe('<0,1%');
    expect(formatPercent(99.97)).toBe('>99,9%');
    expect(formatPercent(100)).toBe('100%');
  });
});

describe('compareVersions và defaultPair', () => {
  it('ảnh chốt theo vòng rồi phiên bản hiện tại; a là vòng gần nhất khác b', () => {
    const rounds = [round(1, [item('S07', [V1]), item('S03', [V3])]), round(2, [item('S07', [V2])])];
    const options = compareVersions(rounds, 'S07', V3);
    expect(options).toEqual([
      { version: V1, index: 1, round: 1 },
      { version: V2, index: 2, round: 2 },
      { version: V3, index: 3, round: null },
    ]);
    expect(defaultPair(options, V3)).toEqual({ a: V2, b: V3 });
  });

  it('phiên bản hiện tại đã chốt ở vòng mới nhất thì a là vòng trước đó', () => {
    const rounds = [round(1, [item('S07', [V1])]), round(2, [item('S07', [V2])])];
    const options = compareVersions(rounds, 'S07', V2);
    expect(options.map((option) => option.version)).toEqual([V1, V2]);
    expect(defaultPair(options, V2)).toEqual({ a: V1, b: V2 });
  });

  it('một phiên bản chốt ở nhiều vòng chỉ hiện một lần, theo vòng đầu tiên', () => {
    const options = compareVersions([round(1, [item('S07', [V1])]), round(2, [item('S07', [V1])])], 'S07', V1);
    expect(options).toEqual([{ version: V1, index: 1, round: 1 }]);
    expect(defaultPair(options, V1)).toEqual({ a: V1, b: V1 });
  });

  it('không có phiên bản nào thì không có cặp', () => {
    expect(compareVersions([], 'S07', undefined)).toEqual([]);
    expect(defaultPair([], undefined)).toBeNull();
  });
});

describe('compareModeForKey', () => {
  const key = (value: string, mods: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean }> = {}) => ({ key: value, metaKey: false, ctrlKey: false, altKey: false, ...mods });
  it('1, 2, 3 là Cạnh nhau, Thanh trượt, Khác biệt; kèm phím bổ trợ thì bỏ qua', () => {
    expect(compareModeForKey(key('1'))).toBe('side');
    expect(compareModeForKey(key('2'))).toBe('slider');
    expect(compareModeForKey(key('3'))).toBe('diff');
    expect(compareModeForKey(key('4'))).toBeNull();
    expect(compareModeForKey(key('1', { metaKey: true }))).toBeNull();
  });
});

describe('fitSize và clampPosition', () => {
  it('giữ tỉ lệ, không phóng quá 100%', () => {
    expect(fitSize({ width: 1000, height: 1000 }, { width: 412, height: 915 })).toEqual({ width: 412, height: 915 });
    expect(fitSize({ width: 600, height: 732 }, { width: 412, height: 915 })).toEqual({ width: 330, height: 732 });
    expect(fitSize({ width: 100, height: 100 }, { width: 0, height: 915 })).toEqual({ width: 0, height: 0 });
  });
  it('vạch nằm trong 0–100', () => {
    expect(clampPosition(-5)).toBe(0);
    expect(clampPosition(42)).toBe(42);
    expect(clampPosition(130)).toBe(100);
  });
});
