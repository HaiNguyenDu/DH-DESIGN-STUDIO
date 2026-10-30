import { describe, expect, it } from 'vitest';
import type { ProjectChecksResponse, ThemeChecksSummary, WaivedFinding } from '@studio/contract';
import { badgeOf, blockTotal, ChecksStore, mergeChecks, type ChecksState } from './checks-store.js';

const EMPTY = new ChecksStore().state;

const finding = (rule: string, theme: string, severity: WaivedFinding['severity'] = 'block', waived = false): WaivedFinding => ({ rule, severity, theme, message: `Lỗi ${rule}`, waived });

const ready = (findings: WaivedFinding[], ranAt = '2026-10-30T03:42:00.000Z'): ThemeChecksSummary => {
  const counts = { block: 0, should: 0, hint: 0 };
  for (const item of findings) if (!item.waived) counts[item.severity] += 1;
  return { version: 'v1', status: 'ready', counts, findings, ranAt };
};
const pending: ThemeChecksSummary = { version: 'v2', status: 'pending', counts: { block: 0, should: 0, hint: 0 } };
const failed: ThemeChecksSummary = { version: 'v2', status: 'error', counts: { block: 0, should: 0, hint: 0 }, error: { code: 'RENDER_TIMEOUT', file: 'screens/S07/index.html', message: 'quá 30 giây' } };

const response = (frames: Record<string, Record<string, ThemeChecksSummary>>): ProjectChecksResponse => ({
  project: 'ws/p',
  themes: ['light', 'dark'],
  frames: Object.fromEntries(Object.entries(frames).map(([id, themes]) => [id, { version: 'v1', themes, counts: { block: 0, should: 0, hint: 0 } }])),
});

describe('mergeChecks', () => {
  it('kết quả xong thay kết quả cũ', () => {
    const first = mergeChecks(EMPTY, response({ S07: { light: ready([finding('C-A11Y-01', 'light')]), dark: ready([]) } }));
    expect(first.loaded).toBe(true);
    expect(first.frames.S07?.light).toMatchObject({ status: 'ready', counts: { block: 1, should: 0, hint: 0 }, ranAt: '2026-10-30T03:42:00.000Z' });
    const next = mergeChecks(first, response({ S07: { light: ready([]), dark: ready([]) } }));
    expect(next.frames.S07?.light?.findings).toEqual([]);
  });

  it('đang chạy lại: giữ kết quả cũ, trạng thái running', () => {
    const first = mergeChecks(EMPTY, response({ S07: { light: ready([finding('C-A11Y-01', 'light')]), dark: ready([]) } }));
    const next = mergeChecks(first, response({ S07: { light: pending, dark: pending } }));
    expect(next.frames.S07?.light).toMatchObject({ status: 'running', counts: { block: 1, should: 0, hint: 0 } });
    expect(next.frames.S07?.light?.findings).toHaveLength(1);
    expect(next.frames.S07?.light?.ranAt).toBe('2026-10-30T03:42:00.000Z');
  });

  it('chạy lần đầu: chưa có kết quả (findings null)', () => {
    const next = mergeChecks(EMPTY, response({ S07: { light: pending, dark: pending } }));
    expect(next.frames.S07?.light).toMatchObject({ status: 'running', findings: null, ranAt: null });
  });

  it('bộ kiểm lỗi: giữ kết quả cũ kèm mã và lý do', () => {
    const first = mergeChecks(EMPTY, response({ S07: { light: ready([finding('C-A11Y-01', 'light')]), dark: ready([]) } }));
    const next = mergeChecks(first, response({ S07: { light: failed, dark: failed } }));
    expect(next.frames.S07?.light).toMatchObject({ status: 'error', error: { code: 'RENDER_TIMEOUT', message: 'quá 30 giây' } });
    expect(next.frames.S07?.light?.findings).toHaveLength(1);
  });

  it('frame đã xoá khỏi project thì không còn', () => {
    const first = mergeChecks(EMPTY, response({ S07: { light: ready([]), dark: ready([]) } }));
    expect(Object.keys(mergeChecks(first, response({})).frames)).toEqual([]);
  });
});

describe('badgeOf và blockTotal', () => {
  const state = (frames: Record<string, Record<string, ThemeChecksSummary>>): ChecksState => mergeChecks(EMPTY, response(frames));

  it('cộng lỗi Chặn chưa miễn trừ mọi theme, kèm số theo từng theme', () => {
    const checks = state({
      S07: {
        light: ready([finding('C-A11Y-01', 'light'), finding('C-TOUCH-01', 'light'), finding('C-COPY-01', 'light', 'should')]),
        dark: ready([finding('C-A11Y-01', 'dark')]),
      },
    });
    expect(checks.badges.get('S07')).toEqual({ kind: 'block', count: 3, byTheme: [{ theme: 'light', count: 2 }, { theme: 'dark', count: 1 }] });
    expect(blockTotal(checks)).toBe(3);
    expect(blockTotal(checks, ['S07'])).toBe(3);
    expect(blockTotal(checks, [])).toBe(0);
  });

  it('lỗi đã miễn trừ không tính', () => {
    const checks = state({ S07: { light: ready([finding('C-A11Y-04', 'light', 'block', true)]), dark: ready([]) } });
    expect(checks.badges.has('S07')).toBe(false);
    expect(blockTotal(checks)).toBe(0);
  });

  it('không lỗi Chặn thì không có chấm', () => {
    const checks = state({ S07: { light: ready([finding('C-COPY-01', 'light', 'should')]), dark: ready([]) } });
    expect(checks.badges.get('S07')).toBeUndefined();
  });

  it('đang chạy ở một theme thì chấm là vòng dù đã có lỗi Chặn', () => {
    const first = state({ S07: { light: ready([finding('C-A11Y-01', 'light')]), dark: ready([]) } });
    const running = mergeChecks(first, response({ S07: { light: pending, dark: ready([]) } }));
    expect(running.badges.get('S07')).toEqual({ kind: 'running' });
  });

  it('bộ kiểm lỗi mà chưa biết số lỗi Chặn thì dấu hỏi; đã biết thì số', () => {
    expect(state({ S07: { light: failed, dark: failed } }).badges.get('S07')).toEqual({ kind: 'unknown' });
    const first = state({ S07: { light: ready([finding('C-A11Y-01', 'light')]), dark: ready([]) } });
    const next = mergeChecks(first, response({ S07: { light: ready([finding('C-A11Y-01', 'light')]), dark: failed } }));
    expect(next.badges.get('S07')).toMatchObject({ kind: 'block', count: 1 });
  });

  it('badgeOf bỏ qua theme không thuộc project', () => {
    const checks = state({ S07: { light: ready([finding('C-A11Y-01', 'light')]), dark: ready([]) } });
    expect(badgeOf(checks.frames.S07, ['dark'])).toBeNull();
  });
});

describe('ChecksStore', () => {
  it('báo người nghe khi có dữ liệu, giữ nguyên chấm giữa hai lần đọc', () => {
    const store = new ChecksStore();
    let calls = 0;
    store.subscribe(() => (calls += 1));
    store.setData(response({ S07: { light: ready([finding('C-A11Y-01', 'light')]), dark: ready([]) } }));
    expect(calls).toBe(1);
    expect(store.badge('S07')).toBe(store.badge('S07'));
    expect(store.badge('S99')).toBeNull();
  });
});
